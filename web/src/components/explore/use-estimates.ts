'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { estimateAll, type Estimates, type TripInput } from '@/lib/explore/compute';
import { DATASET_URL, readPackedDataset, unpackDataset, type ExploreDataset } from '@/lib/explore/dataset';
import type { WorkerRequest, WorkerResponse } from '@/lib/explore/worker';

export interface Computed {
  /** The trip these numbers belong to: may briefly lag behind the form. */
  input: TripInput;
  estimates: Estimates;
}

interface Loaded {
  dataset: ExploreDataset;
  /** Null when workers are unavailable: the page then computes on the main thread. */
  worker: Worker | null;
}

/** Downloads the dataset once and re-estimates every city whenever the trip changes. */
export function useEstimates(input: TripInput) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [computed, setComputed] = useState<Computed | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const latestId = useRef(0);

  useEffect(() => {
    const abort = new AbortController();
    let worker: Worker | null = null;
    void (async () => {
      try {
        const packed = await readPackedDataset(await fetch(DATASET_URL, { signal: abort.signal }));
        if (abort.signal.aborted) return;
        const dataset = unpackDataset(packed);
        try {
          worker = new Worker(new URL('../../lib/explore/worker.ts', import.meta.url), { type: 'module' });
          worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
            if (e.data.id !== latestId.current) return; // superseded by a newer trip
            performance.measure('explore:estimate-all', { start: performance.now() - e.data.ms, duration: e.data.ms });
            setComputed({ input: e.data.input, estimates: e.data.estimates });
          };
          worker.onerror = () => setLoaded({ dataset, worker: null });
          worker.postMessage({ type: 'load', packed } satisfies WorkerRequest);
        } catch {
          worker = null;
        }
        setLoaded({ dataset, worker });
      } catch (err) {
        if (abort.signal.aborted) return;
        console.error(err);
        setFailed(true);
      }
    })();
    return () => {
      abort.abort();
      worker?.terminate();
    };
  }, [attempt]);

  const { originCityId, startDate, endDate, travellers, tier } = input;
  useEffect(() => {
    if (!loaded) return;
    const trip: TripInput = { originCityId, startDate, endDate, travellers, tier };
    const id = ++latestId.current;
    if (loaded.worker) {
      loaded.worker.postMessage({ type: 'run', id, input: trip } satisfies WorkerRequest);
      return;
    }
    const timer = setTimeout(() => {
      setComputed({ input: trip, estimates: estimateAll(trip, loaded.dataset.cities, loaded.dataset.ctx) });
    });
    return () => clearTimeout(timer);
  }, [loaded, originCityId, startDate, endDate, travellers, tier]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  return { dataset: loaded?.dataset ?? null, computed, failed, retry };
}
