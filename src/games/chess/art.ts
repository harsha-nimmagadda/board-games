/** Board and small pictures of the 1962 congress set: bottle green and cream, black frame, brass line. */
import { h } from '../../ui/dom';
import { drawChessPiece } from './pieces';
import { FILES } from './types';

export const C = { cream: '#f3ead6', green: '#2a5f4e', frame: '#14201c', brass: '#c9a24b', red: '#c0392b', ink: '#1f3f8a' } as const;
export const DISPLAY = "'Bodoni Moda', Georgia, serif";
export const BODY = "'Libre Franklin', system-ui, sans-serif";

/** Frame, squares and coordinates. `pad` is the frame's width; 0 draws bare squares. */
export function paintBoard(g: CanvasRenderingContext2D, x: number, y: number, size: number, pad: number, flipped: boolean): void {
  const cell = size / 8;
  if (pad > 0) {
    g.fillStyle = 'rgba(20, 32, 28, .22)';
    g.fillRect(x - pad + 3, y - pad + 5, size + pad * 2, size + pad * 2);
    g.fillStyle = C.frame;
    g.fillRect(x - pad, y - pad, size + pad * 2, size + pad * 2);
    g.strokeStyle = C.brass;
    g.lineWidth = 1.2;
    g.strokeRect(x - 2, y - 2, size + 4, size + 4);
  }
  for (let r = 0; r < 8; r++)
    for (let c = 0; c < 8; c++) {
      g.fillStyle = (r + c) % 2 ? C.green : C.cream;
      g.fillRect(x + c * cell, y + r * cell, cell + 0.4, cell + 0.4);
    }
  // Coordinates sit inside the edge squares, so the board can use the full width of a phone.
  const fs = Math.max(9, Math.min(13, cell * 0.2));
  if (cell < 26) return;
  g.font = `600 ${fs}px ${BODY}`;
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? C.cream : C.green;
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.fillStyle = i % 2 ? C.cream : C.green;
    g.fillText(String(flipped ? i + 1 : 8 - i), x + 2.5, y + i * cell + 2.5);
    g.textAlign = 'right';
    g.textBaseline = 'bottom';
    g.fillStyle = i % 2 ? C.green : C.cream;
    g.fillText(FILES[flipped ? 7 - i : i]!, x + (i + 1) * cell - 3, y + size - 2);
  }
}

/** A still picture of a position, for the start screen and the results. */
export function positionCanvas(board: readonly number[], size: number, label: string, opts: { flipped?: boolean; mark?: readonly number[]; fallen?: number } = {}): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = h('canvas', { class: 'ch-position', attrs: { role: 'img', 'aria-label': label } });
  cv.width = cv.height = Math.round(size * dpr);
  cv.style.width = cv.style.height = `${size}px`;
  const g = cv.getContext('2d');
  if (!g) return cv;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  paintBoard(g, 0, 0, size, 0, !!opts.flipped);
  const cell = size / 8;
  const at = (sq: number) => {
    const f = sq & 7;
    const r = sq >> 3;
    return opts.flipped ? { c: 7 - f, r } : { c: f, r: 7 - r };
  };
  for (const sq of opts.mark ?? []) {
    const p = at(sq);
    g.fillStyle = 'rgba(201, 162, 75, .6)';
    g.fillRect(p.c * cell, p.r * cell, cell, cell);
  }
  board.forEach((p, sq) => {
    if (!p) return;
    const { c, r } = at(sq);
    drawPiece(g, p, (c + 0.5) * cell, (r + 0.5) * cell, cell * 0.94, dpr, sq === opts.fallen);
  });
  return cv;
}

export function drawPiece(g: CanvasRenderingContext2D, p: number, x: number, y: number, size: number, dpr: number, fallen = false): void {
  if (!fallen) return drawChessPiece(g, p, x, y, size, dpr);
  g.save();
  g.translate(x, y + size * 0.1);
  g.rotate(1.35);
  drawChessPiece(g, p, 0, 0, size * 0.92, dpr);
  g.restore();
}
