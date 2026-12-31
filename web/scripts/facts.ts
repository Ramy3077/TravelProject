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
export function climateAt(grid: Grid, lat: number, lon: number): { high: number[]; wet: number[] } | null {
  const centre = (x: number) => Math.floor(x * 2) / 2 + 0.25;
  const squash = Math.cos((lat * Math.PI) / 180);
  const around = [-0.5, 0, 0.5].flatMap((dy) => [-0.5, 0, 0.5].map((dx) => [centre(lat) + dy, centre(lon) + dx] as const))
    .sort((a, b) => Math.hypot(a[0] - lat, (a[1] - lon) * squash) - Math.hypot(b[0] - lat, (b[1] - lon) * squash));
  const own = grid.get(`${centre(lat)},${centre(lon)}`);
  const found = own ?? around.map(([y, x]) => grid.get(`${y},${x > 180 ? x - 360 : x < -180 ? x + 360 : x}`)).find(Boolean);
  return found ? { high: found.slice(0, 12), wet: found.slice(12) } : null;
}
