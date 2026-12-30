import { verdictFor } from '@/lib/engine/afford';
import { resolveCost } from '@/lib/engine/cost';
import { estimateTrip } from '@/lib/engine/estimate';
import { TIERS } from '@/lib/engine/tiers';
import type { CityRecord, DataContext, EstimateInput, Tier, Verdict } from '@/lib/engine/types';

// The map runs in two steps, because only one of them depends on the budget:
//   1. estimateAll    one real `estimateTrip` per city. Runs when the trip changes, in a worker.
//   2. verdictCodes   the engine's own `verdictFor` per city. Runs on every budget
//                     slider frame, on the main thread, in well under a millisecond.
// Neither step re-implements any economics.

export type TripInput = Omit<EstimateInput, 'destinationCityId' | 'currency'>;

export const VERDICTS: readonly Verdict[] = ['comfortable', 'feasible', 'tight', 'over'];
/** Code for the origin itself, which is not a destination. */
export const NO_VERDICT = 255;

/**
 * Where a city's living costs come from, at the chosen travel style.
 *
 * Finer than the engine's coverage tag: the engine calls any city that has a cost
 * row "city" data (tagged high), even when some of that row's figures are missing
 * and were filled from the world default. We show that case instead of hiding it.
 */
export type DataBasis = 'city' | 'country' | 'rough';
export const BASES: readonly DataBasis[] = ['city', 'country', 'rough'];

/** The living-cost lines that use the world default because the source has no figure. */
export function worldAverageLines(city: CityRecord, tier: Tier, ctx: DataContext): string[] {
  const { coverage } = resolveCost(ctx, city.id, city.iso2);
  const row =
    coverage === 'city' ? ctx.getCost(city.id)
    : coverage === 'country-fallback' ? ctx.getCountryMedian(city.iso2)
    : undefined;
  const lines: string[] = [];
  if (row?.[TIERS[tier].accomKey] == null) lines.push('accommodation');
  if (row?.foodDaily == null) lines.push('food');
  if (row?.transitDaily == null) lines.push('getting around');
  return lines;
}

export function dataBasis(city: CityRecord, tier: Tier, ctx: DataContext): DataBasis {
  if (worldAverageLines(city, tier, ctx).length > 0) return 'rough';
  return resolveCost(ctx, city.id, city.iso2).coverage === 'city' ? 'city' : 'country';
}

export interface Estimates {
  /** Typical, low and high trip totals in USD. NaN for the origin. */
  point: Float64Array;
  min: Float64Array;
  max: Float64Array;
  distanceKm: Float64Array;
  /** Index into BASES. */
  basis: Uint8Array;
}

export function estimateAll(input: TripInput, cities: readonly CityRecord[], ctx: DataContext): Estimates {
  const n = cities.length;
  const out: Estimates = {
    point: new Float64Array(n).fill(NaN),
    min: new Float64Array(n).fill(NaN),
    max: new Float64Array(n).fill(NaN),
    distanceKm: new Float64Array(n),
    basis: new Uint8Array(n),
  };
  for (let i = 0; i < n; i++) {
    const city = cities[i];
    if (city.id === input.originCityId) continue;
    const { breakdown, factors } = estimateTrip({ ...input, destinationCityId: city.id }, ctx);
    out.point[i] = breakdown.total.point;
    out.min[i] = breakdown.total.min;
    out.max[i] = breakdown.total.max;
    out.distanceKm[i] = factors.distanceKm;
    out.basis[i] = BASES.indexOf(dataBasis(city, input.tier, ctx));
  }
  return out;
}

const CODE: Record<Verdict, number> = { comfortable: 0, feasible: 1, tight: 2, over: 3 };

/** Verdict code (index into VERDICTS) for every city at a budget in USD. */
export function verdictCodes(point: Float64Array, budgetUsd: number): Uint8Array {
  const out = new Uint8Array(point.length);
  for (let i = 0; i < point.length; i++) {
    out[i] = Number.isNaN(point[i]) ? NO_VERDICT : CODE[verdictFor(point[i], budgetUsd)];
  }
  return out;
}
