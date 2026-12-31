'use client';

import { useState } from 'react';
import { CityAutocomplete } from '@/components/city-autocomplete';
import type { City } from '@/lib/api/tripApi';
import { CURRENCIES, amountProblem, convertBudget, isBudget, parseAmount, symbolOf } from '@/lib/currency';
import { MAX_START, MAX_TRAVELLERS } from '@/lib/limits';
import { ALL_CARES, CARES, PACES } from '@/lib/tour/objective';
import type { Care, Pace } from '@/lib/tour/types';
import { MAX_DAYS, MIN_DAYS, type TourState } from '@/lib/tour/urlState';
import { isStartDate } from '@/lib/tripLink';
import type { Tier } from '@/lib/engine/types';

const STYLES: [Tier, string][] = [['budget', 'Budget'], ['balanced', 'Balanced'], ['comfort', 'Comfort']];

function Choice<T extends string>({ legend, name, options, value, onChange }: {
  legend: string; name: string; options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void;
}) {
  return (
    <fieldset className="t-choice">
      <legend>{legend}</legend>
      <div>
        {options.map(([v, label]) => (
          <label key={v}><input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} /><span>{label}</span></label>
        ))}
      </div>
    </fieldset>
  );
}

function Counter({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="t-counter" role="group" aria-label={label}>
      <span>{label}</span>
      <div>
        <button type="button" aria-label={`Fewer ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
        <output aria-live="polite">{value}</output>
        <button type="button" aria-label={`More ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
      </div>
    </div>
  );
}

/** Slider position to money: even steps feel right from a weekend to a month. */
const LOW = 300;
const HIGH = 15_000;
const toMoney = (t: number): number => {
  const v = LOW * (HIGH / LOW) ** (t / 100);
  const step = v < 2000 ? 50 : v < 6000 ? 100 : 250;
  return Math.round(v / step) * step;
};
const toSlide = (v: number): number => (100 * Math.log(Math.min(HIGH, Math.max(LOW, v)) / LOW)) / Math.log(HIGH / LOW);

export function BudgetControl({ state, onChange }: { state: TourState; onChange: (patch: Partial<TourState>) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const problem = draft === null ? null : amountProblem(draft, state.cur);
  return (
    <div className="t-budget">
      <label htmlFor="t-budget">Budget for everyone</label>
      <div className="t-budget-field">
        <span aria-hidden>{symbolOf(state.cur)}</span>
        <input
          id="t-budget"
          inputMode="numeric"
          value={draft ?? state.budget.toLocaleString('en-GB')}
          onChange={(e) => {
            const text = e.target.value;
            setDraft(text);
            const n = parseAmount(text);
            if (isBudget(n, state.cur)) onChange({ budget: n });
          }}
          onBlur={() => setDraft(null)}
          aria-invalid={problem !== null}
          aria-describedby="t-budget-problem"
        />
        <select aria-label="Currency" value={state.cur} onChange={(e) => {
          const cur = e.target.value as TourState['cur'];
          onChange({ cur, budget: convertBudget(state.budget, state.cur, cur) });
        }}>
          {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>
      <p id="t-budget-problem" role="status" className="t-problem">{problem && `${problem} Still using ${symbolOf(state.cur)}${state.budget.toLocaleString('en-GB')}.`}</p>
      <input
        type="range"
        className="budget-slider"
        min={0}
        max={100}
        step={0.5}
        value={toSlide(state.budget)}
        style={{ '--at': `${toSlide(state.budget)}%` } as React.CSSProperties}
        aria-label="Budget"
        aria-valuetext={`${symbolOf(state.cur)}${state.budget.toLocaleString('en-GB')}`}
        onChange={(e) => onChange({ budget: toMoney(Number(e.target.value)) })}
        onKeyDown={(e) => {
          // One key press moves one round step, wherever the slider is.
          const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
          if (!by) return;
          e.preventDefault();
          const step = state.budget < 2000 ? 50 : state.budget < 6000 ? 100 : 250;
          onChange({ budget: Math.min(HIGH, Math.max(LOW, Math.round(state.budget / step + by) * step)) });
        }}
      />
    </div>
  );
}

export function Brief({ state, origin, today, onOrigin, onChange }: {
  state: TourState;
  origin: City | null;
  today: string;
  onOrigin: (c: City | null) => void;
  onChange: (patch: Partial<TourState>) => void;
}) {
  const toggle = (c: Care) => onChange({ cares: state.cares.includes(c) ? state.cares.filter((x) => x !== c) : ALL_CARES.filter((x) => x === c || state.cares.includes(x)) });
  return (
    <div className="t-brief">
      <CityAutocomplete id="t-from" label="Start and finish in" value={origin} onChange={onOrigin} />
      <div className="t-row">
        <div className="t-date">
          <label htmlFor="t-start">Leaving</label>
          <input id="t-start" type="date" defaultValue={state.start} min={today} max={MAX_START} onChange={(e) => {
            const v = e.target.value;
            if (isStartDate(v)) onChange({ start: v });
          }} />
        </div>
        <Counter label="Days" value={state.days} min={MIN_DAYS} max={MAX_DAYS} onChange={(days) => onChange({ days })} />
      </div>
      <Counter label="Travellers" value={state.people} min={1} max={MAX_TRAVELLERS} onChange={(people) => onChange({ people })} />
      <fieldset className="t-cares">
        <legend>What makes a city worth it to you?</legend>
        <div>
          {ALL_CARES.map((c) => (
            <label key={c} title={`Measured by ${CARES[c].measure}`}><input type="checkbox" checked={state.cares.includes(c)} onChange={() => toggle(c)} /><span>{CARES[c].label}</span></label>
          ))}
        </div>
        <p>{state.cares.length === 0 ? 'With nothing chosen every city counts the same, so you get the easiest route.' : `Measured by ${state.cares.map((c) => CARES[c].measure.split(':')[0]).join('; ')}. Well-known places count for more, judged by how early map makers name them and by their World Heritage sites. We hold no ratings.`}</p>
      </fieldset>
      <Choice<Pace> legend="Pace" name="pace" value={state.pace} onChange={(pace) => onChange({ pace })} options={(Object.keys(PACES) as Pace[]).map((p) => [p, PACES[p].label] as const)} />
      <Choice<Tier> legend="Style" name="style" value={state.style} onChange={(style) => onChange({ style })} options={STYLES} />
      <label className="t-switch"><input type="checkbox" checked={state.fly} onChange={(e) => onChange({ fly: e.target.checked })} /><span>Allow flights between cities</span></label>
    </div>
  );
}
