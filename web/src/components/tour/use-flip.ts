'use client';

import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Rows that survive a re-plan slide from where they were to where they are;
 * new ones rise in. Rows are matched by `data-flip`.
 */
export function useFlip(list: RefObject<HTMLElement | null>, key: unknown, still: boolean): void {
  const before = useRef<Map<string, number> | null>(null);
  useLayoutEffect(() => {
    const root = list.current;
    if (!root) return;
    const top = root.getBoundingClientRect().top;
    const now = new Map<string, number>();
    const rows = [...root.querySelectorAll<HTMLElement>('[data-flip]')];
    // offsetTop ignores running transforms, so a quick second change starts from the right place.
    for (const el of rows) now.set(el.dataset.flip!, el.offsetTop);
    const old = before.current;
    before.current = now;
    if (!old || still || top > window.innerHeight * 3) return;
    for (const el of rows) {
      const was = old.get(el.dataset.flip!);
      const is = now.get(el.dataset.flip!)!;
      if (was === is) continue;
      el.animate(
        was === undefined
          ? [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }]
          : [{ transform: `translateY(${was - is}px)` }, { transform: 'none' }],
        { duration: was === undefined ? 420 : 520, easing: 'cubic-bezier(0.22, 0.8, 0.25, 1)' },
      );
    }
  }, [list, key, still]);
}
