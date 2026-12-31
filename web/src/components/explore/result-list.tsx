'use client';

import React, { memo } from 'react';
import { Check, Plus } from 'lucide-react';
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
  picks: ReadonlySet<number>;
  canPick: boolean;
  onPick: (index: number) => void;
  /** One more fact for a row, such as its daylight. */
  factFor: (index: number) => string;
  /** What to know before going, such as a travel warning. Empty for most. */
  warningFor: (index: number) => string;
  onSelect: (index: number) => void;
  onMore: () => void;
  /** Rendered under the selected row on small screens, where the map may be off screen. */
  detail: React.ReactNode;
}

const BASIS_NOTE = { city: '', country: 'country average', rough: 'rough guess' };

export const ResultList = memo(function ResultList({
  ids, total, cities, codes, estimates, budgetUsd, currency, selected, picks, canPick, onPick, factFor, warningFor, onSelect, onMore, detail,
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
                  id={`row-${city.id}`}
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
                      {factFor(i)} · {verdict}
                      {BASIS_NOTE[basis] && ` · ${BASIS_NOTE[basis]}`}
                    </span>
                    {warningFor(i) && <span className="block text-xs font-medium text-[#a32c16]">{warningFor(i)}</span>}
                  </span>
                  <span className="text-right tabular-nums shrink-0">
                    <span className="display block text-lg leading-6">
                      {basis === 'city' ? '' : '~'}{formatUsd(estimates.point[i], currency)}
                    </span>
                    <span className="block text-xs text-muted-foreground">{pct > 999 ? '999+' : pct}% of budget</span>
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={picks.has(i)}
                  disabled={!canPick && !picks.has(i)}
                  onClick={() => onPick(i)}
                  aria-label={`Set ${city.name}, ${city.country} aside to compare`}
                  className={`w-12 grid place-items-center hover:bg-accent/60 disabled:opacity-30 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--sea)] ${picks.has(i) ? 'text-[var(--route)]' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  {picks.has(i) ? <Check className="size-5" /> : <Plus className="size-5" />}
                </button>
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
