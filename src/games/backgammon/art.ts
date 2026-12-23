/** Inlaid table artwork: walnut, shell and teal, star tiles, two kinds of checker, the cube. */
import { roundRect } from '../../board';
import type { Seat } from '../types';
import { BAR, OFF } from './types';

export const DARK = '#1d1311';
export const WALNUT = '#6a3624';
export const SHELL = '#efe6d2';
export const TEAL = '#1f6e74';
export const COPPER = '#e0a052';
export const CORAL = '#ff8a6b';

/** Shell checkers carry a ring, walnut ones a copper star. */
export const SIDES = [
  { name: 'Shell', fill: '#f7efdd', edge: '#6a4630', main: '#efe0bd' },
  { name: 'Walnut', fill: '#33201a', edge: '#e0a052', main: '#e0a052' },
] as const;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Table {
  /** Trays lie above and below the board when it is upright, beside it when it is wide. */
  wide: boolean;
  frame: Rect;
  inner: Rect;
  unit: number;
  ptH: number;
  r: number;
  bar: Rect;
  trays: [Rect, Rect]; // [near, far]
  die: number;
}

export function layTable(w: number, h: number): Table {
  const wide = w > h * 1.15;
  const side = 7;
  const strip = 16;
  const trayH = 30;
  let frame: Rect;
  let trays: [Rect, Rect];
  if (wide) {
    const fw = Math.min(w, h * 1.62);
    const tw = Math.max(40, fw * 0.085);
    const x = (w - fw) / 2;
    frame = { x, y: 0, w: fw - tw - 5, h };
    trays = [
      { x: x + fw - tw, y: h / 2 + 3, w: tw, h: h / 2 - 3 },
      { x: x + fw - tw, y: 0, w: tw, h: h / 2 - 3 },
    ];
  } else {
    const fh = Math.min(h - (trayH + 5) * 2, w * 1.22);
    const y = (h - fh) / 2;
    frame = { x: 0, y, w, h: fh };
    trays = [
      { x: 0, y: y + fh + 5, w, h: trayH },
      { x: 0, y: y - 5 - trayH, w, h: trayH },
    ];
  }
  const inner = { x: frame.x + side, y: frame.y + strip, w: frame.w - side * 2, h: frame.h - strip * 2 };
  const unit = inner.w / 13;
  const ptH = inner.h * 0.43;
  const r = Math.min(unit * 0.47, ptH / 10.2);
  return { wide, frame, inner, unit, ptH, r, bar: { x: inner.x + unit * 6, y: inner.y, w: unit, h: inner.h }, trays, die: Math.max(22, Math.min(46, inner.h * 0.095, unit * 1.25)) };
}

/** The number a player reads at a point: their own home is 1 to 6, at the bottom right. */
export const seen = (point: number, near: Seat): number => (near === 0 ? point : 25 - point);

/** Middle x of a point's column and whether it hangs from the top. */
export function column(t: Table, point: number, near: Seat): { x: number; top: boolean } {
  const n = seen(point, near);
  const top = n >= 13;
  const c = top ? n - 13 : 12 - n;
  return { x: t.inner.x + (c + (c >= 6 ? 1.5 : 0.5)) * t.unit, top };
}

/** Where the checker with this index lies on its stack. From the sixth on they lie on the fifth. */
export function slot(t: Table, place: number, seat: Seat, index: number, near: Seat): { x: number; y: number } {
  const mine = seat === near;
  if (place === OFF) {
    const q = t.trays[mine ? 0 : 1];
    if (t.wide) return { x: q.x + q.w / 2, y: mine ? q.y + q.h - 8 - index * ((q.h - 30) / 15) : q.y + 8 + index * ((q.h - 30) / 15) };
    return { x: q.x + 12 + index * ((q.w - 60) / 15), y: q.y + q.h / 2 };
  }
  if (place === BAR) {
    const step = Math.min(t.r * 1.9, (t.inner.h * 0.3) / 4);
    return { x: t.bar.x + t.bar.w / 2, y: t.inner.y + t.inner.h / 2 + (mine ? 1 : -1) * (t.unit * 0.55 + t.r + Math.min(4, index) * step) };
  }
  const c = column(t, place, near);
  const d = t.r * 1.04 + Math.min(4, index) * t.r * 2.02;
  return { x: c.x, y: c.top ? t.inner.y + d : t.inner.y + t.inner.h - d };
}

export function star(g: CanvasRenderingContext2D, x: number, y: number, r: number, points = 8, inner = 0.45): void {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI) / points - Math.PI / 2;
    const q = i % 2 ? r * inner : r;
    g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q);
  }
  g.closePath();
}

export function triangle(g: CanvasRenderingContext2D, t: Table, point: number, near: Seat): void {
  const c = column(t, point, near);
  const base = c.top ? t.inner.y : t.inner.y + t.inner.h;
  g.beginPath();
  g.moveTo(c.x - t.unit / 2 + 0.5, base);
  g.lineTo(c.x + t.unit / 2 - 0.5, base);
  g.lineTo(c.x, base + (c.top ? 1 : -1) * t.ptH * 0.98);
  g.closePath();
}

export function paintTable(g: CanvasRenderingContext2D, w: number, h: number, near: Seat): void {
  const t = layTable(w, h);
  const { frame: f, inner: q } = t;
  g.fillStyle = DARK;
  roundRect(g, f.x, f.y, f.w, f.h, 7);
  g.fill();
  g.strokeStyle = COPPER;
  g.lineWidth = 1.2;
  roundRect(g, f.x + 2.5, f.y + 2.5, f.w - 5, f.h - 5, 5);
  g.globalAlpha = 0.6;
  g.stroke();
  g.globalAlpha = 1;

  // The two halves of the bed, with a little grain
  for (const x of [q.x, q.x + t.unit * 7]) {
    g.save();
    g.beginPath();
    g.rect(x, q.y, t.unit * 6, q.h);
    g.clip();
    g.fillStyle = WALNUT;
    g.fillRect(x, q.y, t.unit * 6, q.h);
    g.strokeStyle = 'rgba(40, 16, 8, .16)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 26; i++) {
      const y = q.y + (q.h * (i + 0.5)) / 26;
      g.beginPath();
      g.moveTo(x, y);
      g.bezierCurveTo(x + t.unit * 2, y + Math.sin(i * 1.7) * 5, x + t.unit * 4, y - Math.cos(i * 2.3) * 5, x + t.unit * 6, y + Math.sin(i) * 3);
      g.stroke();
    }
    g.restore();
  }

  for (let p = 1; p <= 24; p++) {
    triangle(g, t, p, near);
    g.fillStyle = seen(p, near) % 2 ? TEAL : '#d9c7a4';
    g.fill();
    g.strokeStyle = 'rgba(29, 19, 17, .8)';
    g.lineWidth = 1;
    g.stroke();
    // A small star near each tip
    const c = column(t, p, near);
    star(g, c.x, (c.top ? q.y : q.y + q.h) + (c.top ? 1 : -1) * t.ptH * 0.7, t.unit * 0.13, 4, 0.4);
    g.fillStyle = seen(p, near) % 2 ? '#d9c7a4' : TEAL;
    g.fill();
  }

  // Numbers on the frame, clear of everything
  g.font = `700 ${Math.round(Math.max(11, Math.min(14, t.unit * 0.42)))}px Karla, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = SHELL;
  for (let p = 1; p <= 24; p++) {
    const c = column(t, p, near);
    g.fillText(String(seen(p, near)), c.x, c.top ? f.y + 9.5 : f.y + f.h - 8);
  }

  // Trays
  for (const r of t.trays) {
    roundRect(g, r.x, r.y, r.w, r.h, 6);
    g.fillStyle = 'rgba(29, 19, 17, .88)';
    g.fill();
    g.strokeStyle = COPPER;
    g.globalAlpha = 0.5;
    g.lineWidth = 1;
    g.stroke();
    g.globalAlpha = 1;
  }
}

export function drawChecker(g: CanvasRenderingContext2D, x: number, y: number, r: number, seat: Seat): void {
  const s = SIDES[seat]!;
  g.beginPath();
  g.arc(x, y + r * 0.1, r, 0, Math.PI * 2);
  g.fillStyle = 'rgba(12, 6, 4, .5)';
  g.fill();
  g.beginPath();
  g.arc(x, y, r * 0.96, 0, Math.PI * 2);
  g.fillStyle = s.fill;
  g.fill();
  g.lineWidth = Math.max(1.3, r * 0.12);
  g.strokeStyle = s.edge;
  g.stroke();
  if (seat === 0) {
    g.beginPath();
    g.arc(x, y, r * 0.56, 0, Math.PI * 2);
    g.lineWidth = Math.max(1, r * 0.1);
    g.stroke();
  } else {
    star(g, x, y, r * 0.55, 8, 0.5);
    g.fillStyle = COPPER;
    g.fill();
  }
}

/** A checker standing on its edge in a tray. */
export function drawEdge(g: CanvasRenderingContext2D, x: number, y: number, len: number, seat: Seat, lying: boolean): void {
  const s = SIDES[seat]!;
  const w = lying ? len : 9;
  const h = lying ? 8 : len;
  roundRect(g, x - w / 2, y - h / 2, w, h, 2.5);
  g.fillStyle = s.fill;
  g.fill();
  g.lineWidth = 1.2;
  g.strokeStyle = s.edge;
  g.stroke();
}

export function drawCube(g: CanvasRenderingContext2D, x: number, y: number, size: number, value: number, lit: boolean): void {
  roundRect(g, x - size / 2, y - size / 2, size, size, size * 0.18);
  g.fillStyle = COPPER;
  g.fill();
  g.lineWidth = lit ? 2.5 : 1.2;
  g.strokeStyle = lit ? '#fff6e0' : DARK;
  g.stroke();
  g.fillStyle = DARK;
  g.font = `700 ${Math.round(size * 0.62)}px Karla, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(value), x, y + size * 0.04);
}

export function checkerIcon(seat: Seat, r: number): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const c = document.createElement('canvas');
  c.className = 'it-checker';
  c.setAttribute('aria-hidden', 'true');
  c.width = c.height = (r * 2 + 4) * dpr;
  const g = c.getContext('2d');
  if (g) {
    g.scale(dpr, dpr);
    drawChecker(g, r + 2, r + 1, r, seat);
  }
  return c;
}
