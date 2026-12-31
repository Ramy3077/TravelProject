'use client';

import { AdviceNote } from '@/components/advice-note';
import { verdictFor } from '@/lib/engine/afford';
import { dateText as longDate, staleDays } from '@/lib/explore/advice';
import { NOT_INCLUDED, VERDICT_LABELS, rangeText, verdictReason } from '@/lib/verdictStyle';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Check, ChevronDown, ImageDown, Link2, Printer, RotateCcw, X } from 'lucide-react';
import { SiteHeader } from '@/components/site-header';
import type { City } from '@/lib/api/tripApi';
import { formatUsd, fromUsd, symbolOf, toUsd } from '@/lib/currency';
import { addDays } from '@/lib/engine/date';
import { TIER_LABELS } from '@/lib/engine/tiers';
import { MAX_PICKS } from '@/lib/explore/urlState';
import { explain, type Change } from '@/lib/tour/explain';
import { variantName, type Variant } from '@/lib/tour/plan';
import { isBent, type Candidate, type TourRequest } from '@/lib/tour/planner';
import { NO_BENDS, type Bends, type Outcome } from '@/lib/tour/types';
import { parseTour, toSettings, tourQuery, type TourState } from '@/lib/tour/urlState';
import { tripQuery } from '@/lib/tripLink';
import { BudgetControl, Brief } from './brief';
import { CityAdder } from './city-adder';
import { character, dateText, placeCount, plural, titleOf } from './copy';
import { DayStrip } from './day-strip';
import { Notes } from './notes';
import { posterOf } from './poster';
import { RouteMap } from './route-map';
import { Sheet } from './sheet';
import { StopList } from './stop-list';
import { TripTabs } from './trip-tabs';
import { usePlanner } from './use-planner';

/** Budget steps this close together count as one slide, told as one change. */
const SAME_SLIDE_MS = 1500;

export function TourApp({ today, initialOrigin }: { today: string; initialOrigin: City }) {
  const searchParams = useSearchParams();
  const [state, setState] = useState<TourState>(() => ({ ...parseTour(searchParams, today), from: initialOrigin.id }));
  const [origin, setOrigin] = useState<City | null>(initialOrigin);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const [arrived, setArrived] = useState(0);
  const [picked, setPicked] = useState<Candidate | null>(null);
  /** The explanation the reader has closed. */
  const [hushed, setHushed] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const query = tourQuery(state);
  useEffect(() => {
    const t = setTimeout(() => window.history.replaceState(null, '', `/tour?${query}`), 200);
    return () => clearTimeout(t);
  }, [query]);

  const request = useMemo<TourRequest>(() => ({ settings: toSettings(state), variant: state.variant, bends: state.bends }), [state]);
  /** The reader has said to plan with travel advice that is over 30 days old. */
  const [oldAdvice, setOldAdvice] = useState(false);
  const { cities: known, advice, answered, failed, retry } = usePlanner(request, oldAdvice);
  const stale = advice ? staleDays(advice.fetched, today) : null;
  const blocked = stale !== null && !oldAdvice;
  // Home cannot be a stop, so it is not offered as one.
  const cities = useMemo(() => known.filter((c) => c.id !== state.from), [known, state.from]);
  const outcome = blocked ? null : answered?.answer.active ?? null;
  const plan = outcome?.ok ? outcome.plan : null;
  const busy = !answered || answered.request !== request;

  const money = useCallback((usd: number) => formatUsd(usd, state.cur), [state.cur]);

  // What the last change cost: compares the trip before it with the trip now.
  const [told, setTold] = useState<{ what: Change; before: Outcome | null; at: number } | null>(null);
  const alter = useCallback((what: Change, patch: (s: TourState) => Partial<TourState>) => {
    const at = performance.now();
    setHushed(null);
    setTold((last) =>
      what.kind === 'budget' && last?.what.kind === 'budget' && at - last.at < SAME_SLIDE_MS
        ? { what: { ...what, from: last.what.from }, before: last.before, at }
        : { what, before: outcome, at },
    );
    setPicked(null);
    setState((s) => ({ ...s, ...patch(s) }));
  }, [outcome]);
  const bend = useCallback((what: Change, f: (b: Bends) => Partial<Bends>) => alter(what, (s) => ({ bends: { ...s.bends, ...f(s.bends) } })), [alter]);

  const onBrief = (patch: Partial<TourState>) => {
    if (patch.budget !== undefined && patch.cur === undefined) {
      const what: Change = { kind: 'budget', from: toUsd(state.budget, state.cur), to: toUsd(patch.budget, state.cur) };
      alter(what, () => patch);
    } else if (patch.cur !== undefined) {
      setTold(null);
      setState((s) => ({ ...s, ...patch }));
    } else {
      alter({ kind: 'other' }, () => patch);
    }
  };

  const without = (ids: string[], id: string) => ids.filter((x) => x !== id);
  const drop = (b: Bends, id: string): Bends['nights'] => Object.fromEntries(Object.entries(b.nights).filter(([k]) => k !== id));
  const keep = (id: string, name: string, on: boolean) =>
    on
      ? bend({ kind: 'pin', name }, (b) => ({ pins: [...without(b.pins, id), id], bans: without(b.bans, id), order: b.order && !b.order.includes(id) ? [...b.order, id] : b.order }))
      : bend({ kind: 'other' }, (b) => ({ pins: without(b.pins, id), nights: drop(b, id) }));
  const skip = (id: string, name: string) =>
    bend({ kind: 'ban', name }, (b) => {
      const order = b.order ? without(b.order, id) : null;
      return { bans: [...without(b.bans, id), id], pins: without(b.pins, id), nights: drop(b, id), order: order?.length ? order : null };
    });
  const allow = (id: string) => bend({ kind: 'other' }, (b) => ({ bans: without(b.bans, id) }));
  const setNights = (id: string, name: string, from: number, to: number) =>
    bend({ kind: 'nights', name, from, to }, (b) => ({ nights: { ...b.nights, [id]: to } }));
  const setOrder = (ids: string[]) => bend({ kind: 'order' }, () => ({ order: ids }));

  const budgetUsd = toSettings(state).budget;
  const verdict = plan && verdictFor(plan.total, budgetUsd, plan.stops.some((s) => s.city.bedCheck !== undefined));
  const foreign = plan?.stops.filter((s) => s.city.iso2 !== 'GB') ?? [];
  const warned = advice ? foreign.filter((s) => advice.of[s.city.id].level !== 'none').filter((s, i, a) => a.findIndex((x) => x.city.country === s.city.country) === i) : [];
  const nameOf = useMemo(() => new Map(cities.map((c) => [c.id, c.name])), [cities]);
  const inTrip = useMemo(() => new Set(plan?.stops.map((s) => s.city.id)), [plan]);
  const bends = state.bends;
  const bent = isBent(bends);
  const chips: { key: string; text: string; undo: () => void }[] = [
    ...bends.pins.filter((id) => bends.nights[id] === undefined).map((id) => ({ key: `p${id}`, text: `Keep ${nameOf.get(id) ?? '…'}`, undo: () => keep(id, nameOf.get(id) ?? '', false) })),
    ...Object.entries(bends.nights).map(([id, n]) => ({ key: `n${id}`, text: `${plural(n, 'night')} in ${nameOf.get(id) ?? '…'}`, undo: () => bend({ kind: 'other' }, (b) => ({ nights: drop(b, id) })) })),
    ...bends.bans.map((id) => ({ key: `b${id}`, text: `Skip ${nameOf.get(id) ?? '…'}`, undo: () => allow(id) })),
    ...(bends.order ? [{ key: 'order', text: 'Your order', undo: () => bend({ kind: 'other' }, () => ({ order: null })) }] : []),
  ];

  const line = !busy && told && outcome ? explain(told.before, outcome, told.what, money) : null;
  const [lastLine, setLastLine] = useState<string | null>(null);
  if (!busy && line !== lastLine) setLastLine(line);
  const shownLine = busy ? lastLine : line;

  // The cap for this trip, which is lower for "Money left over".
  const cap = state.variant === 2 ? toSettings(state).budget * 0.66 : toSettings(state).budget;
  const share = async () => {
    const url = `${window.location.origin}/tour?${query}`;
    const title = plan ? titleOf(plan) : 'Grand Tour';
    if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ title, url }).catch(() => {});
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt('Copy this link', url);
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  const [drawing, setDrawing] = useState<'no' | 'busy' | 'failed'>('no');
  const picture = async () => {
    if (!plan) return;
    setDrawing('busy');
    try {
      const blob = await posterOf(plan, { warned: warned.map((s) => s.city.country), checked: advice ? longDate(advice.fetched) : '', people: state.people, money, link: window.location.host });
      const file = new File([blob], `${titleOf(plan).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.png`, { type: 'image/png' });
      if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: titleOf(plan) }).catch(() => {});
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      }
      setDrawing('no');
    } catch {
      setDrawing('failed');
    }
  };
  const raise = (usd: number) => {
    const shownNeed = fromUsd(state.variant === 2 ? usd / 0.66 : usd, state.cur);
    onBrief({ budget: Math.ceil((shownNeed + 1) / 10) * 10 });
  };

  const title = plan ? titleOf(plan) : null;
  const tripParams = { from: state.from, start: state.start, end: addDays(state.start, state.days - 1), people: state.people, style: state.style, budget: state.budget, cur: state.cur };

  return (
    <div className={`tour${(plan?.stops.length ?? 0) > 9 ? ' many' : ''}`}>
      <SiteHeader
        title="Grand Tour"
        subtitle="The best trip through Europe your money can buy"
        current="tour"
        tripHref={`/?${tripQuery(tripParams)}`}
        exploreHref={`/explore?${tripQuery(tripParams)}${bends.pins.length ? `&with=${bends.pins.slice(0, MAX_PICKS).join('.')}` : ''}`}
      />
      <main className="t-layout">
        <aside className="t-ask" aria-label="Your trip">
          <button type="button" className="t-ask-toggle" aria-expanded={open} aria-controls="t-brief" onClick={() => setOpen((v) => !v)}>
            <span>{plural(state.days, 'day')} from {origin?.name ?? '…'} for {state.people}, {TIER_LABELS[state.style].toLowerCase()} style</span>
            <span>Change <ChevronDown aria-hidden /></span>
          </button>
          <BudgetControl state={state} onChange={onBrief} />
          <div id="t-brief" className={open ? 'open' : undefined}>
            <Brief
              state={state}
              origin={origin}
              today={today}
              onOrigin={(c) => {
                setOrigin(c);
                if (c) alter({ kind: 'other' }, () => ({ from: c.id }));
              }}
              onChange={onBrief}
            />
          </div>
        </aside>

        <div className="t-main" aria-busy={busy}>
          <TripTabs offers={blocked ? [] : answered?.answer.offers ?? []} weakThird={answered?.answer.weakThird ?? false} variant={state.variant} pace={state.pace} bent={bent} money={money} onPick={(variant: Variant) => {
            setTold(null);
            setPicked(null);
            setState((s) => ({ ...s, variant, bends: NO_BENDS }));
          }} />

          <header className="t-head">
            {plan ? (
              <>
                <h2 key={title}>{title}</h2>
                <div className="t-share">
                  <button type="button" onClick={share}>{copied ? <Check aria-hidden /> : <Link2 aria-hidden />}{copied ? 'Link copied' : 'Share'}</button>
                  <button type="button" onClick={picture} disabled={!plan || drawing === 'busy'}><ImageDown aria-hidden />{drawing === 'busy' ? 'Drawing it' : drawing === 'failed' ? 'Try the picture again' : 'Picture'}</button>
                  <button type="button" onClick={() => window.print()} disabled={!plan}><Printer aria-hidden />Print</button>
                </div>
                <p>
                  {placeCount(plan)}, {dateText(state.start)} to {dateText(addDays(state.start, state.days - 1))}.{' '}
                  <b>{rangeText(plan.total, money)}</b> for {state.people}. <b>{VERDICT_LABELS[verdict!]}.</b> {verdictReason(verdict!, plan.total, budgetUsd, money)} {NOT_INCLUDED}
                </p>
                {!plan.origin.airport && <p>{plan.origin.name} has no airport within 60 km that we know of. Getting to one is not in the cost.</p>}
                {warned.map((s) => <AdviceNote key={s.city.id} advice={advice!.of[s.city.id]} fetched={advice!.fetched} today={today} />)}
                {advice && warned.length === 0 && (
                  <p className="t-hint">
                    No UK government warning against travel to {foreign.length ? 'these countries' : 'this country'} as fetched on {longDate(advice.fetched)}{stale !== null && <strong>, {stale} days ago, so it may have changed</strong>}. <a className="t-link" href="https://www.gov.uk/foreign-travel-advice" target="_blank" rel="noreferrer">Read the official advice</a>
                  </p>
                )}
                <p className="t-gist">{character(plan, money)}</p>
              </>
            ) : blocked ? (
              <>
                <h2>Check the travel advice first</h2>
                <p role="status">The travel advice we hold is {stale} days old, too old to call anywhere safe, so no trip is suggested. <button type="button" className="t-link" onClick={() => setOldAdvice(true)}>Plan anyway, and I will check the advice</button></p>
              </>
            ) : failed ? (
              <><h2>The planner did not start</h2><p>The city data could not be loaded. <button type="button" className="t-link" onClick={retry}>Try again</button></p></>
            ) : outcome && !outcome.ok ? (
              <>
                <h2>{outcome.reason === 'budget' ? 'Not on this budget' : outcome.reason === 'nights' ? 'Not enough nights' : 'No way through'}</h2>
                <p role="status">
                  {outcome.reason === 'budget' && <>The cheapest {state.days}-day trip{bent ? ' with your changes' : ''} needs a budget of about {money(outcome.needed)}. <button type="button" className="t-link" onClick={() => raise(outcome.needed)}>Raise the budget to fit</button>{state.days > 8 && <> or <button type="button" className="t-link" onClick={() => onBrief({ days: 7 })}>make it a week</button></>}</>}
                  {outcome.reason === 'nights' && <>Your must-see cities and fixed nights do not add up to {plural(state.days - 1, 'night')}. </>}
                  {outcome.reason === 'unreachable' && <>These cities cannot be joined over land in journeys of 9 hours or less, or the first or last has no airport within 60 km to fly to. {!state.fly && <button type="button" className="t-link" onClick={() => onBrief({ fly: true })}>Allow flights between them</button>} </>}
                  {bent && <> <button type="button" className="t-link" onClick={() => bend({ kind: 'other' }, () => NO_BENDS)}>Undo all my changes</button></>}
                </p>
              </>
            ) : (
              <><h2>Working out your trip</h2><p role="status">{known.length ? 'Trying cities, orders and nights together.' : 'Fetching what each city costs.'}</p></>
            )}
          </header>

          <div className="t-map-holder">
            <RouteMap plan={plan} cities={cities} active={active} bans={bends.bans} onActive={setActive} onPick={setPicked} onArrive={setArrived} money={money} budget={budgetUsd} />
            {picked && (
              <div className="t-pop" role="dialog" aria-label={picked.name}>
                <p><b>{picked.name}</b>, {picked.country}{!picked.priced && <small>No local prices: it would use a world average.</small>}{advice?.of[picked.id].short && picked.country !== 'United Kingdom' && <small>{advice.of[picked.id].text}</small>}</p>
                <div>
                  {bends.bans.includes(picked.id) ? (
                    <button type="button" onClick={() => allow(picked.id)}>Allow it again</button>
                  ) : (
                    <>
                      {!bends.pins.includes(picked.id) && <button type="button" onClick={() => keep(picked.id, picked.name, true)}>{inTrip.has(picked.id) ? 'Keep it' : 'Add to trip'}</button>}
                      <button type="button" onClick={() => skip(picked.id, picked.name)}>Skip it</button>
                    </>
                  )}
                  <button type="button" aria-label="Close" onClick={() => setPicked(null)}><X aria-hidden /></button>
                </div>
              </div>
            )}
          </div>

          {plan && <DayStrip plan={plan} budget={cap >= plan.total.point ? budgetUsd : plan.total.point} active={active} arrived={arrived} onActive={setActive} money={money} />}
        </div>

        <div className="t-bend">
          {plan && (
            <StopList plan={plan} start={state.start} bends={bends} cares={state.cares} fly={state.fly} travellers={state.people} active={active} onActive={setActive} money={money} onKeep={keep} onSkip={skip} onNights={setNights} onOrder={setOrder} />
          )}
          <div className="t-aside">
          <h3>Add a city</h3>
          <CityAdder cities={cities} advice={advice} inTrip={inTrip} onAdd={(c) => keep(c.id, c.name, true)} />
          <p className="t-hint">Or pick any dot on the map.</p>
          {chips.length > 0 && (
            <div className="t-chips">
              <h3>Your changes</h3>
              <ul>
                {chips.map((c) => <li key={c.key}><button type="button" onClick={c.undo} aria-label={`Undo: ${c.text}`}>{c.text}<X aria-hidden /></button></li>)}
                <li><button type="button" className="t-reset" onClick={() => bend({ kind: 'other' }, () => NO_BENDS)}><RotateCcw aria-hidden />Undo all</button></li>
              </ul>
            </div>
          )}
          </div>
        </div>

        <div className="t-line" data-empty={!shownLine || hushed === shownLine}>
          <p role="status" aria-live="polite">{shownLine}</p>
          <button type="button" aria-label="Close" onClick={() => setHushed(shownLine)}><X aria-hidden /></button>
        </div>
        <Notes pace={state.pace} />
      </main>
      {plan && (
        <Sheet
          plan={plan}
          kind={variantName(state.variant, state.pace)}
          people={state.people}
          style={TIER_LABELS[state.style]}
          budget={`${symbolOf(state.cur)}${state.budget.toLocaleString('en-GB')}`}
          money={money}
          advice={advice ? `${warned.length ? `The UK government advises against some or all travel to ${warned.map((s) => s.city.country).join(', ')}` : 'No UK government warning for these countries'} as of ${longDate(advice.fetched)}: check gov.uk/foreign-travel-advice.` : ''}
        />
      )}
    </div>
  );
}
