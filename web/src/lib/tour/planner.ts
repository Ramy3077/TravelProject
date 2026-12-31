import { resolveCost } from '@/lib/engine/cost';
import type { DataContext } from '@/lib/engine/types';
import { isNatural, naturalness } from './natural';
import { avoidFor, planTrip, variantSettings, type Variant } from './plan';
import { TOUR_GEO, buildProblem, displayName, type Problem } from './problem';
import { renownOf } from './renown';
import { NO_BENDS, type Bends, type Outcome, type Plan, type TourSettings } from './types';

export interface TourRequest {
  settings: TourSettings;
  variant: Variant;
  bends: Bends;
}
export interface TourAnswer {
  /** The trips as first offered, before any changes. Fewer than three while the rest are being worked out. */
  offers: Outcome[];
  /** The third trip fails one of the five checks in natural.ts, so it is not worth suggesting. */
  weakThird: boolean;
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
  private tablesKey = '';
  private tables: Problem | null = null;
  private problems: Problem[] = [];
  private offers: Outcome[] = [];
  constructor(private readonly ctx: DataContext) {}

  answer(request: TourRequest): TourAnswer {
    let last!: TourAnswer;
    for (const a of this.steps(request)) last = a;
    return last;
  }

  /** The chosen trip as soon as it is known, then again with every offer. Safe to abandon between the two. */
  *steps({ settings, variant, bends }: TourRequest): Generator<TourAnswer> {
    const key = JSON.stringify(settings);
    if (key !== this.key) {
      this.offers = [];
      // Costs, times and matches do not depend on budget or pace, so moving the budget keeps them.
      const tablesKey = JSON.stringify({ ...settings, budget: 0, pace: '' });
      if (!this.tables || tablesKey !== this.tablesKey) this.tables = buildProblem(settings, this.ctx);
      this.tablesKey = tablesKey;
      const base = this.tables;
      // Only the budget and pace differ between the trips, so they share the tables.
      this.problems = ([0, 1, 2] as const).map((v) => ({ ...base, settings: variantSettings(settings, v) }));
      this.key = key;
    }
    this.offerUpTo(variant);
    const p = this.problems[variant];
    const offer = this.offers[variant];
    const original = offer.ok ? offer.plan.stops.map((s) => s.city.id) : [];
    const active = isBent(bends) && !(offer.ok && satisfies(offer.plan, bends)) ? planTrip(p, this.ctx, bends, avoidFor(p, this.offers.slice(0, variant)), original) : offer;
    if (this.offers.length < this.problems.length) {
      yield { offers: [...this.offers], active, weakThird: false };
      this.offerUpTo(2);
    }
    yield { offers: [...this.offers], active, weakThird: this.isWeak(2) };
  }

  /** Each trip avoids the cities of those before it, so they are found in order. */
  private offerUpTo(v: Variant): void {
    while (this.offers.length <= v) {
      const p = this.problems[this.offers.length];
      this.offers.push(planTrip(p, this.ctx, NO_BENDS, avoidFor(p, this.offers)));
    }
  }

  private isWeak(v: Variant): boolean {
    const o = this.offers[v];
    const p = this.problems[v];
    return o.ok && !isNatural(naturalness(o.plan, p.settings, (id) => renownOf(p.indexOf.get(id)!)));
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
