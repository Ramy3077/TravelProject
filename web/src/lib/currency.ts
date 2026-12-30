// Display-boundary currency conversion. The engine, API and dataset are all in
// USD; this module converts at the edges only (budget input, rendered figures).
import metaJson from '@/lib/data/generated/meta.json';
import { MAX_BUDGET } from '@/lib/limits';

export type DisplayCurrency = 'GBP' | 'USD' | 'EUR';
export const CURRENCIES: DisplayCurrency[] = ['GBP', 'USD', 'EUR'];
export const DEFAULT_CURRENCY: DisplayCurrency = 'GBP';

const SYMBOLS: Record<DisplayCurrency, string> = { GBP: '£', USD: '$', EUR: '€' };

export interface FxTable {
  asOf: string;
  rates: Record<DisplayCurrency, number>;
}

export const FX: FxTable = (metaJson as unknown as { fx: FxTable }).fx;

export const symbolOf = (c: DisplayCurrency): string => SYMBOLS[c];

/** USD (engine units) to the display currency. */
export function fromUsd(usd: number, c: DisplayCurrency, fx: FxTable = FX): number {
  return usd * fx.rates[c];
}

/** Display currency to USD (engine units). */
export function toUsd(amount: number, c: DisplayCurrency, fx: FxTable = FX): number {
  return amount / fx.rates[c];
}

/** Convert between two display currencies, rounded to whole units. */
export function convert(amount: number, from: DisplayCurrency, to: DisplayCurrency, fx: FxTable = FX): number {
  return Math.round(fromUsd(toUsd(amount, from, fx), to, fx));
}

/** The largest budget the API accepts, in whole units of a display currency. */
export function maxBudget(c: DisplayCurrency, fx: FxTable = FX): number {
  return Math.floor(fromUsd(MAX_BUDGET, c, fx));
}

/** A typed amount both views can judge: at least a penny, at most what the API accepts. */
export function isBudget(amount: number, c: DisplayCurrency): boolean {
  return amount >= 0.01 && amount <= maxBudget(c);
}

/** A budget carried over to another currency, kept within its limits. */
export function convertBudget(amount: number, from: DisplayCurrency, to: DisplayCurrency): number {
  return Math.min(maxBudget(to), Math.max(1, convert(amount, from, to)));
}

/** Format a USD engine figure in the display currency, whole units. */
export function formatUsd(usd: number, c: DisplayCurrency, fx: FxTable = FX): string {
  return `${SYMBOLS[c]}${Math.round(fromUsd(usd, c, fx)).toLocaleString('en-GB')}`;
}
