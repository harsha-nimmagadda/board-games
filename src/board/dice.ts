/**
 * Dice drawing, deterministic roll animation (~600 ms tumble + bounce), and tap hit-testing.
 * Zero per-frame shadowBlur or Math.random needed during render.
 */
import type { Pt } from './layout';
import { roundRect, UI_FONT } from './render';

export interface DieOpts {
  color?: string;
  pipColor?: string;
  /** Shine along the top edge; dark dice want a fainter one. */
  gloss?: string;
  borderColor?: string;
  /** Rotation in radians around the centre. */
  tilt?: number;
  /** Uniform scale multiplier (used for bounce). */
  scale?: number;
  /** Soft offset shadow (default true). */
  shadow?: boolean;
  /** Highlight ring colour (e.g. when tappable to roll). */
  highlight?: string | null;
  /** Greyed veil (not currently usable). */
  dim?: boolean;
}

// Pip positions on a [-1, 1] × [-1, 1] grid.
const PIPS: Record<number, readonly [number, number][]> = {
  1: [[0, 0]],
  2: [[-0.52, -0.52], [0.52, 0.52]],
  3: [[-0.52, -0.52], [0, 0], [0.52, 0.52]],
  4: [[-0.52, -0.52], [0.52, -0.52], [-0.52, 0.52], [0.52, 0.52]],
  5: [[-0.52, -0.52], [0.52, -0.52], [0, 0], [-0.52, 0.52], [0.52, 0.52]],
  6: [[-0.52, -0.52], [0.52, -0.52], [-0.52, 0], [0.52, 0], [-0.52, 0.52], [0.52, 0.52]],
};

/** Draw a single six-sided die (value 1..6) centred at `(cx, cy)` with side length `size`. */
export function drawDie(
  ctx: CanvasRenderingContext2D,
  value: number,
  cx: number,
  cy: number,
  size: number,
  o: DieOpts = {},
): void {
  const v = Math.min(6, Math.max(1, Math.round(value)));
  const s = size * (o.scale ?? 1);
  const r = s * 0.2;
  const half = s / 2;

  ctx.save();
  ctx.translate(cx, cy);
  if (o.tilt) ctx.rotate(o.tilt);

  // Soft shadow
  if (o.shadow !== false) {
    roundRect(ctx, -half + s * 0.04, -half + s * 0.08, s, s, r);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
    ctx.fill();
  }

  // Highlight ring (tappable / active)
  if (o.highlight) {
    roundRect(ctx, -half - 4, -half - 4, s + 8, s + 8, r + 3);
    ctx.strokeStyle = o.highlight;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // Die body
  roundRect(ctx, -half, -half, s, s, r);
  ctx.fillStyle = o.color ?? '#fdfcf7';
  ctx.fill();
  ctx.lineWidth = Math.max(1.2, s * 0.035);
  ctx.strokeStyle = o.borderColor ?? 'rgba(15, 23, 42, 0.28)';
  ctx.stroke();

  // Subtle top bevel gleam
  roundRect(ctx, -half + s * 0.07, -half + s * 0.06, s * 0.86, s * 0.28, r * 0.65);
  ctx.fillStyle = o.gloss ?? 'rgba(255, 255, 255, 0.45)';
  ctx.fill();

  // Pips
  const pipR = s * (v === 1 ? 0.125 : 0.095);
  const spread = s * 0.48;
  ctx.fillStyle = o.pipColor ?? (v === 1 ? '#dc2626' : '#1e293b');
  for (const [px, py] of PIPS[v]!) {
    ctx.beginPath();
    ctx.arc(px * spread, py * spread, pipR, 0, Math.PI * 2);
    ctx.fill();
  }

  if (o.dim) {
    roundRect(ctx, -half, -half, s, s, r);
    ctx.fillStyle = 'rgba(20, 25, 35, 0.24)';
    ctx.fill();
  }

  ctx.restore();
}

/** Hit-test whether point `p` is inside (or within `pad` px of) a die at `(cx, cy)` of `size`. */
export function hitDie(cx: number, cy: number, size: number, p: Pt, pad = 6): boolean {
  const half = size / 2 + pad;
  return Math.abs(p.x - cx) <= half && Math.abs(p.y - cy) <= half;
}

export interface DiceRollFrame {
  /** Face 1..6 to render this frame. */
  face: number;
  /** Tilt angle in radians. */
  tilt: number;
  /** Scale multiplier (bounce). */
  scale: number;
  /** Vertical hop offset in fractions of die size (negative = upward). */
  offsetY: number;
  /** True while the roll animation is still running. */
  rolling: boolean;
}

// Deterministic face sequence per final value so tumbling never repeats the same face twice in a row.
const TUMBLE_ORDER = [2, 5, 3, 6, 1, 4];

/**
 * Compute deterministic roll animation state from `(finalValue, startTime, now, duration)`.
 * Runs ~600 ms of tumbling faces + bounce, then settles on `finalValue`.
 */
export function diceRollFrame(finalValue: number, startTime: number, now: number, duration = 600): DiceRollFrame {
  const v = Math.min(6, Math.max(1, Math.round(finalValue)));
  const elapsed = now - startTime;
  if (elapsed < 0 || elapsed >= duration || duration <= 0) {
    return { face: v, tilt: 0, scale: 1, offsetY: 0, rolling: false };
  }
  const t = elapsed / duration; // 0..1
  // 7 tumble steps during first 85% of the animation, then settle on the final face for the landing bounce.
  let face = v;
  if (t < 0.85) {
    const step = Math.floor((t / 0.85) * 7);
    const candidate = TUMBLE_ORDER[(v + step * 2) % TUMBLE_ORDER.length]!;
    face = candidate === v && step === 6 ? TUMBLE_ORDER[(v + 1) % 6]! : candidate;
  }
  const decay = 1 - t;
  const tilt = Math.sin(t * Math.PI * 5) * 0.34 * decay;
  const bounce = Math.abs(Math.sin(t * Math.PI * 2.5)) * decay;
  const scale = 1 + 0.16 * Math.sin(t * Math.PI) + 0.08 * bounce;
  const offsetY = -0.22 * bounce;
  return { face, tilt, scale, offsetY, rolling: true };
}

/** Stateful helper wrapping `diceRollFrame` for a single die (or call `diceRollFrame` directly for multi-dice). */
export class DiceRoll {
  value = 1;
  startTime = -1e9;
  duration = 600;

  constructor(initial = 1, duration = 600) {
    this.value = initial;
    this.duration = duration;
  }

  /** Start a roll that settles on `finalValue` at `now + duration`. */
  start(finalValue: number, now: number, duration = this.duration): void {
    this.value = Math.min(6, Math.max(1, Math.round(finalValue)));
    this.startTime = now;
    this.duration = duration;
  }

  /** Settle immediately without animating (e.g. initial board load). */
  set(value: number): void {
    this.value = Math.min(6, Math.max(1, Math.round(value)));
    this.startTime = -1e9;
  }

  frame(now: number): DiceRollFrame {
    return diceRollFrame(this.value, this.startTime, now, this.duration);
  }

  busy(now: number): boolean {
    return now >= this.startTime && now < this.startTime + this.duration;
  }

  remaining(now: number): number {
    return Math.max(0, this.startTime + this.duration - now);
  }
}

/** Draw a die with an optional "Tap to roll" caption below it when interactive. */
export function drawRollPrompt(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  text = 'ROLL',
  color = '#1e293b',
): void {
  ctx.save();
  ctx.font = `800 ${Math.max(11, Math.round(size * 0.22))}px ${UI_FONT}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(text, cx, cy + size / 2 + 6);
  ctx.restore();
}
