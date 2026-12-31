import type { Confidence, CostRange, EstimateResult, LivingCostLine, Verdict } from '@/lib/engine/types';

// Shared wording and map colours, so a verdict reads the same in both views.

export const VERDICT_LABELS: Record<Verdict, string> = {
  fits: 'It fits',
  might: 'It might fit',
  unlikely: 'It probably won’t fit',
  over: 'Over budget',
};

export const VERDICT_SHORT: Record<Verdict, string> = {
  fits: 'Fits',
  might: 'Might fit',
  unlikely: 'Unlikely',
  over: 'Over budget',
};

/** The headline. Under a travel warning it says it is only about money. */
export const verdictTitle = (verdict: Verdict, warned: boolean): string => {
  const label = VERDICT_LABELS[verdict];
  return warned ? `On money alone: ${label[0].toLowerCase()}${label.slice(1)}` : label;
};

type Range = Pick<CostRange, 'min' | 'point' | 'max'>;
type Money = (usd: number) => string;

/** Every trip total is shown as this, never as one figure. */
export const rangeText = ({ min, max }: Pick<Range, 'min' | 'max'>, money: Money): string => `${money(min)} to ${money(max)}`;

/** Why it is that verdict, in one sentence. */
export function verdictReason(verdict: Verdict, { min, point, max }: Range, budget: number, money: Money): string {
  switch (verdict) {
    case 'fits': return `Even the top of the range leaves ${money(budget - max)} of your ${money(budget)}.`;
    case 'might': return max <= budget
      ? `The range is inside your ${money(budget)}, but beds here cost far more than we estimate.`
      : `Typical prices fit your ${money(budget)}, but the top of the range is ${money(max - budget)} over.`;
    case 'unlikely': return `Only cheaper than usual prices would fit your ${money(budget)}: typical ones are ${money(point - budget)} over.`;
    case 'over': return `Even the bottom of the range is ${money(min - budget)} over your ${money(budget)}.`;
  }
}

/** How long the money lasts, from the dearest prices to typical ones. */
export function daysText(sure: number | undefined, typical: number | undefined): string | null {
  if (typical === undefined) return null;
  const n = (d: number) => (d >= 60 ? '60 or more' : String(d));
  if (sure === undefined) return `up to ${n(typical)} ${typical === 1 ? 'day' : 'days'}`;
  return sure === typical ? `about ${n(sure)} ${sure === 1 ? 'day' : 'days'}` : `${sure} to ${n(typical)} days`;
}

/**
 * Checked pairwise for colour-blind separation on white (worst pair ΔE 8.0).
 * Never used alone: legend, list and card name the verdict, and over-budget
 * cities are also drawn smaller.
 */
export const VERDICT_COLOURS: Record<Verdict, string> = {
  fits: '#08704a',
  might: '#4a90e8',
  unlikely: '#f0a202',
  over: '#dc6a62',
};

export const CONFIDENCE_STYLE: Record<Confidence, { color: string; label: string }> = {
  high: { color: 'bg-green-100 text-green-800 border-green-200', label: 'High' },
  medium: { color: 'bg-yellow-100 text-yellow-800 border-yellow-200', label: 'Medium' },
  low: { color: 'bg-orange-100 text-orange-800 border-orange-200', label: 'Low' },
};

/** Said beside every total. */
export const NOT_INCLUDED = 'Not included: insurance, visas, checked bags, airport transfers and sights.';

/** How far out a bed can be. From scripts/bed-prices.json; see docs/explore.md. */
export const BED_ERROR = 'in 21 of 26 checks the typical real price was between two thirds and one and a half times ours, but in Agadir it was three times ours, and in one beach town eleven times.';

export const LINE_NAMES: Record<LivingCostLine, string> = { accommodation: 'accommodation', food: 'food', localTransport: 'getting around' };

/** Where the living costs come from, in one sentence. Shown under the breakdown in both views. */
export function livingCostNote(city: string, { worldAverageLines, dataCoverage }: EstimateResult['factors']): string {
  if (worldAverageLines.length > 0) {
    const names = new Intl.ListFormat('en-GB').format(worldAverageLines.map((l) => LINE_NAMES[l]));
    return `Rough guess: there is no local figure for ${names} in ${city}, so a world average is used.`;
  }
  return dataCoverage === 'city'
    ? `Living costs use ${city}’s own data.`
    : `No cost data for ${city}: living costs use the country’s typical figures.`;
}
