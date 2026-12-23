/**
 * Ludo: pure, deterministic game engine (see src/games/types.ts and PLAN.md).
 * All 12 host-configurable house rules are enforced here.
 */
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj, pick } from '../util';
import {
  progressToCell,
  progressToTrack,
  SAFE_TRACK_SET,
  seatColors,
  START_TRACK_INDICES,
  type LudoCell,
} from './board';
import { botMove } from './bot';

export const AUTO_MOVE_DELAY_MS = 750;

export interface LudoSettings {
  /** Tokens leave the yard on a 6 only, or on 1 or 6. */
  openOn: '6' | '1or6';
  /** Rolling a 6 grants another roll. */
  sixAgain: boolean;
  /** Three 6s in a row forfeit the turn (and the third move is not made). */
  threeSixes: boolean;
  /** Capturing an opponent token grants another roll. */
  captureBonus: boolean;
  /** Moving a token into the centre home grants another roll. */
  homeBonus: boolean;
  /** Star and start squares are safe from capture. */
  safeSquares: boolean;
  /** A player cannot enter their home column until they have made at least one capture. */
  mustCaptureToEnterHome: boolean;
  /** Two tokens of the same colour on a shared-track square block opponents from passing or landing. */
  blocks: boolean;
  /** A token needs the exact roll to enter the centre home. */
  exactHome: boolean;
  /** Number of tokens per player (2 for quick game, 4 for classic). */
  tokens: 2 | 4;
  /** End when the first player gets all tokens home, or play on to rank everyone. */
  finish: 'first' | 'all';
  /** Auto-play the only legal move after a short tick so the game flows. */
  autoMove: boolean;
}

export const DEFAULT_SETTINGS: LudoSettings = {
  openOn: '6',
  sixAgain: true,
  threeSixes: true,
  captureBonus: true,
  homeBonus: true,
  safeSquares: true,
  mustCaptureToEnterHome: false,
  blocks: false,
  exactHome: true,
  tokens: 4,
  finish: 'first',
  autoMove: true,
};

export function parseSettings(x: unknown): LudoSettings {
  const o = isObj(x) ? x : {};
  const tokensRaw = o.tokens === 2 ? 2 : o.tokens === 4 ? 4 : DEFAULT_SETTINGS.tokens;
  return {
    openOn: pick(o.openOn, ['6', '1or6'] as const, DEFAULT_SETTINGS.openOn),
    sixAgain: bool(o.sixAgain, DEFAULT_SETTINGS.sixAgain),
    threeSixes: bool(o.threeSixes, DEFAULT_SETTINGS.threeSixes),
    captureBonus: bool(o.captureBonus, DEFAULT_SETTINGS.captureBonus),
    homeBonus: bool(o.homeBonus, DEFAULT_SETTINGS.homeBonus),
    safeSquares: bool(o.safeSquares, DEFAULT_SETTINGS.safeSquares),
    mustCaptureToEnterHome: bool(o.mustCaptureToEnterHome, DEFAULT_SETTINGS.mustCaptureToEnterHome),
    blocks: bool(o.blocks, DEFAULT_SETTINGS.blocks),
    exactHome: bool(o.exactHome, DEFAULT_SETTINGS.exactHome),
    tokens: tokensRaw,
    finish: pick(o.finish, ['first', 'all'] as const, DEFAULT_SETTINGS.finish),
    autoMove: bool(o.autoMove, DEFAULT_SETTINGS.autoMove),
  };
}

export interface LudoCaptured {
  seat: Seat;
  token: number;
  cell?: LudoCell;
}

export interface LudoLastMove {
  seat: Seat;
  token: number;
  roll: number;
  from: number;
  to: number;
  path: LudoCell[];
  captured?: { seat: Seat; token: number };
  extraCaptured?: { seat: Seat; token: number }[];
  reachedHome: boolean;
  extraTurn: boolean;
}

export interface LudoLastRoll {
  seat: Seat;
  roll: number;
  bustedSixes: boolean;
  noMove: boolean;
}

export interface LudoState {
  names: string[];
  colors: number[];
  /** Per-seat token progress: 0 = yard, 1..52 = shared track, 53..57 = home column, 58 = centre home. */
  tokens: number[][];
  captures: number[];
  /** Sixes thrown by each seat, for the results. */
  sixes: number[];
  turn: Seat;
  phase: 'roll' | 'move';
  currentRoll: number | null;
  rollAt: number;
  sixStreak: number;
  finished: Seat[];
  lastRoll: LudoLastRoll | null;
  lastMove: LudoLastMove | null;
  rollSeq: number;
  moveSeq: number;
  over: boolean;
  settings: LudoSettings;
  rng: number;
}

export type LudoAction = { t: 'roll' } | { t: 'move'; token: number };

export type LudoView = Omit<LudoState, 'rng' | 'rollAt'>;

export function init(players: PlayerInfo[], st: LudoSettings, seed: number, now = 0): LudoState {
  const settings = parseSettings(st);
  const colors = seatColors(players.length);
  return {
    names: players.map((p) => p.name),
    colors,
    tokens: players.map(() => Array.from({ length: settings.tokens }, () => 0)),
    captures: players.map(() => 0),
    sixes: players.map(() => 0),
    turn: 0,
    phase: 'roll',
    currentRoll: null,
    rollAt: now,
    sixStreak: 0,
    finished: [],
    lastRoll: null,
    lastMove: null,
    rollSeq: 0,
    moveSeq: 0,
    over: false,
    settings,
    rng: makeRng(seed).state(),
  };
}

function nextActiveSeat(current: Seat, n: number, finished: readonly Seat[]): Seat {
  for (let i = 1; i <= n; i++) {
    const s = (current + i) % n;
    if (!finished.includes(s)) return s;
  }
  return current;
}

/** Advance a single step along the board (`pos` in 1..57). */
export function advanceOneStep(pos: number, canEnterHome: boolean): number {
  if (pos === 51) return canEnterHome ? 53 : 52;
  if (pos === 52) return 1;
  return pos + 1;
}

/** True if any opponent has 2 or more tokens on shared-track square `trackSq` (0..51). */
export function hasOpponentBlock(
  tokens: readonly (readonly number[])[],
  colors: readonly number[],
  seat: Seat,
  trackSq: number,
): boolean {
  for (let o = 0; o < tokens.length; o++) {
    if (o === seat) continue;
    const oColor = colors[o]!;
    let count = 0;
    for (const p of tokens[o]!) {
      if (p >= 1 && p <= 52 && progressToTrack(oColor, p) === trackSq) {
        count++;
        if (count >= 2) return true;
      }
    }
  }
  return false;
}

/** True if `trackSq` (0..51) is protected from capture under current settings. */
export function isTrackSquareSafe(settings: LudoSettings, trackSq: number): boolean {
  return settings.safeSquares && SAFE_TRACK_SET.has(trackSq);
}

export interface ComputedMove {
  from: number;
  to: number;
  path: LudoCell[];
  captured: { seat: Seat; token: number }[];
}

/** Compute the outcome of moving `seat`'s `tokenIdx` by `roll` (1..6), or null if illegal. */
export function computeMove(
  s: Pick<LudoState, 'tokens' | 'colors' | 'captures' | 'settings'>,
  seat: Seat,
  tokenIdx: number,
  roll: number,
): ComputedMove | null {
  const myTokens = s.tokens[seat];
  if (!myTokens || tokenIdx < 0 || tokenIdx >= myTokens.length) return null;
  if (!isInt(roll, 1, 6)) return null;
  const from = myTokens[tokenIdx]!;
  const color = s.colors[seat]!;

  if (from === 58) return null;

  const findCaptures = (trackSq: number): { seat: Seat; token: number }[] => {
    if (isTrackSquareSafe(s.settings, trackSq)) return [];
    const caps: { seat: Seat; token: number }[] = [];
    for (let o = 0; o < s.tokens.length; o++) {
      if (o === seat) continue;
      const oColor = s.colors[o]!;
      const oToks = s.tokens[o]!;
      for (let ti = 0; ti < oToks.length; ti++) {
        const p = oToks[ti]!;
        if (p >= 1 && p <= 52 && progressToTrack(oColor, p) === trackSq) {
          caps.push({ seat: o, token: ti });
        }
      }
    }
    return caps;
  };

  if (from === 0) {
    const canOpen = s.settings.openOn === '1or6' ? roll === 1 || roll === 6 : roll === 6;
    if (!canOpen) return null;
    const startTrack = START_TRACK_INDICES[color]!;
    if (s.settings.blocks && hasOpponentBlock(s.tokens, s.colors, seat, startTrack)) return null;
    return {
      from,
      to: 1,
      path: [progressToCell(color, 1)],
      captured: findCaptures(startTrack),
    };
  }

  if (from >= 53) {
    const rem = 58 - from;
    if (roll > rem && s.settings.exactHome) return null;
    const steps = Math.min(roll, rem);
    const path: LudoCell[] = [];
    let cur = from;
    for (let i = 0; i < steps; i++) {
      cur++;
      path.push(progressToCell(color, cur));
    }
    return { from, to: cur, path, captured: [] };
  }

  // On shared track (1..52)
  const canEnterHome = !s.settings.mustCaptureToEnterHome || s.captures[seat]! > 0;
  let cur = from;
  const path: LudoCell[] = [];
  for (let i = 0; i < roll; i++) {
    cur = advanceOneStep(cur, canEnterHome);
    if (cur <= 52) {
      const trackSq = progressToTrack(color, cur);
      if (s.settings.blocks && hasOpponentBlock(s.tokens, s.colors, seat, trackSq)) {
        return null;
      }
    }
    path.push(progressToCell(color, cur));
  }

  const captured = cur <= 52 ? findCaptures(progressToTrack(color, cur)) : [];
  return { from, to: cur, path, captured };
}

/** Return token indices (0..tokens-1) that can legally move for `seat` given `roll`. */
export function legalTokensFor(
  s: Pick<LudoState, 'tokens' | 'colors' | 'captures' | 'settings'>,
  seat: Seat,
  roll: number,
): number[] {
  const nTok = s.tokens[seat]?.length ?? 0;
  const out: number[] = [];
  for (let i = 0; i < nTok; i++) {
    if (computeMove(s, seat, i, roll) !== null) out.push(i);
  }
  return out;
}

/** Return token indices currently legal to move in `s` (empty unless `phase === 'move'`). */
export function legalTokens(s: Pick<LudoState, 'tokens' | 'colors' | 'captures' | 'settings' | 'turn' | 'phase' | 'currentRoll' | 'over'>): number[] {
  if (s.over || s.phase !== 'move' || s.currentRoll === null) return [];
  return legalTokensFor(s, s.turn, s.currentRoll);
}

/** The moves that differ: toys on the same square (or all in the yard) are one choice, not several. */
export function choices(s: Parameters<typeof legalTokens>[0]): number[] {
  const seen = new Set<number>();
  return legalTokens(s).filter((t) => {
    const pos = s.tokens[s.turn]![t]!;
    return !seen.has(pos) && !!seen.add(pos);
  });
}

/** Apply a die roll for `seat`. Returns null if illegal or out of turn. */
export function rollDice(s: LudoState, seat: Seat, now = 0): LudoState | null {
  const n = s.names.length;
  if (s.over || s.phase !== 'roll' || seat !== s.turn || seat < 0 || seat >= n) return null;
  if (s.finished.includes(seat)) return null;

  const rng = makeRng(s.rng);
  const roll = 1 + rng.int(6);
  const sixes = roll === 6 ? s.sixes.map((k, i) => (i === seat ? k + 1 : k)) : s.sixes;

  // Three 6s in a row forfeit the turn without making the third move.
  if (s.settings.sixAgain && s.settings.threeSixes && roll === 6 && s.sixStreak >= 2) {
    const nextTurn = nextActiveSeat(seat, n, s.finished);
    return {
      ...s,
      turn: nextTurn,
      phase: 'roll',
      currentRoll: null,
      rollAt: now,
      sixStreak: 0,
      lastRoll: { seat, roll, bustedSixes: true, noMove: false },
      rollSeq: s.rollSeq + 1,
      sixes,
      rng: rng.state(),
    };
  }

  const legal = legalTokensFor(s, seat, roll);
  if (legal.length === 0) {
    const nextTurn = nextActiveSeat(seat, n, s.finished);
    return {
      ...s,
      turn: nextTurn,
      phase: 'roll',
      currentRoll: null,
      rollAt: now,
      sixStreak: 0,
      lastRoll: { seat, roll, bustedSixes: false, noMove: true },
      rollSeq: s.rollSeq + 1,
      sixes,
      rng: rng.state(),
    };
  }

  return {
    ...s,
    phase: 'move',
    currentRoll: roll,
    rollAt: now,
    lastRoll: { seat, roll, bustedSixes: false, noMove: false },
    rollSeq: s.rollSeq + 1,
    sixes,
    rng: rng.state(),
  };
}

/** Apply a token move for `seat`. Returns null if illegal or out of turn. */
export function moveToken(s: LudoState, seat: Seat, tokenIdx: number, now = 0): LudoState | null {
  const n = s.names.length;
  if (s.over || s.phase !== 'move' || s.currentRoll === null || seat !== s.turn || seat < 0 || seat >= n) return null;
  if (s.finished.includes(seat)) return null;

  const roll = s.currentRoll;
  const move = computeMove(s, seat, tokenIdx, roll);
  if (!move) return null;

  const tokens = s.tokens.map((arr) => arr.slice());
  const captures = s.captures.slice();
  const finished = s.finished.slice();

  tokens[seat]![tokenIdx] = move.to;
  for (const cap of move.captured) {
    tokens[cap.seat]![cap.token] = 0;
  }
  if (move.captured.length > 0) {
    captures[seat] = captures[seat]! + move.captured.length;
  }

  const reachedHome = move.to === 58;
  const seatFinished = tokens[seat]!.every((p) => p === 58);
  let over = false;
  if (seatFinished) {
    finished.push(seat);
    if (s.settings.finish === 'first' || finished.length >= n - 1) {
      over = true;
    }
  }

  const rolledSix = roll === 6 && s.settings.sixAgain;
  const gotCaptureBonus = move.captured.length > 0 && s.settings.captureBonus;
  const gotHomeBonus = reachedHome && s.settings.homeBonus;
  const extraTurn = !over && !seatFinished && (rolledSix || gotCaptureBonus || gotHomeBonus);

  const nextTurn = over ? seat : extraTurn ? seat : nextActiveSeat(seat, n, finished);
  const sixStreak = !over && !seatFinished && extraTurn && rolledSix ? s.sixStreak + 1 : 0;

  const lastMove: LudoLastMove = {
    seat,
    token: tokenIdx,
    roll,
    from: move.from,
    to: move.to,
    path: move.path,
    ...(move.captured.length > 0 ? { captured: move.captured[0]! } : {}),
    ...(move.captured.length > 1 ? { extraCaptured: move.captured.slice(1) } : {}),
    reachedHome,
    extraTurn,
  };

  return {
    ...s,
    tokens,
    captures,
    turn: nextTurn,
    phase: 'roll',
    currentRoll: null,
    rollAt: now,
    sixStreak,
    finished,
    lastMove,
    moveSeq: s.moveSeq + 1,
    over,
  };
}

export function applyAction(s: LudoState, seat: Seat, a: LudoAction, now: number): LudoState | null {
  if (a.t === 'roll') return rollDice(s, seat, now);
  return moveToken(s, seat, a.token, now);
}

export function tick(s: LudoState, now: number): LudoState | null {
  if (s.over || s.phase !== 'move' || !s.settings.autoMove || s.currentRoll === null) return null;
  const legal = choices(s);
  if (legal.length !== 1) return null;
  if (now - s.rollAt < AUTO_MOVE_DELAY_MS) return null;
  return moveToken(s, s.turn, legal[0]!, now);
}

export function view(s: LudoState): LudoView {
  return {
    names: s.names,
    colors: s.colors,
    tokens: s.tokens,
    captures: s.captures,
    sixes: s.sixes,
    turn: s.turn,
    phase: s.phase,
    currentRoll: s.currentRoll,
    sixStreak: s.sixStreak,
    finished: s.finished,
    lastRoll: s.lastRoll,
    lastMove: s.lastMove,
    rollSeq: s.rollSeq,
    moveSeq: s.moveSeq,
    over: s.over,
    settings: s.settings,
  };
}

function isValidCell(c: unknown): c is LudoCell {
  return isObj(c) && isInt(c.col, 0, 14) && isInt(c.row, 0, 14);
}

export function parseView(x: unknown): LudoView | null {
  if (!isObj(x)) return null;
  const {
    names,
    colors,
    tokens,
    captures,
    sixes,
    turn,
    phase,
    currentRoll,
    sixStreak,
    finished,
    lastRoll,
    lastMove,
    rollSeq,
    moveSeq,
    over,
    settings,
  } = x;

  if (!Array.isArray(names) || names.length < 2 || names.length > 4) return null;
  if (!names.every((nm) => typeof nm === 'string' && nm.length <= 40)) return null;
  const n = names.length;

  if (!isIntArray(colors, n, 0, 3) || new Set(colors).size !== n) return null;

  if (!isObj(settings)) return null;
  if (settings.openOn !== '6' && settings.openOn !== '1or6') return null;
  if (settings.tokens !== 2 && settings.tokens !== 4) return null;
  if (settings.finish !== 'first' && settings.finish !== 'all') return null;
  if (
    typeof settings.sixAgain !== 'boolean' ||
    typeof settings.threeSixes !== 'boolean' ||
    typeof settings.captureBonus !== 'boolean' ||
    typeof settings.homeBonus !== 'boolean' ||
    typeof settings.safeSquares !== 'boolean' ||
    typeof settings.mustCaptureToEnterHome !== 'boolean' ||
    typeof settings.blocks !== 'boolean' ||
    typeof settings.exactHome !== 'boolean' ||
    typeof settings.autoMove !== 'boolean'
  ) {
    return null;
  }
  const nTok = settings.tokens;

  if (!Array.isArray(tokens) || tokens.length !== n) return null;
  if (!tokens.every((arr) => isIntArray(arr, nTok, 0, 58))) return null;
  if (!isIntArray(captures, n, 0, 1e6) || !isIntArray(sixes, n, 0, 1e7)) return null;
  if (!isInt(turn, 0, n - 1)) return null;
  if (phase !== 'roll' && phase !== 'move') return null;
  if (phase === 'roll' && currentRoll !== null) return null;
  if (phase === 'move' && !isInt(currentRoll, 1, 6)) return null;
  if (!isInt(sixStreak, 0, 100)) return null;
  if (!isIntArray(finished, null, 0, n - 1) || finished.length > n || new Set(finished).size !== finished.length) return null;
  if (!isInt(rollSeq, 0, 1e7) || !isInt(moveSeq, 0, 1e7) || typeof over !== 'boolean') return null;
  if (over && finished.length === 0) return null;

  if (lastRoll !== null) {
    if (!isObj(lastRoll)) return null;
    if (!isInt(lastRoll.seat, 0, n - 1) || !isInt(lastRoll.roll, 1, 6)) return null;
    if (typeof lastRoll.bustedSixes !== 'boolean' || typeof lastRoll.noMove !== 'boolean') return null;
  }

  if (lastMove !== null) {
    if (!isObj(lastMove)) return null;
    if (!isInt(lastMove.seat, 0, n - 1) || !isInt(lastMove.token, 0, nTok - 1)) return null;
    if (!isInt(lastMove.roll, 1, 6) || !isInt(lastMove.from, 0, 58) || !isInt(lastMove.to, 0, 58)) return null;
    if (!Array.isArray(lastMove.path) || lastMove.path.length < 1 || lastMove.path.length > 6) return null;
    if (!lastMove.path.every(isValidCell)) return null;
    if (lastMove.captured !== undefined) {
      if (!isObj(lastMove.captured) || !isInt(lastMove.captured.seat, 0, n - 1) || !isInt(lastMove.captured.token, 0, nTok - 1)) {
        return null;
      }
    }
    if (lastMove.extraCaptured !== undefined) {
      if (!Array.isArray(lastMove.extraCaptured) || lastMove.extraCaptured.length > 3) return null;
      for (const c of lastMove.extraCaptured) {
        if (!isObj(c) || !isInt(c.seat, 0, n - 1) || !isInt(c.token, 0, nTok - 1)) return null;
      }
    }
    if (typeof lastMove.reachedHome !== 'boolean' || typeof lastMove.extraTurn !== 'boolean') return null;
  }

  return x as unknown as LudoView;
}

const ordinal = (k: number): string => (k === 1 ? '1st' : k === 2 ? '2nd' : k === 3 ? '3rd' : `${k}th`);

export function summary(v: LudoView): ViewSummary {
  const n = v.names.length;
  const nTok = v.settings.tokens;
  const scores = v.tokens.map((arr, s) => {
    const rank = v.finished.indexOf(s);
    if (rank >= 0) return ordinal(rank + 1);
    const home = arr.filter((p) => p === 58).length;
    return `${home}/${nTok}`;
  });

  let status: string | undefined;
  if (v.phase === 'move' && v.currentRoll !== null) {
    status = `${v.names[v.turn] ?? '?'} rolled ${v.currentRoll}${choices(v).length > 1 ? ' · choosing a toy' : ''}`;
  } else if (v.lastRoll?.bustedSixes) {
    status = `${v.names[v.lastRoll.seat] ?? '?'} rolled three 6s · turn lost`;
  } else if (v.lastRoll?.noMove) {
    status = `${v.names[v.lastRoll.seat] ?? '?'} rolled ${v.lastRoll.roll} · no move`;
  } else if (v.lastMove) {
    const m = v.lastMove;
    const who = v.names[m.seat] ?? '?';
    if (m.captured) {
      const vic = v.names[m.captured.seat] ?? '?';
      status = `${who} rolled ${m.roll} · caught ${vic}!`;
    } else if (m.reachedHome) {
      status = `${who} rolled ${m.roll} · home!`;
    } else if (m.from === 0) {
      status = `${who} rolled ${m.roll} · out of the yard`;
    } else {
      status = `${who} rolled ${m.roll}`;
    }
    if (m.extraTurn && !v.over) status += ' · roll again!';
  }

  if (!v.over) {
    return { toAct: [v.turn], scores, status, outcome: null };
  }

  const winner = v.finished[0]!;
  let text: string;
  if (v.settings.finish === 'all' && n > 2) {
    const rest = Array.from({ length: n }, (_, i) => i).filter((i) => !v.finished.includes(i));
    const order = [...v.finished, ...rest];
    text = order.map((s, idx) => `${ordinal(idx + 1)} ${v.names[s]}`).join(' · ');
  } else {
    text = `Home in ${v.rollSeq} rolls`;
  }

  return {
    toAct: [],
    scores,
    status,
    outcome: { winners: [winner], text },
  };
}

export const engine: GameEngine<LudoState, LudoAction, LudoView, LudoSettings> = {
  init: (players, st, seed, now) => init(players, st, seed, now),
  parseAction(x) {
    if (!isObj(x)) return null;
    if (x.t === 'roll') return { t: 'roll' };
    if (x.t === 'move' && isInt(x.token, 0, 3)) return { t: 'move', token: x.token };
    return null;
  },
  apply: (s, seat, a, now) => applyAction(s, seat, a, now),
  tick,
  view: (s) => view(s),
  parseView,
  summary,
  bot: botMove,
  // Long enough for a roll or a walk to be seen before the next bot acts.
  botDelayMs: 1000,
};
