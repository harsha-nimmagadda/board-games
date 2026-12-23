/** Slow bot matches, in a file of their own so they run beside the other tests. */
import { describe, expect, it } from 'vitest';
import game from '../src/games/connect-four';
import { applyDrop, init, type ConnectFourSettings, type ConnectFourState } from '../src/games/connect-four/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';

const players = (): PlayerInfo[] => ['A', 'B'].map((name, seat) => ({ seat, name, kind: 'human' }));
const from = (cols: number[], st: ConnectFourSettings = { size: '7x6', connect: 4 }): ConnectFourState =>
  cols.reduce((s, col) => applyDrop(s, s.turn, { t: 'drop', col })!, init(players(), st));
const match = (levels: [BotLevel, BotLevel], seed: number) => {
  const rng = makeRng(seed);
  let s = from([]);
  let line = '';
  while (!s.over) {
    const a = game.engine.bot(s, s.turn, levels[s.turn]!, rng, 0)!;
    line += a.col;
    s = applyDrop(s, s.turn, a)!;
  }
  return { winner: s.winner, line };
};

describe('four in a row bots', () => {
  it.each(['normal', 'hard'] as const)('%s takes a win, and blocks one', (level) => {
    for (let seed = 1; seed <= 5; seed++) {
      const rng = makeRng(seed);
      expect(game.engine.bot(from([0, 6, 0, 6, 0, 6]), 0, level, rng, 0)).toEqual({ t: 'drop', col: 0 });
      expect(game.engine.bot(from([0, 6, 0, 5, 0]), 1, level, rng, 0)).toEqual({ t: 'drop', col: 0 });
    }
  });

  it.each(['normal', 'hard'] as const)('%s stops an open row before it is too late', (level) => {
    // Two in the middle of the bottom row: the only answers are the ends
    for (let seed = 1; seed <= 6; seed++) expect([1, 2, 4, 5]).toContain(game.engine.bot(from([3, 3, 2]), 1, level, makeRng(seed), 0)!.col);
  });

  it('normal beats easy nearly always, with a different game each time', () => {
    const seen = new Set<string>();
    let wins = 0;
    for (let i = 0; i < 60; i++) {
      const m = match(i % 2 ? ['easy', 'normal'] : ['normal', 'easy'], 500 + i);
      seen.add(m.line);
      if (m.winner === i % 2) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(57);
    expect(seen.size).toBeGreaterThanOrEqual(50);
  });

  it.each([11, 12])('hard beats normal when it starts (seed %i)', (seed) => {
    expect(match(['hard', 'normal'], seed).winner).toBe(0);
  });
});
