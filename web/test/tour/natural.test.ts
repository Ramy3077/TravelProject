import { describe, expect, it } from 'vitest';
import { repository } from '@/lib/data/repository';
import { hopToll, matchOf } from '@/lib/tour/objective';
import { isNatural, naturalness, shortestLoop } from '@/lib/tour/natural';
import { planTrip } from '@/lib/tour/plan';
import { TOUR_GEO, buildProblem } from '@/lib/tour/problem';
import { heritageSites, mapRank, renownOf } from '@/lib/tour/renown';
import { NO_BENDS } from '@/lib/tour/types';
import { REQUESTS } from './requests';

const at = (id: string) => TOUR_GEO.id.indexOf(id);
const find = (name: string, iso2: string) => at(repository.searchCities(name, 10).find((c) => c.name === name && c.iso2 === iso2)!.id);

describe('routes people would take', () => {
  it('passes all five checks on the default trip and on at least 30 of 36 requests, inside every budget', () => {
    const passed = REQUESTS.map((s) => {
      const o = planTrip(buildProblem(s, repository), repository, NO_BENDS);
      if (!o.ok) return false;
      expect(o.plan.total.point).toBeLessThanOrEqual(s.budget);
      expect(o.plan.days).toHaveLength(s.days);
      return isNatural(naturalness(o.plan, s, (id) => renownOf(at(id))));
    });
    expect(passed[0]).toBe(true);
    expect(passed.filter(Boolean).length).toBeGreaterThanOrEqual(30);
  }, 60_000);

  it('knows the shortest way round', () => {
    const p = (lat: number, lon: number) => ({ lat, lon });
    const square = [p(0, 1), p(1, 1), p(1, 0)];
    const best = shortestLoop(p(0, 0), square);
    expect(shortestLoop(p(0, 0), [square[1], square[0], square[2]])).toBeCloseTo(best, 6);
    expect(best).toBeGreaterThan(440);
    expect(best).toBeLessThan(450);
  });
});

describe('renown', () => {
  it('has one row per candidate and only repeats the published figures', () => {
    TOUR_GEO.id.forEach((_, i) => {
      expect(mapRank(i)).toBeGreaterThanOrEqual(0);
      expect(mapRank(i)).toBeLessThanOrEqual(10);
      expect(Number.isInteger(heritageSites(i))).toBe(true);
    });
    expect(renownOf(find('Rome', 'IT'))).toBeGreaterThan(renownOf(find('Latina', 'IT')));
    expect(renownOf(find('Florence', 'IT'))).toBeGreaterThan(renownOf(find('Duisburg', 'DE')));
  });
  it('counts a city’s own World Heritage sites, not a neighbouring country’s', () => {
    // The published points for Prague and Palermo are far out; Gibraltar and Kronborg are across a border.
    for (const [name, iso2] of [['Prague', 'CZ'], ['Palermo', 'IT'], ['Rome', 'IT']]) expect(heritageSites(find(name, iso2))).toBeGreaterThan(0);
    for (const [name, iso2] of [['Algeciras', 'ES'], ['Helsingborg', 'SE']]) expect(heritageSites(find(name, iso2))).toBe(0);
  });
  it('raises a match but never past the best, and makes long hops dearer than two short ones', () => {
    const c = { population: 900_000, coastKm: 5, lat: 45, costRank: 0.5 };
    expect(matchOf(['big'], { ...c, renown: 0.9 })).toBeGreaterThan(matchOf(['big'], { ...c, renown: 0.1 }));
    expect(matchOf(['sea'], { ...c, renown: 1 })).toBeLessThanOrEqual(1);
    expect(hopToll(8)).toBeGreaterThan(2 * hopToll(4));
  });
});
