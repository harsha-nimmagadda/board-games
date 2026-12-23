/**
 * Chess GameEngine: pure, deterministic FIDE engine with host-authoritative clocks,
 * threefold repetition, fifty-move rule, insufficient material, draw offers, resignation, and bot-only undo.
 */
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj, pick } from '../util';
import { botMove } from './bot';
import {
  START_FEN,
  generateLegalMoves,
  hasSufficientMaterialForWin,
  isInCheck,
  isInsufficientMaterial,
  loadFen,
  makeMove,
  moveToSan,
  positionFromArrays,
  positionKey,
  createUndo,
  type Position,
} from './chess';
import {
  MF_CASTLE_K,
  MF_CASTLE_Q,
  MF_EP,
  PIECE_MATERIAL,
  moveCaptured,
  moveFlag,
  moveFrom,
  movePromo,
  moveTo,
  nameToSq,
  pieceColorIdx,
  pieceType,
  promoTypeToChar,
  type BotColorSetting,
  type ChessAction,
  type ChessColor,
  type ChessLastMove,
  type ChessSettings,
  type ChessView,
  type ClockSetting,
  type EndReason,
  type PromoPiece,
} from './types';

export type { ChessAction, ChessSettings, ChessView };

export const CLOCK_OPTIONS: readonly ClockSetting[] = ['none', '5+0', '10+5', '15+10'];
export const BOT_COLOR_OPTIONS: readonly BotColorSetting[] = ['random', 'white', 'black'];
const PROMO_OPTIONS: readonly PromoPiece[] = ['q', 'r', 'b', 'n'];
const END_REASONS: readonly EndReason[] = [
  'checkmate',
  'stalemate',
  'repetition',
  'fifty-move',
  'insufficient',
  'resign',
  'agreement',
  'timeout',
  'timeout-insufficient',
];

export const DEFAULT_SETTINGS: ChessSettings = {
  clock: 'none',
  botColor: 'random',
  showHints: true,
  flip: true,
};

export function parseSettings(x: unknown): ChessSettings {
  const o = isObj(x) ? x : {};
  return {
    clock: pick(o.clock, CLOCK_OPTIONS, DEFAULT_SETTINGS.clock),
    botColor: pick(o.botColor, BOT_COLOR_OPTIONS, DEFAULT_SETTINGS.botColor),
    showHints: bool(o.showHints, DEFAULT_SETTINGS.showHints),
    flip: bool(o.flip, DEFAULT_SETTINGS.flip),
  };
}

function clockSpec(setting: ClockSetting): { baseMs: number; incMs: number } | null {
  switch (setting) {
    case '5+0':
      return { baseMs: 5 * 60_000, incMs: 0 };
    case '10+5':
      return { baseMs: 10 * 60_000, incMs: 5_000 };
    case '15+10':
      return { baseMs: 15 * 60_000, incMs: 10_000 };
    default:
      return null;
  }
}

export interface ChessSnapshot {
  board: number[];
  turn: ChessColor;
  castling: number;
  epSquare: number | null;
  halfmoveClock: number;
  fullmoveNumber: number;
  moves: number;
  sanHistory: string[];
  lastMove: ChessLastMove | null;
  inCheck: boolean;
  captured: [number[], number[]];
  positionCounts: Record<string, number>;
  hashHistory: [number, number][];
  clockMs: [number, number] | null;
}

export interface ChessState {
  names: [string, string];
  board: number[];
  turn: ChessColor;
  whiteSeat: 0 | 1;
  castling: number;
  epSquare: number | null;
  halfmoveClock: number;
  fullmoveNumber: number;
  moves: number;
  sanHistory: string[];
  lastMove: ChessLastMove | null;
  inCheck: boolean;
  captured: [number[], number[]];
  positionCounts: Record<string, number>;
  hashHistory: [number, number][];
  drawOffer: 0 | 1 | null;
  drawDeclinedAtMove: number;
  botSeats: [boolean, boolean];
  undoStack: ChessSnapshot[];
  over: boolean;
  endReason: EndReason | null;
  winner: 0 | 1 | null;
  clockMs: [number, number] | null;
  clockBaseMs: number;
  clockIncMs: number;
  clockTicks: number;
  lastTickAt: number;
  settings: ChessSettings;
}

function makeSnapshot(s: ChessState, clockMs: [number, number] | null): ChessSnapshot {
  return {
    board: s.board.slice(),
    turn: s.turn,
    castling: s.castling,
    epSquare: s.epSquare,
    halfmoveClock: s.halfmoveClock,
    fullmoveNumber: s.fullmoveNumber,
    moves: s.moves,
    sanHistory: s.sanHistory.slice(),
    lastMove: s.lastMove ? { ...s.lastMove } : null,
    inCheck: s.inCheck,
    captured: [s.captured[0].slice(), s.captured[1].slice()],
    positionCounts: { ...s.positionCounts },
    hashHistory: s.hashHistory.map((h) => [h[0], h[1]]),
    clockMs: clockMs ? [clockMs[0], clockMs[1]] : null,
  };
}

function initFromPosition(
  pos: Position,
  players: PlayerInfo[],
  st: ChessSettings,
  seed: number,
  now: number,
): ChessState {
  const settings = parseSettings(st);
  const botSeats: [boolean, boolean] = [players[0]?.kind === 'bot', players[1]?.kind === 'bot'];
  let whiteSeat: 0 | 1 = 0;
  if (botSeats[0] !== botSeats[1]) {
    const humanSeat: 0 | 1 = botSeats[0] ? 1 : 0;
    if (settings.botColor === 'white') whiteSeat = humanSeat;
    else if (settings.botColor === 'black') whiteSeat = (1 - humanSeat) as 0 | 1;
    else whiteSeat = makeRng(seed).int(2) as 0 | 1;
  }

  const key = positionKey(pos);
  const clk = clockSpec(settings.clock);
  const inChk = isInCheck(pos);
  return {
    names: [players[0]?.name ?? 'White', players[1]?.name ?? 'Black'],
    board: Array.from(pos.board),
    turn: pos.turn === 0 ? 'w' : 'b',
    whiteSeat,
    castling: pos.castling,
    epSquare: pos.epSquare >= 0 ? pos.epSquare : null,
    halfmoveClock: pos.halfmoveClock,
    fullmoveNumber: pos.fullmoveNumber,
    moves: 0,
    sanHistory: [],
    lastMove: null,
    inCheck: inChk,
    captured: [[], []],
    positionCounts: { [key]: 1 },
    hashHistory: [[pos.hashHi, pos.hashLo]],
    drawOffer: null,
    drawDeclinedAtMove: -1,
    botSeats,
    undoStack: [],
    over: false,
    endReason: null,
    winner: null,
    clockMs: clk ? [clk.baseMs, clk.baseMs] : null,
    clockBaseMs: clk?.baseMs ?? 0,
    clockIncMs: clk?.incMs ?? 0,
    clockTicks: 0,
    lastTickAt: now,
    settings,
  };
}

export function init(players: PlayerInfo[], st: ChessSettings, seed: number, now: number): ChessState {
  return initFromPosition(loadFen(START_FEN), players, st, seed, now);
}

/** Convenience helper for tests to build a state from a FEN string. */
export function stateFromFen(
  fen: string,
  players: PlayerInfo[] = [
    { seat: 0, name: 'White', kind: 'human' },
    { seat: 1, name: 'Black', kind: 'human' },
  ],
  settings: Partial<ChessSettings> = {},
  seed = 1,
  now = 0,
): ChessState {
  return initFromPosition(loadFen(fen), players, parseSettings(settings), seed, now);
}

function finishOnTimeout(s: ChessState, timedOutIdx: 0 | 1, clockMs: [number, number]): ChessState {
  const oppIdx: 0 | 1 = timedOutIdx === 0 ? 1 : 0;
  const oppSeat: 0 | 1 = oppIdx === 0 ? s.whiteSeat : ((1 - s.whiteSeat) as 0 | 1);
  const hasMat = hasSufficientMaterialForWin(s.board, oppIdx);
  return {
    ...s,
    clockMs,
    clockTicks: s.clockTicks + 1,
    drawOffer: null,
    over: true,
    winner: hasMat ? oppSeat : null,
    endReason: hasMat ? 'timeout' : 'timeout-insufficient',
  };
}

export function tick(s: ChessState, now: number): ChessState | null {
  if (s.over || !s.clockMs) return null;
  const elapsed = Math.max(0, now - s.lastTickAt);
  if (elapsed === 0) return null;

  const activeIdx: 0 | 1 = s.turn === 'w' ? 0 : 1;
  const rem = Math.max(0, s.clockMs[activeIdx] - elapsed);
  const nextClocks: [number, number] = [s.clockMs[0], s.clockMs[1]];
  nextClocks[activeIdx] = rem;

  if (rem === 0) {
    return finishOnTimeout(s, activeIdx, nextClocks);
  }

  // Only emit tick updates at ~200 ms intervals (or when whole second changes) to keep traffic low.
  if (elapsed < 200 && Math.floor(rem / 1000) === Math.floor(s.clockMs[activeIdx] / 1000)) {
    return null;
  }

  return {
    ...s,
    clockMs: nextClocks,
    clockTicks: s.clockTicks + 1,
    lastTickAt: now,
  };
}

export function parseAction(x: unknown): ChessAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  if (x.t === 'resign' || x.t === 'offerDraw' || x.t === 'acceptDraw' || x.t === 'declineDraw' || x.t === 'undo') {
    return { t: x.t };
  }
  if (x.t === 'move') {
    if (typeof x.from !== 'string' || typeof x.to !== 'string') return null;
    if (nameToSq(x.from) < 0 || nameToSq(x.to) < 0) return null;
    if (x.promo !== undefined) {
      if (typeof x.promo !== 'string' || !PROMO_OPTIONS.includes(x.promo as PromoPiece)) return null;
      return { t: 'move', from: x.from, to: x.to, promo: x.promo as PromoPiece };
    }
    return { t: 'move', from: x.from, to: x.to };
  }
  return null;
}

export function apply(s: ChessState, seat: Seat, a: ChessAction, now: number): ChessState | null {
  if (s.over || (seat !== 0 && seat !== 1)) return null;

  if (a.t === 'resign') {
    return {
      ...s,
      drawOffer: null,
      over: true,
      winner: (1 - seat) as 0 | 1,
      endReason: 'resign',
    };
  }

  // Check clock expiry before applying timed actions
  let workingClock: [number, number] | null = s.clockMs ? [s.clockMs[0], s.clockMs[1]] : null;
  if (workingClock) {
    const activeIdx: 0 | 1 = s.turn === 'w' ? 0 : 1;
    const elapsed = Math.max(0, now - s.lastTickAt);
    const rem = Math.max(0, workingClock[activeIdx] - elapsed);
    workingClock[activeIdx] = rem;
    if (rem === 0) {
      return finishOnTimeout(s, activeIdx, workingClock);
    }
  }

  if (a.t === 'acceptDraw') {
    if (s.drawOffer === null || seat !== 1 - s.drawOffer) return null;
    return {
      ...s,
      clockMs: workingClock,
      lastTickAt: now,
      drawOffer: null,
      over: true,
      winner: null,
      endReason: 'agreement',
    };
  }

  if (a.t === 'declineDraw') {
    if (s.drawOffer === null || seat !== 1 - s.drawOffer) return null;
    return {
      ...s,
      clockMs: workingClock,
      lastTickAt: now,
      drawOffer: null,
      drawDeclinedAtMove: s.moves,
    };
  }

  const turnSeat: 0 | 1 = s.turn === 'w' ? s.whiteSeat : ((1 - s.whiteSeat) as 0 | 1);

  if (a.t === 'offerDraw') {
    if (s.drawOffer !== null || seat !== turnSeat || s.drawDeclinedAtMove === s.moves) return null;
    return {
      ...s,
      clockMs: workingClock,
      lastTickAt: now,
      drawOffer: seat,
    };
  }

  if (a.t === 'undo') {
    // Undo is allowed only vs a bot: pops the human's last move and the bot's reply.
    if (s.drawOffer !== null) return null;
    if (s.botSeats[seat] || !s.botSeats[1 - seat]) return null;
    if (seat !== turnSeat || s.undoStack.length < 2) return null;

    const targetSnap = s.undoStack[s.undoStack.length - 2]!;
    const nextStack = s.undoStack.slice(0, s.undoStack.length - 2);
    return {
      ...s,
      board: targetSnap.board.slice(),
      turn: targetSnap.turn,
      castling: targetSnap.castling,
      epSquare: targetSnap.epSquare,
      halfmoveClock: targetSnap.halfmoveClock,
      fullmoveNumber: targetSnap.fullmoveNumber,
      moves: targetSnap.moves,
      sanHistory: targetSnap.sanHistory.slice(),
      lastMove: targetSnap.lastMove ? { ...targetSnap.lastMove } : null,
      inCheck: targetSnap.inCheck,
      captured: [targetSnap.captured[0].slice(), targetSnap.captured[1].slice()],
      positionCounts: { ...targetSnap.positionCounts },
      hashHistory: targetSnap.hashHistory.map((h) => [h[0], h[1]]),
      drawOffer: null,
      drawDeclinedAtMove: -1,
      undoStack: nextStack,
      clockMs: targetSnap.clockMs ? [targetSnap.clockMs[0], targetSnap.clockMs[1]] : null,
      clockTicks: s.clockTicks + 1,
      lastTickAt: now,
    };
  }

  // Move action
  if (s.drawOffer !== null || seat !== turnSeat) return null;
  const fromSq = nameToSq(a.from);
  const toSq = nameToSq(a.to);
  if (fromSq < 0 || toSq < 0) return null;

  const pos = positionFromArrays(s.board, s.turn, s.castling, s.epSquare, s.halfmoveClock, s.fullmoveNumber);
  const legal = generateLegalMoves(pos);
  const chosen = legal.find((m) => {
    if (moveFrom(m) !== fromSq || moveTo(m) !== toSq) return false;
    const pChar = promoTypeToChar(movePromo(m));
    return pChar === (a.promo ?? null);
  });
  if (!chosen) return null;

  const san = moveToSan(pos, chosen, legal);
  const moverIdx: 0 | 1 = s.turn === 'w' ? 0 : 1;
  const movedPiece = pos.board[fromSq]!;
  const flag = moveFlag(chosen);
  const capturedPiece = moveCaptured(chosen);
  const promoChar = promoTypeToChar(movePromo(chosen));
  const castleKind: 'K' | 'Q' | null = flag === MF_CASTLE_K ? 'K' : flag === MF_CASTLE_Q ? 'Q' : null;

  // Save snapshot for bot-mode undo (keep snapshot before clock increment)
  const nextUndoStack =
    s.botSeats[0] !== s.botSeats[1] ? [...s.undoStack, makeSnapshot(s, workingClock)] : s.undoStack;

  const undo = createUndo();
  makeMove(pos, chosen, undo);

  if (workingClock) {
    workingClock[moverIdx] += s.clockIncMs;
  }

  const nextCaptured: [number[], number[]] = [s.captured[0].slice(), s.captured[1].slice()];
  if (capturedPiece !== 0) {
    nextCaptured[moverIdx].push(capturedPiece);
  }

  const nextCounts = { ...s.positionCounts };
  const key = positionKey(pos);
  nextCounts[key] = (nextCounts[key] ?? 0) + 1;

  const nextHashHistory: [number, number][] = [...s.hashHistory, [pos.hashHi, pos.hashLo]];
  const nextMoves = s.moves + 1;
  const nextInCheck = isInCheck(pos);
  const nextLegal = generateLegalMoves(pos);

  let over = false;
  let endReason: EndReason | null = null;
  let winner: 0 | 1 | null = null;

  if (nextLegal.length === 0) {
    over = true;
    if (nextInCheck) {
      endReason = 'checkmate';
      winner = seat;
    } else {
      endReason = 'stalemate';
      winner = null;
    }
  } else if (isInsufficientMaterial(pos.board)) {
    over = true;
    endReason = 'insufficient';
  } else if (pos.halfmoveClock >= 100) {
    over = true;
    endReason = 'fifty-move';
  } else if (nextCounts[key]! >= 3) {
    over = true;
    endReason = 'repetition';
  }

  return {
    ...s,
    board: Array.from(pos.board),
    turn: pos.turn === 0 ? 'w' : 'b',
    castling: pos.castling,
    epSquare: pos.epSquare >= 0 ? pos.epSquare : null,
    halfmoveClock: pos.halfmoveClock,
    fullmoveNumber: pos.fullmoveNumber,
    moves: nextMoves,
    sanHistory: [...s.sanHistory, san],
    lastMove: {
      from: fromSq,
      to: toSq,
      promo: promoChar,
      piece: movedPiece,
      captured: capturedPiece,
      castle: castleKind,
      ep: flag === MF_EP,
      san,
    },
    inCheck: nextInCheck,
    captured: nextCaptured,
    positionCounts: nextCounts,
    hashHistory: nextHashHistory,
    drawOffer: null,
    undoStack: nextUndoStack,
    over,
    endReason,
    winner,
    clockMs: workingClock,
    clockTicks: workingClock ? s.clockTicks + 1 : s.clockTicks,
    lastTickAt: now,
  };
}

export function view(s: ChessState): ChessView {
  const turnSeat: 0 | 1 = s.turn === 'w' ? s.whiteSeat : ((1 - s.whiteSeat) as 0 | 1);
  const canUndo =
    !s.over &&
    s.drawOffer === null &&
    !s.botSeats[turnSeat] &&
    s.botSeats[1 - turnSeat] &&
    s.undoStack.length >= 2;

  return {
    names: s.names,
    board: s.board,
    turn: s.turn,
    whiteSeat: s.whiteSeat,
    castling: s.castling,
    epSquare: s.epSquare,
    halfmoveClock: s.halfmoveClock,
    fullmoveNumber: s.fullmoveNumber,
    moves: s.moves,
    sanHistory: s.sanHistory,
    lastMove: s.lastMove,
    inCheck: s.inCheck,
    captured: s.captured,
    drawOffer: s.drawOffer,
    botSeats: s.botSeats,
    canUndo,
    over: s.over,
    endReason: s.endReason,
    winner: s.winner,
    clock: s.clockMs
      ? {
          ms: s.clockMs,
          baseMs: s.clockBaseMs,
          incMs: s.clockIncMs,
          ticks: s.clockTicks,
        }
      : null,
    settings: s.settings,
  };
}

export function parseView(x: unknown): ChessView | null {
  if (!isObj(x)) return null;
  const {
    names,
    board,
    turn,
    whiteSeat,
    castling,
    epSquare,
    halfmoveClock,
    fullmoveNumber,
    moves,
    sanHistory,
    lastMove,
    inCheck,
    captured,
    drawOffer,
    botSeats,
    canUndo,
    over,
    endReason,
    winner,
    clock,
    settings,
  } = x;

  if (!Array.isArray(names) || names.length !== 2) return null;
  if (!names.every((nm) => typeof nm === 'string' && nm.length <= 40)) return null;
  if (!isIntArray(board, 64, 0, 12)) return null;
  if (turn !== 'w' && turn !== 'b') return null;
  if (whiteSeat !== 0 && whiteSeat !== 1) return null;
  if (!isInt(castling, 0, 15)) return null;
  if (epSquare !== null && !isInt(epSquare, 0, 63)) return null;
  if (!isInt(halfmoveClock, 0, 500) || !isInt(fullmoveNumber, 1, 50000)) return null;
  if (!isInt(moves, 0, 100000)) return null;
  if (!Array.isArray(sanHistory) || sanHistory.length !== moves) return null;
  if (!sanHistory.every((s) => typeof s === 'string' && s.length >= 1 && s.length <= 16)) return null;

  if (lastMove !== null) {
    if (!isObj(lastMove)) return null;
    if (!isInt(lastMove.from, 0, 63) || !isInt(lastMove.to, 0, 63)) return null;
    if (lastMove.promo !== null && !PROMO_OPTIONS.includes(lastMove.promo as PromoPiece)) return null;
    if (!isInt(lastMove.piece, 1, 12) || !isInt(lastMove.captured, 0, 12)) return null;
    if (lastMove.castle !== null && lastMove.castle !== 'K' && lastMove.castle !== 'Q') return null;
    if (typeof lastMove.ep !== 'boolean') return null;
    if (typeof lastMove.san !== 'string' || lastMove.san.length < 1 || lastMove.san.length > 16) return null;
  }

  if (typeof inCheck !== 'boolean') return null;
  if (!Array.isArray(captured) || captured.length !== 2) return null;
  if (!isIntArray(captured[0], null, 1, 12) || captured[0].length > 16) return null;
  if (!isIntArray(captured[1], null, 1, 12) || captured[1].length > 16) return null;
  if (drawOffer !== null && drawOffer !== 0 && drawOffer !== 1) return null;
  if (!Array.isArray(botSeats) || botSeats.length !== 2 || typeof botSeats[0] !== 'boolean' || typeof botSeats[1] !== 'boolean') {
    return null;
  }
  if (typeof canUndo !== 'boolean' || typeof over !== 'boolean') return null;
  if (endReason !== null && !END_REASONS.includes(endReason as EndReason)) return null;
  if (winner !== null && winner !== 0 && winner !== 1) return null;
  if (over && endReason === null) return null;
  if (!over && (endReason !== null || winner !== null)) return null;

  if (clock !== null) {
    if (!isObj(clock)) return null;
    if (!isIntArray(clock.ms, 2, 0, 1e8)) return null;
    if (!isInt(clock.baseMs, 0, 1e8) || !isInt(clock.incMs, 0, 1e6) || !isInt(clock.ticks, 0, 1e8)) return null;
  }

  if (!isObj(settings)) return null;
  if (!CLOCK_OPTIONS.includes(settings.clock as ClockSetting)) return null;
  if (!BOT_COLOR_OPTIONS.includes(settings.botColor as BotColorSetting)) return null;
  if (typeof settings.showHints !== 'boolean' || typeof settings.flip !== 'boolean') return null;

  return x as unknown as ChessView;
}

export function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function materialScore(board: readonly number[]): [number, number] {
  let w = 0;
  let b = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq]!;
    if (p === 0) continue;
    const val = PIECE_MATERIAL[pieceType(p)]!;
    if (pieceColorIdx(p) === 0) w += val;
    else b += val;
  }
  return [w, b];
}

export function summary(v: ChessView): ViewSummary {
  const [wMat, bMat] = materialScore(v.board);
  const diff = wMat - bMat;
  const scores: (string | number)[] = [0, 1].map((seat) => {
    const isWhite = seat === v.whiteSeat;
    const glyph = isWhite ? '♔' : '♚';
    if (v.clock) {
      return `${glyph} ${formatClock(v.clock.ms[isWhite ? 0 : 1]!)}`;
    }
    const lead = isWhite ? diff : -diff;
    return lead > 0 ? `${glyph} +${lead}` : glyph;
  });

  let status: string | undefined;
  if (!v.over && v.drawOffer !== null) {
    status = `${v.names[v.drawOffer]} offered a draw`;
  } else if (v.lastMove) {
    const moverColorIdx = v.turn === 'w' ? 1 : 0; // side that just moved
    const moverSeat = moverColorIdx === 0 ? v.whiteSeat : 1 - v.whiteSeat;
    const who = v.names[moverSeat] ?? '?';
    status = `${who}: ${v.lastMove.san}`;
    if (!v.over && v.inCheck) status += ' · Check!';
  } else {
    status = `${v.names[v.whiteSeat]} (White) to move`;
  }

  if (!v.over) {
    const toAct: Seat[] =
      v.drawOffer !== null ? [1 - v.drawOffer] : [v.turn === 'w' ? v.whiteSeat : 1 - v.whiteSeat];
    return { toAct, scores, status, outcome: null };
  }

  let text = '';
  const winName = v.winner !== null ? v.names[v.winner] : '';
  switch (v.endReason) {
    case 'checkmate':
      text = `${winName} wins by checkmate`;
      break;
    case 'resign':
      text = `${winName} wins by resignation`;
      break;
    case 'timeout':
      text = `${winName} wins on time`;
      break;
    case 'stalemate':
      text = 'Draw by stalemate';
      break;
    case 'repetition':
      text = 'Draw by threefold repetition';
      break;
    case 'fifty-move':
      text = 'Draw by fifty-move rule';
      break;
    case 'insufficient':
      text = 'Draw by insufficient material';
      break;
    case 'agreement':
      text = 'Draw by agreement';
      break;
    case 'timeout-insufficient':
      text = 'Draw · timeout vs insufficient material';
      break;
    default:
      text = 'Match over';
  }

  return {
    toAct: [],
    scores,
    status: text,
    outcome: {
      winners: v.winner !== null ? [v.winner] : [],
      // The results title already names the winner.
      text: winName && text.startsWith(winName) ? text.replace(`${winName} wins b`, 'B').replace(`${winName} wins o`, 'O') : text,
    },
  };
}

/** Legal moves helper for the UI (computed from a ChessView). */
export function legalMovesForView(v: ChessView): number[] {
  if (v.over || v.drawOffer !== null) return [];
  const pos = positionFromArrays(v.board, v.turn, v.castling, v.epSquare, v.halfmoveClock, v.fullmoveNumber);
  return generateLegalMoves(pos);
}

export const engine: GameEngine<ChessState, ChessAction, ChessView, ChessSettings> = {
  init,
  parseAction,
  apply,
  tick,
  view: (s) => view(s),
  parseView,
  summary,
  bot: (s, seat, level, rng, now) => botMove(s, seat, level, rng, now),
  botDelayMs: 420,
};
