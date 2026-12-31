import { describe, expect, it } from 'vitest';
import { affordInputSchema } from '@/lib/validation/schemas';
import { CURRENCIES, convertBudget, isBudget, maxBudget, toUsd } from '@/lib/currency';
import { SLIDER_STEPS, budgetAt, positionOf } from '@/lib/explore/budgetScale';
import { exploreQuery, parseExplore, type ExploreState } from '@/lib/explore/urlState';
import { clampEnd, isRealDate, parseTrip, tripHref } from '@/lib/tripLink';

const TODAY = '2026-12-30';
const parse = (q: string) => parseExplore(new URLSearchParams(q), TODAY);

describe('explore URL', () => {
  it('round-trips every piece of state', () => {
    const s: ExploreState = {
      trip: { from: '1392685764', start: '2027-03-01', end: '2027-03-09', people: 3, style: 'comfort', budget: 4321.5, cur: 'EUR' },
      filters: { verdicts: [true, true, false, false], region: 'east-asia', minPopulation: 1_000_000, data: 'solid', search: 'São & co', safe: 'parts' },
      sort: 'overlooked',
      onePer: true,
      layer: 'light',
      ranges: { day: [12.5, null], light: [null, 9.25], sites: [2, 4] },
      picks: ['1392685764', '1620619017'],
      city: '1620619017',
      view: { x: 512.25, y: 140.5, z: 3.75 },
    };
    expect(parse(exploreQuery(s))).toEqual(s);
  });

  it('round-trips the defaults, and keeps them pinned when the day changes', () => {
    const s = parse('');
    expect(s.trip.start).toBe('2027-02-13');
    expect(parseExplore(new URLSearchParams(exploreQuery(s)), '2030-01-01')).toEqual(s);
  });

  it('can share a map with every verdict hidden', () => {
    const s = parse('show=');
    expect(s.filters.verdicts).toEqual([false, false, false, false]);
    expect(parse(exploreQuery(s))).toEqual(s);
  });

  it('still understands links made before there were measures', () => {
    expect(parse('sort=cheapest').sort).toBe('total');
    expect(parse('sort=nearest').sort).toBe('km');
  });

  it('keeps good brushes and set-aside cities, and drops the rest', () => {
    expect(parse('range=day_5_~light_9_3~km_x_4~nope_1_2~sites__~total_1_2_3~__proto___1_2').ranges).toEqual({ day: [5, null] });
    expect(parse(`with=${Array.from({ length: 9 }, (_, i) => 1000000 + i).join('.')}.x.1000000`).picks).toHaveLength(6);
    expect(parse('sort=constructor&colour=toString')).toEqual(parse(''));
  });

  it('falls back to defaults for junk instead of failing', () => {
    expect(
      parse('from=<script>&start=2027-02-31&end=x&people=99&style=posh&budget=-1&cur=XYZ&region=__proto__&size=7&data=?&safe=?&sort=?&city=a b&view=NaN,1,2'),
    ).toEqual(parse(''));
    expect(parse('budget=').trip.budget).toBe(1500);
    expect(parse('budget=Infinity').trip.budget).toBe(1500);
    expect(parse('view=9999,0,1').view).toBeNull();
  });
});

describe('trip link', () => {
  it('carries every input to the verdict page, as a request the API accepts', () => {
    const { trip } = parse('start=2027-02-10&end=2027-02-15&people=4&style=budget&budget=999&cur=EUR');
    const href = tripHref(trip, '1620619017');
    const back = parseTrip(new URLSearchParams(href.slice(2)));
    expect(back).toEqual({ ...trip, to: '1620619017' });
    const request = {
      originCityId: back.from, destinationCityId: back.to, startDate: back.start, endDate: back.end,
      travellers: back.people, tier: back.style, budget: toUsd(back.budget!, back.cur!),
    };
    expect(affordInputSchema.safeParse(request).success).toBe(true);
  });

  it.each(CURRENCIES)('accepts a %s budget only if the API will', (cur) => {
    const request = { originCityId: 'a', destinationCityId: 'b', startDate: '2027-02-10', endDate: '2027-02-15', travellers: 2, tier: 'balanced' };
    const top = maxBudget(cur);
    expect(parse(`budget=${top}&cur=${cur}`).trip.budget).toBe(top);
    expect(affordInputSchema.safeParse({ ...request, budget: toUsd(top, cur) }).success).toBe(true);
    for (const b of [top + 1, 1e-320]) expect(parse(`budget=${b}&cur=${cur}`).trip.budget).toBe(1500);
    for (const from of CURRENCIES) expect(isBudget(convertBudget(maxBudget(from), from, cur), cur)).toBe(true);
  });

  it('ignores start dates too early for a date box or too late for four-digit years', () => {
    for (const start of ['0000-01-01', '2019-12-31', '2100-01-01', '9999-12-31']) {
      expect(parse(`start=${start}`).trip, start).toEqual(parse('').trip);
    }
    const last = parse('start=2099-12-31&end=2100-01-30');
    expect(last.trip.end).toBe('2100-01-30');
    expect(parse(exploreQuery(last))).toEqual(last);
  });

  it('keeps trips between 1 and 30 nights', () => {
    expect(clampEnd('2027-02-10', '2027-02-10')).toBe('2027-02-11');
    expect(clampEnd('2027-02-10', '2027-01-01')).toBe('2027-02-11');
    expect(clampEnd('2027-02-10', '2027-06-01')).toBe('2027-03-12');
    expect(isRealDate('2028-02-29')).toBe(true);
    expect(isRealDate('2027-02-29')).toBe(false);
  });
});

describe('budget slider scale', () => {
  it('rises steadily from end to end and maps back to the same budget', () => {
    expect(budgetAt(0)).toBe(100);
    expect(budgetAt(SLIDER_STEPS)).toBe(20_000);
    for (let p = 1; p <= SLIDER_STEPS; p++) {
      expect(budgetAt(p)).toBeGreaterThanOrEqual(budgetAt(p - 1));
      expect(Math.abs(positionOf(budgetAt(p)) - p)).toBeLessThanOrEqual(2);
    }
    expect(positionOf(5)).toBe(0);
    expect(positionOf(1e9)).toBe(SLIDER_STEPS);
  });
});
