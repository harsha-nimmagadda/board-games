/** Aiming: from the pull of a finger to a shot, and from a shot to the line that shows it. No DOM. */
import { BASELINE_OFFSET, MAX_STRIKE_ANGLE, PIECE_R, STRIKER_R } from './physics';

/** A pull shorter than this (px) is no shot: go back there to call it off. */
export const DEAD_PX = 14;
/** Full strength. Pulling further keeps it at full and makes the aim finer. */
export const FULL_PX = 125;

/** The shot for a pull of (dx, dy) px from where the finger went down; null if too short, or if it points backwards. */
export function pullToShot(dx: number, dy: number): { angle: number; power: number } | null {
  const len = Math.hypot(dx, dy);
  if (len < DEAD_PX) return null;
  const angle = Math.atan2(-dx, dy);
  if (Math.abs(angle) > MAX_STRIKE_ANGLE + 0.3) return null;
  const k = Math.min(1, (len - DEAD_PX) / (FULL_PX - DEAD_PX));
  // Gentle at first: soft shots need the finest control
  return { angle: Math.max(-MAX_STRIKE_ANGLE, Math.min(MAX_STRIKE_ANGLE, angle)), power: 0.08 + 0.92 * k ** 1.35 };
}

export interface Line {
  /** Where the striker is when it first touches something, seen from the shooter (0..1, base line at the bottom). */
  x: number;
  y: number;
  /** The piece it meets, and the way that piece will go. */
  hit: { x: number; y: number; dx: number; dy: number } | null;
}

/** `men`: pieces on the board as the shooter sees them. */
export function aimLine(men: readonly { x: number; y: number }[], x: number, angle: number, reach: number): Line {
  const y = 1 - BASELINE_OFFSET;
  const dx = Math.sin(angle);
  const dy = -Math.cos(angle);
  let t = reach;
  if (dx > 1e-6) t = Math.min(t, (1 - STRIKER_R - x) / dx);
  else if (dx < -1e-6) t = Math.min(t, (STRIKER_R - x) / dx);
  if (dy < -1e-6) t = Math.min(t, (STRIKER_R - y) / dy);
  let hit: { x: number; y: number } | null = null;
  const sum = STRIKER_R + PIECE_R;
  for (const p of men) {
    const ox = x - p.x;
    const oy = y - p.y;
    const b = ox * dx + oy * dy;
    const disc = b * b - (ox * ox + oy * oy - sum * sum);
    if (disc < 0) continue;
    const at = -b - Math.sqrt(disc);
    if (at > 0 && at < t) {
      t = at;
      hit = p;
    }
  }
  const ex = x + dx * t;
  const ey = y + dy * t;
  if (!hit) return { x: ex, y: ey, hit: null };
  const d = Math.hypot(hit.x - ex, hit.y - ey) || 1;
  return { x: ex, y: ey, hit: { x: hit.x, y: hit.y, dx: (hit.x - ex) / d, dy: (hit.y - ey) / d } };
}
