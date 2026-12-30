/**
 * Bakes the world outline used by /explore: Natural Earth 1:50m countries
 * (public domain, via the `world-atlas` package), simplified, projected with
 * the app's own projection and written as two SVG path strings.
 *
 *   npm run build:map
 *
 * The output is committed, so neither the build nor the browser needs these
 * packages, a tile server or an API key.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { geoPath, geoProjection } from 'd3-geo';
import { merge, mesh } from 'topojson-client';
import { presimplify, simplify } from 'topojson-simplify';
import type { GeometryCollection, MultiPolygon, Polygon, Topology } from 'topojson-specification';
import {
  CENTRE_LON, EQUATOR_Y, SCALE, WORLD_HEIGHT, WORLD_WIDTH, equalEarthRaw,
} from '../src/lib/explore/projection';

const MIN_WEIGHT = 0.012; // square degrees: drops detail too small to see at usual zooms
const ANTARCTICA = '010';

type World = Topology<{ countries: GeometryCollection }>;
const file = createRequire(import.meta.url).resolve('world-atlas/countries-50m.json');
const raw = JSON.parse(readFileSync(file, 'utf8')) as World;
const topo = simplify(presimplify(raw as never), MIN_WEIGHT) as unknown as World;
const countries = topo.objects.countries;
countries.geometries = countries.geometries.filter((g) => g.id !== ANTARCTICA);

const projection = geoProjection(equalEarthRaw)
  .rotate([-CENTRE_LON, 0])
  .scale(SCALE)
  .translate([WORLD_WIDTH / 2, EQUATOR_Y])
  .precision(0.3);

/** Collects a path as integer tenths and emits compact relative commands. */
function toRelativePath(geometry: GeoJSON.Geometry): string {
  let out = '';
  let px = 0;
  let py = 0;
  const step = (cmd: string, x: number, y: number) => {
    const X = Math.round(x * 10);
    const Y = Math.round(y * 10);
    if (cmd === 'l' && X === px && Y === py) return;
    out += `${cmd}${X - px},${Y - py}`;
    px = X;
    py = Y;
  };
  let start: [number, number] = [0, 0];
  geoPath(projection, {
    beginPath() {},
    arc() {},
    moveTo(x: number, y: number) {
      step('m', x, y);
      start = [px, py];
    },
    lineTo(x: number, y: number) {
      step('l', x, y);
    },
    closePath() {
      out += 'z';
      [px, py] = start;
    },
  } as never)(geometry);
  return out;
}

const land = toRelativePath(
  merge(topo as never, countries.geometries as Array<Polygon | MultiPolygon>) as GeoJSON.Geometry,
);
const borders = toRelativePath(mesh(topo as never, countries as never, (a, b) => a !== b) as GeoJSON.Geometry);

const outFile = path.join(process.cwd(), 'src/lib/data/generated/world.json');
const json = JSON.stringify({
  source: 'Natural Earth 1:50m (public domain) via world-atlas 2.0.2',
  /** Path units per world unit. */
  unitsPerWorldUnit: 10,
  land,
  borders,
});
writeFileSync(outFile, json);
console.log(`world.json ${(json.length / 1024).toFixed(0)} KB, world ${WORLD_WIDTH} × ${WORLD_HEIGHT.toFixed(1)}`);
