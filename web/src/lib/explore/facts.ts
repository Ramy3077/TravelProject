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
  /** UK government travel advice: warnings, date of the page and its address, by country code. A country with no row was not checked. */
  advice: { source: string; licence: string; fetched: string; by: Record<string, [warnings: string[], updated: string, slug: string]> };
  /** Code and name of the airports `air` points to. */
  airports: { source: string; licence: string; date: string; names: string[][] };
  /** Where real rooms were far dearer than our model in our own check: how many times dearer, by city id. */
  beds: { read: string; dearer: Record<string, number> };
  /** The nearest airport with scheduled flights, and how many km off in a straight line. */
  air: [airport: number, km: number][];
}

export interface CityFacts extends BakedFacts {
  /** A separate download under its own licence. Null when it could not be had: the page then says nothing about weather. */
  climate: Climate | null;
}
