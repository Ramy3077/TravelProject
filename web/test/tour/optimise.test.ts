import { describe, expect, it } from 'vitest';
import { repository } from '@/lib/data/repository';
import { bruteForce } from '@/lib/tour/exact';
import { ALL_CARES } from '@/lib/tour/objective';
import { costOf, optimise, scoreOf } from '@/lib/tour/optimise';
import { buildProblem, overlandKm, TOUR_GEO } from '@/lib/tour/problem';
import { GROUND, bestHop } from '@/lib/tour/ground';
import { mulberry32 } from './random';

const find = (name: string, iso2: string) => repository.searchCities(name, 10).find((c) => c.name === name && c.iso2 === iso2)!.id;
const at = (name: string, iso2: string) => TOUR_GEO.id.indexOf(find(name, iso2));

describe('optimiser against brute force', () => {
  it('finds the best possible trip in at least 9 of 10 small cases and is never far off', () => {
    const rnd = mulberry32(99);
    const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
    let cases = 0;
    let exactHits = 0;
    let total = 0;
    for (let k = 0; k < 40; k++) {
      const p = buildProblem(
        {
          originId: find('London', 'GB'), start: '2027-05-10', days: 5 + Math.floor(rnd() * 4), travellers: 2,
          tier: pick(['budget', 'balanced'] as const), budget: 900 + rnd() * 2500, cares: ALL_CARES.filter(() => rnd() < 0.4),
          pace: pick(['quick', 'steady'] as const), fly: rnd() < 0.4,
        },
        repository,
      );
      const seed = Math.floor(rnd() * p.cities.length);
      const near = p.cities.map((_, i) => i).sort((a, b) => p.hopHours[seed * p.cities.length + a] - p.hopHours[seed * p.cities.length + b]).slice(0, 50);
      const allowed = [...new Set([seed, ...Array.from({ length: 6 }, () => pick(near))])];
      const pins = rnd() < 0.3 ? [allowed[0]] : [];
      const exact = bruteForce(p, allowed, pins);
      const ours = optimise(p, { allowed, pins });
      expect(ours === null).toBe(exact === null);
      if (!exact || !ours) continue;
      cases++;
      expect(ours.score).toBeLessThanOrEqual(exact.score + 1e-9);
      expect(ours.score).toBeCloseTo(scoreOf(p, ours.stops, ours.nights), 9);
      expect(ours.cost).toBeCloseTo(costOf(p, ours.stops, ours.nights), 9);
      if (exact.score - ours.score < 1e-6) exactHits++;
      total += (exact.score - ours.score) / Math.max(0.1, Math.abs(exact.score));
    }
    expect(cases).toBeGreaterThan(20);
    expect(exactHits / cases).toBeGreaterThanOrEqual(0.9);
    expect(total / cases).toBeLessThan(0.02);
  }, 60_000);
});

describe('ground travel', () => {
  it('goes over land only: tunnels and bridges yes, open sea no', () => {
    const km = (a: [string, string], b: [string, string]) => overlandKm(TOUR_GEO, at(...a), at(...b));
    expect(km(['London', 'GB'], ['Paris', 'FR'])).toBeGreaterThan(340);
    expect(km(['London', 'GB'], ['Paris', 'FR'])).toBeLessThan(420);
    expect(km(['Copenhagen', 'DK'], ['Hamburg', 'DE'])).toBeGreaterThan(300);
    expect(km(['Dublin', 'IE'], ['Liverpool', 'GB'])).toBe(0);
    expect(km(['Helsinki', 'FI'], ['Tallinn', 'EE'])).toBe(0);
    expect(km(['Barcelona', 'ES'], ['Palma', 'ES'])).toBe(0);
  });

  it('never offers a ground journey longer than the limit, and never a flight unless allowed', () => {
    for (let km = 50; km <= 1100; km += 50) {
      for (const tier of ['budget', 'balanced', 'comfort'] as const) {
        const hop = bestHop({ distanceKm: km, overlandKm: km, travellers: 2, tier, season: 1, fly: false, from: 'FR', to: 'DE' });
        if (hop) {
          expect(hop.mode).not.toBe('flight');
          expect(hop.hours).toBeLessThanOrEqual(GROUND.maxHours);
          expect(hop.cost.min).toBeLessThan(hop.cost.point);
        }
      }
    }
    expect(bestHop({ distanceKm: 300, overlandKm: 0, travellers: 1, tier: 'budget', season: 1, fly: false, from: 'FR', to: 'DE' })).toBeNull();
  });
});
