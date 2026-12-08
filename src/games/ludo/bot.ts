/**
 * Ludo bots:
 * - easy: random legal move
 * - normal: capture > enter home > leave yard > advance furthest-behind token while avoiding danger
 * - hard: full positional + tactical heuristic (captures, danger 1-6 behind, safe squares, progress, blocks)
 */
import type { BotLevel, Rng, Seat } from '../types';
import { progressToTrack, START_TRACK_INDICES } from './board';
import {
  advanceOneStep,
  computeMove,
  hasOpponentBlock,
  isTrackSquareSafe,
  legalTokens,
  type ComputedMove,
  type LudoAction,
  type LudoSettings,
  type LudoState,
} from './engine';

function effectiveProgress(pos: number, canEnterHome: boolean): number {
  if (pos === 0) return 0;
  if (pos === 58) return 58;
  if (pos >= 53) return pos;
  if (!canEnterHome) return 10;
  return pos === 52 ? 0 : pos;
}

/** Count how many enemy tokens are 1..6 steps behind `targetTrackSq` and can hit it on their next roll. */
export function countThreatsAt(
  tokens: readonly (readonly number[])[],
  colors: readonly number[],
  captures: readonly number[],
  settings: LudoSettings,
  seat: Seat,
  targetTrackSq: number,
): number {
  if (isTrackSquareSafe(settings, targetTrackSq)) return 0;
  const myColor = colors[seat]!;
  if (settings.blocks) {
    let ownCount = 0;
    for (const p of tokens[seat]!) {
      if (p >= 1 && p <= 52 && progressToTrack(myColor, p) === targetTrackSq) ownCount++;
    }
    if (ownCount >= 2) return 0;
  }

  let threats = 0;
  for (let o = 0; o < tokens.length; o++) {
    if (o === seat) continue;
    const oColor = colors[o]!;
    const oCanHome = !settings.mustCaptureToEnterHome || captures[o]! > 0;
    const oStart = START_TRACK_INDICES[oColor]!;
    for (const ePos of tokens[o]!) {
      if (ePos === 58 || ePos >= 53) continue;
      if (ePos === 0) {
        if (targetTrackSq === oStart) {
          threats += settings.openOn === '1or6' ? 0.34 : 0.17;
        }
        continue;
      }
      const eTrack = progressToTrack(oColor, ePos);
      const d = (targetTrackSq - eTrack + 52) % 52;
      if (d < 1 || d > 6) continue;
      if (oCanHome && ePos <= 51 && ePos + d > 51) continue;

      if (settings.blocks) {
        let blocked = false;
        let cur = ePos;
        for (let step = 1; step < d; step++) {
          cur = advanceOneStep(cur, oCanHome);
          if (cur <= 52 && hasOpponentBlock(tokens, colors, o, progressToTrack(oColor, cur))) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;
      }
      threats += 1;
    }
  }
  return threats;
}

function normalPick(s: LudoState, seat: Seat, legal: readonly number[], rng: Rng): number {
  const myColor = s.colors[seat]!;
  const roll = s.currentRoll!;

  let bestTok = legal[0]!;
  let bestScore = -1e9;

  for (const tok of legal) {
    const mv = computeMove(s, seat, tok, roll)!;
    let tier = 0;
    let sub = 0;

    if (mv.captured.length > 0) {
      tier = 4000;
      for (const c of mv.captured) sub += s.tokens[c.seat]![c.token]!;
    } else if (mv.to === 58 || (mv.from <= 52 && mv.to >= 53)) {
      tier = 3000;
      sub = mv.to;
    } else if (mv.from === 0) {
      tier = 2000;
    } else {
      tier = 1000;
      const landedTrack = mv.to <= 52 ? progressToTrack(myColor, mv.to) : -1;
      const danger = landedTrack >= 0 ? countThreatsAt(s.tokens, s.colors, s.captures, s.settings, seat, landedTrack) : 0;
      const safeLanding = landedTrack >= 0 && isTrackSquareSafe(s.settings, landedTrack);
      // Prefer safe squares, avoid landing in front of enemies, and advance the token furthest behind.
      sub = (safeLanding ? 120 : 0) - danger * 180 - mv.from;
    }

    const score = tier + sub + rng.next() * 0.01;
    if (score > bestScore) {
      bestScore = score;
      bestTok = tok;
    }
  }
  return bestTok;
}

function scoreBoardFor(
  tokens: readonly (readonly number[])[],
  colors: readonly number[],
  captures: readonly number[],
  settings: LudoSettings,
  seat: Seat,
): number {
  const myColor = colors[seat]!;
  const canEnter = !settings.mustCaptureToEnterHome || captures[seat]! > 0;
  const myToks = tokens[seat]!;

  // Track counts per square for own tokens (for block detection).
  const sqCounts = new Map<number, number>();
  for (const p of myToks) {
    if (p >= 1 && p <= 52) {
      const tq = progressToTrack(myColor, p);
      sqCounts.set(tq, (sqCounts.get(tq) ?? 0) + 1);
    }
  }

  let total = 0;
  for (const p of myToks) {
    if (p === 0) continue;
    if (p === 58) {
      total += 340;
      continue;
    }
    if (p >= 53) {
      total += 220 + (p - 52) * 14;
      continue;
    }

    const eff = effectiveProgress(p, canEnter);
    total += eff * 2.5;

    const trackSq = progressToTrack(myColor, p);
    const safe = isTrackSquareSafe(settings, trackSq);
    const countHere = sqCounts.get(trackSq) ?? 0;
    const isBlock = settings.blocks && countHere >= 2;

    if (safe) {
      total += 20 + eff * 0.45;
    } else if (isBlock) {
      total += 16 + eff * 0.25;
      // Bonus for hindering opponents 1..6 steps behind our block.
      for (let o = 0; o < tokens.length; o++) {
        if (o === seat) continue;
        const oColor = colors[o]!;
        for (const ep of tokens[o]!) {
          if (ep >= 1 && ep <= 52) {
            const d = (trackSq - progressToTrack(oColor, ep) + 52) % 52;
            if (d >= 1 && d <= 6) total += 6;
          }
        }
      }
    } else {
      const threats = countThreatsAt(tokens, colors, captures, settings, seat, trackSq);
      total -= threats * (18 + eff * 1.05);
    }

    // Offensive pressure: enemies 1..6 ahead on non-safe squares
    for (let o = 0; o < tokens.length; o++) {
      if (o === seat) continue;
      const oColor = colors[o]!;
      for (const ep of tokens[o]!) {
        if (ep < 1 || ep > 52) continue;
        const eTrack = progressToTrack(oColor, ep);
        if (isTrackSquareSafe(settings, eTrack)) continue;
        const d = (eTrack - trackSq + 52) % 52;
        if (d >= 1 && d <= 6 && (!canEnter || p > 51 || p + d <= 51)) {
          total += 5 + ep * 0.18;
        }
      }
    }
  }
  return total;
}

function hardPick(s: LudoState, seat: Seat, legal: readonly number[], rng: Rng): number {
  const roll = s.currentRoll!;
  let bestTok = legal[0]!;
  let bestScore = -1e9;

  for (const tok of legal) {
    const mv: ComputedMove = computeMove(s, seat, tok, roll)!;
    const simTokens = s.tokens.map((arr) => arr.slice());
    const simCaptures = s.captures.slice();
    simTokens[seat]![tok] = mv.to;
    let captureVal = 0;
    for (const c of mv.captured) {
      const victimProg = simTokens[c.seat]![c.token]!;
      captureVal += 105 + victimProg * 2.6;
      simTokens[c.seat]![c.token] = 0;
    }
    if (mv.captured.length > 0) {
      simCaptures[seat] = simCaptures[seat]! + mv.captured.length;
      if (s.settings.mustCaptureToEnterHome && s.captures[seat] === 0) captureVal += 150;
      if (s.settings.captureBonus) captureVal += 28;
    }

    let score = scoreBoardFor(simTokens, s.colors, simCaptures, s.settings, seat) + captureVal;

    if (mv.from === 0) score += 42;
    if (mv.to === 58 && s.settings.homeBonus && !simTokens[seat]!.every((p) => p === 58)) {
      score += 28;
    }
    if (mv.from <= 52 && mv.to >= 53) score += 24;

    // Slight tie-breaker so deterministic with tiny rng jitter
    score += rng.next() * 0.001;
    if (score > bestScore) {
      bestScore = score;
      bestTok = tok;
    }
  }
  return bestTok;
}

export function botMove(s: LudoState, seat: Seat, level: BotLevel, rng: Rng): LudoAction | null {
  if (s.over || s.turn !== seat || s.finished.includes(seat)) return null;
  if (s.phase === 'roll') return { t: 'roll' };

  const legal = legalTokens(s);
  if (legal.length === 0) return null;
  if (legal.length === 1) return { t: 'move', token: legal[0]! };

  if (level === 'easy') return { t: 'move', token: legal[rng.int(legal.length)]! };
  if (level === 'normal') return { t: 'move', token: normalPick(s, seat, legal, rng) };
  return { t: 'move', token: hardPick(s, seat, legal, rng) };
}
