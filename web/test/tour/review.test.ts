import { describe, expect, it } from 'vitest';
import { repository } from '@/lib/data/repository';
import { explain } from '@/lib/tour/explain';
import { flightHop } from '@/lib/tour/ground';
import { haversineKm } from '@/lib/engine/distance';
import { bruteForce } from '@/lib/tour/exact';
import { costOf, optimise } from '@/lib/tour/optimise';
import { planTrip, variantName } from '@/lib/tour/plan';
import { Planner } from '@/lib/tour/planner';
import { buildProblem, stopHop } from '@/lib/tour/problem';
import { parseTour, tourQuery } from '@/lib/tour/urlState';
import { NO_BENDS, type Bends, type Outcome, type Plan, type TourSettings } from '@/lib/tour/types';

// Cases found in the independent review of the first version.

const find = (name: string, iso2: string) => repository.searchCities(name, 10).find((c) => c.name === name && c.iso2 === iso2)!.id;
const AMSTERDAM = find('Amsterdam', 'NL');
const LONDON = find('London', 'GB');
const NEW_YORK = find('New York', 'US');
const base: TourSettings = {
  originId: LONDON, start: '2027-05-10', days: 14, travellers: 2, tier: 'balanced', budget: 4000,
  cares: ['big', 'sea', 'borders'], pace: 'steady', fly: false,
};
const planOf = (o: Outcome): Plan => {
  if (!o.ok) throw new Error(`no plan: ${JSON.stringify(o)}`);
  return o.plan;
};
const shape = (p: Plan) => p.stops.map((x) => [x.city.id, x.nights]);

describe('trains', () => {
  it('are never offered across borders that no passenger train crosses', () => {
    const p = buildProblem(base, repository);
    const cut = ['AL', 'MK', 'XK', 'GR'];
    p.cities.forEach((a, i) => {
      p.cities.forEach((b, j) => {
        if (i < j && a.iso2 !== b.iso2 && (cut.includes(a.iso2) || cut.includes(b.iso2))) expect(stopHop(p, i, j)?.mode ?? 'none').not.toBe('train');
      });
    });
  });
});

it('calls the second trip slower only when it is', () => {
  expect(variantName(1, 'steady')).toBe('Slower, elsewhere');
  expect(variantName(1, 'slow')).toBe('Elsewhere');
});

it('never says a kept city took nights from itself', () => {
  const p = buildProblem(base, repository);
  const [paris, lyon] = [find('Paris', 'FR'), find('Lyon', 'FR')];
  const trip = (nights: Record<string, number>) => planTrip({ ...p, settings: { ...p.settings, budget: 9000 } }, repository, { ...NO_BENDS, order: [paris, lyon], nights });
  const line = explain(trip({ [paris]: 9 }), trip({ [paris]: 4 }), { kind: 'pin', name: 'Paris' }, (n) => `$${Math.round(n)}`);
  expect(line).toContain('Paris was already in this trip');
});

it('does not blame the nights alone when a kept city pushes others out', () => {
  const planner = new Planner(repository);
  const s = { ...base, budget: 3200 };
  const before = planner.answer({ settings: s, variant: 0, bends: NO_BENDS }).active;
  const after = planner.answer({ settings: s, variant: 0, bends: { ...NO_BENDS, pins: [find('Vienna', 'AT')] } }).active;
  const line = explain(before, after, { kind: 'pin', name: 'Vienna' }, (n) => `$${Math.round(n)}`)!;
  expect(line).toContain('your budget and 13 nights');
}, 30_000);

describe('bending', () => {
  it('lets every + and − work: the other stays shrink below the pace instead of failing', () => {
    let tried = 0;
    for (const pace of ['steady', 'slow'] as const) {
      for (const days of [6, 8, 11, 14]) {
        const s = { ...base, pace, days, budget: 5000 };
        const planner = new Planner(repository);
        const { stops } = planOf(planner.answer({ settings: s, variant: 0, bends: NO_BENDS }).active);
        for (const x of stops) {
          for (const to of [x.nights - 1, x.nights + 1]) {
            if (to < 1 || to > days - 1) continue;
            const now = planOf(planner.answer({ settings: s, variant: 0, bends: { ...NO_BENDS, nights: { [x.city.id]: to } } }).active);
            expect(now.stops.find((y) => y.city.id === x.city.id)?.nights).toBe(to);
            tried++;
          }
        }
      }
    }
    expect(tried).toBeGreaterThan(15);
  }, 30_000);

  it('drops a city from a hand-made order only when no split of the nights can pay for it', () => {
    const order = [find('Vienna', 'AT'), find('Barcelona', 'ES')];
    const p = buildProblem({ ...base, days: 8, budget: 9000 }, repository);
    const [a, b] = order.map((id) => p.indexOf.get(id)!);
    const [x, y] = [p.cities[a], p.cities[b]];
    const hopCost = p.hopCost.slice();
    hopCost[a * p.cities.length + b] = flightHop(haversineKm(x.lat, x.lon, y.lat, y.lon), 2, 'balanced', 1).cost.point;
    const costs = Array.from({ length: 6 }, (_, k) => costOf({ ...p, hopCost }, [a, b], [k + 1, 6 - k]));
    const budget = Math.ceil(Math.min(...costs));
    const out = planOf(planTrip({ ...p, settings: { ...p.settings, budget } }, repository, { ...NO_BENDS, order }));
    expect(out.stops.map((s) => s.city.id)).toEqual(order);
    expect(out.total.point).toBeLessThanOrEqual(budget);
  });

  it('changes nothing when the city to keep is already in the trip', () => {
    const cases: [TourSettings, 0 | 1 | 2, Partial<Bends>][] = [
      [base, 0, {}],
      [{ ...base, tier: 'comfort', travellers: 3, budget: 8532, cares: [], fly: true }, 1, { bans: ['1056953902'] }],
      [{ ...base, originId: NEW_YORK, travellers: 4, days: 18, budget: 9745, cares: ['borders'], pace: 'quick' }, 2, {}],
    ];
    for (const [settings, variant, before] of cases) {
      const planner = new Planner(repository);
      const bends = { ...NO_BENDS, ...before };
      const was = planOf(planner.answer({ settings, variant, bends }).active);
      for (const x of was.stops) expect(shape(planOf(planner.answer({ settings, variant, bends: { ...bends, pins: [x.city.id] } }).active))).toEqual(shape(was));
    }
  }, 30_000);

  it('blames the budget, not the nights, when a fixed stay leaves one night no city can be paid for', () => {
    const nights = { [AMSTERDAM]: 3 };
    const s = { ...base, days: 5, tier: 'comfort' as const, travellers: 4 };
    const poor = planTrip(buildProblem({ ...s, budget: 1500 }, repository), repository, { ...NO_BENDS, nights });
    if (poor.ok || poor.reason !== 'budget') throw new Error(JSON.stringify(poor));
    expect(planTrip(buildProblem({ ...s, budget: poor.needed }, repository), repository, { ...NO_BENDS, nights }).ok).toBe(true);
  });

  it('keeps every stop of a long hand-made order in the link', () => {
    const order = Array.from({ length: 28 }, (_, i) => String(1100000000 + i));
    const q = `days=31&order=${order.join('.')}`;
    const s = parseTour(new URLSearchParams(q), '2026-12-30');
    expect(s.bends.order).toEqual(order);
    expect(parseTour(new URLSearchParams(tourQuery(s)), '2026-12-30')).toEqual(s);
  });

  it('never makes home a stop, even from a link that asks for it', () => {
    const p = buildProblem({ ...base, budget: 4800 }, repository);
    for (const b of [{ pins: [LONDON] }, { nights: { [LONDON]: 3 } }, { order: [LONDON, find('Paris', 'FR')] }]) {
      const out = planTrip(p, repository, { ...NO_BENDS, ...b });
      expect(planOf(out).stops.map((x) => x.city.id)).not.toContain(LONDON);
    }
  });
});

describe('search', () => {
  it('finds the best trip when the budget only just allows one', () => {
    // At a budget of 1046, before beds cost more: scored -0.424 for Valladolid, Braga, Aveiro, as the affordable trip had been dropped.
    const p = buildProblem({ ...base, originId: find('Berlin', 'DE'), days: 10, travellers: 1, tier: 'budget', budget: 1250, cares: ['small', 'north', 'borders'], pace: 'quick', fly: true }, repository);
    const allowed = [['Bilbao', 'ES'], ['Nantes', 'FR'], ['Leiria', 'PT'], ['Braga', 'PT'], ['Aveiro', 'PT'], ['Lyon', 'FR'], ['Valladolid', 'ES'], ['Tours', 'FR']]
      .map(([name, iso2]) => p.cities.findIndex((c) => c.id === find(name, iso2)));
    const exact = bruteForce(p, allowed, [])!;
    const ours = optimise(p, { allowed })!;
    expect(ours.score).toBeCloseTo(exact.score, 6);
    expect(ours.cost).toBeLessThanOrEqual(1250);
  });
  it('does not drop a trip for one that has used up a city it still needs', () => {
    // Scored -0.119 for a detour to Middlesbrough: Eindhoven, Brussels, Canterbury had replaced Eindhoven, Canterbury.
    const p = buildProblem({ ...base, originId: find('Dublin', 'IE'), start: '2027-07-10', days: 10, travellers: 4, tier: 'budget', budget: 5494, cares: ['big', 'north', 'borders'], pace: 'quick' }, repository);
    const at = (name: string, iso2: string) => p.cities.findIndex((c) => c.id === find(name, iso2));
    const allowed = [at('Middlesbrough', 'GB'), at('Brussels', 'BE'), at('Eindhoven', 'NL'), at('Canterbury', 'GB'), at('Norwich', 'GB'), at('Amsterdam', 'NL'), at('Bruges', 'BE'), at('Gent', 'BE')];
    const pins = [at('Eindhoven', 'NL')];
    expect(optimise(p, { allowed, pins })!.score).toBeCloseTo(bruteForce(p, allowed, pins)!.score, 6);
  });
  it('looks again when a long trip with flights comes out poor', () => {
    // At a budget of 3462, before beds cost more: scored 0.081 for eight nights in Bitola; 0.216 was there to be found.
    // At 4260 the first look finds 0.139, and a second one 0.339, as does a search twelve times as wide.
    const p = buildProblem({ ...base, originId: NEW_YORK, days: 16, travellers: 1, tier: 'comfort', budget: 4260, cares: ['small', 'south'], pace: 'slow', fly: true }, repository);
    const allowed = p.cities.map((_, i) => i);
    const found = optimise(p, { allowed })!;
    expect(found.score).toBeGreaterThan(optimise(p, { allowed, width: 2 })!.score + 0.1);
    expect(found.score).toBeCloseTo(optimise(p, { allowed, width: 24 })!.score, 6);
    expect(found.cost).toBeLessThanOrEqual(4260);
  });
});
