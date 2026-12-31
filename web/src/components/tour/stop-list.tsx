'use client';

import { LINE_NAMES } from '@/lib/verdictStyle';
import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Bus, GripVertical, Home, Minus, Pin, PinOff, Plane, Plus, TrainFront, X } from 'lucide-react';
import type { Bends, Care, Leg, Plan } from '@/lib/tour/types';
import { addDays } from '@/lib/engine/date';
import { dateText, legText, plural, reasons } from './copy';

const ICON = { train: TrainFront, coach: Bus, flight: Plane } as const;

export interface StopActions {
  onKeep: (id: string, name: string, keep: boolean) => void;
  onSkip: (id: string, name: string) => void;
  onNights: (id: string, name: string, from: number, to: number) => void;
  onOrder: (ids: string[]) => void;
}

function LegLine({ leg, money, forced }: { leg: Leg; money: (n: number) => string; forced?: boolean }) {
  const Icon = ICON[leg.mode];
  return <p className="t-leg"><Icon aria-hidden /><span>{legText(leg, money)}{forced && '. No ground journey under 9 hours joins these two'}</span></p>;
}

export function StopList({ plan, start, bends, cares, fly, travellers, active, onActive, money, ...act }: {
  plan: Plan;
  start: string;
  bends: Bends;
  cares: readonly Care[];
  /** Whether flights between stops were asked for. */
  fly: boolean;
  travellers: number;
  active: number | null;
  onActive: (i: number | null) => void;
  money: (usd: number) => string;
} & StopActions) {
  const list = useRef<HTMLOListElement>(null);
  /** The row being dragged, how far, and where it would land. */
  const [drag, setDrag] = useState<{ from: number; dy: number; to: number; startY: number; middles: number[] } | null>(null);
  const [said, setSaid] = useState('');
  const ids = plan.stops.map((s) => s.city.id);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= ids.length || to === from) return;
    const next = [...ids];
    next.splice(to, 0, ...next.splice(from, 1));
    setSaid(`${plan.stops[from].city.name} moved to stop ${to + 1} of ${ids.length}.`);
    act.onOrder(next);
  };

  const begin = (e: React.PointerEvent, i: number) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const middles = [...list.current!.querySelectorAll('.t-card')].map((el) => {
      const r = el.getBoundingClientRect();
      return r.top + r.height / 2 + window.scrollY;
    });
    setDrag({ from: i, dy: 0, to: i, startY: e.clientY + window.scrollY, middles });
  };
  const during = (e: React.PointerEvent) => {
    if (!drag) return;
    const dy = e.clientY + window.scrollY - drag.startY;
    const y = drag.middles[drag.from] + dy;
    let to = 0;
    drag.middles.forEach((m, i) => {
      if (i !== drag.from && y > m) to++;
    });
    setDrag({ ...drag, dy, to });
  };
  const end = () => {
    if (drag) move(drag.from, drag.to);
    setDrag(null);
  };
  const shiftOf = (i: number): number => {
    if (!drag || i === drag.from) return drag?.dy ?? 0;
    const step = drag.middles.length > 1 ? Math.abs(drag.middles[1] - drag.middles[0]) : 0;
    if (i > drag.from && i <= drag.to) return -step;
    if (i < drag.from && i >= drag.to) return step;
    return 0;
  };

  return (
    <section className="t-stops" aria-labelledby="t-stops-h">
      <h2 id="t-stops-h">Bend it</h2>
      <p className="t-hint">Drag to reorder, change the nights, keep a city or skip it, or pick any dot on the map. The rest re-plans around you.</p>
      <p className="t-hint">Journeys are estimates from distance, not timetables. Real ones are often an hour or more off, and some do not exist: check before you book.</p>
      <p className="sr-only" aria-live="assertive">{said}</p>
      <LegLine leg={plan.legs[0]} money={money} />
      <ol ref={list}>
        {plan.stops.map((s, i) => {
          const { id, name, country, coverage, guessed } = s.city;
          const kept = bends.pins.includes(id) || bends.nights[id] !== undefined;
          const cost = s.accommodation.point + s.food.point + s.localTransport.point;
          const why = reasons(s, cares, money);
          return (
            <li key={id} className={drag?.from === i ? 'dragging' : undefined} style={drag ? { transform: `translateY(${shiftOf(i)}px)` } : undefined}>
              <div className={`t-card${active === i ? ' active' : ''}`} onPointerEnter={() => onActive(i)} onPointerLeave={() => onActive(null)}>
                <button
                  type="button"
                  className="t-grip"
                  aria-label={`Reorder ${name}, stop ${i + 1} of ${ids.length}. Use the up and down arrow keys.`}
                  onPointerDown={(e) => begin(e, i)}
                  onPointerMove={during}
                  onPointerUp={end}
                  onPointerCancel={() => setDrag(null)}
                  onKeyDown={(e) => {
                    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                    e.preventDefault();
                    move(i, i + (e.key === 'ArrowUp' ? -1 : 1));
                  }}
                >
                  <GripVertical aria-hidden /><b>{i + 1}</b>
                </button>
                <div className="t-where">
                  <h3>{name}</h3>
                  <p>{country}, {dateText(addDays(start, s.firstDay))} to {dateText(addDays(start, s.firstDay + s.nights))}</p>
                  {why && <p className="t-why">{why[0].toUpperCase() + why.slice(1)}</p>}
                  {coverage !== 'city' && (
                    <p className="t-weak">{coverage === 'country-fallback' ? `No prices of its own: uses the average for ${country}.` : 'No local prices at all: uses a world average, so treat the cost as a guess.'}</p>
                  )}
                  {coverage !== 'global-fallback' && guessed.length > 0 && (
                    <p className="t-weak">No local price for {guessed.map((l) => LINE_NAMES[l]).join(' or ')}: uses a world average, so treat it as a guess.</p>
                  )}
                </div>
                <div className="t-side">
                  <div className="t-nights" role="group" aria-label={`Nights in ${name}`}>
                    <button type="button" aria-label={`One night fewer in ${name}`} disabled={s.nights <= 1} onClick={() => act.onNights(id, name, s.nights, s.nights - 1)}><Minus aria-hidden /></button>
                    <span><b>{s.nights}</b> {s.nights === 1 ? 'night' : 'nights'}</span>
                    <button type="button" aria-label={`One night more in ${name}`} disabled={s.nights >= plan.days.length - 1} onClick={() => act.onNights(id, name, s.nights, s.nights + 1)}><Plus aria-hidden /></button>
                  </div>
                  <p className="t-cost">{money(cost)}</p>
                </div>
                <div className="t-acts">
                  <button type="button" aria-pressed={kept} onClick={() => act.onKeep(id, name, !kept)}>{kept ? <PinOff aria-hidden /> : <Pin aria-hidden />}{kept ? 'Kept' : 'Keep'}</button>
                  <button type="button" onClick={() => act.onSkip(id, name)} aria-label={`Skip ${name}`}><X aria-hidden />Skip</button>
                  <span className="t-updown">
                    <button type="button" aria-label={`Move ${name} earlier`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp aria-hidden /></button>
                    <button type="button" aria-label={`Move ${name} later`} disabled={i === ids.length - 1} onClick={() => move(i, i + 1)}><ArrowDown aria-hidden /></button>
                  </span>
                </div>
              </div>
              {i < ids.length - 1 && <LegLine leg={plan.legs[i + 1]} money={money} forced={!fly && plan.legs[i + 1].mode === 'flight'} />}
            </li>
          );
        })}
      </ol>
      <LegLine leg={plan.legs[plan.legs.length - 1]} money={money} />
      <p className="t-home-line"><Home aria-hidden />Home to {plan.origin.name}, {plural(travellers, 'traveller')}</p>
    </section>
  );
}
