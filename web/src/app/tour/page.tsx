import type { Metadata } from 'next';
import { Bricolage_Grotesque } from 'next/font/google';
import { TourApp } from '@/components/tour/tour-app';
import { symbolOf } from '@/lib/currency';
import { repository } from '@/lib/data/repository';
import { LONDON_ID, parseTour } from '@/lib/tour/urlState';
import { toParams, type PageSearchParams } from '@/lib/tripLink';
import './tour.css';

const display = Bricolage_Grotesque({ subsets: ['latin', 'latin-ext'], variable: '--font-tour', weight: ['600', '800'] });

/** A shared link says what it holds before it is opened. */
export async function generateMetadata({ searchParams }: { searchParams: PageSearchParams }): Promise<Metadata> {
  const params = toParams(await searchParams);
  const s = parseTour(params, new Date().toISOString().slice(0, 10));
  const from = repository.getCity(s.from)?.name;
  const title = params.has('budget') && from
    ? `${s.days} days through Europe from ${from} on ${symbolOf(s.cur)}${s.budget.toLocaleString('en-GB')}`
    : 'Grand Tour';
  const description = 'A multi-city trip built to fit the budget and the days, with a map and the cost of every day. Estimates, not live prices.';
  return { title, description, openGraph: { title, description } };
}

export default async function TourPage({ searchParams }: { searchParams: PageSearchParams }) {
  const today = new Date().toISOString().slice(0, 10);
  const { from } = parseTour(toParams(await searchParams), today);
  const known = repository.getCity(from);
  const { id, name, country } = known ?? repository.getCity(LONDON_ID)!;
  return (
    <div className={display.variable}>
      <TourApp today={today} initialOrigin={{ id, name, country }} />
    </div>
  );
}
