'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2, RotateCcw } from 'lucide-react';
import { MAP_HEIGHT, MAP_WIDTH, toMap } from '@/lib/tour/projection';
import type { Candidate } from '@/lib/tour/planner';
import type { Plan } from '@/lib/tour/types';
import { dateText, plural } from './copy';
import { useReducedMotion } from './use-reduced-motion';

type Point = [number, number];
interface Box { x: number; y: number; w: number; h: number }
const PAD = 150; // the base map is drawn this far past its edges

/** Points along the leg: a smooth line over land, or an arc for a flight. */
function legPoints(a: Point, b: Point, via: Point[], flight: boolean): Point[] {
  const out: Point[] = [];
  if (flight) {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const bend = 0.16 * (dx >= 0 ? 1 : -1);
    const c: Point = [(a[0] + b[0]) / 2 + dy * bend, (a[1] + b[1]) / 2 - dx * bend];
    for (let i = 0; i <= 48; i++) {
      const t = i / 48;
      const u = 1 - t;
      out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
    }
    return out;
  }
  // Corner cutting: rounds every bend while staying inside the overland line,
  // so the route never swings out to sea.
  let line: Point[] = [a, ...via, b];
  for (let round = 0; round < 4 && line.length > 2; round++) {
    const next: Point[] = [line[0]];
    for (let i = 0; i < line.length - 1; i++) {
      const [p, q] = [line[i], line[i + 1]];
      const mix = (t: number): Point => [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
      if (i > 0) next.push(mix(0.3));
      if (i < line.length - 2) next.push(mix(0.7));
    }
    next.push(line[line.length - 1]);
    line = next;
  }
  // Even steps, so the traveller moves at a steady speed.
  const along = [0];
  for (let i = 1; i < line.length; i++) along.push(along[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const whole = along[along.length - 1] || 1;
  for (let k = 0, i = 1; k <= 60; k++) {
    const d = (whole * k) / 60;
    while (i < line.length - 1 && along[i] < d) i++;
    const t = (d - along[i - 1]) / (along[i] - along[i - 1] || 1);
    out.push([line[i - 1][0] + t * (line[i][0] - line[i - 1][0]), line[i - 1][1] + t * (line[i][1] - line[i - 1][1])]);
  }
  return out;
}

const inMap = ([x, y]: Point) => x > -40 && y > -40 && x < MAP_WIDTH + 40 && y < MAP_HEIGHT + 40;
const pathOf = (pts: Point[], share: number): string => {
  const last = share * (pts.length - 1);
  const whole = Math.floor(last);
  let d = '';
  for (let i = 0; i <= whole; i++) d += `${i ? 'L' : 'M'}${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)}`;
  if (whole < pts.length - 1) {
    const f = last - whole;
    d += `L${(pts[whole][0] + f * (pts[whole + 1][0] - pts[whole][0])).toFixed(1)} ${(pts[whole][1] + f * (pts[whole + 1][1] - pts[whole][1])).toFixed(1)}`;
  }
  return d;
};

function frame(points: Point[], aspect: number, wide: boolean, small: boolean): Box {
  const pts: Point[] = wide || points.length === 0 ? [[90, 90], [MAP_WIDTH - 60, MAP_HEIGHT - 60]] : points;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys) - (wide ? 0 : 0.16 * (Math.max(...ys) - Math.min(...ys))), Math.max(...ys)]; // headroom for the plaque
  const room = small ? 1.42 : 1.34;
  let w = Math.max(260, (x1 - x0) * room);
  let h = Math.max(200, (y1 - y0) * room);
  if (w / h < aspect) w = h * aspect;
  else h = w / aspect;
  // Never look past the drawn map.
  const shrink = Math.min(1, (MAP_WIDTH + 2 * PAD) / w, (MAP_HEIGHT + 2 * PAD) / h);
  w *= shrink;
  h *= shrink;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  return {
    x: clamp((x0 + x1) / 2 - w / 2, -PAD, MAP_WIDTH + PAD - w),
    y: clamp((y0 + y1) / 2 - h / 2, -PAD, MAP_HEIGHT + PAD - h),
    w,
    h,
  };
}

interface Label { x: number; y: number; anchor: 'start' | 'end' | 'middle'; hide?: boolean }

/** Puts each name where it covers the fewest others: beside, above, below or at a corner of its dot. */
function placeLabels(stops: { at: Point; name: string; size: number }[], lines: Point[][], unit: number, nights: boolean, view: Box): Label[] {
  const taken: Box[] = stops.map(({ at }) => ({ x: at[0] - 9 * unit, y: at[1] - 9 * unit, w: 18 * unit, h: 18 * unit }));
  const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const outside = (b: Box) => (b.x < view.x + 4 * unit || b.y < view.y + 4 * unit || b.x + b.w > view.x + view.w - 4 * unit || b.y + b.h > view.y + view.h - 4 * unit ? 1e5 : 0);
  return stops.map(({ at: [x, y], name, size }) => {
    const w = name.length * size * 0.64 * unit;
    const h = size * (nights ? 2.15 : 1.2) * unit;
    const gap = 14 * unit;
    const near = 7 * unit;
    const line = size * 0.92 * unit; // first baseline
    const options: [Label, Box][] = [
      [{ x: x + gap, y: y - h / 2 + line, anchor: 'start' }, { x: x + gap, y: y - h / 2, w, h }],
      [{ x: x - gap, y: y - h / 2 + line, anchor: 'end' }, { x: x - gap - w, y: y - h / 2, w, h }],
      [{ x, y: y - gap - h + line, anchor: 'middle' }, { x: x - w / 2, y: y - gap - h, w, h }],
      [{ x, y: y + gap + line, anchor: 'middle' }, { x: x - w / 2, y: y + gap, w, h }],
      // Corners, for crowded stretches.
      [{ x: x + near, y: y - near - h + line, anchor: 'start' }, { x: x + near, y: y - near - h, w, h }],
      [{ x: x - near, y: y - near - h + line, anchor: 'end' }, { x: x - near - w, y: y - near - h, w, h }],
      [{ x: x + near, y: y + near + line, anchor: 'start' }, { x: x + near, y: y + near, w, h }],
      [{ x: x - near, y: y + near + line, anchor: 'end' }, { x: x - near - w, y: y + near, w, h }],
    ];
    let best = options[0];
    let least = Infinity;
    let covers = 0;
    for (const o of options) {
      const crossed = lines.reduce((n, l) => n + l.filter((p) => p[0] > o[1].x && p[0] < o[1].x + w && p[1] > o[1].y && p[1] < o[1].y + h).length, 0);
      const over = taken.reduce((n, b) => n + overlap(o[1], b), 0) / (unit * unit);
      const bad = 3 * over + crossed * 25 + outside(o[1]);
      if (bad < least - 1) [best, least, covers] = [o, bad, over];
    }
    // No room for this name: the number stays, and the list has the rest.
    if (covers > 0.12 * w * h / (unit * unit)) return { ...best[0], hide: true };
    taken.push(best[1]);
    return best[0];
  });
}

export function RouteMap({ plan, cities, active, bans, onActive, onPick, onArrive, playKey, money, budget }: {
  plan: Plan | null;
  cities: Candidate[];
  /** Stop the reader is looking at, from the list or the day strip. */
  active: number | null;
  bans: readonly string[];
  onActive: (stop: number | null) => void;
  onPick: (c: Candidate) => void;
  onArrive: (legsDone: number) => void;
  /** Changes when the journey should be drawn again from the start. */
  playKey: string;
  money: (usd: number) => string;
  budget: number;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 560 });
  const [wide, setWide] = useState(false);
  const [replay, setReplay] = useState(0);
  const [done, setDone] = useState(0);
  const reduced = useReducedMotion();
  const lines = useRef<(SVGPathElement | null)[]>([]);
  const cases = useRef<(SVGPathElement | null)[]>([]);
  const traveller = useRef<SVGCircleElement>(null);

  useLayoutEffect(() => {
    const el = holder.current!;
    const watch = new ResizeObserver(([e]) => setSize({ w: Math.max(200, e.contentRect.width), h: Math.max(200, e.contentRect.height) }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const drawn = useMemo(() => {
    if (!plan) return null;
    const home = toMap(plan.origin.lat, plan.origin.lon);
    const stops = plan.stops.map((s) => toMap(s.city.lat, s.city.lon));
    const legs = plan.legs.map((l, i) => legPoints(i === 0 ? home : stops[i - 1], i === stops.length ? home : stops[i], l.via, l.mode === 'flight'));
    return { home, stops, legs };
  }, [plan]);

  const small = size.w < 560;
  const target = useMemo(() => {
    const pts = drawn ? [...drawn.stops, ...drawn.legs.slice(1, -1).flat(), ...(inMap(drawn.home) ? [drawn.home] : [])] : [];
    const f = frame(pts, size.w / size.h, wide, small);
    // Slide the map down until the plaque in the corner covers no part of the
    // trip, as far as the southernmost stop allows.
    const px = f.w / size.w;
    const hidden = pts.filter((p) => p[0] < f.x + 200 * px);
    const top = Math.min(...hidden.map((p) => p[1])) - 145 * px;
    const floor = Math.max(...pts.map((p) => p[1])) + 34 * px - f.h;
    if (hidden.length && top < f.y) f.y = Math.max(-PAD, Math.min(f.y, Math.max(top, floor)));
    return f;
  }, [drawn, size, wide, small]);

  // Glide to the new frame.
  const [box, setBox] = useState(target);
  const boxNow = useRef(box);
  useEffect(() => {
    const from = boxNow.current;
    const start = performance.now();
    const span = reduced || Math.abs(from.w / from.h - target.w / target.h) > 0.01 ? 0 : 700;
    let raf = requestAnimationFrame(function step(now) {
      const t = span === 0 ? 1 : Math.min(1, (now - start) / span);
      const e = 1 - (1 - t) ** 3;
      const mix = (a: number, b: number) => a + (b - a) * e;
      boxNow.current = { x: mix(from.x, target.x), y: mix(from.y, target.y), w: mix(from.w, target.w), h: mix(from.h, target.h) };
      setBox(boxNow.current);
      if (t < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [target, reduced]);

  // Draw the journey leg by leg.
  const arrive = useRef(onArrive);
  useEffect(() => {
    arrive.current = onArrive;
  });
  useEffect(() => {
    if (!drawn) return;
    const legs = drawn.legs;
    const show = (at: number) => {
      legs.forEach((pts, i) => {
        const share = Math.min(1, Math.max(0, at - i));
        const d = share > 0 ? pathOf(pts, share) : '';
        lines.current[i]?.setAttribute('d', d);
        cases.current[i]?.setAttribute('d', d);
      });
      const i = Math.min(legs.length - 1, Math.floor(at));
      const p = legs[i][Math.min(legs[i].length - 1, Math.round((at - i) * (legs[i].length - 1)))];
      traveller.current?.setAttribute('cx', String(p[0]));
      traveller.current?.setAttribute('cy', String(p[1]));
      traveller.current?.setAttribute('opacity', at >= legs.length ? '0' : '1');
    };
    const per = Math.max(260, Math.min(620, 4200 / legs.length));
    const start = performance.now() + 250;
    let last = -1;
    let raf = requestAnimationFrame(function step(now) {
      const raw = reduced ? legs.length : Math.max(0, Math.min(legs.length, (now - start) / per));
      const whole = Math.floor(raw);
      const f = raw - whole;
      show(whole + (f < 0.5 ? 2 * f * f : 1 - 2 * (1 - f) ** 2));
      if (whole !== last) {
        last = whole;
        setDone(whole);
        arrive.current(whole);
      }
      if (raw < legs.length) raf = requestAnimationFrame(step);
    });
    // Paper gets the whole route, even mid-journey.
    const finish = () => {
      cancelAnimationFrame(raf);
      show(legs.length);
      setDone(legs.length);
      arrive.current(legs.length);
    };
    window.addEventListener('beforeprint', finish);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('beforeprint', finish);
    };
    // The journey replays for a new route, not for every new price.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playKey, replay, reduced]);

  const unit = target.w / size.w; // map units per screen pixel
  const many = (plan?.stops.length ?? 0) > 9;
  const labelSize = small || many ? 13 : 16;
  const nightsShown = !small && !many;
  const labels = useMemo(
    () =>
      plan && drawn
        ? placeLabels(plan.stops.map((s, i) => ({ at: drawn.stops[i], name: s.city.name, size: labelSize })), drawn.legs, unit, nightsShown, target)
        : [],
    [plan, drawn, unit, labelSize, nightsShown, target],
  );
  const dots = useMemo(() => cities.map((c) => ({ c, at: toMap(c.lat, c.lon) })), [cities]);
  const visited = new Set(plan?.stops.map((s) => s.city.id));

  const pick = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = box.x + ((e.clientX - r.left) / r.width) * box.w;
    const y = box.y + ((e.clientY - r.top) / r.height) * box.h;
    let best: Candidate | null = null;
    let near = 18 * unit;
    for (const { c, at } of dots) {
      // A stop is easier to hit than a plain dot beside it.
      const d = Math.hypot(at[0] - x, at[1] - y) * (visited.has(c.id) ? 0.6 : 1);
      if (d < near) [best, near] = [c, d];
    }
    if (best) onPick(best);
  };

  const summary = plan
    ? `Map of the route: ${plan.origin.name}, ${plan.stops.map((s) => `${s.city.name} (${plural(s.nights, 'night')})`).join(', ')}, then home.`
    : 'Map of Europe';

  // What the journey has cost by the time it reaches each stop, then home.
  const here = plan ? Math.min(done, plan.stops.length) : 0;
  const day = plan ? (done > plan.stops.length ? plan.days.length : done === 0 ? 0 : plan.stops[here - 1].firstDay + 1) : 0;
  const spent = plan ? plan.days.slice(0, day).reduce((n, d) => n + d.total, 0) : 0;

  return (
    <div ref={holder} className="t-map">
      <svg viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} role="img" aria-label={summary} onClick={pick} preserveAspectRatio="xMidYMid meet">
        <image href="/tour/europe.svg" x={-PAD} y={-PAD} width={MAP_WIDTH + 2 * PAD} height={MAP_HEIGHT + 2 * PAD} />
        <g className="t-dots">
          {dots.map(({ c, at }) => (
            <circle key={c.id} cx={at[0]} cy={at[1]} r={(bans.includes(c.id) ? 3 : 2) * unit} className={bans.includes(c.id) ? 'skipped' : undefined} strokeWidth={1.2 * unit}>
              <title>{c.name}</title>
            </circle>
          ))}
        </g>
        {plan && drawn && (
          <g>
            {plan.legs.map((l, i) => (
              <path key={`c${i}`} ref={(el) => { cases.current[i] = el; }} fill="none" stroke="#fff" strokeOpacity={l.mode === 'flight' ? 0.55 : 0.95} strokeWidth={(l.mode === 'flight' ? 4 : 7) * unit} strokeLinecap="round" strokeLinejoin="round" />
            ))}
            {plan.legs.map((l, i) => (
              <path
                key={`l${i}`}
                ref={(el) => { lines.current[i] = el; }}
                fill="none"
                stroke="var(--c-travel)"
                strokeWidth={(l.mode === 'flight' ? 1.8 : 3.6) * unit}
                strokeOpacity={i === 0 || i === plan.legs.length - 1 ? 0.6 : 1}
                strokeDasharray={l.mode === 'flight' ? `${5 * unit} ${5 * unit}` : l.mode === 'coach' ? `${10 * unit} ${4.5 * unit}` : undefined}
                strokeLinecap={l.mode === 'train' ? 'round' : 'butt'}
                strokeLinejoin="round"
              />
            ))}
            {inMap(drawn.home) && (
              <g>
                <rect x={drawn.home[0] - 5 * unit} y={drawn.home[1] - 5 * unit} width={10 * unit} height={10 * unit} fill="var(--ink)" stroke="#fff" strokeWidth={2 * unit} />
                <text x={drawn.home[0]} y={drawn.home[1] + 18 * unit} textAnchor="middle" className="t-home" style={{ fontSize: 12 * unit, strokeWidth: 3.5 * unit }}>{plan.origin.name}</text>
              </g>
            )}
            {plan.stops.map((s, i) => {
              const [x, y] = drawn.stops[i];
              const on = done > i;
              const big = active === i;
              return (
                <g key={s.city.id} className={`t-stop${on ? ' on' : ''}`} onPointerEnter={() => onActive(i)} onPointerLeave={() => onActive(null)}>
                  <circle cx={x} cy={y} r={(big ? 13 : 10) * unit} fill={big ? 'var(--c-travel)' : 'var(--ink)'} stroke="#fff" strokeWidth={2.2 * unit} />
                  <text x={x} y={y + 4.1 * unit} textAnchor="middle" className="t-num" style={{ fontSize: 11.5 * unit }}>{i + 1}</text>
                  {(big || !labels[i]?.hide) && <text x={labels[i]?.x} y={labels[i]?.y} textAnchor={labels[i]?.anchor} className="t-name" style={{ fontSize: labelSize * unit, strokeWidth: 4 * unit }}>
                    {s.city.name}
                    {nightsShown && <tspan x={labels[i]?.x} dy={labelSize * 1.02 * unit} style={{ fontSize: 12.5 * unit, fontWeight: 600 }}>{plural(s.nights, 'night')}</tspan>}
                  </text>}
                </g>
              );
            })}
            <circle ref={traveller} r={6 * unit} fill="#fff" stroke="var(--c-travel)" strokeWidth={3 * unit} className="t-traveller" opacity="0" />
          </g>
        )}
      </svg>
      <div className="t-map-tools">
        {plan && !reduced && (
          <button type="button" onClick={() => setReplay((n) => n + 1)}><RotateCcw aria-hidden />Replay</button>
        )}
        <button type="button" onClick={() => setWide((v) => !v)} aria-pressed={wide}>
          {wide ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}{wide ? 'This route' : 'All of Europe'}
        </button>
      </div>
      {plan && (
        <p className="t-plaque" aria-hidden>
          <b>{done === 0 ? 'Setting off' : done > plan.stops.length ? 'Home' : plan.stops[here - 1].city.name}</b>
          <span>{day === 0 ? dateText(plan.days[0].date) : `Day ${day} of ${plan.days.length}`}</span>
          <span className="t-meter"><i style={{ width: `${Math.min(100, (100 * spent) / budget)}%` }} /></span>
          <span>{money(spent)} of {money(budget)}</span>
        </p>
      )}
      <ul className="t-map-key" aria-label="Line styles">
        <li><i className="train" />Train</li><li><i className="coach" />Coach</li><li><i className="flight" />Flight</li>
      </ul>
    </div>
  );
}
