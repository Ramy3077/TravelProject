'use client';

import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { LAYERS, outline, shapeOf, type Shape } from '@/lib/tour/profile';
import type { DayCost, Plan } from '@/lib/tour/types';
import { MODE_LABEL, SERIES, dateText, plural, totals } from './copy';
import { useReducedMotion } from './use-reduced-motion';

/**
 * The trip as a stage profile: one step per day, as high as the day costs, with
 * the cities it crosses underneath. Hover, tap or arrow keys read out a day.
 */
export function DayStrip({ plan, budget, active, arrived, onActive, money }: {
  plan: Plan;
  budget: number;
  active: number | null;
  /** Legs the drawn journey has finished: later days wait, faint. */
  arrived: number;
  onActive: (stop: number | null) => void;
  money: (usd: number) => string;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const [size, setSize] = useState({ w: 700, h: 132 });
  const field = useRef<HTMLDivElement>(null);
  const areas = useRef<(SVGPathElement | null)[]>([]);
  const reduced = useReducedMotion();
  const sums = totals(plan);
  const count = plan.days.length;
  const at = picked !== null && picked < count ? picked : null;
  const day = at === null ? null : plan.days[at];
  const spent = at === null ? 0 : plan.days.slice(0, at + 1).reduce((s, d) => s + d.total, 0);
  const left = budget - plan.total.point; // at typical prices, like every step here
  const top = Math.max(...plan.days.map((d) => d.total));
  const dearest = plan.days.findIndex((d) => d.total === top);

  useLayoutEffect(() => {
    const el = field.current!;
    const watch = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // A new plan pushes the old profile into its new shape.
  const shown = useRef<Shape | null>(null);
  useLayoutEffect(() => {
    const to = shapeOf(plan);
    const from = shown.current;
    const draw = (s: Shape) => {
      shown.current = s;
      LAYERS.forEach((_, k) => areas.current[k]?.setAttribute('d', outline(s, k, size.w, size.h)));
    };
    if (!from || reduced || (from.days === to.days && from.v.every((v, i) => v === to.v[i]))) {
      draw(to);
      return;
    }
    const start = performance.now();
    const long = Math.max(from.v.length, to.v.length);
    let raf = requestAnimationFrame(function step(now) {
      const t = Math.min(1, (now - start) / 650);
      const e = 1 - (1 - t) ** 4;
      const mix = (a: number, b: number) => a + (b - a) * e;
      draw(t === 1 ? to : { days: mix(from.days, to.days), top: mix(from.top, to.top), v: Array.from({ length: long }, (_, i) => mix(from.v[i] ?? 0, to.v[i] ?? 0)) });
      if (t < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [plan, size, reduced]);

  const choose = useCallback((i: number | null) => {
    setPicked(i);
    onActive(i === null ? null : plan.days[i].stop);
  }, [onActive, plan]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    const to = step ? (at ?? (step > 0 ? -1 : count)) + step : e.key === 'Home' ? 0 : e.key === 'End' ? count - 1 : null;
    if (e.key === 'Escape') choose(null);
    if (to === null || to < 0 || to >= count) return;
    e.preventDefault();
    choose(to);
  };
  const dragging = useRef(false);
  const scrub = (e: React.PointerEvent) => {
    const r = field.current!.getBoundingClientRect();
    const i = Math.min(count - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * count)));
    if (i !== at) choose(i);
  };
  const describe = (d: DayCost): string => {
    const legs = d.legs.map((l) => MODE_LABEL[plan.legs[l].mode].toLowerCase()).join(' and ');
    return [
      d.travel > 0 && `${legs} ${money(d.travel)}`,
      d.bed > 0 && `bed ${money(d.bed)}`,
      `food ${money(d.food)}`,
      `getting around ${money(d.around)}`,
    ].filter(Boolean).join(', ');
  };

  const starts = plan.stops.map((_, i) => plan.days.findIndex((d) => d.stop === i));
  const lens = plan.stops.map((_, i) => plan.days.filter((d) => d.stop === i).length);
  const share = (n: number) => `${(100 * n) / count}%`;
  const reachedDays = arrived > plan.stops.length || arrived === 0 ? (arrived === 0 ? 0 : count) : starts[arrived - 1] + lens[arrived - 1];
  const looked = day ? null : active;

  return (
    <section className="t-money" aria-labelledby="t-money-h">
      <div className="t-money-head">
        <h2 id="t-money-h">{day ? <>Day {day.day}, {plan.stops[day.stop].city.name}</> : 'Day by day'}</h2>
        <p>{day ? <>{dateText(day.date, true)}. About <b>{money(day.total)}</b>, {money(spent)} so far</> : <>One step a day, as high as it costs at typical prices</>}</p>
      </div>
      <ul className="t-legend">
        {[...SERIES].map((s) => (
          <li key={s.key} data-none={day ? day[s.key] === 0 : undefined}><i style={{ background: s.colour }} /><span>{s.key === 'travel' && day?.legs.length ? day.legs.map((l) => MODE_LABEL[plan.legs[l].mode]).join(', ') : s.label}</span> <b>{money(day ? day[s.key] : sums[s.key])}</b></li>
        ))}
        {!day && left > 0 && <li className="left"><i /><span>Left, at typical prices</span> <b>{money(left)}</b></li>}
      </ul>
      <div
        className="t-profile"
        role="slider"
        tabIndex={0}
        aria-label="Costs by day"
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={(at ?? 0) + 1}
        aria-valuetext={day ? `Day ${day.day}, ${plan.stops[day.stop].city.name}, ${money(day.total)}: ${describe(day)}` : 'No day chosen'}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => { dragging.current = true; scrub(e); }}
        onPointerMove={(e) => (e.pointerType === 'mouse' || dragging.current) && scrub(e)}
        onPointerUp={() => { dragging.current = false; }}
        onPointerCancel={() => { dragging.current = false; }}
        onPointerLeave={(e) => { dragging.current = false; if (e.pointerType === 'mouse') choose(null); }}
        onBlur={() => choose(null)}
      >
        <div ref={field} className="t-field">
          {plan.stops.map((s, i) => (
            <span key={s.city.id} className={`t-band${(day?.stop ?? looked) === i ? ' active' : ''}`} style={{ left: share(starts[i]), width: share(lens[i]) }} />
          ))}
          <div className="t-reveal" style={{ clipPath: `inset(-40px ${100 - (100 * reachedDays) / count}% 0 0)` }}>
            <svg aria-hidden width={size.w} height={size.h}>
              {LAYERS.map((k, i) => <path key={k} ref={(el) => { areas.current[i] = el; }} className={`l-${k}`} />)}
            </svg>
            <span className="t-days" style={{ backgroundSize: `${100 / count}% 100%` }} />
          </div>
          {at === null && reachedDays > dearest && <span className="t-top" style={{ left: share(dearest + 0.5) }}>{money(top)}</span>}
          {day && <span className="t-cursor" style={{ left: share(at! + 0.5), height: `${(100 * day.total) / top}%` }}><b>{money(day.total)}</b></span>}
        </div>
        <ol className="t-towns" aria-hidden>
          {plan.stops.map((s, i) => (
            <li key={s.city.id} className={`${(day?.stop ?? looked) === i ? 'active' : ''}${reachedDays > starts[i] ? ' on' : ''}`} style={{ left: share(starts[i]), width: share(lens[i]) }}>
              <b>{i + 1}</b><span hidden={(size.w * lens[i]) / count < 38 + 10.5 * s.city.name.length}>{s.city.name}<small>{plural(s.nights, 'night')}</small></span>
            </li>
          ))}
        </ol>
      </div>
      <p className="sr-only" aria-live="polite">{day ? `Day ${day.day}, ${plan.stops[day.stop].city.name}: ${money(day.total)}. ${describe(day)}. ${money(spent)} spent so far.` : ''}</p>
      <details className="t-table">
        <summary>See the days as a table</summary>
        <div>
          <table>
            <thead><tr><th scope="col">Day</th><th scope="col">City</th>{SERIES.map((s) => <th key={s.key} scope="col">{s.label}</th>)}<th scope="col">Total</th></tr></thead>
            <tbody>
              {plan.days.map((d) => (
                <tr key={d.day}><th scope="row">{d.day} <span>{dateText(d.date)}</span></th><td>{plan.stops[d.stop].city.name}</td>{SERIES.map((s) => <td key={s.key}>{money(d[s.key])}</td>)}<td><b>{money(d.total)}</b></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
