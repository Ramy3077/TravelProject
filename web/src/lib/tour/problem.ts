import { estimateAccommodation } from '@/lib/engine/accommodation';
import { lineConfidence, resolveCost, type CostField } from '@/lib/engine/cost';
import { monthOf } from '@/lib/engine/date';
import { haversineKm } from '@/lib/engine/distance';
import { estimateFood } from '@/lib/engine/food';
import { estimateLocalTransport } from '@/lib/engine/localTransport';
import { seasonality } from '@/lib/engine/seasonality';
import { TIERS } from '@/lib/engine/tiers';
import type { CityRecord, CostRange, DataContext, LivingCostLine, Tier } from '@/lib/engine/types';
import tourJson from '@/lib/data/generated/tour.json';
import { GROUND_REACH_KM, bestHop, type Hop } from './ground';
import { COUNTRY_BONUS, MIN_APART_KM, hopToll, matchOf, weigh } from './objective';
import { renownOf } from './renown';
import type { TourCity, TourSettings } from './types';

// Turns the traveller's settings into plain cost and time tables, all priced by
// the engine, for the optimiser to search.

export interface TourGeo {
  id: string[];
  population: number[];
  coastKm: number[];
  /** Upper triangle of overland km, 0 = no way over land in range. */
  km: number[];
  paths: string[];
}
export const TOUR_GEO = tourJson as unknown as TourGeo;

/** Source spellings that would puzzle an English reader. */
const NAMES: Record<string, string> = { Caerdydd: 'Cardiff', Sevilla: 'Seville', Gent: 'Ghent' };
export const displayName = (name: string): string => NAMES[name] ?? name;
/** An origin this close to a candidate shares its overland distances. */
const NEAR_ORIGIN_KM = 40;

export interface StayCost {
  accommodation: CostRange;
  food: CostRange;
  localTransport: CostRange;
}

export interface Problem {
  settings: TourSettings;
  origin: CityRecord;
  nights: number;
  cities: TourCity[];
  indexOf: Map<string, number>;
  match: Float64Array;
  /** Cost of `n` nights at city `i`, without and with the extra departure day: [i * 31 + n]. */
  stay: Float64Array;
  stayLast: Float64Array;
  /** Cost and hours from i to j: [i * size + j]. Infinity when there is no way. */
  hopCost: Float64Array;
  hopHours: Float64Array;
  /** The score that journey takes off. */
  hopToll: Float64Array;
  /** Straight-line km between any two. */
  apart: Float32Array;
  /** 1 when the two are too close together to both be stops. */
  tooClose: Uint8Array;
  /** Country of each city, as a small number. */
  country: Uint8Array;
  /** What arriving earns when its country is new to the trip. Zero at home, or when nobody asked. */
  arrival: Float64Array;
  /** Between home and city i. Out and home cost the same. Infinity when it can be neither the first stop nor the last. */
  homeCost: Float64Array;
  homeHours: Float64Array;
}
export const NIGHT_STRIDE = 31;

export function pairIndex(i: number, j: number, n: number): number {
  const [a, b] = i < j ? [i, j] : [j, i];
  return a * n - (a * (a + 1)) / 2 + b - a - 1;
}

export function overlandKm(geo: TourGeo, i: number, j: number): number {
  return i === j ? 0 : geo.km[pairIndex(i, j, geo.id.length)];
}

const fieldsOf = (tier: Tier): Record<LivingCostLine, CostField> => ({
  accommodation: TIERS[tier].accomKey,
  food: 'foodDaily',
  localTransport: 'transitDaily',
});

/** Living costs at this stop that the engine fills with a world average. */
function worldAverages(ctx: DataContext, city: CityRecord, tier: Tier): LivingCostLine[] {
  const { isWorldAverage } = resolveCost(ctx, city.id, city.iso2);
  const fields = fieldsOf(tier);
  return (Object.keys(fields) as LivingCostLine[]).filter((line) => isWorldAverage(fields[line]));
}

export function stayCost(ctx: DataContext, city: CityRecord, s: TourSettings, nights: number, days: number): StayCost {
  const { cost, coverage, isWorldAverage } = resolveCost(ctx, city.id, city.iso2);
  const fields = fieldsOf(s.tier);
  const confidence = (line: LivingCostLine) => lineConfidence(coverage, isWorldAverage(fields[line]));
  const season = seasonality(monthOf(s.start), city.lat).multiplier;
  return {
    accommodation: estimateAccommodation(cost, nights, s.travellers, s.tier, season, confidence('accommodation')),
    food: estimateFood(cost, days, s.travellers, s.tier, confidence('food')),
    localTransport: estimateLocalTransport(cost, days, s.travellers, s.tier, confidence('localTransport')),
  };
}
const sum = (c: StayCost): number => c.accommodation.point + c.food.point + c.localTransport.point;

/** The candidate whose overland distances an origin can borrow, or -1. */
export function originNode(origin: CityRecord, cities: readonly TourCity[]): { node: number; extraKm: number } {
  let node = -1;
  let extraKm = NEAR_ORIGIN_KM;
  cities.forEach((c, i) => {
    const d = c.id === origin.id ? 0 : haversineKm(origin.lat, origin.lon, c.lat, c.lon);
    if (d < extraKm) [node, extraKm] = [i, d];
  });
  return { node, extraKm };
}

export function homeHop(p: Pick<Problem, 'settings' | 'origin' | 'cities'>, i: number, near: { node: number; extraKm: number }, geo = TOUR_GEO): Hop | null {
  const s = p.settings;
  const c = p.cities[i];
  const over = near.node >= 0 && near.node !== i ? overlandKm(geo, near.node, i) : 0;
  return bestHop({
    distanceKm: haversineKm(p.origin.lat, p.origin.lon, c.lat, c.lon),
    overlandKm: over ? over + near.extraKm : 0,
    travellers: s.travellers,
    tier: s.tier,
    season: seasonality(monthOf(s.start), c.lat).multiplier,
    // Nobody can fly to a city with no airport near it. The first and last stops are then others.
    fly: c.airport,
    from: p.origin.iso2,
    to: c.iso2,
  });
}

export function stopHop(p: Pick<Problem, 'settings' | 'cities'>, i: number, j: number, geo = TOUR_GEO): Hop | null {
  const s = p.settings;
  // Most pairs are too far apart to bother with, and there are 77,000 of them.
  const over = overlandKm(geo, i, j);
  const [a, b] = [p.cities[i], p.cities[j]];
  const fly = s.fly && a.airport && b.airport;
  if (!fly && (over === 0 || over > GROUND_REACH_KM)) return null;
  return bestHop({
    distanceKm: haversineKm(a.lat, a.lon, b.lat, b.lon),
    overlandKm: over,
    travellers: s.travellers,
    tier: s.tier,
    season: seasonality(monthOf(s.start), b.lat).multiplier,
    fly,
    from: a.iso2,
    to: b.iso2,
  });
}

/** Candidates that sit in or right beside the traveller's home are not a trip. */
const TOO_CLOSE_TO_HOME_KM = 50;
export const isHome = (origin: CityRecord, c: { id: string; lat: number; lon: number }): boolean =>
  c.id === origin.id || haversineKm(origin.lat, origin.lon, c.lat, c.lon) < TOO_CLOSE_TO_HOME_KM;

export function buildProblem(settings: TourSettings, ctx: DataContext, geo: TourGeo = TOUR_GEO): Problem {
  const origin = ctx.getCity(settings.originId);
  if (!origin) throw new Error(`Unknown origin ${settings.originId}`);
  const nights = settings.days - 1;
  const n = geo.id.length;
  const stay = new Float64Array(n * NIGHT_STRIDE);
  const stayLast = new Float64Array(n * NIGHT_STRIDE);

  const cities: TourCity[] = geo.id.map((id, i) => {
    const c = ctx.getCity(id)!;
    for (let k = 1; k <= nights; k++) {
      stay[i * NIGHT_STRIDE + k] = sum(stayCost(ctx, c, settings, k, k));
      stayLast[i * NIGHT_STRIDE + k] = sum(stayCost(ctx, c, settings, k, k + 1));
    }
    return {
      id,
      name: displayName(c.name),
      country: c.country,
      iso2: c.iso2,
      lat: c.lat,
      lon: c.lon,
      population: geo.population[i],
      coastKm: geo.coastKm[i],
      airport: ctx.airportNear?.(id) ?? true,
      bedCheck: ctx.bedCheck?.(id),
      coverage: resolveCost(ctx, id, c.iso2).coverage,
      guessed: worldAverages(ctx, c, settings.tier),
      perDay: sum(stayCost(ctx, c, settings, 10, 10)) / 10 / settings.travellers,
    };
  });

  const byCost = [...cities.keys()].sort((a, b) => cities[a].perDay - cities[b].perDay || a - b);
  const rank = new Float64Array(n);
  byCost.forEach((i, r) => (rank[i] = n > 1 ? r / (n - 1) : 0));

  const near = originNode(origin, cities);
  const partial = { settings, origin, cities };
  const hopCost = new Float64Array(n * n).fill(Infinity);
  const hopHours = new Float64Array(n * n).fill(Infinity);
  const tolls = new Float64Array(n * n).fill(Infinity);
  const apart = new Float32Array(n * n);
  const tooClose = new Uint8Array(n * n);
  const homeCost = new Float64Array(n).fill(Infinity);
  const homeHours = new Float64Array(n).fill(Infinity);
  for (let i = 0; i < n; i++) {
    const h = homeHop(partial, i, near, geo);
    if (h) [homeCost[i], homeHours[i]] = [h.cost.point, h.hours];
    for (let j = i + 1; j < n; j++) {
      apart[i * n + j] = apart[j * n + i] = haversineKm(cities[i].lat, cities[i].lon, cities[j].lat, cities[j].lon);
      if (apart[i * n + j] < MIN_APART_KM) tooClose[i * n + j] = tooClose[j * n + i] = 1;
      const hop = stopHop(partial, i, j, geo);
      if (!hop) continue;
      hopCost[i * n + j] = hopCost[j * n + i] = hop.cost.point;
      hopHours[i * n + j] = hopHours[j * n + i] = hop.hours;
      tolls[i * n + j] = tolls[j * n + i] = hopToll(hop.hours);
    }
  }
  // Against the best on offer, so a match means the same whatever was ticked.
  const match = cities.map((c, i) => matchOf(settings.cares, { population: c.population, coastKm: c.coastKm, lat: c.lat, costRank: rank[i], renown: renownOf(i) }));
  const top = Math.max(...match.filter((_, i) => cities[i].coverage !== 'global-fallback' && !isHome(origin, cities[i])));
  const codes = [...new Set(cities.map((c) => c.iso2))];
  return {
    settings,
    origin,
    nights,
    cities,
    indexOf: new Map(cities.map((c, i) => [c.id, i])),
    match: Float64Array.from(match, (m) => Math.min(1, m / top)),
    stay,
    stayLast,
    hopCost,
    hopHours,
    hopToll: tolls,
    apart,
    tooClose,
    country: Uint8Array.from(cities, (c) => codes.indexOf(c.iso2)),
    arrival: Float64Array.from(cities, (c, i) => (settings.cares.includes('borders') && c.iso2 !== origin.iso2 ? COUNTRY_BONUS * weigh(renownOf(i)) : 0)),
    homeCost,
    homeHours,
  };
}
