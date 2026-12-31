import { regionOf } from '@/lib/engine/substitutes';
import type { CityRecord } from '@/lib/engine/types';
import { NO_VERDICT } from './compute';
import type { AdviceFilter } from './advice';
import type { CityFacts } from './facts';
import { metric, type MetricId, type Values } from './metrics';

// Filtering and ranking for the map and the list. Both read the same mask, so
// the list always holds exactly the cities the map shows.

export const REGION_LABELS: Record<string, string> = {
  europe: 'Europe',
  'north-africa': 'North Africa',
  'sub-saharan-africa': 'Sub-Saharan Africa',
  'middle-east': 'Middle East and Caucasus',
  'central-south-asia': 'Central and South Asia',
  'east-asia': 'East Asia',
  'southeast-asia': 'Southeast Asia',
  oceania: 'Oceania',
  'north-america': 'North America',
  'central-america': 'Central America and Caribbean',
  'south-america': 'South America',
  other: 'Smaller territories',
};

/** 'fit': best verdict, then biggest city. 'overlooked': see metrics.ts. Otherwise a measure, from its better end. */
export type SortKey = 'fit' | 'overlooked' | MetricId;
export type DataFilter = 'all' | 'solid' | 'city' | 'checked';

export interface Filters {
  /** Visible verdict codes, as four flags in VERDICTS order. */
  verdicts: readonly [boolean, boolean, boolean, boolean];
  region: string;
  minPopulation: number;
  data: DataFilter;
  search: string;
  /** What the list may hold. The map shows every city whatever this says. */
  safe: AdviceFilter;
}

/** Lower-case and strip accents, so "sao paulo" finds "São Paulo". */
const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** 1 for each city that passes every filter except the verdict toggles. */
export function filterMask(cities: readonly CityRecord[], basis: Uint8Array, thin: CityFacts['thin'], f: Omit<Filters, 'verdicts' | 'safe'>): Uint8Array {
  const q = fold(searchFor(f.search));
  const maxBasis = f.data === 'city' || f.data === 'checked' ? 0 : f.data === 'solid' ? 1 : 2;
  const mask = new Uint8Array(cities.length);
  for (let i = 0; i < cities.length; i++) {
    const c = cities[i];
    if (c.population < f.minPopulation || basis[i] > maxBasis) continue;
    if (f.data === 'checked' && thin[i]) continue;
    if (f.region && (regionOf(c.iso2) ?? 'other') !== f.region) continue;
    if (q && !fold(c.name).includes(q) && !fold(c.country).includes(q)) continue;
    mask[i] = 1;
  }
  return mask;
}

/**
 * What the list may hold just now. "Overlooked" is a list of ideas, so never a place we would not put
 * forward. Someone who types a name knows what they are after, so a search finds every place, labelled. One or two
 * letters are not a name yet, and would let in thousands.
 */
export const LEAST_LETTERS = 3;
export const searchFor = (typed: string): string => (typed.trim().length < LEAST_LETTERS ? '' : typed.trim());
export const allowedIn = (sort: SortKey, { safe, search }: Pick<Filters, 'safe' | 'search'>): AdviceFilter =>
  sort === 'overlooked' ? (safe === 'any' ? 'clear' : safe) : searchFor(search) ? 'any' : safe;

/** Cities per verdict among those passing the mask. */
export function countVerdicts(codes: Uint8Array, mask: Uint8Array): [number, number, number, number] {
  const n: [number, number, number, number] = [0, 0, 0, 0];
  for (let i = 0; i < codes.length; i++) if (mask[i] && codes[i] !== NO_VERDICT) n[codes[i]]++;
  return n;
}

/**
 * City indices in list order, before verdicts are applied. Independent of the
 * budget, so it is computed once per trip and reused on every slider frame.
 * Cities with no known value come last, or not at all when ranking overlooked places.
 */
export function baseOrder(values: Values, overlooked: Float64Array, sort: SortKey): Uint32Array {
  const order = Uint32Array.from(values.total, (_, i) => i); // population order
  if (sort === 'fit') return order;
  if (sort === 'overlooked') {
    return order.filter((i) => !Number.isNaN(overlooked[i])).sort((a, b) => overlooked[a] - overlooked[b] || a - b);
  }
  const sign = metric(sort).best === 'low' ? 1 : -1;
  const key = Float64Array.from(values[sort], (v) => (Number.isNaN(v) ? Infinity : sign * v));
  return order.sort((a, b) => (key[a] === key[b] ? 0 : key[a] - key[b]) || a - b);
}

/**
 * Visible cities in list order. 'fit' ranks by verdict and then city size; the others
 * keep the base order across verdicts. With `countryOf`, only each country's first.
 */
export function rank(
  order: Uint32Array,
  codes: Uint8Array,
  mask: Uint8Array,
  verdicts: Filters['verdicts'],
  sort: SortKey,
  countryOf?: (i: number) => string,
): number[] {
  const out: number[] = [];
  const seen = new Set<string>();
  const passes = sort === 'fit' ? [0, 1, 2, 3] : [-1];
  for (const pass of passes) {
    for (let k = 0; k < order.length; k++) {
      const i = order[k];
      const code = codes[i];
      if (!mask[i] || code === NO_VERDICT || !verdicts[code]) continue;
      if (pass !== -1 && code !== pass) continue;
      if (countryOf) {
        const country = countryOf(i);
        if (seen.has(country)) continue;
        seen.add(country);
      }
      out.push(i);
    }
  }
  return out;
}
