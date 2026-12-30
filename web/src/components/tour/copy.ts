import type { Care, Leg, Plan, Stop } from '@/lib/tour/types';

export const MODE_LABEL = { train: 'Train', coach: 'Coach', flight: 'Flight' } as const;

export const SERIES = [
  { key: 'travel', label: 'Travel', colour: 'var(--c-travel)' },
  { key: 'bed', label: 'Beds', colour: 'var(--c-bed)' },
  { key: 'food', label: 'Food', colour: 'var(--c-food)' },
  { key: 'around', label: 'Getting around', colour: 'var(--c-around)' },
] as const;

export const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Half-hour steps: anything finer would pretend to be a timetable. */
export function hoursText(h: number): string {
  const half = Math.round(h * 2) / 2;
  const whole = Math.floor(half);
  return `${whole}${half > whole ? '½' : ''} h`;
}

export function dateText(iso: string, withDay = false): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', timeZone: 'UTC', ...(withDay ? { weekday: 'short' } : {}),
  });
}

export function peopleText(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')} million people` : `${Math.round(n / 1000)},000 people`;
}

/** Why this city, in the fields the traveller chose, straight from the data. */
export function reasons(stop: Stop, cares: readonly Care[], money: (usd: number) => string): string {
  const c = stop.city;
  const out: string[] = [];
  if (cares.includes('big') || cares.includes('small')) out.push(peopleText(c.population));
  if (cares.includes('sea')) out.push(c.coastKm <= 10 ? 'on the coast' : `${c.coastKm} km from the sea`);
  if (cares.includes('value')) out.push(`about ${money(c.perDay)} a day each`);
  if (cares.includes('south') || cares.includes('north')) out.push(`${Math.round(c.lat)}° north`);
  return out.join(', ');
}

export const legText = (l: Leg, money: (usd: number) => string): string => `${MODE_LABEL[l.mode]}, about ${hoursText(l.hours)}, ${money(l.cost.point)}`;

export function totals(plan: Plan): Record<(typeof SERIES)[number]['key'], number> {
  const sum = (f: (s: Stop) => number) => plan.stops.reduce((n, s) => n + f(s), 0);
  return {
    travel: plan.legs.reduce((n, l) => n + l.cost.point, 0),
    bed: sum((s) => s.accommodation.point),
    food: sum((s) => s.food.point),
    around: sum((s) => s.localTransport.point),
  };
}
