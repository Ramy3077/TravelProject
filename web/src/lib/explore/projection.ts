// Equal Earth projection (Šavrič, Patterson & Jenny, 2018), scaled so the world
// is 1000 units wide. Used by both the baked coastline (scripts/build-worldmap.ts)
// and the city dots, so the two can never drift apart.

const A1 = 1.340264;
const A2 = -0.081106;
const A3 = 0.000893;
const A4 = 0.003796;
const M = Math.sqrt(3) / 2;
const RAD = Math.PI / 180;

/** Central meridian. 11°E puts the map edge in the Bering Strait, so Russia stays in one piece. */
export const CENTRE_LON = 11;
const NORTH = 83.7;
const SOUTH = -56.5; // below Cape Horn: no city in the dataset is further south

/** Raw projection in radians, y up. */
export function equalEarthRaw(lambda: number, phi: number): [number, number] {
  const l = Math.asin(M * Math.sin(phi));
  const l2 = l * l;
  const l6 = l2 * l2 * l2;
  return [
    (lambda * Math.cos(l)) / (M * (A1 + 3 * A2 * l2 + l6 * (7 * A3 + 9 * A4 * l2))),
    l * (A1 + A2 * l2 + l6 * (A3 + A4 * l2)),
  ];
}

export const WORLD_WIDTH = 1000;
export const SCALE = WORLD_WIDTH / 2 / equalEarthRaw(Math.PI, 0)[0];
/** World y of the equator. */
export const EQUATOR_Y = SCALE * equalEarthRaw(0, NORTH * RAD)[1];
export const WORLD_HEIGHT = EQUATOR_Y - SCALE * equalEarthRaw(0, SOUTH * RAD)[1];

export function project(lon: number, lat: number): [number, number] {
  let l = lon - CENTRE_LON;
  if (l > 180) l -= 360;
  else if (l < -180) l += 360;
  const [x, y] = equalEarthRaw(l * RAD, lat * RAD);
  return [WORLD_WIDTH / 2 + SCALE * x, EQUATOR_Y - SCALE * y];
}
