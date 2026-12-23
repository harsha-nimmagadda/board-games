/** Four wind-up tin animals. Every colour is also a shape: rooster, tortoise, elephant, whale. */
export const ANIMALS = ['Rooster', 'Tortoise', 'Elephant', 'Whale'] as const;
export const TOY = [
  { main: '#e4572e', dark: '#9b2f12', soft: '#f7b9a4' },
  { main: '#3a9d5d', dark: '#1d6337', soft: '#aedcbc' },
  { main: '#f3b61f', dark: '#94660a', soft: '#fbe09a' },
  { main: '#2e86ab', dark: '#165672', soft: '#a8d4e6' },
] as const;
export const INK = '#3b2414';
export const CREAM = '#fdf3dc';

const BODY = [
  'M-30 6Q-46-14-34-34Q-28-14-8-12Q4-13 7-26Q10-39 22-38Q34-36 33-23L45-17L33-12Q35 12 18 22Q0 30-16 23Q-28 17-30 6Z',
  'M26 6Q26-5 36-7Q48-7 48 4Q47 14 34 15L-38 16Q-46 14-37 7Q-34-28-2-28Q24-28 26 6Z',
  'M-37 22V-4Q-35-26-8-26Q4-36 20-31Q35-27 37-8L39 12Q41 20 47 16L49 25Q31 34 28 15L27 6Q22 10 16 9V24H3V15H-15V24Z',
  'M-28 4Q-32-6-46-14Q-43-29-30-24Q-24-34-14-25Q-15-14-13-9Q-3-22 14-22Q42-20 42 3Q40 25 8 25Q-22 25-28 4Z',
].map((d) => (typeof Path2D === 'undefined' ? null : new Path2D(d)));

const cache = new Map<string, HTMLCanvasElement>();

function sprite(c: number, px: number): HTMLCanvasElement {
  const key = `${c}:${px}`;
  let cv = cache.get(key);
  if (cv) return cv;
  if (cache.size > 80) cache.clear();
  cv = document.createElement('canvas');
  cv.width = cv.height = px;
  cache.set(key, cv);
  const g = cv.getContext('2d');
  const body = BODY[c];
  if (!g || !body) return cv;
  g.scale(px / 112, px / 112);
  g.translate(54, 58);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const wheels = () => [-15, 13].forEach((x) => (g.moveTo(x + 9, 29), g.arc(x, 29, 9, 0, Math.PI * 2)));
  // shadow and a cream edge, so a toy stays clear on a square of its own colour
  g.fillStyle = 'rgba(59, 36, 20, .28)';
  g.beginPath();
  g.ellipse(2, 41, 34, 7, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = CREAM;
  g.lineWidth = 15;
  g.stroke(body);
  g.beginPath();
  wheels();
  g.stroke();
  g.strokeStyle = INK;
  g.lineWidth = 7;
  g.fillStyle = INK;
  g.beginPath();
  wheels();
  g.fill();
  if (c === 0) {
    g.fillStyle = CREAM;
    g.beginPath();
    for (const [x, y] of [[13, -41], [22, -45], [31, -39]] as const) (g.moveTo(x + 6, y), g.arc(x, y, 6, 0, Math.PI * 2));
    g.stroke();
    g.fill();
  } else if (c === 3) {
    g.beginPath();
    g.moveTo(16, -24);
    g.quadraticCurveTo(15, -40, 4, -40);
    g.moveTo(16, -24);
    g.quadraticCurveTo(17, -40, 29, -39);
    g.stroke();
  }
  g.stroke(body);
  g.fillStyle = TOY[c]!.main;
  g.fill(body);
  g.save();
  g.clip(body);
  // printed tin: a shine along the top and a darker belly
  g.fillStyle = 'rgba(255, 255, 255, .32)';
  g.beginPath();
  g.ellipse(-4, -26, 40, 10, -0.1, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = TOY[c]!.dark;
  g.fillStyle = TOY[c]!.dark;
  g.lineWidth = 4;
  if (c === 1) {
    g.fillStyle = CREAM;
    g.fillRect(-46, 7, 74, 12);
    g.beginPath();
    for (const x of [-22, -4, 14]) {
      g.moveTo(x, 6);
      g.lineTo(x * 0.6 - 1, -26);
    }
    g.stroke();
  } else if (c === 2) {
    g.beginPath();
    g.ellipse(6, -8, 13, 16, 0.15, 0, Math.PI * 2);
    g.fillStyle = CREAM;
    g.fill();
    g.stroke();
  } else if (c === 3) {
    g.fillStyle = CREAM;
    g.beginPath();
    g.ellipse(18, 23, 34, 13, -0.08, 0, Math.PI * 2);
    g.fill();
  } else {
    g.fillStyle = CREAM;
    g.beginPath();
    g.ellipse(30, 4, 13, 22, 0.2, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
  const eye = ([[24, -25], [39, 1], [27, -13], [27, -4]] as const)[c]!;
  g.fillStyle = INK;
  g.beginPath();
  g.arc(eye[0], eye[1], 4.6, 0, Math.PI * 2);
  g.fill();
  return cv;
}

/** Draw a toy centred on (x, y). `wind` turns the key on its back, `lean` rocks it as it walks. */
export function drawToy(g: CanvasRenderingContext2D, c: number, x: number, y: number, size: number, dpr: number, wind = 0, lean = 0): void {
  if (size < 4) return;
  g.save();
  g.translate(x, y);
  if (lean) g.rotate(lean);
  g.drawImage(sprite(c, Math.max(20, Math.round(size * dpr))), -size / 2, -size / 2, size, size);
  if (size > 30 || wind) {
    // brass key
    const k = size / 112;
    g.translate((c === 1 ? -6 : -14) * k, (c === 1 ? -7 : 2) * k);
    g.scale(k * Math.max(0.2, Math.abs(Math.cos(wind))), k);
    g.fillStyle = '#f7dc8a';
    g.strokeStyle = INK;
    g.lineWidth = 4;
    g.beginPath();
    g.ellipse(-9, 0, 8, 6.5, 0, 0, Math.PI * 2);
    g.moveTo(17, 0);
    g.ellipse(9, 0, 8, 6.5, 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  g.restore();
}

/** Toy on its own small canvas, for DOM screens. */
export function toyCanvas(c: number, size: number): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = document.createElement('canvas');
  cv.className = 'lu-toy';
  cv.width = cv.height = Math.round(size * dpr);
  cv.style.width = cv.style.height = `${size}px`;
  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', ANIMALS[c]!);
  const g = cv.getContext('2d');
  if (g) {
    g.scale(dpr, dpr);
    drawToy(g, c, size / 2, size / 2, size, dpr);
  }
  return cv;
}
