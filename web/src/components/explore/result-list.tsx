'use client';

import React, { memo } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { formatUsd, type DisplayCurrency } from '@/lib/currency';
import type { CityRecord } from '@/lib/engine/types';
import { BASES, VERDICTS, type Estimates } from '@/lib/explore/compute';
import { VERDICT_SHORT } from '@/lib/verdictStyle';
import { Mark } from './mark';

interface ResultListProps {
  ids: number[];
  total: number;
  cities: readonly CityRecord[];
  codes: Uint8Array;
  estimates: Estimates;
  budgetUsd: number;
  currency: DisplayCurrency;
  selected: number;
  hrefFor: (cityId: string) => string;
  onSelect: (index: number) => void;
  onMore: () => void;
  /** Rendered under the selected row on small screens, where the map may be off screen. */
  detail: React.ReactNode;
}

const BASIS_NOTE = { city: '', country: 'country average', rough: 'rough guess' };

export const ResultList = memo(function ResultList({
  ids, total, cities, codes, estimates, budgetUsd, currency, selected, hrefFor, onSelect, onMore, detail,
}: ResultListProps) {
  return (
    <>
      <ol className="divide-y divide-border">
        {ids.map((i, rank) => {
          const city = cities[i];
          const basis = BASES[estimates.basis[i]];
          const verdict = VERDICT_SHORT[VERDICTS[codes[i]]];
          const pct = Math.round((estimates.point[i] / budgetUsd) * 100);
          return (
            <li key={city.id} className={i === selected ? 'bg-accent/60' : ''}>
              <div className="flex items-stretch">
                <button
                  type="button"
                  aria-pressed={i === selected}
                  onClick={() => onSelect(i === selected ? -1 : i)}
                  className="flex-1 min-w-0 flex items-center gap-3 pl-4 py-2.5 text-left font-normal hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--sea)]"
                >
                  <span className="w-7 text-xs text-muted-foreground tabular-nums text-right" aria-hidden="true">{rank + 1}</span>
                  <Mark code={codes[i]} basis={estimates.basis[i]} />
                  <span className="flex-1 min-w-0">
                    <span className="block truncate">
                      <span className="display text-lg tracking-normal">{city.name}</span>{' '}
                      <span className="text-sm text-muted-foreground">{city.country}</span>
                    </span>
                    <span className="block text-xs text-muted-foreground truncate">
                      {verdict}
                      {BASIS_NOTE[basis] && ` · ${BASIS_NOTE[basis]}`}
                    </span>
                  </span>
                  <span className="text-right tabular-nums shrink-0">
                    <span className="display block text-lg leading-6">
                      {basis === 'city' ? '' : '~'}{formatUsd(estimates.point[i], currency)}
                    </span>
                    <span className="block text-xs text-muted-foreground">{pct > 999 ? '999+' : pct}% of budget</span>
                  </span>
                </button>
                <Link
                  href={hrefFor(city.id)}
                  prefetch={false}
                  aria-label={`Full trip verdict for ${city.name}, ${city.country}`}
                  className="w-11 grid place-items-center text-muted-foreground hover:text-foreground hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--sea)]"
                >
                  <ChevronRight className="size-5" />
                </Link>
              </div>
              {i === selected && detail && <div className="lg:hidden px-3 pb-3">{detail}</div>}
            </li>
          );
        })}
      </ol>
      {ids.length < total && (
        <button type="button" onClick={onMore} className="w-full py-4 text-sm underline underline-offset-4 hover:bg-accent/60">
          Show more ({(total - ids.length).toLocaleString('en-GB')} left)
        </button>
      )}
    </>
  );
});
