import { estimateAll, type Estimates, type TripInput } from './compute';
import { unpackDataset, type ExploreDataset, type PackedDataset } from './dataset';

// Runs the real engine over every city off the main thread.

export type WorkerRequest = { type: 'load'; packed: PackedDataset } | { type: 'run'; id: number; input: TripInput };
export interface WorkerResponse {
  id: number;
  input: TripInput;
  estimates: Estimates;
  ms: number;
}

let dataset: ExploreDataset | null = null;

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  if (msg.type === 'load') {
    dataset = unpackDataset(msg.packed);
    return;
  }
  if (!dataset) throw new Error('run before load');
  const t = performance.now();
  const estimates = estimateAll(msg.input, dataset.cities, dataset.ctx);
  const response: WorkerResponse = { id: msg.id, input: msg.input, estimates, ms: performance.now() - t };
  self.postMessage(response, { transfer: Object.values(estimates).map((a) => a.buffer) });
};
