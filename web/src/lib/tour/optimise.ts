import { BACKTRACK_PENALTY, HOUR_PENALTY, PACES, nightsWorth, overstay } from './objective';
import { NIGHT_STRIDE, type Problem } from './problem';

// Chooses cities, their order and the nights in each, together.
//
// Method: labels over (nights used, current city). Each label is a partial trip
// with a cost and a score. Every label is extended to every reachable city and
// every allowed number of nights, so order and nights are decided jointly.
//   - Safe pruning: a label is dropped when it cannot finish within the budget,
//     or when even its most optimistic finish scores below a trip already found.
//   - Heuristic pruning: a label that costs more and scores less than another at
//     the same (nights, city) is dropped, and at most `width` survive. The two
//     may have visited different cities, so this can lose the best trip. When
//     the result is poor, a second pass drops a label only for one that has been
//     nowhere extra.
//   - Long lists are first screened to about 200 promising cities.
//   - Polish: the result is then improved by single changes (swap, add, drop or
//     move a stop, shift a night) until none helps.
// scripts/bench-tour.ts measures the resulting gap to exact answers.
//
// Deterministic: same inputs, same trip, which is what makes a shared link work.

export interface Rules {
  /** Cities that may be used, by index. */
  allowed: readonly number[];
  /** Must all be visited. */
  pins?: readonly number[];
  /** Visit only these, in this order. Unpinned ones may be skipped. */
  order?: readonly number[] | null;
  fixedNights?: ReadonlyMap<number, number>;
  /** Fewest nights in a stop, when shorter than the pace asks for. */
  least?: number;
  /** Labels kept per (nights, city). */
  width?: number;
  /** Turns off the screening, for benchmarks. */
  screen?: boolean;
  /** 'cheapest' ignores the score: used to say what the budget would have to be. */
  goal?: 'best' | 'cheapest';
  budget?: number;
}

export interface Route {
  stops: number[];
  nights: number[];
  score: number;
  cost: number;
}

export const DEFAULT_WIDTH = 12;
const PIN_WORTH = 1000;
/** Breaks ties towards the cheaper trip, too small to outweigh anything real. */
const THRIFT = 1e-7;
const SCREEN_ABOVE = 160;
const RUNNERS_UP = 3;
/** Below this score a trip is worth a second, wider look. Good ones score 1 or more. */
const POOR = 0.4;
const WIDE = 40;

/** Fewest nights per stop: the pace's own, unless the must-see cities leave no room. */
export function leastNights(p: Problem, pinCount: number): number {
  let least = Math.min(PACES[p.settings.pace].minNights, p.nights);
  while (least > 1 && least * pinCount > p.nights) least--;
  return least;
}

/** The cities worth searching: best value at several prices of money, near the pins, and from every country. */
function screen(p: Problem, pool: readonly number[], pins: readonly number[], budget: number): number[] {
  const size = p.cities.length;
  const n = Math.min(3, p.nights);
  const gain = (c: number) => p.match[c] * nightsWorth(n, PACES[p.settings.pace].tau);
  const spend = (c: number) => p.stay[c * NIGHT_STRIDE + n];
  const perDollar = (0.5 * p.nights) / n / Math.max(1, budget);
  const keep = new Set(pins);
  const take = (list: number[], count: number, by: (c: number) => number) =>
    [...list].sort((a, b) => by(b) - by(a) || a - b).slice(0, count).forEach((c) => keep.add(c));
  const all = [...pool];
  for (const mu of [0, 0.5, 1, 2]) take(all, 36, (c) => gain(c) - mu * perDollar * spend(c));
  take(all, 20, (c) => gain(c) - perDollar * (spend(c) + 2 * p.homeCost[c]) - 2 * HOUR_PENALTY * p.homeHours[c]);
  // Good cities need good neighbours, or there is no route between them.
  const partner = (from: number) => (c: number) =>
    gain(c) - perDollar * (spend(c) + p.hopCost[from * size + c]) - p.hopToll[from * size + c];
  for (const c of [...keep]) {
    const by = partner(c);
    let first = -1;
    let second = -1;
    for (const d of all) {
      if (d === c || p.tooClose[c * size + d] || p.hopCost[c * size + d] === Infinity) continue;
      if (first < 0 || by(d) > by(first)) [second, first] = [first, d];
      else if (second < 0 || by(d) > by(second)) second = d;
    }
    if (first >= 0) keep.add(first);
    if (second >= 0) keep.add(second);
  }
  for (const pin of pins) {
    take(all.filter((c) => p.hopCost[pin * size + c] < Infinity), 18, (c) => gain(c) - perDollar * spend(c) - p.hopToll[pin * size + c]);
  }
  {
    const groups = new Map<number, number[]>();
    for (const c of all) groups.set(p.country[c], [...(groups.get(p.country[c]) ?? []), c]);
    for (const g of groups.values()) take(g, 3, (c) => gain(c) - perDollar * spend(c));
  }
  return all.filter((c) => keep.has(c)); // stable order keeps the result repeatable
}

/** The most score `r` more nights could add, whatever the cost: index by r. */
function optimism(p: Problem, pool: readonly number[], least: number, worth: Float64Array, bonus: number, minToll: number): Float64Array {
  const N = p.nights;
  const out = new Float64Array(N + 1);
  const top = [...pool].map((c) => p.match[c]).sort((a, b) => b - a);
  for (let r = 1; r <= N; r++) {
    let best = 0;
    for (let k = 1; k <= Math.min(top.length, Math.floor(r / least)); k++) {
      const given = new Array<number>(k).fill(least);
      for (let left = r - k * least; left > 0; left--) {
        let at = 0;
        let most = -1;
        for (let i = 0; i < k; i++) {
          const more = top[i] * (worth[given[i] + 1] - worth[given[i]]);
          if (more > most) [most, at] = [more, i];
        }
        given[at]++;
      }
      let s = k * (bonus - minToll);
      for (let i = 0; i < k; i++) s += top[i] * worth[given[i]];
      if (s > best) best = s;
    }
    out[r] = best;
  }
  return out;
}

/** Long trips with flights allowed have far more ways to go, so fewer labels are kept. */
const crowded = (p: Problem): boolean => p.settings.fly && p.nights > 14;

export function optimise(p: Problem, rules: Rules): Route | null {
  const found = climb(p, rules);
  // A poor trip usually means little choice, where dropping a partial trip for one
  // that has used up a city it still needs loses the best. So look again, with care.
  if (!found || found.score >= POOR || rules.width || rules.order || rules.goal === 'cheapest') return found;
  const wider = climb(p, { ...rules, width: crowded(p) ? DEFAULT_WIDTH : WIDE }, true);
  return wider && wider.score > found.score ? wider : found;
}

function climb(p: Problem, rules: Rules, careful = false): Route | null {
  const width = rules.width ?? (crowded(p) ? 2 : DEFAULT_WIDTH);
  // A narrow first pass finds a good trip to prune against.
  const first = width > 1 ? search(p, rules, 1, -Infinity) : null;
  const second = search(p, rules, width, first ? first.internal : -Infinity, careful);
  const found = second ?? first;
  if (!found) return null;
  if (rules.order || rules.goal === 'cheapest') return found.route;
  // Climbing from the runners-up too gets past trips no single change improves.
  const starts = [...(second?.runnersUp ?? []), ...(first ? [first.route] : [])];
  let best = polish(p, rules, found.route);
  for (const start of starts) {
    const other = polish(p, rules, start);
    if (other.score > best.score + 1e-9) best = other;
  }
  return best;
}

/** Hill-climbs over single changes. Every step is checked against all the rules. */
function polish(p: Problem, rules: Rules, start: Route): Route {
  const size = p.cities.length;
  const budget = rules.budget ?? p.settings.budget;
  const pins = new Set(rules.pins ?? []);
  const fixed = rules.fixedNights;
  const least = Math.min(rules.least ?? Infinity, leastNights(p, pins.size));
  // The score already charges for overlong stays. A hard limit here would leave a
  // trip that must have one stuck with it in the wrong city.
  const longest = p.nights;
  // On a long route every city has many places to go, so only the shortlist is tried.
  const pool = start.stops.length > 8 && rules.allowed.length > SCREEN_ABOVE ? screen(p, rules.allowed, [...pins], budget) : rules.allowed;
  let best = start;

  const fits = (c: number, stops: number[], skip: number): boolean =>
    stops.every((o, i) => i === skip || (o !== c && (p.tooClose[o * size + c] === 0 || (pins.has(o) && pins.has(c)))));
  /** Whether c can stand between these neighbours. Cheaper to ask than to build the route and find out. */
  const joins = (a: number | undefined, c: number, b: number | undefined): boolean =>
    (a === undefined || p.hopCost[a * size + c] < Infinity) && (b === undefined || p.hopCost[c * size + b] < Infinity);
  const attempt = (stops: number[], nights: number[]): boolean => {
    for (let i = 1; i < stops.length; i++) if (p.hopCost[stops[i - 1] * size + stops[i]] === Infinity) return false;
    const score = scoreOf(p, stops, nights);
    if (score <= best.score + 1e-9) return false;
    const cost = costOf(p, stops, nights);
    if (cost > budget) return false;
    best = { stops, nights, score, cost };
    return true;
  };
  const step = (): boolean => {
    const { stops, nights } = best;
    const k = stops.length;
    const free = (i: number) => fixed?.get(stops[i]) === undefined;
    const splice = <T>(a: readonly T[], at: number, drop: number, ...add: T[]): T[] => {
      const b = [...a];
      b.splice(at, drop, ...add);
      return b;
    };
    for (let i = 0; i < k; i++) {
      // Move a stop, or reverse a stretch.
      for (let j = 0; j < k; j++) {
        if (i === j) continue;
        if (attempt(splice(splice(stops, i, 1), j, 0, stops[i]), splice(splice(nights, i, 1), j, 0, nights[i]))) return true;
        if (i < j) {
          const turn = <T>(a: readonly T[]) => [...a.slice(0, i), ...a.slice(i, j + 1).reverse(), ...a.slice(j + 1)];
          if (attempt(turn(stops), turn(nights))) return true;
        }
        // Give a night from one stop to another.
        if (free(i) && free(j) && nights[i] > least && nights[j] < longest) {
          const shifted = [...nights];
          shifted[i]--;
          shifted[j]++;
          if (attempt([...stops], shifted)) return true;
        }
      }
      // Drop a stop and give its nights to one other.
      if (k > 1 && !pins.has(stops[i])) {
        for (let j = 0; j < k; j++) {
          if (j === i || !free(j) || nights[j] + nights[i] > longest) continue;
          const given = [...nights];
          given[j] += given[i];
          if (attempt(splice(stops, i, 1), splice(given, i, 1))) return true;
        }
      }
    }
    for (const c of pool) {
      if (stops.includes(c)) continue;
      const want = fixed?.get(c);
      for (let i = 0; i < k; i++) {
        // Swap a stop for this city.
        if (!pins.has(stops[i]) && (want === undefined || want === nights[i]) && joins(stops[i - 1], c, stops[i + 1]) && fits(c, stops, i)) {
          if (attempt(splice(stops, i, 1, c), [...nights])) return true;
        }
        // Add this city, with nights taken from stop i.
        const take = want ?? least;
        if (free(i) && nights[i] - take >= least && fits(c, stops, -1)) {
          const rest = [...nights];
          rest[i] -= take;
          for (let at = 0; at <= k; at++) if (joins(stops[at - 1], c, stops[at]) && attempt(splice(stops, at, 0, c), splice(rest, at, 0, take))) return true;
        }
      }
    }
    return false;
  };
  for (let i = 0; i < 60 && step(); i++);
  return best;
}

let LABELS = 1 << 16;
let lCity = new Int16Array(LABELS);
let lStay = new Uint8Array(LABELS);
let lPrev = new Int32Array(LABELS);
let lCost = new Float64Array(LABELS);
let lScore = new Float64Array(LABELS);
let lPins = new Uint8Array(LABELS);
function grow(): void {
  LABELS *= 2;
  const up = <T extends { set(a: T): void }>(a: T, b: T): T => (b.set(a), b);
  lCity = up(lCity, new Int16Array(LABELS));
  lStay = up(lStay, new Uint8Array(LABELS));
  lPrev = up(lPrev, new Int32Array(LABELS));
  lCost = up(lCost, new Float64Array(LABELS));
  lScore = up(lScore, new Float64Array(LABELS));
  lPins = up(lPins, new Uint8Array(LABELS));
}

/** Whether everywhere label `a` has been, `b` has been too. */
function within(a: number, b: number): boolean {
  for (; a !== -1; a = lPrev[a]) {
    let l = b;
    while (l !== -1 && lCity[l] !== lCity[a]) l = lPrev[l];
    if (l === -1) return false;
  }
  return true;
}

function search(p: Problem, rules: Rules, width: number, floor: number, careful = false): { route: Route; internal: number; runnersUp: Route[] } | null {
  const N = p.nights;
  const size = p.cities.length;
  const cheapest = rules.goal === 'cheapest';
  const order = rules.order ?? null;
  const budget = cheapest ? Infinity : (rules.budget ?? p.settings.budget);
  const pinList = rules.pins ?? [];
  const pins = new Uint8Array(size);
  for (const i of pinList) pins[i] = 1;
  const pinCount = new Set(pinList).size;
  const fixed = rules.fixedNights;
  let pool = order ? [...order] : [...rules.allowed];
  if (!order && !cheapest && rules.screen !== false && pool.length > SCREEN_ABOVE) pool = screen(p, pool, pinList, budget);
  if (pool.length === 0 || N < 1) return null;

  const tau = PACES[p.settings.pace].tau;
  const least = Math.min(rules.least ?? Infinity, leastNights(p, pinCount));
  const cap = pool.length <= 12 ? N : Math.min(N, PACES[p.settings.pace].maxNights);
  const worth = Float64Array.from({ length: N + 1 }, (_, n) => nightsWorth(n, tau));
  const over = Float64Array.from({ length: N + 1 }, (_, n) => overstay(n, p.settings.pace));
  const newCountry = Math.max(...pool.map((c) => p.arrival[c]));

  // What finishing must cost at least, and could add at most.
  let cheapestNight = Infinity;
  let cheapestHome = Infinity;
  let shortestHome = Infinity;
  let leastToll = Infinity;
  for (const c of pool) {
    cheapestHome = Math.min(cheapestHome, p.homeCost[c]);
    shortestHome = Math.min(shortestHome, p.homeHours[c]);
    for (let n = 1; n <= N; n++) cheapestNight = Math.min(cheapestNight, p.stay[c * NIGHT_STRIDE + n] / n);
    for (const d of pool) if (p.hopToll[c * size + d] < leastToll) leastToll = p.hopToll[c * size + d];
  }
  const hope = optimism(p, pool, fixed?.size ? 1 : least, worth, newCountry, Number.isFinite(leastToll) ? leastToll : 0);

  // Pairs that may follow one another, with the traveller's pins excused from the spacing rule.
  const next: number[][] = pool.map((c, i) => {
    const out: number[] = [];
    for (let k = order ? i + 1 : 0; k < pool.length; k++) {
      const d = pool[k];
      if (d !== c && p.hopCost[c * size + d] < Infinity) out.push(d);
      if (order && pins[d]) break; // a pinned city can never be jumped over
    }
    return out;
  });
  const clash = (a: number, b: number): boolean => a === b || (!order && p.tooClose[a * size + b] === 1 && !(pins[a] && pins[b]));

  let count = 0;
  const bins: Int32Array[] = [];
  const binSize = new Uint8Array((N + 1) * pool.length);
  const slot = new Int32Array(size).fill(-1);
  pool.forEach((c, i) => (slot[c] = i));
  /** Every trip that was the best so far, in order. */
  const leaders: number[] = [];
  let bestScore = floor;

  const extend = (from: number, used: number, c: number, moveCost: number, gainAtArrival: number): void => {
    const baseCost = (from < 0 ? 0 : lCost[from]) + moveCost;
    const baseScore = (from < 0 ? 0 : lScore[from]) + gainAtArrival + pins[c] * PIN_WORTH;
    const pinsNow = (from < 0 ? 0 : lPins[from]) + pins[c];
    const pinsLeft = pinCount - pinsNow;
    const room = N - used;
    const want = fixed?.get(c);
    let lo = least;
    let hi = Math.min(cap, room);
    if (want !== undefined) {
      if (want > room) return;
      lo = hi = want;
    }
    const row = c * NIGHT_STRIDE;
    for (let n = lo; ; n++) {
      if (n > hi) {
        // One city for the whole trip is always worth trying, however long.
        if (from < 0 && want === undefined && hi < N && n <= N) n = hi = N;
        else return;
      }
      const left = room - n;
      if (left < pinsLeft * (fixed ? 1 : least)) return;
      let cost: number;
      let score: number;
      if (left === 0) {
        cost = baseCost + p.stayLast[row + n] + p.homeCost[c];
        if (cost > budget || pinsLeft > 0) return;
        score = cheapest ? pinsNow * 1e7 - cost : baseScore + p.match[c] * worth[n] - over[n] - HOUR_PENALTY * p.homeHours[c] - THRIFT * cost;
        if (score <= bestScore) return;
        bestScore = score;
        leaders.push(count);
      } else {
        cost = baseCost + p.stay[row + n];
        if (cost + left * cheapestNight + cheapestHome > budget) return;
        if (cheapest) {
          score = pinsNow * 1e7 - cost;
        } else {
          score = baseScore + p.match[c] * worth[n] - over[n];
          if (score + pinsLeft * PIN_WORTH + hope[left] - HOUR_PENALTY * shortestHome <= bestScore) continue;
        }
        const at = (used + n) * pool.length + slot[c];
        const bin = (bins[at] ??= new Int32Array(width));
        const had = binSize[at];
        let kept = 0;
        let beaten = false;
        for (let i = 0; i < had; i++) {
          const o = bin[i];
          if (lCost[o] <= cost && lScore[o] >= score && (!careful || within(lPrev[o], from))) {
            beaten = true;
            break;
          }
          if (lCost[o] < cost || lScore[o] > score || (careful && !within(from, lPrev[o]))) bin[kept++] = o;
        }
        if (beaten) continue; // nothing was removed yet: a beaten label cannot itself beat a kept one
        if (kept === width) {
          // Full: drop the lowest score, but never the cheapest way here.
          let thrifty = 0;
          for (let i = 1; i < kept; i++) if (lCost[bin[i]] < lCost[bin[thrifty]]) thrifty = i;
          if (cost < lCost[bin[thrifty]]) thrifty = -1;
          let worst = -1;
          for (let i = 0; i < kept; i++) if (i !== thrifty && (worst < 0 || lScore[bin[i]] < lScore[bin[worst]])) worst = i;
          if (worst < 0 || (thrifty !== -1 && lScore[bin[worst]] >= score)) continue;
          bin[worst] = count;
        } else {
          bin[kept++] = count;
        }
        binSize[at] = kept;
      }
      if (count === LABELS) grow();
      lCity[count] = c;
      lStay[count] = n;
      lPrev[count] = from;
      lCost[count] = cost;
      lScore[count] = score;
      lPins[count] = pinsNow;
      count++;
      if (left === 0) return;
    }
  };

  for (const c of pool) {
    extend(-1, 0, c, p.homeCost[c], p.arrival[c] - HOUR_PENALTY * p.homeHours[c]);
    if (order && pins[c]) break;
  }
  // The most any stay in a city could add from here to the end, and the least it
  // could cost. Both are the tests `extend` makes, taken over every stay at once:
  // they save work and never change the answer.
  const most = new Float64Array(pool.length);
  const cost0 = new Float64Array(pool.length);
  for (let used = 1; used < N; used++) {
    const room = N - used;
    pool.forEach((c, i) => {
      most[i] = cheapest || fixed?.has(c) ? Infinity : -Infinity;
      cost0[i] = Infinity;
      for (let n = 1; n <= room; n++) {
        const at = c * NIGHT_STRIDE + n;
        most[i] = Math.max(most[i], p.match[c] * worth[n] - over[n] + hope[room - n]);
        cost0[i] = Math.min(cost0[i], n === room ? p.stayLast[at] + p.homeCost[c] : p.stay[at] + (room - n) * cheapestNight + cheapestHome);
      }
    });
    for (let i = 0; i < pool.length; i++) {
      const at = used * pool.length + i;
      const row = pool[i] * size;
      for (let b = 0; b < binSize[at]; b++) {
        const label = bins[at][b];
        // Found since this label was made: check it can still win.
        if (!cheapest && lScore[label] + (pinCount - lPins[label]) * PIN_WORTH + hope[N - used] - HOUR_PENALTY * shortestHome <= bestScore) continue;
        const ceiling = lScore[label] + (pinCount - lPins[label]) * PIN_WORTH - HOUR_PENALTY * shortestHome;
        candidates: for (const d of next[i]) {
          if (lCost[label] + p.hopCost[row + d] + cost0[slot[d]] > budget + 1e-6) continue;
          if (ceiling + p.arrival[d] - p.hopToll[row + d] + most[slot[d]] <= bestScore - 1e-9) continue;
          let fresh = p.arrival[d];
          let nearest = Infinity;
          for (let l = label; l !== -1; l = lPrev[l]) {
            if (clash(lCity[l], d)) continue candidates;
            nearest = Math.min(nearest, p.apart[lCity[l] * size + d]);
            if (p.country[lCity[l]] === p.country[d]) fresh = 0;
          }
          extend(label, used, d, p.hopCost[row + d], fresh - p.hopToll[row + d] - BACKTRACK_PENALTY * (p.apart[row + d] - nearest));
        }
      }
    }
  }
  if (leaders.length === 0) return null;
  const trace = (last: number): Route => {
    const stops: number[] = [];
    const nights: number[] = [];
    for (let l = last; l !== -1; l = lPrev[l]) {
      stops.unshift(lCity[l]);
      nights.unshift(lStay[l]);
    }
    return { stops, nights, score: scoreOf(p, stops, nights), cost: costOf(p, stops, nights) };
  };
  return { route: trace(leaders[leaders.length - 1]), internal: bestScore, runnersUp: leaders.slice(-1 - RUNNERS_UP, -1).map(trace) };
}

/** The stated objective for a finished route, computed on its own. */
export function scoreOf(p: Problem, stops: readonly number[], nights: readonly number[]): number {
  const n = p.cities.length;
  const tau = PACES[p.settings.pace].tau;
  let s = -HOUR_PENALTY * (p.homeHours[stops[0]] + p.homeHours[stops[stops.length - 1]]);
  const seen = new Set<number>();
  stops.forEach((c, i) => {
    if (!seen.has(p.country[c])) s += p.arrival[c];
    seen.add(p.country[c]);
    s += p.match[c] * nightsWorth(nights[i], tau) - overstay(nights[i], p.settings.pace);
    if (i === 0) return;
    s -= p.hopToll[stops[i - 1] * n + c];
    let nearest = Infinity;
    for (let k = 0; k < i; k++) nearest = Math.min(nearest, p.apart[stops[k] * n + c]);
    s -= BACKTRACK_PENALTY * (p.apart[stops[i - 1] * n + c] - nearest);
  });
  return s;
}

export function costOf(p: Problem, stops: readonly number[], nights: readonly number[]): number {
  const n = p.cities.length;
  let s = p.homeCost[stops[0]] + p.homeCost[stops[stops.length - 1]];
  stops.forEach((c, i) => {
    const at = c * NIGHT_STRIDE + nights[i];
    s += i === stops.length - 1 ? p.stayLast[at] : p.stay[at];
    if (i > 0) s += p.hopCost[stops[i - 1] * n + c];
  });
  return s;
}
