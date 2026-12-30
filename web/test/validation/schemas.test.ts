import { describe, expect, it } from 'vitest';
import { affordInputSchema, citiesQuerySchema, estimateInputSchema } from '@/lib/validation/schemas';
import { errorResponse } from '@/lib/http/errors';

// Pins the public validation contract (what is accepted, which field is blamed,
// and the messages we wrote ourselves). Written against zod 3 and kept passing
// across the move to zod 4, so a future major bump can be checked the same way.

const VALID = {
  originCityId: 'a',
  destinationCityId: 'b',
  startDate: '2026-08-01',
  endDate: '2026-08-08',
  travellers: 2,
  tier: 'balanced',
  budget: 1500,
};

async function fieldsFor(body: unknown): Promise<Record<string, string>> {
  try {
    affordInputSchema.parse(body);
  } catch (err) {
    const res = errorResponse(err);
    expect(res.status).toBe(400);
    return (await res.json()).fields;
  }
  return {};
}

describe('trip validation contract', () => {
  it('accepts a valid trip, returns it unchanged and strips unknown keys', () => {
    expect(affordInputSchema.parse(VALID)).toEqual(VALID);
    expect(affordInputSchema.parse({ ...VALID, surprise: 1 })).toEqual(VALID);
  });

  it.each([
    ['originCityId', ''],
    ['originCityId', 'x'.repeat(33)],
    ['destinationCityId', undefined],
    ['startDate', '01/08/2026'],
    ['startDate', '2026-07-32'],
    ['endDate', '2026-13-45'],
    ['travellers', 0],
    ['travellers', 9],
    ['travellers', 1.5],
    ['travellers', '2'],
    ['tier', 'luxury'],
    ['currency', 'GBP'],
    ['budget', 0],
    ['budget', -5],
    ['budget', 10_000_001],
    ['budget', Number.NaN],
    ['budget', undefined],
  ])('rejects a bad %s (%s) and names only that field', async (field, value) => {
    expect(Object.keys(await fieldsFor({ ...VALID, [field]: value }))).toEqual([field]);
  });

  it('keeps our own cross-field messages', async () => {
    expect(await fieldsFor({ ...VALID, destinationCityId: 'a' })).toEqual({
      destinationCityId: 'Origin and destination must be different',
    });
    expect(await fieldsFor({ ...VALID, endDate: VALID.startDate })).toEqual({
      endDate: 'End date must be after start date',
    });
    expect(await fieldsFor({ ...VALID, endDate: '2026-09-01' })).toEqual({
      endDate: 'Trip cannot exceed 30 nights',
    });
  });

  it('rejects years whose shifted dates would need five digits', async () => {
    expect(await fieldsFor({ ...VALID, startDate: '9999-12-20', endDate: '9999-12-30' })).toEqual({
      startDate: 'The trip must start before 2100',
    });
  });

  it('never shows zod default wording for a missing or malformed field', async () => {
    for (const field of ['originCityId', 'destinationCityId', 'startDate', 'endDate', 'travellers', 'tier', 'budget']) {
      const message = (await fieldsFor({ ...VALID, [field]: undefined }))[field];
      expect(message, field).not.toMatch(/invalid input|expected|received|^required$/i);
    }
  });

  it('accepts exactly 30 nights and applies the same rules to estimates', () => {
    expect(affordInputSchema.safeParse({ ...VALID, endDate: '2026-08-31' }).success).toBe(true);
    expect(estimateInputSchema.safeParse({ ...VALID, endDate: VALID.startDate }).success).toBe(false);
  });

  it('limits the city query to 2–100 characters', () => {
    expect(citiesQuerySchema.safeParse({ q: 'l' }).success).toBe(false);
    expect(citiesQuerySchema.safeParse({ q: 'lo' }).success).toBe(true);
    expect(citiesQuerySchema.safeParse({ q: 'x'.repeat(101) }).success).toBe(false);
  });
});
