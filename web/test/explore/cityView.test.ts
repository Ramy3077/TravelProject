import { describe, expect, it } from 'vitest';
import { convertBudget } from '@/lib/currency';
import factsJson from '@/lib/data/generated/facts.json';
import { allCities, repository } from '@/lib/data/repository';
import { estimateTrip } from '@/lib/engine/estimate';
import { heritageText, hoursText, inMonth, shareAbove, whyThisMuch, yearOf } from '@/lib/explore/cityView';
import type { CityFacts } from '@/lib/explore/facts';
import { QUESTIONS, ownTrip } from '@/lib/explore/questions';
import { grandTourHref } from '@/lib/explore/tourLink';
import { exploreQuery, parseExplore } from '@/lib/explore/urlState';
import { Planner } from '@/lib/tour/planner';
import { parseTour, toSettings } from '@/lib/tour/urlState';

const TODAY = '2026-12-31';
const LONDON = '1826645935';
const facts = factsJson as unknown as CityFacts;
const city = (name: string, iso2: string) => allCities.find((c) => c.name === name && c.iso2 === iso2)!;
const base = parseExplore(new URLSearchParams(''), TODAY);

describe('moving a trip to another month', () => {
  it('picks the next time that month comes round, on a day it has', () => {
    expect(inMonth('2027-05-10', 2, TODAY)).toBe('2027-02-10');
    expect(inMonth('2027-05-31', 2, TODAY)).toBe('2027-02-28');
    expect(inMonth('2027-05-10', 2, '2027-02-10')).toBe('2028-02-10');
  });
});

describe('the city view', () => {
  const rome = city('Rome', 'IT');
  const input = { originCityId: LONDON, startDate: '2027-02-10', endDate: '2027-02-15', travellers: 2, tier: 'balanced' } as const;
  const e = estimateTrip({ ...input, destinationCityId: rome.id }, repository);

  it('explains with the figures it shows', () => {
    const lines = whyThisMuch(e, 2, 2000, Float64Array.of(10, 20, 1000, 1000), 'USD');
    const parts = [e.breakdown.transport, e.breakdown.accommodation, e.breakdown.food, e.breakdown.localTransport].map((r) => r.point);
    expect(lines[0]).toContain(`${Math.round((100 * Math.max(...parts)) / e.breakdown.total.point)}% of the total`);
    expect(lines[1]).toContain('Days cost more in 50% of cities');
    expect(lines[3]).toContain('off-peak');
    expect(whyThisMuch(e, 2, 1, Float64Array.of(1), 'USD')[2]).toBe('The budget does not cover a single day there.');
  });

  it('prices each month as the engine would, and this month as shown', () => {
    const year = yearOf(input, rome.id, repository, TODAY);
    expect(year).toHaveLength(12);
    expect(year[1]).toMatchObject({ current: true, total: e.breakdown.total.point });
    expect(year[6].total).toBe(estimateTrip({ ...input, startDate: '2027-07-10', endDate: '2027-07-15', destinationCityId: rome.id }, repository).breakdown.total.point);
    expect(year[5].light).toBeGreaterThan(year[11].light);
  });

  it('never calls a gap in our list "none"', () => {
    const at = (c: { id: string }) => allCities.findIndex((x) => x.id === c.id);
    expect(heritageText(facts, at(city('Tokyo', 'JP')))).toContain('no World Heritage list');
    expect(heritageText(facts, at(rome))).toMatch(/^\d+ cultural World Heritage sites within 50 km: /);
  });

  it('writes hours plainly and ignores unknown values when placing a city', () => {
    expect([hoursText(9.99), hoursText(9.5), hoursText(0), hoursText(24)]).toEqual(['10 h', '9 h 30', 'no sunrise', 'no sunset']);
    expect(shareAbove(Float64Array.of(1, 2, NaN, 3), 1)).toBe(67);
  });
});

describe('questions', () => {
  it.each(QUESTIONS.map((q) => [q.ask, q] as const))('"%s" is a setting the address bar can hold', (_ask, q) => {
    const s = { ...base, ...q.answer(base, TODAY) };
    expect(parseExplore(new URLSearchParams(exploreQuery(s)), TODAY)).toEqual(s);
  });
});

describe('from the map to Grand Tour', () => {
  const plan = (stops: ReturnType<typeof city>[], query: string) => {
    const { trip } = parseExplore(new URLSearchParams(query), TODAY);
    const s = parseTour(new URLSearchParams(grandTourHref(trip, stops, TODAY).split('?')[1]), TODAY);
    return { trip, s, answer: new Planner(repository).answer({ settings: toSettings(s), variant: s.variant, bends: s.bends }) };
  };

  it('carries the budget, dates, people, style and cities, and the planner accepts them', () => {
    const stops = [city('Lyon', 'FR'), city('Turin', 'IT'), city('Marseille', 'FR')];
    const { trip, s, answer } = plan(stops, 'start=2027-05-03&end=2027-05-13&people=2&budget=2600&cur=EUR&style=budget');
    expect(s).toMatchObject({ from: trip.from, start: '2027-05-03', days: 11, people: 2, budget: 2600, cur: 'EUR', style: 'budget', fly: false });
    expect(s.bends.pins).toEqual(stops.map((c) => c.id));
    expect(answer.active.ok && answer.active.plan.stops.map((x) => x.city.id)).toEqual(expect.arrayContaining(s.bends.pins));
  });

  it('allows flights for cities far apart and a quick pace for a short trip', () => {
    const { s, answer } = plan([city('Lisbon', 'PT'), city('Athens', 'GR')], 'start=2027-05-03&end=2027-05-06&budget=4000');
    expect(s).toMatchObject({ fly: true, pace: 'quick', days: 4 });
    expect(answer.active.ok).toBe(true);
  });
});

describe('one question after another', () => {
  const mine = parseExplore(new URLSearchParams(), TODAY);
  const cheap = QUESTIONS[0].answer(mine, TODAY).trip!;
  const asked = { own: mine.trip, set: cheap };

  it('gives the next question the trip chosen by hand, not the £400 of the last one', () => {
    expect(cheap).toMatchObject({ budget: 400, style: 'budget', people: 1 });
    expect(ownTrip(cheap, asked)).toEqual(mine.trip);
  });

  it('keeps what was changed by hand since', () => {
    expect(ownTrip({ ...cheap, budget: 650 }, asked)).toEqual({ ...mine.trip, budget: 650 });
    expect(ownTrip({ ...cheap, from: '1', people: 3 }, asked)).toEqual({ ...mine.trip, from: '1', people: 3 });
    expect(ownTrip({ ...cheap, end: '2027-02-20' }, asked)).toEqual({ ...mine.trip, start: cheap.start, end: '2027-02-20' });
  });

  it('follows a change of currency', () => {
    const back = ownTrip({ ...cheap, cur: 'EUR', budget: convertBudget(cheap.budget, cheap.cur, 'EUR') }, asked);
    expect(back).toMatchObject({ cur: 'EUR', budget: convertBudget(mine.trip.budget, mine.trip.cur, 'EUR') });
  });

  it('leaves a trip alone before any question', () => expect(ownTrip(mine.trip, null)).toBe(mine.trip));
});
