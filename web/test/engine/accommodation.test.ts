import { describe, expect, it } from 'vitest';
import { BED, estimateAccommodation, nightlyRoom } from '@/lib/engine/accommodation';
import type { CostRecord, Tier } from '@/lib/engine/types';
import { toUsd } from '@/lib/currency';
import { repository } from '@/lib/data/repository';
import { monthOf } from '@/lib/engine/date';
import { seasonality } from '@/lib/engine/seasonality';
import { BED_ERROR } from '@/lib/verdictStyle';
import samples from '../../scripts/bed-prices.json';

const COST: CostRecord = { foodDaily: 30, transitDaily: 8, accLow: 40, accMid: 100, dataQuality: 1 };

describe('estimateAccommodation', () => {
  it('turns rent into the price of a room, rising more slowly than rent and never under the floor', () => {
    const r = estimateAccommodation(COST, 1, 1, 'balanced', 1, 'high');
    expect(r.point).toBe(Math.round(8 * 100 ** 0.8)); // 318, not the 100 of rent
    expect(nightlyRoom(60) / nightlyRoom(30)).toBeCloseTo(2 ** 0.8, 9);
    for (const rent of [0, 1, 4.61]) expect(nightlyRoom(rent)).toBe(BED.leastNight);
  });

  it('scales by rooms (≈2 travellers per room), not raw head-count', () => {
    const two = estimateAccommodation(COST, 3, 2, 'balanced', 1, 'high').point; // 1 room
    const four = estimateAccommodation(COST, 3, 4, 'balanced', 1, 'high').point; // 2 rooms
    expect(Math.abs(four - two * 2)).toBeLessThanOrEqual(1); // rounding
    const three = estimateAccommodation(COST, 3, 3, 'balanced', 1, 'high').point; // still 2 rooms
    expect(three).toBe(four);
  });

  it('scales linearly with nights and seasonality', () => {
    const base = estimateAccommodation(COST, 2, 2, 'balanced', 1, 'high').point;
    const twiceNights = estimateAccommodation(COST, 4, 2, 'balanced', 1, 'high').point;
    const peak = estimateAccommodation(COST, 2, 2, 'balanced', 1.2, 'high').point;
    expect(Math.abs(twiceNights - base * 2)).toBeLessThanOrEqual(1);
    expect(peak).toBeGreaterThan(base);
  });

  it('makes comfort exceed budget (factor + price-point differences)', () => {
    const budget = estimateAccommodation(COST, 3, 2, 'budget', 1, 'high').point;
    const comfort = estimateAccommodation(COST, 3, 2, 'comfort', 1, 'high').point;
    expect(comfort).toBeGreaterThan(budget);
  });

  it('is never better than medium confidence, and passes lower ones on', () => {
    expect((['high', 'medium', 'low'] as const).map((c) => estimateAccommodation(COST, 1, 1, 'balanced', 1, c).confidence)).toEqual(['medium', 'medium', 'low']);
  });
});

describe('beds against real prices', () => {
  // How far the real price is from ours: 1 is spot on, 2 means the real one is twice ours.
  const ratios = (set?: string) => samples.rows.filter((r) => !set || r.set === set).flatMap((r) => {
    const cost = repository.getCost(r.id)!;
    const season = seasonality(monthOf(r.start), repository.getCity(r.id)!.lat).multiplier;
    const night = (tier: Tier) => estimateAccommodation(cost, 100, r.adults, tier, season, 'medium').point / 100;
    return [r.typical / night('balanced'), r.low / night('budget')];
  });
  const middle = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];

  it('is not low or high as a rule, in the cities it was fitted to and in the others', () => {
    for (const set of ['fit', 'second', 'winter']) {
      expect(middle(ratios(set)), set).toBeGreaterThan(0.8);
      expect(middle(ratios(set)), set).toBeLessThan(1.25);
    }
  });

  it('has a range that holds eight in ten of them, as the page says', () => {
    const all = ratios();
    expect(all).toHaveLength(52);
    expect(all.filter((r) => r >= BED.low && r <= BED.high).length / all.length).toBeGreaterThanOrEqual(0.8);
    const typical = all.filter((_, k) => k % 2 === 0);
    expect(typical.filter((r) => r >= 2 / 3 && r <= 1.5)).toHaveLength(21);
    expect(BED_ERROR).toContain('21 of 26');
  });

  it('holds two of the reviewer’s four, is still too low for Sétif, and does not price a hostel bed', () => {
    const inRange = samples.review.map((r) => {
      const season = seasonality(monthOf(r.start), repository.getCity(r.id)!.lat).multiplier;
      const { min, max } = estimateAccommodation(repository.getCost(r.id)!, r.nights, r.adults, r.tier as Tier, season, 'medium');
      return [r.city, toUsd(r.cheapestGbp, 'GBP') >= min, toUsd(r.cheapestGbp, 'GBP') <= max];
    });
    // Seville's was a hostel bed, below any room we price.
    expect(inRange).toEqual([['Setif', true, false], ['Monastir', true, true], ['Sfax', true, true], ['Sevilla', false, true]]);
  });
});
