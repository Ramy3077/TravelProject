import { regionOf } from '@/lib/engine/substitutes';
import type { CityRecord } from '@/lib/engine/types';
import { NO_VERDICT, type Estimates } from './compute';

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

export type SortKey = 'fit' | 'cheapest' | 'nearest';
export type DataFilter = 'all' | 'solid' | 'city';

export interface Filters {
  /** Visible verdict codes, as four flags in VERDICTS order. */
  verdicts: readonly [boolean, boolean, boolean, boolean];
  region: string;
  minPopulation: number;
  data: DataFilter;
  search: string;
}

/** Lower-case and strip accents, so "sao paulo" finds "São Paulo". */
const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** 1 for each city that passes every filter except the verdict toggles. */
export function filterMask(cities: readonly CityRecord[], basis: Uint8Array, f: Omit<Filters, 'verdicts'>): Uint8Array {
  const q = fold(f.search.trim());
  const maxBasis = f.data === 'city' ? 0 : f.data === 'solid' ? 1 : 2;
  const mask = new Uint8Array(cities.length);
  for (let i = 0; i < cities.length; i++) {
    const c = cities[i];
    if (c.population < f.minPopulation || basis[i] > maxBasis) continue;
    if (f.region && (regionOf(c.iso2) ?? 'other') !== f.region) continue;
    if (q && !fold(c.name).includes(q) && !fold(c.country).includes(q)) continue;
    mask[i] = 1;
  }
  return mask;
}

/** Cities per verdict among those passing the mask. */
export function countVerdicts(codes: Uint8Array, mask: Uint8Array): [number, number, number, number] {
  const n: [number, number, number, number] = [0, 0, 0, 0];
  for (let i = 0; i < codes.length; i++) if (mask[i] && codes[i] !== NO_VERDICT) n[codes[i]]++;
  return n;
}

/**
 * City indices in list order, before verdicts are applied. Independent of the
 * budget, so it is computed once per trip and reused on every slider frame.
 */
export function baseOrder(estimates: Estimates, sort: SortKey): Uint32Array {
  const order = Uint32Array.from(estimates.point, (_, i) => i); // population order
  const key = sort === 'cheapest' ? estimates.point : sort === 'nearest' ? estimates.distanceKm : null;
  return key ? order.sort((a, b) => key[a] - key[b] || a - b) : order;
}

/**
 * The first `limit` visible cities. 'fit' ranks by verdict and then city size;
 * the others keep the base order across verdicts.
 */
export function rank(
  order: Uint32Array,
  codes: Uint8Array,
  mask: Uint8Array,
  verdicts: Filters['verdicts'],
  sort: SortKey,
  limit: number,
): number[] {
  const out: number[] = [];
  const passes = sort === 'fit' ? [0, 1, 2, 3] : [-1];
  for (const pass of passes) {
    for (let k = 0; k < order.length; k++) {
      if (out.length >= limit) return out;
      const i = order[k];
      const code = codes[i];
      if (!mask[i] || code === NO_VERDICT || !verdicts[code]) continue;
      if (pass === -1 || code === pass) out.push(i);
    }
  }
  return out;
}
