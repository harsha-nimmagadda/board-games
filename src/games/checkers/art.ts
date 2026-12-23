/** The soda counter: a checked tablecloth and bottle caps. A king is a cap turned over to show a star. */
import { roundRect } from '../../board';
import { h } from '../../ui/dom';

export const C = { cloth: '#e06a5f', cream: '#fff6e6', navy: '#17375e', red: '#9c1914', gold: '#f2b33d', mint: '#78c6b4' } as const;
export const SIDE = ['Red', 'Blue'] as const;
const CAP = [
  { base: '#a81d17', light: '#cf3a31', dark: '#6d0f0b' },
  { base: '#17375e', light: '#2f5f97', dark: '#0b1f38' },
] as const;

function cog(g: CanvasRenderingContext2D, r: number, teeth: number, inner: number): void {
  g.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const q = i % 2 ? r * inner : r;
    if (i) g.lineTo(Math.cos(a) * q, Math.sin(a) * q);
    else g.moveTo(q, 0);
  }
  g.closePath();
}

function star(g: CanvasRenderingContext2D, r: number): void {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const q = i % 2 ? r * 0.44 : r;
    if (i) g.lineTo(Math.cos(a) * q, Math.sin(a) * q);
    else g.moveTo(Math.cos(a) * q, Math.sin(a) * q);
  }
  g.closePath();
}

const disc = (g: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
};

const cache = new Map<string, HTMLCanvasElement>();

function sprite(owner: 0 | 1, king: boolean, px: number): HTMLCanvasElement {
  const key = `${owner}${king}${px}`;
  let cv = cache.get(key);
  if (cv) return cv;
  if (cache.size > 60) cache.clear();
  cv = document.createElement('canvas');
  cv.width = cv.height = px;
  cache.set(key, cv);
  const g = cv.getContext('2d');
  if (!g) return cv;
  const c = CAP[owner];
  g.scale(px / 100, px / 100);
  g.translate(50, 47);
  g.save();
  g.translate(1.5, 5);
  cog(g, 43, 21, 0.91);
  g.fillStyle = 'rgba(45, 10, 5, .32)';
  g.fill();
  g.restore();
  // Crimped edge: a light line around it keeps both colours clear of the red squares.
  cog(g, 43, 21, 0.91);
  g.fillStyle = c.base;
  g.fill();
  g.lineWidth = 2.6;
  g.lineJoin = 'round';
  g.strokeStyle = C.cream;
  g.stroke();
  g.lineWidth = 1.6;
  g.strokeStyle = c.dark;
  for (let i = 0; i < 21; i++) {
    const a = ((i + 0.5) / 21) * Math.PI * 2;
    g.beginPath();
    g.moveTo(Math.cos(a) * 33, Math.sin(a) * 33);
    g.lineTo(Math.cos(a) * 38, Math.sin(a) * 38);
    g.stroke();
  }
  if (king) {
    const dish = g.createLinearGradient(-20, -28, 20, 28);
    dish.addColorStop(0, '#d9cdb6');
    dish.addColorStop(1, '#fffdf7');
    disc(g, 0, 0, 30);
    g.fillStyle = dish;
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = c.dark;
    g.stroke();
    star(g, 24);
    g.fillStyle = C.gold;
    g.fill();
    g.lineWidth = 3.4;
    g.strokeStyle = c.base;
    g.stroke();
    return cv;
  }
  const top = g.createLinearGradient(-18, -28, 18, 28);
  top.addColorStop(0, c.light);
  top.addColorStop(1, c.base);
  disc(g, 0, 0, 30);
  g.fillStyle = top;
  g.fill();
  g.lineWidth = 2.6;
  g.strokeStyle = C.cream;
  g.stroke();
  // Each flavour has its own print, so the sides differ by shape as well as colour.
  g.fillStyle = C.cream;
  if (owner === 0) {
    for (let i = 0; i < 6; i++) {
      g.rotate(Math.PI / 3);
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(4, -14, 0, -23);
      g.quadraticCurveTo(13, -20, 13, -9);
      g.quadraticCurveTo(9, -3, 0, 0);
      g.fill();
    }
  } else {
    for (const [x, y, r] of [[-8, 7, 10], [10, 2, 7], [-1, -14, 5.5]] as const) {
      disc(g, x, y, r);
      g.fill();
    }
  }
  return cv;
}

/** `turn` squeezes the cap sideways (1 = flat on the table) while it is being turned over. */
export function drawCap(g: CanvasRenderingContext2D, piece: number, x: number, y: number, size: number, dpr: number, turn = 1): void {
  if (!piece || size < 2) return;
  const img = sprite(piece > 0 ? 0 : 1, Math.abs(piece) === 2, Math.max(16, Math.round(size * dpr)));
  g.drawImage(img, x - (size * turn) / 2, y - size * 0.47, size * turn, size);
}

/** Cloth and squares. `pad` is the hem around the board; 0 draws bare squares. */
export function paintCloth(g: CanvasRenderingContext2D, x: number, y: number, size: number, n: number, pad: number): void {
  const cell = size / n;
  if (pad) {
    roundRect(g, x - pad + 2, y - pad + 5, size + pad * 2, size + pad * 2, pad + 3);
    g.fillStyle = 'rgba(23, 55, 94, .28)';
    g.fill();
    roundRect(g, x - pad, y - pad, size + pad * 2, size + pad * 2, pad + 3);
    g.fillStyle = C.cream;
    g.fill();
    g.setLineDash([6, 4]);
    g.lineWidth = 1.5;
    g.strokeStyle = C.cloth;
    roundRect(g, x - pad * 0.5, y - pad * 0.5, size + pad, size + pad, pad * 0.6);
    g.stroke();
    g.setLineDash([]);
  }
  g.fillStyle = C.cream;
  g.fillRect(x, y, size, size);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if ((r + c) % 2 === 0) continue;
      g.fillStyle = C.cloth;
      g.fillRect(x + c * cell, y + r * cell, cell + 0.4, cell + 0.4);
    }
  // Woven threads
  if (cell < 22) return;
  g.lineWidth = 1;
  const t = cell / 9;
  for (let i = 1; i < n * 9; i++) {
    g.strokeStyle = i % 2 ? 'rgba(255, 255, 255, .13)' : 'rgba(120, 20, 10, .06)';
    g.beginPath();
    g.moveTo(x + i * t, y);
    g.lineTo(x + i * t, y + size);
    g.moveTo(x, y + i * t);
    g.lineTo(x + size, y + i * t);
    g.stroke();
  }
}

/** A still picture of a position, for the start screen and the results. */
export function positionCanvas(board: readonly number[], n: number, size: number, label: string, flipped = false): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = h('canvas', { class: 'ck-position', attrs: { role: 'img', 'aria-label': label } });
  cv.width = cv.height = Math.round(size * dpr);
  const g = cv.getContext('2d');
  if (!g) return cv;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  paintCloth(g, 0, 0, size, n, 0);
  const cell = size / n;
  board.forEach((p, i) => {
    const sq = flipped ? board.length - 1 - i : i;
    drawCap(g, p, ((sq % n) + 0.5) * cell, (Math.floor(sq / n) + 0.5) * cell, cell * 0.98, dpr);
  });
  return cv;
}

/** Caps in a row, as won pieces lined up on the counter. */
export function capRow(pieces: readonly number[], width: number, size: number, label: string): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = h('canvas', { class: 'ck-caprow', attrs: { role: 'img', 'aria-label': label } });
  cv.width = Math.round(width * dpr);
  cv.height = Math.round(size * dpr);
  const g = cv.getContext('2d');
  if (!g) return cv;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const step = Math.min(size, (width - size) / Math.max(1, pieces.length - 1));
  pieces.forEach((p, i) => drawCap(g, p, size / 2 + i * step, size / 2, size, dpr));
  return cv;
}
