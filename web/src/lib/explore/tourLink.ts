import { nightsBetween } from '@/lib/engine/date';
import { haversineKm } from '@/lib/engine/distance';
import type { CityRecord } from '@/lib/engine/types';
import { NO_BENDS } from '@/lib/tour/types';
import { MAX_DAYS, MIN_DAYS, parseTour, tourQuery } from '@/lib/tour/urlState';
import { tripQuery, type TripParams } from '@/lib/tripLink';

/** Farther than this from every other stop and no journey over land of a day or less will reach it. */
const OVERLAND_KM = 700;

/**
 * Grand Tour with this trip's budget, dates, people and style, and these cities as must-sees.
 * The pace is quick when the days would not otherwise go round, and flights between
 * stops are allowed when a city is out on its own.
 */
export function grandTourHref(trip: TripParams, stops: readonly CityRecord[], today: string): string {
  const nights = nightsBetween(trip.start, trip.end);
  const base = parseTour(tripQuery(trip), today);
  const alone = stops.length > 1 && stops.some((a) => stops.every((b) => a === b || haversineKm(a.lat, a.lon, b.lat, b.lon) > OVERLAND_KM));
  return `/tour?${tourQuery({
    ...base,
    days: Math.min(MAX_DAYS, Math.max(MIN_DAYS, nights + 1)),
    pace: nights < 2 * stops.length ? 'quick' : base.pace,
    fly: alone,
    bends: { ...NO_BENDS, pins: stops.map((c) => c.id) },
  })}`;
}
