/**
 * Chess UI:
 * - WOOD theme: warm walnut table, maple/walnut 8×8 board with inlaid border & rank/file labels in the static layer.
 * - Staunton silhouettes cached per quantized device-pixel size via offscreen canvases.
 * - Tap-to-move and pointer drag-and-drop, legal-move dots/rings, last-move & check highlights, on-board promotion picker.
 * - Responsive from 360px portrait phones to wide desktops; player plates show clocks, captured pieces & material diff.
 * - Compact scrollable SAN move strip above the ActionBar (Resign, Offer draw, Undo vs bots, Flip board).
 */
import {
  BoardTable,
  Motion,
  WOOD,
  cellCenter,
  cellRect,
  drawHighlight,
  drawText,
  fitSquareGrid,
  hitGrid,
  inRect,
  roundRect,
  type Pt,
  type SquareGrid,
} from '../../board';
import type { GameUI, Seat, UICtx } from '../types';
import { formatClock, legalMovesForView, materialScore } from './engine';
import { drawChessPiece } from './pieces';
import {
  BK,
  FILES,
  PIECE_MATERIAL,
  PT_BISHOP,
  PT_KNIGHT,
  PT_QUEEN,
  PT_ROOK,
  WK,
  makePiece,
  moveCaptured,
  moveFrom,
  movePromo,
  moveTo,
  pieceColorIdx,
  pieceType,
  sqToName,
} from './types';
import type { ChessAction, ChessSettings, ChessView, PromoPiece } from './types';

const LIGHT_SQ = '#efd8b4';
const DARK_SQ = '#8f5b34';
const FRAME_DARK = '#3b2111';
const FRAME_INLAY = '#c99b49';

const PROMO_TYPES: readonly { pt: number; ch: PromoPiece }[] = [
  { pt: PT_QUEEN, ch: 'q' },
  { pt: PT_ROOK, ch: 'r' },
  { pt: PT_BISHOP, ch: 'b' },
  { pt: PT_KNIGHT, ch: 'n' },
];

const CHESS_CSS = `
.chess-moves-strip {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  min-height: 30px;
  overflow-x: auto;
  overflow-y: hidden;
  white-space: nowrap;
  background: rgba(24, 13, 7, 0.72);
  border-top: 1px solid rgba(232, 182, 76, 0.22);
  color: #f6ebd8;
  font-size: 12px;
  scrollbar-width: thin;
}
.chess-moves-empty {
  color: #cbb89d;
  font-style: italic;
}
.chess-move-pair {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-right: 6px;
}
.chess-move-num {
  color: #cbb89d;
  font-weight: 600;
}
.chess-san {
  padding: 1px 5px;
  border-radius: 5px;
  font-weight: 600;
}
.chess-san.latest {
  background: rgba(232, 182, 76, 0.28);
  color: #fde68a;
}
`;

interface PlateBox {
  x: number;
  y: number;
  w: number;
  h: number;
  capX: number;
  capY: number;
  capMaxW: number;
  capAlign: 'left' | 'right';
}

interface Layout {
  landscape: boolean;
  grid: SquareGrid;
  framePad: number;
  topPlate: PlateBox;
  bottomPlate: PlateBox;
  statusPos: Pt | null;
}

function sqToCell(sq: number, flipped: boolean): { col: number; row: number } {
  const f = sq & 7;
  const r = sq >> 3;
  return flipped ? { col: 7 - f, row: r } : { col: f, row: 7 - r };
}

function cellToSq(col: number, row: number, flipped: boolean): number {
  const f = flipped ? 7 - col : col;
  const r = flipped ? row : 7 - row;
  return (r << 3) | f;
}

function computeLayout(w: number, h: number): Layout {
  const landscape = w >= h * 1.06;
  if (landscape) {
    const panelW = Math.max(190, Math.min(270, Math.round(w * 0.28)));
    const grid = fitSquareGrid(w, h, 8, { right: panelW }, 18);
    const framePad = Math.max(11, Math.min(18, Math.round(grid.cell * 0.24)));
    const px = grid.x + grid.size + framePad + 12;
    const pw = Math.max(150, w - px - 10);
    const ph = 42;
    const topY = Math.max(14, grid.y);
    const botY = Math.min(h - ph - 34, grid.y + grid.size - ph);

    return {
      landscape,
      grid,
      framePad,
      topPlate: {
        x: px,
        y: topY,
        w: pw,
        h: ph,
        capX: px + 4,
        capY: topY + ph + 16,
        capMaxW: pw - 8,
        capAlign: 'left',
      },
      bottomPlate: {
        x: px,
        y: botY,
        w: pw,
        h: ph,
        capX: px + 4,
        capY: botY - 16,
        capMaxW: pw - 8,
        capAlign: 'left',
      },
      statusPos: { x: px + pw / 2, y: (topY + ph + botY) / 2 },
    };
  }

  const bandH = Math.max(46, Math.min(54, Math.round(h * 0.1)));
  const grid = fitSquareGrid(w, h, 8, { top: bandH, bottom: bandH }, 15);
  const framePad = Math.max(10, Math.min(16, Math.round(grid.cell * 0.25)));
  const outerLeft = Math.max(6, grid.x - framePad);
  const outerRight = Math.min(w - 6, grid.x + grid.size + framePad);
  const spanW = outerRight - outerLeft;
  const plateW = Math.min(184, Math.max(134, Math.round(spanW * 0.52)));
  const plateH = 38;
  const topCenterY = Math.max(24, (grid.y - framePad) / 2);
  const botCenterY = Math.min(h - 24, grid.y + grid.size + framePad + (h - (grid.y + grid.size + framePad)) / 2);

  return {
    landscape,
    grid,
    framePad,
    topPlate: {
      x: outerLeft,
      y: topCenterY - plateH / 2,
      w: plateW,
      h: plateH,
      capX: outerLeft + plateW + 8,
      capY: topCenterY,
      capMaxW: Math.max(40, outerRight - (outerLeft + plateW + 8)),
      capAlign: 'left',
    },
    bottomPlate: {
      x: outerLeft,
      y: botCenterY - plateH / 2,
      w: plateW,
      h: plateH,
      capX: outerLeft + plateW + 8,
      capY: botCenterY,
      capMaxW: Math.max(40, outerRight - (outerLeft + plateW + 8)),
      capAlign: 'left',
    },
    statusPos: null,
  };
}

function drawStaticBoard(g: CanvasRenderingContext2D, w: number, h: number, flipped: boolean): void {
  const { grid, framePad } = computeLayout(w, h);
  const fx = grid.x - framePad;
  const fy = grid.y - framePad;
  const fw = grid.size + framePad * 2;

  g.save();
  // Soft drop shadow under wooden board
  roundRect(g, fx + 3, fy + 5, fw, fw, 10);
  g.fillStyle = 'rgba(0, 0, 0, 0.36)';
  g.fill();

  // Outer walnut bezel
  roundRect(g, fx, fy, fw, fw, 9);
  g.fillStyle = FRAME_DARK;
  g.fill();
  g.lineWidth = 1.5;
  g.strokeStyle = 'rgba(232, 182, 76, 0.42)';
  g.stroke();

  // Thin inlaid gold border around playing squares
  roundRect(g, grid.x - 2, grid.y - 2, grid.size + 4, grid.size + 4, 3);
  g.lineWidth = 1.5;
  g.strokeStyle = FRAME_INLAY;
  g.stroke();

  // 64 Maple and Walnut squares
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const r = cellRect(grid, col, row);
      const isLight = (row + col) % 2 === 0;
      g.fillStyle = isLight ? LIGHT_SQ : DARK_SQ;
      g.fillRect(r.x, r.y, r.w + 0.5, r.h + 0.5);
    }
  }

  // Rank & file labels along the bezel (>= 11px)
  const labelFs = Math.max(11, Math.min(13, Math.round(framePad * 0.78)));
  g.fillStyle = 'rgba(239, 216, 180, 0.84)';
  g.font = `700 ${labelFs}px ${WOOD.font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  for (let i = 0; i < 8; i++) {
    const fileLabel = FILES[flipped ? 7 - i : i]!;
    const cx = grid.x + (i + 0.5) * grid.cell;
    g.fillText(fileLabel, cx, grid.y + grid.size + framePad * 0.54);

    const rankLabel = String(flipped ? i + 1 : 8 - i);
    const cy = grid.y + (i + 0.5) * grid.cell;
    g.fillText(rankLabel, grid.x - framePad * 0.52, cy);
  }

  g.restore();
}

function drawChessPlate(
  g: CanvasRenderingContext2D,
  box: PlateBox,
  opts: {
    name: string;
    isWhite: boolean;
    active: boolean;
    bot: boolean;
    clockMs: number | null;
    captured: number[];
    matLead: number;
    dpr: number;
  },
): void {
  g.save();

  // Active turn halo
  if (opts.active) {
    roundRect(g, box.x - 3, box.y - 3, box.w + 6, box.h + 6, 13);
    g.fillStyle = 'rgba(232, 182, 76, 0.25)';
    g.fill();
  }

  roundRect(g, box.x, box.y, box.w, box.h, 10);
  g.fillStyle = WOOD.plateBg;
  g.fill();
  g.lineWidth = opts.active ? 2 : 1.2;
  g.strokeStyle = opts.active ? WOOD.accent : WOOD.plateBorder;
  g.stroke();

  const cy = box.y + box.h / 2;
  const avR = Math.min(13, box.h * 0.34);
  const avX = box.x + 8 + avR;

  // White/Black swatch circle
  g.beginPath();
  g.arc(avX, cy, avR, 0, Math.PI * 2);
  g.fillStyle = opts.isWhite ? '#f7eed7' : '#221c18';
  g.fill();
  g.lineWidth = 1.5;
  g.strokeStyle = opts.isWhite ? '#3b2414' : '#d6c6a8';
  g.stroke();

  g.fillStyle = opts.isWhite ? '#221c18' : '#f7eed7';
  g.font = `700 ${Math.max(11, Math.round(avR * 1.15))}px ${WOOD.font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(opts.isWhite ? '♔' : '♚', avX, cy + 0.5);

  // Clock pill on right side of plate
  let clockReserve = 8;
  if (opts.clockMs !== null) {
    const low = opts.active && opts.clockMs < 20_000;
    const clkStr = formatClock(opts.clockMs);
    const clkFs = Math.max(12, Math.min(14, Math.round(box.h * 0.35)));
    g.font = `700 ${clkFs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const clkW = Math.max(46, g.measureText(clkStr).width + 12);
    const clkH = Math.max(22, box.h - 12);
    const clkX = box.x + box.w - clkW - 6;
    const clkY = cy - clkH / 2;
    roundRect(g, clkX, clkY, clkW, clkH, 6);
    g.fillStyle = low ? 'rgba(185, 28, 28, 0.88)' : opts.active ? 'rgba(232, 182, 76, 0.2)' : 'rgba(255, 255, 255, 0.08)';
    g.fill();
    if (opts.active && !low) {
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(232, 182, 76, 0.55)';
      g.stroke();
    }
    g.fillStyle = low ? '#ffffff' : opts.active ? '#fde68a' : WOOD.plateInk;
    g.textAlign = 'center';
    g.fillText(clkStr, clkX + clkW / 2, cy + 0.5);
    clockReserve = clkW + 12;
  }

  // Player name
  const nameX = avX + avR + 7;
  const maxNameW = Math.max(30, box.w - (nameX - box.x) - clockReserve);
  const nameFs = Math.max(11.5, Math.min(13.5, box.h * 0.34));
  g.fillStyle = WOOD.plateInk;
  g.font = `700 ${nameFs}px ${WOOD.font}`;
  g.textAlign = 'left';
  const label = opts.bot ? `${opts.name} 🤖` : opts.name;
  g.fillText(label, nameX, cy + 0.5, maxNameW);

  // Captured pieces & material difference beside plate
  const sortedCaps = opts.captured
    .slice()
    .sort((a, b) => PIECE_MATERIAL[pieceType(b)]! - PIECE_MATERIAL[pieceType(a)]!);
  const leadText = opts.matLead > 0 ? `+${opts.matLead}` : '';
  const leadW = leadText ? 26 : 0;
  const capSize = 18;
  const count = sortedCaps.length;
  if (count > 0 || leadText) {
    const availForCaps = Math.max(20, box.capMaxW - leadW);
    const step = count <= 1 ? capSize : Math.min(capSize * 0.72, (availForCaps - capSize) / (count - 1));
    let curX = box.capX + capSize * 0.45;
    for (let i = 0; i < count; i++) {
      drawChessPiece(g, sortedCaps[i]!, curX, box.capY, capSize, opts.dpr);
      curX += step;
    }
    if (leadText) {
      const lx = count > 0 ? curX + 4 : box.capX + 2;
      g.fillStyle = WOOD.accent;
      g.font = `800 12px ${WOOD.font}`;
      g.textAlign = 'left';
      g.fillText(leadText, lx, box.capY + 0.5);
    }
  }

  g.restore();
}

interface PromoPopup {
  from: number;
  to: number;
  colorIdx: 0 | 1;
}

interface PromoRect {
  x: number;
  y: number;
  w: number;
  h: number;
  itemSize: number;
  items: { ch: PromoPiece; piece: number; x: number; y: number; s: number }[];
}

function computePromoRect(grid: SquareGrid, promo: PromoPopup, flipped: boolean): PromoRect {
  const { col, row } = sqToCell(promo.to, flipped);
  const itemSize = Math.max(36, Math.min(54, Math.round(grid.cell * 0.94)));
  const pad = 6;
  const w = itemSize * 4 + pad * 2;
  const h = itemSize + pad * 2;
  const cellC = cellCenter(grid, col, row);
  const x = Math.max(grid.x + 2, Math.min(grid.x + grid.size - w - 2, cellC.x - w / 2));
  const preferAbove = row >= 4;
  const y = preferAbove
    ? Math.max(grid.y + 2, cellC.y - grid.cell * 0.5 - h - 4)
    : Math.min(grid.y + grid.size - h - 2, cellC.y + grid.cell * 0.5 + 4);
  const items = PROMO_TYPES.map((p, idx) => ({
    ch: p.ch,
    piece: makePiece(promo.colorIdx, p.pt),
    x: x + pad + idx * itemSize,
    y: y + pad,
    s: itemSize,
  }));
  return { x, y, w, h, itemSize, items };
}

export function createUI(ctx: UICtx<ChessAction, ChessSettings>): GameUI<ChessView> {
  let view: ChessView | null = null;
  let canAct = false;
  let viewerSeat: Seat | null = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null;
  let manualFlip = false;
  let lastFlipped = false;

  let legalMoves: number[] = [];
  let selectedSq: number | null = null;
  let pendingPromo: PromoPopup | null = null;

  // Drag state
  let dragSq: number | null = null;
  let dragging = false;
  let dragStartPt: Pt = { x: 0, y: 0 };
  let dragPt: Pt = { x: 0, y: 0 };
  let skipAnimForMoveCount = -1;

  // Resign confirmation state
  let resignArmed = false;
  let resignTimer: ReturnType<typeof setTimeout> | null = null;

  let lastMoves = -1;
  let lastLayout: Layout | null = null;

  const motion = new Motion(170);

  const isFlipped = (v: ChessView | null): boolean => {
    if (!v) return manualFlip;
    const pSeat = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : viewerSeat;
    const autoFlip = v.settings.flip && pSeat !== null && pSeat !== v.whiteSeat;
    return autoFlip !== manualFlip;
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const flipped = isFlipped(v);
    if (flipped !== lastFlipped) {
      lastFlipped = flipped;
      table.pc.invalidateStatic();
    }

    const lay = computeLayout(w, h);
    lastLayout = lay;
    const { grid } = lay;
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;

    // Last-move highlights
    if (v.lastMove) {
      const cFrom = sqToCell(v.lastMove.from, flipped);
      const rFrom = cellRect(grid, cFrom.col, cFrom.row);
      drawHighlight(g, rFrom.x, rFrom.y, rFrom.w, rFrom.h, 'last');

      const cTo = sqToCell(v.lastMove.to, flipped);
      const rTo = cellRect(grid, cTo.col, cTo.row);
      drawHighlight(g, rTo.x, rTo.y, rTo.w, rTo.h, 'last');
    }

    // Selected square highlight
    if (selectedSq !== null) {
      const cSel = sqToCell(selectedSq, flipped);
      const rSel = cellRect(grid, cSel.col, cSel.row);
      drawHighlight(g, rSel.x, rSel.y, rSel.w, rSel.h, 'select');
    }

    // King in check red glow
    if (v.inCheck) {
      const targetKing = v.turn === 'w' ? WK : BK;
      const kSq = v.board.indexOf(targetKing);
      if (kSq >= 0) {
        const ck = sqToCell(kSq, flipped);
        const kc = cellCenter(grid, ck.col, ck.row);
        const grad = g.createRadialGradient(kc.x, kc.y, grid.cell * 0.08, kc.x, kc.y, grid.cell * 0.55);
        grad.addColorStop(0, 'rgba(220, 38, 38, 0.78)');
        grad.addColorStop(0.65, 'rgba(220, 38, 38, 0.34)');
        grad.addColorStop(1, 'rgba(220, 38, 38, 0)');
        g.fillStyle = grad;
        const kr = cellRect(grid, ck.col, ck.row);
        g.fillRect(kr.x, kr.y, kr.w, kr.h);
      }
    }

    // Legal move hints (dots for empty squares, rings for captures)
    if (v.settings.showHints && selectedSq !== null && canAct && v.drawOffer === null) {
      const targets = new Map<number, boolean>();
      for (const m of legalMoves) {
        if (moveFrom(m) === selectedSq) {
          targets.set(moveTo(m), moveCaptured(m) !== 0);
        }
      }
      for (const [toSq, isCap] of targets) {
        const tc = sqToCell(toSq, flipped);
        const tcPt = cellCenter(grid, tc.col, tc.row);
        g.save();
        if (isCap) {
          g.beginPath();
          g.arc(tcPt.x, tcPt.y, grid.cell * 0.43, 0, Math.PI * 2);
          g.lineWidth = Math.max(2.5, grid.cell * 0.075);
          g.strokeStyle = 'rgba(21, 128, 61, 0.72)';
          g.stroke();
        } else {
          g.beginPath();
          g.arc(tcPt.x, tcPt.y, grid.cell * 0.15, 0, Math.PI * 2);
          g.fillStyle = 'rgba(21, 128, 61, 0.46)';
          g.fill();
        }
        g.restore();
      }
    }

    // Draw pieces (with glide animation on lastMove)
    const pieceSize = grid.cell * 0.88;
    const hideDragOrigin = dragging && dragSq !== null ? dragSq : -1;
    let draggedPiece = 0;

    for (let sq = 0; sq < 64; sq++) {
      const p = v.board[sq]!;
      if (p === 0) continue;
      if (sq === hideDragOrigin) {
        draggedPiece = p;
        continue;
      }
      const { col, row } = sqToCell(sq, flipped);
      const tgt = cellCenter(grid, col, row);
      const key = `sq:${sq}:${p}`;
      const pos = motion.at(key, tgt, now);
      drawChessPiece(g, p, pos.x, pos.y, pieceSize, dpr);
    }

    if (draggedPiece !== 0) {
      drawChessPiece(g, draggedPiece, dragPt.x, dragPt.y - 4, pieceSize * 1.12, dpr);
    }

    // Promotion picker overlay
    if (pendingPromo) {
      const pr = computePromoRect(grid, pendingPromo, flipped);
      g.save();
      roundRect(g, pr.x - 2, pr.y - 2, pr.w + 4, pr.h + 4, 12);
      g.fillStyle = 'rgba(0, 0, 0, 0.4)';
      g.fill();
      roundRect(g, pr.x, pr.y, pr.w, pr.h, 10);
      g.fillStyle = '#2b180d';
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = WOOD.accent;
      g.stroke();
      for (const item of pr.items) {
        roundRect(g, item.x + 2, item.y + 2, item.s - 4, item.s - 4, 7);
        g.fillStyle = LIGHT_SQ;
        g.fill();
        drawChessPiece(g, item.piece, item.x + item.s / 2, item.y + item.s / 2, item.s * 0.86, dpr);
      }
      g.restore();
    }

    // Draw player plates (top = Black when !flipped, White when flipped; bottom = opposite)
    const [wMat, bMat] = materialScore(v.board);
    const matDiff = wMat - bMat;

    const topIsWhite = flipped;
    const botIsWhite = !flipped;

    const renderPlate = (box: PlateBox, isWhite: boolean) => {
      const colorIdx = isWhite ? 0 : 1;
      const seat = isWhite ? v.whiteSeat : 1 - v.whiteSeat;
      const active = !v.over && (v.drawOffer !== null ? seat === 1 - v.drawOffer : (v.turn === 'w') === isWhite);
      const matLead = isWhite ? matDiff : -matDiff;
      drawChessPlate(g, box, {
        name: v.names[seat] ?? (isWhite ? 'White' : 'Black'),
        isWhite,
        active,
        bot: v.botSeats[seat] ?? false,
        clockMs: v.clock ? v.clock.ms[colorIdx]! : null,
        captured: v.captured[colorIdx]!,
        matLead,
        dpr,
      });
    };

    renderPlate(lay.topPlate, topIsWhite);
    renderPlate(lay.bottomPlate, botIsWhite);

    if (lay.statusPos) {
      let msg = '';
      if (v.over) {
        msg = v.endReason === 'checkmate' && v.winner !== null ? `${v.names[v.winner]} wins!` : 'Game over';
      } else if (v.drawOffer !== null) {
        msg = `${v.names[v.drawOffer]} offered a draw`;
      } else if (v.inCheck) {
        msg = 'Check!';
      }
      if (msg) {
        drawText(g, msg, lay.statusPos.x, lay.statusPos.y, {
          size: 13,
          color: v.inCheck ? '#fca5a5' : WOOD.accent,
          outline: 'rgba(0,0,0,0.65)',
          maxWidth: lay.topPlate.w,
        });
      }
    }

    motion.endFrame();
    if (motion.busy(now)) table.pc.animate(motion.remaining(now));
  };

  const table = new BoardTable(ctx.mount, draw, {
    theme: WOOD,
    staticDraw: (g, w, h) => drawStaticBoard(g, w, h, isFlipped(view)),
  });

  // Inject scoped CSS + scrollable SAN move strip directly above the ActionBar
  const styleEl = document.createElement('style');
  styleEl.textContent = CHESS_CSS;
  const movesStrip = document.createElement('div');
  movesStrip.className = 'chess-moves-strip';
  movesStrip.setAttribute('aria-label', 'Move history');
  table.wrap.insertBefore(styleEl, table.bar.el);
  table.wrap.insertBefore(movesStrip, table.bar.el);

  const renderMovesStrip = (v: ChessView) => {
    if (v.sanHistory.length === 0) {
      movesStrip.innerHTML = '<span class="chess-moves-empty">No moves yet</span>';
      return;
    }
    const frag = document.createDocumentFragment();
    const total = v.sanHistory.length;
    for (let i = 0; i < total; i += 2) {
      const pair = document.createElement('span');
      pair.className = 'chess-move-pair';
      const num = document.createElement('span');
      num.className = 'chess-move-num';
      num.textContent = `${i / 2 + 1}.`;
      pair.append(num);

      const wSan = document.createElement('span');
      wSan.className = `chess-san${i === total - 1 ? ' latest' : ''}`;
      wSan.textContent = v.sanHistory[i]!;
      pair.append(wSan);

      if (i + 1 < total) {
        const bSan = document.createElement('span');
        bSan.className = `chess-san${i + 1 === total - 1 ? ' latest' : ''}`;
        bSan.textContent = v.sanHistory[i + 1]!;
        pair.append(bSan);
      }
      frag.append(pair);
    }
    movesStrip.replaceChildren(frag);
    movesStrip.scrollLeft = movesStrip.scrollWidth;
  };

  const clearResignArm = () => {
    resignArmed = false;
    if (resignTimer) {
      clearTimeout(resignTimer);
      resignTimer = null;
    }
  };

  const updateBar = () => {
    const v = view;
    if (!v) return table.bar.set([]);

    // Incoming draw offer awaiting our response
    if (!v.over && v.drawOffer !== null && canAct) {
      return table.bar.set([
        {
          label: 'Accept Draw',
          primary: true,
          onClick: () => ctx.act({ t: 'acceptDraw' }),
        },
        {
          label: 'Decline',
          danger: true,
          onClick: () => ctx.act({ t: 'declineDraw' }),
        },
        {
          label: 'Flip',
          onClick: () => {
            manualFlip = !manualFlip;
            table.pc.invalidateStatic();
          },
        },
      ]);
    }

    const vsBot = v.botSeats[0] !== v.botSeats[1];
    const buttons = [
      {
        label: resignArmed ? 'Confirm Resign?' : 'Resign',
        danger: true,
        disabled: !canAct || v.over,
        onClick: () => {
          if (!resignArmed) {
            resignArmed = true;
            updateBar();
            resignTimer = setTimeout(() => {
              resignArmed = false;
              updateBar();
            }, 3000);
          } else {
            clearResignArm();
            ctx.act({ t: 'resign' });
          }
        },
      },
      {
        label: 'Offer Draw',
        disabled: !canAct || v.over || v.drawOffer !== null,
        onClick: () => {
          clearResignArm();
          ctx.act({ t: 'offerDraw' });
        },
      },
    ];

    if (vsBot) {
      buttons.push({
        label: 'Undo',
        disabled: !canAct || !v.canUndo,
        onClick: () => {
          clearResignArm();
          ctx.act({ t: 'undo' });
        },
      });
    }

    buttons.push({
      label: 'Flip',
      disabled: false,
      onClick: () => {
        manualFlip = !manualFlip;
        table.pc.invalidateStatic();
      },
    });

    table.bar.set(buttons);
  };

  const submitMove = (fromSq: number, toSq: number, promo?: PromoPiece, fromDrag = false) => {
    if (!view) return;
    if (fromDrag) skipAnimForMoveCount = view.moves + 1;
    selectedSq = null;
    pendingPromo = null;
    clearResignArm();
    ctx.act(
      promo
        ? { t: 'move', from: sqToName(fromSq), to: sqToName(toSq), promo }
        : { t: 'move', from: sqToName(fromSq), to: sqToName(toSq) },
    );
  };

  const tryMoveOrPromo = (fromSq: number, toSq: number, fromDrag = false): boolean => {
    const matching = legalMoves.filter((m) => moveFrom(m) === fromSq && moveTo(m) === toSq);
    if (matching.length === 0) return false;
    if (matching.some((m) => movePromo(m) !== 0)) {
      pendingPromo = { from: fromSq, to: toSq, colorIdx: view?.turn === 'b' ? 1 : 0 };
      selectedSq = fromSq;
      table.pc.redraw();
      return true;
    }
    submitMove(fromSq, toSq, undefined, fromDrag);
    return true;
  };

  const onDown = (e: PointerEvent) => {
    if (!view || !lastLayout) return;
    const pt = table.pc.point(e);
    const flipped = isFlipped(view);

    // Handle active promotion picker first
    if (pendingPromo) {
      const pr = computePromoRect(lastLayout.grid, pendingPromo, flipped);
      for (const item of pr.items) {
        if (inRect(pt, item.x, item.y, item.s, item.s)) {
          submitMove(pendingPromo.from, pendingPromo.to, item.ch);
          return;
        }
      }
      pendingPromo = null;
      selectedSq = null;
      table.pc.redraw();
      return;
    }

    if (!canAct || view.over || view.drawOffer !== null) return;
    const hit = hitGrid(lastLayout.grid, pt);
    if (!hit) {
      selectedSq = null;
      table.pc.redraw();
      return;
    }

    const sq = cellToSq(hit.col, hit.row, flipped);
    clearResignArm();

    // If a piece is already selected and tapped square is a legal target, execute move
    if (selectedSq !== null && selectedSq !== sq) {
      if (tryMoveOrPromo(selectedSq, sq, false)) return;
    }

    // Select own piece & initiate potential drag
    const p = view.board[sq]!;
    const turnColorIdx = view.turn === 'w' ? 0 : 1;
    if (p !== 0 && pieceColorIdx(p) === turnColorIdx) {
      selectedSq = sq;
      dragSq = sq;
      dragging = false;
      dragStartPt = pt;
      dragPt = pt;
      try {
        table.pc.canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }
      table.pc.redraw();
    } else {
      selectedSq = null;
      table.pc.redraw();
    }
  };

  const onMove = (e: PointerEvent) => {
    if (dragSq === null || !view) return;
    const pt = table.pc.point(e);
    if (!dragging && Math.hypot(pt.x - dragStartPt.x, pt.y - dragStartPt.y) > 6) {
      dragging = true;
    }
    dragPt = pt;
    if (dragging) table.pc.redraw();
  };

  const onUp = (e: PointerEvent) => {
    if (dragSq === null) return;
    const fromSq = dragSq;
    const wasDragging = dragging;
    dragSq = null;
    dragging = false;
    try {
      if (table.pc.canvas.hasPointerCapture(e.pointerId)) {
        table.pc.canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    if (wasDragging && view && lastLayout && canAct) {
      const pt = table.pc.point(e);
      const hit = hitGrid(lastLayout.grid, pt);
      if (hit) {
        const toSq = cellToSq(hit.col, hit.row, isFlipped(view));
        if (toSq !== fromSq && tryMoveOrPromo(fromSq, toSq, true)) {
          return;
        }
      }
    }
    table.pc.redraw();
  };

  const onCancel = () => {
    dragSq = null;
    dragging = false;
    table.pc.redraw();
  };

  table.pc.canvas.addEventListener('pointerdown', onDown);
  table.pc.canvas.addEventListener('pointermove', onMove);
  table.pc.canvas.addEventListener('pointerup', onUp);
  table.pc.canvas.addEventListener('pointercancel', onCancel);

  return {
    update(v, viewer, act) {
      if (ctx.localSeats.length === 1) {
        viewerSeat = ctx.localSeats[0]!;
      } else if (viewer !== null) {
        viewerSeat = viewer;
      }

      const flipped = isFlipped(v);
      if (flipped !== lastFlipped) {
        lastFlipped = flipped;
        table.pc.invalidateStatic();
      }

      // Trigger glide animation and move/capture sound on new move
      if (lastMoves >= 0 && v.moves === lastMoves + 1 && v.lastMove) {
        const lm = v.lastMove;
        if (lm.captured !== 0) ctx.sound('capture');
        else if (v.inCheck) ctx.sound('claim');
        else ctx.sound('knock');

        if (lastLayout && skipAnimForMoveCount !== v.moves) {
          const cFrom = sqToCell(lm.from, flipped);
          const fromPt = cellCenter(lastLayout.grid, cFrom.col, cFrom.row);
          const destPiece = v.board[lm.to]!;
          motion.from(`sq:${lm.to}:${destPiece}`, fromPt);

          if (lm.castle) {
            const isW = lm.piece <= 6;
            const rFrom = lm.castle === 'K' ? (isW ? 7 : 63) : isW ? 0 : 56;
            const rTo = lm.castle === 'K' ? (isW ? 5 : 61) : isW ? 3 : 59;
            const rPiece = v.board[rTo]!;
            const crFrom = sqToCell(rFrom, flipped);
            motion.from(`sq:${rTo}:${rPiece}`, cellCenter(lastLayout.grid, crFrom.col, crFrom.row));
          }
          table.pc.animate(200);
        }
      } else if (lastMoves >= 0 && v.moves < lastMoves) {
        // Undo or rematch
        selectedSq = null;
        pendingPromo = null;
        ctx.sound('click');
      }

      skipAnimForMoveCount = -1;
      view = v;
      canAct = act;
      lastMoves = v.moves;
      legalMoves = act ? legalMovesForView(v) : [];
      selectedSq = null;
      pendingPromo = null;
      clearResignArm();

      renderMovesStrip(v);
      updateBar();
      table.pc.redraw();
    },
    destroy() {
      clearResignArm();
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.pc.canvas.removeEventListener('pointermove', onMove);
      table.pc.canvas.removeEventListener('pointerup', onUp);
      table.pc.canvas.removeEventListener('pointercancel', onCancel);
      table.destroy();
    },
  };
}
