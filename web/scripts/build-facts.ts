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
 *   advice  the UK government's warnings by country (data/raw/travel-advice.json). No row is not the same as no warning
 *   air     the nearest airport with scheduled flights and how far off it is (data/raw/airports.json)
 *   beds    cities where the rooms we looked up (bed-prices.json) cost more than the top of the model's range
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BED, estimateAccommodation } from '../src/lib/engine/accommodation';
import { monthOf } from '../src/lib/engine/date';
import { seasonality } from '../src/lib/engine/seasonality';
import { haversineKm } from '../src/lib/engine/distance';
import { toUsd } from '../src/lib/currency';
import type { BakedFacts } from '../src/lib/explore/facts';
import type { CityRecord, CostRecord, Tier } from '../src/lib/engine/types';
import { advicePlace } from '../src/lib/explore/advice';
import { NEAR_KM, adviceName, inSnapshot } from './facts';
import samples from './bed-prices.json';
import heritage from './heritage-sites.json';

const GEN = path.join(process.cwd(), 'src/lib/data/generated');
const read = <T>(f: string) => JSON.parse(readFileSync(path.join(GEN, f), 'utf8')) as T;
const cities = read<CityRecord[]>('cities.json');
const costs = read<Record<string, CostRecord>>('costs.json');
const tour = new Set(read<{ id: string[] }>('tour.json').id);

const raw = <T>(f: string) => JSON.parse(readFileSync(path.join(process.cwd(), '../data/raw', f), 'utf8')) as T;
const gov = raw<{ source: string; licence: string; fetched: string; countries: { slug: string; name: string; alertStatus: string[]; updated: string }[] }>('travel-advice.json');
const rowOf = new Map(gov.countries.map((c) => [c.name, c]));
const by: BakedFacts['advice']['by'] = {};
const noRow = new Set<string>();
for (const c of cities) {
  const { key, country } = advicePlace(c);
  const row = rowOf.get(adviceName(country));
  if (row) by[key] = [row.alertStatus, row.updated, row.slug];
  else noRow.add(country);
}

const airfields = raw<{ source: string; licence: string; date: string; airports: [string, string, number, number][] }>('airports.json');
const used = new Map<number, number>();
const air = cities.map((c) => {
  let best = 0;
  let km = Infinity;
  airfields.airports.forEach(([, , lat, lon], i) => {
    if (Math.abs(lat - c.lat) * 111 > km) return;
    const d = haversineKm(c.lat, c.lon, lat, lon);
    if (d < km) [best, km] = [i, d];
  });
  if (!used.has(best)) used.set(best, used.size);
  return [used.get(best)!, Math.round(km)] as [number, number];
});

// The middle of ten results against "balanced", or, for the reviewer's samples, the cheapest room found.
const dearer: Record<string, number> = {};
const looked = [
  ...samples.rows.map((r) => ({ ...r, tier: 'balanced' as Tier, usd: r.typical })),
  ...samples.review.map((r) => ({ ...r, tier: r.tier as Tier, usd: toUsd(r.cheapestGbp, 'GBP') / r.nights })),
  ...samples.later.map((r) => ({ ...r, tier: 'balanced' as Tier, usd: toUsd(r.typicalGbp, 'GBP') / r.nights })),
];
for (const r of looked) {
  const season = seasonality(monthOf(r.start), cities.find((c) => c.id === r.id)!.lat).multiplier;
  const ours = estimateAccommodation(costs[r.id], 100, r.adults, r.tier, season, 'medium').point / 100;
  if (r.usd > ours * BED.high) dearer[r.id] = Math.max(dearer[r.id] ?? 0, Math.round((10 * r.usd) / ours) / 10);
}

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

const facts = JSON.stringify({
  heritage: { source: heritage.source, licence: heritage.licence, date: heritage.date, nearKm: NEAR_KM },
  sites: sites.map((s) => name(s.names)),
  thin: cities.map((c) => (costs[c.id]?.dataQuality === 0 ? 1 : 0)),
  tour: cities.map((c) => (tour.has(c.id) ? 1 : 0)),
  near,
  advice: { source: gov.source, licence: gov.licence, fetched: gov.fetched, by },
  airports: { source: airfields.source, licence: airfields.licence, date: airfields.date, names: [...used.keys()].map((i) => airfields.airports[i].slice(0, 2) as string[]) },
  air,
  beds: { read: samples.read, dearer },
} satisfies BakedFacts);
writeFileSync(path.join(GEN, 'facts.json'), facts);
// Browsers keep the packed download for good, so its address must change with the facts.
writeFileSync(path.join(GEN, 'factsVersion.json'), JSON.stringify({ version: createHash('sha256').update(facts).digest('hex').slice(0, 8) }));
console.log(`${cities.length} cities, ${near.filter(Boolean).length} in reach of the heritage snapshot, ${near.filter((n) => n?.length).length} with a site within ${NEAR_KM} km`);
console.log('beds far dearer than ours:', Object.entries(dearer).map(([id, x]) => `${cities.find((c) => c.id === id)!.name} ${x}x`).join(', '));
console.log(`no travel advice row: ${[...noRow].join(', ')}`);
