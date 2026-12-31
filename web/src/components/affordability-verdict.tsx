'use client';

import type { AffordResult } from '@/lib/api/tripApi';
import { formatUsd, type DisplayCurrency } from '@/lib/currency';
import { VERDICT_COLOURS, NOT_INCLUDED, daysText, rangeText, verdictReason, verdictTitle } from '@/lib/verdictStyle';
import { AdviceNote } from './advice-note';

/** The answer first, then the range it rests on, drawn against the budget. */
export function AffordabilityVerdict({ result, currency, trip, today }: {
  result: AffordResult;
  currency: DisplayCurrency;
  today: string;
  trip?: { origin: string; destination: string; travellers: number } | null;
}) {
  const fmt = (n: number) => formatUsd(n, currency);
  const { total } = result.estimate.breakdown;
  const { nights } = result.estimate;
  const { place } = result;
  const days = daysText(result.maxAffordableDays, result.typicalAffordableDays);
  // The scale runs to whichever is dearer, the budget or the top of the range.
  const end = Math.max(result.budget, total.max) * 1.04;
  const at = (n: number) => `${(100 * n) / end}%`;
  const colour = VERDICT_COLOURS[result.verdict];

  return (
    <div className="space-y-6">
      <div>
        {trip && (
          <p className="text-muted-foreground">
            {trip.origin} to {trip.destination}, {nights} night{nights === 1 ? '' : 's'}, {trip.travellers} traveller
            {trip.travellers === 1 ? '' : 's'}
          </p>
        )}
        {/* A warning comes before the money. */}
        {place.advice.level !== 'none' && <div className="my-4"><AdviceNote advice={place.advice} fetched={place.fetched} today={today} /></div>}
        <h2 className="display verdict-in text-5xl! sm:text-6xl! mt-1 text-balance">{verdictTitle(result.verdict, place.advice.level !== 'none')}</h2>
        <p className="mt-3 text-lg">
          <strong className="font-semibold">{rangeText(total, fmt)}</strong>. {verdictReason(result.verdict, total, result.budget, fmt)}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">{NOT_INCLUDED}</p>
        {place.bed && <p className="mt-3 border-l-4 border-[var(--route)] pl-3 text-sm"><strong>{place.bed}</strong></p>}
        {place.advice.level === 'none' && <div className="mt-3"><AdviceNote advice={place.advice} fetched={place.fetched} today={today} /></div>}
      </div>

      <div className="relative h-20" aria-hidden="true">
        <div className="absolute inset-x-0 top-9 h-0.5 bg-[#c3d0cc]" />
        <div className="absolute top-7 h-4.5 rounded-full opacity-70 transition-all duration-700" style={{ left: at(total.min), width: at(total.max - total.min), background: colour }} />
        <div className="absolute top-5 h-8.5 w-0.5 bg-foreground transition-all duration-700" style={{ left: at(result.budget) }} />
        <span className="absolute top-14 -translate-x-full text-sm font-semibold whitespace-nowrap transition-all duration-700" style={{ left: at(result.budget) }}>Budget {fmt(result.budget)}</span>
      </div>

      <p className="text-sm text-muted-foreground">
        A trip fits only when the top of its range does.{days && <> On {fmt(result.budget)} the money would last <strong className="text-foreground font-semibold">{days}</strong> here in this style.</>} {place.air}
      </p>
    </div>
  );
}
