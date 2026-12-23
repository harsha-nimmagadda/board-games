/**
 * Pachisi: pure, deterministic game engine (see src/games/types.ts and PLAN.md).
 * Cowrie shell throws, banked throws split across pieces, castles, captures, and 2v2 partnerships.
 */
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj, pick } from '../util';
import {
  isCastleProgress,
  isCrossCell,
  isOnOuterTrack,
  progressToCell,
  progressToTrack,
  seatArms,
  type PachisiCell,
} from './board';
import { botMove } from './bot';

/** Time to see the shells land and read that nothing can move, before the turn passes by itself. */
export const AUTO_PASS_DELAY_MS = 2400;

/** Cowrie score indexed by mouths-up count (0..6). */
export const COWRIE_SCORES = [25, 10, 2, 3, 4, 5, 6] as const;
export const VALID_SCORES = new Set<number>(COWRIE_SCORES);

export interface PachisiSettings {
  /** Which throws allow a piece to enter the board from Charkoni (start). */
  graceThrows: '10,25' | '6,10,25';
  /** In 4-player matches, pair opposite seats (Red+Yellow vs Green+Blue). */
  teams: boolean;
  /** Capturing an opponent piece grants an extra throw. */
  extraOnCapture: boolean;
}

export const DEFAULT_SETTINGS: PachisiSettings = {
  graceThrows: '10,25',
  teams: true,
  extraOnCapture: true,
};

export function parseSettings(x: unknown): PachisiSettings {
  const o = isObj(x) ? x : {};
  return {
    graceThrows: pick(o.graceThrows, ['10,25', '6,10,25'] as const, DEFAULT_SETTINGS.graceThrows),
    teams: bool(o.teams, DEFAULT_SETTINGS.teams),
    extraOnCapture: bool(o.extraOnCapture, DEFAULT_SETTINGS.extraOnCapture),
  };
}

export interface PachisiLastRoll {
  seat: Seat;
  /** 6 cowrie shells: 1 = mouth up, 0 = mouth down. */
  shells: number[];
  score: number;
  bonusThrow: boolean;
}

export interface PachisiCaptured {
  seat: Seat;
  piece: number;
}

export interface PachisiLastMove {
  seat: Seat;
  piece: number;
  roll: number;
  from: number;
  to: number;
  path: PachisiCell[];
  captured: PachisiCaptured[];
  reachedHome: boolean;
  extraThrow: boolean;
}

export interface PachisiState {
  names: string[];
  /** Board arm index (0..3) per seat. */
  arms: number[];
  /** Per-seat 4 piece positions: 0 = Charkoni (start), 1..7 = down mid, 8..75 = outer track, 76..83 = up mid, 84 = Home. */
  pieces: number[][];
  captures: number[];
  /** Most squares each seat has thrown in one turn, for the results. */
  best: number[];
  /** Squares thrown so far this turn. */
  thrown: number;
  turn: Seat;
  /** Number of throws still available this turn (1 at turn start; +1 on 6/10/25 or capture). */
  throwsLeft: number;
  /** Unused throws banked in the current turn. */
  banked: number[];
  lastRoll: PachisiLastRoll | null;
  lastMove: PachisiLastMove | null;
  throwSeq: number;
  moveSeq: number;
  turnActionAt: number;
  over: boolean;
  winners: Seat[];
  settings: PachisiSettings;
  rng: number;
}

export type PachisiAction =
  | { t: 'throw' }
  | { t: 'move'; piece: number; use: number }
  | { t: 'pass' };

export type PachisiView = Omit<PachisiState, 'rng' | 'turnActionAt' | 'thrown'>;

export function cowrieScore(mouthsUp: number): number {
  return COWRIE_SCORES[mouthsUp] ?? 2;
}

export function isGraceThrow(settings: PachisiSettings, score: number): boolean {
  if (score === 10 || score === 25) return true;
  return settings.graceThrows === '6,10,25' && score === 6;
}

export function isBonusRollScore(score: number): boolean {
  return score === 6 || score === 10 || score === 25;
}

export function arePartners(settings: PachisiSettings, nPlayers: number, a: Seat, b: Seat): boolean {
  return nPlayers === 4 && settings.teams && a !== b && a % 2 === b % 2;
}

export function partnerOf(settings: PachisiSettings, nPlayers: number, seat: Seat): Seat | null {
  return nPlayers === 4 && settings.teams ? (seat + 2) % 4 : null;
}

export function init(players: PlayerInfo[], st: PachisiSettings, seed: number, now = 0): PachisiState {
  const settings = parseSettings(st);
  const arms = seatArms(players.length);
  return {
    names: players.map((p) => p.name),
    arms,
    pieces: players.map(() => [0, 0, 0, 0]),
    captures: players.map(() => 0),
    best: players.map(() => 0),
    thrown: 0,
    turn: 0,
    throwsLeft: 1,
    banked: [],
    lastRoll: null,
    lastMove: null,
    throwSeq: 0,
    moveSeq: 0,
    turnActionAt: now,
    over: false,
    winners: [],
    settings,
    rng: makeRng(seed).state(),
  };
}

function nextActiveSeat(current: Seat, n: number, pieces: readonly (readonly number[])[]): Seat {
  for (let i = 1; i <= n; i++) {
    const s = (current + i) % n;
    if (pieces[s]!.some((p) => p < 84)) return s;
  }
  return current;
}

export interface ComputedMove {
  from: number;
  to: number;
  path: PachisiCell[];
  captured: PachisiCaptured[];
}

/** Compute the move result of advancing `seat`'s `pieceIdx` by `roll`, or null if illegal. */
export function computeMove(
  s: Pick<PachisiState, 'pieces' | 'arms' | 'settings'>,
  seat: Seat,
  pieceIdx: number,
  roll: number,
): ComputedMove | null {
  const myPieces = s.pieces[seat];
  if (!myPieces || pieceIdx < 0 || pieceIdx >= 4) return null;
  if (!VALID_SCORES.has(roll)) return null;

  const from = myPieces[pieceIdx]!;
  if (from >= 84) return null;

  if (from === 0 && !isGraceThrow(s.settings, roll)) return null;

  const to = from + roll;
  // Cannot stop 1 step short of Home (83) because 6 cowrie shells cannot roll 1.
  if (to === 83 || to > 84) return null;

  const arm = s.arms[seat]!;
  const path: PachisiCell[] = [];
  for (let p = from + 1; p <= to; p++) {
    path.push(progressToCell(arm, p));
  }

  const captured: PachisiCaptured[] = [];
  if (isOnOuterTrack(to) && !isCastleProgress(arm, to)) {
    const targetTrack = progressToTrack(arm, to);
    const n = s.pieces.length;
    for (let o = 0; o < n; o++) {
      if (o === seat || arePartners(s.settings, n, seat, o)) continue;
      const oArm = s.arms[o]!;
      const oPieces = s.pieces[o]!;
      for (let pi = 0; pi < 4; pi++) {
        const op = oPieces[pi]!;
        if (isOnOuterTrack(op) && progressToTrack(oArm, op) === targetTrack) {
          captured.push({ seat: o, piece: pi });
        }
      }
    }
  }

  return { from, to, path, captured };
}

/** Return piece indices (0..3) that can legally move for `seat` using `roll`. */
export function legalPiecesForRoll(
  s: Pick<PachisiState, 'pieces' | 'arms' | 'settings'>,
  seat: Seat,
  roll: number,
): number[] {
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    if (computeMove(s, seat, i, roll) !== null) out.push(i);
  }
  return out;
}

/** Pieces that give different moves with `roll`: pieces on the same square are one choice. */
export function choicesFor(s: Pick<PachisiState, 'pieces' | 'arms' | 'settings'>, seat: Seat, roll: number): number[] {
  const seen = new Set<number>();
  return legalPiecesForRoll(s, seat, roll).filter((i) => {
    const pos = s.pieces[seat]![i]!;
    return !seen.has(pos) && !!seen.add(pos);
  });
}

/** True if `seat` has at least one legal move using any banked throw in `banked`. */
export function hasAnyLegalMove(
  s: Pick<PachisiState, 'pieces' | 'arms' | 'settings' | 'banked'>,
  seat: Seat,
): boolean {
  for (const roll of s.banked) {
    if (legalPiecesForRoll(s, seat, roll).length > 0) return true;
  }
  return false;
}

/** Return all distinct legal `(piece, use)` pairs for `seat` given `s.banked`. */
export function legalMovesFor(
  s: Pick<PachisiState, 'pieces' | 'arms' | 'settings' | 'banked'>,
  seat: Seat,
): { piece: number; use: number; roll: number }[] {
  const out: { piece: number; use: number; roll: number }[] = [];
  for (let use = 0; use < s.banked.length; use++) {
    const roll = s.banked[use]!;
    for (let piece = 0; piece < 4; piece++) {
      if (computeMove(s, seat, piece, roll) !== null) {
        out.push({ piece, use, roll });
      }
    }
  }
  return out;
}

/** Apply a cowrie shell throw for `seat`. Returns null if illegal or out of turn. */
export function throwCowries(s: PachisiState, seat: Seat, now = 0): PachisiState | null {
  const n = s.names.length;
  if (s.over || seat !== s.turn || seat < 0 || seat >= n || s.throwsLeft <= 0) return null;
  if (s.pieces[seat]!.every((p) => p === 84)) return null;

  const rng = makeRng(s.rng);
  const shells = Array.from({ length: 6 }, () => rng.int(2));
  const mouthsUp = shells.reduce((acc, v) => acc + v, 0);
  const score = cowrieScore(mouthsUp);
  const bonusThrow = isBonusRollScore(score) && s.banked.length < 23;
  const banked = [...s.banked, score];
  const throwsLeft = Math.min(24, s.throwsLeft - 1 + (bonusThrow ? 1 : 0));
  const thrown = s.thrown + score;

  return {
    ...s,
    throwsLeft,
    banked,
    thrown,
    best: s.best.map((b, i) => (i === seat ? Math.max(b, thrown) : b)),
    lastRoll: { seat, shells, score, bonusThrow },
    throwSeq: s.throwSeq + 1,
    turnActionAt: now,
    rng: rng.state(),
  };
}

/** Apply a piece move using `s.banked[useIdx]`. Returns null if illegal. */
export function movePiece(
  s: PachisiState,
  seat: Seat,
  pieceIdx: number,
  useIdx: number,
  now = 0,
): PachisiState | null {
  const n = s.names.length;
  if (s.over || seat !== s.turn || seat < 0 || seat >= n) return null;
  if (!isInt(pieceIdx, 0, 3) || !isInt(useIdx, 0, s.banked.length - 1)) return null;

  const roll = s.banked[useIdx]!;
  const mv = computeMove(s, seat, pieceIdx, roll);
  if (!mv) return null;

  const pieces = s.pieces.map((arr) => arr.slice());
  const captures = s.captures.slice();

  pieces[seat]![pieceIdx] = mv.to;
  for (const cap of mv.captured) {
    pieces[cap.seat]![cap.piece] = 0;
  }
  if (mv.captured.length > 0) {
    captures[seat] = captures[seat]! + mv.captured.length;
  }

  const reachedHome = mv.to === 84;
  const seatAllHome = pieces[seat]!.every((p) => p === 84);
  const partner = partnerOf(s.settings, n, seat);
  const partnerAllHome = partner === null ? true : pieces[partner]!.every((p) => p === 84);
  const over = seatAllHome && partnerAllHome;
  const winners: Seat[] = over
    ? partner !== null
      ? seat < partner
        ? [seat, partner]
        : [partner, seat]
      : [seat]
    : [];

  let nextBanked = s.banked.filter((_, i) => i !== useIdx);
  const gotCaptureBonus = mv.captured.length > 0 && s.settings.extraOnCapture;
  let nextThrowsLeft = s.throwsLeft + (gotCaptureBonus ? 1 : 0);
  let nextTurn = seat;
  let thrown = s.thrown;

  if (over) {
    nextBanked = [];
    nextThrowsLeft = 0;
  } else if (seatAllHome || (nextBanked.length === 0 && nextThrowsLeft === 0)) {
    nextBanked = [];
    nextThrowsLeft = 1;
    nextTurn = nextActiveSeat(seat, n, pieces);
    thrown = 0;
  } else {
    nextThrowsLeft = Math.min(24, nextThrowsLeft);
  }

  return {
    ...s,
    pieces,
    captures,
    thrown,
    turn: nextTurn,
    throwsLeft: nextThrowsLeft,
    banked: nextBanked,
    lastMove: {
      seat,
      piece: pieceIdx,
      roll,
      from: mv.from,
      to: mv.to,
      path: mv.path,
      captured: mv.captured,
      reachedHome,
      extraThrow: gotCaptureBonus,
    },
    moveSeq: s.moveSeq + 1,
    turnActionAt: now,
    over,
    winners,
  };
}

/** Pass the remainder of the turn when `throwsLeft === 0` and no banked throw has a legal move. */
export function passTurn(s: PachisiState, seat: Seat, now = 0): PachisiState | null {
  const n = s.names.length;
  if (s.over || seat !== s.turn || seat < 0 || seat >= n) return null;
  if (s.throwsLeft > 0 || hasAnyLegalMove(s, seat)) return null;

  return {
    ...s,
    turn: nextActiveSeat(seat, n, s.pieces),
    throwsLeft: 1,
    banked: [],
    thrown: 0,
    turnActionAt: now,
  };
}

export function applyAction(s: PachisiState, seat: Seat, a: PachisiAction, now: number): PachisiState | null {
  if (a.t === 'throw') return throwCowries(s, seat, now);
  if (a.t === 'pass') return passTurn(s, seat, now);
  return movePiece(s, seat, a.piece, a.use, now);
}

export function tick(s: PachisiState, now: number): PachisiState | null {
  if (s.over || s.throwsLeft > 0 || hasAnyLegalMove(s, s.turn)) return null;
  if (now - s.turnActionAt < AUTO_PASS_DELAY_MS) return null;
  return passTurn(s, s.turn, now);
}

export function view(s: PachisiState): PachisiView {
  return {
    names: s.names,
    arms: s.arms,
    pieces: s.pieces,
    captures: s.captures,
    best: s.best,
    turn: s.turn,
    throwsLeft: s.throwsLeft,
    banked: s.banked,
    lastRoll: s.lastRoll,
    lastMove: s.lastMove,
    throwSeq: s.throwSeq,
    moveSeq: s.moveSeq,
    over: s.over,
    winners: s.winners,
    settings: s.settings,
  };
}

function isValidCell(c: unknown): c is PachisiCell {
  return isObj(c) && isInt(c.col, 0, 18) && isInt(c.row, 0, 18) && isCrossCell(c.col, c.row);
}

export function parseView(x: unknown): PachisiView | null {
  if (!isObj(x)) return null;
  const {
    names,
    arms,
    pieces,
    captures,
    best,
    turn,
    throwsLeft,
    banked,
    lastRoll,
    lastMove,
    throwSeq,
    moveSeq,
    over,
    winners,
    settings,
  } = x;

  if (!Array.isArray(names) || names.length < 2 || names.length > 4) return null;
  if (!names.every((nm) => typeof nm === 'string' && nm.length <= 40)) return null;
  const n = names.length;

  const expectedArms = seatArms(n);
  if (!isIntArray(arms, n, 0, 3) || !arms.every((a, i) => a === expectedArms[i])) return null;

  if (!isObj(settings)) return null;
  if (settings.graceThrows !== '10,25' && settings.graceThrows !== '6,10,25') return null;
  if (typeof settings.teams !== 'boolean' || typeof settings.extraOnCapture !== 'boolean') return null;

  if (!Array.isArray(pieces) || pieces.length !== n) return null;
  if (!pieces.every((arr) => isIntArray(arr, 4, 0, 84))) return null;
  if (!isIntArray(captures, n, 0, 1e6) || !isIntArray(best, n, 0, 1e4)) return null;
  if (!isInt(turn, 0, n - 1)) return null;
  if (!isInt(throwsLeft, 0, 24)) return null;
  if (!Array.isArray(banked) || banked.length > 25 || !banked.every((v) => typeof v === 'number' && VALID_SCORES.has(v))) {
    return null;
  }
  if (!isInt(throwSeq, 0, 1e7) || !isInt(moveSeq, 0, 1e7) || typeof over !== 'boolean') return null;

  if (!isIntArray(winners, null, 0, n - 1) || new Set(winners).size !== winners.length) return null;
  if (over && winners.length === 0) return null;
  if (!over && winners.length > 0) return null;

  if (lastRoll !== null) {
    if (!isObj(lastRoll)) return null;
    if (!isInt(lastRoll.seat, 0, n - 1)) return null;
    if (!isIntArray(lastRoll.shells, 6, 0, 1)) return null;
    if (typeof lastRoll.score !== 'number' || !VALID_SCORES.has(lastRoll.score)) return null;
    if (typeof lastRoll.bonusThrow !== 'boolean') return null;
  }

  if (lastMove !== null) {
    if (!isObj(lastMove)) return null;
    if (!isInt(lastMove.seat, 0, n - 1) || !isInt(lastMove.piece, 0, 3)) return null;
    if (typeof lastMove.roll !== 'number' || !VALID_SCORES.has(lastMove.roll)) return null;
    if (!isInt(lastMove.from, 0, 84) || !isInt(lastMove.to, 0, 84)) return null;
    if (!Array.isArray(lastMove.path) || lastMove.path.length < 1 || lastMove.path.length > 25) return null;
    if (!lastMove.path.every(isValidCell)) return null;
    if (!Array.isArray(lastMove.captured) || lastMove.captured.length > 12) return null;
    for (const c of lastMove.captured) {
      if (!isObj(c) || !isInt(c.seat, 0, n - 1) || !isInt(c.piece, 0, 3)) return null;
    }
    if (typeof lastMove.reachedHome !== 'boolean' || typeof lastMove.extraThrow !== 'boolean') return null;
  }

  return x as unknown as PachisiView;
}

export function summary(v: PachisiView): ViewSummary {
  const n = v.names.length;
  const scores = v.pieces.map((arr) => {
    const home = arr.filter((p) => p === 84).length;
    return home === 4 ? 'Home!' : `${home}/4`;
  });

  if (v.over) {
    const teamWin = n === 4 && v.settings.teams && v.winners.length === 2;
    const text = `Home in ${v.throwSeq} throws`;
    return {
      toAct: [],
      scores,
      status: teamWin
        ? `${v.names[v.winners[0]!]} & ${v.names[v.winners[1]!]} win!`
        : `${v.names[v.winners[0]!]} wins!`,
      outcome: { winners: v.winners, text },
    };
  }

  const who = v.names[v.turn] ?? '?';
  let status: string;
  if (v.throwsLeft > 0) {
    if (v.lastMove?.extraThrow && v.lastMove.seat === v.turn) {
      status = `${who} throws again`;
    } else if (v.lastRoll?.seat === v.turn && v.lastRoll.bonusThrow) {
      status = `${who} threw ${v.lastRoll.score} · throw again!`;
    } else {
      status = `${who}'s turn · throw cowries`;
    }
  } else if (hasAnyLegalMove(v, v.turn)) {
    status = `${who} to move (${v.banked.join(', ')})`;
  } else {
    status = `${who} threw ${v.banked.join(', ')} · no move`;
  }

  return { toAct: [v.turn], scores, status, outcome: null };
}

export const engine: GameEngine<PachisiState, PachisiAction, PachisiView, PachisiSettings> = {
  init: (players, st, seed, now) => init(players, st, seed, now),
  parseAction(x) {
    if (!isObj(x)) return null;
    if (x.t === 'throw') return { t: 'throw' };
    if (x.t === 'pass') return { t: 'pass' };
    if (x.t === 'move' && isInt(x.piece, 0, 3) && isInt(x.use, 0, 31)) {
      return { t: 'move', piece: x.piece, use: x.use };
    }
    return null;
  },
  apply: (s, seat, a, now) => applyAction(s, seat, a, now),
  tick,
  view: (s) => view(s),
  parseView,
  summary,
  bot: botMove,
  // Long enough to see the shells land or a piece walk before the next bot acts.
  botDelayMs: 1300,
};
