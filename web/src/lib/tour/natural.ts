import { haversineKm } from '@/lib/engine/distance';
import type { Plan, TourSettings } from './types';

// What makes a route feel like one a person would choose, as five checks on the
// finished plan. The planner's score has its own terms (objective.ts): these are the exam, and
// `npm run audit:tour` sits it. See docs/grand-tour.md.

export const NATURAL = {
  /** Door to door on the ground. Longer than this eats the day. */
  longestHop: 6.5,
  /** Nobody flies a distance a train covers before lunch. */
  shortestFlightKm: 400,
  /** Hours moving between stops per night away. */
  hoursPerNight: { quick: 3, steady: 2, slow: 2 },
  /** Straight-line length against the shortest order of the same stops. */
  backtrack: 1.1,
  /** One region: no two stops further apart than this. */
  regionKm: 900,
  /** Or a clear line: length over the farthest pair. */
  lineRatio: 1.6,
  /** Map rank 6 or better: the best-known 120 of the 392 candidates. */
  known: 0.18,
  /** Share of nights in known places. Lower when smaller cities were asked for. */
  knownShare: { usual: 0.6, small: 0.5 },
  /** Map rank 8 or worse: a quarter of the candidates. */
  obscure: 0.05,
  /** A tour moves on: no stay longer than this, unless the whole trip is that short. */
  longestStay: { quick: 4, steady: 5, slow: 8 },
} as const;

export interface Naturalness {
  hops: boolean;
  backtracking: boolean;
  shape: boolean;
  known: boolean;
  /** It is a tour, not one long stay. */
  moves: boolean;
  /** The figures behind the five answers. */
  detail: { longestHop: number; hoursPerNight: number; backtrack: number; widestKm: number; lineRatio: number; knownShare: number; obscure: number; longestStay: number };
}

type Place = { lat: number; lon: number };
const km = (a: Place, b: Place): number => haversineKm(a.lat, a.lon, b.lat, b.lon);

/** Shortest way from home through every stop and back: exact, by dynamic programming (up to 13 stops), else 2-opt. */
export function shortestLoop(home: Place, stops: readonly Place[]): number {
  const n = stops.length;
  if (n > 13) {
    let order = [...stops];
    const len = (o: readonly Place[]) => o.reduce((s, p, i) => s + km(i ? o[i - 1] : home, p), 0) + km(o[n - 1], home);
    for (let better = true; better; ) {
      better = false;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const next = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
        if (len(next) < len(order) - 1e-6) [order, better] = [next, true];
      }
    }
    return len(order);
  }
  const best = new Float64Array(n << n).fill(Infinity);
  stops.forEach((s, i) => (best[i + n * (1 << i)] = km(home, s)));
  for (let set = 1; set < 1 << n; set++) {
    for (let i = 0; i < n; i++) {
      const here = best[i + n * set];
      if (here === Infinity) continue;
      for (let j = 0; j < n; j++) if (!(set & (1 << j))) {
        const at = j + n * (set | (1 << j));
        best[at] = Math.min(best[at], here + km(stops[i], stops[j]));
      }
    }
  }
  return Math.min(...stops.map((s, i) => best[i + n * ((1 << n) - 1)] + km(s, home)));
}

export function naturalness(plan: Plan, s: Pick<TourSettings, 'pace' | 'cares'>, renown: (id: string) => number): Naturalness {
  const at = plan.stops.map((x) => x.city);
  const between = plan.legs.slice(1, -1);
  const nights = plan.stops.reduce((n, x) => n + x.nights, 0);
  const along = at.slice(1).reduce((n, c, i) => n + km(at[i], c), 0);
  const widest = Math.max(0, ...at.flatMap((a, i) => at.slice(i + 1).map((b) => km(a, b))));
  const whole = km(plan.origin, at[0]) + along + km(at[at.length - 1], plan.origin);
  const detail = {
    longestHop: Math.max(0, ...between.filter((l) => l.mode !== 'flight').map((l) => l.hours)),
    hoursPerNight: between.reduce((n, l) => n + l.hours, 0) / nights,
    backtrack: whole / shortestLoop(plan.origin, at),
    widestKm: Math.round(widest),
    lineRatio: widest ? along / widest : 1,
    knownShare: plan.stops.reduce((n, x) => n + (renown(x.city.id) >= NATURAL.known ? x.nights : 0), 0) / nights,
    obscure: at.filter((c) => renown(c.id) < NATURAL.obscure).length,
    longestStay: Math.max(...plan.stops.map((x) => x.nights)),
  };
  const small = s.cares.includes('small') && !s.cares.includes('big');
  return {
    hops:
      detail.longestHop <= NATURAL.longestHop &&
      detail.hoursPerNight <= NATURAL.hoursPerNight[s.pace] &&
      between.every((l) => l.mode !== 'flight' || l.km >= NATURAL.shortestFlightKm),
    backtracking: detail.backtrack <= NATURAL.backtrack,
    shape: detail.widestKm <= NATURAL.regionKm || detail.lineRatio <= NATURAL.lineRatio,
    known: detail.knownShare >= (small ? NATURAL.knownShare.small : NATURAL.knownShare.usual) && detail.obscure <= (small ? 2 : 1),
    moves: detail.longestStay <= NATURAL.longestStay[s.pace],
    detail,
  };
}
export const CHECKS = ['hops', 'backtracking', 'shape', 'known', 'moves'] as const;
export const isNatural = (n: Naturalness): boolean => CHECKS.every((c) => n[c]);
