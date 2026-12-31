/**
 * How close are the modelled ground times to published ones?
 *
 *   npm run bench:ground
 *
 * Fits one speed per area to the calibration routes only (least squares on the
 * log of the time, to the nearest 5 km/h), then reports the error on the
 * held-out routes. Compares time on board; the 45 minutes added are not in it.
 */
import { GROUND, areaOf, hoursOnBoard, type Area } from '../src/lib/tour/ground';
import { JOURNEYS, errorOf, type Journey } from '../test/tour/journeys';

type Speeds = Record<Area, number>;
const BEFORE = { train: 130, coach: 70 };
const at = (kmh: Speeds) => (j: Journey) => ((j.km * GROUND.detour) / 2) * (1 / kmh[areaOf(j.from)] + 1 / kmh[areaOf(j.to)]);
const grid = Array.from({ length: 34 }, (_, i) => 15 + 5 * i);
const tuples = (n: number): number[][] => (n ? tuples(n - 1).flatMap((t) => grid.map((v) => [...t, v])) : [[]]);

/** Coaches share a speed outside the south-east: two calibration routes are too few to split. */
function fit(mode: Journey['mode'], routes: Journey[]): Speeds {
  let best = Infinity;
  let speeds: Speeds = { west: 1, other: 1, southEast: 1 };
  for (const [southEast, other, west = other] of tuples(mode === 'train' ? 3 : 2)) {
    const s = { west, other, southEast };
    const loss = routes.reduce((n, j) => n + Math.log(at(s)(j) / j.hours) ** 2, 0);
    if (loss < best) [best, speeds] = [loss, s];
  }
  return speeds;
}

for (const mode of ['train', 'coach'] as const) {
  const of = (set: Journey['set']) => JOURNEYS.filter((j) => j.mode === mode && j.set === set);
  console.log(`${mode}: fitted`, fit(mode, of('calibration')), 'in use', GROUND[mode].kmh);
}
const old = (j: Journey) => (j.km * GROUND.detour) / BEFORE[j.mode];
const now = (j: Journey) => hoursOnBoard(j.mode, j.km, j.from, j.to);
for (const set of ['calibration', 'held-out'] as const) {
  for (const mode of ['train', 'coach', 'both'] as const) {
    const routes = JOURNEYS.filter((j) => j.set === set && (mode === 'both' || j.mode === mode));
    for (const [name, predict] of [['before', old], ['after', now]] as const) {
      const e = errorOf(routes, predict);
      console.log(`${set}, ${mode}, ${name}: ${e.routes} routes, off by ${e.meanMinutes.toFixed(0)} min or ${e.meanPct.toFixed(0)}% on average, bias ${e.biasPct.toFixed(0)}%, worst ${e.worstPct.toFixed(0)}%`);
    }
  }
}
for (const j of JOURNEYS.filter((x) => x.set === 'held-out')) console.log(`  ${j.mode} ${j.name}: published ${j.hours.toFixed(1)} h, before ${old(j).toFixed(1)}, after ${now(j).toFixed(1)}`);
