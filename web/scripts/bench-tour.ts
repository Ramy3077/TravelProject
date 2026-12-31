/**
 * How far is the optimiser from the best possible trip?
 *
 *   npm run bench:tour -- small 1     (or: full 1; the number is the random seed)
 *
 * 1. Small cases: 8 real cities drawn at random, solved by brute force.
 * 2. Full size: all 393 cities. Too many to solve exactly, so the shipped
 *    settings are compared with a far wider search (no screening, 12 labels).
 */
import { repositoryAnyDay as repository } from '../src/lib/data/repository';
import { ALL_CARES } from '../src/lib/tour/objective';
import { bruteForce } from '../src/lib/tour/exact';
import { optimise } from '../src/lib/tour/optimise';
import { buildProblem } from '../src/lib/tour/problem';
import type { TourSettings } from '../src/lib/tour/types';
import { mulberry32 } from '../test/tour/random';

const rnd = mulberry32(Number(process.argv[3] ?? 1));
const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
const ORIGINS = ['London|GB', 'New York|US', 'Berlin|DE', 'Madrid|ES', 'Athens|GR', 'Warsaw|PL', 'Dublin|IE'].map((s) => {
  const [n, c] = s.split('|');
  return repository.searchCities(n, 10).find((x) => x.name === n && x.iso2 === c)!.id;
});
function settings(days: number): TourSettings {
  const tier = pick(['budget', 'balanced', 'comfort'] as const);
  const travellers = pick([1, 2, 4]);
  const perDay = { budget: 85, balanced: 130, comfort: 260 }[tier] * (0.7 + rnd());
  return {
    originId: pick(ORIGINS), start: pick(['2027-02-10', '2027-05-10', '2027-07-10']), days, travellers, tier,
    budget: Math.round(perDay * days * travellers + 150 * travellers),
    cares: ALL_CARES.filter(() => rnd() < 0.35), pace: pick(['quick', 'steady', 'slow'] as const), fly: rnd() < 0.4,
  };
}
const pct = (x: number) => `${(100 * x).toFixed(2)}%`;
function report(name: string, gaps: number[], ms: number[]): void {
  gaps.sort((a, b) => a - b);
  ms.sort((a, b) => a - b);
  const mean = gaps.reduce((s, g) => s + g, 0) / gaps.length;
  console.log(`${name}: ${gaps.length} cases, best possible found in ${gaps.filter((g) => g < 1e-6).length}, mean gap ${pct(mean)}, 95th ${pct(gaps[Math.floor(gaps.length * 0.95)])}, worst ${pct(gaps[gaps.length - 1])}; time median ${ms[ms.length >> 1].toFixed(0)} ms, worst ${ms[ms.length - 1].toFixed(0)} ms`);
}
let cache: [TourSettings, number][] | null = null;
const which = process.argv[2] ?? 'all';

if (which !== 'full') {
  const gaps: number[] = [];
  const ms: number[] = [];
  let infeasible = 0;
  const until = performance.now() + 40_000;
  while (gaps.length < 300 && performance.now() < until) {
    const p = buildProblem(settings(5 + Math.floor(rnd() * 6)), repository);
    // Neighbours of one city, so ground routes exist.
    const seed = Math.floor(rnd() * p.cities.length);
    const near = p.cities.map((_, i) => i).sort((a, b) => p.hopHours[seed * p.cities.length + a] - p.hopHours[seed * p.cities.length + b]).slice(0, 60);
    const allowed = [seed];
    while (allowed.length < 8) {
      const c = pick(near);
      if (!allowed.includes(c)) allowed.push(c);
    }
    const pins = rnd() < 0.3 ? [pick(allowed)] : [];
    const exact = bruteForce(p, allowed, pins);
    const t = performance.now();
    const ours = optimise(p, { allowed, pins });
    ms.push(performance.now() - t);
    if (!exact) {
      if (ours) throw new Error('Found a trip where none exists');
      infeasible++;
      continue;
    }
    if (!ours) {
      gaps.push(1);
      continue;
    }
    if (ours.score > exact.score + 1e-9) throw new Error('Beat the exact answer: one of them is wrong');
    gaps.push((exact.score - ours.score) / Math.max(0.1, Math.abs(exact.score)));
  }
  report('Small cases against brute force', gaps, ms);
  console.log(`  (${infeasible} more where brute force and the optimiser agree nothing fits)`);
}
if (which !== 'small') {
  for (const width of [undefined, 5]) {
    const gaps: number[] = [];
    const ms: number[] = [];
    for (const [s, wide] of wideRuns()) {
      const p = buildProblem(s, repository);
      const allowed = p.cities.map((_, i) => i);
      const t = performance.now();
      const ours = optimise(p, { allowed, width });
      ms.push(performance.now() - t);
      gaps.push(ours ? (wide - ours.score) / Math.max(0.1, wide) : 1); // negative: ours was better
    }
    report(`Full size, ${width ? `width ${width}` : 'as the app runs it'}, against a wide search`, gaps, ms);
  }
}

function wideRuns(): [TourSettings, number][] {
  if (cache) return cache;
  cache = [];
  const until = performance.now() + 40_000;
  while (cache.length < 40 && performance.now() < until) {
    const s = settings(5 + Math.floor(rnd() * 14));
    const p = buildProblem(s, repository);
    const r = optimise(p, { allowed: p.cities.map((_, i) => i), width: 12, screen: false });
    if (r) cache.push([s, r.score]);
    if (process.argv[4] && r) {
      const o = optimise(p, { allowed: p.cities.map((_, i) => i) })!;
      if (r.score - o.score > 0.02) console.log((r.score - o.score).toFixed(3), JSON.stringify(s), r.stops.map((c, i) => p.cities[c].name + r.nights[i]).join('>'), '|', o.stops.map((c, i) => p.cities[c].name + o.nights[i]).join('>'));
    }
  }
  return cache;
}
