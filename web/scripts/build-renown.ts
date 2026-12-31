/**
 * Bakes two published facts about each Grand Tour candidate, so the planner can
 * tell a place people have heard of from one they have not. No rating is ours.
 *
 *   npm run build:renown -- <ne_10m_populated_places.geojson> <unesco.geojson>
 *
 * 1. Natural Earth 1:10m populated places (public domain): SCALERANK, the zoom
 *    at which its cartographers think a map should name the city. 0 is London,
 *    10 is a town only a local map needs.
 *    https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_10m_populated_places.geojson
 * 2. UNESCO World Heritage List, from the snapshot of 23 August 2026 in the npm
 *    package @worldwideview/wwv-plugin-unesco-sites 1.0.0: how many cultural
 *    sites in the city's own country are listed within 12 km. Natural sites and
 *    sites spread over several countries are left out, because their one point is
 *    often far away. A site that names the city counts up to 60 km away: the point
 *    given for Prague's historic centre is 14 km out, Palermo's 59 km.
 *    The package's LICENSE file is Elastic License 2.0, its package.json says ISC.
 *    Only the counts are kept here, none of its text or points.
 *
 * The output is committed; neither the build nor the app fetches anything.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { haversineKm } from '../src/lib/engine/distance';
import type { CityRecord } from '../src/lib/engine/types';

const GEN = path.join(process.cwd(), 'src/lib/data/generated');
const [, , placesFile, unescoFile] = process.argv;
if (!placesFile || !unescoFile) throw new Error('Usage: npm run build:renown -- <populated places> <unesco>');

interface Points<P> { features: { geometry: { coordinates: [number, number] }; properties: P }[] }
const places = JSON.parse(readFileSync(placesFile, 'utf8')) as Points<{ SCALERANK: number }>;
const unesco = JSON.parse(readFileSync(unescoFile, 'utf8')) as Points<{ name: string; category: string; country: string }>;
const sites = unesco.features.filter((f) => f.properties.category !== 'natural');

const plain = (s: string) => ` ${s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
/** UNESCO uses long forms, such as "Netherlands (Kingdom of the)". The Vatican is inside Rome. */
const inCountry = (listed: string, country: string) => listed.startsWith(country) || (listed === 'Holy See' && country === 'Italy');

const SAME_CITY_KM = 25;
const SITE_KM = 12;
const NAMED_KM = 60;
/** Not among the populated places at all. */
const UNLISTED = 10;

const { id } = JSON.parse(readFileSync(path.join(GEN, 'tour.json'), 'utf8')) as { id: string[] };
const byId = new Map((JSON.parse(readFileSync(path.join(GEN, 'cities.json'), 'utf8')) as CityRecord[]).map((c) => [c.id, c]));
const rank: number[] = [];
const heritage: number[] = [];
for (const c of id.map((i) => byId.get(i)!)) {
  const away = (f: { geometry: { coordinates: [number, number] } }) => haversineKm(c.lat, c.lon, f.geometry.coordinates[1], f.geometry.coordinates[0]);
  rank.push(Math.min(UNLISTED, ...places.features.filter((f) => Math.abs(f.geometry.coordinates[1] - c.lat) < 1 && away(f) < SAME_CITY_KM).map((f) => f.properties.SCALERANK)));
  heritage.push(sites.filter((f) => {
    const { name, country } = f.properties;
    if (plain(name).includes(plain(c.name)) && country.split(',').some((l) => inCountry(l, c.country))) return away(f) < NAMED_KM;
    return inCountry(country, c.country) && !country.includes(',') && away(f) < SITE_KM;
  }).length);
}
writeFileSync(path.join(GEN, 'renown.json'), JSON.stringify({
  source: 'SCALERANK: Natural Earth 1:10m populated places (public domain). Heritage: UNESCO World Heritage List, snapshot 2026-08-23.',
  rank, heritage,
}));
console.log(`${id.length} cities; ${heritage.filter(Boolean).length} have a cultural World Heritage site`);
