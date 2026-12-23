/**
 * Snakes & Ladders as a picture book. The canvas draws the board and the animals; the player cards, the die button and
 * the story line are DOM. Moves are queued and played one after another, so quick bots never make the board jump.
 */
import { TableCanvas, diceRollFrame, reducedMotion } from '../../board';
import { h } from '../../ui/dom';
import type { GameUI, UICtx } from '../types';
import { CORAL, CRITTERS, critterIcon, drawCritter, fitTrail, paintBoard, paintDie, snakeName, snakeSpine, snakesOf, squarePoint, type Trail } from './art';
import { squareToCell } from './board';
import { ordinal, type SLAction, type SLLastMove, type SLSettings, type SLView } from './engine';
import { playTrail } from './sounds';

const ROLL_MS = 480;
const STEP_MS = 135;
const GULP_MS = 220;
/** After an overshoot or three sixes there is nothing to see move, so leave time to read. */
const READ_MS = 700;
const LEAN = 1.2;
/** If the board falls further behind than this, it jumps to the present. */
const MAX_LAG_MS = 6000;
const DIE = 64;

interface Turn {
  m: SLLastMove;
  at: number;
  /** When the animal starts to walk, when it reaches the last square of the roll, and when all is done. */
  walk: number;
  land: number;
  end: number;
}

export function createUI(ctx: UICtx<SLAction, SLSettings>): GameUI<SLView> {
  let view: SLView | null = null;
  let canAct = false;
  let sig = '';
  /** Squares as shown on screen; the view is ahead of this while moves are playing. */
  let shown: number[] = [];
  let turns: Turn[] = [];
  let trail: SLLastMove | null = null;
  let until = 0;
  let queued = false;
  let timers: ReturnType<typeof setTimeout>[] = [];
  let faceKey = '';

  const cards = ctx.players.map((p, s) => {
    const name = h('span', { class: 'sn-name', text: p.name });
    const at = h('span', { class: 'sn-at' });
    const el = h('div', { class: 'sn-card', attrs: { style: `--c: ${CRITTERS[s % CRITTERS.length]!.color}` } }, critterIcon(s, 20), h('div', { class: 'sn-who' }, name, at));
    return { el, name, at };
  });
  const dieCv = h('canvas', { class: 'sn-die', attrs: { 'aria-hidden': 'true' } });
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  dieCv.width = dieCv.height = DIE * dpr;
  const dieG = dieCv.getContext('2d');
  dieG?.scale(dpr, dpr);
  const rollText = h('span', { text: 'Roll' });
  const rollBtn = h('button', { class: 'sn-roll', attrs: { type: 'button' } }, dieCv, rollText);
  const story = h('p', { class: 'sn-story', attrs: { 'aria-live': 'polite' } });
  const box = h('div', { class: 'sn-board' });
  const root = h('div', { class: `sn n${ctx.players.length}` }, h('div', { class: 'sn-cards' }, ...cards.map((c) => c.el)), box, h('div', { class: 'sn-foot' }, rollBtn, story));
  ctx.mount.append(root);

  const me = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null;
  const who = (s: number) => (me === s ? 'You' : (view?.names[s] ?? '?'));
  const free = () => performance.now() >= until - 10;

  /** Where the animal of a playing turn is now. `size` shrinks to 0 inside a snake; `lump` is where it is in there. */
  const place = (t: Trail, q: Turn, now: number): { x: number; y: number; size: number; lump?: { x: number; y: number } } => {
    const m = q.m;
    const a = squarePoint(t, m.from, m.seat);
    if (now < q.walk) return { ...a, size: 1 };
    const b = squarePoint(t, m.to, m.seat);
    if (now >= q.end) return { ...b, size: 1 };
    if (m.bustedSixes) {
      const k = Math.min(1, (now - q.walk) / Math.max(1, q.land - q.walk));
      const e = k * k * (3 - 2 * k);
      return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, size: 1 };
    }
    if (now < q.land) {
      const f = (now - q.walk) / STEP_MS;
      const i = Math.min(m.path.length - 1, Math.floor(f));
      const p = i === 0 ? a : squarePoint(t, m.path[i - 1]!, m.seat);
      const n = squarePoint(t, m.path[i]!, m.seat);
      const k = Math.min(1, f - i);
      return { x: p.x + (n.x - p.x) * k, y: p.y + (n.y - p.y) * k - Math.sin(k * Math.PI) * t.cell * 0.3, size: 1 };
    }
    const foot = m.path.length ? squarePoint(t, m.path[m.path.length - 1]!, m.seat) : a;
    if (m.via === 'ladder') {
      const k = Math.min(1, (now - q.land) / (q.end - q.land));
      return { x: foot.x + (b.x - foot.x) * k, y: foot.y + (b.y - foot.y) * k - Math.abs(Math.sin(k * Math.PI * 5)) * t.cell * 0.07, size: 1 };
    }
    if (m.via === 'snake' && view) {
      const inside = now - q.land;
      const left = q.end - now;
      if (inside < GULP_MS) return { ...foot, size: 1 - inside / GULP_MS };
      if (left < GULP_MS) return { ...b, size: 1 - left / GULP_MS };
      const list = snakesOf(view.jumps);
      const idx = Math.max(0, list.findIndex((j) => j.from === m.path[m.path.length - 1]));
      const spine = snakeSpine(t, list[idx] ?? { from: m.from, to: m.to }, idx);
      const f = ((inside - GULP_MS) / Math.max(1, q.end - q.land - GULP_MS * 2)) * (spine.length - 1);
      const i = Math.min(spine.length - 2, Math.floor(f));
      const p = spine[i]!;
      const n = spine[i + 1]!;
      return { ...b, size: 0, lump: { x: p.x + (n.x - p.x) * (f - i), y: p.y + (n.y - p.y) * (f - i) } };
    }
    return { ...foot, size: 1 };
  };

  const draw = (g: CanvasRenderingContext2D, w: number, hgt: number, now: number) => {
    const v = view;
    if (!v) return;
    const t = fitTrail(w, hgt);
    const c = t.cell;
    const q = turns.find((x) => now < x.end);

    // The last walk stays on the board as dots, from a ringed square
    if (trail && !q) {
      const from = squarePoint(t, trail.from, trail.seat);
      g.fillStyle = CORAL;
      g.strokeStyle = '#fffdf0';
      g.lineWidth = Math.max(1, c * 0.04);
      for (const p of [from, ...trail.path.slice(0, -1).map((s) => squarePoint(t, s))]) {
        g.beginPath();
        g.arc(p.x, p.y, c * 0.1, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
    }

    // Everyone standing still; several on one square shrink and spread out
    const groups = new Map<number, number[]>();
    shown.forEach((sq, s) => {
      if (q && now >= q.walk && q.m.seat === s) return;
      groups.set(sq, [...(groups.get(sq) ?? []), s]);
    });
    const turn = q ? q.m.seat : v.over ? -1 : v.turn;
    const put = (x: number, y: number, r: number, s: number) => {
      if (s === turn) {
        g.beginPath();
        g.arc(x, y, r * 1.55, 0, Math.PI * 2);
        g.fillStyle = 'rgba(246, 196, 83, .55)';
        g.fill();
        g.lineWidth = Math.max(1.5, c * 0.05);
        g.strokeStyle = '#8a4b0f';
        g.stroke();
      }
      drawCritter(g, x, y, r, s);
    };
    for (const [sq, seats] of groups) {
      const n = seats.length;
      seats.forEach((s, i) => {
        const p = squarePoint(t, sq, s);
        if (sq === 0 || n === 1) return put(p.x, p.y, c * 0.36, s);
        const cols = n > 4 ? 3 : 2;
        const rows = Math.ceil(n / cols);
        const inRow = Math.min(cols, n - Math.floor(i / cols) * cols);
        put(p.x + ((i % cols) - (inRow - 1) / 2) * c * (0.86 / cols), p.y + (Math.floor(i / cols) - (rows - 1) / 2) * c * 0.42, c * (n > 4 ? 0.17 : n > 2 ? 0.21 : 0.24), s);
      });
    }
    if (q && now >= q.walk) {
      const p = place(t, q, now);
      if (p.lump) {
        g.beginPath();
        g.arc(p.lump.x, p.lump.y, c * 0.26, 0, Math.PI * 2);
        g.fillStyle = CRITTERS[q.m.seat % CRITTERS.length]!.color;
        g.fill();
        g.lineWidth = Math.max(2, c * 0.07);
        g.strokeStyle = '#2a1c33';
        g.stroke();
      }
      if (p.size > 0.05) put(p.x, p.y, c * 0.36 * p.size, q.m.seat);
    }

    // The die, with the roll of the turn being played
    const last = q?.m.roll ?? v.lastMove?.roll ?? 1;
    const f = q && !reducedMotion() ? diceRollFrame(last, q.at, now, ROLL_MS) : { face: last, tilt: 0, offsetY: 0 };
    const key = `${f.face}|${f.tilt.toFixed(3)}|${f.offsetY.toFixed(3)}`;
    if (dieG && key !== faceKey) {
      faceKey = key;
      paintDie(dieG, DIE, f.face, f.tilt, f.offsetY);
    }
  };

  const pc = new TableCanvas(box, draw, (g, w, hgt) => {
    if (view) paintBoard(g, fitTrail(w, hgt), view.jumps);
  });

  /** Leans in on the top row while someone there is on the move. */
  const lean = (sq: number | null) => {
    if (sq === null || reducedMotion()) return void (pc.canvas.style.transform = '');
    const t = fitTrail(pc.w, pc.h);
    // Close up, 1 / LEAN of the width still shows. Keep the start square in it, and as much of the way to 100 as fits.
    const seen = 10 / LEAN;
    const f = Math.min(1, Math.max(0, (squareToCell(sq).col + 1 - seen) / (10 - seen)));
    pc.canvas.style.transformOrigin = `${t.x + t.size * f}px ${t.y}px`;
    pc.canvas.style.transform = `scale(${LEAN})`;
  };

  const tell = (m: SLLastMove): string => {
    const v = view!;
    const you = me === m.seat;
    const s = you ? '' : 's';
    const a = `${who(m.seat)} rolled ${m.roll}`;
    if (m.bustedSixes) return `Three sixes! ${who(m.seat)} go${you ? '' : 'es'} back to ${m.to || 'the start'}.`;
    if (m.overshot) return `${a}. ${you ? 'You need' : 'Needs'} exactly ${100 - m.from}.`;
    if (m.via === 'ladder') return `${who(m.seat)} climb${s} from ${m.path[m.path.length - 1]} to ${m.to}!`;
    if (m.via === 'snake') return `${snakeName(v.jumps, m.path[m.path.length - 1]!)} swallows ${you ? 'you' : who(m.seat)}. Down to ${m.to}.`;
    if (m.to === 100) return `${who(m.seat)} reach${you ? '' : 'es'} the lantern!`;
    return `${a}, now on ${m.to}.`;
  };

  /** Cards, button and story, for what is on screen now. */
  const sync = () => {
    const v = view;
    if (!v) return;
    const busy = !free();
    const playing = busy ? turns.find((q) => performance.now() < q.end) : undefined;
    const turn = playing ? playing.m.seat : v.over ? -1 : v.turn;
    cards.forEach((c, s) => {
      const rank = v.finished.indexOf(s);
      const there = shown[s]!;
      const at = there === 100 && rank >= 0 ? ordinal(rank + 1) : there ? `${there}` : '';
      c.at.textContent = me === s ? (at ? `You: ${at}` : 'You') : there === 100 ? at : at ? `on ${at}` : 'at start';
      c.el.classList.toggle('active', turn === s);
      c.el.classList.toggle('done', there === 100);
    });
    root.style.setProperty('--climb', String(Math.max(0, ...shown) / 100));
    const can = canAct && !busy;
    rollBtn.disabled = !can;
    rollText.textContent = can ? (v.sixStreak > 0 ? 'Roll again' : 'Roll') : 'Wait';
    rollBtn.classList.toggle('over', v.over);
    if (busy) return;
    const m = v.lastMove;
    if (!m) story.textContent = canAct ? 'Tap the die to set off.' : `${v.names[v.turn]} goes first.`;
    else story.textContent = `${tell(m)}${m.extraTurn && !v.over ? (me === m.seat ? ' A six: roll again.' : ' A six: one more roll.') : ''}`;
  };

  const clear = () => {
    timers.forEach(clearTimeout);
    timers = [];
    turns = [];
    lean(null);
  };
  const later = (at: number, fn: () => void) => {
    const ms = at - performance.now();
    if (ms < 8) fn();
    else timers.push(setTimeout(fn, ms));
  };

  const roll = () => {
    if (!canAct || !view || view.over) return;
    if (free()) ctx.act({ t: 'roll' });
    else queued = true; // tapped while the last move was still playing
  };
  const onKey = (e: KeyboardEvent) => {
    if ((e.key !== ' ' && e.key !== 'Enter') || !canAct || document.querySelector('.modal')) return;
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(el.tagName)) return;
    e.preventDefault();
    if (!e.repeat) roll();
  };
  rollBtn.addEventListener('click', roll);
  window.addEventListener('keydown', onKey);

  const start = (m: SLLastMove, now: number) => {
    const calm = reducedMotion();
    const at = Math.max(now, until);
    const walk = at + (calm ? 0 : ROLL_MS);
    const dist = Math.abs(m.to - (m.path[m.path.length - 1] ?? m.from));
    const land = walk + (calm ? 0 : m.bustedSixes ? 450 : m.path.length * STEP_MS);
    let end = land;
    if (!calm && m.via === 'ladder') end += 420 + dist * 9;
    if (!calm && m.via === 'snake') end += GULP_MS * 2 + 380 + dist * 9;
    if (m.overshot || m.bustedSixes) end += READ_MS;
    const q: Turn = { m, at, walk, land, end };
    turns = [...turns.filter((x) => now < x.end), q];
    until = end;
    later(at, () => {
      trail = null;
      playTrail('die');
      story.textContent = `${who(m.seat)} ${me === m.seat ? 'roll' : 'rolls'}…`;
      if (m.from >= 90 && m.path.length) lean(m.from);
      sync();
    });
    if (!calm) m.path.forEach((_, i) => later(walk + (i + 0.85) * STEP_MS, () => playTrail('step', i)));
    later(m.overshot || m.bustedSixes ? walk : land, () => {
      if (m.via || m.overshot || m.bustedSixes) story.textContent = tell(m);
      if (m.via === 'ladder') playTrail('ladder');
      else if (m.via === 'snake') playTrail('gulp');
      else if (m.overshot || m.bustedSixes) playTrail('stuck');
      else if (m.to === 100) playTrail('home');
      else if (m.extraTurn) playTrail('six');
    });
    if (m.via === 'snake') later(land + (calm ? 0 : GULP_MS), () => playTrail('snake'));
    later(end, () => {
      shown = shown.map((p, s) => (s === m.seat ? m.to : p));
      trail = m;
      lean(null);
      sync();
      pc.redraw();
      if (queued && free()) {
        queued = false;
        roll();
      }
    });
    pc.animate(until - now + 60);
  };

  return {
    update(v, _viewer, act) {
      const prev = view;
      const now = performance.now();
      view = v;
      canAct = act && !v.over;
      const key = v.jumps.map((j) => `${j.from}-${j.to}`).join();
      if (key !== sig) {
        sig = key;
        pc.invalidateStatic();
      }
      if (prev && v.moves === prev.moves + 1 && v.lastMove && until - now < MAX_LAG_MS) start(v.lastMove, now);
      else if (!prev || v.moves !== prev.moves) {
        clear();
        until = 0;
        queued = false;
        shown = v.positions.slice();
        trail = v.lastMove;
      }
      sync();
      pc.redraw();
    },
    settleMs: () => Math.max(0, until - performance.now()),
    destroy() {
      clear();
      rollBtn.removeEventListener('click', roll);
      window.removeEventListener('keydown', onKey);
      pc.destroy();
      root.remove();
    },
  };
}
