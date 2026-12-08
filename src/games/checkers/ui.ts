/**
 * Checkers / Draughts UI:
 * - Classic diner-style red-and-black framed board with cream & warm brown squares on WOOD table.
 * - Board frame & squares baked into static layer; pieces drawn with drawDisc (red & black-ish with rims, crown mark for kings).
 * - Tap piece -> legal targets highlighted; multi-jumps support hop-by-hop OR unambiguous final-square tap.
 * - Forced capture: only pieces that must capture are selectable, with visual ring & hint pill.
 * - Hop-by-hop Motion.path animation with captured pieces fading out as they are jumped.
 * - Responsive from 360px portrait phones to wide desktops; captured counts shown on player plates.
 */
import {
  BoardTable,
  cellCenter,
  cellRect,
  drawDisc,
  drawHighlight,
  drawSeatPlate,
  drawText,
  fitSquareGrid,
  hitGrid,
  Motion,
  pill,
  roundRect,
  WOOD,
  type PathPoint,
  type Pt,
  type SquareGrid,
} from '../../board';
import type { GameUI, Seat, UICtx } from '../types';
import {
  generateLegalMoves,
  initialPieceCount,
  isKing,
  pieceOwner,
} from './rules';
import type {
  CheckersAction,
  CheckersLastMove,
  CheckersMove,
  CheckersSettings,
  CheckersView,
} from './types';

export const RED_DISC_FILL = '#d62828';
export const RED_DISC_RIM = '#7f1d1d';
export const BLACK_DISC_FILL = '#222227';
export const BLACK_DISC_RIM = '#c2c4d0';
export const RED_SEAT_COLOR = '#dc2626';
export const BLACK_SEAT_COLOR = '#3f3f46';

const LIGHT_SQ = '#f3e6cb';
const DARK_SQ = '#7d503b';
const FRAME_OUTER = '#181414';
const FRAME_STRIPE = '#b91c1c';
const FRAME_GOLD = '#e8b64c';

interface Layout {
  landscape: boolean;
  grid: SquareGrid;
  framePad: number;
  topPlate: Pt;
  bottomPlate: Pt;
  plateScale: number;
  hintPos: Pt;
  infoPos: Pt | null;
}

function sqToCell(sq: number, size: 8 | 10, flipped: boolean): { col: number; row: number } {
  const r = Math.floor(sq / size);
  const c = sq % size;
  return flipped ? { col: size - 1 - c, row: size - 1 - r } : { col: c, row: r };
}

function cellToSq(col: number, row: number, size: 8 | 10, flipped: boolean): number {
  const c = flipped ? size - 1 - col : col;
  const r = flipped ? size - 1 - row : row;
  return r * size + c;
}

function sqCenter(grid: SquareGrid, sq: number, size: 8 | 10, flipped: boolean): Pt {
  const { col, row } = sqToCell(sq, size, flipped);
  return cellCenter(grid, col, row);
}

function computeLayout(w: number, h: number, n: 8 | 10): Layout {
  const landscape = w >= h * 1.06;
  if (landscape) {
    const panelW = Math.max(180, Math.min(255, Math.round(w * 0.27)));
    const grid = fitSquareGrid(w, h, n, { right: panelW }, 18);
    const framePad = Math.max(10, Math.min(18, Math.round(grid.cell * 0.24)));
    const panelX = grid.x + grid.size + framePad + (w - (grid.x + grid.size + framePad)) / 2;
    const plateScale = Math.max(0.76, Math.min(1.02, (w - (grid.x + grid.size + framePad) - 12) / 185));
    const topY = Math.max(36, grid.y + 22);
    const botY = Math.min(h - 36, grid.y + grid.size - 22);
    const midY = (topY + botY) / 2;
    return {
      landscape,
      grid,
      framePad,
      topPlate: { x: panelX, y: topY },
      bottomPlate: { x: panelX, y: botY },
      plateScale,
      hintPos: { x: panelX, y: midY + 22 },
      infoPos: { x: panelX, y: midY - 14 },
    };
  }

  // Portrait: top plate above board, bottom plate below board
  const tight = h < w + 120;
  const topMargin = tight ? 48 : 58;
  const bottomMargin = tight ? 48 : 62;
  const grid = fitSquareGrid(w, h, n, { top: topMargin, bottom: bottomMargin }, 12);
  const framePad = Math.max(8, Math.min(14, Math.round(grid.cell * 0.2)));
  const plateScale = Math.max(0.75, Math.min(1, (w - 24) / 240));
  const topY = Math.max(24, (grid.y - framePad) / 2);
  const botBoardEdge = grid.y + grid.size + framePad;
  const botY = Math.min(h - 24, botBoardEdge + (h - botBoardEdge) / 2);
  return {
    landscape,
    grid,
    framePad,
    topPlate: { x: w / 2, y: topY },
    bottomPlate: { x: w / 2, y: botY },
    plateScale,
    hintPos: { x: w / 2, y: grid.y + grid.size / 2 },
    infoPos: null,
  };
}

function drawStaticBoard(g: CanvasRenderingContext2D, w: number, h: number, size: 8 | 10): void {
  const { grid, framePad } = computeLayout(w, h, size);
  const fx = grid.x - framePad;
  const fy = grid.y - framePad;
  const fs = grid.size + framePad * 2;

  g.save();
  // Frame drop shadow
  roundRect(g, fx + 3, fy + 5, fs, fs, 12);
  g.fillStyle = 'rgba(0, 0, 0, 0.42)';
  g.fill();

  // Outer black diner frame
  roundRect(g, fx, fy, fs, fs, 12);
  g.fillStyle = FRAME_OUTER;
  g.fill();

  // Classic diner red inlay stripe inside the frame
  const stripeInset = Math.max(3, Math.round(framePad * 0.34));
  roundRect(g, fx + stripeInset, fy + stripeInset, fs - stripeInset * 2, fs - stripeInset * 2, 8);
  g.lineWidth = Math.max(2, Math.round(framePad * 0.24));
  g.strokeStyle = FRAME_STRIPE;
  g.stroke();

  // Thin gold hairline around playing surface
  roundRect(g, grid.x - 1.5, grid.y - 1.5, grid.size + 3, grid.size + 3, 3);
  g.lineWidth = 1.5;
  g.strokeStyle = FRAME_GOLD;
  g.stroke();

  // Clip board squares
  roundRect(g, grid.x, grid.y, grid.size, grid.size, 2);
  g.save();
  g.clip();

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const rect = cellRect(grid, c, r);
      const dark = ((r + c) & 1) === 1;
      g.fillStyle = dark ? DARK_SQ : LIGHT_SQ;
      g.fillRect(rect.x, rect.y, rect.w + 0.5, rect.h + 0.5);
    }
  }

  g.restore();
  g.restore();
}

function drawCheckerDisc(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  piece: number,
  opts: { selected?: boolean; dim?: boolean; kingOverride?: boolean } = {},
): void {
  const owner = pieceOwner(piece);
  if (owner === null) return;
  const fill = owner === 0 ? RED_DISC_FILL : BLACK_DISC_FILL;
  const rim = owner === 0 ? RED_DISC_RIM : BLACK_DISC_RIM;
  const king = opts.kingOverride !== undefined ? opts.kingOverride : isKing(piece);
  drawDisc(g, cx, cy, r, fill, rim, {
    selected: opts.selected,
    king,
    dim: opts.dim,
    rings: true,
  });
  if (owner === 1) {
    // Crisp specular bevel highlight so black pieces stay distinct from dark squares
    g.save();
    g.beginPath();
    g.arc(cx, cy, r * 0.88, -Math.PI * 0.88, -Math.PI * 0.14);
    g.lineWidth = Math.max(1.2, r * 0.11);
    g.lineCap = 'round';
    g.strokeStyle = opts.dim ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.34)';
    g.stroke();
    g.restore();
  }
}

function pathStartsWith(full: readonly number[], prefix: readonly number[]): boolean {
  if (prefix.length > full.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (full[i] !== prefix[i]) return false;
  }
  return true;
}

function pathEqual(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && pathStartsWith(a, b);
}

interface CaptureFade {
  sq: number;
  piece: number;
  step: number;
}

interface ActiveAnim {
  key: string;
  start: number;
  stepDur: number;
  hopCount: number;
  lastStepSound: number;
  promoted: boolean;
  promoPlayed: boolean;
  caps: CaptureFade[];
}

export function createUI(ctx: UICtx<CheckersAction, CheckersSettings>): GameUI<CheckersView> {
  let view: CheckersView | null = null;
  let canAct = false;
  let flipped = false;
  let userFlipped = false;
  let lastViewer: Seat | null = null;
  let lastMoves = -1;
  let lastSize: 8 | 10 = 8;
  let prevBoard: number[] | null = null;

  let pendingPath: number[] = [];
  let hintText: string | null = null;
  let hintUntil = 0;

  let pendingAnim: { move: CheckersLastMove; oldBoard: number[] } | null = null;
  let activeAnim: ActiveAnim | null = null;
  let lastLayout: Layout | null = null;

  const motion = new Motion(220);

  const getLegal = (v: CheckersView): CheckersMove[] => {
    if (v.over) return [];
    return generateLegalMoves(v.board, v.turn, v.size, v.settings);
  };

  const computeSelectionContext = (v: CheckersView) => {
    const legal = canAct && !v.over ? getLegal(v) : [];
    const forced = v.settings.variant === 'international' || v.settings.forcedCapture;
    const hasCapture = legal.some((m) => m.captured.length > 0);
    const hasForcedCapture = forced && hasCapture;
    const selectable = new Set<number>();
    for (const m of legal) selectable.add(m.path[0]!);

    const matching = pendingPath.length > 0 ? legal.filter((m) => pathStartsWith(m.path, pendingPath)) : [];
    const nextHops = new Set<number>();
    for (const m of matching) {
      if (m.path.length > pendingPath.length) {
        nextHops.add(m.path[pendingPath.length]!);
      }
    }

    // Unambiguous final squares for multi-jumps (beyond 1 hop from pendingPath)
    const endCounts = new Map<number, CheckersMove[]>();
    for (const m of matching) {
      if (m.path.length > pendingPath.length + 1) {
        const endSq = m.path[m.path.length - 1]!;
        const list = endCounts.get(endSq) ?? [];
        list.push(m);
        endCounts.set(endSq, list);
      }
    }
    const directFinals = new Map<number, CheckersMove>();
    for (const [endSq, list] of endCounts) {
      if (list.length === 1 && !nextHops.has(endSq)) {
        directFinals.set(endSq, list[0]!);
      }
    }

    const previewCaptured = new Set<number>();
    if (pendingPath.length > 1 && matching.length > 0) {
      const refMove = matching[0]!;
      for (let i = 0; i < pendingPath.length - 1 && i < refMove.captured.length; i++) {
        previewCaptured.add(refMove.captured[i]!);
      }
    }

    return { legal, hasForcedCapture, selectable, matching, nextHops, directFinals, previewCaptured };
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const lay = computeLayout(w, h, v.size);
    lastLayout = lay;
    const { grid } = lay;
    const discR = grid.cell * 0.38;

    // Kick off queued hop-by-hop animation
    if (pendingAnim) {
      const { move, oldBoard } = pendingAnim;
      pendingAnim = null;
      const path = move.path;
      if (path.length >= 2) {
        const stepDur = move.captured.length > 0 ? 185 : 165;
        const hopH = move.captured.length > 0 ? Math.max(7, grid.cell * 0.28) : Math.max(3, grid.cell * 0.1);
        const pts: PathPoint[] = [sqCenter(grid, path[0]!, v.size, flipped)];
        for (let i = 1; i < path.length; i++) {
          pts.push({ ...sqCenter(grid, path[i]!, v.size, flipped), dur: stepDur, hop: hopH });
        }
        const toSq = path[path.length - 1]!;
        const key = `piece:${toSq}`;
        motion.path(key, pts, stepDur, { now });
        activeAnim = {
          key,
          start: now,
          stepDur,
          hopCount: path.length - 1,
          lastStepSound: 0,
          promoted: move.promoted,
          promoPlayed: false,
          caps: move.captured.map((csq, idx) => ({
            sq: csq,
            piece: oldBoard[csq] ?? (v.turn === 0 ? 1 : -1),
            step: idx + 1,
          })),
        };
      }
    }

    // Sync hop/capture/crown sounds with active path animation
    if (activeAnim) {
      const step = motion.pathStep(activeAnim.key, now);
      if (step > activeAnim.lastStepSound && step <= activeAnim.hopCount) {
        activeAnim.lastStepSound = step;
        ctx.sound(activeAnim.caps.length > 0 ? 'capture' : 'hop');
      }
      if (!motion.pathBusy(activeAnim.key, now)) {
        if (activeAnim.promoted && !activeAnim.promoPlayed) {
          activeAnim.promoPlayed = true;
          ctx.sound('claim');
        }
        const fadeEnd = activeAnim.start + activeAnim.hopCount * activeAnim.stepDur + 260;
        if (now >= fadeEnd) {
          activeAnim = null;
        }
      }
    }

    // Last move highlights
    if (v.lastMove && v.lastMove.path.length >= 2) {
      const fromSq = v.lastMove.path[0]!;
      const toSq = v.lastMove.path[v.lastMove.path.length - 1]!;
      for (const sq of [fromSq, toSq]) {
        const c = sqToCell(sq, v.size, flipped);
        const r = cellRect(grid, c.col, c.row);
        drawHighlight(g, r.x, r.y, r.w, r.h, 'last');
      }
    }

    const sel = computeSelectionContext(v);

    // Forced capture rings on selectable pieces before a piece is selected
    if (canAct && !v.over && sel.hasForcedCapture && pendingPath.length === 0) {
      for (const sq of sel.selectable) {
        const c = sqToCell(sq, v.size, flipped);
        const r = cellRect(grid, c.col, c.row);
        g.save();
        roundRect(g, r.x + 2, r.y + 2, r.w - 4, r.h - 4, r.w * 0.14);
        g.lineWidth = Math.max(2, grid.cell * 0.06);
        g.strokeStyle = 'rgba(245, 158, 11, 0.85)';
        g.stroke();
        g.restore();
      }
    }

    // Selected square & legal landing squares
    if (pendingPath.length > 0) {
      const originSq = pendingPath[0]!;
      const oc = sqToCell(originSq, v.size, flipped);
      const oRect = cellRect(grid, oc.col, oc.row);
      drawHighlight(g, oRect.x, oRect.y, oRect.w, oRect.h, 'select');

      if (pendingPath.length > 1) {
        // Draw hop trail for mid-multi-jump preview
        g.save();
        g.beginPath();
        for (let i = 0; i < pendingPath.length; i++) {
          const pt = sqCenter(grid, pendingPath[i]!, v.size, flipped);
          if (i === 0) g.moveTo(pt.x, pt.y);
          else g.lineTo(pt.x, pt.y);
        }
        g.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        g.lineWidth = Math.max(2.5, grid.cell * 0.08);
        g.setLineDash([5, 5]);
        g.stroke();
        g.restore();
      }

      for (const sq of sel.nextHops) {
        const c = sqToCell(sq, v.size, flipped);
        const r = cellRect(grid, c.col, c.row);
        drawHighlight(g, r.x, r.y, r.w, r.h, 'target');
      }

      for (const sq of sel.directFinals.keys()) {
        const c = sqToCell(sq, v.size, flipped);
        const r = cellRect(grid, c.col, c.row);
        drawHighlight(g, r.x, r.y, r.w, r.h, 'target');
      }
    }

    // Fading captured pieces during hop-by-hop animation
    let maxAnimWait = 0;
    if (activeAnim) {
      for (const cap of activeAnim.caps) {
        const fadeStart = activeAnim.start + (cap.step - 0.5) * activeAnim.stepDur;
        const fadeDur = 240;
        const pt = sqCenter(grid, cap.sq, v.size, flipped);
        if (now < fadeStart) {
          drawCheckerDisc(g, pt.x, pt.y, discR, cap.piece);
        } else if (now < fadeStart + fadeDur) {
          const t = (now - fadeStart) / fadeDur;
          g.save();
          g.globalAlpha = Math.max(0, 1 - t);
          drawCheckerDisc(g, pt.x, pt.y, discR * (1 - 0.22 * t), cap.piece);
          g.restore();
        }
        maxAnimWait = Math.max(maxAnimWait, fadeStart + fadeDur - now);
      }
    }

    // Draw all pieces on board
    const originSq = pendingPath.length > 0 ? pendingPath[0]! : -1;
    const previewSq = pendingPath.length > 1 ? pendingPath[pendingPath.length - 1]! : -1;

    for (let sq = 0; sq < v.board.length; sq++) {
      const p = v.board[sq]!;
      if (p === 0) continue;
      // If user is mid-multi-jump preview, hide the piece at originSq and draw it at previewSq later
      if (previewSq >= 0 && sq === originSq) continue;

      const target = sqCenter(grid, sq, v.size, flipped);
      const pos = motion.at(`piece:${sq}`, target, now, 0);

      const isAnimatingThis = activeAnim && activeAnim.key === `piece:${sq}` && motion.pathBusy(activeAnim.key, now);
      const kingOverride = isAnimatingThis && activeAnim?.promoted ? false : undefined;

      const owner = pieceOwner(p);
      const dim =
        sel.previewCaptured.has(sq) ||
        (canAct &&
          !v.over &&
          sel.hasForcedCapture &&
          pendingPath.length === 0 &&
          owner === v.turn &&
          !sel.selectable.has(sq));

      drawCheckerDisc(g, pos.x, pos.y, discR, p, {
        selected: pendingPath.length === 1 && sq === originSq,
        dim,
        kingOverride,
      });
    }

    // Draw mid-multi-jump preview piece at its intermediate square
    if (previewSq >= 0 && originSq >= 0) {
      const originPiece = v.board[originSq]!;
      const pt = sqCenter(grid, previewSq, v.size, flipped);
      drawCheckerDisc(g, pt.x, pt.y, discR, originPiece, { selected: true });
    }

    // Count remaining & captured pieces per seat
    let s0Left = 0;
    let s1Left = 0;
    for (let i = 0; i < v.board.length; i++) {
      const p = v.board[i]!;
      if (p > 0) s0Left++;
      else if (p < 0) s1Left++;
    }
    const startCount = initialPieceCount(v.size);
    const capturedBy: [number, number] = [startCount - s1Left, startCount - s0Left];
    const leftBy: [number, number] = [s0Left, s1Left];

    // Top & bottom seat plates
    const topSeat: 0 | 1 = flipped ? 0 : 1;
    const botSeat: 0 | 1 = flipped ? 1 : 0;
    const drawPlateForSeat = (seat: 0 | 1, pt: Pt) => {
      drawSeatPlate(
        g,
        {
          name: v.names[seat] ?? (seat === 0 ? 'Red' : 'Black'),
          color: seat === 0 ? RED_SEAT_COLOR : BLACK_SEAT_COLOR,
          sub: `Cap: ${capturedBy[seat]} · ${leftBy[seat]} left`,
          active: !v.over && v.turn === seat,
          bot: ctx.players[seat]?.kind === 'bot',
          badge: v.over && v.winner === seat ? '★' : undefined,
        },
        pt.x,
        pt.y,
        lay.plateScale,
        WOOD,
      );
    };
    drawPlateForSeat(topSeat, lay.topPlate);
    drawPlateForSeat(botSeat, lay.bottomPlate);

    // Side panel info in landscape
    if (lay.infoPos) {
      const variantLabel = v.settings.variant === 'international' ? 'International 10×10' : 'English 8×8';
      drawText(g, variantLabel, lay.infoPos.x, lay.infoPos.y, {
        size: 13,
        color: WOOD.ink,
        weight: 700,
      });
      const progLabel = `No-capture: ${v.noProgress}/${v.settings.drawAfter}`;
      drawText(g, progLabel, lay.infoPos.x, lay.infoPos.y + 18, {
        size: 11,
        color: WOOD.dimInk,
        weight: 600,
      });
    }

    // Hint pill (forced capture or invalid selection)
    const activeHint =
      hintText && now < hintUntil
        ? hintText
        : canAct && !v.over && sel.hasForcedCapture
          ? v.settings.variant === 'international'
            ? `Must capture (${sel.legal[0]!.captured.length} max)`
            : 'Capture required'
          : pendingPath.length > 1
            ? 'Tap next hop or final square'
            : null;

    if (activeHint) {
      const hy = lay.landscape ? lay.hintPos.y : grid.y + grid.size + lay.framePad - 2;
      const hx = lay.landscape ? lay.hintPos.x : w / 2;
      pill(g, activeHint, hx, hy, {
        size: 11,
        bg: 'rgba(24, 13, 7, 0.9)',
        fg: '#fde68a',
        border: '#f59e0b',
      });
    }

    motion.endFrame();
    const waitMs = Math.max(motion.remaining(now), maxAnimWait, hintText && now < hintUntil ? hintUntil - now : 0);
    if (waitMs > 0) table.pc.animate(waitMs);
  };

  const table = new BoardTable(ctx.mount, draw, {
    theme: WOOD,
    staticDraw: (g, w, h) => drawStaticBoard(g, w, h, view?.size ?? lastSize),
  });

  const updateBar = () => {
    const v = view;
    if (!v) return table.bar.set([]);
    const buttons = [];
    if (pendingPath.length > 0 && canAct && !v.over) {
      buttons.push({
        label: pendingPath.length > 1 ? 'Cancel jump' : 'Deselect',
        onClick: () => {
          pendingPath = [];
          updateBar();
          table.pc.redraw();
        },
      });
    }
    buttons.push({
      label: 'Flip board',
      onClick: () => {
        flipped = !flipped;
        userFlipped = true;
        table.pc.redraw();
      },
    });
    table.bar.set(buttons);
  };

  const onDown = (e: PointerEvent) => {
    const v = view;
    if (!v || !canAct || v.over || !lastLayout) return;
    const p = table.pc.point(e);
    const cell = hitGrid(lastLayout.grid, p);
    if (!cell) {
      if (pendingPath.length > 0) {
        pendingPath = [];
        updateBar();
        table.pc.redraw();
      }
      return;
    }

    const sq = cellToSq(cell.col, cell.row, v.size, flipped);
    const sel = computeSelectionContext(v);

    if (pendingPath.length === 0) {
      if (sel.selectable.has(sq)) {
        pendingPath = [sq];
        ctx.sound('click');
        updateBar();
        table.pc.redraw();
      } else if (pieceOwner(v.board[sq]!) === v.turn) {
        ctx.sound('error');
        hintText = sel.hasForcedCapture ? 'Must capture!' : 'Piece cannot move';
        hintUntil = performance.now() + 1400;
        table.pc.animate(1450);
        table.pc.redraw();
      }
      return;
    }

    // 1. Direct unambiguous final-square tap
    const direct = sel.directFinals.get(sq);
    if (direct) {
      pendingPath = [];
      updateBar();
      ctx.act({ t: 'move', path: direct.path });
      return;
    }

    // 2. Step-by-step next hop
    if (sel.nextHops.has(sq)) {
      const nextPath = [...pendingPath, sq];
      const exact = sel.matching.find((m) => pathEqual(m.path, nextPath));
      const longer = sel.matching.filter((m) => m.path.length > nextPath.length && pathStartsWith(m.path, nextPath));
      if (exact && longer.length === 0) {
        pendingPath = [];
        updateBar();
        ctx.act({ t: 'move', path: exact.path });
      } else {
        pendingPath = nextPath;
        ctx.sound('hop');
        updateBar();
        table.pc.redraw();
      }
      return;
    }

    // 3. Clicking origin deselects
    if (pendingPath.length === 1 && sq === pendingPath[0]) {
      pendingPath = [];
      updateBar();
      table.pc.redraw();
      return;
    }

    // 4. Switching to another selectable piece when only 1 square was selected
    if (pendingPath.length === 1 && sel.selectable.has(sq)) {
      pendingPath = [sq];
      ctx.sound('click');
      updateBar();
      table.pc.redraw();
      return;
    }

    // 5. Clicking elsewhere cancels selection
    pendingPath = [];
    updateBar();
    table.pc.redraw();
  };

  table.pc.canvas.addEventListener('pointerdown', onDown);

  return {
    update(v, viewer, act) {
      if (viewer !== lastViewer && !userFlipped) {
        flipped = viewer === 1;
      }
      lastViewer = viewer;

      if (v.size !== lastSize) {
        lastSize = v.size;
        table.pc.invalidateStatic();
      }

      if (lastMoves >= 0 && v.moves > lastMoves && v.lastMove) {
        pendingAnim = { move: v.lastMove, oldBoard: prevBoard ?? v.board };
        table.pc.animate(Math.max(450, v.lastMove.path.length * 220 + 250));
      } else if (lastMoves < 0 || v.moves < lastMoves) {
        pendingAnim = null;
        activeAnim = null;
      }

      prevBoard = v.board.slice();
      view = v;
      canAct = act;
      lastMoves = v.moves;
      pendingPath = [];
      hintText = null;
      updateBar();
      table.pc.redraw();
    },
    destroy() {
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.destroy();
    },
  };
}
