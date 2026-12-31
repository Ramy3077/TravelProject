'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, RotateCcw } from 'lucide-react';
import { MapStage, RELIEF_STYLE } from '@/lib/tour/stage';
import type { Candidate } from '@/lib/tour/planner';
import type { Plan } from '@/lib/tour/types';
import { dateText, plural } from './copy';
import { typeOf } from './type';
import { useReducedMotion } from './use-reduced-motion';

const RELIEF = '/tour/relief.webp';
const RELIEF_SMALL = '/tour/relief-small.webp';

/** The route on its relief map. `lib/tour/stage.ts` moves it; this wires it to the page. */
export function RouteMap({ plan, cities, active, bans, onActive, onPick, onArrive, money, budget }: {
  plan: Plan | null;
  cities: Candidate[];
  /** Stop the reader is looking at, from the list or the day strip. */
  active: number | null;
  bans: readonly string[];
  onActive: (stop: number | null) => void;
  onPick: (c: Candidate) => void;
  onArrive: (legsDone: number) => void;
  money: (usd: number) => string;
  budget: number;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const relief = useRef<HTMLDivElement>(null);
  const stage = useRef<MapStage | null>(null);
  const [wide, setWide] = useState(false);
  const [done, setDone] = useState(0);
  const reduced = useReducedMotion();

  const arrive = useRef(onArrive);
  useEffect(() => {
    arrive.current = onArrive;
  });

  useLayoutEffect(() => {
    const el = holder.current!;
    const s = new MapStage(canvas.current!, relief.current!, typeOf(el), window.matchMedia('(prefers-reduced-motion: reduce)').matches, (legs) => {
      setDone(legs);
      arrive.current(legs);
    });
    stage.current = s;
    const watch = new ResizeObserver(() => s.resize(el.clientWidth, el.clientHeight));
    watch.observe(el);
    s.resize(el.clientWidth, el.clientHeight);
    return () => {
      watch.disconnect();
      s.destroy();
      stage.current = null;
    };
  }, []);

  useEffect(() => stage.current?.setReduced(reduced), [reduced]);
  useEffect(() => stage.current?.setCities(cities, bans), [cities, bans]);
  useEffect(() => stage.current?.setPlan(plan), [plan]);
  useEffect(() => stage.current?.setActive(active), [active]);

  const find = useCallback((e: React.PointerEvent | React.MouseEvent, reach: number) => {
    const r = holder.current!.getBoundingClientRect();
    return stage.current?.cityAt(e.clientX - r.left, e.clientY - r.top, reach) ?? null;
  }, []);
  const stopOf = (c: Candidate | null) => (c && plan ? plan.stops.findIndex((s) => s.city.id === c.id) : -1);
  const point = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const c = find(e, 15);
    const stop = stopOf(c);
    stage.current?.setHover(c);
    onActive(stop >= 0 ? stop : null);
    e.currentTarget.classList.toggle('over', c !== null);
  };

  const summary = plan
    ? `Map of the route: ${plan.origin.name}, ${plan.stops.map((s) => `${s.city.name} (${plural(s.nights, 'night')})`).join(', ')}, then home.`
    : 'Map of Europe';

  // What the journey has cost by the time it reaches each stop.
  const travelling = plan !== null && done <= plan.stops.length;
  const day = !plan || done === 0 ? 0 : travelling ? plan.stops[done - 1].firstDay + 1 : plan.days.length;
  const spent = plan ? plan.days.slice(0, day).reduce((n, d) => n + d.total, 0) : 0;

  return (
    <div className="t-map">
      <div
        ref={holder}
        className="t-map-view"
        role="img"
        aria-label={summary}
        onPointerMove={point}
        onPointerLeave={() => {
          stage.current?.setHover(null);
          onActive(null);
        }}
        onClick={(e) => {
          const c = find(e, 24);
          if (c) onPick(c);
          else if (stage.current?.playing) stage.current.finish();
        }}
      >
        <div ref={relief} className="t-relief" style={RELIEF_STYLE}>
          {/* A baked picture at two sizes: next/image would only add a request-time optimiser. */}
          <picture>
            <source media="(max-width: 700px)" srcSet={RELIEF_SMALL} />
            <img src={RELIEF} alt="" draggable={false} fetchPriority="high" />
          </picture>
        </div>
        <canvas ref={canvas} aria-hidden />
      </div>
      <div className="t-map-tools">
        {plan && !reduced && (
          <button type="button" onClick={() => stage.current?.play()}><RotateCcw aria-hidden />Replay</button>
        )}
        <button type="button" onClick={() => { setWide(!wide); stage.current?.setWide(!wide); }} aria-pressed={wide}>
          {wide ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}{wide ? 'This route' : 'All of Europe'}
        </button>
      </div>
      {plan && (
        <p className={`t-plaque${travelling ? '' : ' gone'}`} aria-hidden>
          <b>{done === 0 ? 'Setting off' : travelling ? plan.stops[done - 1].city.name : 'Home'}</b>
          <span>{day === 0 ? dateText(plan.days[0].date, true) : `Day ${day} of ${plan.days.length}`}<em>{money(spent)}</em></span>
          <span className="t-meter"><i style={{ scale: `${Math.min(1, spent / budget)} 1` }} /></span>
        </p>
      )}
      <ul className="t-map-key" aria-label="Line styles">
        <li><i className="train" />Train</li><li><i className="coach" />Coach</li><li><i className="flight" />Flight</li>
      </ul>
    </div>
  );
}
