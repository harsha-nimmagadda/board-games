/** Star atlas artwork: the engraved chart, six planets with their own markings, and gold constellation lines. */
import type { Seat } from '../types';
import { HOLES, NEIGHBORS, NUM_HOLES, NUM_POINTS, pointHoles, rotateForViewer } from './board';

export const NIGHT = '#101b3b';
export const DEEP = '#0a1129';
export const BRASS = '#d9b45b';
export const IVORY = '#f3eedd';

/** Every planet has a colour and a marking, so nobody has to go by colour alone. */
export const PLANETS = [
  { name: 'Rose', main: '#ee7d97', light: '#ffc3cf', dark: '#8e2745', mark: 'bands' },
  { name: 'Sea', main: '#5cd0ba', light: '#c4f5ea', dark: '#12604f', mark: 'moon' },
  { name: 'Amber', main: '#f5ab4c', light: '#ffe0ab', dark: '#8a4a08', mark: 'star' },
  { name: 'Violet', main: '#b49bf5', light: '#e6dcff', dark: '#4d3398', mark: 'spot' },
  { name: 'Ivory', main: '#eee7d2', light: '#ffffff', dark: '#6d6143', mark: 'cross' },
  { name: 'Sky', main: '#66b2f5', light: '#cbe6ff', dark: '#124f8a', mark: 'ring' },
] as const;

export const planet = (seat: Seat) => PLANETS[((seat % 6) + 6) % 6]!;

export interface Chart {
  cx: number;
  cy: number;
  /** Pixels between two neighbouring holes. */
  unit: number;
  /** The star point shown at the bottom. */
  turn: number;
}

/** The star is 12 holes wide and 13.86 high, plus a margin for the marbles at its edge. */
export function fitChart(w: number, h: number, turn: number, edge = 0): Chart {
  return { cx: w / 2, cy: h / 2, unit: Math.min((w - edge * 2) / 13.5, (h - edge * 2) / 15.3), turn };
}

export function holeAt(c: Chart, id: number): { x: number; y: number } {
  const q = HOLES[id]!;
  const r = rotateForViewer(q.x, q.y, c.turn);
  return { x: c.cx + r.x * c.unit, y: c.cy + r.y * c.unit };
}

/** Corners of the triangle round a star point: its tip, then the two ends of its widest row. */
function triangle(c: Chart, point: number, pieces: 6 | 10, grow = 0.78): { x: number; y: number }[] {
  const ids = pointHoles(point, pieces);
  const base = ids.filter((i) => HOLES[i]!.rowInPoint === (pieces === 6 ? 2 : 3));
  const pts = [ids[0]!, base[0]!, base[base.length - 1]!].map((i) => holeAt(c, i));
  const mx = (pts[0]!.x + pts[1]!.x + pts[2]!.x) / 3;
  const my = (pts[0]!.y + pts[1]!.y + pts[2]!.y) / 3;
  return pts.map((p) => {
    const d = Math.hypot(p.x - mx, p.y - my) || 1;
    return { x: p.x + ((p.x - mx) / d) * c.unit * grow, y: p.y + ((p.y - my) / d) * c.unit * grow };
  });
}

function poly(g: CanvasRenderingContext2D, pts: readonly { x: number; y: number }[]): void {
  g.beginPath();
  pts.forEach((p) => g.lineTo(p.x, p.y));
  g.closePath();
}

/** Lights a point in a player's colour: this is where their marbles go. */
export function lightPoint(g: CanvasRenderingContext2D, c: Chart, point: number, pieces: 6 | 10, seat: Seat): void {
  const p = planet(seat);
  poly(g, triangle(c, point, pieces));
  g.globalAlpha = 0.24;
  g.fillStyle = p.main;
  g.fill();
  g.globalAlpha = 1;
  g.lineJoin = 'round';
  g.lineWidth = Math.max(1.6, c.unit * 0.09);
  g.strokeStyle = p.main;
  g.stroke();
}

/** The chart itself; `sky` also fills the whole area with stars and rings. */
export function paintChart(g: CanvasRenderingContext2D, w: number, h: number, c: Chart, pieces: 6 | 10, sky = true): void {
  const u = c.unit;
  if (sky) {
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 90; i++) {
      g.globalAlpha = 0.25 + rnd() * 0.5;
      g.fillStyle = IVORY;
      g.beginPath();
      g.arc(rnd() * w, rnd() * h, rnd() < 0.15 ? 1.4 : 0.8, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = BRASS;
    g.globalAlpha = 0.5;
    g.lineWidth = 1;
    for (const r of [7.45, 7.75]) {
      g.beginPath();
      g.arc(c.cx, c.cy, r * u, 0, Math.PI * 2);
      g.stroke();
    }
    g.beginPath();
    for (let i = 0; i < 120; i++) {
      const a = (i * Math.PI) / 60;
      const r = i % 10 ? 7.6 : 7.45;
      g.moveTo(c.cx + Math.cos(a) * r * u, c.cy + Math.sin(a) * r * u);
      g.lineTo(c.cx + Math.cos(a) * 7.75 * u, c.cy + Math.sin(a) * 7.75 * u);
    }
    g.stroke();
    g.globalAlpha = 1;
  }

  // The enamel star: two big triangles
  const star: { x: number; y: number }[] = [];
  for (let i = 0; i < 12; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 6;
    const r = (i % 2 ? 4.72 : 8.02) * u;
    star.push({ x: c.cx + Math.cos(a) * r, y: c.cy + Math.sin(a) * r });
  }
  // Tips are cut flat so the star fits its width
  g.save();
  g.beginPath();
  g.arc(c.cx, c.cy, 7.5 * u, 0, Math.PI * 2);
  g.clip();
  poly(g, star);
  g.fillStyle = '#1a2a58';
  g.fill();
  g.restore();
  g.lineJoin = 'round';

  // Points: thin brass triangles
  g.strokeStyle = BRASS;
  g.lineWidth = Math.max(1, u * 0.05);
  g.globalAlpha = 0.75;
  for (let p = 0; p < NUM_POINTS; p++) {
    poly(g, triangle(c, p, pieces));
    g.stroke();
  }
  g.globalAlpha = 0.28;
  g.lineWidth = 1;
  g.beginPath();
  for (let a = 0; a < NUM_HOLES; a++) {
    const pa = holeAt(c, a);
    for (const b of NEIGHBORS[a]!) {
      if (b <= a) continue;
      const pb = holeAt(c, b);
      g.moveTo(pa.x, pa.y);
      g.lineTo(pb.x, pb.y);
    }
  }
  g.stroke();
  g.globalAlpha = 1;

  // Brass-rimmed holes
  g.fillStyle = DEEP;
  g.lineWidth = Math.max(1, u * 0.055);
  for (let i = 0; i < NUM_HOLES; i++) {
    const p = holeAt(c, i);
    g.beginPath();
    g.arc(p.x, p.y, u * 0.27, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
}

/** One planet, centred on (x, y). */
export function drawPlanet(g: CanvasRenderingContext2D, x: number, y: number, r: number, seat: Seat): void {
  const p = planet(seat);
  g.save();
  g.translate(x, y);
  const ball = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.05);
  ball.addColorStop(0, p.light);
  ball.addColorStop(0.5, p.main);
  ball.addColorStop(1, p.main);
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fillStyle = ball;
  g.fill();
  g.save();
  g.clip();
  g.strokeStyle = g.fillStyle = p.dark;
  g.lineWidth = r * 0.24;
  g.beginPath();
  switch (p.mark) {
    case 'bands':
      g.moveTo(-r, -r * 0.3);
      g.lineTo(r, -r * 0.3);
      g.moveTo(-r, r * 0.32);
      g.lineTo(r, r * 0.32);
      g.stroke();
      break;
    case 'moon':
      g.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
      g.ellipse(0, 0, r * 0.35, r, 0, Math.PI / 2, -Math.PI / 2, true);
      g.fill();
      break;
    case 'star':
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const q = r * (i % 2 ? 0.3 : 0.72);
        g.lineTo(Math.cos(a) * q, Math.sin(a) * q);
      }
      g.fill();
      break;
    case 'spot':
      g.arc(0, 0, r * 0.38, 0, Math.PI * 2);
      g.fill();
      break;
    case 'cross':
      g.moveTo(-r * 0.6, 0);
      g.lineTo(r * 0.6, 0);
      g.moveTo(0, -r * 0.6);
      g.lineTo(0, r * 0.6);
      g.stroke();
      break;
    case 'ring':
      g.lineWidth = r * 0.2;
      g.arc(0, 0, r * 0.5, 0, Math.PI * 2);
      g.stroke();
      break;
  }
  g.restore();
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.lineWidth = Math.max(1, r * 0.13);
  g.strokeStyle = DEEP;
  g.stroke();
  g.restore();
}

/** A planet as a small canvas, for the cards and results. */
export function planetIcon(seat: Seat, r: number): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const c = document.createElement('canvas');
  c.className = 'sa-planet';
  c.setAttribute('aria-hidden', 'true');
  c.width = c.height = (r * 2 + 4) * dpr;
  const g = c.getContext('2d');
  if (g) {
    g.scale(dpr, dpr);
    drawPlanet(g, r + 2, r + 2, r, seat);
  }
  return c;
}

/** A constellation through the holes of `path`, with a small star at each stop. */
export function drawConstellation(g: CanvasRenderingContext2D, c: Chart, path: readonly number[], color = BRASS, width = 0.11): void {
  if (path.length < 2) return;
  const pts = path.map((i) => holeAt(c, i));
  g.lineJoin = g.lineCap = 'round';
  for (const [w, col] of [[width + 0.09, DEEP], [width, color]] as const) {
    g.beginPath();
    pts.forEach((p) => g.lineTo(p.x, p.y));
    g.lineWidth = Math.max(w > width ? 3.4 : 2, c.unit * w);
    g.strokeStyle = col;
    g.stroke();
  }
  g.fillStyle = color;
  for (const p of pts) {
    const r = c.unit * 0.3;
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      const q = i % 2 ? r * 0.36 : r;
      g.lineTo(p.x + Math.cos(a) * q, p.y + Math.sin(a) * q);
    }
    g.fill();
  }
}
