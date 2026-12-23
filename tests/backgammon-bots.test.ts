import { describe, expect, it } from 'vitest';
import { botMove } from '../src/games/backgammon/bot';
import { apply, init, standardSetup } from '../src/games/backgammon/engine';
import { judge } from '../src/games/backgammon/net';
import { makeRng } from '../src/games/rng';
import type { PlayerInfo, Seat } from '../src/games/types';

describe('backgammon bots', () => {
  it('hard bot beats easy bot decisively over 30 seeded games', () => {
    let hardWins = 0;
    const totalGames = 30;

    for (let i = 0; i < totalGames; i++) {
      const hardSeat: Seat = (i % 2) as Seat;
      const p: PlayerInfo[] = [
        { seat: 0, name: 'P0', kind: 'bot', botLevel: hardSeat === 0 ? 'hard' : 'easy' },
        { seat: 1, name: 'P1', kind: 'bot', botLevel: hardSeat === 1 ? 'hard' : 'easy' },
      ];
      let s = init(p, { match: 1, cube: false, autoEnd: true }, 1000 + i * 17);
      const rng = makeRng(5000 + i * 31);
      let guard = 0;
      while (!s.over && guard++ < 800) {
        const lvl = s.turn === hardSeat ? 'hard' : 'easy';
        const act = botMove(s, s.turn, lvl, rng);
        expect(act).not.toBeNull();
        const next = apply(s, s.turn, act!);
        expect(next).not.toBeNull();
        s = next!;
      }
      expect(s.over).toBe(true);
      if (s.winner === hardSeat) hardWins++;
    }

    expect(hardWins).toBeGreaterThanOrEqual(22);
  }, 90_000);

  it('judges a level start, a won race and a lost one, the same from both sides', () => {
    const { board, bar, off } = standardSetup();
    const start = judge(board, bar, off, 0);
    expect(start.win).toBeGreaterThan(0.45);
    expect(start.win).toBeLessThan(0.62);
    expect(judge(board, bar, off, 1).win).toBeCloseTo(start.win, 5);

    const race = new Array<number>(24).fill(0);
    race[0] = 2; // seat 0 has two checkers left on its 1 point
    race[12] = -10;
    race[20] = -5;
    expect(judge(race, [0, 0], [13, 0], 0).win).toBeGreaterThan(0.97);
    expect(judge(race, [0, 0], [13, 0], 1).win).toBeLessThan(0.05);
  });

  it('takes a double only when it has a fair chance', () => {
    const base = init([{ seat: 0, name: 'A', kind: 'bot' }, { seat: 1, name: 'B', kind: 'bot' }], { match: 7, cube: true, autoEnd: true }, 3);
    const offer = { ...base, phase: 'cubeOffer' as const, cubeOfferedBy: 0 as Seat, turn: 1 as Seat };
    expect(botMove(offer, 1, 'hard', makeRng(1))).toEqual({ t: 'take' });
    const lost = new Array<number>(24).fill(0);
    lost[0] = 2;
    lost[12] = -10;
    lost[20] = -5;
    expect(botMove({ ...offer, board: lost, off: [13, 0] }, 1, 'hard', makeRng(1))).toEqual({ t: 'drop' });
  });
});
