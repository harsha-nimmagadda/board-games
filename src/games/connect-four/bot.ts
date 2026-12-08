/**
 * Four in a Row bots:
 *  - easy: random legal move with a small (25%) chance to block an immediate win
 *  - normal: takes immediate wins, blocks immediate opponent wins, otherwise depth-4 negamax alpha-beta
 *  - hard: iterative-deepening negamax alpha-beta (~480 ms) with Zobrist TT, centre-column ordering,
 *          and threat-based evaluation (playable threats + odd/even row parity + stacked column threats).
 */
import type { BotLevel, Rng, Seat } from '../types';
import { findWinLine, legalCols, lowestEmptyRow, type ConnectFourAction, type ConnectFourState } from './engine';

const HARD_TIME_MS = 480;
const HARD_MAX_DEPTH = 11;
const NORMAL_DEPTH = 4;
const INF = 1_000_000;
const WIN_SCORE = 100_000;

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function centerOrder(cols: number): number[] {
  const order: number[] = [];
  const mid = (cols - 1) / 2;
  for (let c = 0; c < cols; c++) order.push(c);
  order.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b);
  return order;
}

// Deterministic Zobrist keys for up to 63 cells * 2 players
const Z1 = new Int32Array(64 * 2);
const Z2 = new Int32Array(64 * 2);
{
  let s1 = 0x9e3779b9;
  let s2 = 0x85ebca6b;
  for (let i = 0; i < Z1.length; i++) {
    s1 = (Math.imul(s1 ^ (s1 >>> 16), 0x45d9f3b) + 0x27d4eb2d) | 0;
    s2 = (Math.imul(s2 ^ (s2 >>> 15), 0x2c1b3c6d) + 0x165667b1) | 0;
    Z1[i] = s1;
    Z2[i] = s2;
  }
}

const TT_SIZE = 1 << 18; // 262,144 entries
const TT_MASK = TT_SIZE - 1;
const TT_EXACT = 0;
const TT_LOWER = 1;
const TT_UPPER = 2;

interface WindowDef {
  cells: number[];
  cols: number[];
  rows: number[];
}

function buildWindows(cols: number, rows: number, connect: number): WindowDef[] {
  const wins: WindowDef[] = [];
  const dirs: [number, number][] = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      for (const [dc, dr] of dirs) {
        const ec = c + (connect - 1) * dc;
        const er = r + (connect - 1) * dr;
        if (ec < 0 || ec >= cols || er < 0 || er >= rows) continue;
        const cells: number[] = [];
        const wCols: number[] = [];
        const wRows: number[] = [];
        for (let k = 0; k < connect; k++) {
          const cc = c + k * dc;
          const rr = r + k * dr;
          cells.push(rr * cols + cc);
          wCols.push(cc);
          wRows.push(rr);
        }
        wins.push({ cells, cols: wCols, rows: wRows });
      }
    }
  }
  return wins;
}

const WINDOWS_CACHE = new Map<string, WindowDef[]>();
function getWindows(cols: number, rows: number, connect: number): WindowDef[] {
  const key = `${cols}x${rows}:${connect}`;
  let w = WINDOWS_CACHE.get(key);
  if (!w) {
    w = buildWindows(cols, rows, connect);
    WINDOWS_CACHE.set(key, w);
  }
  return w;
}

class Searcher {
  private board: Int8Array;
  private nextRow: Int8Array;
  private cols: number;
  private rows: number;
  private connect: number;
  private order: number[];
  private windows: WindowDef[];
  private h1 = 0;
  private h2 = 0;
  private movesPlayed: number;
  private maxMoves: number;
  private deadline: number;
  private nodes = 0;
  aborted = false;

  // Transposition table (used only when useTT is true)
  private ttTag: Int32Array | null = null;
  private ttVal: Int32Array | null = null;
  private ttDepth: Int8Array | null = null;
  private ttFlag: Uint8Array | null = null;
  private ttBest: Int8Array | null = null;

  // Threat scratch buffers for evaluation
  private myThreatLow: Int8Array;
  private oppThreatLow: Int8Array;
  private myThreatMask: Int32Array;
  private oppThreatMask: Int32Array;

  constructor(s: ConnectFourState, deadline: number, useTT: boolean) {
    this.cols = s.cols;
    this.rows = s.rows;
    this.connect = s.connect;
    this.board = Int8Array.from(s.board);
    this.nextRow = new Int8Array(s.cols);
    for (let c = 0; c < s.cols; c++) {
      this.nextRow[c] = lowestEmptyRow(this.board, s.cols, s.rows, c);
    }
    this.order = centerOrder(s.cols);
    this.windows = getWindows(s.cols, s.rows, s.connect);
    this.movesPlayed = s.moves;
    this.maxMoves = s.cols * s.rows;
    this.deadline = deadline;

    for (let i = 0; i < this.board.length; i++) {
      const v = this.board[i]!;
      if (v === 0 || v === 1) {
        const zi = i * 2 + v;
        this.h1 ^= Z1[zi]!;
        this.h2 ^= Z2[zi]!;
      }
    }

    if (useTT) {
      this.ttTag = new Int32Array(TT_SIZE);
      this.ttVal = new Int32Array(TT_SIZE);
      this.ttDepth = new Int8Array(TT_SIZE);
      this.ttDepth.fill(-1);
      this.ttFlag = new Uint8Array(TT_SIZE);
      this.ttBest = new Int8Array(TT_SIZE);
      this.ttBest.fill(-1);
    }

    this.myThreatLow = new Int8Array(s.cols);
    this.oppThreatLow = new Int8Array(s.cols);
    this.myThreatMask = new Int32Array(s.cols);
    this.oppThreatMask = new Int32Array(s.cols);
  }

  private checkWinAt(col: number, row: number, seat: Seat): boolean {
    const { board, cols, rows, connect } = this;
    const dirs: [number, number][] = [
      [1, 0],
      [0, 1],
      [1, 1],
      [1, -1],
    ];
    for (let d = 0; d < 4; d++) {
      const [dc, dr] = dirs[d]!;
      let count = 1;
      let c = col + dc;
      let r = row + dr;
      while (c >= 0 && c < cols && r >= 0 && r < rows && board[r * cols + c] === seat) {
        count++;
        c += dc;
        r += dr;
      }
      c = col - dc;
      r = row - dr;
      while (c >= 0 && c < cols && r >= 0 && r < rows && board[r * cols + c] === seat) {
        count++;
        c -= dc;
        r -= dr;
      }
      if (count >= connect) return true;
    }
    return false;
  }

  private push(col: number, seat: Seat): number {
    const r = this.nextRow[col]!;
    const idx = r * this.cols + col;
    this.board[idx] = seat;
    this.nextRow[col] = r - 1;
    this.movesPlayed++;
    const zi = idx * 2 + seat;
    this.h1 ^= Z1[zi]!;
    this.h2 ^= Z2[zi]!;
    return r;
  }

  private pop(col: number, seat: Seat): void {
    const r = this.nextRow[col]! + 1;
    const idx = r * this.cols + col;
    this.board[idx] = -1;
    this.nextRow[col] = r;
    this.movesPlayed--;
    const zi = idx * 2 + seat;
    this.h1 ^= Z1[zi]!;
    this.h2 ^= Z2[zi]!;
  }

  /**
   * Threat-based evaluation with odd/even row parity and stacked threats.
   * Positive = good for `seat`.
   */
  private evaluate(seat: Seat, useThreats: boolean): number {
    const { board, nextRow, cols, rows, connect, windows } = this;
    const opp = 1 - seat;
    let score = 0;

    // Centre-column disc control
    const mid = (cols - 1) / 2;
    for (let r = 0; r < rows; r++) {
      const off = r * cols;
      for (let c = 0; c < cols; c++) {
        const v = board[off + c]!;
        if (v === -1) continue;
        const w = Math.round((mid + 1 - Math.abs(c - mid)) * 3);
        if (v === seat) score += w;
        else score -= w;
      }
    }

    if (useThreats) {
      this.myThreatLow.fill(-1);
      this.oppThreatLow.fill(-1);
      this.myThreatMask.fill(0);
      this.oppThreatMask.fill(0);
    }

    let myPlayable = 0;
    let oppPlayable = 0;

    for (let i = 0; i < windows.length; i++) {
      const w = windows[i]!;
      let myC = 0;
      let oppC = 0;
      let emptyIdx = -1;
      for (let k = 0; k < connect; k++) {
        const v = board[w.cells[k]!]!;
        if (v === seat) myC++;
        else if (v === opp) oppC++;
        else emptyIdx = k;
      }
      if (myC > 0 && oppC > 0) continue; // blocked window

      if (myC === connect - 1) {
        const ec = w.cols[emptyIdx]!;
        const er = w.rows[emptyIdx]!;
        if (er === nextRow[ec]!) {
          myPlayable++;
          score += 180;
        } else if (useThreats) {
          const rowFromBottom = rows - er; // 1 = bottom (odd), 2 = even, ...
          const favored = (rowFromBottom & 1) === (seat === 0 ? 1 : 0);
          score += favored ? 60 : 22;
          if (er > this.myThreatLow[ec]!) this.myThreatLow[ec] = er;
          this.myThreatMask[ec] |= 1 << er;
        } else {
          score += 36;
        }
      } else if (oppC === connect - 1) {
        const ec = w.cols[emptyIdx]!;
        const er = w.rows[emptyIdx]!;
        if (er === nextRow[ec]!) {
          oppPlayable++;
          score -= 180;
        } else if (useThreats) {
          const rowFromBottom = rows - er;
          const favored = (rowFromBottom & 1) === (opp === 0 ? 1 : 0);
          score -= favored ? 60 : 22;
          if (er > this.oppThreatLow[ec]!) this.oppThreatLow[ec] = er;
          this.oppThreatMask[ec] |= 1 << er;
        } else {
          score -= 36;
        }
      } else if (myC === connect - 2 && connect >= 4) {
        score += 12;
      } else if (oppC === connect - 2 && connect >= 4) {
        score -= 12;
      } else if (connect === 5 && myC === 2) {
        score += 4;
      } else if (connect === 5 && oppC === 2) {
        score -= 4;
      }
    }

    if (myPlayable >= 2) score += 260;
    if (oppPlayable >= 2) score -= 260;

    if (useThreats) {
      // Stacked threats & lowest-threat parity control per column
      for (let c = 0; c < cols; c++) {
        const mm = this.myThreatMask[c]!;
        const om = this.oppThreatMask[c]!;
        // Adjacent vertical pair of threats (7-trap / double threat)
        if ((mm & (mm << 1)) !== 0) score += 130;
        if ((om & (om << 1)) !== 0) score -= 130;

        const ml = this.myThreatLow[c]!;
        const ol = this.oppThreatLow[c]!;
        if (ml > ol && ml >= 0) {
          const par = (rows - ml) & 1;
          if (par === (seat === 0 ? 1 : 0)) score += 45;
        }
        if (ol > ml && ol >= 0) {
          const par = (rows - ol) & 1;
          if (par === (opp === 0 ? 1 : 0)) score -= 45;
        }
      }
    }

    return score;
  }

  private negamax(depth: number, alpha: number, beta: number, seat: Seat, ply: number, useThreats: boolean): number {
    if ((++this.nodes & 1023) === 0 && nowMs() >= this.deadline) {
      this.aborted = true;
      return 0;
    }

    if (this.movesPlayed >= this.maxMoves) return 0;

    // Immediate winning move check (1-ply lookahead)
    for (let i = 0; i < this.cols; i++) {
      const col = this.order[i]!;
      const r = this.nextRow[col]!;
      if (r >= 0 && this.checkWinAt(col, r, seat)) {
        return WIN_SCORE - ply;
      }
    }

    if (depth <= 0) {
      return this.evaluate(seat, useThreats);
    }

    const alphaOrig = alpha;
    let ttMove = -1;
    if (this.ttTag) {
      const slot = this.h1 & TT_MASK;
      if (this.ttDepth![slot]! >= 0 && this.ttTag[slot] === this.h2) {
        ttMove = this.ttBest![slot]!;
        if (this.ttDepth![slot]! >= depth) {
          const val = this.ttVal![slot]!;
          const flag = this.ttFlag![slot]!;
          if (flag === TT_EXACT) return val;
          if (flag === TT_LOWER && val > alpha) alpha = val;
          else if (flag === TT_UPPER && val < beta) beta = val;
          if (alpha >= beta) return val;
        }
      }
    }

    let best = -INF;
    let bestCol = -1;

    // Try TT move first if legal
    if (ttMove >= 0 && this.nextRow[ttMove]! >= 0) {
      this.push(ttMove, seat);
      const val = -this.negamax(depth - 1, -beta, -alpha, 1 - seat, ply + 1, useThreats);
      this.pop(ttMove, seat);
      if (this.aborted) return 0;
      best = val;
      bestCol = ttMove;
      if (val > alpha) alpha = val;
      if (alpha >= beta) {
        this.storeTT(depth, best, alphaOrig, beta, bestCol);
        return best;
      }
    }

    for (let i = 0; i < this.cols; i++) {
      const col = this.order[i]!;
      if (col === ttMove || this.nextRow[col]! < 0) continue;
      this.push(col, seat);
      const val = -this.negamax(depth - 1, -beta, -alpha, 1 - seat, ply + 1, useThreats);
      this.pop(col, seat);
      if (this.aborted) return 0;
      if (val > best) {
        best = val;
        bestCol = col;
      }
      if (val > alpha) alpha = val;
      if (alpha >= beta) break;
    }

    this.storeTT(depth, best, alphaOrig, beta, bestCol);
    return best;
  }

  private storeTT(depth: number, best: number, alphaOrig: number, beta: number, bestCol: number): void {
    if (!this.ttTag) return;
    const slot = this.h1 & TT_MASK;
    if (this.ttDepth![slot]! <= depth) {
      this.ttTag[slot] = this.h2;
      this.ttVal![slot] = best;
      this.ttDepth![slot] = depth;
      this.ttFlag![slot] = best <= alphaOrig ? TT_UPPER : best >= beta ? TT_LOWER : TT_EXACT;
      this.ttBest![slot] = bestCol;
    }
  }

  findBest(seat: Seat, maxDepth: number, iterative: boolean, useThreats: boolean, rng: Rng): number {
    // 1. Immediate win
    for (let i = 0; i < this.cols; i++) {
      const col = this.order[i]!;
      const r = this.nextRow[col]!;
      if (r >= 0 && this.checkWinAt(col, r, seat)) return col;
    }

    // 2. Must block opponent immediate win if any
    const opp = 1 - seat;
    for (let i = 0; i < this.cols; i++) {
      const col = this.order[i]!;
      const r = this.nextRow[col]!;
      if (r >= 0 && this.checkWinAt(col, r, opp)) return col;
    }

    const startDepth = iterative ? 1 : maxDepth;
    let bestCol = this.order.find((c) => this.nextRow[c]! >= 0)!;

    for (let depth = startDepth; depth <= maxDepth; depth++) {
      let iterBestCol = bestCol;
      let iterBestVal = -INF;
      let alpha = -INF;
      const beta = INF;

      // Search previous best first, then centre-ordered columns
      const tryOrder: number[] = [];
      if (this.nextRow[bestCol]! >= 0) tryOrder.push(bestCol);
      for (const c of this.order) {
        if (c !== bestCol && this.nextRow[c]! >= 0) tryOrder.push(c);
      }

      for (const col of tryOrder) {
        this.push(col, seat);
        const val = -this.negamax(depth - 1, -beta, -alpha, opp, 1, useThreats);
        this.pop(col, seat);
        if (this.aborted) break;
        if (val > iterBestVal || (val === iterBestVal && rng.next() < 0.15)) {
          iterBestVal = val;
          iterBestCol = col;
        }
        if (val > alpha) alpha = val;
      }

      if (this.aborted) break;
      bestCol = iterBestCol;
      if (iterBestVal >= WIN_SCORE - 50) break; // forced win found
      if (nowMs() >= this.deadline) break;
    }

    return bestCol;
  }
}

function findImmediateWins(s: ConnectFourState, seat: Seat): number[] {
  const wins: number[] = [];
  for (let c = 0; c < s.cols; c++) {
    const r = lowestEmptyRow(s.board, s.cols, s.rows, c);
    if (r < 0) continue;
    const tmp = s.board.slice();
    tmp[r * s.cols + c] = seat;
    if (findWinLine(tmp, s.cols, s.rows, s.connect, c, r, seat) !== null) {
      wins.push(c);
    }
  }
  return wins;
}

export function botMove(s: ConnectFourState, seat: Seat, level: BotLevel, rng: Rng): ConnectFourAction | null {
  if (s.over || s.turn !== seat) return null;
  const cols = legalCols(s.board, s.cols);
  if (cols.length === 0) return null;

  if (level === 'easy') {
    const oppWins = findImmediateWins(s, 1 - seat);
    if (oppWins.length > 0 && rng.next() < 0.25) {
      return { t: 'drop', col: oppWins[rng.int(oppWins.length)]! };
    }
    return { t: 'drop', col: cols[rng.int(cols.length)]! };
  }

  if (level === 'normal') {
    const searcher = new Searcher(s, nowMs() + 250, false);
    const col = searcher.findBest(seat, NORMAL_DEPTH, false, false, rng);
    return { t: 'drop', col };
  }

  // Hard: iterative deepening negamax alpha-beta (~480 ms) with threat evaluation
  const searcher = new Searcher(s, nowMs() + HARD_TIME_MS, true);
  const remaining = s.cols * s.rows - s.moves;
  const col = searcher.findBest(seat, Math.min(HARD_MAX_DEPTH, remaining), true, true, rng);
  return { t: 'drop', col };
}
