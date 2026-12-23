import { describe, expect, it } from 'vitest';
import game from '../src/games/connect-four';
import {
  applyDrop,
  DEFAULT_SETTINGS,
  init,
  parseSettings,
  summary,
  type ConnectFourSettings,
  type ConnectFourState,
} from '../src/games/connect-four/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (levels?: [BotLevel, BotLevel]): PlayerInfo[] => [
  { seat: 0, name: 'Red', kind: levels ? 'bot' : 'human', botLevel: levels?.[0] },
  { seat: 1, name: 'Yellow', kind: levels ? 'bot' : 'human', botLevel: levels?.[1] },
];

async function play(r: MatchRunner): Promise<void> {
  for (let i = 0; i < 4000 && !r.over; i++) await Promise.resolve();
}

describe('connect-four engine', () => {
  it('drops discs to the lowest empty row and detects horizontal, vertical, and diagonal wins', () => {
    // Vertical win for Red in col 0
    let s = init(players(), DEFAULT_SETTINGS);
    for (let i = 0; i < 3; i++) {
      s = applyDrop(s, 0, { t: 'drop', col: 0 })!;
      s = applyDrop(s, 1, { t: 'drop', col: 1 })!;
    }
    s = applyDrop(s, 0, { t: 'drop', col: 0 })!;
    expect(s.over).toBe(true);
    expect(s.winner).toBe(0);
    expect(s.winLine).toEqual([2 * 7 + 0, 3 * 7 + 0, 4 * 7 + 0, 5 * 7 + 0]);

    // Horizontal win for Yellow in bottom row (cols 2,3,4,5)
    let sh = init(players(), DEFAULT_SETTINGS);
    sh = applyDrop(sh, 0, { t: 'drop', col: 0 })!;
    sh = applyDrop(sh, 1, { t: 'drop', col: 2 })!;
    sh = applyDrop(sh, 0, { t: 'drop', col: 0 })!;
    sh = applyDrop(sh, 1, { t: 'drop', col: 3 })!;
    sh = applyDrop(sh, 0, { t: 'drop', col: 1 })!;
    sh = applyDrop(sh, 1, { t: 'drop', col: 4 })!;
    sh = applyDrop(sh, 0, { t: 'drop', col: 1 })!;
    sh = applyDrop(sh, 1, { t: 'drop', col: 5 })!;
    expect(sh.over).toBe(true);
    expect(sh.winner).toBe(1);
    expect(sh.winLine).toEqual([5 * 7 + 2, 5 * 7 + 3, 5 * 7 + 4, 5 * 7 + 5]);

    // Diagonal win (bottom-left to top-right: (0,5),(1,4),(2,3),(3,2))
    const sdBase = init(players(), DEFAULT_SETTINGS);
    const b = sdBase.board.slice();
    // Pre-fill support for cols 1, 2, 3
    b[5 * 7 + 1] = 1;
    b[5 * 7 + 2] = 1;
    b[4 * 7 + 2] = 1;
    b[5 * 7 + 3] = 1;
    b[4 * 7 + 3] = 1;
    b[3 * 7 + 3] = 1;
    // Place Red at (0,5), (1,4), (2,3)
    b[5 * 7 + 0] = 0;
    b[4 * 7 + 1] = 0;
    b[3 * 7 + 2] = 0;
    const sd: ConnectFourState = { ...sdBase, board: b, moves: 9 };
    const sdWin = applyDrop(sd, 0, { t: 'drop', col: 3 })!;
    expect(sdWin.over).toBe(true);
    expect(sdWin.winner).toBe(0);
    expect(sdWin.winLine).toEqual([5 * 7 + 0, 4 * 7 + 1, 3 * 7 + 2, 2 * 7 + 3]);
  });

  it('supports 8x7 and 9x7 boards with Connect 5', () => {
    let s = init(players(), { size: '9x7', connect: 5 });
    expect(s.cols).toBe(9);
    expect(s.rows).toBe(7);
    expect(s.connect).toBe(5);

    // 4 in a row does NOT win when connect is 5
    for (let c = 0; c < 4; c++) {
      s = applyDrop(s, 0, { t: 'drop', col: c })!;
      s = applyDrop(s, 1, { t: 'drop', col: c })!;
    }
    expect(s.over).toBe(false);
    // 5th in a row wins!
    s = applyDrop(s, 0, { t: 'drop', col: 4 })!;
    expect(s.over).toBe(true);
    expect(s.winner).toBe(0);
    expect(s.winLine!.length).toBe(5);
  });

  it('detects draw when the board fills completely without a winner', () => {
    const base = init(players(), DEFAULT_SETTINGS);
    // Construct a 7x6 board with 41 filled cells and no 4-in-a-row, leaving (6, 0) empty.
    // Standard draw-grid pattern for 7x6: pairs of columns alternating every 2 rows, shifted.
    const pattern = [
      [0, 1, 0, 1, 0, 1, 0],
      [0, 1, 0, 1, 0, 1, 0],
      [1, 0, 1, 0, 1, 0, 1],
      [1, 0, 1, 0, 1, 0, 1],
      [0, 1, 0, 1, 0, 1, 0],
      [0, 1, 0, 1, 0, 1, 0],
    ];
    // Wait: check vertical runs in pattern above: rows 0,1 = 0, rows 2,3 = 1, rows 4,5 = 0 -> max vertical run = 2!
    // Check horizontal runs: alternating 0,1,0,1... -> max horizontal run = 1!
    // Check diagonals: (0,0)=0,(1,1)=1,(2,2)=1,(3,3)=0... -> max diagonal run = 2!
    const board = new Array<number>(42);
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 7; c++) {
        board[r * 7 + c] = pattern[r]![c]!;
      }
    }
    // Leave top cell (col 6, row 0) empty for Yellow (seat 1) to drop as move 42
    board[0 * 7 + 6] = -1;
    const preDraw: ConnectFourState = { ...base, board, turn: 1, moves: 41 };
    const after = applyDrop(preDraw, 1, { t: 'drop', col: 6 })!;
    expect(after.over).toBe(true);
    expect(after.winner).toBeNull();
    expect(after.winLine).toBeNull();
    const sum = summary(after);
    expect(sum.toAct).toEqual([]);
    expect(sum.outcome).toEqual({ winners: [], text: 'No four in a row. The cabinet is full.' });
  });

  it('rejects out-of-turn, full-column, out-of-bounds, post-game, and malformed actions', () => {
    let s = init(players(), DEFAULT_SETTINGS);
    expect(game.engine.apply(s, 1, { t: 'drop', col: 3 }, 0)).toBeNull();
    expect(game.engine.apply(s, 0, { t: 'drop', col: -1 }, 0)).toBeNull();
    expect(game.engine.apply(s, 0, { t: 'drop', col: 7 }, 0)).toBeNull();

    // Fill column 0 (6 rows) alternating so nobody wins
    for (let r = 0; r < 6; r++) {
      s = applyDrop(s, s.turn, { t: 'drop', col: 0 })!;
    }
    expect(s.over).toBe(false);
    expect(applyDrop(s, s.turn, { t: 'drop', col: 0 })).toBeNull(); // full column
    expect(applyDrop({ ...s, over: true }, s.turn, { t: 'drop', col: 3 })).toBeNull();

    expect(game.engine.parseAction({ t: 'drop', col: 4 })).toEqual({ t: 'drop', col: 4 });
    expect(game.engine.parseAction({ t: 'drop', col: 9 })).toBeNull();
    expect(game.engine.parseAction({ t: 'move', col: 4 })).toBeNull();
    expect(game.engine.parseAction(null)).toBeNull();
  });

  it('parseSettings clamps invalid values and enforces connect=4 on 7x6', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ size: '7x6', connect: 5 })).toEqual({ size: '7x6', connect: 4 });
    expect(parseSettings({ size: '8x7', connect: 5 })).toEqual({ size: '8x7', connect: 5 });
    expect(parseSettings({ size: '10x10', connect: 9 })).toEqual(DEFAULT_SETTINGS);
  });

  it('parseView round-trips valid views and rejects corrupted payloads', () => {
    const s = applyDrop(init(players(), { size: '8x7', connect: 5 }), 0, { t: 'drop', col: 3 })!;
    const v = game.engine.view(s, 0);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);

    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView({ ...v, cols: 7 })).toBeNull();
    expect(game.engine.parseView({ ...v, connect: 4 })).toBeNull();
    expect(game.engine.parseView({ ...v, board: [0, 1] })).toBeNull();
    expect(game.engine.parseView({ ...v, board: v.board.map((_, i) => (i === 0 ? 3 : v.board[i]!)) })).toBeNull();
    expect(game.engine.parseView({ ...v, winLine: [0, 1] })).toBeNull(); // shorter than connect=5
    expect(game.engine.parseView({ ...v, lastMove: { seat: 0, col: 8, row: 0 } })).toBeNull();
  });

  it.each([
    { size: '7x6', connect: 4 },
    { size: '8x7', connect: 4 },
    { size: '9x7', connect: 5 },
  ] satisfies ConnectFourSettings[])('bots finish a $size (connect $connect) game via MatchRunner', async (st) => {
    const r = new MatchRunner(game, players(['easy', 'normal']), st, { manual: true });
    await play(r);
    expect(r.over).toBe(true);
    expect(r.summary().outcome).not.toBeNull();
    r.stop();
  });

  it('hard bot beats easy bot decisively', () => {
    let hardWins = 0;
    const rng = makeRng(1337);
    for (let g = 0; g < 6; g++) {
      const hardSeat = g % 2;
      let s = init(players(), DEFAULT_SETTINGS);
      while (!s.over) {
        const level: BotLevel = s.turn === hardSeat ? 'hard' : 'easy';
        const act = game.engine.bot(s, s.turn, level, rng, 0)!;
        expect(act).not.toBeNull();
        const next = game.engine.apply(s, s.turn, act, 0);
        expect(next).not.toBeNull();
        s = next!;
      }
      if (s.winner === hardSeat) hardWins++;
    }
    expect(hardWins).toBeGreaterThanOrEqual(5);
  }, 30000);
});
