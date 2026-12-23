/**
 * Checkers / Draughts GameEngine: pure, deterministic rules for English (8x8) and International (10x10).
 */
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, clampInt, isInt, isIntArray, isObj, pick } from '../util';
import { botMove } from './bot';
import {
  applyMoveToBoard,
  boardSize,
  countPieces,
  createInitialBoard,
  generateLegalMoves,
  initialPieceCount,
  isDarkSquare,
  isProgress,
  matchLegalMove,
  moveText,
  positionKey,
} from './rules';
import type {
  CheckersAction,
  CheckersEndReason,
  CheckersSettings,
  CheckersState,
  CheckersView,
} from './types';

export type { CheckersAction, CheckersSettings, CheckersState, CheckersView };

export const DEFAULT_SETTINGS: CheckersSettings = {
  variant: 'english',
  forcedCapture: true,
  drawAfter: 40,
};

const END_REASONS: readonly CheckersEndReason[] = [
  'no-pieces',
  'no-moves',
  'no-progress',
  'repetition',
];

export function parseSettings(x: unknown): CheckersSettings {
  const o = isObj(x) ? x : {};
  return {
    variant: pick(o.variant, ['english', 'international'] as const, DEFAULT_SETTINGS.variant),
    forcedCapture: bool(o.forcedCapture, DEFAULT_SETTINGS.forcedCapture),
    drawAfter: clampInt(o.drawAfter, 10, 200, DEFAULT_SETTINGS.drawAfter),
  };
}

export function init(players: PlayerInfo[], st: CheckersSettings, _seed: number, _now: number): CheckersState {
  const settings = parseSettings(st);
  const size = boardSize(settings.variant);
  const board = createInitialBoard(size);
  const key = positionKey(board, 0, size);
  return {
    names: [players[0]?.name ?? 'Red', players[1]?.name ?? 'Blue'],
    size,
    board,
    turn: 0,
    moves: 0,
    noProgress: 0,
    log: [],
    lastMove: null,
    over: false,
    winner: null,
    endReason: null,
    settings,
    positionCounts: { [key]: 1 },
  };
}

export function parseAction(x: unknown): CheckersAction | null {
  if (!isObj(x) || x.t !== 'move') return null;
  if (!isIntArray(x.path, null, 0, 99) || x.path.length < 2 || x.path.length > 22) return null;
  return { t: 'move', path: x.path.slice() };
}

export function apply(s: CheckersState, seat: Seat, a: CheckersAction, _now: number): CheckersState | null {
  if (s.over || seat !== s.turn) return null;
  const maxSq = s.size * s.size - 1;
  if (a.path.some((sq) => sq < 0 || sq > maxSq)) return null;

  const legal = generateLegalMoves(s.board, s.turn, s.size, s.settings);
  const matched = matchLegalMove(legal, a.path);
  if (!matched) return null;

  const nextBoard = applyMoveToBoard(s.board, matched, s.turn);
  const nextTurn: 0 | 1 = s.turn === 0 ? 1 : 0;
  const madeProgress = isProgress(s.board, matched);
  const noProgress = madeProgress ? 0 : s.noProgress + 1;
  const nextKey = positionKey(nextBoard, nextTurn, s.size);

  const positionCounts: Record<string, number> = madeProgress ? {} : { ...s.positionCounts };
  positionCounts[nextKey] = (positionCounts[nextKey] ?? 0) + 1;

  const counts = countPieces(nextBoard);
  const oppPieces = nextTurn === 0 ? counts.s0 : counts.s1;

  let over = false;
  let winner: 0 | 1 | null = null;
  let endReason: CheckersEndReason | null = null;

  if (oppPieces === 0) {
    over = true;
    winner = s.turn;
    endReason = 'no-pieces';
  } else {
    const oppMoves = generateLegalMoves(nextBoard, nextTurn, s.size, s.settings);
    if (oppMoves.length === 0) {
      over = true;
      winner = s.turn;
      endReason = 'no-moves';
    } else if (noProgress >= s.settings.drawAfter * 2) {
      over = true;
      winner = null;
      endReason = 'no-progress';
    } else if ((positionCounts[nextKey] ?? 0) >= 3) {
      over = true;
      winner = null;
      endReason = 'repetition';
    }
  }

  return {
    names: s.names,
    size: s.size,
    board: nextBoard,
    turn: nextTurn,
    moves: s.moves + 1,
    noProgress,
    log: [...s.log, moveText(matched, s.size)],
    lastMove: {
      seat: s.turn,
      path: matched.path.slice(),
      captured: matched.captured.slice(),
      promoted: matched.promoted,
    },
    over,
    winner,
    endReason,
    settings: s.settings,
    positionCounts,
  };
}

export function view(s: CheckersState): CheckersView {
  return {
    names: s.names,
    size: s.size,
    board: s.board,
    turn: s.turn,
    moves: s.moves,
    noProgress: s.noProgress,
    log: s.log,
    lastMove: s.lastMove,
    over: s.over,
    winner: s.winner,
    endReason: s.endReason,
    settings: s.settings,
  };
}

export function parseView(x: unknown): CheckersView | null {
  if (!isObj(x)) return null;
  const { names, size, board, turn, moves, noProgress, log, lastMove, over, winner, endReason, settings } = x;

  if (!Array.isArray(names) || names.length !== 2) return null;
  if (!names.every((nm) => typeof nm === 'string' && nm.length <= 40)) return null;

  if (!isObj(settings)) return null;
  if (settings.variant !== 'english' && settings.variant !== 'international') return null;
  if (typeof settings.forcedCapture !== 'boolean') return null;
  if (!isInt(settings.drawAfter, 10, 200)) return null;

  const sz: 8 | 10 = settings.variant === 'international' ? 10 : 8;
  if (size !== sz) return null;

  if (!isIntArray(board, sz * sz, -2, 2)) return null;
  for (let sq = 0; sq < board.length; sq++) {
    if (!isDarkSquare(sq, sz) && board[sq] !== 0) return null;
  }
  const counts = countPieces(board);
  const maxPerSide = initialPieceCount(sz);
  if (counts.s0 > maxPerSide || counts.s1 > maxPerSide) return null;

  if (turn !== 0 && turn !== 1) return null;
  if (!isInt(moves, 0, 1e7) || !isInt(noProgress, 0, 1e7)) return null;
  if (!Array.isArray(log) || log.length > 5000 || !log.every((m) => typeof m === 'string' && m.length < 80 && /^\d+([-x]\d+)+K?$/.test(m))) return null;
  if (typeof over !== 'boolean') return null;

  if (winner !== null && winner !== 0 && winner !== 1) return null;
  if (endReason !== null && !END_REASONS.includes(endReason as CheckersEndReason)) return null;

  if (!over && (winner !== null || endReason !== null)) return null;
  if (over && endReason === null) return null;
  if (over && (endReason === 'no-pieces' || endReason === 'no-moves') && winner === null) return null;
  if (over && (endReason === 'no-progress' || endReason === 'repetition') && winner !== null) return null;

  if (lastMove !== null) {
    if (!isObj(lastMove)) return null;
    if (lastMove.seat !== 0 && lastMove.seat !== 1) return null;
    if (!isIntArray(lastMove.path, null, 0, sz * sz - 1)) return null;
    if (lastMove.path.length < 2 || lastMove.path.length > 22) return null;
    if (!lastMove.path.every((sq) => isDarkSquare(sq, sz))) return null;
    if (!isIntArray(lastMove.captured, null, 0, sz * sz - 1)) return null;
    if (lastMove.captured.length > maxPerSide) return null;
    if (!lastMove.captured.every((sq) => isDarkSquare(sq, sz))) return null;
    if (typeof lastMove.promoted !== 'boolean') return null;
  }

  return x as unknown as CheckersView;
}

export function summary(v: CheckersView): ViewSummary {
  const counts = countPieces(v.board);
  const startCount = initialPieceCount(v.size);
  const scores = [startCount - counts.s1, startCount - counts.s0];

  if (v.over) {
    let text: string;
    let status: string | null = null;
    if (v.winner !== null) {
      const winName = v.names[v.winner] ?? `P${v.winner + 1}`;
      const loseName = v.names[1 - v.winner] ?? `P${2 - v.winner}`;
      text =
        v.endReason === 'no-pieces'
          ? `${loseName} has no pieces left`
          : `${loseName} has no move left`;
      status = `${winName} wins: ${text}`;
    } else if (v.endReason === 'repetition') {
      text = 'Draw by threefold repetition';
    } else {
      text = `Draw: ${v.settings.drawAfter} moves each without a jump or a move by a man`;
    }
    return {
      toAct: [],
      scores,
      status: status ?? text,
      outcome: {
        winners: v.winner !== null ? [v.winner] : [],
        text,
      },
    };
  }

  const nextName = v.names[v.turn] ?? `P${v.turn + 1}`;
  let status = `${nextName}'s turn`;
  if (v.lastMove) {
    const prevName = v.names[v.lastMove.seat] ?? `P${v.lastMove.seat + 1}`;
    const caps = v.lastMove.captured.length;
    const actionText =
      caps > 1
        ? `${prevName} jumped ${caps} pieces`
        : caps === 1
          ? `${prevName} jumped a piece`
          : `${prevName} moved`;
    const crownText = v.lastMove.promoted ? ' · Crowned!' : '';
    status = `${actionText}${crownText}`;
  }

  return {
    toAct: [v.turn],
    scores,
    status,
    outcome: null,
  };
}

export const engine: GameEngine<CheckersState, CheckersAction, CheckersView, CheckersSettings> = {
  init,
  parseAction,
  apply,
  view,
  parseView,
  summary,
  bot: botMove,
  botDelayMs: 500,
};
