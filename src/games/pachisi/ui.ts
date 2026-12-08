/**
 * Pachisi UI:
 * - Rich maroon cloth cross-shaped board with gold embroidery, contrasting arm squares, 12 crossed castles,
 *   and central Charkoni baked into the static layer.
 * - Procedural beehive-shaped pieces, 6 animated cowrie shells on a velvet dish, clickable banked-throw chips,
 *   pulsing legal pieces, and square-by-square Motion.path hopping.
 * - Responsive from 360px portrait phones to wide desktops.
 */
import {
  BoardTable,
  cellRect,
  drawHighlight,
  drawSeatPlate,
  drawText,
  fitSquareGrid,
  Motion,
  pill,
  resolveShade,
  roundRect,
  type PathPoint,
  type PieceShade,
  type Pt,
  type SquareGrid,
} from '../../board';
import type { GameUI, Seat, UICtx } from '../types';
import {
  boardCellPoint,
  boardCellRect,
  CASTLE_TRACK_INDICES,
  charkoniSlotPoint,
  MIDDLE_COLUMNS,
  OUTER_TRACK,
  PACHISI_COLORS,
  PACHISI_THEME,
  progressToCell,
} from './board';
import {
  computeMove,
  hasAnyLegalMove,
  isGraceThrow,
  legalMovesFor,
  legalPiecesForRoll,
  type PachisiAction,
  type PachisiSettings,
  type PachisiView,
} from './engine';

interface Layout {
  landscape: boolean;
  grid: SquareGrid;
  trayX: number;
  trayY: number;
  trayR: number;
  chipsX: number;
  chipsY: number;
  chipsMaxW: number;
  plates: Pt[];
  plateScale: number;
}

function computeLayout(w: number, h: number, nPlayers: number): Layout {
  const landscape = w >= h * 1.12;
  if (landscape) {
    const panelW = Math.max(158, Math.min(250, Math.round(w * 0.28)));
    const grid = fitSquareGrid(w, h, 19, { right: panelW }, 8);
    const panelX = grid.x + grid.size + (w - grid.x - grid.size) / 2;
    const trayR = Math.min(48, Math.max(32, Math.round(Math.min(panelW * 0.3, h * 0.14))));
    const trayX = panelX;
    const trayY = grid.y + trayR + 8;

    const chipsX = panelX;
    const chipsY = trayY + trayR + 34;
    const chipsMaxW = panelW - 14;

    const topY = chipsY + 34;
    const availH = Math.max(84, grid.y + grid.size - topY);
    const step = availH / Math.max(1, nPlayers);
    const plateScale = Math.min(1, panelW / 185, step / 46);
    const plates = Array.from({ length: nPlayers }, (_, i) => ({
      x: panelX,
      y: topY + step * (i + 0.5),
    }));
    return {
      landscape,
      grid,
      trayX,
      trayY,
      trayR,
      chipsX,
      chipsY,
      chipsMaxW,
      plates,
      plateScale: Math.max(0.68, plateScale),
    };
  }

  const cols = nPlayers <= 3 ? nPlayers : 2;
  const rows = nPlayers <= 3 ? 1 : 2;
  const topMargin = rows === 1 ? 46 : 82;
  const bottomMargin = Math.max(82, Math.min(110, Math.round(h * 0.165)));
  const grid = fitSquareGrid(w, h, 19, { top: topMargin, bottom: bottomMargin }, 6);

  const colW = (w - 12) / Math.max(1, cols);
  const plateScale = Math.max(0.65, Math.min(0.95, colW / 145));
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

  const bottomTop = grid.y + grid.size;
  const bottomH = h - bottomTop;
  const trayR = Math.min(40, Math.max(27, Math.round(bottomH * 0.36)));
  const trayX = Math.min(w * 0.3, w * 0.5 - 64);
  const trayY = bottomTop + bottomH * 0.45;
  const chipsX = trayX + trayR + Math.max(76, (w - (trayX + trayR)) * 0.48);
  const chipsY = trayY - 2;
  const chipsMaxW = Math.max(110, w - (trayX + trayR) - 18);

  return { landscape, grid, trayX, trayY, trayR, chipsX, chipsY, chipsMaxW, plates, plateScale };
}

/** Deterministic 600 ms cowrie shell throw animation. */
class CowrieRoll {
  private startAt = -1;
  private dur = 600;
  private finalShells = [1, 0, 1, 0, 1, 0];

  start(shells: readonly number[], now: number, dur = 600): void {
    this.finalShells = shells.slice(0, 6);
    this.startAt = now;
    this.dur = dur;
  }

  set(shells: readonly number[]): void {
    this.finalShells = shells.slice(0, 6);
    this.startAt = -1;
  }

  remaining(now: number): number {
    if (this.startAt < 0) return 0;
    return Math.max(0, this.startAt + this.dur - now);
  }

  frame(now: number): {
    rolling: boolean;
    shells: { mouthUp: boolean; offsetX: number; offsetY: number; angle: number; scale: number }[];
  } {
    if (this.startAt < 0 || now >= this.startAt + this.dur) {
      return {
        rolling: false,
        shells: this.finalShells.map((s, i) => ({
          mouthUp: s === 1,
          offsetX: 0,
          offsetY: 0,
          angle: ((i * 37) % 11) * 0.08 - 0.4,
          scale: 1,
        })),
      };
    }

    const t = Math.max(0, Math.min(1, (now - this.startAt) / this.dur));
    const arc = Math.sin(t * Math.PI);
    const bounce = t > 0.72 ? Math.sin(((t - 0.72) / 0.28) * Math.PI) * 0.14 : 0;
    const shells = this.finalShells.map((finalVal, i) => {
      const phase = i * 1.15;
      const flip = t < 0.74 ? Math.floor((t * 10 + i * 1.7)) % 2 === 0 : finalVal === 1;
      const scatter = (1 - t) * Math.sin(t * 9 + phase);
      return {
        mouthUp: flip,
        offsetX: scatter * 0.28,
        offsetY: -arc * (0.45 + (i % 3) * 0.12) - bounce,
        angle: ((i * 37) % 11) * 0.08 - 0.4 + (1 - t) * (i % 2 === 0 ? 1 : -1) * 5.2,
        scale: 1 + arc * 0.22 + bounce * 0.4,
      };
    });
    return { rolling: true, shells };
  }
}

/** Draw a single cowrie shell centred at `(cx, cy)` with width ~`r*2`. */
function drawCowrie(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  mouthUp: boolean,
  angle: number,
  scale = 1,
): void {
  g.save();
  g.translate(cx, cy);
  g.rotate(angle);
  g.scale(scale, scale);

  const rx = r * 1.08;
  const ry = r * 0.72;

  // Drop shadow
  g.beginPath();
  g.ellipse(r * 0.08, r * 0.14, rx, ry, 0, 0, Math.PI * 2);
  g.fillStyle = 'rgba(0, 0, 0, 0.34)';
  g.fill();

  // Shell body
  g.beginPath();
  g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  g.fillStyle = mouthUp ? '#fbf3e0' : '#ead4b0';
  g.fill();
  g.lineWidth = Math.max(1, r * 0.13);
  g.strokeStyle = '#8b5e2e';
  g.stroke();

  if (mouthUp) {
    // Iconic dark serrated cowrie mouth slit
    g.beginPath();
    g.moveTo(-rx * 0.68, 0);
    g.quadraticCurveTo(0, -ry * 0.22, rx * 0.68, 0);
    g.quadraticCurveTo(0, ry * 0.22, -rx * 0.68, 0);
    g.closePath();
    g.fillStyle = '#3b2112';
    g.fill();

    // Fine tooth ridges along the mouth
    g.strokeStyle = '#c4a472';
    g.lineWidth = Math.max(0.8, r * 0.09);
    for (let i = -2; i <= 2; i++) {
      const tx = i * rx * 0.24;
      g.beginPath();
      g.moveTo(tx, -ry * 0.26);
      g.lineTo(tx, -ry * 0.06);
      g.moveTo(tx, ry * 0.06);
      g.lineTo(tx, ry * 0.26);
      g.stroke();
    }
  } else {
    // Smooth mottled back dome
    g.fillStyle = 'rgba(139, 90, 43, 0.42)';
    g.beginPath();
    g.ellipse(-rx * 0.24, -ry * 0.12, rx * 0.2, ry * 0.14, 0.3, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.ellipse(rx * 0.22, ry * 0.15, rx * 0.18, ry * 0.12, -0.2, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.ellipse(rx * 0.05, -ry * 0.25, rx * 0.14, ry * 0.1, 0.1, 0, Math.PI * 2);
    g.fill();

    // Gloss highlight
    g.beginPath();
    g.ellipse(-rx * 0.15, -ry * 0.28, rx * 0.38, ry * 0.13, -0.15, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255, 255, 255, 0.55)';
    g.fill();
  }

  g.restore();
}

/** Draw a glossy traditional Pachisi beehive piece centred at `(cx, cy)`. */
function drawBeehive(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string | PieceShade,
  o: { selected?: boolean; stackCount?: number } = {},
): void {
  const shade = resolveShade(color);
  g.save();

  // Drop shadow
  g.beginPath();
  g.arc(cx + r * 0.08, cy + r * 0.16, r * 1.04, 0, Math.PI * 2);
  g.fillStyle = 'rgba(0, 0, 0, 0.34)';
  g.fill();

  if (o.selected) {
    g.beginPath();
    g.arc(cx, cy, r * 1.32, 0, Math.PI * 2);
    g.strokeStyle = '#facc15';
    g.lineWidth = Math.max(2, r * 0.24);
    g.stroke();
  }

  // Outer carved base ring
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fillStyle = shade.dark;
  g.fill();
  g.lineWidth = Math.max(1, r * 0.12);
  g.strokeStyle = 'rgba(253, 236, 188, 0.85)';
  g.stroke();

  // Ribbed beehive lower tier
  g.beginPath();
  g.arc(cx, cy - r * 0.04, r * 0.82, 0, Math.PI * 2);
  g.fillStyle = shade.main;
  g.fill();

  // Mid beehive ridge
  g.beginPath();
  g.arc(cx, cy - r * 0.08, r * 0.62, 0, Math.PI * 2);
  g.fillStyle = shade.dark;
  g.fill();
  g.beginPath();
  g.arc(cx, cy - r * 0.1, r * 0.55, 0, Math.PI * 2);
  g.fillStyle = shade.main;
  g.fill();

  // Top dome + finial knob
  g.beginPath();
  g.arc(cx, cy - r * 0.14, r * 0.36, 0, Math.PI * 2);
  g.fillStyle = shade.light;
  g.fill();
  g.lineWidth = Math.max(0.8, r * 0.07);
  g.strokeStyle = shade.dark;
  g.stroke();

  // Specular highlight
  g.beginPath();
  g.arc(cx - r * 0.15, cy - r * 0.25, r * 0.14, 0, Math.PI * 2);
  g.fillStyle = 'rgba(255, 255, 255, 0.7)';
  g.fill();

  if (o.stackCount && o.stackCount > 1) {
    const br = Math.max(6.5, r * 0.5);
    const bx = cx + r * 0.68;
    const by = cy - r * 0.68;
    g.beginPath();
    g.arc(bx, by, br, 0, Math.PI * 2);
    g.fillStyle = '#22080d';
    g.fill();
    g.lineWidth = 1.4;
    g.strokeStyle = '#facc15';
    g.stroke();
    g.fillStyle = '#fdf3dc';
    g.font = `800 ${Math.max(10, Math.round(br * 1.2))}px ${PACHISI_THEME.font}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(o.stackCount), bx, by + 0.5);
  }

  g.restore();
}

function drawCastleCross(g: CanvasRenderingContext2D, r: { x: number; y: number; w: number; h: number }): void {
  const pad = r.w * 0.14;
  g.save();
  g.strokeStyle = '#7c2d12';
  g.lineWidth = Math.max(1.4, r.w * 0.09);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(r.x + pad, r.y + pad);
  g.lineTo(r.x + r.w - pad, r.y + r.h - pad);
  g.moveTo(r.x + r.w - pad, r.y + pad);
  g.lineTo(r.x + pad, r.y + r.h - pad);
  g.stroke();

  // Small gold centre diamond on the castle cross
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const d = r.w * 0.16;
  g.beginPath();
  g.moveTo(cx, cy - d);
  g.lineTo(cx + d, cy);
  g.lineTo(cx, cy + d);
  g.lineTo(cx - d, cy);
  g.closePath();
  g.fillStyle = '#f59e0b';
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = '#7c2d12';
  g.stroke();
  g.restore();
}

function drawStaticBoard(g: CanvasRenderingContext2D, w: number, h: number, v: PachisiView | null): void {
  const nPlayers = v?.names.length ?? 4;
  const { grid } = computeLayout(w, h, nPlayers);
  const c = grid.cell;

  g.save();

  // Trace the cross-shaped cloth silhouette (4 arms + central 3x3 Charkoni)
  const x0 = grid.x;
  const y0 = grid.y;
  const pad = Math.max(3, Math.round(c * 0.22));
  const traceCross = (offX: number, offY: number, expand: number) => {
    const L = x0 - expand + offX;
    const T = y0 - expand + offY;
    const R = x0 + 19 * c + expand + offX;
    const B = y0 + 19 * c + expand + offY;
    const iL = x0 + 8 * c - expand + offX;
    const iR = x0 + 11 * c + expand + offX;
    const iT = y0 + 8 * c - expand + offY;
    const iB = y0 + 11 * c + expand + offY;
    g.beginPath();
    g.moveTo(iL, T);
    g.lineTo(iR, T);
    g.lineTo(iR, iT);
    g.lineTo(R, iT);
    g.lineTo(R, iB);
    g.lineTo(iR, iB);
    g.lineTo(iR, B);
    g.lineTo(iL, B);
    g.lineTo(iL, iB);
    g.lineTo(L, iB);
    g.lineTo(L, iT);
    g.lineTo(iL, iT);
    g.closePath();
  };

  // Drop shadow under cross cloth
  traceCross(3, 5, pad);
  g.fillStyle = 'rgba(0, 0, 0, 0.42)';
  g.fill();

  // Deep maroon outer cloth border of the cross
  traceCross(0, 0, pad);
  g.fillStyle = '#781828';
  g.fill();
  g.lineWidth = 2.2;
  g.strokeStyle = '#eab308';
  g.stroke();

  // Subtle gold embroidered dashed stitch line around the cloth rim
  traceCross(0, 0, Math.max(1.5, pad * 0.48));
  g.save();
  g.setLineDash([Math.max(3, c * 0.22), Math.max(2, c * 0.16)]);
  g.strokeStyle = 'rgba(250, 204, 21, 0.72)';
  g.lineWidth = Math.max(1, c * 0.065);
  g.stroke();
  g.restore();

  // Decorative gold corner motifs in the 4 open quadrants around the cross
  const corners: readonly [number, number][] = [
    [x0 + 4 * c, y0 + 4 * c],
    [x0 + 15 * c, y0 + 4 * c],
    [x0 + 4 * c, y0 + 15 * c],
    [x0 + 15 * c, y0 + 15 * c],
  ];
  for (const [mx, my] of corners) {
    const mr = c * 1.45;
    g.save();
    g.translate(mx, my);
    g.strokeStyle = 'rgba(234, 179, 8, 0.2)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(0, 0, mr, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      g.moveTo(Math.cos(a) * mr * 0.35, Math.sin(a) * mr * 0.35);
      g.lineTo(Math.cos(a) * mr * 0.9, Math.sin(a) * mr * 0.9);
    }
    g.stroke();
    g.restore();
  }

  // Draw the 68 outer track squares
  const castleSet = new Set<number>(CASTLE_TRACK_INDICES);
  for (let i = 0; i < OUTER_TRACK.length; i++) {
    const cell = OUTER_TRACK[i]!;
    const r = cellRect(grid, cell.col, cell.row);
    const isCastle = castleSet.has(i);
    if (isCastle) {
      g.fillStyle = '#f3cd6d';
    } else {
      g.fillStyle = (cell.col + cell.row) % 2 === 0 ? '#f6ebd2' : '#e6cf9f';
    }
    g.fillRect(r.x, r.y, r.w + 0.4, r.h + 0.4);
    g.strokeStyle = 'rgba(110, 48, 22, 0.42)';
    g.lineWidth = 1;
    g.strokeRect(r.x, r.y, r.w, r.h);

    if (isCastle) {
      drawCastleCross(g, r);
    }
  }

  // Draw the 4 middle columns (7 inner squares each) in muted contrasting arm shades
  const midFills: readonly [string, string][] = [
    ['#d95367', '#c54155'], // Red (bottom)
    ['#43a065', '#348d55'], // Green (right)
    ['#eab83e', '#dba62c'], // Yellow (top)
    ['#4776d0', '#3965bd'], // Blue (left)
  ];
  for (let arm = 0; arm < 4; arm++) {
    const [a, b] = midFills[arm]!;
    const colCells = MIDDLE_COLUMNS[arm]!;
    for (let idx = 0; idx < colCells.length; idx++) {
      const cell = colCells[idx]!;
      const r = cellRect(grid, cell.col, cell.row);
      g.fillStyle = idx % 2 === 0 ? a : b;
      g.fillRect(r.x, r.y, r.w + 0.4, r.h + 0.4);
      g.strokeStyle = 'rgba(253, 236, 188, 0.48)';
      g.lineWidth = 1;
      g.strokeRect(r.x, r.y, r.w, r.h);
    }
  }

  // Draw central 3×3 Charkoni (Home & Start)
  const cx0 = x0 + 8 * c;
  const cy0 = y0 + 8 * c;
  const cs = 3 * c;
  const midX = cx0 + cs / 2;
  const midY = cy0 + cs / 2;

  const charkoniTris: readonly [number, Pt, Pt][] = [
    [0, { x: cx0, y: cy0 + cs }, { x: cx0 + cs, y: cy0 + cs }], // Bottom (Red)
    [1, { x: cx0 + cs, y: cy0 }, { x: cx0 + cs, y: cy0 + cs }], // Right (Green)
    [2, { x: cx0, y: cy0 }, { x: cx0 + cs, y: cy0 }],           // Top (Yellow)
    [3, { x: cx0, y: cy0 }, { x: cx0, y: cy0 + cs }],           // Left (Blue)
  ];

  for (const [arm, p1, p2] of charkoniTris) {
    const shade = PACHISI_COLORS[arm]!;
    g.beginPath();
    g.moveTo(midX, midY);
    g.lineTo(p1.x, p1.y);
    g.lineTo(p2.x, p2.y);
    g.closePath();
    g.fillStyle = shade.main;
    g.fill();
    g.fillStyle = 'rgba(255, 245, 220, 0.14)';
    g.fill();
    g.lineWidth = 1.4;
    g.strokeStyle = '#facc15';
    g.stroke();
  }

  // Charkoni gold frame & inner lotus medallion
  g.strokeStyle = '#facc15';
  g.lineWidth = 2;
  g.strokeRect(cx0, cy0, cs, cs);

  g.beginPath();
  g.arc(midX, midY, c * 0.44, 0, Math.PI * 2);
  g.fillStyle = '#3b0a13';
  g.fill();
  g.lineWidth = 1.6;
  g.strokeStyle = '#facc15';
  g.stroke();

  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? c * 0.28 : c * 0.13;
    const px = midX + Math.cos(a) * rad;
    const py = midY + Math.sin(a) * rad;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
  g.fillStyle = '#facc15';
  g.fill();

  g.restore();
}

interface PieceTarget {
  seat: Seat;
  piece: number;
  pt: Pt;
  r: number;
  stackCount: number;
  hiddenInStack: boolean;
}

export function createUI(ctx: UICtx<PachisiAction, PachisiSettings>): GameUI<PachisiView> {
  let view: PachisiView | null = null;
  let canAct = false;
  let lastThrowSeq = -1;
  let lastMoveSeq = -1;
  let boardSig = '';
  let pendingRollAnim = false;
  let pendingMoveAnim = false;
  let pulseUntil = 0;
  let selectedUseIdx = 0;

  let trackedHopKey: string | null = null;
  let trackedHopCount = 0;
  let lastHopStep = 0;
  let arrivalSoundPlayed = false;
  let pendingArrivalSound: 'capture' | 'claim' | null = null;

  const motion = new Motion(260);
  const cowries = new CowrieRoll();
  let lastLayout: Layout | null = null;
  let drawnLegalPieces: { piece: number; use: number; pt: Pt; r: number; destCell: { col: number; row: number } }[] = [];
  let drawnChips: { use: number; x: number; y: number; w: number; h: number; usable: boolean }[] = [];

  const syncSelectedUse = (v: PachisiView) => {
    if (v.banked.length === 0) {
      selectedUseIdx = 0;
      return;
    }
    if (selectedUseIdx >= v.banked.length || legalPiecesForRoll(v, v.turn, v.banked[selectedUseIdx]!).length === 0) {
      const idx = v.banked.findIndex((r) => legalPiecesForRoll(v, v.turn, r).length > 0);
      selectedUseIdx = idx >= 0 ? idx : 0;
    }
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const n = v.names.length;
    const lay = computeLayout(w, h, n);
    lastLayout = lay;
    const { grid } = lay;

    if (pendingRollAnim && v.lastRoll) {
      pendingRollAnim = false;
      cowries.start(v.lastRoll.shells, now, 600);
      ctx.sound('dice');
    }

    if (pendingMoveAnim && v.lastMove) {
      pendingMoveAnim = false;
      const m = v.lastMove;
      const arm = v.arms[m.seat]!;
      const key = `pc:${m.seat}:${m.piece}`;
      const startDelay = Math.max(0, cowries.remaining(now));
      const hopMs = m.path.length > 12 ? 65 : 95;
      const startPt =
        m.from === 0
          ? charkoniSlotPoint(grid, arm, 'start')
          : boardCellPoint(grid, progressToCell(arm, m.from));
      const pts: PathPoint[] = [startPt];
      for (const cell of m.path) {
        pts.push({
          ...boardCellPoint(grid, cell),
          dur: hopMs,
          hop: Math.max(4, grid.cell * 0.28),
        });
      }
      if (m.to === 84) {
        pts[pts.length - 1] = {
          ...charkoniSlotPoint(grid, arm, 'home'),
          dur: hopMs + 80,
          hop: Math.max(5, grid.cell * 0.3),
        };
      }
      motion.path(key, pts, hopMs, { delay: startDelay, now });
      trackedHopKey = key;
      trackedHopCount = m.path.length;
      lastHopStep = 0;
      arrivalSoundPlayed = false;
      pendingArrivalSound = m.captured.length > 0 ? 'capture' : m.reachedHome ? 'claim' : null;

      if (m.captured.length > 0 && m.path.length > 0) {
        const hitCell = m.path[m.path.length - 1]!;
        const hitPt = boardCellPoint(grid, hitCell);
        const capDelay = startDelay + m.path.length * hopMs;
        for (const cap of m.captured) {
          const capKey = `pc:${cap.seat}:${cap.piece}`;
          const capArm = v.arms[cap.seat]!;
          motion.path(
            capKey,
            [hitPt, { ...charkoniSlotPoint(grid, capArm, 'start'), dur: 380, hop: Math.max(12, grid.cell * 0.55) }],
            380,
            { delay: capDelay, now },
          );
        }
      }
    }

    if (trackedHopKey) {
      const step = motion.pathStep(trackedHopKey, now);
      if (step > lastHopStep && step <= trackedHopCount) {
        lastHopStep = step;
        ctx.sound('hop');
      }
      if (!arrivalSoundPlayed && pendingArrivalSound && !motion.pathBusy(trackedHopKey, now)) {
        arrivalSoundPlayed = true;
        ctx.sound(pendingArrivalSound);
        pendingArrivalSound = null;
      }
      if (!motion.pathBusy(trackedHopKey, now)) {
        trackedHopKey = null;
      }
    }

    // Last move highlights on board
    if (v.lastMove) {
      const m = v.lastMove;
      const arm = v.arms[m.seat]!;
      if (m.from >= 1 && m.from <= 83) {
        const fr = boardCellRect(grid, progressToCell(arm, m.from));
        drawHighlight(g, fr.x, fr.y, fr.w, fr.h, 'last');
      }
      if (m.to >= 1 && m.to <= 83) {
        const tr = boardCellRect(grid, progressToCell(arm, m.to));
        drawHighlight(g, tr.x, tr.y, tr.w, tr.h, 'last');
      }
    }

    // Legal pieces & destination highlights for currently selected banked throw
    const activeRoll = !v.over && canAct && v.banked.length > 0 ? v.banked[selectedUseIdx] ?? null : null;
    const legalForSelected = activeRoll !== null ? legalPiecesForRoll(v, v.turn, activeRoll) : [];
    const legalSet = new Set(legalForSelected);

    if (legalForSelected.length > 0 && activeRoll !== null) {
      const shownDest = new Set<string>();
      for (const pIdx of legalForSelected) {
        const mv = computeMove(v, v.turn, pIdx, activeRoll);
        if (!mv || mv.path.length === 0) continue;
        const dest = mv.path[mv.path.length - 1]!;
        const k = `${dest.col},${dest.row}`;
        if (shownDest.has(k)) continue;
        shownDest.add(k);
        const r = cellRect(grid, dest.col, dest.row);
        drawHighlight(g, r.x, r.y, r.w, r.h, 'target');
      }
    }

    // Group pieces by start Charkoni, home Charkoni, or board square
    const cellGroups = new Map<string, Map<Seat, number[]>>();
    const startGroups = new Map<Seat, number[]>();
    const homeGroups = new Map<Seat, number[]>();
    const targets: PieceTarget[][] = Array.from({ length: n }, () => []);

    for (let s = 0; s < n; s++) {
      const arm = v.arms[s]!;
      for (let pi = 0; pi < 4; pi++) {
        const pos = v.pieces[s]![pi]!;
        const key = `pc:${s}:${pi}`;
        if (pos === 0) {
          if (motion.pathBusy(key, now)) {
            targets[s]![pi] = {
              seat: s,
              piece: pi,
              pt: charkoniSlotPoint(grid, arm, 'start'),
              r: Math.max(4.5, grid.cell * 0.34),
              stackCount: 1,
              hiddenInStack: false,
            };
          } else {
            const arr = startGroups.get(s) ?? [];
            arr.push(pi);
            startGroups.set(s, arr);
          }
        } else if (pos === 84) {
          if (motion.pathBusy(key, now)) {
            targets[s]![pi] = {
              seat: s,
              piece: pi,
              pt: charkoniSlotPoint(grid, arm, 'home'),
              r: Math.max(4.5, grid.cell * 0.3),
              stackCount: 1,
              hiddenInStack: false,
            };
          } else {
            const arr = homeGroups.get(s) ?? [];
            arr.push(pi);
            homeGroups.set(s, arr);
          }
        } else if (motion.pathBusy(key, now)) {
          targets[s]![pi] = {
            seat: s,
            piece: pi,
            pt: boardCellPoint(grid, progressToCell(arm, pos)),
            r: Math.max(4.5, grid.cell * 0.36),
            stackCount: 1,
            hiddenInStack: false,
          };
        } else {
          const cell = progressToCell(arm, pos);
          const ck = `${cell.col},${cell.row}`;
          let seatMap = cellGroups.get(ck);
          if (!seatMap) {
            seatMap = new Map<Seat, number[]>();
            cellGroups.set(ck, seatMap);
          }
          const arr = seatMap.get(s) ?? [];
          arr.push(pi);
          seatMap.set(s, arr);
        }
      }
    }

    const layoutCharkoniStacks = (groups: Map<Seat, number[]>, kind: 'start' | 'home', baseR: number) => {
      for (const [s, pcs] of groups) {
        const pt = charkoniSlotPoint(grid, v.arms[s]!, kind);
        const repIdx = pcs.findIndex((p) => s === v.turn && legalSet.has(p));
        const visiblePos = repIdx >= 0 ? repIdx : 0;
        pcs.forEach((pi, i) => {
          targets[s]![pi] = {
            seat: s,
            piece: pi,
            pt,
            r: baseR,
            stackCount: pcs.length,
            hiddenInStack: i !== visiblePos,
          };
        });
      }
    };

    layoutCharkoniStacks(startGroups, 'start', Math.max(4.8, grid.cell * 0.33));
    layoutCharkoniStacks(homeGroups, 'home', Math.max(4.2, grid.cell * 0.27));

    for (const [ck, seatMap] of cellGroups) {
      const [colStr, rowStr] = ck.split(',');
      const base = boardCellPoint(grid, { col: Number(colStr), row: Number(rowStr) });
      const seatsHere = Array.from(seatMap.keys());
      const multi = seatsHere.length > 1;
      const r = multi ? Math.max(4.2, grid.cell * 0.25) : Math.max(5.2, grid.cell * 0.38);
      const spread = grid.cell * (seatsHere.length === 2 ? 0.21 : 0.24);

      seatsHere.forEach((s, idx) => {
        const pcs = seatMap.get(s)!;
        const pt = multi
          ? {
              x: base.x + Math.cos((Math.PI * 2 * idx) / seatsHere.length - Math.PI / 4) * spread,
              y: base.y + Math.sin((Math.PI * 2 * idx) / seatsHere.length - Math.PI / 4) * spread,
            }
          : base;
        const repIdx = pcs.findIndex((p) => s === v.turn && legalSet.has(p));
        const visiblePos = repIdx >= 0 ? repIdx : 0;
        pcs.forEach((pi, i) => {
          targets[s]![pi] = {
            seat: s,
            piece: pi,
            pt,
            r,
            stackCount: pcs.length,
            hiddenInStack: i !== visiblePos,
          };
        });
      });
    }

    // Draw inactive seats first, active seat on top, animating pieces last
    const seatOrder = Array.from({ length: n }, (_, i) => i).sort((a, b) =>
      a === v.turn ? 1 : b === v.turn ? -1 : a - b,
    );
    const pulsePhase = now < pulseUntil ? 0.5 + 0.5 * Math.sin(now * 0.012) : 0.7;
    drawnLegalPieces = [];

    const drawList: PieceTarget[] = [];
    const movingList: PieceTarget[] = [];
    for (const s of seatOrder) {
      for (let pi = 0; pi < 4; pi++) {
        const tgt = targets[s]![pi]!;
        if (motion.pathBusy(`pc:${s}:${pi}`, now)) movingList.push(tgt);
        else drawList.push(tgt);
      }
    }

    for (const tgt of [...drawList, ...movingList]) {
      const key = `pc:${tgt.seat}:${tgt.piece}`;
      const p = motion.at(key, tgt.pt, now);
      if (tgt.hiddenInStack && !motion.pathBusy(key, now)) continue;
      const isLegal = tgt.seat === v.turn && legalSet.has(tgt.piece) && canAct && !v.over;
      const color = PACHISI_COLORS[v.arms[tgt.seat]!]!;

      if (isLegal && activeRoll !== null) {
        g.save();
        const ringR = tgt.r * (1.3 + 0.24 * pulsePhase);
        g.beginPath();
        g.arc(p.x, p.y, ringR, 0, Math.PI * 2);
        g.strokeStyle = `rgba(250, 204, 21, ${0.58 + 0.42 * pulsePhase})`;
        g.lineWidth = Math.max(2, tgt.r * 0.24);
        g.stroke();
        g.restore();

        const mv = computeMove(v, tgt.seat, tgt.piece, activeRoll);
        if (mv && mv.path.length > 0) {
          drawnLegalPieces.push({
            piece: tgt.piece,
            use: selectedUseIdx,
            pt: p,
            r: tgt.r,
            destCell: mv.path[mv.path.length - 1]!,
          });
        }
      }

      drawBeehive(g, p.x, p.y, tgt.r, color, {
        selected: isLegal,
        stackCount: tgt.stackCount,
      });
    }

    // Draw player plates
    const showTeams = n === 4 && v.settings.teams;
    for (let s = 0; s < n; s++) {
      const color = PACHISI_COLORS[v.arms[s]!]!;
      const homeCount = v.pieces[s]!.filter((pos) => pos === 84).length;
      const teamLabel = showTeams ? ` · T${(s % 2) + 1}` : '';
      const sub = homeCount === 4 ? `Home!${teamLabel}` : `${homeCount}/4 home${teamLabel}`;
      const sp = lay.plates[s]!;
      drawSeatPlate(
        g,
        {
          name: v.names[s] ?? `P${s + 1}`,
          color: color.main,
          sub,
          active: !v.over && v.turn === s,
          out: homeCount === 4,
          badge: showTeams ? `T${(s % 2) + 1}` : undefined,
          bot: ctx.players[s]?.kind === 'bot',
        },
        sp.x,
        sp.y,
        lay.plateScale,
        PACHISI_THEME,
      );
    }

    // Draw cowrie dish + 6 cowrie shells
    const canThrowNow = canAct && !v.over && v.throwsLeft > 0;
    const cf = cowries.frame(now);
    const activeColor = PACHISI_COLORS[v.arms[v.turn]!]!;

    g.save();
    g.beginPath();
    g.arc(lay.trayX + 2, lay.trayY + 3, lay.trayR, 0, Math.PI * 2);
    g.fillStyle = 'rgba(0, 0, 0, 0.35)';
    g.fill();

    g.beginPath();
    g.arc(lay.trayX, lay.trayY, lay.trayR, 0, Math.PI * 2);
    g.fillStyle = '#2d0910';
    g.fill();
    g.lineWidth = canThrowNow && !cf.rolling ? 2.8 : 1.8;
    g.strokeStyle = canThrowNow && !cf.rolling ? '#facc15' : 'rgba(234, 179, 8, 0.65)';
    g.stroke();

    // Inner stitched dish circle
    g.beginPath();
    g.arc(lay.trayX, lay.trayY, lay.trayR * 0.84, 0, Math.PI * 2);
    g.setLineDash([3, 3]);
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(250, 204, 21, 0.35)';
    g.stroke();
    g.setLineDash([]);
    g.restore();

    const shellR = Math.max(5.5, lay.trayR * 0.21);
    const ringR = lay.trayR * 0.44;
    for (let i = 0; i < 6; i++) {
      const sh = cf.shells[i]!;
      const a = (i * Math.PI * 2) / 6 - Math.PI / 2;
      const sx = lay.trayX + Math.cos(a) * ringR + sh.offsetX * lay.trayR;
      const sy = lay.trayY + Math.sin(a) * ringR + sh.offsetY * lay.trayR;
      drawCowrie(g, sx, sy, shellR, sh.mouthUp, sh.angle, sh.scale);
    }

    // Score / prompt label around the cowrie tray
    if (canThrowNow && !cf.rolling) {
      pill(g, v.banked.length > 0 ? 'THROW AGAIN' : 'TAP TO THROW', lay.trayX, lay.trayY + lay.trayR + 13, {
        size: 11,
        bg: activeColor.dark,
        fg: '#fdf3dc',
        border: '#facc15',
      });
    } else if (v.lastRoll && !cf.rolling) {
      const r = v.lastRoll;
      const graceTag = isGraceThrow(v.settings, r.score) ? ' · GRACE' : r.score === 6 ? ' · +1' : '';
      drawText(g, `Rolled ${r.score}${graceTag}`, lay.trayX, lay.trayY + lay.trayR + 13, {
        size: 11.5,
        color: '#fde68a',
        outline: 'rgba(0,0,0,0.55)',
      });
    }

    // Draw banked throws as clickable chips
    drawnChips = [];
    if (v.banked.length > 0) {
      const chipH = 26;
      const gap = 6;
      const chipWidths = v.banked.map((val) => (val >= 10 ? 34 : 28));
      const totalW = chipWidths.reduce((a, b) => a + b, 0) + gap * (v.banked.length - 1);
      let cx = lay.chipsX - Math.min(totalW, lay.chipsMaxW) / 2;
      const cy = lay.chipsY - chipH / 2;

      if (!lay.landscape) {
        drawText(g, canAct ? 'Pick throw:' : 'Banked:', lay.chipsX, cy - 9, {
          size: 11,
          color: '#f3ead3',
          outline: 'rgba(0,0,0,0.45)',
        });
      }

      v.banked.forEach((val, idx) => {
        const cw = chipWidths[idx]!;
        if (cx + cw > lay.chipsX + lay.chipsMaxW / 2 + 12) return;
        const usable = legalPiecesForRoll(v, v.turn, val).length > 0;
        const selected = idx === selectedUseIdx && usable;
        const grace = isGraceThrow(v.settings, val);

        g.save();
        g.globalAlpha = usable ? 1 : 0.45;
        roundRect(g, cx, cy, cw, chipH, 13);
        g.fillStyle = selected ? '#eab308' : grace ? '#7c2d12' : '#3b0a13';
        g.fill();
        g.lineWidth = selected ? 2.2 : 1.3;
        g.strokeStyle = selected ? '#fef08a' : '#eab308';
        g.stroke();

        g.fillStyle = selected ? '#1f070c' : '#fdf3dc';
        g.font = `800 12px ${PACHISI_THEME.font}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(val), cx + cw / 2, cy + chipH / 2 + 0.5);
        g.restore();

        drawnChips.push({ use: idx, x: cx, y: cy, w: cw, h: chipH, usable });
        cx += cw + gap;
      });
    }

    motion.endFrame();
    const pulseRem = now < pulseUntil ? pulseUntil - now : 0;
    const waitMs = Math.max(cowries.remaining(now), motion.remaining(now), pulseRem);
    if (waitMs > 0) table.pc.animate(waitMs);
  };

  const table = new BoardTable(ctx.mount, draw, {
    theme: PACHISI_THEME,
    staticDraw: (g, w, h) => drawStaticBoard(g, w, h, view),
  });

  const doThrow = () => {
    if (!canAct || !view || view.over || view.throwsLeft <= 0) return;
    ctx.act({ t: 'throw' });
  };

  const doMove = (piece: number, use: number) => {
    if (!canAct || !view || view.over) return;
    ctx.sound('click');
    ctx.act({ t: 'move', piece, use });
  };

  const doPass = () => {
    if (!canAct || !view || view.over || view.throwsLeft > 0 || hasAnyLegalMove(view, view.turn)) return;
    ctx.sound('click');
    ctx.act({ t: 'pass' });
  };

  const updateBar = () => {
    const v = view;
    if (!v || !canAct || v.over) return table.bar.set([]);

    const btns = [];
    if (v.throwsLeft > 0) {
      btns.push({
        label: v.banked.length > 0 ? `Throw Again (${v.throwsLeft})` : 'Throw Cowries',
        primary: true,
        hint: 'Space / Enter',
        onClick: doThrow,
      });
    }

    if (v.banked.length > 0) {
      const legal = legalMovesFor(v, v.turn);
      if (legal.length === 0 && v.throwsLeft === 0) {
        btns.push({
          label: 'Pass Turn (No Move)',
          primary: true,
          hint: 'Space / Enter',
          onClick: doPass,
        });
      } else if (v.banked.length > 1) {
        v.banked.forEach((val, idx) => {
          const usable = legalPiecesForRoll(v, v.turn, val).length > 0;
          btns.push({
            label: idx === selectedUseIdx ? `[${val}]` : `${val}`,
            primary: v.throwsLeft === 0 && idx === selectedUseIdx,
            disabled: !usable,
            onClick: () => {
              selectedUseIdx = idx;
              updateBar();
              table.pc.redraw();
            },
          });
        });
      } else if (legal.length === 1) {
        const only = legal[0]!;
        btns.push({
          label: `Move (${only.roll})`,
          primary: v.throwsLeft === 0,
          hint: 'Space / Enter',
          onClick: () => doMove(only.piece, only.use),
        });
      }
    }

    table.bar.set(btns);
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view || view.over || !lastLayout) return;
    const p = table.pc.point(e);

    // Hit banked throw chips first
    for (const chip of drawnChips) {
      if (chip.usable && p.x >= chip.x && p.x <= chip.x + chip.w && p.y >= chip.y && p.y <= chip.y + chip.h) {
        selectedUseIdx = chip.use;
        ctx.sound('click');
        updateBar();
        table.pc.redraw();
        return;
      }
    }

    // Hit cowrie dish to throw
    if (view.throwsLeft > 0) {
      const dist = Math.hypot(p.x - lastLayout.trayX, p.y - lastLayout.trayY);
      if (dist <= lastLayout.trayR + 14) {
        doThrow();
        return;
      }
    }

    // Hit legal piece on board
    if (view.banked.length > 0) {
      let bestPiece: number | null = null;
      let bestDist = Infinity;
      const hitRadius = Math.max(lastLayout.grid.cell * 0.78, 22);
      for (const item of drawnLegalPieces) {
        const d = Math.hypot(p.x - item.pt.x, p.y - item.pt.y);
        if (d <= Math.max(hitRadius, item.r * 1.65) && d < bestDist) {
          bestDist = d;
          bestPiece = item.piece;
        }
      }
      if (bestPiece !== null) {
        doMove(bestPiece, selectedUseIdx);
        return;
      }

      // Or tap destination cell if uniquely matched
      const destMatches = drawnLegalPieces.filter((item) => {
        const c = boardCellPoint(lastLayout!.grid, item.destCell);
        return Math.hypot(p.x - c.x, p.y - c.y) <= lastLayout!.grid.cell * 0.7;
      });
      if (destMatches.length >= 1) {
        const firstPos = view.pieces[view.turn]![destMatches[0]!.piece]!;
        if (destMatches.every((m) => view!.pieces[view!.turn]![m.piece] === firstPos)) {
          doMove(destMatches[0]!.piece, selectedUseIdx);
        }
      }
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (!canAct || !view || view.over) return;
    const tag = (document.activeElement as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === ' ' || (e.key === 'Enter' && !e.defaultPrevented)) {
      e.preventDefault();
      if (view.throwsLeft > 0) {
        doThrow();
      } else {
        const legal = legalMovesFor(view, view.turn);
        if (legal.length === 0) doPass();
        else if (legal.length === 1) doMove(legal[0]!.piece, legal[0]!.use);
      }
    }
  };

  table.pc.canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('keydown', onKey);

  return {
    update(v, _viewer, act) {
      const sig = `${v.names.length}:${v.arms.join(',')}`;
      if (sig !== boardSig) {
        boardSig = sig;
        table.pc.invalidateStatic();
      }

      if (lastThrowSeq >= 0 && v.throwSeq > lastThrowSeq) {
        pendingRollAnim = true;
      } else if (lastThrowSeq < 0 || v.throwSeq < lastThrowSeq) {
        cowries.set(v.lastRoll?.shells ?? [1, 0, 1, 0, 1, 0]);
        pendingRollAnim = false;
      }

      if (lastMoveSeq >= 0 && v.moveSeq > lastMoveSeq) {
        pendingMoveAnim = true;
      } else if (lastMoveSeq < 0 || v.moveSeq < lastMoveSeq) {
        pendingMoveAnim = false;
        trackedHopKey = null;
      }

      syncSelectedUse(v);
      if (v.banked.length > 0 && act && !v.over && hasAnyLegalMove(v, v.turn)) {
        pulseUntil = performance.now() + 1300;
      } else {
        pulseUntil = 0;
      }

      view = v;
      canAct = act;
      lastThrowSeq = v.throwSeq;
      lastMoveSeq = v.moveSeq;
      updateBar();
      table.pc.animate(pulseUntil > 0 ? 1350 : 700);
      table.pc.redraw();
    },
    destroy() {
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      table.destroy();
    },
  };
}
