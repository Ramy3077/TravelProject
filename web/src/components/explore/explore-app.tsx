'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronDown, Dices, Search, SlidersHorizontal, Sun } from 'lucide-react';
import { SiteHeader } from '@/components/site-header';
import { FX, convertBudget, toUsd, type DisplayCurrency } from '@/lib/currency';
import type { City } from '@/lib/api/tripApi';
import { addDays, monthOf, nightsBetween } from '@/lib/engine/date';
import { SUBSTITUTE_RULES } from '@/lib/engine/substitutes';
import { AIR_KM, adviceFor, airportNear, dateText, staleDays, suggestable, type AdviceFilter, flightSearch } from '@/lib/explore/advice';
import { CLIMATE_URL, rowWeather } from '@/lib/explore/climate';
import { MONTHS, inMonth, valueText } from '@/lib/explore/cityView';
import { NO_VERDICT, VERDICTS, verdictCodes, type TripInput } from '@/lib/explore/compute';
import {
  METRICS, RAMP_STEPS, WARM_AND_DRY, isWarmAndDry, metricsOf, along, axisFor, binsOf, failures, metric, metricValues, overlooked, passing, spread, type MetricId, type Range,
} from '@/lib/explore/metrics';
import { QUESTIONS, ownTrip, type Asked, type Question } from '@/lib/explore/questions';
import { DOT_COLOURS, dotColour, type Scene } from '@/lib/explore/renderer';
import { grandTourHref } from '@/lib/explore/tourLink';
import { LEAST_LETTERS, REGION_LABELS, allowedIn, baseOrder, countVerdicts, filterMask, rank, type DataFilter, type Filters, type SortKey } from '@/lib/explore/select';
import { ALL_VERDICTS, MAX_PICKS, SIZE_OPTIONS, exploreQuery, parseExplore, type ExploreState, type MapView } from '@/lib/explore/urlState';
import { tripQuery, type TripParams } from '@/lib/tripLink';
import { NOT_INCLUDED, VERDICT_SHORT } from '@/lib/verdictStyle';
import { BudgetBar } from './budget-bar';
import { CityCard } from './city-card';
import { Compare } from './compare';
import { Mark } from './mark';
import { ResultList } from './result-list';
import { Spread } from './spread';
import { TripFields } from './trip-fields';
import { useEstimates } from './use-estimates';
import { useSettled } from './use-settled';
import { WorldMap } from './world-map';

const PAGE = 50;
const EMPTY = new Uint8Array(0);
const NOTHING = new Uint16Array(0);
const select = 'h-11 min-w-0 w-full px-2 text-sm bg-input-background border border-border rounded-lg';

const chip = 'shrink-0 h-10 px-4 text-sm! font-normal! rounded-full border border-border bg-card hover:border-[var(--ink)] whitespace-nowrap';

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
  const [flight, setFlight] = useState<{ city: number; n: number } | null>(null);
  const [comparing, setComparing] = useState(false);
  const [asked, setAsked] = useState<Asked | null>(null);
  /** The settings for which "Surprise me" found nowhere. */
  const [noSurprise, setNoSurprise] = useState<ExploreState | null>(null);
  /** The reader has said to go on using travel advice that is over 30 days old. */
  const [oldOk, setOldOk] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { trip, filters } = state;

  const patch = useCallback((p: Partial<ExploreState>) => setState((s) => ({ ...s, ...p })), []);
  const patchTrip = useCallback((p: Partial<TripParams>) => setState((s) => ({ ...s, trip: { ...s.trip, ...p } })), []);
  const patchFilters = useCallback((p: Partial<Filters>, also: Partial<ExploreState> = {}) => {
    setLimit(PAGE);
    setState((s) => ({ ...s, ...also, filters: { ...s.filters, ...p } }));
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
  const codes = useMemo(() => (estimates ? verdictCodes(estimates, budgetUsd) : EMPTY), [estimates, budgetUsd]);
  const { region, minPopulation, data, search, verdicts, safe } = filters;
  const facts = dataset?.facts;
  const shownMetrics = useMemo(() => (facts ? metricsOf(facts) : METRICS.filter((m) => m.id !== 'warm' && m.id !== 'wet')), [facts]);
  // A link may name a measure we hold no data for. Following it would hide every city.
  const { sort, layer, ranges } = useMemo(() => {
    const known = (id: string) => shownMetrics.some((m) => m.id === id);
    return {
      sort: state.sort === 'fit' || state.sort === 'overlooked' || known(state.sort) ? state.sort : 'fit',
      layer: state.layer && known(state.layer) ? state.layer : null,
      ranges: Object.fromEntries(Object.entries(state.ranges).filter(([id]) => known(id))) as ExploreState['ranges'],
    };
  }, [shownMetrics, state.sort, state.layer, state.ranges]);

  // Per trip: every measure for every city, its axis, and the bin each city falls in.
  const measured = useMemo(() => {
    if (!computed || !cities || !facts) return null;
    const values = metricValues(computed.input, computed.estimates, cities, facts);
    const everyone = new Uint16Array(cities.length);
    const by = metricsOf(facts).map((m) => {
      const axis = axisFor(m, values[m.id]);
      const bins = binsOf(values[m.id], axis);
      return { m, axis, bins, steps: binsOf(values[m.id], axis, RAMP_STEPS), all: spread(m.id, bins, axis.bins, everyone).counts };
    });
    return { values, by, overlooked: overlooked(computed.estimates, cities, facts) };
  }, [computed, cities, facts]);

  // Per change of a filter, a brush or the budget: what still passes. All in a few milliseconds.
  const filterOk = useMemo(
    () => (cities && estimates && facts ? filterMask(cities, estimates.basis, facts.thin, { region, minPopulation, data, search }) : EMPTY),
    [cities, estimates, facts, region, minPopulation, data, search],
  );
  const fails = useMemo(
    () => (measured ? failures(filterOk, (i) => codes[i] !== NO_VERDICT && verdicts[codes[i]], measured.values, ranges) : NOTHING),
    [measured, filterOk, codes, verdicts, ranges],
  );
  const mask = useMemo(() => passing(fails), [fails]);
  const spreads = useMemo(() => measured?.by.map(({ m, axis, bins }) => spread(m.id, bins, axis.bins, fails)), [measured, fails]);
  const counts = useMemo(() => countVerdicts(codes, mask), [codes, mask]);
  const affordable = useMemo(() => (estimates ? [counts[0], counts[1]] as const : null), [estimates, counts]);
  const selected = dataset?.indexById.get(state.city ?? '') ?? -1;
  const origin = dataset?.indexById.get(computed?.input.originCityId ?? '') ?? -1;
  const picks = useMemo(
    () => state.picks.map((id) => dataset?.indexById.get(id) ?? -1).filter((i) => i >= 0 && i !== origin),
    [state.picks, dataset, origin],
  );
  const picked = useMemo(() => new Set(picks), [picks]);

  // The map follows every slider step. The list waits for a pause: re-rendering its
  // rows on each step costs a slow phone more than redrawing the map does.
  const live = useMemo(() => (estimates && measured ? { estimates, measured, codes, mask, budgetUsd } : null), [estimates, measured, codes, mask, budgetUsd]);
  const calm = useSettled(live, 120);
  const order = useMemo(() => (calm ? baseOrder(calm.measured.values, calm.measured.overlooked, sort) : new Uint32Array(0)), [calm, sort]);
  const { onePer } = state;
  // The map keeps every city, warning or not. The list keeps only what it may put forward.
  const allow = allowedIn(sort, { safe, search });
  const fit = useMemo(() => {
    if (!facts || !cities) return null;
    const on = { home: cities[origin], today, oldOk };
    return { clear: suggestable(facts, cities, 'clear', on), parts: suggestable(facts, cities, 'parts', on) };
  }, [facts, cities, origin, today, oldOk]);
  const listMask = useMemo(() => {
    if (!calm || !fit || allow === 'any') return calm?.mask ?? EMPTY;
    return calm.mask.map((on, i) => on & fit[allow][i]);
  }, [calm, fit, allow]);
  const ranked = useMemo(
    () => (calm && cities ? rank(order, calm.codes, listMask, verdicts, sort, onePer ? (i) => cities[i].iso2 : undefined) : []),
    [calm, listMask, cities, order, verdicts, sort, onePer],
  );
  const shown = ranked.length;
  const leftOut = useMemo(() => {
    if (!calm || allow === 'any') return 0;
    return calm.mask.reduce((n, on, i) => n + (on && !listMask[i] && calm.codes[i] !== NO_VERDICT && verdicts[calm.codes[i]] ? 1 : 0), 0);
  }, [calm, listMask, allow, verdicts]);
  const warningFor = useCallback((i: number) => {
    if (!facts || !cities) return '';
    return [adviceFor(facts.advice, cities[i]).short, airportNear(facts, i) ? '' : `nearest airport ${facts.air[i][1]} km away`, Object.hasOwn(facts.beds.dearer, cities[i].id) ? 'beds cost far more than this' : ''].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase());
  }, [facts, cities]);
  const noteFor = useCallback((i: number) => {
    const short = facts && cities ? adviceFor(facts.advice, cities[i]).short : '';
    return short && `${short[0].toUpperCase()}${short.slice(1)} (${dateText(facts!.advice.fetched)})`;
  }, [facts, cities]);
  const stale = facts ? staleDays(facts.advice.fetched, today) : null;
  const blocked = stale !== null && !oldOk && allow !== 'any';
  const ids = useMemo(() => ranked.slice(0, limit), [ranked, limit]);

  const paint = useMemo(() => {
    const by = measured?.by.find(({ m }) => m.id === layer);
    return by ? { id: by.m.id, colour: Uint8Array.from(by.steps, (k) => dotColour(by.m.ramp, k)) } : null;
  }, [measured, layer]);
  const scene: Scene | null = useMemo(
    () => (cities && estimates && measured
      ? { cities, codes, basis: estimates.basis, mask, verdicts, origin, selected, paint, onlyFeatured: allow !== 'any', featured: sort === 'fit' && !onePer && allow === 'any' ? [] : ranked.slice(0, 60), picks, note: noteFor }
      : null),
    [cities, estimates, measured, codes, mask, verdicts, origin, selected, paint, ranked, sort, onePer, allow, picks, noteFor],
  );

  const tripBase = `/?${tripQuery(trip)}`;
  const hrefFor = useCallback((id: string) => `${tripBase}&to=${id}`, [tripBase]);
  const pick = useCallback((i: number) => {
    setState((s) => ({ ...s, city: i >= 0 && cities ? cities[i].id : null }));
  }, [cities]);
  const togglePick = useCallback((i: number) => {
    const id = cities?.[i].id;
    if (!id) return;
    setState((s) => ({ ...s, picks: s.picks.includes(id) ? s.picks.filter((x) => x !== id) : [...s.picks, id].slice(0, MAX_PICKS) }));
  }, [cities]);
  const setRange = useCallback((id: MetricId, range: Range | null) => {
    setLimit(PAGE);
    setState((s) => {
      const next = { ...s.ranges };
      if (range) next[id] = range;
      else delete next[id];
      return { ...s, ranges: next };
    });
  }, []);
  const toMonth = useCallback((month: number) => {
    const start = monthOf(trip.start) === month ? trip.start : inMonth(trip.start, month, today);
    patchTrip({ start, end: addDays(start, nightsBetween(trip.start, trip.end)) });
  }, [trip.start, trip.end, today, patchTrip]);
  const ask = (q: Question) => {
    const own = ownTrip(trip, asked);
    const answer = { trip: own, ...q.answer({ ...state, trip: own }, today) };
    setAsked({ own, set: answer.trip });
    setLimit(PAGE);
    patch({ ...answer, city: null, view: state.view });
  };
  /** A lucky dip from the head of the overlooked list, whatever else is set, and never somewhere with a warning unless asked. */
  const surprise = () => {
    if (!measured || !cities || !fit) return;
    const may = fit[safe === 'parts' ? 'parts' : 'clear'];
    const ok = passing(failures(filterOk, () => true, measured.values, ranges)).map((on, i) => on & may[i]);
    const pool = rank(baseOrder(measured.values, measured.overlooked, 'overlooked'), codes, ok, [true, true, false, false], 'overlooked', (i) => cities[i].iso2)
      .slice(0, 25).filter((i) => i !== selected);
    if (pool.length === 0) {
      setNoSurprise(state);
      return;
    }
    const i = pool[Math.floor(Math.random() * pool.length)];
    setPickedOnMap(true);
    pick(i);
    setFlight((f) => ({ city: i, n: (f?.n ?? 0) + 1 }));
  };
  // On a phone the price opens under the map, so scroll until it shows, with as much map above as fits.
  useEffect(() => {
    const el = document.getElementById('picked-card');
    if (flight && el?.offsetParent) window.scrollBy({ top: el.getBoundingClientRect().top + 330 - window.innerHeight });
  }, [flight]);
  const fact = metric(layer && layer !== 'total' ? layer : 'day');
  const factFor = useCallback((i: number) => {
    const text = calm ? valueText(fact, calm.measured.values[fact.id][i], trip.cur) : '';
    if (calm && layer && (layer === 'warm' || layer === 'wet')) {
      const { warm, wet } = calm.measured.values;
      return rowWeather(facts?.climate?.at[i] ?? null, warm[i], wet[i]);
    }
    return `${text}${{ total: '', day: ' a day', warm: '', wet: ' wet days', light: ' of light', sites: ' heritage sites', km: '' }[fact.id]}`;
  }, [calm, fact, facts, layer, trip.cur]);
  const pickOnMap = useCallback((i: number) => { setPickedOnMap(true); pick(i); }, [pick]);
  const pickInList = useCallback((i: number) => {
    setPickedOnMap(false);
    pick(i);
    // Beside the map the city takes the list's place, so the keyboard goes with it.
    if (window.matchMedia('(min-width: 1024px)').matches) requestAnimationFrame(() => document.getElementById('close-city')?.focus());
  }, [pick]);
  const closeCity = useCallback(() => {
    const id = state.city;
    pick(-1);
    if (!pickedOnMap) requestAnimationFrame(() => document.getElementById(`row-${id}`)?.focus());
  }, [pick, state.city, pickedOnMap]);
  const showMore = useCallback(() => setLimit((n) => n + PAGE), []);
  const onView = useCallback((view: MapView | null) => patch({ view }), [patch]);
  const canOpen = selected >= 0 && selected !== origin;
  const open = useCallback(() => {
    if (canOpen && state.city) router.push(hrefFor(state.city));
  }, [canOpen, state.city, hrefFor, router]);

  const originCity: City | null = useMemo(() => (cities
    ? cities[dataset.indexById.get(trip.from) ?? -1] ?? initialOrigin
    : trip.from === initialOrigin.id ? initialOrigin : null), [cities, dataset, trip.from, initialOrigin]);
  const flightsFor = useCallback((i: number) => {
    if (!facts || !originCity || !airportNear(facts, i)) return null;
    const [airport] = facts.airports.names[facts.air[i][0]];
    return { airport, href: flightSearch(originCity.name, airport, trip.start, trip.end) };
  }, [facts, originCity, trip.start, trip.end]);

  const selectedCity = selected >= 0 && cities ? cities[selected] : null;
  const card = useMemo(() => selectedCity && dataset && computed && measured && canOpen && (
    <CityCard
      city={selectedCity} index={selected} input={computed.input} budgetUsd={budgetUsd} currency={trip.cur}
      dataset={dataset} allDays={measured.values.day} today={today} origin={originCity?.name ?? 'home'} href={hrefFor(selectedCity.id)} onClose={closeCity}
      picked={picked.has(selected)} canPick={state.picks.length < MAX_PICKS} onPick={() => togglePick(selected)} onMonth={toMonth}
    />
  ), [selectedCity, dataset, computed, measured, canOpen, selected, budgetUsd, trip.cur, today, originCity, hrefFor, closeCity, picked, state.picks.length, togglePick, toMonth]);
  const tour = useMemo(() => {
    if (!cities || !facts) return { href: null, left: [] };
    const go = picks.filter((i) => facts.tour[i]).map((i) => cities[i]);
    return { href: go.length ? grandTourHref(trip, go, today) : null, left: picks.filter((i) => !facts.tour[i]).map((i) => cities[i]) };
  }, [cities, facts, picks, trip, today]);

  const setBudget = useCallback((budget: number) => patchTrip({ budget }), [patchTrip]);
  const warmAndDry = isWarmAndDry(ranges);
  const changeCurrency = useCallback((cur: DisplayCurrency) => patchTrip({ cur, budget: convertBudget(trip.budget, trip.cur, cur) }), [patchTrip, trip.budget, trip.cur]);
  const tripUrl = state.city ? hrefFor(state.city) : tripBase;
  const filterCount = [region, minPopulation, data !== 'all', safe !== 'clear'].filter(Boolean).length;
  const filtered = Boolean(region || minPopulation || search || safe !== 'clear') || data !== 'all' || state.onePer || Object.keys(ranges).length > 0 || filters.verdicts.includes(false);

  return (
    <div className="min-h-screen bg-background">
      <a
        href="#results"
        onClick={(e) => {
          e.preventDefault();
          (document.querySelector<HTMLElement>('[id^="row-"]') ?? document.getElementById('results'))?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-[var(--ink)] focus:px-4 focus:py-3 focus:text-white"
      >
        Skip to the results
      </a>
      <SiteHeader
        current="explore" title="Where Can I Afford?" subtitle="Every city, coloured by whether your budget covers the trip."
        tripHref={tripUrl}
        tourHref={`/tour?${tripQuery(trip)}&days=${nightsBetween(trip.start, trip.end) + 1}`}
      />
      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 py-4 flex flex-col gap-4">
        <TripFields trip={trip} origin={originCity} onChange={patchTrip} />
        <div className="sticky top-0 z-20 -mx-4 px-4 py-2 -my-2 bg-background/95 sm:-mx-6 sm:px-6 lg:static lg:m-0 lg:p-0">
          <BudgetBar
            budget={trip.budget} currency={trip.cur} affordable={affordable}
            onBudget={setBudget} onCurrency={changeCurrency}
          />
        </div>

        <div className="-mx-4 px-4 sm:mx-0 sm:px-0 flex sm:flex-wrap gap-2 overflow-x-auto" role="group" aria-label="Try a question">
          {QUESTIONS.filter((q) => !q.weather || facts?.climate).map((q) => (
            <button key={q.ask} type="button" className={chip} onClick={() => ask(q)}>{q.ask}</button>
          ))}
          <button type="button" className={`${chip} order-first sm:order-none flex items-center gap-2 font-semibold!`} onClick={surprise} disabled={!measured}><Dices className="size-4" /> Surprise me</button>
        </div>
        {noSurprise === state && (
          <p role="status" className="text-sm text-muted-foreground">
            {stale !== null && !oldOk
              ? 'The travel advice we hold is too old to suggest anywhere. The list says what you can do.'
              : 'Nothing overlooked fits this budget. Raise it, or clear a filter or a chart.'}
          </p>
        )}

        <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_400px] gap-4">
          <section aria-label="Map" className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {facts?.climate && (
                <button
                  type="button" aria-pressed={warmAndDry} title="Average highs of 22 to 31°C and at most 8 wet days that month, within your budget"
                  onClick={() => {
                    const { warm: _warm, wet: _wet, ...others } = ranges;
                    // A way to be given ideas, so it holds to the same rule as the questions.
                    patchFilters({ verdicts: warmAndDry ? ALL_VERDICTS : [true, true, false, false], safe: !warmAndDry && safe === 'any' ? 'clear' : safe },
                      { ranges: warmAndDry ? others : { ...others, ...WARM_AND_DRY }, layer: warmAndDry ? null : 'warm' });
                  }}
                  className="flex items-center gap-2 h-11 px-3 text-sm! whitespace-nowrap rounded-lg border border-border bg-card hover:border-[var(--ink)] aria-pressed:bg-[var(--ink)] aria-pressed:text-white"
                >
                  <Sun className="size-4" /> Warm and dry
                </button>
              )}
              {layer && (
                <button type="button" onClick={() => patch({ layer: null })} className="h-11 text-sm! font-normal! underline underline-offset-4">
                  Colour by budget
                </button>
              )}
              <div role="group" aria-label="Month of travel" className="grid grid-cols-12 w-full sm:w-auto sm:ml-auto rounded-lg bg-muted p-1">
                {MONTHS.map((name, k) => (
                  <button
                    key={name} type="button" aria-label={name} aria-pressed={monthOf(trip.start) === k + 1} onClick={() => toMonth(k + 1)}
                    className="h-9 sm:w-9 xl:w-10 text-sm! rounded-md font-normal! aria-pressed:bg-card aria-pressed:shadow-sm aria-pressed:font-semibold! hover:bg-card/60"
                  >
                    <span className="sm:hidden">{name[0]}</span><span className="hidden sm:inline">{name.slice(0, 3)}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="relative h-[52vh] min-h-80 lg:h-[max(370px,calc(100vh-34.5rem))] rounded-lg overflow-hidden bg-[#366b7f]">
              <WorldMap scene={scene} initialView={state.view} onView={onView} onSelect={pickOnMap} onOpen={open} flight={flight}>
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
              </WorldMap>
            </div>
            {card && pickedOnMap && <div id="picked-card" className="lg:hidden rise-in border border-border rounded-lg overflow-hidden">{card}</div>}
            <Legend counts={counts} verdicts={verdicts} coloured={!layer} onChange={(v) => patchFilters({ verdicts: v })} />
          </section>

          <section id="results" tabIndex={-1} aria-label="Ranked list" className="bg-card border border-border rounded-lg scroll-mt-32 lg:relative lg:col-start-2 lg:row-start-1 lg:row-span-2">
            {card && <div className="hidden lg:block absolute inset-0 z-10 overflow-y-auto bg-card rounded-lg rise-in" key={selected}>{card}</div>}
            <div className={`lg:absolute lg:inset-0 flex flex-col ${card ? 'lg:invisible' : ''}`}>
              <div className="p-3 border-b border-border space-y-2">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground pointer-events-none" />
                  <input
                    type="search" aria-label="Find a city or country" placeholder="City or country, 3+ letters" maxLength={60}
                    value={search} onChange={(e) => patchFilters({ search: e.target.value })}
                    className="w-full h-11 pl-9 pr-3 bg-input-background border border-border rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
                  <button
                    type="button" aria-expanded={filtersOpen} aria-controls="filters" onClick={() => setFiltersOpen((o) => !o)}
                    className="flex items-center gap-2 h-11 px-3 text-sm! rounded-lg border border-border hover:border-[var(--ink)]"
                  >
                    <SlidersHorizontal className="size-4" /> Filters{filterCount > 0 && ` (${filterCount})`}
                    <ChevronDown className={`size-4 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} />
                  </button>
                  <select
                    aria-label="Rank by" className={select} value={sort}
                    onChange={(e) => { setLimit(PAGE); patch({ sort: e.target.value as SortKey }); }}
                  >
                    <option value="fit">Best fit, then biggest</option>
                    <option value="overlooked">Overlooked and cheap for the distance</option>
                    {shownMetrics.map((m) => <option key={m.id} value={m.id}>{m.rankLabel}</option>)}
                  </select>
                </div>
                <div id="filters" className={filtersOpen ? 'grid grid-cols-2 gap-2' : 'hidden'}>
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
                    <option value="checked">Well-reported prices only</option>
                  </select>
                  <select aria-label="Travel warnings" className={select} value={safe} onChange={(e) => patchFilters({ safe: e.target.value as AdviceFilter })}>
                    <option value="clear">No UK warning, airport near</option>
                    <option value="parts">Add warnings for some regions</option>
                    <option value="any">List everywhere</option>
                  </select>
                </div>
                <div className="flex justify-between items-center gap-3 text-xs text-muted-foreground">
                  <h2 className="text-xs! font-normal!">{shown.toLocaleString('en-GB')} {shown === 1 ? 'city' : 'cities'} listed</h2>
                  <label className="flex items-center gap-1.5 text-xs! font-normal! py-1 ml-auto">
                    <input type="checkbox" className="size-4 accent-[var(--ink)]" checked={state.onePer} onChange={(e) => { setLimit(PAGE); patch({ onePer: e.target.checked }); }} />
                    One per country
                  </label>
                  {filtered && (
                    <button
                      type="button" className="text-xs! underline underline-offset-4 py-1"
                      onClick={() => patchFilters({ verdicts: ALL_VERDICTS, region: '', minPopulation: 0, data: 'all', search: '', safe: 'clear' }, { ranges: {}, onePer: false })}
                    >
                      Clear filters
                    </button>
                  )}
                </div>
                {search.trim() && search.trim().length < LEAST_LETTERS && <p role="status" className="text-xs text-muted-foreground">Type {LEAST_LETTERS} letters to search.</p>}
                {facts && (
                  <details className="text-xs text-muted-foreground group">
                    <summary className="cursor-pointer whitespace-nowrap py-0.5">Not insurance, visas, bags or sights. <span className="underline underline-offset-2">More</span></summary>
                    <div className="pt-1 space-y-1.5">
                      <p>{NOT_INCLUDED} Each range runs from cheap to dear prices, and a trip fits only when its top does. Direct flights are not checked.</p>
                      {allow !== 'any' && (
                        <>
                          <p>
                            Listed here: places with no UK travel warning, an airport within {AIR_KM} km, at least {SUBSTITUTE_RULES.minFromHomeKm} km from home, and beds we have no reason to think far dearer.
                            {leftOut > 0 && ` ${leftOut.toLocaleString('en-GB')} are left out but still on the map.`} Search for a name to see any place.
                          </p>
                          <label className="flex items-center gap-1.5 text-xs! font-normal! py-1">
                            <input type="checkbox" className="size-4 accent-[var(--ink)]" checked={allow === 'parts'} onChange={(e) => patchFilters({ safe: e.target.checked ? 'parts' : 'clear' })} />
                            Add countries where a UK warning covers only some regions
                          </label>
                        </>
                      )}
                      <p>UK travel advice as of {dateText(facts.advice.fetched)}.</p>
                      {(layer === 'warm' || layer === 'wet') && <p><strong className="text-foreground">Hilly</strong> means a rough figure: nearby squares differ by 5°C or more, so the city may be much warmer or colder.</p>}
                      {sort === 'overlooked' && <p>Overlooked: under a million people, not the country’s biggest city, well-reported prices. Ordered by trip cost against the 300 cities at the nearest distance.</p>}
                    </div>
                  </details>
                )}
                {stale !== null && !blocked && <p className="text-xs"><strong>The travel advice here is {stale} days old. Check it before you decide.</strong></p>}
              </div>
              <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto">
                {cities && calm && ids.length > 0 && (
                  <ResultList
                    ids={ids} total={shown} cities={cities} codes={calm.codes} estimates={calm.estimates}
                    currency={trip.cur} selected={selected} picks={picked} canPick={state.picks.length < MAX_PICKS} onPick={togglePick} factFor={factFor} warningFor={warningFor} flightsFor={flightsFor} onSelect={pickInList} onMore={showMore}
                    detail={pickedOnMap ? null : card}
                  />
                )}
                {calm && blocked && (
                  <div className="p-6 text-sm text-center text-muted-foreground space-y-3">
                    <p>The travel advice we hold is {stale} days old, too old to call anywhere safe, so nothing is suggested. The map and the search still work.</p>
                    <button type="button" className="text-sm! underline underline-offset-4 text-foreground" onClick={() => setOldOk(true)}>Suggest places anyway, and I will check the advice</button>
                  </div>
                )}
                {calm && !blocked && shown === 0 && warmAndDry && (
                  <p className="p-6 text-sm text-center text-muted-foreground">
                    Nowhere here is that warm and dry in {MONTHS[monthOf(trip.start) - 1]} for this budget.{' '}
                    <button
                      type="button" className="text-sm! underline underline-offset-4 text-foreground"
                      onClick={() => { const { warm: _warm, wet: _wet, ...others } = ranges; setLimit(PAGE); patch({ ranges: others, sort: 'warm' }); }}
                    >
                      Show the warmest you can afford
                    </button>
                  </p>
                )}
                {calm && !blocked && shown === 0 && !warmAndDry && (
                  <p className="p-6 text-sm text-center text-muted-foreground">No city matches. Raise the budget, or clear a filter or a chart.</p>
                )}
              </div>
            </div>
          </section>
          <section aria-label="Charts" className="space-y-3 lg:col-start-1">
            {measured && spreads && (
              <div className={`grid grid-cols-2 ${facts?.climate ? 'md:grid-cols-3 xl:grid-cols-6' : 'md:grid-cols-4'} gap-x-5 gap-y-4 pt-1`} role="group" data-moving={live !== calm || undefined} aria-label="How the cities spread. Drag across a chart to keep a stretch.">
                {measured.by.map(({ m, axis, all }, k) => (m.id !== 'km' || ranges.km) && (
                  <Spread
                    key={m.id} metric={m} axis={axis} all={all} kept={spreads[k].counts} unknown={spreads[k].unknown} range={ranges[m.id]}
                    currency={trip.cur} painted={layer === m.id}
                    colourOf={(bin) => {
                      const mid = (bin + 0.5) / axis.bins;
                      if (layer === m.id) return DOT_COLOURS[dotColour(m.ramp, Math.min(RAMP_STEPS - 1, Math.floor(mid * RAMP_STEPS)))];
                      return 'var(--sea)';
                    }}
                    budget={m.id === 'total' ? along(axis, budgetUsd) : null}
                    marks={[...new Set([...picks, selected])].filter((i) => i >= 0 && i !== origin && !Number.isNaN(measured.values[m.id][i]))
                      .map((i) => ({ at: along(axis, measured.values[m.id][i] + (axis.whole ? 0.5 : 0)), strong: i === selected }))}
                    onRange={(range) => setRange(m.id, range)} onPaint={() => patch({ layer: layer === m.id ? null : m.id })}
                  />
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Drag across a chart to keep a stretch of it, tap it to let go. Tap its name to colour the map by it. Pale bars are all cities, coloured bars the ones still in.
              {layer && ` Map colours: ${metric(layer).label.toLowerCase()}, ${metric(layer).basis}. Smaller dots are over budget, grey is not known.`}
            </p>
          </section>
        </div>
        {dataset && measured && estimates && computed && picks.length > 0 && (
          <Compare
            picks={picks} dataset={dataset} values={measured.values} codes={codes} estimates={estimates} input={computed.input} budgetUsd={budgetUsd}
            currency={trip.cur} open={comparing} tour={tour} warningFor={warningFor} onOpen={setComparing} onSelect={pickOnMap} onDrop={togglePick}
          />
        )}
      </main>
      <footer className="max-w-[1600px] mx-auto px-4 sm:px-6 pb-8 text-xs text-muted-foreground space-y-1">
        <p>
          <strong>Estimates, not live prices.</strong> They come from a 2019 cost-of-living dataset adjusted for inflation, plus
          modelled fares. Currency uses fixed reference rates as of {FX.asOf}. Transport is modelled as a flight, even to places
          you could reach by train or where no airport is near.
        </p>
        {facts && (
          <p>
            Travel advice: {facts.advice.source}, fetched {dateText(facts.advice.fetched)}. Contains public sector information licensed under the{' '}
            <a className="underline underline-offset-2" href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/" target="_blank" rel="noreferrer">Open Government Licence v3.0</a>.{' '}
            Airports: OurAirports, public domain, as of {dateText(facts.airports.date)}.
          </p>
        )}
        {facts && <p>World Heritage: cultural sites from Wikidata ({facts.heritage.licence}), as of {facts.heritage.date}. Daylight is calculated.</p>}
        {facts?.climate && (
          <p>
            Weather: {facts.climate.period} averages from CRU TS 4.08, {facts.climate.credit}, under the{' '}
            <a className="underline underline-offset-2" href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">Open Database License</a>.{' '}
            <a className="underline underline-offset-2" href={CLIMATE_URL} download>Our table made from it</a> is shared under the same licence.
          </p>
        )}
        <p>Map: Natural Earth coasts, relief from open Terrain Tiles (Mapzen, AWS; ETOPO1 and GMTED2010), Equal Earth projection.</p>
      </footer>
      <p className="sr-only" role="status">
        {selectedCity && canOpen && codes[selected] !== undefined &&
          `${selectedCity.name}, ${selectedCity.country}: ${VERDICT_SHORT[VERDICTS[codes[selected]]]}. ${warningFor(selected)}`}
      </p>
    </div>
  );
}

/** Legend and verdict filter in one. */
function Legend({ counts, verdicts, coloured, onChange }: {
  /** Whether the dots wear these colours now. */
  coloured: boolean;
  counts: readonly number[];
  verdicts: Filters['verdicts'];
  onChange: (v: Filters['verdicts']) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
      <div role="group" aria-label="Show on map and list" className="grid grid-cols-2 w-full sm:w-auto sm:flex sm:flex-wrap gap-2">
        {VERDICTS.map((v, i) => (
          <button
            key={v}
            type="button"
            aria-pressed={verdicts[i]}
            onClick={() => onChange(verdicts.map((on, k) => (k === i ? !on : on)) as unknown as Filters['verdicts'])}
            className={`flex items-center gap-2 h-11 sm:h-9 px-3 text-sm! rounded-full border ${verdicts[i] ? 'bg-card border-border' : 'bg-muted border-transparent text-muted-foreground line-through'}`}
          >
            {coloured ? <Mark code={i} basis={0} /> : <Mark basis={0} colour="#52606d" className={VERDICTS[i] === 'over' ? 'size-2' : 'size-3'} />}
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
