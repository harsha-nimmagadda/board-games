/**
 * Reversi as a two-ink poster. The canvas draws the board and the discs; the score blocks, the tally bar, the note
 * and the PASS stamp are DOM.
 */
import { TableCanvas, cellCenter, cellRect, fitSquareGrid, hitGrid, reducedMotion, type SquareGrid } from '../../board';
import { h } from '../../ui/dom';
import type { GameUI, UICtx } from '../types';
import { BONE, INK, OCHRE, drawDisc, paintBoard } from './art';
import { countDiscs, legalMoves, type LegalMove, type ReversiAction, type ReversiLastMove, type ReversiSettings, type ReversiView } from './engine';
import { playReversi } from './sounds';

const FIRST_MS = 110;
const STEP_MS = 80;
const FLIP_MS = 240;
const STAMP_MS = 1500;
const SIDE = ['Black', 'White'] as const;

export function createUI(ctx: UICtx<ReversiAction, ReversiSettings>): GameUI<ReversiView> {
  let view: ReversiView | null = null;
  let canAct = false;
  let grid: SquareGrid | null = null;
  let size = 0;
  let legal: LegalMove[] = [];
  let hover = -1;
  let cursor = -1;
  let start = -1e9;
  let flipsEnd = 0;
  let until = 0;
  let anim: ReversiLastMove | null = null;
  /** Place in the wave of each flipping disc. */
  const wave = new Map<number, number>();
  let timers: ReturnType<typeof setTimeout>[] = [];

  const block = (s: number) => {
    const name = h('span', { class: 'rv-name' });
    const side = h('span', { class: 'rv-side' });
    const count = h('b', { class: 'rv-count' });
    const el = h('div', { class: `rv-block s${s}` }, h('i', { class: 'rv-disc', attrs: { 'aria-hidden': 'true' } }), h('div', { class: 'rv-who' }, name, side), count);
    return { el, name, side, count };
  };
  const blocks = [block(0), block(1)];
  const bar = [h('i', { class: 's0' }), h('i', { class: 's1' })];
  const note = h('p', { class: 'rv-note', attrs: { 'aria-live': 'polite' } });
  const box = h('div', { class: 'rv-board' });
  const root = h('div', { class: 'rv' }, blocks[0]!.el, blocks[1]!.el, h('div', { class: 'rv-tally', attrs: { 'aria-hidden': 'true' } }, ...bar), box, note);
  ctx.mount.append(root);

  const layout = (w: number, hgt: number, n: number) => fitSquareGrid(w, hgt, n, {}, w < 480 ? 5 : 10);
  const free = () => performance.now() >= until - 10;
  const me = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null;
  const who = (s: number) => (me === s ? 'You' : (view?.names[s] ?? '?'));
  const have = (s: number) => (me === s ? 'have' : 'has');

  const draw = (g: CanvasRenderingContext2D, w: number, hgt: number, now: number) => {
    const v = view;
    if (!v) return;
    const gr = (grid = layout(w, hgt, v.size));
    const c = gr.cell;
    const r = c * 0.4;
    const flipping = anim !== null && now < flipsEnd;

    if (canAct && now >= until - 10) {
      for (const m of legal) {
        const i = m.row * v.size + m.col;
        const p = cellCenter(gr, m.col, m.row);
        const on = i === hover || i === cursor;
        if (!v.settings.showHints && !on) continue;
        if (on) {
          g.beginPath();
          g.arc(p.x, p.y, r, 0, Math.PI * 2);
          g.fillStyle = v.turn ? BONE : INK;
          g.globalAlpha = 0.75;
          g.fill();
          g.globalAlpha = 1;
        }
        if (v.settings.showHints) {
          // How many discs it flips, in the ink of the side to play. The ghost disc under the pointer needs the other ink.
          g.fillStyle = on === (v.turn === 1) ? INK : BONE;
          g.font = `900 ${Math.round(c * 0.5)}px Archivo, sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillText(String(m.lines.reduce((n, l) => n + l.length, 0)), p.x, p.y + c * 0.035);
        }
      }
    }
    if (cursor >= 0 && canAct) {
      const q = cellRect(gr, cursor % v.size, Math.floor(cursor / v.size));
      g.lineWidth = 3;
      g.strokeStyle = BONE;
      g.strokeRect(q.x + 2.5, q.y + 2.5, q.w - 5, q.h - 5);
    }

    for (let i = 0; i < v.board.length; i++) {
      const d = v.board[i]!;
      if (d < 0) continue;
      const p = cellCenter(gr, i % v.size, Math.floor(i / v.size));
      const step = flipping ? wave.get(i) : undefined;
      if (flipping && anim && anim.row * v.size + anim.col === i) {
        const t = Math.min(1, Math.max(0, (now - start) / FIRST_MS));
        drawDisc(g, p.x, p.y, r, d, 1, 1.5 - 0.5 * t);
      } else if (step !== undefined) {
        const t = Math.min(1, Math.max(0, (now - start - FIRST_MS - step * STEP_MS) / FLIP_MS));
        drawDisc(g, p.x, p.y, r, t < 0.5 ? 1 - d : d, Math.max(0.06, Math.abs(Math.cos(t * Math.PI))), 1 + 0.12 * Math.sin(t * Math.PI));
      } else drawDisc(g, p.x, p.y, r, d);
    }

    // Last disc: ochre corners round its square
    const lm = v.lastMove;
    if (lm) {
      const q = cellRect(gr, lm.col, lm.row);
      const l = c * 0.26;
      const o = Math.max(1.5, c * 0.045);
      g.beginPath();
      for (const [x, y, sx, sy] of [[q.x + o, q.y + o, 1, 1], [q.x + q.w - o, q.y + o, -1, 1], [q.x + o, q.y + q.h - o, 1, -1], [q.x + q.w - o, q.y + q.h - o, -1, -1]] as const) {
        g.moveTo(x + sx * l, y);
        g.lineTo(x, y);
        g.lineTo(x, y + sy * l);
      }
      g.lineWidth = Math.max(2.5, c * 0.085);
      g.strokeStyle = OCHRE;
      g.stroke();
    }
  };

  const pc = new TableCanvas(box, draw, (g, w, hgt) => {
    if (view) paintBoard(g, layout(w, hgt, view.size), w < 480 ? 4 : 8);
  });

  const count = (v: ReversiView) => {
    const n = countDiscs(v.board);
    blocks.forEach((b, s) => (b.count.textContent = String(n[s])));
    bar.forEach((b, s) => (b.style.flexGrow = String(n[s])));
  };

  /** Whose turn and what happened, once the discs have settled. */
  const sync = () => {
    const v = view;
    if (!v) return;
    blocks.forEach((b, s) => {
      b.name.textContent = v.names[s] ?? '?';
      b.side.textContent = `${SIDE[s]}${me === s ? ' (you)' : ''}`;
      b.el.classList.toggle('active', !v.over && v.turn === s);
    });
    const m = v.lastMove;
    const n = m ? m.lines.reduce((a, l) => a + l.length, 0) : 0;
    const did = m ? `${who(m.seat)} flipped ${n}. ` : '';
    if (v.over) note.textContent = v.board.includes(-1) ? 'Nobody can move. The game is over.' : 'The board is full.';
    else if (m && m.passedBy !== null) note.textContent = `${who(m.passedBy)} ${have(m.passedBy)} no move. ${who(v.turn)} ${me === v.turn ? 'play' : 'plays'} again.`;
    else if (canAct) note.textContent = did || (v.settings.showHints ? 'Tap a number to place a disc.' : 'Place a disc to trap a line.');
    else note.textContent = did || `${v.names[v.turn]} starts.`;
  };

  const clearTimers = () => {
    timers.forEach(clearTimeout);
    timers = [];
    box.querySelector('.rv-stamp')?.remove();
  };
  const later = (ms: number, fn: () => void) => (ms < 8 ? fn() : void timers.push(setTimeout(fn, ms)));

  const play = (i: number) => {
    const v = view;
    if (!canAct || !v || !free()) return;
    if (legal.some((m) => m.row * v.size + m.col === i)) {
      ctx.act({ t: 'move', col: i % v.size, row: Math.floor(i / v.size) });
      return;
    }
    playReversi('no');
    note.textContent = v.board[i] === -1 ? 'That square flips nothing.' : 'That square is taken.';
  };
  const cellAt = (e: PointerEvent) => {
    const q = grid && hitGrid(grid, pc.point(e));
    return q && view ? q.row * view.size + q.col : -1;
  };
  const setHover = (i: number) => {
    if (i === hover) return;
    hover = i;
    pc.redraw();
  };
  const onMove = (e: PointerEvent) => setHover(e.pointerType === 'mouse' ? cellAt(e) : -1);
  const onLeave = () => setHover(-1);
  const onDown = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    cursor = -1;
    const i = cellAt(e);
    if (i >= 0) play(i);
  };
  const onKey = (e: KeyboardEvent) => {
    const v = view;
    if (!canAct || !v || document.querySelector('.modal')) return;
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(el.tagName)) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d) {
      e.preventDefault();
      if (cursor < 0) cursor = (legal[0]?.row ?? 0) * v.size + (legal[0]?.col ?? 0);
      else {
        const col = Math.min(v.size - 1, Math.max(0, (cursor % v.size) + d[0]!));
        const row = Math.min(v.size - 1, Math.max(0, Math.floor(cursor / v.size) + d[1]!));
        cursor = row * v.size + col;
      }
      pc.redraw();
    } else if ((e.key === 'Enter' || e.key === ' ') && cursor >= 0) {
      e.preventDefault();
      play(cursor);
    }
  };
  pc.canvas.addEventListener('pointermove', onMove);
  pc.canvas.addEventListener('pointerleave', onLeave);
  pc.canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('keydown', onKey);

  return {
    update(v, _viewer, act) {
      const prev = view;
      const now = performance.now();
      view = v;
      canAct = act && !v.over;
      legal = canAct ? legalMoves(v.board, v.size, v.turn) : [];
      if (v.size !== size) {
        size = v.size;
        pc.invalidateStatic();
      }
      const fresh = prev !== null && v.moves > prev.moves && v.lastMove !== null;
      if (fresh || !prev || v.moves < prev.moves) {
        clearTimers();
        anim = null;
        until = 0;
        cursor = -1;
      }
      count(v);
      if (fresh && v.lastMove) {
        const m = v.lastMove;
        const calm = reducedMotion();
        wave.clear();
        let longest = 0;
        for (const line of m.lines) line.forEach((i, k) => wave.set(i, k));
        for (const line of m.lines) longest = Math.max(longest, line.length);
        anim = m;
        start = now;
        flipsEnd = calm ? now : now + FIRST_MS + (longest - 1) * STEP_MS + FLIP_MS;
        until = flipsEnd;
        playReversi('place');
        const n = m.lines.reduce((a, l) => a + l.length, 0);
        note.textContent = `${who(m.seat)} ${me === m.seat ? 'flip' : 'flips'} ${n}.`;
        for (let k = 0; k < longest; k++) later(calm ? 0 : FIRST_MS + k * STEP_MS + FLIP_MS / 2, () => playReversi('flip', k));
        if (m.passedBy !== null && !v.over) {
          const s = m.passedBy;
          until += STAMP_MS;
          later(flipsEnd - now, () => {
            playReversi('pass');
            box.append(h('div', { class: 'rv-stamp' }, h('b', { text: 'Pass' }), h('span', { text: `${who(s)} ${have(s)} no move` })));
          });
          later(until - now, () => box.querySelector('.rv-stamp')?.remove());
        }
        if (v.over) later(until - now, () => playReversi('end'));
        pc.animate(flipsEnd - now + 40);
      }
      later(until - now, () => {
        sync();
        pc.redraw();
      });
      pc.redraw();
    },
    settleMs: () => Math.max(0, until - performance.now()),
    destroy() {
      clearTimers();
      pc.canvas.removeEventListener('pointermove', onMove);
      pc.canvas.removeEventListener('pointerleave', onLeave);
      pc.canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      pc.destroy();
      root.remove();
    },
  };
}
