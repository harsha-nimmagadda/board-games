import { describe, expect, it } from 'vitest';
import game from '../src/games/backgammon';
import {
  apply,
  canDouble,
  init,
  legalDestinationsFrom,
  legalFirstSteps,
  parseAction,
  parseSettings,
  parseView,
  pipCount,
  standardSetup,
  view,
} from '../src/games/backgammon/engine';
import { botMove } from '../src/games/backgammon/bot';
import {
  BAR,
  DEFAULT_SETTINGS,
  OFF,
  type BGSettings,
  type BGState,
} from '../src/games/backgammon/types';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo, Seat } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (levels?: [BotLevel, BotLevel]): PlayerInfo[] => [
  { seat: 0, name: 'Ivory', kind: levels ? 'bot' : 'human', botLevel: levels?.[0] },
  { seat: 1, name: 'Crimson', kind: levels ? 'bot' : 'human', botLevel: levels?.[1] },
];

function emptyBoard(): number[] {
  return new Array<number>(24).fill(0);
}

function makeState(overrides: Partial<BGState>, stOverrides: Partial<BGSettings> = {}): BGState {
  const base = init(players(), { ...DEFAULT_SETTINGS, ...stOverrides }, 123);
  return { ...base, ...overrides };
}

/** Find a mulberry32 rng state whose next two `1 + int(6)` equal `[d1, d2]`. */
function seedForRoll(d1: number, d2: number, start = 1): number {
  for (let s = start; s < start + 100000; s++) {
    const r = makeRng(s);
    if (1 + r.int(6) === d1 && 1 + r.int(6) === d2) return s;
  }
  throw new Error(`No seed for roll ${d1}-${d2}`);
}

async function playRunner(r: MatchRunner, maxSteps = 12000): Promise<void> {
  for (let i = 0; i < maxSteps && !r.over; i++) await Promise.resolve();
}

describe('backgammon setup & opening roll', () => {
  it('initializes standard setup with 15 checkers and 167 pips per side', () => {
    const { board, bar, off } = standardSetup();
    expect(bar).toEqual([0, 0]);
    expect(off).toEqual([0, 0]);
    expect(pipCount(board, bar, 0)).toBe(167);
    expect(pipCount(board, bar, 1)).toBe(167);
    expect(board[23]).toBe(2);
    expect(board[12]).toBe(5);
    expect(board[7]).toBe(3);
    expect(board[5]).toBe(5);
    expect(board[0]).toBe(-2);
    expect(board[11]).toBe(-5);
    expect(board[16]).toBe(-3);
    expect(board[18]).toBe(-5);
  });

  it('opening roll rerolls ties and higher die starts using both dice', () => {
    const starters = new Set<Seat>();
    for (let seed = 1; seed <= 40; seed++) {
      const s = init(players(), DEFAULT_SETTINGS, seed);
      expect(s.phase).toBe('move');
      expect(s.diceRolled[0]).not.toBe(s.diceRolled[1]);
      const expectedStarter: Seat = s.diceRolled[0] > s.diceRolled[1] ? 0 : 1;
      expect(s.turn).toBe(expectedStarter);
      expect(s.diceLeft).toEqual([s.diceRolled[0], s.diceRolled[1]]);
      expect(s.lastRoll?.opening).toBe(true);
      starters.add(s.turn);
    }
    expect(starters.size).toBe(2);
  });
});

describe('backgammon dice usage rules', () => {
  it('forces playing the die that enables using both dice', () => {
    // Seat 0 has 1 checker at point 10 (and rest in home).
    // Points 7 and 5 are blocked by Seat 1 (>=2 checkers). Point 8 is open, point 3 is open.
    // Dice [2, 5]:
    // - Playing 5 first: 10 -> 5 is BLOCKED!
    // Wait: what if point 8 is open and point 5 is blocked, and point 3 is open?
    // Even better: Seat 0 has 1 checker at point 12, Seat 1 blocks point 7 (-2) and point 9 (-2)? No,
    // Suppose Seat 0 has 1 checker at point 10, dice [2, 5]:
    // Point 8 is open (10 - 2 = 8), point 3 is open (8 - 5 = 3), point 5 is blocked (-2). Wait: that blocks 10->5 anyway.
    // To test "both 10->8 (with 2) and 10->5 (with 5) are legal first moves, but only one allows 2 dice":
    // Put 1 checker at point 10, rest on point 1.
    // Point 8 is open, point 5 is open, point 3 is OPEN, point 1 is occupied by Seat 0, wait:
    // If point 3 is BLOCKED (-2), then:
    // - 10 -> 8 (die 2), then 8 -> 3 (die 5) is BLOCKED! (1 die used)
    // - 10 -> 5 (die 5), then 5 -> 3 (die 2) is BLOCKED too! Wait: we want 10->8->3 vs 10->5->3 to differ,
    //   which happens when a DIFFERENT checker can use the 2nd die, OR when 10->8 blocks vs 10->5!
    // Suppose Seat 0 has 1 checker at point 10 and 14 checkers at point 1.
    // Dice [2, 5]. Seat 1 blocks point 3 (-2), and point 5 is OPEN, and point 8 is OPEN, Wait:
    // If Seat 0 has 1 checker at point 10, 14 checkers at point 2:
    // - 10 -> 8 (uses 2), then 8 -> 3 (blocked by -2 at pt 3) AND 2 - 5 < 0 (cannot bear off since 8 is outside home!). So only 1 die used!
    // - 10 -> 5 (uses 5), now ALL checkers are in home (1..6)! So 5 -> 3 (blocked) OR 2 -> OFF? Still blocked if 5 > 2!
    // Simpler: Seat 0 has 1 checker at point 10, 14 checkers at point 6. Point 1 is BLOCKED (-2), point 3 is OPEN, point 8 is OPEN, point 5 is BLOCKED (-2)? No:
    // Point 7 is BLOCKED (-2), point 8 is OPEN, point 4 is OPEN, point 1 is OPEN.
    // Checkers of Seat 0: 1 on point 10, 14 on point 6. Dice [3, 4]:
    // - Play 10 -> 6 (uses 4), then 6 -> 3 (uses 3) = 2 dice! (2 moves)
    // - What if point 6 is open, point 7 is blocked (-2), point 3 is blocked (-2):
    //   10 -> 7 blocked.
    // What if Seat 0 has 1 checker on point 10, 1 checker on point 4, 13 on point 1.
    // Point 7 is open, point 6 is BLOCKED (-2), point 5 is BLOCKED (-2)? Wait:
    // Try: 1 checker on point 12, 14 on point 1. Dice [3, 5].
    // Point 9 is OPEN, point 7 is BLOCKED (-2), point 4 is OPEN!
    //Wait: if 7 is blocked, 12 -> 7 is illegal!
    // To make BOTH first moves legal, BOTH 12->9 (die 3) and 12->7 (die 5) must be OPEN,
    // AND after 12->9 (leaving 5), 9->4 must be BLOCKED (-2 at point 4), while after 12->7 (leaving 3), 7->4 is ALSO point 4!
    // Why? Because 12 - 3 - 5 = 4 = 12 - 5 - 3!
    // So with TWO checkers, e.g., Checker A at point 10, Checker B at point 6!
    // Wait: if Checker A is at 10 (sole checker outside home) and Checker B is at 6, dice [4, 2]:
    // - Option 1: 6 -> 4 (die 2), then 10 -> 6 (die 4) = 2 dice!
    // - Option 2: 6 -> 2 (die 4), and say point 8 is BLOCKED (-2) and point 4 is BLOCKED (-2)?
    //   Wait: if point 8 is blocked (-2) and point 4 is blocked (-2), then 10 cannot move 2 (to 8) or 4 (to 6? 10-4=6 is open!).
    // Let's check with Checker A at 10, Checker B at 6, 13 at 1. Point 8 is BLOCKED (-2), point 4 is BLOCKED (-2), point 2 is OPEN, point 6 is OPEN:
    // - If Seat 0 moves 10 -> 6 (uses 4): now die 2 remains; 6 -> 4 is BLOCKED (-2), 1 -> OFF illegal (10 moved to 6, wait: if 10 moved to 6, now ALL checkers ARE in home 1..6! So 1 -> OFF with 2 IS legal!).
    // Even simpler: put 13 checkers on point 14 (outside home), 1 on point 10, 1 on point 6. Block point 12 (-2) and point 10? No, block points 12, 8, 4 (-2 each)!
    // Checkers of Seat 0: 1 on 10, 1 on 6, 13 on 14? No, 14-4=10, 14-2=12 (blocked).
    // Block points: 8 (-2), 4 (-2), 10 (-2? no), 12 (-2).
    // Checkers of Seat 0: 1 on 10, 1 on 6, 13 on 13. Points 11 (-2), 9 (-2), 8 (-2), 4 (-2) blocked!
    // Wait:
    // - From 13: 13 - 2 = 11 (blocked), 13 - 4 = 9 (blocked).
    // - From 10: 10 - 2 = 8 (blocked), 10 - 4 = 6 (OPEN!).
    // - From 6: 6 - 2 = 4 (blocked), 6 - 4 = 2 (OPEN!).
    // Look at those two legal first moves for dice [2, 4]:
    // - Move A: 10 -> 6 (uses 4). Remaining die is 2. Can anything move 2? 13->11 blocked, 6->4 blocked! So Move A only uses 1 die!
    // - Move B: 6 -> 2 (uses 4). Remaining die is 2. Same!
    // Wait: to use BOTH dice, after 10 -> 6 (uses 4), we want 6 to NOT be the one needing 2, OR let 6 -> 4 (uses 2) unlock something!
    // How? Let's make 13 -> 9 (uses 4) vs 10 -> 6 (uses 4): no, make Checker X at 10 move 10 -> 6 (uses 4), and say point 4 is OPEN (so 6 -> 4 uses 2!), whereas if you used 2 first on 6 -> 4 (uses 2), then 10 -> 6 (uses 4) ALSO works.
    // When does order force 2 dice? When Checker A's ONLY path is `p -> p - d1 -> p - d1 - d2`!
    // i.e. 1 checker at 12, rest at 13. Block 11 (-2), 10 (-2), 9 (-2), 7 (-2), 8 OPEN, 5 OPEN, 3 OPEN!
    // Wait: with dice [4, 5]:
    // - 12 -> 8 (die 4, OPEN), then 8 -> 3 (die 5, OPEN) = 2 dice!
    // - 12 -> 7 (die 5, BLOCKED!).
    // - 13 -> 9 (die 4, BLOCKED!), 13 -> 8 (die 5, OPEN), then 8 -> 4 (die 4, BLOCKED by -2 at point 4)!
    // BINGO!! Look at that position with dice [4, 5]:
    // Seat 0: 1 at 13, 1 at 12, 13 at 1.
    // Seat 1 blocks: 9 (-2), 7 (-2), 4 (-2). (8 and 3 are OPEN!)
    // Legal single-die first moves:
    // - 13 -> 8 (uses 5): remaining die is 4. From 8 -> 4 is BLOCKED (-2)! From 12 -> 8 is open, wait: 12 -> 8 uses 4! Oh! 12 -> 8 uses 4 so that uses 2 dice too!
    // Remove the checker at 12? No, keep 1 checker at 12 and NO checker at 13? Wait: if 13 -> 8 uses 5, then 12 -> 8 uses 4 (2 dice). Instead block 12->8? No, put the 13 checkers at 1 instead of 13, and put a checker at 14:
    // Seat 0: 1 at 14, 1 at 12, 13 at 1.
    // Block: 10 (-2), 7 (-2), 4 (-2). (9, 8, 5, 3 are OPEN!)
    // Let's trace dice [4, 5]:
    // - 14 -> 9 (uses 5): rem 4. 12 -> 8 (uses 4) -> 2 dice.
    // Make 12 -> 8 illegal? No, make 14 have ONLY `14 -> 9` (die 5) and `9 -> 5` (die 4) where 5 is BLOCKED, while `12 -> 8` (die 4) -> `8 -> 3` (die 5) is OPEN!
    // Let's check!
    // Seat 0: 1 at 14, 1 at 12, 13 at 1.
    // Block: 10 (-2), 8 (-2? no 8 must be open), block 7 (-2), block 5 (-2), block 4 (-2)!
    // Wait: if 8 is open, then after 14 -> 9 (5), 12 -> 8 (4) is STILL 2 dice!
    // Why? Because 12 and 14 are independent checkers!
    // For ONE checker (and all others frozen behind blocks) to have a forced 2-die path vs a dead-end 1-die path:
    // Put 14 checkers of Seat 0 on point 1, and ONLY 1 checker of Seat 0 on point 12!
    // Wait: if 14 checkers are on point 1, none of them can move (since 1 < 4 and 1 < 5, and point 12 is outside home so cannot bear off!).
    // Let's check Seat 0: 1 at 12, 14 at 1.
    // Dice [4, 5].
    // Seat 1 blocks: 7 (-2) and 3 (-2)? No, 12-4-5 = 3, so if 3 is open and 7 is blocked, 12->7 is illegal anyway.
    // Wait: to test "both first moves legal, but one dies after 1 move while the other uses 2 dice", we NEED two different checkers (or one checker reaching a second checker's block? No, one checker moving 1st unlocks or doesn't unlock? No: Checker A at 12 and Checker B at 8?):
    // Suppose Seat 0 has 1 checker on 12, 14 checkers on 6 (home!).
    // Dice [4, 5]. Seat 1 blocks: 2 (-2), 1 (-2).
    // - Option A: Move 6 -> 2? Blocked! Move 6 -> 1? Blocked!
    //   Wait: if 6 can move 6 -> 1 (uses 5, OPEN!), then 12 -> 8 (uses 4, OPEN!) = 2 dice!
    //   If instead Seat 0 moves 12 -> 7 (uses 5, OPEN!), then for die 4: 7 -> 3 (BLOCKED by -2 at 3) and 6 -> 2 (BLOCKED by -2 at 2)! ONLY 1 DIE USED!
    // CHECK THAT!
    // Seat 0: 1 at 12, 1 at 6, 13 at 1 (wait: 13 at 1 won't move).
    // Seat 1 blocks: 3 (-2) and 2 (-2).
    // Points 8, 7, 1 are OPEN!
    // Dice [4, 5]:
    // - 12 -> 7 (uses 5): legal single step! Remaining die = 4: 7->3 blocked (-2), 6->2 blocked (-2), 1 cannot bear off (checker at 7)! Total = 1 die!
    // - 12 -> 8 (uses 4): remaining die = 5: 6 -> 1 (uses 5, OPEN!) -> Total = 2 dice!
    // - 6 -> 1 (uses 5): remaining die = 4: 12 -> 8 (uses 4, OPEN!) -> Total = 2 dice!
    // Therefore, `{from: 12, to: 7}` MUST BE REJECTED because it only uses 1 die when 2 dice can be used (`12->8` then `6->1`)!
    const b = emptyBoard();
    b[11] = 1; // point 12
    b[5] = 1;  // point 6
    b[0] = 13; // point 1
    b[2] = -2; // point 3 blocked
    b[1] = -2; // point 2 blocked
    const s = makeState({
      board: b,
      bar: [0, 0],
      off: [0, 0],
      turn: 0,
      phase: 'move',
      diceRolled: [4, 5],
      diceLeft: [4, 5],
    });

    // 12 -> 7 uses 5 and leaves 4 unusable -> illegal!
    expect(apply(s, 0, { t: 'move', from: 12, to: 7 })).toBeNull();
    // 12 -> 8 uses 4 and allows 6 -> 1 -> legal!
    const s2 = apply(s, 0, { t: 'move', from: 12, to: 8 });
    expect(s2).not.toBeNull();
    expect(legalDestinationsFrom(view(s2!), 6)).toEqual([1]);
  });

  it('forces playing the larger die when either die can be played alone but not both', () => {
    // Seat 0: 1 checker at point 12, 14 checkers at point 1.
    // Dice [3, 5].
    // Seat 1 blocks: point 4 (-2) and point 2 (-2)?
    // Wait: 12 - 3 = 9 (open), 9 - 5 = 4 (blocked!).
    //       12 - 5 = 7 (open), 7 - 3 = 4 (blocked!).
    // So at most 1 die can be played! Either 12->9 (die 3) or 12->7 (die 5).
    // Backgammon rule: MUST play the larger die (5 -> 12 to 7)!
    const b = emptyBoard();
    b[11] = 1; // point 12
    b[0] = 14; // point 1
    b[3] = -2; // point 4 blocked
    const s = makeState({
      board: b,
      bar: [0, 0],
      off: [0, 0],
      turn: 0,
      phase: 'move',
      diceRolled: [3, 5],
      diceLeft: [3, 5],
    });

    expect(apply(s, 0, { t: 'move', from: 12, to: 9 })).toBeNull();
    const s2 = apply(s, 0, { t: 'move', from: 12, to: 7 });
    expect(s2).not.toBeNull();
    // AutoEnd is on -> turn passes after the single usable move
    expect(s2!.turn).toBe(1);
    expect(s2!.phase).toBe('roll');
  });

  it('requires moving before bearing off when moving enables using both dice', () => {
    // Point 3 has 1 checker, point 2 has 4 checkers, point 1 is blocked (-3).
    // With [3, 1], bearing off 3->OFF leaves 1 unusable (2->1 blocked),
    // whereas 3->2 (die 1) then 2->OFF (die 3 from farthest) uses BOTH dice!
    const b = emptyBoard();
    b[0] = -3;
    b[1] = 4;
    b[2] = 1;
    b[23] = -12;
    const s = makeState({
      board: b,
      off: [10, 0],
      turn: 0,
      phase: 'move',
      diceRolled: [3, 1],
      diceLeft: [3, 1],
    });
    expect(apply(s, 0, { t: 'move', from: 3, to: OFF })).toBeNull();
    const s1 = apply(s, 0, { t: 'move', from: 3, to: 2 });
    expect(s1).not.toBeNull();
    expect(legalDestinationsFrom(view(s1!), 2)).toEqual([OFF]);
  });

  it('handles doubles with 4 moves and auto-end after all 4 moves', () => {
    const s0 = makeState({
      turn: 0,
      phase: 'roll',
      rng: seedForRoll(3, 3),
    });
    let s = apply(s0, 0, { t: 'roll' })!;
    expect(s.diceRolled).toEqual([3, 3]);
    expect(s.diceLeft).toEqual([3, 3, 3, 3]);
    expect(s.phase).toBe('move');

    s = apply(s, 0, { t: 'move', from: 24, to: 21 })!;
    expect(s.diceLeft).toEqual([3, 3, 3]);
    s = apply(s, 0, { t: 'move', from: 24, to: 21 })!;
    expect(s.diceLeft).toEqual([3, 3]);
    s = apply(s, 0, { t: 'move', from: 13, to: 10 })!;
    expect(s.diceLeft).toEqual([3]);
    expect(s.turn).toBe(0);
    s = apply(s, 0, { t: 'move', from: 13, to: 10 })!;
    expect(s.turn).toBe(1);
    expect(s.phase).toBe('roll');
  });
});

describe('backgammon hitting, bar entry, and blocking', () => {
  it('hits opponent blot onto the bar and requires bar entry before other moves', () => {
    const b = emptyBoard();
    b[9] = 1;   // Seat 0 blot at point 10
    b[5] = 14;  // Seat 0 rest at point 6
    b[1] = -1;  // Seat 1 blot at point 2
    b[13] = -1; // Seat 1 blot at point 14
    b[18] = -13; // Seat 1 rest at point 19
    const s0 = makeState({
      board: b,
      turn: 0,
      phase: 'move',
      diceRolled: [4, 2],
      diceLeft: [4, 2],
    });

    // Seat 0 hits Seat 1's blot at point 2 from point 6 using 4
    const s1 = apply(s0, 0, { t: 'move', from: 6, to: 2 })!;
    expect(s1.bar).toEqual([0, 1]);
    expect(s1.board[1]).toBe(1);
    expect(s1.lastMove?.hit).toBe(true);

    // Seat 0 finishes turn
    const s2 = apply(s1, 0, { t: 'move', from: 10, to: 8 })!;
    expect(s2.turn).toBe(1);

    // Seat 1 rolls [3, 5] -> must enter from BAR (0) to 3 or 5 before moving point 14 or 19
    const s3 = apply({ ...s2, rng: seedForRoll(3, 5) }, 1, { t: 'roll' })!;
    expect(s3.phase).toBe('move');
    expect(apply(s3, 1, { t: 'move', from: 14, to: 17 })).toBeNull();
    expect(apply(s3, 1, { t: 'move', from: 19, to: 22 })).toBeNull();

    const s4 = apply(s3, 1, { t: 'move', from: BAR, to: 3 })!;
    expect(s4.bar).toEqual([0, 0]);
    expect(s4.board[2]).toBe(-1);
    // Now Seat 1 can move point 14 -> 19
    const s5 = apply(s4, 1, { t: 'move', from: 14, to: 19 })!;
    expect(s5.turn).toBe(0);
  });

  it('cannot enter onto blocked points and passes turn when completely blocked', () => {
    const b = emptyBoard();
    b[0] = 2;
    b[1] = 2;
    b[2] = 2;
    b[3] = 2;
    b[4] = 2;
    b[5] = 5; // All 1..6 blocked by Seat 0
    b[23] = -14; // Seat 1 has 14 on point 24, 1 on bar
    const s0 = makeState({
      board: b,
      bar: [0, 1],
      turn: 1,
      phase: 'roll',
      rng: seedForRoll(2, 6),
    });

    const s1 = apply(s0, 1, { t: 'roll' })!;
    // AutoEnd on -> immediately passes turn to Seat 0 with noMoves recorded
    expect(s1.turn).toBe(0);
    expect(s1.phase).toBe('roll');
    expect(s1.lastRoll?.noMoves).toBe(true);

    // With autoEnd off, stays in move phase requiring endTurn
    const sManual = apply({ ...s0, settings: { ...DEFAULT_SETTINGS, autoEnd: false } }, 1, { t: 'roll' })!;
    expect(sManual.turn).toBe(1);
    expect(sManual.phase).toBe('move');
    expect(legalFirstSteps(sManual.board, sManual.bar, sManual.off, 1, sManual.diceLeft)).toEqual([]);
    const sEnded = apply(sManual, 1, { t: 'endTurn' })!;
    expect(sEnded.turn).toBe(0);
  });
});

describe('backgammon bearing off, undoMove, and manual endTurn', () => {
  it('allows bearing off only when all checkers are in home, and higher rolls only from farthest point', () => {
    const b = emptyBoard();
    b[4] = 2; // point 5
    b[2] = 2; // point 3
    b[0] = 1; // point 1
    b[23] = -2; // opponent
    const s0 = makeState({
      board: b,
      bar: [0, 0],
      off: [10, 13],
      turn: 0,
      phase: 'move',
      diceRolled: [6, 4],
      diceLeft: [6, 4],
    });

    // Farthest point is 5. Die 6 cannot bear off point 3 or 1! Must bear off point 5!
    expect(apply(s0, 0, { t: 'move', from: 3, to: OFF })).toBeNull();
    expect(apply(s0, 0, { t: 'move', from: 1, to: OFF })).toBeNull();

    // Die 4 cannot bear off point 5 (5 - 4 = 1), so 5->1 is valid with 4, and 5->OFF is valid with 6!
    const dests5 = legalDestinationsFrom(view(s0), 5);
    expect(dests5.sort((a, b) => a - b)).toEqual([1, OFF]);

    const s1 = apply(s0, 0, { t: 'move', from: 5, to: OFF })!;
    expect(s1.off[0]).toBe(11);
    expect(s1.diceLeft).toEqual([4]);
  });

  it('forbids bearing off if any checker is outside home board', () => {
    const b = emptyBoard();
    b[6] = 1; // point 7 (outside home!)
    b[1] = 2; // point 2
    b[23] = -15;
    const s0 = makeState({
      board: b,
      off: [12, 0],
      turn: 0,
      phase: 'move',
      diceRolled: [2, 3],
      diceLeft: [2, 3],
    });
    expect(apply(s0, 0, { t: 'move', from: 2, to: OFF })).toBeNull();
  });

  it('supports undoMove (including un-hitting a blot) and manual endTurn when autoEnd is false', () => {
    const b = emptyBoard();
    b[7] = 2; // point 8
    b[5] = 13; // point 6
    b[2] = -1; // point 3 blot
    b[18] = -14;
    const s0 = makeState(
      {
        board: b,
        turn: 0,
        phase: 'move',
        diceRolled: [3, 2],
        diceLeft: [3, 2],
      },
      { autoEnd: false },
    );

    const s1 = apply(s0, 0, { t: 'move', from: 6, to: 3 })!;
    expect(s1.bar[1]).toBe(1);
    expect(s1.turnHistory.length).toBe(1);
    expect(apply(s1, 0, { t: 'endTurn' })).toBeNull(); // still has die 2!

    const s2 = apply(s1, 0, { t: 'move', from: 8, to: 6 })!;
    expect(s2.turn).toBe(0); // manual endTurn -> still Seat 0's turn
    expect(s2.diceLeft).toEqual([]);

    // Undo second move, then first move (un-hits point 3!)
    const u1 = apply(s2, 0, { t: 'undoMove' })!;
    expect(u1.diceLeft).toEqual([2]);
    const u2 = apply(u1, 0, { t: 'undoMove' })!;
    expect(u2.board[2]).toBe(-1);
    expect(u2.bar[1]).toBe(0);
    expect(u2.diceLeft).toEqual([3, 2]);
    expect(apply(u2, 0, { t: 'undoMove' })).toBeNull();

    // Replay and end turn
    const p1 = apply(u2, 0, { t: 'move', from: 6, to: 3 })!;
    const p2 = apply(p1, 0, { t: 'move', from: 8, to: 6 })!;
    const ended = apply(p2, 0, { t: 'endTurn' })!;
    expect(ended.turn).toBe(1);
    expect(ended.phase).toBe('roll');
  });
});

describe('backgammon gammon, backgammon, cube, and Crawford match rules', () => {
  it('scores Single (1x), Gammon (2x), and Backgammon (3x) accurately', () => {
    // Single: loser bore off >= 1
    const bSingle = emptyBoard();
    bSingle[0] = 1;
    bSingle[23] = -14;
    const sSingle = makeState({
      board: bSingle,
      off: [14, 1],
      turn: 0,
      phase: 'move',
      diceRolled: [1, 2],
      diceLeft: [1, 2],
      cubeValue: 2,
    });
    const rSingle = apply(sSingle, 0, { t: 'move', from: 1, to: OFF })!;
    expect(rSingle.over).toBe(true);
    expect(rSingle.scores).toEqual([2, 0]);
    expect(rSingle.lastGameResult?.mult).toBe(1);

    // Gammon: loser off === 0, no checkers on bar or in winner's home (1..6)
    const bGammon = emptyBoard();
    bGammon[0] = 1;
    bGammon[18] = -15;
    const sGammon = makeState({
      board: bGammon,
      off: [14, 0],
      turn: 0,
      phase: 'move',
      diceRolled: [1, 2],
      diceLeft: [1, 2],
      cubeValue: 2,
    });
    const rGammon = apply(sGammon, 0, { t: 'move', from: 1, to: OFF })!;
    expect(rGammon.scores).toEqual([4, 0]);
    expect(rGammon.lastGameResult?.mult).toBe(2);

    // Backgammon via bar
    const bBgBar = emptyBoard();
    bBgBar[0] = 1;
    bBgBar[18] = -14;
    const sBgBar = makeState({
      board: bBgBar,
      bar: [0, 1],
      off: [14, 0],
      turn: 0,
      phase: 'move',
      diceRolled: [1, 2],
      diceLeft: [1, 2],
      cubeValue: 2,
    });
    const rBgBar = apply(sBgBar, 0, { t: 'move', from: 1, to: OFF })!;
    expect(rBgBar.scores).toEqual([6, 0]);
    expect(rBgBar.lastGameResult?.mult).toBe(3);

    // Backgammon via checker in winner's home (Seat 1 wins while Seat 0 has a checker on point 20)
    const bBgHome = emptyBoard();
    bBgHome[23] = -1;
    bBgHome[19] = 1; // Seat 0 inside Seat 1's home (19..24)
    bBgHome[0] = 14;
    const sBgHome = makeState({
      board: bBgHome,
      off: [0, 14],
      turn: 1,
      phase: 'move',
      diceRolled: [1, 2],
      diceLeft: [1, 2],
      cubeValue: 1,
    });
    const rBgHome = apply(sBgHome, 1, { t: 'move', from: 24, to: OFF })!;
    expect(rBgHome.scores).toEqual([0, 3]);
    expect(rBgHome.lastGameResult?.mult).toBe(3);
  });

  it('handles doubling cube take, ownership, and drop', () => {
    const s0 = makeState({ turn: 0, phase: 'roll', cubeValue: 1, cubeOwner: null }, { match: 3 });
    expect(canDouble(s0, 0)).toBe(true);
    // Any win decides a single game, so there is no doubling in it
    expect(canDouble(makeState({ turn: 0, phase: 'roll' }, { match: 1 }), 0)).toBe(false);
    expect(canDouble(s0, 1)).toBe(false);

    // Seat 0 doubles -> Seat 1 must decide
    const sOffer = apply(s0, 0, { t: 'double' })!;
    expect(sOffer.phase).toBe('cubeOffer');
    expect(sOffer.turn).toBe(1);
    expect(sOffer.cubeOfferedBy).toBe(0);
    // Seat 0 cannot roll or double while offer is pending
    expect(apply(sOffer, 0, { t: 'roll' })).toBeNull();

    // Seat 1 takes -> cubeValue = 2, cubeOwner = 1, Seat 0 rolls
    const sTaken = apply(sOffer, 1, { t: 'take' })!;
    expect(sTaken.phase).toBe('roll');
    expect(sTaken.turn).toBe(0);
    expect(sTaken.cubeValue).toBe(2);
    expect(sTaken.cubeOwner).toBe(1);
    // Seat 0 does not own the cube -> cannot redouble!
    expect(canDouble(sTaken, 0)).toBe(false);
    expect(apply(sTaken, 0, { t: 'double' })).toBeNull();

    // Seat 1 later doubles to 4, and Seat 0 drops -> Seat 1 wins 2 pts
    const s1Turn = { ...sTaken, turn: 1 as Seat };
    expect(canDouble(s1Turn, 1)).toBe(true);
    const sOffer2 = apply(s1Turn, 1, { t: 'double' })!;
    const sDrop = apply(sOffer2, 0, { t: 'drop' })!;
    expect(sDrop.over).toBe(false);
    expect(sDrop.gameNumber).toBe(2);
    expect(sDrop.scores).toEqual([0, 2]);
    expect(sDrop.log).toEqual([{ gameNumber: 1, winner: 1, mult: 1, cubeValue: 2, points: 2, byDrop: true }]);
  });

  it('enforces Crawford rule in multi-point matches and re-enables cube post-Crawford', () => {
    const b = emptyBoard();
    b[0] = 1;
    b[23] = -14;
    // Match to 3: Seat 0 wins Game 1 by Gammon (+2 pts -> score 2-0, 1 away!)
    const s0 = makeState(
      {
        board: b,
        off: [14, 1], // single win = 1 pt; wait: with score 1-0, +1 -> 2-0!
        scores: [1, 0],
        targetScore: 3,
        gameNumber: 1,
        turn: 0,
        phase: 'move',
        diceRolled: [1, 2],
        diceLeft: [1, 2],
        cubeValue: 1,
      },
      { match: 3, cube: true },
    );

    const g2 = apply(s0, 0, { t: 'move', from: 1, to: OFF })!;
    expect(g2.over).toBe(false);
    expect(g2.scores).toEqual([2, 0]);
    expect(g2.gameNumber).toBe(2);
    expect(g2.isCrawford).toBe(true);
    expect(g2.crawfordUsed).toBe(true);

    // During Crawford game, doubling is illegal for both players
    expect(canDouble({ ...g2, phase: 'roll', turn: 0 }, 0)).toBe(false);
    expect(canDouble({ ...g2, phase: 'roll', turn: 1 }, 1)).toBe(false);
    expect(apply({ ...g2, phase: 'roll', turn: 1 }, 1, { t: 'double' })).toBeNull();

    // Seat 1 wins Game 2 (score becomes 2-1) -> Game 3 is post-Crawford, cube re-enabled!
    const b2 = emptyBoard();
    b2[23] = -1;
    b2[0] = 14;
    const g2End = {
      ...g2,
      board: b2,
      bar: [0, 0] as [number, number],
      off: [1, 14] as [number, number],
      turn: 1 as Seat,
      phase: 'move' as const,
      diceRolled: [1, 2] as [number, number],
      diceLeft: [1, 2],
    };
    const g3 = apply(g2End, 1, { t: 'move', from: 24, to: OFF })!;
    expect(g3.over).toBe(false);
    expect(g3.scores).toEqual([2, 1]);
    expect(g3.gameNumber).toBe(3);
    expect(g3.isCrawford).toBe(false);
    expect(g3.crawfordUsed).toBe(true);
    expect(canDouble({ ...g3, phase: 'roll', turn: 1 }, 1)).toBe(true);
  });
});

describe('backgammon validation, parseView, and bots', () => {
  it('rejects out-of-turn, post-game, and malformed actions', () => {
    const s = makeState({ turn: 0, phase: 'roll' });
    expect(apply(s, 1, { t: 'roll' })).toBeNull();
    expect(apply(s, 0, { t: 'take' })).toBeNull();
    expect(apply({ ...s, over: true }, 0, { t: 'roll' })).toBeNull();
    expect(parseAction({ t: 'roll' })).toEqual({ t: 'roll' });
    expect(parseAction({ t: 'move', from: 0, to: 25 })).toEqual({ t: 'move', from: 0, to: 25 });
    expect(parseAction({ t: 'move', from: -1, to: 5 })).toBeNull();
    expect(parseAction({ t: 'move', from: 1, to: 26 })).toBeNull();
    expect(parseAction({ t: 'bogus' })).toBeNull();
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ match: 99, cube: 'nope', autoEnd: false })).toEqual({
      match: 1,
      cube: true,
      autoEnd: false,
    });
  });

  it('parseView round-trips valid views and rejects corrupted payloads', () => {
    const s = init(players(), { match: 5, cube: true, autoEnd: true }, 77);
    const v = view(s);
    const rt = parseView(JSON.parse(JSON.stringify(v)));
    expect(rt).toEqual(v);

    expect(parseView(null)).toBeNull();
    expect(parseView({ ...v, turn: 2 })).toBeNull();
    expect(parseView({ ...v, cubeValue: 3 })).toBeNull();
    expect(parseView({ ...v, bar: [2, 0] })).toBeNull(); // checker count != 15
    expect(parseView({ ...v, off: [1, 0] })).toBeNull(); // checker count != 15
    expect(parseView({ ...v, phase: 'cubeOffer', cubeOfferedBy: null })).toBeNull();
    expect(parseView({ ...v, diceRolled: [0, 6] })).toBeNull();
    expect(parseView({ ...v, targetScore: 3 })).toBeNull(); // mismatch with settings.match
  });

  it('bots finish single and multi-point matches via MatchRunner (autoEnd on & off)', async () => {
    const r1 = new MatchRunner(game, players(['normal', 'easy']), { match: 1, cube: true, autoEnd: true }, { manual: true });
    await playRunner(r1);
    expect(r1.over).toBe(true);
    expect(r1.summary().outcome!.winners.length).toBe(1);
    r1.stop();

    const r2 = new MatchRunner(game, players(['normal', 'normal']), { match: 3, cube: true, autoEnd: false }, { manual: true });
    await playRunner(r2);
    expect(r2.over).toBe(true);
    r2.stop();
  });

  it('keeps the last play, the race, the hits and the finished games in the view', () => {
    let s = init(players(), { match: 3, cube: false, autoEnd: true }, 5);
    const rng = makeRng(9);
    let hits = 0;
    let turns = 0;
    while (s.gameNumber === 1 && !s.over) {
      const seat = s.turn;
      const a = botMove(s, seat, 'normal', rng)!;
      const n = apply(s, seat, a)!;
      if (n.gameNumber === 1 && a.t === 'move' && n.lastMove?.hit) hits++;
      if (n.gameNumber === 1 && n.turn !== seat) {
        turns++;
        expect(n.lastPlay!.seat).toBe(seat);
        expect(n.race.length).toBe(turns + 1);
        expect(n.race[turns]).toEqual([pipCount(n.board, n.bar, 0), pipCount(n.board, n.bar, 1)]);
        expect(parseView(JSON.parse(JSON.stringify(view(n))))).toEqual(view(n));
      }
      s = n;
    }
    expect(hits).toBeGreaterThan(0);
    expect(s.hits[0] + s.hits[1]).toBe(hits);
    expect(s.log.length).toBe(1);
    expect(s.race).toEqual([[167, 167]]);
    const v = view(s);
    expect(parseView({ ...v, race: [] })).toBeNull();
    expect(parseView({ ...v, hits: [1] })).toBeNull();
    expect(parseView({ ...v, log: [{ winner: 0 }] })).toBeNull();
    expect(parseView({ ...v, lastPlay: { seat: 0, dice: [0, 1], moves: [] } })).toBeNull();
  });

  it('takes a hit back from the count when the move is undone', () => {
    const b = emptyBoard();
    b[9] = 15;
    b[7] = -1;
    b[20] = -14;
    const s = makeState({ board: b, turn: 0, phase: 'move', diceRolled: [2, 1], diceLeft: [2, 1] });
    const hit = apply(s, 0, { t: 'move', from: 10, to: 8 })!;
    expect(hit.hits).toEqual([1, 0]);
    expect(apply(hit, 0, { t: 'undoMove' })!.hits).toEqual([0, 0]);
  });

  it('exposes correct GameDef metadata, settings summary, and view summary', () => {
    expect(game.id).toBe('backgammon');
    expect(game.order).toBe(110);
    expect(game.minPlayers).toBe(2);
    expect(game.maxPlayers).toBe(2);
    expect(game.hiddenInfo).toBe(false);
    expect(game.seatColor?.(0, 2)).toBeTruthy();
    expect(game.seatColor?.(1, 2)).toBeTruthy();
    expect(game.settings.summary({ match: 5, cube: true, autoEnd: false })).toContain('Match to 5');

    const s = init(players(), { match: 3, cube: true, autoEnd: true }, 10);
    const sum = game.engine.summary(view(s));
    expect(sum.status).toBe(`${s.names[s.turn]}'s turn`);
    expect(sum.toAct).toEqual([s.turn]);
    expect(sum.outcome).toBeNull();
    expect(sum.scores).toEqual(['0/3', '0/3']);
  });
});
