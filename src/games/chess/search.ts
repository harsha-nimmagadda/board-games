/**
 * Chess alpha-beta search engine:
 * - Tapered middlegame/endgame evaluation (material, PST, bishop pair, pawn structure, king safety, mobility)
 * - Negamax + alpha-beta + null-move pruning + check extensions + quiescence search
 * - Iterative deepening with strict time/depth budgets
 * - MVV-LVA + killer + history move ordering
 * - 32-bit Zobrist pair transposition table (no BigInt)
 */
import type { Rng } from '../types';
import {
  createUndo,
  generatePseudoMoves,
  isInCheck,
  makeMove,
  positionFromArrays,
  unmakeMove,
  type Position,
  type UndoInfo,
} from './chess';
import {
  BP,
  PT_BISHOP,
  PT_KNIGHT,
  PT_PAWN,
  PT_QUEEN,
  PT_ROOK,
  WP,
  moveCaptured,
  moveFrom,
  movePromo,
  moveTo,
  pieceColorIdx,
  pieceType,
} from './types';

export const MATE_SCORE = 30000;
const INF = 32000;
const MAX_PLY = 64;

// ---- Tapered Material & Piece-Square Tables (PeSTO-inspired) ---------------------------------

const MG_VALUE = [0, 82, 337, 365, 477, 1025, 0];
const EG_VALUE = [0, 94, 281, 297, 512, 936, 0];
const PHASE_WEIGHT = [0, 0, 1, 1, 2, 4, 0];
const MVV_VAL = [0, 100, 320, 330, 500, 900, 20000];

// Tables written top-down from White's 8th rank (idx 0..7) to 1st rank (idx 56..63).
// White uses `sq ^ 56`; Black uses `sq`.

const MG_PAWN = [
   0,   0,   0,   0,   0,   0,   0,   0,
  98, 134,  61,  95,  68, 126,  34, -11,
  -6,   7,  26,  31,  65,  56,  25, -20,
 -14,  13,   6,  21,  23,  12,  17, -23,
 -27,  -2,  -5,  12,  17,   6,  10, -25,
 -26,  -4,  -4, -10,   3,   3,  33, -12,
 -35,  -1, -20, -23, -15,  24,  38, -22,
   0,   0,   0,   0,   0,   0,   0,   0,
];

const EG_PAWN = [
   0,   0,   0,   0,   0,   0,   0,   0,
 178, 173, 158, 134, 147, 132, 165, 187,
  94, 100,  85,  67,  56,  53,  82,  84,
  32,  24,  13,   5,  -2,   4,  17,  17,
  13,   9,  -3,  -7,  -7,  -8,   3,  -1,
   4,   7,  -6,   1,   0,  -5,  -1,  -8,
  13,   8,   8,  10,  13,   0,   2,  -7,
   0,   0,   0,   0,   0,   0,   0,   0,
];

const MG_KNIGHT = [
 -167, -89, -34, -49,  61, -97, -15,-107,
  -73, -41,  72,  36,  23,  62,   7, -17,
  -47,  60,  37,  65,  84, 129,  73,  44,
   -9,  17,  19,  53,  37,  69,  18,  22,
  -13,   4,  16,  13,  28,  19,  21,  -8,
  -23,  -9,  12,  10,  19,  17,  25, -16,
  -29, -53, -12,  -3,  -1,  18, -14, -19,
 -105, -21, -58, -33, -17, -28, -19, -23,
];

const EG_KNIGHT = [
  -58, -38, -13, -28, -31, -27, -63, -99,
  -25,  -8, -25,  -2,  -9, -25, -24, -52,
  -24, -20,  10,   9,  -1,  -9, -19, -41,
  -17,   3,  22,  22,  22,  11,   8, -18,
  -18,  -6,  16,  25,  16,  17,   4, -18,
  -23,  -3,  -1,  15,  10,  -3, -20, -22,
  -42, -20, -10,  -5,  -2, -20, -23, -44,
  -29, -51, -23, -15, -22, -18, -50, -64,
];

const MG_BISHOP = [
  -29,   4, -82, -37, -25, -42,   7,  -8,
  -26,  16, -18, -13,  30,  59,  18, -47,
  -16,  37,  43,  40,  35,  50,  37,  -2,
   -4,   5,  19,  50,  37,  37,   7,  -2,
   -6,  13,  13,  26,  34,  12,  10,   4,
    0,  15,  15,  15,  14,  27,  18,  10,
    4,  15,  16,   0,   7,  21,  33,   1,
  -33,  -3, -14, -21, -13, -12, -39, -21,
];

const EG_BISHOP = [
  -14, -21, -11,  -8,  -7,  -9, -17, -24,
   -8,  -4,   7, -12,  -3, -13,  -4, -14,
    2,  -8,   0,  -1,  -2,   6,   0,   4,
   -3,   9,  12,   9,  14,  10,   3,   2,
   -6,   3,  13,  19,   7,  10,  -3,  -9,
  -12,  -3,   8,  10,  13,   3,  -7, -15,
  -14, -18,  -7,  -1,   4,  -9, -15, -27,
  -23,  -9, -23,  -5,  -9, -16,  -5, -17,
];

const MG_ROOK = [
   32,  42,  32,  51,  63,   9,  31,  43,
   27,  32,  58,  62,  80,  67,  26,  44,
   -5,  19,  26,  36,  17,  45,  61,  16,
  -24, -11,   7,  26,  24,  35,  -8, -20,
  -36, -26, -12,  -1,   9,  -7,   6, -23,
  -45, -25, -16, -17,   3,   0,  -5, -33,
  -44, -16, -20,  -9,  -1,  11,  -6, -71,
  -19, -13,   1,  17,  16,   7, -37, -26,
];

const EG_ROOK = [
   13,  10,  18,  15,  12,  12,   8,   5,
   11,  13,  13,  11,  -3,   3,   8,   3,
    7,   7,   7,   5,   4,  -3,  -5,  -3,
    4,   3,  13,   1,   2,   1,  -1,   2,
    3,   5,   8,   4,  -5,  -6,  -8, -11,
   -4,   0,  -5,  -1,  -7, -12,  -8, -16,
   -6,  -6,   0,   2,  -9,  -9, -11,  -3,
   -9,   2,   3,  -1,  -5, -13,   4, -20,
];

const MG_QUEEN = [
  -28,   0,  29,  12,  59,  44,  43,  45,
  -24, -39,  -5,   1, -16,  57,  28,  54,
  -13, -17,   7,   8,  29,  56,  47,  57,
  -27, -27, -16, -16,  -1,  17,  -2,   1,
   -9, -26,  -9, -10,  -2,  -4,   3,  -3,
  -14,   2, -11,  -2,  -5,   2,  14,   5,
  -35,  -8,  11,   2,   8,  15,  -3,   1,
   -1, -18,  -9,  10, -15, -25, -31, -50,
];

const EG_QUEEN = [
   -9,  22,  22,  27,  27,  19,  10,  20,
  -17,  20,  32,  41,  58,  25,  30,   0,
  -20,   6,   9,  49,  47,  35,  19,   9,
    3,  22,  24,  45,  57,  40,  57,  36,
  -18,  28,  19,  47,  31,  34,  39,  23,
  -16, -27,  15,   6,   9,  17,  10,   5,
  -22, -23, -30, -16, -16, -23, -36, -32,
  -33, -28, -22, -43,  -5, -32, -20, -41,
];

const MG_KING = [
  -65,  23,  16, -15, -56, -34,   2,  13,
   29,  -1, -20,  -7,  -8,  -4, -38, -29,
   -9,  24,   2, -16, -20,   6,  22, -22,
  -17, -20, -12, -27, -30, -25, -14, -36,
  -49,  -1, -27, -39, -46, -44, -33, -51,
  -14, -14, -22, -46, -44, -30, -15, -27,
    1,   7,  -8, -64, -43, -16,   9,   8,
  -15,  36,  12, -54,   8, -28,  24,  14,
];

const EG_KING = [
  -74, -35, -18, -18, -11,  15,   4, -17,
  -12,  17,  14,  17,  17,  38,  23,  11,
   10,  17,  23,  15,  20,  45,  44,  13,
   -8,  22,  24,  27,  26,  33,  26,   3,
  -18,  -4,  21,  24,  27,  23,   9, -11,
  -19,  -3,  11,  21,  23,  16,   7,  -9,
  -27, -11,   4,  13,  14,   4,  -5, -17,
  -53, -33, -21, -11, -28, -14, -24, -43,
];

const MG_PST = [null, MG_PAWN, MG_KNIGHT, MG_BISHOP, MG_ROOK, MG_QUEEN, MG_KING];
const EG_PST = [null, EG_PAWN, EG_KNIGHT, EG_BISHOP, EG_ROOK, EG_QUEEN, EG_KING];

// Precomputed file counts and pawn-structure masks
const PASSED_BONUS_MG = [0, 5, 10, 18, 32, 55, 85, 0];
const PASSED_BONUS_EG = [0, 12, 20, 35, 62, 105, 165, 0];

const KNIGHT_MOB_BONUS = 4;
const BISHOP_MOB_BONUS = 5;
const ROOK_MOB_BONUS = 3;
const QUEEN_MOB_BONUS = 2;

const RAY_DF = [0, 0, 1, -1, 1, -1, 1, -1];
const RAY_DR = [1, -1, 0, 0, 1, 1, -1, -1];
const RAY_DELTA = [8, -8, 1, -1, 9, 7, -7, -9];
const KNIGHT_DELTAS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];

/** Static tapered evaluation from the perspective of `pos.turn` (centipawns). */
export function evaluate(pos: Position): number {
  const board = pos.board;
  let mg = 0;
  let eg = 0;
  let phase = 0;

  let wBishops = 0;
  let bBishops = 0;

  // Per-file pawn counts and rank extremes for pawn structure, passed pawns & open files
  let wPawnFileMask = 0;
  let bPawnFileMask = 0;
  const wFileCount = [0, 0, 0, 0, 0, 0, 0, 0];
  const bFileCount = [0, 0, 0, 0, 0, 0, 0, 0];
  const wMinRank = [7, 7, 7, 7, 7, 7, 7, 7];
  const bMaxRank = [0, 0, 0, 0, 0, 0, 0, 0];

  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq]!;
    if (p === 0) continue;
    const c = pieceColorIdx(p);
    const pt = pieceType(p);
    const pstSq = c === 0 ? sq ^ 56 : sq;
    const mgv = MG_VALUE[pt]! + MG_PST[pt]![pstSq]!;
    const egv = EG_VALUE[pt]! + EG_PST[pt]![pstSq]!;
    if (c === 0) {
      mg += mgv;
      eg += egv;
      if (pt === PT_BISHOP) wBishops++;
      else if (pt === PT_PAWN) {
        const f = sq & 7;
        const r = sq >> 3;
        wPawnFileMask |= 1 << f;
        wFileCount[f]!++;
        if (r < wMinRank[f]!) wMinRank[f] = r;
      }
    } else {
      mg -= mgv;
      eg -= egv;
      if (pt === PT_BISHOP) bBishops++;
      else if (pt === PT_PAWN) {
        const f = sq & 7;
        const r = sq >> 3;
        bPawnFileMask |= 1 << f;
        bFileCount[f]!++;
        if (r > bMaxRank[f]!) bMaxRank[f] = r;
      }
    }
    phase += PHASE_WEIGHT[pt]!;
  }

  // Bishop pair
  if (wBishops >= 2) {
    mg += 30;
    eg += 48;
  }
  if (bBishops >= 2) {
    mg -= 30;
    eg -= 48;
  }

  // Pawn structure (doubled, isolated, passed) + piece mobility / rook open files
  for (let f = 0; f < 8; f++) {
    const wc = wFileCount[f]!;
    if (wc > 1) {
      const pen = (wc - 1) * 14;
      mg -= pen;
      eg -= pen + 4;
    }
    if (wc > 0) {
      const adj = ((f > 0 ? 1 << (f - 1) : 0) | (f < 7 ? 1 << (f + 1) : 0));
      if ((wPawnFileMask & adj) === 0) {
        mg -= 14 * wc;
        eg -= 16 * wc;
      }
    }
    const bc = bFileCount[f]!;
    if (bc > 1) {
      const pen = (bc - 1) * 14;
      mg += pen;
      eg += pen + 4;
    }
    if (bc > 0) {
      const adj = ((f > 0 ? 1 << (f - 1) : 0) | (f < 7 ? 1 << (f + 1) : 0));
      if ((bPawnFileMask & adj) === 0) {
        mg += 14 * bc;
        eg += 16 * bc;
      }
    }
  }

  // Passed pawns, piece mobility & rook files
  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq]!;
    if (p === 0) continue;
    const c = pieceColorIdx(p);
    const pt = pieceType(p);
    const f = sq & 7;
    const r = sq >> 3;

    if (pt === PT_PAWN) {
      if (c === 0) {
        let passed = true;
        for (let af = Math.max(0, f - 1); af <= Math.min(7, f + 1); af++) {
          if (bFileCount[af]! > 0 && bMaxRank[af]! > r) {
            passed = false;
            break;
          }
        }
        if (passed) {
          mg += PASSED_BONUS_MG[r]!;
          eg += PASSED_BONUS_EG[r]!;
        }
      } else {
        let passed = true;
        for (let af = Math.max(0, f - 1); af <= Math.min(7, f + 1); af++) {
          if (wFileCount[af]! > 0 && wMinRank[af]! < r) {
            passed = false;
            break;
          }
        }
        if (passed) {
          mg -= PASSED_BONUS_MG[7 - r]!;
          eg -= PASSED_BONUS_EG[7 - r]!;
        }
      }
    } else if (pt === PT_KNIGHT) {
      let mob = 0;
      for (let i = 0; i < 8; i++) {
        const nf = f + KNIGHT_DELTAS[i]![0]!;
        const nr = r + KNIGHT_DELTAS[i]![1]!;
        if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) {
          const target = board[(nr << 3) | nf]!;
          if (target === 0 || pieceColorIdx(target) !== c) mob++;
        }
      }
      const bonus = (mob - 4) * KNIGHT_MOB_BONUS;
      if (c === 0) {
        mg += bonus;
        eg += bonus;
      } else {
        mg -= bonus;
        eg -= bonus;
      }
    } else if (pt === PT_BISHOP || pt === PT_ROOK || pt === PT_QUEEN) {
      let mob = 0;
      const startDir = pt === PT_BISHOP ? 4 : 0;
      const endDir = pt === PT_ROOK ? 4 : 8;
      for (let dir = startDir; dir < endDir; dir++) {
        const df = RAY_DF[dir]!;
        const dr = RAY_DR[dir]!;
        const delta = RAY_DELTA[dir]!;
        let cf = f + df;
        let cr = r + dr;
        let cur = sq + delta;
        while (cf >= 0 && cf < 8 && cr >= 0 && cr < 8) {
          const t = board[cur]!;
          if (t === 0) {
            mob++;
          } else {
            if (pieceColorIdx(t) !== c) mob++;
            break;
          }
          cf += df;
          cr += dr;
          cur += delta;
        }
      }
      if (pt === PT_BISHOP) {
        const bonus = (mob - 6) * BISHOP_MOB_BONUS;
        if (c === 0) { mg += bonus; eg += bonus; }
        else { mg -= bonus; eg -= bonus; }
      } else if (pt === PT_ROOK) {
        let bonus = (mob - 7) * ROOK_MOB_BONUS;
        const ownPawns = c === 0 ? wFileCount[f]! : bFileCount[f]!;
        const enemyPawns = c === 0 ? bFileCount[f]! : wFileCount[f]!;
        if (ownPawns === 0) bonus += enemyPawns === 0 ? 22 : 11;
        if ((c === 0 && r === 6) || (c === 1 && r === 1)) bonus += 16;
        if (c === 0) { mg += bonus; eg += bonus; }
        else { mg -= bonus; eg -= bonus; }
      } else {
        const bonus = (mob - 12) * QUEEN_MOB_BONUS;
        if (c === 0) { mg += bonus; eg += bonus; }
        else { mg -= bonus; eg -= bonus; }
      }
    }
  }

  // Middlegame King safety: pawn shield + open file near king
  const wk = pos.kingSq[0];
  const wkf = wk & 7;
  const wkr = wk >> 3;
  if (wkr <= 1) {
    for (let af = Math.max(0, wkf - 1); af <= Math.min(7, wkf + 1); af++) {
      if (board[(1 << 3) | af] === WP) mg += 14;
      else if (board[(2 << 3) | af] === WP) mg += 7;
      else if (wFileCount[af] === 0) mg -= 16;
    }
  }

  const bk = pos.kingSq[1];
  const bkf = bk & 7;
  const bkr = bk >> 3;
  if (bkr >= 6) {
    for (let af = Math.max(0, bkf - 1); af <= Math.min(7, bkf + 1); af++) {
      if (board[(6 << 3) | af] === BP) mg -= 14;
      else if (board[(5 << 3) | af] === BP) mg -= 7;
      else if (bFileCount[af] === 0) mg += 16;
    }
  }

  // Won endgame without enemy pawns: push the lone king to the edge and bring ours closer, or the game drifts to a draw.
  if (phase <= 10) {
    const lead = eg > 350 && bPawnFileMask === 0 ? 1 : eg < -350 && wPawnFileMask === 0 ? -1 : 0;
    if (lead !== 0) {
      const lone = lead > 0 ? bk : wk;
      const edge = Math.max(3 - (lone & 7), (lone & 7) - 4) + Math.max(3 - (lone >> 3), (lone >> 3) - 4);
      const gap = Math.max(Math.abs(wkf - bkf), Math.abs(wkr - bkr));
      eg += lead * (edge * 14 + (7 - gap) * 8);
    }
  }

  // Tempo bonus
  if (pos.turn === 0) {
    mg += 10;
    eg += 8;
  } else {
    mg -= 10;
    eg -= 8;
  }

  const clampedPhase = Math.min(24, phase);
  const tapered = Math.trunc((mg * clampedPhase + eg * (24 - clampedPhase)) / 24);
  return pos.turn === 0 ? tapered : -tapered;
}

// ---- Transposition Table ---------------------------------------------------------------------

const TT_BITS = 18;
const TT_SIZE = 1 << TT_BITS;
const TT_MASK = TT_SIZE - 1;
const TT_EXACT = 1;
const TT_LOWER = 2;
const TT_UPPER = 3;

const ttKeyHi = new Uint32Array(TT_SIZE);
const ttKeyLo = new Uint32Array(TT_SIZE);
const ttDepth = new Int8Array(TT_SIZE);
const ttFlag = new Uint8Array(TT_SIZE);
const ttScore = new Int32Array(TT_SIZE);
const ttMove = new Int32Array(TT_SIZE);

export function clearTT(): void {
  ttFlag.fill(0);
}

function storeTT(hi: number, lo: number, depth: number, flag: number, score: number, move: number, ply: number): void {
  const idx = (hi ^ lo) & TT_MASK;
  // Replace if empty, shallower, or matching key
  if (ttFlag[idx] !== 0 && ttKeyHi[idx] === hi && ttKeyLo[idx] === lo && ttDepth[idx]! > depth && flag !== TT_EXACT) {
    return;
  }
  let stored = score;
  if (stored > MATE_SCORE - 200) stored += ply;
  else if (stored < -MATE_SCORE + 200) stored -= ply;

  ttKeyHi[idx] = hi;
  ttKeyLo[idx] = lo;
  ttDepth[idx] = depth;
  ttFlag[idx] = flag;
  ttScore[idx] = stored;
  ttMove[idx] = move;
}

// ---- Search Context --------------------------------------------------------------------------

interface SearchCtx {
  pos: Position;
  nodes: number;
  stopTime: number;
  stopped: boolean;
  nowFn: () => number;
  killers: Int32Array; // 2 per ply
  history: Int32Array; // 13 * 64
  moveLists: number[][];
  scoreLists: number[][];
  qMoveLists: number[][];
  qScoreLists: number[][];
  undos: UndoInfo[];
  repHi: Uint32Array;
  repLo: Uint32Array;
  repLen: number;
  maxDepth: number;
}

function createSearchCtx(
  pos: Position,
  maxDepth: number,
  maxTimeMs: number,
  nowFn: () => number,
  historyHashes: readonly [number, number][],
): SearchCtx {
  const repLen = Math.min(512, historyHashes.length);
  const repHi = new Uint32Array(600);
  const repLo = new Uint32Array(600);
  for (let i = 0; i < repLen; i++) {
    repHi[i] = historyHashes[i]![0];
    repLo[i] = historyHashes[i]![1];
  }
  return {
    pos,
    nodes: 0,
    stopTime: nowFn() + maxTimeMs,
    stopped: false,
    nowFn,
    killers: new Int32Array(MAX_PLY * 2),
    history: new Int32Array(13 * 64),
    moveLists: Array.from({ length: MAX_PLY + 4 }, () => new Array<number>(256)),
    scoreLists: Array.from({ length: MAX_PLY + 4 }, () => new Array<number>(256)),
    qMoveLists: Array.from({ length: 16 }, () => new Array<number>(128)),
    qScoreLists: Array.from({ length: 16 }, () => new Array<number>(128)),
    undos: Array.from({ length: MAX_PLY + 16 }, () => createUndo()),
    repHi,
    repLo,
    repLen,
    maxDepth,
  };
}

function isRepetition(ctx: SearchCtx, hi: number, lo: number): boolean {
  // Scan back within halfmoveClock window
  const minIdx = Math.max(0, ctx.repLen - ctx.pos.halfmoveClock);
  for (let i = ctx.repLen - 2; i >= minIdx; i -= 2) {
    if (ctx.repHi[i] === hi && ctx.repLo[i] === lo) return true;
  }
  return false;
}

function scoreMoves(
  ctx: SearchCtx,
  moves: number[],
  scores: number[],
  count: number,
  hashMove: number,
  ply: number,
): void {
  const board = ctx.pos.board;
  const k1 = ctx.killers[ply * 2]!;
  const k2 = ctx.killers[ply * 2 + 1]!;
  for (let i = 0; i < count; i++) {
    const m = moves[i]!;
    if (m === hashMove) {
      scores[i] = 2_000_000;
      continue;
    }
    const cap = moveCaptured(m);
    const promo = movePromo(m);
    if (cap !== 0 || promo !== 0) {
      const attacker = pieceType(board[moveFrom(m)]!);
      const victim = cap !== 0 ? pieceType(cap) : 0;
      let s = 1_000_000 + MVV_VAL[victim]! * 16 - attacker;
      if (promo !== 0) s += MVV_VAL[promo]!;
      scores[i] = s;
    } else if (m === k1) {
      scores[i] = 900_000;
    } else if (m === k2) {
      scores[i] = 800_000;
    } else {
      const piece = board[moveFrom(m)]!;
      scores[i] = ctx.history[piece * 64 + moveTo(m)]!;
    }
  }
}

function pickBestMove(moves: number[], scores: number[], start: number, count: number): number {
  let bestIdx = start;
  let bestScore = scores[start]!;
  for (let i = start + 1; i < count; i++) {
    if (scores[i]! > bestScore) {
      bestScore = scores[i]!;
      bestIdx = i;
    }
  }
  if (bestIdx !== start) {
    const tm = moves[start]!;
    moves[start] = moves[bestIdx]!;
    moves[bestIdx] = tm;
    const ts = scores[start]!;
    scores[start] = scores[bestIdx]!;
    scores[bestIdx] = ts;
  }
  return moves[start]!;
}

function quiesce(ctx: SearchCtx, alpha: number, beta: number, qply: number, ply: number): number {
  if (ctx.stopped) return 0;
  if ((++ctx.nodes & 1023) === 0 && ctx.nowFn() >= ctx.stopTime) {
    ctx.stopped = true;
    return 0;
  }

  const standPat = evaluate(ctx.pos);
  if (qply >= 8 || ply >= MAX_PLY) return standPat;
  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;

  const moves = ctx.qMoveLists[qply]!;
  const scores = ctx.qScoreLists[qply]!;
  const count = generatePseudoMoves(ctx.pos, moves, true);
  scoreMoves(ctx, moves, scores, count, 0, ply);

  const undo = ctx.undos[ply]!;
  for (let i = 0; i < count; i++) {
    const m = pickBestMove(moves, scores, i, count);
    const cap = moveCaptured(m);
    const promo = movePromo(m);
    // Delta pruning
    if (promo === 0 && standPat + MVV_VAL[pieceType(cap)]! + 200 < alpha) continue;

    if (!makeMove(ctx.pos, m, undo)) continue;
    const score = -quiesce(ctx, -beta, -alpha, qply + 1, ply + 1);
    unmakeMove(ctx.pos, m, undo);

    if (ctx.stopped) return 0;
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function negamax(ctx: SearchCtx, depth: number, alpha: number, beta: number, ply: number, allowNull: boolean): number {
  if (ctx.stopped) return 0;
  if ((++ctx.nodes & 1023) === 0 && ctx.nowFn() >= ctx.stopTime) {
    ctx.stopped = true;
    return 0;
  }

  const pos = ctx.pos;
  if (ply > 0) {
    if (pos.halfmoveClock >= 100) return 0;
    if (isRepetition(ctx, pos.hashHi, pos.hashLo)) return 0;
  }
  if (ply >= MAX_PLY) return evaluate(pos);

  const inCheck = isInCheck(pos);
  if (inCheck && depth < 1) depth = 1;
  if (depth <= 0) return quiesce(ctx, alpha, beta, 0, ply);

  // Transposition table probe
  const ttIdx = (pos.hashHi ^ pos.hashLo) & TT_MASK;
  let hashMove = 0;
  if (ttFlag[ttIdx] !== 0 && ttKeyHi[ttIdx] === pos.hashHi && ttKeyLo[ttIdx] === pos.hashLo) {
    hashMove = ttMove[ttIdx]!;
    if (ply > 0 && ttDepth[ttIdx]! >= depth) {
      let score = ttScore[ttIdx]!;
      if (score > MATE_SCORE - 200) score -= ply;
      else if (score < -MATE_SCORE + 200) score += ply;
      const flag = ttFlag[ttIdx]!;
      if (flag === TT_EXACT) return score;
      if (flag === TT_LOWER && score >= beta) return score;
      if (flag === TT_UPPER && score <= alpha) return score;
    }
  }

  // Null-move pruning (skip in check or low material to avoid zugzwang)
  if (allowNull && !inCheck && depth >= 3 && ply > 0) {
    let nonPawnMat = 0;
    for (let sq = 0; sq < 64; sq++) {
      const p = pos.board[sq]!;
      if (p !== 0 && pieceColorIdx(p) === pos.turn) {
        const pt = pieceType(p);
        if (pt >= PT_KNIGHT && pt <= PT_QUEEN) nonPawnMat++;
      }
    }
    if (nonPawnMat >= 2) {
      const prevEp = pos.epSquare;
      const prevHi = pos.hashHi;
      const prevLo = pos.hashLo;
      pos.turn = pos.turn === 0 ? 1 : 0;
      pos.epSquare = -1;
      // Approximate hash flip for null move
      pos.hashHi = (pos.hashHi ^ 0x9a319039) >>> 0;
      pos.hashLo = (pos.hashLo ^ 0x3b724561) >>> 0;
      const nullScore = -negamax(ctx, depth - 3, -beta, -beta + 1, ply + 1, false);
      pos.turn = pos.turn === 0 ? 1 : 0;
      pos.epSquare = prevEp;
      pos.hashHi = prevHi;
      pos.hashLo = prevLo;
      if (ctx.stopped) return 0;
      if (nullScore >= beta) return beta;
    }
  }

  const moves = ctx.moveLists[ply]!;
  const scores = ctx.scoreLists[ply]!;
  const count = generatePseudoMoves(pos, moves, false);
  scoreMoves(ctx, moves, scores, count, hashMove, ply);

  const origAlpha = alpha;
  let legalCount = 0;
  let bestMove = 0;
  let bestScore = -INF;
  const undo = ctx.undos[ply]!;

  for (let i = 0; i < count; i++) {
    const m = pickBestMove(moves, scores, i, count);
    if (!makeMove(pos, m, undo)) continue;
    legalCount++;

    // Push repetition hash
    ctx.repHi[ctx.repLen] = pos.hashHi;
    ctx.repLo[ctx.repLen] = pos.hashLo;
    ctx.repLen++;

    let score: number;
    const ext = isInCheck(pos) && ply < MAX_PLY - 4 ? 1 : 0;
    const nextDepth = depth - 1 + ext;

    if (legalCount === 1) {
      score = -negamax(ctx, nextDepth, -beta, -alpha, ply + 1, true);
    } else {
      // Late Move Reductions for quiet non-checking late moves
      let reduction = 0;
      if (depth >= 3 && legalCount >= 4 && !inCheck && ext === 0 && moveCaptured(m) === 0 && movePromo(m) === 0) {
        reduction = legalCount >= 8 ? 2 : 1;
      }
      score = -negamax(ctx, nextDepth - reduction, -alpha - 1, -alpha, ply + 1, true);
      if (!ctx.stopped && score > alpha && reduction > 0) {
        score = -negamax(ctx, nextDepth, -alpha - 1, -alpha, ply + 1, true);
      }
      if (!ctx.stopped && score > alpha && score < beta) {
        score = -negamax(ctx, nextDepth, -beta, -alpha, ply + 1, true);
      }
    }

    ctx.repLen--;
    unmakeMove(pos, m, undo);
    if (ctx.stopped) return 0;

    if (score > bestScore) {
      bestScore = score;
      bestMove = m;
    }
    if (score > alpha) {
      alpha = score;
      if (alpha >= beta) {
        if (moveCaptured(m) === 0 && movePromo(m) === 0) {
          if (ctx.killers[ply * 2] !== m) {
            ctx.killers[ply * 2 + 1] = ctx.killers[ply * 2]!;
            ctx.killers[ply * 2] = m;
          }
          const piece = pos.board[moveFrom(m)]!;
          const hIdx = piece * 64 + moveTo(m);
          ctx.history[hIdx] = Math.min(400000, ctx.history[hIdx]! + depth * depth);
        }
        storeTT(pos.hashHi, pos.hashLo, depth, TT_LOWER, beta, m, ply);
        return beta;
      }
    }
  }

  if (legalCount === 0) {
    return inCheck ? -MATE_SCORE + ply : 0;
  }

  const flag = alpha > origAlpha ? TT_EXACT : TT_UPPER;
  storeTT(pos.hashHi, pos.hashLo, depth, flag, bestScore, bestMove, ply);
  return bestScore;
}

export interface SearchOptions {
  maxDepth: number;
  maxTimeMs: number;
  nowFn?: () => number;
  historyHashes?: readonly [number, number][];
  /** If true, returns top-5 candidate moves for easy-bot blunder selection. */
  collectTopMoves?: boolean;
}

export interface SearchResult {
  move: number;
  score: number;
  depth: number;
  nodes: number;
  topMoves: { move: number; score: number }[];
}

export function searchBestMove(pos: Position, opts: SearchOptions): SearchResult {
  const nowFn = opts.nowFn ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  const ctx = createSearchCtx(pos, opts.maxDepth, opts.maxTimeMs, nowFn, opts.historyHashes ?? []);
  // Ensure current position hash is on the repetition stack
  ctx.repHi[ctx.repLen] = pos.hashHi;
  ctx.repLo[ctx.repLen] = pos.hashLo;
  ctx.repLen++;

  // Generate legal root moves once
  const pseudo = new Array<number>(256);
  const pCount = generatePseudoMoves(pos, pseudo, false);
  const rootMoves: number[] = [];
  const undo = createUndo();
  for (let i = 0; i < pCount; i++) {
    const m = pseudo[i]!;
    if (makeMove(pos, m, undo)) {
      rootMoves.push(m);
      unmakeMove(pos, m, undo);
    }
  }

  if (rootMoves.length === 0) {
    return { move: 0, score: 0, depth: 0, nodes: 0, topMoves: [] };
  }
  if (rootMoves.length === 1 && !opts.collectTopMoves) {
    return { move: rootMoves[0]!, score: evaluate(pos), depth: 1, nodes: 1, topMoves: [{ move: rootMoves[0]!, score: 0 }] };
  }

  let bestMove = rootMoves[0]!;
  let bestScore = 0;
  let completedDepth = 0;
  let rootRanked: { move: number; score: number }[] = rootMoves.map((m) => ({ move: m, score: 0 }));

  const scores = new Array<number>(rootMoves.length);
  for (let depth = 1; depth <= opts.maxDepth; depth++) {
    // Check time before starting new iteration (after depth 1)
    if (depth > 1 && nowFn() >= ctx.stopTime) break;

    const ttIdx = (pos.hashHi ^ pos.hashLo) & TT_MASK;
    const hashMove = ttFlag[ttIdx] !== 0 && ttKeyHi[ttIdx] === pos.hashHi && ttKeyLo[ttIdx] === pos.hashLo ? ttMove[ttIdx]! : bestMove;
    scoreMoves(ctx, rootMoves, scores, rootMoves.length, hashMove, 0);

    let alpha = -INF;
    const beta = INF;
    let iterBestMove = rootMoves[0]!;
    let iterBestScore = -INF;
    const iterRanked: { move: number; score: number }[] = [];

    for (let i = 0; i < rootMoves.length; i++) {
      const m = pickBestMove(rootMoves, scores, i, rootMoves.length);
      makeMove(pos, m, undo);
      ctx.repHi[ctx.repLen] = pos.hashHi;
      ctx.repLo[ctx.repLen] = pos.hashLo;
      ctx.repLen++;

      let score: number;
      if (i === 0 || opts.collectTopMoves) {
        score = -negamax(ctx, depth - 1, -beta, -alpha, 1, true);
      } else {
        score = -negamax(ctx, depth - 1, -alpha - 1, -alpha, 1, true);
        if (!ctx.stopped && score > alpha) {
          score = -negamax(ctx, depth - 1, -beta, -alpha, 1, true);
        }
      }

      ctx.repLen--;
      unmakeMove(pos, m, undo);
      if (ctx.stopped) break;

      iterRanked.push({ move: m, score });
      if (score > iterBestScore) {
        iterBestScore = score;
        iterBestMove = m;
      }
      if (score > alpha) alpha = score;
    }

    if (ctx.stopped) break;
    bestMove = iterBestMove;
    bestScore = iterBestScore;
    completedDepth = depth;
    iterRanked.sort((a, b) => b.score - a.score);
    rootRanked = iterRanked;
    storeTT(pos.hashHi, pos.hashLo, depth, TT_EXACT, bestScore, bestMove, 0);

    // Stop early on forced mate
    if (Math.abs(bestScore) >= MATE_SCORE - 100) break;
  }

  return {
    move: bestMove,
    score: bestScore,
    depth: completedDepth,
    nodes: ctx.nodes,
    topMoves: rootRanked.slice(0, 5),
  };
}

/** Quick position evaluator from `board` array + turn for draw evaluation / UI. */
export function evaluateBoard(
  board: readonly number[],
  turn: 'w' | 'b',
  castling: number,
  epSquare: number | null,
  depth = 2,
): number {
  const pos = positionFromArrays(board, turn, castling, epSquare);
  const res = searchBestMove(pos, { maxDepth: depth, maxTimeMs: 40 });
  return res.score;
}

export function chooseEasyMove(res: SearchResult, rng: Rng): number {
  if (res.topMoves.length <= 1) return res.move;
  // ~30% chance to pick a random move among the top 5
  if (rng.next() < 0.3) {
    return res.topMoves[rng.int(res.topMoves.length)]!.move;
  }
  return res.move;
}

export { isInCheck, positionFromArrays };
