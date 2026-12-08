/**
 * Chinese Checkers UI:
 * - WOOD theme with an inlaid wooden 121-hole star board, coloured triangle points, and drilled holes baked in staticDraw.
 * - Glass marbles with radial highlight + caustic refraction, pre-rendered and cached per colour/size.
 * - Tap a marble -> BFS highlights all reachable holes; tap a destination -> marble hops along the jump chain.
 * - Rotates so the viewer's home point sits at the bottom; responsive from 360px portrait phones to desktops.
 */
import {
  BoardTable,
  drawSeatPlate,
  drawText,
  Motion,
  WOOD,
  type PathPoint,
  type Pt,
} from '../../board';
import type { GameUI, Seat, UICtx } from '../types';
import {
  HOLES,
  NEIGHBORS,
  NUM_HOLES,
  NUM_POINTS,
  pointHoles,
  reachableMoves,
  rotateForViewer,
  seatShade,
  targetPointFor,
  targetStatus,
} from './board';
import type { CCAction, CCSettings, CCView } from './engine';

const SQRT3 = Math.sqrt(3);
const STAR_BOUND = 8 * SQRT3 + 2.8; // total width/height in unit hex spacing

interface Layout {
  landscape: boolean;
  cx: number;
  cy: number;
  boardSize: number;
  unit: number;
  plates: { x: number; y: number }[];
  plateScale: number;
}

function computeLayout(w: number, h: number, nPlayers: number): Layout {
  const landscape = w >= h * 1.15;
  if (landscape) {
    const panelW = Math.max(146, Math.min(230, Math.round(w * 0.25)));
    const pad = 10;
    const availW = Math.max(80, w - panelW - pad * 2);
    const availH = Math.max(80, h - pad * 2);
    const boardSize = Math.floor(Math.min(availW, availH));
    const bx = Math.round(pad + (availW - boardSize) / 2);
    const by = Math.round(pad + (availH - boardSize) / 2);
    const cx = bx + boardSize / 2;
    const cy = by + boardSize / 2;
    const unit = boardSize / STAR_BOUND;

    const panelX = bx + boardSize + (w - bx - boardSize) / 2;
    const topY = by + 10;
    const panelH = Math.max(100, boardSize - 20);
    const step = panelH / Math.max(1, nPlayers);
    const plateScale = Math.max(0.68, Math.min(1, panelW / 185, step / 48));
    const plates = Array.from({ length: nPlayers }, (_, i) => ({
      x: panelX,
      y: topY + step * (i + 0.5),
    }));
    return { landscape, cx, cy, boardSize, unit, plates, plateScale };
  }

  const cols = nPlayers <= 3 ? nPlayers : Math.ceil(nPlayers / 2);
  const rows = nPlayers <= 3 ? 1 : 2;
  const topMargin = rows === 1 ? 50 : 88;
  const pad = 8;
  const availW = Math.max(80, w - pad * 2);
  const availH = Math.max(80, h - topMargin - pad);
  const boardSize = Math.floor(Math.min(availW, availH));
  const cx = w / 2;
  const cy = topMargin + availH / 2;
  const unit = boardSize / STAR_BOUND;

  const colW = (w - 12) / Math.max(1, cols);
  const plateScale = Math.max(0.65, Math.min(0.95, colW / 162));
  const rowH = topMargin / rows;
  const plates = Array.from({ length: nPlayers }, (_, i) => {
    const r = Math.floor(i / cols);
    const inRow = r === rows - 1 ? nPlayers - r * cols : cols;
    const c = i % cols;
    const span = colW * inRow;
    const x0 = (w - span) / 2;
    return {
      x: x0 + colW * (c + 0.5),
      y: rowH * (r + 0.5) + 2,
    };
  });

  return { landscape, cx, cy, boardSize, unit, plates, plateScale };
}

function holePixel(holeId: number, lay: Layout, viewerPoint: number): Pt {
  const h = HOLES[holeId]!;
  const rot = rotateForViewer(h.x, h.y, viewerPoint);
  return { x: lay.cx + rot.x * lay.unit, y: lay.cy + rot.y * lay.unit };
}

/** Trace a rounded polygon through `pts` with corner radius `r`. */
function traceRoundedPoly(g: CanvasRenderingContext2D, pts: readonly Pt[], radius: number): void {
  const n = pts.length;
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n]!;
    const curr = pts[i]!;
    const next = pts[(i + 1) % n]!;
    const d1x = prev.x - curr.x;
    const d1y = prev.y - curr.y;
    const d2x = next.x - curr.x;
    const d2y = next.y - curr.y;
    const l1 = Math.hypot(d1x, d1y) || 1;
    const l2 = Math.hypot(d2x, d2y) || 1;
    const r = Math.min(radius, l1 * 0.38, l2 * 0.38);
    const p1x = curr.x + (d1x / l1) * r;
    const p1y = curr.y + (d1y / l1) * r;
    const p2x = curr.x + (d2x / l2) * r;
    const p2y = curr.y + (d2y / l2) * r;
    if (i === 0) g.moveTo(p1x, p1y);
    else g.lineTo(p1x, p1y);
    g.quadraticCurveTo(curr.x, curr.y, p2x, p2y);
  }
  g.closePath();
}

/** 12 alternating outer/inner vertices of the wooden 6-pointed star in canvas pixels. */
function starVertices(lay: Layout, rOut: number, rIn: number): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i < 12; i++) {
    // Tip 0 is at South (+PI/2); step 30° clockwise.
    const ang = Math.PI / 2 + (i * Math.PI) / 6;
    const rad = (i % 2 === 0 ? rOut : rIn) * lay.unit;
    pts.push({ x: lay.cx + Math.cos(ang) * rad, y: lay.cy + Math.sin(ang) * rad });
  }
  return pts;
}

function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const n = parseInt(h, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Build the 3 vertices of a triangle frame enclosing the holes of `point` (`pieces`: 10 or 6). */
function pointTrianglePts(point: number, pieces: 6 | 10, lay: Layout, viewerPoint: number): Pt[] {
  const holes = pointHoles(point, pieces);
  const tipId = holes[0]!;
  const maxRow = pieces === 6 ? 2 : 3;
  const baseIds = holes.filter((id) => HOLES[id]!.rowInPoint === maxRow);
  const c0 = holePixel(tipId, lay, viewerPoint);
  const bA = holePixel(baseIds[0]!, lay, viewerPoint);
  const bB = holePixel(baseIds[baseIds.length - 1]!, lay, viewerPoint);
  const centroid = { x: (c0.x + bA.x + bB.x) / 3, y: (c0.y + bA.y + bB.y) / 3 };
  const expand = lay.unit * 0.56;
  return [c0, bA, bB].map((p) => {
    const dx = p.x - centroid.x;
    const dy = p.y - centroid.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: p.x + (dx / len) * expand, y: p.y + (dy / len) * expand };
  });
}

function drawStaticBoard(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  v: CCView | null,
  viewerPoint: number,
): void {
  const nPlayers = v?.names.length ?? 2;
  const pieces: 6 | 10 = v?.settings.pieces ?? 10;
  const lay = computeLayout(w, h, nPlayers);

  // Outer star polygon (exact perpendicular offset d = 0.72 hex units around all edge holes).
  const outerPts = starVertices(lay, 4 * SQRT3 + 1.44, 4 + 0.831);
  const innerPts = starVertices(lay, 4 * SQRT3 + 1.12, 4 + 0.646);

  g.save();

  // Drop shadow on the walnut table
  g.save();
  g.translate(3, 6);
  traceRoundedPoly(g, outerPts, lay.unit * 0.42);
  g.fillStyle = 'rgba(10, 4, 1, 0.44)';
  g.fill();
  g.restore();

  // Dark mahogany beveled rim
  traceRoundedPoly(g, outerPts, lay.unit * 0.42);
  const rimGrad = g.createLinearGradient(lay.cx - lay.boardSize * 0.4, lay.cy - lay.boardSize * 0.4, lay.cx + lay.boardSize * 0.4, lay.cy + lay.boardSize * 0.4);
  rimGrad.addColorStop(0, '#9c6638');
  rimGrad.addColorStop(0.5, '#734521');
  rimGrad.addColorStop(1, '#4c2b12');
  g.fillStyle = rimGrad;
  g.fill();
  g.lineWidth = 1.8;
  g.strokeStyle = '#2d1607';
  g.stroke();

  // Warm maple star playing surface
  traceRoundedPoly(g, innerPts, lay.unit * 0.34);
  const faceGrad = g.createRadialGradient(lay.cx, lay.cy - lay.boardSize * 0.08, lay.unit * 0.5, lay.cx, lay.cy, lay.boardSize * 0.52);
  faceGrad.addColorStop(0, '#ebd0a4');
  faceGrad.addColorStop(0.65, '#d8b27c');
  faceGrad.addColorStop(1, '#bd8e54');
  g.fillStyle = faceGrad;
  g.fill();
  g.lineWidth = 1.4;
  g.strokeStyle = 'rgba(72, 38, 14, 0.55)';
  g.stroke();

  // Subtle wood grain lines clipped inside the star face
  g.save();
  traceRoundedPoly(g, innerPts, lay.unit * 0.34);
  g.clip();
  g.lineWidth = 1;
  const topY = lay.cy - lay.boardSize * 0.52;
  const botY = lay.cy + lay.boardSize * 0.52;
  for (let i = 0; i < 28; i++) {
    const y0 = topY + ((botY - topY) * i) / 27;
    g.strokeStyle = i % 2 === 0 ? 'rgba(92, 52, 20, 0.07)' : 'rgba(255, 240, 210, 0.06)';
    g.beginPath();
    for (let x = lay.cx - lay.boardSize * 0.52; x <= lay.cx + lay.boardSize * 0.52; x += 18) {
      const yy = y0 + Math.sin(x * 0.02 + i * 1.1) * 3.2;
      if (x === lay.cx - lay.boardSize * 0.52) g.moveTo(x, yy);
      else g.lineTo(x, yy);
    }
    g.stroke();
  }
  g.restore();

  // Coloured triangle inlays for each occupied home point and empty target points
  const startOwner = new Map<number, Seat>();
  const targetOwner = new Map<number, Seat>();
  if (v) {
    for (let s = 0; s < v.startPoints.length; s++) {
      const sp = v.startPoints[s]!;
      startOwner.set(sp, s);
      targetOwner.set(targetPointFor(sp), s);
    }
  }

  for (let p = 0; p < NUM_POINTS; p++) {
    const tri = pointTrianglePts(p, pieces, lay, viewerPoint);
    const owner = startOwner.get(p);
    const tgtOf = targetOwner.get(p);

    if (owner !== undefined) {
      const shade = seatShade(owner);
      traceRoundedPoly(g, tri, lay.unit * 0.28);
      g.fillStyle = hexToRgba(shade.main, 0.26);
      g.fill();
      g.lineWidth = Math.max(1.5, lay.unit * 0.075);
      g.strokeStyle = hexToRgba(shade.dark, 0.72);
      g.stroke();
    } else if (tgtOf !== undefined) {
      // Empty target point (e.g. in 3-player mode): draw a clean dashed target inlay
      const shade = seatShade(tgtOf);
      traceRoundedPoly(g, tri, lay.unit * 0.28);
      g.fillStyle = hexToRgba(shade.main, 0.1);
      g.fill();
      g.save();
      g.setLineDash([Math.max(4, lay.unit * 0.24), Math.max(3, lay.unit * 0.16)]);
      g.lineWidth = Math.max(1.4, lay.unit * 0.065);
      g.strokeStyle = hexToRgba(shade.main, 0.7);
      g.stroke();
      g.restore();
    } else {
      traceRoundedPoly(g, tri, lay.unit * 0.28);
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(90, 50, 18, 0.2)';
      g.stroke();
    }
  }

  // Faint inlaid lines connecting adjacent holes
  g.strokeStyle = 'rgba(72, 38, 14, 0.22)';
  g.lineWidth = Math.max(1, lay.unit * 0.055);
  g.beginPath();
  for (let a = 0; a < NUM_HOLES; a++) {
    const pa = holePixel(a, lay, viewerPoint);
    for (const b of NEIGHBORS[a]!) {
      if (b <= a) continue;
      const pb = holePixel(b, lay, viewerPoint);
      g.moveTo(pa.x, pa.y);
      g.lineTo(pb.x, pb.y);
    }
  }
  g.stroke();

  // Drilled wooden holes
  const holeR = Math.max(3.5, lay.unit * 0.305);
  for (let id = 0; id < NUM_HOLES; id++) {
    const p = holePixel(id, lay, viewerPoint);

    // Lower-right rim catchlight
    g.beginPath();
    g.arc(p.x + holeR * 0.08, p.y + holeR * 0.12, holeR * 1.03, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255, 232, 195, 0.42)';
    g.fill();

    // Recessed dark socket
    g.beginPath();
    g.arc(p.x, p.y, holeR, 0, Math.PI * 2);
    g.fillStyle = '#5c3317';
    g.fill();

    // Upper-left inner shadow crescent
    g.beginPath();
    g.arc(p.x, p.y, holeR * 0.92, Math.PI * 0.85, Math.PI * 1.95);
    g.strokeStyle = 'rgba(24, 10, 2, 0.58)';
    g.lineWidth = Math.max(1.2, holeR * 0.22);
    g.stroke();
  }

  g.restore();
}

/** Pre-render glossy glass marble sprite per seat colour + pixel radius + DPR. */
function makeMarbleSprite(seat: Seat, radius: number, dpr: number): HTMLCanvasElement {
  const shade = seatShade(seat);
  const pad = Math.ceil(radius * 0.25);
  const cssSize = Math.ceil((radius + pad) * 2);
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.ceil(cssSize * dpr));
  c.height = Math.max(2, Math.ceil(cssSize * dpr));
  const g = c.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cx = cssSize / 2;
  const cy = cssSize / 2;

  // Base glass sphere gradient (offset light source top-left)
  const grad = g.createRadialGradient(cx - radius * 0.32, cy - radius * 0.34, radius * 0.08, cx, cy, radius);
  grad.addColorStop(0, shade.light);
  grad.addColorStop(0.42, shade.main);
  grad.addColorStop(0.88, shade.dark);
  grad.addColorStop(1, '#180c06');

  g.beginPath();
  g.arc(cx, cy, radius, 0, Math.PI * 2);
  g.fillStyle = grad;
  g.fill();

  // Internal bottom-right glass refraction glow
  const caustic = g.createRadialGradient(
    cx + radius * 0.3,
    cy + radius * 0.35,
    radius * 0.05,
    cx + radius * 0.22,
    cy + radius * 0.28,
    radius * 0.65,
  );
  caustic.addColorStop(0, 'rgba(255, 255, 255, 0.38)');
  caustic.addColorStop(0.55, hexToRgba(shade.light, 0.24));
  caustic.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.beginPath();
  g.arc(cx, cy, radius * 0.92, 0, Math.PI * 2);
  g.fillStyle = caustic;
  g.fill();

  // Crisp rim
  g.beginPath();
  g.arc(cx, cy, radius - 0.5, 0, Math.PI * 2);
  g.lineWidth = Math.max(0.8, radius * 0.08);
  g.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  g.stroke();

  // Glossy specular highlight
  g.save();
  g.translate(cx - radius * 0.3, cy - radius * 0.32);
  g.rotate(-Math.PI / 5);
  g.beginPath();
  g.ellipse(0, 0, radius * 0.26, radius * 0.16, 0, 0, Math.PI * 2);
  g.fillStyle = 'rgba(255, 255, 255, 0.85)';
  g.fill();
  g.restore();

  return c;
}

export function createUI(ctx: UICtx<CCAction, CCSettings>): GameUI<CCView> {
  let view: CCView | null = null;
  let viewerSeat: Seat | null = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null;
  let canAct = false;
  let lastMoves = -1;
  let lastStaticSig = '';
  let manualRotSteps = 0;

  let selectedHole: number | null = null;
  let reachable = new Map<number, number[]>();

  // Persistent per-marble identities for smooth step-by-step Motion.path hopping.
  const marbleIds = new Int16Array(NUM_HOLES).fill(-1);
  let pendingHopPath: { id: number; path: number[] } | null = null;
  let trackedHopKey: string | null = null;
  let trackedHopCount = 0;
  let lastHopStep = 0;

  const motion = new Motion(220);
  let lastLayout: Layout | null = null;

  // Cached marble sprites keyed by `${seat}:${roundedRadius}:${dpr}`
  const spriteCache = new Map<string, HTMLCanvasElement>();
  let cachedSpriteKeyPrefix = '';

  const getSprite = (seat: Seat, radius: number): HTMLCanvasElement => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rRounded = Math.max(4, Math.round(radius * 2) / 2);
    const prefix = `${rRounded}:${dpr}`;
    if (prefix !== cachedSpriteKeyPrefix) {
      spriteCache.clear();
      cachedSpriteKeyPrefix = prefix;
    }
    const key = `${seat}:${prefix}`;
    let sprite = spriteCache.get(key);
    if (!sprite) {
      sprite = makeMarbleSprite(seat, rRounded, dpr);
      spriteCache.set(key, sprite);
    }
    return sprite;
  };

  const effectiveViewerPoint = (v: CCView | null): number => {
    if (!v) return manualRotSteps % NUM_POINTS;
    let basePoint = v.startPoints[0] ?? 0;
    if (ctx.localSeats.length === 1) {
      basePoint = v.startPoints[ctx.localSeats[0]!] ?? basePoint;
    } else if (ctx.localSeats.length === 0 && viewerSeat !== null) {
      basePoint = v.startPoints[viewerSeat] ?? basePoint;
    }
    return (basePoint + manualRotSteps) % NUM_POINTS;
  };

  const reseedMarbleIds = (board: readonly number[]) => {
    marbleIds.fill(-1);
    let nextId = 0;
    for (let i = 0; i < NUM_HOLES; i++) {
      if (board[i] !== -1) marbleIds[i] = nextId++;
    }
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;

    const n = v.names.length;
    const lay = computeLayout(w, h, n);
    lastLayout = lay;
    const vp = effectiveViewerPoint(v);

    // Trigger hop-chain animation once per new move using current pixel coordinates.
    if (pendingHopPath) {
      const { id, path } = pendingHopPath;
      pendingHopPath = null;
      const key = `m:${id}`;
      const pts: PathPoint[] = [holePixel(path[0]!, lay, vp)];
      const hopH = Math.max(5, lay.unit * 0.3);
      for (let i = 1; i < path.length; i++) {
        pts.push({ ...holePixel(path[i]!, lay, vp), dur: 155, hop: hopH });
      }
      motion.path(key, pts, 155, { now });
      trackedHopKey = key;
      trackedHopCount = path.length - 1;
      lastHopStep = 0;
    }

    // Play a hop sound on each landing along a multi-hop jump chain.
    if (trackedHopKey) {
      const step = motion.pathStep(trackedHopKey, now);
      if (step > lastHopStep && step <= trackedHopCount) {
        lastHopStep = step;
        ctx.sound('hop');
      }
      if (!motion.pathBusy(trackedHopKey, now)) {
        trackedHopKey = null;
      }
    }

    // Last move path highlight
    if (v.lastMove && v.lastMove.path.length >= 2) {
      const path = v.lastMove.path;
      g.save();
      g.strokeStyle = 'rgba(251, 191, 36, 0.55)';
      g.lineWidth = Math.max(2, lay.unit * 0.11);
      g.setLineDash([Math.max(4, lay.unit * 0.2), Math.max(4, lay.unit * 0.2)]);
      g.beginPath();
      for (let i = 0; i < path.length; i++) {
        const pt = holePixel(path[i]!, lay, vp);
        if (i === 0) g.moveTo(pt.x, pt.y);
        else g.lineTo(pt.x, pt.y);
      }
      g.stroke();
      g.setLineDash([]);

      const startPt = holePixel(path[0]!, lay, vp);
      const endPt = holePixel(path[path.length - 1]!, lay, vp);
      g.strokeStyle = 'rgba(251, 191, 36, 0.72)';
      g.lineWidth = Math.max(1.5, lay.unit * 0.08);
      g.beginPath();
      g.arc(startPt.x, startPt.y, lay.unit * 0.34, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(endPt.x, endPt.y, lay.unit * 0.44, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }

    // Reachable target hole highlights (BFS)
    if (canAct && selectedHole !== null && reachable.size > 0) {
      const ringR = Math.max(4.5, lay.unit * 0.36);
      const dotR = Math.max(3, lay.unit * 0.16);
      g.save();
      for (const destId of reachable.keys()) {
        const pt = holePixel(destId, lay, vp);
        g.beginPath();
        g.arc(pt.x, pt.y, ringR, 0, Math.PI * 2);
        g.fillStyle = 'rgba(34, 197, 94, 0.22)';
        g.fill();
        g.lineWidth = Math.max(1.8, lay.unit * 0.085);
        g.strokeStyle = '#4ade80';
        g.stroke();

        g.beginPath();
        g.arc(pt.x, pt.y, dotR, 0, Math.PI * 2);
        g.fillStyle = '#22c55e';
        g.fill();
      }
      g.restore();
    }

    // Selected marble halo
    if (canAct && selectedHole !== null) {
      const sp = holePixel(selectedHole, lay, vp);
      g.save();
      g.beginPath();
      g.arc(sp.x, sp.y, lay.unit * 0.48, 0, Math.PI * 2);
      g.lineWidth = Math.max(2.2, lay.unit * 0.12);
      g.strokeStyle = '#fbbf24';
      g.stroke();
      g.restore();
    }

    // Draw glass marbles (draw moving/active marble last so it hops over others cleanly)
    const marbleR = Math.max(4.5, lay.unit * 0.385);
    const pad = Math.ceil(marbleR * 0.25);
    const spriteCss = Math.ceil((marbleR + pad) * 2);
    const halfSprite = spriteCss / 2;

    const movingId = v.lastMove ? marbleIds[v.lastMove.path[v.lastMove.path.length - 1]!] : -1;
    const holesToDraw: number[] = [];
    let movingHole = -1;
    for (let i = 0; i < NUM_HOLES; i++) {
      if (v.board[i] === -1) continue;
      if (marbleIds[i] === movingId) movingHole = i;
      else holesToDraw.push(i);
    }
    if (movingHole >= 0) holesToDraw.push(movingHole);

    for (const id of holesToDraw) {
      const seat = v.board[id]!;
      const mId = marbleIds[id]!;
      const target = holePixel(id, lay, vp);
      const pos = motion.at(`m:${mId}`, target, now);

      // Soft drop shadow (no shadowBlur)
      g.beginPath();
      g.arc(pos.x + marbleR * 0.12, pos.y + marbleR * 0.2, marbleR * 0.96, 0, Math.PI * 2);
      g.fillStyle = 'rgba(15, 6, 2, 0.34)';
      g.fill();

      const sprite = getSprite(seat, marbleR);
      g.drawImage(sprite, pos.x - halfSprite, pos.y - halfSprite, spriteCss, spriteCss);
    }

    // Draw seat plates
    for (let s = 0; s < n; s++) {
      const sp = lay.plates[s]!;
      const rank = v.finished.indexOf(s);
      const tgt = targetStatus(v.board, s, v.startPoints[s]!, v.settings.pieces);
      const sub = rank >= 0 ? `Finished #${rank + 1}` : `${tgt.own}/${v.settings.pieces} home`;
      drawSeatPlate(
        g,
        {
          name: v.names[s] ?? `P${s + 1}`,
          color: seatShade(s).main,
          sub,
          active: !v.over && v.turn === s,
          out: rank >= 0,
          badge: rank >= 0 ? `#${rank + 1}` : undefined,
          bot: ctx.players[s]?.kind === 'bot',
        },
        sp.x,
        sp.y,
        lay.plateScale,
        WOOD,
      );
    }

    // Subtle prompt when it's local player's turn and nothing is selected yet
    if (canAct && !v.over && selectedHole === null) {
      drawText(g, 'Tap a marble to move', lay.cx, Math.min(h - 10, lay.cy + lay.boardSize * 0.5 - 2), {
        size: 12,
        color: WOOD.ink,
        maxWidth: lay.boardSize,
      });
    }

    motion.endFrame();
    if (motion.busy(now)) table.pc.animate(motion.remaining(now));
  };

  const table = new BoardTable(ctx.mount, draw, {
    theme: WOOD,
    staticDraw: (g, w, h) => drawStaticBoard(g, w, h, view, effectiveViewerPoint(view)),
  });

  const updateBar = () => {
    const v = view;
    if (!v) return table.bar.set([]);
    const btns = [];
    if (canAct && !v.over && selectedHole !== null) {
      btns.push({
        label: 'Clear selection',
        onClick: () => {
          selectedHole = null;
          reachable.clear();
          updateBar();
          table.pc.redraw();
        },
      });
    }
    btns.push({
      label: 'Rotate 60°',
      hint: 'Rotate board',
      onClick: () => {
        manualRotSteps = (manualRotSteps + 1) % NUM_POINTS;
        table.pc.invalidateStatic();
      },
    });
    table.bar.set(btns);
  };

  const findNearestHole = (pt: Pt, lay: Layout, vp: number): number | null => {
    const maxDist = lay.unit * 0.62;
    let bestId: number | null = null;
    let bestD2 = maxDist * maxDist;
    for (let id = 0; id < NUM_HOLES; id++) {
      const hp = holePixel(id, lay, vp);
      const dx = pt.x - hp.x;
      const dy = pt.y - hp.y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestD2) {
        bestD2 = d2;
        bestId = id;
      }
    }
    return bestId;
  };

  const onDown = (e: PointerEvent) => {
    const v = view;
    if (!canAct || !v || v.over || !lastLayout) return;
    const actSeat = viewerSeat ?? v.turn;
    if (actSeat !== v.turn) return;

    const pt = table.pc.point(e);
    const vp = effectiveViewerPoint(v);
    const hitId = findNearestHole(pt, lastLayout, vp);
    if (hitId === null) {
      if (selectedHole !== null) {
        selectedHole = null;
        reachable.clear();
        updateBar();
        table.pc.redraw();
      }
      return;
    }

    if (selectedHole !== null && reachable.has(hitId)) {
      const path = reachable.get(hitId)!;
      selectedHole = null;
      reachable.clear();
      updateBar();
      ctx.act({ t: 'move', path });
      return;
    }

    if (v.board[hitId] === actSeat) {
      if (selectedHole === hitId) {
        selectedHole = null;
        reachable.clear();
      } else {
        selectedHole = hitId;
        reachable = reachableMoves(v.board, hitId);
        ctx.sound('click');
      }
      updateBar();
      table.pc.redraw();
      return;
    }

    if (selectedHole !== null) {
      selectedHole = null;
      reachable.clear();
      updateBar();
      table.pc.redraw();
    }
  };

  table.pc.canvas.addEventListener('pointerdown', onDown);

  return {
    update(v, viewer, act) {
      if (ctx.localSeats.length === 1) {
        viewerSeat = ctx.localSeats[0]!;
      } else if (viewer !== null) {
        viewerSeat = viewer;
      }

      const vp = effectiveViewerPoint(v);
      const sig = `${v.names.length}:${v.settings.pieces}:${vp}`;
      if (sig !== lastStaticSig) {
        lastStaticSig = sig;
        table.pc.invalidateStatic();
      }

      if (lastMoves >= 0 && v.moves === lastMoves + 1 && v.lastMove) {
        const path = v.lastMove.path;
        const from = path[0]!;
        const to = path[path.length - 1]!;
        const movedId = marbleIds[from]!;
        if (movedId >= 0) {
          marbleIds[from] = -1;
          marbleIds[to] = movedId;
          pendingHopPath = { id: movedId, path };
          table.pc.animate(Math.max(260, (path.length - 1) * 165));
        } else {
          reseedMarbleIds(v.board);
        }
        if (v.lastMove.finishedRank !== null) {
          ctx.sound('claim');
        }
      } else if (lastMoves < 0 || v.moves !== lastMoves) {
        reseedMarbleIds(v.board);
        pendingHopPath = null;
        trackedHopKey = null;
      }

      view = v;
      canAct = act;
      lastMoves = v.moves;
      if (!act || v.over) {
        selectedHole = null;
        reachable.clear();
      }
      updateBar();
      table.pc.redraw();
    },
    destroy() {
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      spriteCache.clear();
      table.destroy();
    },
  };
}
