/**
 * Canvas drawing kit for the casino table: felt, playing cards (faces and backs), chips, seat plates, labels.
 * All positions are CENTRES in CSS pixels (the TableCanvas transform handles devicePixelRatio).
 * Card faces/backs are rendered once per size into an offscreen cache, so drawing 50 cards per frame is cheap.
 */
import { isJoker, rankOf, type Card, type Suit } from './deck';

export const UI_FONT = "'Segoe UI', system-ui, -apple-system, Roboto, sans-serif";
export const SERIF = "Georgia, 'Times New Roman', serif";
export const RED = '#c8102e';
export const BLACK = '#161616';
export const GOLD = '#e8b64c';
export const CREAM = '#f3ead3';
export const FELT = '#0b5d3b';
export const FELT_DARK = '#063d27';

/** Height / width of a playing card. */
export const CARD_RATIO = 1.4;

// ---------------------------------------------------------------- shapes

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Fill a suit symbol of height `s` centred on (cx, cy). Drawn as paths (fonts render ♥ as emoji on some phones). */
export function drawSuit(ctx: CanvasRenderingContext2D, suit: Suit, cx: number, cy: number, s: number, color?: string): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s / 100, s / 100);
  ctx.fillStyle = color ?? (suit === 'H' || suit === 'D' ? RED : BLACK);
  ctx.beginPath();
  switch (suit) {
    case 'H':
      ctx.moveTo(0, 46);
      ctx.bezierCurveTo(-30, 18, -50, 2, -50, -20);
      ctx.bezierCurveTo(-50, -42, -32, -50, -22, -50);
      ctx.bezierCurveTo(-10, -50, -2, -42, 0, -32);
      ctx.bezierCurveTo(2, -42, 10, -50, 22, -50);
      ctx.bezierCurveTo(32, -50, 50, -42, 50, -20);
      ctx.bezierCurveTo(50, 2, 30, 18, 0, 46);
      break;
    case 'D':
      ctx.moveTo(0, -50);
      ctx.quadraticCurveTo(18, -22, 38, 0);
      ctx.quadraticCurveTo(18, 22, 0, 50);
      ctx.quadraticCurveTo(-18, 22, -38, 0);
      ctx.quadraticCurveTo(-18, -22, 0, -50);
      break;
    case 'S':
      ctx.moveTo(0, -50);
      ctx.bezierCurveTo(-10, -32, -48, -12, -48, 12);
      ctx.bezierCurveTo(-48, 30, -32, 38, -20, 38);
      ctx.bezierCurveTo(-10, 38, -4, 32, -3, 28);
      ctx.quadraticCurveTo(-6, 42, -18, 50);
      ctx.lineTo(18, 50);
      ctx.quadraticCurveTo(6, 42, 3, 28);
      ctx.bezierCurveTo(4, 32, 10, 38, 20, 38);
      ctx.bezierCurveTo(32, 38, 48, 30, 48, 12);
      ctx.bezierCurveTo(48, -12, 10, -32, 0, -50);
      break;
    case 'C':
      ctx.arc(0, -24, 22, 0, Math.PI * 2);
      ctx.moveTo(-4, 14);
      ctx.arc(-24, 14, 22, 0, Math.PI * 2);
      ctx.moveTo(46, 14);
      ctx.arc(24, 14, 22, 0, Math.PI * 2);
      ctx.moveTo(-8, 0);
      ctx.lineTo(8, 0);
      ctx.lineTo(4, 34);
      ctx.quadraticCurveTo(6, 44, 18, 50);
      ctx.lineTo(-18, 50);
      ctx.quadraticCurveTo(-6, 44, -4, 34);
      ctx.closePath();
      break;
  }
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------- card cache

const cache = new Map<string, HTMLCanvasElement>();
const dprNow = () => Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);

function cached(key: string, w: number, h: number, paint: (g: CanvasRenderingContext2D, w: number, h: number) => void): HTMLCanvasElement {
  const dpr = dprNow();
  const k = `${key}|${Math.round(w * 2)}|${dpr}`;
  let c = cache.get(k);
  if (!c) {
    if (cache.size > 400) cache.clear();
    c = document.createElement('canvas');
    c.width = Math.ceil(w * dpr) + 2;
    c.height = Math.ceil(h * dpr) + 2;
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 1, 1);
    paint(g, w, h);
    cache.set(k, c);
  }
  return c;
}

// pip layouts: [x (0 left col, 1 centre, 2 right col), y (0..1 top..bottom of the pip area)]
const PIPS: Record<number, [number, number][]> = {
  2: [[1, 0], [1, 1]],
  3: [[1, 0], [1, 0.5], [1, 1]],
  4: [[0, 0], [2, 0], [0, 1], [2, 1]],
  5: [[0, 0], [2, 0], [1, 0.5], [0, 1], [2, 1]],
  6: [[0, 0], [2, 0], [0, 0.5], [2, 0.5], [0, 1], [2, 1]],
  7: [[0, 0], [2, 0], [1, 0.25], [0, 0.5], [2, 0.5], [0, 1], [2, 1]],
  8: [[0, 0], [2, 0], [1, 0.25], [0, 0.5], [2, 0.5], [1, 0.75], [0, 1], [2, 1]],
  9: [[0, 0], [2, 0], [0, 1 / 3], [2, 1 / 3], [1, 0.5], [0, 2 / 3], [2, 2 / 3], [0, 1], [2, 1]],
  10: [[0, 0], [2, 0], [1, 1 / 6], [0, 1 / 3], [2, 1 / 3], [0, 2 / 3], [2, 2 / 3], [1, 5 / 6], [0, 1], [2, 1]],
};

/** Paint a blank card (white, rounded, thin border). Exposed for custom decks (Crazy Eights). */
export function paintBlank(g: CanvasRenderingContext2D, w: number, h: number, fill = '#fdfcf7'): void {
  const r = w * 0.08;
  roundRect(g, 0.5, 0.5, w - 1, h - 1, r);
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = 'rgba(0,0,0,.35)';
  g.stroke();
}

function paintFace(g: CanvasRenderingContext2D, card: Card, w: number, h: number): void {
  paintBlank(g, w, h);
  if (isJoker(card)) return paintJoker(g, card, w, h);
  const suit = card[1] as Suit;
  const rank = rankOf(card);
  const color = suit === 'H' || suit === 'D' ? RED : BLACK;
  const label = card[0] === 'T' ? '10' : card[0]!;
  // corner indices (top-left, and rotated bottom-right)
  const fs = w * (label === '10' ? 0.22 : 0.25);
  const corner = (rot: boolean) => {
    g.save();
    if (rot) {
      g.translate(w, h);
      g.rotate(Math.PI);
    }
    g.fillStyle = color;
    g.font = `700 ${fs}px ${SERIF}`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    const cx = w * 0.14;
    g.fillText(label, cx, w * 0.07 + fs * 0.85, w * 0.26);
    drawSuit(g, suit, cx, w * 0.07 + fs * 0.85 + w * 0.12, w * 0.15);
    g.restore();
  };
  corner(false);
  corner(true);
  // centre
  const ax = w * 0.27;
  const ay = h * 0.14;
  const aw = w * 0.46;
  const ah = h * 0.72;
  if (rank === 1) {
    drawSuit(g, suit, w / 2, h / 2, w * (suit === 'S' ? 0.5 : 0.38));
  } else if (rank <= 10) {
    const ps = w * 0.2;
    for (const [col, row] of PIPS[rank]!) {
      const x = ax + (aw * col) / 2;
      const y = ay + ps / 2 + (ah - ps) * row;
      g.save();
      g.translate(x, y);
      if (row > 0.5) g.rotate(Math.PI);
      drawSuit(g, suit, 0, 0, ps);
      g.restore();
    }
  } else {
    // court card: framed panel with a big letter, a suit pip and a small crown/flourish
    const fx = w * 0.24;
    const fy = h * 0.13;
    const fw = w * 0.52;
    const fh = h * 0.74;
    const grad = g.createLinearGradient(0, fy, 0, fy + fh);
    grad.addColorStop(0, color === RED ? '#fde8e8' : '#e8ecf6');
    grad.addColorStop(1, '#fff7e0');
    roundRect(g, fx, fy, fw, fh, w * 0.04);
    g.fillStyle = grad;
    g.fill();
    g.lineWidth = Math.max(1, w * 0.015);
    g.strokeStyle = '#b8892c';
    g.stroke();
    roundRect(g, fx + w * 0.03, fy + w * 0.03, fw - w * 0.06, fh - w * 0.06, w * 0.03);
    g.lineWidth = Math.max(0.6, w * 0.008);
    g.strokeStyle = color;
    g.stroke();
    // emblem
    const ex = w / 2;
    const ey = fy + fh * 0.24;
    g.fillStyle = '#d9a52b';
    g.beginPath();
    if (rank === 13) {
      // crown
      const cw = fw * 0.5;
      g.moveTo(ex - cw / 2, ey + cw * 0.22);
      g.lineTo(ex - cw / 2, ey - cw * 0.18);
      g.lineTo(ex - cw / 4, ey + cw * 0.02);
      g.lineTo(ex, ey - cw * 0.3);
      g.lineTo(ex + cw / 4, ey + cw * 0.02);
      g.lineTo(ex + cw / 2, ey - cw * 0.18);
      g.lineTo(ex + cw / 2, ey + cw * 0.22);
      g.closePath();
    } else if (rank === 12) {
      // tiara: arc with dots
      g.arc(ex, ey + fw * 0.1, fw * 0.22, Math.PI * 1.1, Math.PI * 1.9);
      g.lineTo(ex + fw * 0.18, ey + fw * 0.12);
      g.arc(ex, ey + fw * 0.12, fw * 0.18, Math.PI * 1.9, Math.PI * 1.1, true);
      g.closePath();
    } else {
      // jack: feathered cap
      g.ellipse(ex, ey + fw * 0.06, fw * 0.24, fw * 0.1, 0, Math.PI, 0);
      g.lineTo(ex + fw * 0.3, ey - fw * 0.12);
      g.quadraticCurveTo(ex + fw * 0.08, ey - fw * 0.06, ex - fw * 0.24, ey + fw * 0.06);
      g.closePath();
    }
    g.fill();
    g.fillStyle = color;
    g.font = `700 ${fw * 0.62}px ${SERIF}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(card[0]!, ex, fy + fh * 0.56);
    drawSuit(g, suit, ex, fy + fh * 0.84, fw * 0.24);
  }
}

function paintJoker(g: CanvasRenderingContext2D, card: Card, w: number, h: number): void {
  const color = card === 'X2' ? RED : BLACK;
  g.fillStyle = color;
  g.font = `700 ${w * 0.15}px ${SERIF}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const letters = 'JOKER';
  for (let i = 0; i < letters.length; i++) g.fillText(letters[i]!, w * 0.13, h * 0.12 + i * w * 0.16);
  // star
  const cx = w * 0.56;
  const cy = h * 0.52;
  const R = w * 0.28;
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? R : R * 0.45;
    g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  g.closePath();
  g.fillStyle = card === 'X2' ? RED : '#d9a52b';
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = BLACK;
  g.stroke();
}

export type BackStyle = 'red' | 'blue';

function paintBack(g: CanvasRenderingContext2D, w: number, h: number, style: BackStyle): void {
  paintBlank(g, w, h);
  const m = w * 0.07;
  const base = style === 'red' ? '#a3162c' : '#1d3f8f';
  const line = style === 'red' ? '#d94a5e' : '#4d74d1';
  roundRect(g, m, m, w - 2 * m, h - 2 * m, w * 0.05);
  g.fillStyle = base;
  g.fill();
  g.save();
  g.clip();
  g.strokeStyle = line;
  g.lineWidth = Math.max(0.7, w * 0.012);
  const step = w * 0.12;
  g.beginPath();
  for (let d = -h; d < w + h; d += step) {
    g.moveTo(d, 0);
    g.lineTo(d + h, h);
    g.moveTo(d, h);
    g.lineTo(d + h, 0);
  }
  g.stroke();
  // centre medallion
  g.beginPath();
  g.ellipse(w / 2, h / 2, w * 0.22, w * 0.22, 0, 0, Math.PI * 2);
  g.fillStyle = base;
  g.fill();
  g.lineWidth = Math.max(1, w * 0.02);
  g.strokeStyle = '#f0d58a';
  g.stroke();
  g.restore();
  drawSuit(g, 'S', w / 2, h / 2, w * 0.22, '#f0d58a');
}

// ---------------------------------------------------------------- cards

export interface CardOpts {
  /** Draw the back instead of the face. */
  faceDown?: boolean;
  back?: BackStyle;
  /** Rotation in radians around the centre. */
  angle?: number;
  /** Glow outline colour (selected / playable). */
  highlight?: string | null;
  /** Grey veil (not playable). */
  dim?: boolean;
  alpha?: number;
  /** Drop shadow (default true). */
  shadow?: boolean;
}

/** Draw a card of width `w` centred at (cx, cy). Use null as `card` for a face-down unknown card. */
export function drawCard(ctx: CanvasRenderingContext2D, card: Card | null, cx: number, cy: number, w: number, o: CardOpts = {}): void {
  const h = w * CARD_RATIO;
  const faceDown = o.faceDown || card === null;
  const img = faceDown
    ? cached(`back:${o.back ?? 'red'}`, w, h, (g, ww, hh) => paintBack(g, ww, hh, o.back ?? 'red'))
    : cached(card!, w, h, (g, ww, hh) => paintFace(g, card!, ww, hh));
  drawImageCard(ctx, img, cx, cy, w, h, o);
}

/** Draw a cached custom face (see paintBlank) with the same options. `key` must be unique per look. */
export function drawCustomCard(
  ctx: CanvasRenderingContext2D,
  key: string,
  paint: (g: CanvasRenderingContext2D, w: number, h: number) => void,
  cx: number,
  cy: number,
  w: number,
  o: CardOpts = {},
): void {
  const h = w * CARD_RATIO;
  drawImageCard(ctx, cached(`custom:${key}`, w, h, paint), cx, cy, w, h, o);
}

function drawImageCard(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, cx: number, cy: number, w: number, h: number, o: CardOpts): void {
  ctx.save();
  ctx.translate(cx, cy);
  if (o.angle) ctx.rotate(o.angle);
  if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
  if (o.shadow !== false) {
    // cheap shadow: an offset translucent rounded rect (no shadowBlur per frame)
    roundRect(ctx, -w / 2 + 1, -h / 2 + 2, w, h, w * 0.08);
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.fill();
  }
  if (o.highlight) {
    roundRect(ctx, -w / 2 - 3, -h / 2 - 3, w + 6, h + 6, w * 0.1);
    ctx.fillStyle = o.highlight;
    ctx.fill();
  }
  ctx.drawImage(img, -w / 2 - 0.5, -h / 2 - 0.5, img.width / dprNow(), img.height / dprNow());
  if (o.dim) {
    roundRect(ctx, -w / 2, -h / 2, w, h, w * 0.08);
    ctx.fillStyle = 'rgba(20,30,25,.38)';
    ctx.fill();
  }
  ctx.restore();
}

/** Dashed outline where a pile is empty. */
export function drawSlot(ctx: CanvasRenderingContext2D, cx: number, cy: number, w: number, label?: string): void {
  const h = w * CARD_RATIO;
  ctx.save();
  roundRect(ctx, cx - w / 2, cy - h / 2, w, h, w * 0.08);
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(243,234,211,.35)';
  ctx.stroke();
  if (label) {
    ctx.fillStyle = 'rgba(243,234,211,.45)';
    ctx.font = `600 ${Math.max(10, w * 0.16)}px ${UI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy, w * 0.9);
  }
  ctx.restore();
}

/** A face-down pile with a little thickness and an optional count. */
export function drawPile(ctx: CanvasRenderingContext2D, count: number, cx: number, cy: number, w: number, o: { back?: BackStyle; showCount?: boolean } = {}): void {
  if (count <= 0) return drawSlot(ctx, cx, cy, w);
  const layers = Math.min(4, Math.ceil(count / 8));
  for (let i = 0; i < layers; i++) drawCard(ctx, null, cx - i * 0.8, cy - i * 1.2, w, { back: o.back, shadow: i === 0 });
  if (o.showCount !== false) pill(ctx, String(count), cx, cy + (w * CARD_RATIO) / 2 + 2, { size: Math.max(10, w * 0.18) });
}

// ---------------------------------------------------------------- chips

const CHIP_DENOMS: [number, string, string][] = [
  [1000, '#f5c542', '#7a5a00'],
  [500, '#8b5cf6', '#f3e8ff'],
  [100, '#1f2937', '#e5e7eb'],
  [25, '#16a34a', '#ecfdf5'],
  [5, '#dc2626', '#fff1f2'],
  [1, '#f8fafc', '#334155'],
];

function chip(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, edge: string): void {
  ctx.beginPath();
  ctx.ellipse(x, y + r * 0.18, r, r * 0.55, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.55, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.setLineDash([r * 0.35, r * 0.35]);
  ctx.lineWidth = r * 0.22;
  ctx.strokeStyle = edge;
  ctx.beginPath();
  ctx.ellipse(x, y, r * 0.86, r * 0.47, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
}

/** A stack of chips for `amount` centred at (cx, cy) with the amount in a pill underneath. r = chip radius. */
export function drawChips(ctx: CanvasRenderingContext2D, amount: number, cx: number, cy: number, r = 11, o: { label?: boolean } = {}): void {
  if (amount <= 0) return;
  ctx.save();
  let left = amount;
  const stacks: [string, string, number][] = [];
  for (const [v, f, e] of CHIP_DENOMS) {
    const n = Math.floor(left / v);
    if (n > 0) {
      stacks.push([f, e, Math.min(n, 5)]);
      left -= n * v;
    }
    if (stacks.length === 3) break;
  }
  const gap = r * 2.1;
  const x0 = cx - ((stacks.length - 1) * gap) / 2;
  stacks.forEach(([f, e, n], i) => {
    for (let k = 0; k < n; k++) chip(ctx, x0 + i * gap, cy - k * r * 0.28, r, f, e);
  });
  ctx.restore();
  if (o.label !== false) pill(ctx, formatChips(amount), cx, cy + r * 0.9, { size: Math.max(10, r), top: true });
}

export function formatChips(n: number): string {
  if (n >= 1e6) return (n / 1e6).toFixed(n % 1e6 === 0 ? 0 : 1) + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(n % 1e3 === 0 ? 0 : 1) + 'k';
  return String(n);
}

// ---------------------------------------------------------------- labels & seats

/** Rounded text label. (cx, cy) is the centre, or the top-centre when `top`. */
export function pill(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  o: { size?: number; bg?: string; fg?: string; top?: boolean; bold?: boolean; border?: string } = {},
): { w: number; h: number } {
  const size = o.size ?? 12;
  ctx.save();
  ctx.font = `${o.bold === false ? 500 : 700} ${size}px ${UI_FONT}`;
  const tw = ctx.measureText(text).width;
  const w = tw + size * 1.1;
  const h = size * 1.6;
  const y = o.top ? cy : cy - h / 2;
  roundRect(ctx, cx - w / 2, y, w, h, h / 2);
  ctx.fillStyle = o.bg ?? 'rgba(5,20,13,.78)';
  ctx.fill();
  if (o.border) {
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = o.border;
    ctx.stroke();
  }
  ctx.fillStyle = o.fg ?? CREAM;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, y + h / 2 + 0.5);
  ctx.restore();
  return { w, h };
}

/** Plain text with a soft dark outline so it reads on felt. */
export function feltText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  o: { size?: number; color?: string; align?: CanvasTextAlign; weight?: number; serif?: boolean; maxWidth?: number } = {},
): void {
  ctx.save();
  ctx.font = `${o.weight ?? 600} ${o.size ?? 14}px ${o.serif ? SERIF : UI_FONT}`;
  ctx.textAlign = o.align ?? 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0,0,0,.45)';
  ctx.strokeText(text, x, y, o.maxWidth);
  ctx.fillStyle = o.color ?? CREAM;
  ctx.fillText(text, x, y, o.maxWidth);
  ctx.restore();
}

export interface SeatPlate {
  name: string;
  color: string;
  /** Second line: chips, card count, score... */
  sub?: string;
  /** It's this seat's turn (gold ring). */
  active?: boolean;
  /** Greyed (folded, out). */
  out?: boolean;
  /** Small badge on the plate's corner, e.g. 'D' for dealer. */
  badge?: string;
  /** 0..1 turn-timer ring. */
  timer?: number;
  bot?: boolean;
}

/** Name plate for a seat, centred at (cx, cy). Returns its size. */
export function drawSeatPlate(ctx: CanvasRenderingContext2D, p: SeatPlate, cx: number, cy: number, scale = 1): { w: number; h: number } {
  const fs = 12.5 * scale;
  ctx.save();
  ctx.font = `700 ${fs}px ${UI_FONT}`;
  const nameW = Math.min(ctx.measureText(p.name).width, 110 * scale);
  ctx.font = `500 ${fs * 0.9}px ${UI_FONT}`;
  const subW = p.sub ? ctx.measureText(p.sub).width : 0;
  const av = 26 * scale;
  const w = Math.max(nameW, subW) + av + 22 * scale;
  const h = (p.sub ? 40 : 30) * scale;
  const x = cx - w / 2;
  const y = cy - h / 2;
  ctx.globalAlpha = p.out ? 0.5 : 1;
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(5,20,13,.85)';
  ctx.fill();
  ctx.lineWidth = p.active ? 2.5 : 1;
  ctx.strokeStyle = p.active ? GOLD : 'rgba(201,164,76,.45)';
  ctx.stroke();
  if (p.timer !== undefined && p.active) {
    ctx.beginPath();
    ctx.arc(x + h / 2, cy, av / 2 + 3 * scale, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, p.timer)));
    ctx.lineWidth = 3 * scale;
    ctx.strokeStyle = p.timer < 0.25 ? '#ef4444' : GOLD;
    ctx.stroke();
  }
  // avatar
  ctx.beginPath();
  ctx.arc(x + h / 2, cy, av / 2, 0, Math.PI * 2);
  ctx.fillStyle = p.color;
  ctx.fill();
  ctx.fillStyle = '#10251a';
  ctx.font = `800 ${av * 0.5}px ${UI_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(p.bot ? '⚙' : (p.name.trim()[0] ?? '?').toUpperCase(), x + h / 2, cy + 0.5);
  // text
  ctx.textAlign = 'left';
  const tx = x + h / 2 + av / 2 + 7 * scale;
  ctx.fillStyle = CREAM;
  ctx.font = `700 ${fs}px ${UI_FONT}`;
  ctx.fillText(p.name, tx, p.sub ? cy - fs * 0.55 : cy, 110 * scale);
  if (p.sub) {
    ctx.fillStyle = GOLD;
    ctx.font = `500 ${fs * 0.9}px ${UI_FONT}`;
    ctx.fillText(p.sub, tx, cy + fs * 0.65);
  }
  if (p.badge) {
    const bx = x + w - 4 * scale;
    const by = y + 3 * scale;
    ctx.beginPath();
    ctx.arc(bx, by, 9 * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#fdfcf7';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#111';
    ctx.stroke();
    ctx.fillStyle = '#111';
    ctx.font = `800 ${10 * scale}px ${UI_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(p.badge, bx, by + 0.5);
  }
  ctx.restore();
  return { w, h };
}

// ---------------------------------------------------------------- table

/** Static layer: felt with a vignette and a gold table line. */
export function drawFelt(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const g = ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.1, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, '#11774d');
  g.addColorStop(0.6, FELT);
  g.addColorStop(1, FELT_DARK);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(w / 2, h / 2, w * 0.44, h * 0.4, 0, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(232,182,76,.22)';
  ctx.stroke();
  ctx.restore();
}
