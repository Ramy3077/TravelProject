import { bandedFare, estimateTransport } from '@/lib/engine/transport';
import { rangeFrom } from '@/lib/engine/money';
import type { CostRange, Tier } from '@/lib/engine/types';
import type { Mode } from './types';

// Travel between cities. The engine only prices return flights, so ground travel
// needs its own model. The fares are assumptions we chose. The speeds are fitted
// to published journey times (scripts/journey-times.json, `npm run bench:ground`)
// but are still one average per area, not a timetable, and the page says so. No
// operator is implied: the model cannot know whether a direct service exists.

/** Areas with different typical speeds. Drawn by geography, not by how well they fit. */
export type Area = 'west' | 'southEast' | 'other';
const AREAS: Record<Exclude<Area, 'other'>, readonly string[]> = {
  west: ['AT', 'BE', 'CH', 'DE', 'ES', 'FR', 'GB', 'IT', 'LU', 'NL'],
  southEast: ['AL', 'BA', 'BG', 'GR', 'HR', 'MD', 'ME', 'MK', 'RO', 'RS', 'SI', 'XK'],
};
export const areaOf = (iso2: string): Area =>
  AREAS.west.includes(iso2) ? 'west' : AREAS.southEast.includes(iso2) ? 'southEast' : 'other';

/** Average speed over the modelled distance, stops and changes included. */
const KMH: Record<'train' | 'coach', Record<Area, number>> = {
  train: { west: 125, other: 85, southEast: 50 },
  coach: { west: 75, other: 75, southEast: 50 },
};

export const GROUND = {
  /** Roads and rails are longer than the shortest way over land. */
  detour: 1.2,
  train: { base: 9, perKm: 0.13, kmh: KMH.train, overheadHours: 0.75 },
  coach: { base: 5, perKm: 0.06, kmh: KMH.coach, overheadHours: 0.75 },
  /** Fare multiplier on trains: advance ticket, standard, first class. */
  trainTier: { budget: 0.85, balanced: 1, comfort: 1.5 } as Record<Tier, number>,
  /** Longest ground journey offered, door to door. */
  maxHours: 9,
  /** Wider than the engine's bands, because these fares are assumptions. */
  low: 0.7,
  high: 1.5,
} as const;

/**
 * Countries with no regular passenger train across any border: Albania, North
 * Macedonia, Kosovo and Greece (seat61.com, everyrail.com and greekreporter.com,
 * checked December 2026; Greece may regain Sofia in 2027). Journeys into and out
 * of them go by coach. Everywhere else a train is assumed, which is generous:
 * the rest of the Balkans has very few.
 */
const NO_TRAINS_ABROAD = ['AL', 'MK', 'XK', 'GR'];
export const trainsCross = (a: string, b: string): boolean => a === b || !(NO_TRAINS_ABROAD.includes(a) || NO_TRAINS_ABROAD.includes(b));

/** Door-to-door time for a flight: airports at both ends, then cruising. */
/** Below this, a flight is offered only where there is no way over land. */
export const SHORTEST_FLIGHT_KM = 400;
export const FLIGHT = { overheadHours: 3.5, kmh: 750 } as const;

/** USD a traveller of each style would pay to save an hour. Used only to pick a mode. */
export const HOUR_WORTH: Record<Tier, number> = { budget: 5, balanced: 14, comfort: 30 };

export interface Hop {
  mode: Mode;
  km: number;
  hours: number;
  cost: CostRange;
}

/** Half the engine's return fare, so out plus home equals what a single trip pays. */
export function flightHop(distanceKm: number, travellers: number, tier: Tier, season: number): Hop {
  const r = estimateTransport(distanceKm, travellers, tier, season);
  return {
    mode: 'flight',
    km: Math.round(distanceKm),
    hours: FLIGHT.overheadHours + distanceKm / FLIGHT.kmh,
    cost: { ...r, min: r.min / 2, max: r.max / 2, point: r.point / 2 },
  };
}

/** Hours on board. Between two areas, half the way is taken at each one's speed. */
export function hoursOnBoard(mode: 'train' | 'coach', overlandKm: number, from: string, to: string): number {
  const { kmh } = GROUND[mode];
  return ((overlandKm * GROUND.detour) / 2) * (1 / kmh[areaOf(from)] + 1 / kmh[areaOf(to)]);
}

function groundHop(mode: 'train' | 'coach', o: { overlandKm: number; from: string; to: string; travellers: number; tier: Tier }): Hop {
  const m = GROUND[mode];
  const km = o.overlandKm * GROUND.detour;
  const fare = (m.base + m.perKm * km) * (mode === 'train' ? GROUND.trainTier[o.tier] : 1);
  return {
    mode,
    km: Math.round(km),
    hours: m.overheadHours + hoursOnBoard(mode, o.overlandKm, o.from, o.to),
    cost: rangeFrom(fare * o.travellers, GROUND.low, GROUND.high, 'low'),
  };
}

/** Overland, beyond this no train or coach arrives within the longest journey allowed, whatever the area. */
export const GROUND_REACH_KM = ((GROUND.maxHours - Math.min(GROUND.train.overheadHours, GROUND.coach.overheadHours)) * Math.max(...Object.values(GROUND.train.kmh), ...Object.values(GROUND.coach.kmh))) / GROUND.detour;

/**
 * The hop a traveller of this style would take: the lowest fare plus the worth
 * of the hours it uses. Null when there is no way to go.
 */
export function bestHop(o: {
  distanceKm: number;
  /** 0 when there is no way over land in range. */
  overlandKm: number;
  travellers: number;
  tier: Tier;
  season: number;
  fly: boolean;
  /** Countries at each end: they set the speed, and whether a train crosses. */
  from: string;
  to: string;
}): Hop | null {
  const options: Hop[] = [];
  if (o.overlandKm > 0) {
    if (trainsCross(o.from, o.to)) options.push(groundHop('train', o));
    options.push(groundHop('coach', o));
  }
  const allowed = options.filter((h) => h.hours <= GROUND.maxHours);
  // Nobody flies a short way that a train or coach already covers.
  if (o.fly && (allowed.length === 0 || o.distanceKm >= SHORTEST_FLIGHT_KM)) allowed.push(flightHop(o.distanceKm, o.travellers, o.tier, o.season));
  let best: Hop | null = null;
  let bestWeight = Infinity;
  for (const h of allowed) {
    const weight = h.cost.point / o.travellers + h.hours * HOUR_WORTH[o.tier];
    if (weight < bestWeight) [best, bestWeight] = [h, weight];
  }
  return best;
}

/** For the notes on the page. */
export const oneWayFare = (km: number): number => bandedFare(km) / 2;
