/**
 * Backgammon types, constants, and settings definitions.
 * Canonical point numbering (Seat 0's perspective):
 * - Points 1..24 stored at board[0..23] (>0 = Seat 0, <0 = Seat 1).
 * - Seat 0 moves 24 -> 1 -> OFF (25); home board is 1..6.
 * - Seat 1 moves 1 -> 24 -> OFF (25); home board is 19..24.
 * - BAR = 0, OFF = 25.
 */
import type { Seat } from '../types';

export const BAR = 0;
export const OFF = 25;

export type MatchTarget = 1 | 3 | 5 | 7;

export interface BGSettings {
  match: MatchTarget;
  cube: boolean;
  autoEnd: boolean;
}

export const DEFAULT_SETTINGS: BGSettings = {
  match: 1,
  cube: true,
  autoEnd: true,
};

export type BGPhase = 'roll' | 'move' | 'cubeOffer' | 'over';

export interface BGStep {
  from: number; // 0 (BAR) or 1..24
  to: number; // 1..24 or 25 (OFF)
  die: number; // 1..6
  hit: boolean;
}

export interface BGLastMove {
  seat: Seat;
  from: number;
  to: number;
  hit: boolean;
  undo?: boolean;
  seq: number;
}

export interface BGLastRoll {
  seat: Seat;
  dice: [number, number];
  opening: boolean;
  noMoves: boolean;
  seq: number;
}

export interface BGGameResult {
  gameNumber: number;
  winner: Seat;
  mult: 1 | 2 | 3;
  cubeValue: number;
  points: number;
  byDrop: boolean;
}

/** A whole finished turn, for the story line and the marks on the board. */
export interface BGLastPlay {
  seat: Seat;
  dice: [number, number];
  /** Empty when the roll had no legal move. */
  moves: BGStep[];
}

export interface BGTurnSnapshot {
  board: number[];
  bar: [number, number];
  off: [number, number];
  diceLeft: number[];
  turnMoves: BGStep[];
}

export interface BGState {
  names: [string, string];
  board: number[]; // length 24: points 1..24
  bar: [number, number];
  off: [number, number];
  turn: Seat;
  phase: BGPhase;
  diceRolled: [number, number];
  diceLeft: number[];
  turnMoves: BGStep[];
  turnHistory: BGTurnSnapshot[];
  cubeValue: number;
  cubeOwner: Seat | null;
  cubeOfferedBy: Seat | null;
  scores: [number, number];
  targetScore: MatchTarget;
  gameNumber: number;
  isCrawford: boolean;
  crawfordUsed: boolean;
  over: boolean;
  winner: Seat | null;
  lastRoll: BGLastRoll | null;
  lastMove: BGLastMove | null;
  lastGameResult: BGGameResult | null;
  /** The last finished turn of this game. */
  lastPlay: BGLastPlay | null;
  /** Pips still to go for both, at the start of this game and after every turn. */
  race: [number, number][];
  /** Checkers each side has sent to the bar in this match. */
  hits: [number, number];
  /** Every finished game of the match. */
  log: BGGameResult[];
  rollSeq: number;
  moveSeq: number;
  settings: BGSettings;
  rng: number;
}

export type BGAction =
  | { t: 'roll' }
  | { t: 'move'; from: number; to: number }
  | { t: 'undoMove' }
  | { t: 'endTurn' }
  | { t: 'double' }
  | { t: 'take' }
  | { t: 'drop' };

export type BGView = Omit<BGState, 'rng' | 'turnHistory'> & {
  canUndo: boolean;
};

export interface CompletePlay {
  moves: BGStep[];
  board: number[];
  bar: [number, number];
  off: [number, number];
}
