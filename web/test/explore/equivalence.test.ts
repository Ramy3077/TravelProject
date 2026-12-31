import { describe, expect, it } from 'vitest';
import { GET as datasetGET } from '@/app/api/explore/dataset/route';
import { allCities, repository } from '@/lib/data/repository';
import { assessAffordability, verdictFor } from '@/lib/engine/afford';
import { estimateTrip } from '@/lib/engine/estimate';
import { toUsd } from '@/lib/currency';
import { BASES, NO_VERDICT, VERDICTS, basisOf, estimateAll, verdictCodes, type TripInput } from '@/lib/explore/compute';
import { readPackedDataset, unpackDataset } from '@/lib/explore/dataset';

// The promise of the map: a city's colour is the verdict you get when you click
// through. Checked for every city, against the server's own path, using the
// dataset exactly as the browser receives it (packed, serialised, unpacked).

const LONDON = '1826645935';
const packed = await readPackedDataset(datasetGET());
const client = unpackDataset(packed);

const base: TripInput = {
  originCityId: LONDON, startDate: '2027-02-10', endDate: '2027-02-15', travellers: 2, tier: 'balanced',
};

describe('map verdict equals single-trip verdict', () => {
  it('holds for every city through assessAffordability, the function behind POST /api/trips/afford', { timeout: 60_000 }, () => {
    const budget = toUsd(1500, 'GBP');
    const est = estimateAll(base, client.cities, client.ctx);
    const codes = verdictCodes(est, budget);
    const wrong: string[] = [];
    let checked = 0;
    for (let i = 0; i < allCities.length; i++) {
      const city = allCities[i];
      if (city.id === LONDON) {
        expect(codes[i]).toBe(NO_VERDICT);
        continue;
      }
      const single = assessAffordability({ budget, input: { ...base, destinationCityId: city.id }, ctx: repository });
      const { total } = single.estimate.breakdown;
      if (VERDICTS[codes[i]] !== single.verdict || est.point[i] !== total.point || est.min[i] !== total.min || est.max[i] !== total.max) {
        wrong.push(city.name);
      }
      checked++;
    }
    expect(wrong).toEqual([]);
    expect(checked).toBe(allCities.length - 1);
  });

  // The levers make the full assessment slow, and do not affect the verdict. These
  // scenarios check the two steps the verdict is made of, over every city again.
  const scenarios: [string, TripInput, number[]][] = [
    ['Sydney, July, solo, budget', { originCityId: '1036074917', startDate: '2027-07-01', endDate: '2027-07-31', travellers: 1, tier: 'budget' }, [400, 2000, 9000]],
    ['New York, December, family of 5, comfort', { originCityId: '1840034016', startDate: '2026-12-20', endDate: '2026-12-27', travellers: 5, tier: 'comfort' }, [1000, 12_345.67, 50_000]],
    ['one night for eight', { ...base, endDate: '2027-02-11', travellers: 8 }, [0.01, 3333, 10_000_000]],
  ];
  it.each(scenarios)('holds for every city: %s', (_name, input, budgets) => {
    expect(repository.getCity(input.originCityId)).toBeDefined();
    const est = estimateAll(input, client.cities, client.ctx);
    const wrong: string[] = [];
    const codes = budgets.map((b) => verdictCodes(est, b));
    allCities.forEach((city, i) => {
      if (city.id === input.originCityId) return;
      const { total } = estimateTrip({ ...input, destinationCityId: city.id }, repository).breakdown;
      budgets.forEach((b, k) => {
        if (VERDICTS[codes[k][i]] !== verdictFor(total, b, repository.bedCheck!(city.id) !== undefined)) wrong.push(`${city.name} @ ${b}`);
      });
    });
    expect(wrong).toEqual([]);
  });
});

describe('packed dataset', () => {
  it('carries every city, in order, with the exact source values', () => {
    expect(client.cities).toHaveLength(allCities.length);
    allCities.forEach((c, i) => {
      const { iata: _iata, ...rest } = c;
      if (JSON.stringify(client.cities[i]) !== JSON.stringify(rest)) throw new Error(`${c.name} differs`);
    });
  });
});

describe('confidence and data basis', () => {
  // Read straight from the source rows, so the engine cannot vouch for itself.
  it.each(['budget', 'balanced', 'comfort'] as const)('%s: a line is low confidence exactly when its figure is a world average', (tier) => {
    const wrong: string[] = [];
    let filledCityRows = 0;
    const est = estimateAll({ ...base, tier }, client.cities, client.ctx);
    allCities.forEach((city, i) => {
      if (city.id === LONDON) return;
      const { breakdown: b, factors } = estimateTrip({ ...base, tier, destinationCityId: city.id }, repository);
      const own = repository.getCost(city.id);
      const row = own ?? repository.getCountryMedian(city.iso2);
      const figures = [
        [b.accommodation, tier === 'budget' ? row?.accLow : row?.accMid],
        [b.food, row?.foodDaily],
        [b.localTransport, row?.transitDaily],
      ] as const;
      const gaps = figures.filter(([, figure]) => figure == null).length;
      const expected = own ? 'high' : 'medium';
      if (figures.some(([line, figure]) => line.confidence !== (figure == null ? 'low' : line === b.accommodation ? 'medium' : expected))) wrong.push(city.name);
      if (b.total.confidence !== (gaps ? 'low' : 'medium')) wrong.push(`${city.name} total`);
      // The map's mark and the single-trip page read the same field.
      const basis = gaps ? 'rough' : own ? 'city' : 'country';
      if (basisOf(factors) !== basis || BASES[est.basis[i]] !== basis) wrong.push(`${city.name} basis`);
      if (own && gaps) filledCityRows++;
    });
    expect(wrong).toEqual([]);
    expect(filledCityRows).toBeGreaterThan(1000);
  });
});
