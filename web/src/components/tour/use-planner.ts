'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Candidate, TourAnswer, TourRequest } from '@/lib/tour/planner';
import type { WorkerMessage, WorkerRequest } from '@/lib/tour/worker';

export interface Answered {
  request: TourRequest;
  answer: TourAnswer;
  ms: number;
}

/**
 * Sends the newest request to the worker, one at a time. While one is running,
 * later requests replace each other, so dragging the budget never builds a queue.
 */
export function usePlanner(request: TourRequest) {
  const [cities, setCities] = useState<Candidate[]>([]);
  const [answered, setAnswered] = useState<Answered | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const worker = useRef<Worker | null>(null);
  const running = useRef<{ id: number; request: TourRequest } | null>(null);
  const waiting = useRef<TourRequest | null>(null);
  const nextId = useRef(0);

  const send = useCallback((r: TourRequest) => {
    if (!worker.current || running.current) {
      waiting.current = r;
      return;
    }
    running.current = { id: ++nextId.current, request: r };
    worker.current.postMessage({ id: running.current.id, request: r } satisfies WorkerRequest);
  }, []);

  useEffect(() => {
    let w: Worker;
    try {
      w = new Worker(new URL('../../lib/tour/worker.ts', import.meta.url), { type: 'module' });
    } catch {
      const t = setTimeout(() => setFailed(true));
      return () => clearTimeout(t);
    }
    worker.current = w;
    w.onmessage = (e: MessageEvent<WorkerMessage>) => {
      const m = e.data;
      if (m.type === 'ready') {
        setCities(m.candidates);
      } else if (m.type === 'failed') {
        running.current = null;
        setFailed(true);
      } else if (running.current?.id === m.id) {
        performance.measure('tour:plan', { start: performance.now() - m.ms, duration: m.ms });
        setAnswered({ request: running.current.request, answer: m.answer, ms: m.ms });
        running.current = null;
        const next = waiting.current;
        waiting.current = null;
        if (next) send(next);
      }
    };
    w.onerror = () => setFailed(true);
    const queued = waiting.current;
    waiting.current = null;
    if (queued) send(queued);
    return () => {
      // Hand unanswered work to the next worker (React remounts effects in development).
      waiting.current ??= running.current?.request ?? null;
      running.current = null;
      worker.current = null;
      w.terminate();
    };
  }, [attempt, send]);

  useEffect(() => send(request), [request, send]);

  const retry = useCallback(() => {
    waiting.current = request;
    setFailed(false);
    setAttempt((n) => n + 1);
  }, [request]);

  return { cities, answered, failed, retry };
}
