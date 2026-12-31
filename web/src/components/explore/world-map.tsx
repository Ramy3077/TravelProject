'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Maximize, Minus, Plus } from 'lucide-react';
import { MapRenderer, type Scene } from '@/lib/explore/renderer';
import type { MapView } from '@/lib/explore/urlState';

interface WorldMapProps {
  scene: Scene | null;
  /** Read once, on mount. */
  initialView: MapView | null;
  onView: (view: MapView | null) => void;
  onSelect: (index: number) => void;
  /** Open the trip verdict for the selected city. */
  onOpen: () => void;
  /** Fly to `city` each time `n` changes. */
  flight: { city: number; n: number } | null;
  children?: React.ReactNode;
}

const DRAG_THRESHOLD = 5;

export function WorldMap({ scene, initialView, onView, onSelect, onOpen, flight, children }: WorldMapProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const landRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<MapRenderer | null>(null);
  const initialViewRef = useRef(initialView);
  const [grabsTouch, setGrabsTouch] = useState(false);

  // Keep the newest callback without rebuilding the renderer.
  const onViewRef = useRef(onView);
  useEffect(() => {
    onViewRef.current = onView;
  }, [onView]);

  useLayoutEffect(() => {
    const box = boxRef.current!;
    const renderer = new MapRenderer(landRef.current!, canvasRef.current!, initialViewRef.current, (v) => {
      setGrabsTouch(renderer.zoomedIn);
      onViewRef.current(v);
    });
    rendererRef.current = renderer;
    const observer = new ResizeObserver(() => {
      renderer.resize(box.clientWidth, box.clientHeight);
      setGrabsTouch(renderer.zoomedIn);
    });
    observer.observe(box);

    // React's wheel listener is passive, so zooming needs a native one.
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY > 0 && renderer.atMinZoom) return; // fully zoomed out: let the page scroll
      e.preventDefault();
      const r = box.getBoundingClientRect();
      const delta = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      renderer.zoomBy(Math.exp(-Math.max(-150, Math.min(150, delta)) * (e.ctrlKey ? 0.01 : 0.0022)), e.clientX - r.left, e.clientY - r.top);
    };
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      box.removeEventListener('wheel', onWheel);
      observer.disconnect();
      renderer.destroy();
      rendererRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (scene) rendererRef.current?.update(scene);
  }, [scene]);

  const selected = scene?.selected ?? -1;
  useEffect(() => {
    rendererRef.current?.reveal(selected);
  }, [selected]);

  useEffect(() => {
    if (flight) rendererRef.current?.focus(flight.city);
  }, [flight]);

  // ---- Pointer: drag to pan, pinch to zoom, tap to select ----
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ moved: false, startX: 0, startY: 0, lastTap: 0 });

  const local = (e: React.PointerEvent) => {
    const r = boxRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const p = local(e);
    if (pointers.current.size === 0) Object.assign(gesture.current, { moved: false, startX: p.x, startY: p.y });
    else gesture.current.moved = true; // a second finger is never a tap
    pointers.current.set(e.pointerId, p);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const p = local(e);
    const prev = pointers.current.get(e.pointerId);
    if (!prev) {
      if (e.pointerType === 'mouse') {
        const i = renderer.cityAt(p.x, p.y, 12);
        renderer.setHover(i);
        e.currentTarget.classList.toggle('cursor-pointer', i >= 0);
      }
      return;
    }
    const g = gesture.current;
    if (pointers.current.size === 1) {
      if (!g.moved && Math.hypot(p.x - g.startX, p.y - g.startY) < DRAG_THRESHOLD) return;
      g.moved = true;
      renderer.setHover(-1);
      renderer.panBy(p.x - prev.x, p.y - prev.y);
    } else {
      const other = [...pointers.current].find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(prev.x - other.x, prev.y - other.y);
      const after = Math.hypot(p.x - other.x, p.y - other.y);
      renderer.panBy((p.x - prev.x) / 2, (p.y - prev.y) / 2);
      if (before > 0) renderer.zoomBy(after / before, (p.x + other.x) / 2, (p.y + other.y) / 2);
    }
    pointers.current.set(e.pointerId, p);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const renderer = rendererRef.current;
    if (!pointers.current.delete(e.pointerId) || !renderer || gesture.current.moved || e.type === 'pointercancel') return;
    const p = local(e);
    const now = performance.now();
    if (now - gesture.current.lastTap < 300) {
      gesture.current.lastTap = 0;
      renderer.zoomBy(2, p.x, p.y, true);
      return;
    }
    gesture.current.lastTap = now;
    onSelect(renderer.cityAt(p.x, p.y, e.pointerType === 'mouse' ? 12 : 26));
  };

  // ---- Keyboard ----
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const renderer = rendererRef.current;
      if (!renderer || e.ctrlKey || e.metaKey || e.altKey || e.target !== e.currentTarget) return;
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (dir) {
        if (e.shiftKey) {
          renderer.panBy(-dir[0] * 120, -dir[1] * 120, true);
        } else {
          const i = renderer.neighbour(dir[0], dir[1]);
          if (i >= 0) onSelect(i);
        }
      } else if (e.key === '+' || e.key === '=') renderer.zoomBy(1.6, undefined, undefined, true);
      else if (e.key === '-' || e.key === '_') renderer.zoomBy(1 / 1.6, undefined, undefined, true);
      else if (e.key === '0') renderer.reset();
      else if (e.key === 'Enter') onOpen();
      else if (e.key === 'Escape') onSelect(-1);
      else return;
      e.preventDefault();
    },
    [onSelect, onOpen],
  );

  const control = 'size-11 grid place-items-center bg-card/95 hover:bg-accent text-foreground border-border';
  return (
    <div className="relative size-full">
      <div
        ref={boxRef}
        role="application"
        tabIndex={0}
        aria-label="World map of cities"
        aria-describedby="map-help"
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => rendererRef.current?.setHover(-1)}
        style={{ touchAction: grabsTouch ? 'none' : 'pan-y' }}
        className="absolute inset-0 overflow-hidden rounded-lg select-none outline-none focus-visible:ring-3 focus-visible:ring-[var(--route)] focus-visible:ring-inset"
      >
        <canvas ref={landRef} aria-hidden="true" className="absolute inset-0 size-full" />
        <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 size-full" />
      </div>
      <p id="map-help" className="sr-only">
        Arrow keys move between cities, Enter opens the trip, plus and minus zoom, Shift with arrows pans, zero resets and
        Escape clears. The list after the map holds the same cities.
      </p>
      <div className="absolute right-3 bottom-3 flex flex-col rounded-lg border border-border shadow-sm overflow-hidden">
        <button type="button" aria-label="Zoom in" className={`${control} border-b`} onClick={() => rendererRef.current?.zoomBy(1.8, undefined, undefined, true)}>
          <Plus className="size-5" />
        </button>
        <button type="button" aria-label="Zoom out" className={`${control} border-b`} onClick={() => rendererRef.current?.zoomBy(1 / 1.8, undefined, undefined, true)}>
          <Minus className="size-5" />
        </button>
        <button type="button" aria-label="Reset map" className={control} onClick={() => rendererRef.current?.reset()}>
          <Maximize className="size-4" />
        </button>
      </div>
      {children}
    </div>
  );
}
