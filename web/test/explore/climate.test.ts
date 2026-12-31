import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CityCard } from '@/components/explore/city-card';
import { existsSync, readFileSync } from 'node:fs';
import factsJson from '@/lib/data/generated/facts.json';
import factsVersion from '@/lib/data/generated/factsVersion.json';
import { allCities, repository } from '@/lib/data/repository';
import { valueText } from '@/lib/explore/cityView';
import { estimateAll } from '@/lib/explore/compute';
import { DATASET_URL, packDataset, unpackDataset } from '@/lib/explore/dataset';
import { HILLY, joinClimate, rowWeather, weatherText, type ClimateFile, type Weather } from '@/lib/explore/climate';
import type { BakedFacts, CityFacts } from '@/lib/explore/facts';
import { QUESTIONS } from '@/lib/explore/questions';
import { WARM_AND_DRY, failures, isWarmAndDry, metric, metricValues, metricsOf, passing } from '@/lib/explore/metrics';
import { parseExplore } from '@/lib/explore/urlState';
import { climateAt, doubtedSquares, readGrid } from '../../scripts/facts';
import sample from '../fixture-data/climate-MADE-UP.json';

// The numbers here are invented. They test the plumbing, not the weather.
const real: CityFacts = { ...(factsJson as unknown as BakedFacts), climate: null };
const committed = JSON.parse(readFileSync('public/climate/climate-by-city.json', 'utf8')) as ClimateFile;
const grid = readGrid(sample.csv.join('\n'));
const at = allCities.map((c) => climateAt(grid, c.lat, c.lon));
const withSample: CityFacts = { ...real, climate: { credit: 'made up', period: 'none', at } };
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
  it('leaves out a square whose seasons do not fit its neighbours, but not one that is just colder', () => {
    const season = [14, 16, 20, 25, 29, 32, 34, 34, 32, 28, 22, 17];
    const wet = Array<number>(12).fill(1);
    const g = new Map<string, number[]>();
    for (const la of [0.25, 0.75, 1.25, 1.75, 2.25]) for (const lo of [0.25, 0.75, 1.25, 1.75, 2.25]) g.set(`${la},${lo}`, [...season, ...wet]);
    g.set('1.25,1.25', [25, 24, 25, 24, 25, 27, 28, 28, 27, 26, 25, 25, ...wet]);
    g.set('0.25,0.25', [...season.map((t) => t - 12), ...wet]);
    const doubted = doubtedSquares(g);
    expect([...doubted]).toEqual(['1.25,1.25']);
    expect(climateAt(g, 1.3, 1.3, doubted)).toBeNull();
    expect(climateAt(g, 1.8, 1.8, doubted)?.spread).toBe(0);
    // Amman is in such a square.
    expect(committed.cities[allCities.find((c) => c.name === 'Amman')!.id]).toBeUndefined();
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
      city: allCities[rome], index: rome, input, budgetUsd: 2000, currency: 'GBP', dataset: { ...unpackDataset(packDataset(allCities, repository, real)), facts },
      allDays: est.day, today: '2026-12-31', picked: false, canPick: true, onPick: () => {}, onMonth: () => {}, href: '/', origin: 'London', onClose: () => {},
    }));
    expect(card(none)).not.toMatch(/°|wet days|50 km across/);
    expect(card(withSample)).toContain('50 km across');
  });
});

describe('what the city view says', () => {
  const w: Weather = { high: Array(12).fill(23), wet: Array(12).fill(1), spread: 2, sea: false, own: true };
  const say = (over: Partial<Weather>) => weatherText({ ...w, ...over }, 'May', 4, 'Here', '1991-2020').join(' ');
  it('marks a loose figure in the list too', () => {
    expect(rowWeather(w, 23, 1)).toBe('23°C, 1 wet day');
    expect(rowWeather({ ...w, spread: 9 }, 24, 14)).toBe('~24°C hilly, 14 wet days');
    expect(rowWeather(null, NaN, NaN)).toBe('weather not known');
    expect(joinClimate(committed, allCities).at[allCities.findIndex((c) => c.name === 'Bogotá' || c.name === 'Bogota')]!.spread).toBeGreaterThanOrEqual(HILLY);
  });
  it('warns about hills, coasts and borrowed squares only where they apply', () => {
    expect(say({})).toMatch(/about 23°C, with 1 wet day in.*50 km across/);
    expect(say({})).not.toMatch(/hills|by the sea|next to it/);
    expect(say({ spread: 9 })).toContain('hills or mountains');
    expect(say({ sea: true })).toContain('by the sea');
    expect(say({ own: false })).toContain('next to it');
    expect(weatherText(null, 'May', 4, 'Here', '')[0]).toContain('no climate figures');
  });
});

describe('the committed climate', () => {
  const climate = joinClimate(committed, allCities);
  const of = (name: string, iso2: string) => climate.at[allCities.findIndex((c) => c.name === name && c.iso2 === iso2)]!;

  it('is a file of its own, with its credit and licence, and none of it is in the other data', () => {
    expect(committed.credit).toBe('Climatic Research Unit, University of East Anglia');
    expect(committed.notice).toContain('Open Database License');
    expect(existsSync('public/climate/NOTICE.txt')).toBe(true);
    expect(factsJson).not.toHaveProperty('climate');
    expect(packDataset(allCities, repository, factsJson as unknown as BakedFacts).facts).not.toHaveProperty('climate');
    expect(DATASET_URL).toContain(factsVersion.version);
  });
  it('covers the cities with believable numbers', () => {
    const ids = new Set(allCities.map((c) => c.id));
    const rows = Object.entries(committed.cities);
    expect(rows.length).toBeGreaterThan(8200);
    for (const [id, v] of rows) {
      expect(ids.has(id)).toBe(true);
      expect(v).toHaveLength(27);
      expect(v.slice(0, 12).every((t) => t > -50 && t < 50)).toBe(true);
      expect(v.slice(12, 24).every((d) => d >= 0 && d <= 31)).toBe(true);
    }
  });
  it('has the seasons the right way round', () => {
    expect(of('London', 'GB').high[6]).toBeGreaterThan(of('London', 'GB').high[0] + 10);
    expect(of('Sydney', 'AU').high[0]).toBeGreaterThan(of('Sydney', 'AU').high[6] + 5);
    expect(of('Mumbai', 'IN').wet[6]).toBeGreaterThan(20);
    expect(of('Mumbai', 'IN').wet[1]).toBeLessThan(2);
  });
  it('answers "warm and dry" with places that are', () => {
    const v = metricValues(input, est, allCities, { ...real, climate });
    const kept = passing(failures(new Uint8Array(allCities.length).fill(1), () => true, v, WARM_AND_DRY));
    const hits = allCities.map((_, i) => i).filter((i) => kept[i]);
    expect(hits.length).toBeGreaterThan(100);
    expect(hits.every((i) => climate.at[i]!.high[4] >= 22 && climate.at[i]!.high[4] <= 31 && climate.at[i]!.wet[4] <= 8)).toBe(true);
    expect(isWarmAndDry(QUESTIONS.find((q) => q.weather)!.answer(parseExplore(new URLSearchParams(), '2026-12-31'), '2026-12-31').ranges ?? {})).toBe(true);
    expect(isWarmAndDry({ warm: [22, 31] })).toBe(false);
  });
});
