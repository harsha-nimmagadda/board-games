import { describe, expect, it } from 'vitest';
import game from '../src/games/ludo';
import {
  HOME_COLUMNS,
  HOME_GOAL_CELLS,
  progressToCell,
  SAFE_TRACK_SET,
  seatColors,
  STAR_TRACK_INDICES,
  START_TRACK_INDICES,
  TRACK_CELLS,
} from '../src/games/ludo/board';
import {
  AUTO_MOVE_DELAY_MS,
  computeMove,
  DEFAULT_SETTINGS,
  init,
  legalTokens,
  moveToken,
  parseSettings,
  rollDice,
  tick,
  type LudoSettings,
  type LudoState,
} from '../src/games/ludo/engine';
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

function seedForRoll(want: number, start = 1): number {
  for (let s = start; s < start + 10000; s++) {
    if (1 + makeRng(s).int(6) === want) return s;
  }
  throw new Error(`No seed found for roll ${want}`);
}

const stateWith = (overrides: Partial<LudoState>, stOverrides: Partial<LudoSettings> = {}): LudoState => {
  const n = overrides.names?.length ?? overrides.tokens?.length ?? 2;
  const base = init(players(n), { ...DEFAULT_SETTINGS, ...stOverrides }, 42, 0);
  return { ...base, ...overrides };
};

async function play(r: MatchRunner, maxSteps = 20000): Promise<void> {
  for (let i = 0; i < maxSteps && !r.over; i++) await Promise.resolve();
}

describe('ludo board geometry', () => {
  it('has 52 unique shared track cells, 4 home columns of 5, and 4 goal cells', () => {
    expect(TRACK_CELLS.length).toBe(52);
    const seen = new Set(TRACK_CELLS.map((c) => `${c.col},${c.row}`));
    expect(seen.size).toBe(52);
    for (const c of TRACK_CELLS) {
      expect(c.col).toBeGreaterThanOrEqual(0);
      expect(c.col).toBeLessThanOrEqual(14);
      expect(c.row).toBeGreaterThanOrEqual(0);
      expect(c.row).toBeLessThanOrEqual(14);
      // Not inside any 6x6 yard or 3x3 centre
      const inCorner = (c.col < 6 || c.col > 8) && (c.row < 6 || c.row > 8);
      const inCentre = c.col >= 6 && c.col <= 8 && c.row >= 6 && c.row <= 8;
      expect(inCorner).toBe(false);
      expect(inCentre).toBe(false);
    }
    for (let colIdx = 0; colIdx < 4; colIdx++) {
      expect(HOME_COLUMNS[colIdx]!.length).toBe(5);
      for (const hc of HOME_COLUMNS[colIdx]!) {
        expect(seen.has(`${hc.col},${hc.row}`)).toBe(false);
      }
      expect(HOME_GOAL_CELLS[colIdx]).toBeDefined();
    }
    expect(SAFE_TRACK_SET.size).toBe(8);
    expect([...START_TRACK_INDICES]).toEqual([0, 13, 26, 39]);
    expect([...STAR_TRACK_INDICES]).toEqual([8, 21, 34, 47]);
  });

  it('assigns opposite colours (red & yellow) for 2 seats and clockwise for 3 & 4 seats', () => {
    expect(seatColors(2)).toEqual([0, 2]);
    expect(seatColors(3)).toEqual([0, 1, 2]);
    expect(seatColors(4)).toEqual([0, 1, 2, 3]);
  });
});

describe('ludo engine & house rules', () => {
  it('openOn: 6 only vs 1 or 6', () => {
    const s6 = stateWith({ tokens: [[0, 0, 0, 0], [0, 0, 0, 0]], rng: seedForRoll(1) }, { openOn: '6' });
    const after1 = rollDice(s6, 0)!;
    // Rolling 1 with openOn='6' and all in yard has no legal move and passes turn
    expect(after1.phase).toBe('roll');
    expect(after1.turn).toBe(1);
    expect(after1.lastRoll).toMatchObject({ seat: 0, roll: 1, noMove: true });

    const s1or6 = stateWith({ tokens: [[0, 0, 0, 0], [0, 0, 0, 0]], rng: seedForRoll(1) }, { openOn: '1or6' });
    const after1Open = rollDice(s1or6, 0)!;
    expect(after1Open.phase).toBe('move');
    expect(legalTokens(after1Open)).toEqual([0, 1, 2, 3]);
    const moved = moveToken(after1Open, 0, 0)!;
    expect(moved.tokens[0]![0]).toBe(1);
    expect(moved.turn).toBe(1); // 1 does not grant extra turn
  });

  it('sixAgain: ON grants extra roll; OFF passes turn on 6', () => {
    const on = stateWith({ tokens: [[0, 0, 0, 0], [0, 0, 0, 0]], rng: seedForRoll(6) }, { sixAgain: true });
    const rOn = moveToken(rollDice(on, 0)!, 0, 0)!;
    expect(rOn.turn).toBe(0);
    expect(rOn.sixStreak).toBe(1);
    expect(rOn.lastMove!.extraTurn).toBe(true);

    const off = stateWith({ tokens: [[0, 0, 0, 0], [0, 0, 0, 0]], rng: seedForRoll(6) }, { sixAgain: false });
    const rOff = moveToken(rollDice(off, 0)!, 0, 0)!;
    expect(rOff.turn).toBe(1);
    expect(rOff.sixStreak).toBe(0);
    expect(rOff.lastMove!.extraTurn).toBe(false);
  });

  it('threeSixes: ON forfeits 3rd consecutive 6 without making the 3rd move; OFF allows 3rd move', () => {
    let s = stateWith({ tokens: [[0, 0, 0, 0], [0, 0, 0, 0]], rng: seedForRoll(6) }, { sixAgain: true, threeSixes: true });
    s = moveToken(rollDice(s, 0)!, 0, 0)!; // 1st 6 -> token 0 at 1
    expect(s.sixStreak).toBe(1);
    s = moveToken(rollDice({ ...s, rng: seedForRoll(6) }, 0)!, 0, 0)!; // 2nd 6 -> token 0 at 7
    expect(s.tokens[0]![0]).toBe(7);
    expect(s.sixStreak).toBe(2);

    // 3rd 6: forfeited, 3rd move NOT made, token 0 stays at 7, turn passes to seat 1
    s = rollDice({ ...s, rng: seedForRoll(6) }, 0)!;
    expect(s.tokens[0]![0]).toBe(7);
    expect(s.turn).toBe(1);
    expect(s.phase).toBe('roll');
    expect(s.sixStreak).toBe(0);
    expect(s.lastRoll).toMatchObject({ seat: 0, roll: 6, bustedSixes: true });

    // With threeSixes OFF: 3rd 6 lets player move and continue
    let sOff = stateWith(
      { tokens: [[7, 0, 0, 0], [0, 0, 0, 0]], sixStreak: 2, rng: seedForRoll(6) },
      { sixAgain: true, threeSixes: false },
    );
    sOff = rollDice(sOff, 0)!;
    expect(sOff.phase).toBe('move');
    sOff = moveToken(sOff, 0, 0)!;
    expect(sOff.tokens[0]![0]).toBe(13);
    expect(sOff.turn).toBe(0);
    expect(sOff.sixStreak).toBe(3);
  });

  it('entering home column and exactHome ON vs OFF', () => {
    // Red at pos 50 (one step before entry square 51). Roll 4: 50 -> 51 -> 53 -> 54 -> 55
    const sEnter = stateWith({ tokens: [[50, 0, 0, 0], [0, 0, 0, 0]], phase: 'move', currentRoll: 4 });
    const moved = moveToken(sEnter, 0, 0)!;
    expect(moved.tokens[0]![0]).toBe(55);
    expect(moved.lastMove!.path).toEqual([
      progressToCell(0, 51),
      progressToCell(0, 53),
      progressToCell(0, 54),
      progressToCell(0, 55),
    ]);

    // At 56 (2 steps from 58), roll 4: exactHome ON -> illegal (no legal moves on roll); OFF -> lands at 58
    const sExact = stateWith({ tokens: [[56, 58, 58, 58], [0, 0, 0, 0]], rng: seedForRoll(4) }, { exactHome: true });
    const rExact = rollDice(sExact, 0)!;
    expect(rExact.phase).toBe('roll');
    expect(rExact.turn).toBe(1);
    expect(rExact.lastRoll!.noMove).toBe(true);

    const sInexact = stateWith({ tokens: [[56, 58, 58, 58], [0, 0, 0, 0]], rng: seedForRoll(4) }, { exactHome: false });
    const rInexact = rollDice(sInexact, 0)!;
    expect(rInexact.phase).toBe('move');
    const fin = moveToken(rInexact, 0, 0)!;
    expect(fin.tokens[0]![0]).toBe(58);
    expect(fin.over).toBe(true);
    expect(fin.finished).toEqual([0]);
  });

  it('captures, lastMove.captured, captureBonus ON vs OFF, and homeBonus ON vs OFF', () => {
    // Seat 0 (Red, color 0) at pos 10 -> track 9. Seat 1 (Yellow, color 2, start 26):
    // Yellow at pos 38 -> progressToTrack(2, 38) = (26 + 37) % 52 = 11.
    // Red at pos 10 + roll 2 -> pos 12 -> track 11 (non-safe!) -> captures Yellow!
    const sCapOn = stateWith(
      { tokens: [[10, 0, 0, 0], [38, 0, 0, 0]], phase: 'move', currentRoll: 2 },
      { captureBonus: true },
    );
    const afterCapOn = moveToken(sCapOn, 0, 0)!;
    expect(afterCapOn.tokens[0]![0]).toBe(12);
    expect(afterCapOn.tokens[1]![0]).toBe(0); // victim returned to yard
    expect(afterCapOn.captures[0]).toBe(1);
    expect(afterCapOn.turn).toBe(0); // captureBonus grants extra turn
    expect(afterCapOn.lastMove).toMatchObject({
      seat: 0,
      token: 0,
      captured: { seat: 1, token: 0 },
      extraTurn: true,
    });

    const sCapOff = stateWith(
      { tokens: [[10, 0, 0, 0], [38, 0, 0, 0]], phase: 'move', currentRoll: 2 },
      { captureBonus: false },
    );
    const afterCapOff = moveToken(sCapOff, 0, 0)!;
    expect(afterCapOff.tokens[1]![0]).toBe(0);
    expect(afterCapOff.turn).toBe(1);
    expect(afterCapOff.lastMove!.extraTurn).toBe(false);

    // homeBonus: token reaches 58 (with another token still on board)
    const sHomeOn = stateWith(
      { tokens: [[55, 1, 0, 0], [0, 0, 0, 0]], phase: 'move', currentRoll: 3 },
      { homeBonus: true },
    );
    const afterHomeOn = moveToken(sHomeOn, 0, 0)!;
    expect(afterHomeOn.tokens[0]![0]).toBe(58);
    expect(afterHomeOn.turn).toBe(0);
    expect(afterHomeOn.lastMove).toMatchObject({ reachedHome: true, extraTurn: true });

    const sHomeOff = stateWith(
      { tokens: [[55, 1, 0, 0], [0, 0, 0, 0]], phase: 'move', currentRoll: 3 },
      { homeBonus: false },
    );
    const afterHomeOff = moveToken(sHomeOff, 0, 0)!;
    expect(afterHomeOff.tokens[0]![0]).toBe(58);
    expect(afterHomeOff.turn).toBe(1);
    expect(afterHomeOff.lastMove!.extraTurn).toBe(false);
  });

  it('safeSquares: ON protects star & start squares; OFF allows captures there', () => {
    // Track 8 is a star square: Red pos 9 (track 8). Yellow (start 26) pos 35 -> (26+34)%52 = 8!
    // Red at pos 7 + roll 2 -> pos 9 (track 8).
    const safeOn = stateWith(
      { tokens: [[7, 0, 0, 0], [35, 0, 0, 0]], phase: 'move', currentRoll: 2 },
      { safeSquares: true },
    );
    const rSafeOn = moveToken(safeOn, 0, 0)!;
    expect(rSafeOn.tokens[1]![0]).toBe(35); // safe on star square!
    expect(rSafeOn.lastMove!.captured).toBeUndefined();

    const safeOff = stateWith(
      { tokens: [[7, 0, 0, 0], [35, 0, 0, 0]], phase: 'move', currentRoll: 2 },
      { safeSquares: false },
    );
    const rSafeOff = moveToken(safeOff, 0, 0)!;
    expect(rSafeOff.tokens[1]![0]).toBe(0); // captured on star square when safeSquares is OFF!

    // Start square test: Yellow (start 26) at track 26 (pos 1). Red at pos 25 -> track 24, roll 2 -> track 26!
    const startSafeOn = stateWith(
      { tokens: [[25, 0, 0, 0], [1, 0, 0, 0]], phase: 'move', currentRoll: 2 },
      { safeSquares: true },
    );
    expect(moveToken(startSafeOn, 0, 0)!.tokens[1]![0]).toBe(1);

    const startSafeOff = stateWith(
      { tokens: [[25, 0, 0, 0], [1, 0, 0, 0]], phase: 'move', currentRoll: 2 },
      { safeSquares: false },
    );
    expect(moveToken(startSafeOff, 0, 0)!.tokens[1]![0]).toBe(0);
  });

  it('mustCaptureToEnterHome: keeps circling until capture, then allows home entry', () => {
    // Red at pos 50, captures=0, roll=4 -> circles 50 -> 51 -> 52 -> 1 -> 2!
    const s = stateWith(
      { tokens: [[50, 0, 0, 0], [1, 0, 0, 0]], captures: [0, 0], phase: 'move', currentRoll: 4 },
      { mustCaptureToEnterHome: true },
    );
    const circled = moveToken(s, 0, 0)!;
    expect(circled.tokens[0]![0]).toBe(2);

    // Once captures[0] >= 1, rolling 4 from 50 enters home column (55)
    const sUnlocked = stateWith(
      { tokens: [[50, 0, 0, 0], [1, 0, 0, 0]], captures: [1, 0], phase: 'move', currentRoll: 4 },
      { mustCaptureToEnterHome: true },
    );
    const entered = moveToken(sUnlocked, 0, 0)!;
    expect(entered.tokens[0]![0]).toBe(55);
  });

  it('blocks: ON prevents opponents passing or landing on two same-colour tokens; OFF allows passing/capturing', () => {
    // Yellow (color 2, start 26) places 2 tokens at pos 38 -> track (26+37)%52 = 11.
    // Red (color 0, start 0) at pos 10 -> track 9. Roll 2 lands on track 11; roll 4 passes over track 11 to track 13.
    const baseTokens = [[10, 0, 0, 0], [38, 38, 0, 0]];

    const blockPass = stateWith({ tokens: baseTokens, phase: 'move', currentRoll: 4 }, { blocks: true });
    expect(computeMove(blockPass, 0, 0, 4)).toBeNull();
    expect(computeMove(blockPass, 0, 0, 2)).toBeNull();
    expect(computeMove(blockPass, 0, 0, 1)).not.toBeNull(); // stopping before the block is legal

    // Own tokens can pass own block
    const ownBlock = stateWith({ tokens: [[10, 12, 12, 0], [0, 0, 0, 0]], phase: 'move', currentRoll: 4 }, { blocks: true });
    expect(computeMove(ownBlock, 0, 0, 4)?.to).toBe(14);

    // With blocks OFF, passing and landing/capturing are legal
    const noBlock = stateWith({ tokens: baseTokens, phase: 'move', currentRoll: 4 }, { blocks: false });
    expect(computeMove(noBlock, 0, 0, 4)?.to).toBe(14);
    const capStack = moveToken(stateWith({ tokens: baseTokens, phase: 'move', currentRoll: 2 }, { blocks: false }), 0, 0)!;
    expect(capStack.tokens[1]).toEqual([0, 0, 0, 0]); // both tokens on non-safe square captured
  });

  it('tokens=2 and finish=all rank all seats properly', () => {
    const s2 = init(players(3), { ...DEFAULT_SETTINGS, tokens: 2, finish: 'all' }, 7, 0);
    expect(s2.tokens.map((t) => t.length)).toEqual([2, 2, 2]);

    // Seat 0 finishes both tokens -> does not end game because finish='all'
    let s = stateWith(
      { names: ['P0', 'P1', 'P2'], colors: [0, 1, 2], tokens: [[56, 58], [56, 58], [10, 20]], captures: [0, 0, 0], phase: 'move', currentRoll: 2 },
      { tokens: 2, finish: 'all' },
    );
    s = moveToken(s, 0, 0)!;
    expect(s.finished).toEqual([0]);
    expect(s.over).toBe(false);
    expect(s.turn).toBe(1);

    // Seat 1 finishes -> 2 of 3 seats finished -> game over!
    s = { ...s, phase: 'move', currentRoll: 2 };
    s = moveToken(s, 1, 0)!;
    expect(s.finished).toEqual([0, 1]);
    expect(s.over).toBe(true);
    const sum = game.engine.summary(game.engine.view(s, null));
    expect(sum.outcome!.winners).toEqual([0]);
    expect(sum.outcome!.text).toContain('1st P0');
    expect(sum.outcome!.text).toContain('2nd P1');
    expect(sum.outcome!.text).toContain('3rd P2');
  });

  it('autoMove tick auto-plays the only legal move after delay, and does nothing when off or >1 legal move', () => {
    // 1 legal token (token 0 at pos 5, others in yard, roll = 3)
    const sOne = stateWith(
      { tokens: [[5, 0, 0, 0], [0, 0, 0, 0]], phase: 'move', currentRoll: 3, rollAt: 1000 },
      { autoMove: true },
    );
    expect(tick(sOne, 1000 + AUTO_MOVE_DELAY_MS - 1)).toBeNull();
    const ticked = tick(sOne, 1000 + AUTO_MOVE_DELAY_MS)!;
    expect(ticked.tokens[0]![0]).toBe(8);
    expect(ticked.phase).toBe('roll');
    expect(ticked.turn).toBe(1);

    // Several toys on the same square are one choice, so it is played for you
    const sSame = stateWith(
      { tokens: [[0, 0, 0, 0], [0, 0, 0, 0]], phase: 'move', currentRoll: 6, rollAt: 1000 },
      { autoMove: true },
    );
    expect(tick(sSame, 1000 + AUTO_MOVE_DELAY_MS)!.tokens[0]).toEqual([1, 0, 0, 0]);

    // autoMove OFF -> tick returns null
    const sOff = stateWith(
      { tokens: [[5, 0, 0, 0], [0, 0, 0, 0]], phase: 'move', currentRoll: 3, rollAt: 1000 },
      { autoMove: false },
    );
    expect(tick(sOff, 10000)).toBeNull();

    // >1 legal moves -> tick returns null
    const sTwo = stateWith(
      { tokens: [[5, 10, 0, 0], [0, 0, 0, 0]], phase: 'move', currentRoll: 3, rollAt: 1000 },
      { autoMove: true },
    );
    expect(tick(sTwo, 10000)).toBeNull();
  });

  it('counts sixes for each player and rejects a bad count from the network', () => {
    let s = init(players(2), DEFAULT_SETTINGS, 1, 0);
    s = rollDice({ ...s, rng: seedForRoll(6) }, 0, 0)!;
    expect(s.sixes).toEqual([1, 0]);
    const v = JSON.parse(JSON.stringify(game.engine.view(s, null)));
    expect(game.engine.parseView({ ...v, sixes: [1] })).toBeNull();
    expect(game.engine.parseView({ ...v, sixes: undefined })).toBeNull();
  });

  it('rejects out-of-turn, wrong-phase, illegal token, post-game, and malformed actions', () => {
    const sRoll = stateWith({ tokens: [[5, 0, 0, 0], [0, 0, 0, 0]], turn: 0, phase: 'roll' });
    expect(game.engine.apply(sRoll, 1, { t: 'roll' }, 0)).toBeNull();
    expect(game.engine.apply(sRoll, -1, { t: 'roll' }, 0)).toBeNull();
    expect(game.engine.apply(sRoll, 0, { t: 'move', token: 0 }, 0)).toBeNull();
    expect(game.engine.apply({ ...sRoll, over: true }, 0, { t: 'roll' }, 0)).toBeNull();
    expect(game.engine.apply({ ...sRoll, finished: [0] }, 0, { t: 'roll' }, 0)).toBeNull();

    const sMove = stateWith({ tokens: [[5, 0, 0, 0], [0, 0, 0, 0]], turn: 0, phase: 'move', currentRoll: 3 });
    expect(game.engine.apply(sMove, 0, { t: 'roll' }, 0)).toBeNull();
    expect(game.engine.apply(sMove, 1, { t: 'move', token: 0 }, 0)).toBeNull();
    expect(game.engine.apply(sMove, 0, { t: 'move', token: 1 }, 0)).toBeNull(); // token 1 in yard, roll=3

    expect(game.engine.parseAction({ t: 'roll' })).toEqual({ t: 'roll' });
    expect(game.engine.parseAction({ t: 'move', token: 2 })).toEqual({ t: 'move', token: 2 });
    expect(game.engine.parseAction({ t: 'move', token: 4 })).toBeNull();
    expect(game.engine.parseAction({ t: 'move', token: -1 })).toBeNull();
    expect(game.engine.parseAction(null)).toBeNull();
  });

  it('parseSettings clamps and falls back safely', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ openOn: 'bad', tokens: 99, finish: 'none', blocks: true, exactHome: 'no' })).toEqual({
      ...DEFAULT_SETTINGS,
      blocks: true,
    });
    expect(parseSettings({ openOn: '1or6', tokens: 2, finish: 'all' })).toMatchObject({
      openOn: '1or6',
      tokens: 2,
      finish: 'all',
    });
  });

  it('parseView round-trips valid views and rejects corrupted payloads', () => {
    let s = init(players(3), DEFAULT_SETTINGS, 17, 0);
    s = rollDice({ ...s, rng: seedForRoll(6) }, 0, 100)!;
    const vMove = game.engine.view(s, 0);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(vMove)))).toEqual(vMove);

    s = moveToken(s, 0, 0, 200)!;
    const vAfterMove = game.engine.view(s, null);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(vAfterMove)))).toEqual(vAfterMove);

    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView({ ...vAfterMove, turn: 4 })).toBeNull();
    expect(game.engine.parseView({ ...vAfterMove, colors: [0, 0, 1] })).toBeNull();
    expect(game.engine.parseView({ ...vAfterMove, tokens: [[59, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]] })).toBeNull();
    expect(game.engine.parseView({ ...vAfterMove, phase: 'roll', currentRoll: 3 })).toBeNull();
    expect(game.engine.parseView({ ...vMove, phase: 'move', currentRoll: null })).toBeNull();
    expect(game.engine.parseView({ ...vAfterMove, over: true, finished: [] })).toBeNull();
    expect(game.engine.parseView({ ...vAfterMove, lastMove: { ...vAfterMove.lastMove!, path: [{ col: 15, row: 0 }] } })).toBeNull();
  });
});

describe('ludo bots & MatchRunner', () => {
  it.each([2, 3, 4])('bots finish a %i-player game via MatchRunner', async (n) => {
    const r = new MatchRunner(game, players(n, 'normal'), { tokens: 2, openOn: '1or6' }, { manual: true });
    await play(r);
    expect(r.over).toBe(true);
    expect(r.summary().outcome!.winners.length).toBe(1);
    r.stop();
  });

  it('bots finish a 4-player classic 4-token game with blocks and rank-all', async () => {
    const r = new MatchRunner(
      game,
      players(4, 'hard'),
      { tokens: 4, blocks: true, finish: 'all' },
      { manual: true },
    );
    await play(r, 40000);
    expect(r.over).toBe(true);
    const st = r.state as LudoState;
    expect(st.finished.length).toBe(3);
    r.stop();
  });

  it('hard bot beats easy bot in a seeded multi-game match', () => {
    const games = 40;
    let hardWins = 0;
    let easyWins = 0;

    for (let g = 0; g < games; g++) {
      const hardSeat = g % 2;
      const p: PlayerInfo[] = [
        { seat: 0, name: 'P0', kind: 'bot', botLevel: hardSeat === 0 ? 'hard' : 'easy' },
        { seat: 1, name: 'P1', kind: 'bot', botLevel: hardSeat === 1 ? 'hard' : 'easy' },
      ];
      let s = init(p, { ...DEFAULT_SETTINGS, openOn: '1or6', tokens: 4 }, 1000 + g, 0);
      const botRng = makeRng(5000 + g);
      let steps = 0;
      while (!s.over && steps < 5000) {
        const lvl = p[s.turn]!.botLevel!;
        const act = game.engine.bot(s, s.turn, lvl, botRng, steps);
        expect(act).not.toBeNull();
        const next = game.engine.apply(s, s.turn, act!, steps);
        expect(next).not.toBeNull();
        s = next!;
        steps++;
      }
      expect(s.over).toBe(true);
      if (s.finished[0] === hardSeat) hardWins++;
      else easyWins++;
    }

    expect(hardWins).toBeGreaterThan(easyWins);
  });
});
