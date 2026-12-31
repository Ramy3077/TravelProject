import world from '@/lib/data/generated/world.json';
import type { CityRecord } from '@/lib/engine/types';
import { VERDICT_COLOURS } from '@/lib/verdictStyle';
import { BASES, NO_VERDICT, VERDICTS } from './compute';
import { WORLD_HEIGHT, WORLD_WIDTH, project } from './projection';
import { RAMPS, RAMP_STEPS, UNKNOWN_COLOUR, type Metric } from './metrics';
import type { Filters } from './select';
import { RADIUS_STEP, makeSprite, splat, spriteKey, type Sprite } from './splat';
import { MAX_ZOOM, type MapView } from './urlState';

// Canvas map in two layers. The coastline sits on its own canvas underneath and is
// only redrawn when the view moves, so a budget change repaints the dots alone.

const OCEAN = '#366b7f'; // the relief's own open sea, so its edge never shows
const LAND = '#ece8d6';
const COAST = 'rgba(47, 98, 119, 0.75)';
const BORDER = 'rgba(112, 104, 90, 0.42)';
const GRID = 'rgba(255, 255, 255, 0.1)';
const INK = '#12303a';
/** Past this many screen pixels per picture pixel the relief gives way to flat colour. */
const RELIEF_SOFT = 3;
const RELIEF_GONE = 8;
const OVER = VERDICTS.indexOf('over');
/** How long a new layer takes to spread from the origin to the far side of the map. */
const SPREAD_MS = 900;
const TAU = Math.PI * 2;

export interface Scene {
  cities: readonly CityRecord[];
  codes: Uint8Array;
  basis: Uint8Array;
  mask: Uint8Array;
  verdicts: Filters['verdicts'];
  origin: number;
  selected: number;
  /** Colours by a measure instead of the verdict: an index into DOT_COLOURS for each city. */
  paint: { id: string; colour: Uint8Array } | null;
  /** Cities to name first, in order. */
  featured: readonly number[];
  /** Name no others, so a map beside a list of ideas does not put forward what the list leaves out. */
  onlyFeatured: boolean;
  /** Cities set aside, which keep a ring. */
  picks: readonly number[];
  /** A line under the name of the chosen city or the one pointed at, such as its travel warning. */
  note: (i: number) => string;
}

/** Every colour a dot can wear, so a cached dot is never mistaken for another layer's. */
export const DOT_COLOURS: readonly string[] = [...VERDICTS.map((v) => VERDICT_COLOURS[v]), ...RAMPS.sea, ...RAMPS.glow, UNKNOWN_COLOUR];
/** The dot colour for a step of a ramp, or for a value we do not have. */
export const dotColour = (ramp: Metric['ramp'], step: number): number =>
  step < RAMP_STEPS ? VERDICTS.length + (ramp === 'glow' ? RAMP_STEPS : 0) + step : DOT_COLOURS.length - 1;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * One dot. Filled = the city's own data, ring = country average, small hollow
 * diamond = some figures are world averages. Also used for the legend and list.
 */
export function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, basis: number): void {
  ctx.beginPath();
  if (BASES[basis] === 'city') {
    ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.lineWidth = Math.min(1, r * 0.25);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.stroke();
    return;
  }
  const line = clamp(r * 0.38, 0.7, 1.8);
  if (BASES[basis] === 'country') {
    ctx.arc(x, y, r - line / 2, 0, TAU);
  } else {
    const d = r * 0.95;
    ctx.moveTo(x, y - d);
    ctx.lineTo(x + d, y);
    ctx.lineTo(x, y + d);
    ctx.lineTo(x - d, y);
    ctx.closePath();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fill();
  ctx.lineWidth = BASES[basis] === 'country' ? line : line * 0.75;
  ctx.strokeStyle = colour;
  ctx.stroke();
}

function graticule(): Path2D {
  const p = new Path2D();
  const line = (points: [number, number][]) => points.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
  const range = (a: number, b: number, step: number) => Array.from({ length: Math.round((b - a) / step) + 1 }, (_, i) => a + i * step);
  for (const lon of range(-150, 180, 30)) line(range(-56, 83, 3).map((lat) => project(lon, lat)));
  for (const lat of range(-30, 60, 30)) line(range(-168.9, 190.9, 5).map((lon) => project(lon > 180 ? lon - 360 : lon, lat)));
  return p;
}

export class MapRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private image: ImageData | null = null;
  private relief: HTMLImageElement | null = null;
  private pixels = new Uint32Array(0);
  private readonly land = new Path2D(world.land);
  private readonly borders = new Path2D(world.borders);
  private readonly grid = graticule();
  private readonly font: string;
  private readonly sprites = new Map<number, Sprite>();
  private readonly labelWidths = new Map<number, number>();
  private readonly reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  private scene: Scene | null = null;
  private hover = -1;
  private positionsFor: readonly CityRecord[] | null = null;
  private px = new Float32Array(0);
  private py = new Float32Array(0);
  private size = new Float32Array(0);

  private width = 0;
  private height = 0;
  private dpr = 1;
  private view: MapView = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, z: 1 };
  /** True until someone moves the map: the framing then follows the screen and origin. */
  private auto = true;
  private baseDirty = true;
  private frame = 0;
  /** The colours being painted over, while a new layer spreads. */
  private spreading: { from: Scene['paint']; start: number } | null = null;
  private tween: { from: MapView; to: MapView; start: number; ms: number } | null = null;

  constructor(
    private readonly base: HTMLCanvasElement,
    private readonly canvas: HTMLCanvasElement,
    initial: MapView | null,
    private readonly onView: (view: MapView | null) => void,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.font = getComputedStyle(canvas).fontFamily;
    if (initial) {
      this.view = initial;
      this.auto = false;
    }
    const relief = new Image();
    relief.src = window.matchMedia('(max-width: 700px)').matches ? '/explore/relief-small.webp' : '/explore/relief.webp';
    relief.onload = () => {
      this.relief = relief;
      this.baseDirty = true;
      this.invalidate();
    };
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.frame = -1;
  }

  update(scene: Scene): void {
    const originMoved = this.scene?.origin !== scene.origin;
    if (this.scene && this.scene.paint?.id !== scene.paint?.id && !this.reduceMotion.matches) {
      this.spreading = { from: this.scene.paint, start: performance.now() };
    }
    this.scene = scene;
    if (this.positionsFor !== scene.cities) this.placeCities(scene.cities);
    if (originMoved && this.auto) this.setView(this.defaultView());
    this.invalidate();
  }

  resize(width: number, height: number): void {
    if (!width || !height) return;
    this.width = width;
    this.height = height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const c of [this.canvas, this.base]) {
      c.width = Math.round(width * this.dpr);
      c.height = Math.round(height * this.dpr);
    }
    this.image = this.ctx.createImageData(this.canvas.width, this.canvas.height);
    this.pixels = new Uint32Array(this.image.data.buffer);
    this.sprites.clear();
    this.setView(this.auto ? this.defaultView() : this.view);
    this.draw(); // now, not next frame: resizing a canvas clears it
  }

  // ---- View ----

  /** Pixels per world unit. */
  private scaleOf(z: number): number {
    return (this.width / WORLD_WIDTH) * z;
  }

  /** On a wide map the whole world; on a tall one, enough zoom to fill the height, centred on the origin. */
  private defaultView(): MapView {
    const cover = this.height / WORLD_HEIGHT / (this.width / WORLD_WIDTH);
    const z = cover > 1.6 ? cover : 1;
    const o = this.scene?.origin ?? -1;
    return this.clampView({ x: o >= 0 ? this.px[o] : WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, z });
  }

  private clampView(v: MapView): MapView {
    const z = clamp(v.z, 1, MAX_ZOOM);
    const halfW = this.width / 2 / this.scaleOf(z);
    const halfH = this.height / 2 / this.scaleOf(z);
    return {
      x: halfW * 2 >= WORLD_WIDTH ? WORLD_WIDTH / 2 : clamp(v.x, halfW, WORLD_WIDTH - halfW),
      y: halfH * 2 >= WORLD_HEIGHT ? WORLD_HEIGHT / 2 : clamp(v.y, halfH, WORLD_HEIGHT - halfH),
      z,
    };
  }

  private setView(v: MapView): void {
    this.view = this.clampView(v);
    this.baseDirty = true;
    this.invalidate();
  }

  private move(v: MapView, animate = false, ms = 260): void {
    this.auto = false;
    const to = this.clampView(v);
    if (animate && !this.reduceMotion.matches) {
      this.tween = { from: this.view, to, start: performance.now(), ms };
      this.invalidate();
    } else {
      this.tween = null;
      this.setView(to);
    }
    this.onView(to);
  }

  /** Whether the map is zoomed past its default, so vertical drags should move it. */
  get zoomedIn(): boolean {
    return this.view.z > this.defaultView().z * 1.02;
  }

  get atMinZoom(): boolean {
    return this.view.z <= 1.0001;
  }

  panBy(dx: number, dy: number, animate = false): void {
    const v = this.tween?.to ?? this.view;
    const s = this.scaleOf(v.z);
    this.move({ x: v.x - dx / s, y: v.y - dy / s, z: v.z }, animate);
  }

  /** Zoom keeping the world point under (x, y) still. Defaults to the centre. */
  zoomBy(factor: number, x = this.width / 2, y = this.height / 2, animate = false): void {
    const v = this.tween?.to ?? this.view;
    const z = clamp(v.z * factor, 1, MAX_ZOOM);
    const k = 1 / this.scaleOf(v.z) - 1 / this.scaleOf(z);
    this.move({ x: v.x + (x - this.width / 2) * k, y: v.y + (y - this.height / 2) * k, z }, animate);
  }

  reset(): void {
    this.tween = null;
    this.auto = true;
    this.setView(this.defaultView());
    this.onView(null);
  }

  /** Bring a city into view if it is off screen or hugging the edge. */
  reveal(i: number): void {
    if (!this.width || i < 0) return;
    const [x, y] = this.screen(i);
    const m = Math.min(60, this.width / 6);
    if (x > m && x < this.width - m && y > m && y < this.height - m) return;
    this.move({ x: this.px[i], y: this.py[i], z: this.view.z }, true);
  }

  /** Fly to a city, close enough to see what is around it. */
  focus(i: number): void {
    if (!this.width || i < 0) return;
    this.move({ x: this.px[i], y: this.py[i], z: Math.max(this.view.z, this.defaultView().z * 2.5) }, true, 700);
  }

  // ---- Cities ----

  private placeCities(cities: readonly CityRecord[]): void {
    this.positionsFor = cities;
    this.px = new Float32Array(cities.length);
    this.py = new Float32Array(cities.length);
    this.size = new Float32Array(cities.length);
    cities.forEach((c, i) => {
      [this.px[i], this.py[i]] = project(c.lon, c.lat);
      this.size[i] = 1.5 + 1.15 * Math.max(0, Math.log10(c.population / 100_000));
    });
    this.labelWidths.clear();
  }

  private screen(i: number): [number, number] {
    const s = this.scaleOf(this.view.z);
    return [(this.px[i] - this.view.x) * s + this.width / 2, (this.py[i] - this.view.y) * s + this.height / 2];
  }

  private visible(i: number): boolean {
    const { codes, mask, verdicts } = this.scene!;
    return mask[i] === 1 && codes[i] !== NO_VERDICT && verdicts[codes[i]];
  }

  setHover(i: number): void {
    if (i === this.hover) return;
    this.hover = i;
    this.invalidate();
  }

  /** The nearest visible city within `radius` pixels, or -1. */
  cityAt(x: number, y: number, radius: number): number {
    if (!this.scene) return -1;
    let best = -1;
    let bestD = radius * radius;
    for (let i = 0; i < this.px.length; i++) {
      if (!this.visible(i)) continue;
      const [cx, cy] = this.screen(i);
      const d = (cx - x) ** 2 + (cy - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /** The next visible city in a direction, for the arrow keys. Starts from the selection. */
  neighbour(dx: number, dy: number): number {
    if (!this.scene) return -1;
    const { selected } = this.scene;
    const start = selected >= 0 && this.visible(selected) ? this.screen(selected) : null;
    if (!start) {
      // Nothing selected: begin at the biggest city on screen with the best verdict.
      let best = -1;
      for (let i = 0; i < this.px.length; i++) {
        const [x, y] = this.screen(i);
        if (!this.visible(i) || x < 0 || y < 0 || x > this.width || y > this.height) continue;
        if (best < 0 || this.scene.codes[i] < this.scene.codes[best]) best = i;
      }
      return best;
    }
    let best = -1;
    let bestScore = Infinity;
    for (let i = 0; i < this.px.length; i++) {
      if (i === selected || !this.visible(i)) continue;
      const [x, y] = this.screen(i);
      const along = (x - start[0]) * dx + (y - start[1]) * dy;
      const across = Math.abs((x - start[0]) * dy - (y - start[1]) * dx);
      if (along < 10 || across > along) continue; // skip overlapping dots; stay in a 90° cone
      const score = along + across * 1.5;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return best;
  }

  // ---- Drawing ----

  private invalidate(): void {
    if (this.frame !== 0) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (this.tween) {
        const t = Math.min(1, (performance.now() - this.tween.start) / this.tween.ms);
        const e = 1 - (1 - t) ** 3;
        const { from, to } = this.tween;
        const z = from.z * (to.z / from.z) ** e;
        // Interpolating against 1/z keeps the anchor point still while zooming.
        const f = to.z === from.z ? e : (1 / from.z - 1 / z) / (1 / from.z - 1 / to.z);
        this.view = { x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f, z };
        this.baseDirty = true;
        if (t === 1) this.tween = null;
      }
      this.draw();
      if (this.tween || this.spreading) this.invalidate();
    });
  }

  private drawBase(): void {
    const ctx = this.base.getContext('2d')!;
    const s = this.scaleOf(this.view.z);
    const k = s * this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = OCEAN;
    ctx.fillRect(0, 0, this.base.width, this.base.height);
    const tx = (this.width / 2 - this.view.x * s) * this.dpr;
    const ty = (this.height / 2 - this.view.y * s) * this.dpr;
    const u = world.unitsPerWorldUnit;
    const flat = this.relief ? clamp((k / (this.relief.naturalWidth / WORLD_WIDTH) - RELIEF_SOFT) / (RELIEF_GONE - RELIEF_SOFT), 0, 1) : 1;
    ctx.lineJoin = 'round';
    if (flat > 0) {
      ctx.setTransform(k / u, 0, 0, k / u, tx, ty);
      ctx.fillStyle = LAND;
      ctx.fill(this.land);
    }
    if (this.relief && flat < 1) {
      // Only the part in view, so a close-up never scales the whole world.
      const per = this.relief.naturalWidth / WORLD_WIDTH;
      const x0 = Math.max(0, -tx / k);
      const y0 = Math.max(0, -ty / k);
      const x1 = Math.min(WORLD_WIDTH, (this.base.width - tx) / k);
      const y1 = Math.min(WORLD_HEIGHT, (this.base.height - ty) / k);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1 - flat;
      ctx.drawImage(this.relief, x0 * per, y0 * per, (x1 - x0) * per, (y1 - y0) * per, x0 * k + tx, y0 * k + ty, (x1 - x0) * k, (y1 - y0) * k);
      ctx.globalAlpha = 1;
      // Let the picture's top and bottom sink into the open sea.
      for (const [edge, way] of [[ty, 1], [ty + WORLD_HEIGHT * k, -1]]) {
        if (edge < -40 || edge > this.base.height + 40) continue;
        const reach = 22 * this.dpr * way;
        const fade = ctx.createLinearGradient(0, edge, 0, edge + reach);
        fade.addColorStop(0, OCEAN);
        fade.addColorStop(1, 'rgba(54, 107, 127, 0)');
        ctx.fillStyle = fade;
        ctx.fillRect(0, Math.min(edge, edge + reach), this.base.width, Math.abs(reach));
      }
    }
    ctx.setTransform(k, 0, 0, k, tx, ty);
    ctx.lineWidth = 0.8 / s;
    ctx.strokeStyle = GRID;
    ctx.stroke(this.grid);
    ctx.setTransform(k / u, 0, 0, k / u, tx, ty);
    ctx.lineWidth = (0.7 / s) * u;
    ctx.strokeStyle = BORDER;
    ctx.stroke(this.borders);
    ctx.strokeStyle = COAST;
    ctx.stroke(this.land);
    this.baseDirty = false;
  }

  private sprite(colour: number, basis: number, r: number): Sprite {
    const key = spriteKey(colour, basis, r);
    let sprite = this.sprites.get(key);
    if (!sprite) {
      const c = document.createElement('canvas');
      const width = Math.ceil((r + 1) * 2 * this.dpr);
      c.width = c.height = width;
      const ctx = c.getContext('2d')!;
      ctx.scale(this.dpr, this.dpr);
      ctx.globalAlpha = colour === OVER ? 0.6 : 1;
      const centre = width / 2 / this.dpr;
      drawMark(ctx, centre, centre, r, DOT_COLOURS[colour], basis);
      sprite = makeSprite(new Uint32Array(ctx.getImageData(0, 0, width, width).data.buffer), width, this.canvas.width);
      this.sprites.set(key, sprite);
    }
    return sprite;
  }

  private radius(i: number, zoom = this.dotZoom()): number {
    const r = this.size[i] * zoom * (this.scene!.codes[i] === OVER ? 0.72 : 1);
    return Math.max(1, Math.round(r / RADIUS_STEP) * RADIUS_STEP);
  }

  /** Dots grow with the map, but more slowly. */
  private dotZoom(): number {
    return clamp(this.scaleOf(this.view.z) ** 0.42, 0.85, 3.2);
  }

  private draw(): void {
    if (!this.width || !this.image) return;
    const t0 = performance.now();
    if (this.baseDirty) this.drawBase();
    if (!this.scene) return;

    const { codes, basis, origin, selected, paint } = this.scene;
    const s = this.scaleOf(this.view.z);
    const ox = this.width / 2 - this.view.x * s;
    const oy = this.height / 2 - this.view.y * s;
    const zoom = this.dotZoom();
    const { pixels } = this;
    // A new layer spreads outwards from home.
    let front = Infinity;
    const before = this.spreading?.from ?? null;
    if (this.spreading) {
      const t = (t0 - this.spreading.start) / SPREAD_MS;
      if (t >= 1) this.spreading = null;
      else front = Math.max(0, t) ** 1.6 * WORLD_WIDTH;
    }
    const hx = origin >= 0 ? this.px[origin] : WORLD_WIDTH / 2;
    const hy = origin >= 0 ? this.py[origin] : WORLD_HEIGHT / 2;
    const { width, height } = this.canvas;
    pixels.fill(0);
    // Over-budget cities underneath; within each pass, small cities first.
    for (const over of [true, false]) {
      for (let i = this.px.length - 1; i >= 0; i--) {
        if ((codes[i] === OVER) !== over || !this.visible(i)) continue;
        const x = this.px[i] * s + ox;
        const y = this.py[i] * s + oy;
        if (x < -20 || y < -20 || x > this.width + 20 || y > this.height + 20) continue;
        const worn = front < Infinity && Math.hypot(this.px[i] - hx, this.py[i] - hy) > front ? before : paint;
        splat(pixels, width, height, this.sprite(worn ? worn.colour[i] : codes[i], basis[i], this.radius(i, zoom)), x * this.dpr, y * this.dpr);
      }
    }
    this.ctx.putImageData(this.image, 0, 0); // replaces the whole layer
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    if (origin >= 0 && selected >= 0) this.drawRoute(origin, selected);
    this.drawLabels();
    performance.measure('explore:draw', { start: t0, end: performance.now() });
  }

  /** Great-circle line from the origin to the selected city. */
  private drawRoute(a: number, b: number): void {
    const { ctx, scene } = this;
    const rad = Math.PI / 180;
    const vec = (c: CityRecord) => {
      const la = c.lat * rad;
      const lo = c.lon * rad;
      return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
    };
    const p = vec(scene!.cities[a]);
    const q = vec(scene!.cities[b]);
    const angle = Math.acos(clamp(p[0] * q[0] + p[1] * q[1] + p[2] * q[2], -1, 1));
    if (angle < 1e-6) return;
    const s = this.scaleOf(this.view.z);
    ctx.beginPath();
    let last = NaN;
    for (let k = 0; k <= 80; k++) {
      const f = k / 80;
      const wa = Math.sin((1 - f) * angle) / Math.sin(angle);
      const wb = Math.sin(f * angle) / Math.sin(angle);
      const v = [0, 1, 2].map((d) => wa * p[d] + wb * q[d]);
      const [wx, wy] = project(Math.atan2(v[1], v[0]) / rad, Math.atan2(v[2], Math.hypot(v[0], v[1])) / rad);
      const x = (wx - this.view.x) * s + this.width / 2;
      const y = (wy - this.view.y) * s + this.height / 2;
      if (Math.abs(wx - last) > WORLD_WIDTH / 3 || k === 0) ctx.moveTo(x, y); // wrapped round the map edge
      else ctx.lineTo(x, y);
      last = wx;
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }

  private drawLabels(): void {
    const { ctx } = this;
    const { cities, codes, origin, selected, paint, featured, picks } = this.scene!;
    const boxes: [number, number, number, number][] = [];
    ctx.lineJoin = 'round';
    ctx.textBaseline = 'middle';

    const label = (i: number, strong: boolean): boolean => {
      const [x, y] = this.screen(i);
      if (x < 0 || y < 0 || x > this.width || y > this.height) return false;
      ctx.font = `${strong ? 600 : 500} ${strong ? 13 : 11}px ${this.font}`;
      let w = strong ? undefined : this.labelWidths.get(i);
      if (w === undefined) {
        w = ctx.measureText(cities[i].name).width;
        if (!strong) this.labelWidths.set(i, w);
      }
      const gap = (i === origin ? 7 : this.radius(i)) + (strong ? 5 : 3);
      const h = strong ? 9 : 7;
      const left = x + gap + w > this.width - 4 ? x - gap - w : x + gap;
      const box: [number, number, number, number] = [left - 3, y - h, left + w + 3, y + h];
      if (!strong && (left < 2 || boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1]))) return false;
      boxes.push(box);
      ctx.lineWidth = strong ? 4 : 3;
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.strokeText(cities[i].name, left, y);
      ctx.fillStyle = INK;
      ctx.fillText(cities[i].name, left, y);
      const note = strong && i !== origin ? this.scene!.note(i) : '';
      if (note) {
        ctx.font = `600 12px ${this.font}`;
        const long = ctx.measureText(note).width;
        const at = Math.max(4, Math.min(left, this.width - 4 - long));
        boxes.push([at - 3, y + 8, at + long + 3, y + 25]);
        ctx.strokeText(note, at, y + 16);
        ctx.fillStyle = '#a32c16';
        ctx.fillText(note, at, y + 16);
      }
      return true;
    };

    if (origin >= 0) {
      const [x, y] = this.screen(origin);
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, TAU);
      ctx.fillStyle = INK;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, TAU);
      ctx.fillStyle = '#fff';
      ctx.fill();
      label(origin, true);
    }
    for (const i of new Set([...picks, selected, this.hover])) {
      if (i < 0 || i === origin || codes[i] === NO_VERDICT || (i === this.hover && (i === selected || !this.visible(i)))) continue;
      const [x, y] = this.screen(i);
      const r = Math.max(4, this.radius(i));
      drawMark(ctx, x, y, r, DOT_COLOURS[paint ? paint.colour[i] : codes[i]], this.scene!.basis[i]);
      ctx.beginPath();
      ctx.arc(x, y, r + 3, 0, TAU);
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      if (i === selected || i === this.hover) label(i, true);
    }
    for (const i of picks) if (i !== selected && i !== this.hover) label(i, false);
    // Then the head of the list, then the biggest affordable cities, as many as fit without touching.
    const named = new Set([...picks, selected, this.hover, origin]);
    let left = Math.round(this.width / 42);
    for (const i of featured) {
      if (left <= 0) break;
      if (named.has(i) || !this.visible(i)) continue;
      named.add(i);
      if (label(i, false)) left--;
    }
    for (let i = 0; !this.scene!.onlyFeatured && i < cities.length && left > 0; i++) {
      if (codes[i] === OVER || named.has(i) || !this.visible(i)) continue;
      if (label(i, false)) left--;
    }
  }
}
