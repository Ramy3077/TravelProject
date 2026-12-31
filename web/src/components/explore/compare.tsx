'use client';

import React from 'react';
import Link from 'next/link';
import { ChevronDown, Route, X } from 'lucide-react';
import { formatUsd, type DisplayCurrency } from '@/lib/currency';
import { computeMaxDays } from '@/lib/engine/afford';
import { estimateTrip } from '@/lib/engine/estimate';
import type { CityRecord } from '@/lib/engine/types';
import { valueText } from '@/lib/explore/cityView';
import { VERDICTS, type Estimates, type TripInput } from '@/lib/explore/compute';
import type { ExploreDataset } from '@/lib/explore/dataset';
import { metricsOf, type Values } from '@/lib/explore/metrics';
import { NOT_INCLUDED, VERDICT_SHORT, daysText, rangeText } from '@/lib/verdictStyle';
import { Mark } from './mark';

/** The cities set aside: always to hand at the foot of the page, side by side when opened, and one step from a Grand Tour. */
export function Compare({ picks, dataset, values, codes, estimates, input, budgetUsd, currency, open, tour, warningFor, onOpen, onSelect, onDrop }: {
  picks: readonly number[];
  dataset: ExploreDataset;
  values: Values;
  codes: Uint8Array;
  estimates: Estimates;
  input: TripInput;
  budgetUsd: number;
  currency: DisplayCurrency;
  open: boolean;
  /** Where the tour button goes, and the cities Grand Tour cannot plan. */
  tour: { href: string | null; left: readonly CityRecord[] };
  warningFor: (i: number) => string;
  onOpen: (open: boolean) => void;
  onSelect: (i: number) => void;
  onDrop: (i: number) => void;
}) {
  const { cities, facts, ctx } = dataset;
  const rows = metricsOf(facts).map((m) => {
    const v = picks.map((i) => values[m.id][i]);
    const known = v.filter((x) => !Number.isNaN(x));
    return { m, v, top: Math.max(...known, 1e-9), best: known.length > 1 ? (m.best === 'low' ? Math.min(...known) : Math.max(...known)) : NaN };
  });
  const lasts = picks.map((i) => {
    const e = estimateTrip({ ...input, destinationCityId: cities[i].id }, ctx);
    return daysText(computeMaxDays(e, budgetUsd, 'max'), computeMaxDays(e, budgetUsd, 'point'));
  });
  const names = new Intl.ListFormat('en-GB').format(tour.left.map((c) => c.name));
  return (
    <section aria-label="Cities set aside" className="rise-in sticky bottom-0 z-30 -mx-4 sm:-mx-6 bg-card border-t border-border shadow-[0_-6px_24px_rgb(18_48_58/0.12)]">
      {open && (
        <div className="rise-in max-h-[50vh] overflow-auto border-b border-border">
          <table className="text-sm border-collapse">
            <thead>
              <tr>
                <td className="sticky left-0 bg-card" />
                {picks.map((i) => (
                  <th key={i} scope="col" className="min-w-36 px-3 pt-3 pb-1 text-left align-top font-normal">
                    <button type="button" onClick={() => onSelect(i)} className="display text-lg! text-left underline-offset-4 hover:underline">{cities[i].name}</button>
                    <span className="block text-xs text-muted-foreground">{cities[i].country}{['', ', country average prices', ', rough guess'][estimates.basis[i]]}{facts.thin[i] ? ', few price reports' : ''}</span>
                    {warningFor(i) && <span className="block text-xs font-medium text-[#a32c16]">{warningFor(i)}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ m, v, top, best }) => (
                <tr key={m.id} className="border-t border-border">
                  <th scope="row" className="sticky left-0 z-10 bg-card w-28 sm:w-44 pl-4 sm:pl-6 pr-2 py-2 text-left font-normal text-muted-foreground">{m.label}</th>
                  {v.map((x, k) => (
                    <td key={picks[k]} className="px-3 py-2 tabular-nums">
                      <span className={x === best ? 'font-semibold' : ''}>{m.id === 'total' ? rangeText({ min: estimates.min[picks[k]], max: estimates.max[picks[k]] }, (n) => formatUsd(n, currency)) : valueText(m, x, currency)}</span>
                      {m.id === 'total' && <span className="block text-xs text-muted-foreground">{VERDICT_SHORT[VERDICTS[codes[picks[k]]]]}</span>}
                      <span aria-hidden="true" className="block h-1 mt-1 rounded-full bg-muted">
                        {!Number.isNaN(x) && <span className="grow-in block h-full rounded-full" style={{ width: `${Math.max(0, (100 * x) / top)}%`, background: x === best ? 'var(--route)' : 'var(--sea)' }} />}
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="border-t border-border">
                <th scope="row" className="sticky left-0 z-10 bg-card pl-4 sm:pl-6 pr-2 py-2 text-left font-normal text-muted-foreground">How long the budget lasts</th>
                {lasts.map((n, k) => <td key={picks[k]} className="px-3 py-2 tabular-nums">{n ?? 'None'}</td>)}
              </tr>
            </tbody>
          </table>
          <p className="sticky left-0 px-4 sm:px-6 py-2 text-xs text-muted-foreground">{NOT_INCLUDED}</p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 sm:px-6 py-2">
        <ul className="flex gap-2 overflow-x-auto max-w-full py-1">
          {picks.map((i) => (
            <li key={i} className="rise-in flex items-center shrink-0 h-9 pl-3 rounded-full bg-muted text-sm">
              <Mark code={codes[i] < 4 ? codes[i] : 0} basis={estimates.basis[i]} className="size-3 mr-2" />
              {cities[i].name}
              <button type="button" onClick={() => onDrop(i)} aria-label={`Remove ${cities[i].name}`} className="grid place-items-center size-9 text-muted-foreground hover:text-foreground"><X className="size-4" /></button>
            </li>
          ))}
        </ul>
        <div className="flex flex-1 sm:flex-none sm:ml-auto gap-2">
          <button type="button" aria-expanded={open} onClick={() => onOpen(!open)} className="flex flex-1 sm:flex-none items-center justify-center gap-1.5 h-11 px-4 rounded-lg border border-border text-sm! hover:bg-accent">
            Compare <ChevronDown className={`size-4 transition-transform ${open ? '' : 'rotate-180'}`} />
          </button>
          {tour.href && (
            <Link href={tour.href} prefetch={false} className="flex flex-[1.4] sm:flex-none items-center justify-center gap-2 h-11 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium whitespace-nowrap hover:bg-primary/90">
              <Route className="size-4" /> Plan a Grand Tour
            </Link>
          )}
        </div>
        {tour.left.length > 0 && <p className="basis-full text-xs text-muted-foreground">Grand Tour covers larger cities in Europe, so {names} {tour.left.length === 1 ? 'stays' : 'stay'} behind.</p>}
      </div>
    </section>
  );
}
