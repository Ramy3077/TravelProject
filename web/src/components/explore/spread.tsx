'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { DisplayCurrency } from '@/lib/currency';
import { valueText } from '@/lib/explore/cityView';
import { edgesOf, rangeBetween, valueAt, type Axis, type Metric, type Range } from '@/lib/explore/metrics';

/**
 * How one measure is spread over the cities, and a brush over it. Pale bars are every
 * city, coloured bars the ones still in. Drag across to keep a stretch, tap to let go.
 */
export function Spread({ metric: m, axis, all, kept, unknown, range, colourOf, marks, budget, currency, painted, onRange, onPaint }: {
  metric: Metric;
  axis: Axis;
  all: Uint32Array;
  kept: Uint32Array;
  unknown: number;
  range: Range | undefined;
  colourOf: (bin: number) => string;
  /** Where chosen cities sit, 0 to 1. */
  marks: readonly { at: number; strong: boolean }[];
  /** Where the budget sits, 0 to 1, if this measure has one. */
  budget: number | null;
  currency: DisplayCurrency;
  /** Whether the map is coloured by this measure. */
  painted: boolean;
  onRange: (r: Range | null) => void;
  onPaint: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ anchor: number; before: Range | undefined; moved: boolean } | null>(null);
  // At most one new range a frame, however fast the pointer reports.
  const next = useRef<Range | null>(null);
  const frame = useRef(0);
  const [dragging, setDragging] = useState(false);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const { bins } = axis;
  const top = Math.max(1, ...all);
  const [from, to] = range ? edgesOf(axis, range) : [0, bins];
  const text = (edge: number) => valueText(m, valueAt(axis, edge / bins), currency);
  const upper = (edge: number) => valueText(m, valueAt(axis, edge / bins) - (axis.whole ? 1 : 0), currency);
  const said = !range ? 'Any' : range[0] === null ? `Up to ${upper(to)}` : range[1] === null ? `${text(from)} or more` : `${text(from)} to ${upper(to)}`;

  const edgeAt = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    return Math.min(bins, Math.max(0, ((clientX - r.left) / r.width) * bins));
  };
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const at = edgeAt(e.clientX);
    // Near an end of the brush: move that end. Anywhere else: start a new one.
    const reach = ((e.pointerType === 'mouse' ? 7 : 18) / box.current!.clientWidth) * bins;
    const nearFrom = Math.abs(at - from);
    const nearTo = Math.abs(at - to);
    const anchor = Math.min(nearFrom, nearTo) < reach && range ? (nearFrom < nearTo ? to : from) : at;
    drag.current = { anchor, before: range, moved: anchor !== at };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const at = edgeAt(e.clientX);
    if (!d.moved && Math.abs(at - d.anchor) < bins * 0.03) return;
    d.moved = true;
    const a = Math.floor(Math.min(at, d.anchor));
    const b = Math.ceil(Math.max(at, d.anchor));
    next.current = rangeBetween(axis, a, Math.max(a + 1, b));
    if (!frame.current) {
      setDragging(true);
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        onRange(next.current);
      });
    }
  };
  const up = (e: React.PointerEvent) => {
    setDragging(false);
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (e.type === 'pointercancel') {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      onRange(d.before ?? null); // the page scrolled instead
    }
    else if (!d.moved) onRange(null);
  };
  const key = (end: 0 | 1) => (e: React.KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 5, PageDown: -5, Home: -bins, End: bins }[e.key];
    if (!by) return;
    e.preventDefault();
    const a = Math.round(from);
    const b = Math.round(to);
    onRange(end === 0 ? rangeBetween(axis, Math.min(b - 1, Math.max(0, a + by)), b) : rangeBetween(axis, a, Math.max(a + 1, Math.min(bins, b + by))));
  };

  return (
    <div className="min-w-0">
      <button
        type="button" aria-pressed={painted} onClick={onPaint} title={`Colour the map by this. ${m.basis}`}
        className={`block max-w-full truncate text-sm! text-left pt-1 border-b-2 ${painted ? 'border-[var(--route)] font-semibold!' : 'border-transparent hover:border-border'}`}
      >
        {m.label}
      </button>
      <p className={`text-xs truncate tabular-nums ${range ? 'text-foreground font-medium' : 'text-muted-foreground'}`}>{said}</p>
      <div
        ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        data-dragging={dragging || undefined}
        className="relative h-14 mt-1 cursor-crosshair select-none touch-pan-y"
      >
        <svg viewBox={`0 0 ${bins} 100`} preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
          {range && <rect x={from} y={-4} width={to - from} height={108} className="fill-[var(--sea)]" opacity={0.1} />}
          {Array.from(all, (n, k) => n > 0 && <rect key={k} x={k + 0.08} width={0.84} y={100 - Math.max(2, (100 * n) / top)} height={Math.max(2, (100 * n) / top)} fill="#cbd6d2" />)}
          {Array.from(kept, (n, k) => {
            const h = n && Math.max(3, (100 * n) / top);
            return <rect key={k} x={k + 0.08} width={0.84} y={0} height={100} fill={colourOf(k)} className="spread-bar" style={{ transform: `scaleY(${h / 100})` }} />;
          })}
        </svg>
        <span aria-hidden="true" className="absolute inset-x-0 bottom-0 border-b border-[var(--ink-2)]/50" />
        {budget !== null && <span aria-hidden="true" className="absolute -top-1 bottom-0 w-0.5 bg-[var(--route)]" style={{ left: `calc(${100 * budget}% - 1px)` }} />}
        {marks.map((k, i) => (
          <span key={i} aria-hidden="true" style={{ left: `${100 * k.at}%` }}
            className={`spread-mark absolute -bottom-1.5 size-2 -translate-x-1/2 rotate-45 border border-white ${k.strong ? 'bg-[var(--ink)]' : 'bg-[var(--sea)]'}`} />
        ))}
        {([0, 1] as const).map((end) => (
          <span
            key={end} role="slider" tabIndex={0} onKeyDown={key(end)}
            aria-label={`${m.label}, ${end ? 'most' : 'least'}`} aria-valuemin={0} aria-valuemax={bins}
            aria-valuenow={Math.round(end ? to : from)} aria-valuetext={range?.[end] == null ? 'no limit' : end ? upper(to) : text(from)}
            style={{ left: `${(100 * (end ? to : from)) / bins}%` }}
            className={`absolute -inset-y-1 w-3 -translate-x-1/2 cursor-ew-resize outline-none grid place-items-center focus-visible:ring-2 focus-visible:ring-[var(--route)] rounded ${range ? '' : 'opacity-0 focus-visible:opacity-100'}`}
          >
            <span className="w-1 h-6 rounded-full bg-[var(--ink)]" />
          </span>
        ))}
      </div>
      <p className="flex justify-between text-[11px] text-muted-foreground tabular-nums pt-1.5" aria-hidden="true">
        <span>{text(0)}</span><span>{upper(bins)}{m.unit !== 'hours' && m.unit !== 'count' && m.unit !== 'days' && '+'}</span>
      </p>
      {unknown > 0 && <p className="text-[11px] text-muted-foreground">{unknown.toLocaleString('en-GB')} not known{range && ', left out'}</p>}
    </div>
  );
}
