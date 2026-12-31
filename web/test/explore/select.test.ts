import { describe, expect, it } from 'vitest';
import { allCities, repository } from '@/lib/data/repository';
import { estimateAll, verdictCodes } from '@/lib/explore/compute';
import factsJson from '@/lib/data/generated/facts.json';
import type { CityFacts } from '@/lib/explore/facts';
import { metricValues, overlooked } from '@/lib/explore/metrics';
import { WORLD_HEIGHT, WORLD_WIDTH, project } from '@/lib/explore/projection';
import { REGION_LABELS, baseOrder, countVerdicts, filterMask, rank } from '@/lib/explore/select';

const input = { originCityId: '1826645935', startDate: '2027-02-10', endDate: '2027-02-15', travellers: 2, tier: 'balanced' } as const;
const est = estimateAll(input, allCities, repository);
const facts = factsJson as unknown as CityFacts;
const values = metricValues(input, est, allCities, facts);
const hidden = overlooked(est, allCities, facts);
const codes = verdictCodes(est.point, 2000);
const none = { region: '', minPopulation: 0, data: 'all', search: '' } as const;
const all = [true, true, true, true] as const;

describe('list and map selection', () => {
  it('unfiltered, covers every city except the origin', () => {
    const mask = filterMask(allCities, est.basis, facts.thin, none);
    const counts = countVerdicts(codes, mask);
    expect(counts.reduce((a, b) => a + b)).toBe(allCities.length - 1);
    for (const sort of ['fit', 'total', 'km'] as const) {
      const list = rank(baseOrder(values, hidden, sort), codes, mask, all, sort);
      expect(new Set(list).size, sort).toBe(allCities.length - 1);
    }
  });

  it('ranks by verdict then size, by cost, and by distance', () => {
    const mask = filterMask(allCities, est.basis, facts.thin, none);
    const pairs = (sort: 'fit' | 'total' | 'km') => {
      const l = rank(baseOrder(values, hidden, sort), codes, mask, all, sort);
      return l.slice(1).map((b, k) => [l[k], b] as const);
    };
    expect(pairs('fit').every(([a, b]) => codes[a] < codes[b] || (codes[a] === codes[b] && a < b))).toBe(true);
    expect(pairs('total').every(([a, b]) => est.point[a] <= est.point[b])).toBe(true);
    expect(pairs('km').every(([a, b]) => est.distanceKm[a] <= est.distanceKm[b])).toBe(true);
  });

  it('hides toggled-off verdicts and applies filters together', () => {
    const mask = filterMask(allCities, est.basis, facts.thin, { region: 'europe', minPopulation: 1_000_000, data: 'city', search: '' });
    const list = rank(baseOrder(values, hidden, 'fit'), codes, mask, [true, true, false, false], 'fit');
    expect(list.length).toBeGreaterThan(0);
    for (const i of list) {
      expect(codes[i]).toBeLessThan(2);
      expect(est.basis[i]).toBe(0);
      expect(allCities[i].population).toBeGreaterThanOrEqual(1_000_000);
    }
  });

  it('lists one city per country, and it is that country’s best', () => {
    const mask = filterMask(allCities, est.basis, facts.thin, none);
    const order = baseOrder(values, hidden, 'day');
    const full = rank(order, codes, mask, all, 'day');
    const one = rank(order, codes, mask, all, 'day', (i) => allCities[i].iso2);
    expect(new Set(one.map((i) => allCities[i].iso2)).size).toBe(one.length);
    for (const i of one) expect(full.find((j) => allCities[j].iso2 === allCities[i].iso2)).toBe(i);
  });

  it('puts cities with nothing known last, never first', () => {
    const list = rank(baseOrder(values, hidden, 'sites'), codes, filterMask(allCities, est.basis, facts.thin, none), all, 'sites');
    const firstUnknown = list.findIndex((i) => Number.isNaN(values.sites[i]));
    expect(firstUnknown).toBeGreaterThan(1000);
    expect(list.slice(firstUnknown).every((i) => Number.isNaN(values.sites[i]))).toBe(true);
  });

  it('can keep only cities whose own prices are well reported', () => {
    const mask = filterMask(allCities, est.basis, facts.thin, { ...none, data: 'checked' });
    const kept = allCities.filter((_, i) => mask[i]);
    expect(kept.length).toBeGreaterThan(500);
    for (const c of kept) expect(repository.getCost(c.id)?.dataQuality, c.name).toBe(1);
  });

  it('searches city and country names without needing accents', () => {
    const mask = filterMask(allCities, est.basis, facts.thin, { ...none, search: ' SAO PAULO ' });
    expect(allCities.some((c, i) => mask[i] === 1 && c.country === 'Brazil')).toBe(true);
  });

  it('every region filter matches at least one city', () => {
    for (const region of Object.keys(REGION_LABELS)) {
      expect(filterMask(allCities, est.basis, facts.thin, { ...none, region }).includes(1), region).toBe(true);
    }
  });
});

describe('projection', () => {
  it('puts every city inside the map', () => {
    for (const c of allCities) {
      const [x, y] = project(c.lon, c.lat);
      expect(x >= 0 && x <= WORLD_WIDTH && y >= 0 && y <= WORLD_HEIGHT, c.name).toBe(true);
    }
  });
});

describe('speed', () => {
  // Runs on every slider frame, so it must be a sliver of 16.7 ms. Typically ~0.2 ms.
  it('re-judges every city against a new budget well inside one frame', () => {
    const times = Array.from({ length: 21 }, (_, k) => {
      const t = performance.now();
      verdictCodes(est.point, 500 + k * 100);
      return performance.now() - t;
    }).sort((a, b) => a - b);
    expect(times[10]).toBeLessThan(5);
  });
});
