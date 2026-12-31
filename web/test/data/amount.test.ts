import { describe, expect, it } from 'vitest';
import { amountProblem, maxBudget, parseAmount } from '@/lib/currency';

describe('typed budgets', () => {
  it.each([['1500', 1500], ['1,500', 1500], [' £1 500 ', 1500], ['1500 €', 1500], ['1e3', 1000], ['99.50', 99.5], ['2500.', 2500], ['1.500', 1500], ['1.500,50 €', 1500.5], ['1500,50', 1500.5], ['1,500.50', 1500.5], ['1,234,567', 1234567], ['12.345.678', 12345678]])('reads %s', (text, n) => {
    expect(parseAmount(text)).toBe(n);
  });
  it.each(['-5', '1e', '1-500', '1.2.3', 'abc', '12abc', 'Infinity', '0x10', ''])('does not guess at %s', (text) => {
    expect(parseAmount(text)).toBeNaN();
  });
  it('says what is wrong, but not about an empty box', () => {
    expect(amountProblem('1e3', 'GBP')).toBeNull();
    expect(amountProblem('', 'GBP')).toBeNull();
    expect(amountProblem('-5', 'GBP')).toMatch(/above zero/);
    expect(amountProblem('0', 'GBP')).toMatch(/above zero/);
    expect(amountProblem('1e99', 'EUR')).toContain(maxBudget('EUR').toLocaleString('en-GB'));
  });
});
