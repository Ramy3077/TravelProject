'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search } from 'lucide-react';
import { SiteHeader } from '@/components/site-header';
import { FX, convertBudget, toUsd, type DisplayCurrency } from '@/lib/currency';
import type { City } from '@/lib/api/tripApi';
import { VERDICTS, verdictCodes, type TripInput } from '@/lib/explore/compute';
import type { Scene } from '@/lib/explore/renderer';
import { REGION_LABELS, baseOrder, countVerdicts, filterMask, rank, type DataFilter, type Filters, type SortKey } from '@/lib/explore/select';
import { ALL_VERDICTS, SIZE_OPTIONS, exploreQuery, parseExplore, type ExploreState, type MapView } from '@/lib/explore/urlState';
import { tripQuery, type TripParams } from '@/lib/tripLink';
import { VERDICT_SHORT } from '@/lib/verdictStyle';
import { BudgetBar } from './budget-bar';
import { CityCard } from './city-card';
import { Mark } from './mark';
import { ResultList } from './result-list';
import { TripFields } from './trip-fields';
import { useEstimates } from './use-estimates';
import { useSettled } from './use-settled';
import { WorldMap } from './world-map';

const PAGE = 50;
const EMPTY = new Uint8Array(0);
const select = 'h-11 min-w-0 w-full px-2 text-sm bg-input-background border border-border rounded-lg';

interface ExploreAppProps {
  today: string;
  initialOrigin: City;
  /** An origin id from the URL that is not in the dataset, to be replaced by `initialOrigin`. */
  unknownOrigin: string | null;
}

export function ExploreApp({ today, initialOrigin, unknownOrigin }: ExploreAppProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [state, setState] = useState<ExploreState>(() => {
    const s = parseExplore(searchParams, today);
    return s.trip.from === unknownOrigin ? { ...s, trip: { ...s.trip, from: initialOrigin.id } } : s;
  });
  const [limit, setLimit] = useState(PAGE);
  const [pickedOnMap, setPickedOnMap] = useState(true);
  const { trip, filters, sort } = state;

  const patch = useCallback((p: Partial<ExploreState>) => setState((s) => ({ ...s, ...p })), []);
  const patchTrip = useCallback((p: Partial<TripParams>) => setState((s) => ({ ...s, trip: { ...s.trip, ...p } })), []);
  const patchFilters = useCallback((p: Partial<Filters>) => {
    setLimit(PAGE);
    setState((s) => ({ ...s, filters: { ...s.filters, ...p } }));
  }, []);

  // Keep the address bar in step. Debounced: browsers cap how often it may change.
  const query = exploreQuery(state);
  useEffect(() => {
    const timer = setTimeout(() => window.history.replaceState(null, '', `/explore?${query}`), 200);
    return () => clearTimeout(timer);
  }, [query]);

  const input: TripInput = useMemo(
    () => ({ originCityId: trip.from, startDate: trip.start, endDate: trip.end, travellers: trip.people, tier: trip.style }),
    [trip.from, trip.start, trip.end, trip.people, trip.style],
  );
  const { dataset, computed, failed, retry } = useEstimates(input);
  const cities = dataset?.cities;
  const estimates = computed?.estimates;

  const budgetUsd = toUsd(trip.budget, trip.cur);
  const codes = useMemo(() => (estimates ? verdictCodes(estimates.point, budgetUsd) : EMPTY), [estimates, budgetUsd]);
  const { region, minPopulation, data, search } = filters;
  const mask = useMemo(
    () => (cities && estimates ? filterMask(cities, estimates.basis, { region, minPopulation, data, search }) : EMPTY),
    [cities, estimates, region, minPopulation, data, search],
  );
  const counts = useMemo(() => countVerdicts(codes, mask), [codes, mask]);
  const selected = dataset?.indexById.get(state.city ?? '') ?? -1;
  const origin = dataset?.indexById.get(computed?.input.originCityId ?? '') ?? -1;

  const scene: Scene | null = useMemo(
    () => (cities && estimates ? { cities, codes, basis: estimates.basis, mask, verdicts: filters.verdicts, origin, selected } : null),
    [cities, estimates, codes, mask, filters.verdicts, origin, selected],
  );

  // The map follows every slider step. The list waits for a pause: re-rendering its
  // rows on each step costs a slow phone more than redrawing the map does.
  const listBudget = useSettled(budgetUsd, 120);
  const listCodes = useMemo(() => (estimates ? verdictCodes(estimates.point, listBudget) : EMPTY), [estimates, listBudget]);
  const order = useMemo(() => (estimates ? baseOrder(estimates, sort) : new Uint32Array(0)), [estimates, sort]);
  const ids = useMemo(
    () => (rank(order, listCodes, mask, filters.verdicts, sort, limit)),
    [order, listCodes, mask, filters.verdicts, sort, limit],
  );
  const shown = useMemo(
    () => countVerdicts(listCodes, mask).reduce((sum, n, i) => sum + (filters.verdicts[i] ? n : 0), 0),
    [listCodes, mask, filters.verdicts],
  );

  const tripBase = `/?${tripQuery(trip)}`;
  const hrefFor = useCallback((id: string) => `${tripBase}&to=${id}`, [tripBase]);
  const pick = useCallback((i: number) => {
    setState((s) => ({ ...s, city: i >= 0 && cities ? cities[i].id : null }));
  }, [cities]);
  const pickOnMap = useCallback((i: number) => { setPickedOnMap(true); pick(i); }, [pick]);
  const pickInList = useCallback((i: number) => { setPickedOnMap(false); pick(i); }, [pick]);
  const showMore = useCallback(() => setLimit((n) => n + PAGE), []);
  const onView = useCallback((view: MapView | null) => patch({ view }), [patch]);
  const canOpen = selected >= 0 && selected !== origin;
  const open = useCallback(() => {
    if (canOpen && state.city) router.push(hrefFor(state.city));
  }, [canOpen, state.city, hrefFor, router]);

  const originCity: City | null = cities
    ? cities[dataset.indexById.get(trip.from) ?? -1] ?? initialOrigin
    : trip.from === initialOrigin.id ? initialOrigin : null;

  const selectedCity = selected >= 0 && cities ? cities[selected] : null;
  const card = selectedCity && dataset && computed && canOpen && (
    <CityCard
      city={selectedCity} input={computed.input} budgetUsd={budgetUsd} currency={trip.cur}
      ctx={dataset.ctx} href={hrefFor(selectedCity.id)} onClose={() => pick(-1)}
    />
  );

  const changeCurrency = (cur: DisplayCurrency) => patchTrip({ cur, budget: convertBudget(trip.budget, trip.cur, cur) });
  const tripUrl = state.city ? hrefFor(state.city) : tripBase;
  const filtered = Boolean(region || minPopulation || search) || data !== 'all' || filters.verdicts.includes(false);

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader
        current="explore" title="Where Can I Afford?" subtitle="Every city, coloured by how well your budget covers the trip."
        tripHref={tripUrl}
      />
      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 py-4 flex flex-col gap-4">
        <TripFields trip={trip} origin={originCity} onChange={patchTrip} />
        <div className="sticky top-0 z-20 -mx-4 px-4 py-2 -my-2 bg-background/95 sm:-mx-6 sm:px-6 lg:static lg:m-0 lg:p-0">
          <BudgetBar
            budget={trip.budget} currency={trip.cur} affordable={estimates ? counts[0] + counts[1] : null}
            onBudget={(budget) => patchTrip({ budget })} onCurrency={changeCurrency}
          />
        </div>

        <p className="text-sm">
          <strong>Cost only.</strong> Safety, visas and whether a flight route exists are not considered. Check official travel
          advice before you choose.
        </p>

        <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_400px] gap-4">
          <section aria-label="Map" className="space-y-3">
            <div className="relative h-[52vh] min-h-80 lg:h-[max(440px,calc(100vh-28.75rem))] rounded-lg overflow-hidden bg-[#366b7f]">
              <WorldMap scene={scene} initialView={state.view} onView={onView} onSelect={pickOnMap} onOpen={open}>
                {!scene && (
                  <div role="status" className="absolute inset-0 grid place-items-center pointer-events-none">
                    <div className="bg-card/95 border border-border rounded-lg px-4 py-3 text-sm pointer-events-auto">
                      {failed ? (
                        <>
                          Could not load the city data.{' '}
                          <button type="button" onClick={retry} className="underline underline-offset-4">Try again</button>
                        </>
                      ) : (
                        'Pricing every city…'
                      )}
                    </div>
                  </div>
                )}
                {card && <div className="hidden lg:block absolute left-3 bottom-3 w-96">{card}</div>}
              </WorldMap>
            </div>
            {card && pickedOnMap && <div className="lg:hidden">{card}</div>}
            <Legend counts={counts} verdicts={filters.verdicts} onChange={(verdicts) => patchFilters({ verdicts })} />
          </section>

          <section aria-label="Ranked list" className="bg-card border border-border rounded-lg lg:relative">
            <div className="lg:absolute lg:inset-0 flex flex-col">
              <div className="p-3 border-b border-border space-y-2">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
                  <input
                    type="search" aria-label="Find a city or country" placeholder="Find a city or country" maxLength={60}
                    value={search} onChange={(e) => patchFilters({ search: e.target.value })}
                    className="w-full h-11 pl-9 pr-3 bg-input-background border border-border rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select aria-label="Region" className={select} value={region} onChange={(e) => patchFilters({ region: e.target.value })}>
                    <option value="">All regions</option>
                    {Object.entries(REGION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <select aria-label="City size" className={select} value={minPopulation} onChange={(e) => patchFilters({ minPopulation: Number(e.target.value) })}>
                    {SIZE_OPTIONS.map((n) => (
                      <option key={n} value={n}>{n === 0 ? 'Any city size' : n < 1e6 ? `Over ${n / 1000}k people` : `Over ${n / 1e6}m people`}</option>
                    ))}
                  </select>
                  <select aria-label="Data quality" className={select} value={data} onChange={(e) => patchFilters({ data: e.target.value as DataFilter })}>
                    <option value="all">Any data quality</option>
                    <option value="solid">Hide rough guesses</option>
                    <option value="city">City’s own data only</option>
                  </select>
                  <select
                    aria-label="Rank by" className={select} value={sort}
                    onChange={(e) => { setLimit(PAGE); patch({ sort: e.target.value as SortKey }); }}
                  >
                    <option value="fit">Best fit, then biggest</option>
                    <option value="cheapest">Cheapest first</option>
                    <option value="nearest">Nearest first</option>
                  </select>
                </div>
                <div className="flex justify-between items-center gap-3 text-xs text-muted-foreground">
                  <h2 className="text-xs! font-normal!">{shown.toLocaleString('en-GB')} {shown === 1 ? 'city' : 'cities'} shown, ranked on cost alone</h2>
                  {filtered && (
                    <button
                      type="button" className="text-xs! underline underline-offset-4 py-1"
                      onClick={() => patchFilters({ verdicts: ALL_VERDICTS, region: '', minPopulation: 0, data: 'all', search: '' })}
                    >
                      Clear filters
                    </button>
                  )}
                </div>
              </div>
              <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto">
                {cities && estimates && ids.length > 0 && (
                  <ResultList
                    ids={ids} total={shown} cities={cities} codes={listCodes} estimates={estimates} budgetUsd={listBudget}
                    currency={trip.cur} selected={selected} hrefFor={hrefFor} onSelect={pickInList} onMore={showMore}
                    detail={pickedOnMap ? null : card}
                  />
                )}
                {estimates && shown === 0 && (
                  <p className="p-6 text-sm text-center text-muted-foreground">No city matches. Raise the budget or clear a filter.</p>
                )}
              </div>
            </div>
          </section>
        </div>
      </main>
      <footer className="max-w-[1600px] mx-auto px-4 sm:px-6 pb-8 text-xs text-muted-foreground space-y-1">
        <p>
          <strong>Estimates, not live prices.</strong> They come from a 2019 cost-of-living dataset adjusted for inflation, plus
          modelled fares. Currency uses fixed reference rates as of {FX.asOf}. Transport is modelled as a flight, even to places
          you could reach by train.
        </p>
        <p>Map: Natural Earth coasts, relief from open Terrain Tiles (Mapzen, AWS; ETOPO1 and GMTED2010), Equal Earth projection.</p>
      </footer>
      <p className="sr-only" role="status">
        {selectedCity && canOpen && codes[selected] !== undefined &&
          `${selectedCity.name}, ${selectedCity.country}: ${VERDICT_SHORT[VERDICTS[codes[selected]]]}`}
      </p>
    </div>
  );
}

/** Legend and verdict filter in one. */
function Legend({ counts, verdicts, onChange }: {
  counts: readonly number[];
  verdicts: Filters['verdicts'];
  onChange: (v: Filters['verdicts']) => void;
}) {
  return (
    <div className="space-y-2 text-sm">
      <div role="group" aria-label="Show on map and list" className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
        {VERDICTS.map((v, i) => (
          <button
            key={v}
            type="button"
            aria-pressed={verdicts[i]}
            onClick={() => onChange(verdicts.map((on, k) => (k === i ? !on : on)) as unknown as Filters['verdicts'])}
            className={`flex items-center gap-2 h-11 px-3 text-sm! rounded-full border ${verdicts[i] ? 'bg-card border-border' : 'bg-muted border-transparent text-muted-foreground line-through'}`}
          >
            <Mark code={i} basis={0} />
            {VERDICT_SHORT[v]}
            <span className="ml-auto sm:ml-0 text-muted-foreground tabular-nums">{counts[i].toLocaleString('en-GB')}</span>
          </button>
        ))}
      </div>
      <ul aria-label="What the shapes mean" className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5"><Mark basis={0} colour="#52606d" className="size-3" /> City’s own cost data</li>
        <li className="flex items-center gap-1.5"><Mark basis={1} colour="#52606d" className="size-3" /> Country average</li>
        <li className="flex items-center gap-1.5"><Mark basis={2} colour="#52606d" className="size-3" /> Rough guess, uses world averages</li>
      </ul>
    </div>
  );
}
