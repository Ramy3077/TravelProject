'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Candidate, TourAnswer, TourRequest } from '@/lib/tour/planner';
import type { TourAdvice, WorkerMessage, WorkerRequest } from '@/lib/tour/worker';

export interface Answered {
  id: number;
  request: TourRequest;
  answer: TourAnswer;
  ms: number;
}

const OFFERS = 3;

/**
 * Adds what the worker just sent to what is on screen. The chosen trip comes
 * first; until the other offers follow, the earlier ones stay, so nothing blinks.
 */
export function merge(before: Answered | null, now: Answered): Answered {
  if (before?.id === now.id) return { ...now, answer: { ...now.answer, active: before.answer.active } }; // same trip: keep the object, so nothing redraws
  const { offers } = now.answer;
  if (!before || offers.length >= OFFERS) return now;
  return { ...now, answer: { ...now.answer, offers: [...offers, ...before.answer.offers.slice(offers.length)], weakThird: before.answer.weakThird } };
}

/**
 * Sends the newest request to the worker, one at a time. While one is running,
 * later requests replace each other, so dragging the budget never builds a queue.
 */
export function usePlanner(request: TourRequest, oldAdvice: boolean) {
  const [cities, setCities] = useState<Candidate[]>([]);
  const [advice, setAdvice] = useState<TourAdvice | null>(null);
  const [answered, setAnswered] = useState<Answered | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const worker = useRef<Worker | null>(null);
  const running = useRef<{ id: number; request: TourRequest; early?: boolean } | null>(null);
  const waiting = useRef<TourRequest | null>(null);
  const nextId = useRef(0);
  const old = useRef(oldAdvice);

  const send = useCallback((r: TourRequest) => {
    // Once the chosen trip is out, a newer request may cut in.
    if (!worker.current || (running.current && !running.current.early)) {
      waiting.current = r;
      return;
    }
    running.current = { id: ++nextId.current, request: r };
    worker.current.postMessage({ id: running.current.id, request: r, oldAdvice: old.current } satisfies WorkerRequest);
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
        setAdvice(m.advice);
      } else if (m.type === 'failed') {
        running.current = null;
        setFailed(true);
      } else if (running.current?.id === m.id) {
        performance.measure('tour:plan', { start: performance.now() - m.ms, duration: m.ms });
        const now: Answered = { id: m.id, request: running.current.request, answer: m.answer, ms: m.ms };
        setAnswered((before) => merge(before, now));
        if (m.answer.offers.length < OFFERS) running.current.early = true;
        else running.current = null;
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

  useEffect(() => {
    old.current = oldAdvice;
    send(request);
  }, [request, oldAdvice, send]);

  const retry = useCallback(() => {
    waiting.current = request;
    setFailed(false);
    setAttempt((n) => n + 1);
  }, [request]);

  return { cities, advice, answered, failed, retry };
}
