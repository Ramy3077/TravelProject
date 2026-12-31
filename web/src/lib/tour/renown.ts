import renownJson from '@/lib/data/generated/renown.json';

// How well known a place is, from one published figure (scripts/build-renown.ts):
// how early Natural Earth's cartographers name the city on a map.
// A stand-in, not a rating: it says "on the map", never "worth it".

const { rank } = renownJson as { rank: number[] };

export const mapRank = (i: number): number => rank[i] ?? 10;

/** 0 to 1 for the tour candidate at this index. Squared, because the ranks bunch up: 171 of the 392 cities share rank 7. */
export function renownOf(i: number): number {
  return Math.min(1, Math.max(0, (9 - mapRank(i)) / 7)) ** 2;
}
