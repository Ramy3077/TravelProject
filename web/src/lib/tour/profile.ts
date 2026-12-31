import type { Plan } from './types';

// The trip as a stage profile. Drawn by the day strip, the shared picture and the printed sheet.

/** Bottom to top: the daily basics are the ground, and travel days stand up as peaks. */
export const LAYERS = ['around', 'food', 'bed', 'travel'] as const;
const N = LAYERS.length;
/** How much of each day its slopes may take. The flat middle is the day's true figure. */
const SLOPE = 0.24;

export interface Shape { days: number; top: number; v: number[] }

export const shapeOf = (plan: Plan): Shape => ({
  days: plan.days.length,
  top: Math.max(...plan.days.map((d) => d.total)),
  v: plan.days.flatMap((d) => LAYERS.map((k) => d[k])),
});

/** The outline of one layer, day by day, over the layers below it. */
export function outline(s: Shape, layer: number, w: number, h: number): string {
  const step = w / s.days;
  const count = Math.max(Math.ceil(s.days), s.v.length / N);
  const level = (day: number, upTo: number) => {
    let sum = 0;
    for (let k = 0; k < upTo; k++) sum += s.v[day * N + k] ?? 0;
    return h - (sum / s.top) * h;
  };
  const edge = (upTo: number, back: boolean) => {
    let d = '';
    for (let j = 0; j < count; j++) {
      const i = back ? count - 1 - j : j;
      const y = level(i, upTo);
      const [a, b] = [(i + SLOPE) * step, (i + 1 - SLOPE) * step];
      const [x0, x1] = back ? [b, a] : [a, b];
      if (j === 0) d += `${back ? 'L' : 'M'}${back ? w * (count / s.days) : 0} ${y.toFixed(1)}L${x0.toFixed(1)} ${y.toFixed(1)}`;
      else {
        const py = level(back ? i + 1 : i - 1, upTo);
        const mid = back ? (i + 1) * step : i * step;
        d += `C${mid.toFixed(1)} ${py.toFixed(1)} ${mid.toFixed(1)} ${y.toFixed(1)} ${x0.toFixed(1)} ${y.toFixed(1)}`;
      }
      d += `L${x1.toFixed(1)} ${y.toFixed(1)}`;
      if (j === count - 1) d += `L${back ? 0 : (w * (count / s.days)).toFixed(1)} ${y.toFixed(1)}`;
    }
    return d;
  };
  return `${edge(layer + 1, false)}${edge(layer, true)}Z`;
}
