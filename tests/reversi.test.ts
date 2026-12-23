import { describe, expect, it } from 'vitest';
import game from '../src/games/reversi';
import {
  applyMove,
  countDiscs,
  DEFAULT_SETTINGS,
  init,
  legalMoves,
  parseSettings,
  summary,
  type ReversiState,
} from '../src/games/reversi/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (levels?: [BotLevel, BotLevel]): PlayerInfo[] => [
  { seat: 0, name: 'Black', kind: levels ? 'bot' : 'human', botLevel: levels?.[0] },
  { seat: 1, name: 'White', kind: levels ? 'bot' : 'human', botLevel: levels?.[1] },
];

const emptyBoard = (size: 6 | 8 | 10, overrides: Partial<ReversiState> = {}): ReversiState => {
  const base = init(players(), { ...DEFAULT_SETTINGS, size });
  return { ...base, board: new Array(size * size).fill(-1), ...overrides };
};

async function play(r: MatchRunner): Promise<void> {
  for (let i = 0; i < 4000 && !r.over; i++) await Promise.resolve();
}

describe('reversi engine', () => {
  it.each([6, 8, 10] as const)('initializes %ix%i board with standard 4-disc center and 4 legal moves', (size) => {
    const s = init(players(), { size, showHints: true });
    const m = size / 2;
    expect(s.board[(m - 1) * size + (m - 1)]).toBe(1);
    expect(s.board[(m - 1) * size + m]).toBe(0);
    expect(s.board[m * size + (m - 1)]).toBe(0);
    expect(s.board[m * size + m]).toBe(1);
    expect(countDiscs(s.board)).toEqual([2, 2]);
    expect(s.turn).toBe(0);
    expect(legalMoves(s.board, size, 0).length).toBe(4);
  });

  it('flips discs along single and multiple lines in outward order', () => {
    // 6x6 custom setup: Black at (0,0) and (2,4), White along row 0 (1,0),(2,0) and col 2 (2,1),(2,2),(2,3) -> play (3,0)?
    // Let's place Black at (0,0) and (3,3), White at (1,0),(2,0) and (3,1),(3,2). Playing (3,0) flips both lines!
    const size = 6;
    const s = emptyBoard(size);
    const b = s.board.slice();
    b[0 * size + 0] = 0;
    b[0 * size + 1] = 1;
    b[0 * size + 2] = 1;
    b[3 * size + 3] = 0;
    b[1 * size + 3] = 1;
    b[2 * size + 3] = 1;

    const next = applyMove({ ...s, board: b }, 0, { t: 'move', col: 3, row: 0 })!;
    expect(next).not.toBeNull();
    expect(next.board[0 * size + 3]).toBe(0);
    expect(next.board[0 * size + 2]).toBe(0);
    expect(next.board[0 * size + 1]).toBe(0);
    expect(next.board[1 * size + 3]).toBe(0);
    expect(next.board[2 * size + 3]).toBe(0);
    // Lines ordered from placed disc (3,0) outward
    expect(next.lastMove!.lines).toEqual([
      [0 * size + 2, 0 * size + 1],
      [1 * size + 3, 2 * size + 3],
    ]);
    expect(countDiscs(next.board)).toEqual([7, 0]);
    expect(next.over).toBe(true); // White has no discs or moves, Black has no moves
  });

  it('auto-passes when opponent has no legal move and shows "No moves, pass"', () => {
    // 6x6: Black at (0,0), White at (1,0) and (3,0), Black at (4,0), Black also at (1,2) with White at (1,1)?
    // Simpler: Black plays (2,0) flipping (1,0).
    // Row 0: [B, W, ., W, W, .] -> wait: if Row 0 = [B(0), W(1), .(2), B(3), .(4), .(5)], and (0,1)=B, (1,1)=W:
    // Wait: if Black plays (2,0): flips (1,0) to B. Then Row 0 is [B, B, B, B, ., .].
    // Let's put White at (5,5) isolated or White at (4,0) with Black at (3,0) and White at (5,0)? No, if White is at (4,0), Black at (3,0), White can't move if (2,0) is B.
    // Let's construct: Row 0 = [B(0), W(1), .(2), .(3), .(4), .(5)], Row 1 = [.(0), .(1), .(2), B(3), W(4), .(5)].
    // Black plays (2,0): flips (1,0). Now board has B at (0,0),(1,0),(2,0),(3,1) and W at (4,1).
    // White has ONLY (4,1), adjacent to B at (3,1), so White can play (2,1)!
    // Instead put White at (0,5) isolated? No, put White at (4,0) and Black at (5,0)? Then White has NO moves if (3,0) is empty and (2,0) is B!
    // Check: Row 0 = [B(0), W(1), .(2), .(3), W(4), B(5)]? No, then (2,0) isn't adjacent to W(4), wait: White at (4,0) with B at (5,0) lets White play (3,0)? No, White needs to bracket B! So B at (4,0), W at (5,0) lets White play (3,0).
    // Instead: Row 0 = [B(0), W(1), .(2), B(3), B(4), .(5)]. Wait: if W has NO discs left after (2,0), then Black has no moves either!
    // To have White alive AND have 0 moves while Black HAS a move:
    // Put White at (1,0) and (5,5), and put Black at (0,0), (4,4), and (5,3) with White at (5,4)?
    // Wait: if White is at (5,4) and Black is at (5,3), then White can't move at (5,5) unless Black is at (5,5), wait: if (5,5) is empty, Black CAN play (5,5) flipping (5,4) if Black is at (5,3)? No, Black is at (5,3), White at (5,4), (5,5) empty -> Black can play (5,5)! Meanwhile White at (5,4) needs an empty square adjacent to Black (5,3), i.e. (5,2), (4,2), (4,3), (4,4)! If all those are occupied or don't bracket Black back to White:
    // Easiest: Row 0 = [B(0), W(1), .(2), B(3), W(4), .(5)]? No, White could play (2,0) if B at (3,0) and W at (4,0).
    // What about: Row 0 = [B(0), W(1), .(2)], Row 5 = [B(0,5), B(1,5), W(2,5)] -> White at (2,5) has B to its left (1,5) and empty (3,5)... Wait: W at (2,5) with B(1,5), B(0,5) cannot move at (3,5)!
    // And Black at (0,5),(1,5) with W(2,5) CAN play (3,5)!
    const size = 6;
    const s = emptyBoard(size);
    const b = s.board.slice();
    // Move (2,0) flips (1,0)
    b[0 * size + 0] = 0;
    b[0 * size + 1] = 1;
    // Also on row 5: B(0,5), B(1,5), W(2,5) -> White has NO legal moves anywhere after (2,0) flips (1,0), while Black can play (3,5)!
    b[5 * size + 0] = 0;
    b[5 * size + 1] = 0;
    b[5 * size + 2] = 1;

    const next = applyMove({ ...s, board: b }, 0, { t: 'move', col: 2, row: 0 })!;
    expect(next.over).toBe(false);
    expect(next.turn).toBe(0); // Black goes again!
    expect(next.lastMove!.passedBy).toBe(1);
    const sum = summary(next);
    expect(sum.toAct).toEqual([0]);
    expect(sum.status).toContain('No moves, pass');
  });

  it('ends game when neither player can move and detects ties', () => {
    const size = 6;
    const s = emptyBoard(size);
    const b = s.board.slice();
    // 2 Black, 2 White after Black plays (2,0) flipping (1,0) -> wait: if 1 flip makes all W? No, keep 1 extra W isolated on (5,5) and B on (5,4)? Wait if B(5,4) and W(5,5) and (5,3) empty, White could play (5,3)!
    // Make a tie: Row 0 = [B(0), W(1), .(2)], Row 5 = [W(0,5), W(1,5), W(2,5)] -> after Black plays (2,0), B has 3 ((0,0),(1,0),(2,0)) and W has 3 ((0,5),(1,5),(2,5)), neither has moves!
    b[0 * size + 0] = 0;
    b[0 * size + 1] = 1;
    b[5 * size + 0] = 1;
    b[5 * size + 1] = 1;
    b[5 * size + 2] = 1;

    const next = applyMove({ ...s, board: b }, 0, { t: 'move', col: 2, row: 0 })!;
    expect(next.over).toBe(true);
    expect(countDiscs(next.board)).toEqual([3, 3]);
    const sum = summary(next);
    expect(sum.toAct).toEqual([]);
    expect(sum.outcome).toEqual({ winners: [], text: 'Tied at 3 discs each' });
  });

  it('rejects out-of-turn, occupied, zero-flip, out-of-bounds, post-game, and malformed actions', () => {
    const s = init(players(), DEFAULT_SETTINGS);
    expect(game.engine.apply(s, 1, { t: 'move', col: 2, row: 3 }, 0)).toBeNull(); // wrong turn
    expect(game.engine.apply(s, 0, { t: 'move', col: 3, row: 3 }, 0)).toBeNull(); // occupied
    expect(game.engine.apply(s, 0, { t: 'move', col: 0, row: 0 }, 0)).toBeNull(); // 0 flips
    expect(game.engine.apply(s, 0, { t: 'move', col: 8, row: 0 }, 0)).toBeNull(); // out of bounds
    expect(game.engine.apply({ ...s, over: true }, 0, { t: 'move', col: 2, row: 3 }, 0)).toBeNull();

    expect(game.engine.parseAction({ t: 'move', col: 2, row: 3 })).toEqual({ t: 'move', col: 2, row: 3 });
    expect(game.engine.parseAction({ t: 'move', col: -1, row: 3 })).toBeNull();
    expect(game.engine.parseAction({ t: 'roll' })).toBeNull();
    expect(game.engine.parseAction(null)).toBeNull();
  });

  it('parseSettings clamps invalid values safely', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ size: 7, showHints: 'yes' })).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ size: 10, showHints: false })).toEqual({ size: 10, showHints: false });
  });

  it('parseView round-trips valid views and rejects corrupted payloads', () => {
    const s = applyMove(init(players(), DEFAULT_SETTINGS), 0, { t: 'move', col: 2, row: 3 })!;
    const v = game.engine.view(s, 0);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);

    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView({ ...v, size: 7 })).toBeNull();
    expect(game.engine.parseView({ ...v, board: [0, 1] })).toBeNull();
    expect(game.engine.parseView({ ...v, board: v.board.map((_, i) => (i === 0 ? 2 : v.board[i]!)) })).toBeNull();
    expect(game.engine.parseView({ ...v, turn: 2 })).toBeNull();
    expect(game.engine.parseView({ ...v, settings: { size: 6, showHints: true } })).toBeNull();
    expect(game.engine.parseView({ ...v, lastMove: { ...v.lastMove!, lines: [] } })).toBeNull();
  });

  it.each([6, 8, 10] as const)('bots finish a %ix%i game via MatchRunner', async (size) => {
    const r = new MatchRunner(game, players(['easy', 'normal']), { size, showHints: true }, { manual: true });
    await play(r);
    expect(r.over).toBe(true);
    const sum = r.summary();
    expect(sum.outcome).not.toBeNull();
    r.stop();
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
});
