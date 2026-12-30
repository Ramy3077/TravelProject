import { TripChecker } from '@/components/trip-checker';
import type { City } from '@/lib/api/tripApi';
import { repository } from '@/lib/data/repository';
import { parseTrip, toParams, type PageSearchParams } from '@/lib/tripLink';

// Reads the trip from the URL, so links from the map and shared verdicts arrive filled in.
export default async function Home({ searchParams }: { searchParams: PageSearchParams }) {
  const { from, to } = parseTrip(toParams(await searchParams));
  const linkedCities: City[] = [];
  for (const id of [from, to]) {
    const c = id ? repository.getCity(id) : undefined;
    if (c) linkedCities.push({ id: c.id, name: c.name, country: c.country });
  }
  return <TripChecker linkedCities={linkedCities} />;
}
