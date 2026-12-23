/**
 * Pachisi on a stitched cloth. The canvas draws the cloth and the pieces; seat cards, the shells, the throws in hand
 * and the choices are DOM (cross kit). Throws, walks and captures play one after another.
 */
import { Motion, TableCanvas, cellCenter, cellRect, fitSquareGrid, reducedMotion, roundRect, type PathPoint, type Pt, type SquareGrid } from '../../board';
import { CrossFrame, type Corner } from '../../kits/cross/frame';
import { Stage, nearest, piles, share } from '../../kits/cross/pieces';
import type { GameUI, UICtx } from '../types';
import { GOLD, paintCloth } from './art';
import { homePoint, isCastleProgress, patchPoint, progressToCell, seatArms } from './board';
import { arePartners, choicesFor, computeMove, hasAnyLegalMove, type PachisiAction, type PachisiSettings, type PachisiView } from './engine';
import { DYE, INK, SIGNS, THREAD, drawPiece, drawShell } from './pieces';
import { playPachisi } from './sounds';

const FLY_MS = 360;
const GAP_MS = 85;
const THROW_MS = FLY_MS + GAP_MS * 5 + 160;
const BACK_MS = 460;
const READ_MS = 800;
const PULSE_MS = 1500;
const FACE_W = 96;
const FACE_H = 78;
const CORNER: readonly Corner[] = ['bl', 'br', 'tr', 'tl'];
/** Where each shell comes to rest in the tray, and how it lies. */
const REST = [
  [18, 21, 0.5],
  [48, 18, -0.3],
  [78, 23, 0.9],
  [19, 55, -0.7],
  [49, 57, 0.2],
  [78, 56, -0.5],
] as const;

interface Piece {
  seat: number;
  token: number;
  pos: number;
}

export function createUI(ctx: UICtx<PachisiAction, PachisiSettings>): GameUI<PachisiView> {
  let view: PachisiView | null = null;
  let canAct = false;
  let grid: SquareGrid | null = null;
  let sig = '';
  let shells: { from: readonly number[]; faces: readonly number[]; at: number } = { from: [], faces: [1, 0, 1, 0, 1, 0], at: -1e9 };
  let pulseFrom = 0;
  let queued = false;
  /** Which throw in hand the rings on the board are for (its value). */
  let using = 0;
  let threw = false;
  let targets: { piece: number; pt: Pt }[] = [];
  let walking = '';
  const motion = new Motion(260);
  const stage = new Stage();
  const arms = seatArms(ctx.players.length);
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);

  const layout = (w: number, h: number) => fitSquareGrid(w, h, 19, {}, w < 480 ? 7 : 14);
  const key = (p: { seat: number; token: number }) => `${p.seat}:${p.token}`;
  const settled = () => stage.left(performance.now()) < 10;
  const picksOf = (v: PachisiView) => (using ? choicesFor(v, v.turn, using) : []);

  const spotOf = (v: PachisiView, g: SquareGrid, seat: number, token: number, pos: number): Pt => {
    const a = v.arms[seat]!;
    if (pos === 0) return patchPoint(g, a, token);
    if (pos === 84) return homePoint(g, a);
    const c = progressToCell(a, pos);
    return cellCenter(g, c.col, c.row);
  };

  /** Where every piece stands, with room for others on the same square. */
  const places = (v: PachisiView, g: SquareGrid) => {
    const all: Piece[] = v.pieces.flatMap((ps, seat) => ps.map((pos, token) => ({ seat, token, pos })));
    const out: { ps: Piece[]; pt: Pt; k: number }[] = [];
    for (const p of all) if (p.pos === 0) out.push({ ps: [p], pt: spotOf(v, g, p.seat, p.token, 0), k: 2.1 });
    for (const ps of piles(all.filter((p) => p.pos === 84), (p) => p.seat)) out.push({ ps, pt: homePoint(g, v.arms[ps[0]!.seat]!), k: 1.2 });
    const at = (p: Piece) => progressToCell(v.arms[p.seat]!, p.pos);
    for (const cell of piles(all.filter((p) => p.pos > 0 && p.pos < 84), (p) => at(p).col * 20 + at(p).row)) {
      const groups = piles(cell, (p) => p.seat);
      const spots = share(groups.length);
      const mid = cellCenter(g, at(cell[0]!).col, at(cell[0]!).row);
      groups.forEach((ps, i) => out.push({ ps, pt: { x: mid.x + spots[i]!.dx * g.cell * 1.3, y: mid.y + spots[i]!.dy * g.cell * 1.3 }, k: 1.34 * spots[i]!.k }));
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
    g.lineWidth = 1.3;
    g.strokeStyle = bg === INK ? THREAD : INK;
    g.stroke();
    g.fillStyle = fg;
    g.font = `700 ${r * 1.6}px Mukta, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, x, y + r * 0.12);
  };

  const draw = (g: CanvasRenderingContext2D, w: number, h: number, now: number) => {
    const v = view;
    if (!v) return;
    const gr = layout(w, h);
    if (!grid || grid.x !== gr.x || grid.y !== gr.y || grid.size !== gr.size) motion.clear();
    grid = gr;
    const c = gr.cell;
    const free = now >= stage.until - 10;

    // Last walk: a line of stitches in the walker's colour
    const lm = v.lastMove;
    if (lm && free) {
      g.fillStyle = DYE[v.arms[lm.seat]!]!.dark;
      lm.path.slice(0, -1).forEach((cl) => {
        const p = cellCenter(gr, cl.col, cl.row);
        g.beginPath();
        g.arc(p.x, p.y, Math.max(1.6, c * 0.13), 0, Math.PI * 2);
        g.fill();
      });
    }

    const picks = canAct && free ? picksOf(v) : [];
    const many = picks.length > 1;
    targets = [];
    const age = now - pulseFrom;
    const pulse = age < PULSE_MS && !reducedMotion() ? Math.abs(Math.sin((age / PULSE_MS) * Math.PI * 3)) : 0;
    const spots = places(v, gr);
    const later: (() => void)[] = [];
    picks.forEach((t, i) => {
      const mv = computeMove(v, v.turn, t, using);
      if (!mv) return;
      const p = spotOf(v, gr, v.turn, t, mv.to);
      ring(g, p, c * 0.52, THREAD, Math.max(4, c * 0.26));
      ring(g, p, c * 0.52, INK, Math.max(2, c * 0.11), [c * 0.24, c * 0.15]);
      if (many) later.push(() => badge(g, p.x + c * 0.55, p.y + c * 0.55, Math.max(6.5, c * 0.32), String(i + 1), THREAD, INK));
    });

    for (const s of spots) {
      const first = s.ps[0]!;
      const arm = v.arms[first.seat]!;
      const busy = s.ps.filter((p) => motion.pathBusy(key(p), now));
      const still = s.ps.filter((p) => !busy.includes(p));
      const size = c * s.k;
      for (const p of busy) {
        const pos = motion.at(key(p), s.pt, now);
        const lift = walking === key(p) ? 1.6 : 1.4;
        later.push(() => drawPiece(g, arm, pos.x, pos.y, c * lift, dpr()));
      }
      if (!still.length) continue;
      let pos: Pt = s.pt;
      for (const p of still) pos = motion.at(key(p), s.pt, now);
      // A castle glows while it shelters someone
      if (first.pos > 0 && isCastleProgress(arm, first.pos)) {
        const cl = progressToCell(arm, first.pos);
        const r = cellRect(gr, cl.col, cl.row);
        roundRect(g, r.x - 1, r.y - 1, r.w + 2, r.h + 2, c * 0.18);
        g.lineWidth = Math.max(2, c * 0.17);
        g.strokeStyle = GOLD;
        g.stroke();
      }
      const pick = first.seat === v.turn ? picks.findIndex((t) => s.ps.some((p) => p.token === t)) : -1;
      if (pick >= 0) {
        const r = size * (0.52 + 0.08 * pulse);
        ring(g, pos, r, THREAD, Math.max(5, c * 0.28));
        ring(g, pos, r, INK, Math.max(2.4, c * 0.12));
        targets.push({ piece: picks[pick]!, pt: pos });
      }
      drawPiece(g, arm, pos.x, pos.y, size, dpr());
      const at = pos;
      if (still.length > 1) later.push(() => badge(g, at.x - size * 0.4, at.y - size * 0.38, Math.max(6.5, c * 0.32), `${still.length}`, INK, THREAD));
      if (pick >= 0 && many) later.push(() => badge(g, at.x + size * 0.42, at.y - size * 0.4, Math.max(7.5, c * 0.36), String(pick + 1), THREAD, INK));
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
    if (cv.width !== Math.round(FACE_W * k)) {
      cv.width = Math.round(FACE_W * k);
      cv.height = Math.round(FACE_H * k);
      cv.style.width = `${FACE_W}px`;
      cv.style.height = `${FACE_H}px`;
    }
    const g = cv.getContext('2d');
    if (!g || !v) return;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, FACE_W, FACE_H);
    const t = now - shells.at;
    REST.forEach(([x, y, turn], i) => {
      if (t < 0) return drawShell(g, x, y, 13.5, turn, shells.from[i] === 1); // the last throw, until this one starts
      // Gathered in the middle, then each shell tumbles out and settles in turn
      const p = Math.min(1, Math.max(0, (t - i * GAP_MS) / FLY_MS));
      const e = 1 - (1 - p) ** 3;
      const up = p < 0.75 ? Math.floor(t / 70 + i) % 2 === 0 : shells.faces[i] === 1;
      const px = FACE_W / 2 + (x - FACE_W / 2) * e;
      const py = FACE_H / 2 + (y - FACE_H / 2) * e - Math.sin(p * Math.PI) * 14;
      drawShell(g, px, py, 13.5, turn + (1 - e) * (i % 2 ? 7 : -7), up, p < 1 && p > 0 ? Math.abs(Math.cos(p * Math.PI * 3)) : 1);
    });
  };

  const throwShells = () => {
    if (!canAct || !view || view.over || view.throwsLeft <= 0) return;
    if (settled()) ctx.act({ t: 'throw' });
    else queued = true; // tapped while the last move was still playing
  };
  const move = (piece: number) => {
    if (!canAct || !view || !settled()) return;
    const use = view.banked.indexOf(using);
    if (use >= 0) ctx.act({ t: 'move', piece, use });
  };

  const frame = new CrossFrame(ctx.mount, arms.map((a) => CORNER[a]!), throwShells);
  const pc = new TableCanvas(frame.board, draw, (g, w, h) => {
    if (view) paintCloth(g, layout(w, h), w < 480 ? 6 : 12, view.arms);
  });
  frame.cards.forEach((card, i) => {
    const cv = card.mark;
    cv.width = cv.height = 72;
    const g = cv.getContext('2d');
    if (g) drawPiece(g, arms[i]!, 36, 36, 72, 1);
    card.el.style.setProperty('--seat', DYE[arms[i]!]!.main);
    card.el.style.setProperty('--seat-dark', DYE[arms[i]!]!.dark);
  });

  const me = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null;
  const who = (s: number) => (me === s ? 'You' : (view?.names[s] ?? '?'));
  const side = (v: PachisiView, s: number): string => {
    const sign = SIGNS[v.arms[s]!]!;
    if (s === me) return `${sign} (you)`;
    const mate = v.names.findIndex((_, o) => arePartners(v.settings, v.names.length, s, o));
    if (mate < 0) return sign;
    return me === null ? `${sign} + ${SIGNS[v.arms[mate]!]}` : mate === me ? `${sign} (partner)` : sign;
  };

  /** Cards, news and choices as they should read once the board has caught up. */
  const sync = () => {
    const v = view;
    if (!v) return;
    frame.cards.forEach((card, s) =>
      card.set({ name: v.names[s] ?? '?', side: side(v, s), active: !v.over && v.turn === s, home: v.pieces[s]!.filter((p) => p === 84).length, total: 4 }),
    );
    const throwing = canAct && v.throwsLeft > 0 && !v.over;
    frame.throwBtn.disabled = !throwing;
    frame.throwBtn.classList.toggle('ready', throwing);
    frame.throwBtn.setAttribute('aria-label', throwing ? 'Throw the shells' : `Shells: ${v.lastRoll?.score ?? 'not thrown'}`);
    frame.offer([]);
    frame.bank([]);
    if (v.over) return frame.tell(v.winners.length > 1 ? `${v.winners.map(who).join(' and ')} win!` : `${who(v.winners[0]!)} ${who(v.winners[0]!) === 'You' ? 'win' : 'wins'}!`);

    const name = who(v.turn);
    const stuck = !v.throwsLeft && !hasAnyLegalMove(v, v.turn);
    const inHand = v.banked.join(' and ');
    if (stuck) {
      if (canAct) frame.offer([{ text: 'Pass', onClick: () => settled() && ctx.act({ t: 'pass' }) }]);
      return frame.tell(`${name} ${threw ? 'threw' : name === 'You' ? 'have' : 'has'} ${inHand}. No piece can move.`);
    }
    if (!canAct) {
      if (v.throwsLeft && threw && v.lastRoll?.seat === v.turn && v.banked.length) return frame.tell(`${name} threw ${v.lastRoll.score} and ${name === 'You' ? 'throw' : 'throws'} again.`);
      return frame.tell(v.banked.length ? `${name} threw ${inHand}.` : `${v.names[v.turn]} to throw.`);
    }
    const values = [...new Set(v.banked)];
    if (values.length > 1) {
      frame.bank(
        values.map((r) => {
          const many = v.banked.filter((b) => b === r).length;
          return {
            text: many > 1 ? `${r} ×${many}` : `${r}`,
            on: r === using,
            disabled: !choicesFor(v, v.turn, r).length,
            onClick: () => {
              using = r;
              pulseFrom = performance.now();
              sync();
              pc.animate(PULSE_MS);
            },
          };
        }),
      );
    }
    const picks = picksOf(v);
    const label = (t: number) => {
      const mv = computeMove(v, v.turn, t, using)!;
      return mv.captured.length ? 'Catch!' : mv.to === 84 ? 'Home!' : isCastleProgress(v.arms[v.turn]!, mv.to) ? 'Castle' : mv.from === 0 ? 'Enter' : 'Walk';
    };
    frame.offer(picks.map((t, i) => ({ text: picks.length > 1 ? `${i + 1}\n${label(t)}` : label(t), onClick: () => move(t) })));
    const lead = me === null ? `${v.names[v.turn]}: ` : '';
    if (v.throwsLeft) {
      if (!v.banked.length) return frame.tell(`${lead}${v.lastMove?.extraThrow && v.lastMove.seat === v.turn && !threw ? 'Throw again!' : 'Tap the shells to throw.'}`);
      return frame.tell(values.length > 1 ? 'Throw, or use' : `${lead}${threw ? `${v.lastRoll!.score}! ` : ''}Throw again${picks.length ? ', or move' : ''}.`);
    }
    frame.tell(values.length > 1 ? 'Use' : `${lead}Use your ${using}${v.banked.length > 1 ? ` (×${v.banked.length})` : ''}.`);
  };

  const onDown = (e: PointerEvent) => {
    if (!canAct || !view || !grid) return;
    const g = grid;
    const v = view;
    const ends = targets.flatMap((t) => {
      const mv = computeMove(v, v.turn, t.piece, using);
      return mv ? [{ piece: t.piece, pt: spotOf(v, g, v.turn, t.piece, mv.to) }] : [];
    });
    const hit = nearest(pc.point(e), [...targets, ...ends], Math.max(26, g.cell * 1.1));
    if (hit) move(hit.piece);
  };
  const onKey = (e: KeyboardEvent) => {
    if (!canAct || !view || view.over || document.querySelector('.modal')) return;
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(el.tagName) && el !== frame.throwBtn) return;
    const picks = picksOf(view);
    const go = e.key === ' ' || e.key === 'Enter';
    if (go && view.throwsLeft > 0) {
      e.preventDefault();
      throwShells();
      return;
    }
    const t = e.key >= '1' && e.key <= '4' ? picks[+e.key - 1] : go && picks.length === 1 ? picks[0] : undefined;
    if (t === undefined) return;
    e.preventDefault();
    move(t);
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
      if (!v.banked.includes(using) || !choicesFor(v, v.turn, using).length) using = v.banked.find((r) => choicesFor(v, v.turn, r).length) ?? 0;
      const s = v.arms.join();
      if (s !== sig) {
        sig = s;
        pc.invalidateStatic();
      }
      if (!prev || v.throwSeq < prev.throwSeq || v.moveSeq < prev.moveSeq) {
        stage.clear();
        motion.clear();
        queued = false;
        threw = v.banked.length > 0;
        shells = { from: [], faces: v.lastRoll?.shells ?? [1, 0, 1, 0, 1, 0], at: -1e9 };
        sync();
        pc.redraw();
        return;
      }
      const busy = () => {
        frame.throwBtn.disabled = true;
        frame.throwBtn.classList.remove('ready');
        frame.offer([]);
        frame.bank([]);
      };
      if (v.throwSeq !== prev.throwSeq && v.lastRoll) {
        const at = stage.next(now);
        const r = v.lastRoll;
        threw = true;
        shells = { from: shells.faces, faces: r.shells, at: calm ? -1e9 : at };
        const lost = !v.throwsLeft && !hasAnyLegalMove(v, v.turn);
        stage.until = at + (calm ? 0 : THROW_MS);
        busy();
        stage.job(at, now, () => {
          playPachisi('shells');
          frame.tell(`${who(r.seat)} ${who(r.seat) === 'You' ? 'throw' : 'throws'}…`);
        });
        const done = stage.until;
        stage.job(done, now, () => {
          if (lost) playPachisi('stuck');
          else if (r.bonusThrow) playPachisi('again');
          if (lost && !act && view === v) sync(); // show why, then hold it
        });
        if (lost && !act) stage.until += READ_MS;
      }
      if (v.moveSeq !== prev.moveSeq && v.lastMove) {
        const m = v.lastMove;
        const at = stage.next(now);
        const a = v.arms[m.seat]!;
        let end = at;
        threw = false;
        busy();
        stage.job(at, now, () => frame.tell(`${who(m.seat)} ${who(m.seat) === 'You' ? 'move' : 'moves'} ${m.roll}.`));
        if (!calm && grid) {
          const g = grid;
          const k = key({ seat: m.seat, token: m.piece });
          const pts: PathPoint[] = [spotOf(v, g, m.seat, m.piece, m.from), ...m.path.map((cl, i) => (m.to === 84 && i === m.path.length - 1 ? homePoint(g, a) : cellCenter(g, cl.col, cl.row)))];
          // From the patch a piece first jumps to the centre of the cloth
          const lead = m.from === 0 ? 260 : 0;
          if (lead) pts.splice(1, 0, { ...homePoint(g, a), dur: lead, hop: g.cell * 1.5 });
          const ms = Math.min(120, Math.max(48, 1000 / m.path.length));
          motion.path(k, pts, ms, { now, delay: at - now, hop: g.cell * 0.3 });
          walking = k;
          if (lead) stage.job(at + lead, now, () => playPachisi('enter'));
          m.path.forEach((_, i) => (ms > 70 || i % 2 === 0) && stage.job(at + lead + (i + 1) * ms, now, () => playPachisi('step', i)));
          end = at + lead + m.path.length * ms;
          const land = pts[pts.length - 1]!;
          for (const q of m.captured) motion.path(`${q.seat}:${q.piece}`, [land, spotOf(v, g, q.seat, q.piece, 0)], BACK_MS, { now, delay: end - now, hop: g.cell * 1.6 });
        }
        if (m.captured.length) {
          stage.job(end, now, () => {
            playPachisi('caught');
            frame.tell(`${who(m.seat)} caught ${[...new Set(m.captured.map((q) => (who(q.seat) === 'You' ? 'you' : who(q.seat))))].join(' and ')}!`);
          });
          if (!calm) end += BACK_MS + 250;
        } else if (m.reachedHome) stage.job(end, now, () => playPachisi('home'));
        else if (isCastleProgress(a, m.to)) stage.job(end, now, () => playPachisi('castle'));
        stage.until = end;
        if (v.over) stage.job(end, now, () => playPachisi('end'));
      }
      const wait = stage.left(now);
      pulseFrom = now + wait;
      stage.job(stage.until, now, () => {
        if (view !== v) return; // a newer state has its own turn
        sync();
        pc.redraw();
        if (queued) {
          queued = false;
          throwShells();
        }
      });
      pc.animate(wait + (act && using ? PULSE_MS : 60));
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
