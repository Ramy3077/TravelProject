import { describe, expect, it } from 'vitest';
import { repository } from '@/lib/data/repository';
import { explain, type Change } from '@/lib/tour/explain';
import { planTrip } from '@/lib/tour/plan';
import { buildProblem } from '@/lib/tour/problem';
import { NO_BENDS, type Bends } from '@/lib/tour/types';
import { parseTour, toSettings, tourQuery } from '@/lib/tour/urlState';

const TODAY = '2027-03-01';
const parse = (q: string) => parseTour(new URLSearchParams(q), TODAY);
const money = (n: number) => `$${Math.round(n)}`;

describe('explanations', () => {
  const s = toSettings(parse('budget=4000&cur=USD'));
  const run = (budget: number, bends: Bends = NO_BENDS) => planTrip(buildProblem({ ...s, budget }, repository), repository, bends);
  const before = run(4000);
  if (!before.ok) throw new Error('no trip');
  const stops = before.plan.stops.map((x) => x.city);

  it('is one sentence that names what was lost', () => {
    const cases: [ReturnType<typeof run>, Change, string][] = [
      [run(2600), { kind: 'budget', from: 4000, to: 2600 }, 'You gave up'],
      [run(4000, { ...NO_BENDS, bans: [stops[1].id] }), { kind: 'ban', name: stops[1].name }, `Skipping ${stops[1].name}`],
      [run(4000, { ...NO_BENDS, order: stops.map((c) => c.id).reverse() }), { kind: 'order' }, 'order'],
    ];
    for (const [after, change, text] of cases) {
      const line = explain(before, after, change, money)!;
      expect(line).toContain(text);
      expect(line.match(/[.!?](\s|$)/g)).toHaveLength(1);
      expect(line).not.toMatch(/undefined|NaN/);
    }
  });

  it('says so when nothing had to give', () => {
    const line = explain(before, before, { kind: 'budget', from: 4000, to: 3990 }, money);
    expect(line).toBe('Nothing to give up: this trip already fits $3990.');
  });
});

describe('tour links', () => {
  it('survive a round trip', () => {
    const q = 'from=1826645935&start=2027-06-01&days=10&people=3&style=budget&budget=2500&cur=EUR&like=sea.south&pace=slow&fly=1&trip=2&keep=1724616994&skip=1380382862&order=1724616994.1300715560&stay=1724616994-3';
    const state = parse(q);
    expect(parse(tourQuery(state))).toEqual(state);
    expect(state.variant).toBe(1);
    expect(state.bends.nights).toEqual({ '1724616994': 3 });
  });

  it('fall back safely on nonsense', () => {
    const s = parse('days=999&people=-1&budget=abc&like=gold&pace=__proto__&trip=9&keep=<script>&stay=1-99.x&order=.');
    expect(s).toEqual({ ...parse(''), cares: [] });
  });
});
