import type { Metadata } from 'next';
import { Bricolage_Grotesque } from 'next/font/google';
import { TourApp } from '@/components/tour/tour-app';
import { repository } from '@/lib/data/repository';
import { LONDON_ID, parseTour } from '@/lib/tour/urlState';
import { toParams, type PageSearchParams } from '@/lib/tripLink';
import './tour.css';

const display = Bricolage_Grotesque({ subsets: ['latin', 'latin-ext'], variable: '--font-tour', weight: ['600', '800'] });

export const metadata: Metadata = {
  title: 'Grand Tour',
  description: 'Set a budget and a number of days, and get the best multi-city trip through Europe they can buy. Estimates, not live prices.',
};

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
