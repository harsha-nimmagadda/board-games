/** Slow bot matches, in a file of their own so they run beside the other tests. */
import { describe, expect, it } from 'vitest';
import game from '../src/games/carrom';
import { STEP_BUDGET, think } from '../src/games/carrom/bot';
import { DEFAULT_SETTINGS, MAX_DRY_SHOTS, applyStrike, countRemaining, init, type CarromState } from '../src/games/carrom/engine';
import { MAX_STEPS, createInitialPieces, simulateShot } from '../src/games/carrom/physics';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';

const LIMIT = 120_000;
const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, seat) => ({ seat, name: `P${seat}`, kind: 'bot' }));

/** One board; `levels` by seat. Returns the final state, the shots used and the most work a single decision took. */
function board(levels: BotLevel[], seed: number, cap = 400) {
  let s = init(players(levels.length), DEFAULT_SETTINGS, seed);
  const rng = makeRng(seed * 7);
  let shots = 0;
  const most: Record<BotLevel, number> = { easy: 0, normal: 0, hard: 0 };
  while (!s.over && shots < cap) {
    const level = levels[s.turn]!;
    const t = think(s, s.turn, level, rng)!;
    most[level] = Math.max(most[level], t.steps);
    const next = applyStrike(s, s.turn, t.action);
    expect(next).not.toBeNull();
    s = next!;
    shots++;
  }
  return { s, shots, most };
}

/** How many of `games` boards `a` wins against `b`, taking turns to start. */
function duel(a: BotLevel, b: BotLevel, games: number, seed: number): number {
  let wins = 0;
  for (let i = 0; i < games; i++) if (board(i % 2 ? [b, a] : [a, b], seed + i).s.winningTeam === i % 2) wins++;
  return wins;
}

describe('carrom bots', () => {
  it('normal beats easy', () => {
    expect(duel('normal', 'easy', 16, 100)).toBeGreaterThanOrEqual(12);
  }, LIMIT);

  it('hard beats normal', () => {
    expect(duel('hard', 'normal', 12, 200)).toBeGreaterThanOrEqual(9);
  }, LIMIT);

  // Time on the clock says more about the computer than about the bot. Work is counted in simulated steps instead: a
  // decision may start its last shots just inside the budget, so allow for those.
  it('a decision never takes more than its share of work', () => {
    const { most } = board(['hard', 'normal'], 300);
    const four = board(['normal', 'hard', 'easy', 'hard'], 301).most;
    for (const level of ['easy', 'normal', 'hard'] as const) {
      const steps = Math.max(most[level], four[level]);
      expect(steps, level).toBeLessThanOrEqual(STEP_BUDGET[level] ? STEP_BUDGET[level] * 1.6 + MAX_STEPS : 0);
    }
    expect(most.hard).toBeGreaterThan(most.normal);
    // And a step is only so much work: a full break is over in well under the cap
    expect(simulateShot(createInitialPieces(), { x: 0.5, angle: 0.01, power: 1 }, 0).steps).toBeLessThan(MAX_STEPS / 2);
  }, LIMIT);

  it.each([2, 3, 4])('normal bots finish a %i-player board', (n) => {
    for (const seed of [1, 2, 4, 17, 42, 66]) {
      const { s, shots } = board(Array.from({ length: n }, () => 'normal'), seed);
      expect(s.over, `seed ${seed}, ${shots} shots`).toBe(true);
      expect(game.engine.summary(game.engine.view(s, null)).outcome).not.toBeNull();
    }
  }, LIMIT);

  // These used to stall late on, with pieces resting on cushions.
  it('boards that used to get stuck finish', () => {
    for (const seed of [28, 109, 126, 128, 144]) expect(board(['normal', 'normal'], seed).s.over).toBe(true);
  }, LIMIT);

  it.each(['normal', 'hard'] as const)('%s goes for a piece of its own even when it rests on a cushion', (level) => {
    const at: Record<number, [number, number]> = { 1: [0.73, 0.88], 10: [0.96, 0.13], 11: [0.74, 0.04] };
    const pieces = createInitialPieces().map((p) => (at[p.id] ? { ...p, x: at[p.id]![0], y: at[p.id]![1] } : { ...p, pocketed: true }));
    const s: CarromState = { ...init(players(2), DEFAULT_SETTINGS, 42), pieces, queenState: 'covered', queenHolder: 1 };
    const { action } = think(s, 0, level, makeRng(1))!;
    const after = simulateShot(pieces, action, 0).pieces[1]!;
    expect(after.pocketed || Math.hypot(after.x - 0.73, after.y - 0.88) > 0.004).toBe(true);
  });

  it('the rules name the limit on shots without a pocket', () => {
    expect(game.rules.join(' ')).toContain(String(MAX_DRY_SHOTS));
    expect(countRemaining(createInitialPieces(), 'white')).toBe(9);
  });
});
