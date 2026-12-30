import { gzipSync } from 'node:zlib';
import { allCities, repository } from '@/lib/data/repository';
import { packDataset } from '@/lib/explore/dataset';

// GET /api/explore/dataset  → the dataset the map runs the engine over.
// Rendered once at build time, so serving it costs no work per request and it
// needs no rate limit. Built from the same repository the trip API reads.
export const dynamic = 'force-static';

export function GET() {
  // A gzip file the page decompresses itself (533 KB down to about 210 KB). Next
  // neither compresses this response nor lets a route set Content-Encoding.
  // Cached for good, since DATASET_URL is versioned.
  const body = gzipSync(JSON.stringify(packDataset(allCities, repository)), { level: 9 });
  return new Response(new Uint8Array(body), {
    headers: {
      'content-type': 'application/gzip',
      'cache-control': 'public, max-age=31536000, immutable',
    },
  });
}
