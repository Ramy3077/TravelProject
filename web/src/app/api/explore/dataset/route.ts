import { gzipSync } from 'node:zlib';
import { allCities, repository } from '@/lib/data/repository';
import factsJson from '@/lib/data/generated/facts.json';
import { packDataset } from '@/lib/explore/dataset';
import type { BakedFacts } from '@/lib/explore/facts';

// GET /api/explore/dataset  → the dataset the map runs the engine over.
// Rendered once at build time, so serving it costs no work per request and it
// needs no rate limit. Built from the same repository the trip API reads.
export const dynamic = 'force-static';

export function GET() {
  // A gzip file the page decompresses itself (about 630 KB down to 230 KB). Next
  // neither compresses this response nor lets a route set Content-Encoding.
  // Cached for good, since DATASET_URL is versioned.
  const body = gzipSync(JSON.stringify(packDataset(allCities, repository, factsJson as unknown as BakedFacts)), { level: 9 });
  return new Response(new Uint8Array(body), {
    headers: {
      'content-type': 'application/gzip',
      'cache-control': 'public, max-age=31536000, immutable',
    },
  });
}
