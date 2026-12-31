import { describe, expect, it } from 'vitest';
import { merge, type Answered } from '@/components/tour/use-planner';
import { repository } from '@/lib/data/repository';
import { isNatural, naturalness } from '@/lib/tour/natural';
import { variantSettings } from '@/lib/tour/plan';
import { Planner, type TourRequest } from '@/lib/tour/planner';
import { bestHop } from '@/lib/tour/ground';
import { TOUR_GEO, buildProblem, overlandKm } from '@/lib/tour/problem';
import { renownOf } from '@/lib/tour/renown';
import { NO_BENDS } from '@/lib/tour/types';
import { REQUESTS } from './requests';

const ask = (k: number, variant: 0 | 1 | 2 = 0): TourRequest => ({ settings: REQUESTS[k], variant, bends: NO_BENDS });

describe('the early answer', () => {
  it('gives the chosen trip first, and it is the one the full answer has', () => {
    const [early, full] = [...new Planner(repository).steps(ask(0))];
    expect(early.offers).toHaveLength(1);
    expect(full.offers).toHaveLength(3);
    expect(full.active).toEqual(early.active);
    expect(full.offers[0]).toEqual(early.active);
  });
  it('can be abandoned for another request and picked up again', () => {
    const planner = new Planner(repository);
    planner.steps(ask(0)).next();
    planner.steps(ask(1)).next();
    planner.steps(ask(0)).next();
    expect(planner.answer(ask(0))).toEqual(new Planner(repository).answer(ask(0)));
  });
  it('keeps earlier offers on screen until new ones arrive, and the same trip object', () => {
    const [early, full] = [...new Planner(repository).steps(ask(0))];
    const shown = (id: number, answer: typeof early): Answered => ({ id, request: ask(0), answer, ms: 1 });
    const settled = merge(merge(null, shown(1, early)), shown(1, { ...full, active: structuredClone(full.active) }));
    expect(settled.answer.active).toBe(early.active);
    expect(settled.answer.offers).toHaveLength(3);
    const next = merge(settled, shown(2, early));
    expect(next.answer.offers).toHaveLength(3);
    expect(next.answer.weakThird).toBe(full.weakThird);
  });
});

describe('the third trip', () => {
  it('is called weak exactly when it fails one of the five checks', () => {
    const weak = REQUESTS.slice(0, 14).map((s, k) => {
      const { offers, weakThird } = new Planner(repository).answer(ask(k));
      const third = offers[2];
      const good = !third.ok || isNatural(naturalness(third.plan, variantSettings(s, 2), (id) => renownOf(TOUR_GEO.id.indexOf(id))));
      expect(weakThird).toBe(!good);
      return weakThird;
    });
    expect(weak).toContain(true);
    expect(weak).toContain(false);
  }, 30_000);
});

describe('reused tables', () => {
  it('give the same trips as a fresh start when only the budget or pace moved', () => {
    const planner = new Planner(repository);
    planner.answer(ask(0));
    for (const change of [{ budget: 2000 }, { pace: 'slow' as const }, { days: 9 }, { cares: ['north' as const] }]) {
      const request = { ...ask(0), settings: { ...REQUESTS[0], ...change } };
      expect(planner.answer(request)).toEqual(new Planner(repository).answer(request));
    }
  }, 30_000);
  it('skip only journeys no train or coach could make', () => {
    // Every pair, against the rule spelled out without the shortcut.
    const p = buildProblem(REQUESTS[0], repository);
    const n = p.cities.length;
    let within = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const over = overlandKm(TOUR_GEO, i, j);
      const hop = bestHop({ distanceKm: 1, overlandKm: over, travellers: 2, tier: 'balanced', season: 1, fly: false, from: p.cities[i].iso2, to: p.cities[j].iso2 });
      if (hop) within++;
      if ((hop === null) !== (p.hopCost[i * n + j] === Infinity)) throw new Error(`${p.cities[i].name} to ${p.cities[j].name}`);
    }
    expect(within).toBeGreaterThan(1000);
  });
});
