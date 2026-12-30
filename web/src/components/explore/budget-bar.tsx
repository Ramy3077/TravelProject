'use client';

import React, { useState } from 'react';
import { CURRENCIES, symbolOf, type DisplayCurrency } from '@/lib/currency';
import { SLIDER_STEPS, budgetAt, positionOf } from '@/lib/explore/budgetScale';
import { MAX_BUDGET } from '@/lib/limits';

/** Slider for sweeping, number box for exact amounts. */
export function BudgetBar({ budget, currency, affordable, onBudget, onCurrency }: {
  budget: number;
  currency: DisplayCurrency;
  /** Cities within budget, or null while loading. */
  affordable: number | null;
  onBudget: (v: number) => void;
  onCurrency: (c: DisplayCurrency) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const amount = `${symbolOf(currency)}${budget.toLocaleString('en-GB')}`;
  const count = affordable === null ? '' : `${affordable.toLocaleString('en-GB')} ${affordable === 1 ? 'city' : 'cities'} within budget`;
  return (
    <section aria-label="Budget" className="flex flex-wrap items-center gap-x-3 sm:gap-x-4 bg-card border border-border rounded-xl shadow-sm px-4 py-2 sm:py-3">
      <label htmlFor="budget-slider" className="sr-only sm:not-sr-only shrink-0">Total budget</label>
      <div className="flex items-center gap-1">
        <select
          aria-label="Currency"
          value={currency}
          onChange={(e) => onCurrency(e.target.value as DisplayCurrency)}
          className="h-11 px-2 bg-input-background border border-border rounded-lg"
        >
          {CURRENCIES.map((c) => (
            <option key={c} value={c}>{symbolOf(c)} {c}</option>
          ))}
        </select>
        <input
          type="number"
          inputMode="decimal"
          min={1}
          max={MAX_BUDGET}
          aria-label="Budget amount"
          value={draft ?? budget}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (n > 0 && n <= MAX_BUDGET) {
              setDraft(null);
              onBudget(n);
            } else {
              setDraft(e.target.value);
            }
          }}
          onBlur={() => setDraft(null)}
          className="h-11 w-24 px-2 text-lg font-semibold bg-input-background border border-border rounded-lg"
        />
      </div>
      <input
        id="budget-slider"
        type="range"
        min={0}
        max={SLIDER_STEPS}
        value={positionOf(budget)}
        onChange={(e) => {
          setDraft(null);
          onBudget(budgetAt(Number(e.target.value)));
        }}
        aria-valuetext={count ? `${amount}, ${count}` : amount}
        className="budget-slider order-last sm:order-none basis-full sm:basis-0 grow min-w-0"
      />
      <output htmlFor="budget-slider" className="flex-1 basis-0 sm:flex-none sm:w-48 text-sm leading-tight tabular-nums text-right text-balance">
        {count || 'Counting cities…'}
      </output>
    </section>
  );
}
