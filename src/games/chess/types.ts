/**
 * Shared Chess types, constants, square helpers, and packed move encoding.
 * Board indexing: 64-entry array where sq = rank * 8 + file, rank 0 = '1' .. rank 7 = '8', file 0 = 'a' .. file 7 = 'h'.
 */

export const EMPTY = 0;
export const WP = 1;
export const WN = 2;
export const WB = 3;
export const WR = 4;
export const WQ = 5;
export const WK = 6;
export const BP = 7;
export const BN = 8;
export const BB = 9;
export const BR = 10;
export const BQ = 11;
export const BK = 12;

export const PT_NONE = 0;
export const PT_PAWN = 1;
export const PT_KNIGHT = 2;
export const PT_BISHOP = 3;
export const PT_ROOK = 4;
export const PT_QUEEN = 5;
export const PT_KING = 6;

export const CASTLE_WK = 1;
export const CASTLE_WQ = 2;
export const CASTLE_BK = 4;
export const CASTLE_BQ = 8;

export type ChessColor = 'w' | 'b';
export type PromoPiece = 'q' | 'r' | 'b' | 'n';
export type ClockSetting = 'none' | '5+0' | '10+5' | '15+10';
export type BotColorSetting = 'random' | 'white' | 'black';

export interface ChessSettings {
  clock: ClockSetting;
  botColor: BotColorSetting;
  showHints: boolean;
  flip: boolean;
}

export type ChessAction =
  | { t: 'move'; from: string; to: string; promo?: PromoPiece }
  | { t: 'resign' }
  | { t: 'offerDraw' }
  | { t: 'acceptDraw' }
  | { t: 'declineDraw' }
  | { t: 'undo' };

export type EndReason =
  | 'checkmate'
  | 'stalemate'
  | 'repetition'
  | 'fifty-move'
  | 'insufficient'
  | 'resign'
  | 'agreement'
  | 'timeout'
  | 'timeout-insufficient';

export interface ChessLastMove {
  from: number;
  to: number;
  promo: PromoPiece | null;
  piece: number;
  captured: number;
  castle: 'K' | 'Q' | null;
  ep: boolean;
  san: string;
}

export interface ChessClockView {
  ms: [number, number];
  baseMs: number;
  incMs: number;
  ticks: number;
}

export interface ChessView {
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
  drawOffer: 0 | 1 | null;
  botSeats: [boolean, boolean];
  canUndo: boolean;
  over: boolean;
  endReason: EndReason | null;
  winner: 0 | 1 | null;
  clock: ChessClockView | null;
  settings: ChessSettings;
}

// Move flags in packed 32-bit move integer
export const MF_NORMAL = 0;
export const MF_DOUBLE = 1;
export const MF_EP = 2;
export const MF_CASTLE_K = 3;
export const MF_CASTLE_Q = 4;

export function packMove(from: number, to: number, promoType = 0, flag = MF_NORMAL, captured = 0): number {
  return (from & 63) | ((to & 63) << 6) | ((promoType & 7) << 12) | ((flag & 7) << 15) | ((captured & 15) << 18);
}

export const moveFrom = (m: number): number => m & 63;
export const moveTo = (m: number): number => (m >>> 6) & 63;
export const movePromo = (m: number): number => (m >>> 12) & 7;
export const moveFlag = (m: number): number => (m >>> 15) & 7;
export const moveCaptured = (m: number): number => (m >>> 18) & 15;

export const pieceColorIdx = (p: number): number => (p === 0 ? -1 : p <= 6 ? 0 : 1);
export const pieceColor = (p: number): ChessColor | null => (p === 0 ? null : p <= 6 ? 'w' : 'b');
export const pieceType = (p: number): number => (p === 0 ? 0 : p <= 6 ? p : p - 6);
export const makePiece = (colorIdx: number, pt: number): number => (colorIdx === 0 ? pt : pt + 6);

export const FILES = 'abcdefgh';

export function sqToName(sq: number): string {
  return FILES[sq & 7]! + String((sq >> 3) + 1);
}

export function nameToSq(name: string): number {
  if (typeof name !== 'string' || name.length !== 2) return -1;
  const f = name.charCodeAt(0) - 97;
  const r = name.charCodeAt(1) - 49;
  if (f < 0 || f > 7 || r < 0 || r > 7) return -1;
  return (r << 3) | f;
}

export function promoCharToType(ch: PromoPiece): number {
  switch (ch) {
    case 'n':
      return PT_KNIGHT;
    case 'b':
      return PT_BISHOP;
    case 'r':
      return PT_ROOK;
    case 'q':
      return PT_QUEEN;
  }
}

export function promoTypeToChar(pt: number): PromoPiece | null {
  switch (pt) {
    case PT_KNIGHT:
      return 'n';
    case PT_BISHOP:
      return 'b';
    case PT_ROOK:
      return 'r';
    case PT_QUEEN:
      return 'q';
    default:
      return null;
  }
}

export const PIECE_MATERIAL: readonly number[] = [0, 1, 3, 3, 5, 9, 0];
