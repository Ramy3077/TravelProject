import { addDays } from '@/lib/engine/date';
import { convert, convertBudget, toUsd } from '@/lib/currency';
import type { TripParams } from '@/lib/tripLink';
import { inMonth } from './cityView';
import { WARM_AND_DRY } from './metrics';
import type { Filters } from './select';
import { ALL_VERDICTS, type ExploreState } from './urlState';

// Ways in: questions people really ask, each just a setting of the same controls.

const OPEN: Filters = { verdicts: ALL_VERDICTS, region: '', minPopulation: 0, data: 'all', search: '' };
const WITHIN: Filters['verdicts'] = [true, true, false, false];

export interface Question {
  ask: string;
  /** Needs weather data, so it is only asked once we have some. */
  weather?: true;
  answer: (s: ExploreState, today: string) => Partial<ExploreState>;
}

export const QUESTIONS: readonly Question[] = [
  {
    ask: '£400, on my own, in February',
    answer: (s, today) => {
      const start = inMonth('2000-01-12', 2, today);
      return {
        trip: { ...s.trip, start, end: addDays(start, 4), people: 1, style: 'budget', budget: convert(400, 'GBP', s.trip.cur) },
        filters: { ...OPEN, verdicts: WITHIN, data: 'checked' }, ranges: {}, sort: 'fit', onePer: true, layer: 'warm',
      };
    },
  },
  {
    ask: 'Ten warm, dry days in May for two',
    weather: true,
    answer: (s, today) => {
      const start = inMonth('2000-01-10', 5, today);
      return {
        trip: { ...s.trip, start, end: addDays(start, 10), people: 2 },
        filters: { ...OPEN, verdicts: WITHIN, data: 'checked' }, ranges: WARM_AND_DRY, sort: 'total', onePer: true, layer: 'warm',
      };
    },
  },
  {
    ask: 'Somewhere cheap I would never have thought of',
    answer: () => ({ filters: { ...OPEN, verdicts: WITHIN, data: 'checked' }, ranges: {}, sort: 'overlooked', onePer: true, layer: null }),
  },
  {
    ask: 'Old towns where days are cheap',
    answer: (s) => ({
      filters: { ...OPEN, verdicts: WITHIN, data: 'checked' },
      ranges: { sites: [2, null], day: [null, toUsd(convert(60, 'GBP', s.trip.cur), s.trip.cur)] },
      sort: 'sites', onePer: false, layer: 'sites',
    }),
  },
  {
    ask: 'The longest days I can afford in June',
    answer: (s, today) => {
      const start = inMonth('2000-01-14', 6, today);
      const nights = Math.round((Date.parse(s.trip.end) - Date.parse(s.trip.start)) / 86_400_000);
      return {
        trip: { ...s.trip, start, end: addDays(start, nights) },
        filters: { ...OPEN, verdicts: WITHIN, data: 'checked' }, ranges: {}, sort: 'light', onePer: true, layer: 'light',
      };
    },
  },
];

/** The trip as it was when a question was asked, and as the question left it. */
export interface Asked {
  own: TripParams;
  set: TripParams;
}

/**
 * The trip someone chose, without what the last question changed. Otherwise "£400, on my own"
 * leaves its money and style behind, and every question after it finds nothing.
 * Anything changed by hand since then is theirs, and stays.
 */
export function ownTrip(trip: TripParams, asked: Asked | null): TripParams {
  if (!asked) return trip;
  const { own, set } = asked;
  const sameDates = trip.start === set.start && trip.end === set.end;
  const sameMoney = trip.budget === (trip.cur === set.cur ? set.budget : convertBudget(set.budget, set.cur, trip.cur));
  return {
    ...trip,
    ...(sameDates && { start: own.start, end: own.end }),
    ...(trip.people === set.people && { people: own.people }),
    ...(trip.style === set.style && { style: own.style }),
    ...(sameMoney && { budget: trip.cur === own.cur ? own.budget : convertBudget(own.budget, own.cur, trip.cur) }),
  };
}
