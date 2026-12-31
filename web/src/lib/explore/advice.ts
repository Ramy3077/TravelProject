import { isNextDoor } from '@/lib/engine/substitutes';
import type { CityRecord } from '@/lib/engine/types';
import type { BakedFacts } from './facts';

// What the page may suggest, as against merely show. Every city stays on the map. Only those with no
// warning on them, and with an airport near enough, are ever put forward as an idea.

/** 'parts' covers warnings for some regions. The table does not say which, so neither do we. */
export type AdviceLevel = 'none' | 'parts' | 'whole' | 'unchecked';
/** What a list may hold: anything, only places we may suggest, or those and countries with a warning for some regions. */
export type AdviceFilter = 'any' | 'clear' | 'parts';

export interface Advice {
  level: AdviceLevel;
  /** For a list. Empty when there is no warning. */
  short: string;
  /** In full, for the city view. */
  text: string;
  /** The country's own page, or the index where there is none. */
  url: string;
  /** When GOV.UK last changed that page. */
  updated: string | null;
}

type Place = Pick<CityRecord, 'iso2' | 'country' | 'lat'>;

/**
 * Where the advice for a city is filed. The city list puts Western Sahara (south of 27°40'N) under
 * Morocco, but GOV.UK has a page for each, and only one of them carries a warning.
 */
export const advicePlace = (c: Place): { key: string; country: string } =>
  c.iso2 === 'MA' && c.lat < 27.6667 ? { key: 'EH', country: 'Western Sahara' } : { key: c.iso2, country: c.country };

/** The rules as the engine and Grand Tour ask them. The UK does not advise on itself, which there is no reason to leave Leeds out of a trip from London. */
export const adviceRules = (facts: BakedFacts, indexOf: (id: string) => number | undefined, oldOk = false) => ({
  adviceClear: (city: Place): boolean => {
    if (!oldOk && staleDays(facts.advice.fetched, new Date().toISOString().slice(0, 10)) !== null) return false;
    const { key } = advicePlace(city);
    return key === 'GB' || (Object.hasOwn(facts.advice.by, key) && facts.advice.by[key][0].length === 0);
  },
  airportNear: (id: string): boolean => {
    const i = indexOf(id);
    return i !== undefined && airportNear(facts, i);
  },
  bedCheck: (id: string): number | undefined => (Object.hasOwn(facts.beds.dearer, id) ? facts.beds.dearer[id] : undefined),
});

const INDEX = 'https://www.gov.uk/foreign-travel-advice';
const KNOWN: Record<string, readonly [part: 0 | 1, all: 0 | 1]> = {
  avoid_all_travel_to_whole_country: [0, 1],
  avoid_all_but_essential_travel_to_whole_country: [0, 0],
  avoid_all_travel_to_parts: [1, 1],
  avoid_all_but_essential_travel_to_parts: [1, 0],
};

export function adviceFor(table: BakedFacts['advice'], city: Place & Pick<CityRecord, 'name'>): Advice {
  const { key, country } = advicePlace(city);
  const row = Object.hasOwn(table.by, key) ? table.by[key] : undefined;
  const unchecked = (text: string): Advice => ({ level: 'unchecked', short: 'travel advice not checked', text, url: row ? `${INDEX}/${row[2]}` : INDEX, updated: row?.[1] ?? null });
  if (city.iso2 === 'GB') return unchecked('The UK government gives no travel advice for the UK itself, so it is not checked.');
  if (!row) return unchecked(`We hold no UK travel advice for ${country}, so it is not checked.`);
  const [warnings, updated, slug] = row;
  // A warning in words we do not know is still a warning.
  if (warnings.some((w) => !Object.hasOwn(KNOWN, w))) return unchecked(`The UK government has a warning for ${country} that we could not read.`);
  const url = `${INDEX}/${slug}`;
  if (warnings.length === 0) return { level: 'none', short: '', text: `The UK government has no warning against travel to ${country}.`, url, updated };
  const kinds = warnings.map((w) => KNOWN[w]);
  const whole = kinds.filter(([part]) => !part);
  const all = (whole.length ? whole : kinds).some(([, every]) => every);
  const what = all ? 'all travel' : 'all but essential travel';
  return whole.length
    ? { level: 'whole', short: `UK advises against ${what}`, text: `The UK government advises against ${what} to ${country}.`, url, updated }
    : {
      level: 'parts', short: 'UK warning: some regions',
      text: `The UK government advises against ${what} to parts of ${country}. We do not know whether ${city.name} is in one of them: check the page.`,
      url, updated,
    };
}

/** An airport this close, in a straight line, is roughly an hour or an hour and a half away by road. */
export const AIR_KM = 60;
export const airportNear = (facts: BakedFacts, i: number): boolean => facts.air[i][1] <= AIR_KM;

/**
 * Which cities may be suggested: no warning (or, if asked, one for some regions), an airport near, beds we have
 * no reason to think far dearer, and not next door to home. With advice too old to lean on, none at all,
 * unless the reader has said to use it anyway.
 */
export function suggestable(facts: BakedFacts, cities: readonly CityRecord[], allow: Exclude<AdviceFilter, 'any'>, on: { home?: CityRecord; today: string; oldOk?: boolean }): Uint8Array {
  if (!on.oldOk && staleDays(facts.advice.fetched, on.today) !== null) return new Uint8Array(cities.length);
  const level = new Map<string, AdviceLevel>();
  return Uint8Array.from(cities, (c, i) => {
    const { key } = advicePlace(c);
    if (!level.has(key)) level.set(key, adviceFor(facts.advice, c).level);
    const l = level.get(key)!;
    return (l === 'none' || (l === 'parts' && allow === 'parts')) && airportNear(facts, i) && !Object.hasOwn(facts.beds.dearer, c.id) && !(on.home && isNextDoor(on.home, c)) ? 1 : 0;
  });
}

/** Why a city is never put forward, when that is our own bed check. */
export const bedText = (city: string, dearer: number, read: string): string =>
  `Expect to pay much more for a bed. When we looked on ${dateText(read)}, rooms in ${city} cost about ${dearer >= 10 ? Math.round(dearer) : dearer} times our figure, so we do not suggest it and never say it fits.`;

/** What to know about a destination besides its price. */
export interface PlaceCheck {
  advice: Advice;
  fetched: string;
  air: string;
  bed: string | null;
}
export function placeCheck(facts: BakedFacts, i: number, city: CityRecord, origin: string): PlaceCheck {
  const dearer = Object.hasOwn(facts.beds.dearer, city.id) ? facts.beds.dearer[city.id] : null;
  return {
    advice: adviceFor(facts.advice, city), fetched: facts.advice.fetched,
    air: airText(facts, i, city.name, origin), bed: dearer === null ? null : bedText(city.name, dearer, facts.beds.read),
  };
}

/** Days since the table was fetched, when that is too long ago to lean on. */
export const STALE_DAYS = 30;
export function staleDays(fetched: string, today: string): number | null {
  const days = Math.round((Date.parse(today) - Date.parse(fetched)) / 86_400_000);
  return days > STALE_DAYS ? days : null;
}

export const dateText = (iso: string): string =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** A search on Google Flights, opened only if the reader follows the link. We hold no routes, so somebody else has to say. */
export const flightSearch = (originCity: string, airport: string, start: string, end: string): string =>
  `https://www.google.com/travel/flights?${new URLSearchParams({ q: `Flights from ${originCity} to ${airport} on ${start} through ${end}` })}`;

/** How you would get there, as far as we know. */
export function airText(facts: BakedFacts, i: number, city: string, origin: string): string {
  const [a, km] = facts.air[i];
  const [code, name] = facts.airports.names[a];
  const where = `${name} (${code}), ${km < 1 ? 'in the city' : `${km} km away in a straight line`}`;
  return km <= AIR_KM
    ? `Nearest airport with scheduled flights: ${where}. We do not know whether it has a direct flight from ${origin}, so you may have to change or land elsewhere.`
    : `${city} has no airport with scheduled flights within ${AIR_KM} km. The nearest is ${where}. The fare is worked out from distance alone, and the journey on from there is not in it.`;
}
