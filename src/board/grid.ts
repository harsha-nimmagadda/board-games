/**
 * Square-grid layout helpers: fit the largest n×n square board into (w, h) minus reserved margins,
 * compute cell rectangles/centres, and hit-test pointer coordinates. Pure maths, no DOM.
 */
import type { Pt } from './layout';

export interface Margins {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

export interface SquareGrid {
  /** Top-left X of the board square. */
  x: number;
  /** Top-left Y of the board square. */
  y: number;
  /** Side length of the board square in CSS pixels. */
  size: number;
  /** Number of cells per side (n × n). */
  n: number;
  /** Side length of one cell (`size / n`). */
  cell: number;
}

/** Fit the largest n×n square board inside (w, h) minus `margins` and outer `pad`. */
export function fitSquareGrid(w: number, h: number, n: number, margins: Margins = {}, pad = 8): SquareGrid {
  const left = (margins.left ?? 0) + pad;
  const right = (margins.right ?? 0) + pad;
  const top = (margins.top ?? 0) + pad;
  const bottom = (margins.bottom ?? 0) + pad;
  const availW = Math.max(40, w - left - right);
  const availH = Math.max(40, h - top - bottom);
  const size = Math.floor(Math.min(availW, availH));
  const x = Math.round(left + (availW - size) / 2);
  const y = Math.round(top + (availH - size) / 2);
  return { x, y, size, n, cell: size / n };
}

/** Rectangle of cell (col, row) where col, row ∈ 0..n-1 (row 0 is top). */
export function cellRect(grid: SquareGrid, col: number, row: number): { x: number; y: number; w: number; h: number } {
  return {
    x: grid.x + col * grid.cell,
    y: grid.y + row * grid.cell,
    w: grid.cell,
    h: grid.cell,
  };
}

/** Centre point of cell (col, row) where col, row ∈ 0..n-1 (row 0 is top). */
export function cellCenter(grid: SquareGrid, col: number, row: number): Pt {
  return {
    x: grid.x + (col + 0.5) * grid.cell,
    y: grid.y + (row + 0.5) * grid.cell,
  };
}

/** Map a canvas point `p` to `{ col, row }`, or null if outside the board square. */
export function hitGrid(grid: SquareGrid, p: Pt): { col: number; row: number } | null {
  const lx = p.x - grid.x;
  const ly = p.y - grid.y;
  if (lx < 0 || ly < 0 || lx >= grid.size || ly >= grid.size) return null;
  const col = Math.min(grid.n - 1, Math.floor(lx / grid.cell));
  const row = Math.min(grid.n - 1, Math.floor(ly / grid.cell));
  return { col, row };
}
