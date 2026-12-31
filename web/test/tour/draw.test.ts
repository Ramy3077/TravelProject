import { describe, expect, it } from 'vitest';
import { PAD, frame } from '@/lib/tour/draw';
import { LAYERS, outline } from '@/lib/tour/profile';
import { MAP_HEIGHT, MAP_WIDTH, toMap } from '@/lib/tour/projection';

describe('the camera', () => {
  const sizes = [[1080, 560], [1265, 400], [390, 460], [900, 330]] as const;
  const trips = [
    [toMap(41.4, 2.2), toMap(40.8, 14.3)],
    [toMap(64.1, -21.9), toMap(37.9, 23.7)],
    [toMap(52.5, 13.4)],
    [],
  ];
  it('keeps every stop in view', () => {
    for (const [w, h] of sizes) for (const pts of trips) {
      const v = frame(pts, w, h, 2.5);
      for (const [x, y] of pts) {
        expect((x - v.x) * v.k).toBeGreaterThan(0);
        expect((x - v.x) * v.k).toBeLessThan(w);
        expect((y - v.y) * v.k).toBeGreaterThan(0);
        expect((y - v.y) * v.k).toBeLessThan(h);
      }
    }
  });
  it('never looks past the relief when the trip leaves room', () => {
    for (const [w, h] of sizes) {
      const v = frame(trips[0], w, h, 2.5);
      expect(v.x).toBeGreaterThanOrEqual(-PAD);
      expect(v.x + w / v.k).toBeLessThanOrEqual(MAP_WIDTH + PAD + 1e-6);
      expect(v.y + h / v.k).toBeLessThanOrEqual(MAP_HEIGHT + PAD + 1e-6);
    }
  });
});

describe('the stage profile', () => {
  it('holds each day flat at its true height', () => {
    const v = [10, 20, 30, 40, 10, 20, 30, 0]; // two days: 100, then 60
    const top = outline({ days: 2, top: 100, v }, LAYERS.length - 1, 200, 100);
    expect(top).toMatch(/^M0 0\.0L24\.0 0\.0L76\.0 0\.0C/);
    expect(top).toContain('124.0 40.0L176.0 40.0');
    expect(top).not.toContain('NaN');
  });
});
