import renownJson from '@/lib/data/generated/renown.json';

// How well known a place is, from two published lists (scripts/build-renown.ts):
// how early Natural Earth's cartographers name the city on a map, and how many
// cultural World Heritage sites it has, counted from Wikidata.
// A stand-in, not a rating: it says "on the map and listed", never "worth it".

const { rank, heritage } = renownJson as { rank: number[]; heritage: number[] };
const clamp = (x: number): number => Math.min(1, Math.max(0, x));
/** One listed site says most of it; more add a little. */
const LISTED = [0, 0.7, 0.9, 1];

export const heritageSites = (i: number): number => heritage[i] ?? 0;
export const mapRank = (i: number): number => rank[i] ?? 10;

/** 0 to 1 for the tour candidate at this index: half map rank, half World Heritage sites. */
export function renownOf(i: number): number {
  return 0.5 * clamp((9 - mapRank(i)) / 7) + 0.5 * LISTED[Math.min(3, heritageSites(i))];
}
