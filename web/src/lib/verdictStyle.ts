import type { Confidence, Verdict } from '@/lib/engine/types';

// Shared wording and map colours, so a verdict reads the same in both views.

export const VERDICT_LABELS: Record<Verdict, string> = {
  comfortable: 'Comfortably affordable',
  feasible: 'Within budget',
  tight: "It'll be tight",
  over: 'Over budget',
};

export const VERDICT_SHORT: Record<Verdict, string> = {
  comfortable: 'Comfortable',
  feasible: 'Within budget',
  tight: 'Tight',
  over: 'Over budget',
};

export const CAVEAT_LABELS = {
  little_margin_at_high_end: 'Affordable, little margin if costs run high',
  may_exceed_at_high_end: 'Within budget, but could run over at the high end',
} as const;

/**
 * Checked pairwise for colour-blind separation on white (worst pair ΔE 8.0).
 * Never used alone: legend, list and card name the verdict, and over-budget
 * cities are also drawn smaller.
 */
export const VERDICT_COLOURS: Record<Verdict, string> = {
  comfortable: '#08704a',
  feasible: '#4a90e8',
  tight: '#f0a202',
  over: '#dc6a62',
};

export const CONFIDENCE_STYLE: Record<Confidence, { color: string; label: string }> = {
  high: { color: 'bg-green-100 text-green-800 border-green-200', label: 'High' },
  medium: { color: 'bg-yellow-100 text-yellow-800 border-yellow-200', label: 'Medium' },
  low: { color: 'bg-orange-100 text-orange-800 border-orange-200', label: 'Low' },
};
