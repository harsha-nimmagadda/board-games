/** The embroidered cloth, painted once into the static layer (and small, with everyone's route, for the results). */
import { cellCenter, cellRect, roundRect, type SquareGrid } from '../../board';
import { ARM_DIR, CASTLE_TRACK_SET, MIDDLE_COLUMNS, OUTER_TRACK, PATCH, homePoint, progressToCell, type PachisiCell } from './board';
import { DYE, MAROON, THREAD, drawPiece, signPath } from './pieces';

const GOLD = '#e08a1e';

/** Outline of the cross, `o` px outside its squares. */
function crossPath(g: CanvasRenderingContext2D, grid: SquareGrid, o: number): void {
  const { x, y, cell: c } = grid;
  const a = 8 * c;
  const b = 11 * c;
  const e = 19 * c;
  g.beginPath();
  ([[a - o, -o], [b + o, -o], [b + o, a - o], [e + o, a - o], [e + o, b + o], [b + o, b + o], [b + o, e + o], [a - o, e + o], [a - o, b + o], [-o, b + o], [-o, a - o], [a - o, a - o]] as const).forEach(([px, py], i) =>
    i ? g.lineTo(x + px, y + py) : g.moveTo(x + px, y + py),
  );
  g.closePath();
}

export function starPath(g: CanvasRenderingContext2D, x: number, y: number, r: number, points: number, inner: number): void {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const q = i % 2 ? r * inner : r;
    if (i) g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
    else g.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  g.closePath();
}

export function paintCloth(g: CanvasRenderingContext2D, grid: SquareGrid, pad: number, arms: readonly number[], plain = false): void {
  const c = grid.cell;
  g.save();
  g.lineJoin = 'round';
  g.translate(2, 5);
  crossPath(g, grid, pad);
  g.fillStyle = 'rgba(47, 16, 21, .34)';
  g.fill();
  g.translate(-2, -5);
  crossPath(g, grid, pad);
  g.fillStyle = MAROON;
  g.fill();
  g.lineWidth = 1.2;
  g.strokeStyle = '#4d0f19';
  g.stroke();
  crossPath(g, grid, pad * 0.5);
  g.lineWidth = Math.max(1.3, pad * 0.24);
  g.strokeStyle = GOLD;
  g.setLineDash([Math.max(3, c * 0.26), Math.max(2, c * 0.16)]);
  g.stroke();
  g.setLineDash([]);

  const square = (cl: PachisiCell, fill: string) => {
    const r = cellRect(grid, cl.col, cl.row);
    const m = Math.max(0.5, c * 0.05);
    roundRect(g, r.x + m, r.y + m, r.w - m * 2, r.h - m * 2, c * 0.1);
    g.fillStyle = fill;
    g.fill();
  };
  OUTER_TRACK.forEach((cl, i) => {
    square(cl, THREAD);
    if (plain || !CASTLE_TRACK_SET.has(i)) return;
    // Castle: a cross-stitch in thick thread
    const p = cellCenter(grid, cl.col, cl.row);
    const r = c * 0.3;
    square(cl, '#f0c47c');
    g.beginPath();
    g.moveTo(p.x - r, p.y - r);
    g.lineTo(p.x + r, p.y + r);
    g.moveTo(p.x + r, p.y - r);
    g.lineTo(p.x - r, p.y + r);
    g.lineWidth = Math.max(1.6, c * 0.15);
    g.lineCap = 'round';
    g.strokeStyle = MAROON;
    g.stroke();
  });
  MIDDLE_COLUMNS.forEach((col, a) => col.forEach((cl) => square(cl, plain ? THREAD : DYE[a]!.main)));
  if (plain) return g.restore();

  // Which way round: a small arrow just after each tip
  ARM_DIR.forEach(([dx, dy], a) => {
    const cl = progressToCell(a, 9);
    const p = cellCenter(grid, cl.col, cl.row);
    const r = c * 0.26;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(Math.atan2(-dy, -dx));
    g.beginPath();
    g.moveTo(-r * 0.7, -r);
    g.lineTo(r * 0.7, 0);
    g.lineTo(-r * 0.7, r);
    g.lineWidth = Math.max(1.3, c * 0.12);
    g.strokeStyle = DYE[a]!.main;
    g.stroke();
    g.restore();
  });

  // Centre: a medallion with one petal for each side
  const m = cellCenter(grid, 9, 9);
  ARM_DIR.forEach(([dx, dy], a) => {
    g.beginPath();
    g.arc(m.x + dx * c * 0.92, m.y + dy * c * 0.92, c * 0.56, 0, Math.PI * 2);
    g.fillStyle = DYE[a]!.soft;
    g.fill();
    g.lineWidth = Math.max(1, c * 0.07);
    g.strokeStyle = DYE[a]!.dark;
    g.stroke();
  });
  starPath(g, m.x, m.y, c * 0.5, 8, 0.6);
  g.fillStyle = GOLD;
  g.fill();

  for (const a of arms) {
    const [px, py] = PATCH[a]!;
    const s = 5.2 * c;
    const x = grid.x + px * c - s / 2;
    const y = grid.y + py * c - s / 2;
    const d = DYE[a]!;
    roundRect(g, x + 1, y + 3, s, s, c * 0.5);
    g.fillStyle = 'rgba(47, 16, 21, .3)';
    g.fill();
    roundRect(g, x, y, s, s, c * 0.5);
    g.fillStyle = d.main;
    g.fill();
    roundRect(g, x + c * 0.28, y + c * 0.28, s - c * 0.56, s - c * 0.56, c * 0.36);
    g.lineWidth = Math.max(1.2, c * 0.1);
    g.strokeStyle = THREAD;
    g.setLineDash([Math.max(3, c * 0.24), Math.max(2, c * 0.16)]);
    g.stroke();
    g.setLineDash([]);
    g.save();
    g.translate(x + s / 2, y + s / 2);
    g.scale(c * 1.5, c * 1.5);
    signPath(g, a);
    g.fillStyle = d.dark;
    g.globalAlpha = 0.55;
    g.fill();
    g.restore();
  }
  g.restore();
}

/** The way each side's furthest piece has come, ending in the piece itself. Each side keeps to its own lane of the squares. */
export function paintRoutes(g: CanvasRenderingContext2D, grid: SquareGrid, arms: readonly number[], pieces: readonly (readonly number[])[]): void {
  const c = grid.cell;
  const ends: (() => void)[] = [];
  arms.forEach((a, s) => {
    const far = Math.max(...pieces[s]!);
    if (!far) return;
    const off = (s / (arms.length - 1) - 0.5) * c * 0.72;
    const at = (p: number) => {
      const cl = progressToCell(a, p);
      const q = cellCenter(grid, cl.col, cl.row);
      return { x: q.x + off, y: q.y + off };
    };
    g.beginPath();
    for (let p = 0; p <= far; p++) {
      const q = at(p);
      if (p) g.lineTo(q.x, q.y);
      else g.moveTo(q.x, q.y);
    }
    g.lineJoin = 'round';
    g.lineWidth = c * 0.24;
    g.strokeStyle = DYE[a]!.main;
    g.stroke();
    if (far < 84) ends.push(() => drawPiece(g, a, at(far).x, at(far).y, c * 2.3, 2));
    else {
      const h = homePoint(grid, a);
      ends.push(() => drawPiece(g, a, h.x, h.y, c * 2, 2));
    }
  });
  for (const e of ends) e();
}

export { GOLD };
