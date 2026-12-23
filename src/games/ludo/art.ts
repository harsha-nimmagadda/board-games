/** The lithographed tin board, baked once into the static layer. */
import { cellCenter, cellRect, roundRect, type SquareGrid } from '../../board';
import { ENTRY_TRACK_INDICES, HOME_COLUMNS, STAR_TRACK_INDICES, START_TRACK_INDICES, TRACK_CELLS, YARD_ORIGINS, yardSlotPoint, type LudoCell } from './board';
import { CREAM, INK, TOY } from './toys';

export function starPath(g: CanvasRenderingContext2D, x: number, y: number, r: number, points = 5, inner = 0.45): void {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const q = i % 2 ? r * inner : r;
    if (i) g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
    else g.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  g.closePath();
}

const RIM = '#7d4a2b';
/** Way a toy walks off each start square: red up, green right, yellow down, blue left. */
const WAY = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];

export function paintBoard(g: CanvasRenderingContext2D, grid: SquareGrid, pad: number, colors: readonly number[], tokens: number, safe: boolean): void {
  const { x, y, size, cell } = grid;
  // Rolled rim with a highlight and corner rivets
  roundRect(g, x - pad + 2, y - pad + 5, size + pad * 2, size + pad * 2, pad + 6);
  g.fillStyle = 'rgba(59, 36, 20, .3)';
  g.fill();
  roundRect(g, x - pad, y - pad, size + pad * 2, size + pad * 2, pad + 6);
  g.fillStyle = RIM;
  g.fill();
  roundRect(g, x - pad * 0.62, y - pad * 0.62, size + pad * 1.24, size + pad * 1.24, pad + 3);
  g.lineWidth = Math.max(1, pad * 0.2);
  g.strokeStyle = '#d9a066';
  g.stroke();
  roundRect(g, x, y, size, size, 5);
  g.fillStyle = CREAM;
  g.fill();

  YARD_ORIGINS.forEach((o, c) => {
    const on = colors.includes(c);
    const yx = x + o.col * cell;
    const yy = y + o.row * cell;
    const s = cell * 6;
    const m = cell * 0.22;
    g.save();
    roundRect(g, yx + m, yy + m, s - m * 2, s - m * 2, cell * 0.9);
    g.fillStyle = on ? TOY[c]!.main : TOY[c]!.soft;
    g.fill();
    g.lineWidth = Math.max(1.2, cell * 0.06);
    g.strokeStyle = INK;
    g.stroke();
    g.clip();
    // circus rays
    const cx = yx + s / 2;
    const cy = yy + s / 2;
    g.fillStyle = 'rgba(255, 255, 255, .2)';
    for (let i = 0; i < 16; i += 2) {
      g.beginPath();
      g.moveTo(cx, cy);
      g.arc(cx, cy, s, (i / 16) * Math.PI * 2, ((i + 1) / 16) * Math.PI * 2);
      g.fill();
    }
    g.beginPath();
    g.arc(cx, cy, s * 0.37, 0, Math.PI * 2);
    g.fillStyle = CREAM;
    g.fill();
    g.stroke();
    if (on) {
      for (let t = 0; t < tokens; t++) {
        const p = yardSlotPoint(grid, c, t, tokens);
        g.beginPath();
        g.arc(p.x, p.y, cell * 0.72, 0, Math.PI * 2);
        g.fillStyle = TOY[c]!.soft;
        g.fill();
      }
    }
    g.restore();
  });

  const tile = (c: LudoCell, fill: string) => {
    const r = cellRect(grid, c.col, c.row);
    const m = Math.max(0.6, cell * 0.04);
    roundRect(g, r.x + m, r.y + m, r.w - m * 2, r.h - m * 2, cell * 0.16);
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = Math.max(0.8, cell * 0.035);
    g.strokeStyle = 'rgba(59, 36, 20, .55)';
    g.stroke();
  };
  TRACK_CELLS.forEach((c) => tile(c, '#fffdf7'));
  HOME_COLUMNS.forEach((col, c) => col.forEach((cl) => tile(cl, TOY[c]!.main)));
  const arrow = (c: LudoCell, a: number, color: string) => {
    const p = cellCenter(grid, c.col, c.row);
    const r = cell * 0.27;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(a);
    g.beginPath();
    g.moveTo(r, 0);
    g.lineTo(-r * 0.6, -r);
    g.lineTo(-r * 0.25, 0);
    g.lineTo(-r * 0.6, r);
    g.closePath();
    g.fillStyle = color;
    g.fill();
    g.restore();
  };
  START_TRACK_INDICES.forEach((i, c) => {
    tile(TRACK_CELLS[i]!, TOY[c]!.main);
    arrow(TRACK_CELLS[i]!, WAY[c]!, CREAM);
  });
  ENTRY_TRACK_INDICES.forEach((i, c) => arrow(TRACK_CELLS[i]!, WAY[c]!, TOY[c]!.main));
  if (safe) {
    for (const i of STAR_TRACK_INDICES) {
      const p = cellCenter(grid, TRACK_CELLS[i]!.col, TRACK_CELLS[i]!.row);
      starPath(g, p.x, p.y + cell * 0.02, cell * 0.38);
      g.fillStyle = '#f7dc8a';
      g.fill();
      g.lineWidth = Math.max(1, cell * 0.05);
      g.strokeStyle = INK;
      g.stroke();
    }
  }

  // Home: four tin wedges round a drum
  const c0 = cellCenter(grid, 7, 7);
  const h = cell * 1.5;
  ([[-1, 1, 1, 1], [-1, -1, -1, 1], [-1, -1, 1, -1], [1, -1, 1, 1]] as const).forEach(([ax, ay, bx, by], c) => {
    g.beginPath();
    g.moveTo(c0.x, c0.y);
    g.lineTo(c0.x + ax * h, c0.y + ay * h);
    g.lineTo(c0.x + bx * h, c0.y + by * h);
    g.closePath();
    g.fillStyle = TOY[c]!.main;
    g.fill();
    g.lineWidth = Math.max(1, cell * 0.05);
    g.strokeStyle = INK;
    g.stroke();
  });
  starPath(g, c0.x, c0.y, cell * 0.42, 8, 0.62);
  g.fillStyle = CREAM;
  g.fill();
  g.stroke();
}
