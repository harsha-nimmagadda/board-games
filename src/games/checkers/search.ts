/**
 * Checkers AI search & evaluation:
 * - Normal: fixed-depth 4 alpha-beta with material (king = 1.5 men) + advancement.
 * - Hard: iterative deepening (~800ms) with transposition table, move ordering,
 *   capture quiescence, and positional evaluation (back-row guard, centre control,
 *   tempo, king mobility).
 */
import { makeRng } from '../rng';
import {
  applyMoveToBoard,
  generateCaptureMoves,
  generateLegalMoves,
  isKing,
  pieceOwner,
} from './rules';
import type { CheckersMove, CheckersSettings, CheckersVariant } from './types';

export interface SearchConfig {
  maxDepth?: number;
  maxTimeMs?: number;
}

export interface SearchResult {
  move: CheckersMove | null;
  score: number;
  depth: number;
  nodes: number;
}

const WIN_SCORE = 100_000;
const INF = 1_000_000;
const MAN_VAL = 100;
const KING_VAL = 150;

const TT_SIZE = 1 << 16; // 65536 slots
const TT_MASK = TT_SIZE - 1;
const TT_EXACT = 1;
const TT_LOWER = 2;
const TT_UPPER = 3;

const ttKeyHi = new Int32Array(TT_SIZE);
const ttKeyLo = new Int32Array(TT_SIZE);
const ttDepth = new Int8Array(TT_SIZE);
const ttFlag = new Uint8Array(TT_SIZE);
const ttScore = new Int32Array(TT_SIZE);
const ttMoveSig = new Int32Array(TT_SIZE);
const ttGen = new Uint16Array(TT_SIZE);
let currentGen = 1;

// Zobrist keys: 100 squares * 4 piece states + 1 turn key
const ZOBRIST_HI = new Int32Array(100 * 4 + 1);
const ZOBRIST_LO = new Int32Array(100 * 4 + 1);
{
  const r = makeRng(0x4a7e91c3);
  for (let i = 0; i < ZOBRIST_HI.length; i++) {
    ZOBRIST_HI[i] = (r.next() * 0x100000000) | 0;
    ZOBRIST_LO[i] = (r.next() * 0x100000000) | 0;
  }
}

const ALL_DIRS: readonly [number, number][] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function pieceSlot(p: number): number {
  return p === 1 ? 0 : p === 2 ? 1 : p === -1 ? 2 : 3;
}

export function boardZobrist(board: readonly number[], turn: 0 | 1): [number, number] {
  let hi = turn === 1 ? ZOBRIST_HI[400]! : 0;
  let lo = turn === 1 ? ZOBRIST_LO[400]! : 0;
  for (let sq = 0; sq < board.length; sq++) {
    const p = board[sq]!;
    if (p === 0) continue;
    const idx = sq * 4 + pieceSlot(p);
    hi ^= ZOBRIST_HI[idx]!;
    lo ^= ZOBRIST_LO[idx]!;
  }
  return [hi, lo];
}

function moveSig(m: CheckersMove): number {
  let h = 2166136261 | 0;
  for (let i = 0; i < m.path.length; i++) {
    h = Math.imul(h ^ m.path[i]!, 16777619);
  }
  return h | 0;
}

/** Normal eval: material (king = 1.5 men) + man advancement, from `turn`'s perspective. */
export function evaluateNormal(board: readonly number[], turn: 0 | 1, size: 8 | 10): number {
  let score = 0;
  for (let sq = 0; sq < board.length; sq++) {
    const p = board[sq]!;
    if (p === 0) continue;
    const owner = pieceOwner(p)!;
    const king = isKing(p);
    const row = Math.floor(sq / size);
    const adv = owner === 0 ? size - 1 - row : row;
    const val = king ? KING_VAL : MAN_VAL + adv * 4;
    score += owner === turn ? val : -val;
  }
  return score;
}

/**
 * Hard eval from `turn`'s perspective:
 * material (king = 1.5 men), advancement, back-row guard, centre control, tempo, king mobility.
 */
export function evaluateHard(
  board: readonly number[],
  turn: 0 | 1,
  size: 8 | 10,
  variant: CheckersVariant,
): number {
  let s0Mat = 0;
  let s1Mat = 0;
  let s0Pos = 0;
  let s1Pos = 0;
  let s0Men = 0;
  let s1Men = 0;
  let s0Kings = 0;
  let s1Kings = 0;

  const innerLo = size === 8 ? 2 : 3;
  const innerHi = size - 1 - innerLo;
  const midLo = 1;
  const midHi = size - 2;

  // First pass counts men/kings & material
  for (let sq = 0; sq < board.length; sq++) {
    const p = board[sq]!;
    if (p === 0) continue;
    if (p === 1) {
      s0Men++;
      s0Mat += MAN_VAL;
    } else if (p === 2) {
      s0Kings++;
      s0Mat += KING_VAL;
    } else if (p === -1) {
      s1Men++;
      s1Mat += MAN_VAL;
    } else {
      s1Kings++;
      s1Mat += KING_VAL;
    }
  }

  for (let sq = 0; sq < board.length; sq++) {
    const p = board[sq]!;
    if (p === 0) continue;
    const owner = pieceOwner(p)!;
    const king = isKing(p);
    const r = Math.floor(sq / size);
    const c = sq % size;
    const oppMen = owner === 0 ? s1Men : s0Men;
    const totalPieces = s0Men + s0Kings + s1Men + s1Kings;

    let pos = 0;

    // Centre control
    if (r >= innerLo && r <= innerHi && c >= innerLo && c <= innerHi) {
      pos += king ? 14 : 10;
    } else if (r >= midLo && r <= midHi && c >= midLo && c <= midHi) {
      pos += king ? 7 : 4;
    }

    if (!king) {
      const adv = owner === 0 ? size - 1 - r : r;
      pos += adv * 5;
      if (adv === size - 2) pos += 12;
      else if (adv === size - 3) pos += 5;

      // Back-row guard bonus while opponent still has advancing men
      if (adv === 0 && oppMen > 0) {
        pos += 12;
        if (c >= innerLo && c <= innerHi) pos += 4;
      }
    } else {
      // King mobility
      let mob = 0;
      if (variant === 'international') {
        for (const [dr, dc] of ALL_DIRS) {
          let nr = r + dr;
          let nc = c + dc;
          let ray = 0;
          while (nr >= 0 && nr < size && nc >= 0 && nc < size && board[nr * size + nc] === 0 && ray < 5) {
            mob++;
            ray++;
            nr += dr;
            nc += dc;
          }
        }
        pos += mob === 0 ? -16 : mob * 3;
      } else {
        for (const [dr, dc] of ALL_DIRS) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < size && nc >= 0 && nc < size && board[nr * size + nc] === 0) {
            mob++;
          }
        }
        pos += mob === 0 ? -16 : mob * 6;
      }

      // Slight edge penalty for kings in endgame
      if (totalPieces <= 10 && (r === 0 || r === size - 1 || c === 0 || c === size - 1)) {
        pos -= 8;
      }
    }

    if (owner === 0) s0Pos += pos;
    else s1Pos += pos;
  }

  // Slight trade encouragement when ahead in material
  const totalPieces = s0Men + s0Kings + s1Men + s1Kings;
  const maxPieces = size === 10 ? 40 : 24;
  const matDiff = s0Mat - s1Mat;
  const tradeBonus = Math.trunc((matDiff * (maxPieces - totalPieces)) / 80);

  // Tempo bonus for the side to move (+6)
  const s0Total = s0Mat + s0Pos + tradeBonus;
  const s1Total = s1Mat + s1Pos;
  return (turn === 0 ? s0Total - s1Total : s1Total - s0Total) + 6;
}

interface SearchCtx {
  size: 8 | 10;
  settings: CheckersSettings;
  useHardEval: boolean;
  useTT: boolean;
  deadline: number;
  aborted: boolean;
  nodes: number;
  stackHi: Int32Array;
  stackLo: Int32Array;
  histHi: number[];
  histLo: number[];
  histCnt: number[];
}

function isRepetition(ctx: SearchCtx, hi: number, lo: number, ply: number): boolean {
  let count = 1;
  for (let i = 0; i < ctx.histHi.length; i++) {
    if (ctx.histHi[i] === hi && ctx.histLo[i] === lo) {
      count += ctx.histCnt[i]!;
      break;
    }
  }
  if (count >= 3) return true;
  for (let i = ply - 2; i >= 0; i -= 2) {
    if (ctx.stackHi[i] === hi && ctx.stackLo[i] === lo) {
      count++;
      if (count >= 3) return true;
    }
  }
  return false;
}

function orderMoves(moves: CheckersMove[], ttSig: number): void {
  if (moves.length <= 1) return;
  const scores = new Int32Array(moves.length);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i]!;
    let s = 0;
    if (ttSig !== 0 && moveSig(m) === ttSig) s += 1_000_000;
    s += m.captured.length * 1000;
    if (m.promoted) s += 300;
    scores[i] = s;
  }
  // Simple insertion sort (branching factor is typically < 15)
  for (let i = 1; i < moves.length; i++) {
    const mv = moves[i]!;
    const sc = scores[i]!;
    let j = i - 1;
    while (j >= 0 && scores[j]! < sc) {
      moves[j + 1] = moves[j]!;
      scores[j + 1] = scores[j]!;
      j--;
    }
    moves[j + 1] = mv;
    scores[j + 1] = sc;
  }
}

function evaluateNode(board: readonly number[], turn: 0 | 1, ctx: SearchCtx): number {
  return ctx.useHardEval
    ? evaluateHard(board, turn, ctx.size, ctx.settings.variant)
    : evaluateNormal(board, turn, ctx.size);
}

function quiesce(
  board: readonly number[],
  turn: 0 | 1,
  alpha: number,
  beta: number,
  ply: number,
  qPly: number,
  noProgress: number,
  ctx: SearchCtx,
): number {
  ctx.nodes++;
  if ((ctx.nodes & 1023) === 0 && nowMs() >= ctx.deadline) {
    ctx.aborted = true;
    return 0;
  }
  if (noProgress >= ctx.settings.drawAfter) return 0;

  const captures = generateCaptureMoves(board, turn, ctx.size, ctx.settings.variant);
  const forced = ctx.settings.variant === 'international' || ctx.settings.forcedCapture;

  if (captures.length === 0) {
    // Check if side to move has any quiet move; if not, it's a loss
    const legal = generateLegalMoves(board, turn, ctx.size, ctx.settings);
    if (legal.length === 0) return -WIN_SCORE + ply;
    return evaluateNode(board, turn, ctx);
  }

  const standPat = evaluateNode(board, turn, ctx);
  if (qPly >= 6) return standPat;

  let a = alpha;
  if (!forced) {
    if (standPat >= beta) return beta;
    if (standPat > a) a = standPat;
  }

  orderMoves(captures, 0);
  const nextTurn: 0 | 1 = turn === 0 ? 1 : 0;

  for (let i = 0; i < captures.length; i++) {
    const m = captures[i]!;
    const nextBoard = applyMoveToBoard(board, m, turn);
    const score = -quiesce(nextBoard, nextTurn, -beta, -a, ply + 1, qPly + 1, 0, ctx);
    if (ctx.aborted) return 0;
    if (score >= beta) return beta;
    if (score > a) a = score;
  }
  return a;
}

function negamax(
  board: readonly number[],
  turn: 0 | 1,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  noProgress: number,
  ctx: SearchCtx,
): number {
  ctx.nodes++;
  if ((ctx.nodes & 1023) === 0 && nowMs() >= ctx.deadline) {
    ctx.aborted = true;
    return 0;
  }

  if (noProgress >= ctx.settings.drawAfter) return 0;

  const [hi, lo] = boardZobrist(board, turn);
  if (ply > 0 && isRepetition(ctx, hi, lo, ply)) {
    return 0;
  }
  ctx.stackHi[ply] = hi;
  ctx.stackLo[ply] = lo;

  const origAlpha = alpha;
  let ttBestSig = 0;

  if (ctx.useTT) {
    const slot = (hi ^ lo) & TT_MASK;
    if (ttGen[slot] === currentGen && ttKeyHi[slot] === hi && ttKeyLo[slot] === lo) {
      ttBestSig = ttMoveSig[slot]!;
      if (ttDepth[slot]! >= depth) {
        const flag = ttFlag[slot]!;
        let s = ttScore[slot]!;
        if (s > WIN_SCORE - 1000) s -= ply;
        else if (s < -WIN_SCORE + 1000) s += ply;
        if (flag === TT_EXACT) return s;
        if (flag === TT_LOWER && s > alpha) alpha = s;
        else if (flag === TT_UPPER && s < beta) beta = s;
        if (alpha >= beta) return s;
      }
    }
  }

  if (depth <= 0) {
    return quiesce(board, turn, alpha, beta, ply, 0, noProgress, ctx);
  }

  const legal = generateLegalMoves(board, turn, ctx.size, ctx.settings);
  if (legal.length === 0) {
    return -WIN_SCORE + ply;
  }

  orderMoves(legal, ttBestSig);

  const nextTurn: 0 | 1 = turn === 0 ? 1 : 0;
  let bestScore = -INF;
  let bestMove = legal[0]!;

  for (let i = 0; i < legal.length; i++) {
    const m = legal[i]!;
    const nextBoard = applyMoveToBoard(board, m, turn);
    const nextNoProgress = m.captured.length > 0 || m.promoted ? 0 : noProgress + 1;
    const score = -negamax(nextBoard, nextTurn, depth - 1, -beta, -alpha, ply + 1, nextNoProgress, ctx);
    if (ctx.aborted) return 0;

    if (score > bestScore) {
      bestScore = score;
      bestMove = m;
    }
    if (score > alpha) {
      alpha = score;
      if (alpha >= beta) break;
    }
  }

  if (ctx.useTT) {
    const slot = (hi ^ lo) & TT_MASK;
    let storedScore = bestScore;
    if (storedScore > WIN_SCORE - 1000) storedScore += ply;
    else if (storedScore < -WIN_SCORE + 1000) storedScore -= ply;

    ttGen[slot] = currentGen;
    ttKeyHi[slot] = hi;
    ttKeyLo[slot] = lo;
    ttDepth[slot] = depth;
    ttScore[slot] = storedScore;
    ttMoveSig[slot] = moveSig(bestMove);
    ttFlag[slot] = bestScore <= origAlpha ? TT_UPPER : bestScore >= beta ? TT_LOWER : TT_EXACT;
  }

  return bestScore;
}

function buildCtx(
  size: 8 | 10,
  settings: CheckersSettings,
  positionCounts: Record<string, number>,
  useHardEval: boolean,
  useTT: boolean,
  maxTimeMs: number,
): SearchCtx {
  const histHi: number[] = [];
  const histLo: number[] = [];
  const histCnt: number[] = [];

  // Pre-parse compact positionCounts keys into Zobrist hashes for zero-alloc repetition check
  for (const [k, cnt] of Object.entries(positionCounts)) {
    if (cnt < 1) continue;
    const turn: 0 | 1 = k.startsWith('1:') ? 1 : 0;
    const chars = k.slice(2);
    const b = new Array<number>(size * size).fill(0);
    let idx = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (((r + c) & 1) === 0) continue;
        const ch = chars[idx++];
        b[r * size + c] = ch === 'r' ? 1 : ch === 'R' ? 2 : ch === 'b' ? -1 : ch === 'B' ? -2 : 0;
      }
    }
    const [hi, lo] = boardZobrist(b, turn);
    histHi.push(hi);
    histLo.push(lo);
    histCnt.push(cnt);
  }

  return {
    size,
    settings,
    useHardEval,
    useTT,
    deadline: nowMs() + maxTimeMs,
    aborted: false,
    nodes: 0,
    stackHi: new Int32Array(64),
    stackLo: new Int32Array(64),
    histHi,
    histLo,
    histCnt,
  };
}

export function searchBestMove(
  board: readonly number[],
  turn: 0 | 1,
  size: 8 | 10,
  settings: CheckersSettings,
  noProgress: number,
  positionCounts: Record<string, number>,
  opts: {
    maxDepth: number;
    maxTimeMs: number;
    useHardEval: boolean;
    useTT: boolean;
  },
): SearchResult {
  const legal = generateLegalMoves(board, turn, size, settings);
  if (legal.length === 0) return { move: null, score: -WIN_SCORE, depth: 0, nodes: 0 };
  if (legal.length === 1) return { move: legal[0]!, score: 0, depth: 1, nodes: 1 };

  if (opts.useTT) {
    currentGen = (currentGen + 1) & 0xffff;
    if (currentGen === 0) {
      ttGen.fill(0);
      currentGen = 1;
    }
  }

  const ctx = buildCtx(size, settings, positionCounts, opts.useHardEval, opts.useTT, opts.maxTimeMs);
  const [rootHi, rootLo] = boardZobrist(board, turn);
  ctx.stackHi[0] = rootHi;
  ctx.stackLo[0] = rootLo;

  let bestMove = legal[0]!;
  let bestScore = -INF;
  let completedDepth = 0;

  for (let depth = 1; depth <= opts.maxDepth; depth++) {
    orderMoves(legal, moveSig(bestMove));
    let iterBest = legal[0]!;
    let iterScore = -INF;
    let alpha = -INF;
    const beta = INF;
    const nextTurn: 0 | 1 = turn === 0 ? 1 : 0;

    for (let i = 0; i < legal.length; i++) {
      const m = legal[i]!;
      const nextBoard = applyMoveToBoard(board, m, turn);
      const nextNoProgress = m.captured.length > 0 || m.promoted ? 0 : noProgress + 1;
      const score = -negamax(nextBoard, nextTurn, depth - 1, -beta, -alpha, 1, nextNoProgress, ctx);
      if (ctx.aborted) break;
      if (score > iterScore) {
        iterScore = score;
        iterBest = m;
      }
      if (score > alpha) alpha = score;
    }

    if (ctx.aborted) break;
    bestMove = iterBest;
    bestScore = iterScore;
    completedDepth = depth;

    // Stop early if forced win/loss is already found
    if (Math.abs(bestScore) >= WIN_SCORE - 50) break;
    if (nowMs() >= ctx.deadline) break;
  }

  return {
    move: bestMove,
    score: bestScore,
    depth: completedDepth,
    nodes: ctx.nodes,
  };
}
