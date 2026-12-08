/**
 * Pachisi bots:
 * - easy: random legal move
 * - normal: single-move heuristic (capture > home/entry > castle safety > avoid nearby threats > progress)
 * - hard: cowrie probability danger lookahead, multi-throw split search, and 2v2 partner support
 */
import type { BotLevel, Rng, Seat } from '../types';
import { CASTLE_TRACK_SET, isCastleProgress, isOnOuterTrack, progressToTrack } from './board';
import {
  arePartners,
  computeMove,
  COWRIE_SCORES,
  legalMovesFor,
  partnerOf,
  type PachisiAction,
  type PachisiSettings,
  type PachisiState,
} from './engine';

/** Exact single-throw probability P(score = v) for 6 fair cowrie shells. */
const SINGLE_PROB = new Map<number, number>([
  [25, 1 / 64],
  [10, 6 / 64],
  [2, 15 / 64],
  [3, 20 / 64],
  [4, 15 / 64],
  [5, 6 / 64],
  [6, 1 / 64],
]);

const BONUS_ROLLS = [6, 10, 25] as const;

/**
 * Probability that a single turn's throw sequence moves an opponent piece by exact distance `d` (1..67),
 * combining 1-throw and 2-throw bonus chains from the 6-cowrie distribution.
 */
const TURN_HIT_PROB: Float64Array = (() => {
  const arr = new Float64Array(68);
  for (const [v, p] of SINGLE_PROB) {
    if (v < arr.length) arr[v] = arr[v]! + p;
  }
  for (const b of BONUS_ROLLS) {
    const pb = SINGLE_PROB.get(b) ?? 0;
    for (const v of COWRIE_SCORES) {
      const sum = b + v;
      if (sum < arr.length) {
        arr[sum] = arr[sum]! + pb * (SINGLE_PROB.get(v) ?? 0);
      }
    }
  }
  return arr;
})();

/** Probability that at least one opponent piece can capture a piece on `trackSq` on their next turn. */
export function dangerProbAt(
  pieces: readonly (readonly number[])[],
  arms: readonly number[],
  settings: PachisiSettings,
  seat: Seat,
  trackSq: number,
): number {
  if (CASTLE_TRACK_SET.has(trackSq)) return 0;

  const n = pieces.length;
  const graceList = settings.graceThrows === '6,10,25' ? [6, 10, 25] : [10, 25];
  let safeProb = 1;

  for (let o = 0; o < n; o++) {
    if (o === seat || arePartners(settings, n, seat, o)) continue;
    const oArm = arms[o]!;
    const oStartTrack = (oArm * 17) % 68;

    for (const ep of pieces[o]!) {
      if (ep >= 76) continue;
      let pHit = 0;

      if (ep === 0) {
        // Piece in Charkoni needs a grace throw to enter onto outer track (or grace + follow-up)
        for (const g of graceList) {
          const pg = SINGLE_PROB.get(g) ?? 0;
          if (g >= 8) {
            const gTrack = (oStartTrack + (g - 8)) % 68;
            if (gTrack === trackSq) {
              pHit += pg;
            } else {
              const rem = (trackSq - gTrack + 68) % 68;
              if (rem > 0 && g + rem <= 75) {
                pHit += pg * (SINGLE_PROB.get(rem) ?? 0);
              }
            }
          } else {
            // Grace 6 lands in private middle column (pos 6); needs 2+ steps to reach outer track
            const remFrom8 = (trackSq - oStartTrack + 68) % 68;
            const totalNeed = 2 + remFrom8;
            if (totalNeed <= 25) {
              pHit += pg * (SINGLE_PROB.get(totalNeed) ?? 0);
            }
          }
        }
      } else if (ep <= 7) {
        const remFrom8 = (trackSq - oStartTrack + 68) % 68;
        const dist = 8 - ep + remFrom8;
        if (dist >= 1 && dist <= 67 && ep + dist <= 75) {
          pHit = TURN_HIT_PROB[dist] ?? 0;
        }
      } else {
        const eTrack = progressToTrack(oArm, ep);
        const dist = (trackSq - eTrack + 68) % 68;
        if (dist >= 1 && dist <= 67 && ep + dist <= 75) {
          pHit = TURN_HIT_PROB[dist] ?? 0;
        }
      }

      if (pHit > 0) {
        safeProb *= 1 - Math.min(0.95, pHit);
      }
    }
  }

  return 1 - safeProb;
}

function normalPick(
  s: PachisiState,
  seat: Seat,
  legal: readonly { piece: number; use: number; roll: number }[],
  rng: Rng,
): { piece: number; use: number } {
  const arm = s.arms[seat]!;
  let best = legal[0]!;
  let bestScore = -1e9;

  for (const opt of legal) {
    const mv = computeMove(s, seat, opt.piece, opt.roll)!;
    let tier = 0;
    let sub = 0;

    if (mv.captured.length > 0) {
      tier = 4000;
      for (const c of mv.captured) sub += s.pieces[c.seat]![c.piece]!;
    } else if (mv.to === 84 || (mv.from <= 75 && mv.to >= 76)) {
      tier = 3000;
      sub = mv.to * 2;
    } else if (mv.from === 0) {
      tier = 2200;
      sub = mv.to;
      if (isCastleProgress(arm, mv.to)) sub += 150;
    } else {
      tier = 1000;
      const safe = isCastleProgress(arm, mv.to) || mv.to < 8 || mv.to > 75;
      const danger = isOnOuterTrack(mv.to)
        ? dangerProbAt(s.pieces, s.arms, s.settings, seat, progressToTrack(arm, mv.to))
        : 0;
      const wasDanger = isOnOuterTrack(mv.from)
        ? dangerProbAt(s.pieces, s.arms, s.settings, seat, progressToTrack(arm, mv.from))
        : 0;
      sub = (safe ? 120 : 0) + (wasDanger - danger) * 320 + opt.roll * 2 + mv.from * 0.4;
    }

    const score = tier + sub + rng.next() * 0.01;
    if (score > bestScore) {
      bestScore = score;
      best = opt;
    }
  }
  return { piece: best.piece, use: best.use };
}

function scoreSeatBoard(
  pieces: readonly (readonly number[])[],
  arms: readonly number[],
  settings: PachisiSettings,
  seat: Seat,
): number {
  const arm = arms[seat]!;
  const myPieces = pieces[seat]!;
  const n = pieces.length;
  let total = 0;

  for (const p of myPieces) {
    if (p === 0) continue;
    if (p === 84) {
      total += 430;
      continue;
    }
    if (p >= 77) {
      total += 315 + (p - 76) * 14;
      continue;
    }
    if (p <= 7) {
      total += 38 + p * 4;
      continue;
    }

    // Outer track (8..76)
    total += 48 + p * 3.1;
    const trackSq = progressToTrack(arm, p);
    if (CASTLE_TRACK_SET.has(trackSq)) {
      total += 26 + p * 0.45;
    } else {
      const danger = dangerProbAt(pieces, arms, settings, seat, trackSq);
      total -= danger * (35 + p * 2.15);
    }

    // Offensive pressure: bonus if an enemy is within striking cowrie distance ahead on a non-castle square
    for (let o = 0; o < n; o++) {
      if (o === seat || arePartners(settings, n, seat, o)) continue;
      const oArm = arms[o]!;
      for (const ep of pieces[o]!) {
        if (ep < 8 || ep > 75) continue;
        const eTrack = progressToTrack(oArm, ep);
        if (CASTLE_TRACK_SET.has(eTrack)) continue;
        const d = (eTrack - trackSq + 68) % 68;
        if (d >= 2 && d <= 25 && p + d <= 75) {
          const hitP = SINGLE_PROB.get(d) ?? 0;
          if (hitP > 0) total += hitP * (30 + ep * 0.65);
        }
      }
    }
  }

  return total;
}

function evaluateBoard(
  pieces: readonly (readonly number[])[],
  arms: readonly number[],
  settings: PachisiSettings,
  seat: Seat,
): number {
  const n = pieces.length;
  const partner = partnerOf(settings, n, seat);

  let score = scoreSeatBoard(pieces, arms, settings, seat);
  if (partner !== null) {
    score += 0.9 * scoreSeatBoard(pieces, arms, settings, partner);
  }

  // Penalize opponents' progress so captures & setbacks are properly valued
  for (let o = 0; o < n; o++) {
    if (o === seat || o === partner) continue;
    for (const ep of pieces[o]!) {
      if (ep === 84) score -= 140;
      else if (ep > 0) score -= ep * 1.1;
    }
  }

  return score;
}

function hardPick(s: PachisiState, seat: Seat, rng: Rng): { piece: number; use: number } {
  const n = s.names.length;
  const partner = partnerOf(s.settings, n, seat);
  let nodes = 0;
  const MAX_NODES = 220;

  const search = (
    pieces: number[][],
    banked: number[],
    depth: number,
  ): { score: number; move: { piece: number; use: number } | null } => {
    if (banked.length === 0 || depth === 0 || nodes >= MAX_NODES) {
      return { score: evaluateBoard(pieces, s.arms, s.settings, seat), move: null };
    }

    const simState = { pieces, arms: s.arms, settings: s.settings, banked };
    const moves = legalMovesFor(simState, seat);
    if (moves.length === 0) {
      return { score: evaluateBoard(pieces, s.arms, s.settings, seat), move: null };
    }

    // Deduplicate identical (piece-position, roll) pairs to prune redundant symmetric branches
    const seen = new Set<string>();
    let bestScore = -1e9;
    let bestMove: { piece: number; use: number } = { piece: moves[0]!.piece, use: moves[0]!.use };

    for (const m of moves) {
      const pos = pieces[seat]![m.piece]!;
      const sig = `${pos}:${m.roll}`;
      if (seen.has(sig)) continue;
      seen.add(sig);

      nodes++;
      const mv = computeMove(simState, seat, m.piece, m.roll)!;
      const nextPieces = pieces.map((arr) => arr.slice());
      nextPieces[seat]![m.piece] = mv.to;
      for (const cap of mv.captured) {
        nextPieces[cap.seat]![cap.piece] = 0;
      }

      const seatDone = nextPieces[seat]!.every((p) => p === 84);
      const partnerDone = partner === null ? true : nextPieces[partner]!.every((p) => p === 84);
      if (seatDone && partnerDone) {
        return { score: 100000 + banked.length * 10, move: { piece: m.piece, use: m.use } };
      }

      let val: number;
      if (mv.captured.length > 0 && s.settings.extraOnCapture) {
        // Extra throw granted on capture — high immediate bonus + evaluate board
        val = evaluateBoard(nextPieces, s.arms, s.settings, seat) + 52;
      } else if (seatDone) {
        val = evaluateBoard(nextPieces, s.arms, s.settings, seat);
      } else {
        const nextBanked = banked.filter((_, idx) => idx !== m.use);
        val = search(nextPieces, nextBanked, depth - 1).score;
      }

      // Bonus for entering Charkoni -> board or crossing into home stretch
      if (mv.from === 0) val += 14;
      if (mv.from <= 75 && mv.to >= 76) val += 18;
      if (mv.to === 84) val += 22;

      if (depth === Math.min(s.banked.length, 3)) {
        val += rng.next() * 0.001;
      }
      if (val > bestScore) {
        bestScore = val;
        bestMove = { piece: m.piece, use: m.use };
      }
    }

    return { score: bestScore, move: bestMove };
  };

  const res = search(
    s.pieces.map((arr) => arr.slice()),
    s.banked.slice(),
    Math.min(s.banked.length, 3),
  );
  if (res.move) return res.move;

  const fallback = legalMovesFor(s, seat)[0]!;
  return { piece: fallback.piece, use: fallback.use };
}

export function botMove(s: PachisiState, seat: Seat, level: BotLevel, rng: Rng): PachisiAction | null {
  if (s.over || s.turn !== seat || s.pieces[seat]!.every((p) => p === 84)) return null;

  // If we already have a winning banked move, take it right away before rolling again
  if (s.banked.length > 0 && level !== 'easy') {
    const partner = partnerOf(s.settings, s.names.length, seat);
    const partnerDone = partner === null ? true : s.pieces[partner]!.every((p) => p === 84);
    if (partnerDone && s.pieces[seat]!.filter((p) => p < 84).length === 1) {
      const moves = legalMovesFor(s, seat);
      for (const m of moves) {
        const mv = computeMove(s, seat, m.piece, m.roll);
        if (mv?.to === 84) return { t: 'move', piece: m.piece, use: m.use };
      }
    }
  }

  if (s.throwsLeft > 0) return { t: 'throw' };

  const legal = legalMovesFor(s, seat);
  if (legal.length === 0) return { t: 'pass' };

  if (level === 'easy') {
    const pick = legal[rng.int(legal.length)]!;
    return { t: 'move', piece: pick.piece, use: pick.use };
  }
  if (level === 'normal') {
    const pick = normalPick(s, seat, legal, rng);
    return { t: 'move', piece: pick.piece, use: pick.use };
  }
  const pick = hardPick(s, seat, rng);
  return { t: 'move', piece: pick.piece, use: pick.use };
}
