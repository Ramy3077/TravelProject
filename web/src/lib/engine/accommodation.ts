import { rangeFrom } from './money';
import { TIERS } from './tiers';
import type { Confidence, CostRange, CostRecord, Tier } from './types';

/**
 * From rent to the price of a room for a night.
 *
 * The source has no nightly prices, only monthly rent; `accLow` and `accMid` are that rent / 30 (see
 * build-dataset.ts). Rooms cost far more than that where rent is low, since cleaning, booking fees and
 * empty nights cost much the same everywhere, and less than that in proportion where rent is high. So
 * the price rises more slowly than rent: 8 × rent^0.8, in USD. The old flat 2.5 × rent came to about half
 * the real price.
 *
 * Fitted to the first ten Booking.com results in 11 cities (scripts/bed-prices.json, set "fit"), for the
 * middle of the ten against `accMid` and the second cheapest against `accLow`. For half the cities the
 * estimate is within about 14%. In the eight cities kept apart ("second") it is within about 24% for the
 * middle and 33% for the cheap end, but Agadir came out at a third of the real price, Singapore 1.7 times
 * it, and Burgas in May, a beach town, at a tenth. The curve was chosen after that set was seen (a straight
 * line did as well on the first), so it is not a blind test.
 */
export const BED = {
  scale: 8,
  power: 0.8,
  /** USD. Out of season aside, no city we looked at had a second-cheapest room for two under 30. */
  leastNight: 30,
  /** Eight in ten of the prices we looked at fall in this band around the estimate. */
  low: 0.65,
  high: 1.6,
} as const;

/** A room for one or two for one night, before season and comfort. */
export const nightlyRoom = (rentPerDay: number): number => Math.max(BED.leastNight, BED.scale * rentPerDay ** BED.power);

/**
 * Accommodation cost: a private room for every two travellers. `budget` is the cheap end of what is on
 * offer, `balanced` the middle, `comfort` 1.6 times the middle. A hostel bed can cost far less.
 *
 * Never better than medium confidence, however good the rent figure: the step from rent to a room is ours.
 */
export function estimateAccommodation(
  cost: CostRecord,
  nights: number,
  travellers: number,
  tier: Tier,
  seasonMultiplier: number,
  confidence: Confidence,
): CostRange {
  const cfg = TIERS[tier];
  const nightly = nightlyRoom((cfg.accomKey === 'accLow' ? cost.accLow : cost.accMid) ?? 0);
  const rooms = Math.max(1, Math.ceil(travellers / 2));
  const point = nightly * cfg.accomFactor * nights * rooms * seasonMultiplier;
  return rangeFrom(point, BED.low, BED.high, confidence === 'high' ? 'medium' : confidence);
}
