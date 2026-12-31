/** Turns Wikidata's rows about World Heritage sites into sites, and sites into a count for a city. No network, no files. */
import { haversineKm } from '../src/lib/engine/distance';

/**
 * One row per combination of item, number, point, country and criterion, so an
 * item often has dozens. Two things to know about the data:
 *  - A World Heritage ID with an end date was only replaced by a newer one
 *    ("292" by "292bis"). A site struck off the list has an ended *designation* (P1435).
 *  - The country item Netherlands (Q55) has no ISO code of its own.
 */
export const QUERY = `SELECT ?item ?id ?name ?point ?partPoint ?country ?iso ?criterion ?struckOff WHERE {
  ?item p:P757 ?statement . ?statement ps:P757 ?id ; a wikibase:BestRank .
  OPTIONAL { ?item wdt:P625 ?point }
  OPTIONAL { FILTER(!BOUND(?point)) ?item wdt:P527 ?part . ?part wdt:P625 ?partPoint }
  BIND(COALESCE(?point, ?partPoint) AS ?any)
  FILTER(geof:longitude(?any) > -32 && geof:longitude(?any) < 45 && geof:latitude(?any) > 33 && geof:latitude(?any) < 72)
  OPTIONAL { ?item wdt:P17 ?country . OPTIONAL { ?country wdt:P297 ?iso } }
  OPTIONAL { ?item wdt:P2614 ?criterion }
  OPTIONAL { ?item p:P1435 ?listing . ?listing ps:P1435 wd:Q9259 ; pq:P582 ?struckOff }
  OPTIONAL { ?item rdfs:label ?name FILTER(LANG(?name) = "en") }
}`;

export type Row = Partial<Record<'item' | 'id' | 'name' | 'point' | 'partPoint' | 'country' | 'iso' | 'criterion' | 'struckOff', string>>;
export interface Site {
  /** UNESCO's number for the whole site, without "bis" or a part number. */
  id: number;
  names: string[];
  /** ISO codes. More than one: the site crosses a border. */
  countries: string[];
  /** [latitude, longitude]. More than one when Wikidata gives several for the whole site. */
  points: [number, number][];
}

/** Criteria (i) to (vi). The rest, (vii) to (x), are natural. The numbers of the items are not in order. */
const CULTURAL = new Set(['Q23038972', 'Q23038976', 'Q23038977', 'Q23038978', 'Q23038979', 'Q23038980']);
const FORMER = new Set(['DD', 'SU', 'YU', 'CS']);
const NETHERLANDS = 'Q55';
/** Parts this close together are one place, so they can stand in for a site with no point of its own. */
const ONE_PLACE_KM = 25;
const SITE_KM = 12;
const NAMED_KM = 60;

const last = (iri = ''): string => iri.slice(iri.lastIndexOf('/') + 1);
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
function pointOf(wkt: string): [number, number] {
  const [lon, lat] = wkt.match(/-?\d[\d.]*(?:E-?\d+)?/g)!.map((x) => Math.round(Number(x) * 1e4) / 1e4);
  return [lat, lon];
}

/** Cultural sites still on the list, one entry each, sorted by number. */
export function toSites(rows: readonly Row[]): Site[] {
  const found = new Map<number, { names: Set<string>; countries: Set<string>; points: Set<string>; parts: Set<string>; cultural: boolean }>();
  for (const r of rows) {
    // "616bis" is the whole of site 616. "616bis-001" is a part of it: a share in a spread-out site does not make a town known.
    const whole = /^(\d+)[a-z]*$/i.exec(r.id ?? '');
    if (!whole || r.struckOff) continue;
    const id = Number(whole[1]);
    const s = found.get(id) ?? { names: new Set(), countries: new Set(), points: new Set(), parts: new Set(), cultural: false };
    found.set(id, s);
    if (r.name) s.names.add(r.name);
    const iso = r.iso ?? (last(r.country) === NETHERLANDS ? 'NL' : undefined);
    if (iso && !FORMER.has(iso)) s.countries.add(iso);
    if (r.point) s.points.add(pointOf(r.point).join());
    if (r.partPoint) s.parts.add(pointOf(r.partPoint).join());
    if (CULTURAL.has(last(r.criterion))) s.cultural = true;
  }
  const list = (points: Set<string>) => [...points].sort(compare).map((p) => p.split(',').map(Number) as [number, number]);
  return [...found].filter(([, s]) => s.cultural).map(([id, s]) => {
    const parts = list(s.parts);
    const together = parts.every((a) => parts.every((b) => haversineKm(...a, ...b) < ONE_PLACE_KM));
    return { id, names: [...s.names].sort(compare), countries: [...s.countries].sort(compare), points: s.points.size ? list(s.points) : together ? parts : [] };
  }).filter((s) => s.points.length > 0).sort((a, b) => a.id - b.id);
}

const plain = (s: string) => ` ${s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;

/**
 * The sites that are a city's own: in its country alone and within 12 km. One that
 * names the city counts up to 60 km away, also across a border, because some
 * points are far out. The Vatican is inside Rome.
 */
export function sitesOf(city: { name: string; iso2: string; lat: number; lon: number }, sites: readonly Site[]): Site[] {
  return sites.filter((s) => {
    const countries = new Set(s.countries.map((c) => (c === 'VA' ? 'IT' : c)));
    if (!countries.has(city.iso2)) return false;
    const km = Math.min(...s.points.map(([lat, lon]) => haversineKm(city.lat, city.lon, lat, lon)));
    return (km < SITE_KM && countries.size === 1) || (km < NAMED_KM && s.names.some((n) => plain(n).includes(plain(city.name))));
  });
}
