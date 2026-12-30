import { DEFAULT_CURRENCY, toUsd, type DisplayCurrency } from '@/lib/currency';
import { addDays } from '@/lib/engine/date';
import type { Tier } from '@/lib/engine/types';
import { MAX_NIGHTS } from '@/lib/limits';
import { parseTrip } from '@/lib/tripLink';
import { ALL_CARES, DEFAULT_CARES, PACES } from './objective';
import type { Variant } from './plan';
import type { Bends, Care, Pace, TourSettings } from './types';

// The whole page is a function of its URL, so a link shows a friend the same
// trip. Parsing never throws: anything odd falls back to the default.

export interface TourState {
  from: string;
  start: string;
  days: number;
  people: number;
  style: Tier;
  /** In `cur`, as typed. */
  budget: number;
  cur: DisplayCurrency;
  cares: Care[];
  pace: Pace;
  fly: boolean;
  variant: Variant;
  bends: Bends;
}

export const LONDON_ID = '1826645935';
export const MIN_DAYS = 3;
export const MAX_DAYS = MAX_NIGHTS + 1;
/** A trip can have a stop for every night, and a link must hold them all. */
const MAX_LIST = MAX_NIGHTS;
const ID = /^\d{6,12}$/;

const ids = (s: string | null): string[] => [...new Set((s ?? '').split('.').filter((x) => ID.test(x)))].slice(0, MAX_LIST);

export function parseTour(p: { get(key: string): string | null }, today: string): TourState {
  const t = parseTrip(p);
  const days = Number(p.get('days'));
  const cares = p.get('like');
  const nights: Record<string, number> = {};
  for (const part of (p.get('stay') ?? '').split('.').slice(0, MAX_LIST)) {
    const [id, n] = part.split('-');
    if (ID.test(id) && Number(n) >= 1 && Number(n) <= MAX_NIGHTS && Number.isInteger(Number(n))) nights[id] = Number(n);
  }
  const order = ids(p.get('order'));
  const variant = Number(p.get('trip')) - 1;
  const pace = p.get('pace') as Pace;
  return {
    from: t.from ?? LONDON_ID,
    start: t.start ?? addDays(today, 60),
    days: Number.isInteger(days) && days >= MIN_DAYS && days <= MAX_DAYS ? days : 14,
    people: t.people ?? 2,
    style: t.style ?? 'balanced',
    budget: t.budget ?? 3000,
    cur: t.cur ?? DEFAULT_CURRENCY,
    cares: cares === null ? DEFAULT_CARES : ALL_CARES.filter((c) => cares.split('.').includes(c)),
    pace: Object.hasOwn(PACES, pace ?? '') ? pace : 'steady',
    fly: p.get('fly') === '1',
    variant: variant === 1 || variant === 2 ? variant : 0,
    bends: { pins: ids(p.get('keep')), bans: ids(p.get('skip')), order: order.length ? order : null, nights },
  };
}

export function tourQuery(s: TourState): string {
  const q = new URLSearchParams({
    from: s.from, start: s.start, days: String(s.days), people: String(s.people), style: s.style,
    budget: String(s.budget), cur: s.cur, like: s.cares.join('.'), pace: s.pace,
  });
  if (s.fly) q.set('fly', '1');
  if (s.variant) q.set('trip', String(s.variant + 1));
  const b = s.bends;
  if (b.pins.length) q.set('keep', b.pins.join('.'));
  if (b.bans.length) q.set('skip', b.bans.join('.'));
  if (b.order) q.set('order', b.order.join('.'));
  const stay = Object.entries(b.nights);
  if (stay.length) q.set('stay', stay.map(([id, n]) => `${id}-${n}`).join('.'));
  return q.toString();
}

export function toSettings(s: TourState): TourSettings {
  return {
    originId: s.from, start: s.start, days: s.days, travellers: s.people, tier: s.style,
    budget: toUsd(s.budget, s.cur), cares: s.cares, pace: s.pace, fly: s.fly,
  };
}
