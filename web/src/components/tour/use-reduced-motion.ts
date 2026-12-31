'use client';

import { useSyncExternalStore } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';
const subscribe = (fn: () => void) => {
  const m = window.matchMedia(QUERY);
  m.addEventListener('change', fn);
  return () => m.removeEventListener('change', fn);
};
export const useReducedMotion = (): boolean => useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);
