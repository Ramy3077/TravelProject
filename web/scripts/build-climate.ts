/**
 * Looks each city up in the climate grid and writes public/climate/climate-by-city.json.
 *
 *   npm run build:climate
 *
 * The grid is CRU TS, under the Open Database License (ODbL) 1.0. A table made from it is shared under
 * the same licence, so it stays a file of its own, with its own notice, that anyone can download. Never
 * merge it into facts.json or any other file: the page joins them in the browser.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { ClimateFile } from '../src/lib/explore/climate';
import type { CityRecord } from '../src/lib/engine/types';
import { climateAt, doubtedSquares, readGrid } from './facts';

const RAW = path.join(process.cwd(), '../data/raw');
const GRID = 'climate-normals.csv.gz';
const about = (JSON.parse(readFileSync(path.join(RAW, 'sources.json'), 'utf8')) as Record<string, { source: string; licence: string; period: string; fetched: string }>)[GRID];
if (!about.licence.startsWith('Open Database License')) throw new Error(`The licence has changed: "${about.licence}". Read it, then update the notices.`);

const grid = readGrid(gunzipSync(readFileSync(path.join(RAW, GRID))).toString());
const doubted = doubtedSquares(grid);
const cities = JSON.parse(readFileSync(path.join(process.cwd(), 'src/lib/data/generated/cities.json'), 'utf8')) as CityRecord[];
const table: ClimateFile['cities'] = {};
for (const c of cities) {
  const at = climateAt(grid, c.lat, c.lon, doubted);
  if (at) table[c.id] = [...at.high.map(Math.round), ...at.wet.map(Math.round), Math.round(at.spread), at.sea ? 1 : 0, at.own ? 1 : 0];
}
const file: ClimateFile = {
  notice: 'This file is made available under the Open Database License (ODbL) 1.0. Any rights in its contents are licensed under the Database Contents License 1.0.',
  licence: 'https://opendatacommons.org/licenses/odbl/1-0/',
  credit: 'Climatic Research Unit, University of East Anglia',
  source: 'CRU TS 4.08 (Harris et al. 2020, doi 10.1038/s41597-020-0453-3)',
  period: about.period,
  fetched: about.fetched,
  changes: 'Averaged over the period, then read off for the half-degree square of each city and rounded. Squares whose seasons do not fit their neighbours were left out: ' + [...doubted].join(' and ') + ' (latitude, longitude).',
  columns: 'By city id: twelve average daily highs in Celsius, January first; twelve counts of days with at least 0.1 mm of rain or snow; how many degrees the yearly average high differs between this square and those around it; 1 if any of those is sea; 1 if the figures are for the city’s own square, 0 if it is sea there and they are from the one next to it.',
  cities: table,
};
const { cities: rows, ...head } = file;
writeFileSync(path.join(process.cwd(), 'public/climate/climate-by-city.json'),
  `${JSON.stringify(head, null, 1).slice(0, -2)},\n "cities": {\n${Object.entries(rows).map(([id, v]) => `"${id}":${JSON.stringify(v)}`).join(',\n')}\n}}\n`);
console.log(`left out squares ${[...doubted].join(' ')}: ${cities.filter((c) => !table[c.id]).map((c) => c.name).join(', ')} have no figures`);
const all = Object.values(table);
console.log(`${all.length} of ${cities.length} cities; ${all.filter((v) => v[24] >= 5).length} with neighbours 5 degrees apart or more, ${all.filter((v) => v[25]).length} by the sea, ${all.filter((v) => !v[26]).length} from a neighbouring square`);
