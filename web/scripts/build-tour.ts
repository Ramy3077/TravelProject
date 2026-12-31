/**
 * Bakes the geography behind /tour, all from files already in the project:
 *
 *   src/lib/data/generated/tour.json  candidate cities, distance to the sea,
 *                                     overland distances and overland paths
 *   public/tour/europe.svg            the base map
 *
 *   npm run build:tour
 *
 * Coastlines are Natural Earth 1:10m (public domain, via `world-atlas`). No
 * prices are written here: costs always come from the engine at run time.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { geoAzimuthalEqualArea, geoGraticule10, geoPath } from 'd3-geo';
import { feature, merge, mesh } from 'topojson-client';
import { presimplify, simplify } from 'topojson-simplify';
import type { GeometryCollection, MultiPolygon, Polygon, Topology } from 'topojson-specification';
import { haversineKm } from '../src/lib/engine/distance';
import { regionOf } from '../src/lib/engine/substitutes';
import type { CityRecord, CostRecord } from '../src/lib/engine/types';
import { CENTRE, KM_PER_UNIT, MAP_HEIGHT, MAP_ORIGIN, MAP_SCALE, MAP_WIDTH, fromMap, toMap } from '../src/lib/tour/projection';

const GEN = path.join(process.cwd(), 'src/lib/data/generated');
const read = <T>(f: string): T => JSON.parse(readFileSync(path.join(GEN, f), 'utf8')) as T;
const cities = read<CityRecord[]>('cities.json');
const costs = read<Record<string, CostRecord>>('costs.json');

// ---- which cities can be suggested -----------------------------------------
/** The war closes most routes this model assumes, so these are left out entirely. */
const CLOSED = new Set(['RU', 'BY', 'UA']);
/** Transnistria: outside Moldovan control, and most governments advise against going. */
const CLOSED_PLACES = new Set(['Tiraspol|MD']);
const MIN_POPULATION = 100_000;
/** Smaller places qualify when the source marks their own prices as good. */
const MIN_POPULATION_WITH_PRICES = 40_000;
/** Anything this close to a bigger candidate is the same stop. */
const SAME_PLACE_KM = 35;
/** Populations that are plainly wrong in the source; each is the municipality's rounded size. */
const POPULATION_FIXES: Record<string, number> = { Tilburg: 230_000 };
/** Aves is a small parish listed with 425,000 people; Gaia faces Porto across the river. Both would hide Porto. */
const BAD_ROWS = new Set(['Aves|PT', 'Vila Nova de Gaia|PT']);
const inWindow = (c: CityRecord) => {
  const [x, y] = toMap(c.lat, c.lon);
  return c.lon > -26 && c.lon < 40 && x > 0 && y > 0 && x < MAP_WIDTH && y < MAP_HEIGHT;
};
const chosen: CityRecord[] = [];
for (const c of cities
  .map((c) => ({ ...c, population: (c.iso2 === 'NL' && POPULATION_FIXES[c.name]) || c.population }))
  .sort((a, b) => b.population - a.population)) {
  if (regionOf(c.iso2) !== 'europe' || CLOSED.has(c.iso2) || !inWindow(c) || BAD_ROWS.has(`${c.name}|${c.iso2}`) || CLOSED_PLACES.has(`${c.name}|${c.iso2}`)) continue;
  const cost = costs[c.id];
  const own = cost && cost.dataQuality === 1;
  if (!(own && c.population >= MIN_POPULATION_WITH_PRICES) && c.population < MIN_POPULATION * (cost ? 1 : 3)) continue;
  if (chosen.some((o) => haversineKm(o.lat, o.lon, c.lat, c.lon) < SAME_PLACE_KM)) continue;
  chosen.push(c);
}
console.log(`${chosen.length} candidate cities`);

// ---- land grid -------------------------------------------------------------
type World = Topology<{ countries: GeometryCollection<{ name: string }> }>;
const world = JSON.parse(
  readFileSync(createRequire(import.meta.url).resolve('world-atlas/countries-10m.json'), 'utf8'),
) as World;
const OPEN = new Set(
  ('008 020 040 056 070 100 191 196 203 208 233 246 250 276 300 348 352 372 380 428 438 440 442 470 498 492 499 528 807 ' +
    '578 616 620 642 688 674 703 705 724 752 756 826 336').split(' '),
);
const geoms = world.objects.countries.geometries;
const isOpen = (g: (typeof geoms)[number]) => OPEN.has(String(g.id)) || ['Kosovo', 'N. Cyprus'].includes((g.properties as { name?: string } | undefined)?.name ?? '');

const CELL_KM = 6;
const U = CELL_KM / KM_PER_UNIT; // map units per cell
const GW = Math.ceil(MAP_WIDTH / U);
const GH = Math.ceil(MAP_HEIGHT / U);
const land = new Uint8Array(GW * GH);

/** Marks every cell whose centre is inside the geometry (even-odd scanline). */
function rasterise(g: GeoJSON.Geometry): void {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  for (const rings of polys) {
    const [lon0, lat0] = rings[0][0];
    if (lat0 < 30 || lon0 < -30 || lon0 > 60) continue; // overseas territory
    const pts = rings.map((r) => r.map(([lon, lat]) => toMap(lat, lon).map((v) => v / U)));
    for (let row = 0; row < GH; row++) {
      const y = row + 0.5;
      const xs: number[] = [];
      for (const r of pts) {
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const [xi, yi] = r[i];
          const [xj, yj] = r[j];
          if (yi > y !== yj > y) xs.push(xi + ((y - yi) / (yj - yi)) * (xj - xi));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let c = Math.max(0, Math.ceil(xs[k] - 0.5)); c + 0.5 < xs[k + 1] && c < GW; c++) land[row * GW + c] = 1;
      }
    }
  }
}
for (const g of geoms) if (isOpen(g)) rasterise((feature(world, g) as GeoJSON.Feature).geometry);
const seaCells = land.map((v) => 1 - v); // before the crossings below are added

/** Real fixed crossings, plus the Messina train ferry. No other ferry is modelled. */
const CROSSINGS: [string, number, number, number, number][] = [
  ['Channel Tunnel', 51.12, 1.1, 50.9, 1.85],
  ['Little Belt', 55.5, 9.6, 55.5, 9.85],
  ['Great Belt', 55.33, 10.75, 55.35, 11.2],
  ['Oresund', 55.65, 12.45, 55.57, 13.1],
  ['Messina train ferry', 38.2, 15.5, 38.25, 15.75],
  ['Evripos', 38.46, 23.5, 38.46, 23.7],
];
for (const [, lat1, lon1, lat2, lon2] of CROSSINGS) {
  const a = toMap(lat1, lon1);
  const b = toMap(lat2, lon2);
  for (let t = 0; t <= 60; t++) {
    const x = (a[0] + ((b[0] - a[0]) * t) / 60) / U;
    const y = (a[1] + ((b[1] - a[1]) * t) / 60) / U;
    land[Math.floor(y) * GW + Math.floor(x)] = 1;
  }
}

/** Nearest cell with `grid[cell] === 1`, searched outward. */
function nearest(grid: Uint8Array, cx: number, cy: number, maxR = 60): { cell: number; km: number } | null {
  let best: { cell: number; km: number } | null = null;
  for (let r = 0; r <= maxR; r++) {
    if (best && (r - 1) * CELL_KM > best.km) break;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = Math.floor(cx) + dx;
        const y = Math.floor(cy) + dy;
        if (x < 0 || y < 0 || x >= GW || y >= GH || !grid[y * GW + x]) continue;
        const km = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) * CELL_KM;
        if (!best || km < best.km) best = { cell: y * GW + x, km };
      }
    }
  }
  return best;
}

// Distance to the sea: any non-land cell connected to the open ocean. Foreign
// land would look like sea, so mark every other country as land first.
const allLand = land.slice();
{
  const keep = land.slice();
  for (const g of geoms) if (!isOpen(g)) rasterise((feature(world, g) as GeoJSON.Feature).geometry);
  allLand.set(land);
  land.set(keep);
}
const ocean = new Uint8Array(GW * GH);
{
  const start = toMap(48, -15);
  const stack = [Math.floor(start[1] / U) * GW + Math.floor(start[0] / U)];
  // Seeds: the Atlantic, the Med, the Black Sea and the Baltic (straits are narrower than a cell).
  for (const [la, lo] of [[40, 5], [38, 18], [36, 20], [43, 34], [57, 19.5], [43, 15], [39, 25]]) {
    const p = toMap(la, lo);
    stack.push(Math.floor(p[1] / U) * GW + Math.floor(p[0] / U));
  }
  while (stack.length) {
    const c = stack.pop()!;
    if (ocean[c] || !seaCells[c] || (allLand[c] && !land[c])) continue;
    ocean[c] = 1;
    const x = c % GW;
    if (x > 0) stack.push(c - 1);
    if (x < GW - 1) stack.push(c + 1);
    if (c >= GW) stack.push(c - GW);
    if (c < GW * (GH - 1)) stack.push(c + GW);
  }
}

// ---- overland distances ----------------------------------------------------
const MOVES: [number, number, number][] = [];
for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1], [2, 1], [1, 2], [2, -1], [1, -2]]) {
  MOVES.push([dx, dy, Math.hypot(dx, dy)], [-dx, -dy, Math.hypot(dx, dy)]);
}
const dist = new Float64Array(GW * GH);
const prev = new Int32Array(GW * GH);
/** Longer than this overland is always flown in the model, so no path is stored. */
const MAX_OVERLAND_KM = 1100;

function dijkstra(src: number): void {
  dist.fill(Infinity);
  prev.fill(-1);
  dist[src] = 0;
  // Bucket queue: costs are small multiples of one cell.
  const B = 4;
  const buckets: number[][] = [[src]];
  const limit = (MAX_OVERLAND_KM / CELL_KM) * 1.15;
  for (let b = 0; b < buckets.length; b++) {
    const bucket = buckets[b];
    if (!bucket) continue;
    for (let i = 0; i < bucket.length; i++) {
      const c = bucket[i];
      const d = dist[c];
      if (Math.floor(d * B) !== b || d > limit) continue;
      const x = c % GW;
      const y = (c - x) / GW;
      for (const [dx, dy, w] of MOVES) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        const n = ny * GW + nx;
        if (!land[n] || d + w >= dist[n] - 1e-9) continue;
        dist[n] = d + w;
        prev[n] = c;
        (buckets[Math.floor((d + w) * B)] ??= []).push(n);
      }
    }
  }
}

/** Ramer–Douglas–Peucker, in cells. */
function rdp(p: [number, number][], tol: number): [number, number][] {
  if (p.length < 3) return p;
  const [ax, ay] = p[0];
  const [bx, by] = p[p.length - 1];
  const len = Math.hypot(bx - ax, by - ay) || 1;
  let far = 0;
  let at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = Math.abs((by - ay) * (p[i][0] - ax) - (bx - ax) * (p[i][1] - ay)) / len;
    if (d > far) [far, at] = [d, i];
  }
  if (far <= tol) return [p[0], p[p.length - 1]];
  return [...rdp(p.slice(0, at + 1), tol).slice(0, -1), ...rdp(p.slice(at), tol)];
}

const spots = chosen.map((c) => {
  const [x, y] = toMap(c.lat, c.lon);
  const near = nearest(land, x / U, y / U);
  if (!near) throw new Error(`No land near ${c.name}`);
  return near.cell;
});
const coastKm = chosen.map((c) => {
  const [x, y] = toMap(c.lat, c.lon);
  return Math.round(nearest(ocean, x / U, y / U, 120)?.km ?? 720);
});
const km: number[] = []; // upper triangle, 0 = no overland way within range
const paths: number[][] = []; // interior points, map units
const t0 = Date.now();
for (let i = 0; i < chosen.length; i++) {
  dijkstra(spots[i]);
  for (let j = i + 1; j < chosen.length; j++) {
    if (!Number.isFinite(dist[spots[j]])) {
      km.push(0);
      paths.push([]);
      continue;
    }
    const cells: [number, number][] = [];
    for (let c = spots[j]; c !== -1; c = prev[c]) cells.push([(c % GW) + 0.5, Math.floor(c / GW) + 0.5]);
    cells.reverse();
    const line = rdp(cells, 1.8).map(([x, y]) => [x * U, y * U]);
    const inner = line.slice(1, -1);
    const lls = [[chosen[i].lat, chosen[i].lon], ...inner.map(([x, y]) => fromMap(x, y)), [chosen[j].lat, chosen[j].lon]];
    let total = 0;
    for (let k = 1; k < lls.length; k++) total += haversineKm(lls[k - 1][0], lls[k - 1][1], lls[k][0], lls[k][1]);
    if (total > MAX_OVERLAND_KM) {
      km.push(0);
      paths.push([]);
    } else {
      km.push(Math.max(1, Math.round(total)));
      paths.push(inner.flat().map(Math.round));
    }
  }
}
console.log(`overland pairs: ${km.filter(Boolean).length} of ${km.length} in ${Date.now() - t0} ms`);

const out = {
  source: 'Natural Earth 1:10m (public domain) via world-atlas 2.0.2; cities from cities.json',
  crossings: CROSSINGS.map((c) => c[0]),
  id: chosen.map((c) => c.id),
  population: chosen.map((c) => c.population),
  coastKm,
  km,
  paths: paths.map((p) => p.join(' ')),
};
writeFileSync(path.join(GEN, 'tour.json'), JSON.stringify(out));
console.log(`tour.json ${(JSON.stringify(out).length / 1024).toFixed(0)} KB`);

// ---- base map --------------------------------------------------------------
const topo = simplify(presimplify(world as never), 0.0022) as unknown as World;
const gs = topo.objects.countries.geometries;
const projection = geoAzimuthalEqualArea()
  .rotate([-CENTRE[0], -CENTRE[1]])
  .scale(MAP_SCALE)
  .translate([MAP_ORIGIN[0], MAP_ORIGIN[1]])
  .clipExtent([[-150, -150], [MAP_WIDTH + 150, MAP_HEIGHT + 150]])
  .precision(0.2);
const draw = geoPath(projection).digits(1);
const check = projection([-9.14, 38.71])!;
const mine = toMap(38.71, -9.14);
if (Math.hypot(check[0] - mine[0], check[1] - mine[1]) > 0.01) throw new Error('Projection mismatch');
const shape = (open: boolean) =>
  draw(merge(topo as never, gs.filter((g) => isOpen(g) === open && g.id !== '010') as Array<Polygon | MultiPolygon>) as never) ?? '';
const borders = draw(mesh(topo as never, topo.objects.countries as never, (a, b) => a !== b) as never) ?? '';
const pad = 150;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${MAP_WIDTH + 2 * pad} ${MAP_HEIGHT + 2 * pad}">
<rect x="${-pad}" y="${-pad}" width="100%" height="100%" fill="#bfdcdf"/>
<path d="${draw(geoGraticule10())}" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width=".5"/>
<path d="${shape(true)}" fill="#a9cdd2" stroke="#a9cdd2" stroke-width="7" stroke-linejoin="round" opacity=".7"/>
<path d="${shape(false)}" fill="#dfe5dc"/>
<path d="${shape(true)}" fill="#fcfbf4" stroke="#6f9aa1" stroke-width=".45" stroke-linejoin="round"/>
<path d="${borders}" fill="none" stroke="#b9c4b8" stroke-width=".6" stroke-linejoin="round"/>
</svg>`;
mkdirSync('public/tour', { recursive: true });
writeFileSync('public/tour/europe.svg', svg);
console.log(`europe.svg ${(svg.length / 1024).toFixed(0)} KB`);
