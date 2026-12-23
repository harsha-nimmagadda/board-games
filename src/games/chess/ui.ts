/**
 * Chess on the 1962 congress table. The canvas only draws the board; names, clocks, captured pieces, the score
 * sheet and the buttons are DOM (duel kit), so they stay sharp and reflow between portrait and landscape.
 */
import { BoardTable, Motion, PAPER, cellCenter, cellRect, fitSquareGrid, hitGrid, inRect, reducedMotion, roundRect, type SquareGrid } from '../../board';
import { DuelFrame, fitCanvas, type DuelCard } from '../../kits/duel/frame';
import { SquarePicker } from '../../kits/duel/picker';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { BODY, C, drawPiece, paintBoard } from './art';
import { formatClock, legalMovesForView, materialScore } from './engine';
import { playChess } from './sounds';
import { BK, PIECE_MATERIAL, PT_BISHOP, PT_KNIGHT, PT_QUEEN, PT_ROOK, WK, makePiece, moveCaptured, moveFrom, movePromo, moveTo, pieceColorIdx, pieceType, sqToName } from './types';
import type { ChessAction, ChessSettings, ChessView, PromoPiece } from './types';

const PROMO: readonly { pt: number; ch: PromoPiece }[] = [
  { pt: PT_QUEEN, ch: 'q' },
  { pt: PT_ROOK, ch: 'r' },
  { pt: PT_BISHOP, ch: 'b' },
  { pt: PT_KNIGHT, ch: 'n' },
];
const MOVE_MS = 230;
const LOW_MS = 20_000;

const toCell = (sq: number, flipped: boolean) => {
  const f = sq & 7;
  const r = sq >> 3;
  return flipped ? { col: 7 - f, row: r } : { col: f, row: 7 - r };
};
const toSq = (col: number, row: number, flipped: boolean) => ((flipped ? row : 7 - row) << 3) | (flipped ? 7 - col : col);

export function createUI(ctx: UICtx<ChessAction, ChessSettings>): GameUI<ChessView> {
  let view: ChessView | null = null;
  let canAct = false;
  let viewerSeat: Seat | null = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null;
  let manualFlip = false;
  let shownFlip = false;
  let grid: SquareGrid | null = null;
  let legal: number[] = [];
  let promo: { from: number; to: number; colorIdx: number } | null = null;
  let dropped = -1; // move number the player dropped by hand: it is already in place
  let taken: { piece: number; sq: number; at: number } | null = null;
  let settleAt = 0;
  let confirmResign: ReturnType<typeof setTimeout> | null = null;

  const motion = new Motion(MOVE_MS);
  const frame = new DuelFrame(ctx.mount);

  const flipped = (v = view): boolean => {
    if (!v) return manualFlip;
    const auto = v.settings.flip && viewerSeat !== null && viewerSeat !== v.whiteSeat;
    return auto !== manualFlip;
  };
  const layout = (w: number, hgt: number) => fitSquareGrid(w, hgt, 8, {}, w < 480 ? 5 : 12);
  const targets = (from: number) => legal.filter((m) => moveFrom(m) === from);

  const promoItems = (g: SquareGrid) => {
    if (!promo) return [];
    const { col, row } = toCell(promo.to, flipped());
    const s = Math.max(46, g.cell);
    const c = cellCenter(g, col, row);
    const x = Math.max(g.x, Math.min(g.x + g.size - s * 4, c.x - s * 2));
    const y = row < 4 ? c.y + g.cell * 0.5 + 6 : c.y - g.cell * 0.5 - s - 6;
    return PROMO.map((p, i) => ({ ch: p.ch, piece: makePiece(promo!.colorIdx, p.pt), x: x + i * s, y, s }));
  };

  const draw = (g: CanvasRenderingContext2D, w: number, hgt: number, now: number) => {
    const v = view;
    if (!v) return;
    const flip = flipped();
    const gr = layout(w, hgt);
    if (!grid || grid.x !== gr.x || grid.y !== gr.y || grid.size !== gr.size) {
      motion.clear(); // the board changed size: pieces belong on their squares at once
      taken = null;
    }
    grid = gr;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = (sq: number) => {
      const c = toCell(sq, flip);
      return cellRect(gr, c.col, c.row);
    };
    const mid = (sq: number) => {
      const c = toCell(sq, flip);
      return cellCenter(gr, c.col, c.row);
    };

    // Last move: brass square where it landed, brass corners where it came from.
    if (v.lastMove) {
      const to = rect(v.lastMove.to);
      g.fillStyle = 'rgba(201, 162, 75, .72)';
      g.fillRect(to.x, to.y, to.w, to.h);
      const f = rect(v.lastMove.from);
      const k = f.w * 0.28;
      g.strokeStyle = C.brass;
      g.lineWidth = Math.max(2.5, f.w * 0.07);
      g.beginPath();
      for (const [cx, cy, dx, dy] of [[0, 0, 1, 1], [1, 0, -1, 1], [0, 1, 1, -1], [1, 1, -1, -1]] as const) {
        const o = g.lineWidth / 2;
        const x = f.x + cx * f.w + dx * o;
        const y = f.y + cy * f.h + dy * o;
        g.moveTo(x + dx * k, y);
        g.lineTo(x, y);
        g.lineTo(x, y + dy * k);
      }
      g.stroke();
    }
    const sel = picker.selected ?? promo?.from ?? null;
    if (sel !== null) {
      const r = rect(sel);
      g.strokeStyle = C.frame;
      g.lineWidth = Math.max(3, r.w * 0.08);
      g.strokeRect(r.x + g.lineWidth / 2, r.y + g.lineWidth / 2, r.w - g.lineWidth, r.h - g.lineWidth);
    }

    // King in check: a red ring here, and the word "Check" on top of everything below.
    const kingSq = v.inCheck ? v.board.indexOf(v.turn === 'w' ? WK : BK) : -1;
    const moving = motion.busy(now) || now < settleAt;
    if (kingSq >= 0 && !moving) {
      const c = mid(kingSq);
      g.beginPath();
      g.arc(c.x, c.y, gr.cell * 0.44, 0, Math.PI * 2);
      g.fillStyle = 'rgba(192, 57, 43, .3)';
      g.fill();
      g.strokeStyle = C.red;
      g.lineWidth = Math.max(3, gr.cell * 0.09);
      g.stroke();
    }

    const size = gr.cell * 0.96;
    if (taken) {
      const k = (now - taken.at) / MOVE_MS;
      if (k >= 1) taken = null;
      else {
        const c = mid(taken.sq);
        g.globalAlpha = 1 - k * k;
        drawPiece(g, taken.piece, c.x, c.y, size, dpr);
        g.globalAlpha = 1;
      }
    }
    const mated = v.over && (v.endReason === 'checkmate' || v.endReason === 'resign') && v.winner !== null ? (v.winner === v.whiteSeat ? BK : WK) : 0;
    let lifted: { p: number; x: number; y: number } | null = null;
    for (let sq = 0; sq < 64; sq++) {
      const p = v.board[sq]!;
      if (!p) continue;
      if (sq === picker.dragging) {
        lifted = { p, x: picker.point.x, y: picker.point.y - gr.cell * 0.35 };
        continue;
      }
      const t = mid(sq);
      const pos = motion.at(`${sq}:${p}`, t, now);
      if (Math.hypot(pos.x - t.x, pos.y - t.y) > 1 && sq === v.lastMove?.to) lifted = { p, x: pos.x, y: pos.y };
      else drawPiece(g, p, pos.x, pos.y, size, dpr, p === mated && !moving);
    }

    // Where the picked-up piece may go: a dot on empty squares, a ring around a piece it can take.
    if (v.settings.showHints && sel !== null && canAct && !promo) {
      for (const m of targets(sel)) {
        const c = mid(moveTo(m));
        const cap = moveCaptured(m) !== 0;
        g.beginPath();
        g.arc(c.x, c.y, gr.cell * (cap ? 0.42 : 0.15), 0, Math.PI * 2);
        if (cap) {
          g.lineWidth = Math.max(5, gr.cell * 0.13);
          g.strokeStyle = C.frame;
          g.stroke();
          g.lineWidth *= 0.55;
          g.strokeStyle = C.brass;
          g.stroke();
        } else {
          g.fillStyle = C.brass;
          g.fill();
          g.lineWidth = 1.5;
          g.strokeStyle = C.frame;
          g.stroke();
        }
      }
    }
    if (picker.dragging !== null) {
      const over = hitGrid(gr, picker.point);
      if (over && canDrop(picker.dragging, toSq(over.col, over.row, flip))) {
        const r = cellRect(gr, over.col, over.row);
        g.strokeStyle = C.brass;
        g.lineWidth = 4;
        g.strokeRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
      }
    }
    if (lifted) {
      g.fillStyle = 'rgba(20, 32, 28, .28)';
      g.beginPath();
      g.ellipse(lifted.x + 3, lifted.y + gr.cell * 0.46, gr.cell * 0.32, gr.cell * 0.1, 0, 0, Math.PI * 2);
      g.fill();
      drawPiece(g, lifted.p, lifted.x, lifted.y, size * (picker.dragging !== null ? 1.3 : 1.1), dpr);
    }
    if (kingSq >= 0 && !moving) {
      const word = v.endReason === 'checkmate' ? 'Checkmate' : 'Check';
      const c = mid(kingSq);
      const fs = Math.max(12, gr.cell * 0.26);
      g.font = `700 ${fs}px ${BODY}`;
      const tw = g.measureText(word).width + fs * 1.1;
      const x = Math.max(gr.x + 2, Math.min(gr.x + gr.size - tw - 2, c.x - tw / 2));
      const top = c.y - gr.cell * 0.5 - fs * 1.5;
      const y = top > gr.y ? top : c.y + gr.cell * 0.5 + 2;
      g.fillStyle = '#a8322a';
      roundRect(g, x, y, tw, fs * 1.5, 3);
      g.fill();
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(word, x + tw / 2, y + fs * 0.78);
    }
    const items = promoItems(gr);
    if (items.length) {
      const a = items[0]!;
      g.fillStyle = 'rgba(20, 32, 28, .45)';
      g.fillRect(gr.x, gr.y, gr.size, gr.size);
      g.fillStyle = '#fffaf0';
      g.fillRect(a.x - 4, a.y - 4, a.s * 4 + 8, a.s + 8);
      g.strokeStyle = C.brass;
      g.lineWidth = 3;
      g.strokeRect(a.x - 4, a.y - 4, a.s * 4 + 8, a.s + 8);
      items.forEach((it, i) => {
        g.fillStyle = i % 2 ? '#d9e2d3' : '#eee5cf';
        g.fillRect(it.x, it.y, it.s, it.s);
        drawPiece(g, it.piece, it.x + it.s / 2, it.y + it.s / 2, it.s * 0.92, dpr);
      });
    }
    motion.endFrame();
    if (moving || taken) table.pc.animate(MOVE_MS);
  };

  const table = new BoardTable(frame.board, draw, {
    theme: { ...PAPER, bg: () => undefined, barBg: 'none' },
    staticDraw: (g, w, hgt) => {
      const l = layout(w, hgt);
      paintBoard(g, l.x, l.y, l.size, w < 480 ? 4 : 10, flipped());
    },
  });
  frame.bar.append(table.bar.el);
  const canDrop = (from: number, to: number) => canAct && targets(from).some((m) => moveTo(m) === to);

  const send = (from: number, to: number, ch?: PromoPiece) => {
    promo = null;
    disarm();
    ctx.act(ch ? { t: 'move', from: sqToName(from), to: sqToName(to), promo: ch } : { t: 'move', from: sqToName(from), to: sqToName(to) });
  };
  const picker: SquarePicker = new SquarePicker({
    pc: table.pc,
    squareAt: (p) => {
      const c = grid && hitGrid(grid, p);
      return c ? toSq(c.col, c.row, flipped()) : null;
    },
    canPick: (sq) => {
      const v = view;
      if (!v || !canAct || v.over || v.drawOffer !== null) return false;
      const p = v.board[sq]!;
      const mine = p !== 0 && pieceColorIdx(p) === (v.turn === 'w' ? 0 : 1);
      if (mine && picker.selected !== sq) playChess('lift');
      return mine;
    },
    canDrop,
    refuse: (sq) => {
      if (canAct && picker.selected !== null && view?.board[sq] !== undefined) playChess('no');
    },
    intercept: (p) => {
      if (!promo || !grid) return false;
      const hit = promoItems(grid).find((it) => inRect(p, it.x, it.y, it.s, it.s));
      if (hit) send(promo.from, promo.to, hit.ch);
      promo = null;
      picker.clear();
      return true;
    },
    move: (from, to, dragged) => {
      if (dragged) dropped = (view?.moves ?? 0) + 1;
      if (targets(from).some((m) => moveTo(m) === to && movePromo(m) !== 0)) {
        promo = { from, to, colorIdx: view?.turn === 'b' ? 1 : 0 };
        table.pc.redraw();
      } else send(from, to);
    },
  });

  // ---- cards, score sheet, buttons ----
  const card = (c: DuelCard, v: ChessView, white: boolean) => {
    const seat = white ? v.whiteSeat : 1 - v.whiteSeat;
    const idx = white ? 0 : 1;
    const active = !v.over && (v.drawOffer !== null ? seat === 1 - v.drawOffer : (v.turn === 'w') === white);
    const [wm, bm] = materialScore(v.board);
    const lead = white ? wm - bm : bm - wm;
    const you = ctx.localSeats.length === 1 && ctx.localSeats[0] === seat;
    c.set({
      name: v.names[seat] ?? '?',
      side: `${white ? 'White' : 'Black'}${you ? ' (you)' : ''}${v.over ? (v.winner === seat ? ' · won' : '') : active ? (v.drawOffer !== null ? ' · to answer' : ' · to move') : ''}`,
      active,
      lead: lead > 0 ? `+${lead}` : '',
      clock: v.clock ? formatClock(v.clock.ms[idx]!) : undefined,
      low: !!v.clock && active && v.clock.ms[idx]! < LOW_MS,
    });
    const mk = fitCanvas(c.mark);
    if (mk) drawPiece(mk.g, white ? WK : BK, mk.w / 2, mk.h / 2, mk.w, mk.dpr);
    const cp = fitCanvas(c.caps);
    if (!cp) return;
    const caps = v.captured[idx]!.slice().sort((a, b) => PIECE_MATERIAL[pieceType(b)]! - PIECE_MATERIAL[pieceType(a)]!);
    c.caps.setAttribute('aria-label', caps.length ? `${caps.length} captured` : 'Nothing captured');
    const step = Math.min(cp.h * 0.62, (cp.w - cp.h) / Math.max(1, caps.length - 1));
    caps.forEach((p, i) => drawPiece(cp.g, p, cp.h / 2 + i * step, cp.h / 2, cp.h, cp.dpr));
  };
  const cards = () => {
    if (!view) return;
    const flip = flipped();
    card(frame.top, view, flip);
    card(frame.bottom, view, !flip);
  };
  const ro = new ResizeObserver(cards);
  ro.observe(frame.el);

  let sheetKey = '';
  const sheet = (v: ChessView) => {
    const key = v.sanHistory.join(' ');
    if (key === sheetKey && frame.sheet.childElementCount) return;
    sheetKey = key;
    const last = v.sanHistory.length - 1;
    const rows: HTMLElement[] = [];
    for (let i = 0; i <= last; i += 2) {
      const san = (k: number) => h('span', { class: k === last ? 'now' : '', text: v.sanHistory[k] ?? '' });
      rows.push(h('div', { class: 'ch-row' }, h('i', { text: `${i / 2 + 1}.` }), san(i), san(i + 1)));
    }
    frame.sheet.replaceChildren(...(rows.length ? rows : [h('span', { class: 'ch-empty', text: 'Moves are written here.' })]));
    frame.scrollSheet();
  };

  const disarm = () => {
    if (confirmResign) clearTimeout(confirmResign);
    confirmResign = null;
  };
  const flipButton = {
    label: 'Flip',
    hint: 'Turn the board around',
    onClick: () => {
      manualFlip = !manualFlip;
      refreshFlip();
    },
  };
  const refreshFlip = () => {
    if (flipped() === shownFlip) return;
    shownFlip = flipped();
    motion.clear(); // pieces must not fly across a turned board
    picker.clear();
    promo = null;
    table.pc.invalidateStatic();
    cards();
  };
  const bar = () => {
    const v = view;
    if (!v) return;
    if (v.over) return table.bar.set([flipButton]);
    if (v.drawOffer !== null && canAct) {
      return table.bar.set([
        { label: 'Accept draw', primary: true, onClick: () => ctx.act({ t: 'acceptDraw' }) },
        { label: 'Play on', onClick: () => ctx.act({ t: 'declineDraw' }) },
      ]);
    }
    table.bar.set([
      {
        label: confirmResign ? 'Really?' : 'Resign',
        danger: true,
        primary: !!confirmResign,
        disabled: !canAct,
        onClick: () => {
          if (confirmResign) {
            disarm();
            ctx.act({ t: 'resign' });
            return;
          }
          confirmResign = setTimeout(() => (disarm(), bar()), 3000);
          bar();
        },
      },
      { label: 'Draw', hint: 'Offer a draw', disabled: !canAct || v.drawOffer !== null, onClick: () => ctx.act({ t: 'offerDraw' }) },
      ...(v.botSeats[0] !== v.botSeats[1] ? [{ label: 'Undo', hint: 'Take back your last move', disabled: !canAct || !v.canUndo, onClick: () => ctx.act({ t: 'undo' }) }] : []),
      flipButton,
    ]);
  };

  return {
    update(v, viewer, act) {
      const prev = view;
      if (ctx.localSeats.length !== 1 && viewer !== null) viewerSeat = viewer;
      const tickOnly = prev !== null && prev.moves === v.moves && prev.over === v.over && prev.drawOffer === v.drawOffer && act === canAct && prev.lastMove?.san === v.lastMove?.san;
      view = v;
      canAct = act;
      const now = performance.now();
      if (tickOnly) return cards(); // only the clocks moved: keep the picked-up piece

      const turned = flipped() !== shownFlip;
      if (prev && v.moves === prev.moves + 1 && v.lastMove) {
        const lm = v.lastMove;
        playChess(v.inCheck ? 'check' : lm.castle ? 'castle' : lm.captured ? 'take' : 'place');
        if (grid && !turned && !reducedMotion()) {
          const at = (sq: number) => {
            const c = toCell(sq, shownFlip);
            return cellCenter(grid!, c.col, c.row);
          };
          if (dropped !== v.moves) {
            motion.from(`${lm.to}:${v.board[lm.to]!}`, at(lm.from));
            if (lm.captured) taken = { piece: lm.captured, sq: lm.ep ? (lm.from & 56) | (lm.to & 7) : lm.to, at: now };
            settleAt = now + MOVE_MS;
          }
          if (lm.castle) {
            const home = lm.to & 56;
            const [rf, rt] = lm.castle === 'K' ? [home + 7, home + 5] : [home, home + 3];
            motion.from(`${rt}:${v.board[rt]!}`, at(rf));
            settleAt = now + MOVE_MS;
          }
          table.pc.animate(MOVE_MS + 40);
        }
      }
      if (v.over && prev && !prev.over) playChess('end');
      dropped = -1;
      promo = null;
      legal = act && !v.over ? legalMovesForView(v) : [];
      picker.clear();
      disarm();
      refreshFlip();
      cards();
      sheet(v);
      bar();
      table.pc.redraw();
    },
    settleMs: () => Math.max(0, settleAt - performance.now()),
    destroy() {
      disarm();
      ro.disconnect();
      picker.destroy();
      table.destroy();
      frame.destroy();
    },
  };
}
