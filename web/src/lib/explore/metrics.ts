import { monthOf } from '@/lib/engine/date';
import type { CityRecord } from '@/lib/engine/types';
import type { Estimates, TripInput } from './compute';
import { dayOfYear, daylightHours, middleOf } from './daylight';
import type { CityFacts } from './facts';

// Each measure is one number per city. The same list drives the map's colours, the
// spreads you can brush, the ranking and the comparison, so they cannot disagree.

export type MetricId = 'total' | 'day' | 'warm' | 'wet' | 'light' | 'sites' | 'km';
type Unit = 'money' | 'hours' | 'count' | 'km' | 'celsius' | 'days';

export interface Metric {
  id: MetricId;
  label: string;
  unit: Unit;
  /** Money and distance bunch up at the low end, so their axes are logarithmic. */
  log: boolean;
  /** Which end the ranking starts from. */
  best: 'low' | 'high';
  rankLabel: string;
  /** Ramp for the map, low to high. */
  ramp: 'sea' | 'glow';
  /** Where it comes from, in a few words. */
  basis: string;
}

export const METRICS: readonly Metric[] = [
  { id: 'total', label: 'Whole trip, typical', unit: 'money', log: true, best: 'low', rankLabel: 'Cheapest trip first', ramp: 'sea', basis: 'estimate, fares modelled' },
  { id: 'day', label: 'A day there', unit: 'money', log: true, best: 'low', rankLabel: 'Cheapest days first', ramp: 'sea', basis: 'estimate per person: bed, food, getting around' },
  { id: 'warm', label: 'Warmth', unit: 'celsius', log: false, best: 'high', rankLabel: 'Warmest first', ramp: 'glow', basis: 'average daily high that month over 30 years, for a square about 50 km across' },
  { id: 'wet', label: 'Wet days', unit: 'days', log: false, best: 'low', rankLabel: 'Driest first', ramp: 'sea', basis: 'days with any rain or snow that month, 30-year average, for a square about 50 km across' },
  { id: 'light', label: 'Daylight', unit: 'hours', log: false, best: 'high', rankLabel: 'Longest days first', ramp: 'glow', basis: 'worked out from latitude and date' },
  { id: 'sites', label: 'World Heritage nearby', unit: 'count', log: false, best: 'high', rankLabel: 'Most World Heritage nearby', ramp: 'glow', basis: 'cultural sites within 50 km, Europe and its edges only' },
  { id: 'km', label: 'Distance', unit: 'km', log: true, best: 'low', rankLabel: 'Nearest first', ramp: 'sea', basis: 'straight line' },
];
/** "Warm and dry": T-shirt weather short of real heat, and rain on about one day in four at most. */
export const WARM_AND_DRY = { warm: [22, 31], wet: [null, 8] } as const satisfies Ranges;
export const isWarmAndDry = (r: Ranges): boolean =>
  (['warm', 'wet'] as const).every((id) => r[id]?.[0] === WARM_AND_DRY[id][0] && r[id]?.[1] === WARM_AND_DRY[id][1]);

/** Measures we have data for. Weather is left out altogether until its own file has arrived. */
export const metricsOf = (facts: CityFacts): readonly Metric[] => METRICS.filter((m) => facts.climate || (m.id !== 'warm' && m.id !== 'wet'));
export const metric = (id: MetricId): Metric => METRICS.find((m) => m.id === id)!;
export const isMetricId = (s: string | null): s is MetricId => METRICS.some((m) => m.id === s);

export type Values = Record<MetricId, Float64Array>;

/** Every measure for every city. NaN means we do not know. */
export function metricValues(input: TripInput, est: Estimates, cities: readonly CityRecord[], facts: CityFacts): Values {
  const middle = middleOf(input.startDate, input.endDate);
  const day = dayOfYear(middle);
  const weather = (of: 'high' | 'wet') => Float64Array.from(cities, (_, i) => facts.climate?.at[i]?.[of][monthOf(middle) - 1] ?? NaN);
  return {
    total: est.point,
    day: est.day,
    warm: weather('high'),
    wet: weather('wet'),
    light: Float64Array.from(cities, (c) => daylightHours(c.lat, day)),
    sites: Float64Array.from(facts.near, (n) => (n ? n.length : NaN)),
    km: est.distanceKm,
  };
}

// ---- Axes ----

const BINS = 40;
export interface Axis {
  lo: number;
  hi: number;
  log: boolean;
  bins: number;
  /** Whole numbers, one bin each. */
  whole: boolean;
}

/** Covers all but the most extreme cities, which are counted in the end bins. */
export function axisFor(m: Metric, values: Float64Array): Axis {
  const known = values.filter((v) => !Number.isNaN(v) && (!m.log || v > 0)).sort();
  if (known.length === 0) return { lo: 1, hi: 2, log: m.log, bins: BINS, whole: false };
  if (m.unit === 'count') {
    const bins = Math.min(BINS, known[known.length - 1] + 1);
    return { lo: 0, hi: bins, log: false, bins, whole: true };
  }
  const lo = known[Math.floor(known.length * 0.002)];
  const hi = known[Math.ceil(known.length * 0.998) - 1];
  // The weather comes in whole degrees and days. A bar for each, or some bars would hold two and others one.
  if (m.unit === 'celsius' || m.unit === 'days') return { lo, hi: hi + 1, log: false, bins: hi + 1 - lo, whole: true };
  return { lo, hi: hi > lo ? hi : lo + 1, log: m.log, bins: BINS, whole: false };
}

/** Where a value sits along an axis, 0 to 1, held at the ends. */
export function along(a: Axis, v: number): number {
  const t = a.log ? Math.log(Math.max(v, 1e-9) / a.lo) / Math.log(a.hi / a.lo) : (v - a.lo) / (a.hi - a.lo);
  return Math.min(1, Math.max(0, t));
}
export const valueAt = (a: Axis, t: number): number => (a.log ? a.lo * (a.hi / a.lo) ** t : a.lo + (a.hi - a.lo) * t);

/** Bin of every city along an axis, or NO_BIN when the value is unknown. */
export const NO_BIN = 255;
export function binsOf(values: Float64Array, a: Axis, count = a.bins): Uint8Array {
  // The nudge keeps whole numbers out of the bin below.
  return Uint8Array.from(values, (v) => (Number.isNaN(v) ? NO_BIN : Math.min(count - 1, Math.floor(along(a, v) * count + 1e-9))));
}

// ---- Brushing ----

/** Kept values, inclusive. A null end is open. */
export type Range = readonly [number | null, number | null];
export type Ranges = Partial<Record<MetricId, Range>>;

/** The values between two bin edges. An end of the axis is open, so it takes in the extremes too. */
export function rangeBetween(a: Axis, from: number, to: number): Range | null {
  if (to <= from || (from <= 0 && to >= a.bins)) return null;
  return [from <= 0 ? null : valueAt(a, from / a.bins), to >= a.bins ? null : valueAt(a, to / a.bins) - (a.whole ? 1 : 0)];
}
/** Where a range sits on an axis, as bin edges. Not rounded: the axis may have moved since. */
export function edgesOf(a: Axis, [lo, hi]: Range): [number, number] {
  return [lo === null ? 0 : along(a, lo) * a.bins, hi === null ? a.bins : along(a, hi + (a.whole ? 1 : 0)) * a.bins];
}

const FAILS_FILTER = 1;
const FAILS_VERDICT = 2;
const bitOf = (k: number): number => 4 << k;

/**
 * Which tests each city fails, one bit each. A spread shows the cities that pass every
 * test but its own, so a brush never empties the chart it is drawn on.
 */
export function failures(mask: Uint8Array, shownVerdict: (i: number) => boolean, values: Values, ranges: Ranges): Uint16Array {
  const out = new Uint16Array(mask.length);
  for (let i = 0; i < out.length; i++) out[i] = (mask[i] ? 0 : FAILS_FILTER) | (shownVerdict(i) ? 0 : FAILS_VERDICT);
  METRICS.forEach((m, k) => {
    const range = ranges[m.id];
    if (!range) return;
    const v = values[m.id];
    const lo = range[0] ?? -Infinity;
    const hi = range[1] ?? Infinity;
    // Unknown fails: a city is never let through on a figure we do not have.
    for (let i = 0; i < out.length; i++) if (!(v[i] >= lo && v[i] <= hi)) out[i] |= bitOf(k);
  });
  return out;
}

/** Cities that pass all but the verdict toggles, which the map and legend apply themselves. */
export const passing = (fails: Uint16Array): Uint8Array => Uint8Array.from(fails, (f) => ((f & ~FAILS_VERDICT) === 0 ? 1 : 0));

/** Cities per bin of one measure, among those passing every other test. */
export function spread(id: MetricId, bins: Uint8Array, size: number, fails: Uint16Array): { counts: Uint32Array; unknown: number } {
  const own = bitOf(METRICS.findIndex((m) => m.id === id));
  const counts = new Uint32Array(size);
  let unknown = 0;
  for (let i = 0; i < bins.length; i++) {
    if (fails[i] & ~own) continue;
    if (bins[i] === NO_BIN) unknown++;
    else counts[bins[i]]++;
  }
  return { counts, unknown };
}

// ---- Colour ----

/** Both rise steadily in lightness, so they read without colour vision and in grey. Kept clear of the map's cream land. */
export const RAMPS: Record<Metric['ramp'], readonly string[]> = {
  // low is bright: cheap, near
  sea: ['#f5c518', '#b9c62f', '#6db45a', '#2f9a78', '#1f7a86', '#2a5788', '#36347a', '#2a154f'],
  // high is bright: long days, many sites
  glow: ['#2a154f', '#5a1f77', '#8d2a80', '#c03a74', '#e25a56', '#f2843a', '#f8ac2c', '#fbd53f'],
};
export const RAMP_STEPS = 8;
export const UNKNOWN_COLOUR = '#8b979b';

// ---- Overlooked places ----

const PEERS = 300;
const OVERLOOKED_MAX_POPULATION = 1_000_000;

/**
 * How much of the going rate a trip costs, for places few people would think of: the trip's
 * cost over the median of the 300 cities at the most similar distance. NaN for a city of a
 * million, the biggest in its country here, or one without well-reported prices of its own.
 */
export function overlooked(est: Estimates, cities: readonly CityRecord[], facts: CityFacts): Float64Array {
  const out = new Float64Array(cities.length).fill(NaN);
  const byDistance = [...cities.keys()].filter((i) => !Number.isNaN(est.point[i])).sort((a, b) => est.distanceKm[a] - est.distanceKm[b]);
  const seen = new Set<string>();
  const eligible = cities.map((c, i) => {
    const biggest = !seen.has(c.iso2); // cities come largest first
    seen.add(c.iso2);
    return !biggest && c.population < OVERLOOKED_MAX_POPULATION && est.basis[i] === 0 && facts.thin[i] === 0;
  });
  byDistance.forEach((i, k) => {
    if (!eligible[i]) return;
    const from = Math.max(0, Math.min(k - PEERS / 2, byDistance.length - PEERS));
    const peers = byDistance.slice(from, from + PEERS).map((j) => est.point[j]).sort((a, b) => a - b);
    out[i] = est.point[i] / peers[peers.length >> 1];
  });
  return out;
}
