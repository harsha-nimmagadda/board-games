/** Picture-book art: the board from river bank to treetop, the snakes and ladders on it, and six animals to play. */
import { squareToCell, type SLJump } from './board';

export const INK = '#1f4a40';
export const CREAM = '#fdf6df';
export const LEAF = '#1f6f5c';
export const SUN = '#f6c453';
export const CORAL = '#e4633f';

/** Each player has an animal of its own shape, so colour is not the only sign. */
export const CRITTERS = [
  { name: 'Fox', color: '#dd5a2b' },
  { name: 'Frog', color: '#3c9a4b' },
  { name: 'Owl', color: '#7a4fa3' },
  { name: 'Duck', color: '#f0b429' },
  { name: 'Mouse', color: '#7d8a9c' },
  { name: 'Rabbit', color: '#d65f95' },
] as const;

const SNAKE_NAMES = ['Clementine', 'Old Boris', 'Noodle', 'Mrs Hiss', 'Zigzag', 'Pickle', 'Duchess', 'Wriggles', 'Tango', 'Basil'];
/** Body, pattern, outline. */
const SKINS = [
  ['#e4633f', '#f9d27a', '#8f2f16'],
  ['#5b8f3a', '#cfe39a', '#2c5018'],
  ['#7d59b5', '#e2cff5', '#432a70'],
  ['#d1487c', '#ffd0df', '#7d1f45'],
  ['#2f8f9d', '#bfeef0', '#124e58'],
] as const;

export interface Trail {
  x: number;
  y: number;
  cell: number;
  size: number;
}
interface Pt {
  x: number;
  y: number;
}

/** The board with a strip of river under it, where everyone waits before square 1. */
export function fitTrail(w: number, h: number, edge = 5): Trail {
  const cell = Math.max(8, Math.min((w - edge * 2) / 10, (h - edge * 2) / 11.05));
  const size = cell * 10;
  return { x: (w - size) / 2, y: (h - cell * 11.05) / 2, cell, size };
}

export function squarePoint(t: Trail, sq: number, seat = 0): Pt {
  if (sq <= 0) return { x: t.x + t.cell * (2.55 + seat * 1.28), y: t.y + t.size + t.cell * 0.58 };
  const { col, row } = squareToCell(sq);
  // A little low and right of the middle, clear of the number
  return { x: t.x + (col + 0.55) * t.cell, y: t.y + (row + 0.58) * t.cell };
}

export const snakesOf = (jumps: readonly SLJump[]) => jumps.filter((j) => j.to < j.from).sort((a, b) => a.from - b.from);
export const snakeName = (jumps: readonly SLJump[], from: number) => SNAKE_NAMES[Math.max(0, snakesOf(jumps).findIndex((j) => j.from === from)) % SNAKE_NAMES.length]!;

/** Points along a snake from head to tail: a gentle wave, so it hides as little as it can. */
export function snakeSpine(t: Trail, j: SLJump, idx: number, n = 44): Pt[] {
  const a = squarePoint(t, j.from);
  const b = squarePoint(t, j.to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const waves = Math.max(2, Math.round(len / (t.cell * 1.55)));
  const amp = t.cell * 0.3 * (idx % 2 ? -1 : 1);
  return Array.from({ length: n + 1 }, (_, i) => {
    const k = i / n;
    const s = Math.sin(Math.PI * waves * k) * amp;
    return { x: a.x + dx * k - (dy / len) * s, y: a.y + dy * k + (dx / len) * s };
  });
}

function girth(k: number): number {
  return k < 0.12 ? 0.8 + (k / 0.12) * 0.2 : 1 - Math.max(0, (k - 0.45) / 0.55) ** 1.5 * 0.82;
}

function drawSnake(g: CanvasRenderingContext2D, t: Trail, j: SLJump, idx: number): void {
  const pts = snakeSpine(t, j, idx);
  const n = pts.length - 1;
  const [body, mark, dark] = SKINS[idx % SKINS.length]!;
  const R = t.cell * 0.14;
  const edge = (i: number, side: number, k: number): Pt => {
    const p = pts[i]!;
    const q = pts[Math.min(n, i + 1)]!;
    const o = pts[Math.max(0, i - 1)]!;
    const l = Math.hypot(q.x - o.x, q.y - o.y) || 1;
    const w = R * girth(i / n) * k * side;
    return { x: p.x - ((q.y - o.y) / l) * w, y: p.y + ((q.x - o.x) / l) * w };
  };
  const slice = (from: number, to: number, k: number) => {
    g.beginPath();
    for (let i = from; i <= to; i++) g.lineTo(edge(i, 1, k).x, edge(i, 1, k).y);
    for (let i = to; i >= from; i--) g.lineTo(edge(i, -1, k).x, edge(i, -1, k).y);
    g.closePath();
  };
  g.save();
  g.lineJoin = 'round';
  slice(0, n, 1);
  g.lineWidth = Math.max(2, t.cell * 0.07);
  g.strokeStyle = dark;
  g.stroke();
  g.fillStyle = body;
  g.fill();
  g.fillStyle = mark;
  if (idx % 3 === 0) {
    for (let i = 5; i < n - 3; i += 5) {
      slice(i, i + 2, 0.98);
      g.fill();
    }
  } else if (idx % 3 === 1) {
    for (let i = 5; i < n - 4; i += 4) {
      const a = pts[i - 1]!;
      const b = pts[i + 1]!;
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(edge(i, 1, 0.7).x, edge(i, 1, 0.7).y);
      g.lineTo(b.x, b.y);
      g.lineTo(edge(i, -1, 0.7).x, edge(i, -1, 0.7).y);
      g.fill();
    }
  } else {
    for (let i = 5; i < n - 3; i += 3) {
      g.beginPath();
      g.arc(pts[i]!.x, pts[i]!.y, R * 0.42 * girth(i / n), 0, Math.PI * 2);
      g.fill();
    }
  }
  // The head, always the right way up so the face can be read
  const p = pts[0]!;
  const r = t.cell * 0.23;
  g.translate(p.x, p.y);
  g.strokeStyle = '#c0203a';
  g.lineWidth = Math.max(1.2, r * 0.16);
  g.beginPath();
  g.moveTo(0, r * 0.7);
  g.lineTo(0, r * 1.25);
  g.lineTo(-r * 0.25, r * 1.5);
  g.moveTo(0, r * 1.25);
  g.lineTo(r * 0.25, r * 1.5);
  g.stroke();
  g.beginPath();
  g.ellipse(0, 0, r * 1.15, r * 0.9, 0, 0, Math.PI * 2);
  g.fillStyle = body;
  g.strokeStyle = dark;
  g.lineWidth = Math.max(1.5, t.cell * 0.05);
  g.fill();
  g.stroke();
  for (const s of [-1, 1]) {
    g.beginPath();
    g.arc(s * r * 0.45, -r * 0.3, r * 0.36, 0, Math.PI * 2);
    g.fillStyle = '#fff';
    g.fill();
    g.beginPath();
    g.arc(s * r * 0.42, -r * 0.24, r * 0.18, 0, Math.PI * 2);
    g.fillStyle = '#1c1420';
    g.fill();
    if (idx % 2) {
      // Half-closed lids
      g.beginPath();
      g.arc(s * r * 0.45, -r * 0.3, r * 0.4, Math.PI, 0);
      g.fillStyle = dark;
      g.fill();
    }
  }
  g.beginPath();
  g.arc(0, r * 0.12, r * 0.42, 0.25, Math.PI - 0.25);
  g.strokeStyle = dark;
  g.stroke();
  g.restore();
}

function drawLadder(g: CanvasRenderingContext2D, t: Trail, j: SLJump): void {
  const a = squarePoint(t, j.from);
  const b = squarePoint(t, j.to);
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const nx = (-(b.y - a.y) / len) * t.cell * 0.17;
  const ny = ((b.x - a.x) / len) * t.cell * 0.17;
  const rungs = Math.max(3, Math.round(len / (t.cell * 0.36)));
  const path = () => {
    g.beginPath();
    for (const s of [-1, 1]) {
      g.moveTo(a.x + nx * s, a.y + ny * s);
      g.lineTo(b.x + nx * s, b.y + ny * s);
    }
    for (let i = 1; i < rungs; i++) {
      const x = a.x + ((b.x - a.x) * i) / rungs;
      const y = a.y + ((b.y - a.y) * i) / rungs;
      g.moveTo(x - nx, y - ny);
      g.lineTo(x + nx, y + ny);
    }
  };
  g.save();
  g.lineCap = 'round';
  path();
  g.strokeStyle = '#5d3714';
  g.lineWidth = Math.max(3, t.cell * 0.12);
  g.stroke();
  g.strokeStyle = '#d99a4e';
  g.lineWidth = Math.max(1.4, t.cell * 0.055);
  g.stroke();
  g.restore();
}

const ROWS = [
  ['#cfeaec', '#bcdfe3'],
  ['#d6ecd6', '#c3e0c5'],
  ['#f6eecb', '#ecdfae'],
  ['#ecdff2', '#dccbe7'],
] as const;

function drawLantern(g: CanvasRenderingContext2D, x: number, y: number, c: number): void {
  g.save();
  g.translate(x, y);
  g.strokeStyle = '#7a4a12';
  g.lineWidth = Math.max(1.5, c * 0.05);
  g.beginPath();
  g.arc(0, -c * 0.2, c * 0.1, Math.PI, 0);
  g.stroke();
  g.fillStyle = '#7a4a12';
  g.fillRect(-c * 0.16, -c * 0.2, c * 0.32, c * 0.08);
  g.fillRect(-c * 0.18, c * 0.24, c * 0.36, c * 0.08);
  g.fillStyle = '#fff6cf';
  g.beginPath();
  g.roundRect(-c * 0.19, -c * 0.12, c * 0.38, c * 0.36, c * 0.1);
  g.fill();
  g.stroke();
  g.fillStyle = '#f2891f';
  g.beginPath();
  g.moveTo(0, -c * 0.07);
  g.quadraticCurveTo(c * 0.14, c * 0.1, 0, c * 0.18);
  g.quadraticCurveTo(-c * 0.14, c * 0.1, 0, -c * 0.07);
  g.fill();
  g.restore();
}

/** The whole board. Numbers go on last, so no snake or ladder ever covers one. */
export function paintBoard(g: CanvasRenderingContext2D, t: Trail, jumps: readonly SLJump[]): void {
  const c = t.cell;
  g.fillStyle = LEAF;
  g.beginPath();
  g.roundRect(t.x - 3, t.y - 3, t.size + 6, c * 11.05 + 6, c * 0.25);
  g.fill();
  // The river bank
  g.fillStyle = '#2b8a9a';
  g.beginPath();
  g.roundRect(t.x, t.y + t.size + c * 0.06, t.size, c * 0.99, [0, 0, c * 0.2, c * 0.2]);
  g.fill();
  g.strokeStyle = 'rgba(255, 255, 255, .35)';
  g.lineWidth = Math.max(1, c * 0.04);
  g.beginPath();
  for (let i = 0; i < 9; i++) {
    const x = t.x + c * (0.4 + i * 1.05 + (i % 2) * 0.3);
    const y = t.y + t.size + c * (i % 2 ? 0.3 : 0.86);
    g.moveTo(x, y);
    g.quadraticCurveTo(x + c * 0.13, y - c * 0.1, x + c * 0.26, y);
    g.quadraticCurveTo(x + c * 0.39, y + c * 0.1, x + c * 0.52, y);
  }
  g.stroke();
  g.fillStyle = CREAM;
  g.font = `800 ${Math.max(11, c * 0.42)}px Grandstander, sans-serif`;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText('Start', t.x + c * 0.28, t.y + t.size + c * 0.6);

  const from = new Map(jumps.map((j) => [j.from, j.to > j.from]));
  for (let sq = 1; sq <= 100; sq++) {
    const { col, row } = squareToCell(sq);
    const band = ROWS[row > 7 ? 0 : row > 4 ? 1 : row > 1 ? 2 : 3]!;
    const up = from.get(sq);
    g.fillStyle = sq === 100 ? SUN : up === undefined ? band[(col + row) % 2]! : up ? '#ffdf8a' : '#f8b9a4';
    g.beginPath();
    g.roundRect(t.x + col * c + 0.75, t.y + row * c + 0.75, c - 1.5, c - 1.5, c * 0.13);
    g.fill();
  }
  const top = squarePoint(t, 100);
  drawLantern(g, top.x + c * 0.06, top.y - c * 0.02, c * 0.95);
  for (const j of jumps) if (j.to > j.from) drawLadder(g, t, j);
  snakesOf(jumps).forEach((j, i) => drawSnake(g, t, j, i));

  g.font = `800 ${Math.max(10, c * 0.3)}px Grandstander, sans-serif`;
  g.textBaseline = 'alphabetic';
  g.lineJoin = 'round';
  g.lineWidth = Math.max(2.5, c * 0.1);
  g.strokeStyle = 'rgba(255, 253, 240, .92)';
  g.fillStyle = INK;
  for (let sq = 1; sq <= 100; sq++) {
    const { col, row } = squareToCell(sq);
    const x = t.x + col * c + c * 0.08;
    const y = t.y + row * c + Math.max(10, c * 0.31);
    g.strokeText(String(sq), x, y);
    g.fillText(String(sq), x, y);
  }
}

/** One animal's head. `r` is about half its height. */
export function drawCritter(g: CanvasRenderingContext2D, x: number, y: number, r: number, seat: number): void {
  const k = seat % CRITTERS.length;
  const color = CRITTERS[k]!.color;
  const shape = new Path2D();
  const oval = (cx: number, cy: number, rx: number, ry: number, a = 0) => {
    shape.moveTo(cx + rx * Math.cos(a), cy + rx * Math.sin(a));
    shape.ellipse(cx, cy, rx, ry, a, 0, Math.PI * 2);
  };
  const tri = (...p: number[]) => {
    shape.moveTo(p[0]!, p[1]!);
    shape.lineTo(p[2]!, p[3]!);
    shape.lineTo(p[4]!, p[5]!);
    shape.closePath();
  };
  oval(0, 0.15, k === 1 ? 0.95 : 0.82, k === 1 ? 0.68 : 0.76);
  if (k === 0) {
    tri(-0.8, 0.1, -0.78, -0.98, -0.1, -0.5);
    tri(0.1, -0.5, 0.78, -0.98, 0.8, 0.1);
  } else if (k === 1) {
    oval(-0.5, -0.5, 0.34, 0.34);
    oval(0.5, -0.5, 0.34, 0.34);
  } else if (k === 2) {
    tri(-0.75, -0.05, -0.85, -0.9, -0.05, -0.55);
    tri(0.05, -0.55, 0.85, -0.9, 0.75, -0.05);
  } else if (k === 3) {
    oval(0, -0.72, 0.16, 0.3, 0.3);
  } else if (k === 4) {
    oval(-0.68, -0.48, 0.44, 0.44);
    oval(0.68, -0.48, 0.44, 0.44);
  } else {
    oval(-0.34, -0.8, 0.2, 0.55, -0.12);
    oval(0.34, -0.8, 0.2, 0.55, 0.12);
  }
  g.save();
  g.translate(x, y);
  g.scale(r, r);
  g.lineJoin = 'round';
  g.lineWidth = 0.44;
  g.strokeStyle = '#2a1c33';
  g.stroke(shape);
  g.lineWidth = 0.26;
  g.strokeStyle = '#fffdf0';
  g.stroke(shape);
  g.fillStyle = color;
  g.fill(shape);
  const dot = (cx: number, cy: number, rx: number, ry: number, f: string) => {
    g.beginPath();
    g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    g.fillStyle = f;
    g.fill();
  };
  const D = '#2a1c33';
  const W = '#fffdf0';
  if (k === 0) {
    dot(-0.36, 0.48, 0.34, 0.3, W);
    dot(0.36, 0.48, 0.34, 0.3, W);
    dot(-0.34, 0.04, 0.12, 0.15, D);
    dot(0.34, 0.04, 0.12, 0.15, D);
    dot(0, 0.44, 0.16, 0.12, D);
  } else if (k === 1) {
    dot(-0.5, -0.5, 0.22, 0.22, W);
    dot(0.5, -0.5, 0.22, 0.22, W);
    dot(-0.48, -0.47, 0.11, 0.13, D);
    dot(0.48, -0.47, 0.11, 0.13, D);
    g.beginPath();
    g.arc(0, 0.12, 0.5, 0.3, Math.PI - 0.3);
    g.strokeStyle = D;
    g.lineWidth = 0.1;
    g.stroke();
  } else if (k === 2) {
    dot(-0.33, 0.02, 0.33, 0.33, W);
    dot(0.33, 0.02, 0.33, 0.33, W);
    dot(-0.3, 0.02, 0.16, 0.16, D);
    dot(0.3, 0.02, 0.16, 0.16, D);
    g.beginPath();
    g.moveTo(-0.15, 0.3);
    g.lineTo(0.15, 0.3);
    g.lineTo(0, 0.62);
    g.fillStyle = SUN;
    g.fill();
  } else if (k === 3) {
    dot(0, 0.42, 0.46, 0.2, '#e0691c');
    dot(-0.32, 0, 0.12, 0.15, D);
    dot(0.32, 0, 0.12, 0.15, D);
  } else if (k === 4) {
    dot(-0.68, -0.48, 0.24, 0.24, '#f4c3cd');
    dot(0.68, -0.48, 0.24, 0.24, '#f4c3cd');
    dot(-0.3, 0.05, 0.11, 0.14, D);
    dot(0.3, 0.05, 0.11, 0.14, D);
    dot(0, 0.45, 0.14, 0.11, '#e0567a');
  } else {
    dot(-0.34, 0.02, 0.11, 0.15, D);
    dot(0.34, 0.02, 0.11, 0.15, D);
    dot(0, 0.32, 0.13, 0.09, W);
    dot(0, 0.56, 0.18, 0.14, W);
  }
  g.restore();
}

/** An animal on its own small canvas, for the cards and the results. */
export function critterIcon(seat: number, px: number): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.className = 'sn-critter';
  cv.setAttribute('aria-hidden', 'true');
  cv.width = cv.height = px * 2;
  const g = cv.getContext('2d');
  if (g) drawCritter(g, px, px * 1.16, px * 0.66, seat);
  return cv;
}

const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

export function paintDie(g: CanvasRenderingContext2D, size: number, face: number, tilt: number, lift: number): void {
  g.clearRect(0, 0, size, size);
  g.save();
  g.translate(size / 2, size / 2 + lift * size * 0.5);
  g.rotate(tilt);
  const s = size * 0.38;
  g.beginPath();
  g.roundRect(-s, -s, s * 2, s * 2, s * 0.42);
  g.fillStyle = '#fffdf0';
  g.fill();
  g.lineWidth = size * 0.05;
  g.strokeStyle = '#5d3714';
  g.stroke();
  for (const [x, y] of PIPS[face]!) {
    g.beginPath();
    g.arc(x * s * 0.52, y * s * 0.52, s * 0.18, 0, Math.PI * 2);
    g.fillStyle = face === 1 ? CORAL : INK;
    g.fill();
  }
  g.restore();
}
