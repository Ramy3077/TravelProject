/**
 * Bakes what the map knows about each city besides its costs, in the order of
 * cities.json. No network: it reads files committed to this repo.
 *
 *   npm run build:facts
 *
 *   thin    1 when the cost source says a city's own prices need more contributors
 *   tour    1 when Grand Tour can plan a stop there
 *   near    World Heritage sites within NEAR_KM, nearest first, as indices into `sites`;
 *           null where the snapshot does not reach, which is not the same as none
 *   climate monthly averages from data/raw (see scripts/fetch_open_data.py at the top of the repo),
 *           or null while that is not there or nobody has confirmed its licence
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { haversineKm } from '../src/lib/engine/distance';
import type { CityRecord, CostRecord } from '../src/lib/engine/types';
import { NEAR_KM, climateAt, inSnapshot, readGrid } from './facts';
import heritage from './heritage-sites.json';

const GEN = path.join(process.cwd(), 'src/lib/data/generated');
const read = <T>(f: string) => JSON.parse(readFileSync(path.join(GEN, f), 'utf8')) as T;
const cities = read<CityRecord[]>('cities.json');
const costs = read<Record<string, CostRecord>>('costs.json');
const tour = new Set(read<{ id: string[] }>('tour.json').id);

const sites = heritage.sites.map((s) => ({ ...s, points: s.points as [number, number][] }));
const near = cities.map((c) => {
  if (!inSnapshot(c.lat, c.lon)) return null;
  return sites
    .map((s, i) => [i, Math.min(...s.points.map(([lat, lon]) => haversineKm(c.lat, c.lon, lat, lon)))] as const)
    .filter(([, km]) => km <= NEAR_KM)
    .sort((a, b) => a[1] - b[1] || a[0] - b[0])
    .map(([i]) => i);
});
// Several English names for one number: the shorter ones are often a single building in it.
const name = (names: string[]) => [...names].sort((a, b) => b.length - a.length || (a < b ? -1 : 1))[0] ?? null;

const RAW = path.join(process.cwd(), '../data/raw');
const GRID = 'climate-normals.csv.gz';
function climate() {
  if (!existsSync(path.join(RAW, GRID))) return null;
  const about = (JSON.parse(readFileSync(path.join(RAW, 'sources.json'), 'utf8')) as Record<string, { source: string; licence: string; period: string }>)[GRID];
  if (!about.licence || about.licence.startsWith('TO CONFIRM')) {
    console.warn(`${GRID} left out: write its licence in data/raw/sources.json once someone has read it`);
    return null;
  }
  const grid = readGrid(gunzipSync(readFileSync(path.join(RAW, GRID))).toString());
  const at = cities.map((c) => climateAt(grid, c.lat, c.lon));
  const whole = (values?: number[]) => values?.map(Math.round) ?? null;
  return { source: about.source, licence: about.licence, period: about.period, high: at.map((c) => whole(c?.high)), wet: at.map((c) => whole(c?.wet)) };
}

const facts = JSON.stringify({
  heritage: { source: heritage.source, licence: heritage.licence, date: heritage.date, nearKm: NEAR_KM },
  climate: climate(),
  sites: sites.map((s) => name(s.names)),
  thin: cities.map((c) => (costs[c.id]?.dataQuality === 0 ? 1 : 0)),
  tour: cities.map((c) => (tour.has(c.id) ? 1 : 0)),
  near,
});
writeFileSync(path.join(GEN, 'facts.json'), facts);
// Browsers keep the packed download for good, so its address must change with the facts.
writeFileSync(path.join(GEN, 'factsVersion.json'), JSON.stringify({ version: createHash('sha256').update(facts).digest('hex').slice(0, 8) }));
console.log(`${cities.length} cities, ${near.filter(Boolean).length} in reach of the heritage snapshot, ${near.filter((n) => n?.length).length} with a site within ${NEAR_KM} km`);
