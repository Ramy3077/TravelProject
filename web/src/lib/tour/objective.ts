import type { Care, Pace } from './types';

// What "best" means. Nothing in the data says how interesting a city is, so the
// traveller chooses what counts and every score comes from a field we hold.
//
//   score = Σ over stops   match × (1 − e^(−nights / τ))
//         + 0.2 per new country (home does not count), if "New countries" is chosen
//         − 0.03 per hour of travel
//
// subject to  total cost ≤ budget,  nights = days − 1,  no city twice,
// and stops at least 90 km apart (a change of scene, not the next town along).

export const CARES: Record<Care, { label: string; measure: string }> = {
  big: { label: 'Big cities', measure: 'population' },
  small: { label: 'Smaller cities', measure: 'population, reversed' },
  sea: { label: 'By the sea', measure: 'distance to the coast: full marks within 10 km, none beyond 60 km' },
  south: { label: 'The south', measure: 'latitude' },
  north: { label: 'The north', measure: 'latitude, reversed' },
  value: { label: 'Cheap days', measure: 'daily cost of a bed, food and getting around' },
  borders: { label: 'New countries', measure: 'countries on the route, each counted once' },
};
export const ALL_CARES = Object.keys(CARES) as Care[];
export const DEFAULT_CARES: Care[] = ['big', 'sea', 'borders'];

/** τ sets how fast an extra night in the same city stops adding much. */
export const PACES: Record<Pace, { label: string; tau: number; minNights: number }> = {
  quick: { label: 'Quick', tau: 1.6, minNights: 1 },
  steady: { label: 'Steady', tau: 2.6, minNights: 2 },
  slow: { label: 'Slow', tau: 4.5, minNights: 3 },
};

export const HOUR_PENALTY = 0.03;
export const COUNTRY_BONUS = 0.2;
/** Does not apply to cities the traveller pinned. */
export const MIN_APART_KM = 90;

const clamp = (x: number): number => Math.min(1, Math.max(0, x));

export interface CareInputs {
  population: number;
  coastKm: number;
  lat: number;
  /** 0 = cheapest candidate, 1 = dearest. */
  costRank: number;
}

function measure(care: Care, c: CareInputs): number {
  // Log scale: 60,000 people scores 0, 4 million scores 1.
  const size = clamp(Math.log(c.population / 60_000) / Math.log(4_000_000 / 60_000));
  switch (care) {
    case 'big':
      return size;
    case 'small':
      return 1 - size;
    case 'sea':
      return clamp((60 - c.coastKm) / 50);
    case 'south':
      return clamp((58 - c.lat) / 22);
    case 'north':
      return clamp((c.lat - 40) / 22);
    case 'value':
      return 1 - c.costRank;
    case 'borders':
      return 1;
  }
}

/**
 * 0.05 to 1: the average of what was chosen, squared. Squaring means one city
 * that has everything beats two that each have half. Every city counts a little.
 */
export function matchOf(cares: readonly Care[], c: CareInputs): number {
  const own = cares.filter((k) => k !== 'borders');
  if (own.length === 0) return 0.5; // nothing chosen: all cities count the same
  return Math.max(0.05, (own.reduce((s, k) => s + measure(k, c), 0) / own.length) ** 2);
}

export const nightsWorth = (nights: number, tau: number): number => 1 - Math.exp(-nights / tau);
