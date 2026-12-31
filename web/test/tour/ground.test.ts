import { describe, expect, it } from 'vitest';
import { GROUND, bestHop, hoursOnBoard } from '@/lib/tour/ground';
import { JOURNEYS, errorOf } from './journeys';

describe('ground times against published ones', () => {
  const heldOut = JOURNEYS.filter((j) => j.set === 'held-out');

  it('come from enough routes, with none in both sets', () => {
    expect(JOURNEYS.length).toBeGreaterThanOrEqual(25);
    expect(heldOut.length).toBeGreaterThanOrEqual(10);
    expect(JOURNEYS.every((j) => j.km > 0 && j.hours > 0)).toBe(true);
    expect(new Set(JOURNEYS.map((j) => `${j.mode} ${j.name}`)).size).toBe(JOURNEYS.length);
  });

  it('stay close on routes the speeds were not fitted to', () => {
    const e = errorOf(heldOut, (j) => hoursOnBoard(j.mode, j.km, j.from, j.to));
    expect(e.meanPct).toBeLessThan(28);
    expect(Math.abs(e.biasPct)).toBeLessThan(12);
  });

  it('no longer promise a three-hour train from Zagreb to Split', () => {
    const j = JOURNEYS.find((x) => x.name === 'Zagreb to Split' && x.mode === 'train')!;
    expect(hoursOnBoard('train', j.km, 'HR', 'HR')).toBeGreaterThan(6);
  });

  it('take the same time both ways, between areas too', () => {
    expect(hoursOnBoard('train', 400, 'AT', 'HR')).toBe(hoursOnBoard('train', 400, 'HR', 'AT'));
    const hop = bestHop({ distanceKm: 400, overlandKm: 400, travellers: 1, tier: 'comfort', season: 1, fly: false, from: 'FR', to: 'FR' })!;
    expect(hop.hours).toBeCloseTo(GROUND.train.overheadHours + (400 * GROUND.detour) / GROUND.train.kmh.west, 9);
  });
});
