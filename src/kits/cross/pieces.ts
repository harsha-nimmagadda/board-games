/** Sharing a square, picking a piece by touch, and playing events one after another. No drawing, no rules. */
import type { Pt } from '../../board';

/** Where `n` piles sit on one square, in cells from its centre, and how much they shrink. */
export function share(n: number): { dx: number; dy: number; k: number }[] {
  if (n <= 1) return [{ dx: 0, dy: 0, k: 1 }];
  if (n === 2) return [{ dx: -0.24, dy: 0, k: 0.78 }, { dx: 0.24, dy: 0, k: 0.78 }];
  return Array.from({ length: n }, (_, i) => ({ dx: i % 2 ? 0.25 : -0.25, dy: i < 2 ? -0.24 : 0.24, k: 0.66 }));
}

/** Group pieces by key, keeping first-seen order. */
export function piles<T>(items: readonly T[], key: (t: T) => string | number): T[][] {
  const m = new Map<string | number, T[]>();
  for (const it of items) {
    const k = key(it);
    const g = m.get(k);
    if (g) g.push(it);
    else m.set(k, [it]);
  }
  return [...m.values()];
}

/** The closest spot within `reach` px of a tap. */
export function nearest<T extends { pt: Pt }>(p: Pt, spots: readonly T[], reach: number): T | null {
  let best: T | null = null;
  let bd = reach;
  for (const s of spots) {
    const d = Math.hypot(p.x - s.pt.x, p.y - s.pt.y);
    if (d <= bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}

/**
 * Plays board events in order: each starts when the one before has finished, however fast they arrive.
 * If the board falls too far behind, it catches up at once.
 */
export class Stage {
  /** When everything shown so far is over. */
  until = 0;
  private jobs: { id: ReturnType<typeof setTimeout>; fn: () => void }[] = [];

  constructor(private maxLag = 1500) {}

  /** Start time for a new event. */
  next(now: number): number {
    if (this.until - now > this.maxLag) this.until = now;
    return Math.max(now, this.until);
  }

  /** Run `fn` at `at`; a job that must not be lost still runs if the stage is flushed. */
  job(at: number, now: number, fn: () => void): void {
    if (at - now < 8) return fn();
    const j = {
      id: setTimeout(() => {
        this.jobs = this.jobs.filter((x) => x !== j);
        fn();
      }, at - now),
      fn,
    };
    this.jobs.push(j);
  }

  left(now: number): number {
    return Math.max(0, this.until - now);
  }

  clear(): void {
    for (const j of this.jobs) clearTimeout(j.id);
    this.jobs = [];
    this.until = 0;
  }
}
