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
