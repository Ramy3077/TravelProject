'use client';

import { useRef, useState } from 'react';
import type { DayCost, Plan } from '@/lib/tour/types';
import { MODE_LABEL, SERIES, dateText, totals } from './copy';

/** Where the money goes overall, then day by day. Hover, tap or arrow keys read out a day. */
export function DayStrip({ plan, budget, active, arrived, onActive, money }: {
  plan: Plan;
  budget: number;
  active: number | null;
  /** Stops the drawn journey has reached: later days wait, greyed. */
  arrived: number;
  onActive: (stop: number | null) => void;
  money: (usd: number) => string;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const sums = totals(plan);
  const top = Math.max(...plan.days.map((d) => d.total));
  const dearest = plan.days.find((d) => d.total === top);
  const at = picked !== null && picked < plan.days.length ? picked : null;
  const day = at === null ? null : plan.days[at];
  const spent = at === null ? 0 : plan.days.slice(0, at + 1).reduce((s, d) => s + d.total, 0);
  const left = budget - plan.total.point;

  const choose = (i: number | null) => {
    setPicked(i);
    onActive(i === null ? null : plan.days[i].stop);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const to = step ? (at ?? (step > 0 ? -1 : plan.days.length)) + step : e.key === 'Home' ? 0 : e.key === 'End' ? plan.days.length - 1 : null;
    if (e.key === 'Escape') choose(null);
    if (to === null || to < 0 || to >= plan.days.length) return;
    e.preventDefault();
    choose(to);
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

  return (
    <section className="t-money" aria-labelledby="t-money-h">
      <h2 id="t-money-h" className="sr-only">Day by day</h2>
      <div
        ref={row}
        className="t-strip"
        role="slider"
        tabIndex={0}
        aria-label="Costs by day"
        aria-valuemin={1}
        aria-valuemax={plan.days.length}
        aria-valuenow={(at ?? 0) + 1}
        aria-valuetext={day ? `Day ${day.day}, ${plan.stops[day.stop].city.name}, ${money(day.total)}: ${describe(day)}` : 'No day chosen'}
        onKeyDown={onKeyDown}
        onPointerLeave={(e) => e.pointerType === 'mouse' && choose(null)}
        onBlur={() => choose(null)}
      >
        {plan.stops.map((s, i) => (
          <div key={s.city.id} className={`t-group${active === i ? ' active' : ''}${arrived > i ? ' on' : ''}`} style={{ flexGrow: s.days }}>
            <div className="t-bars">
              {plan.days.filter((d) => d.stop === i).map((d) => (
                <div
                  key={d.day}
                  className={`t-day${at === d.day - 1 ? ' picked' : ''}`}
                  onPointerEnter={(e) => e.pointerType === 'mouse' && choose(d.day - 1)}
                  onClick={() => choose(d.day - 1)}
                >
                  {d === dearest && <span className="t-top">{money(d.total)}</span>}
                  <div className="t-stack" style={{ height: `${(100 * d.total) / top}%` }}>
                    {[...SERIES].map((c) => d[c.key] > 0 && <i key={c.key} style={{ background: c.colour, flexGrow: d[c.key] }} />)}
                  </div>
                </div>
              ))}
            </div>
            <span className="t-group-name"><b>{i + 1}</b><span>{s.city.name}</span></span>
          </div>
        ))}
      </div>
      <p className="t-readout" aria-live="polite">
        {day ? (
          <><b>Day {day.day}, {dateText(day.date, true)}, {plan.stops[day.stop].city.name}: {money(day.total)}.</b> {describe(day).replace(/^./, (c) => c.toUpperCase())}. {money(spent)} spent so far.</>
        ) : (
          <>Each column is one day. Point at one, or use the arrow keys, for its costs.</>
        )}
      </p>
      <div className="t-total" aria-hidden>
        {SERIES.map((s) => (
          <i key={s.key} style={{ background: s.colour, flexGrow: sums[s.key] }} />
        ))}
        {left > 0 && <i className="left" style={{ flexGrow: left }} />}
      </div>
      <ul className="t-legend">
        {SERIES.map((s) => (
          <li key={s.key}><i style={{ background: s.colour }} />{s.label} <b>{money(sums[s.key])}</b></li>
        ))}
        {left > 0 && <li><i className="left" />Left <b>{money(left)}</b></li>}
      </ul>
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
