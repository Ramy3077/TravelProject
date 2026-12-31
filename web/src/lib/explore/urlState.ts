import { addDays } from '@/lib/engine/date';
import { DEFAULT_CURRENCY } from '@/lib/currency';
import { parseTrip, tripQuery, type TripParams } from '@/lib/tripLink';
import { WORLD_HEIGHT, WORLD_WIDTH } from './projection';
import { isMetricId, METRICS, type MetricId, type Range, type Ranges } from './metrics';
import { REGION_LABELS, type DataFilter, type Filters, type SortKey } from './select';

// Everything a person can change on /explore lives in the URL.

/** Map centre in world units and zoom, where 1 fits the world to the map's width. */
export interface MapView {
  x: number;
  y: number;
  z: number;
}
export const MAX_ZOOM = 40;

export interface ExploreState {
  trip: TripParams;
  filters: Filters;
  sort: SortKey;
  /** List only the first city of each country. */
  onePer: boolean;
  /** What the dots' colour shows. Null: how well the budget covers the trip. */
  layer: MetricId | null;
  /** Brushed measures, in engine units (USD). */
  ranges: Ranges;
  /** Ids of cities set aside to compare or to take to Grand Tour. */
  picks: string[];
  /** Selected city id. */
  city: string | null;
  /** Null until someone moves the map: the default framing depends on the screen. */
  view: MapView | null;
}

export const LONDON_ID = '1826645935';
export const MAX_PICKS = 6;
export const SIZE_OPTIONS = [0, 500_000, 1_000_000, 5_000_000];
const LETTERS = 'cfto'; // fits, might, unlikely, over. The letters are those of the first verdicts, so old links still work.
export const ALL_VERDICTS: Filters['verdicts'] = [true, true, true, true];

/** Links made before there were measures to rank by. */
const LEGACY_SORT: Record<string, SortKey | undefined> = Object.assign(Object.create(null), { cheapest: 'total', nearest: 'km' });

export function parseExplore(p: { get(key: string): string | null }, today: string): ExploreState {
  const t = parseTrip(p);
  const start = t.start ?? addDays(today, 45);
  const show = p.get('show');
  const region = p.get('region') ?? '';
  const size = Number(p.get('size'));
  const data = p.get('data');
  const safe = p.get('safe');
  const sort = LEGACY_SORT[p.get('sort') ?? ''] ?? p.get('sort');
  const layer = p.get('colour');
  return {
    trip: {
      from: t.from ?? LONDON_ID,
      start,
      end: t.end ?? addDays(start, 5),
      people: t.people ?? 2,
      style: t.style ?? 'balanced',
      budget: t.budget ?? 1500,
      cur: t.cur ?? DEFAULT_CURRENCY,
    },
    filters: {
      verdicts: show === null ? ALL_VERDICTS : ([...LETTERS].map((l) => show.includes(l)) as unknown as Filters['verdicts']),
      region: Object.hasOwn(REGION_LABELS, region) ? region : '',
      minPopulation: SIZE_OPTIONS.includes(size) ? size : 0,
      data: data === 'solid' || data === 'city' || data === 'checked' ? (data satisfies DataFilter) : 'all',
      search: (p.get('q') ?? '').slice(0, 60),
      safe: safe === 'any' || safe === 'parts' ? safe : 'clear',
    },
    sort: sort === 'overlooked' || isMetricId(sort) ? sort : 'fit',
    onePer: p.get('one') === '1',
    layer: isMetricId(layer) ? layer : null,
    ranges: parseRanges(p.get('range')),
    picks: parsePicks(p.get('with')),
    city: p.get('city')?.match(/^[\w-]{1,32}$/)?.[0] ?? null,
    view: parseView(p.get('view')),
  };
}

const parsePicks = (s: string | null): string[] =>
  [...new Set((s ?? '').split('.').filter((id) => /^\d{6,12}$/.test(id)))].slice(0, MAX_PICKS);

/** "day_10_40~light__9": measure, low end, high end. An empty end is open. */
function parseRanges(s: string | null): Ranges {
  const out: Ranges = {};
  for (const part of (s ?? '').split('~')) {
    const [id, lo, hi, extra] = part.split('_');
    if (!isMetricId(id) || lo === undefined || hi === undefined || extra !== undefined) continue;
    const range: Range = [lo === '' ? null : Number(lo), hi === '' ? null : Number(hi)];
    if (range.some((v) => v !== null && !Number.isFinite(v)) || (range[0] === null && range[1] === null)) continue;
    if (range[0] !== null && range[1] !== null && range[0] > range[1]) continue;
    out[id] = range;
  }
  return out;
}
const rangeText = (ranges: Ranges): string =>
  METRICS.filter((m) => ranges[m.id]).map((m) => [m.id, ...ranges[m.id]!.map((v) => v ?? '')].join('_')).join('~');

function parseView(s: string | null): MapView | null {
  const parts = s?.split(',').map(Number);
  if (parts?.length !== 3 || !parts.every(Number.isFinite)) return null;
  const [x, y, z] = parts;
  if (x < 0 || x > WORLD_WIDTH || y < 0 || y > WORLD_HEIGHT || z < 1 || z > MAX_ZOOM) return null;
  return { x, y, z };
}

/** Trip inputs are always written; everything else only when it differs from the default. */
export function exploreQuery(s: ExploreState): string {
  const q = tripQuery(s.trip);
  const f = s.filters;
  if (f.verdicts.includes(false)) q.set('show', [...LETTERS].filter((_, i) => f.verdicts[i]).join(''));
  if (f.region) q.set('region', f.region);
  if (f.minPopulation) q.set('size', String(f.minPopulation));
  if (f.data !== 'all') q.set('data', f.data);
  if (f.search) q.set('q', f.search);
  if (f.safe !== 'clear') q.set('safe', f.safe);
  if (s.sort !== 'fit') q.set('sort', s.sort);
  if (s.onePer) q.set('one', '1');
  if (s.layer) q.set('colour', s.layer);
  const ranges = rangeText(s.ranges);
  if (ranges) q.set('range', ranges);
  if (s.picks.length) q.set('with', s.picks.join('.'));
  if (s.city) q.set('city', s.city);
  if (s.view) q.set('view', [s.view.x.toFixed(2), s.view.y.toFixed(2), s.view.z.toFixed(2)].join(','));
  return q.toString();
}
