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

/**
 * What was typed, as a number: "£1,500", "1 500", "1.500,50" and "1e3" all count.
 * NaN for anything else. Three digits after a mark are thousands, since no
 * currency here has three decimals; one or two after a last comma are cents.
 */
export function parseAmount(text: string): number {
  const bare = text.trim().replace(/^[£$€]|[£$€]$/g, '').replace(/\s/g, '')
    .replace(/^\d{1,3}(\.\d{3})+(?=,\d{1,2}$|$)/, (whole) => whole.replaceAll('.', ''))
    .replace(/^(\d+),(\d{1,2})$/, '$1.$2')
    .replaceAll(',', '');
  return /^(\d+\.?\d*|\.\d+)(e\d+)?$/i.test(bare) ? Number(bare) : NaN;
}

/** What to tell someone whose typed budget cannot be used, or null if it can (or the box is empty). */
export function amountProblem(text: string, c: DisplayCurrency): string | null {
  const n = parseAmount(text);
  if (!text.trim() || isBudget(n, c)) return null;
  return n > maxBudget(c) ? `The most this can plan for is ${SYMBOLS[c]}${maxBudget(c).toLocaleString('en-GB')}.` : 'Enter an amount above zero, such as 1,500.';
}

/** A budget carried over to another currency, kept within its limits. */
export function convertBudget(amount: number, from: DisplayCurrency, to: DisplayCurrency): number {
  return Math.min(maxBudget(to), Math.max(1, convert(amount, from, to)));
}

/** Format a USD engine figure in the display currency, whole units. */
export function formatUsd(usd: number, c: DisplayCurrency, fx: FxTable = FX): string {
  return `${SYMBOLS[c]}${Math.round(fromUsd(usd, c, fx)).toLocaleString('en-GB')}`;
}
