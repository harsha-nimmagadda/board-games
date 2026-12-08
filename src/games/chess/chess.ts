/**
 * Pure Chess board representation, FIDE move generation, SAN formatting, FEN loader, Zobrist hashing, and perft.
 * Zero DOM, zero allocations in the move-generation / make-unmake hot path.
 */
import {
  BB,
  BK,
  BN,
  BP,
  BQ,
  BR,
  CASTLE_BK,
  CASTLE_BQ,
  CASTLE_WK,
  CASTLE_WQ,
  FILES,
  MF_CASTLE_K,
  MF_CASTLE_Q,
  MF_DOUBLE,
  MF_EP,
  MF_NORMAL,
  PT_BISHOP,
  PT_KING,
  PT_KNIGHT,
  PT_PAWN,
  PT_QUEEN,
  PT_ROOK,
  WB,
  WK,
  WN,
  WP,
  WQ,
  WR,
  makePiece,
  moveCaptured,
  moveFlag,
  moveFrom,
  movePromo,
  moveTo,
  nameToSq,
  packMove,
  pieceColorIdx,
  pieceType,
  promoTypeToChar,
  sqToName,
} from './types';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export interface Position {
  board: Int8Array;
  turn: 0 | 1; // 0 = white, 1 = black
  castling: number;
  epSquare: number; // -1 if none, else 0..63
  halfmoveClock: number;
  fullmoveNumber: number;
  kingSq: [number, number];
  hashHi: number;
  hashLo: number;
}

export interface UndoInfo {
  castling: number;
  epSquare: number;
  halfmoveClock: number;
  hashHi: number;
  hashLo: number;
  kingSq0: number;
  kingSq1: number;
  captured: number;
  movedPiece: number;
}

export function createUndo(): UndoInfo {
  return {
    castling: 0,
    epSquare: -1,
    halfmoveClock: 0,
    hashHi: 0,
    hashLo: 0,
    kingSq0: 4,
    kingSq1: 60,
    captured: 0,
    movedPiece: 0,
  };
}

// ---- Precomputed tables ----------------------------------------------------------------------

const CASTLE_MASK = new Uint8Array(64).fill(15);
CASTLE_MASK[0] = ~CASTLE_WQ & 15;
CASTLE_MASK[4] = ~(CASTLE_WK | CASTLE_WQ) & 15;
CASTLE_MASK[7] = ~CASTLE_WK & 15;
CASTLE_MASK[56] = ~CASTLE_BQ & 15;
CASTLE_MASK[60] = ~(CASTLE_BK | CASTLE_BQ) & 15;
CASTLE_MASK[63] = ~CASTLE_BK & 15;

const KNIGHT_TARGETS: number[][] = Array.from({ length: 64 }, (_, sq) => {
  const f = sq & 7;
  const r = sq >> 3;
  const out: number[] = [];
  const deltas = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  for (const [df, dr] of deltas) {
    const nf = f + df!;
    const nr = r + dr!;
    if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) out.push((nr << 3) | nf);
  }
  return out;
});

const KING_TARGETS: number[][] = Array.from({ length: 64 }, (_, sq) => {
  const f = sq & 7;
  const r = sq >> 3;
  const out: number[] = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let df = -1; df <= 1; df++) {
      if (df === 0 && dr === 0) continue;
      const nf = f + df;
      const nr = r + dr;
      if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) out.push((nr << 3) | nf);
    }
  }
  return out;
});

// Ray directions: 0..3 orthogonal (N, S, E, W), 4..7 diagonal (NE, NW, SE, SW)
const RAY_DELTA = [8, -8, 1, -1, 9, 7, -7, -9];
// RAY_DIST[sq * 8 + dir] = max steps from sq in dir
const RAY_DIST = new Uint8Array(64 * 8);
for (let sq = 0; sq < 64; sq++) {
  const f = sq & 7;
  const r = sq >> 3;
  RAY_DIST[sq * 8 + 0] = 7 - r;
  RAY_DIST[sq * 8 + 1] = r;
  RAY_DIST[sq * 8 + 2] = 7 - f;
  RAY_DIST[sq * 8 + 3] = f;
  RAY_DIST[sq * 8 + 4] = Math.min(7 - r, 7 - f);
  RAY_DIST[sq * 8 + 5] = Math.min(7 - r, f);
  RAY_DIST[sq * 8 + 6] = Math.min(r, 7 - f);
  RAY_DIST[sq * 8 + 7] = Math.min(r, f);
}

// ---- Zobrist 32-bit pairs (no BigInt) --------------------------------------------------------

const Z_PIECE_HI = new Uint32Array(13 * 64);
const Z_PIECE_LO = new Uint32Array(13 * 64);
const Z_CASTLE_HI = new Uint32Array(16);
const Z_CASTLE_LO = new Uint32Array(16);
const Z_EP_HI = new Uint32Array(8);
const Z_EP_LO = new Uint32Array(8);
let Z_SIDE_HI = 0;
let Z_SIDE_LO = 0;

(function initZobrist() {
  let seed = 0x9e3779b9;
  const next32 = (): number => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  for (let p = 1; p <= 12; p++) {
    for (let sq = 0; sq < 64; sq++) {
      Z_PIECE_HI[p * 64 + sq] = next32();
      Z_PIECE_LO[p * 64 + sq] = next32();
    }
  }
  for (let c = 0; c < 16; c++) {
    Z_CASTLE_HI[c] = next32();
    Z_CASTLE_LO[c] = next32();
  }
  for (let f = 0; f < 8; f++) {
    Z_EP_HI[f] = next32();
    Z_EP_LO[f] = next32();
  }
  Z_SIDE_HI = next32();
  Z_SIDE_LO = next32();
})();

function hasEpAttacker(board: Int8Array, epSq: number, turn: 0 | 1): boolean {
  if (epSq < 0) return false;
  const f = epSq & 7;
  const enemyPawn = turn === 0 ? WP : BP;
  const pawnRankSq = turn === 0 ? epSq - 8 : epSq + 8;
  if (f > 0 && board[pawnRankSq - 1] === enemyPawn) return true;
  if (f < 7 && board[pawnRankSq + 1] === enemyPawn) return true;
  return false;
}

export function computeHash(pos: Position): void {
  let hi = 0;
  let lo = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = pos.board[sq]!;
    if (p !== 0) {
      const idx = p * 64 + sq;
      hi = (hi ^ Z_PIECE_HI[idx]!) >>> 0;
      lo = (lo ^ Z_PIECE_LO[idx]!) >>> 0;
    }
  }
  if (pos.turn === 1) {
    hi = (hi ^ Z_SIDE_HI) >>> 0;
    lo = (lo ^ Z_SIDE_LO) >>> 0;
  }
  hi = (hi ^ Z_CASTLE_HI[pos.castling]!) >>> 0;
  lo = (lo ^ Z_CASTLE_LO[pos.castling]!) >>> 0;
  if (pos.epSquare >= 0 && hasEpAttacker(pos.board, pos.epSquare, pos.turn)) {
    const f = pos.epSquare & 7;
    hi = (hi ^ Z_EP_HI[f]!) >>> 0;
    lo = (lo ^ Z_EP_LO[f]!) >>> 0;
  }
  pos.hashHi = hi;
  pos.hashLo = lo;
}

// ---- Clone / Creation / FEN ------------------------------------------------------------------

export function clonePosition(pos: Position): Position {
  return {
    board: pos.board.slice(),
    turn: pos.turn,
    castling: pos.castling,
    epSquare: pos.epSquare,
    halfmoveClock: pos.halfmoveClock,
    fullmoveNumber: pos.fullmoveNumber,
    kingSq: [pos.kingSq[0], pos.kingSq[1]],
    hashHi: pos.hashHi,
    hashLo: pos.hashLo,
  };
}

export function positionFromArrays(
  board: readonly number[],
  turn: 'w' | 'b',
  castling: number,
  epSquare: number | null,
  halfmoveClock = 0,
  fullmoveNumber = 1,
): Position {
  const b = new Int8Array(64);
  let k0 = 4;
  let k1 = 60;
  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq] ?? 0;
    b[sq] = p;
    if (p === WK) k0 = sq;
    else if (p === BK) k1 = sq;
  }
  const pos: Position = {
    board: b,
    turn: turn === 'w' ? 0 : 1,
    castling,
    epSquare: epSquare === null ? -1 : epSquare,
    halfmoveClock,
    fullmoveNumber,
    kingSq: [k0, k1],
    hashHi: 0,
    hashLo: 0,
  };
  computeHash(pos);
  return pos;
}

const CHAR_TO_PIECE: Record<string, number> = {
  P: WP, N: WN, B: WB, R: WR, Q: WQ, K: WK,
  p: BP, n: BN, b: BB, r: BR, q: BQ, k: BK,
};
const PIECE_TO_CHAR = ['', 'P', 'N', 'B', 'R', 'Q', 'K', 'p', 'n', 'b', 'r', 'q', 'k'];

export function loadFen(fen: string): Position {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) throw new Error(`Invalid FEN: ${fen}`);
  const [placement, side, castleStr, epStr, halfStr, fullStr] = parts;
  const ranks = placement!.split('/');
  if (ranks.length !== 8) throw new Error(`Invalid FEN placement: ${fen}`);
  const board = new Int8Array(64);
  let k0 = -1;
  let k1 = -1;
  for (let fenRank = 0; fenRank < 8; fenRank++) {
    const r = 7 - fenRank;
    let f = 0;
    for (const ch of ranks[fenRank]!) {
      if (ch >= '1' && ch <= '8') {
        f += ch.charCodeAt(0) - 48;
      } else {
        const p = CHAR_TO_PIECE[ch];
        if (!p || f >= 8) throw new Error(`Invalid FEN char '${ch}' in ${fen}`);
        const sq = (r << 3) | f;
        board[sq] = p;
        if (p === WK) k0 = sq;
        else if (p === BK) k1 = sq;
        f++;
      }
    }
    if (f !== 8) throw new Error(`Invalid FEN rank length in ${fen}`);
  }
  if (k0 < 0 || k1 < 0) throw new Error(`Missing king in FEN: ${fen}`);
  let castling = 0;
  if (castleStr !== '-') {
    if (castleStr!.includes('K')) castling |= CASTLE_WK;
    if (castleStr!.includes('Q')) castling |= CASTLE_WQ;
    if (castleStr!.includes('k')) castling |= CASTLE_BK;
    if (castleStr!.includes('q')) castling |= CASTLE_BQ;
  }
  const epSquare = epStr === '-' ? -1 : nameToSq(epStr!);
  const halfmoveClock = halfStr ? Math.max(0, parseInt(halfStr, 10) || 0) : 0;
  const fullmoveNumber = fullStr ? Math.max(1, parseInt(fullStr, 10) || 1) : 1;
  const pos: Position = {
    board,
    turn: side === 'b' ? 1 : 0,
    castling,
    epSquare,
    halfmoveClock,
    fullmoveNumber,
    kingSq: [k0, k1],
    hashHi: 0,
    hashLo: 0,
  };
  computeHash(pos);
  return pos;
}

export function toFen(pos: Position): string {
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '';
    let empty = 0;
    for (let f = 0; f < 8; f++) {
      const p = pos.board[(r << 3) | f]!;
      if (p === 0) {
        empty++;
      } else {
        if (empty > 0) {
          row += String(empty);
          empty = 0;
        }
        row += PIECE_TO_CHAR[p]!;
      }
    }
    if (empty > 0) row += String(empty);
    rows.push(row);
  }
  let c = '';
  if (pos.castling & CASTLE_WK) c += 'K';
  if (pos.castling & CASTLE_WQ) c += 'Q';
  if (pos.castling & CASTLE_BK) c += 'k';
  if (pos.castling & CASTLE_BQ) c += 'q';
  if (!c) c = '-';
  const ep = pos.epSquare >= 0 ? sqToName(pos.epSquare) : '-';
  return `${rows.join('/')} ${pos.turn === 0 ? 'w' : 'b'} ${c} ${ep} ${pos.halfmoveClock} ${pos.fullmoveNumber}`;
}

// ---- Attack Detection ------------------------------------------------------------------------

export function isSquareAttacked(pos: Position, sq: number, byColor: 0 | 1): boolean {
  const board = pos.board;
  const f = sq & 7;
  const r = sq >> 3;

  // Pawns
  if (byColor === 0) {
    if (r > 0) {
      if (f > 0 && board[sq - 9] === WP) return true;
      if (f < 7 && board[sq - 7] === WP) return true;
    }
  } else {
    if (r < 7) {
      if (f > 0 && board[sq + 7] === BP) return true;
      if (f < 7 && board[sq + 9] === BP) return true;
    }
  }

  // Knights
  const enemyKnight = byColor === 0 ? WN : BN;
  const kTargets = KNIGHT_TARGETS[sq]!;
  for (let i = 0; i < kTargets.length; i++) {
    if (board[kTargets[i]!] === enemyKnight) return true;
  }

  // Kings
  const enemyKing = byColor === 0 ? WK : BK;
  const kgTargets = KING_TARGETS[sq]!;
  for (let i = 0; i < kgTargets.length; i++) {
    if (board[kgTargets[i]!] === enemyKing) return true;
  }

  // Orthogonal rays (R / Q)
  const enemyRook = byColor === 0 ? WR : BR;
  const enemyQueen = byColor === 0 ? WQ : BQ;
  const base = sq * 8;
  for (let dir = 0; dir < 4; dir++) {
    const dist = RAY_DIST[base + dir]!;
    const delta = RAY_DELTA[dir]!;
    let cur = sq;
    for (let step = 0; step < dist; step++) {
      cur += delta;
      const p = board[cur]!;
      if (p !== 0) {
        if (p === enemyRook || p === enemyQueen) return true;
        break;
      }
    }
  }

  // Diagonal rays (B / Q)
  const enemyBishop = byColor === 0 ? WB : BB;
  for (let dir = 4; dir < 8; dir++) {
    const dist = RAY_DIST[base + dir]!;
    const delta = RAY_DELTA[dir]!;
    let cur = sq;
    for (let step = 0; step < dist; step++) {
      cur += delta;
      const p = board[cur]!;
      if (p !== 0) {
        if (p === enemyBishop || p === enemyQueen) return true;
        break;
      }
    }
  }

  return false;
}

export function isInCheck(pos: Position, color: 0 | 1 = pos.turn): boolean {
  return isSquareAttacked(pos, pos.kingSq[color], color === 0 ? 1 : 0);
}

// ---- Move Generation -------------------------------------------------------------------------

export function generatePseudoMoves(pos: Position, out: number[], capturesOnly = false): number {
  let count = 0;
  const board = pos.board;
  const us = pos.turn;
  const them: 0 | 1 = us === 0 ? 1 : 0;

  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq]!;
    if (p === 0 || pieceColorIdx(p) !== us) continue;
    const pt = pieceType(p);

    if (pt === PT_PAWN) {
      const r = sq >> 3;
      const f = sq & 7;
      const push = us === 0 ? 8 : -8;
      const startRank = us === 0 ? 1 : 6;
      const promoRank = us === 0 ? 6 : 1;
      const isPromo = r === promoRank;

      // Forward push
      const one = sq + push;
      if (board[one] === 0) {
        if (isPromo) {
          out[count++] = packMove(sq, one, PT_QUEEN, MF_NORMAL, 0);
          if (!capturesOnly) {
            out[count++] = packMove(sq, one, PT_ROOK, MF_NORMAL, 0);
            out[count++] = packMove(sq, one, PT_BISHOP, MF_NORMAL, 0);
            out[count++] = packMove(sq, one, PT_KNIGHT, MF_NORMAL, 0);
          }
        } else if (!capturesOnly) {
          out[count++] = packMove(sq, one, 0, MF_NORMAL, 0);
          if (r === startRank) {
            const two = one + push;
            if (board[two] === 0) {
              out[count++] = packMove(sq, two, 0, MF_DOUBLE, 0);
            }
          }
        }
      }

      // Captures
      for (const df of [-1, 1]) {
        const nf = f + df;
        if (nf < 0 || nf > 7) continue;
        const target = sq + push + df;
        const cap = board[target]!;
        if (cap !== 0 && pieceColorIdx(cap) === them) {
          if (isPromo) {
            out[count++] = packMove(sq, target, PT_QUEEN, MF_NORMAL, cap);
            out[count++] = packMove(sq, target, PT_ROOK, MF_NORMAL, cap);
            out[count++] = packMove(sq, target, PT_BISHOP, MF_NORMAL, cap);
            out[count++] = packMove(sq, target, PT_KNIGHT, MF_NORMAL, cap);
          } else {
            out[count++] = packMove(sq, target, 0, MF_NORMAL, cap);
          }
        } else if (target === pos.epSquare) {
          const epCap = makePiece(them, PT_PAWN);
          out[count++] = packMove(sq, target, 0, MF_EP, epCap);
        }
      }
    } else if (pt === PT_KNIGHT) {
      const targets = KNIGHT_TARGETS[sq]!;
      for (let i = 0; i < targets.length; i++) {
        const to = targets[i]!;
        const cap = board[to]!;
        if (cap === 0) {
          if (!capturesOnly) out[count++] = packMove(sq, to, 0, MF_NORMAL, 0);
        } else if (pieceColorIdx(cap) === them) {
          out[count++] = packMove(sq, to, 0, MF_NORMAL, cap);
        }
      }
    } else if (pt === PT_BISHOP || pt === PT_ROOK || pt === PT_QUEEN) {
      const startDir = pt === PT_BISHOP ? 4 : 0;
      const endDir = pt === PT_ROOK ? 4 : 8;
      const base = sq * 8;
      for (let dir = startDir; dir < endDir; dir++) {
        const dist = RAY_DIST[base + dir]!;
        const delta = RAY_DELTA[dir]!;
        let to = sq;
        for (let step = 0; step < dist; step++) {
          to += delta;
          const cap = board[to]!;
          if (cap === 0) {
            if (!capturesOnly) out[count++] = packMove(sq, to, 0, MF_NORMAL, 0);
          } else {
            if (pieceColorIdx(cap) === them) out[count++] = packMove(sq, to, 0, MF_NORMAL, cap);
            break;
          }
        }
      }
    } else if (pt === PT_KING) {
      const targets = KING_TARGETS[sq]!;
      for (let i = 0; i < targets.length; i++) {
        const to = targets[i]!;
        const cap = board[to]!;
        if (cap === 0) {
          if (!capturesOnly) out[count++] = packMove(sq, to, 0, MF_NORMAL, 0);
        } else if (pieceColorIdx(cap) === them) {
          out[count++] = packMove(sq, to, 0, MF_NORMAL, cap);
        }
      }

      // Castling
      if (!capturesOnly) {
        if (us === 0 && sq === 4) {
          if ((pos.castling & CASTLE_WK) && board[5] === 0 && board[6] === 0 && board[7] === WR) {
            if (!isSquareAttacked(pos, 4, 1) && !isSquareAttacked(pos, 5, 1) && !isSquareAttacked(pos, 6, 1)) {
              out[count++] = packMove(4, 6, 0, MF_CASTLE_K, 0);
            }
          }
          if ((pos.castling & CASTLE_WQ) && board[3] === 0 && board[2] === 0 && board[1] === 0 && board[0] === WR) {
            if (!isSquareAttacked(pos, 4, 1) && !isSquareAttacked(pos, 3, 1) && !isSquareAttacked(pos, 2, 1)) {
              out[count++] = packMove(4, 2, 0, MF_CASTLE_Q, 0);
            }
          }
        } else if (us === 1 && sq === 60) {
          if ((pos.castling & CASTLE_BK) && board[61] === 0 && board[62] === 0 && board[63] === BR) {
            if (!isSquareAttacked(pos, 60, 0) && !isSquareAttacked(pos, 61, 0) && !isSquareAttacked(pos, 62, 0)) {
              out[count++] = packMove(60, 62, 0, MF_CASTLE_K, 0);
            }
          }
          if ((pos.castling & CASTLE_BQ) && board[59] === 0 && board[58] === 0 && board[57] === 0 && board[56] === BR) {
            if (!isSquareAttacked(pos, 60, 0) && !isSquareAttacked(pos, 59, 0) && !isSquareAttacked(pos, 58, 0)) {
              out[count++] = packMove(60, 58, 0, MF_CASTLE_Q, 0);
            }
          }
        }
      }
    }
  }

  return count;
}

// ---- Make / Unmake Move ----------------------------------------------------------------------

export function makeMove(pos: Position, m: number, undo: UndoInfo): boolean {
  const from = moveFrom(m);
  const to = moveTo(m);
  const promo = movePromo(m);
  const flag = moveFlag(m);
  const board = pos.board;
  const us = pos.turn;
  const them: 0 | 1 = us === 0 ? 1 : 0;

  undo.castling = pos.castling;
  undo.epSquare = pos.epSquare;
  undo.halfmoveClock = pos.halfmoveClock;
  undo.hashHi = pos.hashHi;
  undo.hashLo = pos.hashLo;
  undo.kingSq0 = pos.kingSq[0];
  undo.kingSq1 = pos.kingSq[1];

  const piece = board[from]!;
  undo.movedPiece = piece;
  let captured = board[to]!;
  undo.captured = captured;

  let hi = pos.hashHi;
  let lo = pos.hashLo;

  // Clear old EP from hash if it was hashed
  if (pos.epSquare >= 0 && hasEpAttacker(board, pos.epSquare, us)) {
    const f = pos.epSquare & 7;
    hi = (hi ^ Z_EP_HI[f]!) >>> 0;
    lo = (lo ^ Z_EP_LO[f]!) >>> 0;
  }

  // Clear old castling
  hi = (hi ^ Z_CASTLE_HI[pos.castling]!) >>> 0;
  lo = (lo ^ Z_CASTLE_LO[pos.castling]!) >>> 0;

  // Remove piece from `from`
  hi = (hi ^ Z_PIECE_HI[piece * 64 + from]!) >>> 0;
  lo = (lo ^ Z_PIECE_LO[piece * 64 + from]!) >>> 0;
  board[from] = 0;

  if (flag === MF_EP) {
    const capSq = us === 0 ? to - 8 : to + 8;
    const epCap = board[capSq]!;
    undo.captured = epCap;
    captured = epCap;
    hi = (hi ^ Z_PIECE_HI[epCap * 64 + capSq]!) >>> 0;
    lo = (lo ^ Z_PIECE_LO[epCap * 64 + capSq]!) >>> 0;
    board[capSq] = 0;
  } else if (captured !== 0) {
    hi = (hi ^ Z_PIECE_HI[captured * 64 + to]!) >>> 0;
    lo = (lo ^ Z_PIECE_LO[captured * 64 + to]!) >>> 0;
  }

  const placed = promo !== 0 ? makePiece(us, promo) : piece;
  board[to] = placed;
  hi = (hi ^ Z_PIECE_HI[placed * 64 + to]!) >>> 0;
  lo = (lo ^ Z_PIECE_LO[placed * 64 + to]!) >>> 0;

  // Handle castling rook
  if (flag === MF_CASTLE_K) {
    const rFrom = us === 0 ? 7 : 63;
    const rTo = us === 0 ? 5 : 61;
    const rook = board[rFrom]!;
    board[rFrom] = 0;
    board[rTo] = rook;
    hi = (hi ^ Z_PIECE_HI[rook * 64 + rFrom]! ^ Z_PIECE_HI[rook * 64 + rTo]!) >>> 0;
    lo = (lo ^ Z_PIECE_LO[rook * 64 + rFrom]! ^ Z_PIECE_LO[rook * 64 + rTo]!) >>> 0;
  } else if (flag === MF_CASTLE_Q) {
    const rFrom = us === 0 ? 0 : 56;
    const rTo = us === 0 ? 3 : 59;
    const rook = board[rFrom]!;
    board[rFrom] = 0;
    board[rTo] = rook;
    hi = (hi ^ Z_PIECE_HI[rook * 64 + rFrom]! ^ Z_PIECE_HI[rook * 64 + rTo]!) >>> 0;
    lo = (lo ^ Z_PIECE_LO[rook * 64 + rFrom]! ^ Z_PIECE_LO[rook * 64 + rTo]!) >>> 0;
  }

  if (piece === WK) pos.kingSq[0] = to;
  else if (piece === BK) pos.kingSq[1] = to;

  pos.castling = pos.castling & CASTLE_MASK[from]! & CASTLE_MASK[to]!;
  hi = (hi ^ Z_CASTLE_HI[pos.castling]!) >>> 0;
  lo = (lo ^ Z_CASTLE_LO[pos.castling]!) >>> 0;

  pos.epSquare = flag === MF_DOUBLE ? (from + to) >> 1 : -1;
  pos.turn = them;
  hi = (hi ^ Z_SIDE_HI) >>> 0;
  lo = (lo ^ Z_SIDE_LO) >>> 0;

  if (pos.epSquare >= 0 && hasEpAttacker(board, pos.epSquare, them)) {
    const f = pos.epSquare & 7;
    hi = (hi ^ Z_EP_HI[f]!) >>> 0;
    lo = (lo ^ Z_EP_LO[f]!) >>> 0;
  }

  pos.halfmoveClock = captured !== 0 || pieceType(piece) === PT_PAWN ? 0 : pos.halfmoveClock + 1;
  if (us === 1) pos.fullmoveNumber++;
  pos.hashHi = hi;
  pos.hashLo = lo;

  // Reject illegal moves leaving own king in check
  if (isSquareAttacked(pos, pos.kingSq[us], them)) {
    unmakeMove(pos, m, undo);
    return false;
  }
  return true;
}

export function unmakeMove(pos: Position, m: number, undo: UndoInfo): void {
  const from = moveFrom(m);
  const to = moveTo(m);
  const flag = moveFlag(m);
  const board = pos.board;

  const us: 0 | 1 = pos.turn === 0 ? 1 : 0;
  pos.turn = us;
  if (us === 1) pos.fullmoveNumber--;

  pos.castling = undo.castling;
  pos.epSquare = undo.epSquare;
  pos.halfmoveClock = undo.halfmoveClock;
  pos.hashHi = undo.hashHi;
  pos.hashLo = undo.hashLo;
  pos.kingSq[0] = undo.kingSq0;
  pos.kingSq[1] = undo.kingSq1;

  // Undo castling rook
  if (flag === MF_CASTLE_K) {
    const rFrom = us === 0 ? 7 : 63;
    const rTo = us === 0 ? 5 : 61;
    board[rFrom] = board[rTo]!;
    board[rTo] = 0;
  } else if (flag === MF_CASTLE_Q) {
    const rFrom = us === 0 ? 0 : 56;
    const rTo = us === 0 ? 3 : 59;
    board[rFrom] = board[rTo]!;
    board[rTo] = 0;
  }

  board[from] = undo.movedPiece;
  if (flag === MF_EP) {
    board[to] = 0;
    const capSq = us === 0 ? to - 8 : to + 8;
    board[capSq] = undo.captured;
  } else {
    board[to] = undo.captured;
  }
}

const SCRATCH_MOVES = new Array<number>(256);

export function generateLegalMoves(pos: Position): number[] {
  const n = generatePseudoMoves(pos, SCRATCH_MOVES, false);
  const legal: number[] = [];
  const undo = createUndo();
  for (let i = 0; i < n; i++) {
    const m = SCRATCH_MOVES[i]!;
    if (makeMove(pos, m, undo)) {
      legal.push(m);
      unmakeMove(pos, m, undo);
    }
  }
  return legal;
}

export function hasAnyLegalMove(pos: Position): boolean {
  const pseudo: number[] = [];
  const n = generatePseudoMoves(pos, pseudo, false);
  const undo = createUndo();
  for (let i = 0; i < n; i++) {
    const m = pseudo[i]!;
    if (makeMove(pos, m, undo)) {
      unmakeMove(pos, m, undo);
      return true;
    }
  }
  return false;
}

// ---- Repetition Key, Material & SAN ----------------------------------------------------------

/** Exact FIDE position key for threefold repetition (board + turn + castling + legally available EP). */
export function positionKey(pos: Position): string {
  let bStr = '';
  let empty = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = pos.board[sq]!;
    if (p === 0) {
      empty++;
    } else {
      if (empty > 0) {
        bStr += String(empty);
        empty = 0;
      }
      bStr += PIECE_TO_CHAR[p]!;
    }
  }
  if (empty > 0) bStr += String(empty);

  let epKey = '-';
  if (pos.epSquare >= 0 && hasEpAttacker(pos.board, pos.epSquare, pos.turn)) {
    // Verify at least one EP capture is actually legal (not pinned)
    const us = pos.turn;
    const epSq = pos.epSquare;
    const f = epSq & 7;
    const pawnRankSq = us === 0 ? epSq - 8 : epSq + 8;
    const ourPawn = makePiece(us, PT_PAWN);
    const undo = createUndo();
    for (const df of [-1, 1]) {
      const nf = f + df;
      if (nf < 0 || nf > 7) continue;
      const from = pawnRankSq + df;
      if (pos.board[from] === ourPawn) {
        const m = packMove(from, epSq, 0, MF_EP, makePiece(us === 0 ? 1 : 0, PT_PAWN));
        if (makeMove(pos, m, undo)) {
          epKey = sqToName(epSq);
          unmakeMove(pos, m, undo);
          break;
        }
      }
    }
  }

  return `${bStr}|${pos.turn}|${pos.castling}|${epKey}`;
}

/** FIDE dead-position check: K vs K, K+B vs K, K+N vs K, K+B vs K+B on same square color. */
export function isInsufficientMaterial(board: Int8Array | readonly number[]): boolean {
  let wBishops = 0;
  let bBishops = 0;
  let wKnights = 0;
  let bKnights = 0;
  let wBishopColor = -1;
  let bBishopColor = -1;

  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq]!;
    if (p === 0 || p === WK || p === BK) continue;
    const pt = pieceType(p);
    if (pt === PT_PAWN || pt === PT_ROOK || pt === PT_QUEEN) return false;
    const sqColor = ((sq >> 3) + (sq & 7)) & 1;
    if (p === WN) wKnights++;
    else if (p === BN) bKnights++;
    else if (p === WB) {
      wBishops++;
      wBishopColor = sqColor;
    } else if (p === BB) {
      bBishops++;
      bBishopColor = sqColor;
    }
  }

  const wMinors = wBishops + wKnights;
  const bMinors = bBishops + bKnights;
  if (wMinors === 0 && bMinors === 0) return true;
  if (wMinors === 1 && bMinors === 0) return true;
  if (bMinors === 1 && wMinors === 0) return true;
  if (wBishops === 1 && bBishops === 1 && wKnights === 0 && bKnights === 0 && wBishopColor === bBishopColor) return true;
  return false;
}

/** True if `colorIdx` has sufficient material to win on time (more than lone K, K+B, or K+N). */
export function hasSufficientMaterialForWin(board: Int8Array | readonly number[], colorIdx: 0 | 1): boolean {
  let minors = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq]!;
    if (p === 0 || pieceColorIdx(p) !== colorIdx) continue;
    const pt = pieceType(p);
    if (pt === PT_PAWN || pt === PT_ROOK || pt === PT_QUEEN) return true;
    if (pt === PT_BISHOP || pt === PT_KNIGHT) {
      minors++;
      if (minors >= 2) return true;
    }
  }
  return false;
}

const SAN_LETTER = ['', '', 'N', 'B', 'R', 'Q', 'K'];

/** Format legal move `m` in `pos` (before `m` is made) as SAN, including `+` / `#`. */
export function moveToSan(pos: Position, m: number, legalMoves: readonly number[]): string {
  const flag = moveFlag(m);
  const from = moveFrom(m);
  const to = moveTo(m);
  const promo = movePromo(m);
  const piece = pos.board[from]!;
  const pt = pieceType(piece);
  const isCapture = moveCaptured(m) !== 0 || flag === MF_EP;

  let san = '';
  if (flag === MF_CASTLE_K) {
    san = 'O-O';
  } else if (flag === MF_CASTLE_Q) {
    san = 'O-O-O';
  } else if (pt === PT_PAWN) {
    if (isCapture) san += FILES[from & 7]! + 'x';
    san += sqToName(to);
    if (promo !== 0) san += '=' + SAN_LETTER[promo]!;
  } else {
    san += SAN_LETTER[pt]!;
    // Disambiguate if other legal moves of the same piece type reach `to`
    let sameFile = false;
    let sameRank = false;
    let ambig = false;
    const fromFile = from & 7;
    const fromRank = from >> 3;
    for (let i = 0; i < legalMoves.length; i++) {
      const om = legalMoves[i]!;
      if (om === m) continue;
      if (moveTo(om) !== to) continue;
      const oFrom = moveFrom(om);
      if (pos.board[oFrom] === piece) {
        ambig = true;
        if ((oFrom & 7) === fromFile) sameFile = true;
        if ((oFrom >> 3) === fromRank) sameRank = true;
      }
    }
    if (ambig) {
      if (!sameFile) san += FILES[fromFile]!;
      else if (!sameRank) san += String(fromRank + 1);
      else san += sqToName(from);
    }
    if (isCapture) san += 'x';
    san += sqToName(to);
  }

  // Check / Checkmate suffix
  const undo = createUndo();
  makeMove(pos, m, undo);
  if (isInCheck(pos)) {
    san += hasAnyLegalMove(pos) ? '+' : '#';
  }
  unmakeMove(pos, m, undo);
  return san;
}

export function moveToUci(m: number): string {
  const p = promoTypeToChar(movePromo(m));
  return sqToName(moveFrom(m)) + sqToName(moveTo(m)) + (p ?? '');
}

// ---- Perft (for verification tests) ----------------------------------------------------------

export function perft(pos: Position, depth: number): number {
  if (depth === 0) return 1;
  const pseudo = new Array<number>(256);
  const n = generatePseudoMoves(pos, pseudo, false);
  if (depth === 1) {
    let legal = 0;
    const undo = createUndo();
    for (let i = 0; i < n; i++) {
      if (makeMove(pos, pseudo[i]!, undo)) {
        legal++;
        unmakeMove(pos, pseudo[i]!, undo);
      }
    }
    return legal;
  }
  let nodes = 0;
  const undo = createUndo();
  for (let i = 0; i < n; i++) {
    const m = pseudo[i]!;
    if (makeMove(pos, m, undo)) {
      nodes += perft(pos, depth - 1);
      unmakeMove(pos, m, undo);
    }
  }
  return nodes;
}
