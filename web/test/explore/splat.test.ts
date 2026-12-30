import { describe, expect, it } from 'vitest';
import { BASES, VERDICTS } from '@/lib/explore/compute';
import { RADIUS_STEP, makeSprite, splat, spriteKey } from '@/lib/explore/splat';

const rgba = (r: number, g: number, b: number, a: number) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
const one = (p: number) => makeSprite(Uint32Array.of(p), 1, 1);

describe('sprite cache', () => {
  // A clash once drew comfortable cities amber at some zoom levels.
  it('never shares a key between two different dots', () => {
    const seen = new Set<number>();
    let n = 0;
    for (let step = 4; step <= 80; step++) {
      for (let code = 0; code < VERDICTS.length; code++) {
        for (let basis = 0; basis < BASES.length; basis++, n++) seen.add(spriteKey(code, basis, step * RADIUS_STEP));
      }
    }
    expect(seen.size).toBe(n);
  });
});

describe('splat', () => {
  it('replaces on empty or opaque, skips clear, and mixes by alpha', () => {
    const buf = Uint32Array.of(0);
    const put = (p: number) => { splat(buf, 1, 1, one(p), 0.5, 0.5); return buf[0]; };
    expect(put(rgba(10, 20, 30, 100))).toBe(rgba(10, 20, 30, 100));
    expect(put(rgba(200, 100, 0, 255))).toBe(rgba(200, 100, 0, 255));
    expect(put(rgba(1, 2, 3, 0))).toBe(rgba(200, 100, 0, 255));
    expect(put(rgba(0, 200, 250, 51))).toBe(rgba(160, 120, 50, 255));
  });

  it('clips at every edge without wrapping onto another row', () => {
    const sprite = makeSprite(new Uint32Array(9).fill(rgba(9, 9, 9, 255)), 3, 4);
    for (const [x, y, n] of [[0, 0, 4], [4, 0, 2], [0, 4, 2], [4, 4, 1], [2, 2, 9], [-9, 2, 0], [2, 99, 0]]) {
      const buf = new Uint32Array(16);
      splat(buf, 4, 4, sprite, x + 0.4, y + 0.4);
      expect(buf.filter(Boolean).length, `${x},${y}`).toBe(n);
    }
  });
});
