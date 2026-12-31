'use client';

import React from 'react';
import { ChevronRight } from 'lucide-react';
import type { Lever } from '@/lib/api/tripApi';
import { VERDICT_SHORT, rangeText } from '@/lib/verdictStyle';
import { formatUsd, type DisplayCurrency } from '@/lib/currency';


interface WhatToCutProps {
  levers: Lever[];
  onApply: (lever: Lever) => void;
  currency: DisplayCurrency;
}

export function WhatToCut({ levers, onApply, currency }: WhatToCutProps) {
  const fmt = (n: number) => formatUsd(n, currency);
  if (levers.length === 0) return null;

  return (
    <div className="space-y-3">
      <h3 className="display text-2xl!">Ways to bring it down</h3>
      <ul>
        {levers.map((lever, i) => (
          <li key={`${lever.kind}-${i}`}>
            <button
              type="button"
              onClick={() => onApply(lever)}
              className="w-full text-left flex items-center gap-3 py-3 min-h-14 border-t border-border hover:bg-accent transition-colors"
            >
              <div className="flex-1 min-w-0">
                <div className="text-foreground">{lever.label}</div>
              </div>
              <span className="text-right shrink-0">
                <span className="display block text-lg text-foreground whitespace-nowrap">{rangeText(lever.resultingTotal, fmt)}</span>
                <span className="block text-xs text-muted-foreground">{VERDICT_SHORT[lever.resultingVerdict]}</span>
              </span>
              <ChevronRight className="size-4 text-muted-foreground shrink-0" />
            </button>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">Tap a suggestion to apply it and recalculate.</p>
    </div>
  );
}
