/**
 * Chinese Checkers bots:
 * - easy: random among forward moves
 * - normal: greedy maximum distance progress with BFS jump-chain search
 * - hard: 2-ply lookahead for 2 players / heuristic greedy for 3-6 players
 *   (keep stragglers together, avoid leaving pieces behind, fill target from tip)
 */
import type { BotLevel, Rng, Seat } from '../types';
import {
  DIST_TO_TIP,
  HOLES,
  JUMP_TARGETS,
  NEIGHBORS,
  NUM_HOLES,
  PERP_DIST_TO_AXIS,
  targetPointFor,
  targetStatus,
} from './board';
import type { CCAction, CCState } from './engine';

export interface CandidateMove {
  path: number[];
  from: number;
  to: number;
}

// Reusable scratch buffers for zero-GC BFS move generation.
const bfsVisited = new Uint8Array(NUM_HOLES);
const bfsParent = new Int16Array(NUM_HOLES);
const bfsQueue = new Int16Array(NUM_HOLES);

/** Generate all legal step and jump-chain moves for `seat` on `board`. */
export function generateMoves(board: readonly number[], seat: Seat): CandidateMove[] {
  const moves: CandidateMove[] = [];

  for (let from = 0; from < NUM_HOLES; from++) {
    if (board[from] !== seat) continue;

    // 1. Single steps to adjacent empty holes.
    const adjs = NEIGHBORS[from]!;
    for (let i = 0; i < adjs.length; i++) {
      const adj = adjs[i]!;
      if (board[adj] === -1) {
        moves.push({ path: [from, adj], from, to: adj });
      }
    }

    // 2. BFS over jump chains.
    bfsVisited.fill(0);
    bfsParent.fill(-1);
    bfsVisited[from] = 1;
    let head = 0;
    let tail = 0;
    bfsQueue[tail++] = from;

    while (head < tail) {
      const cur = bfsQueue[head++]!;
      const edges = JUMP_TARGETS[cur]!;
      for (let i = 0; i < edges.length; i++) {
        const edge = edges[i]!;
        if (
          edge.over !== from &&
          board[edge.over] !== -1 &&
          edge.land !== from &&
          board[edge.land] === -1 &&
          !bfsVisited[edge.land]
        ) {
          bfsVisited[edge.land] = 1;
          bfsParent[edge.land] = cur;
          bfsQueue[tail++] = edge.land;

          const path: number[] = [edge.land];
          let p = cur;
          while (p !== -1) {
            path.push(p);
            p = bfsParent[p]!;
          }
          path.reverse();
          moves.push({ path, from, to: edge.land });
        }
      }
    }
  }

  return moves;
}

function isImmediateReversal(s: CCState, seat: Seat, m: CandidateMove): boolean {
  const lm = s.lastMove;
  if (!lm || lm.seat !== seat) return false;
  return m.from === lm.path[lm.path.length - 1] && m.to === lm.path[0];
}

function pickEasy(s: CCState, seat: Seat, moves: CandidateMove[], rng: Rng): CCAction {
  const dist = DIST_TO_TIP[targetPointFor(s.startPoints[seat]!)]!;
  const forward = moves.filter((m) => dist[m.to]! < dist[m.from]!);
  if (forward.length > 0) {
    return { t: 'move', path: forward[rng.int(forward.length)]!.path };
  }
  const nonBack = moves.filter((m) => dist[m.to]! <= dist[m.from]!);
  const pool = nonBack.length > 0 ? nonBack : moves;
  return { t: 'move', path: pool[rng.int(pool.length)]!.path };
}

function pickNormal(s: CCState, seat: Seat, moves: CandidateMove[], rng: Rng): CCAction {
  const sp = s.startPoints[seat]!;
  const tgtPoint = targetPointFor(sp);
  const maxRow = s.settings.pieces === 6 ? 2 : 3;
  const dist = DIST_TO_TIP[tgtPoint]!;
  const board = s.board.slice();

  let bestMove = moves[0]!;
  let bestScore = -Infinity;

  for (const m of moves) {
    board[m.from] = -1;
    board[m.to] = seat;

    if (targetStatus(board, seat, sp, s.settings.pieces).won) {
      return { t: 'move', path: m.path };
    }

    const progress = dist[m.from]! - dist[m.to]!;
    const fromInTgt = HOLES[m.from]!.point === tgtPoint && HOLES[m.from]!.rowInPoint <= maxRow;
    const toHole = HOLES[m.to]!;
    const toInTgt = toHole.point === tgtPoint && toHole.rowInPoint <= maxRow;

    let score = progress;
    if (toInTgt && !fromInTgt) score += 0.25;
    if (toInTgt) score += (maxRow - toHole.rowInPoint) * 0.05;
    if (fromInTgt && !toInTgt) score -= 0.35;
    if (isImmediateReversal(s, seat, m)) score -= 0.8;
    score += rng.next() * 0.002;

    if (score > bestScore) {
      bestScore = score;
      bestMove = m;
    }

    board[m.from] = seat;
    board[m.to] = -1;
  }

  return { t: 'move', path: bestMove.path };
}

/** Static heuristic evaluation of `board` for `seat` (higher is better). */
function evalSide(board: readonly number[], seat: Seat, startPoint: number, pieces: 6 | 10): number {
  if (targetStatus(board, seat, startPoint, pieces).won) return 1_000_000;

  const tgtPoint = targetPointFor(startPoint);
  const maxRow = pieces === 6 ? 2 : 3;
  const dist = DIST_TO_TIP[tgtPoint]!;
  const perp = PERP_DIST_TO_AXIS[tgtPoint]!;

  let sumD = 0;
  let sumD2 = 0;
  let maxD = 0;
  let perpSum = 0;
  let inTarget = 0;
  let tipBonus = 0;
  let leftHomePenalty = 0;

  for (let i = 0; i < NUM_HOLES; i++) {
    if (board[i] !== seat) continue;
    const d = dist[i]!;
    sumD += d;
    sumD2 += d * d;
    if (d > maxD) maxD = d;

    const h = HOLES[i]!;
    if (h.point === tgtPoint && h.rowInPoint <= maxRow) {
      inTarget++;
      // Strongly prefer filling the tip (row 0) before the base row so earlier marbles don't block the entrance.
      tipBonus += (maxRow + 1 - h.rowInPoint) * 0.5;
    } else {
      perpSum += perp[i]!;
      if (h.point === startPoint && h.rowInPoint <= maxRow) {
        // Extra nudge to clear pieces out of the starting corner early.
        leftHomePenalty += 0.35 * (maxRow + 1 - h.rowInPoint);
      }
    }
  }

  return -sumD - 0.045 * sumD2 - 0.85 * maxD - 0.14 * perpSum - leftHomePenalty + 1.45 * inTarget + tipBonus;
}

function pickHard(s: CCState, seat: Seat, moves: CandidateMove[], rng: Rng): CCAction {
  const n = s.names.length;
  const sp = s.startPoints[seat]!;
  const pieces = s.settings.pieces;
  const board = s.board.slice();

  // Score all 1-ply candidates first.
  const scored: { move: CandidateMove; onePly: number }[] = [];
  for (const m of moves) {
    board[m.from] = -1;
    board[m.to] = seat;
    if (targetStatus(board, seat, sp, pieces).won) {
      return { t: 'move', path: m.path };
    }
    let val = evalSide(board, seat, sp, pieces);
    if (isImmediateReversal(s, seat, m)) val -= 1.2;
    val += rng.next() * 0.001;
    scored.push({ move: m, onePly: val });
    board[m.from] = seat;
    board[m.to] = -1;
  }

  scored.sort((a, b) => b.onePly - a.onePly);

  // For >2 players, use the rich heuristic evaluation directly.
  if (n !== 2) {
    return { t: 'move', path: scored[0]!.move.path };
  }

  // For 2 players: 2-ply lookahead over the top K candidates.
  const opp = 1 - seat;
  const oppSp = s.startPoints[opp]!;
  const topK = Math.min(14, scored.length);

  let bestMove = scored[0]!.move;
  let bestVal = -Infinity;

  for (let i = 0; i < topK; i++) {
    const m = scored[i]!.move;
    board[m.from] = -1;
    board[m.to] = seat;

    const myEval = evalSide(board, seat, sp, pieces);
    const oppMoves = generateMoves(board, opp);

    let worstReply = Infinity;
    if (oppMoves.length === 0) {
      worstReply = myEval - 0.85 * evalSide(board, opp, oppSp, pieces);
    } else {
      for (let j = 0; j < oppMoves.length; j++) {
        const om = oppMoves[j]!;
        board[om.from] = -1;
        board[om.to] = opp;

        let replyScore: number;
        if (targetStatus(board, opp, oppSp, pieces).won) {
          replyScore = -900_000;
        } else if (targetStatus(board, seat, sp, pieces).won) {
          replyScore = 900_000;
        } else {
          replyScore = myEval - 0.85 * evalSide(board, opp, oppSp, pieces);
        }

        if (replyScore < worstReply) worstReply = replyScore;

        board[om.from] = opp;
        board[om.to] = -1;
      }
    }

    if (isImmediateReversal(s, seat, m)) worstReply -= 1.2;
    worstReply += rng.next() * 0.001;

    if (worstReply > bestVal) {
      bestVal = worstReply;
      bestMove = m;
    }

    board[m.from] = seat;
    board[m.to] = -1;
  }

  return { t: 'move', path: bestMove.path };
}

export function botMove(s: CCState, seat: Seat, level: BotLevel, rng: Rng): CCAction | null {
  if (s.over || s.turn !== seat || s.finished.includes(seat)) return null;
  const moves = generateMoves(s.board, seat);
  if (moves.length === 0) return null;

  if (level === 'easy') return pickEasy(s, seat, moves, rng);
  if (level === 'normal') return pickNormal(s, seat, moves, rng);
  return pickHard(s, seat, moves, rng);
}
