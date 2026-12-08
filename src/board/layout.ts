/**
 * Generic table geometry: points, placed items, seat spots around the board, and rectangle hit-testing.
 * Pure maths, no DOM.
 */
export interface Pt {
  x: number;
  y: number;
}

/** A placed object on the table: centre, optional rotation, and size. */
export interface Placed extends Pt {
  angle?: number;
  w?: number;
}

/**
 * Seat positions on an ellipse around the board, clockwise, with `viewer` at the bottom.
 * Returns an array indexed by seat. `n` = number of seats.
 */
export function seatSpots(
  n: number,
  viewer: number | null,
  w: number,
  h: number,
  o: { rx?: number; ry?: number; cy?: number } = {},
): (Pt & { side: 'bottom' | 'left' | 'top' | 'right' })[] {
  const rx = (o.rx ?? 0.4) * w;
  const ry = (o.ry ?? 0.4) * h;
  const cx = w / 2;
  const cy = (o.cy ?? 0.5) * h;
  const v = viewer ?? 0;
  const out: (Pt & { side: 'bottom' | 'left' | 'top' | 'right' })[] = [];
  for (let s = 0; s < n; s++) {
    const k = (s - v + n) % n;
    const a = Math.PI / 2 + (2 * Math.PI * k) / n;
    const x = cx + Math.cos(a) * rx;
    const y = cy + Math.sin(a) * ry;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const side = k === 0 ? 'bottom' : Math.abs(dy) > Math.abs(dx) * 0.8 ? (dy > 0 ? 'bottom' : 'top') : dx < 0 ? 'left' : 'right';
    out.push({ x, y, side });
  }
  return out;
}

/** Simple rectangle hit-test for buttons or regions drawn on canvas. */
export const inRect = (p: Pt, x: number, y: number, w: number, h: number): boolean =>
  p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;
