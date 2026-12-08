/**
 * Four in a Row UI:
 * - PLAY theme tabletop with recessed board backplate and upright stand legs in the static layer.
 * - Bright blue front faceplate with round cutout holes baked into an offscreen mask canvas and drawn OVER the discs.
 * - Red/yellow discs via `drawDisc` falling with deterministic gravity + double-bounce animation.
 * - Hover/tap ghost disc over the chosen column; tap anywhere in a column to drop.
 * - Winning line highlight and responsive layout from 360 px portrait phones to desktop widescreen.
 */
import {
  BoardTable,
  drawDisc,
  drawSeatPlate,
  pill,
  PLAY,
  roundRect,
} from '../../board';
import type { GameUI, UICtx } from '../types';
import { lowestEmptyRow, type ConnectFourAction, type ConnectFourSettings, type ConnectFourView } from './engine';

const DISC_STYLE = [
  { label: 'Red', fill: '#e11d48', rim: '#881337', plateColor: '#e11d48' },
  { label: 'Yellow', fill: '#facc15', rim: '#a16207', plateColor: '#ca8a04' },
] as const;

interface Layout {
  landscape: boolean;
  cols: number;
  rows: number;
  cell: number;
  boardX: number;
  boardY: number;
  boardW: number;
  boardH: number;
  plates: { x: number; y: number }[];
  plateScale: number;
  statusPos: { x: number; y: number };
}

function computeLayout(w: number, h: number, cols: number, rows: number): Layout {
  const landscape = w >= h * 1.12;
  if (landscape) {
    const panelW = Math.max(150, Math.min(225, Math.round(w * 0.25)));
    const availW = Math.max(120, w - panelW - 28);
    const availH = Math.max(120, h - 22);
    const cell = Math.floor(Math.min(availW / (cols + 0.4), availH / (rows + 1.45)));
    const boardW = cell * cols;
    const boardH = cell * rows;
    const ghostSpace = cell * 0.96;
    const standSpace = cell * 0.34;
    const totalH = ghostSpace + boardH + standSpace;
    const boardX = Math.round(14 + (availW - boardW) / 2);
    const boardY = Math.round((h - totalH) / 2 + ghostSpace);

    const panelX = boardX + boardW + (w - boardX - boardW) / 2;
    const plateScale = Math.max(0.75, Math.min(1.04, panelW / 185));
    const cy = boardY + boardH * 0.44;
    const plates = [
      { x: panelX, y: cy - 34 * plateScale },
      { x: panelX, y: cy + 34 * plateScale },
    ];
    return {
      landscape,
      cols,
      rows,
      cell,
      boardX,
      boardY,
      boardW,
      boardH,
      plates,
      plateScale,
      statusPos: { x: panelX, y: Math.min(h - 22, cy + 92 * plateScale) },
    };
  }

  const topMargin = 54;
  const bottomMargin = 32;
  const availW = Math.max(120, w - 20);
  const availH = Math.max(120, h - topMargin - bottomMargin);
  const cell = Math.floor(Math.min(availW / (cols + 0.35), availH / (rows + 1.45)));
  const boardW = cell * cols;
  const boardH = cell * rows;
  const ghostSpace = cell * 0.96;
  const standSpace = cell * 0.32;
  const totalH = ghostSpace + boardH + standSpace;
  const boardX = Math.round((w - boardW) / 2);
  const boardY = Math.round(topMargin + (availH - totalH) / 2 + ghostSpace);

  const plateScale = Math.max(0.74, Math.min(0.95, (w - 20) / 340));
  const plateY = Math.max(24, topMargin * 0.48);
  const spread = Math.min(w * 0.26, Math.max(82, boardW * 0.31));
  const plates = [
    { x: w * 0.5 - spread, y: plateY },
    { x: w * 0.5 + spread, y: plateY },
  ];
  return {
    landscape,
    cols,
    rows,
    cell,
    boardX,
    boardY,
    boardW,
    boardH,
    plates,
    plateScale,
    statusPos: { x: w * 0.5, y: Math.min(h - 16, boardY + boardH + standSpace + 14) },
  };
}

function drawStaticBackplate(g: CanvasRenderingContext2D, w: number, h: number, cols: number, rows: number): void {
  const lay = computeLayout(w, h, cols, rows);
  const { cell, boardX, boardY, boardW, boardH } = lay;
  const pad = Math.max(5, Math.round(cell * 0.14));
  const fx = boardX - pad;
  const fy = boardY - pad;
  const fw = boardW + pad * 2;
  const fh = boardH + pad * 2;
  const legW = Math.max(10, Math.round(cell * 0.28));
  const footH = Math.max(8, Math.round(cell * 0.24));

  g.save();
  // Tabletop shadow under stand
  roundRect(g, fx - legW * 0.4, fy + fh + footH * 0.35, fw + legW * 0.8, footH * 0.75, footH * 0.35);
  g.fillStyle = 'rgba(15, 23, 42, 0.22)';
  g.fill();

  // Upright stand side feet (left and right)
  for (const lx of [fx - legW * 0.35, fx + fw - legW * 0.65]) {
    roundRect(g, lx, fy + fh - 10, legW, footH + 10, 6);
    g.fillStyle = '#1e40af';
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = '#172554';
    g.stroke();
  }

  // Deep recessed navy backing inside frame so empty holes have depth
  roundRect(g, fx, fy, fw, fh, Math.max(8, cell * 0.2));
  g.fillStyle = '#0f2557';
  g.fill();
  g.restore();
}

function buildMaskCanvas(
  prev: HTMLCanvasElement | null,
  w: number,
  h: number,
  dpr: number,
  lay: Layout,
): HTMLCanvasElement {
  const c = prev ?? document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * dpr));
  c.height = Math.max(1, Math.round(h * dpr));
  const mg = c.getContext('2d')!;
  mg.setTransform(dpr, 0, 0, dpr, 0, 0);
  mg.clearRect(0, 0, w, h);

  const { cols, rows, cell, boardX, boardY, boardW, boardH } = lay;
  const pad = Math.max(5, Math.round(cell * 0.14));
  const fx = boardX - pad;
  const fy = boardY - pad;
  const fw = boardW + pad * 2;
  const fh = boardH + pad * 2;
  const rad = Math.max(8, cell * 0.2);
  const holeR = cell * 0.385;

  // Bright blue upright faceplate
  const grad = mg.createLinearGradient(fx, fy, fx, fy + fh);
  grad.addColorStop(0, '#3b82f6');
  grad.addColorStop(0.5, '#2563eb');
  grad.addColorStop(1, '#1d4ed8');
  roundRect(mg, fx, fy, fw, fh, rad);
  mg.fillStyle = grad;
  mg.fill();
  mg.lineWidth = 2;
  mg.strokeStyle = '#1e3a8a';
  mg.stroke();

  // Punch circular holes out of the blue faceplate
  mg.save();
  mg.globalCompositeOperation = 'destination-out';
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const cx = boardX + (col + 0.5) * cell;
      const cy = boardY + (r + 0.5) * cell;
      mg.beginPath();
      mg.arc(cx, cy, holeR, 0, Math.PI * 2);
      mg.fill();
    }
  }
  mg.restore();

  // Molded bevel rim around every hole
  mg.lineWidth = Math.max(1.5, cell * 0.045);
  mg.strokeStyle = 'rgba(15, 23, 42, 0.36)';
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const cx = boardX + (col + 0.5) * cell;
      const cy = boardY + (r + 0.5) * cell;
      mg.beginPath();
      mg.arc(cx, cy, holeR + 0.6, 0, Math.PI * 2);
      mg.stroke();
    }
  }

  return c;
}

interface DropAnim {
  col: number;
  row: number;
  seat: number;
  start: number;
  clacked: boolean;
}

function dropProgressY(dt: number, yStart: number, yEnd: number, cell: number): { y: number; done: boolean; hitBottom: boolean } {
  const dist = Math.max(1, yEnd - yStart);
  const g = 0.00019 * Math.max(24, cell);
  const t1 = Math.sqrt((2 * dist) / g);
  if (dt <= t1) {
    return { y: yStart + 0.5 * g * dt * dt, done: false, hitBottom: false };
  }
  const v1 = g * t1;
  const vb1 = v1 * 0.34;
  const tb1 = (2 * vb1) / g;
  if (dt <= t1 + tb1) {
    const u = dt - t1;
    return { y: yEnd - (vb1 * u - 0.5 * g * u * u), done: false, hitBottom: true };
  }
  const vb2 = v1 * 0.14;
  const tb2 = (2 * vb2) / g;
  if (dt <= t1 + tb1 + tb2) {
    const u = dt - t1 - tb1;
    return { y: yEnd - (vb2 * u - 0.5 * g * u * u), done: false, hitBottom: true };
  }
  return { y: yEnd, done: true, hitBottom: true };
}

export function createUI(ctx: UICtx<ConnectFourAction, ConnectFourSettings>): GameUI<ConnectFourView> {
  let view: ConnectFourView | null = null;
  let canAct = false;
  let lastDims = '';
  let lastMoves = -1;
  let hoverCol: number | null = null;
  let lastLayout: Layout | null = null;
  let dropAnim: DropAnim | null = null;

  let maskCanvas: HTMLCanvasElement | null = null;
  let maskSig = '';

  const ensureMask = (w: number, h: number, lay: Layout): HTMLCanvasElement => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const sig = `${Math.round(w)}x${Math.round(h)}:${dpr}:${lay.cols}x${lay.rows}`;
    if (!maskCanvas || sig !== maskSig) {
      maskCanvas = buildMaskCanvas(maskCanvas, w, h, dpr, lay);
      maskSig = sig;
    }
    return maskCanvas;
  };

  const hitColumn = (pt: { x: number; y: number }, lay: Layout): number | null => {
    if (pt.x < lay.boardX || pt.x >= lay.boardX + lay.boardW) return null;
    if (pt.y < lay.boardY - lay.cell * 1.15 || pt.y > lay.boardY + lay.boardH + lay.cell * 0.25) return null;
    return Math.min(lay.cols - 1, Math.max(0, Math.floor((pt.x - lay.boardX) / lay.cell)));
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const lay = computeLayout(w, h, v.cols, v.rows);
    lastLayout = lay;
    const { cols, rows, cell, boardX, boardY, boardW, boardH } = lay;
    const discR = cell * 0.41;

    // 1. Subtle column highlight behind holes if hovering/selecting
    if (canAct && !v.over && hoverCol !== null && lowestEmptyRow(v.board, cols, rows, hoverCol) >= 0) {
      g.fillStyle = 'rgba(255, 255, 255, 0.14)';
      g.fillRect(boardX + hoverCol * cell + 2, boardY, cell - 4, boardH);
    }

    // 2. Settled discs + dropping disc (clipped to board + ghost entrance so disc falls inside frame)
    g.save();
    g.beginPath();
    g.rect(boardX - 4, boardY - cell * 1.15, boardW + 8, boardH + cell * 1.25);
    g.clip();

    let animActive = false;
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const val = v.board[r * cols + col]!;
        if (val !== 0 && val !== 1) continue;
        const cx = boardX + (col + 0.5) * cell;
        const cy = boardY + (r + 0.5) * cell;

        if (dropAnim && dropAnim.col === col && dropAnim.row === r) {
          const yStart = boardY - cell * 0.55;
          const res = dropProgressY(now - dropAnim.start, yStart, cy, cell);
          if (res.hitBottom && !dropAnim.clacked) {
            dropAnim.clacked = true;
            ctx.sound('chip');
          }
          const st = DISC_STYLE[val]!;
          drawDisc(g, cx, res.y, discR, st.fill, st.rim);
          if (!res.done) animActive = true;
          else dropAnim = null;
          continue;
        }

        const st = DISC_STYLE[val]!;
        drawDisc(g, cx, cy, discR, st.fill, st.rim);
      }
    }
    g.restore();

    // 3. Bright blue faceplate mask with round holes composited OVER the discs
    const mask = ensureMask(w, h, lay);
    g.drawImage(mask, 0, 0, w, h);

    // 4. Hover / tap ghost disc above the chosen column
    if (canAct && !v.over && hoverCol !== null && lowestEmptyRow(v.board, cols, rows, hoverCol) >= 0) {
      const gx = boardX + (hoverCol + 0.5) * cell;
      const gy = boardY - cell * 0.54;
      const st = DISC_STYLE[v.turn]!;
      g.save();
      g.globalAlpha = 0.8;
      drawDisc(g, gx, gy, discR * 0.94, st.fill, st.rim);
      g.restore();
    }

    // 5. Winning line highlight over the mask
    if (v.winLine && v.winLine.length >= v.connect) {
      const first = v.winLine[0]!;
      const last = v.winLine[v.winLine.length - 1]!;
      const fc = first % cols;
      const fr = (first / cols) | 0;
      const lc = last % cols;
      const lr = (last / cols) | 0;
      g.save();
      g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      g.lineWidth = Math.max(3, cell * 0.1);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(boardX + (fc + 0.5) * cell, boardY + (fr + 0.5) * cell);
      g.lineTo(boardX + (lc + 0.5) * cell, boardY + (lr + 0.5) * cell);
      g.stroke();

      for (const idx of v.winLine) {
        const c = idx % cols;
        const r = (idx / cols) | 0;
        const cx = boardX + (c + 0.5) * cell;
        const cy = boardY + (r + 0.5) * cell;
        g.beginPath();
        g.arc(cx, cy, cell * 0.39, 0, Math.PI * 2);
        g.lineWidth = Math.max(2.5, cell * 0.08);
        g.strokeStyle = '#ffffff';
        g.stroke();
      }
      g.restore();
    }

    // 6. Seat plates + disc colour badges
    for (let s = 0; s < 2; s++) {
      const sp = lay.plates[s]!;
      const ds = DISC_STYLE[s]!;
      const active = !v.over && v.turn === s;
      const ps = drawSeatPlate(
        g,
        {
          name: v.names[s] ?? `P${s + 1}`,
          color: ds.plateColor,
          sub: ds.label,
          active,
          badge: v.winner === s ? '★' : undefined,
          bot: ctx.players[s]?.kind === 'bot',
        },
        sp.x,
        sp.y,
        lay.plateScale,
        PLAY,
      );
      const miniR = Math.max(6.5, 8.5 * lay.plateScale);
      drawDisc(g, sp.x + ps.w * 0.5 - miniR * 0.35, sp.y - ps.h * 0.32, miniR, ds.fill, ds.rim, { rings: false });
    }

    // 7. Compact instruction / turn pill
    if (!v.over) {
      const msg = canAct ? 'Tap a column to drop' : `${v.names[v.turn]} thinking…`;
      pill(g, msg, lay.statusPos.x, lay.statusPos.y, {
        size: 11.5,
        bg: 'rgba(255, 255, 255, 0.9)',
        fg: '#0f172a',
        border: 'rgba(37, 99, 235, 0.35)',
        bold: false,
      });
    }

    if (animActive) table.pc.animate(32);
  };

  const dims = () => {
    if (view) return { cols: view.cols, rows: view.rows };
    const sz = ctx.settings.size;
    return sz === '8x7' ? { cols: 8, rows: 7 } : sz === '9x7' ? { cols: 9, rows: 7 } : { cols: 7, rows: 6 };
  };

  const table = new BoardTable(ctx.mount, draw, {
    theme: PLAY,
    staticDraw: (g, w, h) => {
      const d = dims();
      drawStaticBackplate(g, w, h, d.cols, d.rows);
    },
  });
  table.bar.set([]);

  let pointerDownCol: number | null = null;

  const onMove = (e: PointerEvent) => {
    if (!canAct || !view || view.over || !lastLayout) {
      if (hoverCol !== null) {
        hoverCol = null;
        table.pc.redraw();
      }
      return;
    }
    const col = hitColumn(table.pc.point(e), lastLayout);
    if (col !== hoverCol) {
      hoverCol = col;
      table.pc.redraw();
    }
  };

  const onLeave = () => {
    if (hoverCol !== null) {
      hoverCol = null;
      table.pc.redraw();
    }
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view || view.over || !lastLayout) return;
    const col = hitColumn(table.pc.point(e), lastLayout);
    pointerDownCol = col;
    if (col !== hoverCol) {
      hoverCol = col;
      table.pc.redraw();
    }
  };

  const onUp = (e: PointerEvent) => {
    if (!canAct || !view || view.over || !lastLayout) {
      pointerDownCol = null;
      return;
    }
    const col = hitColumn(table.pc.point(e), lastLayout);
    const chosen = col ?? pointerDownCol;
    pointerDownCol = null;
    if (chosen !== null && col !== null) {
      ctx.act({ t: 'drop', col: chosen });
    }
  };

  table.pc.canvas.addEventListener('pointermove', onMove);
  table.pc.canvas.addEventListener('pointerleave', onLeave);
  table.pc.canvas.addEventListener('pointerdown', onDown);
  table.pc.canvas.addEventListener('pointerup', onUp);

  return {
    update(v, _viewer, act) {
      const dKey = `${v.cols}x${v.rows}`;
      if (dKey !== lastDims) {
        lastDims = dKey;
        maskSig = '';
        table.pc.invalidateStatic();
      }
      if (lastMoves >= 0 && v.moves > lastMoves && v.lastMove) {
        dropAnim = {
          col: v.lastMove.col,
          row: v.lastMove.row,
          seat: v.lastMove.seat,
          start: performance.now(),
          clacked: false,
        };
        table.pc.animate(600);
      } else if (lastMoves < 0 || v.moves < lastMoves) {
        dropAnim = null;
      }

      view = v;
      canAct = act;
      lastMoves = v.moves;
      if (!canAct) {
        hoverCol = null;
        pointerDownCol = null;
      }
      table.pc.redraw();
    },
    destroy() {
      table.pc.canvas.removeEventListener('pointermove', onMove);
      table.pc.canvas.removeEventListener('pointerleave', onLeave);
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      table.pc.canvas.removeEventListener('pointerup', onUp);
      maskCanvas = null;
      table.destroy();
    },
  };
}
