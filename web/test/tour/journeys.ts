import journeysJson from '../../scripts/journey-times.json';
import { repository } from '@/lib/data/repository';
import { TOUR_GEO, overlandKm } from '@/lib/tour/problem';

/** A published journey time beside the overland distance the model uses. */
export interface Journey {
  mode: 'train' | 'coach';
  set: 'calibration' | 'held-out';
  name: string;
  from: string;
  to: string;
  km: number;
  /** Median of the times quoted, one per site. */
  hours: number;
}

const node = (place: string): number => {
  const [name, iso2] = place.split('|');
  const i = TOUR_GEO.id.findIndex((id) => {
    const c = repository.getCity(id);
    return c?.name === name && c.iso2 === iso2;
  });
  if (i < 0) throw new Error(`Unknown city ${place}`);
  return i;
};
export function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
}
const toHours = (hmm: string): number => {
  const [h, m] = hmm.split(':').map(Number);
  return h + m / 60;
};

export const JOURNEYS: Journey[] = journeysJson.journeys.map((j) => ({
  mode: j.mode as Journey['mode'],
  set: j.set as Journey['set'],
  name: `${j.from.split('|')[0]} to ${j.to.split('|')[0]}`,
  from: j.from.split('|')[1],
  to: j.to.split('|')[1],
  km: overlandKm(TOUR_GEO, node(j.from), node(j.to)),
  hours: median(Object.values(j.quoted as unknown as Record<string, string>).map(toHours)),
}));

export interface ErrorSummary { routes: number; meanMinutes: number; meanPct: number; biasPct: number; worstPct: number }

/** Bias below zero means the model is too fast. */
export function errorOf(set: readonly Journey[], predict: (j: Journey) => number): ErrorSummary {
  const off = set.map((j) => predict(j) - j.hours);
  const share = set.map((j, i) => off[i] / j.hours);
  const mean = (a: number[]) => a.reduce((n, x) => n + x, 0) / a.length;
  return {
    routes: set.length,
    meanMinutes: 60 * mean(off.map(Math.abs)),
    meanPct: 100 * mean(share.map(Math.abs)),
    biasPct: 100 * mean(share),
    worstPct: 100 * share.reduce((w, x) => (Math.abs(x) > Math.abs(w) ? x : w), 0),
  };
}
