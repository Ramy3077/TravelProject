/** Thirty-year averages by month, January first, for the half-degree square each city is in. */
export interface Climate {
  source: string;
  licence: string;
  period: string;
  /** Average daily high in Celsius. Null where the grid has no land near the city. */
  high: (number[] | null)[];
  /** Days with at least 0.1 mm of rain or snow. */
  wet: (number[] | null)[];
}

/** What the map knows about each city besides its costs. Baked by scripts/build-facts.ts, in the order of the cities. */
export interface CityFacts {
  heritage: { source: string; licence: string; date: string; nearKm: number };
  /** Null until openly licensed climate data is committed: the page then says nothing about weather. */
  climate: Climate | null;
  /** Names of the World Heritage sites that `near` points to. */
  sites: (string | null)[];
  /** 1 when the source says a city's own prices need more contributors. */
  thin: number[];
  /** 1 when Grand Tour can plan a stop there. */
  tour: number[];
  /** Sites near each city, nearest first. Null where we have no list, which is not the same as none. */
  near: (number[] | null)[];
}
