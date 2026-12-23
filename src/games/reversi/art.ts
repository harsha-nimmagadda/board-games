/** Two inks on bone paper: a black block, vermilion squares, flat discs. White discs carry a dot, so colour is not the only sign. */
import { cellCenter, cellRect, type SquareGrid } from '../../board';

export const INK = '#141414';
export const BONE = '#f5f0e4';
export const RED = '#e8432d';
export const OCHRE = '#f2a900';

export function paintBoard(g: CanvasRenderingContext2D, grid: SquareGrid, pad: number): void {
  g.fillStyle = INK;
  g.fillRect(grid.x - pad, grid.y - pad, grid.size + pad * 2, grid.size + pad * 2);
  const gap = Math.max(0.75, grid.cell * 0.025);
  g.fillStyle = RED;
  for (let r = 0; r < grid.n; r++) {
    for (let c = 0; c < grid.n; c++) {
      const q = cellRect(grid, c, r);
      g.fillRect(q.x + gap, q.y + gap, q.w - gap * 2, q.h - gap * 2);
    }
  }
}

/** `squash` 1 = flat, near 0 = edge on, mid-flip. */
export function drawDisc(g: CanvasRenderingContext2D, x: number, y: number, r: number, side: number, squash = 1, k = 1): void {
  g.beginPath();
  g.ellipse(x, y, Math.max(0.5, r * squash * k), r * k, 0, 0, Math.PI * 2);
  g.fillStyle = side ? BONE : INK;
  g.fill();
  if (side) {
    g.beginPath();
    g.ellipse(x, y, Math.max(0.3, r * 0.26 * squash * k), r * 0.26 * k, 0, 0, Math.PI * 2);
    g.fillStyle = INK;
    g.fill();
  }
}

/** The whole position, for the results. */
export function paintPosition(g: CanvasRenderingContext2D, grid: SquareGrid, board: readonly number[]): void {
  paintBoard(g, grid, 3);
  board.forEach((d, i) => {
    if (d < 0) return;
    const p = cellCenter(grid, i % grid.n, Math.floor(i / grid.n));
    drawDisc(g, p.x, p.y, grid.cell * 0.4, d);
  });
}
