/**
 * Four in a Row: pure, deterministic engine (see src/games/types.ts and PLAN.md).
 * 2 players (0 = Red, 1 = Yellow). Drop discs into columns; first to connect N in a row wins.
 */
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { isInt, isIntArray, isObj, pick } from '../util';
import { botMove } from './bot';

export type BoardPreset = '7x6' | '8x7' | '9x7';
export type ConnectTarget = 4 | 5;

export interface ConnectFourSettings {
  size: BoardPreset;
  connect: ConnectTarget;
}

export const DEFAULT_SETTINGS: ConnectFourSettings = {
  size: '7x6',
  connect: 4,
};

export function boardDimensions(size: BoardPreset): { cols: number; rows: number } {
  if (size === '8x7') return { cols: 8, rows: 7 };
  if (size === '9x7') return { cols: 9, rows: 7 };
  return { cols: 7, rows: 6 };
}

export function parseSettings(x: unknown): ConnectFourSettings {
  const o = isObj(x) ? x : {};
  const size = pick(o.size, ['7x6', '8x7', '9x7'] as const, DEFAULT_SETTINGS.size);
  const connect: ConnectTarget = size === '7x6' ? 4 : o.connect === 5 ? 5 : 4;
  return { size, connect };
}

export interface ConnectFourLastMove {
  seat: Seat;
  col: number;
  row: number;
}

export interface ConnectFourState {
  names: string[];
  cols: number;
  rows: number;
  connect: ConnectTarget;
  /** Flat row-major board (row 0 = top, row rows-1 = bottom): -1 = empty, 0 = Red, 1 = Yellow. */
  board: number[];
  turn: Seat;
  lastMove: ConnectFourLastMove | null;
  winLine: number[] | null;
  winner: Seat | null;
  moves: number;
  over: boolean;
  settings: ConnectFourSettings;
}

export type ConnectFourAction = { t: 'drop'; col: number };
export type ConnectFourView = ConnectFourState;

export function lowestEmptyRow(board: ArrayLike<number>, cols: number, rows: number, col: number): number {
  if (col < 0 || col >= cols) return -1;
  for (let r = rows - 1; r >= 0; r--) {
    if (board[r * cols + col] === -1) return r;
  }
  return -1;
}

export function legalCols(board: ArrayLike<number>, cols: number): number[] {
  const out: number[] = [];
  for (let c = 0; c < cols; c++) {
    if (board[c] === -1) out.push(c);
  }
  return out;
}

const AXES: readonly [number, number][] = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];

/** If `(col, row)` completes `connect` or more in a row for `seat`, return the winning cell indices. */
export function findWinLine(
  board: ArrayLike<number>,
  cols: number,
  rows: number,
  connect: number,
  col: number,
  row: number,
  seat: Seat,
): number[] | null {
  for (let a = 0; a < AXES.length; a++) {
    const [dc, dr] = AXES[a]!;
    const cells: number[] = [];
    // Walk backwards
    let c = col - dc;
    let r = row - dr;
    while (c >= 0 && c < cols && r >= 0 && r < rows && board[r * cols + c] === seat) {
      cells.unshift(r * cols + c);
      c -= dc;
      r -= dr;
    }
    cells.push(row * cols + col);
    // Walk forwards
    c = col + dc;
    r = row + dr;
    while (c >= 0 && c < cols && r >= 0 && r < rows && board[r * cols + c] === seat) {
      cells.push(r * cols + c);
      c += dc;
      r += dr;
    }
    if (cells.length >= connect) return cells;
  }
  return null;
}

export function init(players: PlayerInfo[], st: ConnectFourSettings): ConnectFourState {
  const settings = parseSettings(st);
  const { cols, rows } = boardDimensions(settings.size);
  return {
    names: players.slice(0, 2).map((p) => p.name),
    cols,
    rows,
    connect: settings.connect,
    board: new Array<number>(cols * rows).fill(-1),
    turn: 0,
    lastMove: null,
    winLine: null,
    winner: null,
    moves: 0,
    over: false,
    settings,
  };
}

export function applyDrop(s: ConnectFourState, seat: Seat, a: ConnectFourAction): ConnectFourState | null {
  if (s.over || seat !== s.turn || seat < 0 || seat > 1) return null;
  if (!isInt(a.col, 0, s.cols - 1)) return null;
  const row = lowestEmptyRow(s.board, s.cols, s.rows, a.col);
  if (row < 0) return null;

  const board = s.board.slice();
  board[row * s.cols + a.col] = seat;
  const moves = s.moves + 1;
  const winLine = findWinLine(board, s.cols, s.rows, s.connect, a.col, row, seat);
  const full = moves >= s.cols * s.rows;
  const over = winLine !== null || full;
  const winner = winLine !== null ? seat : null;
  const turn = over ? s.turn : 1 - seat;

  return {
    ...s,
    board,
    turn,
    lastMove: { seat, col: a.col, row },
    winLine,
    winner,
    moves,
    over,
  };
}

export function parseView(x: unknown): ConnectFourView | null {
  if (!isObj(x)) return null;
  const { names, cols, rows, connect, board, turn, lastMove, winLine, winner, moves, over, settings } = x;
  if (!Array.isArray(names) || names.length !== 2) return null;
  if (!names.every((nm) => typeof nm === 'string' && nm.length <= 40)) return null;
  if (!isObj(settings)) return null;
  if (settings.size !== '7x6' && settings.size !== '8x7' && settings.size !== '9x7') return null;
  const expected = boardDimensions(settings.size);
  if (cols !== expected.cols || rows !== expected.rows) return null;
  if (connect !== 4 && connect !== 5) return null;
  if (settings.size === '7x6' && connect !== 4) return null;
  if (settings.connect !== connect) return null;

  if (!isIntArray(board, cols * rows, -1, 1)) return null;
  if (!isInt(turn, 0, 1)) return null;
  if (!isInt(moves, 0, cols * rows)) return null;
  if (typeof over !== 'boolean') return null;
  if (winner !== null && !isInt(winner, 0, 1)) return null;

  if (lastMove !== null) {
    if (!isObj(lastMove)) return null;
    if (!isInt(lastMove.seat, 0, 1)) return null;
    if (!isInt(lastMove.col, 0, cols - 1) || !isInt(lastMove.row, 0, rows - 1)) return null;
  }

  if (winLine !== null) {
    if (!isIntArray(winLine, null, 0, cols * rows - 1)) return null;
    if (winLine.length < connect || winLine.length > Math.max(cols, rows)) return null;
  }

  return x as unknown as ConnectFourView;
}

export function summary(v: ConnectFourView): ViewSummary {
  const m = v.lastMove;
  let status: string;
  if (v.over) {
    status = v.winner !== null ? `${v.names[v.winner]} connected ${v.connect}!` : 'Board full · Draw';
  } else if (m) {
    status = `${v.names[m.seat]} dropped col ${m.col + 1} · ${v.names[v.turn]}'s turn`;
  } else {
    status = `${v.names[v.turn]}'s turn`;
  }

  if (!v.over) {
    return { toAct: [v.turn], status, outcome: null };
  }

  if (v.winner === null) {
    return {
      toAct: [],
      status,
      outcome: { winners: [], text: 'Board is full — draw!' },
    };
  }
  return {
    toAct: [],
    status,
    outcome: {
      winners: [v.winner],
      text: `${v.names[v.winner]} connected ${v.connect} in a row in ${v.moves} moves`,
    },
  };
}

export const engine: GameEngine<ConnectFourState, ConnectFourAction, ConnectFourView, ConnectFourSettings> = {
  init: (players, st) => init(players, st),
  parseAction(x) {
    if (!isObj(x) || x.t !== 'drop') return null;
    if (!isInt(x.col, 0, 8)) return null;
    return { t: 'drop', col: x.col };
  },
  apply: (s, seat, a) => applyDrop(s, seat, a),
  view: (s) => s,
  parseView,
  summary,
  bot: botMove,
  botDelayMs: 420,
};
