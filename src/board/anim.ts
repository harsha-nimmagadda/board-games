/**
 * Motion: makes pieces glide or hop to wherever the layout puts them, with no per-game animation bookkeeping.
 *
 * Give every piece a stable key (e.g. `pawn:0`) and ask for its position every frame:
 *   const p = motion.at(key, target, now);
 *   drawPawn(ctx, p.x, p.y, r, color);
 * For race games, call `motion.path(key, points, msPerStep)` when a move happens so the piece hops square-by-square.
 */
import { reducedMotion } from './motion';
import type { Placed, Pt } from './layout';
import { compilePath, samplePath, type CompiledPath, type PathPoint } from './path';

interface Track {
  from: Required<Placed>;
  to: Required<Placed>;
  start: number;
  dur: number;
  seen: number;
  path: CompiledPath | null;
}

const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const norm = (p: Placed): Required<Placed> => ({ x: p.x, y: p.y, angle: p.angle ?? 0, w: p.w ?? 0 });

export class Motion {
  private tracks = new Map<string, Track>();
  private origins = new Map<string, { p: Required<Placed>; delay: number }>();
  private until = 0;
  private frame = 0;

  constructor(public dur = 260) {}

  /** Where a not-yet-seen key should start (and an optional delay). */
  from(key: string, p: Placed, delay = 0): void {
    if (!this.tracks.has(key)) this.origins.set(key, { p: norm(p), delay });
  }

  /** The current position of `key`, if it is tracked. */
  last(key: string, now: number): Required<Placed> | null {
    const t = this.tracks.get(key);
    return t ? this.interp(t, now) : null;
  }

  /** Start `newKey` where `oldKey` currently is. */
  handoff(oldKey: string, newKey: string, now: number): void {
    const p = this.last(oldKey, now);
    if (p) this.from(newKey, p);
  }

  /**
   * Animate `key` along a sequence of waypoints with a small hop per step.
   * Call this when a move starts; then continue calling `motion.at(key, target, now)` each frame.
   */
  path(
    key: string,
    points: readonly (Pt | PathPoint)[],
    msPerStep = 135,
    opts: { delay?: number; hop?: number; now?: number } = {},
  ): void {
    const start = (opts.now ?? (typeof performance !== 'undefined' ? performance.now() : 0)) + (opts.delay ?? 0);
    if (reducedMotion()) return; // at() then places the piece straight on its target
    const compiled = compilePath(points, msPerStep, start, opts.hop ?? 8);
    if (!compiled) return;
    const prev = this.tracks.get(key);
    const startPlaced: Required<Placed> = { x: compiled.startPt.x, y: compiled.startPt.y, angle: prev?.to.angle ?? 0, w: prev?.to.w ?? 0 };
    const endPlaced: Required<Placed> = { x: compiled.endPt.x, y: compiled.endPt.y, angle: prev?.to.angle ?? 0, w: prev?.to.w ?? 0 };
    this.origins.delete(key);
    this.tracks.set(key, {
      from: startPlaced,
      to: endPlaced,
      start: compiled.startTime,
      dur: compiled.endTime - compiled.startTime,
      seen: this.frame,
      path: compiled,
    });
    this.until = Math.max(this.until, compiled.endTime);
  }

  /** Current step index (1-based) if `key` is running a path animation, or 0 if waiting/none. */
  pathStep(key: string, now: number): number {
    const t = this.tracks.get(key);
    if (!t?.path) return 0;
    return samplePath(t.path, now).step;
  }

  /** True if `key` is currently animating along a path. */
  pathBusy(key: string, now: number): boolean {
    const t = this.tracks.get(key);
    return !!t?.path && now < t.path.endTime;
  }

  /** Position of `key` this frame, moving towards `target`. */
  at(key: string, target: Placed, now: number, dur = this.dur): Required<Placed> {
    if (reducedMotion()) dur = 0;
    const tgt = norm(target);
    let t = this.tracks.get(key);
    if (!t) {
      const o = this.origins.get(key);
      this.origins.delete(key);
      t = { from: o ? o.p : tgt, to: tgt, start: now + (o?.delay ?? 0), dur: o ? dur : 0, seen: this.frame, path: null };
      this.tracks.set(key, t);
      if (o) this.until = Math.max(this.until, t.start + dur);
    } else if (t.path) {
      // While a path is running, keep tracking until it finishes; update endpoint if layout resized.
      if (now >= t.path.endTime) {
        t.path = null;
        t.to = tgt;
        t.from = tgt;
        t.dur = 0;
      }
    } else if (t.to.x !== tgt.x || t.to.y !== tgt.y || t.to.angle !== tgt.angle || t.to.w !== tgt.w) {
      t.from = this.interp(t, now);
      t.to = tgt;
      t.start = now;
      t.dur = dur;
      this.until = Math.max(this.until, now + dur);
    }
    t.seen = this.frame;
    return this.interp(t, now);
  }

  private interp(t: Track, now: number): Required<Placed> {
    if (t.path) {
      const s = samplePath(t.path, now);
      return { x: s.x, y: s.y, angle: t.to.angle, w: t.to.w };
    }
    if (t.dur <= 0 || now >= t.start + t.dur) return t.to;
    if (now <= t.start) return t.from;
    const k = ease((now - t.start) / t.dur);
    return {
      x: lerp(t.from.x, t.to.x, k),
      y: lerp(t.from.y, t.to.y, k),
      angle: lerp(t.from.angle, t.to.angle, k),
      w: lerp(t.from.w, t.to.w, k),
    };
  }

  /** Forget every position, so the next frame draws everything in place (board resized or turned). */
  clear(): void {
    this.tracks.clear();
    this.origins.clear();
    this.until = 0;
  }

  /** True while something is still moving: keep the canvas animating. */
  busy(now: number): boolean {
    return now < this.until;
  }

  /** Call once at the end of each frame: forgets keys that were not drawn this frame. */
  endFrame(): void {
    for (const [k, t] of this.tracks) if (t.seen !== this.frame) this.tracks.delete(k);
    this.frame++;
  }

  /** Remaining animation time in ms (use with pc.animate). */
  remaining(now: number): number {
    return Math.max(0, this.until - now);
  }
}
