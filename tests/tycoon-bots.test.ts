import { describe, expect, it } from 'vitest';
import { botMove } from '../src/games/tycoon/bot';
import { DEFAULT_SETTINGS, apply, init, netWorth, parseAction, parseView, summary, view, type TycoonState } from '../src/games/tycoon/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel } from '../src/games/types';

/** Plays bots against each other; every action and now and then a view goes through the checks used online. */
function match(levels: BotLevel[], seed: number): TycoonState {
  const rng = makeRng(seed * 77 + 5);
  let s = init(levels.map((botLevel, seat) => ({ seat, name: `P${seat}`, kind: 'bot', botLevel })), DEFAULT_SETTINGS, seed * 131 + 7, 0);
  for (let i = 0; !s.over && s.turns < 1200; i++) {
    const seat = summary(view(s, null)).toAct[0]!;
    const a = botMove(s, seat, levels[seat]!, rng);
    const n = apply(s, seat, parseAction(a)!);
    if (!n) throw new Error(`illegal ${JSON.stringify(a)} in ${s.phase}`);
    s = n;
    if (Math.min(...s.cash) < 0) throw new Error('negative cash');
    if (i % 61 === 0) expect(parseView(JSON.parse(JSON.stringify(view(s, 0))))).toEqual(view(s, 0));
  }
  return s;
}
/** Matches won by the first level, which sits in every seat in turn. */
function wins(levels: BotLevel[], games: number): number {
  const n = levels.length;
  let won = 0;
  for (let g = 0; g < games; g++) {
    const s = match(levels.map((_, i) => levels[(i + g) % n]!), g);
    const best = s.over ? s.winners[0]! : s.names.map((_, i) => i).sort((a, b) => netWorth(s, b) - netWorth(s, a))[0]!;
    if ((best + g) % n === 0) won++;
  }
  return won;
}

describe('tycoon bots', () => {
  it.each([2, 3, 4, 5, 6])('normal bots finish a match of %i', (n) => {
    for (let g = 0; g < 4; g++) expect(match(new Array<BotLevel>(n).fill('normal'), g).over).toBe(true);
  });
  it('hard bots do not hold each other up for ever', () => {
    for (let g = 0; g < 6; g++) expect(match(['hard', 'hard', 'hard', 'hard'], g).over).toBe(true);
  });
  it('normal beats easy', () => expect(wins(['normal', 'easy'], 40)).toBeGreaterThan(30));
  it('hard beats a table of normal bots more often than its share', () => {
    // About 44 of 100; 25 would be its share
    expect(wins(['hard', 'normal', 'normal', 'normal'], 100)).toBeGreaterThan(32);
  });
});
