'use client';

import React from 'react';
import { Plane, Hotel, Utensils, Bus } from 'lucide-react';
import type { EstimateResult } from '@/lib/api/tripApi';
import { formatUsd, type DisplayCurrency } from '@/lib/currency';
import { BED_ERROR, CONFIDENCE_STYLE, livingCostNote } from '@/lib/verdictStyle';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function TripCostBreakdown({ estimate, destination, currency }: {
  estimate: EstimateResult;
  destination: string;
  currency: DisplayCurrency;
}) {
  const fmt = (n: number) => formatUsd(n, currency);
  const { breakdown, factors, metadata, nights, days } = estimate;

  const sections = [
    { icon: Plane, label: 'Transport', cost: breakdown.transport, colour: '#d63f23' },
    { icon: Hotel, label: 'Accommodation', cost: breakdown.accommodation, colour: '#2f6277' },
    { icon: Utensils, label: 'Food & dining', cost: breakdown.food, colour: '#dba53f' },
    { icon: Bus, label: 'Getting around', cost: breakdown.localTransport, colour: '#8fb3a4' },
  ];
  const most = Math.max(...sections.map((s) => s.cost.point));

  const season = factors.seasonality;
  const seasonNote = `${MONTHS[season.month - 1]} is ${season.label} season`;

  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h3 className="display text-2xl!">Where it goes</h3>
        <span className="text-sm text-muted-foreground">
          {nights} {nights === 1 ? 'night' : 'nights'}, {days} days
        </span>
      </div>

      <ul>
        {sections.map(({ icon: Icon, label, cost, colour }) => {
          const conf = CONFIDENCE_STYLE[cost.confidence];
          return (
            <li key={label} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-3 py-3 border-t border-border">
              <Icon className="size-5 text-muted-foreground" aria-hidden />
              <span className="font-medium">
                {label} <span className={`ml-1 text-xs font-normal px-1.5 py-0.5 rounded border whitespace-nowrap ${conf.color}`}>{conf.label}<span> confidence</span></span>
              </span>
              <span className="display text-xl tabular-nums text-right">{fmt(cost.point)}</span>
              <span className="col-start-2 h-1.5 rounded-full transition-all duration-700" style={{ width: `${(100 * cost.point) / most}%`, background: colour }} aria-hidden />
              <span className="text-sm text-muted-foreground tabular-nums text-right">{fmt(cost.min)} to {fmt(cost.max)}</span>
            </li>
          );
        })}
      </ul>

      <div className="pt-4 border-t border-border space-y-1.5 text-xs text-muted-foreground">
        <p>{livingCostNote(destination, factors)}</p>
        <p>The bed is worked out from local rents, so it is the figure to check first: {BED_ERROR}</p>
        <p>
          {seasonNote} · transport is modelled, not a live quote.
        </p>
        <p>
          {metadata.dataSource}. Estimates only. Actual prices vary with availability, season, and how you book.
        </p>
        <p className="">
          Data: SimpleMaps WorldCities · OurAirports · Numbeo-derived cost of living ({metadata.dataVintage}) ·
          World Bank CPI.
        </p>
      </div>
    </section>
  );
}
