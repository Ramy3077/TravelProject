// Weather by city. It is a separate database under the ODbL, so it is a separate download with its
// own notice (public/climate) and only meets the app's other data here, in the browser.

export interface ClimateFile {
  notice: string;
  licence: string;
  credit: string;
  source: string;
  period: string;
  fetched: string;
  changes: string;
  columns: string;
  /** By city id: 12 highs, 12 counts of wet days, spread between neighbouring squares, 1 if by the sea, 1 if its own square. */
  cities: Record<string, number[]>;
}

/** Thirty-year averages for the half-degree square a city is in, January first. */
export interface Weather {
  /** Average daily high, Celsius. */
  high: number[];
  /** Days with at least 0.1 mm of rain or snow. */
  wet: number[];
  /** Degrees between the warmest and coolest of the square and those around it: large means hills. */
  spread: number;
  /** Whether a square next to it is sea. */
  sea: boolean;
  /** False when the city's own square counts as sea and the figures are from the one next to it. */
  own: boolean;
}

export interface Climate {
  credit: string;
  period: string;
  /** In the order of the cities. Null where the grid has no land near the city, or figures we do not trust. */
  at: (Weather | null)[];
}

export const CLIMATE_URL = '/climate/climate-by-city.json';
/** Beyond this many degrees across neighbouring squares, one figure for the city is a loose one. */
export const HILLY = 5;

export function joinClimate(file: ClimateFile, cities: readonly { id: string }[]): Climate {
  return {
    credit: file.credit,
    period: file.period,
    at: cities.map(({ id }) => {
      const v = Object.hasOwn(file.cities, id) ? file.cities[id] : undefined;
      return v ? { high: v.slice(0, 12), wet: v.slice(12, 24), spread: v[24], sea: v[25] === 1, own: v[26] === 1 } : null;
    }),
  };
}

/** Null when it cannot be had: the page then says nothing about weather, and everything else still works. */
export async function fetchClimate(signal: AbortSignal): Promise<ClimateFile | null> {
  try {
    const res = await fetch(CLIMATE_URL, { signal });
    return res.ok ? ((await res.json()) as ClimateFile) : null;
  } catch {
    return null;
  }
}

const wetDays = (n: number): string => (n === 0 ? 'hardly any wet days' : `${n} wet ${n === 1 ? 'day' : 'days'}`);

/** The same in a few words for a list, with the loose figures marked as the loose prices are. */
export const rowWeather = (w: Weather | null, high: number, wet: number): string =>
  (w ? `${w.spread >= HILLY ? '~' : ''}${high}°C${w.spread >= HILLY ? ' hilly' : ''}, ${wetDays(wet)}` : 'weather not known');

/** What a month is like there, and how far to trust it. */
export function weatherText(w: Weather | null, month: string, k: number, city: string, period: string): string[] {
  if (!w) return [`We have no climate figures for ${city} that we can use: the grid has none there, or they do not fit the places around it.`];
  return [
    `${month} days in ${city} usually reach about ${w.high[k]}°C, with ${wetDays(w.wet[k])} in the month. These are ${period} averages, not a forecast, and recent years have often been warmer.`,
    `They describe a square about 50 km across, not the city itself.${
      w.own ? '' : ` The grid counts ${city}’s own square as sea, so these come from the one next to it.`}${
      w.spread >= HILLY ? ` Its neighbours differ by ${w.spread}°C, a sign of hills or mountains: a town high up can be much colder, one in a valley much warmer.` : ''}${
      w.sea ? ' It is by the sea, where the shore is often cooler and windier than a few miles inland.' : ''}`,
  ];
}
