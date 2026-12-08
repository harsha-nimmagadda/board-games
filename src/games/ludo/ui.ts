/**
 * Ludo UI:
 * - Bright painted 15×15 cross board baked into the static layer (yards, 52-square track, stars, arrows, home columns, centre triangles).
 * - Responsive from 360px portrait phones to wide desktops.
 * - Die roll animation, pulsing legal tokens, Motion.path hopping with hop/capture/claim sounds, stack counts, and accessible action bar.
 */
import {
  BoardTable,
  cellCenter,
  cellRect,
  DiceRoll,
  drawDie,
  drawHighlight,
  drawPawn,
  drawRollPrompt,
  drawSeatPlate,
  drawText,
  fitSquareGrid,
  hitDie,
  Motion,
  roundRect,
  type PathPoint,
  type Pt,
  type SquareGrid,
} from '../../board';
import type { GameUI, Seat, UICtx } from '../types';
import {
  boardCellPoint,
  ENTRY_TRACK_INDICES,
  HOME_COLUMNS,
  homeGoalSlotPoint,
  LUDO_COLORS,
  LUDO_THEME,
  progressToCell,
  STAR_TRACK_INDICES,
  START_TRACK_INDICES,
  TRACK_CELLS,
  YARD_ORIGINS,
  yardSlotPoint,
} from './board';
import {
  computeMove,
  legalTokens,
  type LudoAction,
  type LudoSettings,
  type LudoView,
} from './engine';

interface Layout {
  landscape: boolean;
  grid: SquareGrid;
  dieX: number;
  dieY: number;
  dieSize: number;
  plates: Pt[];
  plateScale: number;
}

function computeLayout(w: number, h: number, nPlayers: number): Layout {
  const landscape = w >= h * 1.12;
  if (landscape) {
    const panelW = Math.max(150, Math.min(240, Math.round(w * 0.27)));
    const grid = fitSquareGrid(w, h, 15, { right: panelW }, 10);
    const panelX = grid.x + grid.size + (w - grid.x - grid.size) / 2;
    const dieSize = Math.min(66, Math.max(46, Math.round(Math.min(panelW * 0.36, h * 0.16))));
    const dieX = panelX;
    const dieY = grid.y + dieSize * 0.65 + 6;

    const topY = dieY + dieSize * 0.5 + 38;
    const availH = Math.max(80, grid.y + grid.size - topY);
    const step = availH / Math.max(1, nPlayers);
    const plateScale = Math.min(1, panelW / 185, step / 46);
    const plates = Array.from({ length: nPlayers }, (_, i) => ({
      x: panelX,
      y: topY + step * (i + 0.5),
    }));
    return { landscape, grid, dieX, dieY, dieSize, plates, plateScale: Math.max(0.68, plateScale) };
  }

  const cols = nPlayers <= 3 ? nPlayers : 2;
  const rows = nPlayers <= 3 ? 1 : 2;
  const topMargin = rows === 1 ? 46 : 84;
  const bottomMargin = Math.max(76, Math.min(104, Math.round(h * 0.155)));
  const grid = fitSquareGrid(w, h, 15, { top: topMargin, bottom: bottomMargin }, 8);

  const colW = (w - 12) / Math.max(1, cols);
  const plateScale = Math.max(0.66, Math.min(0.95, colW / 145));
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

  const dieSize = Math.min(56, Math.max(42, Math.round(bottomMargin * 0.56)));
  const dieX = w / 2;
  const dieY = grid.y + grid.size + (h - (grid.y + grid.size)) * 0.43;
  return { landscape, grid, dieX, dieY, dieSize, plates, plateScale };
}

function drawStar(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, fill: string, stroke: string): void {
  g.save();
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? r : r * 0.44;
    const px = cx + Math.cos(a) * rad;
    const py = cy + Math.sin(a) * rad;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = Math.max(1, r * 0.14);
  g.strokeStyle = stroke;
  g.stroke();
  g.restore();
}

function drawArrow(g: CanvasRenderingContext2D, cx: number, cy: number, size: number, angle: number, color: string): void {
  g.save();
  g.translate(cx, cy);
  g.rotate(angle);
  g.beginPath();
  g.moveTo(size * 0.48, 0);
  g.lineTo(-size * 0.14, -size * 0.42);
  g.lineTo(-size * 0.14, -size * 0.16);
  g.lineTo(-size * 0.48, -size * 0.16);
  g.lineTo(-size * 0.48, size * 0.16);
  g.lineTo(-size * 0.14, size * 0.16);
  g.lineTo(-size * 0.14, size * 0.42);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.restore();
}

function drawStaticBoard(g: CanvasRenderingContext2D, w: number, h: number, v: LudoView | null, settings: LudoSettings): void {
  const nPlayers = v?.names.length ?? 4;
  const totalTokens = v?.settings.tokens ?? settings.tokens;
  const safeOn = v?.settings.safeSquares ?? settings.safeSquares;
  const { grid } = computeLayout(w, h, nPlayers);
  const c = grid.cell;

  g.save();
  // Outer frame + soft shadow
  const pad = Math.max(6, Math.round(c * 0.3));
  roundRect(g, grid.x - pad + 2, grid.y - pad + 4, grid.size + pad * 2, grid.size + pad * 2, 14);
  g.fillStyle = 'rgba(15, 23, 42, 0.22)';
  g.fill();

  roundRect(g, grid.x - pad, grid.y - pad, grid.size + pad * 2, grid.size + pad * 2, 14);
  g.fillStyle = '#fef9ef';
  g.fill();
  g.lineWidth = 2.5;
  g.strokeStyle = '#334155';
  g.stroke();

  // Clip inside board square
  roundRect(g, grid.x, grid.y, grid.size, grid.size, 6);
  g.save();
  g.clip();

  // Crisp ivory base for track cells
  g.fillStyle = '#ffffff';
  g.fillRect(grid.x, grid.y, grid.size, grid.size);

  // Draw 52 shared track cells
  for (let i = 0; i < TRACK_CELLS.length; i++) {
    const cell = TRACK_CELLS[i]!;
    const r = cellRect(grid, cell.col, cell.row);
    const startColorIdx = START_TRACK_INDICES.indexOf(i as (typeof START_TRACK_INDICES)[number]);
    const isStar = STAR_TRACK_INDICES.includes(i as (typeof STAR_TRACK_INDICES)[number]);
    const entryColorIdx = ENTRY_TRACK_INDICES.indexOf(i as (typeof ENTRY_TRACK_INDICES)[number]);

    if (startColorIdx >= 0) {
      g.fillStyle = LUDO_COLORS[startColorIdx]!.main;
    } else if (isStar && safeOn) {
      g.fillStyle = '#fef9c3';
    } else {
      g.fillStyle = i % 2 === 0 ? '#ffffff' : '#f8fafc';
    }
    g.fillRect(r.x, r.y, r.w + 0.4, r.h + 0.4);

    g.strokeStyle = 'rgba(15, 23, 42, 0.22)';
    g.lineWidth = 1;
    g.strokeRect(r.x, r.y, r.w, r.h);

    const ctr = cellCenter(grid, cell.col, cell.row);
    if (startColorIdx >= 0) {
      // White directional arrow on start squares: Red up (-pi/2), Green right (0), Yellow down (pi/2), Blue left (pi)
      const angles = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
      drawArrow(g, ctr.x, ctr.y, c * 0.56, angles[startColorIdx]!, 'rgba(255,255,255,0.92)');
    } else if (isStar && safeOn) {
      drawStar(g, ctr.x, ctr.y, c * 0.34, '#facc15', '#854d0e');
    } else if (entryColorIdx >= 0) {
      // Coloured arrow pointing inward into the home column
      const angles = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
      drawArrow(g, ctr.x, ctr.y, c * 0.54, angles[entryColorIdx]!, LUDO_COLORS[entryColorIdx]!.main);
    }
  }

  // Draw 4 home columns (5 squares each)
  for (let colIdx = 0; colIdx < 4; colIdx++) {
    const shade = LUDO_COLORS[colIdx]!;
    for (const cell of HOME_COLUMNS[colIdx]!) {
      const r = cellRect(grid, cell.col, cell.row);
      g.fillStyle = shade.main;
      g.fillRect(r.x, r.y, r.w + 0.4, r.h + 0.4);
      g.fillStyle = 'rgba(255, 255, 255, 0.16)';
      g.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h * 0.35);
      g.strokeStyle = 'rgba(15, 23, 42, 0.24)';
      g.lineWidth = 1;
      g.strokeRect(r.x, r.y, r.w, r.h);
    }
  }

  // Draw 4 home yards (6×6 corners)
  const activeColors = new Set(v?.colors ?? [0, 1, 2, 3]);
  for (let colIdx = 0; colIdx < 4; colIdx++) {
    const origin = YARD_ORIGINS[colIdx]!;
    const shade = LUDO_COLORS[colIdx]!;
    const yx = grid.x + origin.col * c;
    const yy = grid.y + origin.row * c;
    const ys = c * 6;
    const active = activeColors.has(colIdx);

    g.fillStyle = shade.main;
    g.fillRect(yx, yy, ys, ys);
    if (!active) {
      g.fillStyle = 'rgba(255, 255, 255, 0.42)';
      g.fillRect(yx, yy, ys, ys);
    }
    g.strokeStyle = 'rgba(15, 23, 42, 0.35)';
    g.lineWidth = 1.5;
    g.strokeRect(yx, yy, ys, ys);

    // Inner white yard pocket
    const inset = c * 0.85;
    roundRect(g, yx + inset, yy + inset, ys - inset * 2, ys - inset * 2, c * 0.55);
    g.fillStyle = '#fffdf9';
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = shade.dark;
    g.stroke();

    // Token home bases inside yard
    const baseR = Math.max(5, c * 0.52);
    for (let ti = 0; ti < totalTokens; ti++) {
      const pt = yardSlotPoint(grid, colIdx, ti, totalTokens);
      g.beginPath();
      g.arc(pt.x, pt.y, baseR, 0, Math.PI * 2);
      g.fillStyle = active ? shade.light : '#e2e8f0';
      g.fill();
      g.lineWidth = 1.5;
      g.strokeStyle = active ? shade.dark : '#94a3b8';
      g.stroke();
    }
  }

  // Centre 3×3 Home Triangles (cols 6..8, rows 6..8)
  const cx0 = grid.x + 6 * c;
  const cy0 = grid.y + 6 * c;
  const cs = c * 3;
  const midX = cx0 + cs / 2;
  const midY = cy0 + cs / 2;

  const triangles: readonly [number, Pt, Pt][] = [
    [0, { x: cx0, y: cy0 + cs }, { x: cx0 + cs, y: cy0 + cs }], // Red (bottom)
    [1, { x: cx0, y: cy0 }, { x: cx0, y: cy0 + cs }],           // Green (left)
    [2, { x: cx0, y: cy0 }, { x: cx0 + cs, y: cy0 }],           // Yellow (top)
    [3, { x: cx0 + cs, y: cy0 }, { x: cx0 + cs, y: cy0 + cs }], // Blue (right)
  ];

  for (const [colIdx, p1, p2] of triangles) {
    const shade = LUDO_COLORS[colIdx]!;
    g.beginPath();
    g.moveTo(midX, midY);
    g.lineTo(p1.x, p1.y);
    g.lineTo(p2.x, p2.y);
    g.closePath();
    g.fillStyle = shade.main;
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = '#1e293b';
    g.stroke();
  }

  // Centre emblem
  g.beginPath();
  g.arc(midX, midY, c * 0.42, 0, Math.PI * 2);
  g.fillStyle = '#fef9c3';
  g.fill();
  g.lineWidth = 1.5;
  g.strokeStyle = '#854d0e';
  g.stroke();
  drawStar(g, midX, midY, c * 0.28, '#f59e0b', '#78350f');

  g.restore(); // unclip board

  // Crisp inner board border
  roundRect(g, grid.x, grid.y, grid.size, grid.size, 6);
  g.lineWidth = 2;
  g.strokeStyle = '#334155';
  g.stroke();

  g.restore();
}

interface TokenRenderTarget {
  seat: Seat;
  token: number;
  pt: Pt;
  r: number;
  stackCount: number;
  hiddenInStack: boolean;
}

export function createUI(ctx: UICtx<LudoAction, LudoSettings>): GameUI<LudoView> {
  let view: LudoView | null = null;
  let canAct = false;
  let lastRollSeq = -1;
  let lastMoveSeq = -1;
  let boardSig = '';
  let pendingMoveAnim = false;
  let pendingRollAnim = false;
  let pulseUntil = 0;

  let trackedHopKey: string | null = null;
  let trackedHopCount = 0;
  let lastHopStep = 0;
  let arrivalSoundPlayed = false;
  let pendingArrivalSound: 'capture' | 'claim' | null = null;

  const motion = new Motion(260);
  const dice = new DiceRoll(1, 600);
  let lastLayout: Layout | null = null;
  let drawnLegalTargets: { token: number; pt: Pt; r: number; destCell: { col: number; row: number } }[] = [];

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const n = v.names.length;
    const nTok = v.settings.tokens;
    const lay = computeLayout(w, h, n);
    lastLayout = lay;
    const { grid } = lay;

    // Trigger die roll animation on new rollSeq
    if (pendingRollAnim && v.lastRoll) {
      pendingRollAnim = false;
      dice.start(v.lastRoll.roll, now, 600);
      ctx.sound('dice');
      if (v.lastRoll.bustedSixes) ctx.sound('error');
    }

    // Trigger pawn hop + capture fly-back animation on new moveSeq
    if (pendingMoveAnim && v.lastMove) {
      pendingMoveAnim = false;
      const m = v.lastMove;
      const moverColor = v.colors[m.seat]!;
      const key = `tok:${m.seat}:${m.token}`;
      const startDelay = Math.max(0, dice.remaining(now));
      const hopMs = 120;
      const startPt =
        m.from === 0
          ? yardSlotPoint(grid, moverColor, m.token, nTok)
          : boardCellPoint(grid, progressToCell(moverColor, m.from));
      const pts: PathPoint[] = [startPt];
      for (const cell of m.path) {
        pts.push({
          ...boardCellPoint(grid, cell),
          dur: hopMs,
          hop: Math.max(5, grid.cell * 0.28),
        });
      }
      motion.path(key, pts, hopMs, { delay: startDelay, now });
      trackedHopKey = key;
      trackedHopCount = m.path.length;
      lastHopStep = 0;
      arrivalSoundPlayed = false;
      pendingArrivalSound = m.captured ? 'capture' : m.reachedHome ? 'claim' : null;

      // Animate captured token(s) flying back to yard once attacker lands
      const allCaptured = [
        ...(m.captured ? [m.captured] : []),
        ...(m.extraCaptured ?? []),
      ];
      if (allCaptured.length > 0 && m.path.length > 0) {
        const hitCell = m.path[m.path.length - 1]!;
        const hitPt = boardCellPoint(grid, hitCell);
        const capDelay = startDelay + m.path.length * hopMs;
        for (const cap of allCaptured) {
          const capKey = `tok:${cap.seat}:${cap.token}`;
          const capColor = v.colors[cap.seat]!;
          const homeYardPt = yardSlotPoint(grid, capColor, cap.token, nTok);
          motion.path(
            capKey,
            [hitPt, { ...homeYardPt, dur: 380, hop: Math.max(12, grid.cell * 0.55) }],
            380,
            { delay: capDelay, now },
          );
        }
      }
    }

    // Sync hop / capture / home sounds with Motion.path progress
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
      if (m.from >= 1 && m.from <= 57) {
        const fc = progressToCell(v.colors[m.seat]!, m.from);
        const fr = cellRect(grid, fc.col, fc.row);
        drawHighlight(g, fr.x, fr.y, fr.w, fr.h, 'last');
      }
      if (m.to >= 1 && m.to <= 57) {
        const tc = progressToCell(v.colors[m.seat]!, m.to);
        const tr = cellRect(grid, tc.col, tc.row);
        drawHighlight(g, tr.x, tr.y, tr.w, tr.h, 'last');
      }
    }

    // Legal tokens & destination target markers when waiting to pick a token
    const legal = !v.over && v.phase === 'move' && canAct ? legalTokens(v) : [];
    const legalSet = new Set(legal);
    if (legal.length > 0 && v.currentRoll !== null) {
      const shownDest = new Set<string>();
      for (const tok of legal) {
        const mv = computeMove(v, v.turn, tok, v.currentRoll);
        if (!mv || mv.path.length === 0) continue;
        const dest = mv.path[mv.path.length - 1]!;
        const k = `${dest.col},${dest.row}`;
        if (shownDest.has(k)) continue;
        shownDest.add(k);
        const r = cellRect(grid, dest.col, dest.row);
        drawHighlight(g, r.x, r.y, r.w, r.h, 'target');
      }
    }

    // Group stationary tokens by board square or yard/home slot
    const cellGroups = new Map<string, Map<Seat, number[]>>();
    const homeGroups = new Map<Seat, number[]>();
    const targets: TokenRenderTarget[][] = Array.from({ length: n }, () => []);

    for (let s = 0; s < n; s++) {
      const color = v.colors[s]!;
      for (let ti = 0; ti < nTok; ti++) {
        const pos = v.tokens[s]![ti]!;
        const key = `tok:${s}:${ti}`;
        if (pos === 0) {
          targets[s]![ti] = {
            seat: s,
            token: ti,
            pt: yardSlotPoint(grid, color, ti, nTok),
            r: Math.max(5.5, grid.cell * 0.4),
            stackCount: 1,
            hiddenInStack: false,
          };
        } else if (pos === 58) {
          const arr = homeGroups.get(s) ?? [];
          arr.push(ti);
          homeGroups.set(s, arr);
        } else {
          // Track or home column (1..57)
          if (motion.pathBusy(key, now)) {
            const cell = progressToCell(color, pos);
            targets[s]![ti] = {
              seat: s,
              token: ti,
              pt: boardCellPoint(grid, cell),
              r: Math.max(5, grid.cell * 0.34),
              stackCount: 1,
              hiddenInStack: false,
            };
          } else {
            const cell = progressToCell(color, pos);
            const ck = `${cell.col},${cell.row}`;
            let seatMap = cellGroups.get(ck);
            if (!seatMap) {
              seatMap = new Map<Seat, number[]>();
              cellGroups.set(ck, seatMap);
            }
            const arr = seatMap.get(s) ?? [];
            arr.push(ti);
            seatMap.set(s, arr);
          }
        }
      }
    }

    // Layout home-finished tokens inside their colour's centre triangle
    for (const [s, toks] of homeGroups) {
      const color = v.colors[s]!;
      toks.forEach((ti, idx) => {
        targets[s]![ti] = {
          seat: s,
          token: ti,
          pt: homeGoalSlotPoint(grid, color, idx, toks.length),
          r: Math.max(4.5, grid.cell * 0.25),
          stackCount: 1,
          hiddenInStack: false,
        };
      });
    }

    // Block indicator badges on squares with >= 2 same-colour tokens when blocks rule is ON
    if (v.settings.blocks) {
      for (const [ck, seatMap] of cellGroups) {
        const [colStr, rowStr] = ck.split(',');
        const cell = { col: Number(colStr), row: Number(rowStr) };
        for (const [s, toks] of seatMap) {
          if (toks.length >= 2) {
            const pos = v.tokens[s]![toks[0]!]!;
            if (pos >= 1 && pos <= 52) {
              const rect = cellRect(grid, cell.col, cell.row);
              g.save();
              roundRect(g, rect.x + 1.5, rect.y + 1.5, rect.w - 3, rect.h - 3, 4);
              g.strokeStyle = LUDO_COLORS[v.colors[s]!]!.dark;
              g.lineWidth = 2;
              g.stroke();
              g.restore();
            }
          }
        }
      }
    }

    // Layout cell groups (stacked same-colour tokens show count; multiple colours share cell nicely)
    for (const [ck, seatMap] of cellGroups) {
      const [colStr, rowStr] = ck.split(',');
      const base = boardCellPoint(grid, { col: Number(colStr), row: Number(rowStr) });
      const seatsHere = Array.from(seatMap.keys());
      const multi = seatsHere.length > 1;
      const r = multi ? Math.max(4.5, grid.cell * 0.23) : Math.max(5.5, grid.cell * 0.34);
      const spread = grid.cell * (seatsHere.length === 2 ? 0.2 : 0.22);

      seatsHere.forEach((s, idx) => {
        const toks = seatMap.get(s)!;
        const pt = multi
          ? {
              x: base.x + Math.cos((Math.PI * 2 * idx) / seatsHere.length - Math.PI / 4) * spread,
              y: base.y + Math.sin((Math.PI * 2 * idx) / seatsHere.length - Math.PI / 4) * spread,
            }
          : base;

        // If one of the tokens in a same-colour stack is legal, make it the visible representative
        const repIdx = toks.findIndex((t) => s === v.turn && legalSet.has(t));
        const visiblePos = repIdx >= 0 ? repIdx : 0;

        toks.forEach((ti, i) => {
          targets[s]![ti] = {
            seat: s,
            token: ti,
            pt,
            r,
            stackCount: toks.length,
            hiddenInStack: i !== visiblePos,
          };
        });
      });
    }

    // Draw inactive seats first, active seat on top, animating tokens very last
    const seatOrder = Array.from({ length: n }, (_, i) => i).sort((a, b) =>
      a === v.turn ? 1 : b === v.turn ? -1 : a - b,
    );
    const pulsePhase = now < pulseUntil ? 0.5 + 0.5 * Math.sin(now * 0.012) : 0.7;
    drawnLegalTargets = [];

    const drawList: TokenRenderTarget[] = [];
    const movingList: TokenRenderTarget[] = [];
    for (const s of seatOrder) {
      for (let ti = 0; ti < nTok; ti++) {
        const tgt = targets[s]![ti]!;
        if (motion.pathBusy(`tok:${s}:${ti}`, now)) movingList.push(tgt);
        else drawList.push(tgt);
      }
    }

    for (const tgt of [...drawList, ...movingList]) {
      const key = `tok:${tgt.seat}:${tgt.token}`;
      const p = motion.at(key, tgt.pt, now);
      if (tgt.hiddenInStack && !motion.pathBusy(key, now)) continue;
      const isLegal = tgt.seat === v.turn && legalSet.has(tgt.token) && canAct && !v.over;
      const color = LUDO_COLORS[v.colors[tgt.seat]!]!;

      if (isLegal && v.currentRoll !== null) {
        // Pulsing outer ring for legal tokens
        g.save();
        const ringR = tgt.r * (1.28 + 0.22 * pulsePhase);
        g.beginPath();
        g.arc(p.x, p.y, ringR, 0, Math.PI * 2);
        g.strokeStyle = `rgba(245, 158, 11, ${0.55 + 0.45 * pulsePhase})`;
        g.lineWidth = Math.max(2, tgt.r * 0.24);
        g.stroke();
        g.restore();

        const mv = computeMove(v, tgt.seat, tgt.token, v.currentRoll);
        if (mv && mv.path.length > 0) {
          drawnLegalTargets.push({
            token: tgt.token,
            pt: p,
            r: tgt.r,
            destCell: mv.path[mv.path.length - 1]!,
          });
        }
      }

      drawPawn(g, p.x, p.y, tgt.r, color, {
        selected: isLegal,
        stackCount: tgt.stackCount,
      });
    }

    // Draw player plates around the board
    for (let s = 0; s < n; s++) {
      const color = LUDO_COLORS[v.colors[s]!]!;
      const rank = v.finished.indexOf(s);
      const homeCount = v.tokens[s]!.filter((pos) => pos === 58).length;
      const sub = rank >= 0 ? `Finished #${rank + 1}` : `${homeCount}/${nTok} home`;
      const sp = lay.plates[s]!;
      drawSeatPlate(
        g,
        {
          name: v.names[s] ?? `P${s + 1}`,
          color: color.main,
          sub,
          active: !v.over && v.turn === s,
          out: rank >= 0,
          badge: rank >= 0 ? `#${rank + 1}` : undefined,
          bot: ctx.players[s]?.kind === 'bot',
        },
        sp.x,
        sp.y,
        lay.plateScale,
        LUDO_THEME,
      );
    }

    // Draw interactive die accented with the active player's colour
    const activeColor = LUDO_COLORS[v.colors[v.turn]!]!;
    const df = dice.frame(now);
    const canRollNow = canAct && !v.over && v.phase === 'roll';
    const showVal = v.phase === 'move' && v.currentRoll !== null ? v.currentRoll : df.face;
    drawDie(g, showVal, lay.dieX, lay.dieY + df.offsetY * lay.dieSize, lay.dieSize, {
      tilt: df.tilt,
      scale: df.scale,
      highlight: canRollNow && !df.rolling ? activeColor.main : null,
      borderColor: canRollNow ? activeColor.dark : undefined,
      dim: !canRollNow && v.phase === 'roll' && !df.rolling,
    });

    if (canRollNow && !df.rolling) {
      drawRollPrompt(
        g,
        lay.dieX,
        lay.dieY,
        lay.dieSize,
        v.sixStreak > 0 ? 'ROLL AGAIN' : 'TAP TO ROLL',
        activeColor.dark,
      );
    } else if (v.phase === 'move' && canAct && !df.rolling) {
      drawText(g, `Pick a token (${v.currentRoll})`, lay.dieX, lay.dieY + lay.dieSize / 2 + 12, {
        size: 12,
        color: activeColor.dark,
        outline: null,
        maxWidth: lay.landscape ? 150 : 220,
      });
    } else if (v.lastRoll && !df.rolling) {
      const who = v.names[v.lastRoll.seat] ?? '';
      const suffix = v.lastRoll.bustedSixes ? ' (3×6!)' : v.lastRoll.noMove ? ' (no move)' : '';
      drawText(g, `${who}: ${v.lastRoll.roll}${suffix}`, lay.dieX, lay.dieY + lay.dieSize / 2 + 12, {
        size: 12,
        color: LUDO_THEME.ink,
        outline: null,
        maxWidth: lay.landscape ? 150 : 220,
      });
    }

    motion.endFrame();
    const pulseRem = now < pulseUntil ? pulseUntil - now : 0;
    const waitMs = Math.max(dice.remaining(now), motion.remaining(now), pulseRem);
    if (waitMs > 0) table.pc.animate(waitMs);
  };

  const table = new BoardTable(ctx.mount, draw, {
    theme: LUDO_THEME,
    staticDraw: (g, w, h) => drawStaticBoard(g, w, h, view, ctx.settings),
  });

  const doRoll = () => {
    if (!canAct || !view || view.over || view.phase !== 'roll') return;
    ctx.act({ t: 'roll' });
  };

  const doMove = (token: number) => {
    if (!canAct || !view || view.over || view.phase !== 'move') return;
    ctx.sound('click');
    ctx.act({ t: 'move', token });
  };

  const describeTokenMove = (v: LudoView, tok: number): string => {
    const pos = v.tokens[v.turn]![tok]!;
    if (pos === 0) return `Token ${tok + 1}: Enter`;
    const mv = v.currentRoll !== null ? computeMove(v, v.turn, tok, v.currentRoll) : null;
    if (mv?.captured.length) return `Token ${tok + 1}: Capture!`;
    if (mv?.to === 58) return `Token ${tok + 1}: Home!`;
    if (pos >= 53) return `Token ${tok + 1}: Home ${pos - 52}`;
    return `Token ${tok + 1}: Sq ${pos}`;
  };

  const updateBar = () => {
    const v = view;
    if (!v || !canAct || v.over) return table.bar.set([]);
    if (v.phase === 'roll') {
      return table.bar.set([
        {
          label: v.sixStreak > 0 ? 'Roll Again! (6)' : 'Roll',
          primary: true,
          hint: 'Space / Enter',
          onClick: doRoll,
        },
      ]);
    }
    const legal = legalTokens(v);
    if (legal.length === 1) {
      return table.bar.set([
        {
          label: describeTokenMove(v, legal[0]!),
          primary: true,
          hint: 'Space / Enter',
          onClick: () => doMove(legal[0]!),
        },
      ]);
    }
    // Deduplicate identical yard/stacked options in the action bar only if they have the same pos, or show distinct tokens
    const seenPos = new Set<number>();
    const btns = [];
    for (const tok of legal) {
      const pos = v.tokens[v.turn]![tok]!;
      if (seenPos.has(pos)) continue;
      seenPos.add(pos);
      btns.push({
        label: describeTokenMove(v, tok),
        primary: btns.length === 0,
        hint: `Key ${btns.length + 1}`,
        onClick: () => doMove(tok),
      });
    }
    table.bar.set(btns);
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view || view.over || !lastLayout) return;
    const p = table.pc.point(e);
    if (view.phase === 'roll') {
      if (hitDie(lastLayout.dieX, lastLayout.dieY, lastLayout.dieSize, p, 12)) {
        doRoll();
      }
      return;
    }

    if (view.phase === 'move') {
      // Check tapped legal token first (closest hit within generous touch radius)
      let bestTok: number | null = null;
      let bestDist = Infinity;
      const hitRadius = Math.max(lastLayout.grid.cell * 0.72, 22);
      for (const item of drawnLegalTargets) {
        const d = Math.hypot(p.x - item.pt.x, p.y - item.pt.y);
        if (d <= Math.max(hitRadius, item.r * 1.6) && d < bestDist) {
          bestDist = d;
          bestTok = item.token;
        }
      }
      if (bestTok !== null) {
        doMove(bestTok);
        return;
      }

      // Also allow tapping a destination cell if uniquely matched to one legal move
      const destMatches = drawnLegalTargets.filter((item) => {
        const c = boardCellPoint(lastLayout!.grid, item.destCell);
        return Math.hypot(p.x - c.x, p.y - c.y) <= lastLayout!.grid.cell * 0.65;
      });
      if (destMatches.length >= 1) {
        const firstPos = view.tokens[view.turn]![destMatches[0]!.token]!;
        if (destMatches.every((m) => view!.tokens[view!.turn]![m.token] === firstPos)) {
          doMove(destMatches[0]!.token);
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
      if (view.phase === 'roll') {
        doRoll();
      } else {
        const legal = legalTokens(view);
        if (legal.length === 1) doMove(legal[0]!);
      }
      return;
    }
    if (view.phase === 'move' && e.key >= '1' && e.key <= '4') {
      const idx = Number(e.key) - 1;
      const legal = legalTokens(view);
      const seen = new Set<number>();
      const distinct: number[] = [];
      for (const tok of legal) {
        const pos = view.tokens[view.turn]![tok]!;
        if (!seen.has(pos)) {
          seen.add(pos);
          distinct.push(tok);
        }
      }
      const chosen = distinct[idx] ?? legal[idx];
      if (chosen !== undefined) {
        e.preventDefault();
        doMove(chosen);
      }
    }
  };

  table.pc.canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('keydown', onKey);

  return {
    update(v, _viewer, act) {
      const sig = `${v.names.length}:${v.settings.tokens}:${v.settings.safeSquares}:${v.colors.join(',')}`;
      if (sig !== boardSig) {
        boardSig = sig;
        table.pc.invalidateStatic();
      }

      if (lastRollSeq >= 0 && v.rollSeq > lastRollSeq) {
        pendingRollAnim = true;
      } else if (lastRollSeq < 0 || v.rollSeq < lastRollSeq) {
        dice.set(v.lastRoll?.roll ?? 1);
        pendingRollAnim = false;
      }

      if (lastMoveSeq >= 0 && v.moveSeq > lastMoveSeq) {
        pendingMoveAnim = true;
      } else if (lastMoveSeq < 0 || v.moveSeq < lastMoveSeq) {
        pendingMoveAnim = false;
        trackedHopKey = null;
      }

      if (v.phase === 'move' && act && !v.over) {
        pulseUntil = performance.now() + 1300;
      } else {
        pulseUntil = 0;
      }

      view = v;
      canAct = act;
      lastRollSeq = v.rollSeq;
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
