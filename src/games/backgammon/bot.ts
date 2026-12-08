/**
 * Backgammon AI bots:
 * - Easy: chooses a random legal complete play; conservative/naive cube behavior.
 * - Normal: 0-ply heuristic evaluation (pip count, blots with shot probability, points made, primes, home strength).
 * - Hard: 1-ply expectimax over all 21 opponent dice rolls (time-capped ~550 ms), plus equity/match-aware cube decisions.
 */
import type { BotLevel, Rng, Seat } from '../types';
import {
  canDouble,
  generateCompletePlays,
  isPlayComplete,
  pipCount,
} from './engine';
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
 * Compute exact probability (0..1) that `opp` can hit a blot at canonical point `p` (1..24) on their next roll.
 * Accounts for bar re-entry constraints and blocked intermediate points.
 */
function blotHitProbability(board: readonly number[], bar: readonly [number, number], opp: Seat, p: number): number {
  const oppSign = opp === 0 ? 1 : -1;
  const oppBar = bar[opp]!;

  // If opp has >= 2 checkers on the bar, they can only enter from the bar.
  if (oppBar >= 2) {
    // Can only hit `p` if `p` is in opp's entry zone (opp=0 enters 24..19, opp=1 enters 1..6)
    const dist = opp === 0 ? 25 - p : p;
    if (dist < 1 || dist > 6) return 0;
    // Probability of rolling at least one `dist`: 11 / 36
    return 11 / 36;
  }

  // Pre-collect checker distances from `p` for `opp`:
  // For opp=0 (moves down 24 -> 1), opp checkers at `q > p` can hit at distance `d = q - p`.
  // For opp=1 (moves up 1 -> 24), opp checkers at `q < p` can hit at distance `d = p - q`.
  // If oppBar === 1, opp must enter with one die (say d1) and could hit `p` either directly from bar (d1)
  // OR by entering on q_enter and then using d2 (or hitting with the entered checker at distance d1+d2).
  let ways = 0;
  for (const r of DICE_ROLLS) {
    const { d1, d2 } = r;
    const isDouble = d1 === d2;
    let hits = false;

    if (oppBar === 1) {
      const enter1 = opp === 0 ? 25 - d1 : d1;
      const enter2 = opp === 0 ? 25 - d2 : d2;
      if (enter1 === p || enter2 === p) {
        hits = true;
      } else {
        // Enter with d1 (if open) then hit with d2 (either from enter1 or from board)
        const open1 = board[enter1 - 1]! * oppSign >= -1;
        const open2 = board[enter2 - 1]! * oppSign >= -1;
        if (open1) {
          const fromEnter1 = opp === 0 ? enter1 - d2 : enter1 + d2;
          const srcBoard2 = opp === 0 ? p + d2 : p - d2;
          if (fromEnter1 === p || (srcBoard2 >= 1 && srcBoard2 <= 24 && board[srcBoard2 - 1]! * oppSign > 0)) {
            hits = true;
          }
        }
        if (!hits && !isDouble && open2) {
          const fromEnter2 = opp === 0 ? enter2 - d1 : enter2 + d1;
          const srcBoard1 = opp === 0 ? p + d1 : p - d1;
          if (fromEnter2 === p || (srcBoard1 >= 1 && srcBoard1 <= 24 && board[srcBoard1 - 1]! * oppSign > 0)) {
            hits = true;
          }
        }
      }
    } else {
      // oppBar === 0
      const canSingle = (d: number): boolean => {
        const src = opp === 0 ? p + d : p - d;
        return src >= 1 && src <= 24 && board[src - 1]! * oppSign > 0;
      };
      if (canSingle(d1) || canSingle(d2)) {
        hits = true;
      } else if (!isDouble) {
        // Combo hit d1 + d2 from src
        const src = opp === 0 ? p + d1 + d2 : p - d1 - d2;
        if (src >= 1 && src <= 24 && board[src - 1]! * oppSign > 0) {
          const mid1 = opp === 0 ? src - d1 : src + d1;
          const mid2 = opp === 0 ? src - d2 : src + d2;
          if (board[mid1 - 1]! * oppSign >= -1 || board[mid2 - 1]! * oppSign >= -1) {
            hits = true;
          }
        }
      } else {
        // Doubles: 2d, 3d, 4d from a single checker if intermediate points are open
        for (let mult = 2; mult <= 4 && !hits; mult++) {
          const src = opp === 0 ? p + d1 * mult : p - d1 * mult;
          if (src >= 1 && src <= 24 && board[src - 1]! * oppSign > 0) {
            let clear = true;
            for (let step = 1; step < mult; step++) {
              const mid = opp === 0 ? src - d1 * step : src + d1 * step;
              if (board[mid - 1]! * oppSign < -1) {
                clear = false;
                break;
              }
            }
            if (clear) hits = true;
          }
        }
      }
    }

    if (hits) ways += isDouble ? 1 : 2;
  }

  return ways / 36;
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

function chooseHardPlay(plays: CompletePlay[], seat: Seat): CompletePlay {
  if (plays.length === 1) return plays[0]!;

  // Immediate win check
  for (const p of plays) {
    if (p.off[seat] === 15) return p;
  }

  // Pre-sort by 0-ply evaluation so the strongest candidates are checked first before the time cap.
  const scored = plays.map((p) => ({
    play: p,
    eval0: evaluateBoard(p.board, p.bar, p.off, seat),
  }));
  scored.sort((a, b) => b.eval0 - a.eval0);

  const maxCandidates = Math.min(scored.length, 20);
  const opp = 1 - seat;
  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const TIME_CAP_MS = 550;

  let bestPlay = scored[0]!.play;
  let bestExp = -Infinity;

  for (let i = 0; i < maxCandidates; i++) {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (i > 0 && nowMs - startMs > TIME_CAP_MS) break;

    const cand = scored[i]!.play;
    let expVal = 0;

    for (const r of DICE_ROLLS) {
      const oppDice = r.d1 === r.d2 ? [r.d1, r.d1, r.d1, r.d1] : [r.d1, r.d2];
      const oppPlays = generateCompletePlays(cand.board, cand.bar, cand.off, opp, oppDice);
      if (oppPlays.length === 0) {
        expVal += r.weight * evaluateBoard(cand.board, cand.bar, cand.off, seat);
      } else {
        // Opponent chooses the reply that minimizes `seat`'s score
        let minSeatScore = Infinity;
        for (const op of oppPlays) {
          const sc = evaluateBoard(op.board, op.bar, op.off, seat);
          if (sc < minSeatScore) minSeatScore = sc;
        }
        expVal += r.weight * minSeatScore;
      }
    }

    if (expVal > bestExp) {
      bestExp = expVal;
      bestPlay = cand;
    }
  }

  return bestPlay;
}

function shouldDouble(s: BGState, seat: Seat, level: BotLevel): boolean {
  if (!canDouble(s, seat)) return false;
  if (level === 'easy') return false;

  const opp = 1 - seat;
  // Post-Crawford match awareness: trailing player who is not 1-away should double immediately at 1-away opponent
  if (s.targetScore > 1 && s.crawfordUsed && !s.isCrawford && s.scores[opp]! === s.targetScore - 1 && s.scores[seat]! < s.targetScore - 1) {
    return true;
  }

  const ev = evaluateBoard(s.board, s.bar, s.off, seat);
  const contact = hasContact(s.board, s.bar);

  if (level === 'normal') {
    return ev >= 16 && ev <= 42;
  }

  // Hard cube logic
  if (!contact) {
    const myPips = pipCount(s.board, s.bar, seat);
    const oppPips = pipCount(s.board, s.bar, opp);
    // Classic Keith/race doubling window: ~8% to ~20% pip lead (or small lead when opponent has more checkers left)
    const leadRatio = (oppPips - myPips) / Math.max(1, oppPips);
    return leadRatio >= 0.085 && (leadRatio <= 0.24 || s.scores[seat]! + s.cubeValue >= s.targetScore);
  }

  // Contact game: double when clearly ahead, avoid doubling when too good for a gammon unless 1 cube away wins match
  const tooGood = ev > 36 && s.scores[seat]! + s.cubeValue * 2 < s.targetScore;
  return ev >= 13 && !tooGood;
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

  const ev = evaluateBoard(s.board, s.bar, s.off, seat);
  const contact = hasContact(s.board, s.bar);

  if (level === 'normal') {
    return ev >= -18;
  }

  if (!contact) {
    const myPips = pipCount(s.board, s.bar, seat);
    const oppPips = pipCount(s.board, s.bar, opp);
    const deficitRatio = (myPips - oppPips) / Math.max(1, myPips);
    return deficitRatio <= 0.14;
  }

  return ev >= -16;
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
      chosen = chooseHardPlay(plays, seat);
    }
    const step = chosen.moves[0]!;
    return { t: 'move', from: step.from, to: step.to };
  }

  return null;
}
