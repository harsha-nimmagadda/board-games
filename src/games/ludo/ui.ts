/**
 * Ludo as a tin toy parade. The canvas draws the board and the toys; seat cards, the die, the news and the choices
 * are DOM (cross kit). Rolls, walks and captures play one after another even when turns arrive faster than that.
 */
import { Motion, TableCanvas, cellCenter, drawDie, diceRollFrame, fitSquareGrid, reducedMotion, type PathPoint, type Pt, type SquareGrid } from '../../board';
import { CrossFrame, type Corner } from '../../kits/cross/frame';
import { Stage, nearest, piles, share } from '../../kits/cross/pieces';
import type { GameUI, UICtx } from '../types';
import { paintBoard } from './art';
import { homeGoalSlotPoint, progressToCell, seatColors, yardSlotPoint } from './board';
import { choices, computeMove, type LudoAction, type LudoSettings, type LudoView } from './engine';
import { playLudo } from './sounds';
import { ANIMALS, CREAM, INK, TOY, drawToy } from './toys';

const ROLL_MS = 560;
const STEP_MS = 125;
const BACK_MS = 420;
const READ_MS = 950;
const PULSE_MS = 1500;
const DIE = 64;
const CORNER: readonly Corner[] = ['bl', 'tl', 'tr', 'br'];

interface Piece {
  seat: number;
  token: number;
  pos: number;
}

export function createUI(ctx: UICtx<LudoAction, LudoSettings>): GameUI<LudoView> {
  let view: LudoView | null = null;
  let canAct = false;
  let grid: SquareGrid | null = null;
  let sig = '';
  let die = { from: 1, to: 1, at: -1e9 };
  let pulseFrom = 0;
  let queued = false;
  let targets: { token: number; pt: Pt }[] = [];
  let walking: { key: string; from: number; to: number } | null = null;
  const motion = new Motion(240);
  const stage = new Stage();
  const colors = seatColors(ctx.players.length);
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);

  const layout = (w: number, h: number) => fitSquareGrid(w, h, 15, {}, w < 480 ? 6 : 13);
  const key = (p: Piece) => `${p.seat}:${p.token}`;
  const settled = () => stage.left(performance.now()) < 10;

  /** Where every toy stands, with room for others on the same square. */
  const places = (v: LudoView, g: SquareGrid) => {
    const all: Piece[] = v.tokens.flatMap((ts, seat) => ts.map((pos, token) => ({ seat, token, pos })));
    const out: { ps: Piece[]; pt: Pt; k: number }[] = [];
    for (const p of all) {
      const c = v.colors[p.seat]!;
      if (p.pos === 0) out.push({ ps: [p], pt: yardSlotPoint(g, c, p.token, v.settings.tokens), k: 1.35 });
      else if (p.pos === 58) {
        const home = all.filter((q) => q.seat === p.seat && q.pos === 58);
        out.push({ ps: [p], pt: homeGoalSlotPoint(g, c, home.indexOf(p), home.length), k: 0.68 });
      }
    }
    const road = all.filter((p) => p.pos > 0 && p.pos < 58);
    const at = (p: Piece) => progressToCell(v.colors[p.seat]!, p.pos);
    for (const cell of piles(road, (p) => at(p).col * 20 + at(p).row)) {
      const groups = piles(cell, (p) => p.seat);
      const spots = share(groups.length);
      const mid = cellCenter(g, at(cell[0]!).col, at(cell[0]!).row);
      groups.forEach((ps, i) => out.push({ ps, pt: { x: mid.x + spots[i]!.dx * g.cell, y: mid.y + spots[i]!.dy * g.cell }, k: 1.12 * spots[i]!.k }));
    }
    return out;
  };

  const ring = (g: CanvasRenderingContext2D, p: Pt, r: number, color: string, w: number, dash: number[] = []) => {
    g.beginPath();
    g.arc(p.x, p.y, r, 0, Math.PI * 2);
    g.lineWidth = w;
    g.strokeStyle = color;
    g.setLineDash(dash);
    g.stroke();
    g.setLineDash([]);
  };
  const badge = (g: CanvasRenderingContext2D, x: number, y: number, r: number, text: string, bg: string, fg: string) => {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = bg;
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = CREAM;
    g.stroke();
    g.fillStyle = fg;
    g.font = `800 ${r * 1.5}px 'Baloo 2', sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, x, y + r * 0.14);
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const gr = layout(w, h);
    if (!grid || grid.x !== gr.x || grid.y !== gr.y || grid.size !== gr.size) motion.clear();
    grid = gr;
    const c = gr.cell;
    const free = now >= stage.until - 10;

    // Last walk: a dotted trail in the walker's colour
    const lm = v.lastMove;
    if (lm && free) {
      const col = TOY[v.colors[lm.seat]!]!;
      g.fillStyle = col.dark;
      lm.path.slice(0, -1).forEach((cl) => {
        const p = cellCenter(gr, cl.col, cl.row);
        g.beginPath();
        g.arc(p.x, p.y, c * 0.11, 0, Math.PI * 2);
        g.fill();
      });
    }

    const picks = canAct && free ? choices(v) : [];
    targets = [];
    const many = picks.length > 1;
    const age = now - pulseFrom;
    const pulse = age < PULSE_MS && !reducedMotion() ? Math.abs(Math.sin((age / PULSE_MS) * Math.PI * 3)) : 0;
    const spots = places(v, gr);
    picks.forEach((t, i) => {
      const mv = computeMove(v, v.turn, t, v.currentRoll!);
      const end = mv?.path[mv.path.length - 1];
      if (!end) return;
      const p = mv.to === 58 ? homeGoalSlotPoint(gr, v.colors[v.turn]!, 0, 1) : cellCenter(gr, end.col, end.row);
      ring(g, p, c * 0.42, CREAM, Math.max(4, c * 0.2));
      ring(g, p, c * 0.42, INK, Math.max(2, c * 0.09), [c * 0.2, c * 0.13]);
      if (many) badge(g, p.x + c * 0.4, p.y + c * 0.4, Math.max(6.5, c * 0.24), String(i + 1), CREAM, INK);
    });

    const later: (() => void)[] = [];
    for (const s of spots) {
      // The toy that is walking (or was just caught) moves alone; the rest of its pile stays put.
      const busy = s.ps.filter((p) => motion.pathBusy(key(p), now));
      const still = s.ps.filter((p) => !busy.includes(p));
      const size = c * 1.32 * s.k;
      const color = v.colors[s.ps[0]!.seat]!;
      for (const p of busy) {
        const pos = motion.at(key(p), s.pt, now);
        const step = motion.pathStep(key(p), now);
        const walk = walking?.key === key(p) && step > 0;
        later.push(() => drawToy(g, color, pos.x, pos.y, c * 1.5, dpr(), walk ? now / 70 : step ? -now / 50 : 0, walk ? Math.sin(now / 60) * 0.13 : step ? Math.sin(now / 35) * 0.3 : 0));
      }
      if (!still.length) continue;
      let pos: Pt = s.pt;
      for (const p of still) pos = motion.at(key(p), s.pt, now);
      const pick = still.length && s.ps[0]!.seat === v.turn ? picks.findIndex((t) => s.ps.some((p) => p.token === t)) : -1;
      if (pick >= 0) {
        const r = size * (0.5 + 0.07 * pulse);
        ring(g, pos, r, CREAM, Math.max(5, c * 0.24));
        ring(g, pos, r, INK, Math.max(2.5, c * 0.1));
        targets.push({ token: picks[pick]!, pt: pos });
      }
      drawToy(g, color, pos.x, pos.y, size, dpr(), 0, pick >= 0 ? Math.sin(age / 90) * 0.1 * pulse : 0);
      if (still.length > 1) badge(g, pos.x - size * 0.36, pos.y - size * 0.34, Math.max(6.5, c * 0.25), `${still.length}`, INK, CREAM);
      if (pick >= 0 && many) {
        const at = pos;
        later.push(() => badge(g, at.x + size * 0.38, at.y - size * 0.36, Math.max(7.5, c * 0.28), String(pick + 1), CREAM, INK));
      }
    }
    for (const f of later) f();
    motion.endFrame();
    if (motion.busy(now)) pc.animate(motion.remaining(now) + 30);
    drawFace(now);
  };

  const drawFace = (now: number) => {
    const v = view;
    const cv = frame.face;
    const k = dpr();
    const px = Math.round((DIE + 16) * k);
    if (cv.width !== px) {
      cv.width = cv.height = px;
      cv.style.width = cv.style.height = `${DIE + 16}px`;
    }
    const g = cv.getContext('2d');
    if (!g || !v) return;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, DIE + 16, DIE + 16);
    const f = now < die.at ? { face: die.from, tilt: 0, scale: 1, offsetY: 0 } : diceRollFrame(die.to, die.at, now, ROLL_MS);
    const rolling = now < die.at + ROLL_MS;
    const mine = canAct && v.phase === 'roll' && !v.over && !rolling && now >= stage.until - 10;
    const col = TOY[v.colors[rolling && v.lastRoll ? v.lastRoll.seat : v.turn]!]!;
    drawDie(g, f.face, DIE / 2 + 8, DIE / 2 + 9 + f.offsetY * 20, DIE * 0.8, { tilt: f.tilt, scale: f.scale, color: '#fffaf0', pipColor: INK, borderColor: col.dark, highlight: mine ? col.main : null });
  };

  const roll = () => {
    if (!canAct || !view || view.over || view.phase !== 'roll') return;
    if (settled()) ctx.act({ t: 'roll' });
    else queued = true; // tapped while the last move was still playing
  };
  const move = (token: number) => {
    if (canAct && view?.phase === 'move' && settled()) ctx.act({ t: 'move', token });
  };

  const frame = new CrossFrame(ctx.mount, colors.map((c) => CORNER[c]!), roll);
  const pc = new TableCanvas(frame.board, draw, (g, w, h) => {
    if (view) paintBoard(g, layout(w, h), w < 480 ? 5 : 11, view.colors, view.settings.tokens, view.settings.safeSquares);
  });
  frame.cards.forEach((card, i) => {
    const cv = card.mark;
    cv.width = cv.height = 72;
    const g = cv.getContext('2d');
    if (g) drawToy(g, colors[i]!, 36, 36, 72, 1);
    card.el.style.setProperty('--seat', TOY[colors[i]!]!.main);
    card.el.style.setProperty('--seat-dark', TOY[colors[i]!]!.dark);
  });

  const who = (s: number) => (ctx.localSeats.length === 1 && ctx.localSeats[0] === s ? 'You' : (view?.names[s] ?? '?'));
  const news = (v: LudoView): string => {
    const r = v.lastRoll;
    if (r?.bustedSixes && v.phase === 'roll') return `${who(r.seat)} rolled a third 6. Turn lost.`;
    if (r?.noMove && v.phase === 'roll') return `${who(r.seat)} rolled ${r.roll}. No toy can move.`;
    return '';
  };

  /** Cards, news and choices as they should read once the board has caught up. */
  const sync = () => {
    const v = view;
    if (!v) return;
    frame.cards.forEach((card, s) => {
      const place = v.finished.indexOf(s);
      const you = ctx.localSeats.length === 1 && ctx.localSeats[0] === s;
      const active = !v.over && v.turn === s;
      card.set({
        name: v.names[s] ?? '?',
        side: `${ANIMALS[v.colors[s]!]}${you ? ' (you)' : ''}`,
        active,
        home: v.tokens[s]!.filter((p) => p === 58).length,
        total: v.settings.tokens,
        rank: place >= 0 ? ['1st', '2nd', '3rd', '4th'][place] : undefined,
      });
    });
    const rolling = canAct && v.phase === 'roll' && !v.over;
    frame.throwBtn.disabled = !rolling;
    frame.throwBtn.setAttribute('aria-label', rolling ? 'Roll the die' : `Die: ${die.to}`);
    frame.offer([]);
    if (v.over) return frame.tell(`${who(v.finished[0]!)} ${who(v.finished[0]!) === 'You' ? 'win' : 'wins'} the parade!`);
    if (v.phase === 'move') {
      const picks = choices(v);
      if (!canAct) return frame.tell(`${who(v.turn)} rolled ${v.currentRoll}.`);
      frame.tell(`${who(v.turn)} rolled ${v.currentRoll}.${picks.length > 1 ? ' Pick a toy.' : ''}`);
      const label = (t: number) => {
        const mv = computeMove(v, v.turn, t, v.currentRoll!)!;
        return mv.captured.length ? 'Catch!' : mv.to === 58 ? 'Home!' : mv.from === 0 ? 'Out' : mv.to > 52 && mv.from <= 52 ? 'Lane' : 'Walk';
      };
      if (picks.length > 1 || !v.settings.autoMove) frame.offer(picks.map((t, i) => ({ text: picks.length > 1 ? `${i + 1}\n${label(t)}` : label(t), onClick: () => move(t) })));
      return;
    }
    const lm = v.lastMove;
    const again = !!lm?.extraTurn && lm.seat === v.turn && !news(v);
    if (canAct) return frame.tell(`${ctx.localSeats.length > 1 ? `${v.names[v.turn]}: ` : ''}${again ? 'Roll again!' : 'Tap the die to roll.'}`);
    frame.tell(again ? `${who(v.turn)} ${who(v.turn) === 'You' ? 'roll' : 'rolls'} again.` : `${v.names[v.turn]} to roll.`);
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view || !grid || view.phase !== 'move') return;
    const p = pc.point(e);
    const reach = Math.max(26, grid.cell);
    const ends = targets.map((t) => {
      const mv = computeMove(view!, view!.turn, t.token, view!.currentRoll!)!;
      const end = mv.path[mv.path.length - 1]!;
      return { token: t.token, pt: cellCenter(grid!, end.col, end.row) };
    });
    const hit = nearest(p, [...targets, ...ends], reach);
    if (hit) move(hit.token);
  };
  const onKey = (e: KeyboardEvent) => {
    if (!canAct || !view || view.over) return;
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(el.tagName) && el !== frame.throwBtn) return;
    if (document.querySelector('.modal')) return;
    if (view.phase === 'roll' && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      roll();
    } else if (view.phase === 'move') {
      const picks = choices(view);
      const t = e.key >= '1' && e.key <= '4' ? picks[+e.key - 1] : (e.key === ' ' || e.key === 'Enter') && picks.length === 1 ? picks[0] : undefined;
      if (t === undefined) return;
      e.preventDefault();
      move(t);
    }
  };
  pc.canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('keydown', onKey);

  return {
    update(v, _viewer, act) {
      const prev = view;
      const now = performance.now();
      const calm = reducedMotion();
      view = v;
      canAct = act;
      const s = `${v.settings.tokens}${v.settings.safeSquares}${v.colors.join()}`;
      if (s !== sig) {
        sig = s;
        pc.invalidateStatic();
      }
      if (!prev || v.rollSeq < prev.rollSeq || v.moveSeq < prev.moveSeq) {
        stage.clear();
        motion.clear();
        queued = false;
        die = { from: 1, to: v.lastRoll?.roll ?? 1, at: -1e9 };
        sync();
        pc.redraw();
        return;
      }
      if (v.rollSeq !== prev.rollSeq && v.lastRoll) {
        const at = stage.next(now);
        const r = v.lastRoll;
        const dur = calm ? 0 : ROLL_MS;
        die = { from: die.to, to: r.roll, at: calm ? -1e9 : at };
        const lost = r.noMove || r.bustedSixes;
        const hold = lost ? (ctx.localSeats.includes(r.seat) ? READ_MS : 260) : 0;
        stage.until = at + dur + hold;
        frame.throwBtn.disabled = true;
        frame.offer([]);
        stage.job(at, now, () => {
          playLudo('die');
          frame.tell(`${who(r.seat)} ${who(r.seat) === 'You' ? 'roll' : 'rolls'}…`);
        });
        if (lost) {
          const text = news(v);
          stage.job(at + dur, now, () => {
            frame.tell(text);
            playLudo('stuck');
          });
        }
      }
      if (v.moveSeq !== prev.moveSeq && v.lastMove) {
        const m = v.lastMove;
        const at = stage.next(now);
        const caught = [...(m.captured ? [m.captured] : []), ...(m.extraCaptured ?? [])];
        const c = v.colors[m.seat]!;
        let end = at;
        frame.throwBtn.disabled = true;
        frame.offer([]);
        if (!calm && grid) {
          const g = grid;
          const k = `${m.seat}:${m.token}`;
          const start = m.from === 0 ? yardSlotPoint(g, c, m.token, v.settings.tokens) : cellCenter(g, progressToCell(c, m.from).col, progressToCell(c, m.from).row);
          const pts: PathPoint[] = [start, ...m.path.map((cl, i) => (m.to === 58 && i === m.path.length - 1 ? homeGoalSlotPoint(g, c, 0, 1) : cellCenter(g, cl.col, cl.row)))];
          const ms = m.from === 0 ? 300 : STEP_MS;
          motion.path(k, pts, ms, { now, delay: at - now, hop: g.cell * 0.22 });
          walking = { key: k, from: m.from, to: m.to };
          m.path.forEach((_, i) => stage.job(at + i * ms + ms * 0.8, now, () => playLudo(m.from === 0 ? 'out' : 'step', i)));
          end = at + m.path.length * ms;
          const land = pts[pts.length - 1]!;
          for (const q of caught) motion.path(`${q.seat}:${q.token}`, [land, yardSlotPoint(g, v.colors[q.seat]!, q.token, v.settings.tokens)], BACK_MS, { now, delay: end - now, hop: g.cell * 1.2 });
        }
        if (caught.length) {
          stage.job(end, now, () => {
            playLudo('caught');
            frame.tell(`${who(m.seat)} caught ${caught.map((q) => (who(q.seat) === 'You' ? 'you' : who(q.seat))).filter((x, i, a) => a.indexOf(x) === i).join(' and ')}!`);
          });
          if (!calm) end += BACK_MS;
        } else if (m.reachedHome) stage.job(end, now, () => playLudo('home'));
        else if (m.extraTurn) stage.job(end, now, () => playLudo('again'));
        stage.until = end;
        if (v.over) stage.job(end, now, () => playLudo('end'));
      }
      const wait = stage.left(now);
      pulseFrom = now + wait;
      stage.job(stage.until, now, () => {
        if (view !== v) return; // a newer state has its own turn
        sync();
        pc.redraw();
        if (queued) {
          queued = false;
          roll();
        }
      });
      pc.animate(wait + (act && v.phase === 'move' ? PULSE_MS : 60));
    },
    settleMs: () => stage.left(performance.now()),
    destroy() {
      stage.clear();
      pc.canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      pc.destroy();
      frame.destroy();
    },
  };
}
