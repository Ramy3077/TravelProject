import { addDays, nightsBetween } from '@/lib/engine/date';
import type { Tier } from '@/lib/engine/types';
import { CURRENCIES, DEFAULT_CURRENCY, isBudget, type DisplayCurrency } from '@/lib/currency';
import { MAX_NIGHTS, MAX_START, MAX_TRAVELLERS, MIN_START } from '@/lib/limits';

// The trip inputs both views keep in the URL. Parsing never throws: a bad or
// missing value becomes null and the page falls back to its default.

export interface TripParams {
  from: string;
  start: string;
  end: string;
  people: number;
  style: Tier;
  /** In `cur`, exactly as typed, so both views convert it the same way. */
  budget: number;
  cur: DisplayCurrency;
}

interface Params {
  get(key: string): string | null;
}

const TIERS: readonly Tier[] = ['budget', 'balanced', 'comfort'];

export function isRealDate(s: string | null): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}

export const isStartDate = (s: string | null): s is string => isRealDate(s) && s >= MIN_START && s <= MAX_START;

/** The end date moved, if needed, so the trip is 1 to 30 nights. */
export function clampEnd(start: string, end: string): string {
  const nights = nightsBetween(start, end);
  return addDays(start, Math.min(MAX_NIGHTS, Math.max(1, nights)));
}

const number = (s: string | null): number => (s === null || s.trim() === '' ? NaN : Number(s));
const cityId = (s: string | null): string | null => (s && /^[\w-]{1,32}$/.test(s) ? s : null);

export function parseTrip(p: Params): { [K in keyof TripParams]: TripParams[K] | null } & { to: string | null } {
  const start = isStartDate(p.get('start')) ? p.get('start')! : null;
  const end = isRealDate(p.get('end')) ? p.get('end')! : null;
  const people = number(p.get('people'));
  const budget = number(p.get('budget'));
  const style = p.get('style') as Tier;
  const cur = CURRENCIES.find((c) => c === p.get('cur')) ?? null;
  return {
    from: cityId(p.get('from')),
    to: cityId(p.get('to')),
    start,
    end: start && end ? clampEnd(start, end) : null,
    people: Number.isInteger(people) && people >= 1 && people <= MAX_TRAVELLERS ? people : null,
    style: TIERS.includes(style) ? style : null,
    budget: isBudget(budget, cur ?? DEFAULT_CURRENCY) ? budget : null,
    cur,
  };
}

export function tripQuery(t: TripParams): URLSearchParams {
  return new URLSearchParams({
    from: t.from, start: t.start, end: t.end, people: String(t.people), style: t.style, budget: String(t.budget), cur: t.cur,
  });
}

/** Link to the single-trip verdict, with every input carried over. */
export function tripHref(t: TripParams, to: string): string {
  const q = tripQuery(t);
  q.set('to', to);
  return `/?${q}`;
}

export type PageSearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Next's page prop as URLSearchParams, keeping the first of any repeated key. */
export function toParams(p: Awaited<PageSearchParams>): URLSearchParams {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) {
    const first = Array.isArray(v) ? v[0] : v;
    if (first !== undefined) q.set(k, first);
  }
  return q;
}
