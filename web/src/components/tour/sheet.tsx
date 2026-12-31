'use client';

import { useEffect, useRef } from 'react';
import { addDays } from '@/lib/engine/date';
import { LAYERS, outline, shapeOf } from '@/lib/tour/profile';
import { rangeText } from '@/lib/verdictStyle';
import type { Plan } from '@/lib/tour/types';
import { SERIES, SMALL_PRINT, dateText, legText, placeCount, plural, priceWarning, titleOf, totals } from './copy';
import { drawSheetMap } from './poster';

/** The itinerary on paper: its own page, not the screen squeezed onto A4. Hidden until printed. */
export function Sheet({ plan, kind, people, style, budget, money, advice }: {
  plan: Plan; kind: string; people: number; style: string; budget: string; money: (usd: number) => string; advice: string;
}) {
  const map = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const draw = () => map.current && drawSheetMap(map.current, plan);
    window.addEventListener('beforeprint', draw);
    return () => window.removeEventListener('beforeprint', draw);
  }, [plan]);

  const start = plan.days[0].date;
  const shape = shapeOf(plan);
  const sums = totals(plan);
  const many = plan.stops.length > 9;
  return (
    <article className={`t-sheet${many ? ' long' : ''}`} aria-hidden>
      <header>
        <h1>{titleOf(plan)}</h1>
        <p>{plural(plan.days.length, 'day')} from {plan.origin.name}, {dateText(start, true)} to {dateText(plan.days[plan.days.length - 1].date, true)}. {placeCount(plan)}, for {plural(people, 'traveller')}.</p>
      </header>
      <canvas ref={map} />
      <ol>
        {plan.stops.map((s, i) => {
          const warning = priceWarning(s);
          return (
            <li key={s.city.id}>
              <p className="leg">{legText(plan.legs[i], money)}</p>
              <h2><b>{i + 1}</b>{s.city.name}</h2>
              <p>{dateText(addDays(start, s.firstDay))} to {dateText(addDays(start, s.firstDay + s.nights))}, {plural(s.nights, 'night')}</p>
              <p>Beds {rangeText(s.accommodation, money)}, food {rangeText(s.food, money)}, around {rangeText(s.localTransport, money)}</p>
              {warning && <p className="weak">{warning}</p>}
            </li>
          );
        })}
        <li><p className="leg">{legText(plan.legs[plan.legs.length - 1], money)}</p><h2>Home to {plan.origin.name}</h2></li>
      </ol>
      <footer>
        <svg viewBox="0 0 900 56" preserveAspectRatio="none">
          {LAYERS.map((k, i) => <path key={k} d={outline(shape, i, 900, 56)} fill={SERIES.find((s) => s.key === k)!.colour} />)}
        </svg>
        <ul>{SERIES.map((s) => <li key={s.key}><i style={{ background: s.colour }} />{s.label}, typically {money(sums[s.key])}</li>)}</ul>
        <p className="sum">{rangeText(plan.total, money)} <span>for everyone, from cheap to dear prices</span></p>
        <p>{kind}, {style.toLowerCase()} style, planned to a budget of {budget}. {SMALL_PRINT} {advice}</p>
      </footer>
    </article>
  );
}
