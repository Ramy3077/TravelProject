import { resolveCost } from '@/lib/engine/cost';
import type { DataContext } from '@/lib/engine/types';
import { avoidFor, planTrip, variantSettings, type Variant } from './plan';
import { TOUR_GEO, buildProblem, displayName, type Problem } from './problem';
import { NO_BENDS, type Bends, type Outcome, type Plan, type TourSettings } from './types';

export interface TourRequest {
  settings: TourSettings;
  variant: Variant;
  bends: Bends;
}
export interface TourAnswer {
  /** The three trips as first offered, before any changes. */
  offers: Outcome[];
  /** The chosen trip with the traveller's changes. */
  active: Outcome;
}

export const isBent = (b: Bends): boolean =>
  b.pins.length > 0 || b.bans.length > 0 || b.order !== null || Object.keys(b.nights).length > 0;

/** Whether a trip already is what these changes ask for. */
function satisfies(plan: Plan, b: Bends): boolean {
  const nights = new Map(plan.stops.map((s) => [s.city.id, s.nights]));
  return (
    b.pins.every((id) => nights.has(id)) &&
    !b.bans.some((id) => nights.has(id)) &&
    Object.entries(b.nights).every(([id, n]) => nights.get(id) === n) &&
    (b.order === null || b.order.join() === [...nights.keys()].join())
  );
}

/** Answers requests, remembering the last settings so that a pin or a drag re-plans one trip, not three. */
export class Planner {
  private key = '';
  private problems: Problem[] = [];
  private offers: Outcome[] = [];
  constructor(private readonly ctx: DataContext) {}

  answer({ settings, variant, bends }: TourRequest): TourAnswer {
    const key = JSON.stringify(settings);
    if (key !== this.key) {
      this.offers = [];
      const base = buildProblem(settings, this.ctx);
      // Only the budget and pace differ between the trips, so they share the tables.
      this.problems = ([0, 1, 2] as const).map((v) => ({ ...base, settings: variantSettings(settings, v) }));
      this.problems.forEach((p, v) => {
        this.offers.push(planTrip(p, this.ctx, NO_BENDS, avoidFor(p, this.offers.slice(0, v))));
      });
      this.key = key;
    }
    const p = this.problems[variant];
    const offer = this.offers[variant];
    const original = offer.ok ? offer.plan.stops.map((s) => s.city.id) : [];
    const active = isBent(bends) && !(offer.ok && satisfies(offer.plan, bends)) ? planTrip(p, this.ctx, bends, avoidFor(p, this.offers.slice(0, variant)), original) : offer;
    return { offers: this.offers, active };
  }
}

export interface Candidate {
  id: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  /** False when prices are a world average: never suggested, only pinned. */
  priced: boolean;
}
export function candidates(ctx: DataContext): Candidate[] {
  return TOUR_GEO.id.map((id) => {
    const c = ctx.getCity(id)!;
    return { id, name: displayName(c.name), country: c.country, lat: c.lat, lon: c.lon, priced: resolveCost(ctx, id, c.iso2).coverage !== 'global-fallback' };
  });
}
