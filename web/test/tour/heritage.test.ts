import { describe, expect, it } from 'vitest';
import heritageJson from '../../scripts/heritage-sites.json';
import { QUERY, sitesOf, toSites, type Row, type Site } from '../../scripts/heritage';
import { repository } from '@/lib/data/repository';
import renownJson from '@/lib/data/generated/renown.json';
import { TOUR_GEO } from '@/lib/tour/problem';

const WD = 'http://www.wikidata.org/entity/';
const CULTURAL = `${WD}Q23038972`;
const NATURAL = `${WD}Q23038981`;
const at = (lat: number, lon: number) => `Point(${lon} ${lat})`;
const row = (r: Row): Row => ({ name: 'A site', point: at(50, 10), iso: 'DE', criterion: CULTURAL, ...r });
const sites = heritageJson.sites as Site[];

describe('rows to sites', () => {
  it('counts a site once, whatever its rows, items and extensions', () => {
    const got = toSites([row({ id: '7' }), row({ id: '7', criterion: NATURAL }), row({ id: '7bis', item: 'other' }), row({ id: '7bis', point: at(51, 10) })]);
    expect(got).toEqual([{ id: 7, names: ['A site'], countries: ['DE'], points: [[50, 10], [51, 10]] }]);
  });
  it('leaves out parts of a site, natural sites and sites struck off the list', () => {
    expect(toSites([row({ id: '7-001' }), row({ id: '7bis-002a' }), row({ id: '8', criterion: NATURAL }), row({ id: '9', struckOff: '2009-01-01T00:00:00Z' })])).toEqual([]);
  });
  it('lets parts stand in for a missing point only when they are all in one place', () => {
    const part = (id: string, lat: number) => row({ id, point: undefined, partPoint: at(lat, 10) });
    expect(toSites([part('7', 50), part('7', 50.01), part('8', 50), part('8', 52)]).map((s) => [s.id, s.points.length])).toEqual([[7, 2]]);
  });
  it('knows the Netherlands, which has no code of its own, and ignores countries that are gone', () => {
    expect(toSites([row({ id: '7', iso: undefined, country: `${WD}Q55` })])[0].countries).toEqual(['NL']);
    expect(toSites([row({ id: '7' }), row({ id: '7', iso: 'DD' })])[0].countries).toEqual(['DE']);
  });
});

describe('sites of a city', () => {
  const city = { name: 'Praha', iso2: 'CZ', lat: 50, lon: 14 };
  const site = (s: Partial<Site>): Site => ({ id: 1, names: ['Old town'], countries: ['CZ'], points: [[50, 14]], ...s });
  const has = (s: Partial<Site>) => sitesOf(city, [site(s)]).length === 1;
  it('takes near ones in its own country only, and far ones that name it', () => {
    expect(has({})).toBe(true);
    expect(has({ points: [[50.2, 14]] })).toBe(false);
    expect(has({ points: [[50.2, 14]], names: ['Centre of Práha'] })).toBe(true);
    expect(has({ points: [[51, 14]], names: ['Centre of Praha'] })).toBe(false);
    expect(has({ countries: ['DE'] })).toBe(false);
    expect(has({ countries: ['CZ', 'DE'] })).toBe(false);
  });
});

describe('the committed snapshot', () => {
  const count = (name: string, iso2: string) => sitesOf(repository.searchCities(name, 10).find((c) => c.name === name && c.iso2 === iso2)!, sites).length;
  it('is sorted, has one entry a site, and says where it came from', () => {
    expect(sites.map((s) => s.id)).toEqual([...new Set(sites.map((s) => s.id))].sort((a, b) => a - b));
    expect(heritageJson.licence).toBe('CC0 1.0');
    expect(heritageJson.date).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(heritageJson.query.join('\n')).toBe(QUERY);
  });
  it('gives each city its own sites and nobody else’s', () => {
    // Points far out, a missing country code, no point at all, and the Vatican.
    for (const [name, iso2] of [['Prague', 'CZ'], ['Palermo', 'IT'], ['Amsterdam', 'NL'], ['Mostar', 'BA']]) expect(count(name, iso2), name).toBeGreaterThan(0);
    expect(count('Rome', 'IT')).toBe(3);
    // Across a border from Gibraltar and Kronborg; struck off in 2009 and 2021.
    for (const [name, iso2] of [['Algeciras', 'ES'], ['Helsingborg', 'SE'], ['Dresden', 'DE'], ['Liverpool', 'GB']]) expect(count(name, iso2), name).toBe(0);
  });
  it('is what renown.json was built from', () => {
    expect(renownJson.heritage).toEqual(TOUR_GEO.id.map((id) => sitesOf(repository.getCity(id)!, sites).length));
    expect(renownJson.source).toContain(heritageJson.date);
  });
});
