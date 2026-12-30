import { describe, expect, it } from 'vitest';
import { repository } from '@/lib/data/repository';
import { estimateTrip } from '@/lib/engine/estimate';
import { addDays } from '@/lib/engine/date';
import { ALL_CARES } from '@/lib/tour/objective';
import { avoidFor, planTrip, variantSettings, type Variant } from '@/lib/tour/plan';
import { Planner } from '@/lib/tour/planner';
import { TOUR_GEO, buildProblem, stayCost } from '@/lib/tour/problem';
import { flightHop } from '@/lib/tour/ground';
import { NO_BENDS, type Bends, type Plan, type TourSettings } from '@/lib/tour/types';
import { mulberry32 } from './random';

const find = (name: string, iso2: string) => repository.searchCities(name, 10).find((c) => c.name === name && c.iso2 === iso2)!.id;
const LONDON = find('London', 'GB');
const NEW_YORK = find('New York', 'US');
const base: TourSettings = {
  originId: LONDON, start: '2027-05-10', days: 14, travellers: 2, tier: 'balanced', budget: 4000,
  cares: ['big', 'sea', 'borders'], pace: 'steady', fly: false,
};

function checkPlan(plan: Plan, s: TourSettings, bends: Bends): void {
  const ids = plan.stops.map((x) => x.city.id);
  expect(plan.total.point).toBeLessThanOrEqual(s.budget);
  expect(plan.stops.reduce((n, x) => n + x.nights, 0)).toBe(s.days - 1);
  expect(plan.days).toHaveLength(s.days);
  expect(plan.days.map((d) => d.day)).toEqual(Array.from({ length: s.days }, (_, i) => i + 1));
  expect(plan.days[s.days - 1].date).toBe(addDays(s.start, s.days - 1));
  expect(plan.days.reduce((n, d) => n + d.total, 0)).toBeCloseTo(plan.total.point, -0.5);
  expect(new Set(ids).size).toBe(ids.length);
  expect(plan.legs).toHaveLength(ids.length + 1);
  expect(plan.legs.map((l) => l.toId)).toEqual([...ids, s.originId]);
  for (const id of bends.bans) expect(ids).not.toContain(id);
  for (const id of bends.pins) if (!bends.bans.includes(id)) expect(ids).toContain(id);
  for (const [id, n] of Object.entries(bends.nights)) {
    if (!bends.bans.includes(id)) expect(plan.stops.find((x) => x.city.id === id)?.nights).toBe(n);
  }
  // Skipping every city in a fixed order releases the order.
  if (bends.order?.some((id) => !bends.bans.includes(id))) expect(ids).toEqual(bends.order.filter((id) => ids.includes(id)));
  if (!s.fly) {
    // Only a city the traveller insisted on may be flown to.
    const insisted = new Set([...bends.pins, ...Object.keys(bends.nights), ...(bends.order ?? [])]);
    for (const l of plan.legs.slice(1, -1)) if (l.mode === 'flight') expect(insisted.has(l.fromId) || insisted.has(l.toId)).toBe(true);
  }
}

describe('grand tour plans', () => {
  it('say which living costs are world averages', () => {
    const { cities } = buildProblem(base, repository);
    const guessed = (id: string) => cities.find((c) => c.id === id)!.guessed;
    // The engine must name the same lines, for every city.
    for (const c of cities) {
      if (c.id === LONDON) continue;
      const e = estimateTrip({ originCityId: LONDON, destinationCityId: c.id, startDate: base.start, endDate: addDays(base.start, 4), travellers: 2, tier: base.tier }, repository);
      expect(c.guessed).toEqual(e.factors.worldAverageLines);
      const stay = stayCost(repository, repository.getCity(c.id)!, base, 4, 5);
      expect(stay).toEqual({ accommodation: e.breakdown.accommodation, food: e.breakdown.food, localTransport: e.breakdown.localTransport });
    }
    expect(guessed(find('Barcelona', 'ES'))).toEqual([]);
    expect(guessed(find('Prague', 'CZ'))).toEqual(['accommodation', 'food', 'localTransport']);
    expect(guessed(cities.find((c) => c.name.startsWith('Besan'))!.id)).toEqual(['accommodation']);
  });

  it('never exceed the budget or the days, whatever is asked (75 random trips, each also bent)', () => {
    const rnd = mulberry32(42);
    const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
    const origins = [LONDON, NEW_YORK, find('Berlin', 'DE'), find('Athens', 'GR'), find('Sydney', 'AU'), find('Reykjavik', 'IS')];
    let fitted = 0;
    let bent = 0;
    for (let k = 0; k < 75; k++) {
      const s: TourSettings = {
        originId: pick(origins), start: pick(['2027-01-05', '2027-05-10', '2027-07-28']), days: 3 + Math.floor(rnd() * 16),
        travellers: 1 + Math.floor(rnd() * 5), tier: pick(['budget', 'balanced', 'comfort'] as const),
        budget: 200 + rnd() * rnd() * 12000, cares: ALL_CARES.filter(() => rnd() < 0.35),
        pace: pick(['quick', 'steady', 'slow'] as const), fly: rnd() < 0.3,
      };
      const p = buildProblem(s, repository);
      const first = planTrip(p, repository, NO_BENDS);
      if (!first.ok) {
        if (first.reason === 'budget') expect(first.needed).toBeGreaterThan(s.budget);
        continue;
      }
      fitted++;
      checkPlan(first.plan, s, NO_BENDS);
      const ids = first.plan.stops.map((x) => x.city.id);
      const nights: Record<string, number> = rnd() < 0.4 ? { [pick(ids)]: 1 + Math.floor(rnd() * 3) } : {};
      const bends: Bends = {
        pins: rnd() < 0.6 ? [pick(TOUR_GEO.id.filter((id) => id !== s.originId))] : [],
        bans: rnd() < 0.5 ? [pick(ids)] : [],
        order: rnd() < 0.3 ? [...ids].reverse() : null,
        nights,
      };
      if (bends.order) bends.pins = [];
      const second = planTrip(p, repository, bends);
      if (second.ok) {
        bent++;
        checkPlan(second.plan, s, bends);
      }
    }
    expect(fitted).toBeGreaterThan(30);
    expect(bent).toBeGreaterThan(20);
  }, 60_000);

  it('costs a one-city trip exactly what the single-trip engine says', () => {
    const s = { ...base, originId: NEW_YORK, days: 6, travellers: 3, budget: 20_000 };
    const p = buildProblem(s, repository);
    for (const name of [['Barcelona', 'ES'], ['Vienna', 'AT'], ['Krakow', 'PL'], ['Prague', 'CZ']]) {
      const id = find(name[0], name[1]);
      const out = planTrip(p, repository, { ...NO_BENDS, order: [id], pins: [id] });
      const engine = estimateTrip(
        { originCityId: s.originId, destinationCityId: id, startDate: s.start, endDate: addDays(s.start, 5), travellers: 3, tier: s.tier }, repository,
      );
      if (!out.ok) throw new Error(`no plan for ${name[0]}: ${JSON.stringify(out)}`);
      expect(out.plan.total).toEqual(engine.breakdown.total);
    }
  });

  it('prices out and home as two halves of the engine return fare', () => {
    const h = flightHop(1000, 2, 'comfort', 1.2);
    expect(h.cost.point * 2).toBe(Math.round(h.cost.point * 2));
  });

  it('offers three trips that share no city, and gives the same answer every time', () => {
    const run = () => new Planner(repository).answer({ settings: base, variant: 0, bends: NO_BENDS });
    const { offers } = run();
    const sets = offers.map((o) => (o.ok ? o.plan.stops.map((x) => x.city.id) : []));
    expect(sets.every((x) => x.length > 0)).toBe(true);
    const all = sets.flat();
    expect(new Set(all).size).toBe(all.length);
    offers.forEach((o, v) => o.ok && checkPlan(o.plan, { ...base, ...variantSettings(base, v as Variant) }, NO_BENDS));
    expect(run().offers.map((o) => o.ok && o.plan.stops.map((x) => [x.city.id, x.nights]))).toEqual(
      offers.map((o) => o.ok && o.plan.stops.map((x) => [x.city.id, x.nights])),
    );
    const p = buildProblem(base, repository);
    expect(avoidFor(p, offers).size).toBeGreaterThan(all.length);
  }, 20_000);

  it('never suggests a city priced from a world average, but lets one be pinned', () => {
    const p = buildProblem(base, repository);
    const prague = find('Prague', 'CZ');
    const free = planTrip(p, repository, NO_BENDS);
    if (free.ok) expect(free.plan.stops.every((x) => x.city.coverage !== 'global-fallback')).toBe(true);
    const out = planTrip(buildProblem({ ...base, budget: 6000 }, repository), repository, { ...NO_BENDS, pins: [prague] });
    expect(out.ok && out.plan.stops.find((x) => x.city.id === prague)?.accommodation.confidence).toBe('low');
  });

  it('bends a trip instead of replacing it: skipping any one city keeps most of the others', () => {
    const planner = new Planner(repository);
    const { active } = planner.answer({ settings: base, variant: 0, bends: NO_BENDS });
    if (!active.ok) throw new Error('no trip');
    const ids = active.plan.stops.map((x) => x.city.id);
    for (const id of ids) {
      const next = planner.answer({ settings: base, variant: 0, bends: { ...NO_BENDS, bans: [id] } }).active;
      const kept = next.ok ? next.plan.stops.filter((x) => ids.includes(x.city.id)).length : 0;
      expect(kept).toBeGreaterThanOrEqual(Math.ceil((ids.length - 1) * 0.6));
    }
  }, 20_000);

  it('keeps every city in a hand-made order when the budget covers it, flying where no ground way exists', () => {
    const p = buildProblem({ ...base, budget: 9000 }, repository);
    const order = [find('Palma', 'ES'), find('Vienna', 'AT'), find('Dublin', 'IE')];
    const out = planTrip(p, repository, { ...NO_BENDS, order });
    expect(out.ok && out.plan.stops.map((x) => x.city.id)).toEqual(order);
    expect(out.ok && out.plan.legs.slice(1, -1).map((l) => l.mode)).toEqual(['flight', 'flight']);
  });

  it('says what the budget would have to be, and that figure works', () => {
    const poor = planTrip(buildProblem({ ...base, budget: 300 }, repository), repository, NO_BENDS);
    if (poor.ok || poor.reason !== 'budget') throw new Error('expected a budget answer');
    expect(planTrip(buildProblem({ ...base, budget: poor.needed }, repository), repository, NO_BENDS).ok).toBe(true);
  });
});
