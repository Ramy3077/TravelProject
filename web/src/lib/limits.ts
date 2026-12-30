/** Trip limits shared by the API validation and the forms. */
export const MAX_NIGHTS = 30;
export const MAX_TRAVELLERS = 8;
/** In USD, the engine's currency. For an amount someone typed, use `isBudget` in currency.ts. */
export const MAX_BUDGET = 10_000_000;
/** Trips start inside this range: the engine's dates are four-digit years. */
export const MIN_START = '2020-01-01';
export const MAX_START = '2099-12-31';
