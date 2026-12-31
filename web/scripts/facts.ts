/** Rules shared by build-facts.ts and its test. */

export const NEAR_KM = 50;
/** Degrees of latitude in NEAR_KM. A city nearer the edge than that could have sites we never fetched. */
const EDGE = NEAR_KM / 111;
/** The box heritage.ts asks Wikidata for. */
const BOX = { west: -32, east: 45, south: 33, north: 72 };

export function inSnapshot(lat: number, lon: number): boolean {
  const wide = EDGE / Math.cos((lat * Math.PI) / 180);
  return lon > BOX.west + wide && lon < BOX.east - wide && lat > BOX.south + EDGE && lat < BOX.north - EDGE;
}

/** A half-degree grid of land cells: "lat,lon" of the cell's centre to twelve highs, then twelve counts of wet days. */
export type Grid = Map<string, number[]>;

export function readGrid(csv: string): Grid {
  const [head, ...rows] = csv.trim().split('\n');
  if (head.split(',').length !== 26 || !head.startsWith('lat,lon,tmx1,')) throw new Error(`Unexpected columns: ${head}`);
  return new Map(rows.map((row) => {
    const n = row.split(',').map(Number);
    if (n.length !== 26 || n.some(Number.isNaN)) throw new Error(`Bad row: ${row}`);
    return [`${n[0]},${n[1]}`, n.slice(2)];
  }));
}

/** The square a city is in, or for a port whose square is mostly sea, the nearest of the eight around it. */
export function climateAt(grid: Grid, lat: number, lon: number, doubted: ReadonlySet<string> = new Set()): { high: number[]; wet: number[]; spread: number; sea: boolean; own: boolean } | null {
  const centre = (x: number) => Math.floor(x * 2) / 2 + 0.25;
  const squash = Math.cos((lat * Math.PI) / 180);
  const around = [-0.5, 0, 0.5].flatMap((dy) => [-0.5, 0, 0.5].map((dx) => [centre(lat) + dy, centre(lon) + dx] as const))
    .sort((a, b) => Math.hypot(a[0] - lat, (a[1] - lon) * squash) - Math.hypot(b[0] - lat, (b[1] - lon) * squash));
  const own = grid.get(`${centre(lat)},${centre(lon)}`);
  const cells = around.map(([y, x]) => grid.get(`${y},${x > 180 ? x - 360 : x < -180 ? x + 360 : x}`));
  if (around.some(([y, x], k) => k === 0 && doubted.has(`${y},${x}`))) return null;
  const found = own ?? cells.find(Boolean);
  if (!found) return null;
  const yearly = cells.filter((c, k): c is number[] => c !== undefined && !doubted.has(`${around[k][0]},${around[k][1]}`)).map((c) => c.slice(0, 12).reduce((a, b) => a + b) / 12);
  return { high: found.slice(0, 12), wet: found.slice(12), spread: Math.max(...yearly) - Math.min(...yearly), sea: cells.includes(undefined), own: own !== undefined };
}

/**
 * Squares whose seasons do not fit their neighbours': some month is over 6 degrees out once a steady
 * difference, as between hill and valley, is taken off. In the 1991 to 2020 grid that is two squares by
 * the Dead Sea, with January at 25 and July at 28 among neighbours that run from 14 to 34.
 */
export function doubtedSquares(grid: Grid): Set<string> {
  const middle = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)];
  const out = new Set<string>();
  for (const [key, own] of grid) {
    const [lat, lon] = key.split(',').map(Number);
    const near = [-0.5, 0, 0.5].flatMap((a) => [-0.5, 0, 0.5].map((b) => (a || b ? grid.get(`${lat + a},${lon + b}`) : undefined))).filter((c) => c !== undefined);
    if (near.length < 3) continue;
    const off = own.slice(0, 12).map((v, m) => v - middle(near.map((c) => c[m])));
    const steady = middle([...off]);
    if (off.some((d) => Math.abs(d - steady) > 6)) out.add(key);
  }
  return out;
}

/** GOV.UK's name for a country where it differs from ours. Written out, not matched by likeness: a wrong match here would hide a warning. */
const ADVICE_NAMES: Record<string, string> = {
  'Bahamas, The': 'The Bahamas',
  Burma: 'Myanmar (Burma)',
  'Congo (Brazzaville)': 'Congo',
  'Congo (Kinshasa)': 'Democratic Republic of the Congo',
  'Cook Islands': 'Cook Islands, Tokelau and Niue',
  'Côte d’Ivoire': "Côte d'Ivoire",
  'Gambia, The': 'The Gambia',
  'Gaza Strip': 'Palestine',
  'West Bank': 'Palestine',
  'Korea, North': 'North Korea',
  'Korea, South': 'South Korea',
  Macau: 'Macao',
  Nauru: 'Naoero',
  Reunion: 'Réunion',
  'Saint Kitts and Nevis': 'St Kitts and Nevis',
  'Saint Lucia': 'St Lucia',
  'Saint Vincent and the Grenadines': 'St Vincent and the Grenadines',
  'Sao Tome and Principe': 'São Tomé and Principe',
  'United States': 'USA',
};
export const adviceName = (country: string): string => ADVICE_NAMES[country] ?? country;
