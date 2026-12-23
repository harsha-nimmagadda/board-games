/**
 * Carrom at the Sunday club. The canvas draws the table; the slates with the scores, the striker rail and the story line
 * are DOM. Every shot is filmed once (take.ts) and then shown: the striker lines up, runs, the pocket lights for a foul or
 * the queen, and pieces come back. Shots queue up, and nothing is told before it has been seen.
 */
import { TableCanvas, reducedMotion, roundRect } from '../../board';
import { h } from '../../ui/dom';
import type { GameUI, Seat, UICtx } from '../types';
import { aimLine, pullToShot, type Line } from './aim';
import { CHALK, RED, Stamps, WOOD, drawMan, fitTable, manIcon, paintTable, seen, type Table } from './art';
import {
  CALL_MS,
  LINE_UP_MS,
  MAX_DRY_SHOTS,
  NEW_BOARD_MS,
  RETURN_MS,
  boardReason,
  countRemaining,
  seatTeam,
  sideName,
  teamColor,
  type CarromAction,
  type CarromLastShot,
  type CarromSettings,
  type CarromView,
} from './engine';
import {
  BASELINE_MAX,
  BASELINE_MIN,
  BASELINE_OFFSET,
  PIECE_R,
  POCKETS,
  POCKET_R,
  STRIKER_R,
  boardToLocalPoint,
  findNearestFreeStrikerX,
  localToBoardPoint,
  seatToSide,
  type BodyKind,
  type Side,
} from './physics';
import { playClub } from './sounds';
import { film, spot, type Take } from './take';

/** The table turns to the next player in pass & play. */
const TURN_MS = 520;
const SINK_MS = 190;
const TRAIL_MS = 900;
/** With reduced motion a shot is one quiet fade. */
const FADE_MS = 650;
/** If the table falls further behind than this, it jumps to the present. */
const MAX_LAG_MS = 9000;
const LENS_R = 52;

interface Call {
  pocket: number;
  text: string;
  bad: boolean;
}

interface Play {
  v: CarromView;
  ls: CarromLastShot;
  take: Take;
  calls: Call[];
  lineUp: boolean;
  at: number;
  hit: number;
  rest: number;
  called: number;
  back: number;
  end: number;
  /** Next event of the take to be heard. */
  heard: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const smooth = (k: number) => k * k * (3 - 2 * k);
const angleOf = (side: Side) => (-side * Math.PI) / 2;

/** What to light up when a shot has come to rest. */
export function callsOf(ls: CarromLastShot, take: Take): Call[] {
  const where = (kind: BodyKind) => take.bodies.find((b) => b.kind === kind && b.pocket >= 0)?.pocket;
  const mine = where(teamColor(seatTeam(ls.seat)));
  const foul = where('striker');
  if (ls.foul && foul !== undefined) return [{ pocket: foul, text: 'Foul', bad: true }];
  if (ls.early && mine !== undefined) return [{ pocket: mine, text: 'Queen first', bad: true }];
  const queen = where('queen');
  if (queen !== undefined && ls.queenEvent) return [{ pocket: queen, text: ls.queenEvent === 'covered' ? 'Queen covered' : 'Queen', bad: false }];
  if (ls.queenEvent === 'covered' && mine !== undefined) return [{ pocket: mine, text: 'Queen covered', bad: false }];
  return [];
}

export function createUI(ctx: UICtx<CarromAction, CarromSettings>): GameUI<CarromView> {
  let view: CarromView | null = null;
  let canAct = false;
  /** The view as far as it has been shown. */
  let shown: CarromView | null = null;
  let plays: Play[] = [];
  let until = 0;
  let timers: ReturnType<typeof setTimeout>[] = [];

  const n = ctx.players.length;
  const me = ctx.localSeats.length === 1 ? ctx.localSeats[0]! : null;
  /** Side of the table at the bottom of the screen, and the turn on the way there. */
  let side: Side = me !== null ? seatToSide(me, n) : 0;
  let spin = { from: angleOf(side), to: angleOf(side), at: 0, ms: 0 };

  let strikerX = 0.5;
  let press: { id: number; x0: number; y0: number; x: number; y: number; touch: boolean; mode: 'slide' | 'pull' | 'striker' } | null = null;
  let shot: { angle: number; power: number } | null = null;
  /** A shot is on its way to the host. */
  let sent = 0;

  const slates = ([0, 1] as const).map((t) => {
    const names = ctx.players.filter((p) => seatTeam(p.seat) === t).map((p) => ({ seat: p.seat, el: h('span', { class: 'cc-name', text: p.seat === me && n > 2 ? 'You' : p.name }) }));
    const left = h('b', { class: 'cc-left' });
    const note = h('span', { class: 'cc-note' });
    const queen = h('span', { class: 'cc-queen', attrs: { hidden: '', title: 'Holds the queen' } }, manIcon('queen', 20));
    const el = h('div', { class: 'cc-slate' }, manIcon(teamColor(t), 30), h('div', { class: 'cc-who' }, ...names.map((x) => x.el), note), queen, h('div', { class: 'cc-count' }, left, h('small', { text: 'left' })));
    return { el, names, left, note, queen };
  });
  const rail = h('input', { class: 'cc-rail', attrs: { type: 'range', min: String(BASELINE_MIN), max: String(BASELINE_MAX), step: '0.002', 'aria-label': 'Place the striker on the base line' } });
  const story = h('p', { class: 'cc-story', attrs: { 'aria-live': 'polite' } });
  const box = h('div', { class: 'cc-board' });
  const root = h('div', { class: `cc n${n}` }, h('div', { class: 'cc-slates' }, slates[0]!.el, slates[1]!.el), box, h('div', { class: 'cc-foot' }, h('div', { class: 'cc-railbox' }, rail), story));
  ctx.mount.append(root);

  const who = (s: Seat) => (me === s ? 'You' : (view?.names[s] ?? '?'));
  const free = () => performance.now() >= until - 10;
  const ready = () => canAct && !!view && !view.over && free() && performance.now() > sent;
  const playing = (now: number) => plays.find((q) => now < q.end);
  const stamps = new Stamps();

  const ring = (g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, width: number) => {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.lineWidth = width;
    g.strokeStyle = color;
    g.stroke();
  };

  /** Chalk mark with an outline, readable on the ply and on the pieces. */
  const chalkLine = (g: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string, dash: number[]) => {
    g.save();
    g.lineCap = 'round';
    g.setLineDash(dash);
    for (const [c, w] of [[WOOD, 4.5], [color, 2.2]] as const) {
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.strokeStyle = c;
      g.lineWidth = w;
      g.stroke();
    }
    g.restore();
  };

  const drawTrail = (g: CanvasRenderingContext2D, t: Table, q: Play, ms: number, turn: number) => {
    const i = q.take.bodies.length - 1; // the striker is the last body
    const gone = Math.min(q.take.ms, q.take.bodies[i]!.sunkAt);
    const from = Math.max(0, ms - TRAIL_MS);
    const to = Math.min(ms, gone);
    if (to <= from) return;
    g.save();
    g.strokeStyle = '#fffdf6';
    const step = 30;
    let a = spot(q.take, i, from);
    for (let u = from; u < to; u += step) {
      const b = spot(q.take, i, Math.min(to, u + step));
      const speed = Math.hypot(b.x - a.x, b.y - a.y) / step;
      const p = seen(t, a.x, a.y, turn);
      const r = seen(t, b.x, b.y, turn);
      g.globalAlpha = 0.5 * (1 - (ms - u) / TRAIL_MS) * Math.min(1, speed * 900);
      g.lineWidth = STRIKER_R * t.size * (1.1 + (0.8 * (ms - u)) / TRAIL_MS);
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(r.x, r.y);
      g.stroke();
      a = b;
    }
    g.restore();
  };

  const drawCall = (g: CanvasRenderingContext2D, t: Table, c: Call, k: number, turn: number) => {
    const pk = POCKETS[c.pocket]!;
    const p = seen(t, pk.x, pk.y, turn);
    const r = POCKET_R * t.size;
    const color = c.bad ? RED : '#ffd76e';
    const beat = reducedMotion() ? 0 : Math.sin(k * Math.PI * 5) * 0.5 + 0.5;
    const glow = g.createRadialGradient(p.x, p.y, r * 0.3, p.x, p.y, r * 2.6);
    glow.addColorStop(0, c.bad ? 'rgba(255, 110, 90, .95)' : 'rgba(255, 226, 130, .95)');
    glow.addColorStop(1, 'rgba(255, 200, 110, 0)');
    g.fillStyle = glow;
    g.fillRect(p.x - r * 2.6, p.y - r * 2.6, r * 5.2, r * 5.2);
    ring(g, p.x, p.y, r * (1.25 + beat * 0.2), CHALK, 5);
    ring(g, p.x, p.y, r * (1.25 + beat * 0.2), color, 2.5);
    const size = clamp(t.size * 0.06, 17, 30);
    g.font = `400 ${size}px "Rozha One", Georgia, serif`;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    const mark = c.bad ? '✕ ' : '★ ';
    const w = g.measureText(mark + c.text).width;
    const left = p.x < t.x + t.size / 2;
    const x = clamp(left ? p.x + r * 1.7 : p.x - r * 1.7 - w - 16, t.x + 2, t.x + t.size - w - 18);
    const y = p.y;
    g.fillStyle = WOOD;
    roundRect(g, x, y - size * 0.78, w + 16, size * 1.56, 6);
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = color;
    g.stroke();
    g.fillStyle = CHALK;
    g.fillText(mark + c.text, x + 8, y + size * 0.06);
  };

  /** A shot being shown. */
  const drawPlay = (g: CanvasRenderingContext2D, t: Table, q: Play, now: number, turn: number) => {
    const calm = reducedMotion();
    const ms = now - q.hit;
    const bodies = q.take.bodies;
    const last = bodies.length - 1;
    const k = calm ? clamp(ms / FADE_MS, 0, 1) : 0;
    if (!calm && ms > 0) drawTrail(g, t, q, ms, turn);
    for (let i = 0; i <= last; i++) {
      const b = bodies[i]!;
      if (i === last && ms < 0) break;
      if (calm) {
        const a = spot(q.take, i, 0);
        const z = spot(q.take, i, q.take.ms);
        if (k < 1) {
          g.globalAlpha = b.pocket < 0 && a.x === z.x && a.y === z.y ? 1 : 1 - k;
          const p = seen(t, a.x, a.y, turn);
          stamps.put(g, p.x, p.y, b.kind, t.size);
        }
        if (b.pocket < 0 && k > 0) {
          g.globalAlpha = k;
          const p = seen(t, z.x, z.y, turn);
          stamps.put(g, p.x, p.y, b.kind, t.size);
        }
        g.globalAlpha = 1;
        continue;
      }
      const at = spot(q.take, i, ms);
      const down = ms - b.sunkAt;
      if (down >= SINK_MS) continue;
      const p = seen(t, at.x, at.y, turn);
      if (down <= 0) stamps.put(g, p.x, p.y, b.kind, t.size);
      else {
        const pk = POCKETS[b.pocket]!;
        const c = seen(t, pk.x, pk.y, turn);
        const e = down / SINK_MS;
        g.globalAlpha = 1 - e * e;
        stamps.put(g, p.x + (c.x - p.x) * e, p.y + (c.y - p.y) * e, b.kind, t.size, 1 - 0.45 * e);
        g.globalAlpha = 1;
      }
    }
    // Anything that has just dropped lights its pocket for a moment
    if (!calm) {
      for (const b of bodies) {
        const e = (ms - b.sunkAt) / 420;
        if (e <= 0 || e >= 1) continue;
        const pk = POCKETS[b.pocket]!;
        const c = seen(t, pk.x, pk.y, turn);
        ring(g, c.x, c.y, POCKET_R * t.size * (1 + e * 0.5), `rgba(255, 236, 170, ${1 - e})`, 3);
      }
    }
    if (now >= q.called && q.ls.returned.length) {
      const e = calm ? 1 : smooth(clamp((now - q.called) / RETURN_MS, 0, 1));
      for (const r of q.ls.returned) {
        const b = bodies.find((x) => x.id === r.id);
        const to = seen(t, r.x, r.y, turn);
        const pk = b && b.pocket >= 0 ? POCKETS[b.pocket]! : null;
        const from = pk ? seen(t, pk.x, pk.y, turn) : to;
        g.globalAlpha = pk ? 1 : e;
        stamps.put(g, from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e, r.kind, t.size, pk ? 0.7 + e * 0.3 : 1.5 - e * 0.5);
        g.globalAlpha = 1;
      }
    }
    if (now >= q.rest && now < q.called + 250) for (const c of q.calls) drawCall(g, t, c, (now - q.rest) / CALL_MS, turn);

    // Someone else's striker slides into place and is drawn back
    if (ms < 0) {
      const y = 1 - BASELINE_OFFSET;
      const total = q.hit - q.at;
      const e = clamp((now - q.at) / total, 0, 1);
      const slide = calm ? 1 : smooth(clamp(e / 0.5, 0, 1));
      const pull = calm ? 0 : smooth(clamp((e - 0.55) / 0.4, 0, 1)) * (0.02 + q.ls.strike.power * 0.035);
      const x = 0.5 + (q.ls.strike.x - 0.5) * slide;
      const a = q.ls.strike.angle;
      const place = (lx: number, ly: number) => {
        const p = localToBoardPoint(lx, ly, q.ls.side);
        return seen(t, p.x, p.y, turn);
      };
      if (e > 0.5) {
        const s = place(x, y);
        const z = place(x + Math.sin(a) * 0.17, y - Math.cos(a) * 0.17);
        chalkLine(g, s.x, s.y, z.x, z.y, CHALK, [6, 6]);
      }
      const p = place(x - Math.sin(a) * pull, y + Math.cos(a) * pull);
      stamps.put(g, p.x, p.y, 'striker', t.size);
    }
  };

  /** The aim, as lines on the table (scale 1) or inside the magnifier. Coordinates are the shooter's own. */
  const drawAim = (g: CanvasRenderingContext2D, at: (x: number, y: number) => { x: number; y: number }, size: number, line: Line, from: { x: number; y: number } | null) => {
    const end = at(line.x, line.y);
    if (from) {
      const s = at(from.x, from.y);
      chalkLine(g, s.x, s.y, end.x, end.y, CHALK, [6, 6]);
    }
    const r = STRIKER_R * size;
    ring(g, end.x, end.y, r, WOOD, 3.5);
    ring(g, end.x, end.y, r, CHALK, 1.8);
    if (line.hit) {
      const a = at(line.hit.x + line.hit.dx * PIECE_R, line.hit.y + line.hit.dy * PIECE_R);
      const b = at(line.hit.x + line.hit.dx * 0.17, line.hit.y + line.hit.dy * 0.17);
      chalkLine(g, a.x, a.y, b.x, b.y, '#ffd76e', []);
    }
  };

  const drawMine = (g: CanvasRenderingContext2D, t: Table, w: number) => {
    const v = view!;
    const at = (x: number, y: number) => ({ x: t.x + x * t.size, y: t.y + y * t.size });
    const y = 1 - BASELINE_OFFSET;
    const s = at(strikerX, y);
    const r = STRIKER_R * t.size;
    const guide = v.settings.aimGuide;
    if (shot) {
      const men = v.pieces.filter((p) => !p.pocketed).map((p) => boardToLocalPoint(p.x, p.y, side));
      const line = aimLine(men, strikerX, shot.angle, guide === 'long' ? 9 : 0.24);
      const dx = Math.sin(shot.angle);
      const dy = -Math.cos(shot.angle);
      if (guide === 'off') chalkLine(g, s.x + dx * r * 1.7, s.y + dy * r * 1.7, s.x + dx * r * 2.6, s.y + dy * r * 2.6, CHALK, []);
      else if (guide === 'long' || line.hit) drawAim(g, at, t.size, line, { x: strikerX, y });
      else chalkLine(g, s.x, s.y, t.x + line.x * t.size, t.y + line.y * t.size, CHALK, [6, 6]);
      // The striker is drawn back, inside a ring that fills with strength
      const back = r * (0.4 + shot.power * 1.3);
      const bx = s.x - dx * back;
      const by = s.y - dy * back;
      ring(g, bx, by, r * 1.55, 'rgba(42, 26, 18, .75)', r * 0.5);
      g.beginPath();
      g.arc(bx, by, r * 1.55, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * shot.power);
      g.lineWidth = r * 0.32;
      g.strokeStyle = shot.power > 0.75 ? '#ff8f7a' : '#ffd76e';
      g.stroke();
      stamps.put(g, bx, by, 'striker', t.size);

      // On a small board, a magnifier shows how the striker will meet the piece
      if (press?.touch && line.hit && guide !== 'off' && t.size < 520) {
        const zoom = Math.max(1.6, 17 / (PIECE_R * t.size));
        const big = t.size * zoom;
        const right = line.x + line.hit.dx * 0.2 < 0.5;
        const cx = clamp(right ? t.x + t.size - LENS_R + 6 : t.x + LENS_R - 6, LENS_R + 3, w - LENS_R - 3);
        const cy = Math.max(LENS_R + 3, t.y + LENS_R - 6);
        const mid = { x: (line.x + line.hit.x) / 2, y: (line.y + line.hit.y) / 2 };
        const near = (x: number, yy: number) => ({ x: cx + (x - mid.x) * big, y: cy + (yy - mid.y) * big });
        g.save();
        g.beginPath();
        g.arc(cx, cy, LENS_R, 0, Math.PI * 2);
        g.fillStyle = '#efd39a';
        g.fill();
        g.clip();
        for (const p of POCKETS) {
          const c = near(p.x, p.y);
          g.beginPath();
          g.arc(c.x, c.y, POCKET_R * big, 0, Math.PI * 2);
          g.fillStyle = '#120b07';
          g.fill();
        }
        for (const p of v.pieces) {
          if (p.pocketed) continue;
          const q = boardToLocalPoint(p.x, p.y, side);
          const c = near(q.x, q.y);
          if (Math.hypot(c.x - cx, c.y - cy) < LENS_R + PIECE_R * big) drawMan(g, c.x, c.y, PIECE_R * big, p.kind);
        }
        drawAim(g, near, big, line, { x: strikerX, y });
        g.restore();
        ring(g, cx, cy, LENS_R, WOOD, 6);
        ring(g, cx, cy, LENS_R, '#c79a55', 2.5);
      }
    } else {
      ring(g, s.x, s.y, r * 1.5, 'rgba(42, 26, 18, .7)', 4);
      ring(g, s.x, s.y, r * 1.5, '#ffd76e', 2);
      stamps.put(g, s.x, s.y, 'striker', t.size);
    }
  };

  const draw = (g: CanvasRenderingContext2D, w: number, hgt: number, now: number) => {
    const v = shown;
    if (!v) return;
    const t = fitTable(w, hgt);
    const k = spin.ms ? smooth(clamp((now - spin.at) / spin.ms, 0, 1)) : 1;
    const turn = spin.from + (spin.to - spin.from) * k;
    const q = playing(now);
    if (q) {
      // Sounds follow the film
      const ms = now - q.hit;
      while (q.heard < q.take.events.length && q.take.events[q.heard]!.t <= ms) {
        const e = q.take.events[q.heard++]!;
        if (ms - e.t < 120 && (!reducedMotion() || e.kind === 'pocket')) playClub(e.kind, e.force);
      }
      return drawPlay(g, t, q, now, turn);
    }
    for (const p of v.pieces) {
      if (p.pocketed) continue;
      const c = seen(t, p.x, p.y, turn);
      stamps.put(g, c.x, c.y, p.kind, t.size);
    }
    if (ready()) drawMine(g, t, w);
  };

  const pc = new TableCanvas(box, draw, (g, w, hgt) => paintTable(g, fitTable(w, hgt)));

  const tell = (ls: CarromLastShot, v: CarromView): string => {
    const w = who(ls.seat);
    const team = seatTeam(ls.seat);
    const color = teamColor(team);
    const own = ls.pocketed.filter((x) => x === color).length;
    const other = ls.pocketed.filter((x) => x === teamColor((1 - team) as 0 | 1)).length;
    const back = ls.returned.filter((x) => x.kind === color).length;
    if (ls.boardWonBy !== null || ls.stalemate) return boardReason(v);
    if (ls.foul) return `Foul: the striker went in. ${back ? `${back} ${color} piece${back === 1 ? ' goes' : 's go'} back.` : `${sideName(team)} owes a piece.`}`;
    if (ls.early) return 'The last piece may not go before the queen, so it comes back.';
    const owed = ls.paid ? ` ${ls.paid} went back as owed.` : '';
    if (ls.queenEvent === 'covered') return `${w} covered the queen!${owed}`;
    if (ls.queenEvent === 'pocketed') return `${w} sank the queen. Now a ${color} piece must cover it.`;
    if (ls.queenEvent === 'returned') return 'The queen was not covered, so she comes back.';
    if (own) return `${w} sank ${own === 1 ? `a ${color} piece` : `${own} ${color} pieces`}.${owed}`;
    if (other) return `${w} sank ${other === 1 ? `a ${teamColor((1 - team) as 0 | 1)} piece` : `${other} ${teamColor((1 - team) as 0 | 1)} pieces`}. That helps the other side.`;
    return `${w} sank nothing.`;
  };

  /** Pieces of a colour on the table at this moment of a shot. */
  const leftIn = (q: Play, kind: 'white' | 'black', now: number): number => {
    const ms = reducedMotion() ? (now >= q.rest ? Infinity : -1) : now - q.hit;
    const back = now >= q.called ? q.ls.returned.filter((r) => r.kind === kind).length : 0;
    return back + q.take.bodies.filter((b) => b.kind === kind && (b.pocket < 0 || ms < b.sunkAt)).length;
  };

  /** Slates, rail and story, for what is on screen now. */
  const sync = () => {
    const v = view;
    const s = shown;
    if (!v || !s) return;
    const now = performance.now();
    const q = free() ? undefined : playing(now);
    const turn = q ? q.ls.seat : v.over ? -1 : v.turn;
    slates.forEach((c, i) => {
      const t = i as 0 | 1;
      const kind = teamColor(t);
      c.left.textContent = String(q ? leftIn(q, kind, now) : countRemaining(s.pieces, kind));
      const pending = s.queenHolder === t && s.queenState === 'pending';
      const bits = [pending ? 'To cover' : s.settings.match === 'one' ? sideName(t) : `${s.teamScores[t]} pts`];
      if (me !== null && n === 2 && seatTeam(me) === t && !pending) bits.unshift('You');
      if (s.owed[t]) bits.push(`owes ${s.owed[t]}`);
      c.note.textContent = bits.join(' · ');
      c.queen.hidden = s.queenHolder !== t;
      c.queen.classList.toggle('pending', s.queenState === 'pending');
      const on = turn >= 0 && seatTeam(turn) === t;
      c.el.classList.toggle('active', on);
      c.el.setAttribute('aria-current', String(on));
      for (const x of c.names) x.el.classList.toggle('on', x.seat === turn);
    });
    const can = ready();
    rail.disabled = !can;
    if (document.activeElement !== rail || !can) rail.value = String(strikerX);
    pc.canvas.style.cursor = can ? 'grab' : 'default';
    if (q) {
      if (now < q.rest) story.textContent = `${who(q.ls.seat)} ${me === q.ls.seat ? 'shoot' : 'shoots'}…`;
      else story.textContent = tell(q.ls, q.v);
      return;
    }
    if (can && press && press.mode !== 'slide') {
      story.textContent = shot ? `Strength ${Math.round(shot.power * 100)}. Let go to shoot.` : 'Pull back to aim. Let go now to cancel.';
      return;
    }
    const last = v.lastShot ? tell(v.lastShot, v) : '';
    if (v.over) story.textContent = last;
    else {
      const dry = MAX_DRY_SHOTS - v.dryShots;
      const warn = dry <= 10 ? ` ${dry} more without a pocket end${dry === 1 ? 's' : ''} the board.` : '';
      const go = !can ? '' : v.lastShot?.continueTurn ? ' Shoot again.' : v.moves < 2 ? ' Slide the striker, then pull back and let go.' : '';
      story.textContent = `${last}${warn}${go}`.trim() || `${v.names[v.turn]} breaks.`;
    }
  };
  const later = (at: number, fn: () => void) => {
    const ms = at - performance.now();
    if (ms < 8) fn();
    else timers.push(setTimeout(fn, ms));
  };
  const rack = () => {
    if (view) strikerX = findNearestFreeStrikerX(view.pieces, side, 0.5) ?? 0.5;
  };
  /** Turn the table so that `to` is at the bottom. */
  const face = (to: Side, animate: boolean) => {
    if (to === side) return;
    side = to;
    let d = angleOf(to) - spin.to;
    d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
    const now = performance.now();
    const ms = animate && !reducedMotion() ? TURN_MS : 0;
    spin = { from: spin.to, to: spin.to + d, at: now, ms };
    if (!ms) return;
    until = Math.max(until, now + ms);
    pc.animate(ms + 60);
    later(now + ms, () => {
      sync();
      pc.redraw();
    });
  };
  /** Who should be at the bottom: the only player here, or whoever on this device is to shoot. */
  const wanted = (v: CarromView): Side => (me !== null ? seatToSide(me, n) : !v.over && ctx.localSeats.includes(v.turn) ? seatToSide(v.turn, n) : side);

  const start = (v: CarromView, now: number) => {
    const ls = v.lastShot!;
    const calm = reducedMotion();
    const take = film(ls.beforePieces, ls.strike, ls.side);
    const calls = callsOf(ls, take);
    const lineUp = !ctx.localSeats.includes(ls.seat);
    const at = Math.max(now, until);
    const hit = at + (lineUp ? (calm ? 250 : LINE_UP_MS) : 0);
    const rest = hit + (calm ? FADE_MS : take.ms);
    const called = rest + (calls.length || ls.returned.length || ls.queenEvent ? CALL_MS : 0);
    const back = called + (ls.returned.length ? (calm ? 0 : RETURN_MS) : 0);
    const q: Play = { v, ls, take, calls, lineUp, at, hit, rest, called, back, end: back, heard: 0 };
    const done = ls.boardWonBy !== null || !!ls.stalemate;
    if (done && !v.over) q.end += NEW_BOARD_MS;
    plays = [...plays.filter((x) => now < x.end), q];
    until = q.end;
    const tick = () => {
      sync();
      pc.redraw();
    };
    later(at, () => {
      if (lineUp) playClub('place');
      tick();
    });
    later(hit, () => playClub('strike', ls.strike.power));
    for (const b of take.bodies) if (b.pocket >= 0) later(hit + (calm ? FADE_MS : b.sunkAt) + 10, tick);
    later(rest + 5, () => {
      if (ls.foul || ls.early) playClub('foul');
      else if (ls.queenEvent === 'pocketed') playClub('queen');
      else if (ls.queenEvent === 'covered') playClub('covered');
      if (done) playClub('cleared');
      tick();
    });
    if (back > called) {
      later(called, tick);
      later(back - 40, () => playClub('knock', 0.8));
    }
    later(q.end, () => {
      shown = v;
      if (done && !v.over) playClub('setup');
      if (v === view) {
        face(wanted(v), true);
        rack();
      }
      tick();
    });
    pc.animate(until - now + 80);
  };

  const slideTo = (x: number) => {
    const at = findNearestFreeStrikerX(view!.pieces, side, clamp(x, BASELINE_MIN, BASELINE_MAX));
    if (at !== null) strikerX = at;
    rail.value = String(strikerX);
    pc.redraw();
  };
  const onRail = () => {
    if (!ready()) return;
    const at = findNearestFreeStrikerX(view!.pieces, side, clamp(Number(rail.value), BASELINE_MIN, BASELINE_MAX));
    if (at !== null) strikerX = at;
    pc.redraw();
  };
  const onRailDone = () => {
    rail.value = String(strikerX);
  };

  const onDown = (e: PointerEvent) => {
    if (!ready() || press || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const p = pc.point(e);
    const t = fitTable(pc.w, pc.h);
    const sx = t.x + strikerX * t.size;
    const sy = t.y + (1 - BASELINE_OFFSET) * t.size;
    const onStriker = Math.hypot(p.x - sx, p.y - sy) < Math.max(26, STRIKER_R * t.size * 1.8);
    const lx = (p.x - t.x) / t.size;
    const onLine = Math.abs(p.y - sy) < Math.max(18, STRIKER_R * t.size * 1.4) && lx > BASELINE_MIN - 0.08 && lx < BASELINE_MAX + 0.08;
    press = { id: e.pointerId, x0: p.x, y0: p.y, x: p.x, y: p.y, touch: e.pointerType !== 'mouse', mode: onStriker ? 'striker' : onLine ? 'slide' : 'pull' };
    shot = null;
    if (press.mode === 'slide') slideTo(lx);
    try {
      pc.canvas.setPointerCapture(e.pointerId);
    } catch {
      // the pointer is already gone
    }
    sync();
    pc.redraw();
  };
  const onMove = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    const p = pc.point(e);
    press.x = p.x;
    press.y = p.y;
    const dx = p.x - press.x0;
    const dy = p.y - press.y0;
    // On the striker itself: sideways slides it, back pulls it
    if (press.mode === 'striker' && Math.hypot(dx, dy) > 9) press.mode = Math.abs(dx) > Math.abs(dy) * 2 ? 'slide' : 'pull';
    if (press.mode === 'slide') {
      const t = fitTable(pc.w, pc.h);
      slideTo((p.x - t.x) / t.size);
    } else if (press.mode === 'pull') shot = pullToShot(dx, dy);
    sync();
    pc.redraw();
  };
  const onUp = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    const go = e.type === 'pointerup' && press.mode === 'pull' && ready() ? shot : null;
    press = null;
    shot = null;
    if (go) {
      // The answer comes with the next view; if it never does, let them try again
      sent = performance.now() + 2500;
      later(sent + 20, () => {
        sync();
        pc.redraw();
      });
      ctx.act({ t: 'strike', x: strikerX, angle: go.angle, power: go.power });
    }
    sync();
    pc.redraw();
  };
  const cv = pc.canvas;
  cv.addEventListener('pointerdown', onDown);
  cv.addEventListener('pointermove', onMove);
  cv.addEventListener('pointerup', onUp);
  cv.addEventListener('pointercancel', onUp);
  rail.addEventListener('input', onRail);
  rail.addEventListener('change', onRailDone);

  return {
    update(v, _viewer, act) {
      const prev = view;
      const now = performance.now();
      view = v;
      canAct = act && !v.over;
      if (!prev || prev.moves !== v.moves || !canAct) {
        press = null;
        shot = null;
        sent = 0;
      }
      if (prev && v.moves === prev.moves + 1 && v.lastShot && until - now < MAX_LAG_MS) start(v, now);
      else if (!prev || v.moves !== prev.moves) {
        timers.forEach(clearTimeout);
        timers = [];
        plays = [];
        until = 0;
        shown = v;
        face(wanted(v), false);
        rack();
      }
      sync();
      pc.redraw();
    },
    settleMs: () => Math.max(0, until + (view && plays.length && wanted(view) !== side && !reducedMotion() ? TURN_MS : 0) - performance.now()),
    destroy() {
      timers.forEach(clearTimeout);
      cv.removeEventListener('pointerdown', onDown);
      cv.removeEventListener('pointermove', onMove);
      cv.removeEventListener('pointerup', onUp);
      cv.removeEventListener('pointercancel', onUp);
      rail.removeEventListener('input', onRail);
      rail.removeEventListener('change', onRailDone);
      pc.destroy();
      root.remove();
    },
  };
}
