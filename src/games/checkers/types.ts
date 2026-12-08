/**
 * Checkers / Draughts shared types and constants.
 */
import type { Seat } from '../types';

export type CheckersVariant = 'english' | 'international';

export interface CheckersSettings {
  variant: CheckersVariant;
  /** English Checkers rule: when on (default), captures are mandatory. Always enforced in International. */
  forcedCapture: boolean;
  /** Draw after N moves (plies) without capture or promotion. */
  drawAfter: number;
}

export type CheckersAction = {
  t: 'move';
  path: number[];
};

export interface CheckersMove {
  path: number[];
  captured: number[];
  promoted: boolean;
}

export interface CheckersLastMove {
  seat: Seat;
  path: number[];
  captured: number[];
  promoted: boolean;
}

export type CheckersEndReason = 'no-pieces' | 'no-moves' | 'no-progress' | 'repetition';

export interface CheckersState {
  names: [string, string];
  size: 8 | 10;
  /** Flat row-major board of length size*size: 0=empty, 1=S0 man, 2=S0 king, -1=S1 man, -2=S1 king. */
  board: number[];
  turn: 0 | 1;
  moves: number;
  noProgress: number;
  lastMove: CheckersLastMove | null;
  over: boolean;
  winner: 0 | 1 | null;
  endReason: CheckersEndReason | null;
  settings: CheckersSettings;
  positionCounts: Record<string, number>;
}

export type CheckersView = Omit<CheckersState, 'positionCounts'>;

export const MAN_0 = 1;
export const KING_0 = 2;
export const MAN_1 = -1;
export const KING_1 = -2;
