import { z } from 'zod';
import { nightsBetween } from '@/lib/engine/date';
import { MAX_BUDGET, MAX_NIGHTS, MAX_START, MAX_TRAVELLERS } from '@/lib/limits';

export const tierSchema = z.enum(['budget', 'balanced', 'comfort'], {
  error: 'Travel style must be budget, balanced or comfort',
});

const cityId = (label: string) => z.string({ error: `${label} is required` }).min(1).max(32);
const isoDate = (field: string) => z.iso.date({ error: `${field} must be a real date, YYYY-MM-DD` });
const TRAVELLERS_MESSAGE = `Travellers must be a whole number from 1 to ${MAX_TRAVELLERS}`;

// The messages are ours rather than zod's defaults: the UI shows the first one
// to the user, and default wording changes between zod majors.

/** Base shape (a ZodObject, so it can be `.extend()`-ed for the afford schema). */
export const estimateInputObject = z.object({
  originCityId: cityId('Origin'),
  destinationCityId: cityId('Destination'),
  startDate: isoDate('startDate').refine((d) => d <= MAX_START, 'The trip must start before 2100'),
  endDate: isoDate('endDate'),
  travellers: z.int({ error: TRAVELLERS_MESSAGE }).min(1, TRAVELLERS_MESSAGE).max(MAX_TRAVELLERS, TRAVELLERS_MESSAGE),
  tier: tierSchema,
  currency: z.literal('USD').optional(),
});

// Cross-field rules shared by estimate + afford. ISO dates compare correctly as
// strings, so endDate > startDate is a safe lexicographic check.
function applyTripRules<T extends z.ZodType<z.infer<typeof estimateInputObject>>>(schema: T): T {
  return schema.superRefine((data, ctx) => {
    if (data.originCityId === data.destinationCityId) {
      ctx.addIssue({
        code: 'custom',
        message: 'Origin and destination must be different',
        path: ['destinationCityId'],
      });
    }
    if (data.endDate <= data.startDate) {
      ctx.addIssue({
        code: 'custom',
        message: 'End date must be after start date',
        path: ['endDate'],
      });
      return;
    }
    const nights = nightsBetween(data.startDate, data.endDate);
    if (nights > MAX_NIGHTS) {
      ctx.addIssue({
        code: 'custom',
        message: `Trip cannot exceed ${MAX_NIGHTS} nights`,
        path: ['endDate'],
      });
    }
  });
}

export const estimateInputSchema = applyTripRules(estimateInputObject);

export const affordInputSchema = applyTripRules(
  estimateInputObject.extend({
    budget: z
      .number({ error: 'Budget must be a number' })
      .positive('Budget must be more than zero')
      .max(MAX_BUDGET, `Budget cannot exceed ${MAX_BUDGET.toLocaleString('en-GB')}`),
  }),
);

export const citiesQuerySchema = z.object({
  q: z.string().min(2).max(100),
});

export type EstimateRequest = z.infer<typeof estimateInputSchema>;
export type AffordRequest = z.infer<typeof affordInputSchema>;
