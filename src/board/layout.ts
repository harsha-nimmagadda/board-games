/**
 * Table geometry: card sizes, seat positions around the table (viewer at the bottom), hand fans and hit-testing.
 * Pure maths, no DOM.
 */
import { CARD_RATIO } from './render';

export interface Pt {
  x: number;
  y: number;
}
/** A placed card: centre, rotation and width. */
export interface Placed extends Pt {
  angle: number;
  w: number;
}

/** A good card width for a table of size w × h (phones ~48 px, desktop up to ~96 px). */
export function cardWidth(w: number, h: number, scale = 1): number {
  return Math.round(Math.max(40, Math.min(100, Math.min(w / 7.2, h / 5.6))) * scale);
}

/**
 * Seat positions on an ellipse, clockwise, with `viewer` at the bottom centre.
 * Returns an array indexed by seat. `n` = number of seats. Use for name plates / opponents' cards.
 */
export function seatSpots(n: number, viewer: number | null, w: number, h: number, o: { rx?: number; ry?: number; cy?: number } = {}): (Pt & { side: 'bottom' | 'left' | 'top' | 'right' })[] {
  const rx = (o.rx ?? 0.4) * w;
  const ry = (o.ry ?? 0.38) * h;
  const cx = w / 2;
  const cy = (o.cy ?? 0.48) * h;
  const v = viewer ?? 0;
  const out: (Pt & { side: 'bottom' | 'left' | 'top' | 'right' })[] = [];
  for (let s = 0; s < n; s++) {
    const k = (s - v + n) % n;
    const a = Math.PI / 2 + (2 * Math.PI * k) / n; // bottom, then clockwise on screen (left, top, right)
    const x = cx + Math.cos(a) * rx;
    const y = cy + Math.sin(a) * ry;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const side = k === 0 ? 'bottom' : Math.abs(dy) > Math.abs(dx) * 0.8 ? (dy > 0 ? 'bottom' : 'top') : dx < 0 ? 'left' : 'right';
    out.push({ x, y, side });
  }
  return out;
}

/**
 * Fan `n` cards centred on (cx, cy) within `maxSpan` px. Overlap grows as needed; a gentle arc when `arc` > 0.
 * Returns left-to-right placements (draw in order; hit-test in reverse).
 */
export function fan(n: number, cx: number, cy: number, cw: number, maxSpan: number, o: { arc?: number; maxStep?: number } = {}): Placed[] {
  if (n <= 0) return [];
  const maxStep = o.maxStep ?? cw * 0.62;
  const step = n === 1 ? 0 : Math.min(maxStep, Math.max(4, (maxSpan - cw) / (n - 1)));
  const arc = o.arc ?? 0;
  const out: Placed[] = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1) - 0.5; // -0.5..0.5
    out.push({
      x: cx + (i - (n - 1) / 2) * step,
      y: cy + arc * cw * 0.5 * (t * t * 4),
      angle: arc * t * 0.35,
      w: cw,
    });
  }
  return out;
}

/** A straight row (piles, melds, trick area). gap = space between cards (negative overlaps). */
export function row(n: number, cx: number, cy: number, cw: number, gap: number): Placed[] {
  const step = cw + gap;
  return Array.from({ length: n }, (_, i) => ({ x: cx + (i - (n - 1) / 2) * step, y: cy, angle: 0, w: cw }));
}

/** Is point p inside the placed card? */
export function inCard(c: Placed, p: Pt, pad = 0): boolean {
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  const cos = Math.cos(-c.angle);
  const sin = Math.sin(-c.angle);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return Math.abs(lx) <= c.w / 2 + pad && Math.abs(ly) <= (c.w * CARD_RATIO) / 2 + pad;
}

/** Index of the top-most card under p (cards drawn in array order), or -1. */
export function hitCard(cards: readonly Placed[], p: Pt, pad = 0): number {
  for (let i = cards.length - 1; i >= 0; i--) if (inCard(cards[i]!, p, pad)) return i;
  return -1;
}

/** Simple rectangle hit-test for buttons drawn on canvas. */
export const inRect = (p: Pt, x: number, y: number, w: number, h: number): boolean => p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;
