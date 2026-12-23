import { describe, expect, it } from 'vitest';
import game from '../src/games/snakes-ladders';
import {
  cellToSquare,
  CLASSIC_JUMPS,
  generateRandomBoard,
  isValidBoard,
  squareToCell,
  tangle,
} from '../src/games/snakes-ladders/board';
import {
  DEFAULT_SETTINGS,
  highlights,
  init,
  parseSettings,
  rollDice,
  type SLSettings,
  type SLState,
} from '../src/games/snakes-ladders/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number, bot?: BotLevel): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({
    seat: i,
    name: `P${i}`,
    kind: bot ? 'bot' : 'human',
    botLevel: bot,
  }));

/** Find a mulberry32 rng state whose next `1 + int(6)` equals `want`. */
function seedForRoll(want: number, start = 1): number {
  for (let s = start; s < start + 10000; s++) {
    if (1 + makeRng(s).int(6) === want) return s;
  }
  throw new Error(`No seed found for roll ${want}`);
}

const stateWith = (overrides: Partial<SLState>, stOverrides: Partial<SLSettings> = {}): SLState => {
  const base = init(players(overrides.positions?.length ?? 2), { ...DEFAULT_SETTINGS, ...stOverrides }, 42);
  return { ...base, ...overrides };
};

async function play(r: MatchRunner): Promise<void> {
  for (let i = 0; i < 8000 && !r.over; i++) await Promise.resolve();
}

describe('snakes & ladders board', () => {
  it('boustrophedon squareToCell and cellToSquare round-trip all 1..100', () => {
    expect(squareToCell(1)).toEqual({ col: 0, row: 9 });
    expect(squareToCell(10)).toEqual({ col: 9, row: 9 });
    expect(squareToCell(11)).toEqual({ col: 9, row: 8 });
    expect(squareToCell(20)).toEqual({ col: 0, row: 8 });
    expect(squareToCell(100)).toEqual({ col: 0, row: 0 });
    for (let sq = 1; sq <= 100; sq++) {
      const { col, row } = squareToCell(sq);
      expect(cellToSquare(col, row)).toBe(sq);
    }
  });

  it('classic board is valid with ~9 snakes and ~8 ladders', () => {
    expect(isValidBoard(CLASSIC_JUMPS)).toBe(true);
    const ladders = CLASSIC_JUMPS.filter((j) => j.to > j.from);
    const snakes = CLASSIC_JUMPS.filter((j) => j.to < j.from);
    expect(ladders.length).toBe(8);
    expect(snakes.length).toBe(9);
  });

  it('random boards are valid across 200 seeds (no 1/100 starts, no chains/loops, winnable)', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const jumps = generateRandomBoard(makeRng(seed));
      const ladders = jumps.filter((j) => j.to > j.from);
      const snakes = jumps.filter((j) => j.to < j.from);
      expect(ladders.length).toBeGreaterThanOrEqual(7);
      expect(ladders.length).toBeLessThanOrEqual(9);
      expect(snakes.length).toBeGreaterThanOrEqual(8);
      expect(snakes.length).toBeLessThanOrEqual(10);
      expect(isValidBoard(jumps)).toBe(true);
      const ends = new Set(jumps.map((j) => j.to));
      for (const j of jumps) {
        expect(j.from).not.toBe(1);
        expect(j.from).not.toBe(100);
        expect(ends.has(j.from)).toBe(false);
      }
    }
  });
});

describe('snakes & ladders random boards', () => {
  it('stay readable, and differ from match to match', () => {
    const seen = new Set<string>();
    let worst = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const jumps = generateRandomBoard(makeRng(seed));
      seen.add(JSON.stringify(jumps));
      worst = Math.max(worst, tangle(jumps));
    }
    expect(seen.size).toBe(100);
    // Taking the first valid board scored 29 on average and 56 at worst; the classic board scores 12
    expect(worst).toBeLessThan(24);
  });
});

describe('snakes & ladders engine', () => {
  it('climbs ladders and slides down snakes with accurate lastMove path', () => {
    // Classic board has ladder 4 -> 25 and snake 17 -> 7.
    const s1 = stateWith({ positions: [0, 0], rng: seedForRoll(4) });
    const afterLadder = rollDice(s1, 0)!;
    expect(afterLadder.positions[0]).toBe(25);
    expect(afterLadder.lastMove).toMatchObject({
      seat: 0,
      roll: 4,
      from: 0,
      path: [1, 2, 3, 4],
      via: 'ladder',
      to: 25,
    });
    expect(afterLadder.turn).toBe(1);

    const s2 = stateWith({ positions: [14, 0], turn: 0, turnStartPos: 14, rng: seedForRoll(3) });
    const afterSnake = rollDice(s2, 0)!;
    expect(afterSnake.positions[0]).toBe(7);
    expect(afterSnake.lastMove).toMatchObject({
      seat: 0,
      roll: 3,
      from: 14,
      path: [15, 16, 17],
      via: 'snake',
      to: 7,
    });
  });

  it('exactFinish stays put on overshoot; bounceBack bounces; exactFinish off wins on overshoot', () => {
    // Exact finish (default): 97 + 5 stays on 97
    const exact = stateWith({ positions: [97, 10], rng: seedForRoll(5) }, { exactFinish: true, bounceBack: false });
    const rExact = rollDice(exact, 0)!;
    expect(rExact.positions[0]).toBe(97);
    expect(rExact.over).toBe(false);
    expect(rExact.lastMove).toMatchObject({ from: 97, path: [], via: null, to: 97, overshot: true });

    // Bounce back: 97 + 5 -> 98, 99, 100, 99, 98 -> lands on 98 (which has classic snake 98 -> 79!)
    const bounceSnake = stateWith({ positions: [97, 10], rng: seedForRoll(5) }, { exactFinish: true, bounceBack: true });
    const rBounceSnake = rollDice(bounceSnake, 0)!;
    expect(rBounceSnake.positions[0]).toBe(79);
    expect(rBounceSnake.lastMove).toMatchObject({
      from: 97,
      path: [98, 99, 100, 99, 98],
      via: 'snake',
      to: 79,
      overshot: false,
    });

    // Bounce back without snake on landing square: 96 + 5 -> 97,98,99,100,99 -> 99
    const bounceClear = stateWith({ positions: [96, 10], rng: seedForRoll(5) }, { exactFinish: true, bounceBack: true });
    const rBounceClear = rollDice(bounceClear, 0)!;
    expect(rBounceClear.positions[0]).toBe(99);
    expect(rBounceClear.lastMove!.path).toEqual([97, 98, 99, 100, 99]);

    // Any roll wins (exactFinish: false): 97 + 5 -> 100 and wins
    const anyRoll = stateWith({ positions: [97, 10], rng: seedForRoll(5) }, { exactFinish: false });
    const rAny = rollDice(anyRoll, 0)!;
    expect(rAny.positions[0]).toBe(100);
    expect(rAny.over).toBe(true);
    expect(rAny.lastMove!.path).toEqual([98, 99, 100]);
  });

  it('sixAgain grants another turn and three 6s resets to turnStartPos and passes turn', () => {
    let s = stateWith({ positions: [10, 20], turn: 0, turnStartPos: 10, sixStreak: 0, rng: seedForRoll(6) }, { sixAgain: true });
    s = rollDice(s, 0)!;
    expect(s.positions[0]).toBe(16);
    expect(s.turn).toBe(0);
    expect(s.sixStreak).toBe(1);
    expect(s.turnStartPos).toBe(10);
    expect(s.lastMove!.extraTurn).toBe(true);

    s = rollDice({ ...s, rng: seedForRoll(6) }, 0)!;
    expect(s.positions[0]).toBe(22);
    expect(s.turn).toBe(0);
    expect(s.sixStreak).toBe(2);
    expect(s.turnStartPos).toBe(10);

    // Third 6 busts back to 10 and passes turn to seat 1
    s = rollDice({ ...s, rng: seedForRoll(6) }, 0)!;
    expect(s.positions[0]).toBe(10);
    expect(s.turn).toBe(1);
    expect(s.sixStreak).toBe(0);
    expect(s.turnStartPos).toBe(20);
    expect(s.lastMove).toMatchObject({ bustedSixes: true, to: 10, extraTurn: false });

    // With sixAgain disabled, rolling 6 simply passes turn
    const noAgain = stateWith({ positions: [10, 20], rng: seedForRoll(6) }, { sixAgain: false });
    const rNoAgain = rollDice(noAgain, 0)!;
    expect(rNoAgain.positions[0]).toBe(16);
    expect(rNoAgain.turn).toBe(1);
    expect(rNoAgain.sixStreak).toBe(0);
  });

  it('playToEnd continues after 1st place until remaining seats are ranked', () => {
    let s = stateWith({ positions: [97, 10, 20], turn: 0, turnStartPos: 97, rng: seedForRoll(3) }, { playToEnd: true });
    s = rollDice(s, 0)!;
    expect(s.positions[0]).toBe(100);
    expect(s.finished).toEqual([0]);
    expect(s.over).toBe(false);
    expect(s.turn).toBe(1);

    // Seat 1 finishes second -> 3 players with 2 finished ends the match and ranks everyone
    s = { ...s, positions: [100, 96, 20], turn: 1, turnStartPos: 96, rng: seedForRoll(4) };
    s = rollDice(s, 1)!;
    expect(s.finished).toEqual([0, 1]);
    expect(s.over).toBe(true);
    const sum = game.engine.summary(game.engine.view(s, null));
    expect(sum.outcome!.winners).toEqual([0]);
    expect(sum.outcome!.text).toContain('1st P0');
    expect(sum.outcome!.text).toContain('2nd P1');
    expect(sum.outcome!.text).toContain('3rd P2');
  });

  it('keeps each route and counts only the winner’s own rolls', () => {
    // 0 -> 4, up the ladder to 25; the other player rolls once; then 25 -> 28, up to 76
    let s = stateWith({ positions: [0, 0], rng: seedForRoll(4) });
    s = rollDice(s, 0)!;
    s = rollDice({ ...s, rng: seedForRoll(1) }, 1)!;
    s = rollDice({ ...s, rng: seedForRoll(3) }, 0)!;
    expect(s.routes).toEqual([[4, 25, 28, 76], [1]]);
    expect(s.rolls).toEqual([2, 1]);
    expect(highlights(s.routes[0]!, s.jumps)).toEqual({ climb: { from: 28, to: 76 }, bite: null });
    // An overshoot is a roll but not a step
    s = rollDice({ ...s, turn: 0, positions: [98, 1], rng: seedForRoll(5) }, 0)!;
    expect(s.routes[0]).toEqual([4, 25, 28, 76]);
    expect(s.rolls[0]).toBe(3);
    s = rollDice({ ...s, turn: 0, rng: seedForRoll(2) }, 0)!;
    expect(game.engine.summary(game.engine.view(s, null)).outcome).toEqual({ winners: [0], text: 'Reached 100 in 4 rolls' });
  });

  it('rejects out-of-turn, finished-seat, post-game, and malformed actions', () => {
    const s = stateWith({ positions: [10, 20], turn: 0 });
    expect(game.engine.apply(s, 1, { t: 'roll' }, 0)).toBeNull();
    expect(game.engine.apply(s, -1, { t: 'roll' }, 0)).toBeNull();
    expect(game.engine.apply({ ...s, over: true }, 0, { t: 'roll' }, 0)).toBeNull();
    expect(game.engine.apply({ ...s, finished: [0] }, 0, { t: 'roll' }, 0)).toBeNull();
    expect(game.engine.parseAction({ t: 'roll' })).toEqual({ t: 'roll' });
    expect(game.engine.parseAction({ t: 'move', to: 5 })).toBeNull();
    expect(game.engine.parseAction(null)).toBeNull();
  });

  it('parseSettings clamps and falls back safely', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ board: 'bogus', exactFinish: 'yes', bounceBack: true })).toEqual({
      ...DEFAULT_SETTINGS,
      bounceBack: true,
    });
  });

  it('parseView round-trips valid views and rejects corrupted payloads', () => {
    const s = rollDice(init(players(3), { ...DEFAULT_SETTINGS, board: 'random' }, 17), 0)!;
    const v = game.engine.view(s, 0);
    const roundTripped = game.engine.parseView(JSON.parse(JSON.stringify(v)));
    expect(roundTripped).toEqual(v);

    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView({ ...v, positions: [0, 101, 0] })).toBeNull();
    expect(game.engine.parseView({ ...v, turn: 5 })).toBeNull();
    expect(game.engine.parseView({ ...v, jumps: [{ from: 1, to: 20 }] })).toBeNull();
    expect(game.engine.parseView({ ...v, jumps: [{ from: 10, to: 20 }, { from: 20, to: 10 }] })).toBeNull();
    expect(game.engine.parseView({ ...v, lastMove: { ...v.lastMove!, roll: 7 } })).toBeNull();
    expect(game.engine.parseView({ ...v, finished: [0, 0] })).toBeNull();
    expect(game.engine.parseView({ ...v, routes: [[1]] })).toBeNull();
    expect(game.engine.parseView({ ...v, routes: [[101], [], []] })).toBeNull();
    expect(game.engine.parseView({ ...v, rolls: [1, 0] })).toBeNull();
  });

  it.each([2, 3, 4, 5, 6])('bots finish a %i-player game via MatchRunner', async (n) => {
    const r = new MatchRunner(game, players(n, 'normal'), { board: 'random' }, { manual: true });
    await play(r);
    expect(r.over).toBe(true);
    const sum = r.summary();
    expect(sum.outcome!.winners.length).toBe(1);
    r.stop();
  });

  it('bots finish a playToEnd 4-player game with bounceBack', async () => {
    const r = new MatchRunner(
      game,
      players(4, 'hard'),
      { board: 'classic', exactFinish: true, bounceBack: true, playToEnd: true },
      { manual: true },
    );
    await play(r);
    expect(r.over).toBe(true);
    const st = r.state as SLState;
    expect(st.finished.length).toBe(3);
    r.stop();
  });
});
