/**
 * Would a person take these trips? Plans 36 varied requests and marks each route
 * against the five checks in src/lib/tour/natural.ts.
 *
 *   npm run audit:tour            (-- all prints every route; -- held-out uses the other 36; -- old-budgets the first budgets)
 */
import { repositoryAnyDay as repository } from '../src/lib/data/repository';
import { CHECKS, isNatural, naturalness } from '../src/lib/tour/natural';
import { variantSettings, type Variant } from '../src/lib/tour/plan';
import { Planner } from '../src/lib/tour/planner';
import { TOUR_GEO } from '../src/lib/tour/problem';
import { renownOf } from '../src/lib/tour/renown';
import { NO_BENDS } from '../src/lib/tour/types';
import { HELD_OUT, OLD_BUDGETS, REQUESTS } from '../test/tour/requests';

const renown = (id: string) => renownOf(TOUR_GEO.id.indexOf(id));
const all = process.argv.includes('all');
const tally = { offers: 0, natural: 0, hops: 0, backtracking: 0, shape: 0, known: 0, moves: 0 };
const first = { ...tally };
let over = 0;
(process.argv.includes('held-out') ? HELD_OUT : process.argv.includes('old-budgets') ? OLD_BUDGETS : REQUESTS).forEach((s, k) => {
  const t = performance.now();
  const { offers } = new Planner(repository).answer({ settings: s, variant: 0, bends: NO_BENDS });
  const ms = performance.now() - t;
  offers.forEach((o, v) => {
    if (!o.ok) {
      if (v === 0) console.log(`${k + 1}. no trip: ${JSON.stringify(o)}`);
      return;
    }
    if (o.plan.total.point > s.budget || o.plan.days.length !== s.days) over++;
    const n = naturalness(o.plan, variantSettings(s, v as Variant), renown);
    for (const x of v === 0 ? [tally, first] : [tally]) {
      x.offers++;
      if (isNatural(n)) x.natural++;
      for (const c of CHECKS) if (n[c]) x[c]++;
    }
    if (v === 0 || all) {
      const failed = CHECKS.filter((c) => !n[c]);
      const d = n.detail;
      console.log(`${k + 1}${'abc'[v]} ${failed.length ? 'FAIL ' + failed.join(',') : 'ok  '} ${o.plan.stops.map((x) => `${x.city.name} ${x.nights}`).join(' > ')}  [${s.cares.join(' ') || 'anything'}; ${s.pace}${s.fly ? ' fly' : ''}] hop ${d.longestHop.toFixed(1)} h/n ${d.hoursPerNight.toFixed(1)} back ${d.backtrack.toFixed(2)} wide ${d.widestKm} line ${d.lineRatio.toFixed(2)} known ${Math.round(100 * d.knownShare)}% obscure ${d.obscure}${v ? '' : ` ${ms.toFixed(0)} ms`}`);
    }
  });
});
const line = (name: string, x: typeof tally) => console.log(`${name}: natural ${x.natural} of ${x.offers}; hops ${x.hops}, no backtracking ${x.backtracking}, clear shape ${x.shape}, known places ${x.known}, moves on ${x.moves}`);
line('Best match', first);
line('All three offers', tally);
console.log(`Over budget or days: ${over}`);
