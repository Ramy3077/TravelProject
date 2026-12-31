import { formatUsd, type DisplayCurrency } from '@/lib/currency';
import { daysText } from '@/lib/verdictStyle';
import { computeMaxDays } from '@/lib/engine/afford';
import { addDays, monthOf, nightsBetween } from '@/lib/engine/date';
import { estimateTrip } from '@/lib/engine/estimate';
import type { CostRange, DataContext, EstimateResult } from '@/lib/engine/types';
import type { Weather } from './climate';
import { dayCost, type TripInput } from './compute';
import { dayOfYear, daylightHours, middleOf } from './daylight';
import type { CityFacts } from './facts';
import type { Metric } from './metrics';

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The same trip in another month: same day where there is one, and the next time it comes round. */
export function inMonth(start: string, month: number, today: string): string {
  const at = (year: number) => `${year}-${String(month).padStart(2, '0')}-${String(Math.min(28, Number(start.slice(8)))).padStart(2, '0')}`;
  const year = Number(today.slice(0, 4));
  return at(year) > today ? at(year) : at(year + 1);
}

export function hoursText(h: number): string {
  if (h >= 24) return 'no sunset';
  if (h <= 0) return 'no sunrise';
  const minutes = Math.round((h * 60) / 5) * 5;
  return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60}` : ''}`;
}

export function valueText(m: Metric, v: number, cur: DisplayCurrency): string {
  if (Number.isNaN(v)) return 'not known';
  if (m.unit === 'money') return formatUsd(v, cur);
  if (m.unit === 'hours') return hoursText(v);
  if (m.unit === 'celsius') return `${Math.round(v)}°C`;
  if (m.unit === 'km') return `${Math.round(v).toLocaleString('en-GB')} km`;
  return String(Math.round(v));
}

/** Share of the known values that `v` is below, 0 to 100. */
export function shareAbove(values: Float64Array, v: number): number {
  let above = 0;
  let known = 0;
  for (const x of values) {
    if (Number.isNaN(x)) continue;
    known++;
    if (x > v) above++;
  }
  return known ? Math.round((100 * above) / known) : 0;
}

const PART = { transport: 'Getting there', accommodation: 'The bed', food: 'Food', localTransport: 'Getting around' } as const;

/** Why the number is what it is, in a few sentences, each from the figures shown. */
export function whyThisMuch(e: EstimateResult, travellers: number, budgetUsd: number, allDays: Float64Array, cur: DisplayCurrency): string[] {
  const b = e.breakdown;
  const money = (usd: number) => formatUsd(usd, cur);
  const [name, line] = (Object.keys(PART) as (keyof typeof PART)[]).map((k) => [k, b[k]] as const).sort((x, y) => y[1].point - x[1].point)[0];
  const share = Math.round((100 * line.point) / b.total.point);
  const each = dayCost(b, e.nights, e.days, travellers);
  const cheaper = shareAbove(allDays, each.total);
  const lasts = daysText(computeMaxDays(e, budgetUsd, 'max'), computeMaxDays(e, budgetUsd, 'point'));
  const season = { off: 'off-peak, which lowers', shoulder: 'neither peak nor off-peak, which leaves', peak: 'peak season, which raises' }[e.factors.seasonality.label];
  return [
    `${PART[name]} is the biggest part, ${share}% of the total${name === 'transport' ? `: a modelled return fare for ${e.factors.distanceKm.toLocaleString('en-GB')} km` : ''}.`,
    `A day there is about ${money(each.total)} each: ${money(each.bed)} for a bed, ${money(each.food)} for food and ${money(each.around)} to get around. ${
      cheaper >= 50 ? `Days cost more in ${cheaper}% of cities.` : `Days cost less in ${100 - cheaper}% of cities.`}`,
    lasts === null ? 'The budget does not cover a single day there.' : `The budget would last ${lasts}.`,
    `We treat the month as ${season} fares and beds${e.factors.seasonality.label === 'shoulder' ? ' as they are' : ''}. That is a rule for the whole hemisphere, not a count of visitors.`,
  ];
}

export interface MonthView {
  month: number;
  total: CostRange;
  light: number;
  /** Average daily high and wet days. Null when not known. */
  warm: number | null;
  wet: number | null;
  current: boolean;
}
/** The same trip in each month of the year. */
export function yearOf(input: TripInput, cityId: string, ctx: DataContext, today: string, weather: Weather | null = null): MonthView[] {
  const nights = nightsBetween(input.startDate, input.endDate);
  const lat = ctx.getCity(cityId)!.lat;
  return MONTHS.map((_, k) => {
    const current = monthOf(input.startDate) === k + 1;
    const startDate = current ? input.startDate : inMonth(input.startDate, k + 1, today);
    const endDate = addDays(startDate, nights);
    return {
      month: k + 1,
      total: estimateTrip({ ...input, startDate, endDate, destinationCityId: cityId }, ctx).breakdown.total,
      light: daylightHours(lat, dayOfYear(middleOf(startDate, endDate))),
      warm: weather?.high[k] ?? null,
      wet: weather?.wet[k] ?? null,
      current,
    };
  });
}

/** World Heritage near a city, or why we cannot say. */
export function heritageText(facts: CityFacts, i: number): string {
  const near = facts.near[i];
  const { nearKm } = facts.heritage;
  if (!near) return 'We have no World Heritage list for this part of the world.';
  if (near.length === 0) return `No cultural World Heritage site within ${nearKm} km.`;
  const names = near.map((s) => facts.sites[s]).filter((n) => n !== null).slice(0, 3);
  const more = near.length - names.length;
  return `${near.length} cultural World Heritage ${near.length === 1 ? 'site' : 'sites'} within ${nearKm} km: ${names.join('; ')}${more > 0 ? ` and ${more} more` : ''}.`;
}
