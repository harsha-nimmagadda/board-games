/** Turned wooden pieces, each colour with its own inlaid sign, and the cowrie shells. */
export const SIGNS = ['Lotus', 'Leaf', 'Sun', 'Moon'] as const;
export const DYE = [
  { main: '#b8433a', dark: '#74201b', soft: '#e3b1a2' },
  { main: '#3f6b45', dark: '#22402a', soft: '#b3c7a8' },
  { main: '#e08a1e', dark: '#8a4c08', soft: '#f3cf97' },
  { main: '#24406e', dark: '#122444', soft: '#a9b7ce' },
] as const;
export const THREAD = '#f4e4c4';
export const INK = '#2f1015';
export const MAROON = '#7b1e2b';

/** The sign, centred on the origin in a box about 2 units wide. */
export function signPath(g: CanvasRenderingContext2D, arm: number): void {
  g.beginPath();
  if (arm === 0) {
    for (const a of [-0.95, 0, 0.95]) {
      const c = Math.cos(a);
      const s = Math.sin(a);
      const p = (x: number, y: number): [number, number] => [x * c - y * s, 0.62 + x * s + y * c];
      g.moveTo(...p(0, 0));
      g.quadraticCurveTo(...p(-0.55, -0.85), ...p(0, -1.55));
      g.quadraticCurveTo(...p(0.55, -0.85), ...p(0, 0));
    }
  } else if (arm === 1) {
    g.moveTo(-0.8, 0.8);
    g.quadraticCurveTo(-0.95, -0.75, 0.85, -0.85);
    g.quadraticCurveTo(0.8, 0.95, -0.8, 0.8);
  } else if (arm === 2) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = i % 2 ? 0.56 : 1;
      if (i) g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      else g.moveTo(r, 0);
    }
  } else {
    g.arc(0, 0, 0.9, 0.5, Math.PI * 2 - 0.5);
    g.quadraticCurveTo(-0.35, 0, Math.cos(0.5) * 0.9, Math.sin(0.5) * 0.9);
  }
  g.closePath();
}

const cache = new Map<string, HTMLCanvasElement>();

function sprite(arm: number, px: number): HTMLCanvasElement {
  const key = `${arm}:${px}`;
  let cv = cache.get(key);
  if (cv) return cv;
  if (cache.size > 80) cache.clear();
  cv = document.createElement('canvas');
  cv.width = cv.height = px;
  cache.set(key, cv);
  const g = cv.getContext('2d');
  if (!g) return cv;
  const d = DYE[arm]!;
  g.scale(px / 100, px / 100);
  const disc = (y: number, r: number, fill: string) => {
    g.beginPath();
    g.arc(50, y, r, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
  };
  disc(56, 43, 'rgba(47, 16, 21, .35)');
  disc(48, 45, INK);
  disc(48, 42, THREAD);
  disc(48, 37, d.dark);
  disc(46.5, 34.5, d.main);
  // light on the turned rim
  g.beginPath();
  g.arc(48, 47, 32, Math.PI * 1.08, Math.PI * 1.72);
  g.strokeStyle = 'rgba(255, 255, 255, .5)';
  g.lineWidth = 4;
  g.lineCap = 'round';
  g.stroke();
  g.save();
  g.translate(50, 47.5);
  g.scale(21, 21);
  signPath(g, arm);
  g.fillStyle = THREAD;
  g.fill();
  g.restore();
  return cv;
}

export function drawPiece(g: CanvasRenderingContext2D, arm: number, x: number, y: number, size: number, dpr: number): void {
  if (size < 3) return;
  g.drawImage(sprite(arm, Math.max(18, Math.round(size * dpr))), x - size / 2, y - size / 2, size, size);
}

/** A canvas for DOM screens; `paint` draws in CSS pixels. */
export function smallCanvas(w: number, h: number, label: string, paint: (g: CanvasRenderingContext2D, dpr: number) => void): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  cv.style.width = `${w}px`;
  cv.style.height = `${h}px`;
  if (label) {
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', label);
  } else cv.setAttribute('aria-hidden', 'true');
  const g = cv.getContext('2d');
  if (g) {
    g.scale(dpr, dpr);
    paint(g, dpr);
  }
  return cv;
}

export const pieceCanvas = (arm: number, size: number) => smallCanvas(size, size, SIGNS[arm]!, (g, dpr) => drawPiece(g, arm, size / 2, size / 2, size, dpr));

/** The toothed mouth of a cowrie, along the x axis. */
function drawSlit(g: CanvasRenderingContext2D, r: number): void {
  g.beginPath();
  g.ellipse(0, 0, r * 0.76, r * 0.19, 0, 0, Math.PI * 2);
  g.fillStyle = '#4a2413';
  g.fill();
  g.beginPath();
  for (let i = -2; i <= 2; i++) {
    g.moveTo(i * r * 0.26, -r * 0.3);
    g.lineTo(i * r * 0.26, -r * 0.08);
    g.moveTo(i * r * 0.26 + r * 0.1, r * 0.3);
    g.lineTo(i * r * 0.26 + r * 0.1, r * 0.08);
  }
  g.lineWidth = Math.max(0.8, r * 0.085);
  g.strokeStyle = '#8a6a45';
  g.stroke();
}

/** One cowrie, `r` = half its length. Mouth up shows the toothed slit; mouth down shows the smooth back. */
export function drawShell(g: CanvasRenderingContext2D, x: number, y: number, r: number, turn: number, up: boolean, squash = 1): void {
  g.save();
  g.translate(x, y);
  g.fillStyle = 'rgba(47, 16, 21, .28)';
  g.beginPath();
  g.ellipse(1.5, r * 0.24, r, r * 0.68, turn, 0, Math.PI * 2);
  g.fill();
  g.rotate(turn);
  g.scale(1, Math.max(0.12, squash));
  g.beginPath();
  g.ellipse(0, 0, r, r * 0.68, 0, 0, Math.PI * 2);
  g.fillStyle = up ? '#fffaf0' : '#c98f52';
  g.fill();
  g.lineWidth = Math.max(1, r * 0.1);
  g.strokeStyle = up ? '#8a6a45' : '#6b3f1c';
  g.stroke();
  if (up) drawSlit(g, r);
  else {
    g.beginPath();
    g.ellipse(0, 0, r * 0.68, r * 0.4, 0, 0, Math.PI * 2);
    g.fillStyle = '#e2b57c';
    g.fill();
    g.beginPath();
    g.ellipse(-r * 0.2, -r * 0.16, r * 0.3, r * 0.1, -0.2, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255, 255, 255, .75)';
    g.fill();
  }
  g.restore();
}
