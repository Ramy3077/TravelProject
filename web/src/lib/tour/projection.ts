// Lambert azimuthal equal-area, centred on 10°E 52°N: the projection European
// atlases use. Shared by the baked map (scripts/build-tour.ts) and the app, so
// cities and coastline can never drift apart. One map unit is 4 km.

const R = 6371;
const RAD = Math.PI / 180;
export const CENTRE: readonly [number, number] = [10, 52];
export const KM_PER_UNIT = 4;
const WEST = 2450;
const NORTH = 2300;
export const MAP_WIDTH = 1225;
export const MAP_HEIGHT = 1138;
export const MAP_SCALE = R / KM_PER_UNIT;
export const MAP_ORIGIN: readonly [number, number] = [WEST / KM_PER_UNIT, NORTH / KM_PER_UNIT];

const SIN0 = Math.sin(CENTRE[1] * RAD);
const COS0 = Math.cos(CENTRE[1] * RAD);

export function toMap(lat: number, lon: number): [number, number] {
  const phi = lat * RAD;
  const l = (lon - CENTRE[0]) * RAD;
  const cosc = SIN0 * Math.sin(phi) + COS0 * Math.cos(phi) * Math.cos(l);
  const k = Math.sqrt(2 / Math.max(1e-9, 1 + cosc));
  const x = k * Math.cos(phi) * Math.sin(l);
  const y = k * (COS0 * Math.sin(phi) - SIN0 * Math.cos(phi) * Math.cos(l));
  return [MAP_ORIGIN[0] + MAP_SCALE * x, MAP_ORIGIN[1] - MAP_SCALE * y];
}

export function fromMap(x: number, y: number): [number, number] {
  const X = (x - MAP_ORIGIN[0]) / MAP_SCALE;
  const Y = (MAP_ORIGIN[1] - y) / MAP_SCALE;
  const rho = Math.hypot(X, Y);
  if (rho < 1e-12) return [CENTRE[1], CENTRE[0]];
  const c = 2 * Math.asin(rho / 2);
  const lat = Math.asin(Math.cos(c) * SIN0 + (Y * Math.sin(c) * COS0) / rho);
  const lon = Math.atan2(X * Math.sin(c), rho * COS0 * Math.cos(c) - Y * SIN0 * Math.sin(c));
  return [lat / RAD, CENTRE[0] + lon / RAD];
}
