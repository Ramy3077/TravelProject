import { haversineKm } from '@/lib/engine/distance';
import { LINE_NAMES, rangeText } from '@/lib/verdictStyle';
import type { Care, Leg, Plan, Stop } from '@/lib/tour/types';

export const MODE_LABEL = { train: 'Train', coach: 'Coach', flight: 'Flight' } as const;

export const SERIES = [
  { key: 'travel', label: 'Travel', colour: '#d63f23' },
  { key: 'bed', label: 'Beds', colour: '#2f6277' },
  { key: 'food', label: 'Food', colour: '#dba53f' },
  { key: 'around', label: 'Getting around', colour: '#8fb3a4' },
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
  if (cares.includes('sea')) out.push(c.coastKm <= 10 ? 'coastal' : `${c.coastKm} km inland`);
  if (cares.includes('value')) out.push(`about ${money(c.perDay)} a day each`);
  if (cares.includes('south') || cares.includes('north')) out.push(`${Math.round(c.lat)}° north`);
  return out.join(', ');
}

export const legText = (l: Leg, money: (usd: number) => string): string => `${MODE_LABEL[l.mode]}, about ${hoursText(l.hours)}, ${rangeText(l.cost, money)}`;

export function totals(plan: Plan): Record<(typeof SERIES)[number]['key'], number> {
  const sum = (f: (s: Stop) => number) => plan.stops.reduce((n, s) => n + f(s), 0);
  return {
    travel: plan.legs.reduce((n, l) => n + l.cost.point, 0),
    bed: sum((s) => s.accommodation.point),
    food: sum((s) => s.food.point),
    around: sum((s) => s.localTransport.point),
  };
}

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** What kind of trip this is, in one or two sentences drawn from its own numbers. */
export function character(plan: Plan, money: (usd: number) => string): string {
  const { stops, legs } = plan;
  const between = legs.slice(1, -1);
  const hours = Math.round(between.reduce((n, l) => n + l.hours, 0));
  if (stops.length === 1) return `One city, no moving on: ${plural(stops[0].nights, 'night')} in ${stops[0].city.name}.`;
  const [a, b] = [stops[0].city, stops[stops.length - 1].city];
  const angle = (Math.atan2((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 180) / Math.PI;
  const way = COMPASS[Math.round(((angle + 360) % 360) / 45) % 8];
  const straight = haversineKm(a.lat, a.lon, b.lat, b.lon);
  const loop = between.reduce((n, l) => n + l.km, 0) > 3.5 * straight;
  const modes = [...new Set(between.map((l) => l.mode))].map((m) => ({ train: 'train', coach: 'coach', flight: 'air' })[m]);
  const how = modes.length > 1 ? `${modes.slice(0, -1).join(', ')} and ${modes[modes.length - 1]}` : modes[0];
  const coastal = stops.filter((s) => s.city.coastKm <= 10).length;
  const sea =
    coastal === stops.length ? 'with the sea at every stop' : coastal > stops.length / 2 ? `with the sea at ${coastal} of ${stops.length} stops` : coastal === 0 ? 'inland all the way' : '';
  const byCost = [...stops].sort((x, y) => x.city.perDay - y.city.perDay);
  const [low, high] = [byCost[0].city, byCost[byCost.length - 1].city];
  const spread = high.perDay / low.perDay > 1.25 ? ` A day costs about ${money(low.perDay)} each in ${low.name} and ${money(high.perDay)} in ${high.name}.` : '';
  return `${loop ? 'A loop' : `Heading ${way}`} by ${how}, about ${hours} hours in all${sea ? `, ${sea}` : ''}.${spread}`;
}


export const placeCount = (plan: Plan): string =>
  `${plan.stops.length} ${plan.stops.length === 1 ? 'city' : 'cities'}, ${plan.countries.length} ${plan.countries.length === 1 ? 'country' : 'countries'}`;

export const titleOf = (plan: Plan): string => {
  const names = plan.stops.map((s) => s.city.name);
  return names.length > 1 ? `${names[0]} to ${names[names.length - 1]}` : `${plural(plan.stops[0].nights, 'night')} in ${names[0]}`;
};

/** Stops whose costs lean on something wider than the city's own prices, in words for the reader. */
export function priceWarning(stop: Stop): string | null {
  const { name, country, coverage, guessed, bedCheck } = stop.city;
  if (bedCheck !== undefined) return `Expect to pay much more for a bed: rooms in ${name} cost about ${bedCheck >= 10 ? Math.round(bedCheck) : bedCheck} times our figure when we looked.`;
  if (coverage === 'country-fallback' && guessed.length === 0) return `No prices of its own: uses the average for ${country}.`;
  if (coverage === 'global-fallback') return 'No local prices at all: uses a world average, so treat the cost as a guess.';
  if (guessed.length > 0) return `${coverage === 'country-fallback' ? `No prices of its own: uses the average for ${country}. ` : ''}No local price for ${guessed.map((l) => LINE_NAMES[l]).join(' or ')}: uses a world average, so treat it as a guess.`;
  return null;
}

export const SMALL_PRINT = 'Every figure is a model estimate, not a quote. Not included: insurance, visas, checked bags, airport transfers and sights. No timetable, operator or live fare was checked, and a direct service may not exist. Check before you book.';
