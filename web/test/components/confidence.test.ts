import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CityCard } from '@/components/explore/city-card';
import { TripCostBreakdown } from '@/components/trip-cost-breakdown';
import { allCities, repository } from '@/lib/data/repository';
import { estimateTrip } from '@/lib/engine/estimate';
import type { TripInput } from '@/lib/explore/compute';
import { dateText } from '@/lib/explore/advice';
import { packDataset, unpackDataset } from '@/lib/explore/dataset';
import type { CityFacts } from '@/lib/explore/facts';
import factsJson from '@/lib/data/generated/facts.json';
import { NOT_INCLUDED, livingCostNote } from '@/lib/verdictStyle';

const input: TripInput = {
  originCityId: '1826645935', startDate: '2027-02-10', endDate: '2027-02-15', travellers: 2, tier: 'balanced',
};
const dataset = unpackDataset(packDataset(allCities, repository, factsJson as unknown as CityFacts));
const tags = (html: string) => html.match(/(?<=>)(High|Medium|Low)(?=<)/g);

describe('the map card and the trip page', () => {
  it.each(['Omdurman', 'Lisbon', 'Rewa'])('show the same confidence tags and explanation for %s', (name) => {
    const city = allCities.find((c) => c.name === name)!;
    const estimate = estimateTrip({ ...input, destinationCityId: city.id }, repository);
    const card = renderToStaticMarkup(
      createElement(CityCard, { city, input, budgetUsd: 2000, currency: 'GBP', dataset, index: allCities.indexOf(city), allDays: new Float64Array(1), today: factsJson.advice.fetched, picked: false, canPick: true,
        onPick: () => {}, onMonth: () => {}, href: '/', origin: 'London', onClose: () => {} }),
    );
    const page = renderToStaticMarkup(createElement(TripCostBreakdown, { estimate, destination: name, currency: 'GBP' }));

    expect(tags(card)).toHaveLength(4);
    expect(tags(card)).toEqual(tags(page));
    const note = livingCostNote(name, estimate.factors);
    expect(card).toContain(note);
    expect(page).toContain(note);
    expect(card).toContain(NOT_INCLUDED);
    expect(card).toMatch(/We do not know whether it has a direct flight from London|has no airport with scheduled flights/);
    expect(card).toContain(`As fetched on ${dateText(factsJson.advice.fetched)}`);
  });
});
