import { addDays, nightsBetween } from '@/lib/engine/date';

// Hours between sunrise and sunset, worked out from latitude and date alone.

const RAD = Math.PI / 180;
/** The sun's centre when its upper edge touches the horizon, bent by the air (degrees). */
const HORIZON = -0.833;

export function dayOfYear(iso: string): number {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Math.round((t - Date.UTC(new Date(t).getUTCFullYear(), 0, 1)) / 86_400_000) + 1;
}

/** 0 in the polar night, 24 under the midnight sun. Within a few minutes of published tables. */
export function daylightHours(lat: number, day: number): number {
  const g = ((2 * Math.PI) / 365.25) * (day - 0.5);
  // Spencer's series for the sun's declination.
  const decl =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cos = (Math.sin(HORIZON * RAD) - Math.sin(lat * RAD) * Math.sin(decl)) / (Math.cos(lat * RAD) * Math.cos(decl));
  return cos >= 1 ? 0 : cos <= -1 ? 24 : (2 * Math.acos(cos)) / RAD / 15;
}

/** The day in the middle of a trip, which stands for the whole of it. */
export const middleOf = (start: string, end: string): string => addDays(start, Math.floor(nightsBetween(start, end) / 2));
