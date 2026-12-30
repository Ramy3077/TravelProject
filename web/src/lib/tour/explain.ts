import type { Outcome, Plan } from './types';

// One sentence on what a change cost, built only from the two plans being
// compared, so it can never claim something the numbers do not show.

export type Change =
  | { kind: 'budget'; from: number; to: number }
  | { kind: 'ban'; name: string }
  | { kind: 'pin'; name: string }
  | { kind: 'order' }
  | { kind: 'nights'; name: string; from: number; to: number }
  | { kind: 'other' };

export function list(names: readonly string[]): string {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
/** Names up to three, then a count: a sentence should not read like a timetable. */
const some = (all: readonly string[]): string => (all.length <= 3 ? list(all) : `${all.length} other cities`);
const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
const names = (p: Plan): string[] => p.stops.map((s) => s.city.name);

interface Differences {
  lost: string[];
  won: string[];
  /** Cities in both, with the change in nights. */
  shifted: { name: string; by: number }[];
  cost: number;
  hours: number;
}
export function compare(a: Plan, b: Plan): Differences {
  const [was, now] = [names(a), names(b)];
  const nights = new Map(a.stops.map((s) => [s.city.name, s.nights]));
  return {
    lost: was.filter((n) => !now.includes(n)),
    won: now.filter((n) => !was.includes(n)),
    shifted: b.stops.filter((s) => nights.has(s.city.name) && nights.get(s.city.name) !== s.nights).map((s) => ({ name: s.city.name, by: s.nights - nights.get(s.city.name)! })),
    cost: b.total.point - a.total.point,
    hours: Math.round(b.hours - a.hours),
  };
}

export function explain(before: Outcome | null, after: Outcome, change: Change, money: (usd: number) => string): string | null {
  if (!before?.ok || !after.ok) return null;
  const [a, b] = [before.plan, after.plan];
  const d = compare(a, b);
  const others = (gone?: string) => d.lost.filter((n) => n !== gone);
  const price = Math.round(d.cost) === 0 ? 'for the same money' : `and the trip costs ${money(Math.abs(d.cost))} ${d.cost > 0 ? 'more' : 'less'}`;
  const travel = d.hours === 0 ? '' : `, with ${count(Math.abs(d.hours), 'hour')} ${d.hours > 0 ? 'more' : 'less'} in transit`;
  const reordered = d.lost.length === 0 && d.won.length === 0 && names(a).join() !== names(b).join();
  const same = d.lost.length === 0 && d.won.length === 0 && d.shifted.length === 0 && !reordered;
  const moved = d.shifted.filter((s) => s.by > 0).map((s) => s.name);
  const cut = d.shifted.filter((s) => s.by < 0).map((s) => s.name);

  switch (change.kind) {
    case 'budget': {
      if (same) {
        return change.to < change.from
          ? `Nothing to give up: this trip already fits ${money(change.to)}.`
          : `The extra ${money(change.to - change.from)} would not buy a better match, so it stays in your pocket.`;
      }
      const short = a.total.point - change.to;
      if (change.to < change.from) {
        const why = short > 0 ? `the old route is now ${money(short)} over` : 'the old route no longer leaves the best use of the money';
        if (d.lost.length) return `You gave up ${some(d.lost)}${d.won.length ? ` for ${some(d.won)}` : ''}, because ${why}.`;
        return `Same cities, ${cut.length ? `fewer nights in ${some(cut)}` : 'in a cheaper order'}, because ${why}.`;
      }
      if (d.won.length) {
        return `${money(change.to - change.from)} more buys ${some(d.won)}${d.lost.length ? ` in place of ${some(d.lost)}` : ''}${travel}.`;
      }
      return `${money(change.to - change.from)} more buys ${moved.length ? `a longer stay in ${list(moved)}` : 'a better order'}${travel}.`;
    }
    case 'ban': {
      const also = others(change.name);
      if (!a.stops.some((x) => x.city.name === change.name)) return `${change.name} was not in this trip, so nothing had to move.`;
      const into = d.won.length ? `brings in ${some(d.won)}` : moved.length ? `gives its nights to ${some(moved)}` : 'closes up the route';
      const why = also.length ? ` and loses ${some(also)}, because the new mix scores better within your budget` : '';
      return `Skipping ${change.name} ${into}${why}, ${price}.`;
    }
    case 'pin': {
      if (same) return `${change.name} was already the best use of your nights, so nothing moved.`;
      if (names(a).includes(change.name)) return `${change.name} was already in this trip; searching again from there found a different mix, ${price}.`;
      const paid = d.lost.length ? `cost you ${some(d.lost)}` : cut.length ? `took nights from ${some(cut)}` : 'changed the order';
      const extra = d.won.filter((n) => n !== change.name);
      return `Keeping ${change.name} ${paid}${extra.length ? ` and brought in ${some(extra)}` : ''}, because your budget and ${count(b.days.length - 1, 'night')} have to cover everything, ${price}.`;
    }
    case 'order': {
      const swap = d.lost.length ? `In this order the budget no longer covers ${some(d.lost)}` : 'Your order is set';
      return `${swap}${travel || ', at no extra travel time'}, ${price}.`;
    }
    case 'nights': {
      const by = change.to - change.from;
      const rest = by > 0 ? [...d.lost, ...cut] : [...d.won, ...moved].filter((n) => n !== change.name);
      const head = `${count(Math.abs(by), 'night')} ${by > 0 ? 'more' : 'fewer'} in ${change.name}`;
      if (rest.length === 0) return `${head}, ${price}.`;
      return by > 0 ? `${head} came out of ${some(rest)}, ${price}.` : `${head} went to ${some(rest)}, ${price}.`;
    }
    case 'other': {
      if (same) return null;
      return d.lost.length ? `That swapped ${some(d.lost)} for ${some(d.won) || 'longer stays'}${travel}, ${price}.` : null;
    }
  }
}
