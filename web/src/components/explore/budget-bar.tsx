'use client';

import React, { memo, useState } from 'react';
import { CURRENCIES, amountProblem, isBudget, parseAmount, symbolOf, type DisplayCurrency } from '@/lib/currency';
import { SLIDER_STEPS, budgetAt, positionOf } from '@/lib/explore/budgetScale';

/** Slider for sweeping, number box for exact amounts. */
export const BudgetBar = memo(function BudgetBar({ budget, currency, affordable, onBudget, onCurrency }: {
  budget: number;
  currency: DisplayCurrency;
  /** Cities within budget, or null while loading. */
  affordable: number | null;
  onBudget: (v: number) => void;
  onCurrency: (c: DisplayCurrency) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const problem = draft === null ? null : amountProblem(draft, currency);
  const amount = `${symbolOf(currency)}${budget.toLocaleString('en-GB')}`;
  const count = affordable === null ? '' : `${affordable.toLocaleString('en-GB')} ${affordable === 1 ? 'city' : 'cities'} within budget`;
  return (
    <section aria-label="Budget" className="flex flex-wrap items-center gap-x-3 sm:gap-x-6">
      <label htmlFor="budget-slider" className="sr-only">Total budget</label>
      <div className="flex items-center gap-1">
        <select
          aria-label="Currency"
          value={currency}
          onChange={(e) => onCurrency(e.target.value as DisplayCurrency)}
          className="h-11 bg-transparent rounded-lg"
        >
          {CURRENCIES.map((c) => (
            <option key={c} value={c}>{symbolOf(c)} {c}</option>
          ))}
        </select>
        <input
          inputMode="numeric"
          aria-label="Budget amount"
          value={draft ?? budget.toLocaleString('en-GB')}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = parseAmount(e.target.value);
            if (isBudget(n, currency)) onBudget(n);
          }}
          onBlur={() => setDraft(null)}
          aria-invalid={problem !== null}
          aria-describedby="budget-problem"
          className="display h-13 w-32 sm:w-40 text-4xl! sm:text-5xl! font-semibold! bg-transparent rounded-lg"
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
        style={{ '--at': `${(100 * positionOf(budget)) / SLIDER_STEPS}%` } as React.CSSProperties}
        aria-valuetext={count ? `${amount}, ${count}` : amount}
        className="budget-slider order-last sm:order-none basis-full sm:basis-0 grow min-w-0"
      />
      <p id="budget-problem" role="status" className={problem ? 'order-last basis-full text-sm font-medium text-[var(--route)]' : 'sr-only'}>
        {problem && `${problem} Still showing ${amount}.`}
      </p>
      <output htmlFor="budget-slider" className="flex-1 basis-0 sm:flex-none sm:w-48 display text-lg sm:text-xl tabular-nums text-right text-balance">
        {count || 'Counting cities…'}
      </output>
    </section>
  );
});
