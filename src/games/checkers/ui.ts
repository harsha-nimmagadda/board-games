/**
 * Checkers at the soda counter. The canvas draws the cloth and the caps; names, won caps, the move list and the
 * buttons are DOM (duel kit). A multi-jump is one move: tap any landing on the way, or the last square.
 */
import { BoardTable, Motion, PAPER, cellCenter, cellRect, fitSquareGrid, hitGrid, reducedMotion, type PathPoint, type SquareGrid } from '../../board';
import { DuelFrame, fitCanvas, type DuelCard } from '../../kits/duel/frame';
import { SquarePicker } from '../../kits/duel/picker';
import { h } from '../../ui/dom';
import type { GameUI, UICtx } from '../types';
import { C, SIDE, drawCap, paintCloth } from './art';
import { countPieces, generateLegalMoves, initialPieceCount, pieceOwner } from './rules';
import { playCheckers } from './sounds';
import type { CheckersAction, CheckersMove, CheckersSettings, CheckersView } from './types';

export const SEAT_COLORS = ['#9c1914', '#17375e'] as const;
const SLIDE_MS = 190;
const HOP_MS = 230;
const TURN_MS = 280;
const PULSE_MS = 1400;

const starts = (full: readonly number[], pre: readonly number[]) => pre.length <= full.length && pre.every((s, i) => full[i] === s);

interface Move {
  key: string;
  start: number;
  hops: number;
  step: number;
  heard: number;
  gone: { sq: number; piece: number; at: number }[];
  crown: { sq: number; at: number; heard: boolean } | null;
  end: number;
}

export function createUI(ctx: UICtx<CheckersAction, CheckersSettings>): GameUI<CheckersView> {
  let view: CheckersView | null = null;
  let canAct = false;
  const autoFlip = ctx.localSeats.length === 1 && ctx.localSeats[0] === 1;
  let flipped = autoFlip;
  let grid: SquareGrid | null = null;
  let legal: CheckersMove[] = [];
  let path: number[] = []; // squares of a multi-jump tapped so far, origin first
  let shownHops = 0; // hops of the move being sent that the player has already made by hand
  let anim: Move | null = null;
  let settleAt = 0;
  let pulseFrom = 0;
  let refused = false;
  let refuseTimer: ReturnType<typeof setTimeout> | null = null;

  const motion = new Motion(HOP_MS);
  const frame = new DuelFrame(ctx.mount);
  const layout = (w: number, hgt: number) => fitSquareGrid(w, hgt, view?.size ?? 8, {}, w < 480 ? 7 : 14);
  const cellOf = (sq: number) => {
    const n = view?.size ?? 8;
    const s = flipped ? n * n - 1 - sq : sq;
    return { col: s % n, row: Math.floor(s / n) };
  };
  const mid = (gr: SquareGrid, sq: number) => cellCenter(gr, cellOf(sq).col, cellOf(sq).row);

  /** What is picked up: just its square, or the jumps made so far. */
  const chain = (): number[] => {
    const s = picker.selected ?? picker.dragging;
    if (s === null) return [];
    return path.length > 1 && path[path.length - 1] === s ? path : [s];
  };
  /** Squares the picked-up cap may go to: the next landing, or a later one that only one jump reaches. */
  const targets = (pre: readonly number[]): Map<number, CheckersMove[]> => {
    const out = new Map<number, CheckersMove[]>();
    const fit = pre.length ? legal.filter((m) => starts(m.path, pre) && m.path.length > pre.length) : [];
    for (const m of fit) out.set(m.path[pre.length]!, [...(out.get(m.path[pre.length]!) ?? []), m]);
    const ends = new Map<number, CheckersMove[]>();
    for (const m of fit) if (m.path.length > pre.length + 1) ends.set(m.path[m.path.length - 1]!, [...(ends.get(m.path[m.path.length - 1]!) ?? []), m]);
    for (const [sq, ms] of ends) if (ms.length === 1 && !out.has(sq)) out.set(sq, ms);
    return out;
  };
  const mustJump = () => canAct && legal.some((m) => m.captured.length > 0) && (view!.settings.variant === 'international' || view!.settings.forcedCapture);

  const draw = (g: CanvasRenderingContext2D, w: number, hgt: number, now: number) => {
    const v = view;
    if (!v) return;
    const gr = layout(w, hgt);
    if (!grid || grid.x !== gr.x || grid.y !== gr.y || grid.size !== gr.size) {
      motion.clear(); // the board changed size: caps belong on their squares at once
      anim = null;
    }
    grid = gr;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = gr.cell * 0.94;
    const rect = (sq: number) => cellRect(gr, cellOf(sq).col, cellOf(sq).row);
    const ring = (sq: number, r: number, width: number, color: string, dash: number[] = []) => {
      const c = mid(gr, sq);
      g.beginPath();
      g.arc(c.x, c.y, r, 0, Math.PI * 2);
      g.lineWidth = width;
      g.strokeStyle = color;
      g.setLineDash(dash);
      g.stroke();
      g.setLineDash([]);
    };

    // Last move: gold where it landed, gold outline where it came from, a line through the landings.
    const lm = v.lastMove;
    if (lm) {
      const to = rect(lm.path[lm.path.length - 1]!);
      g.fillStyle = C.gold;
      g.fillRect(to.x, to.y, to.w, to.h);
      const f = rect(lm.path[0]!);
      const lw = Math.max(3, f.w * 0.09);
      g.strokeStyle = C.gold;
      g.lineWidth = lw;
      g.strokeRect(f.x + lw / 2, f.y + lw / 2, f.w - lw, f.h - lw);
      if (lm.captured.length) {
        g.beginPath();
        lm.path.forEach((sq, i) => {
          const c = mid(gr, sq);
          if (i) g.lineTo(c.x, c.y);
          else g.moveTo(c.x, c.y);
        });
        g.lineWidth = Math.max(3, gr.cell * 0.09);
        g.lineJoin = 'round';
        g.stroke();
      }
    }

    const pre = chain();
    const from = pre[0] ?? -1;
    const here = pre[pre.length - 1] ?? -1;
    const picked = pre.length ? legal.find((m) => starts(m.path, pre)) : undefined;
    const eaten = new Set(picked?.captured.slice(0, pre.length - 1) ?? []);

    if (anim) {
      const step = motion.pathStep(anim.key, now);
      if (step > anim.heard && step <= anim.hops) {
        anim.heard = step;
        playCheckers(anim.gone.length ? 'jump' : 'slide', anim.step + step);
      }
      for (const c of anim.gone) {
        const k = (now - c.at) / 220;
        if (k >= 1) continue;
        const p = mid(gr, c.sq);
        g.globalAlpha = 1 - Math.max(0, k);
        drawCap(g, c.piece, p.x, p.y - Math.max(0, k) * gr.cell * 0.3, size, dpr);
        g.globalAlpha = 1;
      }
      if (anim.crown && !anim.crown.heard && now >= anim.crown.at) {
        anim.crown.heard = true;
        playCheckers('crown');
      }
    }

    const force = mustJump();
    const can = new Set(canAct ? legal.map((m) => m.path[0]!) : []);
    let lifted: { p: number; x: number; y: number; up: number } | null = null;
    for (let sq = 0; sq < v.board.length; sq++) {
      let p = v.board[sq]!;
      if (!p || (sq === from && (pre.length > 1 || picker.dragging !== null))) continue;
      const t = mid(gr, sq);
      const pos = motion.at(`c${sq}`, t, now, 0);
      const stuck = force && !pre.length && pieceOwner(p) === v.turn && !can.has(sq);
      let squeeze = 1;
      if (anim?.crown?.sq === sq) {
        const k = (now - anim.crown.at) / TURN_MS;
        if (k < 0.5) p = Math.sign(p);
        if (k > 0 && k < 1) squeeze = Math.max(0.08, Math.abs(Math.cos(k * Math.PI)));
      }
      if (anim && anim.key === `c${sq}` && motion.pathBusy(anim.key, now)) {
        lifted = { p, x: pos.x, y: pos.y, up: 1.08 };
        continue;
      }
      g.globalAlpha = eaten.has(sq) ? 0.35 : stuck ? 0.62 : 1;
      drawCap(g, p, pos.x, pos.y, size, dpr, squeeze);
      g.globalAlpha = 1;
    }

    // Caps that must jump: a dashed ring that pulses once or twice, then stays.
    if (force && !pre.length) {
      const age = now - pulseFrom;
      const k = age < PULSE_MS && !reducedMotion() ? Math.abs(Math.sin((age / PULSE_MS) * Math.PI * 2)) : 0;
      for (const sq of can) {
        ring(sq, gr.cell * (0.45 + 0.05 * k), Math.max(4, gr.cell * 0.12), C.cream);
        ring(sq, gr.cell * (0.45 + 0.05 * k), Math.max(2.5, gr.cell * 0.07), C.navy, [gr.cell * 0.14, gr.cell * 0.09]);
      }
    }
    if (pre.length) {
      if (picker.dragging === null) {
        if (pre.length > 1) {
          const c = mid(gr, here);
          drawCap(g, v.board[from]!, c.x, c.y, size * 1.08, dpr);
        }
        ring(here, gr.cell * 0.46, Math.max(4, gr.cell * 0.12), C.navy);
        ring(here, gr.cell * 0.46, Math.max(2, gr.cell * 0.05), C.gold);
      }
      for (const [sq] of targets(pre)) {
        const c = mid(gr, sq);
        g.beginPath();
        g.arc(c.x, c.y, gr.cell * 0.2, 0, Math.PI * 2);
        g.fillStyle = C.cream;
        g.fill();
        g.lineWidth = Math.max(2.5, gr.cell * 0.07);
        g.strokeStyle = C.navy;
        g.stroke();
      }
      if (picker.dragging !== null) {
        const over = hitGrid(gr, picker.point);
        const sq = over && toSq(over.col, over.row);
        if (sq !== null && targets(pre).has(sq)) ring(sq, gr.cell * 0.4, 4, C.gold);
        lifted = { p: v.board[from]!, x: picker.point.x, y: picker.point.y - gr.cell * 0.35, up: 1.25 };
      }
    }
    if (lifted) drawCap(g, lifted.p, lifted.x, lifted.y, size * lifted.up, dpr);

    motion.endFrame();
    if (anim && now >= anim.end) anim = null;
    if (anim) table.pc.animate(anim.end - now + 30);
  };

  const toSq = (col: number, row: number) => {
    const n = view?.size ?? 8;
    const s = row * n + col;
    return flipped ? n * n - 1 - s : s;
  };

  const table = new BoardTable(frame.board, draw, {
    theme: { ...PAPER, bg: () => undefined, barBg: 'none' },
    staticDraw: (g, w, hgt) => {
      const l = layout(w, hgt);
      paintCloth(g, l.x, l.y, l.size, view?.size ?? 8, w < 480 ? 6 : 12);
    },
  });
  frame.bar.append(table.bar.el);

  const picker: SquarePicker = new SquarePicker({
    pc: table.pc,
    squareAt: (p) => {
      const c = grid && hitGrid(grid, p);
      return c ? toSq(c.col, c.row) : null;
    },
    canPick: (sq) => {
      if (!canAct || !view || view.over) return false;
      if (path.length > 1 && picker.selected === sq && path[path.length - 1] === sq) return true; // go on dragging mid-jump
      if (!legal.some((m) => m.path[0] === sq)) return false;
      if (picker.selected !== sq) playCheckers('lift');
      path = [];
      if (refused) {
        refused = false;
        cards();
      }
      queueMicrotask(bar);
      return true;
    },
    canDrop: (_from, to) => canAct && targets(chain()).has(to),
    refuse: (sq) => {
      path = [];
      queueMicrotask(bar);
      if (!canAct || !view || pieceOwner(view.board[sq]!) !== view.turn) return;
      playCheckers('no');
      refused = true;
      if (refuseTimer) clearTimeout(refuseTimer);
      refuseTimer = setTimeout(() => ((refused = false), cards()), 1800);
      cards();
    },
    move: (from, to, dragged) => {
      const pre = path.length > 1 && path[path.length - 1] === from ? path : [from];
      const ms = targets(pre).get(to);
      if (!ms) return;
      const next = [...pre, to];
      const direct = starts(ms[0]!.path, next);
      if (ms.length === 1) {
        // Only one way to go on: play the whole jump.
        shownHops = pre.length - 1 + (dragged && direct ? 1 : 0);
        path = [];
        ctx.act({ t: 'move', path: ms[0]!.path.slice() });
        return;
      }
      path = next;
      picker.selected = to;
      playCheckers('jump', next.length - 1);
      bar();
      table.pc.redraw();
    },
  });

  // ---- cards, move list, buttons ----
  const card = (c: DuelCard, v: CheckersView, seat: 0 | 1) => {
    const n = countPieces(v.board);
    const own = seat === 0 ? n.s0 : n.s1;
    const other = seat === 0 ? n.s1 : n.s0;
    const active = !v.over && v.turn === seat;
    const jump = active && generateLegalMoves(v.board, v.turn, v.size, v.settings).some((m) => m.captured.length > 0) && (v.settings.variant === 'international' || v.settings.forcedCapture);
    const you = ctx.localSeats.length === 1 && ctx.localSeats[0] === seat;
    const note = v.over ? (v.winner === seat ? ' · won' : '') : !active ? '' : refused ? (jump ? ' · play a ringed cap' : ' · that cap is stuck') : jump ? ' · must jump' : ' · to move';
    c.set({ name: v.names[seat], side: `${SIDE[seat]}${you ? ' (you)' : ''}${note}`, active, lead: own > other ? `+${own - other}` : '' });
    const mk = fitCanvas(c.mark);
    if (mk) drawCap(mk.g, seat === 0 ? 1 : -1, mk.w / 2, mk.h / 2, mk.w, mk.dpr);
    const won = initialPieceCount(v.size) - other;
    c.caps.setAttribute('aria-label', won ? `${won} caps won` : 'No caps won');
    const cp = fitCanvas(c.caps);
    if (!cp) return;
    const step = Math.min(cp.h * 0.6, (cp.w - cp.h) / Math.max(1, won - 1));
    for (let i = 0; i < won; i++) drawCap(cp.g, seat === 0 ? -1 : 1, cp.h / 2 + i * step, cp.h / 2, cp.h, cp.dpr);
  };
  const cards = () => {
    if (!view) return;
    card(frame.top, view, flipped ? 0 : 1);
    card(frame.bottom, view, flipped ? 1 : 0);
  };
  const ro = new ResizeObserver(cards);
  ro.observe(frame.el);

  const sheet = (v: CheckersView) => {
    const last = v.log.length - 1;
    const text = (m: string | undefined) => (m ?? '').replace(/x/g, '×').replace(/-/g, '–').replace('K', ' ★');
    const rows: HTMLElement[] = [];
    for (let i = 0; i <= last; i += 2) {
      const cell = (k: number) => h('span', { class: k === last ? 'now' : '', text: text(v.log[k]) });
      rows.push(h('div', { class: 'ck-row' }, h('i', { text: `${i / 2 + 1}` }), cell(i), cell(i + 1)));
    }
    if (!rows.length) rows.push(h('span', { class: 'ck-empty', text: 'Moves go on the tab here.' }));
    const left = Math.ceil((v.settings.drawAfter * 2 - v.noProgress) / 2);
    if (!v.over && left <= 10) rows.push(h('div', { class: 'ck-count', text: left === 1 ? 'Draw after 1 more quiet move each' : `Draw after ${left} more quiet moves each` }));
    frame.sheet.replaceChildren(...rows);
    frame.scrollSheet();
  };

  const bar = () => {
    table.bar.set([
      ...(path.length > 1 && canAct ? [{ label: 'Start the jump again', onClick: () => ((path = []), picker.clear(), bar()) }] : []),
      {
        label: 'Flip',
        hint: 'Turn the board around',
        onClick: () => {
          flipped = !flipped;
          motion.clear();
          anim = null;
          path = [];
          picker.clear();
          table.pc.redraw();
          cards();
          bar();
        },
      },
    ]);
  };

  return {
    update(v, _viewer, act) {
      const prev = view;
      if (prev && prev.moves === v.moves && prev.over === v.over && act === canAct) {
        view = v;
        return cards(); // nothing was played: keep the picked-up cap
      }
      view = v;
      canAct = act;
      if (prev?.size !== v.size) table.pc.invalidateStatic();
      const now = performance.now();
      if (prev && v.moves === prev.moves + 1 && v.lastMove && grid) {
        const lm = v.lastMove;
        const to = lm.path[lm.path.length - 1]!;
        const mine = ctx.localSeats.includes(lm.seat) ? Math.min(shownHops, lm.path.length - 1) : 0;
        const rest = lm.path.slice(mine);
        const hops = rest.length - 1;
        const jump = lm.captured.length > 0;
        if (reducedMotion() || !hops) {
          playCheckers(lm.promoted ? 'crown' : jump ? 'jump' : 'slide', lm.path.length - 1);
        }
        if (!reducedMotion()) {
          const ms = jump ? HOP_MS : SLIDE_MS;
          const pts: PathPoint[] = rest.map((sq) => ({ ...mid(grid!, sq), dur: ms, hop: jump ? grid!.cell * 0.32 : 0 }));
          if (hops) motion.path(`c${to}`, pts, ms, { now });
          const land = now + hops * ms;
          const end = land + (lm.promoted ? TURN_MS : jump ? 160 : 0);
          anim = {
            key: `c${to}`,
            start: now,
            hops,
            step: mine,
            heard: 0,
            gone: lm.captured.map((sq, i) => ({ sq, piece: prev.board[sq]!, at: now + Math.max(0, i - mine + 0.6) * ms })),
            crown: lm.promoted ? { sq: to, at: land, heard: !hops } : null,
            end,
          };
          settleAt = end;
          table.pc.animate(end - now + 40);
        }
      } else {
        motion.clear();
        anim = null;
      }
      if (v.over && prev && !prev.over) setTimeout(() => playCheckers('end'), Math.max(0, settleAt - now));
      shownHops = 0;
      refused = false;
      legal = act && !v.over ? generateLegalMoves(v.board, v.turn, v.size, v.settings) : [];
      path = [];
      picker.clear();
      cards();
      sheet(v);
      bar();
      if (mustJump()) {
        pulseFrom = Math.max(now, settleAt);
        table.pc.animate(pulseFrom - now + PULSE_MS);
      }
      table.pc.redraw();
    },
    settleMs: () => Math.max(0, settleAt - performance.now()),
    destroy() {
      if (refuseTimer) clearTimeout(refuseTimer);
      ro.disconnect();
      picker.destroy();
      table.destroy();
      frame.destroy();
    },
  };
}
