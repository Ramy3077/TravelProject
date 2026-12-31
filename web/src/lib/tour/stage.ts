import {
  PAD, ROUTE, INK, drawHome, drawLettering, drawStop, drawTrack, frame, hold, onMap, placeLettering, placeNames, sceneOf, wholeTrip,
  type Look, type NameSpot, type Point, type RouteScene, type View,
} from './draw';
import { MAP_HEIGHT, MAP_WIDTH, toMap } from './projection';
import type { Candidate } from './planner';
import type { Plan } from './types';

// The live map. The relief is a plain picture moved by the compositor; one canvas
// above it holds everything that changes. It only draws while something moves.

/** Milliseconds per leg on the first telling, and at most this long in all. */
const LEG_MS = 1150;
const TELLING_MS = 8500;
/** A re-plan is an edit, not a new story: only the changed end is redrawn, quickly. */
const REPLAN_MS = 420;
const RELIEF_CSS_SCALE = 2; // the picture is laid out at this many CSS pixels per map unit

interface Ghost { scene: RouteScene; from: number; start: number }

export class MapStage {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly look: Look;
  private dpr = 1;
  private scene: RouteScene | null = null;
  private dots: { c: Candidate; at: Point; banned: boolean }[] = [];
  private visited = new Set<string>();
  private view: View | null = null;
  private goal: View = { x: 0, y: 0, k: 1 };
  private wide = false;
  private names: NameSpot[] = [];
  private lettering = new Set<string>();
  private active: number | null = null;
  private hover: Candidate | null = null;
  private frameId = 0;
  private lastFrame = 0;
  /** The drawn journey: legs done, and the run that is drawing it. */
  private done = 0;
  private run: { from: number; start: number; per: number; follow: boolean } | null = null;
  private reached: number[] = [];
  private ghost: Ghost | null = null;
  private glide: { from: View; start: number; ms: number } | null = null;
  private legsTold = -1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly relief: HTMLElement,
    type: Pick<Look, 'serif' | 'sans'>,
    private reduced: boolean,
    private readonly onLegs: (legsDone: number) => void,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.look = { width: 0, height: 0, nameSize: 19, nights: true, ...type };
    void document.fonts?.ready.then(() => this.settle());
  }

  destroy(): void {
    cancelAnimationFrame(this.frameId);
    this.frameId = -1;
  }

  setReduced(on: boolean): void {
    this.reduced = on;
    if (on) this.finish();
  }

  resize(width: number, height: number): void {
    if (!width || !height || (width === this.look.width && height === this.look.height)) return;
    this.look.width = width;
    this.look.height = height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
    this.settle();
    this.glide = null;
    if (!this.run?.follow) this.view = this.goal;
    this.paint(performance.now()); // now, not next frame: resizing a canvas clears it
  }

  setCities(cities: readonly Candidate[], bans: readonly string[]): void {
    const out = new Set(bans);
    this.dots = cities.map((c) => ({ c, at: toMap(c.lat, c.lon), banned: out.has(c.id) }));
    this.wake();
  }

  setPlan(plan: Plan | null): void {
    const before = this.scene;
    const now = performance.now();
    this.scene = plan ? sceneOf(plan) : null;
    this.visited = new Set(plan?.stops.map((s) => s.city.id));
    if (!this.scene) {
      this.run = null;
      this.reached = [];
      this.done = 0;
      this.settle();
      this.moveTo();
      return;
    }
    const legs = this.scene.tracks.length;
    if (before && before.key === this.scene.key) {
      this.settle(); // same cities: nights or prices changed, nothing to redraw
      this.moveTo();
      return;
    }
    if (!before) {
      this.play();
      return;
    }
    // Keep the part of the journey both trips share; let the old end fade as the new one draws.
    const [a, b] = [before.key.split('>'), this.scene.key.split('>')];
    let shared = 0;
    while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared++;
    const from = Math.max(0, Math.min(shared - 1, this.done));
    this.ghost = this.reduced ? null : { scene: before, from, start: now };
    this.reached = this.reached.slice(0, from);
    this.legsTold = -1;
    this.settle();
    if (this.reduced) {
      this.finish();
      return;
    }
    this.run = { from, start: now + 120, per: Math.min(REPLAN_MS, 2200 / (legs - from)), follow: false };
    this.moveTo();
  }

  /** Tell the journey from the door, with the camera alongside. */
  play(): void {
    if (!this.scene) return;
    this.settle();
    this.reached = [];
    this.legsTold = -1;
    this.ghost = null;
    if (this.reduced || this.wide) {
      this.view = this.view ?? this.goal;
      if (this.reduced) {
        this.finish();
        return;
      }
    }
    const legs = this.scene.tracks.length;
    this.glide = null;
    if (!this.view) this.view = this.shot(0, 0);
    this.run = { from: 0, start: performance.now() + 350, per: Math.min(LEG_MS, TELLING_MS / legs), follow: !this.wide };
    this.wake();
  }

  /** Straight to the end: for paper, reduced motion and anyone who taps to skip. */
  finish(): void {
    if (!this.scene) return;
    this.run = null;
    this.ghost = null;
    this.glide = null;
    this.done = this.scene.tracks.length;
    this.reached = this.scene.stops.map(() => -1e6);
    this.tell(this.done);
    this.settle();
    this.view = this.goal;
    this.paint(performance.now());
  }

  get playing(): boolean {
    return this.run?.follow === true;
  }

  setWide(on: boolean): void {
    this.wide = on;
    if (this.run) this.run.follow = false;
    this.settle();
    this.moveTo();
  }

  setActive(i: number | null): void {
    if (i === this.active) return;
    this.active = i;
    this.wake();
  }

  setHover(c: Candidate | null): void {
    if (c === this.hover) return;
    this.hover = c;
    this.wake();
  }

  /** The nearest city within reach of a pointer. A stop is easier to hit than a plain dot beside it. */
  cityAt(x: number, y: number, reach: number): Candidate | null {
    if (!this.view) return null;
    const { view } = this;
    let best: Candidate | null = null;
    let near = reach;
    for (const { c, at } of this.dots) {
      const d = Math.hypot((at[0] - view.x) * view.k - x, (at[1] - view.y) * view.k - y) * (this.visited.has(c.id) ? 0.6 : 1);
      if (d < near) [best, near] = [c, d];
    }
    return best;
  }

  // ---- camera ----

  private settle(): void {
    const { look, scene } = this;
    if (!look.width) return;
    const small = look.width < 560;
    const many = (scene?.stops.length ?? 0) > 9;
    look.nameSize = small || many ? 15 : 20;
    look.nights = !small && !many;
    this.goal = frame(this.wide || !scene ? [] : wholeTrip(scene), look.width, look.height, small ? 1.7 : 2.5, small ? { x: 0.14, top: 0.14, bottom: 0.16 } : undefined);
    this.names = scene ? placeNames(this.ctx, scene, this.goal, look) : [];
    this.lettering = placeLettering(this.ctx, scene, this.names, this.goal, look);
    this.wake();
  }

  private moveTo(): void {
    if (!this.look.width) return;
    if (!this.view || this.reduced) this.view = this.goal;
    else this.glide = { from: this.view, start: performance.now(), ms: 900 };
    this.wake();
  }

  /** Where the camera wants to be while a leg is being drawn: close to the traveller, with the next stop in sight. */
  private shot(leg: number, share: number): View {
    const { scene, look, goal } = this;
    const pts = scene!.tracks[leg].points;
    const at = pts[Math.round(share * (pts.length - 1))];
    const next = pts[pts.length - 1];
    const seen = [at, next, pts[0]].filter(onMap);
    const close = frame(seen.length ? seen : [next], look.width, look.height, goal.k * 1.9, { x: 0.24, top: 0.26, bottom: 0.26 });
    const k = Math.max(goal.k, close.k);
    const lead: Point = onMap(at) ? [at[0] * 0.65 + next[0] * 0.35, at[1] * 0.65 + next[1] * 0.35] : [close.x + look.width / 2 / close.k, close.y + look.height / 2 / close.k];
    return hold({ k, x: lead[0] - look.width / 2 / k, y: lead[1] - look.height / 2 / k }, look.width, look.height);
  }

  // ---- time ----

  private wake(): void {
    if (this.frameId !== 0) return;
    this.lastFrame = 0;
    this.frameId = requestAnimationFrame(this.step);
  }

  private tell(legs: number): void {
    if (legs === this.legsTold) return;
    this.legsTold = legs;
    this.onLegs(legs);
  }

  private step = (now: number): void => {
    this.frameId = 0;
    if (!this.look.width) return;
    const dt = this.lastFrame ? Math.min(60, now - this.lastFrame) : 16;
    this.lastFrame = now;
    const { scene, run } = this;
    let want: View | null = null;
    if (run && scene) {
      const legs = scene.tracks.length;
      const raw = Math.min(legs, Math.max(run.from, run.from + (now - run.start) / run.per));
      const whole = Math.min(legs, Math.floor(raw));
      const f = raw - whole;
      // Each leg sets off gently, and pauses for a breath on arrival.
      const g = Math.min(1, f / 0.84);
      const share = g < 0.5 ? 4 * g ** 3 : 1 - (-2 * g + 2) ** 3 / 2;
      this.done = whole + share;
      const here = whole + (share >= 0.995 ? 1 : 0);
      for (let i = 0; i < Math.min(here, scene.stops.length); i++) this.reached[i] ??= now;
      this.tell(run.follow ? here : legs); // a re-plan leaves the days standing and only moves the line
      if (run.follow && whole < legs - 1) want = this.shot(whole, share);
      if (raw >= legs) {
        this.run = null;
        this.done = legs;
      }
    }
    if (this.glide) {
      const t = Math.min(1, (now - this.glide.start) / this.glide.ms);
      const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      this.view = blend(this.glide.from, this.goal, e, this.look);
      if (t === 1) this.glide = null;
    } else {
      const to = want ?? this.goal;
      const v = this.view ?? to;
      const near = Math.abs(to.k - v.k) / to.k < 0.0008 && Math.hypot(to.x - v.x, to.y - v.y) * to.k < 0.3;
      this.view = near ? to : blend(v, to, 1 - Math.exp(-dt / (want ? 420 : 340)), this.look);
    }
    this.paint(now);
    const popping = this.reached.some((t) => now - t < 460);
    const still = this.view.x === (want ?? this.goal).x && this.view.k === (want ?? this.goal).k;
    if (this.run || this.glide || this.ghost || popping || !still) this.frameId = requestAnimationFrame(this.step);
  };

  private paint(now: number): void {
    const { ctx, look, scene } = this;
    const view = this.view;
    if (!view || !look.width) return;
    const s = view.k / RELIEF_CSS_SCALE;
    this.relief.style.transform = `translate3d(${(-(view.x + PAD) * view.k).toFixed(2)}px, ${(-(view.y + PAD) * view.k).toFixed(2)}px, 0) scale(${s.toFixed(5)})`;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, look.width, look.height);
    drawLettering(ctx, view, look, this.lettering);

    // Every other city the planner knows: quiet until looked for.
    const r = Math.min(2.6, 0.9 + view.k * 0.5);
    ctx.fillStyle = 'rgba(32, 66, 74, 0.42)';
    ctx.beginPath();
    for (const { c, at, banned } of this.dots) {
      if (banned || this.visited.has(c.id)) continue;
      const [x, y] = [(at[0] - view.x) * view.k, (at[1] - view.y) * view.k];
      if (x < -5 || y < -5 || x > look.width + 5 || y > look.height + 5) continue;
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, 7);
    }
    ctx.fill();
    for (const { at, banned } of this.dots) {
      if (!banned) continue;
      const [x, y] = [(at[0] - view.x) * view.k, (at[1] - view.y) * view.k];
      ctx.beginPath();
      ctx.moveTo(x - 4, y - 4);
      ctx.lineTo(x + 4, y + 4);
      ctx.moveTo(x + 4, y - 4);
      ctx.lineTo(x - 4, y + 4);
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }

    if (this.ghost) {
      const t = (now - this.ghost.start) / 450;
      if (t >= 1) this.ghost = null;
      else {
        const { scene: old, from } = this.ghost;
        old.tracks.forEach((track, i) => i >= from && drawTrack(ctx, track, view, 1, true, 0.7 * (1 - t)));
      }
    }
    if (scene) {
      const legs = scene.tracks.length;
      scene.tracks.forEach((t, i) => drawTrack(ctx, t, view, Math.min(1, this.done - i), i === 0 || i === legs - 1));
      drawHome(ctx, scene, view, look);
      // The stop being looked at goes last, on top.
      const order = scene.stops.map((_, i) => i).sort((a, b) => Number(a === this.active) - Number(b === this.active));
      for (const i of order) {
        const since = this.reached[i] === undefined ? 0 : (now - this.reached[i]) / 450;
        drawStop(ctx, scene, i, this.names[i], view, look, Math.min(1, since), this.active === i);
      }
      if (this.run) {
        const i = Math.min(legs - 1, Math.floor(this.done));
        const pts = scene.tracks[i].points;
        const p = pts[Math.min(pts.length - 1, Math.round((this.done - i) * (pts.length - 1)))];
        const [x, y] = [(p[0] - view.x) * view.k, (p[1] - view.y) * view.k];
        ctx.beginPath();
        ctx.arc(x, y, 11, 0, 7);
        ctx.fillStyle = 'rgba(214, 63, 35, 0.2)';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, 5.5, 0, 7);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = ROUTE;
        ctx.stroke();
      }
    }
    if (this.hover && !this.visited.has(this.hover.id)) {
      const at = toMap(this.hover.lat, this.hover.lon);
      const [x, y] = [(at[0] - view.x) * view.k, (at[1] - view.y) * view.k];
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, 7);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.font = `600 14px ${look.serif}`;
      const right = x < look.width - 120;
      ctx.textAlign = right ? 'left' : 'right';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(250,250,243,.94)';
      ctx.strokeText(this.hover.name, x + (right ? 11 : -11), y);
      ctx.fillStyle = INK;
      ctx.fillText(this.hover.name, x + (right ? 11 : -11), y);
    }
  }
}

/** Zoom geometrically and carry the centre, so the ground never seems to slide. */
function blend(a: View, b: View, t: number, { width, height }: Look): View {
  if (t >= 1) return b;
  const k = a.k * (b.k / a.k) ** t;
  const [ax, ay] = [a.x + width / 2 / a.k, a.y + height / 2 / a.k];
  const [bx, by] = [b.x + width / 2 / b.k, b.y + height / 2 / b.k];
  return hold({ k, x: ax + (bx - ax) * t - width / 2 / k, y: ay + (by - ay) * t - height / 2 / k }, width, height);
}

export const RELIEF_STYLE = {
  width: (MAP_WIDTH + 2 * PAD) * RELIEF_CSS_SCALE,
  height: (MAP_HEIGHT + 2 * PAD) * RELIEF_CSS_SCALE,
} as const;
