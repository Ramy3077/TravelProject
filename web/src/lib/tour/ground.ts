import { bandedFare, estimateTransport } from '@/lib/engine/transport';
import { rangeFrom } from '@/lib/engine/money';
import type { CostRange, Tier } from '@/lib/engine/types';
import type { Mode } from './types';

// Travel between cities. The engine only prices return flights, so ground travel
// needs its own model. Every number here is an assumption we chose, not a
// surveyed fare or a timetable, and the page says so. No operator is implied:
// the model cannot know whether a direct train or coach exists.

export const GROUND = {
  /** Roads and rails are longer than the shortest way over land. */
  detour: 1.2,
  train: { base: 9, perKm: 0.13, kmh: 130, overheadHours: 0.75 },
  coach: { base: 5, perKm: 0.06, kmh: 70, overheadHours: 0.75 },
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

function groundHop(mode: 'train' | 'coach', overlandKm: number, travellers: number, tier: Tier): Hop {
  const m = GROUND[mode];
  const km = overlandKm * GROUND.detour;
  const fare = (m.base + m.perKm * km) * (mode === 'train' ? GROUND.trainTier[tier] : 1);
  return {
    mode,
    km: Math.round(km),
    hours: m.overheadHours + km / m.kmh,
    cost: rangeFrom(fare * travellers, GROUND.low, GROUND.high, 'low'),
  };
}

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
  /** False when no passenger train crosses the border between the two. */
  train?: boolean;
}): Hop | null {
  const options: Hop[] = [];
  if (o.overlandKm > 0) {
    if (o.train !== false) options.push(groundHop('train', o.overlandKm, o.travellers, o.tier));
    options.push(groundHop('coach', o.overlandKm, o.travellers, o.tier));
  }
  const allowed = options.filter((h) => h.hours <= GROUND.maxHours);
  if (o.fly) allowed.push(flightHop(o.distanceKm, o.travellers, o.tier, o.season));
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
