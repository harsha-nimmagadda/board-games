/** Slow bot matches, in a file of their own so they run beside the other tests. */
import { describe, expect, it } from 'vitest';
import game from '../src/games/reversi';
import { applyMove, countDiscs, DEFAULT_SETTINGS, init, summary } from '../src/games/reversi/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';

const players = (): PlayerInfo[] => ['Black', 'White'].map((name, seat) => ({ seat, name, kind: 'human' }));

describe('reversi bot strength', () => {
  it('normal bot very rarely loses to easy', () => {
    let wins = 0;
    for (let g = 0; g < 40; g++) {
      const rng = makeRng(700 + g);
      const strong = g % 2;
      let s = init(players(), DEFAULT_SETTINGS);
      while (!s.over) s = applyMove(s, s.turn, game.engine.bot(s, s.turn, s.turn === strong ? 'normal' : 'easy', rng, 0)!)!;
      const [a, b] = countDiscs(s.board);
      if ((strong ? b - a : a - b) > 0) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(38);
  });

  it('hard bot beats easy bot decisively', () => {
    // Run 4 matches (2 as Black, 2 as White) on 8x8 synchronously via engine.bot for deterministic speed.
    let hardWins = 0;
    const rng = makeRng(2026);
    for (let g = 0; g < 4; g++) {
      const hardSeat = g % 2;
      let s = init(players(), { size: 8, showHints: true });
      while (!s.over) {
        const level: BotLevel = s.turn === hardSeat ? 'hard' : 'easy';
        const act = game.engine.bot(s, s.turn, level, rng, 0)!;
        expect(act).not.toBeNull();
        const next = game.engine.apply(s, s.turn, act, 0);
        expect(next).not.toBeNull();
        s = next!;
      }
      const sum = summary(s);
      if (sum.outcome!.winners.includes(hardSeat)) hardWins++;
    }
    expect(hardWins).toBeGreaterThanOrEqual(3);
  }, 90_000);

  it.each([0, 1])('hard bot beats normal from seat %i', (hard) => {
    const rng = makeRng(90 + hard);
    let s = init(players(), DEFAULT_SETTINGS);
    while (!s.over) s = applyMove(s, s.turn, game.engine.bot(s, s.turn, s.turn === hard ? 'hard' : 'normal', rng, 0)!)!;
    expect(summary(s).outcome!.winners).toEqual([hard]);
  });
});
