// A logarithmic budget slider: a step at £300 should be small and a step at
// £15,000 large. Positions map to round amounts, so dragging never lands on £1,473.

export const SLIDER_MIN = 100;
export const SLIDER_MAX = 20_000;
export const SLIDER_STEPS = 400;

const RATIO = Math.log(SLIDER_MAX / SLIDER_MIN);

const stepFor = (amount: number): number => (amount < 500 ? 5 : amount < 2_000 ? 10 : amount < 5_000 ? 50 : 100);

export function budgetAt(position: number): number {
  const amount = SLIDER_MIN * Math.exp((RATIO * position) / SLIDER_STEPS);
  const step = stepFor(amount);
  return Math.min(SLIDER_MAX, Math.max(SLIDER_MIN, Math.round(amount / step) * step));
}

/** Nearest slider position for any typed budget, clamped to the ends. */
export function positionOf(budget: number): number {
  const b = Math.min(SLIDER_MAX, Math.max(SLIDER_MIN, budget));
  return Math.round((Math.log(b / SLIDER_MIN) / RATIO) * SLIDER_STEPS);
}
