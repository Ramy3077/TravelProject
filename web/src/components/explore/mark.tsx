import { BASES, VERDICTS } from '@/lib/explore/compute';
import { VERDICT_COLOURS } from '@/lib/verdictStyle';

/** The map's dot as an icon, for the legend, list and card. */
export function Mark({ code, basis, colour, className = 'size-3.5' }: { code?: number; basis: number; colour?: string; className?: string }) {
  const c = colour ?? VERDICT_COLOURS[VERDICTS[code ?? 0]];
  return (
    <svg viewBox="0 0 14 14" aria-hidden="true" className={`shrink-0 ${className}`}>
      {BASES[basis] === 'city' && <circle cx="7" cy="7" r="6" fill={c} />}
      {BASES[basis] === 'country' && <circle cx="7" cy="7" r="4.9" fill="#fff" stroke={c} strokeWidth="2.2" />}
      {BASES[basis] === 'rough' && <path d="M7 1.2 12.8 7 7 12.8 1.2 7Z" fill="#fff" stroke={c} strokeWidth="1.6" />}
    </svg>
  );
}
