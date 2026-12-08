/**
 * Reversi UI:
 * - Own BAIZE theme: deep felt tabletop + green baize board with crisp black grid lines in the static layer.
 * - Black/white discs drawn via `drawDisc`, with a sequential scale-x flip ripple along each captured ray.
 * - Legal-move hint dots when enabled, disc counts on player plates, and automatic pass banner ("No moves, pass").
 * - Responsive from 360 px portrait phones to widescreen desktops.
 */
import {
  BoardTable,
  cellCenter,
  cellRect,
  drawDisc,
  drawHighlight,
  drawSeatPlate,
  fitSquareGrid,
  hitGrid,
  pill,
  roundRect,
  UI_FONT,
  type SquareGrid,
  type Theme,
} from '../../board';
import type { GameUI, UICtx } from '../types';
import { countDiscs, legalMoves, type ReversiAction, type ReversiLastMove, type ReversiSettings, type ReversiView } from './engine';

const BAIZE: Theme = {
  name: 'baize',
  ink: '#f3ead3',
  dimInk: '#b7d4c0',
  accent: '#e8b64c',
  plateBg: 'rgba(6, 26, 16, 0.90)',
  plateBorder: 'rgba(232, 182, 76, 0.45)',
  plateInk: '#f3ead3',
  plateSub: '#e8b64c',
  font: UI_FONT,
  barBg: 'linear-gradient(rgba(6, 26, 16, 0), rgba(4, 18, 11, 0.90) 32%)',
  bg(ctx, w, h) {
    const g = ctx.createRadialGradient(w * 0.5, h * 0.44, Math.min(w, h) * 0.08, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
    g.addColorStop(0, '#0f472a');
    g.addColorStop(0.58, '#092e1b');
    g.addColorStop(1, '#04190e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Subtle felt grain speckles baked once per resize
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.028)';
    for (let i = 0; i < 160; i++) {
      const px = (((i * 223 + 41) % 997) / 997) * w;
      const py = (((i * 359 + 83) % 991) / 991) * h;
      ctx.fillRect(px, py, 1.5, 1.5);
    }
    ctx.restore();
  },
};

const DISC_STYLE = [
  { label: 'Black', fill: '#18181b', rim: '#52525b', plateColor: '#1f2937' },
  { label: 'White', fill: '#f8fafc', rim: '#94a3b8', plateColor: '#475569' },
] as const;

interface Layout {
  landscape: boolean;
  grid: SquareGrid;
  plates: { x: number; y: number }[];
  plateScale: number;
  statusPos: { x: number; y: number };
}

function computeLayout(w: number, h: number, boardSize: number): Layout {
  const landscape = w >= h * 1.12;
  if (landscape) {
    const panelW = Math.max(150, Math.min(230, Math.round(w * 0.27)));
    const grid = fitSquareGrid(w, h, boardSize, { right: panelW }, 12);
    const panelX = grid.x + grid.size + (w - grid.x - grid.size) / 2;
    const plateScale = Math.max(0.75, Math.min(1.05, panelW / 185));
    const cy = grid.y + grid.size * 0.45;
    const plates = [
      { x: panelX, y: cy - 34 * plateScale },
      { x: panelX, y: cy + 34 * plateScale },
    ];
    return {
      landscape,
      grid,
      plates,
      plateScale,
      statusPos: { x: panelX, y: Math.min(grid.y + grid.size - 16, cy + 92 * plateScale) },
    };
  }

  const topMargin = 54;
  const bottomMargin = 34;
  const grid = fitSquareGrid(w, h, boardSize, { top: topMargin, bottom: bottomMargin }, 8);
  const plateScale = Math.max(0.74, Math.min(0.96, (w - 20) / 340));
  const plateY = Math.max(24, grid.y * 0.48);
  const spread = Math.min(w * 0.26, Math.max(82, grid.size * 0.3));
  const plates = [
    { x: w * 0.5 - spread, y: plateY },
    { x: w * 0.5 + spread, y: plateY },
  ];
  return {
    landscape,
    grid,
    plates,
    plateScale,
    statusPos: { x: w * 0.5, y: grid.y + grid.size + Math.max(16, (h - grid.y - grid.size) * 0.5) },
  };
}

function drawStaticBoard(g: CanvasRenderingContext2D, w: number, h: number, boardSize: number): void {
  const { grid } = computeLayout(w, h, boardSize);
  const framePad = Math.max(6, Math.round(grid.cell * 0.16));

  g.save();
  // Board outer drop shadow
  roundRect(g, grid.x - framePad + 2, grid.y - framePad + 4, grid.size + framePad * 2, grid.size + framePad * 2, 12);
  g.fillStyle = 'rgba(0, 0, 0, 0.35)';
  g.fill();

  // Dark wood frame
  roundRect(g, grid.x - framePad, grid.y - framePad, grid.size + framePad * 2, grid.size + framePad * 2, 12);
  g.fillStyle = '#3b2110';
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = '#1f1006';
  g.stroke();

  // Inner gold hairline
  roundRect(g, grid.x - 2, grid.y - 2, grid.size + 4, grid.size + 4, 4);
  g.lineWidth = 1.5;
  g.strokeStyle = 'rgba(232, 182, 76, 0.45)';
  g.stroke();

  // Green baize surface
  const bg = g.createRadialGradient(
    grid.x + grid.size * 0.45,
    grid.y + grid.size * 0.4,
    grid.size * 0.08,
    grid.x + grid.size * 0.5,
    grid.y + grid.size * 0.5,
    grid.size * 0.75,
  );
  bg.addColorStop(0, '#198744');
  bg.addColorStop(1, '#126632');
  g.fillStyle = bg;
  g.fillRect(grid.x, grid.y, grid.size, grid.size);

  // Subtle square shading for tactile clarity
  for (let r = 0; r < boardSize; r++) {
    for (let c = 0; c < boardSize; c++) {
      if ((r + c) % 2 === 1) {
        const rect = cellRect(grid, c, r);
        g.fillStyle = 'rgba(0, 0, 0, 0.045)';
        g.fillRect(rect.x, rect.y, rect.w, rect.h);
      }
    }
  }

  // Crisp black grid lines
  g.strokeStyle = '#0a0f0c';
  g.lineWidth = Math.max(1.2, Math.min(2.2, grid.cell * 0.036));
  g.beginPath();
  for (let i = 0; i <= boardSize; i++) {
    const px = Math.round(grid.x + i * grid.cell) + 0.5;
    const py = Math.round(grid.y + i * grid.cell) + 0.5;
    g.moveTo(px, grid.y);
    g.lineTo(px, grid.y + grid.size);
    g.moveTo(grid.x, py);
    g.lineTo(grid.x + grid.size, py);
  }
  g.stroke();

  // Traditional star points (4 intersection dots around the inner core)
  const offset = boardSize >= 8 ? 2 : 1;
  const starPts: [number, number][] = [
    [offset, offset],
    [boardSize - offset, offset],
    [offset, boardSize - offset],
    [boardSize - offset, boardSize - offset],
  ];
  g.fillStyle = '#0a0f0c';
  const dotR = Math.max(2.2, grid.cell * 0.065);
  for (const [sc, sr] of starPts) {
    g.beginPath();
    g.arc(grid.x + sc * grid.cell, grid.y + sr * grid.cell, dotR, 0, Math.PI * 2);
    g.fill();
  }

  g.restore();
}

export function createUI(ctx: UICtx<ReversiAction, ReversiSettings>): GameUI<ReversiView> {
  let view: ReversiView | null = null;
  let canAct = false;
  let lastSize = 0;
  let lastMoves = -1;
  let hoverCell: { col: number; row: number } | null = null;
  let lastLayout: Layout | null = null;

  // Sequential flip animation state
  let animStart = 0;
  let animMove: ReversiLastMove | null = null;
  let flipStepMap = new Map<number, number>();
  let animDuration = 0;

  const STEP_DELAY_MS = 85;
  const FLIP_START_MS = 65;
  const FLIP_DUR_MS = 230;
  const PLACE_DUR_MS = 140;

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const lay = computeLayout(w, h, v.size);
    lastLayout = lay;
    const { grid } = lay;
    const discR = grid.cell * 0.39;

    // Highlight last placed disc cell
    if (v.lastMove) {
      const r = cellRect(grid, v.lastMove.col, v.lastMove.row);
      drawHighlight(g, r.x, r.y, r.w, r.h, 'last');
    }

    // Legal moves & hints
    const legal = canAct && !v.over ? legalMoves(v.board, v.size, v.turn) : [];
    const legalSet = new Set<number>();
    for (const m of legal) legalSet.add(m.row * v.size + m.col);

    if (canAct && !v.over && v.settings.showHints) {
      const dotR = Math.max(3, grid.cell * 0.13);
      for (const m of legal) {
        const pt = cellCenter(grid, m.col, m.row);
        const hovered = hoverCell?.col === m.col && hoverCell?.row === m.row;
        g.save();
        g.beginPath();
        g.arc(pt.x, pt.y, hovered ? discR * 0.85 : dotR, 0, Math.PI * 2);
        if (hovered) {
          g.fillStyle = v.turn === 0 ? 'rgba(24, 24, 27, 0.38)' : 'rgba(248, 250, 252, 0.42)';
          g.fill();
          g.lineWidth = 1.5;
          g.strokeStyle = 'rgba(232, 182, 76, 0.9)';
          g.stroke();
        } else {
          g.fillStyle = v.turn === 0 ? 'rgba(15, 23, 42, 0.46)' : 'rgba(255, 255, 255, 0.5)';
          g.fill();
          g.lineWidth = 1.2;
          g.strokeStyle = v.turn === 0 ? 'rgba(255, 255, 255, 0.25)' : 'rgba(15, 23, 42, 0.25)';
          g.stroke();
        }
        g.restore();
      }
    } else if (canAct && !v.over && hoverCell && legalSet.has(hoverCell.row * v.size + hoverCell.col)) {
      const r = cellRect(grid, hoverCell.col, hoverCell.row);
      drawHighlight(g, r.x, r.y, r.w, r.h, 'select');
    }

    // Draw all discs with sequential scale-x flip animation along captured rays
    const animating = animMove !== null && now < animStart + animDuration;
    for (let row = 0; row < v.size; row++) {
      for (let col = 0; col < v.size; col++) {
        const idx = row * v.size + col;
        const cell = v.board[idx]!;
        if (cell !== 0 && cell !== 1) continue;
        const pt = cellCenter(grid, col, row);

        if (animating && animMove) {
          if (col === animMove.col && row === animMove.row) {
            const p = Math.min(1, Math.max(0, (now - animStart) / PLACE_DUR_MS));
            const s = 0.58 + 0.42 * (1 - (1 - p) * (1 - p));
            const st = DISC_STYLE[cell]!;
            g.save();
            g.translate(pt.x, pt.y);
            g.scale(s, s);
            drawDisc(g, 0, 0, discR, st.fill, st.rim);
            g.restore();
            continue;
          }

          const step = flipStepMap.get(idx);
          if (step !== undefined) {
            const tStart = animStart + FLIP_START_MS + step * STEP_DELAY_MS;
            const u = (now - tStart) / FLIP_DUR_MS;
            if (u <= 0) {
              const oldSt = DISC_STYLE[1 - animMove.seat]!;
              drawDisc(g, pt.x, pt.y, discR, oldSt.fill, oldSt.rim);
              continue;
            }
            if (u < 1) {
              const sx = Math.max(0.05, Math.abs(Math.cos(u * Math.PI)));
              const shown = u < 0.5 ? 1 - animMove.seat : animMove.seat;
              const st = DISC_STYLE[shown]!;
              g.save();
              g.translate(pt.x, pt.y);
              g.scale(sx, 1);
              drawDisc(g, 0, 0, discR, st.fill, st.rim);
              g.restore();
              continue;
            }
          }
        }

        const st = DISC_STYLE[cell]!;
        drawDisc(g, pt.x, pt.y, discR, st.fill, st.rim);
      }
    }

    // Draw player plates with disc counts & colour tokens
    const counts = countDiscs(v.board);
    for (let s = 0; s < 2; s++) {
      const sp = lay.plates[s]!;
      const ds = DISC_STYLE[s]!;
      const active = !v.over && v.turn === s;
      const plateSize = drawSeatPlate(
        g,
        {
          name: v.names[s] ?? `P${s + 1}`,
          color: ds.plateColor,
          sub: `${ds.label} · ${counts[s]}`,
          active,
          bot: ctx.players[s]?.kind === 'bot',
        },
        sp.x,
        sp.y,
        lay.plateScale,
        BAIZE,
      );
      // Small black/white disc badge on the right edge of the plate
      const miniR = Math.max(6.5, 8.5 * lay.plateScale);
      drawDisc(g, sp.x + plateSize.w * 0.5 - miniR * 0.35, sp.y - plateSize.h * 0.32, miniR, ds.fill, ds.rim, { rings: false });
    }

    // Pass / turn status pill
    if (!v.over && v.lastMove && v.lastMove.passedBy !== null) {
      const passer = v.names[v.lastMove.passedBy] ?? 'Player';
      pill(g, `${passer}: No moves, pass`, lay.statusPos.x, lay.statusPos.y, {
        size: 12,
        bg: 'rgba(180, 83, 9, 0.92)',
        fg: '#fef3c7',
        border: '#f59e0b',
      });
    } else if (!v.over) {
      const msg = canAct ? 'Tap a highlighted square' : `${v.names[v.turn]} thinking…`;
      pill(g, msg, lay.statusPos.x, lay.statusPos.y, {
        size: 11.5,
        bg: 'rgba(6, 26, 16, 0.84)',
        fg: BAIZE.ink,
        border: 'rgba(232, 182, 76, 0.35)',
        bold: false,
      });
    }

    if (animating) {
      table.pc.animate(Math.max(16, animStart + animDuration - now));
    }
  };

  const table = new BoardTable(ctx.mount, draw, {
    theme: BAIZE,
    staticDraw: (g, w, h) => drawStaticBoard(g, w, h, view?.size ?? ctx.settings.size),
  });
  table.bar.set([]);

  const tryMoveAt = (pt: { x: number; y: number }) => {
    if (!canAct || !view || view.over || !lastLayout) return;
    const cell = hitGrid(lastLayout.grid, pt);
    if (!cell) return;
    ctx.act({ t: 'move', col: cell.col, row: cell.row });
  };

  const onMove = (e: PointerEvent) => {
    if (!canAct || !view || view.over || !lastLayout) {
      if (hoverCell) {
        hoverCell = null;
        table.pc.redraw();
      }
      return;
    }
    const cell = hitGrid(lastLayout.grid, table.pc.point(e));
    if (cell?.col !== hoverCell?.col || cell?.row !== hoverCell?.row) {
      hoverCell = cell;
      table.pc.redraw();
    }
  };

  const onLeave = () => {
    if (hoverCell) {
      hoverCell = null;
      table.pc.redraw();
    }
  };

  const onDown = (e: PointerEvent) => {
    tryMoveAt(table.pc.point(e));
  };

  table.pc.canvas.addEventListener('pointermove', onMove);
  table.pc.canvas.addEventListener('pointerleave', onLeave);
  table.pc.canvas.addEventListener('pointerdown', onDown);

  return {
    update(v, _viewer, act) {
      if (v.size !== lastSize) {
        lastSize = v.size;
        table.pc.invalidateStatic();
      }
      if (lastMoves >= 0 && v.moves > lastMoves && v.lastMove) {
        animStart = performance.now();
        animMove = v.lastMove;
        flipStepMap = new Map();
        let maxLen = 0;
        for (const line of v.lastMove.lines) {
          if (line.length > maxLen) maxLen = line.length;
          for (let k = 0; k < line.length; k++) {
            const idx = line[k]!;
            const prev = flipStepMap.get(idx);
            if (prev === undefined || k < prev) flipStepMap.set(idx, k);
          }
        }
        animDuration = FLIP_START_MS + Math.max(0, maxLen - 1) * STEP_DELAY_MS + FLIP_DUR_MS + 30;
        ctx.sound('chip');
        if (maxLen > 0) ctx.sound('flip');
        table.pc.animate(animDuration);
      } else if (lastMoves < 0 || v.moves < lastMoves) {
        animMove = null;
        flipStepMap.clear();
        animDuration = 0;
      }

      view = v;
      canAct = act;
      lastMoves = v.moves;
      if (!canAct) hoverCell = null;
      table.pc.redraw();
    },
    destroy() {
      table.pc.canvas.removeEventListener('pointermove', onMove);
      table.pc.canvas.removeEventListener('pointerleave', onLeave);
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.destroy();
    },
  };
}
