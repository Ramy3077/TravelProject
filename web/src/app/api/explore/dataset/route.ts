import { NextResponse } from 'next/server';
import { allCities, repository } from '@/lib/data/repository';
import { packDataset } from '@/lib/explore/dataset';

// GET /api/explore/dataset  → the dataset the map runs the engine over.
// Rendered once at build time, so serving it costs no work per request and it
// needs no rate limit. Built from the same repository the trip API reads.
export const dynamic = 'force-static';

export function GET() {
  return NextResponse.json(packDataset(allCities, repository));
}
