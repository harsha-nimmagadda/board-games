/**
 * Backgammon pure deterministic engine.
 * Implements standard setup, opening roll, full max-dice-usage & larger-die validation,
 * doubles, hitting & bar re-entry, bearing off (exact or higher from farthest),
 * gammon/backgammon scoring, doubling cube, and the Crawford rule for matches.
 */
import { makeRng } from '../rng';
import type { GameEngine, PlayerInfo, Rng, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj } from '../util';
import { botMove } from './bot';
import {
  BAR,
  DEFAULT_SETTINGS,
  OFF,
  type BGAction,
  type BGGameResult,
  type BGLastMove,
  type BGLastPlay,
  type BGSettings,
  type BGState,
  type BGStep,
  type BGTurnSnapshot,
  type BGView,
  type CompletePlay,
  type MatchTarget,
} from './types';

const MATCH_TARGETS: readonly MatchTarget[] = [1, 3, 5, 7];
const RACE_MAX = 600;
const CUBE_VALUES = [1, 2, 4, 8, 16, 32, 64] as const;

export function parseSettings(x: unknown): BGSettings {
  const o = isObj(x) ? x : {};
  const match = MATCH_TARGETS.includes(o.match as MatchTarget) ? (o.match as MatchTarget) : DEFAULT_SETTINGS.match;
  return {
    match,
    cube: bool(o.cube, DEFAULT_SETTINGS.cube),
    autoEnd: bool(o.autoEnd, DEFAULT_SETTINGS.autoEnd),
  };
}

export function standardSetup(): { board: number[]; bar: [number, number]; off: [number, number] } {
  const board = new Array<number>(24).fill(0);
  // Seat 0 (+): moves 24 -> 1 -> OFF
  board[23] = 2;
  board[12] = 5;
  board[7] = 3;
  board[5] = 5;
  // Seat 1 (-): moves 1 -> 24 -> OFF
  board[0] = -2;
  board[11] = -5;
  board[16] = -3;
  board[18] = -5;
  return { board, bar: [0, 0], off: [0, 0] };
}

export function pipCount(board: readonly number[], bar: readonly [number, number], seat: Seat): number {
  let pips = bar[seat] * 25;
  if (seat === 0) {
    for (let i = 0; i < 24; i++) {
      const c = board[i]!;
      if (c > 0) pips += c * (i + 1);
    }
  } else {
    for (let i = 0; i < 24; i++) {
      const c = board[i]!;
      if (c < 0) pips += -c * (24 - i);
    }
  }
  return pips;
}

export function allInHome(board: readonly number[], bar: readonly [number, number], seat: Seat): boolean {
  if (bar[seat] > 0) return false;
  if (seat === 0) {
    for (let i = 6; i < 24; i++) if (board[i]! > 0) return false;
  } else {
    for (let i = 0; i < 18; i++) if (board[i]! < 0) return false;
  }
  return true;
}

/** Generate all legal single-die steps for `seat` using `die` from `(board, bar, off)`. */
export function singleDieMoves(
  board: readonly number[],
  bar: readonly [number, number],
  _off: readonly [number, number],
  seat: Seat,
  die: number,
): BGStep[] {
  const steps: BGStep[] = [];
  const sign = seat === 0 ? 1 : -1;

  if (bar[seat] > 0) {
    const to = seat === 0 ? 25 - die : die;
    const occ = board[to - 1]!;
    // Blocked if opponent has >= 2 checkers on target
    if (occ * sign >= -1) {
      steps.push({ from: BAR, to, die, hit: occ * sign === -1 });
    }
    return steps;
  }

  const inHome = allInHome(board, bar, seat);

  if (seat === 0) {
    // Check farthest occupied point for overshoot bear-off
    let farthest = 0;
    for (let p = 24; p >= 1; p--) {
      if (board[p - 1]! > 0) {
        farthest = p;
        break;
      }
    }
    for (let p = 24; p >= 1; p--) {
      if (board[p - 1]! <= 0) continue;
      const target = p - die;
      if (target >= 1) {
        const occ = board[target - 1]!;
        if (occ >= -1) {
          steps.push({ from: p, to: target, die, hit: occ === -1 });
        }
      } else if (inHome) {
        if (target === 0 || p === farthest) {
          steps.push({ from: p, to: OFF, die, hit: false });
        }
      }
    }
  } else {
    let farthest = 25;
    for (let p = 1; p <= 24; p++) {
      if (board[p - 1]! < 0) {
        farthest = p;
        break;
      }
    }
    for (let p = 1; p <= 24; p++) {
      if (board[p - 1]! >= 0) continue;
      const target = p + die;
      if (target <= 24) {
        const occ = board[target - 1]!;
        if (occ <= 1) {
          steps.push({ from: p, to: target, die, hit: occ === 1 });
        }
      } else if (inHome) {
        if (target === 25 || p === farthest) {
          steps.push({ from: p, to: OFF, die, hit: false });
        }
      }
    }
  }

  return steps;
}

export function applyStepMut(
  board: number[],
  bar: [number, number],
  off: [number, number],
  seat: Seat,
  step: BGStep,
): void {
  const sign = seat === 0 ? 1 : -1;
  if (step.from === BAR) {
    bar[seat]--;
  } else {
    board[step.from - 1]! -= sign;
  }

  if (step.to === OFF) {
    off[seat]++;
  } else {
    const opp = 1 - seat;
    if (board[step.to - 1]! * sign === -1) {
      board[step.to - 1] = 0;
      bar[opp]++;
    }
    board[step.to - 1]! += sign;
  }
}

export function boardKey(board: readonly number[], bar: readonly [number, number], off: readonly [number, number]): string {
  let s = `${bar[0]},${bar[1]},${off[0]},${off[1]}|`;
  for (let i = 0; i < 24; i++) {
    const v = board[i]!;
    if (v !== 0) s += `${i}:${v};`;
  }
  return s;
}

function diceKey(dice: readonly number[]): string {
  if (dice.length === 0) return '';
  if (dice.length === 1) return String(dice[0]);
  if (dice[0] === dice[1]) return `${dice[0]}x${dice.length}`;
  return dice[0]! < dice[1]! ? `${dice[0]},${dice[1]}` : `${dice[1]},${dice[0]}`;
}

function removeDie(dice: readonly number[], die: number): number[] {
  const idx = dice.indexOf(die);
  if (idx < 0) return dice.slice();
  const out = dice.slice();
  out.splice(idx, 1);
  return out;
}

/** Compute the maximum number of dice playable from `(board, bar, off, seat, diceLeft)`. */
function maxDicePlayable(
  board: readonly number[],
  bar: readonly [number, number],
  off: readonly [number, number],
  seat: Seat,
  diceLeft: readonly number[],
  memo: Map<string, number>,
): number {
  if (diceLeft.length === 0 || off[seat] === 15) return 0;
  const key = `${boardKey(board, bar, off)}#${diceKey(diceLeft)}`;
  const cached = memo.get(key);
  if (cached !== undefined) return cached;

  let best = 0;
  const triedDice = new Set<number>();
  for (const die of diceLeft) {
    if (triedDice.has(die)) continue;
    triedDice.add(die);
    const steps = singleDieMoves(board, bar, off, seat, die);
    if (steps.length === 0) continue;
    const remDice = removeDie(diceLeft, die);
    for (const step of steps) {
      const nb = board.slice();
      const nbar: [number, number] = [bar[0], bar[1]];
      const noff: [number, number] = [off[0], off[1]];
      applyStepMut(nb, nbar, noff, seat, step);
      const val = 1 + maxDicePlayable(nb, nbar, noff, seat, remDice, memo);
      if (val > best) best = val;
      if (best === diceLeft.length) {
        memo.set(key, best);
        return best;
      }
    }
  }

  memo.set(key, best);
  return best;
}

/**
 * Return all legal first steps `(from, to, die, hit)` from the current state,
 * enforcing the full max-dice-usage rule and the larger-die rule when only 1 of 2 distinct dice can be played.
 */
export function legalFirstSteps(
  board: readonly number[],
  bar: readonly [number, number],
  off: readonly [number, number],
  seat: Seat,
  diceLeft: readonly number[],
): BGStep[] {
  if (diceLeft.length === 0 || off[seat] === 15) return [];
  const memo = new Map<string, number>();

  interface Cand {
    step: BGStep;
    totalLen: number;
  }
  const cands: Cand[] = [];
  let maxLen = 0;

  // Iterate distinct dice in ascending order so bearing off with exact/smaller die is preferred when tied
  const uniqueDice = Array.from(new Set(diceLeft)).sort((a, b) => a - b);
  for (const die of uniqueDice) {
    const steps = singleDieMoves(board, bar, off, seat, die);
    const remDice = removeDie(diceLeft, die);
    for (const step of steps) {
      const nb = board.slice();
      const nbar: [number, number] = [bar[0], bar[1]];
      const noff: [number, number] = [off[0], off[1]];
      applyStepMut(nb, nbar, noff, seat, step);
      const totalLen = 1 + maxDicePlayable(nb, nbar, noff, seat, remDice, memo);
      if (totalLen > maxLen) maxLen = totalLen;
      cands.push({ step, totalLen });
    }
  }

  if (maxLen === 0) return [];
  let filtered = cands.filter((c) => c.totalLen === maxLen);

  // If two distinct dice remain and at most 1 die can be played, must play the larger die
  if (diceLeft.length === 2 && diceLeft[0] !== diceLeft[1] && maxLen === 1) {
    const maxDie = Math.max(diceLeft[0]!, diceLeft[1]!);
    const largerOnly = filtered.filter((c) => c.step.die === maxDie);
    if (largerOnly.length > 0) filtered = largerOnly;
  }

  // Deduplicate identical (from, to), keeping the first (smaller/exact die)
  const seen = new Set<string>();
  const out: BGStep[] = [];
  for (const c of filtered) {
    const k = `${c.step.from}->${c.step.to}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push(c.step);
    }
  }
  return out;
}

/** One large odd weight per point and count, so a position sums to a number of its own. */
const HASH = (() => {
  const rng = makeRng(20240601);
  return Array.from({ length: 28 }, () => rng.int(2 ** 30) * 2 ** 14 + rng.int(2 ** 14));
})();

function hashOf(board: readonly number[], bar: readonly [number, number], off: readonly [number, number]): number {
  let x = bar[0] * HASH[24]! + bar[1] * HASH[25]! + off[0] * HASH[26]! + off[1] * HASH[27]!;
  for (let i = 0; i < 24; i++) if (board[i]) x += board[i]! * HASH[i]!;
  return x;
}

/**
 * Generate all unique resulting complete plays from `(board, bar, off, seat, diceLeft)`.
 * Used by bots to evaluate full turns directly.
 */
export function generateCompletePlays(
  board: readonly number[],
  bar: readonly [number, number],
  off: readonly [number, number],
  seat: Seat,
  diceLeft: readonly number[],
): CompletePlay[] {
  if (diceLeft.length === 0 || off[seat] === 15) return [];

  const isDoubles = diceLeft.length > 1 && diceLeft.every((d) => d === diceLeft[0]);
  const leaves: CompletePlay[] = [];
  // What is left to roll differs only by its first die, so depth and that die complete the key
  const visited = new Set<number>();

  const dfs = (
    curBoard: number[],
    curBar: [number, number],
    curOff: [number, number],
    remDice: number[],
    moves: BGStep[],
  ): void => {
    if (remDice.length === 0 || curOff[seat] === 15) {
      leaves.push({ moves, board: curBoard, bar: curBar, off: curOff });
      return;
    }

    let movedAny = false;
    const triedDice = new Set<number>();
    for (const die of remDice) {
      if (triedDice.has(die)) continue;
      triedDice.add(die);
      const steps = singleDieMoves(curBoard, curBar, curOff, seat, die);
      if (steps.length === 0) continue;
      movedAny = true;
      const nextRem = removeDie(remDice, die);
      for (const step of steps) {
        const nb = curBoard.slice();
        const nbar: [number, number] = [curBar[0], curBar[1]];
        const noff: [number, number] = [curOff[0], curOff[1]];
        applyStepMut(nb, nbar, noff, seat, step);

        const key = hashOf(nb, nbar, noff) * 8 + (isDoubles ? moves.length : (nextRem[0] ?? 0));
        if (visited.has(key)) continue;
        visited.add(key);

        dfs(nb, nbar, noff, nextRem, [...moves, step]);
      }
    }

    if (!movedAny && moves.length > 0) {
      leaves.push({ moves, board: curBoard, bar: curBar, off: curOff });
    }
  };

  dfs(board.slice(), [bar[0], bar[1]], [off[0], off[1]], diceLeft.slice(), []);
  if (leaves.length === 0) return [];

  let maxLen = 0;
  for (const p of leaves) if (p.moves.length > maxLen) maxLen = p.moves.length;
  let valid = leaves.filter((p) => p.moves.length === maxLen);

  if (diceLeft.length === 2 && diceLeft[0] !== diceLeft[1] && maxLen === 1) {
    const maxDie = Math.max(diceLeft[0]!, diceLeft[1]!);
    const larger = valid.filter((p) => p.moves[0]!.die === maxDie);
    if (larger.length > 0) valid = larger;
  }

  // Deduplicate unique resulting boards only AFTER enforcing maxLen and larger-die rules
  const unique: CompletePlay[] = [];
  const seen = new Set<number>();
  for (const p of valid) {
    const k = hashOf(p.board, p.bar, p.off);
    if (!seen.has(k)) {
      seen.add(k);
      unique.push(p);
    }
  }
  return unique;
}

export function legalSources(v: Pick<BGView, 'phase' | 'board' | 'bar' | 'off' | 'turn' | 'diceLeft'>): number[] {
  if (v.phase !== 'move') return [];
  const steps = legalFirstSteps(v.board, v.bar, v.off, v.turn, v.diceLeft);
  return Array.from(new Set(steps.map((s) => s.from)));
}

export function legalDestinationsFrom(
  v: Pick<BGView, 'phase' | 'board' | 'bar' | 'off' | 'turn' | 'diceLeft'>,
  from: number,
): number[] {
  if (v.phase !== 'move') return [];
  const steps = legalFirstSteps(v.board, v.bar, v.off, v.turn, v.diceLeft);
  return steps.filter((s) => s.from === from).map((s) => s.to);
}

export function isPlayComplete(v: Pick<BGView, 'phase' | 'board' | 'bar' | 'off' | 'turn' | 'diceLeft'>): boolean {
  if (v.phase !== 'move') return false;
  return legalFirstSteps(v.board, v.bar, v.off, v.turn, v.diceLeft).length === 0;
}

export function canDouble(
  s: Pick<BGState, 'over' | 'phase' | 'turn' | 'settings' | 'targetScore' | 'isCrawford' | 'cubeValue' | 'cubeOwner'>,
  seat: Seat,
): boolean {
  // In a single game any win is the whole match, so there is nothing to double
  if (s.over || !s.settings.cube || s.targetScore === 1 || s.isCrawford) return false;
  if (s.phase !== 'roll' || s.turn !== seat) return false;
  if (s.cubeValue >= 64) return false;
  return s.cubeOwner === null || s.cubeOwner === seat;
}

export function gameMultiplier(board: readonly number[], bar: readonly [number, number], off: readonly [number, number], winner: Seat): 1 | 2 | 3 {
  const loser = 1 - winner;
  if (off[loser]! > 0) return 1;
  if (bar[loser]! > 0) return 3;
  // Loser still has a checker in winner's home board -> Backgammon (3x)
  if (winner === 0) {
    for (let i = 0; i < 6; i++) if (board[i]! < 0) return 3;
  } else {
    for (let i = 18; i < 24; i++) if (board[i]! > 0) return 3;
  }
  return 2;
}

function rollOpening(rng: Rng): { winner: Seat; dice: [number, number] } {
  let d0 = 1 + rng.int(6);
  let d1 = 1 + rng.int(6);
  while (d0 === d1) {
    d0 = 1 + rng.int(6);
    d1 = 1 + rng.int(6);
  }
  return { winner: d0 > d1 ? 0 : 1, dice: [d0, d1] };
}

function createNewGameState(
  names: [string, string],
  scores: [number, number],
  gameNumber: number,
  isCrawford: boolean,
  crawfordUsed: boolean,
  settings: BGSettings,
  rngSeed: number,
  rollSeq: number,
  moveSeq: number,
  lastGameResult: BGGameResult | null,
  hits: [number, number] = [0, 0],
  log: BGGameResult[] = [],
): BGState {
  const rng = makeRng(rngSeed);
  const setup = standardSetup();
  const open = rollOpening(rng);
  const diceLeft = [open.dice[0], open.dice[1]];
  const nextRollSeq = rollSeq + 1;
  return {
    names,
    board: setup.board,
    bar: setup.bar,
    off: setup.off,
    turn: open.winner,
    phase: 'move',
    diceRolled: open.dice,
    diceLeft,
    turnMoves: [],
    turnHistory: [],
    cubeValue: 1,
    cubeOwner: null,
    cubeOfferedBy: null,
    scores,
    targetScore: settings.match,
    gameNumber,
    isCrawford,
    crawfordUsed,
    over: false,
    winner: null,
    lastRoll: {
      seat: open.winner,
      dice: open.dice,
      opening: true,
      noMoves: false,
      seq: nextRollSeq,
    },
    lastMove: null,
    lastGameResult,
    lastPlay: null,
    race: [[167, 167]],
    hits,
    log,
    rollSeq: nextRollSeq,
    moveSeq,
    settings,
    rng: rng.state(),
  };
}

/** What a finished turn adds: the play itself and a new point in the race. */
function closeTurn(s: BGState, seat: Seat, dice: [number, number], moves: BGStep[], board: readonly number[], bar: readonly [number, number]): { lastPlay: BGLastPlay; race: [number, number][] } {
  return { lastPlay: { seat, dice, moves }, race: [...s.race, [pipCount(board, bar, 0), pipCount(board, bar, 1)] as [number, number]].slice(-RACE_MAX) };
}

export function init(players: PlayerInfo[], st: BGSettings, seed: number): BGState {
  const settings = parseSettings(st);
  const names: [string, string] = [players[0]?.name ?? 'Player 1', players[1]?.name ?? 'Player 2'];
  return createNewGameState(names, [0, 0], 1, false, false, settings, seed, 0, 0, null);
}

function finishGame(
  s: BGState,
  winner: Seat,
  mult: 1 | 2 | 3,
  byDrop: boolean,
  board: number[],
  bar: [number, number],
  off: [number, number],
  moveSeq: number,
  lastMove: BGLastMove | null,
  extra: Partial<Pick<BGState, 'lastPlay' | 'race' | 'hits'>> = {},
): BGState {
  const points = s.cubeValue * mult;
  const scores: [number, number] = [s.scores[0], s.scores[1]];
  scores[winner] += points;

  const lastGameResult: BGGameResult = {
    gameNumber: s.gameNumber,
    winner,
    mult,
    cubeValue: s.cubeValue,
    points,
    byDrop,
  };

  const log = [...s.log, lastGameResult];
  if (scores[winner] >= s.targetScore) {
    return {
      ...s,
      ...extra,
      log,
      board,
      bar,
      off,
      scores,
      phase: 'over',
      over: true,
      winner,
      cubeOfferedBy: null,
      diceLeft: [],
      turnHistory: [],
      moveSeq,
      lastMove,
      lastGameResult,
    };
  }

  let nextCrawford = false;
  let nextCrawfordUsed = s.crawfordUsed;
  if (s.settings.cube && s.targetScore > 1 && !s.crawfordUsed) {
    if (scores[0] === s.targetScore - 1 || scores[1] === s.targetScore - 1) {
      nextCrawford = true;
      nextCrawfordUsed = true;
    }
  }

  return createNewGameState(
    s.names,
    scores,
    s.gameNumber + 1,
    nextCrawford,
    nextCrawfordUsed,
    s.settings,
    s.rng,
    s.rollSeq,
    moveSeq,
    lastGameResult,
    extra.hits ?? s.hits,
    log,
  );
}

export function apply(s: BGState, seat: Seat, a: BGAction): BGState | null {
  if (s.over || seat !== s.turn || (seat !== 0 && seat !== 1)) return null;

  if (a.t === 'double') {
    if (!canDouble(s, seat)) return null;
    return {
      ...s,
      phase: 'cubeOffer',
      cubeOfferedBy: seat,
      turn: 1 - seat,
    };
  }

  if (a.t === 'take') {
    if (s.phase !== 'cubeOffer' || s.cubeOfferedBy === null || s.cubeOfferedBy === seat) return null;
    return {
      ...s,
      phase: 'roll',
      cubeValue: s.cubeValue * 2,
      cubeOwner: seat,
      turn: s.cubeOfferedBy,
      cubeOfferedBy: null,
    };
  }

  if (a.t === 'drop') {
    if (s.phase !== 'cubeOffer' || s.cubeOfferedBy === null || s.cubeOfferedBy === seat) return null;
    const winner = s.cubeOfferedBy;
    return finishGame(s, winner, 1, true, s.board.slice(), [s.bar[0], s.bar[1]], [s.off[0], s.off[1]], s.moveSeq, s.lastMove);
  }

  if (a.t === 'roll') {
    if (s.phase !== 'roll') return null;
    const rng = makeRng(s.rng);
    const d1 = 1 + rng.int(6);
    const d2 = 1 + rng.int(6);
    const diceRolled: [number, number] = [d1, d2];
    const diceLeft = d1 === d2 ? [d1, d1, d1, d1] : [d1, d2];
    const rollSeq = s.rollSeq + 1;
    const legal = legalFirstSteps(s.board, s.bar, s.off, seat, diceLeft);
    const noMoves = legal.length === 0;

    if (noMoves && s.settings.autoEnd) {
      return {
        ...s,
        turn: 1 - seat,
        ...closeTurn(s, seat, diceRolled, [], s.board, s.bar),
        phase: 'roll',
        diceRolled,
        diceLeft: [],
        turnMoves: [],
        turnHistory: [],
        rollSeq,
        lastRoll: { seat, dice: diceRolled, opening: false, noMoves: true, seq: rollSeq },
        rng: rng.state(),
      };
    }

    return {
      ...s,
      phase: 'move',
      diceRolled,
      diceLeft,
      turnMoves: [],
      turnHistory: [],
      rollSeq,
      lastRoll: { seat, dice: diceRolled, opening: false, noMoves, seq: rollSeq },
      rng: rng.state(),
    };
  }

  if (a.t === 'undoMove') {
    if (s.phase !== 'move' || s.turnHistory.length === 0) return null;
    const prev = s.turnHistory[s.turnHistory.length - 1]!;
    const hits: [number, number] = [s.hits[0], s.hits[1]];
    const lastPlayed = s.turnMoves[s.turnMoves.length - 1];
    const moveSeq = s.moveSeq + 1;
    const lastMove: BGLastMove | null = lastPlayed
      ? { seat, from: lastPlayed.to, to: lastPlayed.from, hit: false, undo: true, seq: moveSeq }
      : null;
    if (lastPlayed?.hit) hits[seat]!--;
    return {
      ...s,
      hits,
      board: prev.board.slice(),
      bar: [prev.bar[0], prev.bar[1]],
      off: [prev.off[0], prev.off[1]],
      diceLeft: prev.diceLeft.slice(),
      turnMoves: prev.turnMoves.slice(),
      turnHistory: s.turnHistory.slice(0, -1),
      moveSeq,
      lastMove,
    };
  }

  if (a.t === 'endTurn') {
    if (s.phase !== 'move') return null;
    // Play must be complete (no legal moves remaining)
    if (legalFirstSteps(s.board, s.bar, s.off, seat, s.diceLeft).length > 0) return null;
    return {
      ...s,
      ...closeTurn(s, seat, s.diceRolled, s.turnMoves, s.board, s.bar),
      turn: 1 - seat,
      phase: 'roll',
      diceLeft: [],
      turnMoves: [],
      turnHistory: [],
    };
  }

  if (a.t === 'move') {
    if (s.phase !== 'move') return null;
    const legal = legalFirstSteps(s.board, s.bar, s.off, seat, s.diceLeft);
    const match = legal.find((st) => st.from === a.from && st.to === a.to);
    if (!match) return null;

    const snapshot: BGTurnSnapshot = {
      board: s.board.slice(),
      bar: [s.bar[0], s.bar[1]],
      off: [s.off[0], s.off[1]],
      diceLeft: s.diceLeft.slice(),
      turnMoves: s.turnMoves.slice(),
    };

    const board = s.board.slice();
    const bar: [number, number] = [s.bar[0], s.bar[1]];
    const off: [number, number] = [s.off[0], s.off[1]];
    applyStepMut(board, bar, off, seat, match);

    const diceLeft = removeDie(s.diceLeft, match.die);
    const turnMoves = [...s.turnMoves, match];
    const moveSeq = s.moveSeq + 1;
    const lastMove: BGLastMove = { seat, from: match.from, to: match.to, hit: match.hit, seq: moveSeq };

    const hits: [number, number] = [s.hits[0], s.hits[1]];
    if (match.hit) hits[seat]!++;
    const closed = closeTurn(s, seat, s.diceRolled, turnMoves, board, bar);

    if (off[seat] === 15) {
      const mult = gameMultiplier(board, bar, off, seat);
      return finishGame(s, seat, mult, false, board, bar, off, moveSeq, lastMove, { ...closed, hits });
    }

    const moreLegal = diceLeft.length > 0 && legalFirstSteps(board, bar, off, seat, diceLeft).length > 0;
    if (!moreLegal && s.settings.autoEnd) {
      return {
        ...s,
        board,
        bar,
        off,
        ...closed,
        hits,
        turn: 1 - seat,
        phase: 'roll',
        diceLeft: [],
        turnMoves: [],
        turnHistory: [],
        moveSeq,
        lastMove,
      };
    }

    return {
      ...s,
      board,
      bar,
      off,
      hits,
      diceLeft,
      turnMoves,
      turnHistory: [...s.turnHistory, snapshot],
      moveSeq,
      lastMove,
    };
  }

  return null;
}

export function parseAction(x: unknown): BGAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'roll':
    case 'undoMove':
    case 'endTurn':
    case 'double':
    case 'take':
    case 'drop':
      return { t: x.t };
    case 'move':
      if (!isInt(x.from, BAR, 24) || !isInt(x.to, 1, OFF)) return null;
      return { t: 'move', from: x.from, to: x.to };
    default:
      return null;
  }
}

export function view(s: BGState): BGView {
  return {
    names: s.names,
    board: s.board,
    bar: s.bar,
    off: s.off,
    turn: s.turn,
    phase: s.phase,
    diceRolled: s.diceRolled,
    diceLeft: s.diceLeft,
    turnMoves: s.turnMoves,
    canUndo: s.turnHistory.length > 0,
    cubeValue: s.cubeValue,
    cubeOwner: s.cubeOwner,
    cubeOfferedBy: s.cubeOfferedBy,
    scores: s.scores,
    targetScore: s.targetScore,
    gameNumber: s.gameNumber,
    isCrawford: s.isCrawford,
    crawfordUsed: s.crawfordUsed,
    over: s.over,
    winner: s.winner,
    lastRoll: s.lastRoll,
    lastMove: s.lastMove,
    lastGameResult: s.lastGameResult,
    lastPlay: s.lastPlay,
    race: s.race,
    hits: s.hits,
    log: s.log,
    rollSeq: s.rollSeq,
    moveSeq: s.moveSeq,
    settings: s.settings,
  };
}

function isStep(x: unknown): x is BGStep {
  return isObj(x) && isInt(x.from, BAR, 24) && isInt(x.to, 1, OFF) && isInt(x.die, 1, 6) && typeof x.hit === 'boolean';
}

function isResult(x: unknown): x is BGGameResult {
  if (!isObj(x) || !isInt(x.gameNumber, 1, 1000) || !isInt(x.points, 1, 1000)) return false;
  if ((x.winner !== 0 && x.winner !== 1) || (x.mult !== 1 && x.mult !== 2 && x.mult !== 3)) return false;
  return CUBE_VALUES.includes(x.cubeValue as (typeof CUBE_VALUES)[number]) && typeof x.byDrop === 'boolean';
}

export function parseView(x: unknown): BGView | null {
  if (!isObj(x)) return null;
  const {
    names,
    board,
    bar,
    off,
    turn,
    phase,
    diceRolled,
    diceLeft,
    turnMoves,
    canUndo,
    cubeValue,
    cubeOwner,
    cubeOfferedBy,
    scores,
    targetScore,
    gameNumber,
    isCrawford,
    crawfordUsed,
    over,
    winner,
    lastRoll,
    lastMove,
    lastGameResult,
    lastPlay,
    race,
    hits,
    log,
    rollSeq,
    moveSeq,
    settings,
  } = x;

  if (!Array.isArray(names) || names.length !== 2) return null;
  if (!names.every((nm) => typeof nm === 'string' && nm.length <= 40)) return null;
  if (!isIntArray(board, 24, -15, 15)) return null;
  if (!isIntArray(bar, 2, 0, 15)) return null;
  if (!isIntArray(off, 2, 0, 15)) return null;

  // Conservation of checkers: 15 per player
  let c0 = bar[0]! + off[0]!;
  let c1 = bar[1]! + off[1]!;
  for (const v of board) {
    if (v > 0) c0 += v;
    else if (v < 0) c1 += -v;
  }
  if (c0 !== 15 || c1 !== 15) return null;

  if (turn !== 0 && turn !== 1) return null;
  if (phase !== 'roll' && phase !== 'move' && phase !== 'cubeOffer' && phase !== 'over') return null;
  if (!isIntArray(diceRolled, 2, 1, 6)) return null;
  if (!isIntArray(diceLeft, null, 1, 6) || diceLeft.length > 4) return null;
  if (!Array.isArray(turnMoves) || turnMoves.length > 4 || !turnMoves.every(isStep)) return null;
  if (typeof canUndo !== 'boolean') return null;
  if (!CUBE_VALUES.includes(cubeValue as (typeof CUBE_VALUES)[number])) return null;
  if (cubeOwner !== null && cubeOwner !== 0 && cubeOwner !== 1) return null;
  if (cubeOfferedBy !== null && cubeOfferedBy !== 0 && cubeOfferedBy !== 1) return null;
  if (phase === 'cubeOffer' && (cubeOfferedBy === null || cubeOfferedBy === turn)) return null;
  if (phase !== 'cubeOffer' && cubeOfferedBy !== null) return null;

  if (!isIntArray(scores, 2, 0, 1000)) return null;
  if (!MATCH_TARGETS.includes(targetScore as MatchTarget)) return null;
  if (!isInt(gameNumber, 1, 1000)) return null;
  if (typeof isCrawford !== 'boolean' || typeof crawfordUsed !== 'boolean') return null;
  if (typeof over !== 'boolean' || over !== (phase === 'over')) return null;
  if (winner !== null && winner !== 0 && winner !== 1) return null;
  if (over !== (winner !== null)) return null;
  if (!isInt(rollSeq, 0, 1e7) || !isInt(moveSeq, 0, 1e7)) return null;

  if (!isObj(settings)) return null;
  if (!MATCH_TARGETS.includes(settings.match as MatchTarget)) return null;
  if (typeof settings.cube !== 'boolean' || typeof settings.autoEnd !== 'boolean') return null;
  if (settings.match !== targetScore) return null;

  if (lastRoll !== null) {
    if (!isObj(lastRoll)) return null;
    if (lastRoll.seat !== 0 && lastRoll.seat !== 1) return null;
    if (!isIntArray(lastRoll.dice, 2, 1, 6)) return null;
    if (typeof lastRoll.opening !== 'boolean' || typeof lastRoll.noMoves !== 'boolean') return null;
    if (!isInt(lastRoll.seq, 0, 1e7)) return null;
  }

  if (lastMove !== null) {
    if (!isObj(lastMove)) return null;
    if (lastMove.seat !== 0 && lastMove.seat !== 1) return null;
    if (!isInt(lastMove.from, BAR, 24) || !isInt(lastMove.to, 1, OFF)) return null;
    if (typeof lastMove.hit !== 'boolean' || !isInt(lastMove.seq, 0, 1e7)) return null;
    if (lastMove.undo !== undefined && typeof lastMove.undo !== 'boolean') return null;
  }

  if (lastGameResult !== null && !isResult(lastGameResult)) return null;
  if (!Array.isArray(log) || log.length > 20 || !log.every(isResult)) return null;
  if (!isIntArray(hits, 2, 0, 1e6)) return null;
  if (!Array.isArray(race) || race.length < 1 || race.length > RACE_MAX || !race.every((p) => isIntArray(p, 2, 0, 375))) return null;
  if (lastPlay !== null) {
    if (!isObj(lastPlay) || (lastPlay.seat !== 0 && lastPlay.seat !== 1)) return null;
    if (!isIntArray(lastPlay.dice, 2, 1, 6)) return null;
    if (!Array.isArray(lastPlay.moves) || lastPlay.moves.length > 4 || !lastPlay.moves.every(isStep)) return null;
  }

  return x as unknown as BGView;
}

/** How a game ended, in words that need no backgammon knowledge. */
export function howWon(r: BGGameResult): string {
  if (r.byDrop) return 'The double was turned down';
  if (r.mult === 3) return 'A backgammon: the other side was still far from home';
  if (r.mult === 2) return 'A gammon: the other side had no checker off';
  return 'All 15 checkers off first';
}

export function summary(v: BGView): ViewSummary {
  const scores: (number | string)[] = v.targetScore > 1 ? v.scores.map((p) => `${p}/${v.targetScore}`) : [0, 1].map((s) => `${pipCount(v.board, v.bar, s)} pips`);
  if (v.over && v.winner !== null) {
    const r = v.lastGameResult;
    const text = `${r ? howWon(r) : 'All 15 checkers off first'}${v.targetScore > 1 ? `. Match ${v.scores[v.winner]} to ${v.scores[1 - v.winner]}` : ''}`;
    return { toAct: [], scores, status: `${v.names[v.winner] ?? '?'} won`, outcome: { winners: [v.winner], text } };
  }
  return { toAct: [v.turn], scores, status: `${v.names[v.turn] ?? '?'}'s turn`, outcome: null };
}

export const engine: GameEngine<BGState, BGAction, BGView, BGSettings> = {
  init: (players, st, seed) => init(players, st, seed),
  parseAction,
  apply: (s, seat, a) => apply(s, seat, a),
  view: (s) => view(s),
  parseView,
  summary,
  bot: botMove,
  botDelayMs: 700,
};
