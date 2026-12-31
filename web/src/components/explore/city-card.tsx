import React from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Plus, X } from 'lucide-react';
import { formatUsd, type DisplayCurrency } from '@/lib/currency';
import { caveatFor, verdictFor } from '@/lib/engine/afford';
import { monthOf } from '@/lib/engine/date';
import { estimateTrip } from '@/lib/engine/estimate';
import type { CityRecord } from '@/lib/engine/types';
import { heritageText, hoursText, MONTHS, whyThisMuch, yearOf } from '@/lib/explore/cityView';
import { weatherText } from '@/lib/explore/climate';
import { middleOf } from '@/lib/explore/daylight';
import { BASES, VERDICTS, basisOf, type TripInput } from '@/lib/explore/compute';
import type { ExploreDataset } from '@/lib/explore/dataset';
import { adviceFor, airText, dateText, staleDays } from '@/lib/explore/advice';
import { BED_ERROR, CAVEAT_LABELS, CONFIDENCE_STYLE, NOT_INCLUDED, VERDICT_LABELS, livingCostNote } from '@/lib/verdictStyle';
import { Mark } from './mark';

const PARTS = [
  ['transport', 'Getting there', '#2f6277'],
  ['accommodation', 'Bed', '#dba53f'],
  ['food', 'Food', '#8a5a83'],
  ['localTransport', 'Getting around', '#7fa898'],
] as const;

interface CityCardProps {
  city: CityRecord;
  index: number;
  input: TripInput;
  budgetUsd: number;
  currency: DisplayCurrency;
  dataset: ExploreDataset;
  /** What a day costs in every city, to place this one among them. */
  allDays: Float64Array;
  today: string;
  /** Name of the city the trip starts from. */
  origin: string;
  href: string;
  picked: boolean;
  /** False when the comparison is full. */
  canPick: boolean;
  onPick: () => void;
  onMonth: (month: number) => void;
  onClose: () => void;
}

/** One city's number taken apart: the verdict, what it is made of, why, and when it changes. */
export function CityCard({ city, index, input, budgetUsd, currency, dataset, allDays, today, origin, href, picked, canPick, onPick, onMonth, onClose }: CityCardProps) {
  const fmt = (n: number) => formatUsd(n, currency);
  const estimate = estimateTrip({ ...input, destinationCityId: city.id }, dataset.ctx);
  const { breakdown: b, factors } = estimate;
  const verdict = verdictFor(b.total.point, budgetUsd);
  const caveat = caveatFor(verdict, b.total.max, budgetUsd);
  const headroom = Math.round(budgetUsd - b.total.point);
  const end = Math.max(b.total.max, Math.min(budgetUsd, b.total.max * 2)) * 1.04;
  const at = (n: number) => `${(100 * n) / end}%`;
  const { climate } = dataset.facts;
  const year = yearOf(input, city.id, dataset.ctx, today, climate?.at[index]);
  const dearest = Math.max(...year.map((m) => m.total));
  // The weather is that of the month the middle of the trip is in, as on the map.
  const middle = monthOf(middleOf(input.startDate, input.endDate)) - 1;
  const now = year.find((m) => m.current)!;
  const advice = adviceFor(dataset.facts.advice, city);
  const { fetched } = dataset.facts.advice;
  const stale = staleDays(fetched, today);

  return (
    <div className="bg-card p-4 space-y-4 text-sm">
      <div className="flex items-start gap-3">
        <Mark code={VERDICTS.indexOf(verdict)} basis={BASES.indexOf(basisOf(factors))} className="size-5 mt-0.5" />
        <div className="flex-1 min-w-0">
          <h3 className="display text-2xl!">
            {city.name}, <span className="font-normal text-muted-foreground">{city.country}</span>
          </h3>
          <p className="font-medium">{caveat ? CAVEAT_LABELS[caveat] : VERDICT_LABELS[verdict]}</p>
        </div>
        <button id="close-city" type="button" onClick={onClose} aria-label={`Close ${city.name}`} className="-m-2 p-3 rounded-lg text-muted-foreground hover:text-foreground">
          <X className="size-5" />
        </button>
      </div>

      <div className={advice.level === 'none' ? 'text-muted-foreground' : 'border-l-4 border-[var(--route)] pl-3'}>
        <p className={advice.level === 'none' ? '' : 'font-medium'}>{advice.text}</p>
        <p className="text-xs text-muted-foreground">
          As fetched on {dateText(fetched)}{stale !== null && <strong className="text-foreground">, {stale} days ago, so it may have changed</strong>}.{' '}
          <a className="underline underline-offset-2" href={advice.url} target="_blank" rel="noreferrer">Official advice{advice.level === 'unchecked' ? '' : ` for ${city.country}`}</a>
        </p>
      </div>

      <div>
        <p>
          <span className="display text-2xl">about {fmt(b.total.point)}</span>{' '}
          <span className="text-muted-foreground">could run from {fmt(b.total.min)} to {fmt(b.total.max)}</span>
        </p>
        <p className="text-xs text-muted-foreground">{NOT_INCLUDED}</p>
        <div aria-hidden="true" key={city.id} className="relative mt-3 mb-6 h-5">
          <div className="grow-in absolute inset-y-0 left-0 flex gap-px" style={{ width: at(b.total.point) }}>
            {PARTS.map(([k, , colour]) => <span key={k} style={{ flexGrow: b[k].point, background: colour }} />)}
          </div>
          <span className="absolute top-1/2 h-0.5 -translate-y-1/2 bg-[var(--ink)]" style={{ left: at(b.total.min), width: at(b.total.max - b.total.min) }} />
          {budgetUsd <= end && (
            <span className="absolute -top-1.5 -bottom-1.5 w-0.5 bg-[var(--route)]" style={{ left: at(budgetUsd) }}>
              <span className="absolute top-full right-0 text-xs font-medium text-[var(--route)] whitespace-nowrap">budget {fmt(budgetUsd)}</span>
            </span>
          )}
        </div>
        <p className="font-medium">{fmt(Math.abs(headroom))} {headroom < 0 ? 'over budget' : 'to spare'}</p>
      </div>

      <table className="w-full">
        <caption className="sr-only">Estimated cost by category</caption>
        <tbody>
          {PARTS.map(([k, name, colour]) => (
            <tr key={k}>
              <th scope="row" className="text-left font-normal py-0.5">
                <span aria-hidden="true" className="inline-block size-2.5 mr-2 rounded-[2px]" style={{ background: colour }} />{name}
              </th>
              <td className="text-right tabular-nums py-0.5">{fmt(b[k].point)}</td>
              <td className="text-right py-0.5 w-20">
                <span className={`text-xs px-1.5 py-0.5 rounded border ${CONFIDENCE_STYLE[b[k].confidence].color}`}>
                  {CONFIDENCE_STYLE[b[k].confidence].label}
                  <span className="sr-only"> confidence</span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {dataset.facts.thin[index] === 1 && (
        <p className="border-l-2 border-[var(--route)] pl-3">
          <strong>Few people reported these prices.</strong> The source says {city.name} needs more contributors, so the real cost could be well outside the range.
        </p>
      )}

      <section>
        <h4 className="text-sm! font-semibold!">Why this much</h4>
        <ul className="mt-1 space-y-1.5">
          {whyThisMuch(estimate, input.travellers, budgetUsd, allDays, currency).map((line) => <li key={line}>{line}</li>)}
          <li>{airText(dataset.facts, index, city.name, origin)}</li>
          <li className="text-muted-foreground">{livingCostNote(city.name, factors)} The bed is worked out from local rents, so check it first: {BED_ERROR}</li>
        </ul>
      </section>

      {climate && (
        <section>
          <h4 className="text-sm! font-semibold!">The weather</h4>
          <div className="mt-1 space-y-1.5">
            {weatherText(climate.at[index], MONTHS[middle], middle, city.name, climate.period).map((line, k) => <p key={line} className={k ? 'text-muted-foreground' : ''}>{line}</p>)}
          </div>
        </section>
      )}

      <section>
        <h4 className="text-sm! font-semibold!">Through the year</h4>
        <p className="text-muted-foreground">
          {MONTHS[now.month - 1]}: about {fmt(now.total)}, {hoursText(now.light)}{now.light > 0 && now.light < 24 ? ' of daylight' : ''}. Pick a month to move the trip.
        </p>
        <div className="grid grid-cols-12 gap-0.5 mt-2">
          {year.map((m) => (
            <button
              key={m.month} type="button" aria-pressed={m.current} onClick={() => onMonth(m.month)}
              aria-label={`${MONTHS[m.month - 1]}: about ${fmt(m.total)}, daylight ${hoursText(m.light)}${m.warm === null ? '' : `, highs near ${m.warm} degrees, ${m.wet} wet days`}`}
              className="flex flex-col items-center gap-1 pt-1 rounded hover:bg-accent text-xs!"
            >
              <span aria-hidden="true" className="flex items-end h-12 w-full px-0.5">
                <span className="w-full rounded-t-[2px]" style={{ height: `${(100 * m.total) / dearest}%`, background: m.current ? 'var(--ink)' : '#a9bcb8' }} />
              </span>
              <span aria-hidden="true" className={m.current ? 'font-semibold' : 'font-normal'}>{MONTHS[m.month - 1][0]}</span>
              {m.warm !== null && <span aria-hidden="true" className="tabular-nums font-normal text-muted-foreground">{m.warm}°</span>}
              <span aria-hidden="true" className="h-1 rounded-full bg-[#e0a21b] mb-1" style={{ width: `${(100 * m.light) / 24}%` }} />
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground mt-1">Bars: trip cost. Yellow lines: hours of daylight.{now.warm !== null && ' Degrees: average daily high.'}</p>
      </section>

      <p>{heritageText(dataset.facts, index)}</p>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button" onClick={onPick} aria-pressed={picked} disabled={!picked && !canPick}
          className="flex items-center justify-center gap-2 min-h-11 px-2 rounded-lg border border-[var(--ink)] text-sm! hover:bg-accent disabled:opacity-50"
        >
          {picked ? <Check className="size-4" /> : <Plus className="size-4" />} {picked ? 'Set aside' : canPick ? 'Set aside' : 'Six already'}
        </button>
        <Link href={href} prefetch={false} className="flex items-center justify-center gap-2 min-h-11 px-2 rounded-lg bg-primary text-primary-foreground font-medium hover:bg-primary/90">
          Full verdict <ArrowRight className="size-4" />
        </Link>
      </div>
    </div>
  );
}
