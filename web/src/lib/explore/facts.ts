import type { Climate } from './climate';

/** What the map knows about each city besides its costs. Baked by scripts/build-facts.ts, in the order of the cities. */
export interface BakedFacts {
  heritage: { source: string; licence: string; date: string; nearKm: number };
  /** Names of the World Heritage sites that `near` points to. */
  sites: (string | null)[];
  /** 1 when the source says a city's own prices need more contributors. */
  thin: number[];
  /** 1 when Grand Tour can plan a stop there. */
  tour: number[];
  /** Sites near each city, nearest first. Null where we have no list, which is not the same as none. */
  near: (number[] | null)[];
}

export interface CityFacts extends BakedFacts {
  /** A separate download under its own licence. Null when it could not be had: the page then says nothing about weather. */
  climate: Climate | null;
}
