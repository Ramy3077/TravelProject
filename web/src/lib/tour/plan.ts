import { addDays, monthOf } from '@/lib/engine/date';
import { haversineKm } from '@/lib/engine/distance';
import { sumRanges, weakestConfidence } from '@/lib/engine/money';
import { seasonality } from '@/lib/engine/seasonality';
import type { DataContext } from '@/lib/engine/types';

import { leastNights, optimise, type Route, type Rules } from './optimise';
import { flightHop } from './ground';
import { hopToll } from './objective';
import { TOUR_GEO, homeHop, isHome, originNode, pairIndex, stayCost, stopHop, type Problem } from './problem';
import type { Bends, DayCost, Leg, Outcome, Pace, Plan, Stop, TourSettings } from './types';

// Turns a route into the full plan the page shows, and asks the optimiser for
// the three trips on offer.

function overlandPath(i: number, j: number): [number, number][] {
  const flat = TOUR_GEO.paths[pairIndex(i, j, TOUR_GEO.id.length)];
  if (!flat) return [];
  const v = flat.split(' ').map(Number);
  const out: [number, number][] = [];
  for (let k = 0; k < v.length; k += 2) out.push([v[k], v[k + 1]]);
  return i < j ? out : out.reverse();
}

function flyBetween(p: Problem, i: number, j: number) {
  const [a, b] = [p.cities[i], p.cities[j]];
  const { travellers, tier, start } = p.settings;
  return flightHop(haversineKm(a.lat, a.lon, b.lat, b.lon), travellers, tier, seasonality(monthOf(start), b.lat).multiplier);
}

/**
 * The tables a bent trip is planned with:
 *  - a city the traveller insists on can be reached by air where no ground
 *    journey exists, even if flights are otherwise off;
 *  - the cities of the trip being bent get a head start, so that skipping one
 *    bends the trip instead of replacing it with a different one.
 */
function bentProblem(p: Problem, insisted: readonly number[], among: readonly number[], original: readonly number[]): Problem {
  const n = p.cities.length;
  const hopCost = insisted.length ? p.hopCost.slice() : p.hopCost;
  const hopHours = insisted.length ? p.hopHours.slice() : p.hopHours;
  const tolls = insisted.length ? p.hopToll.slice() : p.hopToll;
  for (const i of insisted) {
    for (const j of among) {
      if (i === j || hopCost[i * n + j] < Infinity || !p.cities[i].airport || !p.cities[j].airport) continue;
      const hop = flyBetween(p, i, j);
      hopCost[i * n + j] = hopCost[j * n + i] = hop.cost.point;
      hopHours[i * n + j] = hopHours[j * n + i] = hop.hours;
      tolls[i * n + j] = tolls[j * n + i] = hopToll(hop.hours);
    }
  }
  const match = p.match.slice();
  for (const i of original) match[i] += HEAD_START;
  return { ...p, hopCost, hopHours, hopToll: tolls, match };
}
/** On the 0 to 1 match scale. Large enough to hold a trip together, small enough to let a poor fit go. */
export const HEAD_START = 0.35;
const FEW_NEIGHBOURS = 12;

export function toPlan(p: Problem, route: Route, ctx: DataContext): Plan {
  const { settings: s, origin } = p;
  const near = originNode(origin, p.cities);
  const count = route.stops.length;

  const legs: Leg[] = [];
  for (let i = 0; i <= count; i++) {
    const from = route.stops[i - 1];
    const to = route.stops[i];
    const home = i === 0 || i === count;
    const hop = home ? homeHop(p, i === 0 ? to : from, near)! : (stopHop(p, from, to) ?? flyBetween(p, from, to));
    const a = i === 0 ? near.node : from;
    const b = i === count ? near.node : to;
    legs.push({
      ...hop,
      fromId: i === 0 ? origin.id : p.cities[from].id,
      toId: i === count ? origin.id : p.cities[to].id,
      via: hop.mode === 'flight' ? [] : overlandPath(a, b),
    });
  }

  let firstDay = 0;
  const stops: Stop[] = route.stops.map((c, i) => {
    const nights = route.nights[i];
    const days = nights + (i === count - 1 ? 1 : 0);
    const stop: Stop = { city: p.cities[c], nights, days, firstDay, match: p.match[c], ...stayCost(ctx, p.cities[c], s, nights, days) };
    firstDay += nights;
    return stop;
  });

  const days: DayCost[] = [];
  stops.forEach((stop, i) => {
    for (let k = 0; k < stop.days; k++) {
      const day = stop.firstDay + k;
      const taken = [...(k === 0 ? [i] : []), ...(day === s.days - 1 ? [count] : [])];
      const travel = taken.reduce((sum, l) => sum + legs[l].cost.point, 0);
      const bed = k < stop.nights ? stop.accommodation.point / stop.nights : 0;
      const food = stop.food.point / stop.days;
      const around = stop.localTransport.point / stop.days;
      days.push({ day: day + 1, date: addDays(s.start, day), stop: i, travel, bed, food, around, total: travel + bed + food + around, legs: taken });
    }
  });

  return {
    origin: { id: origin.id, name: origin.name, country: origin.country, lat: origin.lat, lon: origin.lon, airport: ctx.airportNear?.(origin.id) ?? true },
    stops,
    legs,
    days,
    total: sumRanges([...legs.map((l) => l.cost), ...stops.flatMap((x) => [x.accommodation, x.food, x.localTransport])]),
    travelConfidence: weakestConfidence(legs.map((l) => l.cost.confidence)),
    hours: legs.reduce((sum, l) => sum + l.hours, 0),
    countries: [...new Set(stops.map((x) => x.city.country))],
    score: route.score,
  };
}

/** The best trip under the traveller's own changes, or why there is none. */
export function planTrip(p: Problem, ctx: DataContext, bends: Bends, avoid: ReadonlySet<number> = new Set(), original: readonly string[] = []): Outcome {
  const at = (id: string) => p.indexOf.get(id);
  const idx = (ids: readonly string[]) => [...new Set(ids.map(at).filter((i): i is number => i !== undefined))];
  const bans = new Set(idx(bends.bans));
  const self = at(p.origin.id);
  if (self !== undefined) bans.add(self); // home is where the trip starts, never a stop
  const order = bends.order ? idx(bends.order).filter((i) => !bans.has(i)) : null;
  const fixedNights = new Map<number, number>();
  for (const [id, n] of Object.entries(bends.nights)) {
    const i = at(id);
    if (i !== undefined && !bans.has(i) && (!order || order.includes(i))) fixedNights.set(i, n);
  }
  const pins = [...new Set([...idx(bends.pins), ...fixedNights.keys()])].filter((i) => !bans.has(i) && (!order || order.includes(i)));
  const allowed = p.cities
    .map((_, i) => i)
    .filter((i) => {
      if (bans.has(i)) return false;
      if (pins.includes(i)) return true;
      // Never suggest a city priced from a world average, one in a country with a travel warning, one whose beds
      // our own check found far dearer, or the traveller's own.
      return (ctx.adviceClear?.(p.cities[i]) ?? true) && !avoid.has(i) && p.cities[i].coverage !== 'global-fallback' && p.cities[i].bedCheck === undefined && !isHome(p.origin, p.cities[i]);
    });

  const rules: Rules = {
    allowed,
    pins,
    order: order && order.length > 0 ? order : null,
    fixedNights: fixedNights.size ? fixedNights : undefined,
    // Costs carry half dollars; flooring keeps the rounded total inside the budget.
    budget: Math.floor(p.settings.budget),
    ...(order ? { width: 40 } : pins.length > 1 ? { width: 12 } : {}),
  };
  const home = idx(original);
  const n = p.cities.length;
  const ordered = rules.order ? order! : null;
  // An island has too few neighbours by land to build a trip around.
  const isolated = (i: number) => allowed.reduce((c, j) => c + (p.hopCost[i * n + j] < Infinity ? 1 : 0), 0) < FEW_NEIGHBOURS;
  let bent = bentProblem(p, ordered ?? pins.filter(isolated), ordered ?? allowed, home);
  /** Shorter stays than the pace asks for, before giving up on what the traveller fixed. */
  const squeeze = (r: Rules): Route | null => {
    for (let least = leastNights(p, r.pins?.length ?? 0); least >= 1; least--) {
      const found = optimise(bent, { ...r, least });
      if (found) return found;
    }
    return null;
  };
  let route: Route | null = null;
  const loose = pins.filter((i) => !fixedNights.has(i));
  if (!ordered && loose.length > 0) {
    // If the best trip has the kept cities anyway, keeping them must change nothing.
    const free = optimise(bent, { ...rules, pins: [...fixedNights.keys()], width: fixedNights.size > 1 ? 12 : undefined });
    if (free && loose.every((i) => free.stops.includes(i))) route = free;
  }
  // A hand-made order keeps every city if the money allows; only then may some drop out.
  route ??= (ordered ? squeeze({ ...rules, pins: ordered }) : null) ?? (rules.fixedNights ? squeeze(rules) : optimise(bent, rules));
  if (!route && !ordered && pins.length > 1) {
    // The must-see cities cannot be joined over land: let any of them be flown to.
    bent = bentProblem(p, pins, allowed, home);
    route = optimise(bent, rules);
  }
  if (route) return { ok: true, plan: toPlan(p, route, ctx) };

  const mustNights = pins.reduce((s, i) => s + (fixedNights.get(i) ?? 1), 0);
  if (mustNights > p.nights) return { ok: false, reason: 'nights' };
  const cheapest = [...allowed].sort((a, b) => p.cities[a].perDay - p.cities[b].perDay).slice(0, 90);
  // Cheap cities may all be out of a must-see city's reach, so its cheapest neighbours count too.
  const beside = pins.flatMap((i) => allowed.filter((j) => p.hopCost[i * n + j] < Infinity).sort((a, b) => p.cities[a].perDay - p.cities[b].perDay).slice(0, 20));
  const least = optimise(bent, { ...rules, goal: 'cheapest', width: 2, least: rules.fixedNights || ordered ? 1 : undefined, allowed: [...new Set([...pins, ...cheapest, ...beside])] });
  // The search is not exhaustive: the cheapest trip may fit after all.
  if (least && least.cost <= rules.budget!) return { ok: true, plan: toPlan(p, least, ctx) };
  if (least) return { ok: false, reason: 'budget', needed: Math.ceil(least.cost) };
  const cutOff = ordered?.length && [ordered[0], ordered[ordered.length - 1]].some((i) => p.homeCost[i] === Infinity);
  return { ok: false, reason: !cutOff && (fixedNights.size || order) ? 'nights' : 'unreachable' };
}

// ---- three different trips --------------------------------------------------

export type Variant = 0 | 1 | 2;
export const VARIANTS: { name: string; what: string }[] = [
  { name: 'Best match', what: 'The most of what you asked for' },
  { name: 'Slower, elsewhere', what: 'Longer stays, none of the same cities' },
  { name: 'Money left over', what: 'Two thirds of the budget, a third set of cities' },
];
/** Nothing is slower than slow, so there the second trip only goes elsewhere. */
export const variantName = (v: Variant, pace: Pace): string => (v === 1 && pace === 'slow' ? 'Elsewhere' : VARIANTS[v].name);
const SLOWER: Record<Pace, Pace> = { quick: 'steady', steady: 'slow', slow: 'slow' };
const THRIFTY = 0.66;
/** Another trip may not stop this close to a city in an earlier one. */
const ELSEWHERE_KM = 120;

export function variantSettings(s: TourSettings, v: Variant): TourSettings {
  if (v === 1) return { ...s, pace: SLOWER[s.pace] };
  if (v === 2) return { ...s, budget: s.budget * THRIFTY };
  return s;
}

/** Cities a later trip must avoid so that it is genuinely different. */
export function avoidFor(p: Problem, earlier: readonly Outcome[]): Set<number> {
  const used = earlier.flatMap((o) => (o.ok ? o.plan.stops.map((x) => x.city) : []));
  const out = new Set<number>();
  p.cities.forEach((c, i) => {
    if (used.some((u) => u.id === c.id || haversineKm(u.lat, u.lon, c.lat, c.lon) < ELSEWHERE_KM)) out.add(i);
  });
  return out;
}
