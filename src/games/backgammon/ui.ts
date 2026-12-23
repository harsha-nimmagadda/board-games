/**
 * Backgammon on an inlaid table. The canvas draws the board, dice, cube and checkers; the cards, buttons and story line
 * are DOM. Rolls, moves and game ends are queued and played one after another. A checker can be tapped or dragged, and
 * may use several dice in one go; those steps are then sent one by one.
 */
import { TableCanvas, diceRollFrame, drawDie, reducedMotion, roundRect } from '../../board';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { COPPER, CORAL, DARK, SIDES, checkerIcon, column, drawChecker, drawCube, drawEdge, layTable, paintTable, seen, slot, triangle, type Table } from './art';
import { applyStepMut, canDouble, howWon, isPlayComplete, legalFirstSteps, pipCount, standardSetup } from './engine';
import { playTable } from './sounds';
import { BAR, OFF, type BGAction, type BGGameResult, type BGSettings, type BGStep, type BGView } from './types';

const ROLL_MS = 720;
const MOVE_MS = 300;
const HIT_MS = 180;
/** A roll that allows no move stays this long, to be read. */
const STUCK_MS = 1300;
const NEWS_MS = 3000;
/** If the board falls further behind than this, it jumps to the present. */
const MAX_LAG_MS = 8000;

interface Spot {
  board: number[];
  bar: [number, number];
  off: [number, number];
}
interface Dice {
  seat: Seat;
  dice: [number, number];
  left: number[];
  opening: boolean;
}
type Scene =
  | { kind: 'roll'; dice: Dice; stuck: boolean }
  | { kind: 'move'; seat: Seat; from: number; to: number; hit: boolean; left: number[]; start: { x: number; y: number } | null; after: Spot }
  | { kind: 'cube'; text: string }
  | { kind: 'news'; r: BGGameResult; scores: [number, number]; crawford: boolean }
  | { kind: 'setup' };
type Item = Scene & { at: number; end: number };
interface Target {
  steps: BGStep[];
  hit: boolean;
  unsure: boolean;
}

const spotOf = (v: BGView): Spot => ({ board: v.board.slice(), bar: [...v.bar], off: [...v.off] });

export function createUI(ctx: UICtx<BGAction, BGSettings>): GameUI<BGView> {
  let view: BGView | null = null;
  let canAct = false;
  let cur: Spot = standardSetup();
  let dice: Dice | null = null;
  let items: Item[] = [];
  let timers: ReturnType<typeof setTimeout>[] = [];
  let until = 0;
  let flipped = false;
  let sent = 0;

  let picked: number | null = null;
  let targets = new Map<number, Target>();
  let aim: number | null = null;
  let press: { id: number; x: number; y: number; x0: number; y0: number; moved: boolean; fresh: boolean } | null = null;
  /** Steps still to send of a move that uses several dice. */
  let chain: BGStep[] = [];
  let dropAt: { x: number; y: number } | null = null;

  const me = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null;
  const near = (): Seat => (flipped ? 1 - (me ?? 0) : (me ?? 0));
  const who = (s: Seat) => (me === s ? 'You' : (view?.names[s] ?? '?'));
  const s3 = (s: Seat) => (me === s ? '' : 's');
  const free = () => performance.now() >= until - 10;
  const ready = () => canAct && free() && !chain.length && performance.now() > sent;

  const cards = ctx.players.map((p, s) => {
    const pips = h('span', { class: 'it-pips' });
    const score = h('b', { class: 'it-points' });
    const el = h('div', { class: 'it-card' }, checkerIcon(s, 13), h('div', { class: 'it-who' }, h('span', { class: 'it-name', text: p.name }), pips), score);
    return { el, pips, score };
  });
  const story = h('p', { class: 'it-story', attrs: { 'aria-live': 'polite' } });
  const side = h('button', { class: 'it-btn', attrs: { type: 'button' } });
  const main = h('button', { class: 'it-btn main', attrs: { type: 'button' } });
  const turnBtn = h('button', { class: 'it-btn it-turn', attrs: { type: 'button', 'aria-label': 'Turn the board', title: 'Turn the board' } });
  turnBtn.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 20V5M3 9l4-4 4 4M17 4v15M13 15l4 4 4-4"/></svg>';
  turnBtn.hidden = me !== null;
  const box = h('div', { class: 'it-board' });
  const news = h('div', { class: 'it-news', attrs: { role: 'status' } });
  news.hidden = true;
  const root = h('div', { class: 'it' }, h('div', { class: 'it-cards' }, ...cards.map((c) => c.el)), box, h('div', { class: 'it-foot' }, story, h('div', { class: 'it-acts' }, turnBtn, side, main)));
  ctx.mount.append(root);

  // ---- drawing

  let sprites: (HTMLCanvasElement | undefined)[] = [];
  let spriteR = 0;
  const checker = (g: CanvasRenderingContext2D, x: number, y: number, r: number, seat: Seat) => {
    if (Math.abs(r - spriteR) > 0.01) return drawChecker(g, x, y, r, seat);
    const half = Math.ceil(r * 1.15 + 1);
    let c = sprites[seat];
    if (!c) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c = document.createElement('canvas');
      c.width = c.height = half * 2 * dpr;
      const q = c.getContext('2d')!;
      q.scale(dpr, dpr);
      drawChecker(q, half, half, r, seat);
      sprites[seat] = c;
    }
    g.drawImage(c, x - half, y - half, half * 2, half * 2);
  };
  const ring = (g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, width: number, dash?: number[]) => {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    if (dash) g.setLineDash(dash);
    g.lineWidth = width;
    g.strokeStyle = color;
    g.stroke();
    if (dash) g.setLineDash([]);
  };
  const count = (g: CanvasRenderingContext2D, x: number, y: number, r: number, n: number, seat: Seat) => {
    g.beginPath();
    g.arc(x, y, r * 0.66, 0, Math.PI * 2);
    g.fillStyle = SIDES[seat]!.fill;
    g.fill();
    g.fillStyle = seat === 0 ? DARK : '#ffd9a0';
    g.font = `700 ${Math.max(12, Math.round(r * 1.15))}px Karla, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(n), x, y + 1);
  };
  const at = (spot: Spot, place: number, seat: Seat): number => (place === BAR ? spot.bar[seat]! : place === OFF ? spot.off[seat]! : Math.max(0, spot.board[place - 1]! * (seat === 0 ? 1 : -1)));

  const drawDice = (g: CanvasRenderingContext2D, t: Table, q: Dice, now: number, roll: Item | null) => {
    const faces = q.dice[0] === q.dice[1] && !q.opening ? [q.dice[0], q.dice[0], q.dice[0], q.dice[0]] : [...q.dice];
    const gap = t.die * (faces.length > 2 ? 1.18 : 1.45);
    const left = q.left.slice();
    faces.forEach((f, i) => {
      // In the opening each side throws one die on its own half
      const owner = q.opening ? i : q.seat;
      const cx = t.inner.x + t.unit * (owner === near() ? 10 : 3);
      const x = q.opening ? cx : cx + (i - (faces.length - 1) / 2) * gap;
      const y = t.inner.y + t.inner.h / 2;
      const k = left.indexOf(f);
      if (k >= 0) left.splice(k, 1);
      let fr = { face: f, tilt: i % 2 ? 0.1 : -0.08, offsetY: 0, scale: 1 };
      let dx = 0;
      if (roll && !reducedMotion()) {
        const start = roll.at + i * 40;
        fr = { ...diceRollFrame(f, start, now, ROLL_MS - 180) };
        const p = Math.min(1, Math.max(0, (now - start) / (ROLL_MS - 260)));
        dx = (1 - p) ** 2 * t.unit * 4 * (owner === near() ? 1 : -1);
        if (p >= 1) fr.tilt += i % 2 ? 0.1 : -0.08;
      }
      drawDie(g, fr.face, x + dx, y + fr.offsetY * t.die, t.die, {
        color: owner === 0 ? '#f7efdd' : '#33201a',
        pipColor: owner === 0 ? '#4a2318' : '#ffc77d',
        borderColor: owner === 0 ? '#6a4630' : COPPER,
        gloss: owner === 0 ? undefined : 'rgba(255, 220, 170, .1)',
        tilt: fr.tilt,
        scale: fr.scale,
      });
      if (k < 0 && !roll) {
        g.save();
        g.translate(x, y);
        g.rotate(fr.tilt);
        roundRect(g, -t.die / 2 - 1, -t.die / 2 - 1, t.die + 2, t.die + 2, t.die * 0.2);
        g.fillStyle = 'rgba(74, 38, 26, .68)'; // already played
        g.fill();
        g.restore();
      }
    });
  };

  const draw = (g: CanvasRenderingContext2D, w: number, hgt: number, now: number) => {
    const v = view;
    if (!v) return;
    const t = layTable(w, hgt);
    if (spriteR !== t.r) {
      spriteR = t.r;
      sprites = [];
    }
    const n = near();
    const it = items.find((x) => now < x.end);
    const mv = it?.kind === 'move' && now >= it.at ? it : undefined;
    const quiet = !it;
    const playable = quiet && ready() && v.phase === 'move';

    // Where the chosen checker may go
    if (picked !== null) {
      for (const [to, q] of targets) {
        const hot = to === aim;
        if (to === OFF) {
          const r = t.trays[v.turn === n ? 0 : 1];
          roundRect(g, r.x + 1.5, r.y + 1.5, r.w - 3, r.h - 3, 5);
          g.fillStyle = hot ? 'rgba(255, 210, 130, .55)' : 'rgba(224, 160, 82, .3)';
          g.fill();
          g.lineWidth = 2.5;
          g.strokeStyle = '#ffd98f';
          g.stroke();
          continue;
        }
        triangle(g, t, to, n);
        g.fillStyle = q.hit ? (hot ? 'rgba(255, 120, 90, .85)' : 'rgba(255, 120, 90, .5)') : hot ? 'rgba(255, 217, 143, .9)' : 'rgba(255, 217, 143, .5)';
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = q.hit ? CORAL : '#ffe3ad';
        g.stroke();
      }
    }

    // Checkers
    const dragging = press?.moved && picked !== null;
    for (const seat of [0, 1] as Seat[]) {
      for (let place = BAR; place <= 24; place++) {
        let c = at(cur, place, seat);
        const lifted = (mv && mv.seat === seat && mv.from === place) || (dragging && picked === place && v.turn === seat);
        if (lifted) c--;
        if (mv && mv.hit && mv.seat !== seat && mv.to === place && now > mv.end - HIT_MS) c--;
        for (let i = 0; i < Math.min(5, c); i++) {
          const p = slot(t, place, seat, i, n);
          checker(g, p.x, p.y, t.r, seat);
        }
        if (c > 5) {
          const p = slot(t, place, seat, 4, n);
          count(g, p.x, p.y, t.r, c, seat);
        }
      }
      // Borne off
      const c = at(cur, OFF, seat) - (mv && mv.seat === seat && mv.from === OFF ? 1 : 0);
      const tray = t.trays[seat === n ? 0 : 1];
      for (let i = 0; i < c; i++) {
        const p = slot(t, OFF, seat, i, n);
        drawEdge(g, p.x, p.y, t.wide ? tray.w - 14 : tray.h - 10, seat, t.wide);
      }
      g.font = '700 13px Karla, sans-serif';
      g.textBaseline = 'middle';
      g.textAlign = t.wide ? 'center' : 'right';
      g.fillStyle = '#efe6d2';
      const label = c ? `${c}/15` : t.wide ? 'Off' : 'Checkers off';
      if (t.wide) g.fillText(label, tray.x + tray.w / 2, seat === n ? tray.y + 13 : tray.y + tray.h - 12);
      else g.fillText(label, tray.x + tray.w - 9, tray.y + tray.h / 2 + 1);
    }

    // The last turn: a hollow mark where a checker left, a ring where one landed
    const last = v.lastPlay;
    if (quiet && last && picked === null && !v.turnMoves.length && !v.over) {
      for (const m of last.moves) {
        if (m.from !== BAR && !last.moves.some((x) => x.to === m.from)) {
          const k = at(cur, m.from, last.seat);
          if (k < 5 && !at(cur, m.from, 1 - last.seat)) {
            const p = slot(t, m.from, last.seat, k, n);
            ring(g, p.x, p.y, t.r * 0.78, '#ffe3ad', 1.8, [4, 4]);
          }
        }
        const k = m.to === OFF ? 0 : at(cur, m.to, last.seat);
        if (k) {
          const p = slot(t, m.to, last.seat, k - 1, n);
          ring(g, p.x, p.y, t.r * 0.98, '#fff3d6', 2.4);
        }
      }
    }

    // Checkers that can move now, and the chosen one
    if (playable && picked === null) {
      for (const from of sources()) {
        const p = slot(t, from, v.turn, at(cur, from, v.turn) - 1, n);
        ring(g, p.x, p.y, t.r * 1.02, '#ffd98f', 3);
      }
    }
    if (picked !== null && !dragging) {
      const p = slot(t, picked, v.turn, at(cur, picked, v.turn) - 1, n);
      checker(g, p.x, p.y - 2, t.r * 1.08, v.turn);
      ring(g, p.x, p.y - 2, t.r * 1.12, '#fff3d6', 3);
    }

    // Dice: the ones on the table, or two empty places to tap
    const rolling = it?.kind === 'roll' && now >= it.at ? it : null;
    const onTable = rolling ? rolling.dice : dice;
    if (onTable) drawDice(g, t, onTable, now, rolling);
    if (quiet && v.phase === 'roll' && !v.over) {
      const cx = t.inner.x + t.unit * (v.turn === n ? 10 : 3);
      for (const i of [-1, 1]) {
        const x = cx + i * t.die * 0.72;
        const y = t.inner.y + t.inner.h / 2;
        roundRect(g, x - t.die / 2, y - t.die / 2, t.die, t.die, t.die * 0.2);
        g.fillStyle = 'rgba(29, 19, 17, .55)';
        g.fill();
        g.setLineDash([5, 4]);
        g.lineWidth = 2;
        g.strokeStyle = canAct ? '#ffd98f' : 'rgba(239, 230, 210, .5)';
        g.stroke();
        g.setLineDash([]);
      }
    }

    if (v.settings.cube && v.targetScore > 1 && !v.isCrawford) {
      const offer = v.phase === 'cubeOffer';
      const cx = t.bar.x + t.bar.w / 2;
      const cy = t.inner.y + t.inner.h / 2;
      const size = Math.min(t.unit * 0.9, 40);
      if (offer) drawCube(g, t.inner.x + t.unit * (v.turn === n ? 10 : 3), cy, size * 1.5, v.cubeValue * 2, true);
      else drawCube(g, cx, v.cubeOwner === null ? cy : v.cubeOwner === n ? t.inner.y + t.inner.h - size * 0.6 : t.inner.y + size * 0.6, size, v.cubeValue, quiet && canAct && canDouble(v, v.turn));
    }

    // The checker on its way, over everything
    if (mv) {
      const len = mv.end - mv.at - (mv.hit ? HIT_MS : 0);
      const f = Math.min(1, Math.max(0, (now - mv.at) / Math.max(1, len)));
      const e = f * f * (3 - 2 * f);
      const a = mv.start ?? slot(t, mv.from, mv.seat, Math.max(0, at(cur, mv.from, mv.seat) - 1), n);
      const b = slot(t, mv.to, mv.seat, at(cur, mv.to, mv.seat), n);
      const lift = Math.sin(f * Math.PI);
      if (mv.hit && now > mv.end - HIT_MS) {
        const k = 1 - (mv.end - now) / HIT_MS;
        const p = slot(t, mv.to, 1 - mv.seat, 0, n);
        const q = slot(t, BAR, 1 - mv.seat, cur.bar[1 - mv.seat]!, n);
        checker(g, p.x + (q.x - p.x) * k, p.y + (q.y - p.y) * k, t.r, 1 - mv.seat);
      }
      checker(g, a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e - lift * t.r * 0.5, t.r * (lift > 0.02 ? 1 + lift * 0.12 : 1), mv.seat);
    }
    if (dragging && press) {
      const y = press.y - t.r * 0.9; // a little above the finger
      checker(g, press.x, y, t.r * 1.15, v.turn);
      ring(g, press.x, y, t.r * 1.2, aim !== null ? '#fff3d6' : 'rgba(255, 243, 214, .5)', 3);
    }
  };

  const pc = new TableCanvas(box, draw, (g, w, hgt) => paintTable(g, w, hgt, near()));
  box.append(news);

  // ---- choosing a move

  let srcKey = '';
  let srcList: number[] = [];
  const sources = (): number[] => {
    const v = view;
    if (!v || v.phase !== 'move') return [];
    const key = `${v.gameNumber}/${v.moveSeq}/${v.rollSeq}`;
    if (key !== srcKey) {
      srcKey = key;
      srcList = [...new Set(legalFirstSteps(v.board, v.bar, v.off, v.turn, v.diceLeft).map((s) => s.from))];
    }
    return srcList;
  };

  /** Everywhere the checker on `from` can get to with the dice left, and the steps for it. */
  const findTargets = (from: number): Map<number, Target> => {
    const v = view!;
    const out = new Map<number, Target>();
    const walk = (spot: Spot, left: number[], place: number, steps: BGStep[]) => {
      for (const s of legalFirstSteps(spot.board, spot.bar, spot.off, v.turn, left)) {
        if (s.from !== place) continue;
        const next = [...steps, s];
        const hit = next.some((x) => x.hit);
        const old = out.get(s.to);
        if (!old || next.length < old.steps.length) out.set(s.to, { steps: next, hit, unsure: false });
        else if (old.steps.length === next.length && next.length > 1 && next.some((x, i) => x.hit !== old.steps[i]!.hit)) old.unsure = true;
        if (s.to === OFF) continue;
        const b: Spot = { board: spot.board.slice(), bar: [...spot.bar], off: [...spot.off] };
        applyStepMut(b.board, b.bar, b.off, v.turn, s);
        const rest = left.slice();
        rest.splice(rest.indexOf(s.die), 1);
        if (rest.length) walk(b, rest, s.to, next);
      }
    };
    walk(spotOf(v), v.diceLeft.slice(), from, []);
    // Two ways there, one of which hits: the player has to go step by step
    for (const [to, q] of out) if (q.unsure) out.delete(to);
    return out;
  };

  /** The place among `ok` nearest to a touch, no further than about a column away. */
  const nearest = (x: number, y: number, ok: Iterable<number>): number | null => {
    const t = layTable(pc.w, pc.h);
    const n = near();
    const turn = view!.turn;
    const mid = t.inner.y + t.inner.h / 2;
    let best: number | null = null;
    let least = 1.15;
    for (const place of ok) {
      let d: number;
      if (place === OFF) {
        const r = t.trays[turn === n ? 0 : 1];
        d = Math.max(r.x - x, x - r.x - r.w, r.y - y, y - r.y - r.h, 0) / 16;
      } else if (place === BAR) d = Math.abs(x - t.bar.x - t.bar.w / 2) / t.unit;
      else {
        const c = column(t, place, n);
        if (c.top ? y > mid + t.unit : y < mid - t.unit) continue;
        d = Math.abs(x - c.x) / t.unit + ((c.top ? y > mid : y < mid) ? 0.5 : 0);
      }
      if (d < least) {
        least = d;
        best = place;
      }
    }
    return best;
  };

  const drop = () => {
    picked = aim = null;
    targets = new Map();
  };
  const act = (a: BGAction) => {
    sent = performance.now() + 1500; // until the answer comes
    ctx.act(a);
  };
  const go = (to: number) => {
    const q = targets.get(to);
    drop();
    if (!q) return;
    chain = q.steps.slice(1);
    act({ t: 'move', from: q.steps[0]!.from, to: q.steps[0]!.to });
  };
  const roll = () => {
    if (ready() && view?.phase === 'roll') act({ t: 'roll' });
  };
  const undo = () => {
    if (!ready() || view?.phase !== 'move' || !view.canUndo) return;
    drop();
    act({ t: 'undoMove' });
  };

  // ---- cards, buttons, story

  const place = (p: number): string => (p === BAR ? 'bar' : p === OFF ? 'off' : String(seen(p, near())));
  const tellMoves = (moves: readonly BGStep[]): string => {
    const seenMoves = new Map<string, number>();
    for (const m of moves) {
      const k = `${place(m.from)} to ${place(m.to)}`.replace('to off', 'off');
      seenMoves.set(k, (seenMoves.get(k) ?? 0) + 1);
    }
    return [...seenMoves].map(([k, c]) => (c > 1 ? `${k} (${c} times)` : k)).join(', ');
  };
  const tellLast = (v: BGView): string => {
    const q = v.lastPlay;
    if (!q) return '';
    const head = `${who(q.seat)} rolled ${q.dice[0]}-${q.dice[1]}`;
    if (!q.moves.length) return `${head}: no move.`;
    return `${head}: ${tellMoves(q.moves)}${q.moves.some((m) => m.hit) ? ', a hit!' : '.'}`;
  };

  let mainAct: (() => void) | null = null;
  let sideAct: (() => void) | null = null;
  const button = (el: HTMLButtonElement, text: string | null, on = true) => {
    el.textContent = text ?? '';
    el.style.visibility = text === null ? 'hidden' : '';
    el.disabled = !on || text === null;
  };

  const sync = () => {
    const v = view;
    if (!v) return;
    const now = performance.now();
    const it = items.find((x) => now < x.end - 10);
    const turn = it && 'seat' in it ? it.seat : it?.kind === 'roll' ? it.dice.seat : v.over ? -1 : v.turn;
    cards.forEach((c, s) => {
      const p = pipCount(cur.board, cur.bar, s);
      c.pips.textContent = `${p} pip${p === 1 ? '' : 's'} to go`;
      c.score.textContent = v.targetScore > 1 ? `${v.scores[s]}` : '';
      if (v.targetScore > 1) c.score.setAttribute('aria-label', `${v.scores[s]} of ${v.targetScore} points`);
      c.el.classList.toggle('active', turn === s);
    });
    const can = ready() && !v.over;
    mainAct = sideAct = null;
    button(side, null);
    if (!can) button(main, v.over ? 'Game over' : canAct ? '…' : 'Wait', false);
    else if (v.phase === 'roll') {
      button(main, 'Roll');
      mainAct = roll;
      if (canDouble(v, v.turn)) {
        button(side, `Double to ${v.cubeValue * 2}`);
        sideAct = () => act({ t: 'double' });
      }
    } else if (v.phase === 'cubeOffer') {
      button(main, `Play for ${v.cubeValue * 2}`);
      mainAct = () => act({ t: 'take' });
      button(side, `Give up ${v.cubeValue}`);
      sideAct = () => act({ t: 'drop' });
    } else {
      const done = isPlayComplete(v);
      button(main, done ? 'End turn' : 'Your move', done);
      if (done) mainAct = () => act({ t: 'endTurn' });
      if (v.canUndo) {
        button(side, 'Undo');
        sideAct = undo;
      }
    }
    pc.canvas.style.cursor = can ? 'pointer' : 'default';

    if (it?.kind === 'cube') return void (story.textContent = it.text);
    if (it?.kind === 'news' || it?.kind === 'setup') return void (story.textContent = '');
    if (it?.kind === 'move') return void (story.textContent = `${who(it.seat)}: ${tellMoves([{ from: it.from, to: it.to, die: 0, hit: it.hit }])}${it.hit ? ', a hit!' : '.'}`);
    if (it?.kind === 'roll') return void (story.textContent = it.dice.opening ? 'One die each: the higher one starts.' : `${who(it.dice.seat)} roll${s3(it.dice.seat)}…`);
    const you = canAct && (me !== null ? 'You' : v.names[v.turn]);
    const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
    let say = '';
    if (v.over) say = tellLast(v);
    else if (v.phase === 'cubeOffer') say = canAct ? `${v.names[v.cubeOfferedBy ?? 0]} doubles. Play for ${pts(v.cubeValue * 2)}, or give up ${v.cubeValue}?` : `${who(v.cubeOfferedBy ?? 0)} offered a double.`;
    else if (v.phase === 'roll') say = `${tellLast(v)} ${canAct ? (me !== null ? 'Your roll.' : `${v.names[v.turn]} to roll.`) : ''}`;
    else if (v.turnMoves.length === 0 && v.lastRoll?.opening && !canAct) say = `${who(v.turn)} ${me === v.turn ? 'have' : 'has'} the higher die and start${s3(v.turn)}.`;
    else if (!canAct) say = `${who(v.turn)} rolled ${v.diceRolled[0]}-${v.diceRolled[1]}${v.turnMoves.length ? `: ${tellMoves(v.turnMoves)}` : ''}.`;
    else if (isPlayComplete(v)) say = v.turnMoves.length ? 'No dice left to play.' : `No move with ${v.diceRolled[0]}-${v.diceRolled[1]}.`;
    else if (picked !== null) say = [...targets.values()].some((q) => q.hit) ? 'Choose a lit point. Red ones hit.' : targets.has(OFF) ? 'Choose a lit point, or the tray.' : 'Choose a lit point.';
    else if (v.bar[v.turn]) say = `${you}: first bring your checker in from the bar.`;
    else if (v.lastRoll?.opening && !v.turnMoves.length) say = `${you} start${me !== null ? '' : 's'} with ${v.diceRolled[0]}-${v.diceRolled[1]}. Pick a ringed checker.`;
    else say = `${me !== null ? 'You have' : `${v.names[v.turn]} has`} ${v.diceLeft.length} ${v.diceLeft.length === 1 ? 'move' : 'moves'} left. Pick a ringed checker.`;
    story.textContent = say.trim();
  };

  const showNews = (q: Item & { kind: 'news' }) => {
    const v = view!;
    const c = q.r.cubeValue;
    const how = [q.r.mult > 1 ? `${q.r.mult === 3 ? 'backgammon' : 'gammon'} ×${q.r.mult}` : '', c > 1 ? `cube ×${c}` : ''].filter(Boolean).join(', ');
    news.replaceChildren(
      h('h3', { text: `${who(q.r.winner)} won game ${q.r.gameNumber}` }),
      h('p', { text: `${howWon(q.r)}.` }),
      h('p', { class: 'it-plus', text: `+${q.r.points} point${q.r.points === 1 ? '' : 's'}${how ? ` (${how})` : ''}` }),
      h('p', { text: `The match stands ${q.scores[q.r.winner]} to ${q.scores[1 - q.r.winner]}. First to ${v.targetScore}.` }),
      ...(q.crawford ? [h('p', { class: 'it-note', text: 'Someone needs just one point, so there is no doubling in the next game.' })] : []),
    );
    news.hidden = false;
  };

  // ---- playing the queue

  const later = (when: number, fn: () => void) => {
    const ms = when - performance.now();
    if (ms < 8) fn();
    else timers.push(setTimeout(fn, ms));
  };
  const clear = () => {
    timers.forEach(clearTimeout);
    timers = [];
    items = [];
    chain = [];
    until = 0;
    news.hidden = true;
  };

  const push = (q: Scene, now: number) => {
    const calm = reducedMotion();
    const start = Math.max(now, until);
    let ms = 0;
    if (q.kind === 'roll') ms = (calm ? 120 : ROLL_MS) + (q.stuck ? STUCK_MS : q.dice.opening ? 700 : 0);
    else if (q.kind === 'move') ms = calm ? 0 : (q.start ? 110 : MOVE_MS) + (q.hit ? HIT_MS : 0);
    else if (q.kind === 'cube') ms = 900;
    else if (q.kind === 'news') ms = NEWS_MS;
    const it: Item = { ...q, at: start, end: start + ms };
    items = [...items.filter((x) => now < x.end), it];
    until = it.end;
    later(it.at, () => {
      if (it.kind === 'roll') {
        dice = it.dice;
        playTable('dice');
      } else if (it.kind === 'cube') playTable('cube');
      else if (it.kind === 'news') {
        showNews(it);
        playTable('game');
      } else if (it.kind === 'setup') {
        cur = standardSetup();
        dice = null;
      }
      sync();
      pc.redraw();
    });
    if (it.kind === 'roll' && it.stuck) later(it.at + (calm ? 0 : ROLL_MS), () => {
      story.textContent = `${who(it.dice.seat)} rolled ${it.dice.dice[0]}-${it.dice.dice[1]}: no move.`;
      playTable('stuck');
    });
    later(it.end, () => {
      if (it.kind === 'move') {
        cur = it.after;
        // The next roll may already lie there: timers due together can run in either order
        if (dice?.seat === it.seat) dice = { ...dice, left: it.left, opening: false };
        const over = view?.over && until === it.end;
        playTable(over ? 'match' : it.hit ? 'hit' : it.to === OFF ? 'off' : 'knock', it.to === OFF ? cur.off[it.seat] : it.to);
      } else if (it.kind === 'news') news.hidden = true;
      else if (it.kind === 'roll' && dice === it.dice) dice = { ...it.dice, opening: false, left: it.stuck ? [] : it.dice.left };
      pc.redraw();
      if (free()) settled();
      sync();
    });
    pc.animate(until - now + 80);
  };

  /** Everything has been shown: send the next step of a longer move. */
  const settled = () => {
    const next = chain.shift();
    if (!next) return;
    if (canAct && view?.phase === 'move') timers.push(setTimeout(() => act({ t: 'move', from: next.from, to: next.to }), 0));
    else chain = [];
  };

  // ---- input

  const onDown = (e: PointerEvent) => {
    const v = view;
    if (!v || v.over || !ready() || press || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const p = pc.point(e);
    const t = layTable(pc.w, pc.h);
    if (v.phase === 'roll') {
      const cx = t.inner.x + t.unit * (v.turn === near() ? 10 : 3);
      if (Math.abs(p.x - cx) < t.unit * 2.4 && Math.abs(p.y - t.inner.y - t.inner.h / 2) < Math.max(30, t.die)) roll();
      return;
    }
    if (v.phase !== 'move') return;
    const to = picked === null ? null : nearest(p.x, p.y, targets.keys());
    const from = nearest(p.x, p.y, sources());
    // A point can be both: straight on a source that is no target picks that one instead
    const exact = (q: number | null) => q !== null && q !== BAR && q !== OFF && Math.abs(column(t, q, near()).x - p.x) <= t.unit * 0.5;
    let fresh = false;
    if (to !== null && !(from !== null && from !== to && exact(from) && !exact(to) && to !== OFF)) aim = to;
    else if (from === null) drop();
    else if (from !== picked) {
      picked = from;
      aim = null;
      targets = findTargets(from);
      fresh = true;
      playTable('lift');
    }
    if (picked !== null) {
      press = { id: e.pointerId, x: p.x, y: p.y, x0: p.x, y0: p.y, moved: false, fresh };
      try {
        pc.canvas.setPointerCapture(e.pointerId);
      } catch {
        // the pointer is already gone
      }
    }
    sync();
    pc.redraw();
  };
  const onMove = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    const p = pc.point(e);
    press.x = p.x;
    press.y = p.y;
    if (Math.hypot(p.x - press.x0, p.y - press.y0) > 9) press.moved = true;
    if (press.moved) aim = nearest(p.x, p.y, targets.keys());
    pc.redraw();
  };
  const onUp = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    const q = press;
    press = null;
    if (e.type === 'pointercancel') aim = null;
    else if (aim !== null && canAct) {
      if (q.moved) dropAt = { x: q.x, y: q.y - layTable(pc.w, pc.h).r * 0.9 };
      go(aim);
    } else if (!q.fresh && !q.moved) drop(); // a second tap puts it down again
    sync();
    pc.redraw();
  };
  const onKey = (e: KeyboardEvent) => {
    if (!canAct || !view || view.over || document.querySelector('.modal')) return;
    const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(el.tagName)) return;
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat && view.phase !== 'cubeOffer') mainAct?.();
    } else if (e.key === 'z' || e.key === 'Backspace') undo();
    else if (e.key === 'Escape') {
      drop();
      sync();
      pc.redraw();
    }
  };
  const onTurn = () => {
    flipped = !flipped;
    drop();
    press = null;
    pc.invalidateStatic();
    sync();
  };
  const onMain = () => mainAct?.();
  const onSide = () => sideAct?.();
  const cv = pc.canvas;
  cv.addEventListener('pointerdown', onDown);
  cv.addEventListener('pointermove', onMove);
  cv.addEventListener('pointerup', onUp);
  cv.addEventListener('pointercancel', onUp);
  window.addEventListener('keydown', onKey);
  main.addEventListener('click', onMain);
  side.addEventListener('click', onSide);
  turnBtn.addEventListener('click', onTurn);

  const rolled = (v: BGView): Scene => {
    const r = v.lastRoll!;
    const all = r.dice[0] === r.dice[1] ? [r.dice[0], r.dice[0], r.dice[0], r.dice[0]] : r.dice.slice();
    return { kind: 'roll', dice: { seat: r.seat, dice: r.dice, left: all, opening: r.opening }, stuck: r.noMoves };
  };

  return {
    update(v, _viewer, actNow) {
      const prev = view;
      const now = performance.now();
      view = v;
      canAct = actNow && !v.over;
      if (!prev || prev.moveSeq !== v.moveSeq || prev.rollSeq !== v.rollSeq || prev.phase !== v.phase || prev.turn !== v.turn || prev.over !== v.over) {
        sent = 0;
        drop();
        press = null;
      }
      const start = dropAt;
      dropAt = null;
      const moves = prev ? v.moveSeq - prev.moveSeq : 0;
      const rolls = prev ? v.rollSeq - prev.rollSeq : 0;
      const games = prev ? v.gameNumber - prev.gameNumber : 0;
      if (prev && until - now < MAX_LAG_MS && moves >= 0 && moves <= 1 && rolls >= 0 && rolls <= 1 && ((games === 0 && moves + rolls <= 1) || (games === 1 && rolls === 1))) {
        if (games) {
          const r = v.lastGameResult!;
          if (!r.byDrop) {
            // The view is already in the next game; the last checker off was the winner's only one
            const sign = r.winner === 0 ? 1 : -1;
            const from = prev.board.findIndex((c) => c * sign > 0) + 1;
            const after = spotOf(prev);
            if (from > 0) {
              after.board[from - 1]! -= sign;
              after.off[r.winner]!++;
              push({ kind: 'move', seat: r.winner, from, to: OFF, hit: false, left: [], start, after }, now);
            }
          }
          push({ kind: 'news', r, scores: v.scores, crawford: v.isCrawford }, now);
          push({ kind: 'setup' }, now);
          push(rolled(v), now);
        } else {
          if (rolls) push(rolled(v), now);
          if (moves && v.lastMove) {
            const m = v.lastMove;
            push({ kind: 'move', seat: m.seat, from: m.from, to: m.to, hit: m.hit, left: v.turn === m.seat && v.phase === 'move' ? v.diceLeft.slice() : [], start, after: spotOf(v) }, now);
          }
          if (prev.phase !== 'cubeOffer' && v.phase === 'cubeOffer') push({ kind: 'cube', text: `${who(1 - v.turn)} double${s3(1 - v.turn)} to ${v.cubeValue * 2}!` }, now);
          else if (prev.phase === 'cubeOffer' && v.phase === 'roll') push({ kind: 'cube', text: `${who(prev.turn)} play${s3(prev.turn)} on for ${v.cubeValue}.` }, now);
        }
      } else if (!prev || moves || rolls || games) {
        clear();
        cur = spotOf(v);
        dice = v.phase === 'move' ? { seat: v.turn, dice: v.diceRolled, left: v.diceLeft.slice(), opening: false } : null;
        if (!prev && v.lastRoll?.opening && !v.moveSeq && !v.turnMoves.length) push(rolled(v), now);
      }
      sync();
      pc.redraw();
    },
    settleMs: () => Math.max(0, until - performance.now()),
    destroy() {
      clear();
      cv.removeEventListener('pointerdown', onDown);
      cv.removeEventListener('pointermove', onMove);
      cv.removeEventListener('pointerup', onUp);
      cv.removeEventListener('pointercancel', onUp);
      window.removeEventListener('keydown', onKey);
      main.removeEventListener('click', onMain);
      side.removeEventListener('click', onSide);
      turnBtn.removeEventListener('click', onTurn);
      pc.destroy();
      root.remove();
    },
  };
}
