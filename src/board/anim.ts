/**
 * Motion: makes cards glide to wherever the layout puts them, with no per-game animation bookkeeping.
 *
 * Give every visible card a stable key (e.g. `hand:3:AS#0`, `pile:7H#1`) and ask for its position every frame:
 *   const p = motion.at(key, target, now);   // interpolates towards `target` when it changed
 *   drawCard(ctx, card, p.x, p.y, p.w, { angle: p.angle });
 * A key seen for the first time starts at `motion.from(key, ...)` if one was set (e.g. the deck, for a deal),
 * else at the target. Keep calling pc.animate() while `motion.busy(now)` is true.
 *
 * Tip: when a card moves between zones (hand -> pile) its key changes. Call `motion.handoff(oldKey, newKey)` or
 * `motion.from(newKey, lastPosOfOldKey)` so the new key starts where the old one was.
 */
import type { Placed } from './layout';

interface Track {
  from: Placed;
  to: Placed;
  start: number;
  dur: number;
  seen: number;
}

const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class Motion {
  private tracks = new Map<string, Track>();
  private origins = new Map<string, { p: Placed; delay: number }>();
  private until = 0;
  private frame = 0;

  constructor(public dur = 280) {}

  /** Where a not-yet-seen key should start (and an optional delay, for dealing one by one). */
  from(key: string, p: Placed, delay = 0): void {
    if (!this.tracks.has(key)) this.origins.set(key, { p: { ...p }, delay });
  }

  /** The current position of `key`, if it is tracked. */
  last(key: string, now: number): Placed | null {
    const t = this.tracks.get(key);
    return t ? this.interp(t, now) : null;
  }

  /** Start `newKey` where `oldKey` currently is. */
  handoff(oldKey: string, newKey: string, now: number): void {
    const p = this.last(oldKey, now);
    if (p) this.from(newKey, p);
  }

  /** Position of `key` this frame, moving towards `target`. */
  at(key: string, target: Placed, now: number, dur = this.dur): Placed {
    let t = this.tracks.get(key);
    if (!t) {
      const o = this.origins.get(key);
      this.origins.delete(key);
      t = { from: o ? o.p : target, to: target, start: now + (o?.delay ?? 0), dur: o ? dur : 0, seen: this.frame };
      this.tracks.set(key, t);
      if (o) this.until = Math.max(this.until, t.start + dur);
    } else if (t.to.x !== target.x || t.to.y !== target.y || t.to.angle !== target.angle || t.to.w !== target.w) {
      t.from = this.interp(t, now);
      t.to = target;
      t.start = now;
      t.dur = dur;
      this.until = Math.max(this.until, now + dur);
    }
    t.seen = this.frame;
    return this.interp(t, now);
  }

  private interp(t: Track, now: number): Placed {
    if (t.dur <= 0 || now >= t.start + t.dur) return t.to;
    if (now <= t.start) return t.from;
    const k = ease((now - t.start) / t.dur);
    return { x: lerp(t.from.x, t.to.x, k), y: lerp(t.from.y, t.to.y, k), angle: lerp(t.from.angle, t.to.angle, k), w: lerp(t.from.w, t.to.w, k) };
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

/** Stable keys for a list that may contain duplicates (two decks): ['AS#0', 'AS#1', '7H#0']. */
export function keysFor(cards: readonly string[], prefix = ''): string[] {
  const seen = new Map<string, number>();
  return cards.map((c) => {
    const n = seen.get(c) ?? 0;
    seen.set(c, n + 1);
    return `${prefix}${c}#${n}`;
  });
}
