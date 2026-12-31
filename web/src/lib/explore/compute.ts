import { verdictFor } from '@/lib/engine/afford';
import { estimateTrip } from '@/lib/engine/estimate';
import type { CityRecord, DataContext, EstimateInput, EstimateResult, Verdict } from '@/lib/engine/types';

// The map runs in two steps, because only one of them depends on the budget:
//   1. estimateAll    one real `estimateTrip` per city. Runs when the trip changes, in a worker.
//   2. verdictCodes   the engine's own `verdictFor` per city. Runs on every budget
//                     slider frame, on the main thread, in well under a millisecond.
// Neither step re-implements any economics.

export type TripInput = Omit<EstimateInput, 'destinationCityId' | 'currency'>;

export const VERDICTS: readonly Verdict[] = ['fits', 'might', 'unlikely', 'over'];
/** Code for the origin itself, which is not a destination. */
export const NO_VERDICT = 255;

/**
 * Where a city's living costs come from, at the chosen travel style. 'rough' means
 * at least one line uses a world average, which the engine tags low confidence.
 */
export type DataBasis = 'city' | 'country' | 'rough';
export const BASES: readonly DataBasis[] = ['city', 'country', 'rough'];

export function basisOf({ worldAverageLines, dataCoverage }: EstimateResult['factors']): DataBasis {
  if (worldAverageLines.length > 0) return 'rough';
  return dataCoverage === 'city' ? 'city' : 'country';
}

export interface Estimates {
  /** Typical, low and high trip totals in USD. NaN for the origin. */
  point: Float64Array;
  min: Float64Array;
  max: Float64Array;
  /** One person's bed, food and getting around for a day there, USD. No fares. */
  day: Float64Array;
  distanceKm: Float64Array;
  /** Index into BASES. */
  basis: Uint8Array;
  /** 1 where our own check found real beds far dearer than the model says. */
  doubt: Uint8Array;
}

export function estimateAll(input: TripInput, cities: readonly CityRecord[], ctx: DataContext): Estimates {
  const n = cities.length;
  const out: Estimates = {
    point: new Float64Array(n).fill(NaN),
    min: new Float64Array(n).fill(NaN),
    max: new Float64Array(n).fill(NaN),
    day: new Float64Array(n).fill(NaN),
    distanceKm: new Float64Array(n),
    basis: new Uint8Array(n),
    doubt: new Uint8Array(n),
  };
  for (let i = 0; i < n; i++) {
    const city = cities[i];
    if (city.id === input.originCityId) continue;
    const { breakdown, factors, nights, days } = estimateTrip({ ...input, destinationCityId: city.id }, ctx);
    out.point[i] = breakdown.total.point;
    out.min[i] = breakdown.total.min;
    out.max[i] = breakdown.total.max;
    out.day[i] = dayCost(breakdown, nights, days, input.travellers).total;
    out.distanceKm[i] = factors.distanceKm;
    out.basis[i] = BASES.indexOf(basisOf(factors));
    out.doubt[i] = factors.bedCheck === undefined ? 0 : 1;
  }
  return out;
}

export interface DayCost { bed: number; food: number; around: number; total: number }

/** What a day there costs one person, from the engine's own lines: a night's bed, food and getting around. */
export function dayCost(b: EstimateResult['breakdown'], nights: number, days: number, travellers: number): DayCost {
  const bed = b.accommodation.point / nights / travellers;
  const food = b.food.point / days / travellers;
  const around = b.localTransport.point / days / travellers;
  return { bed, food, around, total: bed + food + around };
}

const CODE: Record<Verdict, number> = { fits: 0, might: 1, unlikely: 2, over: 3 };

/** Verdict code (index into VERDICTS) for every city at a budget in USD. */
export function verdictCodes({ min, point, max, doubt }: Pick<Estimates, 'min' | 'point' | 'max' | 'doubt'>, budgetUsd: number): Uint8Array {
  const out = new Uint8Array(point.length);
  for (let i = 0; i < point.length; i++) {
    out[i] = Number.isNaN(point[i]) ? NO_VERDICT : CODE[verdictFor({ min: min[i], point: point[i], max: max[i] }, budgetUsd, doubt[i] === 1)];
  }
  return out;
}
