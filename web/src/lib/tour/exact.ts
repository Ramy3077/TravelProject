import { MIN_APART_KM } from './objective';
import { haversineKm } from '@/lib/engine/distance';
import type { Problem } from './problem';
import { costOf, leastNights, scoreOf, type Route } from './optimise';

/**
 * The exact answer, by trying every ordered choice of cities and every split of
 * nights. Shares no search code with the optimiser: only the cost and score of a
 * finished trip. Usable up to about 9 cities. For tests and the benchmark.
 */
export function bruteForce(p: Problem, allowed: readonly number[], pins: readonly number[] = []): Route | null {
  const N = p.nights;
  const n = p.cities.length;
  const least = leastNights(p, pins.length);
  let best: Route | null = null;

  const split = (stops: number[], nights: number[], left: number): void => {
    if (nights.length === stops.length - 1) {
      const all = [...nights, left];
      const cost = costOf(p, stops, all);
      if (cost > p.settings.budget) return;
      const score = scoreOf(p, stops, all);
      if (!best || score > best.score + 1e-12) best = { stops: [...stops], nights: all, score, cost };
      return;
    }
    const after = (stops.length - nights.length - 1) * least;
    for (let k = least; k <= left - after; k++) split(stops, [...nights, k], left - k);
  };
  const visit = (stops: number[]): void => {
    if (stops.length > 0 && pins.every((c) => stops.includes(c))) split(stops, [], N);
    if ((stops.length + 1) * least > N) return;
    for (const c of allowed) {
      if (stops.includes(c)) continue;
      if (stops.length > 0 && p.hopCost[stops[stops.length - 1] * n + c] === Infinity) continue;
      const near = stops.some(
        (o) =>
          haversineKm(p.cities[o].lat, p.cities[o].lon, p.cities[c].lat, p.cities[c].lon) < MIN_APART_KM &&
          !(pins.includes(o) && pins.includes(c)),
      );
      if (!near) visit([...stops, c]);
    }
  };
  visit([]);
  return best;
}
