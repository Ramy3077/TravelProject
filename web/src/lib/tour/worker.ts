import { DATASET_URL, readPackedDataset, unpackDataset } from '@/lib/explore/dataset';
import { Planner, candidates, type Candidate, type TourAnswer, type TourRequest } from './planner';

// The optimiser runs here, off the main thread. The only request it makes is
// for this site's own city data.

export type WorkerRequest = { id: number; request: TourRequest };
export type WorkerMessage =
  | { type: 'ready'; candidates: Candidate[] }
  | { type: 'answer'; id: number; answer: TourAnswer; ms: number }
  | { type: 'failed' };

const post = (m: WorkerMessage) => self.postMessage(m);

const planner = (async () => {
  const { ctx } = unpackDataset(await readPackedDataset(await fetch(new URL(DATASET_URL, self.location.origin))));
  post({ type: 'ready', candidates: candidates(ctx) });
  return new Planner(ctx);
})();
planner.catch(() => post({ type: 'failed' }));

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  try {
    const p = await planner;
    const t = performance.now();
    const answer = p.answer(e.data.request);
    post({ type: 'answer', id: e.data.id, answer, ms: performance.now() - t });
  } catch {
    post({ type: 'failed' });
  }
};
