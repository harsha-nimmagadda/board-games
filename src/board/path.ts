/**
 * Piecewise path interpolation with per-step vertical hops and curve sampling helpers.
 * Used by `Motion.path` so race/board games can hop square-by-square and slide along snakes or ladders.
 */
import type { Pt } from './layout';

export interface PathPoint extends Pt {
  /** Duration in ms of the segment arriving at this point (overrides default msPerStep). */
  dur?: number;
  /** Vertical hop height in px during the segment arriving at this point (0 for smooth slide). */
  hop?: number;
}

export interface PathSegment {
  from: Pt;
  to: Pt;
  start: number;
  dur: number;
  hop: number;
}

export interface CompiledPath {
  segments: PathSegment[];
  startPt: Pt;
  endPt: Pt;
  startTime: number;
  endTime: number;
}

/** Build a timed list of segments from `points` starting at `startTime`. */
export function compilePath(
  points: readonly PathPoint[],
  msPerStep: number,
  startTime: number,
  defaultHop = 8,
): CompiledPath | null {
  if (points.length < 2) return null;
  const segments: PathSegment[] = [];
  let t = startTime;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const dur = Math.max(1, curr.dur ?? msPerStep);
    const hop = curr.hop ?? defaultHop;
    segments.push({ from: { x: prev.x, y: prev.y }, to: { x: curr.x, y: curr.y }, start: t, dur, hop });
    t += dur;
  }
  return {
    segments,
    startPt: { x: points[0]!.x, y: points[0]!.y },
    endPt: { x: points[points.length - 1]!.x, y: points[points.length - 1]!.y },
    startTime,
    endTime: t,
  };
}

/** Sample position along a compiled path at `now`. Returns `{ x, y, step, done }`. */
export function samplePath(path: CompiledPath, now: number): { x: number; y: number; step: number; done: boolean } {
  if (now <= path.startTime) {
    return { x: path.startPt.x, y: path.startPt.y, step: 0, done: false };
  }
  if (now >= path.endTime) {
    return { x: path.endPt.x, y: path.endPt.y, step: path.segments.length, done: true };
  }
  for (let i = 0; i < path.segments.length; i++) {
    const s = path.segments[i]!;
    if (now < s.start + s.dur || i === path.segments.length - 1) {
      const raw = Math.min(1, Math.max(0, (now - s.start) / s.dur));
      // Smooth ease in-out within each step when hopping, linear when sliding small curve segments.
      const k = s.hop > 0 ? 0.5 - 0.5 * Math.cos(raw * Math.PI) : raw;
      const x = s.from.x + (s.to.x - s.from.x) * k;
      const y = s.from.y + (s.to.y - s.from.y) * k - (s.hop > 0 ? s.hop * Math.sin(raw * Math.PI) : 0);
      return { x, y, step: i + 1, done: false };
    }
  }
  return { x: path.endPt.x, y: path.endPt.y, step: path.segments.length, done: true };
}

/** Sample a cubic Bézier curve into `steps + 1` points (useful for sliding along curved snakes). */
export function sampleCubic(p0: Pt, cp1: Pt, cp2: Pt, p1: Pt, steps = 16): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * cp1.x + 3 * u * t * t * cp2.x + t * t * t * p1.x,
      y: u * u * u * p0.y + 3 * u * u * t * cp1.y + 3 * u * t * t * cp2.y + t * t * t * p1.y,
    });
  }
  return out;
}
