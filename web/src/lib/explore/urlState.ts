import { addDays } from '@/lib/engine/date';
import { DEFAULT_CURRENCY } from '@/lib/currency';
import { parseTrip, tripQuery, type TripParams } from '@/lib/tripLink';
import { WORLD_HEIGHT, WORLD_WIDTH } from './projection';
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
  /** Selected city id. */
  city: string | null;
  /** Null until someone moves the map: the default framing depends on the screen. */
  view: MapView | null;
}

export const LONDON_ID = '1826645935';
export const SIZE_OPTIONS = [0, 500_000, 1_000_000, 5_000_000];
const LETTERS = 'cfto'; // comfortable, feasible, tight, over
export const ALL_VERDICTS: Filters['verdicts'] = [true, true, true, true];

export function parseExplore(p: { get(key: string): string | null }, today: string): ExploreState {
  const t = parseTrip(p);
  const start = t.start ?? addDays(today, 45);
  const show = p.get('show');
  const region = p.get('region') ?? '';
  const size = Number(p.get('size'));
  const data = p.get('data');
  const sort = p.get('sort');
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
      data: data === 'solid' || data === 'city' ? (data satisfies DataFilter) : 'all',
      search: (p.get('q') ?? '').slice(0, 60),
    },
    sort: sort === 'cheapest' || sort === 'nearest' ? sort : 'fit',
    city: p.get('city')?.match(/^[\w-]{1,32}$/)?.[0] ?? null,
    view: parseView(p.get('view')),
  };
}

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
  if (s.sort !== 'fit') q.set('sort', s.sort);
  if (s.city) q.set('city', s.city);
  if (s.view) q.set('view', [s.view.x.toFixed(2), s.view.y.toFixed(2), s.view.z.toFixed(2)].join(','));
  return q.toString();
}
