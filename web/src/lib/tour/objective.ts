import type { Care, Pace } from './types';

// What "best" means. Nothing in the data says how interesting a city is, so the
// traveller chooses what counts and every score comes from a field we hold.
//
//   score = Σ over stops   match × (1 − e^(−nights / τ))
//         + up to COUNTRY_BONUS per new country (home does not count), if "New countries" is chosen
//         − HOUR_PENALTY per hour of travel, and LONG_HOP_PENALTY more for each
//           hour past EASY_HOURS between two stops, LOST_DAY_PENALTY past LOST_DAY_HOURS
//         − MOVE_PENALTY per change of city
//         − OVERSTAY_PENALTY per night past the longest stay the pace allows
//         − BACKTRACK_PENALTY per km spent going back past somewhere already seen
//
// match and the country bonus are weighed by how well known the place is (renown.ts).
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
export const PACES: Record<Pace, { label: string; tau: number; minNights: number; maxNights: number }> = {
  quick: { label: 'Quick', tau: 1.6, minNights: 1, maxNights: 4 },
  steady: { label: 'Steady', tau: 2.6, minNights: 2, maxNights: 5 },
  slow: { label: 'Slow', tau: 4.5, minNights: 3, maxNights: 8 },
};

export const HOUR_PENALTY = 0.02;
/** For a country reached at its best-known city; less at an obscure one. */
export const COUNTRY_BONUS = 0.2;
/** A journey between stops this long is still a morning. Past it, the day is going. */
export const EASY_HOURS = 4;
export const LONG_HOP_PENALTY = 0.1;
/** Longer than this and there is no day left at either end. */
export const LOST_DAY_HOURS = 6.5;
export const LOST_DAY_PENALTY = 0.25;
/**
 * Charged when the next stop is nearer to an earlier one than to the last: for
 * each km of the difference. A line or a loop pays nothing, a zigzag does.
 */
export const BACKTRACK_PENALTY = 0.0005;
/** What a place nobody has heard of keeps of its match. */
export const UNKNOWN_KEEPS = 0.05;

/** What renown does to anything a city earns. */
export const weigh = (renown: number): number => UNKNOWN_KEEPS + (1 - UNKNOWN_KEEPS) * renown ** 1.3;

/** Packing up and moving on, however short the way. Keeps a town that adds nothing from being a stepping stone. */
export const MOVE_PENALTY = 0.05;
/** The score a journey between two stops takes off. */
export const hopToll = (hours: number): number => MOVE_PENALTY + HOUR_PENALTY * hours + LONG_HOP_PENALTY * Math.max(0, hours - EASY_HOURS) + (hours > LOST_DAY_HOURS ? LOST_DAY_PENALTY : 0);

/** Does not apply to cities the traveller pinned. */
export const MIN_APART_KM = 90;

const clamp = (x: number): number => Math.min(1, Math.max(0, x));

export interface CareInputs {
  population: number;
  coastKm: number;
  lat: number;
  /** 0 = cheapest candidate, 1 = dearest. */
  costRank: number;
  /** 0 to 1, from renown.ts. */
  renown: number;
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
 * 0.01 to 1: the average of what was chosen, squared, then weighed by renown.
 * Squaring means one city that has everything beats two that each have half.
 * Every city counts a little.
 */
export function matchOf(cares: readonly Care[], c: CareInputs): number {
  const own = cares.filter((k) => k !== 'borders');
  const asked = own.length === 0 ? 0.5 : Math.max(0.05, (own.reduce((s, k) => s + measure(k, c), 0) / own.length) ** 2);
  return asked * weigh(c.renown);
}

/** Past the pace's longest stay, each night takes something off: a tour moves on. */
export const OVERSTAY_PENALTY = 0.5;
export const overstay = (nights: number, pace: Pace): number => OVERSTAY_PENALTY * Math.max(0, nights - PACES[pace].maxNights);

export const nightsWorth = (nights: number, tau: number): number => 1 - Math.exp(-nights / tau);
