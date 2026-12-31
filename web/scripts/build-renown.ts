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
 *    package @worldwideview/wwv-plugin-unesco-sites 1.0.0 (Apache-2.0): how many
 *    cultural sites are listed within 12 km. Natural sites and sites spread over
 *    several countries are left out, because their one point is often far away.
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
const unesco = JSON.parse(readFileSync(unescoFile, 'utf8')) as Points<{ category: string; country: string }>;
const sites = unesco.features.filter((f) => f.properties.category !== 'natural' && !f.properties.country.includes(','));

const SAME_CITY_KM = 25;
const SITE_KM = 12;
/** Not among the populated places at all. */
const UNLISTED = 10;

const { id } = JSON.parse(readFileSync(path.join(GEN, 'tour.json'), 'utf8')) as { id: string[] };
const byId = new Map((JSON.parse(readFileSync(path.join(GEN, 'cities.json'), 'utf8')) as CityRecord[]).map((c) => [c.id, c]));
const rank: number[] = [];
const heritage: number[] = [];
for (const c of id.map((i) => byId.get(i)!)) {
  const away = (f: { geometry: { coordinates: [number, number] } }) => haversineKm(c.lat, c.lon, f.geometry.coordinates[1], f.geometry.coordinates[0]);
  rank.push(Math.min(UNLISTED, ...places.features.filter((f) => Math.abs(f.geometry.coordinates[1] - c.lat) < 1 && away(f) < SAME_CITY_KM).map((f) => f.properties.SCALERANK)));
  heritage.push(sites.filter((f) => away(f) < SITE_KM).length);
}
writeFileSync(path.join(GEN, 'renown.json'), JSON.stringify({
  source: 'SCALERANK: Natural Earth 1:10m populated places (public domain). Heritage: UNESCO World Heritage List, snapshot 2026-08-23.',
  rank, heritage,
}));
console.log(`${id.length} cities; ${heritage.filter(Boolean).length} have a World Heritage site within ${SITE_KM} km`);
