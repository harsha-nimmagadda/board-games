/**
 * Snakes & Ladders: the REFERENCE board game. Pure, deterministic engine (see src/games/types.ts and PLAN.md).
 * Roll the die, hop square-by-square toward 100, climb ladders, and watch out for snakes!
 */
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj, pick } from '../util';
import { CLASSIC_JUMPS, generateRandomBoard, isValidBoard, type SLJump } from './board';
import { botMove } from './bot';

export interface SLSettings {
  board: 'classic' | 'random';
  /** Must land exactly on 100 (else stay, or bounce back if bounceBack is on). */
  exactFinish: boolean;
  /** Rolling a 6 grants another roll; three 6s in a row loses the turn and resets to turn start. */
  sixAgain: boolean;
  /** With exactFinish, overshooting 100 bounces backwards instead of staying put. */
  bounceBack: boolean;
  /** Keep playing after the first player reaches 100 to rank everyone. */
  playToEnd: boolean;
}

export const DEFAULT_SETTINGS: SLSettings = {
  board: 'classic',
  exactFinish: true,
  sixAgain: true,
  bounceBack: false,
  playToEnd: false,
};

export function parseSettings(x: unknown): SLSettings {
  const o = isObj(x) ? x : {};
  return {
    board: pick(o.board, ['classic', 'random'] as const, DEFAULT_SETTINGS.board),
    exactFinish: bool(o.exactFinish, DEFAULT_SETTINGS.exactFinish),
    sixAgain: bool(o.sixAgain, DEFAULT_SETTINGS.sixAgain),
    bounceBack: bool(o.bounceBack, DEFAULT_SETTINGS.bounceBack),
    playToEnd: bool(o.playToEnd, DEFAULT_SETTINGS.playToEnd),
  };
}

export interface SLLastMove {
  seat: Seat;
  roll: number;
  from: number;
  /** Squares stepped through on the roll (ending at the square before any snake/ladder slide). */
  path: number[];
  via: 'snake' | 'ladder' | null;
  to: number;
  extraTurn: boolean;
  bustedSixes: boolean;
  overshot: boolean;
  finishedRank: number | null;
}

export interface SLState {
  names: string[];
  positions: number[];
  jumps: SLJump[];
  turn: Seat;
  turnStartPos: number;
  sixStreak: number;
  finished: Seat[];
  lastMove: SLLastMove | null;
  moves: number;
  over: boolean;
  settings: SLSettings;
  rng: number;
}

export type SLAction = { t: 'roll' };

export type SLView = Omit<SLState, 'rng'>;

export function init(players: PlayerInfo[], st: SLSettings, seed: number): SLState {
  const rng = makeRng(seed);
  const settings = parseSettings(st);
  const jumps = settings.board === 'random' ? generateRandomBoard(rng) : CLASSIC_JUMPS.map((j) => ({ ...j }));
  return {
    names: players.map((p) => p.name),
    positions: players.map(() => 0),
    jumps,
    turn: 0,
    turnStartPos: 0,
    sixStreak: 0,
    finished: [],
    lastMove: null,
    moves: 0,
    over: false,
    settings,
    rng: rng.state(),
  };
}

function nextActiveSeat(current: Seat, n: number, finished: readonly Seat[]): Seat {
  for (let i = 1; i <= n; i++) {
    const s = (current + i) % n;
    if (!finished.includes(s)) return s;
  }
  return current;
}

/** Apply a single die roll for `seat`. Returns null if illegal or out of turn. */
export function rollDice(s: SLState, seat: Seat): SLState | null {
  const n = s.positions.length;
  if (s.over || seat !== s.turn || seat < 0 || seat >= n) return null;
  if (s.finished.includes(seat)) return null;

  const rng = makeRng(s.rng);
  const roll = 1 + rng.int(6);
  const from = s.positions[seat]!;
  const positions = s.positions.slice();
  const finished = s.finished.slice();

  // Three consecutive 6s: lose the turn and return to where the turn began.
  if (s.settings.sixAgain && roll === 6 && s.sixStreak >= 2) {
    positions[seat] = s.turnStartPos;
    const nextTurn = nextActiveSeat(seat, n, finished);
    return {
      ...s,
      positions,
      turn: nextTurn,
      turnStartPos: positions[nextTurn]!,
      sixStreak: 0,
      lastMove: {
        seat,
        roll,
        from,
        path: [],
        via: null,
        to: s.turnStartPos,
        extraTurn: false,
        bustedSixes: true,
        overshot: false,
        finishedRank: null,
      },
      moves: s.moves + 1,
      rng: rng.state(),
    };
  }

  const raw = from + roll;
  const path: number[] = [];
  let landed = raw;
  let overshot = false;

  if (raw <= 100) {
    for (let sq = from + 1; sq <= raw; sq++) path.push(sq);
  } else if (!s.settings.exactFinish) {
    for (let sq = from + 1; sq <= 100; sq++) path.push(sq);
    landed = 100;
  } else if (s.settings.bounceBack) {
    for (let sq = from + 1; sq <= 100; sq++) path.push(sq);
    const excess = raw - 100;
    for (let sq = 99; sq >= 100 - excess; sq--) path.push(sq);
    landed = 100 - excess;
  } else {
    landed = from;
    overshot = true;
  }

  let via: 'snake' | 'ladder' | null = null;
  let to = landed;
  if (!overshot) {
    const jump = s.jumps.find((j) => j.from === landed);
    if (jump) {
      via = jump.to > jump.from ? 'ladder' : 'snake';
      to = jump.to;
    }
  }

  positions[seat] = to;

  let finishedRank: number | null = null;
  let over = false;
  if (to === 100) {
    finished.push(seat);
    finishedRank = finished.length;
    if (!s.settings.playToEnd || finished.length >= n - 1) {
      over = true;
    }
  }

  let turn = s.turn;
  let turnStartPos = s.turnStartPos;
  let sixStreak = 0;
  let extraTurn = false;

  if (!over) {
    if (to !== 100 && s.settings.sixAgain && roll === 6) {
      extraTurn = true;
      sixStreak = s.sixStreak + 1;
      turn = seat;
    } else {
      turn = nextActiveSeat(seat, n, finished);
      turnStartPos = positions[turn]!;
      sixStreak = 0;
    }
  }

  return {
    ...s,
    positions,
    finished,
    turn,
    turnStartPos,
    sixStreak,
    lastMove: {
      seat,
      roll,
      from,
      path,
      via,
      to,
      extraTurn,
      bustedSixes: false,
      overshot,
      finishedRank,
    },
    moves: s.moves + 1,
    over,
    rng: rng.state(),
  };
}

export function view(s: SLState): SLView {
  return {
    names: s.names,
    positions: s.positions,
    jumps: s.jumps,
    turn: s.turn,
    turnStartPos: s.turnStartPos,
    sixStreak: s.sixStreak,
    finished: s.finished,
    lastMove: s.lastMove,
    moves: s.moves,
    over: s.over,
    settings: s.settings,
  };
}

export function parseView(x: unknown): SLView | null {
  if (!isObj(x)) return null;
  const { names, positions, jumps, turn, turnStartPos, sixStreak, finished, lastMove, moves, over, settings } = x;
  if (!Array.isArray(names) || names.length < 2 || names.length > 6) return null;
  if (!names.every((nm) => typeof nm === 'string' && nm.length <= 40)) return null;
  const n = names.length;
  if (!isIntArray(positions, n, 0, 100)) return null;
  if (!Array.isArray(jumps) || jumps.length > 30) return null;
  for (const j of jumps) {
    if (!isObj(j) || !isInt(j.from, 2, 99) || !isInt(j.to, 2, 99) || j.from === j.to) return null;
  }
  if (!isValidBoard(jumps as SLJump[])) return null;
  if (!isInt(turn, 0, n - 1) || !isInt(turnStartPos, 0, 100) || !isInt(sixStreak, 0, 2)) return null;
  if (!isIntArray(finished, null, 0, n - 1) || finished.length > n || new Set(finished).size !== finished.length) return null;
  if (!isInt(moves, 0, 1e7) || typeof over !== 'boolean') return null;
  if (!isObj(settings)) return null;
  if (settings.board !== 'classic' && settings.board !== 'random') return null;
  if (
    typeof settings.exactFinish !== 'boolean' ||
    typeof settings.sixAgain !== 'boolean' ||
    typeof settings.bounceBack !== 'boolean' ||
    typeof settings.playToEnd !== 'boolean'
  ) {
    return null;
  }
  if (lastMove !== null) {
    if (!isObj(lastMove)) return null;
    if (!isInt(lastMove.seat, 0, n - 1) || !isInt(lastMove.roll, 1, 6)) return null;
    if (!isInt(lastMove.from, 0, 100) || !isInt(lastMove.to, 0, 100)) return null;
    if (!isIntArray(lastMove.path, null, 1, 100) || lastMove.path.length > 12) return null;
    if (lastMove.via !== null && lastMove.via !== 'snake' && lastMove.via !== 'ladder') return null;
    if (
      typeof lastMove.extraTurn !== 'boolean' ||
      typeof lastMove.bustedSixes !== 'boolean' ||
      typeof lastMove.overshot !== 'boolean'
    ) {
      return null;
    }
    if (lastMove.finishedRank !== null && !isInt(lastMove.finishedRank, 1, n)) return null;
  }
  return x as unknown as SLView;
}

const ordinal = (k: number): string => (k === 1 ? '1st' : k === 2 ? '2nd' : k === 3 ? '3rd' : `${k}th`);

export function summary(v: SLView): ViewSummary {
  const n = v.positions.length;
  const scores = v.positions.map((pos, s) => {
    const rank = v.finished.indexOf(s);
    if (rank >= 0) return ordinal(rank + 1);
    return pos === 0 ? 'Start' : pos;
  });

  let status: string | undefined;
  const m = v.lastMove;
  if (m) {
    const who = v.names[m.seat] ?? '?';
    if (m.bustedSixes) {
      status = `${who} rolled three 6s · back to ${m.to === 0 ? 'Start' : m.to}`;
    } else if (m.overshot) {
      status = `${who} rolled ${m.roll} · overshot 100`;
    } else if (m.via === 'ladder') {
      status = `${who} rolled ${m.roll} · ladder to ${m.to}!`;
    } else if (m.via === 'snake') {
      status = `${who} rolled ${m.roll} · snake to ${m.to}`;
    } else if (m.finishedRank !== null) {
      status = `${who} rolled ${m.roll} · reached 100!`;
    } else {
      status = `${who} rolled ${m.roll} · to ${m.to}`;
    }
    if (m.extraTurn && !v.over) status += ' · roll again!';
  }

  if (!v.over) {
    return { toAct: [v.turn], scores, status, outcome: null };
  }

  const winner = v.finished[0]!;
  let text: string;
  if (v.settings.playToEnd && n > 2) {
    const rest = Array.from({ length: n }, (_, i) => i).filter((i) => !v.finished.includes(i));
    const order = [...v.finished, ...rest];
    text = order.map((s, idx) => `${ordinal(idx + 1)} ${v.names[s]}`).join(' · ');
  } else {
    text = `${v.names[winner]} wins in ${v.moves} rolls`;
  }

  return {
    toAct: [],
    scores,
    status,
    outcome: { winners: [winner], text },
  };
}

export const engine: GameEngine<SLState, SLAction, SLView, SLSettings> = {
  init: (players, st, seed) => init(players, st, seed),
  parseAction(x) {
    if (!isObj(x) || x.t !== 'roll') return null;
    return { t: 'roll' };
  },
  apply: (s, seat) => rollDice(s, seat),
  view: (s) => view(s),
  parseView,
  summary,
  bot: botMove,
  botDelayMs: 700,
};
