/** Straight-alpha RGBA pixels, one 32-bit word each (little-endian: 0xAABBGGRR). */
export interface Sprite {
  width: number;
  pixels: Uint32Array;
  /** The non-clear pixels as buffer offsets from the sprite's top left, and their values. */
  offsets: Int32Array;
  values: Uint32Array;
}

/** Dot radii are rounded to this, so a few dozen sprites cover every city. */
export const RADIUS_STEP = 0.25;

/** Cache key for a dot. A clash would paint a city in another verdict's colour. */
export const spriteKey = (code: number, basis: number, r: number): number =>
  Math.round(r / RADIUS_STEP) * 16 + code * 4 + basis; // code 0–3, basis 0–2

/** Prepares a square sprite for a buffer of the given width. */
export function makeSprite(pixels: Uint32Array, width: number, bufferWidth: number): Sprite {
  const drawn = Array.from(pixels.keys()).filter((i) => pixels[i] >>> 24 !== 0);
  return {
    width,
    pixels,
    offsets: Int32Array.from(drawn, (i) => Math.floor(i / width) * bufferWidth + (i % width)),
    values: Uint32Array.from(drawn, (i) => pixels[i]),
  };
}

/**
 * Draws a square sprite centred on (cx, cy) into a pixel buffer, source-over.
 *
 * Thousands of small `drawImage` calls took ~28 ms a frame without a GPU; this
 * takes a couple. Clear pixels are dropped up front, and opaque ones or
 * those landing on empty buffer are single writes.
 */
export function splat(buf: Uint32Array, width: number, height: number, sprite: Sprite, cx: number, cy: number): void {
  const w = sprite.width;
  const src = sprite.pixels;
  const left = Math.round(cx - w / 2);
  const top = Math.round(cy - w / 2);
  if (left >= 0 && top >= 0 && left + w <= width && top + w <= height) {
    const { offsets, values } = sprite;
    const start = top * width + left;
    for (let k = 0; k < offsets.length; k++) {
      const d = start + offsets[k];
      const p = values[k];
      const a = p >>> 24;
      const q = buf[d];
      const qa = q >>> 24;
      buf[d] = a === 255 || qa === 0 ? p : blend(p, a, q, qa);
    }
    return;
  }
  // Partly off the edge: clip pixel by pixel.
  const x0 = Math.max(0, -left);
  const x1 = Math.min(w, width - left);
  const y1 = Math.min(w, height - top);
  for (let y = Math.max(0, -top); y < y1; y++) {
    let s = y * w + x0;
    let d = (top + y) * width + left + x0;
    for (let x = x0; x < x1; x++, s++, d++) {
      const p = src[s];
      const a = p >>> 24;
      if (a === 0) continue;
      const q = buf[d];
      const qa = q >>> 24;
      buf[d] = a === 255 || qa === 0 ? p : blend(p, a, q, qa);
    }
  }
}

function blend(p: number, a: number, q: number, qa: number): number {
  const under = (qa * (255 - a)) / 255;
  const out = a + under;
  const f = a / out;
  const g = 1 - f;
  const r = (p & 255) * f + (q & 255) * g + 0.5;
  const gr = ((p >>> 8) & 255) * f + ((q >>> 8) & 255) * g + 0.5;
  const b = ((p >>> 16) & 255) * f + ((q >>> 16) & 255) * g + 0.5;
  return (((out + 0.5) << 24) | ((b & 255) << 16) | ((gr & 255) << 8) | (r & 255)) >>> 0;
}
