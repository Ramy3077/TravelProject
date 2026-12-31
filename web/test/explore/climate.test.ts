import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CityCard } from '@/components/explore/city-card';
import factsJson from '@/lib/data/generated/facts.json';
import factsVersion from '@/lib/data/generated/factsVersion.json';
import { allCities, repository } from '@/lib/data/repository';
import { valueText } from '@/lib/explore/cityView';
import { estimateAll } from '@/lib/explore/compute';
import { DATASET_URL, packDataset, unpackDataset } from '@/lib/explore/dataset';
import type { CityFacts } from '@/lib/explore/facts';
import { failures, metric, metricValues, metricsOf, passing } from '@/lib/explore/metrics';
import { climateAt, readGrid } from '../../scripts/facts';
import sample from '../fixture-data/climate-MADE-UP.json';

// The numbers here are invented. They test the plumbing, not the weather.
const real = factsJson as CityFacts;
const grid = readGrid(sample.csv.join('\n'));
const at = allCities.map((c) => climateAt(grid, c.lat, c.lon));
const withSample: CityFacts = { ...real, climate: { source: 'made up', licence: 'none', period: 'none', high: at.map((c) => c?.high ?? null), wet: at.map((c) => c?.wet ?? null) } };
const input = { originCityId: '1826645935', startDate: '2027-04-28', endDate: '2027-05-08', travellers: 2, tier: 'balanced' } as const;
const est = estimateAll(input, allCities, repository);
const rome = allCities.findIndex((c) => c.name === 'Rome' && c.iso2 === 'IT');
const tokyo = allCities.findIndex((c) => c.name === 'Tokyo');

describe('climate grid', () => {
  it('takes the city’s own square, else a neighbour, also across the date line, else nothing', () => {
    expect(climateAt(grid, 41.6, 12.4)?.high[4]).toBe(23.4);
    expect(climateAt(grid, 42.1, 12.4)?.high[4]).toBe(23.4);
    expect(climateAt(grid, -16.6, 179.9)?.high[0]).toBe(30);
    expect(climateAt(grid, 45, 12.4)).toBeNull();
  });
  it('refuses a file of another shape', () => {
    expect(() => readGrid('lat,lon\n1,2')).toThrow('columns');
    expect(() => readGrid([sample.csv[0], '1,2,3'].join('\n'))).toThrow('Bad row');
  });
});

describe('weather as a layer', () => {
  it('uses the month the middle of the trip falls in, and leaves out cities with none', () => {
    const v = metricValues(input, est, allCities, withSample);
    expect(v.warm[rome]).toBe(23.4);
    expect(v.wet[rome]).toBe(5.6);
    expect(v.warm[tokyo]).toBeNaN();
    const kept = passing(failures(new Uint8Array(allCities.length).fill(1), () => true, v, { warm: [20, null] }));
    expect(kept[rome]).toBe(1);
    expect(kept[tokyo]).toBe(0);
    expect(valueText(metric('warm'), 23.4, 'GBP')).toBe('23°C');
  });

  it('is not offered, coloured or mentioned at all without data', () => {
    const none = { ...real, climate: null };
    expect(metricsOf(none).map((m) => m.id)).toEqual(['total', 'day', 'light', 'sites', 'km']);
    expect(metricsOf(withSample)).toHaveLength(7);
    const card = (facts: CityFacts) => renderToStaticMarkup(createElement(CityCard, {
      city: allCities[rome], index: rome, input, budgetUsd: 2000, currency: 'GBP', dataset: unpackDataset(packDataset(allCities, repository, facts)),
      allDays: est.day, today: '2026-12-31', picked: false, canPick: true, onPick: () => {}, onMonth: () => {}, href: '/', onClose: () => {},
    }));
    expect(card(none)).not.toMatch(/°|wet days|50 km square/);
    expect(card(withSample)).toContain('50 km square');
  });
});

describe('the committed climate', () => {
  it('is either absent, or licensed, dated and in step with the cities', () => {
    const c = real.climate;
    if (c) {
      expect(c.licence).not.toMatch(/TO CONFIRM|none/);
      expect(c.source).not.toContain('made up');
      expect(c.high).toHaveLength(allCities.length);
      expect(c.wet).toHaveLength(allCities.length);
    }
    expect(DATASET_URL).toContain(factsVersion.version);
  });
});
