/**
 * Backgammon UI:
 * - Classic wooden board (WOOD theme) baked into TableCanvas's static layer.
 * - Largest square board fitting 360 px portrait phones to widescreen desktops.
 * - Drawn from the viewer's perspective (viewer's home board & bear-off tray at bottom-right).
 * - Checkers as drawDisc stacks (max 5 visible, "+n" badge over 5), animated via Motion.
 * - Two dice (DiceRoll) + doubling cube on the board; tap/drag checker -> legal destinations glow.
 * - Pip counts & match scores on seat plates; full ActionBar & keyboard shortcuts.
 */
import {
  BoardTable,
  DiceRoll,
  drawDie,
  drawDisc,
  drawRollPrompt,
  drawSeatPlate,
  drawText,
  hitDie,
  inRect,
  Motion,
  pill,
  roundRect,
  type Pt,
  WOOD,
} from '../../board';
import type { GameUI, Seat, UICtx } from '../types';
import {
  canDouble,
  isPlayComplete,
  legalDestinationsFrom,
  legalSources,
  pipCount,
} from './engine';
import { BAR, OFF, type BGAction, type BGSettings, type BGView } from './types';

// Classic wooden board & checker colours
const FRAME_OUTER = '#361e0f';
const FRAME_INLAY = '#b5883c';
const BED_DARK = '#2a1a10';
const BAR_WOOD = '#3f2414';
const TRAY_BG = '#21130b';
const PT_LIGHT = '#e4cda4';
const PT_DARK = '#7b2919';

const CHECKER_STYLE: readonly { fill: string; rim: string; text: string; plateColor: string }[] = [
  { fill: '#f6eedb', rim: '#7b6142', text: '#2b1b10', plateColor: '#d9a441' }, // Seat 0: Ivory
  { fill: '#b32722', rim: '#54120f', text: '#fdf6ec', plateColor: '#d9483b' }, // Seat 1: Crimson
];

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Layout {
  landscape: boolean;
  board: Rect; // outer wooden square
  inner: Rect; // inside frame
  ptW: number;
  ptH: number;
  barRect: Rect;
  topTray: Rect;
  botTray: Rect;
  topPlate: Pt;
  botPlate: Pt;
  plateScale: number;
  matchPill: Pt | null;
  diceCenter: Pt;
  dieSize: number;
  cubeCenter: Pt;
  cubeSize: number;
  checkerR: number;
}

function computeLayout(w: number, h: number): Layout {
  const landscape = w >= h * 1.12;
  let boardSize: number;
  let bx: number;
  let by: number;
  let topPlate: Pt;
  let botPlate: Pt;
  let plateScale: number;
  let matchPill: Pt | null = null;

  if (landscape) {
    const panelW = Math.max(170, Math.min(250, Math.round(w * 0.25)));
    const pad = 10;
    const availW = Math.max(120, w - panelW - pad * 2);
    const availH = Math.max(120, h - pad * 2);
    boardSize = Math.floor(Math.min(availW, availH));
    bx = Math.round(pad + (availW - boardSize) / 2);
    by = Math.round(pad + (availH - boardSize) / 2);

    const panelX = bx + boardSize + (w - (bx + boardSize)) / 2;
    plateScale = Math.max(0.75, Math.min(1.05, panelW / 195));
    topPlate = { x: panelX, y: by + 34 };
    botPlate = { x: panelX, y: by + boardSize - 34 };
    matchPill = { x: panelX, y: by + boardSize * 0.5 };
  } else {
    const topMargin = 48;
    const botMargin = 48;
    const pad = 6;
    const availW = Math.max(120, w - pad * 2);
    const availH = Math.max(120, h - topMargin - botMargin - pad * 2);
    boardSize = Math.floor(Math.min(availW, availH));
    bx = Math.round((w - boardSize) / 2);
    by = Math.round(topMargin + pad + (availH - boardSize) / 2);

    plateScale = Math.max(0.72, Math.min(0.95, w / 420));
    topPlate = { x: w / 2, y: Math.max(22, by / 2) };
    botPlate = { x: w / 2, y: Math.min(h - 22, by + boardSize + (h - (by + boardSize)) / 2) };
  }

  const frame = Math.max(7, Math.round(boardSize * 0.028));
  const inner: Rect = {
    x: bx + frame,
    y: by + frame,
    w: boardSize - frame * 2,
    h: boardSize - frame * 2,
  };

  // Horizontal division: 6 left pts + bar(1.15) + 6 right pts + tray(1.25) = 14.4 units
  const unit = inner.w / 14.4;
  const ptW = unit;
  const barW = unit * 1.15;
  const trayW = unit * 1.25;
  const ptH = inner.h * 0.41;

  const barRect: Rect = {
    x: inner.x + 6 * ptW,
    y: inner.y,
    w: barW,
    h: inner.h,
  };

  const trayX = inner.x + 12 * ptW + barW;
  const trayPad = Math.max(3, Math.round(unit * 0.14));
  const topTray: Rect = {
    x: trayX + trayPad,
    y: inner.y + trayPad,
    w: trayW - trayPad * 2,
    h: inner.h * 0.43,
  };
  const botTray: Rect = {
    x: trayX + trayPad,
    y: inner.y + inner.h - trayPad - inner.h * 0.43,
    w: trayW - trayPad * 2,
    h: inner.h * 0.43,
  };

  const checkerR = Math.min(ptW * 0.44, (ptH * 0.92) / 10);
  const dieSize = Math.max(24, Math.min(44, Math.round(inner.h * 0.11)));
  const diceCenter: Pt = {
    x: inner.x + 6 * ptW + barW + 3 * ptW,
    y: inner.y + inner.h * 0.5,
  };

  const cubeSize = Math.max(22, Math.min(36, Math.round(barW * 0.96)));
  const cubeCenter: Pt = {
    x: barRect.x + barRect.w / 2,
    y: inner.y + inner.h * 0.5,
  };

  return {
    landscape,
    board: { x: bx, y: by, w: boardSize, h: boardSize },
    inner,
    ptW,
    ptH,
    barRect,
    topTray,
    botTray,
    topPlate,
    botPlate,
    plateScale,
    matchPill,
    diceCenter,
    dieSize,
    cubeCenter,
    cubeSize,
    checkerR,
  };
}

/** Convert canonical point 1..24 to viewer-relative 1..24 (viewer's home is always 1..6 bottom-right). */
function toViewerPoint(canonPt: number, perspective: Seat): number {
  return perspective === 0 ? canonPt : 25 - canonPt;
}

function toCanonPoint(viewerPt: number, perspective: Seat): number {
  return perspective === 0 ? viewerPt : 25 - viewerPt;
}

/** Geometry of a viewer-relative point 1..24. */
function pointRect(lay: Layout, vp: number): { x: number; y: number; w: number; h: number; isTop: boolean; tipY: number; baseY: number } {
  const isTop = vp >= 13;
  const col = isTop ? vp - 13 : 12 - vp; // 0..11 left to right
  const x = lay.inner.x + col * lay.ptW + (col >= 6 ? lay.barRect.w : 0);
  const y = isTop ? lay.inner.y : lay.inner.y + lay.inner.h - lay.ptH;
  const baseY = isTop ? lay.inner.y : lay.inner.y + lay.inner.h;
  const tipY = isTop ? lay.inner.y + lay.ptH : lay.inner.y + lay.inner.h - lay.ptH;
  return { x, y, w: lay.ptW, h: lay.ptH, isTop, tipY, baseY };
}

/** Position of the `idx`-th visible checker (0..4) on viewer-relative point `vp`. */
function pointCheckerCenter(lay: Layout, vp: number, idx: number, totalOnPt: number): Pt {
  const pr = pointRect(lay, vp);
  const r = lay.checkerR;
  const cx = pr.x + pr.w / 2;
  const vis = Math.min(5, totalOnPt);
  const maxSpan = lay.ptH - r * 1.1;
  const step = vis > 1 ? Math.min(r * 2.02, (maxSpan - r) / (vis - 1)) : 0;
  const clampedIdx = Math.min(4, idx);
  const dir = pr.isTop ? 1 : -1;
  const cy = pr.baseY + dir * (r + 2 + clampedIdx * step);
  return { x: cx, y: cy };
}

function barCheckerCenter(lay: Layout, isBottomOwner: boolean, idx: number, total: number): Pt {
  const r = lay.checkerR * 0.92;
  const cx = lay.barRect.x + lay.barRect.w / 2;
  const dir = isBottomOwner ? 1 : -1;
  const baseOffset = lay.inner.h * 0.16;
  const vis = Math.min(5, total);
  const avail = lay.inner.h * 0.30;
  const step = vis > 1 ? Math.min(r * 1.85, avail / (vis - 1)) : 0;
  const clampedIdx = Math.min(4, idx);
  const cy = lay.inner.y + lay.inner.h * 0.5 + dir * (baseOffset + clampedIdx * step);
  return { x: cx, y: cy };
}

function trayCenter(lay: Layout, isBottomOwner: boolean): Pt {
  const tr = isBottomOwner ? lay.botTray : lay.topTray;
  return { x: tr.x + tr.w / 2, y: tr.y + tr.h / 2 };
}

function drawStaticBoard(g: CanvasRenderingContext2D, w: number, h: number): void {
  const lay = computeLayout(w, h);
  const { board, inner, barRect, topTray, botTray } = lay;

  g.save();
  // Outer drop shadow
  roundRect(g, board.x + 3, board.y + 5, board.w, board.h, 12);
  g.fillStyle = 'rgba(0, 0, 0, 0.36)';
  g.fill();

  // Outer walnut frame
  roundRect(g, board.x, board.y, board.w, board.h, 12);
  g.fillStyle = FRAME_OUTER;
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = FRAME_INLAY;
  g.stroke();

  // Inner playing bed
  roundRect(g, inner.x, inner.y, inner.w, inner.h, 5);
  g.fillStyle = BED_DARK;
  g.fill();

  // Subtle brass inner trim
  roundRect(g, inner.x, inner.y, inner.w, inner.h, 5);
  g.lineWidth = 1.2;
  g.strokeStyle = 'rgba(232, 182, 76, 0.35)';
  g.stroke();

  // 24 alternating tall triangles
  for (let vp = 1; vp <= 24; vp++) {
    const pr = pointRect(lay, vp);
    const isLight = vp % 2 === 0;
    g.beginPath();
    g.moveTo(pr.x + 0.6, pr.baseY);
    g.lineTo(pr.x + pr.w - 0.6, pr.baseY);
    g.lineTo(pr.x + pr.w / 2, pr.tipY);
    g.closePath();
    g.fillStyle = isLight ? PT_LIGHT : PT_DARK;
    g.fill();
    g.lineWidth = 0.8;
    g.strokeStyle = 'rgba(0, 0, 0, 0.25)';
    g.stroke();
  }

  // Central bar
  g.fillStyle = BAR_WOOD;
  g.fillRect(barRect.x, barRect.y, barRect.w, barRect.h);
  g.strokeStyle = 'rgba(232, 182, 76, 0.32)';
  g.lineWidth = 1;
  g.strokeRect(barRect.x + 0.5, barRect.y + 0.5, barRect.w - 1, barRect.h - 1);

  // Decorative brass hinges on the bar
  for (const hy of [inner.y + inner.h * 0.22, inner.y + inner.h * 0.78]) {
    const hw = Math.max(6, barRect.w * 0.55);
    const hh = Math.max(4, inner.h * 0.025);
    roundRect(g, barRect.x + (barRect.w - hw) / 2, hy - hh / 2, hw, hh, 2);
    g.fillStyle = FRAME_INLAY;
    g.fill();
  }

  // Right-side divider between points and bear-off trays
  const trayDivX = inner.x + 12 * lay.ptW + barRect.w;
  g.fillStyle = BAR_WOOD;
  g.fillRect(trayDivX - 2, inner.y, 4, inner.h);

  // Bear-off trays
  for (const tr of [topTray, botTray]) {
    roundRect(g, tr.x, tr.y, tr.w, tr.h, 5);
    g.fillStyle = TRAY_BG;
    g.fill();
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(232, 182, 76, 0.28)';
    g.stroke();
  }

  // Readable point numbers along inner edges when large enough so text stays >= 11 px
  const numFs = Math.round(lay.ptW * 0.38);
  if (numFs >= 11) {
    g.font = `700 ${numFs}px ${WOOD.font}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(246, 235, 216, 0.55)';
    for (let vp = 1; vp <= 24; vp++) {
      const pr = pointRect(lay, vp);
      const label = String(vp);
      const ty = pr.isTop ? inner.y + lay.ptH + numFs * 0.65 : inner.y + inner.h - lay.ptH - numFs * 0.65;
      g.fillText(label, pr.x + pr.w / 2, ty);
    }
  }

  g.restore();
}

function drawDoublingCube(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  value: number,
  highlight: boolean,
  dim: boolean,
): void {
  const half = size / 2;
  const r = size * 0.2;
  g.save();
  g.translate(cx, cy);

  // Drop shadow
  roundRect(g, -half + 1.5, -half + 2.5, size, size, r);
  g.fillStyle = 'rgba(0, 0, 0, 0.34)';
  g.fill();

  if (highlight) {
    roundRect(g, -half - 3.5, -half - 3.5, size + 7, size + 7, r + 2);
    g.strokeStyle = '#fbbf24';
    g.lineWidth = 2.5;
    g.stroke();
  }

  roundRect(g, -half, -half, size, size, r);
  g.fillStyle = '#f9f3e3';
  g.fill();
  g.lineWidth = 1.4;
  g.strokeStyle = '#7b6142';
  g.stroke();

  const shown = value === 1 ? '64' : String(value);
  const fs = Math.max(11, Math.round(size * (shown.length > 1 ? 0.44 : 0.52)));
  g.fillStyle = value === 1 ? '#5c4630' : '#9b1c1c';
  g.font = `800 ${fs}px ${WOOD.font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(shown, 0, 0.5);

  if (dim) {
    roundRect(g, -half, -half, size, size, r);
    g.fillStyle = 'rgba(20, 15, 10, 0.35)';
    g.fill();
  }

  g.restore();
}

function drawTrayChips(
  g: CanvasRenderingContext2D,
  tr: Rect,
  count: number,
  seat: Seat,
  isBottom: boolean,
): void {
  const style = CHECKER_STYLE[seat]!;
  if (count > 0) {
    const padX = Math.max(3, tr.w * 0.14);
    const chipW = tr.w - padX * 2;
    const chipH = Math.max(3.5, Math.min(7.5, (tr.h - 24) / 15));
    const gap = Math.max(1, chipH * 0.22);
    for (let i = 0; i < count; i++) {
      const cy = isBottom
        ? tr.y + tr.h - 4 - (i + 1) * chipH - i * gap
        : tr.y + 4 + i * (chipH + gap);
      roundRect(g, tr.x + padX, cy, chipW, chipH, 2);
      g.fillStyle = style.fill;
      g.fill();
      g.lineWidth = 0.8;
      g.strokeStyle = style.rim;
      g.stroke();
    }
  }
  const badgeFs = Math.max(11, Math.round(tr.w * 0.42));
  const labelY = isBottom ? tr.y + 10 : tr.y + tr.h - 10;
  drawText(g, String(count), tr.x + tr.w / 2, labelY, {
    size: badgeFs,
    color: count > 0 ? '#f6ebd8' : 'rgba(246, 235, 216, 0.4)',
    weight: 700,
    outline: 'rgba(0,0,0,0.65)',
  });
}

interface CheckerMap {
  points: number[][]; // 0..23 -> array of checker IDs (0..14)
  bar: [number[], number[]];
  off: [number[], number[]];
}

function buildCheckerMap(v: BGView): CheckerMap {
  const points: number[][] = Array.from({ length: 24 }, () => []);
  const bar: [number[], number[]] = [[], []];
  const off: [number[], number[]] = [[], []];
  let id0 = 0;
  let id1 = 0;
  for (let i = 0; i < 24; i++) {
    const c = v.board[i]!;
    if (c > 0) {
      for (let k = 0; k < c; k++) points[i]!.push(id0++);
    } else if (c < 0) {
      for (let k = 0; k < -c; k++) points[i]!.push(id1++);
    }
  }
  for (let k = 0; k < v.bar[0]!; k++) bar[0].push(id0++);
  for (let k = 0; k < v.bar[1]!; k++) bar[1].push(id1++);
  for (let k = 0; k < v.off[0]!; k++) off[0].push(id0++);
  for (let k = 0; k < v.off[1]!; k++) off[1].push(id1++);
  return { points, bar, off };
}

function mapMatchesView(map: CheckerMap, v: BGView): boolean {
  if (map.bar[0].length !== v.bar[0] || map.bar[1].length !== v.bar[1]) return false;
  if (map.off[0].length !== v.off[0] || map.off[1].length !== v.off[1]) return false;
  for (let i = 0; i < 24; i++) {
    const c = v.board[i]!;
    const arr = map.points[i]!;
    if (arr.length !== Math.abs(c)) return false;
    // Check ownership consistency if non-empty
    if (c !== 0 && map.points[i]!.length > 0) {
      // IDs are 0..14 per seat, stored without seat tag, so verify by checking against view sign via previous or rebuild on mismatch
    }
  }
  return true;
}

export function createUI(ctx: UICtx<BGAction, BGSettings>): GameUI<BGView> {
  let view: BGView | null = null;
  let canAct = false;
  let manualFlip = false;
  let lastPersp: Seat = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : 0;

  let selectedFrom: number | null = null;
  let dragFrom: number | null = null;
  let dragging = false;
  let dragStartPt: Pt = { x: 0, y: 0 };
  let dragPt: Pt = { x: 0, y: 0 };

  let lastRollSeq = -1;
  let lastMoveSeq = -1;
  let lastGameNum = -1;
  let checkerMap: CheckerMap | null = null;
  let lastLayout: Layout | null = null;

  const motion = new Motion(220);
  const dieAnim0 = new DiceRoll(1, 560);
  const dieAnim1 = new DiceRoll(2, 560);

  const getPerspective = (): Seat => {
    const base: Seat = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : 0;
    return manualFlip ? ((1 - base) as Seat) : base;
  };

  const getDicePositions = (lay: Layout, v: BGView, persp: Seat): [Pt, Pt] => {
    const activeIsBottom = v.turn === persp;
    const tableCenterX = activeIsBottom
      ? lay.inner.x + 6 * lay.ptW + lay.barRect.w + 3 * lay.ptW
      : lay.inner.x + 3 * lay.ptW;
    const gap = lay.dieSize * 0.68;
    return [
      { x: tableCenterX - gap, y: lay.diceCenter.y },
      { x: tableCenterX + gap, y: lay.diceCenter.y },
    ];
  };

  const getCubePos = (lay: Layout, v: BGView, persp: Seat): Pt => {
    if (v.cubeOwner === null) {
      return { x: lay.cubeCenter.x, y: lay.cubeCenter.y };
    }
    const ownerIsBottom = v.cubeOwner === persp;
    if (v.phase === 'cubeOffer') {
      return {
        x: lay.inner.x + (ownerIsBottom ? 3 * lay.ptW : 6 * lay.ptW + lay.barRect.w + 3 * lay.ptW),
        y: lay.cubeCenter.y,
      };
    }
    const offset = lay.inner.h * 0.085;
    return {
      x: lay.cubeCenter.x,
      y: lay.cubeCenter.y + (ownerIsBottom ? offset : -offset),
    };
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const persp = getPerspective();
    if (persp !== lastPersp) {
      lastPersp = persp;
      table.pc.invalidateStatic();
    }

    const lay = computeLayout(w, h);
    lastLayout = lay;

    const topSeat: Seat = (1 - persp) as Seat;
    const botSeat: Seat = persp;

    // 1. Highlight last move (subtle glow on origin & destination)
    if (v.lastMove && !v.lastMove.undo) {
      const m = v.lastMove;
      for (const pt of [m.from, m.to]) {
        if (pt >= 1 && pt <= 24) {
          const pr = pointRect(lay, toViewerPoint(pt, persp));
          g.save();
          g.beginPath();
          g.moveTo(pr.x + 1, pr.baseY);
          g.lineTo(pr.x + pr.w - 1, pr.baseY);
          g.lineTo(pr.x + pr.w / 2, pr.tipY);
          g.closePath();
          g.fillStyle = 'rgba(250, 204, 21, 0.2)';
          g.fill();
          g.restore();
        }
      }
    }

    // 2. Legal source & destination glows
    const sources = canAct && v.phase === 'move' ? legalSources(v) : [];
    const dests = canAct && v.phase === 'move' && selectedFrom !== null ? legalDestinationsFrom(v, selectedFrom) : [];

    if (selectedFrom !== null && selectedFrom >= 1 && selectedFrom <= 24) {
      const pr = pointRect(lay, toViewerPoint(selectedFrom, persp));
      g.save();
      g.beginPath();
      g.moveTo(pr.x + 1, pr.baseY);
      g.lineTo(pr.x + pr.w - 1, pr.baseY);
      g.lineTo(pr.x + pr.w / 2, pr.tipY);
      g.closePath();
      g.fillStyle = 'rgba(245, 158, 11, 0.34)';
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = '#fbbf24';
      g.stroke();
      g.restore();
    } else if (selectedFrom === BAR) {
      g.save();
      roundRect(g, lay.barRect.x + 2, lay.inner.y + lay.inner.h * 0.56, lay.barRect.w - 4, lay.inner.h * 0.42, 4);
      g.strokeStyle = '#fbbf24';
      g.lineWidth = 2;
      g.stroke();
      g.restore();
    }

    for (const d of dests) {
      if (d === OFF) {
        const tr = lay.botTray;
        g.save();
        roundRect(g, tr.x - 2, tr.y - 2, tr.w + 4, tr.h + 4, 6);
        g.fillStyle = 'rgba(34, 197, 94, 0.28)';
        g.fill();
        g.lineWidth = 2.5;
        g.strokeStyle = '#4ade80';
        g.stroke();
        drawText(g, 'OFF', tr.x + tr.w / 2, tr.y + tr.h / 2, {
          size: Math.max(11, Math.round(tr.w * 0.36)),
          color: '#bbf7d0',
          weight: 800,
        });
        g.restore();
      } else {
        const pr = pointRect(lay, toViewerPoint(d, persp));
        g.save();
        g.beginPath();
        g.moveTo(pr.x + 1, pr.baseY);
        g.lineTo(pr.x + pr.w - 1, pr.baseY);
        g.lineTo(pr.x + pr.w / 2, pr.tipY);
        g.closePath();
        g.fillStyle = 'rgba(34, 197, 94, 0.32)';
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = '#4ade80';
        g.stroke();

        // Target dot near landing spot
        const occ = Math.abs(v.board[d - 1]!);
        const dotPos = pointCheckerCenter(lay, toViewerPoint(d, persp), Math.min(4, occ), Math.min(5, occ + 1));
        g.beginPath();
        g.arc(dotPos.x, dotPos.y, Math.max(4, lay.checkerR * 0.4), 0, Math.PI * 2);
        g.fillStyle = 'rgba(74, 222, 128, 0.85)';
        g.fill();
        g.lineWidth = 1.5;
        g.strokeStyle = '#ffffff';
        g.stroke();
        g.restore();
      }
    }

    // 3. Draw bear-off trays
    drawTrayChips(g, lay.topTray, v.off[topSeat]!, topSeat, false);
    drawTrayChips(g, lay.botTray, v.off[botSeat]!, botSeat, true);

    // 4. Draw checkers on points & bar with Motion
    if (!checkerMap || !mapMatchesView(checkerMap, v)) {
      checkerMap = buildCheckerMap(v);
    }

    const r = lay.checkerR;
    const drawDiscWithBadge = (
      cx: number,
      cy: number,
      rad: number,
      seat: Seat,
      selected: boolean,
      extraCount: number,
      playableHint: boolean,
    ) => {
      const st = CHECKER_STYLE[seat]!;
      drawDisc(g, cx, cy, rad, st.fill, st.rim, { selected, rings: true });
      if (playableHint && !selected) {
        g.save();
        g.beginPath();
        g.arc(cx, cy, rad * 1.04, 0, Math.PI * 2);
        g.strokeStyle = 'rgba(251, 191, 36, 0.72)';
        g.lineWidth = 1.8;
        g.stroke();
        g.restore();
      }
      if (extraCount > 0) {
        const fs = Math.max(11, Math.round(rad * 0.92));
        drawText(g, `+${extraCount}`, cx, cy + 0.5, {
          size: fs,
          color: st.text,
          weight: 800,
          outline: null,
        });
      }
    };

    // Pass A: non-selected/non-dragged checkers
    let draggedInfo: { seat: Seat; rad: number } | null = null;
    for (let cp = 1; cp <= 24; cp++) {
      const val = v.board[cp - 1]!;
      if (val === 0) continue;
      const seat: Seat = val > 0 ? 0 : 1;
      const cnt = Math.abs(val);
      const ids = checkerMap.points[cp - 1]!;
      const vp = toViewerPoint(cp, persp);
      const isSourceSelected = selectedFrom === cp;
      const canSelectHere = canAct && v.phase === 'move' && seat === v.turn && sources.includes(cp);

      for (let i = 0; i < cnt; i++) {
        const id = ids[i] ?? i;
        const key = `c:${seat}:${id}`;
        const tgt = pointCheckerCenter(lay, vp, i, cnt);
        const pos = motion.at(key, tgt, now);
        const isTopChecker = i === cnt - 1;
        if (dragging && dragFrom === cp && isTopChecker) {
          draggedInfo = { seat, rad: r };
          continue;
        }
        // Only draw up to 5 visible discs (any >5 collapse smoothly into the 5th disc slot)
        if (i < 4 || isTopChecker) {
          drawDiscWithBadge(
            pos.x,
            pos.y,
            r,
            seat,
            isSourceSelected && isTopChecker,
            isTopChecker && cnt > 5 ? cnt - 5 : 0,
            isTopChecker && canSelectHere && selectedFrom === null,
          );
        }
      }
    }

    // Bar checkers
    for (const seat of [0, 1] as const) {
      const cnt = v.bar[seat]!;
      if (cnt === 0) continue;
      const isBot = seat === persp;
      const ids = checkerMap.bar[seat];
      const isSourceSelected = selectedFrom === BAR && seat === v.turn;
      const canSelectBar = canAct && v.phase === 'move' && seat === v.turn && sources.includes(BAR);

      for (let i = 0; i < cnt; i++) {
        const id = ids[i] ?? i;
        const key = `c:${seat}:${id}`;
        const tgt = barCheckerCenter(lay, isBot, i, cnt);
        const pos = motion.at(key, tgt, now);
        const isTopChecker = i === cnt - 1;
        if (dragging && dragFrom === BAR && seat === v.turn && isTopChecker) {
          draggedInfo = { seat, rad: r * 0.92 };
          continue;
        }
        if (i < 4 || isTopChecker) {
          drawDiscWithBadge(
            pos.x,
            pos.y,
            r * 0.92,
            seat,
            isSourceSelected && isTopChecker,
            isTopChecker && cnt > 5 ? cnt - 5 : 0,
            isTopChecker && canSelectBar && selectedFrom === null,
          );
        }
      }
    }

    // Keep off-board checker keys parked at tray so future undo/new game glides smoothly
    for (const seat of [0, 1] as const) {
      const ids = checkerMap.off[seat];
      const tgt = trayCenter(lay, seat === persp);
      for (const id of ids) {
        motion.at(`c:${seat}:${id}`, tgt, now);
      }
    }

    // Draw dragged checker on top
    if (dragging && draggedInfo) {
      drawDiscWithBadge(dragPt.x, dragPt.y, draggedInfo.rad * 1.08, draggedInfo.seat, true, 0, false);
    }

    // 5. Draw Doubling Cube (when cube setting is enabled)
    if (v.settings.cube) {
      const cp = getCubePos(lay, v, persp);
      const viewerCanDbl = canAct && canDouble(v, v.turn);
      const sz = v.phase === 'cubeOffer' ? lay.cubeSize * 1.2 : lay.cubeSize;
      const dispVal = v.phase === 'cubeOffer' ? v.cubeValue * 2 : v.cubeValue;
      drawDoublingCube(g, cp.x, cp.y, sz, dispVal, viewerCanDbl || v.phase === 'cubeOffer', v.isCrawford);
    }

    // 6. Draw Dice
    const [dPos0, dPos1] = getDicePositions(lay, v, persp);
    const df0 = dieAnim0.frame(now);
    const df1 = dieAnim1.frame(now);
    const isRollTurn = canAct && v.phase === 'roll';
    const isDoubles = v.diceRolled[0] === v.diceRolled[1];
    let dim0 = false;
    let dim1 = false;
    if (v.phase === 'move') {
      if (isDoubles) {
        dim0 = v.diceLeft.length < 2;
        dim1 = v.diceLeft.length < 1;
      } else {
        dim0 = !v.diceLeft.includes(v.diceRolled[0]);
        dim1 = !v.diceLeft.includes(v.diceRolled[1]);
      }
    } else if (v.phase === 'roll') {
      dim0 = !isRollTurn;
      dim1 = !isRollTurn;
    }

    const activeAccent = CHECKER_STYLE[v.turn]!.fill;
    const pipCol = v.turn === 0 ? '#1e293b' : '#fdfcf7';
    const dieBodyCol = v.turn === 0 ? '#fdfcf7' : '#991b1b';
    const dieBorder = v.turn === 0 ? 'rgba(15, 23, 42, 0.35)' : 'rgba(255, 230, 210, 0.45)';

    drawDie(g, df0.face, dPos0.x, dPos0.y + df0.offsetY * lay.dieSize, lay.dieSize, {
      color: dieBodyCol,
      pipColor: v.turn === 0 && df0.face === 1 ? '#dc2626' : pipCol,
      borderColor: dieBorder,
      tilt: df0.tilt,
      scale: df0.scale,
      highlight: isRollTurn && !df0.rolling ? activeAccent : null,
      dim: dim0 && !df0.rolling,
    });
    drawDie(g, df1.face, dPos1.x, dPos1.y + df1.offsetY * lay.dieSize, lay.dieSize, {
      color: dieBodyCol,
      pipColor: v.turn === 0 && df1.face === 1 ? '#dc2626' : pipCol,
      borderColor: dieBorder,
      tilt: df1.tilt,
      scale: df1.scale,
      highlight: isRollTurn && !df1.rolling ? activeAccent : null,
      dim: dim1 && !df1.rolling,
    });

    if (isRollTurn && !df0.rolling && !df1.rolling) {
      const midX = (dPos0.x + dPos1.x) / 2;
      drawRollPrompt(g, midX, lay.diceCenter.y, lay.dieSize, 'TAP TO ROLL', '#f6ebd8');
    } else if (v.phase === 'move' && isDoubles && v.diceLeft.length > 0 && !df0.rolling) {
      const midX = (dPos0.x + dPos1.x) / 2;
      pill(g, `×${v.diceLeft.length}`, midX, lay.diceCenter.y + lay.dieSize * 0.5 + 10, {
        size: 11,
        bg: 'rgba(24, 13, 7, 0.88)',
        fg: '#fbbf24',
        border: 'rgba(251, 191, 36, 0.5)',
      });
    }

    // 7. Draw Seat Plates with Pip Counts & Match Scores
    const drawPlate = (seat: Seat, pos: Pt) => {
      const pips = pipCount(v.board, v.bar, seat);
      const scorePart = v.targetScore > 1 ? ` · ${v.scores[seat]}/${v.targetScore} pts` : '';
      const sub = `${pips} pips${scorePart}`;
      drawSeatPlate(
        g,
        {
          name: v.names[seat] ?? `P${seat + 1}`,
          color: CHECKER_STYLE[seat]!.plateColor,
          sub,
          active: !v.over && v.turn === seat,
          badge: v.cubeOwner === seat ? `${v.cubeValue}×` : undefined,
          bot: ctx.players[seat]?.kind === 'bot',
        },
        pos.x,
        pos.y,
        lay.plateScale,
        WOOD,
      );
    };

    drawPlate(topSeat, lay.topPlate);
    drawPlate(botSeat, lay.botPlate);

    // Match info pill in landscape panel
    if (lay.matchPill) {
      const parts: string[] = [];
      if (v.targetScore > 1) parts.push(`Match to ${v.targetScore} · Game ${v.gameNumber}`);
      else parts.push('Single game');
      if (v.isCrawford) parts.push('Crawford');
      else if (v.settings.cube) parts.push(`Cube ${v.cubeValue}`);
      pill(g, parts.join(' · '), lay.matchPill.x, lay.matchPill.y, {
        size: 11,
        bg: WOOD.plateBg,
        fg: WOOD.plateSub,
        border: WOOD.plateBorder,
      });
    }

    motion.endFrame();
    const waitMs = Math.max(dieAnim0.remaining(now), dieAnim1.remaining(now), motion.remaining(now));
    if (waitMs > 0) table.pc.animate(waitMs);
  };

  const table = new BoardTable(ctx.mount, draw, {
    theme: WOOD,
    staticDraw: (g, w, h) => drawStaticBoard(g, w, h),
  });

  const doRoll = () => {
    if (!canAct || !view || view.over || view.phase !== 'roll') return;
    ctx.act({ t: 'roll' });
  };

  const doEndTurn = () => {
    if (!canAct || !view || view.over || view.phase !== 'move') return;
    if (!isPlayComplete(view)) return;
    ctx.act({ t: 'endTurn' });
  };

  const doUndo = () => {
    if (!canAct || !view || view.over || view.phase !== 'move' || !view.canUndo) return;
    selectedFrom = null;
    ctx.act({ t: 'undoMove' });
  };

  const updateBar = () => {
    const v = view;
    if (!v) return table.bar.set([]);
    const buttons: Parameters<typeof table.bar.set>[0] = [];

    if (canAct && !v.over) {
      if (v.phase === 'roll') {
        buttons.push({ label: 'Roll Dice', primary: true, hint: 'Space / Enter', onClick: doRoll });
        if (canDouble(v, v.turn)) {
          buttons.push({
            label: `Double to ${v.cubeValue * 2}`,
            onClick: () => ctx.act({ t: 'double' }),
          });
        }
      } else if (v.phase === 'cubeOffer') {
        buttons.push({
          label: `Take (${v.cubeValue * 2})`,
          primary: true,
          onClick: () => ctx.act({ t: 'take' }),
        });
        buttons.push({
          label: `Drop (-${v.cubeValue})`,
          danger: true,
          onClick: () => ctx.act({ t: 'drop' }),
        });
      } else if (v.phase === 'move') {
        if (v.canUndo) {
          buttons.push({ label: 'Undo', hint: 'Z / Backspace', onClick: doUndo });
        }
        if (isPlayComplete(v)) {
          buttons.push({ label: 'End Turn', primary: true, hint: 'Space / Enter', onClick: doEndTurn });
        }
      }
    }

    if (ctx.localSeats.length !== 1) {
      buttons.push({
        label: 'Flip',
        onClick: () => {
          manualFlip = !manualFlip;
          selectedFrom = null;
          table.pc.invalidateStatic();
          table.pc.redraw();
        },
      });
    }

    table.bar.set(buttons);
  };

  const hitTarget = (p: Pt): number | null => {
    if (!lastLayout || !view) return null;
    const persp = getPerspective();
    const lay = lastLayout;

    // Bear-off tray (bottom tray is always viewer's bear-off)
    if (inRect(p, lay.botTray.x - 4, lay.botTray.y - 4, lay.botTray.w + 8, lay.botTray.h + 8)) {
      return OFF;
    }

    // Bar
    if (inRect(p, lay.barRect.x - 2, lay.barRect.y, lay.barRect.w + 4, lay.barRect.h)) {
      return BAR;
    }

    // 24 points
    for (let vp = 1; vp <= 24; vp++) {
      const pr = pointRect(lay, vp);
      if (inRect(p, pr.x, pr.y, pr.w, pr.h)) {
        return toCanonPoint(vp, persp);
      }
    }
    return null;
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view || view.over || !lastLayout) return;
    const p = table.pc.point(e);
    const persp = getPerspective();

    if (view.phase === 'roll') {
      const [d0, d1] = getDicePositions(lastLayout, view, persp);
      if (
        hitDie(d0.x, d0.y, lastLayout.dieSize, p, 10) ||
        hitDie(d1.x, d1.y, lastLayout.dieSize, p, 10)
      ) {
        doRoll();
        return;
      }
      if (canDouble(view, view.turn)) {
        const cp = getCubePos(lastLayout, view, persp);
        if (hitDie(cp.x, cp.y, lastLayout.cubeSize, p, 8)) {
          ctx.act({ t: 'double' });
          return;
        }
      }
      return;
    }

    if (view.phase !== 'move') return;

    const hit = hitTarget(p);
    if (hit === null) {
      selectedFrom = null;
      table.pc.redraw();
      return;
    }

    const sources = legalSources(view);

    // If a checker is already selected and user tapped a legal destination, move!
    if (selectedFrom !== null) {
      const dests = legalDestinationsFrom(view, selectedFrom);
      if (dests.includes(hit)) {
        const from = selectedFrom;
        selectedFrom = null;
        ctx.act({ t: 'move', from, to: hit });
        return;
      }
      if (hit === selectedFrom) {
        selectedFrom = null;
        table.pc.redraw();
        return;
      }
    }

    // Otherwise check if tapped point is a legal source
    if (sources.includes(hit)) {
      selectedFrom = hit;
      dragFrom = hit;
      dragging = false;
      dragStartPt = p;
      dragPt = p;
      ctx.sound('click');
      table.pc.redraw();
    } else {
      selectedFrom = null;
      table.pc.redraw();
    }
  };

  const onMove = (e: PointerEvent) => {
    if (dragFrom === null || !view || !canAct) return;
    const p = table.pc.point(e);
    if (!dragging && Math.hypot(p.x - dragStartPt.x, p.y - dragStartPt.y) > 8) {
      dragging = true;
    }
    if (dragging) {
      dragPt = p;
      table.pc.redraw();
    }
  };

  const onUp = (e: PointerEvent) => {
    if (dragFrom === null) return;
    const wasDragging = dragging;
    const from = dragFrom;
    dragFrom = null;
    dragging = false;

    if (wasDragging && view && canAct && view.phase === 'move') {
      const p = table.pc.point(e);
      const hit = hitTarget(p);
      if (hit !== null && legalDestinationsFrom(view, from).includes(hit)) {
        selectedFrom = null;
        ctx.act({ t: 'move', from, to: hit });
        return;
      }
      table.pc.redraw();
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (!canAct || !view || view.over) return;
    const tag = (document.activeElement as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === ' ' || (e.key === 'Enter' && !e.defaultPrevented)) {
      if (view.phase === 'roll') {
        e.preventDefault();
        doRoll();
      } else if (view.phase === 'move' && isPlayComplete(view)) {
        e.preventDefault();
        doEndTurn();
      }
    } else if ((e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') && view.phase === 'move' && view.canUndo) {
      e.preventDefault();
      doUndo();
    } else if (e.key === 'Escape' && selectedFrom !== null) {
      e.preventDefault();
      selectedFrom = null;
      table.pc.redraw();
    }
  };

  table.pc.canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('keydown', onKey);

  return {
    update(v, _viewer, act) {
      const now = performance.now();

      // Resync or apply single-step checker map update for smooth Motion gliding
      if (!checkerMap || lastGameNum !== v.gameNumber || lastMoveSeq < 0 || v.moveSeq < lastMoveSeq) {
        checkerMap = buildCheckerMap(v);
      } else if (v.moveSeq === lastMoveSeq + 1 && v.lastMove && checkerMap) {
        const m = v.lastMove;
        const srcArr = m.from === BAR ? checkerMap.bar[m.seat] : m.from === OFF ? checkerMap.off[m.seat] : checkerMap.points[m.from - 1]!;
        const dstArr = m.to === BAR ? checkerMap.bar[m.seat] : m.to === OFF ? checkerMap.off[m.seat] : checkerMap.points[m.to - 1]!;
        const id = srcArr.pop();
        if (id !== undefined) {
          dstArr.push(id);
          if (m.hit && m.to >= 1 && m.to <= 24) {
            // Note: on a hit, the previous occupant was popped from `m.to` (actually it's still at index 0 before our push!)
            // Wait: if `dstArr` had 1 opponent checker before we pushed `id`, it's at index 0!
            if (dstArr.length >= 2) {
              const hitId = dstArr.shift()!;
              checkerMap.bar[1 - m.seat]!.push(hitId);
            }
          }
          if (!mapMatchesView(checkerMap, v)) {
            checkerMap = buildCheckerMap(v);
          }
        } else {
          checkerMap = buildCheckerMap(v);
        }
      } else if (v.moveSeq !== lastMoveSeq) {
        checkerMap = buildCheckerMap(v);
      }

      // Dice roll animation & sounds
      if (v.rollSeq > lastRollSeq) {
        if (lastRollSeq >= 0 || v.lastRoll?.opening) {
          dieAnim0.start(v.diceRolled[0], now, 560);
          dieAnim1.start(v.diceRolled[1], now, 560);
          if (lastRollSeq >= 0) ctx.sound('dice');
        } else {
          dieAnim0.set(v.diceRolled[0]);
          dieAnim1.set(v.diceRolled[1]);
        }
      }

      if (lastMoveSeq >= 0 && v.moveSeq > lastMoveSeq && v.lastMove) {
        if (v.lastMove.hit) ctx.sound('capture');
        else if (v.lastMove.to === OFF) ctx.sound('claim');
        else ctx.sound('chip');
      }

      view = v;
      canAct = act;
      lastRollSeq = v.rollSeq;
      lastMoveSeq = v.moveSeq;
      lastGameNum = v.gameNumber;
      selectedFrom = null;
      dragFrom = null;
      dragging = false;

      updateBar();
      table.pc.animate(600);
      table.pc.redraw();
    },
    destroy() {
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('keydown', onKey);
      table.destroy();
    },
  };
}
