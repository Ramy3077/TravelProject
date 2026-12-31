import { MAP_HEIGHT, MAP_WIDTH, toMap } from './projection';
import type { Mode, Plan } from './types';

// The route map's painter. One set of rules draws the live map, the printed
// sheet and the picture people share, so all three always show the same trip.
// Everything here works in screen pixels over a view of the baked relief.

export type Point = readonly [number, number];
/** What the camera sees: top-left corner in map units, and pixels per unit. */
export interface View { x: number; y: number; k: number }
/** The relief is drawn this far past the map's edges. */
export const PAD = 150;

export const INK = '#12303a';
export const ROUTE = '#d63f23';
/** Behind the relief, for windows wider than it: ocean to the west, land to the east. */
const BEYOND = ['#3d7286', '#d3d8d2'] as const;
const HALO = 'rgba(250, 250, 243, 0.92)';
const TAU = Math.PI * 2;

export interface Track { points: Point[]; mode: Mode }
export interface RouteScene {
  key: string;
  home: Point;
  homeName: string;
  stops: { at: Point; name: string; nights: number }[];
  tracks: Track[];
}
export interface Look {
  width: number;
  height: number;
  /** Families read from the page, so the canvas uses the same type. */
  serif: string;
  sans: string;
  nameSize: number;
  nights: boolean;
}
export interface NameSpot { dx: number; dy: number; anchor: 'left' | 'right' | 'center'; hide: boolean; box: Box }
interface Box { x: number; y: number; w: number; h: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const onMap = ([x, y]: Point) => x > -40 && y > -40 && x < MAP_WIDTH + 40 && y < MAP_HEIGHT + 40;

/** Points along a leg at even steps: a smooth line over land, or an arc for a flight. */
function legPoints(a: Point, b: Point, via: readonly Point[], flight: boolean): Point[] {
  const out: Point[] = [];
  if (flight) {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const bend = 0.16 * (dx >= 0 ? 1 : -1);
    const c: Point = [(a[0] + b[0]) / 2 + dy * bend, (a[1] + b[1]) / 2 - dx * bend];
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      const u = 1 - t;
      out.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
    }
    return out;
  }
  // Corner cutting: rounds every bend while staying inside the overland line,
  // so the route never swings out to sea.
  let line: Point[] = [a, ...via, b];
  for (let round = 0; round < 4 && line.length > 2; round++) {
    const next: Point[] = [line[0]];
    for (let i = 0; i < line.length - 1; i++) {
      const [p, q] = [line[i], line[i + 1]];
      const mix = (t: number): Point => [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
      if (i > 0) next.push(mix(0.3));
      if (i < line.length - 2) next.push(mix(0.7));
    }
    next.push(line[line.length - 1]);
    line = next;
  }
  const along = [0];
  for (let i = 1; i < line.length; i++) along.push(along[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const whole = along[along.length - 1] || 1;
  for (let j = 0, i = 1; j <= 60; j++) {
    const d = (whole * j) / 60;
    while (i < line.length - 1 && along[i] < d) i++;
    const t = (d - along[i - 1]) / (along[i] - along[i - 1] || 1);
    out.push([line[i - 1][0] + t * (line[i][0] - line[i - 1][0]), line[i - 1][1] + t * (line[i][1] - line[i - 1][1])]);
  }
  return out;
}

export function sceneOf(plan: Plan): RouteScene {
  const home = toMap(plan.origin.lat, plan.origin.lon);
  const at = plan.stops.map((s) => toMap(s.city.lat, s.city.lon));
  return {
    key: [plan.origin.id, ...plan.stops.map((s) => s.city.id)].join('>'),
    home,
    homeName: plan.origin.name,
    stops: plan.stops.map((s, i) => ({ at: at[i], name: s.city.name, nights: s.nights })),
    tracks: plan.legs.map((l, i) => ({
      mode: l.mode,
      points: legPoints(i === 0 ? home : at[i - 1], i === at.length ? home : at[i], l.via, l.mode === 'flight'),
    })),
  };
}

/**
 * The view that holds these points with some air around them. The relief fills the
 * window unless that would push a stop out of it: a stop in sight comes first.
 */
export function frame(points: readonly Point[], width: number, height: number, maxScale: number, air = { x: 0.13, top: 0.15, bottom: 0.15 }): View {
  const pts = points.length ? points : ([[90, 90], [MAP_WIDTH - 60, MAP_HEIGHT - 60]] as Point[]);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [w, h] = [MAP_WIDTH + 2 * PAD, MAP_HEIGHT + 2 * PAD];
  const cover = Math.max(width / w, height / h);
  const fit = (part: number) => Math.min(maxScale, (width * (1 - 2 * part * air.x)) / (x1 - x0 || 1), (height * (1 - part * (air.top + air.bottom))) / (y1 - y0 || 1));
  const k = Math.max(fit(1), Math.min(cover, fit(0.5)));
  return hold({
    x: (x0 + x1) / 2 - width / 2 / k,
    y: (y0 + y1) / 2 - (height * (1 + air.top - air.bottom)) / 2 / k,
    k,
  }, width, height);
}

export const hold = (v: View, width: number, height: number): View => ({
  k: v.k,
  x: within(v.x, width / v.k, MAP_WIDTH),
  y: within(v.y, height / v.k, MAP_HEIGHT),
});
/** Inside the relief, or centred on it when the window sees more than there is. */
const within = (at: number, seen: number, size: number) =>
  seen >= size + 2 * PAD ? (size - seen) / 2 : clamp(at, -PAD, size + PAD - seen);

/** Everything the whole trip should keep in sight. */
export const wholeTrip = (s: RouteScene): Point[] => [
  ...s.stops.map((x) => x.at),
  ...s.tracks.slice(1, -1).flatMap((t) => t.points),
  ...(onMap(s.home) ? [s.home] : []),
];

const touches = (a: Box, b: Box, room = 0) => a.x < b.x + b.w + room && b.x < a.x + a.w + room && a.y < b.y + b.h + room && b.y < a.y + a.h + room;

/** Puts each name where it covers the fewest others: beside, above, below or at a corner of its dot. */
export function placeNames(ctx: CanvasRenderingContext2D, scene: RouteScene, view: View, look: Look): NameSpot[] {
  const to = (p: Point): Point => [(p[0] - view.x) * view.k, (p[1] - view.y) * view.k];
  const dots = scene.stops.map((s) => to(s.at));
  const lines = scene.tracks.map((t) => t.points.map(to));
  const taken: Box[] = [...dots, to(scene.home)].map(([x, y]) => ({ x: x - 13, y: y - 13, w: 26, h: 26 }));
  const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  ctx.font = `600 ${look.nameSize}px ${look.serif}`;
  return scene.stops.map(({ name }, i) => {
    const [x, y] = dots[i];
    const w = Math.max(ctx.measureText(name).width + 4, look.nights ? 48 : 0);
    const h = look.nameSize * 1.1 + (look.nights ? 14 : 0);
    const gap = 17;
    const near = 10;
    const options: [NameSpot['anchor'], Box][] = [
      ['left', { x: x + gap, y: y - h / 2, w, h }],
      ['right', { x: x - gap - w, y: y - h / 2, w, h }],
      ['center', { x: x - w / 2, y: y - gap - h, w, h }],
      ['center', { x: x - w / 2, y: y + gap, w, h }],
      ['left', { x: x + near, y: y - near - h, w, h }],
      ['right', { x: x - near - w, y: y - near - h, w, h }],
      ['left', { x: x + near, y: y + near, w, h }],
      ['right', { x: x - near - w, y: y + near, w, h }],
    ];
    let best = options[0];
    let least = Infinity;
    let covers = 0;
    for (const o of options) {
      const b = o[1];
      const crossed = lines.reduce((n, l) => n + l.filter((p) => p[0] > b.x && p[0] < b.x + w && p[1] > b.y && p[1] < b.y + h).length, 0);
      const over = taken.reduce((n, t) => n + overlap(b, t), 0);
      const outside = b.x < 6 || b.y < 6 || b.x + w > look.width - 6 || b.y + h > look.height - 6 ? 1e5 : 0;
      const bad = 3 * over + crossed * 25 + outside;
      if (bad < least - 1) [best, least, covers] = [o, bad, over];
    }
    const hide = covers > 0.12 * w * h; // no room: the number stays, and the list has the rest
    if (!hide) taken.push(best[1]);
    const [anchor, box] = best;
    return { anchor, hide, box, dx: (anchor === 'left' ? box.x : anchor === 'right' ? box.x + w : box.x + w / 2) - x, dy: box.y - y };
  });
}

// ---- the atlas's own lettering ----------------------------------------------
const SEAS: [string, number, number, number][] = [
  ['Atlantic Ocean', 46.5, -15, 0], ['North Sea', 56.2, 3, 0], ['Baltic Sea', 56.3, 18.4, -0.9], ['Bay of Biscay', 45.4, -4.6, 0],
  ['Mediterranean Sea', 34.6, 18.5, 0], ['Tyrrhenian Sea', 40, 12, 0], ['Adriatic Sea', 42.9, 15.4, 0.75], ['Ionian Sea', 37.6, 18.6, 0],
  ['Aegean Sea', 38.6, 25, 0], ['Black Sea', 43.3, 33.6, 0], ['Norwegian Sea', 67, 4, 0], ['Balearic Sea', 40.4, 2.4, 0], ['Irish Sea', 53.8, -5, 0],
];
const LANDS: [string, number, number][] = [
  ['Portugal', 39.6, -8], ['Spain', 40, -4.2], ['France', 46.9, 2.3], ['Italy', 43.1, 12.2], ['Germany', 51.1, 10.2], ['Poland', 52, 19.3], ['Austria', 47.5, 14.1],
  ['Switzerland', 46.8, 8.2], ['Belgium', 50.6, 4.7], ['Netherlands', 52.4, 5.7], ['Denmark', 56.1, 9.2], ['Norway', 61.2, 9], ['Sweden', 60.8, 14.8], ['Finland', 62.6, 26],
  ['Estonia', 58.8, 25.8], ['Latvia', 56.9, 25.4], ['Lithuania', 55.4, 23.8], ['Czechia', 49.8, 15.3], ['Slovakia', 48.7, 19.4], ['Hungary', 47.1, 19.2], ['Slovenia', 46.1, 14.7],
  ['Croatia', 45.4, 16.2], ['Bosnia', 44.3, 17.8], ['Serbia', 44, 20.8], ['Romania', 45.9, 24.9], ['Bulgaria', 42.7, 25.2], ['Greece', 39.3, 21.9], ['Albania', 41.1, 20],
  ['N. Macedonia', 41.6, 21.7], ['Moldova', 47.2, 28.6], ['Turkey', 39, 33], ['United Kingdom', 53, -1.6], ['Ireland', 53.2, -7.8], ['Iceland', 64.8, -18.5],
];
const PLACED_SEAS = SEAS.map(([name, lat, lon, turn]) => ({ name, at: toMap(lat, lon), turn }));
const PLACED_LANDS = LANDS.map(([name, lat, lon]) => ({ name: name.toUpperCase(), at: toMap(lat, lon) }));

/** Which sea and country names have room beside the trip. Settled once per framing, so none flicker in flight. */
export function placeLettering(ctx: CanvasRenderingContext2D, scene: RouteScene | null, names: readonly NameSpot[], view: View, look: Look): Set<string> {
  const to = (p: Point): Point => [(p[0] - view.x) * view.k, (p[1] - view.y) * view.k];
  const taken: Box[] = names.filter((n) => !n.hide).map((n) => n.box);
  scene?.stops.forEach((s) => {
    const [x, y] = to(s.at);
    taken.push({ x: x - 12, y: y - 12, w: 24, h: 24 });
  });
  const line = scene?.tracks.flatMap((t) => t.points.map(to)) ?? [];
  const show = new Set<string>();
  const small = look.width < 560;
  const offer = (name: string, at: Point, w: number, h: number) => {
    const [x, y] = to(at);
    const b = { x: x - w / 2, y: y - h / 2, w, h };
    if (b.x < 8 || b.y < 8 || b.x + w > look.width - 8 || b.y + h > look.height - 8) return;
    if (taken.some((t) => touches(b, t, 5)) || line.some((p) => p[0] > b.x - 5 && p[0] < b.x + w + 5 && p[1] > b.y - 5 && p[1] < b.y + h + 5)) return;
    show.add(name);
    taken.push(b);
  };
  ctx.font = `italic 400 ${small ? 12 : 15}px ${look.serif}`;
  for (const s of PLACED_SEAS) {
    const w = ctx.measureText(s.name).width * 1.12;
    if (s.turn) offer(s.name, s.at, w * Math.abs(Math.cos(s.turn)) + 12, w * Math.abs(Math.sin(s.turn)) + 12);
    else offer(s.name, s.at, w, 18);
  }
  ctx.font = `500 ${small ? 8.5 : 10}px ${look.sans}`;
  for (const l of PLACED_LANDS) offer(l.name, l.at, ctx.measureText(l.name).width * 1.25 + 4, 13);
  return show;
}

export function drawLettering(ctx: CanvasRenderingContext2D, view: View, look: Look, show: ReadonlySet<string>): void {
  const small = look.width < 560;
  const spaced = (v: string) => { if ('letterSpacing' in ctx) ctx.letterSpacing = v; };
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `italic 400 ${small ? 12 : 15}px ${look.serif}`;
  ctx.fillStyle = 'rgba(240, 249, 248, 0.86)';
  spaced('0.06em');
  for (const s of PLACED_SEAS) {
    if (!show.has(s.name)) continue;
    ctx.save();
    ctx.translate((s.at[0] - view.x) * view.k, (s.at[1] - view.y) * view.k);
    ctx.rotate(s.turn);
    ctx.fillText(s.name, 0, 0);
    ctx.restore();
  }
  ctx.font = `500 ${small ? 8.5 : 10}px ${look.sans}`;
  ctx.fillStyle = 'rgba(58, 62, 52, 0.62)';
  spaced('0.16em');
  for (const l of PLACED_LANDS) if (show.has(l.name)) ctx.fillText(l.name, (l.at[0] - view.x) * view.k, (l.at[1] - view.y) * view.k);
  spaced('0px');
  ctx.restore();
}

/** One leg, drawn up to `share` of its length. */
export function drawTrack(ctx: CanvasRenderingContext2D, track: Track, view: View, share: number, faint: boolean, alpha = 1): void {
  if (share <= 0 || alpha <= 0) return;
  const { points, mode } = track;
  const flight = mode === 'flight';
  const last = share * (points.length - 1);
  const whole = Math.floor(last);
  const line: Point[] = points.slice(0, whole + 1).map((p) => [(p[0] - view.x) * view.k, (p[1] - view.y) * view.k]);
  if (whole < points.length - 1) {
    const f = last - whole;
    const [p, q] = [points[whole], points[whole + 1]];
    line.push([(p[0] + f * (q[0] - p[0]) - view.x) * view.k, (p[1] + f * (q[1] - p[1]) - view.y) * view.k]);
  }
  const trace = (dy = 0) => {
    ctx.beginPath();
    line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y + dy) : ctx.moveTo(x, y + dy)));
  };
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (flight) {
    // A flight sits above the map, so it is thin, dashed and throws a shadow.
    ctx.setLineDash([6, 6]);
    trace(4);
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = 'rgba(16, 40, 52, 0.16)';
    ctx.stroke();
    ctx.setLineDash([]);
    trace();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(250, 250, 243, 0.42)';
    ctx.stroke();
    ctx.setLineDash([6, 6]);
    ctx.lineCap = 'butt';
    ctx.globalAlpha = alpha * (faint ? 0.78 : 1);
    ctx.lineWidth = 1.7;
  } else {
    trace(1.5);
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(16, 40, 52, 0.14)';
    ctx.stroke();
    trace();
    ctx.lineWidth = 6.4;
    ctx.strokeStyle = 'rgba(252, 251, 245, 0.96)';
    ctx.stroke();
    ctx.lineWidth = 3.2;
    if (mode === 'coach') {
      ctx.lineCap = 'butt';
      ctx.setLineDash([9, 4.5]);
    }
  }
  ctx.strokeStyle = ROUTE;
  ctx.stroke();
  ctx.restore();
}

export function drawHome(ctx: CanvasRenderingContext2D, scene: RouteScene, view: View, look: Look, named = true): void {
  if (!onMap(scene.home)) return;
  const [x, y] = [(scene.home[0] - view.x) * view.k, (scene.home[1] - view.y) * view.k];
  ctx.beginPath();
  ctx.arc(x, y, 6, 0, TAU);
  ctx.fillStyle = '#fdfcf6';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = INK;
  ctx.stroke();
  if (named) text(ctx, scene.homeName, x, y + 12, `600 12px ${look.sans}`, 'center');
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, font: string, align: CanvasTextAlign, colour = INK, halo = 4): void {
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';
  ctx.lineWidth = halo;
  ctx.strokeStyle = HALO;
  ctx.strokeText(s, x, y);
  ctx.fillStyle = colour;
  ctx.fillText(s, x, y);
}

/** One numbered stop. `on` runs from 0 to 1 as the journey reaches it. */
export function drawStop(ctx: CanvasRenderingContext2D, scene: RouteScene, i: number, spot: NameSpot | undefined, view: View, look: Look, on = 1, active = false): void {
  if (on <= 0) return;
  const s = scene.stops[i];
  const [x, y] = [(s.at[0] - view.x) * view.k, (s.at[1] - view.y) * view.k];
  const pop = 1 - (1 - on) ** 3;
  const r = (active ? 13.5 : 11) * (0.4 + 0.6 * pop + 0.18 * Math.sin(Math.PI * on));
  ctx.save();
  ctx.globalAlpha = pop;
  ctx.beginPath();
  ctx.arc(x, y + 1.5, r + 2.5, 0, TAU);
  ctx.fillStyle = 'rgba(16, 40, 52, 0.18)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r + 1.2, 0, TAU);
  ctx.fillStyle = '#fdfcf6';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, r - 1, 0, TAU);
  ctx.fillStyle = active ? ROUTE : INK;
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `600 12px ${look.sans}`;
  ctx.fillText(String(i + 1), x, y + 4.3);
  if (spot && (!spot.hide || active)) {
    ctx.globalAlpha = clamp(on * 1.6 - 0.6, 0, 1);
    const lift = 5 * (1 - pop);
    text(ctx, s.name, x + spot.dx, y + spot.dy + lift, `600 ${look.nameSize}px ${look.serif}`, spot.anchor, INK, 4.5);
    if (look.nights) text(ctx, `${s.nights} ${s.nights === 1 ? 'night' : 'nights'}`, x + spot.dx, y + spot.dy + lift + look.nameSize * 1.12, `500 12px ${look.sans}`, spot.anchor, '#3c555c', 3.5);
  }
  ctx.restore();
}

/** Where the relief starts and ends across the window, in pixels. */
export const reliefSides = (v: View): [number, number] => [(-PAD - v.x) * v.k, (MAP_WIDTH + PAD - v.x) * v.k];

/** Solid at the relief's edge, clear a little way in. */
function fade(ctx: CanvasRenderingContext2D, edge: number, inside: number, height: number, colour: string): void {
  const g = ctx.createLinearGradient(edge, 0, inside, 0);
  g.addColorStop(0, colour);
  g.addColorStop(1, `${colour}00`);
  ctx.fillStyle = g;
  // A pixel past the edge, so no seam shows where the picture is resampled.
  ctx.fillRect(Math.min(edge, inside) - (inside > edge ? 1 : 0), 0, Math.abs(inside - edge) + 1, height);
}

/** A finished map on any canvas: the printed sheet and the shared picture. */
export function drawPlate(ctx: CanvasRenderingContext2D, relief: HTMLImageElement, plan: Plan, width: number, height: number, type: Pick<Look, 'serif' | 'sans'>): void {
  const scene = sceneOf(plan);
  const many = plan.stops.length > 9;
  const look: Look = { width, height, ...type, nameSize: many ? 14 : 19, nights: !many };
  const view = frame(wholeTrip(scene), width, height, 2.6);
  const perUnit = relief.naturalWidth / (MAP_WIDTH + 2 * PAD);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  BEYOND.forEach((colour, i) => {
    ctx.fillStyle = colour;
    ctx.fillRect((i * width) / 2, 0, width / 2, height);
  });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(relief, (view.x + PAD) * perUnit, (view.y + PAD) * perUnit, (width / view.k) * perUnit, (height / view.k) * perUnit, 0, 0, width, height);
  // Where the window is wider than the relief, its sides melt into what lies beyond, as on the live map.
  const [left, right] = reliefSides(view);
  const melt = (right - left) * 0.04;
  if (left > 0) fade(ctx, left, left + melt, height, BEYOND[0]);
  if (right < width) fade(ctx, right, right - melt, height, BEYOND[1]);
  const names = placeNames(ctx, scene, view, look);
  drawLettering(ctx, view, look, placeLettering(ctx, scene, names, view, look));
  scene.tracks.forEach((t, i) => drawTrack(ctx, t, view, 1, i === 0 || i === scene.tracks.length - 1));
  drawHome(ctx, scene, view, look);
  scene.stops.forEach((_, i) => drawStop(ctx, scene, i, names[i], view, look));
  ctx.restore();
}
