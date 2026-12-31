'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Loader2, AlertCircle, Globe2 } from 'lucide-react';
import { SiteHeader } from '@/components/site-header';
import { CityAutocomplete } from '@/components/city-autocomplete';
import { DatePicker } from '@/components/date-picker';
import { TravelersSelector } from '@/components/travelers-selector';
import { BudgetPreference } from '@/components/budget-preference';
import { BudgetInput } from '@/components/budget-input';
import { AffordabilityVerdict } from '@/components/affordability-verdict';
import { WhatToCut } from '@/components/what-to-cut';
import { TripCostBreakdown } from '@/components/trip-cost-breakdown';
import { DEFAULT_CURRENCY, FX, convertBudget, toUsd, type DisplayCurrency } from '@/lib/currency';
import { assessAfford, type AffordResult, type City, type Lever, type Tier } from '@/lib/api/tripApi';
import { parseTrip, tripHref, tripQuery, type TripParams } from '@/lib/tripLink';

const todayISO = () => new Date().toISOString().split('T')[0];
const addDaysISO = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().split('T')[0];
};

interface Example {
  label: string;
  origin: City;
  destination: City;
  nights: number;
  travellers: number;
  budgetGbp: number;
  tier: Tier;
}

// Budgets are in GBP; picking an example switches the form to GBP.
const EXAMPLES: Example[] = [
  {
    label: 'London to Lisbon, 5 nights, 2 people, £1,500',
    origin: { id: '1826645935', name: 'London', country: 'United Kingdom' },
    destination: { id: '1620619017', name: 'Lisbon', country: 'Portugal' },
    nights: 5, travellers: 2, budgetGbp: 1500, tier: 'balanced',
  },
  {
    label: 'London to Rome, 4 nights, 2 people, £700',
    origin: { id: '1826645935', name: 'London', country: 'United Kingdom' },
    destination: { id: '1380382862', name: 'Rome', country: 'Italy' },
    nights: 4, travellers: 2, budgetGbp: 700, tier: 'balanced',
  },
  {
    label: 'London to Tokyo, 10 nights, 1 person, £3,000',
    origin: { id: '1826645935', name: 'London', country: 'United Kingdom' },
    destination: { id: '1392685764', name: 'Tokyo', country: 'Japan' },
    nights: 10, travellers: 1, budgetGbp: 3000, tier: 'balanced',
  },
];

interface Trip {
  origin: City;
  destination: City;
  startDate: string;
  endDate: string;
  travellers: number;
  tier: Tier;
  /** In the display currency. */
  budget: number;
  currency: DisplayCurrency;
}

const linkParams = (t: Trip): TripParams => ({
  from: t.origin.id, start: t.startDate, end: t.endDate, people: t.travellers, style: t.tier, budget: t.budget, cur: t.currency,
});

const assess = (trip: Trip): Promise<AffordResult> =>
  assessAfford({
    originCityId: trip.origin.id,
    destinationCityId: trip.destination.id,
    startDate: trip.startDate,
    endDate: trip.endDate,
    travellers: trip.travellers,
    tier: trip.tier,
    budget: toUsd(trip.budget, trip.currency),
  });

// Cities this browser session has seen, by id. The URL holds ids only; the server
// names them on a full load, and this names them when the back button restores a
// trip without one.
const knownCities = new Map<string, City>();

export function TripChecker({ linkedCities }: { linkedCities: City[] }) {
  const searchParams = useSearchParams();
  // Read once: a link from the map (or a shared trip) fills the form and runs it.
  const [linked] = useState(() => {
    const names = new Map([...knownCities, ...linkedCities.map((c) => [c.id, c] as const)]);
    const p = parseTrip(searchParams);
    const origin = names.get(p.from ?? '') ?? null;
    const destination = names.get(p.to ?? '') ?? null;
    const { start, end, people, style, budget, cur } = p;
    const trip: Trip | null =
      origin && destination && origin.id !== destination.id && start && end && people && style && budget && cur
        ? { origin, destination, startDate: start, endDate: end, travellers: people, tier: style, budget, currency: cur }
        : null;
    return { ...p, origin, destination, trip };
  });
  const [origin, setOrigin] = useState<City | null>(linked.origin);
  const [destination, setDestination] = useState<City | null>(linked.destination);
  const [startDate, setStartDate] = useState(linked.start ?? '');
  const [endDate, setEndDate] = useState(linked.end ?? '');
  const [travelers, setTravelers] = useState(linked.people ?? 2);
  const [tier, setTier] = useState<Tier>(linked.style ?? 'balanced');
  const [isLoading, setIsLoading] = useState(linked.trip !== null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AffordResult | null>(null);
  const [budget, setBudget] = useState<number | ''>(linked.budget ?? '');
  const [currency, setCurrency] = useState<DisplayCurrency>(linked.cur ?? DEFAULT_CURRENCY);
  const [resultTrip, setResultTrip] = useState<{ origin: string; destination: string; travellers: number } | null>(null);
  const [formKey, setFormKey] = useState(0);
  const resultsRef = useRef<HTMLDivElement>(null);
  const shouldScroll = useRef(false);

  // After a submit, bring the verdict into view and move focus to it.
  useEffect(() => {
    if (!result || !shouldScroll.current) return;
    shouldScroll.current = false;
    const el = resultsRef.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
  }, [result]);

  const changeCurrency = (next: DisplayCurrency) => {
    if (typeof budget === 'number') setBudget(convertBudget(budget, currency, next));
    setCurrency(next);
  };


  const isFormValid =
    origin && destination && startDate && endDate && origin.id !== destination.id && typeof budget === 'number' && budget > 0;

  // Run one check. The trip (names included) is snapshotted with the result so the
  // result header stays correct even if the form is edited afterwards.
  const showResult = useCallback((trip: Trip, res: AffordResult) => {
    shouldScroll.current = true;
    setResult(res);
    setResultTrip({ origin: trip.origin.name, destination: trip.destination.name, travellers: trip.travellers });
    setIsLoading(false);
    // The address bar now reopens exactly this verdict.
    for (const c of [trip.origin, trip.destination]) knownCities.set(c.id, c);
    window.history.replaceState(null, '', tripHref(linkParams(trip), trip.destination.id));
  }, []);

  const showError = useCallback((err: unknown) => {
    setError(err instanceof Error ? err.message : 'Could not check affordability');
    setIsLoading(false);
  }, []);

  const run = (trip: Trip) => {
    setIsLoading(true);
    setError(null);
    assess(trip).then((res) => showResult(trip, res), showError);
  };

  useEffect(() => {
    const { trip } = linked;
    if (trip) assess(trip).then((res) => showResult(trip, res), showError);
  }, [linked, showResult, showError]);

  const runAssess = (override: Partial<Trip> = {}) => {
    if (!origin || !destination || typeof budget !== 'number') return;
    run({ origin, destination, startDate, endDate, travellers: travelers, tier, budget, currency, ...override });
  };

  // Apply a "what to cut" suggestion: reflect it in the form, then recalculate.
  const applyLever = (lever: Lever) => {
    const p = lever.params ?? {};
    const override: Partial<Trip> = {};
    if (lever.kind === 'lower_tier' && typeof p.tier === 'string') {
      setTier(p.tier as Tier);
      override.tier = p.tier as Tier;
    }
    if ((lever.kind === 'shorten_trip' || lever.kind === 'shift_dates') && typeof p.endDate === 'string') {
      setEndDate(p.endDate);
      override.endDate = p.endDate;
    }
    if (lever.kind === 'shift_dates' && typeof p.startDate === 'string') {
      setStartDate(p.startDate);
      override.startDate = p.startDate;
    }
    if (lever.kind === 'fewer_travellers' && typeof p.travellers === 'number') {
      setTravelers(p.travellers);
      override.travellers = p.travellers;
    }
    if (lever.kind === 'cheaper_destination' && typeof p.destinationCityId === 'string') {
      const dest: City = { id: p.destinationCityId, name: String(p.name ?? 'Selected city'), country: String(p.country ?? '') };
      setDestination(dest);
      setFormKey((k) => k + 1); // remount the city inputs so they show the new city
      override.destination = dest;
    }
    runAssess(override);
  };

  // Fill the form from an example (including the visible city inputs) and run it.
  const runExample = (ex: Example) => {
    const start = addDaysISO(todayISO(), 45);
    const end = addDaysISO(start, ex.nights);
    setOrigin(ex.origin);
    setDestination(ex.destination);
    setFormKey((k) => k + 1);
    setStartDate(start);
    setEndDate(end);
    setTravelers(ex.travellers);
    setTier(ex.tier);
    setCurrency('GBP');
    setBudget(ex.budgetGbp);
    run({
      origin: ex.origin, destination: ex.destination, startDate: start, endDate: end,
      travellers: ex.travellers, tier: ex.tier, budget: ex.budgetGbp, currency: 'GBP',
    });
  };

  const exploreHref =
    origin && startDate && endDate && typeof budget === 'number' && budget > 0
      ? `/explore?${tripQuery({ from: origin.id, start: startDate, end: endDate, people: travelers, style: tier, budget, cur: currency })}${
          destination ? `&city=${destination.id}` : ''
        }`
      : '/explore';

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader
        current="trip" title="Can I Afford This Trip?" subtitle="An all-in cost estimate, and how to fit your budget."
        exploreHref={exploreHref}
      />

      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 py-8">
        <div className="grid lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] gap-8 lg:gap-16">
          {/* Form */}
          <div className="space-y-6">
            <div className="space-y-6">
              <div>
                <h2 className="display text-3xl! mb-1.5">Your trip</h2>
                <p className="text-muted-foreground">Tell us the plan and your budget.</p>
              </div>

              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">Try an example</p>
                <div className="flex flex-wrap gap-2">
                  {EXAMPLES.map((ex) => (
                    <button
                      key={ex.label}
                      type="button"
                      onClick={() => runExample(ex)}
                      disabled={isLoading}
                      className="text-sm px-3 py-1.5 min-h-10 rounded-full border border-[#b9c7c4] hover:border-primary transition-colors text-left"
                    >
                      {ex.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-5">
                <CityAutocomplete key={`o${formKey}`} label="Travelling from" value={origin} onChange={setOrigin} placeholder="Where are you starting?" id="origin-city" />
                <CityAutocomplete key={`d${formKey}`} label="Destination" value={destination} onChange={setDestination} placeholder="Where do you want to go?" id="destination-city" />

                <div className="grid sm:grid-cols-2 gap-4">
                  <DatePicker label="Start Date" value={startDate} onChange={setStartDate} min={todayISO()} id="start-date" />
                  <DatePicker label="End Date" value={endDate} onChange={setEndDate} min={startDate || todayISO()} id="end-date" />
                </div>

                <TravelersSelector value={travelers} onChange={setTravelers} max={8} id="travelers-count" />
                <BudgetPreference value={tier} onChange={setTier} />
                <BudgetInput value={budget} onChange={setBudget} currency={currency} onCurrencyChange={changeCurrency} id="budget" />

                {error && (
                  <div className="flex items-center gap-2 p-4 bg-destructive/10 text-destructive rounded-lg">
                    <AlertCircle className="size-5 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  onClick={() => runAssess()}
                  disabled={!isFormValid || isLoading}
                  className={`w-full py-3 px-6 rounded-lg transition-all flex items-center justify-center gap-2 ${
                    isFormValid && !isLoading
                      ? 'bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm hover:shadow'
                      : 'bg-muted text-muted-foreground cursor-not-allowed'
                  }`}
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="size-5 animate-spin" />
                      Checking…
                    </>
                  ) : (
                    'Can I afford it?'
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Results */}
          <div className="lg:self-start max-w-3xl w-full">
            {result ? (
              <div ref={resultsRef} role="region" tabIndex={-1} aria-label="Your result" className="space-y-10 outline-none scroll-mt-4">
                <AffordabilityVerdict result={result} currency={currency} trip={resultTrip} today={todayISO()} />
                <WhatToCut levers={result.levers} onApply={applyLever} currency={currency} />
                <TripCostBreakdown estimate={result.estimate} destination={resultTrip?.destination ?? 'this city'} currency={currency} />
                <Link
                  href={exploreHref}
                  prefetch={false}
                  className="flex items-center justify-center gap-2 w-full py-3 rounded-lg border border-border bg-card font-medium hover:bg-accent"
                >
                  <Globe2 className="size-5" /> See everywhere this budget could take you
                </Link>
              </div>
            ) : (
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/explore/relief-small.webp" alt="" className="w-full aspect-[5/3] object-cover object-[48%_20%] rounded-lg" />
                <figcaption className="mt-5">
                  <h3 className="display text-4xl!">Can you go? For how long?</h3>
                  <p className="mt-2 text-muted-foreground max-w-prose">
                    Enter where you want to go, your dates and your budget. You get a straight answer, what the trip is likely
                    to cost, and ways to make it fit.
                  </p>
                </figcaption>
              </figure>
            )}
          </div>
        </div>
      </main>

      <footer className="max-w-[1600px] mx-auto px-4 sm:px-6 pb-8 text-xs text-muted-foreground">
        Figures are estimates from a 2019 cost-of-living dataset adjusted for inflation, plus modelled fares. Not live
        prices. Currency conversion uses fixed reference rates as of {FX.asOf} (1 USD = {FX.rates.GBP} GBP, {FX.rates.EUR} EUR),
        not live rates. Travel advice contains public sector information licensed under the{' '}
        <a className="underline underline-offset-2" href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/" target="_blank" rel="noreferrer">Open Government Licence v3.0</a>.
      </footer>
    </div>
  );
}
