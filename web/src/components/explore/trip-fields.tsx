'use client';

import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { CityAutocomplete } from '@/components/city-autocomplete';
import { addDays, nightsBetween } from '@/lib/engine/date';
import type { Tier } from '@/lib/engine/types';
import type { City } from '@/lib/api/tripApi';
import { MAX_NIGHTS, MAX_TRAVELLERS } from '@/lib/limits';
import { clampEnd, isRealDate, type TripParams } from '@/lib/tripLink';

const STYLES: [Tier, string][] = [['budget', 'Budget'], ['balanced', 'Balanced'], ['comfort', 'Comfort']];
const field = 'w-full h-12 px-3 bg-input-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/20';

const day = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** A date input that holds half-typed values itself and only reports real dates. */
function DateField({ id, label, value, min, max, onCommit }: {
  id: string; label: string; value: string; min?: string; max?: string; onCommit: (v: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block">{label}</label>
      <input
        id={id}
        type="date"
        className={field}
        value={draft ?? value}
        min={min}
        max={max}
        onChange={(e) => {
          const v = e.target.value;
          // Typing a year passes through 0002, 0020, 0202: wait for a full one.
          if (isRealDate(v) && v >= '2020-01-01' && v < '2100-01-01') {
            setDraft(null);
            onCommit(v);
          } else {
            setDraft(v);
          }
        }}
        onBlur={() => setDraft(null)}
      />
    </div>
  );
}

export function TripFields({ trip, origin, onChange }: {
  trip: TripParams;
  origin: City | null;
  onChange: (patch: Partial<TripParams>) => void;
}) {
  const [open, setOpen] = useState(false);
  const nights = nightsBetween(trip.start, trip.end);
  return (
    <section aria-label="Your trip" className="bg-card border border-border rounded-xl shadow-sm">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="trip-fields"
        onClick={() => setOpen((o) => !o)}
        className="lg:hidden w-full flex items-center gap-3 p-4 text-left"
      >
        <span className="flex-1 min-w-0">
          <span className="block font-medium truncate">From {origin?.name ?? '…'}</span>
          <span className="block text-sm font-normal text-muted-foreground">
            {day(trip.start)} – {day(trip.end)} · {trip.people} {trip.people === 1 ? 'person' : 'people'} ·{' '}
            {STYLES.find(([v]) => v === trip.style)![1]}
          </span>
        </span>
        <span className="text-sm underline underline-offset-4">{open ? 'Done' : 'Edit trip'}</span>
        <ChevronDown className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      <div
        id="trip-fields"
        className={`${open ? 'grid' : 'hidden'} lg:grid grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_0.8fr_1.6fr] gap-4 p-4 pt-0 lg:pt-4`}
      >
        <div className="col-span-2 lg:col-span-1">
          <CityAutocomplete
            key={origin?.id ?? 'none'}
            id="from"
            label="Travelling from"
            value={origin}
            onChange={(c) => c && onChange({ from: c.id })}
            placeholder="Your city"
          />
        </div>
        <DateField
          id="start" label="Leaving" value={trip.start}
          onCommit={(start) => onChange({ start, end: addDays(start, nights) })}
        />
        <DateField
          id="end" label={`Back (${nights} night${nights === 1 ? '' : 's'})`} value={trip.end}
          min={addDays(trip.start, 1)} max={addDays(trip.start, MAX_NIGHTS)}
          onCommit={(end) => onChange({ end: clampEnd(trip.start, end) })}
        />
        <div className="space-y-2 col-span-2 lg:col-span-1">
          <label htmlFor="people" className="block">Travellers</label>
          <select id="people" className={field} value={trip.people} onChange={(e) => onChange({ people: Number(e.target.value) })}>
            {Array.from({ length: MAX_TRAVELLERS }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        </div>
        <fieldset className="space-y-2 col-span-2 lg:col-span-1">
          <legend className="font-medium">Travel style</legend>
          <div className="grid grid-cols-3 gap-1 h-12 p-1 bg-input-background border border-border rounded-lg">
            {STYLES.map(([value, name]) => (
              <label
                key={value}
                className="grid place-items-center rounded-md text-sm cursor-pointer has-checked:bg-card has-checked:shadow-sm has-focus-visible:ring-2 has-focus-visible:ring-blue-600"
              >
                <input type="radio" name="style" className="sr-only" checked={trip.style === value} onChange={() => onChange({ style: value })} />
                {name}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
    </section>
  );
}
