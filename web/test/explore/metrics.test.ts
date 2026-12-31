import { describe, expect, it } from 'vitest';
import factsJson from '@/lib/data/generated/facts.json';
import tourJson from '@/lib/data/generated/tour.json';
import { allCities, repository } from '@/lib/data/repository';
import { haversineKm } from '@/lib/engine/distance';
import { estimateTrip } from '@/lib/engine/estimate';
import { estimateAll } from '@/lib/explore/compute';
import { dayOfYear, daylightHours, middleOf } from '@/lib/explore/daylight';
import type { CityFacts } from '@/lib/explore/facts';
import {
  METRICS, NO_BIN, RAMPS, along, axisFor, binsOf, edgesOf, failures, metric, metricValues, overlooked, passing, rangeBetween, spread, valueAt,
} from '@/lib/explore/metrics';
import { DOT_COLOURS, dotColour } from '@/lib/explore/renderer';
import heritage from '../../scripts/heritage-sites.json';
import { NEAR_KM, inSnapshot } from '../../scripts/facts';

const facts = factsJson as unknown as CityFacts;
const input = { originCityId: '1826645935', startDate: '2027-02-10', endDate: '2027-02-15', travellers: 2, tier: 'balanced' } as const;
const est = estimateAll(input, allCities, repository);
const values = metricValues(input, est, allCities, facts);
const at = (name: string, iso2: string) => allCities.findIndex((c) => c.name === name && c.iso2 === iso2);

describe('daylight', () => {
  const on = (lat: number, iso: string) => daylightHours(lat, dayOfYear(iso));
  it('matches almanac day lengths to within five minutes', () => {
    // London: 7 h 50 at the winter solstice, 16 h 38 at the summer one. The equator: about 12 h 7 always.
    expect(on(51.5, '2027-12-22')).toBeCloseTo(7 + 50 / 60, 0.9);
    expect(Math.abs(on(51.5, '2027-12-22') - (7 + 50 / 60))).toBeLessThan(5 / 60);
    expect(Math.abs(on(51.5, '2027-06-21') - (16 + 38 / 60))).toBeLessThan(5 / 60);
    for (const d of ['2027-01-10', '2027-04-10', '2027-08-10']) expect(Math.abs(on(0, d) - (12 + 7 / 60))).toBeLessThan(2 / 60);
  });
  it('knows the midnight sun, the polar night and the southern summer', () => {
    expect(on(69.65, '2027-06-21')).toBe(24);
    expect(on(69.65, '2027-12-21')).toBe(0);
    expect(on(-34, '2027-12-21')).toBeGreaterThan(14);
  });
  it('takes the middle of the trip, across a year end and in a leap year', () => {
    expect(middleOf('2027-12-29', '2028-01-04')).toBe('2028-01-01');
    expect(dayOfYear('2028-12-31')).toBe(366);
  });
});

describe('measures', () => {
  it('give the engine’s own day cost, one person, fares left out', () => {
    for (const i of [at('Rome', 'IT'), at('Cairo', 'EG'), 5000]) {
      const { breakdown: b } = estimateTrip({ ...input, destinationCityId: allCities[i].id }, repository);
      expect(values.day[i]).toBeCloseTo(b.accommodation.point / 5 / 2 + (b.food.point + b.localTransport.point) / 6 / 2, 6);
      expect(values.total[i]).toBe(b.total.point);
    }
  });

  it('place every known city in a bin and count each once', () => {
    const everyone = new Uint16Array(allCities.length);
    for (const m of METRICS) {
      const axis = axisFor(m, values[m.id]);
      const bins = binsOf(values[m.id], axis);
      const s = spread(m.id, bins, axis.bins, everyone);
      expect(s.counts.reduce((a, b) => a + b) + s.unknown, m.id).toBe(allCities.length);
      bins.forEach((b, i) => expect(b === NO_BIN).toBe(Number.isNaN(values[m.id][i])));
      for (const t of [0, 0.3, 1]) expect(along(axis, valueAt(axis, t))).toBeCloseTo(t, 9);
    }
  });

  it('gives whole numbers a bin of their own', () => {
    const axis = axisFor(metric('sites'), values.sites);
    binsOf(values.sites, axis).forEach((b, i) => { if (b !== NO_BIN) expect(b).toBe(values.sites[i]); });
  });
});

describe('brushing', () => {
  const mask = new Uint8Array(allCities.length).fill(1);
  const yes = () => true;

  it('goes from bin edges to values and back, open at the ends', () => {
    for (const m of METRICS) {
      const axis = axisFor(m, values[m.id]);
      expect(rangeBetween(axis, 0, axis.bins)).toBeNull();
      expect(rangeBetween(axis, 0, 2)![0]).toBeNull();
      expect(rangeBetween(axis, 2, axis.bins)![1]).toBeNull();
      const [a, b] = edgesOf(axis, rangeBetween(axis, 1, 3)!);
      expect(a, m.id).toBeCloseTo(1, 9);
      expect(b, m.id).toBeCloseTo(3, 9);
    }
  });

  it('keeps exactly the cities inside every range, and none we know nothing about', () => {
    const ranges = { day: [null, 30], sites: [2, null] } as const;
    const kept = passing(failures(mask, yes, values, ranges));
    kept.forEach((k, i) => expect(k === 1, allCities[i].name).toBe(values.day[i] <= 30 && values.sites[i] >= 2));
    expect(kept.reduce((a, b) => a + b)).toBeGreaterThan(10);
  });

  it('gives the weather a bar for each degree, and clips the extremes into the last ones', () => {
    const axis = axisFor(metric('warm'), Float64Array.from([10, 11, 12, 20, NaN]));
    expect([axis.lo, axis.hi, axis.bins]).toEqual([10, 21, 11]);
    expect([...binsOf(Float64Array.from([10, 11, 20, 45]), axis)]).toEqual([0, 1, 10, 10]);
    expect(rangeBetween(axis, 1, 3)).toEqual([11, 12]);
    expect(edgesOf(axis, [11, 12])).toEqual([1, 3]);
  });

  it('leaves a chart whole under its own brush but narrows the others', () => {
    const count = (id: 'day' | 'light', ranges: Parameters<typeof failures>[3]) => {
      const axis = axisFor(metric(id), values[id]);
      return spread(id, binsOf(values[id], axis), axis.bins, failures(mask, yes, values, ranges)).counts.reduce((a, b) => a + b);
    };
    expect(count('day', { day: [null, 20] })).toBe(count('day', {}));
    expect(count('light', { day: [null, 20] })).toBeLessThan(count('light', {}));
  });

  it('keeps verdict toggles out of the mask, as the map applies those itself', () => {
    expect(passing(failures(mask, () => false, values, {})).every((k) => k === 1)).toBe(true);
  });

  // Runs on every frame of a drag, together with redrawing the dots.
  it('re-counts everything well inside one frame', () => {
    const all = METRICS.map((m) => { const axis = axisFor(m, values[m.id]); return { id: m.id, n: axis.bins, bins: binsOf(values[m.id], axis) }; });
    const times = Array.from({ length: 21 }, (_, k) => {
      const t = performance.now();
      const fails = failures(mask, yes, values, { day: [null, 10 + k] });
      passing(fails);
      for (const x of all) spread(x.id, x.bins, x.n, fails);
      return performance.now() - t;
    }).sort((a, b) => a - b);
    expect(times[10]).toBeLessThan(8);
  });
});

describe('overlooked places', () => {
  const score = overlooked(est, allCities, facts);
  it('only offers smaller, second cities with well-reported prices', () => {
    const biggest = new Map<string, number>();
    allCities.forEach((c, i) => { if (!biggest.has(c.iso2)) biggest.set(c.iso2, i); });
    let n = 0;
    score.forEach((s, i) => {
      if (Number.isNaN(s)) return;
      n++;
      expect(allCities[i].population).toBeLessThan(1_000_000);
      expect(biggest.get(allCities[i].iso2)).not.toBe(i);
      expect(repository.getCost(allCities[i].id)?.dataQuality).toBe(1);
    });
    expect(n).toBeGreaterThan(200);
  });
  it('measures against cities about as far away', () => {
    const i = [...score.keys()].filter((k) => !Number.isNaN(score[k])).sort((a, b) => score[a] - score[b])[0];
    const near = [...est.point.keys()].filter((k) => !Number.isNaN(est.point[k])).sort((a, b) => Math.abs(est.distanceKm[a] - est.distanceKm[i]) - Math.abs(est.distanceKm[b] - est.distanceKm[i])).slice(0, 300).map((k) => est.point[k]).sort((a, b) => a - b);
    expect(est.point[i] / near[150]).toBeCloseTo(score[i], 1);
    expect(score[i]).toBeLessThan(0.8);
  });
});

describe('the committed facts', () => {
  it('line up with the cities and their sources', () => {
    for (const list of [facts.thin, facts.tour, facts.near]) expect(list).toHaveLength(allCities.length);
    const inTour = new Set(tourJson.id);
    allCities.forEach((c, i) => {
      expect(facts.tour[i] === 1, c.name).toBe(inTour.has(c.id));
      expect(facts.thin[i] === 1, c.name).toBe(repository.getCost(c.id)?.dataQuality === 0);
      expect(facts.near[i] !== null, c.name).toBe(inSnapshot(c.lat, c.lon));
    });
    expect(facts.heritage).toEqual({ source: heritage.source, licence: heritage.licence, date: heritage.date, nearKm: NEAR_KM });
  });
  it('list the sites truly within reach, nearest first', () => {
    const km = (i: number, s: number) => Math.min(...heritage.sites[s].points.map(([lat, lon]) => haversineKm(allCities[i].lat, allCities[i].lon, lat, lon)));
    for (const i of [at('Rome', 'IT'), at('Prague', 'CZ'), at('London', 'GB'), at('Berlin', 'DE'), at('Algiers', 'DZ')]) {
      const near = facts.near[i]!;
      const d = near.map((s) => km(i, s));
      expect(d).toEqual([...d].sort((a, b) => a - b));
      expect(near.length, allCities[i].name).toBe(heritage.sites.filter((_, s) => km(i, s) <= NEAR_KM).length);
    }
  });
  it('say "not known" where the snapshot does not reach', () => {
    for (const [name, iso2] of [['Tokyo', 'JP'], ['Cairo', 'EG'], ['Lima', 'PE']]) expect(Number.isNaN(values.sites[at(name, iso2)]), name).toBe(true);
  });
});

describe('dot colours', () => {
  it('fit the sprite key and never repeat across layers', () => {
    expect(DOT_COLOURS.length).toBeLessThanOrEqual(32);
    const seen = (['sea', 'glow'] as const).flatMap((r) => RAMPS[r].map((_, k) => dotColour(r, k)));
    expect(new Set([0, 1, 2, 3, ...seen, dotColour('sea', NO_BIN)]).size).toBe(DOT_COLOURS.length);
    expect(DOT_COLOURS[dotColour('glow', 7)]).toBe(RAMPS.glow[7]);
    expect(dotColour('sea', NO_BIN)).toBe(dotColour('glow', NO_BIN));
  });
  it('rise or fall steadily in lightness, so they read in grey', () => {
    const light = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)).reduce((s, v, k) => s + v * [0.2126, 0.7152, 0.0722][k], 0);
    const steady = (r: readonly string[], sign: number) => r.slice(1).every((c, k) => sign * (light(c) - light(r[k])) > 0);
    expect(steady(RAMPS.sea, -1)).toBe(true);
    expect(steady(RAMPS.glow, 1)).toBe(true);
  });
});
