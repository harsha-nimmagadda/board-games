/**
 * Snakes & Ladders UI:
 * - PLAY theme with a bright 10×10 boustrophedon board, curvy tapered snakes, and wooden ladders baked into the static layer.
 * - Dice roll tumble animation, square-by-square pawn hopping, and smooth ladder/snake slides via Motion.path.
 * - Responsive from 360px portrait phones to wide desktops; die sits below the board (portrait) or beside it (landscape).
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
  PLAY,
  roundRect,
  sampleCubic,
  seatColor,
  type PathPoint,
  type Pt,
  type SquareGrid,
} from '../../board';
import type { GameUI, Seat, UICtx } from '../types';
import { squareToCell, type SLJump } from './board';
import type { SLAction, SLSettings, SLView } from './engine';

const TILE_COLORS = ['#fef3c7', '#d1fae5', '#dbeafe', '#ffe4e6', '#ede9fe'];

const SNAKE_PALETTES: readonly [string, string, string][] = [
  ['#16a34a', '#86efac', '#14532d'], // emerald
  ['#ea580c', '#fed7aa', '#7c2d12'], // coral/amber
  ['#7c3aed', '#ddd6fe', '#4c1d95'], // violet
  ['#0d9488', '#99f6e4', '#134e4a'], // teal
];

interface Layout {
  landscape: boolean;
  grid: SquareGrid;
  dieX: number;
  dieY: number;
  dieSize: number;
  plates: { x: number; y: number }[];
  plateScale: number;
}

function computeLayout(w: number, h: number, nPlayers: number): Layout {
  const landscape = w >= h * 1.12;
  if (landscape) {
    const panelW = Math.max(144, Math.min(235, Math.round(w * 0.27)));
    const grid = fitSquareGrid(w, h, 10, { right: panelW }, 10);
    const panelX = grid.x + grid.size + (w - grid.x - grid.size) / 2;
    const dieSize = Math.min(66, Math.max(46, Math.round(Math.min(panelW * 0.36, h * 0.16))));
    const dieX = panelX;
    const dieY = grid.y + dieSize * 0.65 + 6;

    const topY = dieY + dieSize * 0.5 + 34;
    const availH = Math.max(80, grid.y + grid.size - topY);
    const step = availH / Math.max(1, nPlayers);
    const plateScale = Math.min(1, panelW / 185, step / 46);
    const plates = Array.from({ length: nPlayers }, (_, i) => ({
      x: panelX,
      y: topY + step * (i + 0.5),
    }));
    return { landscape, grid, dieX, dieY, dieSize, plates, plateScale: Math.max(0.68, plateScale) };
  }

  const cols = nPlayers <= 3 ? nPlayers : Math.ceil(nPlayers / 2);
  const rows = nPlayers <= 3 ? 1 : 2;
  const topMargin = rows === 1 ? 48 : 88;
  const bottomMargin = Math.max(80, Math.min(108, Math.round(h * 0.16)));
  const grid = fitSquareGrid(w, h, 10, { top: topMargin, bottom: bottomMargin }, 8);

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

  const dieSize = Math.min(58, Math.max(44, Math.round(bottomMargin * 0.56)));
  const dieX = w / 2;
  const dieY = grid.y + grid.size + (h - (grid.y + grid.size)) * 0.44;
  return { landscape, grid, dieX, dieY, dieSize, plates, plateScale };
}

/** Pixel centre of square `sq` (1..100), or staging spot near square 1 when `sq === 0`. */
function squarePoint(grid: SquareGrid, sq: number): Pt {
  if (sq <= 0) {
    const c = cellCenter(grid, 0, 9);
    return { x: c.x - grid.cell * 0.14, y: c.y + grid.cell * 0.14 };
  }
  const { col, row } = squareToCell(sq);
  return cellCenter(grid, col, row);
}

/** Smooth S-curve spine points for a snake from `from` (head) to `to` (tail). */
function snakeSpine(grid: SquareGrid, jump: SLJump, idx: number, samples = 18): Pt[] {
  const p0 = squarePoint(grid, jump.from);
  const p1 = squarePoint(grid, jump.to);
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const side = idx % 2 === 0 ? 1 : -1;
  const amp = Math.min(grid.cell * 1.15, Math.max(grid.cell * 0.55, len * 0.22)) * side;
  const cp1: Pt = { x: p0.x + dx * 0.32 + nx * amp, y: p0.y + dy * 0.32 + ny * amp };
  const cp2: Pt = { x: p0.x + dx * 0.68 - nx * amp, y: p0.y + dy * 0.68 - ny * amp };
  return sampleCubic(p0, cp1, cp2, p1, samples);
}

function drawLadder(g: CanvasRenderingContext2D, grid: SquareGrid, jump: SLJump): void {
  const p0 = squarePoint(grid, jump.from);
  const p1 = squarePoint(grid, jump.to);
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const hw = grid.cell * 0.19;
  const railW = Math.max(2.5, grid.cell * 0.085);

  g.save();
  g.lineCap = 'round';

  // Soft drop shadow
  g.strokeStyle = 'rgba(15, 23, 42, 0.18)';
  g.lineWidth = railW + 1.5;
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(p0.x + nx * hw * s + 2, p0.y + ny * hw * s + 3);
    g.lineTo(p1.x + nx * hw * s + 2, p1.y + ny * hw * s + 3);
    g.stroke();
  }

  // Rungs
  const rungs = Math.max(3, Math.floor(len / (grid.cell * 0.44)));
  for (let i = 1; i < rungs; i++) {
    const t = i / rungs;
    const rx = p0.x + dx * t;
    const ry = p0.y + dy * t;
    g.strokeStyle = '#78350f';
    g.lineWidth = railW * 0.95;
    g.beginPath();
    g.moveTo(rx - nx * hw, ry - ny * hw);
    g.lineTo(rx + nx * hw, ry + ny * hw);
    g.stroke();
    g.strokeStyle = '#f59e0b';
    g.lineWidth = railW * 0.45;
    g.stroke();
  }

  // Rails
  for (const s of [-1, 1]) {
    const ox = nx * hw * s;
    const oy = ny * hw * s;
    g.strokeStyle = '#78350f';
    g.lineWidth = railW;
    g.beginPath();
    g.moveTo(p0.x + ox, p0.y + oy);
    g.lineTo(p1.x + ox, p1.y + oy);
    g.stroke();
    g.strokeStyle = '#fbbf24';
    g.lineWidth = railW * 0.45;
    g.stroke();
  }

  g.restore();
}

function drawSnake(g: CanvasRenderingContext2D, grid: SquareGrid, jump: SLJump, idx: number): void {
  const pts = snakeSpine(grid, jump, idx, 28);
  const [body, stripe, dark] = SNAKE_PALETTES[idx % SNAKE_PALETTES.length]!;
  const headR = Math.max(5, grid.cell * 0.21);
  const tailR = Math.max(2, grid.cell * 0.055);

  g.save();
  // Soft shadow under the snake
  g.fillStyle = 'rgba(15, 23, 42, 0.16)';
  for (let i = 0; i < pts.length; i++) {
    const t = i / (pts.length - 1);
    const r = headR * (1 - t) + tailR * t;
    const p = pts[i]!;
    g.beginPath();
    g.arc(p.x + 2, p.y + 3, r, 0, Math.PI * 2);
    g.fill();
  }

  // Dark outline pass
  for (let i = pts.length - 1; i >= 0; i--) {
    const t = i / (pts.length - 1);
    const r = headR * (1 - t) + tailR * t + 1.4;
    const p = pts[i]!;
    g.beginPath();
    g.arc(p.x, p.y, r, 0, Math.PI * 2);
    g.fillStyle = dark;
    g.fill();
  }

  // Tapered banded body from tail to head
  for (let i = pts.length - 1; i >= 0; i--) {
    const t = i / (pts.length - 1);
    const r = headR * (1 - t) + tailR * t;
    const p = pts[i]!;
    g.beginPath();
    g.arc(p.x, p.y, r, 0, Math.PI * 2);
    g.fillStyle = i % 4 < 2 ? body : stripe;
    g.fill();
  }

  // Snake head + forked tongue + eyes
  const h = pts[0]!;
  const next = pts[1]!;
  const ang = Math.atan2(h.y - next.y, h.x - next.x);
  g.translate(h.x, h.y);
  g.rotate(ang);

  // Forked tongue
  g.strokeStyle = '#ef4444';
  g.lineWidth = Math.max(1.2, headR * 0.16);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(headR * 0.8, 0);
  g.lineTo(headR * 1.45, 0);
  g.lineTo(headR * 1.75, -headR * 0.28);
  g.moveTo(headR * 1.45, 0);
  g.lineTo(headR * 1.75, headR * 0.28);
  g.stroke();

  // Head oval
  g.beginPath();
  g.ellipse(0, 0, headR * 1.18, headR * 0.96, 0, 0, Math.PI * 2);
  g.fillStyle = body;
  g.fill();
  g.lineWidth = 1.4;
  g.strokeStyle = dark;
  g.stroke();

  // Eyes
  const eyeX = headR * 0.34;
  const eyeY = headR * 0.44;
  const eyeR = Math.max(2, headR * 0.28);
  for (const sy of [-1, 1]) {
    g.beginPath();
    g.arc(eyeX, sy * eyeY, eyeR, 0, Math.PI * 2);
    g.fillStyle = '#ffffff';
    g.fill();
    g.beginPath();
    g.arc(eyeX + eyeR * 0.25, sy * eyeY, eyeR * 0.55, 0, Math.PI * 2);
    g.fillStyle = '#0f172a';
    g.fill();
  }

  g.restore();
}

function drawStaticBoard(g: CanvasRenderingContext2D, w: number, h: number, v: SLView | null): void {
  const nPlayers = v?.names.length ?? 2;
  const { grid } = computeLayout(w, h, nPlayers);

  // Board outer frame + shadow
  const framePad = Math.max(6, Math.round(grid.cell * 0.16));
  g.save();
  roundRect(g, grid.x - framePad + 2, grid.y - framePad + 4, grid.size + framePad * 2, grid.size + framePad * 2, 14);
  g.fillStyle = 'rgba(15, 23, 42, 0.2)';
  g.fill();

  roundRect(g, grid.x - framePad, grid.y - framePad, grid.size + framePad * 2, grid.size + framePad * 2, 14);
  g.fillStyle = '#d97706';
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = '#78350f';
  g.stroke();

  // Inner clip for tiles
  roundRect(g, grid.x, grid.y, grid.size, grid.size, 6);
  g.save();
  g.clip();

  const numFs = Math.max(11, Math.round(grid.cell * 0.26));
  for (let sq = 1; sq <= 100; sq++) {
    const { col, row } = squareToCell(sq);
    const r = cellRect(grid, col, row);
    let fill = TILE_COLORS[(col * 3 + row * 2) % TILE_COLORS.length]!;
    if (sq === 1) fill = '#bbf7d0';
    else if (sq === 100) fill = '#fde047';
    g.fillStyle = fill;
    g.fillRect(r.x, r.y, r.w + 0.5, r.h + 0.5);

    g.strokeStyle = 'rgba(15, 23, 42, 0.14)';
    g.lineWidth = 1;
    g.strokeRect(r.x, r.y, r.w, r.h);

    g.fillStyle = sq === 100 ? '#854d0e' : sq === 1 ? '#166534' : 'rgba(15, 23, 42, 0.72)';
    g.font = `700 ${numFs}px ${PLAY.font}`;
    g.textAlign = 'left';
    g.textBaseline = 'top';
    g.fillText(String(sq), r.x + Math.max(2, grid.cell * 0.08), r.y + Math.max(2, grid.cell * 0.06));
  }

  // Finish star on 100
  const c100 = squarePoint(grid, 100);
  g.fillStyle = '#ca8a04';
  g.beginPath();
  const sr = grid.cell * 0.24;
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? sr : sr * 0.45;
    const px = c100.x + grid.cell * 0.12 + Math.cos(a) * rad;
    const py = c100.y + grid.cell * 0.14 + Math.sin(a) * rad;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
  g.fill();

  g.restore(); // unclip

  if (v) {
    // Draw ladders under snakes so crossings stay legible.
    for (const j of v.jumps) if (j.to > j.from) drawLadder(g, grid, j);
    let sIdx = 0;
    for (const j of v.jumps) if (j.to < j.from) drawSnake(g, grid, j, sIdx++);
  }

  g.restore();
}

export function createUI(ctx: UICtx<SLAction, SLSettings>): GameUI<SLView> {
  let view: SLView | null = null;
  let canAct = false;
  let lastMoves = -1;
  let boardSig = '';
  let pendingMoveAnim = false;
  let trackedHopKey: string | null = null;
  let trackedHopCount = 0;
  let lastHopStep = 0;
  let trackedVia: 'snake' | 'ladder' | null = null;
  let slideSoundPlayed = false;

  const motion = new Motion(280);
  const dice = new DiceRoll(1, 600);
  let lastLayout: Layout | null = null;

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const n = v.positions.length;
    const lay = computeLayout(w, h, n);
    lastLayout = lay;
    const { grid } = lay;

    // Schedule pawn hop + slide path once per new move, now that we have pixel coordinates.
    if (pendingMoveAnim && v.lastMove) {
      pendingMoveAnim = false;
      const m = v.lastMove;
      const key = `pawn:${m.seat}`;
      const startDelay = 620;
      if (m.bustedSixes) {
        motion.path(
          key,
          [squarePoint(grid, m.from), { ...squarePoint(grid, m.to), dur: 420, hop: 0 }],
          140,
          { delay: startDelay, now },
        );
        trackedHopKey = null;
      } else if (m.path.length > 0) {
        const pts: PathPoint[] = [squarePoint(grid, m.from)];
        for (const sq of m.path) {
          pts.push({ ...squarePoint(grid, sq), dur: 135, hop: Math.max(6, grid.cell * 0.28) });
        }
        if (m.via === 'ladder') {
          pts.push({ ...squarePoint(grid, m.to), dur: 440, hop: 0 });
        } else if (m.via === 'snake') {
          const sIdx = v.jumps.filter((j) => j.to < j.from).findIndex((j) => j.from === m.path[m.path.length - 1]);
          const spine = snakeSpine(grid, { from: m.path[m.path.length - 1]!, to: m.to }, Math.max(0, sIdx), 14);
          for (let i = 1; i < spine.length; i++) {
            pts.push({ x: spine[i]!.x, y: spine[i]!.y, dur: 32, hop: 0 });
          }
        }
        motion.path(key, pts, 135, { delay: startDelay, now });
        trackedHopKey = key;
        trackedHopCount = m.path.length;
        lastHopStep = 0;
        trackedVia = m.via;
        slideSoundPlayed = false;
      }
    }

    // Play step-by-step hop and ladder/snake sounds synced to the animation.
    if (trackedHopKey) {
      const step = motion.pathStep(trackedHopKey, now);
      if (step > lastHopStep && step <= trackedHopCount) {
        lastHopStep = step;
        ctx.sound('hop');
      }
      if (!slideSoundPlayed && trackedVia && step > trackedHopCount) {
        slideSoundPlayed = true;
        ctx.sound(trackedVia);
      }
      if (!motion.pathBusy(trackedHopKey, now)) {
        trackedHopKey = null;
      }
    }

    // Last move highlights on board.
    if (v.lastMove && !v.lastMove.overshot) {
      if (v.lastMove.from >= 1) {
        const c = squareToCell(v.lastMove.from);
        const r = cellRect(grid, c.col, c.row);
        drawHighlight(g, r.x, r.y, r.w, r.h, 'last');
      }
      if (v.lastMove.to >= 1) {
        const c = squareToCell(v.lastMove.to);
        const r = cellRect(grid, c.col, c.row);
        drawHighlight(g, r.x, r.y, r.w, r.h, 'last');
      }
    }

    // Compute pawn target positions with neat offsets when several share a square.
    const groups = new Map<number, Seat[]>();
    for (let s = 0; s < n; s++) {
      const pos = v.positions[s]!;
      const arr = groups.get(pos) ?? [];
      arr.push(s);
      groups.set(pos, arr);
    }

    const targets: Pt[] = new Array(n);
    const radii: number[] = new Array(n);
    for (const [pos, seats] of groups) {
      const base = squarePoint(grid, pos);
      const count = seats.length;
      const r = count === 1 ? grid.cell * 0.29 : count <= 3 ? grid.cell * 0.22 : grid.cell * 0.18;
      seats.forEach((seat, idx) => {
        if (count === 1) {
          targets[seat] = base;
        } else {
          const ang = (Math.PI * 2 * idx) / count - Math.PI / 4;
          const spread = grid.cell * (count <= 3 ? 0.2 : 0.23);
          targets[seat] = { x: base.x + Math.cos(ang) * spread, y: base.y + Math.sin(ang) * spread };
        }
        radii[seat] = r;
      });
    }

    // Draw inactive pawns first so the active player's pawn sits cleanly on top.
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => (a === v.turn ? 1 : b === v.turn ? -1 : a - b));
    for (const s of order) {
      const key = `pawn:${s}`;
      const p = motion.at(key, targets[s]!, now);
      const isTurn = !v.over && v.turn === s;
      drawPawn(g, p.x, p.y, radii[s]!, seatColor(s), { selected: isTurn });
    }

    // Draw player plates around the board.
    for (let s = 0; s < n; s++) {
      const pos = v.positions[s]!;
      const rank = v.finished.indexOf(s);
      const sub = rank >= 0 ? `Finished #${rank + 1}` : pos === 0 ? 'Start' : `Square ${pos}`;
      const sp = lay.plates[s]!;
      drawSeatPlate(
        g,
        {
          name: v.names[s] ?? `P${s + 1}`,
          color: seatColor(s),
          sub,
          active: !v.over && v.turn === s,
          out: rank >= 0,
          badge: rank >= 0 ? `#${rank + 1}` : undefined,
          bot: ctx.players[s]?.kind === 'bot',
        },
        sp.x,
        sp.y,
        lay.plateScale,
        PLAY,
      );
    }

    // Draw interactive die.
    const df = dice.frame(now);
    drawDie(g, df.face, lay.dieX, lay.dieY + df.offsetY * lay.dieSize, lay.dieSize, {
      tilt: df.tilt,
      scale: df.scale,
      highlight: canAct && !df.rolling ? '#f59e0b' : null,
      dim: !canAct && !df.rolling,
    });
    if (canAct && !df.rolling) {
      drawRollPrompt(g, lay.dieX, lay.dieY, lay.dieSize, v.sixStreak > 0 ? 'ROLL AGAIN' : 'TAP TO ROLL', PLAY.ink);
    } else if (v.lastMove && !df.rolling) {
      const who = v.names[v.lastMove.seat] ?? '';
      drawText(g, `${who}: ${v.lastMove.roll}`, lay.dieX, lay.dieY + lay.dieSize / 2 + 12, {
        size: 12,
        color: PLAY.ink,
        outline: null,
        maxWidth: lay.landscape ? 140 : 200,
      });
    }

    motion.endFrame();
    const waitMs = Math.max(dice.remaining(now), motion.remaining(now));
    if (waitMs > 0) table.pc.animate(waitMs);
  };

  const table = new BoardTable(ctx.mount, draw, {
    theme: PLAY,
    staticDraw: (g, w, h) => drawStaticBoard(g, w, h, view),
  });

  const doRoll = () => {
    if (!canAct || !view || view.over) return;
    ctx.act({ t: 'roll' });
  };

  const updateBar = () => {
    const v = view;
    if (!v || !canAct || v.over) return table.bar.set([]);
    table.bar.set([
      {
        label: v.sixStreak > 0 ? 'Roll again! (6)' : 'Roll Dice',
        primary: true,
        hint: 'Space / Enter',
        onClick: doRoll,
      },
    ]);
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view || !lastLayout) return;
    const p = table.pc.point(e);
    if (hitDie(lastLayout.dieX, lastLayout.dieY, lastLayout.dieSize, p, 12)) {
      doRoll();
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (!canAct || !view || view.over) return;
    const tag = (document.activeElement as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === ' ' || (e.key === 'Enter' && !e.defaultPrevented)) {
      e.preventDefault();
      doRoll();
    }
  };

  table.pc.canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('keydown', onKey);

  return {
    update(v, _viewer, act) {
      const sig = v.jumps.map((j) => `${j.from}-${j.to}`).join(',');
      if (sig !== boardSig) {
        boardSig = sig;
        table.pc.invalidateStatic();
      }
      if (lastMoves >= 0 && v.moves > lastMoves && v.lastMove) {
        dice.start(v.lastMove.roll, performance.now(), 600);
        ctx.sound('dice');
        pendingMoveAnim = true;
        if (v.lastMove.bustedSixes) ctx.sound('error');
      } else if (lastMoves < 0 || v.moves < lastMoves) {
        dice.set(v.lastMove?.roll ?? 1);
        pendingMoveAnim = false;
        trackedHopKey = null;
      }
      view = v;
      canAct = act;
      lastMoves = v.moves;
      updateBar();
      table.pc.animate(700);
      table.pc.redraw();
    },
    destroy() {
      table.pc.canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      table.destroy();
    },
  };
}
