/**
 * Bakes two published facts about each Grand Tour candidate, so the planner can
 * tell a place people have heard of from one they have not. No rating is ours.
 *
 *   npm run build:renown -- <ne_10m_populated_places.geojson>
 *
 * 1. Natural Earth 1:10m populated places: SCALERANK, the zoom at which its
 *    cartographers think a map should name the city. 0 is London, 10 is a town
 *    only a local map needs.
 *   Source:  https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_10m_populated_places.geojson
 *   Licence: public domain (https://www.naturalearthdata.com/about/terms-of-use/)
 *
 * 2. Wikidata: how many cultural UNESCO World Heritage sites are the city's own.
 *    The rule is in heritage.ts, the committed snapshot in heritage-sites.json
 *    with its date and query. `npm run fetch:heritage` refreshes it.
 *   Licence: CC0 1.0 (https://www.wikidata.org/wiki/Wikidata:Licensing)
 *
 * The output is committed; neither the build nor the app fetches anything.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { haversineKm } from '../src/lib/engine/distance';
import type { CityRecord } from '../src/lib/engine/types';
import heritageJson from './heritage-sites.json';
import { sitesOf, type Site } from './heritage';

const GEN = path.join(process.cwd(), 'src/lib/data/generated');
const [, , placesFile] = process.argv;
if (!placesFile) throw new Error('Usage: npm run build:renown -- <populated places>');

interface Place { geometry: { coordinates: [number, number] }; properties: { SCALERANK: number } }
const { features } = JSON.parse(readFileSync(placesFile, 'utf8')) as { features: Place[] };

const SAME_CITY_KM = 25;
/** Not among the populated places at all. */
const UNLISTED = 10;

const { id } = JSON.parse(readFileSync(path.join(GEN, 'tour.json'), 'utf8')) as { id: string[] };
const byId = new Map((JSON.parse(readFileSync(path.join(GEN, 'cities.json'), 'utf8')) as CityRecord[]).map((c) => [c.id, c]));
const rank = id.map((i) => {
  const c = byId.get(i)!;
  const near = features.filter(({ geometry: { coordinates: [lon, lat] } }) => Math.abs(lat - c.lat) < 1 && haversineKm(c.lat, c.lon, lat, lon) < SAME_CITY_KM);
  return Math.min(UNLISTED, ...near.map((f) => f.properties.SCALERANK));
});
const heritage = id.map((i) => sitesOf(byId.get(i)!, heritageJson.sites as Site[]).length);
writeFileSync(path.join(GEN, 'renown.json'), JSON.stringify({
  source: `SCALERANK: Natural Earth 1:10m populated places (public domain). Heritage: cultural World Heritage sites, Wikidata (CC0 1.0), ${heritageJson.date}.`,
  rank, heritage,
}));
console.log(`${id.length} cities; ${rank.filter((r) => r < UNLISTED).length} are on Natural Earth's map, ${heritage.filter(Boolean).length} have a cultural World Heritage site`);
