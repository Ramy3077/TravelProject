import { addDays, monthOf, nightsBetween } from './date';
import { isNextDoor, isPlausibleSubstitute } from './substitutes';
import { estimateTrip } from './estimate';
import { round } from './money';
import { ALL_TIERS, TIER_LABELS } from './tiers';
import type { AffordResult, CostRange, DataContext, EstimateInput, EstimateResult, Lever, Verdict } from './types';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * A trip fits only when the top of its range does. The estimate is too rough for one figure to decide.
 * `doubtful` is for places where our own check found real beds far dearer: those never better than might.
 */
export function verdictFor({ min, point, max }: Pick<CostRange, 'min' | 'point' | 'max'>, budget: number, doubtful = false): Verdict {
  if (budget <= 0) return 'over';
  if (max <= budget) return doubtful ? 'might' : 'fits';
  if (point <= budget) return 'might';
  return min <= budget ? 'unlikely' : 'over';
}

const judge = (e: EstimateResult, budget: number): Verdict => verdictFor(e.breakdown.total, budget, e.factors.bedCheck !== undefined);

export interface AffordParams {
  budget: number;
  input: EstimateInput;
  ctx: DataContext;
}

/**
 * The "Can I afford this?" assessment. Builds the estimate, judges it against the
 * budget, works out how many days the budget would stretch to, and generates
 * concrete, ranked levers ("what to cut") by re-running the pure engine with
 * perturbed inputs. Pure and synchronous — same inputs, same answer.
 */
export function assessAffordability({ budget, input, ctx }: AffordParams): AffordResult {
  const base = estimateTrip(input, ctx);
  const total = base.breakdown.total;

  return {
    verdict: judge(base, budget),
    budget,
    currency: base.currency,
    estimate: base,
    headroom: round(budget - total.max),
    maxAffordableDays: computeMaxDays(base, budget, 'max'),
    typicalAffordableDays: computeMaxDays(base, budget, 'point'),
    levers: generateLevers({ budget, input, ctx, base }),
  };
}

/**
 * Most days on the ground the budget covers, holding destination + tier fixed.
 * `at` says which end of each range to pay.
 * Closed-form: total(days) = (transport − accomPerNight) + perDay × days.
 */
export function computeMaxDays(base: EstimateResult, budget: number, at: 'point' | 'max'): number | undefined {
  const b = base.breakdown;
  const transport = b.transport[at]; // independent of trip length
  const accomPerNight = base.nights > 0 ? b.accommodation[at] / base.nights : 0;
  const foodPerDay = base.days > 0 ? b.food[at] / base.days : 0;
  const localPerDay = base.days > 0 ? b.localTransport[at] / base.days : 0;

  const perDay = accomPerNight + foodPerDay + localPerDay;
  if (perDay <= 0) return undefined;

  const maxDays = Math.floor((budget - (transport - accomPerNight)) / perDay);
  return maxDays >= 1 ? Math.min(maxDays, 60) : undefined;
}

interface LeverContext extends AffordParams {
  base: EstimateResult;
}

function generateLevers({ budget, input, ctx, base }: LeverContext): Lever[] {
  const basePoint = base.breakdown.total.point;
  const levers: Lever[] = [];

  const add = (
    kind: Lever['kind'],
    label: string,
    override: Partial<EstimateInput>,
    params: Record<string, unknown>,
  ): void => {
    let est: EstimateResult;
    try {
      est = estimateTrip({ ...input, ...override }, ctx);
    } catch {
      return;
    }
    const saving = round(basePoint - est.breakdown.total.point);
    if (saving <= 0) return;
    levers.push({
      kind,
      label,
      estimatedSaving: saving,
      resultingTotal: est.breakdown.total,
      resultingVerdict: judge(est, budget),
      params,
    });
  };

  // 1. Drop a tier.
  const tierIdx = ALL_TIERS.indexOf(input.tier);
  if (tierIdx > 0) {
    const cheaper = ALL_TIERS[tierIdx - 1];
    add('lower_tier', `Switch to the ${TIER_LABELS[cheaper]} tier`, { tier: cheaper }, { tier: cheaper });
  }

  // 2. Shorten the trip (~40% fewer nights).
  const nights = nightsBetween(input.startDate, input.endDate);
  if (nights > 2) {
    const newNights = Math.max(1, Math.round(nights * 0.6));
    if (newNights < nights) {
      const endDate = addDays(input.startDate, newNights);
      add(
        'shorten_trip',
        `Shorten to ${newNights} night${newNights === 1 ? '' : 's'}`,
        { endDate },
        { endDate, nights: newNights },
      );
    }
  }

  // 3. Shift to a cheaper season (look forward only, so we never suggest the past).
  {
    let best: { start: string; end: string; est: EstimateResult } | null = null;
    for (const delta of [30, 60, 90]) {
      const start = addDays(input.startDate, delta);
      const end = addDays(input.endDate, delta);
      let est: EstimateResult;
      try {
        est = estimateTrip({ ...input, startDate: start, endDate: end }, ctx);
      } catch {
        continue;
      }
      if (est.breakdown.total.point < basePoint && (!best || est.breakdown.total.point < best.est.breakdown.total.point)) {
        best = { start, end, est };
      }
    }
    if (best) {
      levers.push({
        kind: 'shift_dates',
        label: `Travel in ${MONTH_NAMES[monthOf(best.start) - 1]} instead (cheaper season)`,
        estimatedSaving: round(basePoint - best.est.breakdown.total.point),
        resultingTotal: best.est.breakdown.total,
        resultingVerdict: judge(best.est, budget),
        params: { startDate: best.start, endDate: best.end },
      });
    }
  }

  // 4. A cheaper, plausible substitute destination: same country, or a
  //    neighbour in the same region, of similar city size (see substitutes.ts).
  const dest = ctx.getCity(input.destinationCityId);
  const home = ctx.getCity(input.originCityId);
  if (dest && home) {
    const nearby = ctx
      .costCities()
      .filter((c) => c.id !== input.originCityId && isPlausibleSubstitute(dest, c))
      // Never put forward a place with a travel warning, one you could not fly to, one next door, or one whose beds we know we misprice.
      .filter((c) => (ctx.adviceClear?.(c) ?? true) && (ctx.airportNear?.(c.id) ?? true) && ctx.bedCheck?.(c.id) === undefined && !isNextDoor(home, c))
      .map((c) => ({ c }))
      .sort((a, b) => (ctx.getCost(a.c.id)?.accMid ?? Infinity) - (ctx.getCost(b.c.id)?.accMid ?? Infinity))
      .slice(0, 6);

    let best: { name: string; country: string; id: string; est: EstimateResult } | null = null;
    for (const { c } of nearby) {
      let est: EstimateResult;
      try {
        est = estimateTrip({ ...input, destinationCityId: c.id }, ctx);
      } catch {
        continue;
      }
      if (est.breakdown.total.point < basePoint && (!best || est.breakdown.total.point < best.est.breakdown.total.point)) {
        best = { name: c.name, country: c.country, id: c.id, est };
      }
    }
    if (best) {
      levers.push({
        kind: 'cheaper_destination',
        label: `Try ${best.name}, ${best.country} instead`,
        estimatedSaving: round(basePoint - best.est.breakdown.total.point),
        resultingTotal: best.est.breakdown.total,
        resultingVerdict: judge(best.est, budget),
        params: { destinationCityId: best.id, name: best.name, country: best.country },
      });
    }
  }

  // 5. Travel with fewer people.
  if (input.travellers > 1) {
    add(
      'fewer_travellers',
      `Travel with ${input.travellers - 1} instead of ${input.travellers}`,
      { travellers: input.travellers - 1 },
      { travellers: input.travellers - 1 },
    );
  }

  return levers.sort((a, b) => b.estimatedSaving - a.estimatedSaving).slice(0, 5);
}
