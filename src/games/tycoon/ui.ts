/**
 * Tycoon UI:
 * - Custom coastal-chart Canvas 2D board (11 squares per side, static layer) + animated dual dice,
 *   hopping pawns, houses/hotels on colour bands, centre card/auction/log, and responsive seat plates.
 * - Fits 360px portrait phones (board fills width, plates & actions below) to wide desktops.
 * - DOM popups for Deed inspection/actions, Properties Manager, and Trade composer/response.
 */
import {
  BoardTable,
  DiceRoll,
  Motion,
  drawDie,
  drawHighlight,
  drawPawn,
  drawSeatPlate,
  drawText,
  hitDie,
  pill,
  roundRect,
  seatColor,
  UI_FONT,
  type PathPoint,
  type Pt,
  type Theme,
} from '../../board';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import {
  BOARD,
  GROUPS,
  LOCKUP_FINE,
  LOCKUP_SQ,
  OWNABLE_SQUARES,
  boardInnerRect,
  getCard,
  hitBoardSquare,
  squareCenter,
  squareRect,
  type SideEdge,
} from './board';
import {
  calcRent,
  canBuild,
  canMortgage,
  canSellHouse,
  canTradeProp,
  canUnmortgage,
  ownsGroup,
  unmortgageCost,
  type TycoonAction,
  type TycoonSettings,
  type TycoonView,
} from './engine';

const TYCOON_THEME: Theme = {
  name: 'tycoon-coastal',
  ink: '#0f172a',
  dimInk: '#475569',
  accent: '#d97706',
  plateBg: 'rgba(255, 255, 255, 0.94)',
  plateBorder: 'rgba(15, 23, 42, 0.2)',
  plateInk: '#0f172a',
  plateSub: '#b45309',
  font: UI_FONT,
  barBg: 'linear-gradient(rgba(219,232,240,0), rgba(196,216,229,0.95) 30%)',
  bg(ctx, w, h) {
    const g = ctx.createRadialGradient(w * 0.5, h * 0.42, Math.min(w, h) * 0.08, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
    g.addColorStop(0, '#f4f8fb');
    g.addColorStop(0.55, '#e2edf4');
    g.addColorStop(1, '#cadbe7');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Subtle nautical chart grid lines
    ctx.save();
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.045)';
    ctx.lineWidth = 1;
    const step = 48;
    for (let x = step / 2; x < w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = step / 2; y < h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.restore();
  },
};

const TYCOON_CSS = `
.tyc-overlay {
  position: fixed; inset: 0; z-index: 42;
  background: rgba(15, 23, 42, 0.58);
  display: flex; align-items: center; justify-content: center;
  padding: 12px;
}
.tyc-card {
  width: min(440px, 100%); max-height: 86dvh; overflow-y: auto;
  background: #ffffff; color: #0f172a; border-radius: 16px;
  border: 1px solid rgba(15, 23, 42, 0.18);
  box-shadow: 0 22px 54px rgba(15, 23, 42, 0.42);
  display: flex; flex-direction: column;
}
.tyc-card-head {
  padding: 14px 16px; color: #ffffff; display: flex; align-items: center; justify-content: space-between; gap: 10px;
  border-radius: 15px 15px 0 0;
}
.tyc-card-head h3 { margin: 0; font-size: 1.15rem; font-family: ${UI_FONT}; }
.tyc-close {
  width: 32px; height: 32px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.45);
  background: rgba(0,0,0,0.2); color: #fff; font-size: 1.15rem; line-height: 1;
}
.tyc-card-body { padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; font-size: 0.94rem; }
.tyc-meta { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 0.88rem; color: #475569; }
.tyc-pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 999px; background: #f1f5f9; color: #0f172a; font-weight: 700; font-size: 0.82rem; }
.tyc-dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; flex: none; }
.tyc-rent-table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
.tyc-rent-table td { padding: 5px 4px; border-bottom: 1px solid #e2e8f0; }
.tyc-rent-table td:last-child { text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; }
.tyc-rent-table tr.active td { background: #fef3c7; color: #92400e; font-weight: 700; }
.tyc-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; padding: 12px 16px; border-top: 1px solid #e2e8f0; background: #f8fafc; border-radius: 0 0 15px 15px; }
.tyc-actions .btn { min-height: 38px; padding: 6px 12px; font-size: 0.9rem; background: #1e293b; color: #f8fafc; border-color: #334155; }
.tyc-actions .btn.primary { background: #d97706; color: #fff; border-color: transparent; }
.tyc-actions .btn.danger { background: #dc2626; color: #fff; border-color: transparent; }
.tyc-prop-list { display: flex; flex-direction: column; gap: 6px; max-height: 50dvh; overflow-y: auto; }
.tyc-prop-row {
  display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 10px;
  border: 1px solid #e2e8f0; background: #f8fafc; cursor: pointer; text-align: left; color: #0f172a;
}
.tyc-prop-row:hover { border-color: #d97706; background: #fffbeb; }
.tyc-prop-band { width: 10px; height: 24px; border-radius: 4px; flex: none; }
.tyc-prop-name { font-weight: 700; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tyc-prop-sub { font-size: 0.82rem; color: #475569; font-weight: 600; }
.tyc-trade-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
@media (max-width: 440px) { .tyc-trade-cols { grid-template-columns: 1fr; } }
.tyc-trade-box { border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px; background: #f8fafc; display: flex; flex-direction: column; gap: 8px; }
.tyc-trade-box h4 { margin: 0; font-size: 0.92rem; color: #0f172a; }
.tyc-input { width: 100%; min-height: 36px; padding: 6px 8px; border-radius: 8px; border: 1px solid #94a3b8; background: #fff; color: #0f172a; font-size: 0.95rem; }
.tyc-check-list { display: flex; flex-direction: column; gap: 4px; max-height: 150px; overflow-y: auto; }
.tyc-check-item { display: flex; align-items: center; gap: 6px; font-size: 0.86rem; padding: 4px 6px; border-radius: 6px; background: #fff; border: 1px solid #e2e8f0; cursor: pointer; }
`;

interface Layout {
  landscape: boolean;
  bx: number;
  by: number;
  size: number;
  plates: { x: number; y: number }[];
  plateScale: number;
}

function computeLayout(w: number, h: number, nPlayers: number): Layout {
  const landscape = w >= h * 1.12;
  if (landscape) {
    const panelW = Math.max(176, Math.min(268, Math.round(w * 0.27)));
    const pad = 10;
    const availW = Math.max(180, w - panelW - pad * 2);
    const availH = Math.max(180, h - pad * 2);
    const size = Math.floor(Math.min(availW, availH));
    const bx = Math.round(pad + (availW - size) / 2);
    const by = Math.round(pad + (availH - size) / 2);
    const panelX = bx + size + (w - bx - size) / 2;
    const topY = by + 8;
    const step = Math.max(44, Math.min(68, (size - 16) / Math.max(1, nPlayers)));
    const plateScale = Math.min(1, panelW / 185, step / 46);
    const plates = Array.from({ length: nPlayers }, (_, i) => ({
      x: panelX,
      y: topY + step * (i + 0.5),
    }));
    return { landscape, bx, by, size, plates, plateScale: Math.max(0.7, plateScale) };
  }

  // Portrait: board fills width; player plates sit neatly below board.
  const cols = nPlayers <= 3 ? nPlayers : Math.ceil(nPlayers / 2);
  const rows = nPlayers <= 3 ? 1 : 2;
  const minPlatesH = rows === 1 ? 52 : 96;
  const pad = 6;
  const availW = Math.max(180, w - pad * 2);
  const availH = Math.max(180, h - minPlatesH - pad * 2);
  const size = Math.floor(Math.min(availW, availH));
  const bx = Math.round((w - size) / 2);
  const by = pad;

  const platesTop = by + size + 6;
  const platesH = Math.max(minPlatesH, h - platesTop - 4);
  const rowH = platesH / rows;
  const colW = (w - 8) / Math.max(1, cols);
  const plateScale = Math.max(0.68, Math.min(0.96, colW / 138, rowH / 46));
  const plates = Array.from({ length: nPlayers }, (_, i) => {
    const r = Math.floor(i / cols);
    const inRow = r === rows - 1 ? nPlayers - r * cols : cols;
    const c = i % cols;
    const span = colW * inRow;
    const x0 = (w - span) / 2;
    return {
      x: x0 + colW * (c + 0.5),
      y: platesTop + rowH * (r + 0.5),
    };
  });

  return { landscape, bx, by, size, plates, plateScale };
}

function bandRect(r: { x: number; y: number; w: number; h: number; side: SideEdge }) {
  const depth = Math.min(r.w, r.h) * 0.27;
  if (r.side === 'bottom') return { x: r.x, y: r.y, w: r.w, h: depth };
  if (r.side === 'top') return { x: r.x, y: r.y + r.h - depth, w: r.w, h: depth };
  if (r.side === 'left') return { x: r.x + r.w - depth, y: r.y, w: depth, h: r.h };
  return { x: r.x, y: r.y, w: depth, h: r.h };
}

function drawSquareIcon(g: CanvasRenderingContext2D, sq: number, cx: number, cy: number, s: number): void {
  const def = BOARD[sq]!;
  g.save();
  g.translate(cx, cy);

  if (def.kind === 'station') {
    // Coastal ferry/transit icon
    g.fillStyle = '#0f172a';
    g.beginPath();
    g.moveTo(-s * 0.36, s * 0.05);
    g.lineTo(s * 0.36, s * 0.05);
    g.lineTo(s * 0.24, s * 0.26);
    g.lineTo(-s * 0.24, s * 0.26);
    g.closePath();
    g.fill();
    g.fillStyle = '#0284c7';
    roundRect(g, -s * 0.22, -s * 0.18, s * 0.44, s * 0.22, s * 0.05);
    g.fill();
    g.fillStyle = '#f8fafc';
    g.fillRect(-s * 0.14, -s * 0.12, s * 0.1, s * 0.1);
    g.fillRect(s * 0.04, -s * 0.12, s * 0.1, s * 0.1);
    // Wave
    g.strokeStyle = '#0284c7';
    g.lineWidth = Math.max(1.2, s * 0.06);
    g.beginPath();
    g.moveTo(-s * 0.34, s * 0.34);
    g.quadraticCurveTo(-s * 0.15, s * 0.28, 0, s * 0.34);
    g.quadraticCurveTo(s * 0.15, s * 0.4, s * 0.34, s * 0.34);
    g.stroke();
  } else if (def.kind === 'utility' && sq === 12) {
    // Power Grid lightning bolt
    g.beginPath();
    g.arc(0, 0, s * 0.34, 0, Math.PI * 2);
    g.fillStyle = '#fef3c7';
    g.fill();
    g.lineWidth = 1.4;
    g.strokeStyle = '#d97706';
    g.stroke();
    g.fillStyle = '#d97706';
    g.beginPath();
    g.moveTo(s * 0.04, -s * 0.26);
    g.lineTo(-s * 0.14, s * 0.03);
    g.lineTo(0, s * 0.03);
    g.lineTo(-s * 0.06, s * 0.26);
    g.lineTo(s * 0.15, -s * 0.04);
    g.lineTo(0, -s * 0.04);
    g.closePath();
    g.fill();
  } else if (def.kind === 'utility') {
    // Waterworks droplet
    g.fillStyle = '#0284c7';
    g.beginPath();
    g.moveTo(0, -s * 0.32);
    g.bezierCurveTo(s * 0.26, -s * 0.02, s * 0.28, s * 0.3, 0, s * 0.32);
    g.bezierCurveTo(-s * 0.28, s * 0.3, -s * 0.26, -s * 0.02, 0, -s * 0.32);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.beginPath();
    g.arc(-s * 0.07, s * 0.08, s * 0.06, 0, Math.PI * 2);
    g.fill();
  } else if (def.kind === 'fortune') {
    // Fortune diamond card
    g.rotate(0.12);
    roundRect(g, -s * 0.22, -s * 0.28, s * 0.44, s * 0.56, s * 0.07);
    g.fillStyle = '#f59e0b';
    g.fill();
    g.lineWidth = 1.4;
    g.strokeStyle = '#92400e';
    g.stroke();
    g.fillStyle = '#fff';
    g.font = `800 ${Math.max(11, Math.round(s * 0.38))}px ${UI_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('?', 0, 1);
  } else if (def.kind === 'council') {
    // Council scroll/crest
    roundRect(g, -s * 0.24, -s * 0.26, s * 0.48, s * 0.52, s * 0.07);
    g.fillStyle = '#0f766e';
    g.fill();
    g.lineWidth = 1.4;
    g.strokeStyle = '#134e4a';
    g.stroke();
    g.strokeStyle = '#ccfbf1';
    g.lineWidth = Math.max(1.4, s * 0.07);
    g.beginPath();
    g.moveTo(-s * 0.13, -s * 0.1);
    g.lineTo(s * 0.13, -s * 0.1);
    g.moveTo(-s * 0.13, 0);
    g.lineTo(s * 0.13, 0);
    g.moveTo(-s * 0.13, s * 0.1);
    g.lineTo(s * 0.07, s * 0.1);
    g.stroke();
  } else if (def.kind === 'tax') {
    g.beginPath();
    g.arc(0, 0, s * 0.28, 0, Math.PI * 2);
    g.fillStyle = '#fee2e2';
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = '#b91c1c';
    g.stroke();
    g.fillStyle = '#991b1b';
    g.font = `800 ${Math.max(11, Math.round(s * 0.34))}px ${UI_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('₮', 0, 1);
  } else if (def.kind === 'start') {
    // Golden harbor arrow pointing left (direction of travel)
    g.fillStyle = '#059669';
    g.beginPath();
    g.moveTo(-s * 0.32, 0);
    g.lineTo(-s * 0.04, -s * 0.22);
    g.lineTo(-s * 0.04, -s * 0.09);
    g.lineTo(s * 0.3, -s * 0.09);
    g.lineTo(s * 0.3, s * 0.09);
    g.lineTo(-s * 0.04, s * 0.09);
    g.lineTo(-s * 0.04, s * 0.22);
    g.closePath();
    g.fill();
  } else if (def.kind === 'lockup') {
    // Lock-up cage bars in inner corner
    roundRect(g, -s * 0.26, -s * 0.26, s * 0.52, s * 0.52, s * 0.08);
    g.fillStyle = '#fed7aa';
    g.fill();
    g.lineWidth = 1.6;
    g.strokeStyle = '#9a3412';
    g.stroke();
    g.beginPath();
    for (const bx of [-s * 0.1, 0, s * 0.1]) {
      g.moveTo(bx, -s * 0.24);
      g.lineTo(bx, s * 0.24);
    }
    g.stroke();
  } else if (def.kind === 'rest') {
    // Sunlit Plaza sun icon
    g.fillStyle = '#fef08a';
    g.beginPath();
    g.arc(0, 0, s * 0.22, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#ca8a04';
    g.lineWidth = 1.6;
    g.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      g.beginPath();
      g.moveTo(Math.cos(a) * s * 0.27, Math.sin(a) * s * 0.27);
      g.lineTo(Math.cos(a) * s * 0.36, Math.sin(a) * s * 0.36);
      g.stroke();
    }
  } else if (def.kind === 'goto-lockup') {
    // Padlock icon
    g.strokeStyle = '#b91c1c';
    g.lineWidth = Math.max(1.8, s * 0.08);
    g.beginPath();
    g.arc(0, -s * 0.1, s * 0.14, Math.PI, 0);
    g.stroke();
    roundRect(g, -s * 0.2, -s * 0.06, s * 0.4, s * 0.32, s * 0.06);
    g.fillStyle = '#ef4444';
    g.fill();
  }

  g.restore();
}

function drawStaticBoard(g: CanvasRenderingContext2D, w: number, h: number, v: TycoonView | null): void {
  const nPlayers = v?.names.length ?? 2;
  const { bx, by, size } = computeLayout(w, h, nPlayers);

  g.save();
  // Board drop shadow & frame
  roundRect(g, bx - 3, by - 2, size + 8, size + 10, 12);
  g.fillStyle = 'rgba(15, 23, 42, 0.2)';
  g.fill();

  roundRect(g, bx - 4, by - 4, size + 8, size + 8, 12);
  g.fillStyle = '#0f172a';
  g.fill();

  // Inner court background
  const inner = boardInnerRect(bx, by, size);
  g.fillStyle = '#eef5f8';
  g.fillRect(inner.x, inner.y, inner.w, inner.h);
  g.strokeStyle = 'rgba(15, 23, 42, 0.22)';
  g.lineWidth = 1.2;
  g.strokeRect(inner.x, inner.y, inner.w, inner.h);

  // Diagonal subtle emblem in center
  const cx = inner.x + inner.w / 2;
  const cy = inner.y + inner.h / 2;
  g.fillStyle = 'rgba(15, 23, 42, 0.035)';
  g.beginPath();
  g.arc(cx, cy, inner.w * 0.34, 0, Math.PI * 2);
  g.fill();

  // Draw all 40 perimeter squares
  for (let sq = 0; sq < 40; sq++) {
    const def = BOARD[sq]!;
    const r = squareRect(bx, by, size, sq);
    let bg = '#fcfbf7';
    if (def.kind === 'start') bg = '#ecfdf5';
    else if (def.kind === 'lockup') bg = '#fff7ed';
    else if (def.kind === 'rest') bg = '#fefce8';
    else if (def.kind === 'goto-lockup') bg = '#fef2f2';
    else if (def.kind === 'fortune') bg = '#fffbeb';
    else if (def.kind === 'council') bg = '#f0fdfa';

    g.fillStyle = bg;
    g.fillRect(r.x, r.y, r.w, r.h);

    if (def.kind === 'street' && def.group !== undefined) {
      const b = bandRect(r);
      g.fillStyle = GROUPS[def.group]!.color;
      g.fillRect(b.x, b.y, b.w, b.h);
      g.strokeStyle = '#0f172a';
      g.lineWidth = 0.8;
      g.strokeRect(b.x, b.y, b.w, b.h);
    } else {
      const iconS = Math.min(r.w, r.h) * (r.side === 'corner' ? 0.62 : 0.78);
      const iy = r.side === 'corner' ? r.y + r.h * 0.44 : r.y + r.h * 0.5;
      drawSquareIcon(g, sq, r.x + r.w / 2, iy, iconS);
    }

    // Readable labels (>= 11px) on corners and wide desktop cells
    const minSide = Math.min(r.w, r.h);
    if (r.side === 'corner' && r.w >= 40) {
      const fs = Math.max(11, Math.round(r.w * 0.16));
      g.fillStyle = '#0f172a';
      g.font = `800 ${fs}px ${UI_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'bottom';
      g.fillText(def.shortName, r.x + r.w / 2, r.y + r.h - 4, r.w - 6);
    } else if (def.kind === 'street' && minSide >= 38) {
      const fs = 11;
      g.fillStyle = '#1e293b';
      g.font = `700 ${fs}px ${UI_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      if (r.side === 'bottom' || r.side === 'top') {
        const ty = r.side === 'bottom' ? r.y + r.h * 0.66 : r.y + r.h * 0.34;
        g.fillText(`₮${def.price}`, r.x + r.w / 2, ty, r.w - 4);
      } else {
        const tx = r.side === 'left' ? r.x + r.w * 0.36 : r.x + r.w * 0.64;
        g.fillText(`₮${def.price}`, tx, r.y + r.h / 2, r.w * 0.65);
      }
    }

    g.strokeStyle = 'rgba(15, 23, 42, 0.38)';
    g.lineWidth = 1;
    g.strokeRect(r.x, r.y, r.w, r.h);
  }

  g.restore();
}

function drawHouseGlyph(g: CanvasRenderingContext2D, x: number, y: number, s: number, hotel: boolean): void {
  g.save();
  g.translate(x, y);
  if (hotel) {
    roundRect(g, -s * 0.65, -s * 0.45, s * 1.3, s * 0.9, 2);
    g.fillStyle = '#dc2626';
    g.fill();
    g.lineWidth = 1.1;
    g.strokeStyle = '#ffffff';
    g.stroke();
    g.fillStyle = '#fde047';
    g.fillRect(-s * 0.28, -s * 0.16, s * 0.56, s * 0.32);
  } else {
    g.fillStyle = '#16a34a';
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, -s * 0.48);
    g.lineTo(s * 0.46, -s * 0.06);
    g.lineTo(s * 0.36, s * 0.44);
    g.lineTo(-s * 0.36, s * 0.44);
    g.lineTo(-s * 0.46, -s * 0.06);
    g.closePath();
    g.fill();
    g.stroke();
  }
  g.restore();
}

function wrapLines(g: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (g.measureText(test).width <= maxW) {
      cur = test;
    } else {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function formatTimer(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function createUI(ctx: UICtx<TycoonAction, TycoonSettings>): GameUI<TycoonView> {
  const styleEl = document.createElement('style');
  styleEl.textContent = TYCOON_CSS;
  document.head.append(styleEl);

  let view: TycoonView | null = null;
  let viewer: Seat | null = null;
  let canAct = false;
  let lastMoves = -1;
  let pendingMoveAnim = false;
  let trackedHopKey: string | null = null;
  let trackedHopCount = 0;
  let lastHopStep = 0;
  let selectedSq: number | null = null;
  let modalMode: 'none' | 'deed' | 'props' | 'trade' = 'none';
  let bidDraft = 50;
  let lastAuctionKey = '';
  let lastTradePromptSig = '';

  // Trade composer state
  let tradeTo: Seat = 1;
  let tradeGiveCash = 0;
  let tradeGetCash = 0;
  const tradeGiveProps = new Set<number>();
  const tradeGetProps = new Set<number>();

  const motion = new Motion(280);
  const dice1 = new DiceRoll(1, 600);
  const dice2 = new DiceRoll(1, 600);
  let lastLayout: Layout | null = null;
  let die1Pos: Pt = { x: 0, y: 0 };
  let die2Pos: Pt = { x: 0, y: 0 };
  let dieSize = 36;

  const modalRoot = h('div');
  ctx.mount.append(modalRoot);

  const actSafe = (a: TycoonAction) => {
    if (!canAct || !view || view.over) return;
    ctx.act(a);
  };

  const closeModal = () => {
    modalMode = 'none';
    selectedSq = null;
    modalRoot.replaceChildren();
    table.pc.redraw();
  };

  const renderModal = () => {
    const v = view;
    if (!v) {
      modalRoot.replaceChildren();
      return;
    }

    // Auto-show incoming trade popup for recipient
    if (v.phase === 'trade' && v.pendingTrade && canAct && viewer === v.pendingTrade.to) {
      const tr = v.pendingTrade;
      const propChips = (props: number[]) =>
        props.length === 0
          ? h('span', { class: 'dim', text: 'None' })
          : h(
              'div',
              { attrs: { style: 'display:flex;flex-wrap:wrap;gap:6px;' } },
              ...props.map((sq) => {
                const def = BOARD[sq]!;
                const col = def.group !== undefined ? GROUPS[def.group]!.color : '#475569';
                return h(
                  'span',
                  { class: 'tyc-pill' },
                  h('span', { class: 'tyc-dot', attrs: { style: `background:${col}` } }),
                  def.name,
                );
              }),
            );

      const overlay = h(
        'div',
        { class: 'tyc-overlay' },
        h(
          'div',
          { class: 'tyc-card' },
          h(
            'div',
            { class: 'tyc-card-head', attrs: { style: `background:${seatColor(tr.from)}` } },
            h('h3', { text: `Trade Offer from ${v.names[tr.from]}` }),
          ),
          h(
            'div',
            { class: 'tyc-card-body' },
            h(
              'div',
              { class: 'tyc-trade-cols' },
              h(
                'div',
                { class: 'tyc-trade-box' },
                h('h4', { text: 'You Receive' }),
                h('div', { text: `Cash: ₮${tr.give.cash}` }),
                propChips(tr.give.props),
              ),
              h(
                'div',
                { class: 'tyc-trade-box' },
                h('h4', { text: 'You Give' }),
                h('div', { text: `Cash: ₮${tr.get.cash}` }),
                propChips(tr.get.props),
              ),
            ),
          ),
          h(
            'div',
            { class: 'tyc-actions' },
            h('button', {
              class: 'btn danger',
              text: 'Decline',
              attrs: { type: 'button' },
              on: { click: () => actSafe({ t: 'respond', accept: false }) },
            }),
            h('button', {
              class: 'btn primary',
              text: 'Accept Trade',
              attrs: { type: 'button' },
              on: { click: () => actSafe({ t: 'respond', accept: true }) },
            }),
          ),
        ),
      );
      modalRoot.replaceChildren(overlay);
      return;
    }

    if (modalMode === 'deed' && selectedSq !== null) {
      const def = BOARD[selectedSq];
      if (!def || def.price === undefined) {
        closeModal();
        return;
      }
      const owner = v.owners[selectedSq];
      const hCount = v.houses[selectedSq] ?? 0;
      const isMort = v.mortgaged[selectedSq];
      const headBg = def.group !== undefined ? GROUPS[def.group]!.color : def.kind === 'station' ? '#0284c7' : '#334155';
      const activeSeat = viewer ?? v.turn;
      const isOwner = owner === activeSeat;
      const inManage = v.phase === 'manage';
      const inDebt = v.phase === 'land' && v.landKind === 'pay';
      const inBuy = v.phase === 'land' && v.landKind === 'buy';

      const rentRows: [string, string, boolean][] = [];
      if (def.kind === 'street' && def.rents) {
        const hasMono = owner !== null && ownsGroup(v.owners, owner, def.group!);
        rentRows.push(['Base Rent', `₮${def.rents[0]}`, owner !== null && !isMort && hCount === 0 && !hasMono]);
        rentRows.push(['Full Group (2×)', `₮${def.rents[0] * 2}`, owner !== null && !isMort && hCount === 0 && hasMono]);
        rentRows.push(['1 House', `₮${def.rents[1]}`, hCount === 1]);
        rentRows.push(['2 Houses', `₮${def.rents[2]}`, hCount === 2]);
        rentRows.push(['3 Houses', `₮${def.rents[3]}`, hCount === 3]);
        rentRows.push(['4 Houses', `₮${def.rents[4]}`, hCount === 4]);
        rentRows.push(['Hotel', `₮${def.rents[5]}`, hCount === 5]);
      } else if (def.kind === 'station') {
        rentRows.push(['1 Station owned', '₮25', false]);
        rentRows.push(['2 Stations owned', '₮50', false]);
        rentRows.push(['3 Stations owned', '₮100', false]);
        rentRows.push(['4 Stations owned', '₮200', false]);
      } else {
        rentRows.push(['1 Utility owned', '4 × dice', false]);
        rentRows.push(['2 Utilities owned', '10 × dice', false]);
      }

      const btns: HTMLElement[] = [];
      if (canAct && isOwner) {
        if (inManage && canBuild(v, activeSeat, selectedSq)) {
          btns.push(
            h('button', {
              class: 'btn primary',
              text: hCount === 4 ? `Build Hotel (₮${def.houseCost})` : `Build House (₮${def.houseCost})`,
              attrs: { type: 'button' },
              on: { click: () => actSafe({ t: 'build', sq: selectedSq! }) },
            }),
          );
        }
        if ((inManage || inDebt || inBuy) && canSellHouse(v, activeSeat, selectedSq)) {
          btns.push(
            h('button', {
              class: 'btn',
              text: `Sell Building (+₮${Math.floor(def.houseCost! / 2)})`,
              attrs: { type: 'button' },
              on: { click: () => actSafe({ t: 'sell', sq: selectedSq! }) },
            }),
          );
        }
        if ((inManage || inDebt || inBuy) && canMortgage(v, activeSeat, selectedSq)) {
          btns.push(
            h('button', {
              class: 'btn danger',
              text: `Mortgage (+₮${def.mortgage})`,
              attrs: { type: 'button' },
              on: { click: () => actSafe({ t: 'mortgage', sq: selectedSq! }) },
            }),
          );
        }
        if (inManage && canUnmortgage(v, activeSeat, selectedSq)) {
          btns.push(
            h('button', {
              class: 'btn primary',
              text: `Unmortgage (₮${unmortgageCost(selectedSq)})`,
              attrs: { type: 'button' },
              on: { click: () => actSafe({ t: 'unmortgage', sq: selectedSq! }) },
            }),
          );
        }
      }
      btns.push(
        h('button', {
          class: 'btn',
          text: 'Close',
          attrs: { type: 'button' },
          on: { click: closeModal },
        }),
      );

      const overlay = h(
        'div',
        {
          class: 'tyc-overlay',
          on: {
            click: (e) => {
              if (e.target === e.currentTarget) closeModal();
            },
          },
        },
        h(
          'div',
          { class: 'tyc-card' },
          h(
            'div',
            { class: 'tyc-card-head', attrs: { style: `background:${headBg}` } },
            h('h3', { text: def.name }),
            h('button', { class: 'tyc-close', text: '×', attrs: { type: 'button', 'aria-label': 'Close' }, on: { click: closeModal } }),
          ),
          h(
            'div',
            { class: 'tyc-card-body' },
            h(
              'div',
              { class: 'tyc-meta' },
              h('span', { class: 'tyc-pill', text: `Price ₮${def.price}` }),
              h('span', { class: 'tyc-pill', text: `Mortgage ₮${def.mortgage}` }),
              def.houseCost ? h('span', { class: 'tyc-pill', text: `House ₮${def.houseCost}` }) : null,
              owner !== null
                ? h(
                    'span',
                    { class: 'tyc-pill' },
                    h('span', { class: 'tyc-dot', attrs: { style: `background:${seatColor(owner)}` } }),
                    `${v.names[owner]}${isMort ? ' (Mortgaged)' : ''}`,
                  )
                : h('span', { class: 'tyc-pill', text: 'Unowned' }),
            ),
            h(
              'table',
              { class: 'tyc-rent-table' },
              ...rentRows.map(([lbl, val, actRow]) =>
                h('tr', { class: actRow ? 'active' : '' }, h('td', { text: lbl }), h('td', { text: val })),
              ),
            ),
          ),
          h('div', { class: 'tyc-actions' }, ...btns),
        ),
      );
      modalRoot.replaceChildren(overlay);
      return;
    }

    if (modalMode === 'props') {
      const targetSeat = viewer ?? v.turn;
      const myProps = OWNABLE_SQUARES.filter((sq) => v.owners[sq] === targetSeat);
      const overlay = h(
        'div',
        {
          class: 'tyc-overlay',
          on: {
            click: (e) => {
              if (e.target === e.currentTarget) closeModal();
            },
          },
        },
        h(
          'div',
          { class: 'tyc-card' },
          h(
            'div',
            { class: 'tyc-card-head', attrs: { style: `background:${seatColor(targetSeat)}` } },
            h('h3', { text: `${v.names[targetSeat]}’s Properties (${myProps.length})` }),
            h('button', { class: 'tyc-close', text: '×', attrs: { type: 'button', 'aria-label': 'Close' }, on: { click: closeModal } }),
          ),
          h(
            'div',
            { class: 'tyc-card-body' },
            myProps.length === 0
              ? h('p', { text: 'No properties owned yet.', attrs: { style: 'margin:0;color:#475569;' } })
              : h(
                  'div',
                  { class: 'tyc-prop-list' },
                  ...myProps.map((sq) => {
                    const def = BOARD[sq]!;
                    const col = def.group !== undefined ? GROUPS[def.group]!.color : '#0284c7';
                    const hs = v.houses[sq] ?? 0;
                    const status = v.mortgaged[sq]
                      ? 'Mortgaged'
                      : hs === 5
                        ? 'Hotel'
                        : hs > 0
                          ? `${hs} House${hs > 1 ? 's' : ''}`
                          : `Rent ₮${calcRent(v, sq)}`;
                    return h(
                      'button',
                      {
                        class: 'tyc-prop-row',
                        attrs: { type: 'button' },
                        on: {
                          click: () => {
                            selectedSq = sq;
                            modalMode = 'deed';
                            renderModal();
                          },
                        },
                      },
                      h('span', { class: 'tyc-prop-band', attrs: { style: `background:${col}` } }),
                      h('span', { class: 'tyc-prop-name', text: def.name }),
                      h('span', { class: 'tyc-prop-sub', text: status }),
                    );
                  }),
                ),
          ),
          h(
            'div',
            { class: 'tyc-actions' },
            h('button', { class: 'btn', text: 'Close', attrs: { type: 'button' }, on: { click: closeModal } }),
          ),
        ),
      );
      modalRoot.replaceChildren(overlay);
      return;
    }

    if (modalMode === 'trade') {
      const me = v.turn;
      const opps = v.names.map((_, i) => i).filter((i) => i !== me && !v.bankrupt[i]);
      if (opps.length === 0) {
        closeModal();
        return;
      }
      if (!opps.includes(tradeTo)) tradeTo = opps[0]!;
      const myProps = OWNABLE_SQUARES.filter((sq) => canTradeProp(v, me, sq));
      const theirProps = OWNABLE_SQUARES.filter((sq) => canTradeProp(v, tradeTo, sq));

      // Keep selected prop sets valid
      for (const sq of Array.from(tradeGiveProps)) if (!myProps.includes(sq)) tradeGiveProps.delete(sq);
      for (const sq of Array.from(tradeGetProps)) if (!theirProps.includes(sq)) tradeGetProps.delete(sq);

      const oppSelect = h(
        'select',
        {
          class: 'tyc-input',
          on: {
            change: (e) => {
              tradeTo = Number((e.target as HTMLSelectElement).value);
              tradeGetProps.clear();
              tradeGetCash = Math.min(tradeGetCash, v.cash[tradeTo] ?? 0);
              renderModal();
            },
          },
        },
        ...opps.map((o) => {
          const opt = document.createElement('option');
          opt.value = String(o);
          opt.textContent = `${v.names[o]} (₮${v.cash[o]})`;
          if (o === tradeTo) opt.selected = true;
          return opt;
        }),
      );

      const giveCashIn = h('input', {
        class: 'tyc-input',
        attrs: { type: 'number', min: '0', max: String(v.cash[me] ?? 0), value: String(tradeGiveCash) },
        on: {
          input: (e) => {
            tradeGiveCash = Math.max(0, Math.min(v.cash[me] ?? 0, Math.floor(Number((e.target as HTMLInputElement).value) || 0)));
          },
        },
      });
      const getCashIn = h('input', {
        class: 'tyc-input',
        attrs: { type: 'number', min: '0', max: String(v.cash[tradeTo] ?? 0), value: String(tradeGetCash) },
        on: {
          input: (e) => {
            tradeGetCash = Math.max(0, Math.min(v.cash[tradeTo] ?? 0, Math.floor(Number((e.target as HTMLInputElement).value) || 0)));
          },
        },
      });

      const makeCheckList = (props: number[], selected: Set<number>) =>
        props.length === 0
          ? h('span', { class: 'dim', text: 'No tradeable properties' })
          : h(
              'div',
              { class: 'tyc-check-list' },
              ...props.map((sq) => {
                const def = BOARD[sq]!;
                const col = def.group !== undefined ? GROUPS[def.group]!.color : '#475569';
                const cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.checked = selected.has(sq);
                cb.onchange = () => {
                  if (cb.checked) selected.add(sq);
                  else selected.delete(sq);
                };
                return h(
                  'label',
                  { class: 'tyc-check-item' },
                  cb,
                  h('span', { class: 'tyc-dot', attrs: { style: `background:${col}` } }),
                  h('span', { text: `${def.shortName}${v.mortgaged[sq] ? ' (M)' : ''}` }),
                );
              }),
            );

      const overlay = h(
        'div',
        {
          class: 'tyc-overlay',
          on: {
            click: (e) => {
              if (e.target === e.currentTarget) closeModal();
            },
          },
        },
        h(
          'div',
          { class: 'tyc-card' },
          h(
            'div',
            { class: 'tyc-card-head', attrs: { style: 'background:#0f172a' } },
            h('h3', { text: 'Propose Trade' }),
            h('button', { class: 'tyc-close', text: '×', attrs: { type: 'button', 'aria-label': 'Close' }, on: { click: closeModal } }),
          ),
          h(
            'div',
            { class: 'tyc-card-body' },
            h('label', { text: 'Trade with:', attrs: { style: 'font-weight:700;font-size:0.86rem;' } }, oppSelect),
            h(
              'div',
              { class: 'tyc-trade-cols' },
              h(
                'div',
                { class: 'tyc-trade-box' },
                h('h4', { text: `You Give (Cash ≤ ₮${v.cash[me]})` }),
                giveCashIn,
                makeCheckList(myProps, tradeGiveProps),
              ),
              h(
                'div',
                { class: 'tyc-trade-box' },
                h('h4', { text: `You Get (Cash ≤ ₮${v.cash[tradeTo]})` }),
                getCashIn,
                makeCheckList(theirProps, tradeGetProps),
              ),
            ),
          ),
          h(
            'div',
            { class: 'tyc-actions' },
            h('button', { class: 'btn', text: 'Cancel', attrs: { type: 'button' }, on: { click: closeModal } }),
            h('button', {
              class: 'btn primary',
              text: 'Send Offer',
              attrs: { type: 'button' },
              on: {
                click: () => {
                  const give = { cash: tradeGiveCash, props: Array.from(tradeGiveProps) };
                  const get = { cash: tradeGetCash, props: Array.from(tradeGetProps) };
                  if (give.cash + give.props.length + get.cash + get.props.length === 0) return;
                  closeModal();
                  actSafe({ t: 'propose', to: tradeTo, give, get });
                },
              },
            }),
          ),
        ),
      );
      modalRoot.replaceChildren(overlay);
      return;
    }

    modalRoot.replaceChildren();
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const n = v.names.length;
    const lay = computeLayout(w, h, n);
    lastLayout = lay;
    const { bx, by, size } = lay;

    // Schedule pawn hop path once per new move.
    if (pendingMoveAnim && v.lastMove) {
      pendingMoveAnim = false;
      const m = v.lastMove;
      const key = `pawn:${m.seat}`;
      const startDelay = m.rolled ? 620 : 0;
      if (m.sentToLockup) {
        motion.path(key, [squareCenter(bx, by, size, m.from), { ...squareCenter(bx, by, size, LOCKUP_SQ), dur: 440, hop: 0 }], 140, {
          delay: startDelay,
          now,
        });
        trackedHopKey = null;
      } else if (m.path.length > 0) {
        const pts: PathPoint[] = [squareCenter(bx, by, size, m.from)];
        const stepDur = m.path.length > 12 ? 55 : 105;
        for (const sq of m.path) {
          pts.push({ ...squareCenter(bx, by, size, sq), dur: stepDur, hop: Math.max(4, size * 0.015) });
        }
        motion.path(key, pts, stepDur, { delay: startDelay, now });
        trackedHopKey = key;
        trackedHopCount = m.path.length;
        lastHopStep = 0;
      }
    }

    if (trackedHopKey) {
      const step = motion.pathStep(trackedHopKey, now);
      if (step > lastHopStep && step <= trackedHopCount) {
        lastHopStep = step;
        ctx.sound('hop');
      }
      if (!motion.pathBusy(trackedHopKey, now)) trackedHopKey = null;
    }

    // Last-move highlights
    if (v.lastMove) {
      const rf = squareRect(bx, by, size, v.lastMove.from);
      drawHighlight(g, rf.x, rf.y, rf.w, rf.h, 'last');
      const rt = squareRect(bx, by, size, v.lastMove.to);
      drawHighlight(g, rt.x, rt.y, rt.w, rt.h, 'last');
    }

    // Dynamic property ownership bars, mortgages, and houses/hotels
    for (const sq of OWNABLE_SQUARES) {
      const owner = v.owners[sq];
      if (owner === null || owner === undefined) continue;
      const r = squareRect(bx, by, size, sq);
      const col = seatColor(owner);

      // Outer edge ownership bar
      g.fillStyle = col;
      const barT = Math.max(3, Math.min(r.w, r.h) * 0.14);
      if (r.side === 'bottom') g.fillRect(r.x + 1, r.y + r.h - barT, r.w - 2, barT);
      else if (r.side === 'top') g.fillRect(r.x + 1, r.y, r.w - 2, barT);
      else if (r.side === 'left') g.fillRect(r.x, r.y + 1, barT, r.h - 2);
      else g.fillRect(r.x + r.w - barT, r.y + 1, barT, r.h - 2);

      if (v.mortgaged[sq]) {
        g.fillStyle = 'rgba(15, 23, 42, 0.22)';
        g.fillRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
        const mFs = Math.max(11, Math.round(Math.min(r.w, r.h) * 0.34));
        drawText(g, 'M', r.x + r.w / 2, r.y + r.h / 2, { size: mFs, color: '#ffffff', outline: '#0f172a', weight: 800 });
      }

      // Houses / hotel on colour band
      const hs = v.houses[sq] ?? 0;
      if (hs > 0 && BOARD[sq]!.kind === 'street') {
        const b = bandRect(r);
        const gs = Math.max(5, Math.min(b.w, b.h) * 0.65);
        if (hs === 5) {
          drawHouseGlyph(g, b.x + b.w / 2, b.y + b.h / 2, gs * 1.15, true);
        } else {
          const horiz = r.side === 'bottom' || r.side === 'top';
          const span = horiz ? b.w : b.h;
          const step = span / (hs + 1);
          for (let i = 1; i <= hs; i++) {
            const hx = horiz ? b.x + step * i : b.x + b.w / 2;
            const hy = horiz ? b.y + b.h / 2 : b.y + step * i;
            drawHouseGlyph(g, hx, hy, gs, false);
          }
        }
      }
    }

    // Center Court: Title, Pot/Timer, Dice, Current Card or Auction, Log
    const inner = boardInnerRect(bx, by, size);
    const icx = inner.x + inner.w / 2;
    const padI = Math.max(8, inner.w * 0.05);
    const titleFs = Math.max(12, Math.round(inner.w * 0.068));

    drawText(g, 'SOLIS BAY · TYCOON', icx, inner.y + padI + titleFs * 0.5, {
      size: titleFs,
      color: '#0f172a',
      outline: null,
      weight: 800,
    });

    // Pot & Time Limit pills
    let topCursorY = inner.y + padI + titleFs * 1.45;
    if (v.settings.freeParkingPot || v.timeRemainingMs !== null) {
      const parts: string[] = [];
      if (v.settings.freeParkingPot) parts.push(`Plaza Pot ₮${v.pot}`);
      if (v.timeRemainingMs !== null) parts.push(`⏱ ${formatTimer(v.timeRemainingMs)}`);
      pill(g, parts.join('  ·  '), icx, topCursorY, {
        size: Math.max(11, Math.round(inner.w * 0.042)),
        bg: '#0f172a',
        fg: '#fef3c7',
        top: true,
      });
      topCursorY += Math.max(24, inner.w * 0.09);
    }

    // Dice pair
    dieSize = Math.max(28, Math.min(54, Math.round(inner.w * 0.165)));
    const diceGap = dieSize * 0.28;
    const diceY = topCursorY + dieSize * 0.62;
    die1Pos = { x: icx - (dieSize + diceGap) / 2, y: diceY };
    die2Pos = { x: icx + (dieSize + diceGap) / 2, y: diceY };
    const rollPrompt = !v.over && v.phase === 'roll' && canAct;
    const df1 = dice1.frame(now);
    const df2 = dice2.frame(now);

    drawDie(g, df1.face, die1Pos.x, die1Pos.y + df1.offsetY * dieSize, dieSize, {
      tilt: df1.tilt,
      scale: df1.scale,
      highlight: rollPrompt && !df1.rolling ? '#d97706' : null,
      dim: !rollPrompt && !df1.rolling && v.phase !== 'roll',
    });
    drawDie(g, df2.face, die2Pos.x, die2Pos.y + df2.offsetY * dieSize, dieSize, {
      tilt: df2.tilt,
      scale: df2.scale,
      highlight: rollPrompt && !df2.rolling ? '#d97706' : null,
      dim: !rollPrompt && !df2.rolling && v.phase !== 'roll',
    });

    let midY = diceY + dieSize * 0.62;
    if (rollPrompt && !df1.rolling) {
      const lbl = v.inLockup[v.turn] ? 'TAP DICE (TRY DOUBLES)' : v.doublesStreak > 0 ? 'DOUBLES · ROLL AGAIN' : 'TAP DICE TO ROLL';
      drawText(g, lbl, icx, midY + 4, {
        size: Math.max(11, Math.round(inner.w * 0.04)),
        color: '#b45309',
        outline: null,
        weight: 800,
        baseline: 'top',
      });
      midY += 20;
    } else {
      midY += 6;
    }

    // Auction or Current Card box inside center court
    const logReserve = inner.w >= 240 ? 44 : 26;
    const boxW = inner.w - padI * 2;
    const boxH = Math.max(54, inner.y + inner.h - logReserve - midY - 6);

    if (v.phase === 'auction' && v.auction && boxH >= 50) {
      const auc = v.auction;
      const def = BOARD[auc.sq]!;
      const col = def.group !== undefined ? GROUPS[def.group]!.color : '#0284c7';
      roundRect(g, icx - boxW / 2, midY, boxW, boxH, 10);
      g.fillStyle = '#ffffff';
      g.fill();
      g.strokeStyle = col;
      g.lineWidth = 2;
      g.stroke();

      const secLeft = Math.ceil(auc.remainingMs / 1000);
      drawText(g, `AUCTION: ${def.name} (${secLeft}s)`, icx, midY + 14, {
        size: Math.max(11, Math.round(inner.w * 0.044)),
        color: '#0f172a',
        outline: null,
        weight: 800,
        maxWidth: boxW - 14,
      });

      const dotY = midY + boxH * 0.62;
      const activeIndices = v.names.map((_, i) => i).filter((i) => !v.bankrupt[i]);
      const span = Math.min(boxW - 20, activeIndices.length * 26);
      const startX = icx - span / 2 + (span / activeIndices.length) * 0.5;
      activeIndices.forEach((seatIdx, idx) => {
        const dx = startX + idx * (span / activeIndices.length);
        const bidDone = auc.bidsSubmitted[seatIdx];
        g.beginPath();
        g.arc(dx, dotY, 7, 0, Math.PI * 2);
        g.fillStyle = bidDone ? seatColor(seatIdx) : '#e2e8f0';
        g.fill();
        g.strokeStyle = seatColor(seatIdx);
        g.lineWidth = 2;
        g.stroke();
      });
    } else if ((v.drawnCard || v.lastCard) && boxH >= 52) {
      const dc = v.drawnCard ?? v.lastCard!;
      const card = getCard(dc.deck, dc.id);
      const isFort = dc.deck === 'fortune';
      roundRect(g, icx - boxW / 2, midY, boxW, boxH, 10);
      g.fillStyle = isFort ? '#fffbeb' : '#f0fdfa';
      g.fill();
      g.strokeStyle = isFort ? '#d97706' : '#0f766e';
      g.lineWidth = 1.8;
      g.stroke();

      const hdrFs = Math.max(11, Math.round(inner.w * 0.042));
      drawText(g, `${isFort ? 'FORTUNE' : 'COUNCIL'}: ${card.title}`, icx, midY + 13, {
        size: hdrFs,
        color: isFort ? '#92400e' : '#115e59',
        outline: null,
        weight: 800,
        maxWidth: boxW - 14,
      });

      const bodyFs = 11;
      g.save();
      g.font = `600 ${bodyFs}px ${UI_FONT}`;
      g.fillStyle = '#1e293b';
      g.textAlign = 'center';
      g.textBaseline = 'top';
      const lines = wrapLines(g, card.text, boxW - 16, Math.max(1, Math.floor((boxH - 26) / 14)));
      lines.forEach((ln, idx) => {
        g.fillText(ln, icx, midY + 26 + idx * 14, boxW - 14);
      });
      g.restore();
    }

    // Recent log lines at bottom of center court
    if (v.log.length > 0) {
      const showLines = inner.w >= 240 ? v.log.slice(-2) : v.log.slice(-1);
      const logFs = 11;
      showLines.forEach((msg, idx) => {
        const ly = inner.y + inner.h - 8 - (showLines.length - 1 - idx) * 14;
        drawText(g, msg, icx, ly, {
          size: logFs,
          color: '#334155',
          outline: null,
          weight: 600,
          baseline: 'bottom',
          maxWidth: inner.w - padI * 2,
        });
      });
    }

    // Pawns grouped by square
    const groups = new Map<number, Seat[]>();
    for (let s = 0; s < n; s++) {
      if (v.bankrupt[s]) continue;
      const pos = v.positions[s]!;
      const arr = groups.get(pos) ?? [];
      arr.push(s);
      groups.set(pos, arr);
    }

    const targets: Pt[] = new Array(n);
    const pawnR = Math.max(5.5, Math.min(13, size * 0.025));
    for (const [pos, seats] of groups) {
      const base = squareCenter(bx, by, size, pos);
      const count = seats.length;
      seats.forEach((seat, idx) => {
        let p = base;
        if (pos === LOCKUP_SQ) {
          const r = squareRect(bx, by, size, LOCKUP_SQ);
          p = v.inLockup[seat]
            ? { x: r.x + r.w * 0.56, y: r.y + r.h * 0.36 }
            : { x: r.x + r.w * 0.22, y: r.y + r.h * 0.78 };
        }
        if (count > 1) {
          const ang = (Math.PI * 2 * idx) / count - Math.PI / 4;
          const spread = pawnR * 0.9;
          p = { x: p.x + Math.cos(ang) * spread, y: p.y + Math.sin(ang) * spread };
        }
        targets[seat] = p;
      });
    }

    const order = Array.from({ length: n }, (_, i) => i)
      .filter((i) => !v.bankrupt[i])
      .sort((a, b) => (a === v.turn ? 1 : b === v.turn ? -1 : a - b));
    for (const s of order) {
      const p = motion.at(`pawn:${s}`, targets[s]!, now);
      drawPawn(g, p.x, p.y, pawnR, seatColor(s), { selected: !v.over && v.turn === s });
    }

    // Player plates
    for (let s = 0; s < n; s++) {
      const sp = lay.plates[s]!;
      const ownedCount = OWNABLE_SQUARES.filter((sq) => v.owners[sq] === s).length;
      const sub = v.bankrupt[s]
        ? 'Bankrupt'
        : `₮${v.cash[s]} · ${ownedCount} deed${ownedCount === 1 ? '' : 's'}`;
      drawSeatPlate(
        g,
        {
          name: v.names[s] ?? `P${s + 1}`,
          color: seatColor(s),
          sub,
          active: !v.over && v.turn === s,
          out: v.bankrupt[s],
          badge: v.inLockup[s] ? 'L' : v.getOutCards[s]! > 0 ? 'G' : undefined,
          bot: ctx.players[s]?.kind === 'bot',
        },
        sp.x,
        sp.y,
        lay.plateScale,
        TYCOON_THEME,
      );
    }

    motion.endFrame();
    const waitMs = Math.max(dice1.remaining(now), dice2.remaining(now), motion.remaining(now));
    if (waitMs > 0) table.pc.animate(waitMs);
  };

  const table = new BoardTable(ctx.mount, draw, {
    theme: TYCOON_THEME,
    staticDraw: (g, w, h) => drawStaticBoard(g, w, h, view),
  });

  const updateBar = () => {
    const v = view;
    if (!v || v.over || !canAct) {
      const extra =
        v && !v.over
          ? [
              {
                label: 'Properties',
                onClick: () => {
                  modalMode = 'props';
                  renderModal();
                },
              },
            ]
          : [];
      return table.bar.set(extra);
    }

    const activeSeat = viewer ?? v.turn;
    const openProps = {
      label: 'Properties',
      onClick: () => {
        modalMode = 'props';
        renderModal();
      },
    };

    if (v.phase === 'roll') {
      const btns = [];
      if (v.inLockup[activeSeat]) {
        btns.push({
          label: 'Try Doubles',
          primary: true,
          hint: 'Space / Enter',
          onClick: () => actSafe({ t: 'roll' }),
        });
        if (v.cash[activeSeat]! >= LOCKUP_FINE) {
          btns.push({
            label: `Pay ₮${LOCKUP_FINE}`,
            onClick: () => actSafe({ t: 'payFine' }),
          });
        }
        if (v.getOutCards[activeSeat]! > 0) {
          btns.push({
            label: 'Use Get-Out Card',
            onClick: () => actSafe({ t: 'useCard' }),
          });
        }
      } else {
        btns.push({
          label: v.doublesStreak > 0 ? 'Roll Again!' : 'Roll Dice',
          primary: true,
          hint: 'Space / Enter',
          onClick: () => actSafe({ t: 'roll' }),
        });
      }
      btns.push(openProps);
      return table.bar.set(btns);
    }

    if (v.phase === 'land') {
      if (v.landKind === 'buy') {
        const sq = v.positions[activeSeat]!;
        const def = BOARD[sq]!;
        const price = def.price ?? 0;
        const afford = v.cash[activeSeat]! >= price;
        return table.bar.set([
          {
            label: `Buy ${def.shortName} (₮${price})`,
            primary: true,
            disabled: !afford,
            onClick: () => actSafe({ t: 'buy' }),
          },
          {
            label: v.settings.auctions ? 'Auction' : 'Pass',
            onClick: () => actSafe({ t: 'decline' }),
          },
          openProps,
        ]);
      }
      if (v.landKind === 'card') {
        return table.bar.set([
          {
            label: 'Apply Card',
            primary: true,
            hint: 'Space / Enter',
            onClick: () => actSafe({ t: 'card' }),
          },
        ]);
      }
      if (v.landKind === 'pay' && v.pendingDebt) {
        const debt = v.pendingDebt.amount;
        const canPay = v.cash[activeSeat]! >= debt;
        return table.bar.set([
          {
            label: `Pay ₮${debt}`,
            primary: true,
            disabled: !canPay,
            onClick: () => actSafe({ t: 'pay' }),
          },
          openProps,
          {
            label: 'Bankrupt',
            danger: true,
            onClick: () => actSafe({ t: 'bankrupt' }),
          },
        ]);
      }
    }

    if (v.phase === 'auction' && v.auction) {
      const myCash = v.cash[activeSeat] ?? 0;
      const aucKey = `${v.moves}:${v.auction.sq}`;
      if (aucKey !== lastAuctionKey) {
        lastAuctionKey = aucKey;
        const defPrice = BOARD[v.auction.sq]?.price ?? 100;
        bidDraft = Math.min(myCash, Math.max(10, Math.round(defPrice * 0.5)));
      }
      bidDraft = Math.max(0, Math.min(myCash, bidDraft));

      return table.bar.set(
        [
          {
            label: 'Place Bid',
            primary: true,
            onClick: () => actSafe({ t: 'bid', amount: table.bar.sliderValue ?? bidDraft }),
          },
          {
            label: 'Pass (₮0)',
            onClick: () => actSafe({ t: 'bid', amount: 0 }),
          },
        ],
        {
          min: 0,
          max: myCash,
          step: 5,
          value: bidDraft,
          format: (val) => `Bid ₮${val}`,
          onChange: (val) => {
            bidDraft = val;
          },
        },
      );
    }

    if (v.phase === 'manage') {
      const oppsExist = v.names.some((_, i) => i !== activeSeat && !v.bankrupt[i]);
      return table.bar.set([
        {
          label: v.doublesStreak > 0 && !v.inLockup[activeSeat] ? 'Roll Again' : 'End Turn',
          primary: true,
          hint: 'Space / Enter',
          onClick: () => actSafe({ t: 'end' }),
        },
        openProps,
        {
          label: 'Trade',
          disabled: !oppsExist || v.tradesThisTurn >= 8,
          onClick: () => {
            modalMode = 'trade';
            renderModal();
          },
        },
      ]);
    }

    table.bar.set([]);
  };

  const onDown = (e: PointerEvent) => {
    if (!view || !lastLayout) return;
    const p = table.pc.point(e);

    if (canAct && view.phase === 'roll' && !view.over) {
      if (hitDie(die1Pos.x, die1Pos.y, dieSize, p, 10) || hitDie(die2Pos.x, die2Pos.y, dieSize, p, 10)) {
        actSafe({ t: 'roll' });
        return;
      }
    }

    const sq = hitBoardSquare(lastLayout.bx, lastLayout.by, lastLayout.size, p);
    if (sq !== null && BOARD[sq]?.price !== undefined) {
      selectedSq = sq;
      modalMode = 'deed';
      renderModal();
      ctx.sound('click');
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && modalMode !== 'none') {
      closeModal();
      return;
    }
    if (!canAct || !view || view.over || modalMode !== 'none') return;
    const tag = (document.activeElement as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === ' ' || (e.key === 'Enter' && !e.defaultPrevented)) {
      e.preventDefault();
      if (view.phase === 'roll') actSafe({ t: 'roll' });
      else if (view.phase === 'land' && view.landKind === 'card') actSafe({ t: 'card' });
      else if (view.phase === 'manage') actSafe({ t: 'end' });
    }
  };

  table.pc.canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('keydown', onKey);

  return {
    update(v, vViewer, act) {
      if (lastMoves >= 0 && v.moves > lastMoves && v.lastMove) {
        if (v.lastMove.rolled) {
          dice1.start(v.lastMove.d1, performance.now(), 600);
          dice2.start(v.lastMove.d2, performance.now(), 600);
          ctx.sound('dice');
        }
        pendingMoveAnim = true;
        if (v.lastMove.sentToLockup) ctx.sound('error');
      } else if (lastMoves < 0 || v.moves < lastMoves) {
        dice1.set(v.lastRoll?.[0] ?? 1);
        dice2.set(v.lastRoll?.[1] ?? 1);
        pendingMoveAnim = false;
        trackedHopKey = null;
      }

      const soundSeat = vViewer ?? v.turn;
      if (view && (vViewer !== null || v.turn === view.turn) && v.cash[soundSeat]! > view.cash[soundSeat]!) {
        ctx.sound('chip');
      }

      view = v;
      viewer = vViewer;
      canAct = act;
      lastMoves = v.moves;

      const tradeSig = v.pendingTrade ? `${v.moves}:${v.pendingTrade.from}:${v.pendingTrade.to}:${v.tradesThisTurn}` : '';
      if (tradeSig !== lastTradePromptSig) {
        lastTradePromptSig = tradeSig;
        if (tradeSig && v.phase === 'trade') ctx.sound('turn');
      }

      updateBar();
      renderModal();
      table.pc.animate(700);
      table.pc.redraw();
    },
    destroy() {
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      modalRoot.remove();
      styleEl.remove();
      table.destroy();
    },
  };
}
