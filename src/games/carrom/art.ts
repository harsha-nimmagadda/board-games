/** The Sunday club: a polished board under one lamp. Everything here is drawn in code. */
import { roundRect } from '../../board';
import { BASELINE_MAX, BASELINE_MIN, BASELINE_OFFSET, PIECE_R, POCKETS, POCKET_R, STRIKER_R, type BodyKind, type PieceKind } from './physics';

export const PLY = '#e9c98b';
export const GREEN = '#5f8a6b';
export const WOOD = '#2a1a12';
export const CHALK = '#f7f1e3';
export const RED = '#c1272d';

/** Width of the wooden frame as a share of the playing surface. */
const FRAME = 0.052;

export interface Table {
  /** Left and top of the playing surface, and its side. */
  x: number;
  y: number;
  size: number;
}

export function fitTable(w: number, h: number): Table {
  const outer = Math.max(40, Math.min(w, h) - 6);
  const size = outer / (1 + 2 * FRAME);
  return { x: (w - size) / 2, y: (h - size) / 2, size };
}

/** A point of the board as seen with the table turned by `turn` radians (0: side 0 at the bottom). */
export function seen(t: Table, bx: number, by: number, turn: number): { x: number; y: number } {
  const dx = bx - 0.5;
  const dy = by - 0.5;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  return { x: t.x + (0.5 + dx * c - dy * s) * t.size, y: t.y + (0.5 + dx * s + dy * c) * t.size };
}

const circle = (g: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
};

function star(g: CanvasRenderingContext2D, x: number, y: number, r: number, tips: number, inner: number): void {
  g.beginPath();
  for (let i = 0; i < tips * 2; i++) {
    const a = (i * Math.PI) / tips - Math.PI / 2;
    const k = i % 2 ? r * inner : r;
    g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
  }
  g.closePath();
}

export function paintTable(g: CanvasRenderingContext2D, t: Table): void {
  const { x, y, size } = t;
  const f = size * FRAME;
  const px = (v: number, min = 1) => Math.max(min, v * size);
  g.save();
  roundRect(g, x - f + 1, y - f + 4, size + 2 * f - 2, size + 2 * f - 2, f * 0.6);
  g.fillStyle = 'rgba(8, 18, 12, .55)';
  g.fill();
  const wood = g.createLinearGradient(x, y - f, x, y + size + f);
  wood.addColorStop(0, '#5a3724');
  wood.addColorStop(0.12, '#3b2418');
  wood.addColorStop(1, '#1f120c');
  roundRect(g, x - f, y - f, size + 2 * f, size + 2 * f, f * 0.6);
  g.fillStyle = wood;
  g.fill();
  g.strokeStyle = 'rgba(255, 224, 170, .3)';
  g.lineWidth = 1;
  roundRect(g, x - f + 1.5, y - f + 1.5, size + 2 * f - 3, size + 2 * f - 3, f * 0.55);
  g.stroke();

  g.beginPath();
  g.rect(x, y, size, size);
  g.clip();
  const light = g.createRadialGradient(x + size / 2, y + size * 0.42, size * 0.04, x + size / 2, y + size * 0.46, size * 0.78);
  light.addColorStop(0, '#fdeec6');
  light.addColorStop(0.45, '#efd39a');
  light.addColorStop(0.8, '#ddb676');
  light.addColorStop(1, '#bf9455');
  g.fillStyle = light;
  g.fillRect(x, y, size, size);
  // Grain, and powder that has settled here and there
  for (let i = 0; i < 46; i++) {
    const gy = y + ((i + 0.5) / 46) * size;
    g.beginPath();
    for (let k = 0; k <= 12; k++) g.lineTo(x + (k / 12) * size, gy + Math.sin(k * 0.8 + i * 1.7) * size * 0.004);
    g.strokeStyle = i % 3 ? 'rgba(120, 72, 24, .06)' : 'rgba(255, 246, 220, .2)';
    g.lineWidth = 1;
    g.stroke();
  }
  for (let i = 0; i < 150; i++) {
    const a = i * 2.39996;
    const r = Math.sqrt((i + 0.5) / 150) * 0.62;
    circle(g, x + (0.5 + Math.cos(a) * r + Math.sin(i * 7.3) * 0.02) * size, y + (0.5 + Math.sin(a) * r) * size, size * (i % 7 ? 0.0012 : 0.0025));
    g.fillStyle = 'rgba(255, 253, 244, .5)';
    g.fill();
  }

  const cx = x + size / 2;
  const cy = y + size / 2;
  // Rosette
  star(g, cx, cy, size * 0.1, 8, 0.46);
  g.fillStyle = 'rgba(193, 39, 45, .32)';
  g.fill();
  star(g, cx, cy, size * 0.062, 8, 0.5);
  g.fillStyle = 'rgba(42, 26, 18, .3)';
  g.fill();
  g.strokeStyle = WOOD;
  g.lineWidth = px(0.0045, 1.2);
  circle(g, cx, cy, size * 0.115);
  g.stroke();
  g.lineWidth = px(0.0022);
  circle(g, cx, cy, size * 0.106);
  g.stroke();
  circle(g, cx, cy, size * PIECE_R * 1.08);
  g.stroke();

  for (let side = 0; side < 4; side++) {
    g.save();
    g.translate(cx, cy);
    g.rotate((side * Math.PI) / 2);
    const at = (0.5 - BASELINE_OFFSET) * size;
    const half = size * 0.0175;
    const a = (BASELINE_MIN - 0.5) * size;
    const b = (BASELINE_MAX - 0.5) * size;
    g.strokeStyle = WOOD;
    g.beginPath();
    g.moveTo(a, at + half);
    g.lineTo(b, at + half);
    g.lineWidth = px(0.0055, 1.4);
    g.stroke();
    g.beginPath();
    g.moveTo(a, at - half);
    g.lineTo(b, at - half);
    g.lineWidth = px(0.0025);
    g.stroke();
    for (const e of [a, b]) {
      circle(g, e, at, half * 1.05);
      g.fillStyle = RED;
      g.fill();
      g.lineWidth = px(0.003);
      g.stroke();
      circle(g, e, at, half * 0.45);
      g.fillStyle = PLY;
      g.fill();
    }
    // The long arrow to the pocket, with a curl at its tail
    g.rotate(Math.PI / 4);
    const from = size * 0.31;
    const to = size * 0.535;
    g.lineWidth = px(0.0026);
    g.beginPath();
    g.moveTo(from, 0);
    g.lineTo(to, 0);
    g.moveTo(to - size * 0.02, -size * 0.011);
    g.lineTo(to, 0);
    g.lineTo(to - size * 0.02, size * 0.011);
    g.stroke();
    g.beginPath();
    g.arc(from + size * 0.004, 0, size * 0.03, Math.PI * 0.55, Math.PI * 1.45);
    g.stroke();
    g.restore();
  }

  for (const pk of POCKETS) {
    const qx = x + pk.x * size;
    const qy = y + pk.y * size;
    const r = POCKET_R * size;
    circle(g, qx, qy, r * 1.14);
    g.fillStyle = '#6b4226';
    g.fill();
    circle(g, qx, qy, r);
    g.fillStyle = '#120b07';
    g.fill();
    g.save();
    g.clip();
    g.strokeStyle = 'rgba(247, 241, 227, .22)';
    g.lineWidth = Math.max(0.7, r * 0.06);
    for (let k = -3; k <= 3; k++) {
      g.beginPath();
      g.moveTo(qx - r + k * r * 0.4, qy - r);
      g.lineTo(qx + r + k * r * 0.4, qy + r);
      g.moveTo(qx + r + k * r * 0.4, qy - r);
      g.lineTo(qx - r + k * r * 0.4, qy + r);
      g.stroke();
    }
    g.restore();
  }
  // The lamp in the varnish
  const shine = g.createRadialGradient(cx, y + size * 0.3, 0, cx, y + size * 0.3, size * 0.3);
  shine.addColorStop(0, 'rgba(255, 252, 235, .3)');
  shine.addColorStop(1, 'rgba(255, 252, 235, 0)');
  g.fillStyle = shine;
  g.fillRect(x, y, size, size);
  // Shade of the top cushion
  const shade = g.createLinearGradient(0, y, 0, y + size * 0.022);
  shade.addColorStop(0, 'rgba(30, 14, 6, .5)');
  shade.addColorStop(1, 'rgba(30, 14, 6, 0)');
  g.fillStyle = shade;
  g.fillRect(x, y, size, size * 0.022);
  g.restore();
}

/**
 * A piece, straight from above. The sides differ in pattern as well as in colour: White has rings, Black a flower of dots,
 * the queen a star, and the striker is larger with a green band.
 */
export function drawMan(g: CanvasRenderingContext2D, x: number, y: number, r: number, kind: BodyKind): void {
  const black = kind === 'black';
  circle(g, x + r * 0.08, y + r * 0.16, r * 1.02);
  g.fillStyle = 'rgba(40, 20, 6, .38)';
  g.fill();
  circle(g, x, y, r);
  g.fillStyle = black ? '#33221a' : kind === 'queen' ? RED : kind === 'white' ? '#f8f0dc' : '#fffaf0';
  g.fill();
  g.lineWidth = Math.max(0.9, r * 0.13);
  circle(g, x, y, r - g.lineWidth / 2);
  g.strokeStyle = black ? '#120a06' : kind === 'queen' ? '#6d0f16' : kind === 'white' ? '#8a6a3f' : WOOD;
  g.stroke();
  if (kind === 'white') {
    g.lineWidth = Math.max(0.8, r * 0.11);
    g.strokeStyle = '#a47c48';
    circle(g, x, y, r * 0.55);
    g.stroke();
    circle(g, x, y, r * 0.16);
    g.fillStyle = '#a47c48';
    g.fill();
  } else if (black) {
    g.fillStyle = '#dcc7a4';
    for (let i = 0; i < 6; i++) {
      circle(g, x + Math.cos((i * Math.PI) / 3) * r * 0.52, y + Math.sin((i * Math.PI) / 3) * r * 0.52, Math.max(0.7, r * 0.12));
      g.fill();
    }
  } else if (kind === 'queen') {
    star(g, x, y, r * 0.7, 5, 0.45);
    g.fillStyle = '#ffe9b8';
    g.fill();
  } else {
    g.lineWidth = r * 0.2;
    g.strokeStyle = GREEN;
    circle(g, x, y, r * 0.72);
    g.stroke();
    star(g, x, y, r * 0.5, 8, 0.45);
    g.fillStyle = '#2f5a41';
    g.fill();
  }
  // A little lamp light on the rim
  g.beginPath();
  g.arc(x, y, r * 0.86, Math.PI * 1.15, Math.PI * 1.75);
  g.strokeStyle = black ? 'rgba(255, 236, 200, .45)' : 'rgba(255, 255, 255, .75)';
  g.lineWidth = Math.max(0.8, r * 0.1);
  g.stroke();
}

/** Pieces drawn once per size and then stamped. */
export class Stamps {
  private r = 0;
  private map = new Map<BodyKind, HTMLCanvasElement>();
  put(g: CanvasRenderingContext2D, x: number, y: number, kind: BodyKind, size: number, scale = 1): void {
    if (size !== this.r) {
      this.r = size;
      this.map.clear();
    }
    const r = (kind === 'striker' ? STRIKER_R : PIECE_R) * size;
    const half = Math.ceil(r * 1.2 + 2);
    let c = this.map.get(kind);
    if (!c) {
      const dpr = Math.min(2, window.devicePixelRatio || 1) * 1.5;
      c = document.createElement('canvas');
      c.width = c.height = half * 2 * dpr;
      const q = c.getContext('2d')!;
      q.scale(dpr, dpr);
      drawMan(q, half, half, r, kind);
      this.map.set(kind, c);
    }
    const k = half * scale;
    g.drawImage(c, x - k, y - k, k * 2, k * 2);
  }
}

/** A piece as a small picture for cards and lists. */
export function manIcon(kind: PieceKind | 'striker', size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = c.height = size * dpr;
  c.className = 'cc-man';
  c.style.width = c.style.height = `${size}px`;
  c.setAttribute('aria-hidden', 'true');
  const g = c.getContext('2d');
  if (g) {
    g.scale(dpr, dpr);
    drawMan(g, size / 2, size / 2 - 0.5, size / 2 - 2, kind);
  }
  return c;
}
