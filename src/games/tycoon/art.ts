/** Travel-poster artwork: the bay, islands, ferry line, tickets, boats and buildings. All drawn in code. */
import { roundRect } from '../../board';
import type { Seat } from '../types';
import { BOARD, CUSTOMS, ISLANDS, ROUTE, STOPS } from './board';
import { money, rentAt, type TycoonView } from './engine';

export const SEA = '#0e5a73';
export const INK = '#0a2a35';
export const PAPER = '#f7f0df';
export const SUN = '#f4a259';

/** Every player has a colour and a sign, so nobody has to tell colours apart. */
export const FLAGS = [
  { color: '#d8434e', ink: '#ffffff', sign: 'disc' },
  { color: '#f2c230', ink: '#0a2a35', sign: 'star' },
  { color: '#6f4aa8', ink: '#ffffff', sign: 'bar' },
  { color: '#1f7d4f', ink: '#ffffff', sign: 'triangle' },
  { color: '#17324f', ink: '#ffffff', sign: 'ring' },
  { color: '#f08fb4', ink: '#0a2a35', sign: 'cross' },
] as const;

type G = CanvasRenderingContext2D;

export function sign(g: G, seat: Seat, x: number, y: number, r: number): void {
  const f = FLAGS[seat]!;
  g.fillStyle = g.strokeStyle = f.ink;
  g.beginPath();
  if (f.sign === 'disc') g.arc(x, y, r * 0.62, 0, 7);
  else if (f.sign === 'star') {
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const q = i % 2 ? r * 0.42 : r;
      g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
    }
  } else if (f.sign === 'bar') g.rect(x - r * 0.8, y - r * 0.3, r * 1.6, r * 0.6);
  else if (f.sign === 'triangle') {
    g.moveTo(x, y - r * 0.8);
    g.lineTo(x + r * 0.85, y + r * 0.6);
    g.lineTo(x - r * 0.85, y + r * 0.6);
  } else if (f.sign === 'ring') {
    g.lineWidth = r * 0.36;
    g.arc(x, y, r * 0.55, 0, 7);
    g.stroke();
    return;
  } else {
    g.rect(x - r * 0.75, y - r * 0.24, r * 1.5, r * 0.48);
    g.rect(x - r * 0.24, y - r * 0.75, r * 0.48, r * 1.5);
  }
  g.fill();
}

export function badge(g: G, seat: Seat, x: number, y: number, r: number): void {
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fillStyle = FLAGS[seat]!.color;
  g.fill();
  g.lineWidth = Math.max(1.2, r * 0.16);
  g.strokeStyle = PAPER;
  g.stroke();
  sign(g, seat, x, y, r * 0.66);
}

export interface Chart {
  wide: boolean;
  x: number;
  y: number;
  cw: number;
  ch: number;
  /** Height of a ticket, and from the top of a cell down to its mooring. */
  ph: number;
  my: number;
  name: number;
}

export function chart(w: number, h: number): Chart {
  const wide = w > h * 1.02;
  const [cols, rows] = wide ? [6, 5] : [5, 6];
  let cw = w / cols;
  let ch = h / rows;
  cw = Math.min(cw, ch * 1.5);
  ch = Math.min(ch, cw * 1.12);
  const name = Math.max(10, Math.min(17, cw * 0.152, ch * 0.172));
  const ph = Math.round(name * 3.35);
  return { wide, cw, ch, ph, my: (ch - ph - 2) * 0.56, name, x: (w - cw * cols) / 2, y: (h - ch * rows) / 2 };
}

function cell(q: Chart, stop: number): { x: number; y: number } {
  const [c, r] = ROUTE[stop]!;
  return q.wide ? { x: q.x + (5 - r) * q.cw, y: q.y + (4 - c) * q.ch } : { x: q.x + c * q.cw, y: q.y + r * q.ch };
}
/** Where boats lie at a stop. */
export function mooring(q: Chart, stop: number): { x: number; y: number } {
  const p = cell(q, stop);
  return { x: p.x + q.cw / 2, y: p.y + q.my };
}
export function stopAt(q: Chart, x: number, y: number): number | null {
  for (let i = 0; i < STOPS; i++) {
    const p = cell(q, i);
    if (x >= p.x && x < p.x + q.cw && y >= p.y && y < p.y + q.ch) return i;
  }
  return null;
}

/** Several boats at one stop lie side by side; those held at Customs lie lower. */
export function berth(q: Chart, stop: number, index: number, of: number): { x: number; y: number } {
  const m = mooring(q, stop);
  const gap = Math.min(boatSize(q) * 0.8, (q.cw - boatSize(q)) / Math.max(1, of - 1));
  return { x: m.x + (index - (of - 1) / 2) * gap, y: m.y };
}
export const boatSize = (q: Chart): number => Math.min(q.ch * 0.36, q.cw * 0.34, 44);

export function boat(g: G, seat: Seat, x: number, y: number, s: number, left = false): void {
  g.save();
  g.translate(x, y);
  g.fillStyle = 'rgba(6, 30, 40, .35)';
  g.beginPath();
  g.ellipse(0, s * 0.42, s * 0.56, s * 0.12, 0, 0, 7);
  g.fill();
  if (left) g.scale(-1, 1);
  g.beginPath();
  g.moveTo(-s * 0.52, s * 0.14);
  g.lineTo(s * 0.56, s * 0.14);
  g.lineTo(s * 0.36, s * 0.42);
  g.lineTo(-s * 0.36, s * 0.42);
  g.closePath();
  g.fillStyle = INK;
  g.fill();
  g.lineWidth = Math.max(1, s * 0.05);
  g.strokeStyle = PAPER;
  g.stroke();
  // One big sail with the owner's sign
  g.beginPath();
  g.moveTo(-s * 0.4, s * 0.06);
  g.quadraticCurveTo(-s * 0.44, -s * 0.44, -s * 0.12, -s * 0.66);
  g.quadraticCurveTo(s * 0.46, -s * 0.5, s * 0.46, s * 0.06);
  g.closePath();
  g.fillStyle = FLAGS[seat]!.color;
  g.fill();
  g.stroke();
  if (left) g.scale(-1, 1);
  sign(g, seat, left ? -s * 0.03 : s * 0.03, -s * 0.22, s * 0.23);
  g.restore();
}

function hut(g: G, x: number, y: number, s: number, roof: string): void {
  g.lineWidth = Math.max(0.9, s * 0.09);
  g.strokeStyle = INK;
  g.fillStyle = '#fffaf0';
  g.beginPath();
  g.rect(x - s * 0.4, y - s * 0.6, s * 0.8, s * 0.6);
  g.fill();
  g.stroke();
  g.fillStyle = roof;
  g.beginPath();
  g.moveTo(x - s * 0.55, y - s * 0.55);
  g.lineTo(x, y - s * 1.08);
  g.lineTo(x + s * 0.55, y - s * 0.55);
  g.closePath();
  g.fill();
  g.stroke();
}

/** One to three huts, or a grand hotel with a flag. `s` is the height there is. */
export function buildings(g: G, x: number, y: number, level: number, s: number, color: string): void {
  if (level < 4) {
    const u = s * 0.62;
    for (let i = 0; i < level; i++) hut(g, x + (i - (level - 1) / 2) * u * 0.98, y, u, color);
    return;
  }
  g.lineWidth = Math.max(1, s * 0.05);
  g.strokeStyle = INK;
  g.fillStyle = '#fffaf0';
  g.beginPath();
  g.rect(x - s * 0.5, y - s * 0.52, s, s * 0.52);
  g.rect(x - s * 0.24, y - s * 0.82, s * 0.48, s * 0.82);
  g.fill();
  g.stroke();
  g.fillStyle = color;
  g.fillRect(x - s * 0.3, y - s * 0.9, s * 0.6, s * 0.12);
  g.beginPath();
  g.moveTo(x, y - s * 0.9);
  g.lineTo(x, y - s * 1.2);
  g.lineTo(x + s * 0.26, y - s * 1.08);
  g.lineTo(x, y - s * 0.98);
  g.fill();
  g.stroke();
  g.fillStyle = INK;
  for (const i of [-0.38, -0.08, 0.22]) g.fillRect(x + i * s, y - s * 0.36, s * 0.15, s * 0.16);
}

function symbol(g: G, stop: number, x: number, y: number, s: number): void {
  const kind = BOARD[stop]!.kind;
  g.lineWidth = Math.max(1.1, s * 0.07);
  g.strokeStyle = INK;
  g.lineJoin = 'round';
  const box = (a: number, b: number, w: number, h: number, c: string) => {
    g.fillStyle = c;
    g.beginPath();
    g.rect(x + a * s, y + b * s, w * s, h * s);
    g.fill();
    g.stroke();
  };
  const poly = (pts: number[], c: string) => {
    g.beginPath();
    for (let i = 0; i < pts.length; i += 2) g.lineTo(x + pts[i]! * s, y + pts[i + 1]! * s);
    g.closePath();
    g.fillStyle = c;
    g.fill();
    g.stroke();
  };
  if (kind === 'light') {
    poly([-0.24, 0.5, 0.24, 0.5, 0.15, -0.22, -0.15, -0.22], '#fffaf0');
    poly([-0.2, 0.18, 0.2, 0.18, 0.17, -0.04, -0.17, -0.04], '#d8434e');
    box(-0.12, -0.42, 0.24, 0.2, '#ffd76a');
    poly([-0.2, -0.42, 0, -0.62, 0.2, -0.42], '#d8434e');
  } else if (kind === 'yard') {
    poly([-0.45, 0.45, -0.45, -0.1, -0.15, -0.32, -0.15, -0.1, 0.15, -0.32, 0.15, -0.1, 0.45, -0.32, 0.45, 0.45], '#b8d4d6');
    box(-0.12, 0.12, 0.24, 0.33, INK);
  } else if (kind === 'card') {
    box(-0.5, -0.32, 1, 0.68, '#fffaf0');
    poly([0.2, -0.22, 0.4, -0.22, 0.4, 0.04, 0.2, 0.04], SUN);
    g.beginPath();
    g.moveTo(x - 0.38 * s, y - 0.1 * s);
    g.lineTo(x + 0.06 * s, y - 0.1 * s);
    g.moveTo(x - 0.38 * s, y + 0.14 * s);
    g.lineTo(x + 0.3 * s, y + 0.14 * s);
    g.stroke();
  } else if (kind === 'dues') {
    g.fillStyle = '#ffd76a';
    g.beginPath();
    g.arc(x, y, s * 0.42, 0, 7);
    g.fill();
    g.stroke();
    g.fillStyle = INK;
    g.font = `700 ${s * 0.6}px "Work Sans", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('$', x, y + s * 0.03);
  } else if (kind === 'customs') {
    box(-0.5, -0.1, 0.16, 0.6, '#fffaf0');
    poly([-0.5, -0.1, 0.5, -0.34, 0.5, -0.16, -0.46, 0.08], '#d8434e');
  } else if (kind === 'sandbar') {
    g.beginPath();
    g.moveTo(x, y - 0.4 * s);
    g.lineTo(x + 0.08 * s, y + 0.45 * s);
    g.stroke();
    poly([-0.5, -0.02, -0.3, -0.36, 0, -0.5, 0.3, -0.36, 0.5, -0.1], '#ffd76a');
  } else if (kind === 'patrol') {
    poly([-0.36, -0.42, 0.36, -0.42, 0.36, 0.06, 0, 0.5, -0.36, 0.06], '#8fcbe4');
    g.beginPath();
    g.moveTo(x, y - 0.24 * s);
    g.lineTo(x, y + 0.2 * s);
    g.moveTo(x - 0.18 * s, y - 0.02 * s);
    g.lineTo(x + 0.18 * s, y - 0.02 * s);
    g.stroke();
  } else if (kind === 'home') {
    box(-0.4, -0.5, 0.1, 1, '#fffaf0');
    poly([-0.3, -0.5, 0.45, -0.28, -0.3, -0.04], SUN);
  }
}

/** The line through all moorings with round bends. */
function line(g: G, q: Chart, stops: readonly number[], closed: boolean): void {
  const p = stops.map((i) => mooring(q, i));
  const n = p.length;
  const r = Math.min(q.cw, q.ch) * 0.3;
  g.beginPath();
  if (closed) g.moveTo((p[0]!.x + p[n - 1]!.x) / 2, (p[0]!.y + p[n - 1]!.y) / 2);
  else g.moveTo(p[0]!.x, p[0]!.y);
  for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) g.arcTo(p[i]!.x, p[i]!.y, p[(i + 1) % n]!.x, p[(i + 1) % n]!.y, r);
  if (closed) g.closePath();
  else g.lineTo(p[n - 1]!.x, p[n - 1]!.y);
}
/** Where the ticket of a stop lies. */
function ticket(q: Chart, stop: number): [x: number, y: number, w: number, h: number] {
  const p = cell(q, stop);
  const w = Math.min(q.cw - 5, q.name * 8.6);
  return [p.x + (q.cw - w) / 2, p.y + q.ch - q.ph - 2, w, q.ph];
}

/** The way a boat came. It runs under the tickets, so names stay readable. */
export function trail(g: G, q: Chart, stops: readonly number[], seat: Seat): void {
  g.save();
  g.beginPath();
  g.rect(0, 0, q.x * 2 + q.cw * 6, q.y * 2 + q.ch * 6);
  for (let i = 0; i < STOPS; i++) g.rect(...ticket(q, i));
  g.clip('evenodd');
  g.lineCap = g.lineJoin = 'round';
  line(g, q, stops, false);
  g.strokeStyle = PAPER;
  g.lineWidth = 8;
  g.stroke();
  g.strokeStyle = FLAGS[seat]!.color;
  g.lineWidth = 4.5;
  g.stroke();
  g.restore();
}

function islands(g: G, q: Chart, night: boolean): void {
  g.lineCap = g.lineJoin = 'round';
  const wd = Math.min(q.cw, q.ch) * 0.9;
  for (const isle of ISLANDS) {
    const shape = () => {
      g.beginPath();
      for (const i of isle.stops) {
        const p = cell(q, i);
        g.lineTo(p.x + q.cw / 2, p.y + q.ch / 2);
      }
      g.stroke();
    };
    if (!night) {
      g.strokeStyle = 'rgba(247, 240, 223, .22)';
      g.lineWidth = wd + 14;
      shape();
      g.strokeStyle = PAPER;
      g.lineWidth = wd + 5;
      shape();
    }
    g.strokeStyle = night ? '#1c4654' : isle.color;
    g.lineWidth = wd;
    shape();
  }
}

const words = (name: string): string[] => name.split(' ');
export const shortRent = (v: TycoonView, i: number): string => (BOARD[i]!.kind === 'yard' ? `${rentAt(v, i, 1)}× dice` : `rent ${money(rentAt(v, i, 7))}`);

export function paintBay(g: G, w: number, h: number, v: TycoonView | null): void {
  // Not laid out yet
  if (Math.min(w, h) < 120) return;
  const q = chart(w, h);
  g.fillStyle = SEA;
  roundRect(g, 0, 0, w, h, 10);
  g.fill();
  g.save();
  g.clip();
  g.strokeStyle = 'rgba(120, 190, 205, .38)';
  g.lineWidth = 1.6;
  for (let i = 0; i < 70; i++) {
    const x = ((i * 97.3) % (w + 20)) - 10;
    const y = (i * 61.7) % h;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + 5, y - 5, x + 10, y);
    g.quadraticCurveTo(x + 15, y + 5, x + 20, y);
    g.stroke();
  }
  islands(g, q, false);
  g.restore();

  const all = ROUTE.map((_, i) => i);
  g.lineJoin = 'round';
  g.lineCap = 'butt';
  line(g, q, all, true);
  g.strokeStyle = PAPER;
  g.lineWidth = Math.max(5, q.cw * 0.075);
  g.stroke();
  g.strokeStyle = '#0a3947';
  g.lineWidth = 1.6;
  g.setLineDash([4, 5]);
  g.stroke();
  g.setLineDash([]);

  for (let i = 0; i < STOPS; i++) {
    const def = BOARD[i]!;
    const p = cell(q, i);
    const m = mooring(q, i);
    const cx = m.x;
    g.beginPath();
    g.arc(m.x, m.y, Math.max(4.5, q.cw * 0.07), 0, 7);
    g.fillStyle = PAPER;
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#0a3947';
    g.stroke();
    const room = q.ch - q.ph - 4;
    if (def.kind !== 'stop') symbol(g, i, p.x + q.cw * 0.17, m.y, Math.min(room * 0.8, q.cw * 0.28));

    // The ticket: name, then price or rent
    const owner = v?.owner[i] ?? null;
    const [px, py, pw] = ticket(q, i);
    const pawned = !!v?.pawned[i];
    roundRect(g, px, py, pw, q.ph, 4);
    g.fillStyle = pawned ? '#c9c4b8' : PAPER;
    g.fill();
    g.lineWidth = owner === null ? 1 : 2.6;
    g.strokeStyle = owner === null ? 'rgba(10, 42, 53, .55)' : FLAGS[owner]!.color;
    g.stroke();
    if (def.island !== undefined) {
      g.fillStyle = ISLANDS[def.island]!.color;
      g.fillRect(px + 3, py + q.ph - 3.5, pw - 6, 2.5);
    }
    g.fillStyle = INK;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const lines = words(def.name);
    let sub = '';
    if (def.price) sub = owner === null ? money(def.price) : pawned ? 'pawned' : shortRent(v!, i);
    else if (def.kind === 'dues') sub = 'pay $120';
    else if (def.kind === 'home') sub = '+$150';
    else if (def.kind === 'sandbar') sub = v?.settings.sandbarPot ? `pot ${money(v.pot)}` : 'rest';
    else if (def.kind === 'patrol') sub = 'to Customs';
    else if (def.kind === 'customs') sub = 'just visiting';
    const rows = lines.length + (sub ? 1 : 0);
    const lh = q.name * 1.02;
    let y = py + q.ph / 2 - ((rows - 1) * lh) / 2 - 0.5;
    g.font = `700 ${q.name}px "Josefin Sans", sans-serif`;
    for (const t of lines) {
      g.fillText(t, cx, y + q.name * 0.08, pw - 5);
      y += lh;
    }
    if (sub) {
      g.font = `600 ${Math.max(10, q.name * 0.92)}px "Work Sans", sans-serif`;
      g.fillText(sub, cx, y, pw - 5);
    }
    if (owner !== null) {
      const r = Math.max(6.5, q.name * 0.62);
      badge(g, owner, Math.max(r + 1, px + 2), py + 1, r);
    }
    const lv = v?.level[i] ?? 0;
    if (lv) buildings(g, p.x + q.cw * 0.76, m.y + room * 0.36, lv, Math.min(room * 0.72, q.cw * (lv < 4 ? 0.25 : 0.32)), owner === null ? SUN : FLAGS[owner]!.color);
  }
}

/** The results picture: the bay at night, every stop lit in its owner's colour. */
export function paintNight(g: G, w: number, h: number, v: TycoonView): void {
  const q = { ...chart(w, h), my: 0 };
  q.cw = w / (q.wide ? 6 : 5);
  q.ch = h / (q.wide ? 5 : 6);
  q.x = q.y = 0;
  q.my = q.ch / 2;
  g.fillStyle = '#082733';
  g.fillRect(0, 0, w, h);
  islands(g, q, true);
  line(g, q, ROUTE.map((_, i) => i), true);
  g.strokeStyle = 'rgba(247, 240, 223, .35)';
  g.lineWidth = 1.5;
  g.setLineDash([3, 4]);
  g.stroke();
  g.setLineDash([]);
  for (let i = 0; i < STOPS; i++) {
    const o = v.owner[i];
    const m = mooring(q, i);
    if (o === null || o === undefined) {
      if (i === CUSTOMS || !BOARD[i]!.price) continue;
      g.beginPath();
      g.arc(m.x, m.y, 2.2, 0, 7);
      g.fillStyle = 'rgba(247, 240, 223, .5)';
      g.fill();
      continue;
    }
    const r = Math.min(q.cw, q.ch) * (0.2 + v.level[i]! * 0.03);
    const glow = g.createRadialGradient(m.x, m.y, r * 0.5, m.x, m.y, r * 2.4);
    glow.addColorStop(0, 'rgba(255, 226, 150, .75)');
    glow.addColorStop(1, 'rgba(255, 226, 150, 0)');
    g.fillStyle = glow;
    g.beginPath();
    g.arc(m.x, m.y, r * 2.4, 0, 7);
    g.fill();
    badge(g, o, m.x, m.y, r);
  }
}

export function badgeEl(seat: Seat, r = 11): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const c = document.createElement('canvas');
  c.className = 'ty-badge';
  c.setAttribute('aria-hidden', 'true');
  c.width = c.height = (r * 2 + 3) * dpr;
  c.style.width = c.style.height = `${r * 2 + 3}px`;
  const g = c.getContext('2d');
  if (g) {
    g.scale(dpr, dpr);
    badge(g, seat, r + 1.5, r + 1.5, r);
  }
  return c;
}
