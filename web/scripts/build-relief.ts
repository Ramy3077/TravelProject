/**
 * Paints the two relief maps: Europe for /tour and the world for /explore.
 *
 *   npm run build:relief            (needs the network the first time; about a minute)
 *
 * Heights and sea depths come from the open Terrain Tiles set (Mapzen, hosted by
 * AWS Open Data; at these scales mostly ETOPO1 and GMTED2010, both public domain).
 * Coasts, lakes and rivers are Natural Earth (public domain). The light, colours
 * and projection are ours. The pictures are committed, so neither the build nor
 * the browser contacts a tile server. Run after build:tour and build:map.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { geoAzimuthalEqualArea, geoPath, geoProjection } from 'd3-geo';
import sharp from 'sharp';
import { CENTRE_LON, EQUATOR_Y, SCALE, WORLD_HEIGHT, WORLD_WIDTH, equalEarthRaw } from '../src/lib/explore/projection';
import { CENTRE, MAP_HEIGHT, MAP_ORIGIN, MAP_SCALE, MAP_WIDTH, fromMap } from '../src/lib/tour/projection';

sharp.cache(false);
const CACHE = process.env.RELIEF_CACHE ?? path.join(process.cwd(), '.cache/relief');
mkdirSync(CACHE, { recursive: true });
const TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson';
const PAD = 150;
const RAD = Math.PI / 180;

const tileX = (lon: number, z: number) => ((lon + 180) / 360) * 2 ** z;
const tileY = (lat: number, z: number) => ((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2) * 2 ** z;

function fetchAll(files: [string, string][]): void {
  const missing = files.filter(([, name]) => !existsSync(path.join(CACHE, name)));
  if (!missing.length) return;
  const list = path.join(CACHE, 'list.txt');
  writeFileSync(list, missing.map(([url, name]) => `url = "${url}"\noutput = "${path.join(CACHE, name)}"`).join('\n'));
  execFileSync('curl', ['-sf', '-Z', '--parallel-max', '40', '--retry', '3', '-K', list], { stdio: 'inherit' });
}

/** Heights in metres over a block of tiles, read with bilinear sampling. */
async function heights(z: number, west: number, east: number, north: number, south: number) {
  const [x0, x1] = [Math.floor(tileX(west, z)), Math.min(2 ** z - 1, Math.floor(tileX(east, z)))];
  const [y0, y1] = [Math.max(0, Math.floor(tileY(north, z))), Math.min(2 ** z - 1, Math.floor(tileY(south, z)))];
  const jobs: [number, number][] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push([x, y]);
  fetchAll(jobs.map(([x, y]) => [`${TILES}/${z}/${x}/${y}.png`, `${z}-${x}-${y}.png`]));
  const w = (x1 - x0 + 1) * 256;
  const h = (y1 - y0 + 1) * 256;
  const grid = new Float32Array(w * h);
  for (let k = 0; k < jobs.length; k += 32) {
    await Promise.all(jobs.slice(k, k + 32).map(async ([x, y]) => {
      const { data, info } = await sharp(path.join(CACHE, `${z}-${x}-${y}.png`)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
        const p = (j * 256 + i) * info.channels;
        grid[((y - y0) * 256 + j) * w + (x - x0) * 256 + i] = data[p] * 256 + data[p + 1] + data[p + 2] / 256 - 32768;
      }
    }));
  }
  return (lat: number, lon: number): number => {
    const x = Math.min(w - 1.001, Math.max(0, (tileX(lon, z) - x0) * 256 - 0.5));
    const y = Math.min(h - 1.001, Math.max(0, (tileY(lat, z) - y0) * 256 - 0.5));
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [x - i, y - j];
    const p = j * w + i;
    return (grid[p] * (1 - fx) + grid[p + 1] * fx) * (1 - fy) + (grid[p + w] * (1 - fx) + grid[p + w + 1] * fx) * fy;
  };
}

type Rgb = readonly [number, number, number];
const hex = (s: string): Rgb => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const ramp = (stops: [number, string][]) => {
  const at = stops.map(([v, c]) => [v, hex(c)] as const);
  return (v: number): Rgb => {
    let i = 1;
    while (i < at.length - 1 && at[i][0] < v) i++;
    const [a, b] = [at[i - 1], at[i]];
    const t = Math.min(1, Math.max(0, (v - a[0]) / (b[0] - a[0])));
    return [0, 1, 2].map((k) => a[1][k] + t * (b[1][k] - a[1][k])) as unknown as Rgb;
  };
};
/** Cool lowland, warm upland, pale summits: the order a relief atlas uses. */
const LAND = ramp([[0, '#dfe6d3'], [150, '#e7e9d6'], [450, '#efe7cd'], [1000, '#e8d8b6'], [1800, '#dcc7a6'], [2700, '#ece4d8'], [4200, '#f7f2e9']]);
const SEA = ramp([[-5200, '#2f6277'], [-3000, '#40778b'], [-1200, '#5b93a2'], [-200, '#85b4ba'], [-60, '#98c1c4'], [0, '#a9cdcc']]);
const SHADOW: Rgb = [62, 74, 104];

async function mask(svg: string, w: number, h: number, blur = 0): Promise<Uint8Array> {
  let img = sharp(Buffer.from(svg), { limitInputPixels: false, unlimited: true }).resize(w, h, { fit: 'fill' }).flatten({ background: '#000' }).greyscale();
  if (blur) img = sharp(await img.png().toBuffer()).greyscale().blur(blur);
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  if (info.channels === 1) return data;
  return Uint8Array.from({ length: w * h }, (_, i) => data[i * info.channels]);
}

function blurred(src: Float32Array, w: number, h: number, r: number): Float32Array {
  let a = src;
  for (let pass = 0; pass < 2; pass++) {
    const b = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      let sum = 0;
      for (let x = -r; x <= r; x++) sum += a[y * w + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        b[y * w + x] = sum / (2 * r + 1);
        sum += a[y * w + Math.min(w - 1, x + r + 1)] - a[y * w + Math.max(0, x - r)];
      }
    }
    const c = new Float32Array(w * h);
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let y = -r; y <= r; y++) sum += b[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        c[y * w + x] = sum / (2 * r + 1);
        sum += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
    a = c;
  }
  return a;
}

/** Light from the north-west, the cartographer's habit: valleys read as valleys. */
function light(z: Float32Array, w: number, h: number, metresPerPx: number, lift: number): Float32Array {
  const out = new Float32Array(w * h);
  const L = [-0.55, -0.6, 0.58];
  const flat = L[2];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const l = z[y * w + Math.max(0, x - 1)];
    const r = z[y * w + Math.min(w - 1, x + 1)];
    const u = z[Math.max(0, y - 1) * w + x];
    const d = z[Math.min(h - 1, y + 1) * w + x];
    const gx = ((r - l) / (2 * metresPerPx)) * lift;
    const gy = ((d - u) / (2 * metresPerPx)) * lift;
    out[y * w + x] = (-gx * L[0] - gy * L[1] + L[2]) / Math.hypot(gx, gy, 1) - flat;
  }
  return out;
}

async function paint(o: {
  w: number; h: number; metresPerPx: number; lift: number;
  at: (x: number, y: number) => [number, number] | null;
  height: (lat: number, lon: number) => number;
  land: Uint8Array; glow: Uint8Array; closed?: Uint8Array;
  over: string; out: string; small: number;
}): Promise<void> {
  const { w, h } = o;
  const z = new Float32Array(w * h);
  const off = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = o.at(x + 0.5, y + 0.5);
    if (p) z[y * w + x] = o.height(p[0], p[1]);
    else off[y * w + x] = 1;
  }
  const dry = z.map((v, i) => (o.land[i] > 127 ? Math.max(0, v) : 0));
  const wet = z.map((v, i) => (o.land[i] > 127 ? 0 : Math.min(-4, v)));
  const fine = light(dry, w, h, o.metresPerPx, o.lift);
  const broad = light(blurred(dry, w, h, 4), w, h, o.metresPerPx, o.lift * 1.7);
  const floor = light(blurred(wet, w, h, 2), w, h, o.metresPerPx, o.lift * 0.55);
  const depth = blurred(wet, w, h, 3);
  const rgb = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    let sea = SEA(off[i] ? -4300 : depth[i]);
    const s = floor[i];
    const g = (o.glow[i] / 255) * 0.55; // the pale rim of shallow water along every coast
    sea = [0, 1, 2].map((k) => {
      const lit = s < 0 ? sea[k] * (1 + s * 0.55) : sea[k] + (255 - sea[k]) * s * 0.28;
      return lit + ([205, 228, 222][k] - lit) * g;
    }) as unknown as Rgb;
    let dryland = LAND(dry[i]);
    const t = 0.62 * fine[i] + 0.5 * broad[i];
    dryland = [0, 1, 2].map((k) => (t < 0 ? dryland[k] + (SHADOW[k] - dryland[k]) * Math.min(0.72, -t * 1.05) : dryland[k] + (255 - dryland[k]) * Math.min(0.85, t * 1.1))) as unknown as Rgb;
    if (o.closed && o.closed[i]) {
      // Land the planner leaves out: still there, but quiet.
      const grey = 0.3 * dryland[0] + 0.59 * dryland[1] + 0.11 * dryland[2];
      const c = (o.closed[i] / 255) * 0.75;
      dryland = [0, 1, 2].map((k) => dryland[k] + ((grey * 0.55 + [196, 206, 203][k] * 0.42) - dryland[k]) * c) as unknown as Rgb;
    }
    const m = o.land[i] / 255;
    for (let k = 0; k < 3; k++) rgb[i * 3 + k] = Math.round(sea[k] + (dryland[k] - sea[k]) * m);
  }
  const top = await sharp(Buffer.from(o.over), { unlimited: true }).resize(w, h, { fit: 'fill' }).png().toBuffer();
  const flat = await sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).composite([{ input: top }]).png().toBuffer();
  mkdirSync(path.dirname(o.out), { recursive: true });
  await sharp(flat).webp({ quality: 80, effort: 5 }).toFile(`${o.out}.webp`);
  await sharp(flat).resize(o.small).webp({ quality: 78, effort: 5 }).toFile(`${o.out}-small.webp`);
  console.log(`${o.out}.webp ${w} × ${h}`);
}

const which = process.argv[2] ?? 'all';
fetchAll(['ne_10m_lakes', 'ne_10m_rivers_lake_centerlines', 'ne_50m_lakes'].map((n) => [`${NE}/${n}.geojson`, `${n}.geojson`]));
interface Feature { properties: { scalerank?: number; featurecla?: string }; geometry: GeoJSON.Geometry | null }
const features = (n: string): Feature[] => JSON.parse(readFileSync(path.join(CACHE, `${n}.geojson`), 'utf8')).features;

async function europe(): Promise<void> {
  const K = 2.4; // picture pixels per map unit
  const [fw, fh] = [MAP_WIDTH + 2 * PAD, MAP_HEIGHT + 2 * PAD];
  const [w, h] = [Math.round(fw * K), Math.round(fh * K)];
  const box = `xmlns="http://www.w3.org/2000/svg" viewBox="${-PAD} ${-PAD} ${fw} ${fh}" width="${fw}" height="${fh}"`;
  const paths = [...readFileSync('scripts/europe-outline.svg', 'utf8').matchAll(/<path d="([^"]*)"/g)].map((m) => m[1]);
  const [, , closed, open, borders] = paths;
  const projection = geoAzimuthalEqualArea().rotate([-CENTRE[0], -CENTRE[1]]).scale(MAP_SCALE).translate([MAP_ORIGIN[0], MAP_ORIGIN[1]])
    .clipExtent([[-PAD, -PAD], [MAP_WIDTH + PAD, MAP_HEIGHT + PAD]]);
  const draw = geoPath(projection).digits(1);
  const lakes = features('ne_10m_lakes').filter((f) => (f.properties.scalerank ?? 9) <= 5 && f.geometry).map((f) => draw(f.geometry!) ?? '').join('');
  const river = (lo: number, hi: number) => features('ne_10m_rivers_lake_centerlines')
    .filter((f) => f.geometry && (f.properties.scalerank ?? 9) >= lo && (f.properties.scalerank ?? 9) <= hi).map((f) => draw(f.geometry!) ?? '').join('');
  const all = `<path d="${open}" fill="#fff"/><path d="${closed}" fill="#fff"/>`;
  await paint({
    w, h, metresPerPx: 4000 / K, lift: 3.4,
    at: (x, y) => fromMap(x / K - PAD, y / K - PAD),
    height: await heights(7, -78, 80, 83, 26),
    land: await mask(`<svg ${box}>${all}<path d="${lakes}" fill="#000"/></svg>`, w, h),
    glow: await mask(`<svg ${box}>${all}</svg>`, w, h, 7),
    closed: await mask(`<svg ${box}><path d="${closed}" fill="#fff"/></svg>`, w, h),
    over: `<svg ${box} fill="none" stroke-linejoin="round" stroke-linecap="round">
      <path d="${river(0, 4)}" stroke="#7fb0b8" stroke-width=".8" stroke-opacity=".85"/><path d="${river(5, 6)}" stroke="#86b4bb" stroke-width=".45" stroke-opacity=".7"/>
      <path d="${lakes}" stroke="#5f98a4" stroke-width=".4" fill="none"/>
      <path d="${borders}" stroke="#7d7466" stroke-opacity=".5" stroke-width=".6" stroke-dasharray="2.6 1.3"/>
      <path d="${open}${closed}" stroke="#3f7685" stroke-opacity=".8" stroke-width=".5"/></svg>`,
    out: 'public/tour/relief', small: 1830,
  });
}

async function world(): Promise<void> {
  const K = 4.096;
  const [w, h] = [Math.round(WORLD_WIDTH * K), Math.round(WORLD_HEIGHT * K)];
  const box = `xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WORLD_WIDTH} ${WORLD_HEIGHT}" width="${WORLD_WIDTH}" height="${WORLD_HEIGHT}"`;
  const { land, unitsPerWorldUnit: u } = JSON.parse(readFileSync('src/lib/data/generated/world.json', 'utf8')) as { land: string; unitsPerWorldUnit: number };
  const projection = geoProjection(equalEarthRaw).rotate([-CENTRE_LON, 0]).scale(SCALE).translate([WORLD_WIDTH / 2, EQUATOR_Y]).precision(0.3);
  const draw = geoPath(projection).digits(1);
  const lakes = features('ne_50m_lakes').filter((f) => (f.properties.scalerank ?? 9) <= 2 && f.geometry).map((f) => draw(f.geometry!) ?? '').join('');
  const all = `<path transform="scale(${1 / u})" d="${land}" fill="#fff"/>`;
  // The projection has no closed inverse: find the latitude of each row once, then the longitude is linear along it.
  const rows = Array.from({ length: h }, (_, y) => {
    const target = (EQUATOR_Y - (y + 0.5) / K) / SCALE;
    let [lo, hi] = [-Math.PI / 2, Math.PI / 2];
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (equalEarthRaw(0, mid)[1] < target) lo = mid;
      else hi = mid;
    }
    return { lat: lo / RAD, perRad: equalEarthRaw(1, lo)[0] };
  });
  await paint({
    w, h, metresPerPx: 9800, lift: 11,
    at: (x, y) => {
      const r = rows[Math.floor(y)];
      const lambda = (x / K - WORLD_WIDTH / 2) / SCALE / r.perRad / RAD;
      if (Math.abs(lambda) > 180) return null;
      const lon = lambda + CENTRE_LON;
      return [r.lat, lon > 180 ? lon - 360 : lon];
    },
    height: await heights(5, -180, 179.99, 85, -70),
    land: await mask(`<svg ${box}>${all}<path d="${lakes}" fill="#000"/></svg>`, w, h),
    glow: await mask(`<svg ${box}>${all}</svg>`, w, h, 5),
    over: `<svg ${box}><path d="${lakes}" fill="none" stroke="#5f98a4" stroke-width=".2"/></svg>`,
    out: 'public/explore/relief', small: 2048,
  });
}

async function main(): Promise<void> {
  if (which !== 'world') await europe();
  if (which !== 'europe') await world();
}
void main();
