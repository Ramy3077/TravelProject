import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import factsJson from '@/lib/data/generated/facts.json';
import { allCities, repository } from '@/lib/data/repository';
import { assessAffordability } from '@/lib/engine/afford';
import { addDays } from '@/lib/engine/date';
import { haversineKm } from '@/lib/engine/distance';
import { AIR_KM, adviceFor, advicePlace, adviceRules, airText, airportNear, flightSearch, placeCheck, staleDays, suggestable } from '@/lib/explore/advice';
import { estimateAll, verdictCodes } from '@/lib/explore/compute';
import type { BakedFacts, CityFacts } from '@/lib/explore/facts';
import { failures, metricValues, overlooked, passing } from '@/lib/explore/metrics';
import { QUESTIONS } from '@/lib/explore/questions';
import { allowedIn, baseOrder, filterMask, rank } from '@/lib/explore/select';
import { parseExplore } from '@/lib/explore/urlState';
import { toUsd } from '@/lib/currency';
import { adviceName } from '../../scripts/facts';

// Read, not imported: the Docker build type-checks the tests but only holds web/.
const raw = <T>(file: string) => JSON.parse(readFileSync(new URL(`../../../data/raw/${file}`, import.meta.url), 'utf8')) as T;
const advice = raw<{ countries: { name: string; alertStatus: string[] }[] }>('travel-advice.json');
const airfields = raw<{ airports: [string, string, number, number][] }>('airports.json');

const facts = factsJson as unknown as BakedFacts;
const all: CityFacts = { ...facts, climate: null };
const at = (name: string, iso2: string) => allCities.findIndex((c) => c.name === name && c.iso2 === iso2);
// The table is fetched again every few weeks, so nothing here may count on what it says today.
const FETCHED = facts.advice.fetched;
const LAST_DAY = addDays(FETCHED, 30);
const TOO_LATE = addDays(FETCHED, 31);
/** The kinds of warning, as they were on 31 December 2026, for testing what we make of them. */
const of = (slug: string, ...alerts: string[]): [string[], string, string] => [alerts, '2026-12-31', slug];
const sample: BakedFacts = { ...facts, advice: { ...facts.advice, by: {
  SY: of('syria', 'avoid_all_travel_to_whole_country'), AF: of('afghanistan', 'avoid_all_travel_to_whole_country'),
  LY: of('libya', 'avoid_all_but_essential_travel_to_parts', 'avoid_all_travel_to_parts'), EG: of('egypt', 'avoid_all_but_essential_travel_to_parts', 'avoid_all_travel_to_parts'),
  EH: of('western-sahara', 'avoid_all_travel_to_parts'), MA: of('morocco'), PT: of('portugal'), FR: of('france', 'avoid_the_moon'),
} } };
const level = (name: string, iso2: string) => adviceFor(sample.advice, allCities[at(name, iso2)]).level;
// Straight from the source file, so the baked copy cannot vouch for itself.
const row = new Map(advice.countries.map((c) => [c.name, c.alertStatus]));
const warned = (i: number) => (row.get(adviceName(advicePlace(allCities[i]).country)) ?? ['no row']).length > 0;

describe('travel advice', () => {
  it('reads each kind of warning, and does not guess which part', () => {
    expect([level('Damascus', 'SY'), level('Kabul', 'AF'), level('Tripoli', 'LY'), level('Cairo', 'EG'), level('Lisbon', 'PT')])
      .toEqual(['whole', 'whole', 'parts', 'parts', 'none']);
    const egypt = adviceFor(sample.advice, allCities[at('Cairo', 'EG')]);
    expect(egypt.text).toContain('We do not know whether Cairo is in one of them');
    expect(egypt.url).toBe('https://www.gov.uk/foreign-travel-advice/egypt');
  });
  it('files Western Sahara under its own page, not Morocco’s', () => {
    for (const name of ['Laayoune', 'Ad Dakhla']) {
      const i = at(name, 'MA');
      const a = adviceFor(sample.advice, allCities[i]);
      expect([a.level, a.url]).toEqual(['parts', 'https://www.gov.uk/foreign-travel-advice/western-sahara']);
      expect(a.text).toContain('parts of Western Sahara');
      expect(suggestable(sample, allCities, 'clear', { today: FETCHED })[i]).toBe(0);
      expect(adviceRules(sample, () => i).adviceClear(allCities[i])).toBe(false);
      expect(facts.advice.by.EH[2]).toBe('western-sahara');
    }
    expect([level('Guelmim', 'MA'), level('Agadir', 'MA')]).toEqual(['none', 'none']);
  });
  it('treats no row, and a warning in new words, as not checked rather than safe', () => {
    expect(level('San Juan', 'PR')).toBe('unchecked');
    expect(level('London', 'GB')).toBe('unchecked');
    expect(level('Paris', 'FR')).toBe('unchecked');
  });
  it('gives every city the warning of its own country in the source file', () => {
    allCities.forEach((c, i) => expect(adviceFor(facts.advice, c).level !== 'none', c.name).toBe(warned(i)));
  });
  it('says so when the table is over 30 days old', () => {
    expect(staleDays('2026-12-31', '2027-01-30')).toBeNull();
    expect(staleDays('2026-12-31', '2027-01-31')).toBe(31);
  });
});

describe('airports', () => {
  it('finds the nearest in the source file', () => {
    for (const [name, iso2] of [['Bitola', 'MK'], ['Setif', 'DZ'], ['Vlore', 'AL'], ['Suva', 'FJ']]) {
      const i = at(name, iso2);
      const km = Math.min(...airfields.airports.map((a) => haversineKm(allCities[i].lat, allCities[i].lon, a[2], a[3])));
      expect(facts.air[i][1], name).toBe(Math.round(km));
    }
  });
  it('says when there is none near, and never that a direct flight exists', () => {
    expect(airportNear(facts, at('Vlore', 'AL'))).toBe(false);
    expect(airText(facts, at('Vlore', 'AL'), 'Vlore', 'London')).toContain(`no airport with scheduled flights within ${AIR_KM} km`);
    expect(airText(facts, at('Setif', 'DZ'), 'Setif', 'London')).toContain('We do not know whether it has a direct flight from London');
  });
});

describe('looking up flights', () => {
  it('names the city, the airport and the dates, and nothing about the reader', () => {
    const url = new URL(flightSearch('London', 'TNG', '2027-02-12', '2027-02-16'));
    expect(url.origin + url.pathname).toBe('https://www.google.com/travel/flights');
    expect([...url.searchParams]).toEqual([['q', 'Flights from London to TNG on 2027-02-12 through 2027-02-16']]);
  });
});

describe('what the page puts forward', () => {
  const start = parseExplore(new URLSearchParams('budget=3000'), '2026-12-31');
  /** The list as the page builds it. */
  const listFor = (s: typeof start, on: { today: string; oldOk?: boolean } = { today: FETCHED }) => {
    const allow = allowedIn(s.sort, s.filters);
    const input = { originCityId: s.trip.from, startDate: s.trip.start, endDate: s.trip.end, travellers: s.trip.people, tier: s.trip.style };
    const est = estimateAll(input, allCities, repository);
    const values = metricValues(input, est, allCities, all);
    const codes = verdictCodes(est, toUsd(s.trip.budget, s.trip.cur));
    const { warm: _w, wet: _r, ...ranges } = s.ranges; // weather is a separate download
    const ok = passing(failures(filterMask(allCities, est.basis, facts.thin, s.filters), () => true, values, ranges));
    const may = allow === 'any' ? null : suggestable(facts, allCities, allow, { ...on, home: repository.getCity(s.trip.from) });
    return rank(baseOrder(values, overlooked(est, allCities, all), s.sort), codes, may ? ok.map((on, i) => on & may[i]) : ok, s.filters.verdicts, s.sort);
  };

  it.each(QUESTIONS.map((q) => [q.ask, q] as const))('"%s" lists nowhere with a warning, no row or no airport', (_ask, q) => {
    const list = listFor({ ...start, ...q.answer(start, '2026-12-31') });
    expect(list.length).toBeGreaterThan(0);
    expect(list.filter((i) => warned(i) || facts.air[i][1] > AIR_KM).map((i) => allCities[i].name)).toEqual([]);
  });
  it('"Overlooked", which "Surprise me" draws from, is held to the same rule however it is reached', () => {
    const list = listFor({ ...start, sort: 'overlooked' });
    expect(list.length).toBeGreaterThan(50);
    expect(list.some(warned)).toBe(false);
  });
  it('lets in warnings for some regions when asked, but never for a whole country', () => {
    const levels = new Set(listFor({ ...start, sort: 'overlooked', filters: { ...start.filters, safe: 'parts' } }).map((i) => adviceFor(facts.advice, allCities[i]).level));
    expect([...levels].sort()).toEqual(['none', 'parts']);
  });
  it('holds the opening list to it too, but finds any place by name', () => {
    expect(listFor(start).some(warned)).toBe(false);
    const found = listFor({ ...start, filters: { ...start.filters, search: 'Damascus' } });
    expect(found.map((i) => allCities[i].iso2)).toEqual(['SY']);
    expect(listFor({ ...start, sort: 'overlooked', filters: { ...start.filters, safe: 'any' } }).some(warned)).toBe(false);
  });
  it('needs three letters before a search lifts the rule', () => {
    const search = (q: string) => listFor({ ...start, filters: { ...start.filters, search: q } });
    expect(search('a')).toEqual(listFor(start));
    expect(search('ca ')).toEqual(listFor(start));
    expect(search('cai').map((i) => allCities[i].name)).toContain('Cairo');
  });
  it('suggests nothing on advice over 30 days old, unless told to go on', () => {
    expect(listFor(start, { today: LAST_DAY }).length).toBeGreaterThan(100);
    expect(listFor(start, { today: TOO_LATE })).toEqual([]);
    expect(listFor(start, { today: TOO_LATE, oldOk: true })).toEqual(listFor(start));
    const calm = allCities.findIndex((_, i) => !warned(i));
    vi.setSystemTime(`${TOO_LATE}T12:00:00Z`);
    expect(repository.adviceClear!(allCities[calm])).toBe(false);
    vi.setSystemTime(`${FETCHED}T12:00:00Z`);
    expect(repository.adviceClear!(allCities[calm])).toBe(true);
  });
  it('leaves out cities whose beds our own check found far dearer, and says why', () => {
    const far = [['Agadir', 'MA', 3.2], ['Marrakech', 'MA', 2.6], ['Burgas', 'BG', 11.3], ['Setif', 'DZ', 2.5], ['Oujda-Angad', 'MA', 1.8]] as const;
    expect(Object.keys(facts.beds.dearer)).toHaveLength(far.length);
    const listed = new Set(listFor(start));
    for (const [name, iso2, times] of far) {
      const i = at(name, iso2);
      expect(repository.bedCheck!(allCities[i].id), name).toBe(times);
      expect(listed.has(i), name).toBe(false);
      expect(placeCheck(facts, i, allCities[i], 'London').bed).toContain(`rooms in ${name} cost about ${times > 10 ? 11 : times} times our figure`);
    }
  });
  it('never lists next door: nothing within 150 km of New York or Dubai', () => {
    for (const [name, iso2] of [['New York', 'US'], ['Dubai', 'AE']]) {
      const home = allCities[at(name, iso2)];
      const list = listFor({ ...start, trip: { ...start.trip, from: home.id } });
      expect(list.length).toBeGreaterThan(50);
      expect(Math.min(...list.map((i) => haversineKm(home.lat, home.lon, allCities[i].lat, allCities[i].lon)))).toBeGreaterThanOrEqual(150);
    }
  });
  it('never offers one as a cheaper place to go instead', () => {
    let offered = 0;
    for (const [name, iso2] of [['Lisbon', 'PT'], ['Istanbul', 'TR'], ['Bucharest', 'RO'], ['Warsaw', 'PL'], ['Tunis', 'TN'], ['Tbilisi', 'GE'], ['Bangkok', 'TH'], ['Manchester', 'GB']]) {
      const input = { originCityId: start.trip.from, destinationCityId: allCities[at(name, iso2)].id, startDate: '2027-05-10', endDate: addDays('2027-05-10', 7), travellers: 2, tier: 'balanced' } as const;
      const lever = assessAffordability({ budget: 900, input, ctx: repository }).levers.find((l) => l.kind === 'cheaper_destination');
      if (!lever) continue;
      offered++;
      const i = allCities.findIndex((c) => c.id === lever.params?.destinationCityId);
      expect(warned(i) && allCities[i].iso2 !== 'GB', `${name}: ${allCities[i].name}`).toBe(false);
      expect(facts.air[i][1]).toBeLessThanOrEqual(AIR_KM);
    }
    expect(offered).toBeGreaterThan(3);
  });
});
