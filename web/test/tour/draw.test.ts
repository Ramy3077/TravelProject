import { describe, expect, it } from 'vitest';
import { PAD, drawPlate, frame, reliefSides } from '@/lib/tour/draw';
import { repository } from '@/lib/data/repository';
import { Planner } from '@/lib/tour/planner';
import { NO_BENDS } from '@/lib/tour/types';
import { REQUESTS } from './requests';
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

describe('a wide printed map', () => {
  /** Notes every gradient painted; everything else on the canvas is ignored. */
  const paint = (width: number, height: number) => {
    const fades: { from: number; to: number; colours: string[] }[] = [];
    const known: Record<string, unknown> = {
      measureText: (t: string) => ({ width: t.length * 7 }),
      createLinearGradient: (from: number, _: number, to: number) => {
        const f = { from, to, colours: [] as string[] };
        fades.push(f);
        return { addColorStop: (_at: number, c: string) => f.colours.push(c) };
      },
    };
    const ctx = new Proxy(known, { get: (o, k: string) => o[k] ?? (() => {}), set: () => true }) as unknown as CanvasRenderingContext2D;
    const { offers } = new Planner(repository).answer({ settings: REQUESTS[0], variant: 0, bends: NO_BENDS });
    if (!offers[0].ok) throw new Error('no trip');
    drawPlate(ctx, { naturalWidth: 3660 } as HTMLImageElement, offers[0].plan, width, height, { serif: 'serif', sans: 'sans-serif' });
    return fades;
  };
  it('melts the relief into the surroundings on both sides, starting exactly at its edges', () => {
    const fades = paint(6000, 330);
    expect(fades).toHaveLength(2);
    const [left, right] = fades;
    expect(left.from).toBeGreaterThan(0);
    expect(left.to).toBeGreaterThan(left.from);
    expect(right.from).toBeLessThan(6000);
    expect(right.to).toBeLessThan(right.from);
    for (const f of fades) expect(f.colours[1]).toBe(`${f.colours[0]}00`);
  });
  it('leaves an ordinary map alone', () => expect(paint(900, 560)).toHaveLength(0));
  it('knows where the relief ends', () => {
    expect(reliefSides({ x: -PAD, y: 0, k: 2 })).toEqual([0, (MAP_WIDTH + 2 * PAD) * 2]);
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
