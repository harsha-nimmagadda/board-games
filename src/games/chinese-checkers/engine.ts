/**
 * Chinese Checkers engine. Pure, deterministic (see src/games/types.ts and PLAN.md).
 * 121-hole six-pointed star; 2, 3, 4, or 6 players; step or jump-chain moves; anti-blocking rule; move cap.
 */
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj } from '../util';
import {
  canMove,
  initialDistanceSum,
  isHop,
  isLegalMovePath,
  NUM_HOLES,
  pointHoles,
  seatDistanceSum,
  seatStartPoints,
  targetStatus,
} from './board';
import { botMove } from './bot';

export interface CCSettings {
  /** Number of marbles per player: 10 (standard) or 6 (smaller points, quicker). */
  pieces: 10 | 6;
  /** Keep playing after 1st place finishes to rank everyone. */
  playToEnd: boolean;
}

export const DEFAULT_SETTINGS: CCSettings = {
  pieces: 10,
  playToEnd: false,
};

export function parseSettings(x: unknown): CCSettings {
  const o = isObj(x) ? x : {};
  return {
    pieces: o.pieces === 6 ? 6 : 10,
    playToEnd: bool(o.playToEnd, DEFAULT_SETTINGS.playToEnd),
  };
}

export interface CCLastMove {
  seat: Seat;
  /** Hole IDs `[from, ...landings]` (length >= 2). */
  path: number[];
  finishedRank: number | null;
}

export interface CCState {
  names: string[];
  /** Length 121: -1 = empty, 0..n-1 = seat occupying that hole. */
  board: number[];
  /** Starting point index (0..5) for each seat. */
  startPoints: number[];
  turn: Seat;
  finished: Seat[];
  lastMove: CCLastMove | null;
  moves: number;
  /** Moves made by each seat. */
  counts: number[];
  /** Each seat's longest chain of hops so far, as `[from, ...landings]`; empty before the first hop. */
  best: number[][];
  over: boolean;
  settings: CCSettings;
}

export type CCAction = { t: 'move'; path: number[] };

export type CCView = CCState;

export const MOVES_PER_SEAT_CAP = 200;

export function maxMovesFor(nPlayers: number): number {
  return MOVES_PER_SEAT_CAP * Math.max(2, nPlayers);
}

export function init(players: PlayerInfo[], st: CCSettings, _seed: number): CCState {
  const settings = parseSettings(st);
  const startPoints = seatStartPoints(players.length);
  const board = new Array<number>(NUM_HOLES).fill(-1);
  for (let s = 0; s < players.length; s++) {
    const holes = pointHoles(startPoints[s]!, settings.pieces);
    for (const h of holes) board[h] = s;
  }
  return {
    names: players.map((p) => p.name),
    board,
    startPoints,
    turn: 0,
    finished: [],
    lastMove: null,
    moves: 0,
    counts: players.map(() => 0),
    best: players.map(() => []),
    over: false,
    settings,
  };
}

/** The next seat still playing that has a move; a seat that is shut in misses its turn. */
function nextActiveSeat(board: readonly number[], current: Seat, n: number, finished: readonly Seat[]): Seat {
  for (let i = 1; i <= n; i++) {
    const s = (current + i) % n;
    if (!finished.includes(s) && canMove(board, s)) return s;
  }
  return current;
}

/** Rank unfinished seats by target occupancy desc, then distance progress desc. */
export function rankByProgress(s: CCState): Seat[] {
  const n = s.names.length;
  const unfinished = Array.from({ length: n }, (_, i) => i).filter((i) => !s.finished.includes(i));
  const metrics = unfinished.map((seat) => {
    const sp = s.startPoints[seat]!;
    const st = targetStatus(s.board, seat, sp, s.settings.pieces);
    const prog = initialDistanceSum(sp, s.settings.pieces) - seatDistanceSum(s.board, seat, sp);
    return { seat, own: st.own, prog };
  });
  metrics.sort((a, b) => b.own - a.own || b.prog - a.prog || a.seat - b.seat);
  return metrics.map((m) => m.seat);
}

/** Apply a move action `{ t: 'move', path }` for `seat`. Returns null if illegal. */
export function applyMove(s: CCState, seat: Seat, a: CCAction): CCState | null {
  const n = s.names.length;
  if (s.over || seat !== s.turn || seat < 0 || seat >= n) return null;
  if (s.finished.includes(seat)) return null;
  if (!isLegalMovePath(s.board, seat, a.path)) return null;

  const board = s.board.slice();
  const from = a.path[0]!;
  const to = a.path[a.path.length - 1]!;
  board[from] = -1;
  board[to] = seat;

  const finished = s.finished.slice();
  let finishedRank: number | null = null;
  let over = false;

  // Check acting seat first, then any other unfinished seats (handles anti-blocking when an opponent plugs the last hole).
  const checkOrder = [seat, ...Array.from({ length: n }, (_, i) => (seat + 1 + i) % n)];
  for (const candidate of checkOrder) {
    if (finished.includes(candidate)) continue;
    const status = targetStatus(board, candidate, s.startPoints[candidate]!, s.settings.pieces);
    if (status.won) {
      finished.push(candidate);
      if (candidate === seat) finishedRank = finished.length;
      if (!s.settings.playToEnd || finished.length >= n - 1) {
        over = true;
        break;
      }
    }
  }

  const moves = s.moves + 1;
  if (!over && moves >= maxMovesFor(n)) {
    over = true;
  }

  const turn = over ? s.turn : nextActiveSeat(board, seat, n, finished);

  return {
    ...s,
    board,
    finished,
    turn,
    lastMove: {
      seat,
      path: a.path.slice(),
      finishedRank,
    },
    moves,
    counts: s.counts.map((c, i) => (i === seat ? c + 1 : c)),
    best: s.best.map((b, i) => (i === seat && isHop(a.path) && a.path.length > b.length ? a.path.slice() : b)),
    over,
  };
}

export function view(s: CCState): CCView {
  return {
    names: s.names,
    board: s.board,
    startPoints: s.startPoints,
    turn: s.turn,
    finished: s.finished,
    lastMove: s.lastMove,
    moves: s.moves,
    counts: s.counts,
    best: s.best,
    over: s.over,
    settings: s.settings,
  };
}

export function parseView(x: unknown): CCView | null {
  if (!isObj(x)) return null;
  const { names, board, startPoints, turn, finished, lastMove, moves, counts, best, over, settings } = x;
  if (!Array.isArray(names) || names.length < 2 || names.length > 6) return null;
  if (!names.every((nm) => typeof nm === 'string' && nm.length <= 40)) return null;
  const n = names.length;

  if (!isObj(settings)) return null;
  if (settings.pieces !== 6 && settings.pieces !== 10) return null;
  if (typeof settings.playToEnd !== 'boolean') return null;

  if (!isIntArray(board, NUM_HOLES, -1, n - 1)) return null;
  const marbles = new Array<number>(n).fill(0);
  for (const occ of board) {
    if (occ >= 0) marbles[occ]!++;
  }
  if (marbles.some((c) => c !== settings.pieces)) return null;

  if (!isIntArray(startPoints, n, 0, 5) || new Set(startPoints).size !== n) return null;
  if (!isInt(turn, 0, n - 1)) return null;
  if (!isIntArray(finished, null, 0, n - 1) || finished.length > n || new Set(finished).size !== finished.length) return null;
  if (!isInt(moves, 0, 1e7) || typeof over !== 'boolean') return null;

  if (!isIntArray(counts, n, 0, 1e7)) return null;
  if (!Array.isArray(best) || best.length !== n) return null;
  if (!best.every((b) => isIntArray(b, null, 0, NUM_HOLES - 1) && b.length !== 1 && b.length <= 64)) return null;

  if (lastMove !== null) {
    if (!isObj(lastMove)) return null;
    if (!isInt(lastMove.seat, 0, n - 1)) return null;
    if (!isIntArray(lastMove.path, null, 0, NUM_HOLES - 1) || lastMove.path.length < 2 || lastMove.path.length > 64) {
      return null;
    }
    if (lastMove.finishedRank !== null && !isInt(lastMove.finishedRank, 1, n)) return null;
  }

  return x as unknown as CCView;
}

export const ordinal = (k: number): string => (k === 1 ? '1st' : k === 2 ? '2nd' : k === 3 ? '3rd' : `${k}th`);

export function summary(v: CCView): ViewSummary {
  const n = v.names.length;
  const scores = v.names.map((_, s) => {
    const rank = v.finished.indexOf(s);
    if (rank >= 0) return ordinal(rank + 1);
    const st = targetStatus(v.board, s, v.startPoints[s]!, v.settings.pieces);
    return `${st.own}/${v.settings.pieces}`;
  });

  if (!v.over) return { toAct: [v.turn], scores, status: `${v.names[v.turn] ?? '?'}'s turn`, outcome: null };

  const rankedRest = rankByProgress(v);
  const fullOrder = [...v.finished, ...rankedRest];

  let winners: Seat[];
  if (v.finished.length > 0) {
    winners = [v.finished[0]!];
  } else {
    // Move cap reached before anyone filled their target: top progress seat(s) win.
    const topSeat = fullOrder[0]!;
    const topSp = v.startPoints[topSeat]!;
    const topOwn = targetStatus(v.board, topSeat, topSp, v.settings.pieces).own;
    const topProg = initialDistanceSum(topSp, v.settings.pieces) - seatDistanceSum(v.board, topSeat, topSp);
    winners = fullOrder.filter((s) => {
      const sp = v.startPoints[s]!;
      const own = targetStatus(v.board, s, sp, v.settings.pieces).own;
      const prog = initialDistanceSum(sp, v.settings.pieces) - seatDistanceSum(v.board, s, sp);
      return own === topOwn && prog === topProg;
    });
  }

  const w = winners[0]!;
  let text: string;
  if (v.finished.length === 0) {
    text = 'Move limit reached: the most progress wins';
  } else {
    const own = targetStatus(v.board, w, v.startPoints[w]!, v.settings.pieces).own;
    const k = v.settings.playToEnd && n > 2 ? 0 : v.counts[w]!;
    text = own < v.settings.pieces ? 'Filled the point, with others still in it' : k ? `Filled the point in ${k} moves` : 'First to fill the point';
  }
  return { toAct: [], scores, status: v.finished.length ? `${v.names[w] ?? '?'} filled the point` : 'Move limit reached', outcome: { winners, text } };
}

/** Everyone in order: those who filled their point, then by progress. `home` = marbles in the target point. */
export function standings(v: CCView): { seat: Seat; place: number; home: number }[] {
  return [...v.finished, ...rankByProgress(v)].map((seat, i) => ({ seat, place: i + 1, home: targetStatus(v.board, seat, v.startPoints[seat]!, v.settings.pieces).own }));
}

export const engine: GameEngine<CCState, CCAction, CCView, CCSettings> = {
  init: (players, st, seed) => init(players, st, seed),
  parseAction(x) {
    if (!isObj(x) || x.t !== 'move') return null;
    if (!isIntArray(x.path, null, 0, NUM_HOLES - 1) || x.path.length < 2 || x.path.length > 64) return null;
    return { t: 'move', path: x.path.slice() };
  },
  apply: (s, seat, a) => applyMove(s, seat, a),
  view: (s) => view(s),
  parseView,
  summary,
  bot: botMove,
  botDelayMs: 750,
};
