/**
 * Carrom board layout, coordinate transforms, static polished-maple board art, and piece/striker rendering.
 */
import { drawDisc, pill, roundRect, UI_FONT, type Pt } from '../../board';
import {
  BASELINE_MAX,
  BASELINE_MIN,
  BASELINE_OFFSET,
  PIECE_R,
  POCKET_R,
  POCKETS,
  STRIKER_R,
  boardToLocalPoint,
  localToBoardPoint,
  type BodyKind,
  type Side,
} from './physics';

export const FRAME_RATIO = 0.064;

export interface CarromLayout {
  landscape: boolean;
  /** Outer wooden frame square. */
  frameX: number;
  frameY: number;
  frameSize: number;
  /** Inner 0..1 playing surface square. */
  boardX: number;
  boardY: number;
  boardSize: number;
  /** Seat plate centres (indexed by seat). */
  plates: Pt[];
  plateScale: number;
  /** Side panel centre X & width in landscape, or tray Y in portrait. */
  panelX: number;
  panelW: number;
  panelTopY: number;
}

export function computeLayout(w: number, h: number, nPlayers: number): CarromLayout {
  const landscape = w >= h * 1.12;

  if (landscape) {
    const panelW = Math.max(154, Math.min(242, Math.round(w * 0.27)));
    const pad = 10;
    const availW = Math.max(80, w - panelW - pad * 2);
    const availH = Math.max(80, h - pad * 2);
    const frameSize = Math.floor(Math.min(availW, availH));
    const frameX = Math.round(pad + (availW - frameSize) / 2);
    const frameY = Math.round(pad + (availH - frameSize) / 2);
    const framePad = frameSize * (FRAME_RATIO / (1 + 2 * FRAME_RATIO));
    const boardX = frameX + framePad;
    const boardY = frameY + framePad;
    const boardSize = frameSize - framePad * 2;

    const panelX = frameX + frameSize + (w - frameX - frameSize) / 2;
    const plateH = Math.min(54, (frameSize * 0.56) / Math.max(1, nPlayers));
    const plateScale = Math.max(0.68, Math.min(1, panelW / 185, plateH / 46));
    const plates = Array.from({ length: nPlayers }, (_, i) => ({
      x: panelX,
      y: frameY + 28 + plateH * (i + 0.5),
    }));
    const panelTopY = frameY + 34 + plateH * nPlayers;

    return { landscape, frameX, frameY, frameSize, boardX, boardY, boardSize, plates, plateScale, panelX, panelW, panelTopY };
  }

  // Portrait (fits down to 360px wide)
  const cols = nPlayers <= 2 ? nPlayers : 2;
  const rows = nPlayers <= 2 ? 1 : 2;
  const topMargin = rows === 1 ? 50 : 86;
  const bottomMargin = 14;
  const pad = 8;
  const availW = Math.max(80, w - pad * 2);
  const availH = Math.max(80, h - topMargin - bottomMargin - pad);
  const frameSize = Math.floor(Math.min(availW, availH));
  const frameX = Math.round(pad + (availW - frameSize) / 2);
  const frameY = Math.round(topMargin + (availH - frameSize) / 2);
  const framePad = frameSize * (FRAME_RATIO / (1 + 2 * FRAME_RATIO));
  const boardX = frameX + framePad;
  const boardY = frameY + framePad;
  const boardSize = frameSize - framePad * 2;

  const colW = (w - 12) / Math.max(1, cols);
  const plateScale = Math.max(0.66, Math.min(0.95, colW / 150));
  const rowH = topMargin / rows;
  const plates = Array.from({ length: nPlayers }, (_, i) => {
    const r = Math.floor(i / cols);
    const inRow = r === rows - 1 ? nPlayers - r * cols : cols;
    const c = i % cols;
    const span = colW * inRow;
    const x0 = (w - span) / 2;
    return { x: x0 + colW * (c + 0.5), y: rowH * (r + 0.5) + 2 };
  });

  return {
    landscape,
    frameX,
    frameY,
    frameSize,
    boardX,
    boardY,
    boardSize,
    plates,
    plateScale,
    panelX: w / 2,
    panelW: w - 16,
    panelTopY: frameY + frameSize + 4,
  };
}

/** Convert canonical board coords [0, 1] -> canvas CSS pixels rotated so `viewerSide` is at the bottom. */
export function boardToCanvas(bx: number, by: number, lay: CarromLayout, viewerSide: Side): Pt {
  const loc = boardToLocalPoint(bx, by, viewerSide);
  return {
    x: lay.boardX + loc.x * lay.boardSize,
    y: lay.boardY + loc.y * lay.boardSize,
  };
}

/** Convert viewer-local coords [0, 1] -> canvas CSS pixels. */
export function localToCanvas(lx: number, ly: number, lay: CarromLayout): Pt {
  return {
    x: lay.boardX + lx * lay.boardSize,
    y: lay.boardY + ly * lay.boardSize,
  };
}

/** Convert canvas CSS pixels -> viewer-local coords (may lie outside [0, 1]). */
export function canvasToLocal(px: number, py: number, lay: CarromLayout): Pt {
  return {
    x: (px - lay.boardX) / lay.boardSize,
    y: (py - lay.boardY) / lay.boardSize,
  };
}

/** Convert canvas CSS pixels -> canonical board coords [0, 1] rotated by `viewerSide`. */
export function canvasToBoard(px: number, py: number, lay: CarromLayout, viewerSide: Side): Pt {
  const loc = canvasToLocal(px, py, lay);
  return localToBoardPoint(loc.x, loc.y, viewerSide);
}

/** Paint the static Carrom board (wooden frame, polished plywood, pockets, baselines, arrows, centre star). */
export function drawCarromBoardStatic(g: CanvasRenderingContext2D, lay: CarromLayout): void {
  const { frameX, frameY, frameSize, boardX, boardY, boardSize } = lay;
  const framePad = boardX - frameX;
  const outerR = Math.max(10, frameSize * 0.036);
  const innerR = Math.max(4, boardSize * 0.014);

  g.save();

  // Soft table shadow under the board
  roundRect(g, frameX + 3, frameY + 6, frameSize, frameSize, outerR);
  g.fillStyle = 'rgba(0, 0, 0, 0.36)';
  g.fill();

  // Dark rosewood outer frame
  const frameGrad = g.createLinearGradient(frameX, frameY, frameX + frameSize, frameY + frameSize);
  frameGrad.addColorStop(0, '#4a2614');
  frameGrad.addColorStop(0.5, '#33190c');
  frameGrad.addColorStop(1, '#241007');
  roundRect(g, frameX, frameY, frameSize, frameSize, outerR);
  g.fillStyle = frameGrad;
  g.fill();

  // Outer bevel highlight & rim
  g.lineWidth = 1.5;
  g.strokeStyle = 'rgba(232, 182, 76, 0.28)';
  g.stroke();

  // Subtle brass corner accents on the frame
  const cornerLen = framePad * 1.15;
  g.strokeStyle = 'rgba(218, 172, 78, 0.42)';
  g.lineWidth = Math.max(1.5, framePad * 0.12);
  g.lineCap = 'round';
  const corners = [
    [frameX + framePad * 0.45, frameY + framePad * 0.45, 1, 1],
    [frameX + frameSize - framePad * 0.45, frameY + framePad * 0.45, -1, 1],
    [frameX + framePad * 0.45, frameY + frameSize - framePad * 0.45, 1, -1],
    [frameX + frameSize - framePad * 0.45, frameY + frameSize - framePad * 0.45, -1, -1],
  ] as const;
  for (const [cx, cy, sx, sy] of corners) {
    g.beginPath();
    g.moveTo(cx + sx * cornerLen, cy);
    g.lineTo(cx, cy);
    g.lineTo(cx, cy + sy * cornerLen);
    g.stroke();
  }

  // Polished maple/birch plywood playing surface
  roundRect(g, boardX, boardY, boardSize, boardSize, innerR);
  g.save();
  g.clip();

  const surfGrad = g.createRadialGradient(
    boardX + boardSize * 0.46,
    boardY + boardSize * 0.42,
    boardSize * 0.05,
    boardX + boardSize * 0.5,
    boardY + boardSize * 0.5,
    boardSize * 0.75,
  );
  surfGrad.addColorStop(0, '#f5e2ba');
  surfGrad.addColorStop(0.6, '#ebd09a');
  surfGrad.addColorStop(1, '#dfc084');
  g.fillStyle = surfGrad;
  g.fillRect(boardX, boardY, boardSize, boardSize);

  // Subtle maple grain waves
  g.lineWidth = 1;
  for (let i = 0; i < 28; i++) {
    const y0 = boardY + ((i + 0.5) / 28) * boardSize;
    g.strokeStyle = i % 2 === 0 ? 'rgba(138, 86, 32, 0.045)' : 'rgba(255, 248, 232, 0.14)';
    g.beginPath();
    for (let s = 0; s <= 16; s++) {
      const px = boardX + (s / 16) * boardSize;
      const py = y0 + Math.sin(s * 0.7 + i * 1.1) * (boardSize * 0.004);
      if (s === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.stroke();
  }

  // Inner cushion shadow bevel
  g.strokeStyle = 'rgba(38, 18, 6, 0.32)';
  g.lineWidth = Math.max(2, boardSize * 0.008);
  g.strokeRect(boardX, boardY, boardSize, boardSize);

  // ---- Centre Rosette ----
  const cx = boardX + boardSize * 0.5;
  const cy = boardY + boardSize * 0.5;
  const outerRosR = boardSize * 0.114;
  const innerRosR = boardSize * (PIECE_R * 1.15);

  // Outer circle double ring
  g.beginPath();
  g.arc(cx, cy, outerRosR, 0, Math.PI * 2);
  g.strokeStyle = '#3b1e0e';
  g.lineWidth = Math.max(1.4, boardSize * 0.0045);
  g.stroke();

  g.beginPath();
  g.arc(cx, cy, outerRosR * 0.93, 0, Math.PI * 2);
  g.strokeStyle = 'rgba(185, 28, 28, 0.72)';
  g.lineWidth = Math.max(1, boardSize * 0.0028);
  g.stroke();

  // 8-point compass star inside centre circle
  const starR = outerRosR * 0.9;
  const starMid = outerRosR * 0.38;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const tipX = cx + Math.cos(a) * starR;
    const tipY = cy + Math.sin(a) * starR;
    const leftX = cx + Math.cos(a - Math.PI / 8) * starMid;
    const leftY = cy + Math.sin(a - Math.PI / 8) * starMid;
    const rightX = cx + Math.cos(a + Math.PI / 8) * starMid;
    const rightY = cy + Math.sin(a + Math.PI / 8) * starMid;

    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(leftX, leftY);
    g.lineTo(tipX, tipY);
    g.closePath();
    g.fillStyle = i % 2 === 0 ? 'rgba(166, 26, 36, 0.78)' : 'rgba(59, 30, 14, 0.72)';
    g.fill();

    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(tipX, tipY);
    g.lineTo(rightX, rightY);
    g.closePath();
    g.fillStyle = i % 2 === 0 ? 'rgba(218, 165, 72, 0.55)' : 'rgba(130, 82, 38, 0.38)';
    g.fill();
  }

  // Centre crimson queen spot
  g.beginPath();
  g.arc(cx, cy, innerRosR, 0, Math.PI * 2);
  g.fillStyle = '#b91c1c';
  g.fill();
  g.lineWidth = Math.max(1.2, boardSize * 0.0035);
  g.strokeStyle = '#3b1e0e';
  g.stroke();

  // ---- Four Baselines with End Circles ----
  const halfBand = boardSize * 0.0165;
  const endR = halfBand * 1.06;
  const bMin = BASELINE_MIN;
  const bMax = BASELINE_MAX;
  const bOff = BASELINE_OFFSET;

  const drawBaseline = (side: Side) => {
    const p1 = localToCanvas(bMin, 1 - bOff, lay);
    const p2 = localToCanvas(bMax, 1 - bOff, lay);
    // Rotate around board centre by side * 90 deg
    g.save();
    g.translate(cx, cy);
    g.rotate((side * Math.PI) / 2);
    g.translate(-cx, -cy);

    const yMid = p1.y;
    const x1 = p1.x;
    const x2 = p2.x;

    // Outer baseline line (closer to cushion)
    g.beginPath();
    g.moveTo(x1, yMid + halfBand);
    g.lineTo(x2, yMid + halfBand);
    g.strokeStyle = '#3b1e0e';
    g.lineWidth = Math.max(1.6, boardSize * 0.005);
    g.stroke();

    // Inner baseline line
    g.beginPath();
    g.moveTo(x1, yMid - halfBand);
    g.lineTo(x2, yMid - halfBand);
    g.lineWidth = Math.max(1, boardSize * 0.0028);
    g.stroke();

    // Red end circles
    for (const ex of [x1, x2]) {
      g.beginPath();
      g.arc(ex, yMid, endR, 0, Math.PI * 2);
      g.fillStyle = '#b91c1c';
      g.fill();
      g.lineWidth = Math.max(1.2, boardSize * 0.0032);
      g.strokeStyle = '#3b1e0e';
      g.stroke();

      g.beginPath();
      g.arc(ex, yMid, endR * 0.42, 0, Math.PI * 2);
      g.fillStyle = '#f5e2ba';
      g.fill();
    }

    g.restore();
  };
  for (let s = 0; s < 4; s++) drawBaseline(s as Side);

  // ---- Four Diagonal Foul / Pocket Arrows ----
  for (let s = 0; s < 4; s++) {
    g.save();
    g.translate(cx, cy);
    g.rotate((s * Math.PI) / 2);
    g.translate(-cx, -cy);

    const startX = boardX + boardSize * 0.285;
    const startY = boardY + boardSize * 0.285;
    const endX = boardX + boardSize * 0.112;
    const endY = boardY + boardSize * 0.112;

    g.strokeStyle = '#3b1e0e';
    g.lineWidth = Math.max(1.1, boardSize * 0.003);
    g.beginPath();
    g.moveTo(startX, startY);
    g.lineTo(endX, endY);
    g.stroke();

    // Arrowhead pointing toward top-left pocket
    const ah = boardSize * 0.022;
    g.beginPath();
    g.moveTo(endX, endY);
    g.lineTo(endX + ah, endY + ah * 0.28);
    g.moveTo(endX, endY);
    g.lineTo(endX + ah * 0.28, endY + ah);
    g.stroke();

    // Decorative curved arc near the arrow base
    const arcR = boardSize * 0.036;
    g.beginPath();
    g.arc(startX - boardSize * 0.03, startY - boardSize * 0.03, arcR, -Math.PI * 0.15, Math.PI * 0.65);
    g.stroke();

    g.restore();
  }

  // ---- Four Corner Net Pockets ----
  const pkPxR = POCKET_R * boardSize;
  for (const pk of POCKETS) {
    const px = boardX + pk.x * boardSize;
    const py = boardY + pk.y * boardSize;

    // Outer recessed wood bevel
    g.beginPath();
    g.arc(px, py, pkPxR * 1.12, 0, Math.PI * 2);
    g.fillStyle = '#5c3317';
    g.fill();

    // Deep pocket cavity
    g.beginPath();
    g.arc(px, py, pkPxR, 0, Math.PI * 2);
    g.fillStyle = '#120a05';
    g.fill();

    // Woven net pattern clipped inside pocket
    g.save();
    g.beginPath();
    g.arc(px, py, pkPxR * 0.94, 0, Math.PI * 2);
    g.clip();
    g.strokeStyle = 'rgba(224, 198, 150, 0.24)';
    g.lineWidth = Math.max(0.8, pkPxR * 0.07);
    const step = pkPxR * 0.36;
    for (let d = -pkPxR * 1.4; d <= pkPxR * 1.4; d += step) {
      g.beginPath();
      g.moveTo(px + d - pkPxR, py - pkPxR);
      g.lineTo(px + d + pkPxR, py + pkPxR);
      g.stroke();
      g.beginPath();
      g.moveTo(px + d + pkPxR, py - pkPxR);
      g.lineTo(px + d - pkPxR, py + pkPxR);
      g.stroke();
    }
    g.restore();

    g.beginPath();
    g.arc(px, py, pkPxR, 0, Math.PI * 2);
    g.lineWidth = Math.max(1.2, boardSize * 0.004);
    g.strokeStyle = '#241107';
    g.stroke();
  }

  g.restore(); // unclip surface
  g.restore();
}

/** Draw a Carrom man or Queen at canvas `(cx, cy)` with pixel radius `r`. */
export function drawCarromPiece(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  kind: Exclude<BodyKind, 'striker'>,
  opts: { dim?: boolean } = {},
): void {
  if (kind === 'white') {
    drawDisc(g, cx, cy, r, '#f6ecd2', '#9d7c4c', { dim: opts.dim });
  } else if (kind === 'black') {
    drawDisc(g, cx, cy, r, '#2d221c', '#6e5849', { dim: opts.dim });
  } else {
    drawDisc(g, cx, cy, r, '#c81e3a', '#741122', { dim: opts.dim });
  }
}

/** Draw the ornate Carrom striker at `(cx, cy)` with pixel radius `r`. */
export function drawCarromStriker(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  opts: { active?: boolean; blocked?: boolean } = {},
): void {
  const rim = opts.blocked ? '#ef4444' : opts.active ? '#d97706' : '#78350f';
  drawDisc(g, cx, cy, r, '#fdf6e4', rim, { selected: opts.active && !opts.blocked, rings: true });

  // Inner geometric striker rosette
  g.save();
  if (opts.blocked) {
    g.beginPath();
    g.arc(cx, cy, r * 1.24, 0, Math.PI * 2);
    g.strokeStyle = '#ef4444';
    g.lineWidth = Math.max(2, r * 0.2);
    g.stroke();
  }

  g.strokeStyle = opts.blocked ? '#dc2626' : '#b91c1c';
  g.lineWidth = Math.max(1, r * 0.09);
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const x1 = cx + Math.cos(a) * r * 0.62;
    const y1 = cy + Math.sin(a) * r * 0.62;
    const x2 = cx + Math.cos(a + Math.PI) * r * 0.62;
    const y2 = cy + Math.sin(a + Math.PI) * r * 0.62;
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
  }
  g.stroke();

  g.beginPath();
  g.arc(cx, cy, r * 0.22, 0, Math.PI * 2);
  g.fillStyle = opts.blocked ? '#ef4444' : '#b45309';
  g.fill();
  g.restore();
}

/** Draw compact pocketed-piece status tray (remaining pieces + Queen status). */
export function drawTrayInfo(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  whiteLeft: number,
  blackLeft: number,
  queenState: 'on-board' | 'pending' | 'covered',
  queenHolder: 0 | 1 | null,
  boardNum: number,
  matchMode: 'one' | '25' | '3boards',
): void {
  const qText =
    queenState === 'on-board'
      ? 'Queen: On board'
      : queenState === 'pending'
        ? `Queen: Cover (${queenHolder === 0 ? 'White' : 'Black'})!`
        : `Queen: ${queenHolder === 0 ? 'White' : 'Black'}`;
  const boardPrefix = matchMode === 'one' ? '' : `Board ${boardNum} · `;
  const txt = `${boardPrefix}W:${whiteLeft}  B:${blackLeft}  ·  ${qText}`;
  pill(g, txt, cx, cy, {
    size: 11.5,
    bg: 'rgba(28, 15, 8, 0.84)',
    fg: queenState === 'pending' ? '#fca5a5' : '#f3ead3',
    border: queenState === 'pending' ? '#ef4444' : 'rgba(232, 182, 76, 0.4)',
    font: UI_FONT,
  });
}

/**
 * Ray-cast from striker origin along local angle to find first piece or wall hit for the long aim guide.
 */
export function raycastAim(
  pieces: readonly { x: number; y: number; pocketed?: boolean }[],
  originBoard: Pt,
  dirBoard: Pt,
  maxDist: number,
): { dist: number; hitPiece: Pt | null } {
  let bestT = maxDist;
  let hitPiece: Pt | null = null;

  // Cushion walls at STRIKER_R .. 1 - STRIKER_R
  if (dirBoard.x > 1e-6) bestT = Math.min(bestT, (1 - STRIKER_R - originBoard.x) / dirBoard.x);
  else if (dirBoard.x < -1e-6) bestT = Math.min(bestT, (STRIKER_R - originBoard.x) / dirBoard.x);
  if (dirBoard.y > 1e-6) bestT = Math.min(bestT, (1 - STRIKER_R - originBoard.y) / dirBoard.y);
  else if (dirBoard.y < -1e-6) bestT = Math.min(bestT, (STRIKER_R - originBoard.y) / dirBoard.y);

  const sumR = STRIKER_R + PIECE_R;
  const sumR2 = sumR * sumR;

  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i]!;
    if (p.pocketed) continue;
    const ocx = originBoard.x - p.x;
    const ocy = originBoard.y - p.y;
    const b = ocx * dirBoard.x + ocy * dirBoard.y;
    const c = ocx * ocx + ocy * ocy - sumR2;
    const disc = b * b - c;
    if (disc < 0) continue;
    const t = -b - Math.sqrt(disc);
    if (t > 0 && t < bestT) {
      bestT = t;
      hitPiece = { x: p.x, y: p.y };
    }
  }

  return { dist: Math.max(0, bestT), hitPiece };
}
