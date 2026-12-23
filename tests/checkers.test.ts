import { describe, expect, it } from 'vitest';
import game from '../src/games/checkers';
import { botMove } from '../src/games/checkers/bot';
import {
  DEFAULT_SETTINGS,
  apply,
  init,
  parseAction,
  parseSettings,
  parseView,
  summary,
  view,
  type CheckersSettings,
  type CheckersState,
} from '../src/games/checkers/engine';
import {
  boardSize,
  countPieces,
  generateLegalMoves,
  isDarkSquare,
  positionKey,
} from '../src/games/checkers/rules';
import { KING_0, KING_1, MAN_0, MAN_1 } from '../src/games/checkers/types';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (bot0?: BotLevel, bot1?: BotLevel): PlayerInfo[] => [
  { seat: 0, name: 'Red', kind: bot0 ? 'bot' : 'human', botLevel: bot0 },
  { seat: 1, name: 'Black', kind: bot1 ? 'bot' : 'human', botLevel: bot1 },
];

const sq = (r: number, c: number, size: 8 | 10 = 8): number => r * size + c;

function customState(
  pieces: [number, number, number][],
  turn: 0 | 1 = 0,
  stOverrides: Partial<CheckersSettings> = {},
  stateOverrides: Partial<CheckersState> = {},
): CheckersState {
  const settings = parseSettings({ ...DEFAULT_SETTINGS, ...stOverrides });
  const size = boardSize(settings.variant);
  const board = new Array<number>(size * size).fill(0);
  for (const [r, c, p] of pieces) {
    board[sq(r, c, size)] = p;
  }
  const base = init(players(), settings, 1, 0);
  const key = positionKey(board, turn, size);
  return {
    ...base,
    board,
    turn,
    positionCounts: { [key]: 1 },
    ...stateOverrides,
  };
}

async function runMatch(r: MatchRunner, maxSteps = 2000): Promise<void> {
  for (let i = 0; i < maxSteps && !r.over; i++) {
    await Promise.resolve();
  }
}

describe('checkers board & move generation', () => {
  it('initializes English 8x8 with 12 men each on dark squares and 7 opening moves', () => {
    const s = init(players(), { ...DEFAULT_SETTINGS, variant: 'english' }, 42, 0);
    expect(s.size).toBe(8);
    expect(s.board.length).toBe(64);
    expect(countPieces(s.board)).toEqual({ s0: 12, s1: 12, s0Kings: 0, s1Kings: 0 });
    for (let i = 0; i < 64; i++) {
      if (!isDarkSquare(i, 8)) expect(s.board[i]).toBe(0);
    }
    const legal = generateLegalMoves(s.board, 0, 8, s.settings);
    expect(legal.length).toBe(7);
  });

  it('initializes International 10x10 with 20 men each on dark squares and 9 opening moves', () => {
    const s = init(players(), { ...DEFAULT_SETTINGS, variant: 'international' }, 42, 0);
    expect(s.size).toBe(10);
    expect(s.board.length).toBe(100);
    expect(countPieces(s.board)).toEqual({ s0: 20, s1: 20, s0Kings: 0, s1Kings: 0 });
    for (let i = 0; i < 100; i++) {
      if (!isDarkSquare(i, 10)) expect(s.board[i]).toBe(0);
    }
    const legal = generateLegalMoves(s.board, 0, 10, s.settings);
    expect(legal.length).toBe(9);
  });
});

describe('english checkers rules', () => {
  it('allows men to move/capture forward only, and kings in all 4 directions without flying', () => {
    // Red man at (4, 3), Black man at (5, 2) behind it -> Red man cannot step or capture backwards
    const s = customState([
      [4, 3, MAN_0],
      [5, 2, MAN_1],
    ]);
    const legal = generateLegalMoves(s.board, 0, 8, s.settings);
    expect(legal.map((m) => m.path)).toEqual([
      [sq(4, 3), sq(3, 2)],
      [sq(4, 3), sq(3, 4)],
    ]);

    // English king moves 1 step in 4 directions (no flying)
    const ks = customState([
      [4, 3, KING_0],
      [0, 1, MAN_1],
    ]);
    const kLegal = generateLegalMoves(ks.board, 0, 8, ks.settings);
    expect(kLegal.length).toBe(4);
    expect(kLegal.every((m) => m.path.length === 2)).toBe(true);
    expect(kLegal.map((m) => m.path[1]).sort((a, b) => a - b)).toEqual([
      sq(3, 2),
      sq(3, 4),
      sq(5, 2),
      sq(5, 4),
    ]);
  });

  it('enforces forced capture when on and allows optional quiet moves when off', () => {
    const pieces: [number, number, number][] = [
      [5, 2, MAN_0],
      [4, 3, MAN_1], // capturable by (5,2) -> (3,4)
      [6, 1, MAN_0], // quiet move (6,1) -> (5,0)
    ];

    const forced = customState(pieces, 0, { forcedCapture: true });
    expect(apply(forced, 0, { t: 'move', path: [sq(6, 1), sq(5, 0)] }, 0)).toBeNull();
    const afterCap = apply(forced, 0, { t: 'move', path: [sq(5, 2), sq(3, 4)] }, 0);
    expect(afterCap).not.toBeNull();
    expect(afterCap!.board[sq(4, 3)]).toBe(0);
    expect(afterCap!.lastMove?.captured).toEqual([sq(4, 3)]);

    const optional = customState(pieces, 0, { forcedCapture: false });
    const afterQuiet = apply(optional, 0, { t: 'move', path: [sq(6, 1), sq(5, 0)] }, 0);
    expect(afterQuiet).not.toBeNull();
    expect(afterQuiet!.lastMove?.captured).toEqual([]);
  });

  it('requires full multi-jump chains and rejects partial stops', () => {
    const s = customState([
      [6, 1, MAN_0],
      [5, 2, MAN_1],
      [3, 4, MAN_1],
      [1, 0, MAN_1], // keep game alive after double jump
    ]);

    // Stopping halfway at (4,3) is illegal
    expect(apply(s, 0, { t: 'move', path: [sq(6, 1), sq(4, 3)] }, 0)).toBeNull();

    // Full double jump (6,1) -> (4,3) -> (2,5)
    const next = apply(s, 0, { t: 'move', path: [sq(6, 1), sq(4, 3), sq(2, 5)] }, 0);
    expect(next).not.toBeNull();
    expect(next!.board[sq(5, 2)]).toBe(0);
    expect(next!.board[sq(3, 4)]).toBe(0);
    expect(next!.board[sq(2, 5)]).toBe(MAN_0);
    expect(next!.lastMove?.captured).toEqual([sq(5, 2), sq(3, 4)]);
  });

  it('crowns men on far row and ends English multi-jump immediately upon crowning', () => {
    // Red man at (2,1) jumps (1,2) -> lands on (0,3) far row.
    // Even though (1,4) has a Black man behind it, English rules stop and crown at (0,3)!
    const s = customState([
      [2, 1, MAN_0],
      [1, 2, MAN_1],
      [1, 4, MAN_1],
      [4, 1, MAN_1],
    ]);

    const legal = generateLegalMoves(s.board, 0, 8, s.settings);
    expect(legal.length).toBe(1);
    expect(legal[0]!.path).toEqual([sq(2, 1), sq(0, 3)]);
    expect(legal[0]!.promoted).toBe(true);

    const next = apply(s, 0, { t: 'move', path: [sq(2, 1), sq(0, 3)] }, 0)!;
    expect(next.board[sq(0, 3)]).toBe(KING_0);
    expect(next.lastMove?.promoted).toBe(true);
    expect(next.board[sq(1, 4)]).toBe(MAN_1); // untouched!
  });

  it('allows an English king to complete a 4-jump diamond loop back to its start square', () => {
    const s = customState([
      [4, 3, KING_0],
      [3, 4, MAN_1],
      [1, 4, MAN_1],
      [1, 2, MAN_1],
      [3, 2, MAN_1],
      [7, 0, MAN_1], // keep game alive
    ]);
    const loopPath = [sq(4, 3), sq(2, 5), sq(0, 3), sq(2, 1), sq(4, 3)];
    const next = apply(s, 0, { t: 'move', path: loopPath }, 0)!;
    expect(next).not.toBeNull();
    expect(next.board[sq(4, 3)]).toBe(KING_0);
    expect(next.lastMove?.captured.length).toBe(4);
  });
});

describe('international draughts (10x10) rules', () => {
  it('allows men to capture backwards', () => {
    const s = customState(
      [
        [4, 3, MAN_0],
        [5, 4, MAN_1], // behind Red man!
        [1, 0, MAN_1],
      ],
      0,
      { variant: 'international' },
    );
    const next = apply(s, 0, { t: 'move', path: [sq(4, 3, 10), sq(6, 5, 10)] }, 0);
    expect(next).not.toBeNull();
    expect(next!.board[sq(5, 4, 10)]).toBe(0);
    expect(next!.board[sq(6, 5, 10)]).toBe(MAN_0);
  });

  it('supports flying kings for quiet slides and long-range captures', () => {
    // King at (8, 1) slides diagonally across empty squares to (4, 5)
    const sQuiet = customState(
      [
        [8, 1, KING_0],
        [1, 0, MAN_1],
      ],
      0,
      { variant: 'international' },
    );
    const quiet = apply(sQuiet, 0, { t: 'move', path: [sq(8, 1, 10), sq(4, 5, 10)] }, 0);
    expect(quiet).not.toBeNull();
    expect(quiet!.board[sq(4, 5, 10)]).toBe(KING_0);

    // Flying king at (8, 1) jumps distant enemy at (5, 4) and can land on (4, 5), (3, 6), (2, 7), (1, 8), (0, 9)
    const sCap = customState(
      [
        [8, 1, KING_0],
        [5, 4, MAN_1],
        [1, 0, MAN_1],
      ],
      0,
      { variant: 'international' },
    );
    const legal = generateLegalMoves(sCap.board, 0, 10, sCap.settings);
    expect(legal.length).toBe(5);
    const longLanding = apply(sCap, 0, { t: 'move', path: [sq(8, 1, 10), sq(1, 8, 10)] }, 0);
    expect(longLanding).not.toBeNull();
    expect(longLanding!.board[sq(5, 4, 10)]).toBe(0);
    expect(longLanding!.board[sq(1, 8, 10)]).toBe(KING_0);
  });

  it('enforces the majority capture rule (must take maximum number of pieces)', () => {
    // Piece A at (6, 1) can capture 1 piece at (5, 2) -> (4, 3).
    // Piece B at (7, 6) can capture 2 pieces: (6, 7) -> (5, 8) -> (4, 7).
    const s = customState(
      [
        [6, 1, MAN_0],
        [5, 2, MAN_1],
        [7, 6, MAN_0],
        [6, 7, MAN_1],
        [4, 7, MAN_1],
        [1, 0, MAN_1],
      ],
      0,
      { variant: 'international' },
    );

    const legal = generateLegalMoves(s.board, 0, 10, s.settings);
    expect(legal.length).toBe(1);
    expect(legal[0]!.path).toEqual([sq(7, 6, 10), sq(5, 8, 10), sq(3, 6, 10)]);
    expect(legal[0]!.captured.length).toBe(2);

    // The 1-piece capture must be rejected
    expect(apply(s, 0, { t: 'move', path: [sq(6, 1, 10), sq(4, 3, 10)] }, 0)).toBeNull();
  });

  it('does not crown a man passing through the far row mid-jump (only crowns if ending there)', () => {
    // Red man at (2, 1) jumps (1, 2) -> (0, 3) [promo row!] and continues backwards over (1, 4) -> (2, 5).
    // Under International rules, it must continue jumping and remain a MAN (not crowned).
    const s = customState(
      [
        [2, 1, MAN_0],
        [1, 2, MAN_1],
        [1, 4, MAN_1],
        [4, 1, MAN_1],
      ],
      0,
      { variant: 'international' },
    );
    const legal = generateLegalMoves(s.board, 0, 10, s.settings);
    expect(legal.length).toBe(1);
    expect(legal[0]!.path).toEqual([sq(2, 1, 10), sq(0, 3, 10), sq(2, 5, 10)]);
    expect(legal[0]!.promoted).toBe(false);

    const next = apply(s, 0, { t: 'move', path: legal[0]!.path }, 0)!;
    expect(next.board[sq(2, 5, 10)]).toBe(MAN_0);
    expect(next.lastMove?.promoted).toBe(false);
  });

  it('prevents flying kings from passing over already-captured pieces during a multi-jump (Turkish strike)', () => {
    // Flying king at (7, 2) jumps (5, 4) to (4, 5), then captures (3, 6) to (2, 7),
    // and CANNOT jump back over already-captured (5, 4) along the same diagonal!
    const s = customState(
      [
        [7, 2, KING_0],
        [5, 4, MAN_1],
        [3, 6, MAN_1],
        [1, 0, MAN_1],
      ],
      0,
      { variant: 'international' },
    );
    const legal = generateLegalMoves(s.board, 0, 10, s.settings);
    // All legal paths must capture at most 2 pieces, never re-capturing (5,4)
    expect(legal.every((m) => m.captured.length <= 2)).toBe(true);
    expect(legal.every((m) => new Set(m.captured).size === m.captured.length)).toBe(true);
  });
});

describe('win conditions, draws, immutability, and validation', () => {
  it('wins when opponent has no pieces left or no legal moves left', () => {
    // No pieces left
    const sNoPieces = customState([
      [4, 3, MAN_0],
      [3, 4, MAN_1],
    ]);
    const won1 = apply(sNoPieces, 0, { t: 'move', path: [sq(4, 3), sq(2, 5)] }, 0)!;
    expect(won1.over).toBe(true);
    expect(won1.winner).toBe(0);
    expect(won1.endReason).toBe('no-pieces');

    // No legal moves left: Black man at (5, 0) blocked at (6, 1) by Red king and (7, 2) by Red man moving in
    const sTrap = customState([
      [5, 0, MAN_1],
      [6, 1, KING_0],
      [6, 3, KING_0], // moves to (7, 2), blocking Black's jump over (6, 1)
    ]);
    const won2 = apply(sTrap, 0, { t: 'move', path: [sq(6, 3), sq(7, 2)] }, 0)!;
    expect(won2.over).toBe(true);
    expect(won2.winner).toBe(0);
    expect(won2.endReason).toBe('no-moves');
  });

  it('counts quiet moves by each side and resets counter on capture or promotion', () => {
    // drawAfter: 10 (clamped minimum)
    let s = customState(
      [
        [5, 0, KING_0],
        [1, 6, KING_1],
      ],
      0,
      { drawAfter: 10 },
      { noProgress: 10 }, // five quiet moves each already
    );

    // Make 9 non-progress king moves (using non-repeating squares)
    const seq: [number, [number, number], [number, number]][] = [
      [0, [5, 0], [6, 1]],
      [1, [1, 6], [0, 5]],
      [0, [6, 1], [7, 2]],
      [1, [0, 5], [1, 4]],
      [0, [7, 2], [6, 3]],
      [1, [1, 4], [2, 3]],
      [0, [6, 3], [5, 4]],
      [1, [2, 3], [3, 2]],
      [0, [5, 4], [4, 5]],
    ];
    for (const [seat, from, to] of seq) {
      s = apply(s, seat, { t: 'move', path: [sq(from[0], from[1]), sq(to[0], to[1])] }, 0)!;
      expect(s.over).toBe(false);
    }
    expect(s.noProgress).toBe(19);

    // The 20th single move is the 10th by each side: draw
    s = apply(s, 1, { t: 'move', path: [sq(3, 2), sq(2, 1)] }, 0)!;
    expect(s.over).toBe(true);
    expect(s.winner).toBeNull();
    expect(s.endReason).toBe('no-progress');

    // Win takes priority over no-progress draw on the drawAfter-th ply
    const sWinOn10 = customState(
      [
        [5, 0, MAN_1],
        [6, 1, KING_0],
        [6, 3, KING_0],
      ],
      0,
      { drawAfter: 10 },
      { noProgress: 19 },
    );
    const wonOn10 = apply(sWinOn10, 0, { t: 'move', path: [sq(6, 3), sq(7, 2)] }, 0)!;
    expect(wonOn10.over).toBe(true);
    expect(wonOn10.winner).toBe(0);
    expect(wonOn10.endReason).toBe('no-moves');

    // Promotion resets noProgress to 0
    const sPromo = customState(
      [
        [1, 2, MAN_0],
        [6, 5, KING_1],
      ],
      0,
      { drawAfter: 10 },
      { noProgress: 19 },
    );
    const afterPromo = apply(sPromo, 0, { t: 'move', path: [sq(1, 2), sq(0, 3)] }, 0)!;
    expect(afterPromo.over).toBe(false);
    expect(afterPromo.noProgress).toBe(0);
  });

  it('restarts the draw count when a man moves, and keeps counting king moves', () => {
    const at = () => customState([[5, 0, MAN_0], [7, 6, KING_0], [0, 1, KING_1]], 0, { drawAfter: 10 }, { noProgress: 19 });
    const man = apply(at(), 0, { t: 'move', path: [sq(5, 0), sq(4, 1)] }, 0)!;
    expect(man.over).toBe(false);
    expect(man.noProgress).toBe(0);
    const king = apply(at(), 0, { t: 'move', path: [sq(7, 6), sq(6, 5)] }, 0)!;
    expect(king.endReason).toBe('no-progress');
    expect(game.engine.summary(game.engine.view(king, null)).outcome!.text).toContain('10 moves each');
  });

  it('writes moves in draughts notation and rejects a bad list from the network', () => {
    let s = init(players(), DEFAULT_SETTINGS, 1, 0);
    s = apply(s, 0, { t: 'move', path: [sq(5, 2), sq(4, 3)] }, 0)!;
    expect(s.log).toEqual(['22-18']);
    const v = JSON.parse(JSON.stringify(game.engine.view(s, null)));
    expect(game.engine.parseView(v)).not.toBeNull();
    expect(game.engine.parseView({ ...v, log: ['<b>'] })).toBeNull();
    expect(game.engine.parseView({ ...v, log: undefined })).toBeNull();
  });

  it('draws on threefold repetition', () => {
    let s = customState(
      [
        [5, 2, KING_0],
        [2, 3, KING_1],
      ],
      0,
      { drawAfter: 40 },
    );
    const cycle = () => {
      s = apply(s, 0, { t: 'move', path: [sq(5, 2), sq(4, 3)] }, 0)!;
      s = apply(s, 1, { t: 'move', path: [sq(2, 3), sq(1, 2)] }, 0)!;
      s = apply(s, 0, { t: 'move', path: [sq(4, 3), sq(5, 2)] }, 0)!;
      s = apply(s, 1, { t: 'move', path: [sq(1, 2), sq(2, 3)] }, 0)!;
    };
    cycle(); // 2nd occurrence of starting position
    expect(s.over).toBe(false);
    cycle(); // 3rd occurrence -> repetition draw!
    expect(s.over).toBe(true);
    expect(s.winner).toBeNull();
    expect(s.endReason).toBe('repetition');
  });

  it('rejects out-of-turn, post-game, and malformed actions without mutating state', () => {
    const s = init(players(), DEFAULT_SETTINGS, 7, 0);
    const snapshot = JSON.stringify(s);

    expect(apply(s, 1, { t: 'move', path: [sq(2, 1), sq(3, 0)] }, 0)).toBeNull();
    expect(apply(s, 0, { t: 'move', path: [sq(5, 0), sq(5, 0)] }, 0)).toBeNull();
    expect(apply(s, 0, { t: 'move', path: [sq(5, 1), sq(4, 2)] }, 0)).toBeNull();
    expect(apply({ ...s, over: true }, 0, { t: 'move', path: [sq(5, 0), sq(4, 1)] }, 0)).toBeNull();
    expect(JSON.stringify(s)).toBe(snapshot);

    expect(parseAction({ t: 'move', path: [40, 33] })).toEqual({ t: 'move', path: [40, 33] });
    expect(parseAction({ t: 'move', path: [40] })).toBeNull();
    expect(parseAction({ t: 'move', path: [40, 100] })).toBeNull();
    expect(parseAction({ t: 'roll' })).toBeNull();
    expect(parseAction(null)).toBeNull();
  });

  it('parseSettings clamps and falls back safely', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ variant: 'bogus', forcedCapture: 'yes', drawAfter: 5 })).toEqual({
      variant: 'english',
      forcedCapture: true,
      drawAfter: 10,
    });
    expect(parseSettings({ variant: 'international', forcedCapture: false, drawAfter: 999 })).toEqual({
      variant: 'international',
      forcedCapture: false,
      drawAfter: 200,
    });
  });

  it('parseView round-trips valid views and rejects corrupted payloads', () => {
    const s0 = init(players(), { variant: 'international', forcedCapture: true, drawAfter: 40 }, 1, 0);
    const legal = generateLegalMoves(s0.board, 0, 10, s0.settings);
    const s1 = apply(s0, 0, { t: 'move', path: legal[0]!.path }, 0)!;
    const v = view(s1);
    const roundTripped = parseView(JSON.parse(JSON.stringify(v)));
    expect(roundTripped).toEqual(v);

    expect(parseView(null)).toBeNull();
    expect(parseView({ ...v, size: 8 })).toBeNull(); // mismatches variant 'international'
    expect(parseView({ ...v, board: [0] })).toBeNull();
    const lightSqBoard = v.board.slice();
    lightSqBoard[0] = MAN_0; // (0,0) is a light square!
    expect(parseView({ ...v, board: lightSqBoard })).toBeNull();
    expect(parseView({ ...v, turn: 2 })).toBeNull();
    expect(parseView({ ...v, over: true, endReason: null })).toBeNull();
    expect(parseView({ ...v, lastMove: { ...v.lastMove!, path: [0, 1] } })).toBeNull(); // 0 is light square

    const sum = summary(v);
    expect(sum.toAct).toEqual([1]);
    expect(sum.scores).toEqual([0, 0]);
    expect(sum.outcome).toBeNull();
  });
});

describe('checkers bots & MatchRunner', () => {
  it('easy bot prefers captures ~50% when captures are optional', () => {
    const s = customState(
      [
        [5, 2, MAN_0],
        [4, 3, MAN_1],
        [6, 1, MAN_0],
      ],
      0,
      { forcedCapture: false },
    );
    const rng = makeRng(123);
    let capCount = 0;
    const trials = 120;
    for (let i = 0; i < trials; i++) {
      const a = botMove(s, 0, 'easy', rng, 0)!;
      expect(apply(s, 0, a, 0)).not.toBeNull();
      if (a.path[0] === sq(5, 2) && a.path[1] === sq(3, 4)) capCount++;
    }
    expect(capCount).toBeGreaterThan(25);
    expect(capCount).toBeLessThan(115);
  });

  it('bot-vs-bot English 8x8 game finishes cleanly via MatchRunner', async () => {
    const r = new MatchRunner(game, players('normal', 'easy'), { variant: 'english', drawAfter: 40 }, { manual: true });
    await runMatch(r);
    expect(r.over).toBe(true);
    expect(r.summary().outcome).not.toBeNull();
    r.stop();
  });

  it('bot-vs-bot International 10x10 game finishes cleanly via MatchRunner', async () => {
    const r = new MatchRunner(
      game,
      players('normal', 'easy'),
      { variant: 'international', drawAfter: 30 },
      { manual: true },
    );
    await runMatch(r);
    expect(r.over).toBe(true);
    expect(r.summary().outcome).not.toBeNull();
    r.stop();
  });

  it('hard bot beats easy bot in a seeded match', () => {
    let hardPoints = 0;
    let easyPoints = 0;

    // 4 seeded games (2 as Red, 2 as Black) with reduced time budget for fast unit tests
    for (let gIdx = 0; gIdx < 4; gIdx++) {
      const hardSeat: 0 | 1 = gIdx % 2 === 0 ? 0 : 1;
      const p = hardSeat === 0 ? players('hard', 'easy') : players('easy', 'hard');
      let s = init(p, { variant: 'english', forcedCapture: true, drawAfter: 40 }, 200 + gIdx, 0);
      const rng = makeRng(900 + gIdx);

      for (let ply = 0; ply < 160 && !s.over; ply++) {
        const level = p[s.turn]!.botLevel!;
        const cfg = level === 'hard' ? { maxDepth: 6, maxTimeMs: 120 } : undefined;
        const act = botMove(s, s.turn, level, rng, ply * 100, cfg);
        expect(act).not.toBeNull();
        const next = apply(s, s.turn, act!, ply * 100);
        expect(next).not.toBeNull();
        s = next!;
      }

      if (s.over) {
        if (s.winner === hardSeat) hardPoints += 1;
        else if (s.winner !== null) easyPoints += 1;
        else {
          hardPoints += 0.5;
          easyPoints += 0.5;
        }
      } else {
        const c = countPieces(s.board);
        const diff = hardSeat === 0 ? c.s0 - c.s1 : c.s1 - c.s0;
        if (diff > 0) hardPoints += 1;
        else if (diff < 0) easyPoints += 1;
        else {
          hardPoints += 0.5;
          easyPoints += 0.5;
        }
      }
    }

    expect(hardPoints).toBeGreaterThan(easyPoints);
  });

  it('hard bot at full ~800ms budget completes cleanly without exceeding time', () => {
    const s = init(players('hard', 'easy'), { variant: 'english', forcedCapture: true, drawAfter: 40 }, 1, 0);
    const t0 = performance.now();
    const act = botMove(s, 0, 'hard', makeRng(7), 0);
    const dt = performance.now() - t0;
    expect(act).not.toBeNull();
    expect(apply(s, 0, act!, 0)).not.toBeNull();
    expect(dt).toBeLessThan(1200);
  });

  it('hard bot beats easy bot in International 10x10 seeded match and GameDef metadata is valid', () => {
    expect(game.id).toBe('checkers');
    expect(game.order).toBe(40);
    expect(game.minPlayers).toBe(2);
    expect(game.maxPlayers).toBe(2);
    expect(game.hiddenInfo).toBe(false);
    expect(game.seatColor?.(0, 2)).not.toBe(game.seatColor?.(1, 2));
    expect(game.settings.summary(DEFAULT_SETTINGS)).toContain('English');
    expect(game.settings.summary({ variant: 'international', forcedCapture: true, drawAfter: 40 })).toContain(
      'International',
    );

    let hardPoints = 0;
    let easyPoints = 0;
    for (let gIdx = 0; gIdx < 2; gIdx++) {
      const hardSeat: 0 | 1 = gIdx % 2 === 0 ? 0 : 1;
      const p = hardSeat === 0 ? players('hard', 'easy') : players('easy', 'hard');
      let s = init(p, { variant: 'international', forcedCapture: true, drawAfter: 40 }, 300 + gIdx, 0);
      const rng = makeRng(1100 + gIdx);

      for (let ply = 0; ply < 140 && !s.over; ply++) {
        const level = p[s.turn]!.botLevel!;
        const cfg = level === 'hard' ? { maxDepth: 5, maxTimeMs: 100 } : undefined;
        const act = botMove(s, s.turn, level, rng, ply * 100, cfg);
        expect(act).not.toBeNull();
        s = apply(s, s.turn, act!, ply * 100)!;
      }

      if (s.over) {
        if (s.winner === hardSeat) hardPoints += 1;
        else if (s.winner !== null) easyPoints += 1;
        else {
          hardPoints += 0.5;
          easyPoints += 0.5;
        }
      } else {
        const c = countPieces(s.board);
        const diff = hardSeat === 0 ? c.s0 - c.s1 : c.s1 - c.s0;
        if (diff > 0) hardPoints += 1;
        else if (diff < 0) easyPoints += 1;
        else {
          hardPoints += 0.5;
          easyPoints += 0.5;
        }
      }
    }
    expect(hardPoints).toBeGreaterThan(easyPoints);
  });
});
