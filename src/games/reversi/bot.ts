/**
 * Reversi bots:
 *  - easy: uniform random legal move
 *  - normal: greedy flip count with strong corner preference & X-square caution
 *  - hard: iterative-deepening alpha-beta (~550 ms budget) with positional weights,
 *          mobility, corner-anchored stability, frontier penalty, and exact endgame solve (<= 12 empties).
 */
import type { BotLevel, Rng, Seat } from '../types';
import { DIRS, legalMoves, type ReversiAction, type ReversiState } from './engine';

const HARD_TIME_MS = 550;
const ENDGAME_EMPTIES = 12;
const MAX_MIDGAME_DEPTH = 6;
const MAX_PLY = 32;
const INF = 1_000_000;

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function isCorner(col: number, row: number, size: number): boolean {
  return (col === 0 || col === size - 1) && (row === 0 || row === size - 1);
}

function isXSquare(col: number, row: number, size: number): boolean {
  return (col === 1 || col === size - 2) && (row === 1 || row === size - 2);
}

function adjacentCornerEmpty(board: ArrayLike<number>, size: number, col: number, row: number): boolean {
  const cr = row <= 1 ? 0 : row >= size - 2 ? size - 1 : -1;
  const cc = col <= 1 ? 0 : col >= size - 2 ? size - 1 : -1;
  if (cr === -1 || cc === -1) return false;
  if (
    (row === cr && Math.abs(col - cc) === 1) ||
    (col === cc && Math.abs(row - cr) === 1) ||
    (Math.abs(row - cr) === 1 && Math.abs(col - cc) === 1)
  ) {
    return board[cr * size + cc] === -1;
  }
  return false;
}

/** Build static positional weight table for board size 6, 8, or 10. */
function buildWeights(size: number): Int16Array {
  const w = new Int16Array(size * size);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const dr = Math.min(r, size - 1 - r);
      const dc = Math.min(c, size - 1 - c);
      let val = 2;
      if (dr === 0 && dc === 0) val = 120; // corner
      else if ((dr === 0 && dc === 1) || (dr === 1 && dc === 0)) val = -18; // C-square
      else if (dr === 1 && dc === 1) val = -40; // X-square
      else if (dr === 0 || dc === 0) val = dr === 2 || dc === 2 ? 16 : 10; // edge
      else if (dr === 1 || dc === 1) val = -5; // inner ring adjacent to edge
      else if (dr === 2 && dc === 2) val = 12; // sweet-spot diagonal
      else val = 4;
      w[r * size + c] = val;
    }
  }
  return w;
}

const WEIGHTS_BY_SIZE = new Map<number, Int16Array>([
  [6, buildWeights(6)],
  [8, buildWeights(8)],
  [10, buildWeights(10)],
]);

function getWeights(size: number): Int16Array {
  let w = WEIGHTS_BY_SIZE.get(size);
  if (!w) {
    w = buildWeights(size);
    WEIGHTS_BY_SIZE.set(size, w);
  }
  return w;
}

class Searcher {
  private board: Int8Array;
  private size: number;
  private undoStack = new Int16Array(64 * 48);
  private undoTop = 0;
  private movesPerPly: Int16Array[];
  private orderScores: Int16Array;
  private stableBuf: Int8Array;
  private weights: Int16Array;
  private corners: [number, number][];
  private deadline: number;
  private nodes = 0;
  aborted = false;

  constructor(board: readonly number[], size: number, deadline: number) {
    this.board = Int8Array.from(board);
    this.size = size;
    const cap = size * size;
    this.movesPerPly = Array.from({ length: MAX_PLY }, () => new Int16Array(cap));
    this.orderScores = new Int16Array(cap);
    this.stableBuf = new Int8Array(cap);
    this.weights = getWeights(size);
    this.corners = [
      [0, 0],
      [0, size - 1],
      [size - 1, 0],
      [size - 1, size - 1],
    ];
    this.deadline = deadline;
  }

  private isLegalAt(seat: Seat, col: number, row: number): boolean {
    const { board, size } = this;
    const opp = 1 - seat;
    for (let d = 0; d < 8; d++) {
      const [dc, dr] = DIRS[d]!;
      let c = col + dc;
      let r = row + dr;
      if (c < 0 || c >= size || r < 0 || r >= size || board[r * size + c] !== opp) continue;
      c += dc;
      r += dr;
      while (c >= 0 && c < size && r >= 0 && r < size) {
        const v = board[r * size + c]!;
        if (v === opp) {
          c += dc;
          r += dr;
        } else if (v === seat) {
          return true;
        } else {
          break;
        }
      }
    }
    return false;
  }

  private getLegalIndices(seat: Seat, out: Int16Array): number {
    const { board, size } = this;
    let count = 0;
    for (let row = 0; row < size; row++) {
      const rowOff = row * size;
      for (let col = 0; col < size; col++) {
        const idx = rowOff + col;
        if (board[idx] === -1 && this.isLegalAt(seat, col, row)) {
          out[count++] = idx;
        }
      }
    }
    return count;
  }

  private countLegal(seat: Seat): number {
    const { board, size } = this;
    let count = 0;
    for (let row = 0; row < size; row++) {
      const rowOff = row * size;
      for (let col = 0; col < size; col++) {
        if (board[rowOff + col] === -1 && this.isLegalAt(seat, col, row)) {
          count++;
        }
      }
    }
    return count;
  }

  private makeMove(seat: Seat, idx: number): number {
    const { board, size } = this;
    const row = (idx / size) | 0;
    const col = idx - row * size;
    const opp = 1 - seat;
    const startTop = this.undoTop;
    for (let d = 0; d < 8; d++) {
      const [dc, dr] = DIRS[d]!;
      let c = col + dc;
      let r = row + dr;
      if (c < 0 || c >= size || r < 0 || r >= size || board[r * size + c] !== opp) continue;
      let steps = 1;
      c += dc;
      r += dr;
      while (c >= 0 && c < size && r >= 0 && r < size) {
        const v = board[r * size + c]!;
        if (v === opp) {
          steps++;
          c += dc;
          r += dr;
        } else if (v === seat) {
          let fc = col + dc;
          let fr = row + dr;
          for (let s = 0; s < steps; s++) {
            const fIdx = fr * size + fc;
            this.undoStack[this.undoTop++] = fIdx;
            board[fIdx] = seat;
            fc += dc;
            fr += dr;
          }
          break;
        } else {
          break;
        }
      }
    }
    board[idx] = seat;
    return this.undoTop - startTop;
  }

  private unmakeMove(seat: Seat, idx: number, flipped: number): void {
    const opp = 1 - seat;
    this.board[idx] = -1;
    for (let i = 0; i < flipped; i++) {
      this.board[this.undoStack[--this.undoTop]!] = opp;
    }
  }

  private orderMoves(moves: Int16Array, count: number, pvMove: number): void {
    const { board, size, weights, orderScores } = this;
    for (let i = 0; i < count; i++) {
      const idx = moves[i]!;
      if (idx === pvMove) {
        orderScores[i] = 10000;
        continue;
      }
      const r = (idx / size) | 0;
      const c = idx - r * size;
      let sc = weights[idx]!;
      if (sc < 0 && !adjacentCornerEmpty(board, size, c, r)) sc = 12;
      orderScores[i] = sc;
    }
    for (let i = 1; i < count; i++) {
      const mv = moves[i]!;
      const sc = orderScores[i]!;
      let j = i - 1;
      while (j >= 0 && orderScores[j]! < sc) {
        moves[j + 1] = moves[j]!;
        orderScores[j + 1] = orderScores[j]!;
        j--;
      }
      moves[j + 1] = mv;
      orderScores[j + 1] = sc;
    }
  }

  /** Corner-anchored stability count difference (for `seat` minus `1 - seat`). */
  private stabilityDiff(seat: Seat): number {
    const { board, size, stableBuf, corners } = this;
    let anyCorner = false;
    for (let i = 0; i < 4; i++) {
      const [cr, cc] = corners[i]!;
      if (board[cr * size + cc] !== -1) {
        anyCorner = true;
        break;
      }
    }
    if (!anyCorner) return 0;

    stableBuf.fill(-1);
    for (let i = 0; i < 4; i++) {
      const [cr, cc] = corners[i]!;
      const owner = board[cr * size + cc]!;
      if (owner === -1) continue;
      const dr = cr === 0 ? 1 : -1;
      const dc = cc === 0 ? 1 : -1;
      stableBuf[cr * size + cc] = owner;

      for (let c = cc + dc; c >= 0 && c < size; c += dc) {
        if (board[cr * size + c] === owner) stableBuf[cr * size + c] = owner;
        else break;
      }
      for (let r = cr + dr; r >= 0 && r < size; r += dr) {
        if (board[r * size + cc] === owner) stableBuf[r * size + cc] = owner;
        else break;
      }
      for (let r = cr + dr; r >= 0 && r < size; r += dr) {
        for (let c = cc + dc; c >= 0 && c < size; c += dc) {
          const idx = r * size + c;
          if (board[idx] !== owner || stableBuf[idx] === owner) continue;
          const sV = stableBuf[(r - dr) * size + c] === owner;
          const sH = stableBuf[r * size + (c - dc)] === owner;
          const sD1 = stableBuf[(r - dr) * size + (c - dc)] === owner;
          const c2 = c + dc;
          const sD2 = c2 < 0 || c2 >= size || stableBuf[(r - dr) * size + c2] === owner;
          if (sV && sH && sD1 && sD2) stableBuf[idx] = owner;
        }
      }
    }

    let diff = 0;
    const opp = 1 - seat;
    for (let i = 0; i < stableBuf.length; i++) {
      if (stableBuf[i] === seat) diff++;
      else if (stableBuf[i] === opp) diff--;
    }
    return diff;
  }

  private evaluate(seat: Seat, myMob: number, oppMob: number): number {
    const { board, size, weights } = this;
    let posScore = 0;
    let myCount = 0;
    let oppCount = 0;
    let myFrontier = 0;
    let oppFrontier = 0;

    for (let r = 0; r < size; r++) {
      const rowOff = r * size;
      for (let c = 0; c < size; c++) {
        const idx = rowOff + c;
        const v = board[idx]!;
        if (v === -1) continue;

        let w = weights[idx]!;
        if (w < -10) {
          const cr = r <= 1 ? 0 : size - 1;
          const cc = c <= 1 ? 0 : size - 1;
          const cornerOwner = board[cr * size + cc]!;
          if (cornerOwner === v) w = 18;
          else if (cornerOwner !== -1) w = -4;
        }

        let frontier = false;
        for (let d = 0; d < 8; d++) {
          const nr = r + DIRS[d]![1];
          const nc = c + DIRS[d]![0];
          if (nr >= 0 && nr < size && nc >= 0 && nc < size && board[nr * size + nc] === -1) {
            frontier = true;
            break;
          }
        }

        if (v === seat) {
          posScore += w;
          myCount++;
          if (frontier) myFrontier++;
        } else {
          posScore -= w;
          oppCount++;
          if (frontier) oppFrontier++;
        }
      }
    }

    const empties = size * size - (myCount + oppCount);
    const mobScore = 15 * (myMob - oppMob);
    const stabScore = 24 * this.stabilityDiff(seat);
    const frontScore = -4 * (myFrontier - oppFrontier);
    const discWeight = empties <= 18 ? 3 : -1;
    const discScore = discWeight * (myCount - oppCount);

    return posScore + mobScore + stabScore + frontScore + discScore;
  }

  private terminalScore(seat: Seat): number {
    const opp = 1 - seat;
    let diff = 0;
    for (let i = 0; i < this.board.length; i++) {
      const v = this.board[i]!;
      if (v === seat) diff++;
      else if (v === opp) diff--;
    }
    if (diff > 0) return 100_000 + diff;
    if (diff < 0) return -100_000 + diff;
    return 0;
  }

  private negamax(depth: number, alpha: number, beta: number, seat: Seat, passedPrev: boolean, exact: boolean, ply: number): number {
    if ((++this.nodes & 2047) === 0 && nowMs() >= this.deadline) {
      this.aborted = true;
      return 0;
    }

    const moves = this.movesPerPly[ply]!;
    const count = this.getLegalIndices(seat, moves);

    if (count === 0) {
      if (passedPrev) return this.terminalScore(seat);
      const oppCount = this.countLegal(1 - seat);
      if (oppCount === 0) return this.terminalScore(seat);
      return -this.negamax(depth, -beta, -alpha, 1 - seat, true, exact, ply + 1);
    }

    if (!exact && depth <= 0) {
      const oppCount = this.countLegal(1 - seat);
      return this.evaluate(seat, count, oppCount);
    }

    if (exact && depth <= 1 && count === 1) {
      const idx = moves[0]!;
      const flipped = this.makeMove(seat, idx);
      const val = -this.negamax(0, -beta, -alpha, 1 - seat, false, true, ply + 1);
      this.unmakeMove(seat, idx, flipped);
      return val;
    }

    if (depth >= 2) this.orderMoves(moves, count, -1);

    let best = -INF;
    for (let i = 0; i < count; i++) {
      const idx = moves[i]!;
      const flipped = this.makeMove(seat, idx);
      const val = -this.negamax(depth - 1, -beta, -alpha, 1 - seat, false, exact, ply + 1);
      this.unmakeMove(seat, idx, flipped);
      if (this.aborted) return 0;
      if (val > best) best = val;
      if (val > alpha) alpha = val;
      if (alpha >= beta) break;
    }
    return best;
  }

  findBestMove(seat: Seat, empties: number, rng: Rng): number {
    const moves = this.movesPerPly[0]!;
    const count = this.getLegalIndices(seat, moves);
    if (count === 0) return -1;
    if (count === 1) return moves[0]!;

    let bestMove = moves[0]!;

    // Exact endgame solve when few empties remain
    if (empties <= ENDGAME_EMPTIES) {
      this.orderMoves(moves, count, -1);
      let alpha = -INF;
      const beta = INF;
      let bestVal = -INF;
      for (let i = 0; i < count; i++) {
        const idx = moves[i]!;
        const flipped = this.makeMove(seat, idx);
        const val = -this.negamax(empties - 1, -beta, -alpha, 1 - seat, false, true, 1);
        this.unmakeMove(seat, idx, flipped);
        if (this.aborted) break;
        if (val > bestVal || (val === bestVal && rng.next() < 0.25)) {
          bestVal = val;
          bestMove = idx;
        }
        if (val > alpha) alpha = val;
      }
      if (!this.aborted) return bestMove;
      this.aborted = false;
      this.deadline = nowMs() + 120;
    }

    // Iterative deepening alpha-beta
    for (let depth = 1; depth <= MAX_MIDGAME_DEPTH; depth++) {
      this.orderMoves(moves, count, bestMove);
      let alpha = -INF;
      const beta = INF;
      let iterBest = moves[0]!;
      let iterBestVal = -INF;

      for (let i = 0; i < count; i++) {
        const idx = moves[i]!;
        const flipped = this.makeMove(seat, idx);
        const val = -this.negamax(depth - 1, -beta, -alpha, 1 - seat, false, false, 1);
        this.unmakeMove(seat, idx, flipped);
        if (this.aborted) break;
        if (val > iterBestVal || (val === iterBestVal && rng.next() < 0.2)) {
          iterBestVal = val;
          iterBest = idx;
        }
        if (val > alpha) alpha = val;
      }

      if (this.aborted) break;
      bestMove = iterBest;
      if (iterBestVal >= 90_000) break;
      if (nowMs() >= this.deadline) break;
    }

    return bestMove;
  }
}

export function botMove(s: ReversiState, seat: Seat, level: BotLevel, rng: Rng): ReversiAction | null {
  if (s.over || s.turn !== seat) return null;
  const moves = legalMoves(s.board, s.size, seat);
  if (moves.length === 0) return null;

  if (level === 'easy') {
    const pick = moves[rng.int(moves.length)]!;
    return { t: 'move', col: pick.col, row: pick.row };
  }

  if (level === 'normal') {
    let bestScore = -1e9;
    let bestMoves: typeof moves = [];
    for (const m of moves) {
      let flips = 0;
      for (const line of m.lines) flips += line.length;
      let score = flips;
      if (isCorner(m.col, m.row, s.size)) score += 100;
      else if (isXSquare(m.col, m.row, s.size) && adjacentCornerEmpty(s.board, s.size, m.col, m.row)) score -= 25;
      if (score > bestScore) {
        bestScore = score;
        bestMoves = [m];
      } else if (score === bestScore) {
        bestMoves.push(m);
      }
    }
    const chosen = bestMoves[rng.int(bestMoves.length)]!;
    return { t: 'move', col: chosen.col, row: chosen.row };
  }

  let empties = 0;
  for (let i = 0; i < s.board.length; i++) {
    if (s.board[i] === -1) empties++;
  }
  const deadline = nowMs() + HARD_TIME_MS;
  const searcher = new Searcher(s.board, s.size, deadline);
  const idx = searcher.findBestMove(seat, empties, rng);
  if (idx < 0) {
    const fallback = moves[0]!;
    return { t: 'move', col: fallback.col, row: fallback.row };
  }
  const row = (idx / s.size) | 0;
  const col = idx - row * s.size;
  return { t: 'move', col, row };
}
