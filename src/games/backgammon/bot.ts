/**
 * Backgammon AI bots:
 * - Easy: chooses a random legal complete play; conservative/naive cube behavior.
 * - Normal: 0-ply heuristic evaluation (pip count, blots with shot probability, points made, primes, home strength).
 * - Hard: a small neural net taught by self-play (`net.ts`), looking through all 21 answers of the other side;
 *   plays, doubles and takes by its chance to win the match.
 */
import type { BotLevel, Rng, Seat } from '../types';
import {
  canDouble,
  generateCompletePlays,
  isPlayComplete,
  pipCount,
} from './engine';
import { judge, type Odds } from './net';
import type { BGAction, BGState, CompletePlay } from './types';

// All 21 distinct dice rolls with their probability weights (out of 36).
const DICE_ROLLS: readonly { d1: number; d2: number; weight: number }[] = (() => {
  const out: { d1: number; d2: number; weight: number }[] = [];
  for (let d1 = 1; d1 <= 6; d1++) {
    for (let d2 = d1; d2 <= 6; d2++) {
      out.push({ d1, d2, weight: d1 === d2 ? 1 / 36 : 2 / 36 });
    }
  }
  return out;
})();

const HOME_STRENGTH_BONUS = [0, 2, 6, 13, 22, 34, 48];
const PRIME_BONUS = [0, 0, 2.5, 7, 15, 28, 46];

// Precomputed combo ways (out of 36) to move distance `d` (1..12) with two dice, assuming unobstructed intermediate.
// Note: direct 1..6 includes doubles and non-doubles; 7..12 are non-double sums + double multiples.
// We compute exact shot probability per blot dynamically against the actual board state!
function hasContact(board: readonly number[], bar: readonly [number, number]): boolean {
  if (bar[0] > 0 || bar[1] > 0) return true;
  // Seat 0 moves 24 -> 1; Seat 1 moves 1 -> 24.
  // Contact exists iff Seat 0's highest checker >= Seat 1's lowest checker.
  let max0 = 0;
  for (let p = 24; p >= 1; p--) {
    if (board[p - 1]! > 0) {
      max0 = p;
      break;
    }
  }
  let min1 = 25;
  for (let p = 1; p <= 24; p++) {
    if (board[p - 1]! < 0) {
      min1 = p;
      break;
    }
  }
  return max0 > min1;
}

/**
 * Fast shot probability (0..1) that `opp` can hit a blot at canonical point `p` (1..24) on their next roll.
 * Uses O(1) combinatorial counting over direct (1..6) and combo (7..12) distances with no inner 21-roll loop.
 */
function blotHitProbability(board: readonly number[], bar: readonly [number, number], opp: Seat, p: number): number {
  const oppSign = opp === 0 ? 1 : -1;
  const oppBar = bar[opp]!;

  if (oppBar >= 2) {
    const dist = opp === 0 ? 25 - p : p;
    return dist >= 1 && dist <= 6 ? 11 / 36 : 0;
  }

  if (oppBar === 1) {
    const entryDist = opp === 0 ? 25 - p : p;
    if (entryDist >= 1 && entryDist <= 6) {
      // Direct bar shot hits on 11/36; add approximate board-entry combo chance
      return 12 / 36;
    }
    // Needs to enter on some d1 in 1..6, then hit p with d2
    let openEntries = 0;
    let ways = 0;
    for (let d1 = 1; d1 <= 6; d1++) {
      const ep = opp === 0 ? 25 - d1 : d1;
      if (board[ep - 1]! * oppSign >= -1) {
        openEntries++;
        const d2 = opp === 0 ? ep - p : p - ep;
        if (d2 >= 1 && d2 <= 6) ways += d1 === d2 ? 1 : 2;
      }
    }
    if (openEntries > 0) {
      for (let d2 = 1; d2 <= 6; d2++) {
        const src = opp === 0 ? p + d2 : p - d2;
        if (src >= 1 && src <= 24 && board[src - 1]! * oppSign > 0) {
          ways += Math.min(2, openEntries);
        }
      }
    }
    return Math.min(36, ways) / 36;
  }

  // oppBar === 0: count distinct direct hit faces (1..6) using combinatorial formula 36 - (6 - k)^2
  let directCount = 0;
  for (let d = 1; d <= 6; d++) {
    const src = opp === 0 ? p + d : p - d;
    if (src >= 1 && src <= 24 && board[src - 1]! * oppSign > 0) directCount++;
  }
  let ways = 36 - (6 - directCount) * (6 - directCount);

  // Combo/double hits from distances 7..12 (if at least one intermediate point is open)
  for (let d = 7; d <= 12; d++) {
    const src = opp === 0 ? p + d : p - d;
    if (src < 1 || src > 24 || board[src - 1]! * oppSign <= 0) continue;
    // Check if an intermediate step is open (approx: midpoint or 6-step)
    const midA = opp === 0 ? src - 6 : src + 6;
    const midB = opp === 0 ? p + 6 : p - 6;
    if ((midA >= 1 && midA <= 24 && board[midA - 1]! * oppSign >= -1) ||
        (midB >= 1 && midB <= 24 && board[midB - 1]! * oppSign >= -1)) {
      ways += d === 7 ? 6 : d === 8 ? 5 : d === 9 ? 4 : d === 10 ? 3 : d === 11 ? 2 : 2;
    }
  }

  return Math.min(36, ways) / 36;
}

/** Positional score for `seat` alone (used in zero-sum `evaluateBoard = score(s) - score(opp)`). */
function sideScore(board: readonly number[], bar: readonly [number, number], off: readonly [number, number], seat: Seat, contact: boolean): number {
  const sign = seat === 0 ? 1 : -1;
  const opp = 1 - seat;
  const oppSign = -sign;

  const myPips = pipCount(board, bar, seat);
  let score = -myPips * (contact ? 0.38 : 1.0);
  score += off[seat]! * (contact ? 12 : 4);

  // Count opponent home board strength for scaling bar & blot penalties
  let oppHomePts = 0;
  for (let h = 1; h <= 6; h++) {
    const p = opp === 0 ? h : 25 - h;
    if (board[p - 1]! * oppSign >= 2) oppHomePts++;
  }

  // Bar penalty scales strongly with opponent's home board strength
  if (bar[seat]! > 0) {
    score -= bar[seat]! * (16 + oppHomePts * 3.8);
  }

  if (!contact) {
    // Pure race: reward having checkers smoothly distributed in lower home board points (avoid wastage on high points)
    let wasted = 0;
    for (let h = 1; h <= 6; h++) {
      const p = seat === 0 ? h : 25 - h;
      const cnt = board[p - 1]! * sign;
      if (cnt > 0 && h >= 5) wasted += cnt * (h - 4) * 0.4;
      if (cnt > 4) wasted += (cnt - 4) * 0.8;
    }
    return score - wasted;
  }

  // Contact game features: points made, home board strength, primes, anchors, overstacking, and blots
  let myHomePts = 0;
  let primeRun = 0;
  let maxPrime = 0;
  let oppFarthest = 0; // distance from opp's off (1..25)

  for (let d = 1; d <= 24; d++) {
    const p = seat === 0 ? d : 25 - d;
    if (board[p - 1]! * oppSign > 0) {
      const oppDist = 25 - d;
      if (oppDist > oppFarthest) oppFarthest = oppDist;
    }
  }
  if (bar[opp]! > 0) oppFarthest = 25;

  let trappedBehindPrime = false;
  for (let d = 1; d <= 24; d++) {
    // d = distance from `seat`'s bear-off (1..6 = seat's home board, 19..24 = opp's home board)
    const p = seat === 0 ? d : 25 - d;
    const cnt = board[p - 1]! * sign;

    if (cnt >= 2) {
      primeRun++;
      if (primeRun > maxPrime) {
        maxPrime = primeRun;
        if (oppFarthest > 25 - d) trappedBehindPrime = true;
      }

      if (d <= 6) {
        myHomePts++;
        // Golden home points (5, 4, 3, 6)
        score += d === 5 ? 6.5 : d === 4 ? 5.5 : d === 3 ? 4.2 : d === 6 ? 4.5 : 2.6;
      } else if (d === 7) {
        score += 5.2; // Bar point
      } else if (d === 8) {
        score += 4.0;
      } else if (d >= 19 && d <= 22) {
        score += 4.5; // Defensive anchor in opponent's home board
      } else if (d >= 9 && d <= 12) {
        score += 2.2;
      } else {
        score += 1.2;
      }

      if (cnt > 5) {
        score -= (cnt - 5) * 1.4; // Penalize candlesticks
      }
    } else {
      if (primeRun >= 2) score += PRIME_BONUS[Math.min(6, primeRun)]!;
      primeRun = 0;

      if (cnt === 1) {
        // Blot exposure weighted by exact shot probability, distance back to bar, and opponent's home strength
        const hitProb = blotHitProbability(board, bar, opp, p);
        if (hitProb > 0) {
          const lossScale = (0.45 + d * 0.04) * (1 + oppHomePts * 0.28);
          score -= hitProb * 28 * lossScale;
        }
      }
    }
  }
  if (primeRun >= 2) score += PRIME_BONUS[Math.min(6, primeRun)]!;
  if (maxPrime >= 4 && trappedBehindPrime) score += maxPrime * 2.5;

  score += HOME_STRENGTH_BONUS[myHomePts]!;

  return score;
}

/** Symmetric zero-sum heuristic evaluation from `seat`'s perspective. */
export function evaluateBoard(
  board: readonly number[],
  bar: readonly [number, number],
  off: readonly [number, number],
  seat: Seat,
): number {
  if (off[seat] === 15) return 5000;
  if (off[1 - seat] === 15) return -5000;
  const contact = hasContact(board, bar);
  return sideScore(board, bar, off, seat, contact) - sideScore(board, bar, off, 1 - seat, contact);
}

function chooseNormalPlay(plays: CompletePlay[], seat: Seat): CompletePlay {
  let best = plays[0]!;
  let bestVal = -Infinity;
  for (const p of plays) {
    const val = evaluateBoard(p.board, p.bar, p.off, seat);
    if (val > bestVal) {
      bestVal = val;
      best = p;
    }
  }
  return best;
}

/** Chance to win the match when `a` points away against a side that is `b` points away. */
function matchChance(a: number, b: number): number {
  if (a <= 0) return 1;
  if (b <= 0) return 0;
  return Math.max(0.02, Math.min(0.98, 0.5 + (0.85 * (b - a)) / (a + b + 6)));
}

/** What these odds are worth to the player on roll, as a chance to win the match with the cube at `cube`. */
function worth(s: BGState, roller: Seat, o: Odds, cube: number): number {
  const a = s.targetScore - s.scores[roller]!;
  const b = s.targetScore - s.scores[1 - roller]!;
  return (
    (o.win - o.gammon) * matchChance(a - cube, b) +
    o.gammon * matchChance(a - 2 * cube, b) +
    (1 - o.win - o.lostGammon) * matchChance(a, b - cube) +
    o.lostGammon * matchChance(a, b - 2 * cube)
  );
}

/** Looks at the best few plays through every roll the other side may answer with. */
function chooseHardPlay(s: BGState, plays: CompletePlay[], seat: Seat): CompletePlay {
  if (plays.length === 1) return plays[0]!;
  const opp = 1 - seat;
  const quick = plays.map((play) => ({ play, v: play.off[seat] === 15 ? 2 : 1 - worth(s, opp, judge(play.board, play.bar, play.off, opp), s.cubeValue) }));
  quick.sort((a, b) => b.v - a.v);
  const top = quick[0]!;
  const close = quick.filter((q) => q.v > top.v - 0.06).slice(0, 6);
  // Nothing to weigh up: a win, a clear best, or a game as good as decided
  if (close.length === 1 || top.v > 0.985 || top.v < 0.015) return top.play;

  let best = top.play;
  let most = -Infinity;
  for (const { play } of close) {
    let sum = 0;
    for (const r of DICE_ROLLS) {
      const dice = r.d1 === r.d2 ? [r.d1, r.d1, r.d1, r.d1] : [r.d1, r.d2];
      const replies = generateCompletePlays(play.board, play.bar, play.off, opp, dice);
      let least = replies.length ? Infinity : worth(s, seat, judge(play.board, play.bar, play.off, seat), s.cubeValue);
      for (const q of replies) {
        const v = q.off[opp] === 15 ? 0 : worth(s, seat, judge(q.board, q.bar, q.off, seat), s.cubeValue);
        if (v < least) least = v;
      }
      sum += r.weight * least;
    }
    if (sum > most) {
      most = sum;
      best = play;
    }
  }
  return best;
}

function shouldDouble(s: BGState, seat: Seat, level: BotLevel): boolean {
  if (!canDouble(s, seat)) return false;
  if (level === 'easy') return false;

  const opp = 1 - seat;
  // Post-Crawford match awareness: trailing player who is not 1-away should double immediately at 1-away opponent
  if (s.targetScore > 1 && s.crawfordUsed && !s.isCrawford && s.scores[opp]! === s.targetScore - 1 && s.scores[seat]! < s.targetScore - 1) {
    return true;
  }

  if (level === 'normal') {
    const ev = evaluateBoard(s.board, s.bar, s.off, seat);
    return ev >= 16 && ev <= 42;
  }

  // Hard: compare playing on as it is, playing on for double, and the other side giving up
  const o = judge(s.board, s.bar, s.off, seat);
  const a = s.targetScore - s.scores[seat]!;
  const b = s.targetScore - s.scores[opp]!;
  const now = worth(s, seat, o, s.cubeValue);
  const taken = worth(s, seat, o, s.cubeValue * 2);
  const dropped = matchChance(a - s.cubeValue, b);
  if (a <= s.cubeValue || now > dropped || taken < now) return false; // the cube is no use, or a gammon is worth more
  return o.win >= 0.7 || b <= s.cubeValue;
}

function shouldTake(s: BGState, seat: Seat, level: BotLevel, rng: Rng): boolean {
  if (level === 'easy') {
    const ev = evaluateBoard(s.board, s.bar, s.off, seat);
    return ev > -28 || rng.next() < 0.35;
  }

  const opp = 1 - seat;
  // If losing at this cube already loses the match, taking costs nothing extra!
  if (s.targetScore > 1 && s.scores[opp]! + s.cubeValue >= s.targetScore) {
    return true;
  }

  if (level === 'normal') return evaluateBoard(s.board, s.bar, s.off, seat) >= -18;

  // The other side is on roll. Owning the cube is worth a little extra.
  const o = judge(s.board, s.bar, s.off, opp);
  return 1 - worth(s, opp, o, s.cubeValue * 2) + 0.02 >= 1 - matchChance(s.targetScore - s.scores[opp]! - s.cubeValue, s.targetScore - s.scores[seat]!);
}

export function botMove(s: BGState, seat: Seat, level: BotLevel, rng: Rng): BGAction | null {
  if (s.over || s.turn !== seat) return null;

  if (s.phase === 'cubeOffer') {
    return shouldTake(s, seat, level, rng) ? { t: 'take' } : { t: 'drop' };
  }

  if (s.phase === 'roll') {
    if (shouldDouble(s, seat, level)) {
      return { t: 'double' };
    }
    return { t: 'roll' };
  }

  if (s.phase === 'move') {
    if (isPlayComplete(s)) {
      return { t: 'endTurn' };
    }
    const plays = generateCompletePlays(s.board, s.bar, s.off, seat, s.diceLeft);
    if (plays.length === 0) return { t: 'endTurn' };

    let chosen: CompletePlay;
    if (level === 'easy') {
      chosen = plays[rng.int(plays.length)]!;
    } else if (level === 'normal') {
      chosen = chooseNormalPlay(plays, seat);
    } else {
      chosen = chooseHardPlay(s, plays, seat);
    }
    const step = chosen.moves[0]!;
    return { t: 'move', from: step.from, to: step.to };
  }

  return null;
}
