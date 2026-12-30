import React from 'react';
import Link from 'next/link';
import { ArrowRight, X } from 'lucide-react';
import { formatUsd, type DisplayCurrency } from '@/lib/currency';
import { caveatFor, verdictFor } from '@/lib/engine/afford';
import { estimateTrip } from '@/lib/engine/estimate';
import type { CityRecord, DataContext } from '@/lib/engine/types';
import { BASES, VERDICTS, basisOf, type TripInput } from '@/lib/explore/compute';
import { CAVEAT_LABELS, CONFIDENCE_STYLE, VERDICT_LABELS, livingCostNote } from '@/lib/verdictStyle';
import { Mark } from './mark';

interface CityCardProps {
  city: CityRecord;
  input: TripInput;
  budgetUsd: number;
  currency: DisplayCurrency;
  ctx: DataContext;
  href: string;
  onClose: () => void;
}

/** Verdict, breakdown and confidence for one city, with the way through to the full trip page. */
export function CityCard({ city, input, budgetUsd, currency, ctx, href, onClose }: CityCardProps) {
  const fmt = (n: number) => formatUsd(n, currency);
  const { breakdown: b, factors } = estimateTrip({ ...input, destinationCityId: city.id }, ctx);
  const verdict = verdictFor(b.total.point, budgetUsd);
  const caveat = caveatFor(verdict, b.total.max, budgetUsd);
  const headroom = Math.round(budgetUsd - b.total.point);
  const lines = [
    ['Transport', b.transport],
    ['Stay', b.accommodation],
    ['Food', b.food],
    ['Getting around', b.localTransport],
  ] as const;

  return (
    <div className="bg-card border border-border rounded-xl shadow-lg p-4 space-y-3 text-sm">
      <div className="flex items-start gap-3">
        <Mark code={VERDICTS.indexOf(verdict)} basis={BASES.indexOf(basisOf(factors))} className="size-5 mt-0.5" />
        <div className="flex-1 min-w-0">
          <h3 className="text-base font-semibold leading-tight">
            {city.name}, <span className="font-normal text-muted-foreground">{city.country}</span>
          </h3>
          <p className="font-medium">{caveat ? CAVEAT_LABELS[caveat] : VERDICT_LABELS[verdict]}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={`Close ${city.name}`} className="-m-2 p-3 rounded-lg text-muted-foreground hover:text-foreground">
          <X className="size-4" />
        </button>
      </div>
      <p>
        <span className="text-lg font-semibold">{fmt(b.total.min)} – {fmt(b.total.max)}</span>{' '}
        <span className="text-muted-foreground">
          · typical {fmt(b.total.point)}, {fmt(Math.abs(headroom))} {headroom < 0 ? 'over' : 'to spare'}
        </span>
      </p>
      <table className="w-full">
        <caption className="sr-only">Estimated cost by category</caption>
        <tbody>
          {lines.map(([name, range]) => (
            <tr key={name}>
              <th scope="row" className="text-left font-normal py-0.5">{name}</th>
              <td className="text-right tabular-nums py-0.5">{fmt(range.point)}</td>
              <td className="text-right py-0.5 w-32">
                <span className={`text-xs px-1.5 py-0.5 rounded border ${CONFIDENCE_STYLE[range.confidence].color}`}>
                  {CONFIDENCE_STYLE[range.confidence].label}
                  <span className="sr-only"> confidence</span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted-foreground">
        {livingCostNote(city.name, factors)}{' '}
        {factors.distanceKm.toLocaleString('en-GB')} km away, {factors.seasonality.label === 'off' ? 'off-peak' : factors.seasonality.label} season.
        Safety, visas and real routes are not checked.
      </p>
      <Link href={href} prefetch={false} className="flex items-center justify-center gap-2 w-full py-2.5 rounded-lg bg-primary text-primary-foreground font-medium hover:bg-primary/90">
        See the full trip verdict <ArrowRight className="size-4" />
      </Link>
    </div>
  );
}
