import type { Metadata } from 'next';
import { ExploreApp } from '@/components/explore/explore-app';
import { repository } from '@/lib/data/repository';
import { LONDON_ID, parseExplore } from '@/lib/explore/urlState';
import { toParams, type PageSearchParams } from '@/lib/tripLink';

export const metadata: Metadata = {
  title: 'Where Can I Afford?',
  description: 'Set a budget and see every city you could afford on a world map. Estimates, not live prices.',
};

export default async function ExplorePage({ searchParams }: { searchParams: PageSearchParams }) {
  const today = new Date().toISOString().slice(0, 10);
  const { trip } = parseExplore(toParams(await searchParams), today);
  const known = repository.getCity(trip.from);
  const { id, name, country } = known ?? repository.getCity(LONDON_ID)!;
  return <ExploreApp today={today} initialOrigin={{ id, name, country }} unknownOrigin={known ? null : trip.from} />;
}
