'use client';

import type { AffordResult } from '@/lib/api/tripApi';
import { formatUsd, type DisplayCurrency } from '@/lib/currency';
import { CAVEAT_LABELS, VERDICT_COLOURS, VERDICT_LABELS, NOT_INCLUDED } from '@/lib/verdictStyle';

/** The answer first, then the range it rests on, drawn against the budget. */
export function AffordabilityVerdict({ result, currency, trip }: {
  result: AffordResult;
  currency: DisplayCurrency;
  trip?: { origin: string; destination: string; travellers: number } | null;
}) {
  const fmt = (n: number) => formatUsd(n, currency);
  const { total } = result.estimate.breakdown;
  const { nights } = result.estimate;
  const over = result.headroom < 0;
  const label = result.caveat ? CAVEAT_LABELS[result.caveat] : VERDICT_LABELS[result.verdict];
  const share = (n: number) => Math.round((n / result.budget) * 100);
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
        <h2 className="display verdict-in text-5xl! sm:text-6xl! mt-1 text-balance">{label}</h2>
        <p className="mt-3 text-lg">
          About <strong className="font-semibold">{fmt(total.point)}</strong>,{' '}
          {over ? `${fmt(Math.abs(result.headroom))} over your budget` : `${fmt(result.headroom)} to spare`}. Could run from{' '}
          {fmt(total.min)} to {fmt(total.max)}.
        </p>
        <p className="mt-1 text-sm text-muted-foreground">{NOT_INCLUDED}</p>
      </div>

      <div className="relative h-20" aria-hidden="true">
        <div className="absolute inset-x-0 top-9 h-0.5 bg-[#c3d0cc]" />
        <div className="absolute top-7 h-4.5 rounded-full opacity-35 transition-all duration-700" style={{ left: at(total.min), width: at(total.max - total.min), background: colour }} />
        <div className="absolute top-6 size-6.5 -translate-x-1/2 rounded-full border-4 border-card shadow transition-all duration-700" style={{ left: at(total.point), background: colour }} />
        <div className="absolute top-5 h-8.5 w-0.5 bg-foreground transition-all duration-700" style={{ left: at(result.budget) }} />
        <span className="absolute top-14 -translate-x-full text-sm font-semibold whitespace-nowrap transition-all duration-700" style={{ left: at(result.budget) }}>Budget {fmt(result.budget)}</span>
        <span className="absolute top-0 -translate-x-1/2 text-sm text-muted-foreground whitespace-nowrap transition-all duration-700" style={{ left: `clamp(3rem, ${at(total.point)}, calc(100% - 3rem))` }}>Typical {fmt(total.point)}</span>
      </div>

      <p className="text-sm text-muted-foreground">
        How we decided: the verdict uses the typical cost, which is {share(total.point)}% of your budget. The high end of the
        range is {share(total.max)}%.
        {result.maxAffordableDays != null && (
          <> On {fmt(result.budget)} you could afford about <strong className="text-foreground font-semibold">{result.maxAffordableDays} days</strong> at this destination and style.</>
        )}
      </p>
    </div>
  );
}
