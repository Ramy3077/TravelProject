import { describe, expect, it } from 'vitest';
import { assessAffordability, verdictFor } from '@/lib/engine/afford';
import { estimateTrip } from '@/lib/engine/estimate';
import type { EstimateInput } from '@/lib/engine/types';
import { daysText, verdictReason } from '@/lib/verdictStyle';
import { LONDON, PARIS, makeContext } from '../fixtures';

const input: EstimateInput = {
  originCityId: LONDON.id,
  destinationCityId: PARIS.id,
  startDate: '2026-07-01',
  endDate: '2026-07-08',
  travellers: 2,
  tier: 'comfort',
};

describe('verdictFor', () => {
  const range = { min: 80, point: 100, max: 140 };
  it('fits only when the top of the range does', () => {
    expect([140, 139, 100, 99, 80, 79, 0].map((b) => verdictFor(range, b))).toEqual(['fits', 'might', 'might', 'unlikely', 'unlikely', 'over', 'over']);
  });
  it('never says more than might where our own check found beds far dearer', () => {
    expect([1000, 100, 80, 10].map((b) => verdictFor(range, b, true))).toEqual(['might', 'might', 'unlikely', 'over']);
  });
  it('says why, from the same figures', () => {
    const money = (n: number) => `$${n}`;
    expect(verdictReason('fits', range, 150, money)).toContain('leaves $10');
    expect(verdictReason('might', range, 120, money)).toContain('$20 over');
    expect(verdictReason('might', range, 150, money)).toContain('beds here cost far more');
    expect(verdictReason('unlikely', range, 90, money)).toContain('$10 over');
    expect(verdictReason('over', range, 50, money)).toContain('$30 over');
  });
});

describe('assessAffordability', () => {
  const ctx = makeContext();
  const { min, point, max } = estimateTrip(input, ctx).breakdown.total;

  it('says it fits, with something left over, when the budget covers the top of the range', () => {
    const r = assessAffordability({ budget: max + 10, input, ctx });
    expect(r.verdict).toBe('fits');
    expect(r.headroom).toBeGreaterThan(0);
  });

  it('says over with negative headroom for a small budget', () => {
    const r = assessAffordability({ budget: min - 10, input, ctx });
    expect(r.verdict).toBe('over');
    expect(r.headroom).toBeLessThan(0);
  });

  it('returns more affordable days as the budget grows', () => {
    const small = assessAffordability({ budget: point, input, ctx }).maxAffordableDays ?? 0;
    const large = assessAffordability({ budget: Math.round(point * 2), input, ctx }).maxAffordableDays ?? 0;
    expect(large).toBeGreaterThanOrEqual(small);
  });

  it('gives days at the dearest and at typical prices', () => {
    const r = assessAffordability({ budget: Math.round(point * 2), input, ctx });
    expect(r.typicalAffordableDays!).toBeGreaterThan(r.maxAffordableDays!);
    expect([daysText(undefined, undefined), daysText(undefined, 1), daysText(4, 4), daysText(4, 90)]).toEqual([null, 'up to 1 day', 'about 4 days', '4 to 60 or more days']);
  });

  it('offers ranked, real-saving levers when over budget', () => {
    const r = assessAffordability({ budget: Math.round(point * 0.7), input, ctx });
    expect(r.levers.length).toBeGreaterThan(0);
    // every lever genuinely saves money
    expect(r.levers.every((l) => l.estimatedSaving > 0)).toBe(true);
    // ranked best-saving-first
    const savings = r.levers.map((l) => l.estimatedSaving);
    expect([...savings].sort((a, b) => b - a)).toEqual(savings);
  });

  it('suggests dropping a tier and travelling with fewer people', () => {
    const r = assessAffordability({ budget: Math.round(point * 0.7), input, ctx });
    const kinds = r.levers.map((l) => l.kind);
    expect(kinds).toContain('lower_tier');
    expect(kinds).toContain('fewer_travellers');
  });

  it('suggests a cheaper nearby destination when one with cost data exists', () => {
    // Add a cheap city ~near Paris with its own cost row.
    const BRUSSELS = {
      id: 'brussels',
      name: 'Brussels',
      country: 'Belgium',
      iso2: 'BE',
      lat: 50.8503,
      lon: 4.3517,
      population: 1800000,
      iata: 'BRU',
    };
    const ctxWithNeighbour = {
      ...makeContext({
        costs: {
          [PARIS.id]: { foodDaily: 30, transitDaily: 8, accLow: 60, accMid: 120, dataQuality: 1 },
          [BRUSSELS.id]: { foodDaily: 18, transitDaily: 5, accLow: 35, accMid: 70, dataQuality: 1 },
        },
      }),
      getCity: (id: string) =>
        id === BRUSSELS.id ? BRUSSELS : makeContext().getCity(id),
      costCities: () => [PARIS, BRUSSELS],
    };
    const r = assessAffordability({ budget: Math.round(point * 0.7), input, ctx: ctxWithNeighbour });
    expect(r.levers.some((l) => l.kind === 'cheaper_destination')).toBe(true);
  });
});
