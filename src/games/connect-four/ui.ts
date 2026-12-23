/**
 * Four in a Row as a prize booth. The canvas draws the cabinet, with its front laid over the falling token; the name
 * plates and the note are DOM.
 */
import { TableCanvas, reducedMotion } from '../../board';
import { h } from '../../ui/dom';
import type { GameUI, UICtx } from '../types';
import { BULB, CREAM, centre, drawBulbs, drawToken, fitCabinet, paintBack, paintFront, type Cabinet } from './art';
import { lowestEmptyRow, type ConnectFourAction, type ConnectFourSettings, type ConnectFourView } from './engine';
import { token } from './hero';
import { playBooth } from './sounds';

/** Rows fallen per ms², and how much speed each bounce keeps. */
const GRAVITY = 0.00017;
const BOUNCE = [0.34, 0.13];
const BELL_MS = 170;
const HOLD_MS = 950;
const SIDE = ['Stars', 'Moons'] as const;

/** Height above the rest position, in rows, `t` ms after letting go from `drop` rows up. */
function fall(drop: number, t: number): { up: number; done: boolean } {
  const t1 = Math.sqrt((2 * drop) / GRAVITY);
  if (t <= t1) return { up: drop - 0.5 * GRAVITY * t * t, done: false };
  let u = t - t1;
  for (const b of BOUNCE) {
    const v = GRAVITY * t1 * b;
    const len = (2 * v) / GRAVITY;
    if (u < len) return { up: v * u - 0.5 * GRAVITY * u * u, done: false };
    u -= len;
  }
  return { up: 0, done: true };
}
const landMs = (drop: number) => Math.sqrt((2 * drop) / GRAVITY);
const fallMs = (drop: number) => landMs(drop) * (1 + 2 * (BOUNCE[0]! + BOUNCE[1]!));

export function createUI(ctx: UICtx<ConnectFourAction, ConnectFourSettings>): GameUI<ConnectFourView> {
  let view: ConnectFourView | null = null;
  let canAct = false;
  let cab: Cabinet | null = null;
  let dims = '';
  /** Column under the mouse or finger, or chosen with the keys. */
  let col = -1;
  let held = false;
  let start = 0;
  let falling = false;
  let bellAt = 0;
  let until = 0;
  let front: HTMLCanvasElement | null = null;
  let frontKey = '';
  let timers: ReturnType<typeof setTimeout>[] = [];

  const plate = (s: number) => {
    const name = h('span', { class: 'pb-name' });
    const side = h('span', { class: 'pb-side' });
    return { el: h('div', { class: `pb-plate s${s}` }, token(s, 24), h('div', { class: 'pb-who' }, name, side)), name, side };
  };
  const plates = [plate(0), plate(1)];
  const note = h('p', { class: 'pb-note', attrs: { 'aria-live': 'polite' } });
  const box = h('div', { class: 'pb-cabinet' });
  const root = h('div', { class: 'pb' }, h('div', { class: 'pb-awning', attrs: { 'aria-hidden': 'true' } }), plates[0]!.el, plates[1]!.el, box, note);
  ctx.mount.append(root);

  const me = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null;
  const ready = () => canAct && performance.now() >= until - 10;
  const open = (c: number) => view !== null && c >= 0 && lowestEmptyRow(view.board, view.cols, view.rows, c) >= 0;
  const target = () => (view?.connect === 5 ? 'five' : 'four');

  const cover = (w: number, hgt: number, k: Cabinet) => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const key = `${w}x${hgt}@${dpr}:${k.cols}x${k.rows}`;
    if (!front || key !== frontKey) {
      front ??= document.createElement('canvas');
      front.width = Math.max(1, Math.round(w * dpr));
      front.height = Math.max(1, Math.round(hgt * dpr));
      const g = front.getContext('2d')!;
      g.scale(dpr, dpr);
      paintFront(g, k);
      frontKey = key;
    }
    return front;
  };

  const draw = (g: CanvasRenderingContext2D, w: number, hgt: number, now: number) => {
    const v = view;
    if (!v) return;
    const k = (cab = fitCabinet(w, hgt, v.cols, v.rows));
    const c = k.cell;
    const r = c * 0.43;
    const live = ready();
    const lm = v.lastMove;
    const line = v.winLine && now >= bellAt ? v.winLine : null;

    if (live && col >= 0) {
      g.fillStyle = open(col) ? 'rgba(255, 209, 102, .3)' : 'rgba(255, 255, 255, .08)';
      g.fillRect(k.x + col * c, k.y, c, c * v.rows);
    }
    for (let i = 0; i < v.board.length; i++) {
      const d = v.board[i]!;
      if (d < 0) continue;
      const cc = i % v.cols;
      const cr = Math.floor(i / v.cols);
      const p = centre(k, cc, cr);
      let up = 0;
      let spin = 0;
      if (falling && lm && lm.col === cc && lm.row === cr) {
        const f = fall(cr + 1.1, now - start);
        up = f.up;
        spin = f.up * 0.5 * (cc % 2 ? 1 : -1);
        if (f.done) falling = false;
      }
      if (line && !line.includes(i)) g.globalAlpha = 0.42;
      drawToken(g, p.x, p.y - up * c, r, d, spin);
      g.globalAlpha = 1;
    }
    g.drawImage(cover(w, hgt, k), 0, 0, w, hgt);

    if (live) {
      // Arrows over the columns that still have room; the token waits over the chosen one
      const y = k.y - k.pad - c * 0.42;
      for (let i = 0; i < v.cols; i++) {
        if (!open(i)) continue;
        const x = k.x + (i + 0.5) * c;
        if (i === col) {
          drawToken(g, x, y - c * 0.04, r, v.turn);
          continue;
        }
        g.beginPath();
        g.moveTo(x - c * 0.15, y + c * 0.08);
        g.lineTo(x + c * 0.15, y + c * 0.08);
        g.lineTo(x, y + c * 0.26);
        g.closePath();
        g.fillStyle = BULB;
        g.fill();
      }
      if (open(col)) {
        // Where it will land
        const p = centre(k, col, lowestEmptyRow(v.board, v.cols, v.rows, col));
        g.beginPath();
        g.arc(p.x, p.y, r * 0.78, 0, Math.PI * 2);
        g.setLineDash([c * 0.12, c * 0.1]);
        g.lineWidth = Math.max(2, c * 0.06);
        g.strokeStyle = CREAM;
        g.stroke();
        g.setLineDash([]);
      }
    }
    if (line) {
      const calm = reducedMotion();
      const shown = calm ? line.length : Math.floor((now - bellAt) / BELL_MS) + 1;
      line.slice(0, shown).forEach((i) => {
        const p = centre(k, i % v.cols, Math.floor(i / v.cols));
        drawBulbs(g, p.x, p.y, c * 0.43, Math.max(2, c * 0.062), calm || now >= until ? null : Math.floor(now / 140));
      });
    } else if (lm && !falling) {
      const p = centre(k, lm.col, lm.row);
      g.beginPath();
      g.arc(p.x, p.y, c * 0.42, 0, Math.PI * 2);
      g.lineWidth = Math.max(2.5, c * 0.075);
      g.strokeStyle = BULB;
      g.stroke();
    }
  };

  const pc = new TableCanvas(box, draw, (g, w, hgt) => {
    if (view) paintBack(g, fitCabinet(w, hgt, view.cols, view.rows));
  });

  /** Whose turn and what happened, once the token has settled. */
  const sync = () => {
    const v = view;
    if (!v) return;
    plates.forEach((p, s) => {
      p.name.textContent = v.names[s] ?? '?';
      p.side.textContent = `${SIDE[s]}${me === s ? ' (you)' : ''}`;
      p.el.classList.toggle('active', !v.over && v.turn === s);
      p.el.classList.toggle('won', v.winner === s);
    });
    if (v.winner !== null) note.textContent = `${me === v.winner ? 'You have' : `${v.names[v.winner]} has`} ${target()} in a row!`;
    else if (v.over) note.textContent = 'The cabinet is full. Nobody wins.';
    else if (canAct) note.textContent = v.moves < 2 ? 'Tap a column to drop a token.' : `Line up ${target()} to win.`;
    else note.textContent = `Waiting for ${v.names[v.turn]}.`;
  };

  const clearTimers = () => {
    timers.forEach(clearTimeout);
    timers = [];
  };
  const later = (ms: number, fn: () => void) => (ms < 8 ? fn() : void timers.push(setTimeout(fn, ms)));

  const drop = (c: number) => {
    if (!view || !ready()) return;
    if (open(c)) return ctx.act({ t: 'drop', col: c });
    playBooth('full');
    note.textContent = 'That column is full.';
  };
  const colAt = (e: PointerEvent) => {
    if (!cab) return -1;
    const p = pc.point(e);
    const c = Math.floor((p.x - cab.x) / cab.cell);
    return c >= 0 && c < cab.cols && p.y >= 0 && p.y <= cab.y + cab.cell * (cab.rows + 0.6) ? c : -1;
  };
  const choose = (c: number) => {
    if (c === col) return;
    col = c;
    pc.redraw();
  };
  const onMove = (e: PointerEvent) => {
    if (e.isPrimary && (held || e.pointerType === 'mouse')) choose(colAt(e));
  };
  const onDown = (e: PointerEvent) => {
    if (!e.isPrimary || e.button !== 0) return;
    held = true;
    choose(colAt(e));
  };
  // The token drops on release, so a finger can slide to another column first, or off the cabinet to cancel
  const onUp = (e: PointerEvent) => {
    if (!e.isPrimary || !held) return;
    held = false;
    const c = colAt(e);
    if (e.pointerType !== 'mouse') choose(-1);
    if (c >= 0) drop(c);
  };
  const onLeave = () => {
    held = false;
    choose(-1);
  };
  const onKey = (e: KeyboardEvent) => {
    const v = view;
    if (!canAct || !v || document.querySelector('.modal')) return;
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(el.tagName)) return;
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (step) {
      e.preventDefault();
      choose(col < 0 ? Math.floor(v.cols / 2) : Math.min(v.cols - 1, Math.max(0, col + step)));
    } else if ((e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') && col >= 0) {
      e.preventDefault();
      drop(col);
    } else if (/^[1-9]$/.test(e.key) && +e.key <= v.cols) drop(+e.key - 1);
  };
  pc.canvas.addEventListener('pointermove', onMove);
  pc.canvas.addEventListener('pointerdown', onDown);
  pc.canvas.addEventListener('pointerup', onUp);
  pc.canvas.addEventListener('pointercancel', onLeave);
  pc.canvas.addEventListener('pointerleave', onLeave);
  window.addEventListener('keydown', onKey);

  return {
    update(v, _viewer, act) {
      const prev = view;
      const now = performance.now();
      view = v;
      canAct = act && !v.over;
      const key = `${v.cols}x${v.rows}`;
      if (key !== dims) {
        dims = key;
        pc.invalidateStatic();
      }
      const fresh = prev !== null && v.moves > prev.moves && v.lastMove !== null;
      if (fresh || !prev || v.moves < prev.moves) {
        clearTimers();
        falling = false;
        until = 0;
        bellAt = 0;
      }
      if (fresh && v.lastMove) {
        const calm = reducedMotion();
        const row = v.lastMove.row;
        const drop = row + 1.1;
        start = now;
        falling = !calm;
        const land = calm ? 0 : landMs(drop);
        if (!calm) for (let i = 0; i < row; i++) later(landMs(i + 1), () => playBooth('tick', i));
        later(land, () => playBooth('land', row));
        until = now + (calm ? 0 : fallMs(drop));
        if (v.winLine) {
          bellAt = until;
          v.winLine.forEach((_, i) => later(bellAt - now + i * BELL_MS, () => playBooth('line', i)));
          until += v.winLine.length * BELL_MS + HOLD_MS;
          later(bellAt - now, sync);
        } else if (v.over) {
          later(until - now, () => {
            playBooth('draw');
            sync();
          });
          until += HOLD_MS;
        }
        pc.animate(until - now + 60);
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
      pc.canvas.removeEventListener('pointerdown', onDown);
      pc.canvas.removeEventListener('pointerup', onUp);
      pc.canvas.removeEventListener('pointercancel', onLeave);
      pc.canvas.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('keydown', onKey);
      pc.destroy();
      front = null;
      root.remove();
    },
  };
}
