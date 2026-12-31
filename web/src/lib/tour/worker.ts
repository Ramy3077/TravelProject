import { adviceFor, adviceRules, type Advice } from '@/lib/explore/advice';
import { DATASET_URL, readPackedDataset, unpackDataset } from '@/lib/explore/dataset';
import { Planner, candidates, type Candidate, type TourAnswer, type TourRequest } from './planner';

// The optimiser runs here, off the main thread. The only request it makes is
// for this site's own city data.

/** `oldAdvice`: the reader has said to plan with travel advice that is over 30 days old. */
export type WorkerRequest = { id: number; request: TourRequest; oldAdvice: boolean };
/** The UK government's advice for every city the planner knows. */
export interface TourAdvice { fetched: string; of: Record<string, Advice> }
export type WorkerMessage =
  | { type: 'ready'; candidates: Candidate[]; advice: TourAdvice }
  | { type: 'answer'; id: number; answer: TourAnswer; ms: number }
  | { type: 'failed' };

const post = (m: WorkerMessage) => self.postMessage(m);

const planner = (async () => {
  const { ctx, facts, indexById } = unpackDataset(await readPackedDataset(await fetch(new URL(DATASET_URL, self.location.origin))));
  const known = candidates(ctx);
  post({ type: 'ready', candidates: known, advice: { fetched: facts.advice.fetched, of: Object.fromEntries(known.map((c) => [c.id, adviceFor(facts.advice, ctx.getCity(c.id)!)])) } });
  return { now: new Planner(ctx), old: new Planner({ ...ctx, ...adviceRules(facts, (id) => indexById.get(id), true) }) };
})();
planner.catch(() => post({ type: 'failed' }));

let newest = 0;
self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const { id, request, oldAdvice } = e.data;
  newest = id;
  try {
    const p = (await planner)[oldAdvice ? 'old' : 'now'];
    const t = performance.now();
    for (const answer of p.steps(request)) {
      post({ type: 'answer', id, answer, ms: performance.now() - t });
      // Let a newer request in: the trip on screen is out, the other offers can wait.
      await new Promise((r) => setTimeout(r));
      if (newest !== id) return;
    }
  } catch {
    post({ type: 'failed' });
  }
};
