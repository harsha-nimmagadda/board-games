/**
 * Reversi: pure, deterministic engine (see src/games/types.ts and PLAN.md).
 * 2 players (0 = Black, 1 = White). Place a disc to bracket and flip opponent lines;
 * auto-pass when a player has no legal move; game ends when neither player can move.
 */
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj } from '../util';
import { botMove } from './bot';

export type BoardSize = 6 | 8 | 10;

export interface ReversiSettings {
  size: BoardSize;
  showHints: boolean;
}

export const DEFAULT_SETTINGS: ReversiSettings = {
  size: 8,
  showHints: true,
};

export function parseSettings(x: unknown): ReversiSettings {
  const o = isObj(x) ? x : {};
  const size: BoardSize = o.size === 6 || o.size === 8 || o.size === 10 ? o.size : DEFAULT_SETTINGS.size;
  return {
    size,
    showHints: bool(o.showHints, DEFAULT_SETTINGS.showHints),
  };
}

export interface ReversiLastMove {
  seat: Seat;
  col: number;
  row: number;
  /** Flipped rays of flat board indices, ordered from the placed disc outward along each direction. */
  lines: number[][];
  /** Set when the opponent had no legal move after this play and automatically passed. */
  passedBy: Seat | null;
}

export interface ReversiState {
  names: string[];
  size: BoardSize;
  /** Flat row-major board: -1 = empty, 0 = Black, 1 = White. */
  board: number[];
  turn: Seat;
  lastMove: ReversiLastMove | null;
  moves: number;
  /** Black's discs minus White's after each move, for the results. */
  lead: number[];
  over: boolean;
  settings: ReversiSettings;
}

export type ReversiAction = { t: 'move'; col: number; row: number };
export type ReversiView = ReversiState;

export const DIRS: readonly [number, number][] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

/** Returns the rays of opponent disc indices flipped by playing `(col, row)` for `seat`, or `[]` if illegal. */
export function flipsForMove(
  board: ArrayLike<number>,
  size: number,
  seat: Seat,
  col: number,
  row: number,
): number[][] {
  if (col < 0 || col >= size || row < 0 || row >= size) return [];
  if (board[row * size + col] !== -1) return [];
  const opp = 1 - seat;
  const lines: number[][] = [];
  for (let d = 0; d < DIRS.length; d++) {
    const [dc, dr] = DIRS[d]!;
    let c = col + dc;
    let r = row + dr;
    if (c < 0 || c >= size || r < 0 || r >= size || board[r * size + c] !== opp) continue;
    const ray: number[] = [r * size + c];
    c += dc;
    r += dr;
    while (c >= 0 && c < size && r >= 0 && r < size) {
      const v = board[r * size + c];
      if (v === opp) {
        ray.push(r * size + c);
        c += dc;
        r += dr;
      } else if (v === seat) {
        lines.push(ray);
        break;
      } else {
        break;
      }
    }
  }
  return lines;
}

export interface LegalMove {
  col: number;
  row: number;
  lines: number[][];
}

/** All legal moves for `seat` on `board`. */
export function legalMoves(board: ArrayLike<number>, size: number, seat: Seat): LegalMove[] {
  const out: LegalMove[] = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (board[row * size + col] !== -1) continue;
      const lines = flipsForMove(board, size, seat, col, row);
      if (lines.length > 0) out.push({ col, row, lines });
    }
  }
  return out;
}

/** True if `seat` has at least one legal move. */
export function hasLegalMove(board: ArrayLike<number>, size: number, seat: Seat): boolean {
  const opp = 1 - seat;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (board[row * size + col] !== -1) continue;
      for (let d = 0; d < DIRS.length; d++) {
        const [dc, dr] = DIRS[d]!;
        let c = col + dc;
        let r = row + dr;
        if (c < 0 || c >= size || r < 0 || r >= size || board[r * size + c] !== opp) continue;
        c += dc;
        r += dr;
        while (c >= 0 && c < size && r >= 0 && r < size) {
          const v = board[r * size + c];
          if (v === opp) {
            c += dc;
            r += dr;
          } else if (v === seat) {
            return true;
          } else {
            break;
          }
        }
      }
    }
  }
  return false;
}

export function countDiscs(board: ArrayLike<number>): [number, number] {
  let c0 = 0;
  let c1 = 0;
  for (let i = 0; i < board.length; i++) {
    if (board[i] === 0) c0++;
    else if (board[i] === 1) c1++;
  }
  return [c0, c1];
}

export function init(players: PlayerInfo[], st: ReversiSettings): ReversiState {
  const settings = parseSettings(st);
  const size = settings.size;
  const board = new Array<number>(size * size).fill(-1);
  const m = size >> 1;
  board[(m - 1) * size + (m - 1)] = 1;
  board[(m - 1) * size + m] = 0;
  board[m * size + (m - 1)] = 0;
  board[m * size + m] = 1;
  return {
    names: players.slice(0, 2).map((p) => p.name),
    size,
    board,
    turn: 0,
    lastMove: null,
    moves: 0,
    lead: [],
    over: false,
    settings,
  };
}

export function applyMove(s: ReversiState, seat: Seat, a: ReversiAction): ReversiState | null {
  if (s.over || seat !== s.turn || seat < 0 || seat > 1) return null;
  const { size } = s;
  if (!isInt(a.col, 0, size - 1) || !isInt(a.row, 0, size - 1)) return null;

  const lines = flipsForMove(s.board, size, seat, a.col, a.row);
  if (lines.length === 0) return null;

  const board = s.board.slice();
  board[a.row * size + a.col] = seat;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    for (let j = 0; j < line.length; j++) board[line[j]!] = seat;
  }

  const opp = 1 - seat;
  let turn = opp;
  let passedBy: Seat | null = null;
  let over = false;

  if (!hasLegalMove(board, size, opp)) {
    if (hasLegalMove(board, size, seat)) {
      turn = seat;
      passedBy = opp;
    } else {
      over = true;
    }
  }

  const [c0, c1] = countDiscs(board);
  return {
    ...s,
    board,
    turn,
    lastMove: { seat, col: a.col, row: a.row, lines, passedBy },
    moves: s.moves + 1,
    lead: [...s.lead, c0 - c1],
    over,
  };
}

export function parseView(x: unknown): ReversiView | null {
  if (!isObj(x)) return null;
  const { names, size, board, turn, lastMove, moves, lead, over, settings } = x;
  if (!Array.isArray(names) || names.length !== 2) return null;
  if (!names.every((nm) => typeof nm === 'string' && nm.length <= 40)) return null;
  if (size !== 6 && size !== 8 && size !== 10) return null;
  if (!isIntArray(board, size * size, -1, 1)) return null;
  if (!isInt(turn, 0, 1)) return null;
  if (!isInt(moves, 0, 10000)) return null;
  if (!isIntArray(lead, moves, -size * size, size * size)) return null;
  if (typeof over !== 'boolean') return null;
  if (!isObj(settings)) return null;
  if (settings.size !== size || typeof settings.showHints !== 'boolean') return null;

  if (lastMove !== null) {
    if (!isObj(lastMove)) return null;
    if (!isInt(lastMove.seat, 0, 1)) return null;
    if (!isInt(lastMove.col, 0, size - 1) || !isInt(lastMove.row, 0, size - 1)) return null;
    if (lastMove.passedBy !== null && !isInt(lastMove.passedBy, 0, 1)) return null;
    if (!Array.isArray(lastMove.lines) || lastMove.lines.length < 1 || lastMove.lines.length > 8) return null;
    for (const line of lastMove.lines) {
      if (!isIntArray(line, null, 0, size * size - 1) || line.length < 1 || line.length > size - 2) return null;
    }
  }

  return x as unknown as ReversiView;
}

export function summary(v: ReversiView): ViewSummary {
  const [c0, c1] = countDiscs(v.board);
  const scores = [c0, c1];
  const m = v.lastMove;
  let status: string;

  if (v.over) {
    if (c0 === c1) {
      status = `Draw · ${c0}–${c1}`;
    } else {
      const w = c0 > c1 ? 0 : 1;
      status = `${v.names[w]} wins ${Math.max(c0, c1)}–${Math.min(c0, c1)}`;
    }
  } else if (m && m.passedBy !== null) {
    status = `${v.names[m.passedBy]} passed · ${v.names[v.turn]}'s turn`;
  } else {
    status = `${v.names[v.turn]}'s turn`;
  }

  if (!v.over) {
    return { toAct: [v.turn], scores, status, outcome: null };
  }

  if (c0 === c1) {
    return {
      toAct: [],
      scores,
      status,
      outcome: { winners: [], text: `Tied at ${c0} discs each` },
    };
  }
  const winner = c0 > c1 ? 0 : 1;
  return {
    toAct: [],
    scores,
    status,
    outcome: {
      winners: [winner],
      text: `${Math.max(c0, c1)} discs to ${Math.min(c0, c1)}`,
    },
  };
}

export const engine: GameEngine<ReversiState, ReversiAction, ReversiView, ReversiSettings> = {
  init: (players, st) => init(players, st),
  parseAction(x) {
    if (!isObj(x) || x.t !== 'move') return null;
    if (!isInt(x.col, 0, 9) || !isInt(x.row, 0, 9)) return null;
    return { t: 'move', col: x.col, row: x.row };
  },
  apply: (s, seat, a) => applyMove(s, seat, a),
  view: (s) => s,
  parseView,
  summary,
  bot: botMove,
  // Long enough for the last flips to be seen before the bot answers.
  botDelayMs: 800,
};
