/**
 * Carrom bots. All three look for shots with the same geometry (where must the striker be when it meets the piece, so
 * that the piece goes to a pocket?) and differ in how much they try out and how steady their hand is:
 *  - easy: takes one of the plainer shots without trying it out, with a shaky hand;
 *  - normal: tries a few shots in the simulator and takes the best, with a fairly steady hand;
 *  - hard: tries many, with cushion shots and other strengths, keeps those that still work when slightly off, steady hand.
 *
 * Thinking is bounded by simulated steps, never by the clock, so a slow phone plays exactly as well as a fast computer.
 */
import type { BotLevel, Rng, Seat } from '../types';
import { settleShot, type CarromAction, type CarromState } from './engine';
import {
  BASELINE_MAX,
  BASELINE_MIN,
  BASELINE_OFFSET,
  MAX_STRIKE_ANGLE,
  PIECE_R,
  POCKETS,
  STRIKER_R,
  boardToLocalPoint,
  findNearestFreeStrikerX,
  isStrikerPlacementFree,
  localToBoardPoint,
  seatToSide,
  simulateShot,
  type BoardPiece,
  type PieceKind,
  type Side,
} from './physics';

/** Simulated steps (1/240 s each) a decision may start new shots within. */
export const STEP_BUDGET: Record<BotLevel, number> = { easy: 0, normal: 6000, hard: 26000 };
/** How far off, at most, the hand is: aim in radians, strength as a share of full power. */
const HAND: Record<BotLevel, { angle: number; power: number }> = {
  easy: { angle: 0.07, power: 0.12 },
  normal: { angle: 0.028, power: 0.06 },
  hard: { angle: 0.004, power: 0.015 },
};

interface Shot {
  x: number;
  angle: number;
  power: number;
  /** How promising it looks before trying it out. */
  geo: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const colorOf = (seat: Seat): PieceKind => (seat % 2 === 0 ? 'white' : 'black');

/** 1 = nothing in the way from A to B for a body of radius `rad`; less for each piece in the way. */
function clearance(ax: number, ay: number, bx: number, by: number, rad: number, pieces: readonly BoardPiece[], ignoreId: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  if (len2 < 1e-8) return 1;
  const reach = rad + PIECE_R * 0.92;
  let blockers = 0;
  for (const p of pieces) {
    if (p.pocketed || p.id === ignoreId) continue;
    const t = ((p.x - ax) * vx + (p.y - ay) * vy) / len2;
    if (t <= 0.02 || t >= 0.98) continue;
    const dx = p.x - ax - vx * t;
    const dy = p.y - ay - vy * t;
    if (dx * dx + dy * dy < reach * reach) blockers++;
  }
  return Math.max(0, 1 - blockers * 0.45);
}

/** Free places for the striker, evenly spread along the base line. */
function places(pieces: readonly BoardPiece[], side: Side, count: number): number[] {
  const xs: number[] = [];
  for (let i = 0; i < count; i++) {
    const x = BASELINE_MIN + (i / (count - 1)) * (BASELINE_MAX - BASELINE_MIN);
    if (isStrikerPlacementFree(pieces, x, side)) xs.push(x);
  }
  if (xs.length === 0) {
    const x = findNearestFreeStrikerX(pieces, side, 0.5);
    if (x !== null) xs.push(x);
  }
  return xs;
}

/** Aim from a place on the base line at a point of the board; null if that is too far sideways or behind. */
function aim(x: number, tx: number, ty: number, side: Side): { angle: number; dist: number } | null {
  const t = boardToLocalPoint(tx, ty, side);
  const dx = t.x - x;
  const dy = t.y - (1 - BASELINE_OFFSET);
  const angle = Math.atan2(dx, -dy);
  return Math.abs(angle) > MAX_STRIKE_ANGLE ? null : { angle, dist: Math.hypot(dx, dy) };
}

const LO = STRIKER_R;
const HI = 1 - STRIKER_R;
/** The point mirrored in each cushion: aiming there brings the striker to it off that cushion. */
const mirrors = (x: number, y: number): [number, number][] => [
  [2 * LO - x, y],
  [2 * HI - x, y],
  [x, 2 * LO - y],
  [x, 2 * HI - y],
];
const three = (xs: number[]): number[] => [...new Set([xs[0]!, xs[xs.length >> 1]!, xs[xs.length - 1]!])];

function findShots(s: CarromState, seat: Seat, xs: number[], cushions: boolean): Shot[] {
  const side = seatToSide(seat, s.names.length);
  const mine = colorOf(seat);
  const own = s.pieces.filter((p) => !p.pocketed && p.kind === mine);
  const queen = s.queenState === 'on-board' ? s.pieces.find((p) => p.kind === 'queen' && !p.pocketed) : undefined;
  const targets = queen ? [...own, queen] : own;
  const shots: Shot[] = [];
  const contact = PIECE_R + STRIKER_R;

  for (const t of targets) {
    // The last piece only counts once the queen is covered
    const useless = t !== queen && own.length === 1 && queen !== undefined;
    const bonus = useless ? -3.5 : t === queen && own.length <= 5 ? 1.2 : 0;
    for (const pk of POCKETS) {
      const dTP = Math.hypot(pk.x - t.x, pk.y - t.y);
      const ux = (pk.x - t.x) / dTP;
      const uy = (pk.y - t.y) / dTP;
      const gx = t.x - ux * contact;
      const gy = t.y - uy * contact;
      if (gx < LO || gx > HI || gy < LO || gy > HI) continue;
      const wayIn = clearance(t.x, t.y, pk.x, pk.y, PIECE_R, s.pieces, t.id);
      for (const x of xs) {
        const from = localToBoardPoint(x, 1 - BASELINE_OFFSET, side);
        const a = aim(x, gx, gy, side);
        if (!a || a.dist < 1e-4) continue;
        const cut = ((gx - from.x) * ux + (gy - from.y) * uy) / a.dist;
        if (cut < 0.22) continue;
        const wayThere = clearance(from.x, from.y, gx, gy, STRIKER_R, s.pieces, t.id);
        const far = clamp((a.dist + dTP) / 2.2, 0, 0.85);
        shots.push({
          x,
          angle: a.angle,
          power: clamp(0.32 + (a.dist + dTP) * 0.36 + (1 - cut) * 0.22, 0.28, 0.96),
          geo: cut * 3 + wayThere * 2.5 + wayIn * 2.5 + (1 - far) * 1.2 + bonus,
        });
      }
      if (!cushions) continue;
      for (const [mx, my] of mirrors(gx, gy)) {
        for (const x of three(xs)) {
          const a = aim(x, mx, my, side);
          if (a) shots.push({ x, angle: a.angle, power: clamp(0.65 + a.dist * 0.2, 0.6, 0.98), geo: 1.6 - clamp(a.dist / 2.5, 0, 1.2) + bonus });
        }
      }
    }
    // Straight at it: opens up a crowd, as on the first shot
    for (const x of three(xs)) {
      const a = aim(x, t.x, t.y, side);
      if (a) shots.push({ x, angle: a.angle, power: own.length >= 8 ? 0.95 : clamp(0.55 + a.dist * 0.25, 0.45, 0.9), geo: own.length >= 8 ? 5 : 0.9 - clamp(a.dist / 2.5, 0, 0.7) });
    }
  }
  return shots.sort((a, b) => b.geo - a.geo);
}

/** Ways just to touch a piece of ours, for when nothing better works (pieces behind the base line, on a cushion). */
function findTouches(s: CarromState, seat: Seat, xs: number[]): Shot[] {
  const side = seatToSide(seat, s.names.length);
  const mine = colorOf(seat);
  const shots: Shot[] = [];
  for (const t of s.pieces) {
    if (t.pocketed || (t.kind !== mine && t.kind !== 'queen')) continue;
    for (let k = 0; k < 12; k++) {
      const dx = Math.cos((k / 6) * Math.PI);
      const dy = Math.sin((k / 6) * Math.PI);
      const gx = t.x + dx * (PIECE_R + STRIKER_R);
      const gy = t.y + dy * (PIECE_R + STRIKER_R);
      if (gx < LO || gx > HI || gy < LO || gy > HI) continue;
      // Struck here, the piece runs along (-dx, -dy): best if that is towards a pocket
      let geo = -9;
      for (const pk of POCKETS) {
        const d = Math.hypot(pk.x - t.x, pk.y - t.y);
        geo = Math.max(geo, (-dx * (pk.x - t.x) - dy * (pk.y - t.y)) / d - d * 0.3);
      }
      for (const x of xs) {
        const a = aim(x, gx, gy, side);
        if (a) shots.push({ x, angle: a.angle, power: clamp(0.5 + a.dist * 0.3, 0.45, 0.95), geo });
      }
      for (const [mx, my] of mirrors(gx, gy)) {
        for (const x of three(xs)) {
          const a = aim(x, mx, my, side);
          if (a) shots.push({ x, angle: a.angle, power: 0.85, geo: geo - 0.4 });
        }
      }
    }
  }
  return shots.sort((a, b) => b.geo - a.geo);
}

/** How easy a resting piece is to sink: near a pocket and off the cushions. */
function ease(p: BoardPiece): number {
  let d = 9;
  for (const pk of POCKETS) d = Math.min(d, Math.hypot(p.x - pk.x, p.y - pk.y));
  return Math.max(0, 0.75 - d) * 14 + Math.min(0.06, p.x - PIECE_R, 1 - PIECE_R - p.x, p.y - PIECE_R, 1 - PIECE_R - p.y) * 60;
}

/** What a shot is worth to `seat`, by the rules of the game itself. */
function worth(before: CarromState, after: CarromState, seat: Seat, moved: boolean): number {
  const team = (seat % 2) as 0 | 1;
  const ls = after.lastShot!;
  if (ls.boardWonBy !== null) return (ls.boardWonBy === team ? 1 : -1) * (2000 + ls.boardPoints * 20);
  const mine = colorOf(seat);
  let v = ls.continueTurn ? 60 : 0;
  for (let i = 0; i < after.pieces.length; i++) {
    const p = after.pieces[i]!;
    if (p.pocketed || p.kind === 'queen') continue;
    v += p.kind === mine ? ease(p) - 100 : 75 - ease(p) * 0.5;
  }
  if (after.queenState !== 'on-board') v += (after.queenHolder === team ? 1 : -1) * (after.queenState === 'covered' ? 160 : 70);
  v -= (after.owed[team] - before.owed[team]) * 90;
  return moved ? v : v - 45;
}

/** Decide a shot. `steps` is how much was simulated for it. */
export function think(s: CarromState, seat: Seat, level: BotLevel, rng: Rng): { action: CarromAction; steps: number } | null {
  if (s.over || s.turn !== seat) return null;
  const side = seatToSide(seat, s.names.length);
  const xs = places(s.pieces, side, level === 'hard' ? 9 : 7);
  if (xs.length === 0) return null;
  const budget = STEP_BUDGET[level];
  let steps = 0;
  const mine = colorOf(seat);

  const tryOut = (q: Shot): { value: number; moved: boolean } => {
    const strike = { x: q.x, angle: clamp(q.angle, -MAX_STRIKE_ANGLE, MAX_STRIKE_ANGLE), power: clamp(q.power, 0.18, 0.98) };
    const sim = simulateShot(s.pieces, strike, side);
    steps += sim.steps;
    const moved = sim.pieces.some((p, i) => {
      const b = s.pieces[i]!;
      return !b.pocketed && (b.kind === mine || b.kind === 'queen') && (p.pocketed || Math.hypot(p.x - b.x, p.y - b.y) > 0.004);
    });
    return { value: worth(s, settleShot(s, strike, sim), seat, moved) + q.geo * 0.5, moved };
  };

  const shots = findShots(s, seat, xs, level === 'hard');
  let pick: Shot = shots[0] ?? { x: xs[xs.length >> 1]!, angle: 0, power: 0.88, geo: 0 };
  if (level === 'easy') {
    const plain = shots.length ? shots : findTouches(s, seat, xs);
    if (plain.length) pick = plain[rng.int(Math.min(6, plain.length))]!;
  } else {
    const tried: { q: Shot; value: number; moved: boolean }[] = [];
    // Hard keeps part of its thinking for a second look at the best ones
    const first = level === 'hard' ? budget * 0.5 : budget;
    for (const q of shots) {
      if (steps >= first) break;
      tried.push({ q, ...tryOut(q) });
    }
    if (!tried.some((t) => t.moved)) {
      for (const q of findTouches(s, seat, xs)) {
        if (steps >= first * 1.6) break;
        const t = { q, ...tryOut(q) };
        tried.push(t);
        if (t.moved && level === 'normal') break;
      }
    }
    tried.sort((a, b) => b.value - a.value);
    if (level === 'hard') {
      // Other strengths for the front runners, then the average of near misses, so luck in one exact line does not count
      for (const t of tried.slice(0, 5)) {
        for (const k of [0.78, 1.25]) {
          if (steps >= budget * 0.72) break;
          const q = { ...t.q, power: clamp(t.q.power * k, 0.22, 0.98) };
          tried.push({ q, ...tryOut(q) });
        }
      }
      tried.sort((a, b) => b.value - a.value);
      let best = -Infinity;
      for (const t of tried.slice(0, 8)) {
        if (best > -Infinity && steps >= budget) break;
        let sum = t.value;
        for (const off of [-1, 1]) sum += tryOut({ ...t.q, angle: t.q.angle + off * HAND.hard.angle * 0.7, power: t.q.power * (1 - off * 0.01) }).value;
        if (sum > best) {
          best = sum;
          pick = t.q;
        }
      }
    } else if (tried.length) pick = tried[0]!.q;
  }

  const hand = HAND[level];
  const off = () => rng.next() * 2 - 1;
  const angle = clamp(pick.angle + off() * hand.angle, -MAX_STRIKE_ANGLE, MAX_STRIKE_ANGLE);
  const power = clamp(pick.power + off() * hand.power, 0.18, 0.98);
  return { action: { t: 'strike', x: pick.x, angle, power }, steps };
}

export function botMove(s: CarromState, seat: Seat, level: BotLevel, rng: Rng): CarromAction | null {
  return think(s, seat, level, rng)?.action ?? null;
}
