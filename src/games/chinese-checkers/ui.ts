/**
 * Chinese Checkers as a star atlas. The canvas draws the chart and the planets; the player cards and the story line are
 * DOM. Holes are close together on a phone, so a touch snaps to the nearest hole you may use, the hole you are aiming at
 * is shown in a magnifier above the finger, and the move is only made when the finger lifts.
 */
import { TableCanvas, reducedMotion } from '../../board';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { BRASS, DEEP, IVORY, NIGHT, drawConstellation, drawPlanet, fitChart, holeAt, lightPoint, paintChart, planetIcon, type Chart } from './art';
import { NUM_HOLES, NUM_POINTS, isHop, reachableMoves, targetPointFor, targetStatus } from './board';
import { ordinal, type CCAction, type CCLastMove, type CCSettings, type CCView } from './engine';
import { playStar } from './sounds';

const STEP_MS = 230;
const HOP_MS = 200;
/** A long chain speeds up, so it never takes longer than this. */
const CHAIN_MS = 1500;
/** If the board falls further behind than this, it jumps to the present. */
const MAX_LAG_MS = 5000;
/** How far from a hole (in hole spacings) a press still counts for it. */
const REACH = 1.15;
const LENS_R = 54;

interface Turn {
  m: CCLastMove;
  at: number;
  /** Time per hop. */
  hop: number;
  end: number;
}

export function createUI(ctx: UICtx<CCAction, CCSettings>): GameUI<CCView> {
  let view: CCView | null = null;
  let canAct = false;
  /** The board as shown; the view is ahead of this while moves are playing. */
  let shown: number[] = [];
  let turns: Turn[] = [];
  let trail: number[] = [];
  let until = 0;
  let spin = 0;
  let timers: ReturnType<typeof setTimeout>[] = [];

  let picked: number | null = null;
  let reach = new Map<number, number[]>();
  let aim: number | null = null;
  /** The press going on: where it began, where it is, and what lifting without an aim should do. */
  let press: { id: number; x: number; y: number; x0: number; y0: number; touch: boolean; moved: boolean; fresh: boolean } | null = null;

  const cards = ctx.players.map((p, s) => {
    const home = h('span', { class: 'sa-at' });
    const el = h('div', { class: 'sa-card' }, planetIcon(s, 13), h('div', { class: 'sa-who' }, h('span', { class: 'sa-name', text: p.name }), home));
    return { el, home };
  });
  const story = h('p', { class: 'sa-story', attrs: { 'aria-live': 'polite' } });
  const turnBtn = h('button', { class: 'sa-turn', attrs: { type: 'button', 'aria-label': 'Turn the board', title: 'Turn the board' } });
  turnBtn.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.500-5.800M20 3v4.500h-4.500"/></svg>';
  const box = h('div', { class: 'sa-board' });
  const root = h('div', { class: `sa n${ctx.players.length}` }, h('div', { class: 'sa-cards' }, ...cards.map((c) => c.el)), box, h('div', { class: 'sa-foot' }, story, turnBtn));
  ctx.mount.append(root);

  const me = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null;
  const who = (s: Seat) => (me === s ? 'You' : (view?.names[s] ?? '?'));
  const free = () => performance.now() >= until - 10;
  const ready = () => canAct && free();
  const chart = (w: number, hgt: number): Chart => fitChart(w, hgt, ((view?.startPoints[me ?? 0] ?? 0) + spin) % NUM_POINTS);

  // Planet pictures, drawn once per size
  let sprites: HTMLCanvasElement[] = [];
  let spriteR = 0;
  const put = (g: CanvasRenderingContext2D, x: number, y: number, r: number, seat: Seat) => {
    if (Math.abs(r - spriteR) > 0.01) return drawPlanet(g, x, y, r, seat);
    let c = sprites[seat];
    const half = Math.ceil(r + 2);
    if (!c) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c = document.createElement('canvas');
      c.width = c.height = half * 2 * dpr;
      const q = c.getContext('2d')!;
      q.scale(dpr, dpr);
      drawPlanet(q, half, half, r, seat);
      sprites[seat] = c;
    }
    g.drawImage(c, x - half, y - half, half * 2, half * 2);
  };

  const ringAt = (g: CanvasRenderingContext2D, c: Chart, id: number, r: number, color: string, width: number) => {
    const p = holeAt(c, id);
    g.beginPath();
    g.arc(p.x, p.y, c.unit * r, 0, Math.PI * 2);
    g.lineWidth = Math.max(1.5, c.unit * width);
    g.strokeStyle = color;
    g.stroke();
  };

  /** Everything that moves or changes, on top of the chart. Also used, enlarged, inside the magnifier. */
  const scene = (g: CanvasRenderingContext2D, c: Chart, now: number) => {
    const v = view!;
    const q = turns.find((x) => now < x.end);
    const turn = q ? q.m.seat : v.over ? (v.finished[0] ?? v.turn) : v.turn;
    const lit = me ?? turn;
    lightPoint(g, c, targetPointFor(v.startPoints[lit]!), v.settings.pieces, lit);

    if (!q && trail.length && picked === null) drawConstellation(g, c, trail);
    if (picked !== null) {
      for (const id of reach.keys()) {
        const p = holeAt(c, id);
        for (const [r, color] of [[0.47, 'rgba(255, 224, 140, .35)'], [0.34, '#ffd76e'], [0.12, NIGHT]] as const) {
          g.beginPath();
          g.arc(p.x, p.y, c.unit * r, 0, Math.PI * 2);
          g.fillStyle = color;
          g.fill();
        }
      }
    }
    const r = c.unit * 0.41;
    const moving = q && now >= q.at ? q : undefined;
    shown.forEach((s, id) => {
      if (s < 0 || (moving && id === moving.m.path[0])) return;
      const p = holeAt(c, id);
      put(g, p.x, p.y, r, s);
    });
    if (!q && !v.over && picked === null) shown.forEach((s, id) => s === turn && ringAt(g, c, id, 0.46, IVORY, 0.05));
    if (!q && trail.length && picked === null) ringAt(g, c, trail[trail.length - 1]!, 0.52, BRASS, 0.1);
    if (picked !== null) {
      ringAt(g, c, picked, 0.5, IVORY, 0.12);
      if (aim !== null) {
        drawConstellation(g, c, reach.get(aim) ?? [], IVORY);
        const p = holeAt(c, aim);
        g.globalAlpha = 0.85;
        put(g, p.x, p.y, r, v.turn);
        g.globalAlpha = 1;
        ringAt(g, c, aim, 0.52, IVORY, 0.12);
      }
    }
    if (moving) {
      const f = Math.min(moving.m.path.length - 1.0001, (now - moving.at) / moving.hop);
      const i = Math.floor(f);
      const k = f - i;
      const hop = isHop(moving.m.path);
      const e = k * k * (3 - 2 * k);
      const a = holeAt(c, moving.m.path[i]!);
      const b = holeAt(c, moving.m.path[i + 1]!);
      const x = a.x + (b.x - a.x) * e;
      const y = a.y + (b.y - a.y) * e;
      if (hop && i > 0) drawConstellation(g, c, moving.m.path.slice(0, i + 1));
      const lift = hop ? Math.sin(k * Math.PI) : 0;
      if (lift > 0) {
        g.beginPath();
        g.arc(x, y, r * 0.8, 0, Math.PI * 2);
        g.fillStyle = 'rgba(5, 9, 24, .5)';
        g.fill();
      }
      put(g, x, y - lift * c.unit * 0.55, r * (lift ? 1 + lift * 0.18 : 1), moving.m.seat);
    }
  };

  const draw = (g: CanvasRenderingContext2D, w: number, hgt: number, now: number) => {
    if (!view) return;
    const c = chart(w, hgt);
    if (spriteR !== c.unit * 0.41) {
      spriteR = c.unit * 0.41;
      sprites = [];
    }
    scene(g, c, now);
    // The magnifier: above the finger, or beside it near the top
    if (press?.touch && picked !== null && c.unit < 34 && (press.moved || aim !== null)) {
      const at = aim !== null ? holeAt(c, aim) : { x: press.x, y: press.y };
      let ly = press.y - LENS_R - 44;
      let lx = press.x;
      if (ly < LENS_R + 2) {
        ly = LENS_R + 2;
        if (press.y - ly < LENS_R + 34) lx += press.x > w / 2 ? -LENS_R - 44 : LENS_R + 44;
      }
      lx = Math.max(LENS_R + 2, Math.min(w - LENS_R - 2, lx));
      const zoom = Math.max(1.5, 36 / c.unit);
      g.save();
      g.beginPath();
      g.arc(lx, ly, LENS_R, 0, Math.PI * 2);
      g.fillStyle = NIGHT;
      g.fill();
      g.clip();
      g.translate(lx - at.x * zoom, ly - at.y * zoom);
      g.scale(zoom, zoom);
      paintChart(g, w, hgt, c, view.settings.pieces, false);
      scene(g, c, now);
      g.restore();
      g.beginPath();
      g.arc(lx, ly, LENS_R, 0, Math.PI * 2);
      g.lineWidth = 7;
      g.strokeStyle = DEEP;
      g.stroke();
      g.lineWidth = 4;
      g.strokeStyle = BRASS;
      g.stroke();
    }
  };

  const pc = new TableCanvas(box, draw, (g, w, hgt) => paintChart(g, w, hgt, chart(w, hgt), view?.settings.pieces ?? 10));

  const tell = (m: CCLastMove): string => {
    const you = me === m.seat;
    const n = m.path.length - 1;
    if (m.finishedRank !== null) return `${who(m.seat)} filled the point${m.finishedRank > 1 || !view!.over ? `: ${ordinal(m.finishedRank)}` : '!'}`;
    if (!isHop(m.path)) return `${who(m.seat)} moved one step.`;
    if (n === 1) return `${who(m.seat)} hopped once.`;
    return n >= 5 ? `${you ? 'You hopped' : `${who(m.seat)} hopped`} ${n} times in a row!` : `${who(m.seat)} hopped ${n} times.`;
  };

  const sync = () => {
    const v = view;
    if (!v) return;
    const now = performance.now();
    const playing = turns.find((q) => now < q.end - 10);
    const turn = playing ? playing.m.seat : v.over ? -1 : v.turn;
    cards.forEach((c, s) => {
      const rank = v.finished.indexOf(s);
      const n = targetStatus(shown, s, v.startPoints[s]!, v.settings.pieces).own;
      c.home.textContent = rank >= 0 && !playing ? ordinal(rank + 1) : `${n}/${v.settings.pieces} home`;
      c.el.classList.toggle('active', turn === s);
      c.el.setAttribute('aria-current', String(turn === s));
    });
    pc.canvas.style.cursor = ready() ? 'pointer' : 'default';
    if (playing) return void (story.textContent = `${who(playing.m.seat)} ${me === playing.m.seat ? 'move' : 'moves'}…`);
    if (picked !== null) return void (story.textContent = press?.touch && aim !== null ? 'Lift your finger to move here.' : 'Choose a glowing hole.');
    const last = v.lastMove ? tell(v.lastMove) : '';
    if (v.over) story.textContent = v.finished.length ? last : 'Move limit reached.';
    else if (canAct) story.textContent = `${last} ${me === null ? `${v.names[v.turn]}: pick a marble.` : 'Pick a marble to move.'}`.trim();
    else story.textContent = last || `${v.names[v.turn]} goes first.`;
  };

  const drop = () => {
    picked = aim = null;
    reach = new Map();
  };
  const choose = (id: number) => {
    picked = id;
    aim = null;
    reach = reachableMoves(view!.board, id);
    playStar('pick');
  };
  const mine = (id: number) => view!.board[id] === view!.turn;

  const nearest = (x: number, y: number, ok: (id: number) => boolean, max = REACH): { id: number; d: number } | null => {
    const c = chart(pc.w, pc.h);
    let best: { id: number; d: number } | null = null;
    for (let id = 0; id < NUM_HOLES; id++) {
      const p = holeAt(c, id);
      const d = Math.hypot(p.x - x, p.y - y) / c.unit;
      if (d <= max && (!best || d < best.d) && ok(id)) best = { id, d };
    }
    return best;
  };
  const aimAt = (x: number, y: number) => {
    const next = nearest(x, y, (id) => reach.has(id))?.id ?? null;
    if (next !== null && next !== aim) playStar('aim');
    aim = next;
  };

  const onDown = (e: PointerEvent) => {
    if (!ready() || press || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const p = pc.point(e);
    const touch = e.pointerType !== 'mouse';
    const hit = nearest(p.x, p.y, (id) => reach.has(id) || (mine(id) && (id === picked || reachableMoves(view!.board, id).size > 0)), touch ? REACH : 0.6);
    let fresh = false;
    if (!hit) drop();
    else if (reach.has(hit.id)) {
      aim = hit.id;
      playStar('aim');
    } else if (hit.id !== picked) {
      choose(hit.id);
      fresh = true;
    }
    if (hit) {
      press = { id: e.pointerId, x: p.x, y: p.y, x0: p.x, y0: p.y, touch, moved: false, fresh };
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
    const p = pc.point(e);
    if (!press) {
      if (e.pointerType !== 'mouse' || picked === null || !ready()) return;
      const next = nearest(p.x, p.y, (id) => reach.has(id), 0.6)?.id ?? null;
      if (next === aim) return;
      aim = next;
    } else if (e.pointerId === press.id) {
      press.x = p.x;
      press.y = p.y;
      if (Math.hypot(p.x - press.x0, p.y - press.y0) > 9) press.moved = true;
      if (press.moved) aimAt(p.x, p.y);
    } else return;
    sync();
    pc.redraw();
  };
  const onUp = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    const q = press;
    press = null;
    if (e.type === 'pointercancel') aim = null;
    else if (aim !== null && canAct) {
      const path = reach.get(aim)!;
      drop();
      ctx.act({ t: 'move', path });
    } else if (!q.fresh && !q.moved) drop(); // a second tap on the same marble lets go of it
    sync();
    pc.redraw();
  };
  const onLeave = () => {
    if (press || aim === null) return;
    aim = null;
    pc.redraw();
  };
  const onTurn = () => {
    spin = (spin + 1) % NUM_POINTS;
    press = null;
    aim = null;
    pc.invalidateStatic();
  };
  const cv = pc.canvas;
  cv.addEventListener('pointerdown', onDown);
  cv.addEventListener('pointermove', onMove);
  cv.addEventListener('pointerup', onUp);
  cv.addEventListener('pointercancel', onUp);
  cv.addEventListener('pointerleave', onLeave);
  turnBtn.addEventListener('click', onTurn);

  const later = (at: number, fn: () => void) => {
    const ms = at - performance.now();
    if (ms < 8) fn();
    else timers.push(setTimeout(fn, ms));
  };

  const start = (m: CCLastMove, now: number) => {
    const v = view!;
    const n = m.path.length - 1;
    const at = Math.max(now, until);
    const hopping = isHop(m.path);
    const hop = reducedMotion() ? 0 : hopping ? Math.min(HOP_MS, CHAIN_MS / n) : STEP_MS;
    const end = at + hop * n;
    turns = [...turns.filter((x) => now < x.end), { m, at, hop, end }];
    until = end;
    later(at, () => {
      trail = [];
      if (!hopping) playStar('step');
      sync();
    });
    if (hopping) for (let i = 1; i <= n; i++) later(at + hop * i, () => playStar('hop', i - 1));
    const to = m.path[n]!;
    const before = (b: readonly number[]) => targetStatus(b, m.seat, v.startPoints[m.seat]!, v.settings.pieces).own;
    later(end, () => {
      const was = before(shown);
      shown = shown.slice();
      shown[m.path[0]!] = -1;
      shown[to] = m.seat;
      trail = m.path;
      if (m.finishedRank !== null) playStar('filled');
      else if (before(shown) > was) playStar('home');
      sync();
      pc.redraw();
    });
    pc.animate(until - now + 60);
  };

  return {
    update(v, _viewer, act) {
      const prev = view;
      const now = performance.now();
      view = v;
      canAct = act && !v.over;
      if (!prev || prev.settings.pieces !== v.settings.pieces) pc.invalidateStatic();
      if (!prev || prev.moves !== v.moves || !canAct) {
        drop();
        press = null;
      }
      if (prev && v.moves === prev.moves + 1 && v.lastMove && until - now < MAX_LAG_MS) start(v.lastMove, now);
      else if (!prev || v.moves !== prev.moves) {
        timers.forEach(clearTimeout);
        timers = [];
        turns = [];
        until = 0;
        shown = v.board.slice();
        trail = v.lastMove?.path ?? [];
      }
      sync();
      pc.redraw();
    },
    settleMs: () => Math.max(0, until - performance.now()),
    destroy() {
      timers.forEach(clearTimeout);
      cv.removeEventListener('pointerdown', onDown);
      cv.removeEventListener('pointermove', onMove);
      cv.removeEventListener('pointerup', onUp);
      cv.removeEventListener('pointercancel', onUp);
      cv.removeEventListener('pointerleave', onLeave);
      turnBtn.removeEventListener('click', onTurn);
      pc.destroy();
      root.remove();
    },
  };
}
