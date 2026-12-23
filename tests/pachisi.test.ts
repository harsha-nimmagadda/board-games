import { describe, expect, it } from 'vitest';
import game from '../src/games/pachisi';
import {
  CASTLE_TRACK_INDICES,
  CASTLE_TRACK_SET,
  isCrossCell,
  MIDDLE_COLUMNS,
  OUTER_TRACK,
  progressToCell,
  progressToTrack,
  seatArms,
} from '../src/games/pachisi/board';
import {
  AUTO_PASS_DELAY_MS,
  choicesFor,
  computeMove,
  cowrieScore,
  DEFAULT_SETTINGS,
  init,
  movePiece,
  parseSettings,
  passTurn,
  throwCowries,
  tick,
  type PachisiSettings,
  type PachisiState,
} from '../src/games/pachisi/engine';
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

/** Find a mulberry32 rng state whose next 6 cowrie tosses sum to `wantMouths`. */
function seedForMouths(wantMouths: number, start = 1): number {
  for (let s = start; s < start + 50000; s++) {
    const r = makeRng(s);
    let m = 0;
    for (let i = 0; i < 6; i++) m += r.int(2);
    if (m === wantMouths) return s;
  }
  throw new Error(`No seed found for mouths=${wantMouths}`);
}

const seedForScore = (wantScore: number, start = 1): number => {
  const mouthsMap: Record<number, number> = { 25: 0, 10: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 };
  return seedForMouths(mouthsMap[wantScore]!, start);
};

const stateWith = (overrides: Partial<PachisiState>, stOverrides: Partial<PachisiSettings> = {}): PachisiState => {
  const n = overrides.names?.length ?? overrides.pieces?.length ?? 2;
  const base = init(players(n), { ...DEFAULT_SETTINGS, ...stOverrides }, 42, 0);
  return { ...base, ...overrides };
};

async function play(r: MatchRunner, maxSteps = 60000): Promise<void> {
  for (let i = 0; i < maxSteps && !r.over; i++) await Promise.resolve();
}

describe('pachisi board geometry', () => {
  it('has 68 unique outer track cells, 4x7 middle cells, 12 symmetric castles inside 19x19 cross', () => {
    expect(OUTER_TRACK.length).toBe(68);
    const outerSet = new Set(OUTER_TRACK.map((c) => `${c.col},${c.row}`));
    expect(outerSet.size).toBe(68);

    for (const c of OUTER_TRACK) {
      expect(isCrossCell(c.col, c.row)).toBe(true);
    }

    for (let arm = 0; arm < 4; arm++) {
      expect(MIDDLE_COLUMNS[arm]!.length).toBe(7);
      for (const mc of MIDDLE_COLUMNS[arm]!) {
        expect(isCrossCell(mc.col, mc.row)).toBe(true);
        expect(outerSet.has(`${mc.col},${mc.row}`)).toBe(false);
      }
    }

    expect(CASTLE_TRACK_INDICES.length).toBe(12);
    expect(CASTLE_TRACK_SET.size).toBe(12);

    // Seat arms: 2p opposite (0,2), 3p (0,1,2), 4p (0,1,2,3)
    expect(seatArms(2)).toEqual([0, 2]);
    expect(seatArms(3)).toEqual([0, 1, 2]);
    expect(seatArms(4)).toEqual([0, 1, 2, 3]);
  });

  it('travels down own middle col, anticlockwise around outer track, and back up own middle col', () => {
    // Red (arm 0): down (9,11)..(9,17), tip (9,18) at pos 8, right col (10,18) at pos 9, ..., (8,18) at pos 75,
    // back onto tip (9,18) at pos 76, up (9,17)..(9,11) at 77..83, home at 84.
    expect(progressToCell(0, 1)).toEqual({ col: 9, row: 11 });
    expect(progressToCell(0, 7)).toEqual({ col: 9, row: 17 });
    expect(progressToCell(0, 8)).toEqual({ col: 9, row: 18 });
    expect(progressToCell(0, 9)).toEqual({ col: 10, row: 18 });
    expect(progressToCell(0, 25)).toEqual({ col: 18, row: 9 }); // Right tip
    expect(progressToCell(0, 42)).toEqual({ col: 9, row: 0 });  // Top tip
    expect(progressToCell(0, 59)).toEqual({ col: 0, row: 9 });  // Left tip
    expect(progressToCell(0, 75)).toEqual({ col: 8, row: 18 });
    expect(progressToCell(0, 76)).toEqual({ col: 9, row: 18 });
    expect(progressToCell(0, 77)).toEqual({ col: 9, row: 17 });
    expect(progressToCell(0, 83)).toEqual({ col: 9, row: 11 });
  });
});

describe('pachisi cowrie throws & rules', () => {
  it('maps 6 cowrie mouths-up counts (0..6) to scores [25,10,2,3,4,5,6] with binomial distribution', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(cowrieScore)).toEqual([25, 10, 2, 3, 4, 5, 6]);

    const counts = new Map<number, number>();
    let s = init(players(2), DEFAULT_SETTINGS, 12345, 0);
    const N = 6400;
    for (let i = 0; i < N; i++) {
      const next = throwCowries({ ...s, throwsLeft: 1, banked: [] }, 0, i)!;
      const roll = next.lastRoll!;
      const mouths = roll.shells.reduce((a, b) => a + b, 0);
      expect(roll.shells.length).toBe(6);
      expect(roll.score).toBe(cowrieScore(mouths));
      expect(roll.bonusThrow).toBe(roll.score === 6 || roll.score === 10 || roll.score === 25);
      counts.set(roll.score, (counts.get(roll.score) ?? 0) + 1);
      s = next;
    }

    // Expected counts out of 6400: 25->100, 10->600, 2->1500, 3->2000, 4->1500, 5->600, 6->100
    expect(counts.get(25)!).toBeGreaterThan(50);
    expect(counts.get(25)!).toBeLessThan(165);
    expect(counts.get(10)!).toBeGreaterThan(480);
    expect(counts.get(10)!).toBeLessThan(720);
    expect(counts.get(3)!).toBeGreaterThan(1800);
    expect(counts.get(3)!).toBeLessThan(2200);
    expect(counts.get(6)!).toBeGreaterThan(50);
    expect(counts.get(6)!).toBeLessThan(165);
  });

  it('enforces entry grace throws (10&25 default vs 6,10&25 setting)', () => {
    // Under default 10&25, piece at 0 cannot enter on 2..6, can enter on 10 or 25
    const sDef = stateWith({ pieces: [[0, 0, 0, 0], [0, 0, 0, 0]] }, { graceThrows: '10,25' });
    for (const r of [2, 3, 4, 5, 6]) {
      expect(computeMove(sDef, 0, 0, r)).toBeNull();
    }
    expect(computeMove(sDef, 0, 0, 10)?.to).toBe(10);
    expect(computeMove(sDef, 0, 0, 25)?.to).toBe(25);

    // Under 6,10&25, 6 also allows entry from 0
    const s6 = stateWith({ pieces: [[0, 0, 0, 0], [0, 0, 0, 0]] }, { graceThrows: '6,10,25' });
    expect(computeMove(s6, 0, 0, 6)?.to).toBe(6);
    expect(computeMove(s6, 0, 0, 5)).toBeNull();
  });

  it('banks multiple throws in a turn and allows splitting them across pieces in any order', () => {
    let s = stateWith({ pieces: [[0, 12, 0, 0], [0, 0, 0, 0]], rng: seedForScore(10) });
    s = throwCowries(s, 0)!;
    expect(s.banked).toEqual([10]);
    expect(s.throwsLeft).toBe(1); // 10 grants another throw
    expect(s.turn).toBe(0);

    s = throwCowries({ ...s, rng: seedForScore(6) }, 0)!;
    expect(s.banked).toEqual([10, 6]);
    expect(s.throwsLeft).toBe(1); // 6 also grants another throw

    s = throwCowries({ ...s, rng: seedForScore(4) }, 0)!;
    expect(s.banked).toEqual([10, 6, 4]);
    expect(s.throwsLeft).toBe(0);

    // Split throws: use index 2 (4) on piece 1 (12 -> 16), then index 0 (10) on piece 0 (0 -> 10), then index 0 (6) on piece 0 (10 -> 16)
    s = movePiece(s, 0, 1, 2)!;
    expect(s.pieces[0]![1]).toBe(16);
    expect(s.banked).toEqual([10, 6]);
    expect(s.turn).toBe(0);

    s = movePiece(s, 0, 0, 0)!;
    expect(s.pieces[0]![0]).toBe(10);
    expect(s.banked).toEqual([6]);
    expect(s.turn).toBe(0);

    s = movePiece(s, 0, 0, 0)!;
    expect(s.pieces[0]![0]).toBe(16);
    expect(s.banked).toEqual([]);
    expect(s.turn).toBe(1); // turn passes to seat 1 after all banked throws used
    expect(s.throwsLeft).toBe(1);
  });

  it('supports passTurn and auto-pass tick when no move is possible', () => {
    // Seat 0 throws 4 with all pieces at 0 -> no legal move -> must pass
    let s = stateWith({ pieces: [[0, 0, 0, 0], [0, 0, 0, 0]], rng: seedForScore(4) });
    s = throwCowries(s, 0, 1000)!;
    expect(s.throwsLeft).toBe(0);
    expect(s.banked).toEqual([4]);
    expect(s.turn).toBe(0);

    // Cannot pass before delay on tick
    expect(tick(s, 1000 + AUTO_PASS_DELAY_MS - 1)).toBeNull();
    const ticked = tick(s, 1000 + AUTO_PASS_DELAY_MS)!;
    expect(ticked.turn).toBe(1);
    expect(ticked.banked).toEqual([]);
    expect(ticked.throwsLeft).toBe(1);

    // Explicit pass works immediately
    const passed = passTurn(s, 0, 1100)!;
    expect(passed.turn).toBe(1);
    expect(passed.banked).toEqual([]);

    // Overshoot-only banked throw can also be passed
    const sOver = stateWith({ pieces: [[82, 84, 84, 84], [0, 0, 0, 0]], throwsLeft: 0, banked: [5] });
    expect(passTurn(sOver, 0, 0)!.turn).toBe(1);
  });

  it('captures opponents on unprotected squares, grants extraOnCapture when ON, and protects castles', () => {
    // Seat 0 (arm 0) at pos 10 -> outer track 2. Seat 1 (2p -> arm 2) at pos 44 -> track (34 + 36) % 68 = 2.
    // Track 2 is NOT a castle! Seat 0 at pos 8 + roll 2 -> pos 10 (track 2) -> captures Seat 1!
    const sCap = stateWith(
      { pieces: [[8, 0, 0, 0], [44, 0, 0, 0]], throwsLeft: 0, banked: [2] },
      { extraOnCapture: true },
    );
    const afterCap = movePiece(sCap, 0, 0, 0)!;
    expect(afterCap.pieces[0]![0]).toBe(10);
    expect(afterCap.pieces[1]![0]).toBe(0); // sent back to centre
    expect(afterCap.captures[0]).toBe(1);
    expect(afterCap.turn).toBe(0);
    expect(afterCap.throwsLeft).toBe(1); // extra throw granted!
    expect(afterCap.lastMove!.captured).toEqual([{ seat: 1, piece: 0 }]);

    // With extraOnCapture OFF: victim still captured, no extra throw
    const sNoExtra = stateWith(
      { pieces: [[8, 0, 0, 0], [44, 0, 0, 0]], throwsLeft: 0, banked: [2] },
      { extraOnCapture: false },
    );
    const afterNoExtra = movePiece(sNoExtra, 0, 0, 0)!;
    expect(afterNoExtra.pieces[1]![0]).toBe(0);
    expect(afterNoExtra.turn).toBe(1);

    // Castle square test: track 4 is a castle (arm 0 pos 12 -> track 4; arm 2 pos 46 -> (34+38)%68 = 4).
    const sCastle = stateWith({ pieces: [[10, 0, 0, 0], [46, 0, 0, 0]], throwsLeft: 0, banked: [2] });
    const afterCastle = movePiece(sCastle, 0, 0, 0)!;
    expect(afterCastle.pieces[0]![0]).toBe(12);
    expect(afterCastle.pieces[1]![0]).toBe(46); // safe on castle!
    expect(afterCastle.lastMove!.captured).toEqual([]);
    expect(afterCastle.turn).toBe(1);
  });

  it('4-player teams: partners never capture each other, share castles, skip finished partner, and win together', () => {
    // 4 players with teams ON: Seat 0 (arm 0) and Seat 2 (arm 2) are partners!
    // Seat 0 at pos 8 + 2 -> pos 10 (track 2). Seat 2 at pos 44 (track 2). Non-castle square!
    const sPartner = stateWith(
      {
        names: ['P0', 'P1', 'P2', 'P3'],
        arms: [0, 1, 2, 3],
        pieces: [[8, 0, 0, 0], [0, 0, 0, 0], [44, 0, 0, 0], [0, 0, 0, 0]],
        throwsLeft: 0,
        banked: [2],
      },
      { teams: true },
    );
    const afterPartner = movePiece(sPartner, 0, 0, 0)!;
    expect(afterPartner.pieces[2]![0]).toBe(44); // partner NOT captured!
    expect(afterPartner.lastMove!.captured).toEqual([]);

    // With teams OFF, Seat 0 DOES capture Seat 2 on the same square
    const afterFFA = movePiece({ ...sPartner, settings: { ...DEFAULT_SETTINGS, teams: false } }, 0, 0, 0)!;
    expect(afterFFA.pieces[2]![0]).toBe(0);
    expect(afterFFA.lastMove!.captured).toEqual([{ seat: 2, piece: 0 }]);

    // Seat 0 finishes all 4 pieces while partner Seat 2 still has a piece at 80 -> game continues & skips Seat 0!
    let sFinishOne = stateWith(
      {
        names: ['P0', 'P1', 'P2', 'P3'],
        arms: [0, 1, 2, 3],
        pieces: [[81, 84, 84, 84], [10, 0, 0, 0], [80, 84, 84, 84], [10, 0, 0, 0]],
        throwsLeft: 0,
        banked: [3],
      },
      { teams: true },
    );
    sFinishOne = movePiece(sFinishOne, 0, 0, 0)!;
    expect(sFinishOne.pieces[0]).toEqual([84, 84, 84, 84]);
    expect(sFinishOne.over).toBe(false);
    expect(sFinishOne.turn).toBe(1);

    // When Seat 3 passes back toward Seat 0, Seat 0 is skipped -> turn lands on Seat 1 -> ... -> Seat 2 finishes -> Team [0, 2] wins!
    const sSkip0 = stateWith(
      {
        names: ['P0', 'P1', 'P2', 'P3'],
        arms: [0, 1, 2, 3],
        pieces: [[84, 84, 84, 84], [10, 0, 0, 0], [80, 84, 84, 84], [10, 0, 0, 0]],
        turn: 3,
        throwsLeft: 0,
        banked: [25], // 10+25=35 valid, wait: pass needs no legal move -> banked [2] with piece at 83? No, test passTurn skipping seat 0:
      },
      { teams: true },
    );
    const sPass3 = passTurn({ ...sSkip0, pieces: [[84, 84, 84, 84], [10, 0, 0, 0], [80, 84, 84, 84], [82, 84, 84, 84]], banked: [4] }, 3)!;
    expect(sPass3.turn).toBe(1); // skipped finished seat 0!

    const sTeamWin = movePiece({ ...sFinishOne, turn: 2, throwsLeft: 0, banked: [4] }, 2, 0, 0)!;
    expect(sTeamWin.over).toBe(true);
    expect(sTeamWin.winners).toEqual([0, 2]);
    const sum = game.engine.summary(game.engine.view(sTeamWin, null));
    expect(sum.outcome!.winners).toEqual([0, 2]);
  });

  it('keeps the best turn of each player, over several throws, and starts again each turn', () => {
    let s = stateWith({ rng: seedForScore(10) });
    s = throwCowries(s, 0, 0)!;
    s = throwCowries({ ...s, rng: seedForScore(4) }, 0, 0)!;
    expect(s.best).toEqual([14, 0]);
    s = movePiece(s, 0, 0, 0)!;
    s = movePiece(s, 0, 0, 0)!;
    expect(s.turn).toBe(1);
    s = throwCowries({ ...s, rng: seedForScore(3) }, 1, 0)!;
    expect(s.best).toEqual([14, 3]);
    expect(passTurn(s, 1, 0)!.thrown).toBe(0);
    const v = JSON.parse(JSON.stringify(game.engine.view(s, null)));
    expect(game.engine.parseView({ ...v, best: [1] })).toBeNull();
    expect(game.engine.parseView({ ...v, best: undefined })).toBeNull();
  });

  it('counts pieces on the same square as one choice', () => {
    const s = stateWith({ pieces: [[0, 0, 12, 12], [0, 0, 0, 0]] });
    expect(choicesFor(s, 0, 10)).toEqual([0, 2]);
    expect(choicesFor(s, 0, 4)).toEqual([2]);
  });

  it('requires full circuit and exact throw to reach home (84)', () => {
    // At pos 80, remaining is 4: roll 5 is illegal, roll 3 (landing at 83 = 1 short) is illegal, roll 4 reaches 84 and wins 2p match
    const s = stateWith({ pieces: [[80, 84, 84, 84], [10, 0, 0, 0]], throwsLeft: 0, banked: [5] });
    expect(computeMove(s, 0, 0, 5)).toBeNull();
    expect(computeMove(s, 0, 0, 3)).toBeNull();
    expect(movePiece(s, 0, 0, 0)).toBeNull();

    const sExact = stateWith({ pieces: [[80, 84, 84, 84], [10, 0, 0, 0]], throwsLeft: 0, banked: [4] });
    const won = movePiece(sExact, 0, 0, 0)!;
    expect(won.pieces[0]![0]).toBe(84);
    expect(won.over).toBe(true);
    expect(won.winners).toEqual([0]);
    expect(progressToTrack(0, 76)).toBe(0); // verified full circuit back to own tip
  });

  it('rejects illegal actions and validates parseAction / parseSettings / parseView', () => {
    const s = stateWith({ pieces: [[10, 0, 0, 0], [0, 0, 0, 0]], turn: 0, throwsLeft: 1, banked: [] });
    expect(game.engine.apply(s, 1, { t: 'throw' }, 0)).toBeNull();
    expect(game.engine.apply(s, 0, { t: 'pass' }, 0)).toBeNull(); // throwsLeft > 0
    expect(game.engine.apply(s, 0, { t: 'move', piece: 0, use: 0 }, 0)).toBeNull(); // no banked throws
    expect(game.engine.apply({ ...s, over: true }, 0, { t: 'throw' }, 0)).toBeNull();

    expect(game.engine.parseAction({ t: 'throw' })).toEqual({ t: 'throw' });
    expect(game.engine.parseAction({ t: 'pass' })).toEqual({ t: 'pass' });
    expect(game.engine.parseAction({ t: 'move', piece: 3, use: 0 })).toEqual({ t: 'move', piece: 3, use: 0 });
    expect(game.engine.parseAction({ t: 'move', piece: 4, use: 0 })).toBeNull();
    expect(game.engine.parseAction({ t: 'move', piece: 0, use: -1 })).toBeNull();
    expect(game.engine.parseAction(null)).toBeNull();

    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ graceThrows: 'bad', teams: 'yes', extraOnCapture: false })).toEqual({
      ...DEFAULT_SETTINGS,
      extraOnCapture: false,
    });

    // parseView round-trip & corruption rejection
    let s2 = throwCowries({ ...s, rng: seedForScore(10) }, 0, 100)!;
    s2 = throwCowries({ ...s2, rng: seedForScore(4) }, 0, 200)!;
    const v1 = game.engine.view(s2, 0);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(v1)))).toEqual(v1);

    const s3 = movePiece(s2, 0, 1, 0, 300)!; // piece 1 from 0 -> 10
    const v2 = game.engine.view(s3, null);
    expect(game.engine.parseView(JSON.parse(JSON.stringify(v2)))).toEqual(v2);

    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView({ ...v2, arms: [0, 1] })).toBeNull();
    expect(game.engine.parseView({ ...v2, pieces: [[85, 0, 0, 0], [0, 0, 0, 0]] })).toBeNull();
    expect(game.engine.parseView({ ...v2, banked: [7] })).toBeNull();
    expect(game.engine.parseView({ ...v2, over: true, winners: [] })).toBeNull();
    expect(game.engine.parseView({ ...v2, lastMove: { ...v2.lastMove!, path: [{ col: 0, row: 0 }] } })).toBeNull();
  });
});

describe('pachisi bots & MatchRunner', () => {
  it.each([2, 3, 4])('bots finish a %i-player game with default settings via MatchRunner', async (n) => {
    const r = new MatchRunner(game, players(n, 'normal'), DEFAULT_SETTINGS, { manual: true });
    await play(r, 80000);
    expect(r.over).toBe(true);
    const sum = r.summary();
    expect(sum.outcome!.winners.length).toBe(n === 4 ? 2 : 1);
    r.stop();
  });

  it('bots finish a 4-player free-for-all game with 6,10&25 grace throws', async () => {
    const r = new MatchRunner(game, players(4, 'hard'), { graceThrows: '6,10,25', teams: false }, { manual: true });
    await play(r, 80000);
    expect(r.over).toBe(true);
    expect(r.summary().outcome!.winners.length).toBe(1);
    r.stop();
  });

  it('hard bot beats easy bot in 2-player and 4-player team matches', () => {
    // 2-player head-to-head
    const games2p = 30;
    let hardWins = 0;
    let easyWins = 0;

    for (let g = 0; g < games2p; g++) {
      const hardSeat = g % 2;
      const p: PlayerInfo[] = [
        { seat: 0, name: 'P0', kind: 'bot', botLevel: hardSeat === 0 ? 'hard' : 'easy' },
        { seat: 1, name: 'P1', kind: 'bot', botLevel: hardSeat === 1 ? 'hard' : 'easy' },
      ];
      let s = init(p, { ...DEFAULT_SETTINGS, graceThrows: '6,10,25' }, 2000 + g, 0);
      const botRng = makeRng(7000 + g);
      let steps = 0;
      while (!s.over && steps < 10000) {
        const lvl = p[s.turn]!.botLevel!;
        const act = game.engine.bot(s, s.turn, lvl, botRng, steps);
        expect(act).not.toBeNull();
        const next = game.engine.apply(s, s.turn, act!, steps);
        expect(next).not.toBeNull();
        s = next!;
        steps++;
      }
      expect(s.over).toBe(true);
      if (s.winners[0] === hardSeat) hardWins++;
      else easyWins++;
    }
    expect(hardWins).toBeGreaterThan(easyWins);

    // 4-player 2v2 teams: Team 0 (seats 0,2 = hard) vs Team 1 (seats 1,3 = easy)
    const games4p = 20;
    let hardTeamWins = 0;
    let easyTeamWins = 0;
    for (let g = 0; g < games4p; g++) {
      const hardEven = g % 2 === 0;
      const p: PlayerInfo[] = [0, 1, 2, 3].map((seat) => ({
        seat,
        name: `P${seat}`,
        kind: 'bot' as const,
        botLevel: (seat % 2 === 0) === hardEven ? 'hard' : 'easy',
      }));
      let s = init(p, { ...DEFAULT_SETTINGS, teams: true, graceThrows: '6,10,25' }, 4000 + g, 0);
      const botRng = makeRng(9000 + g);
      let steps = 0;
      while (!s.over && steps < 15000) {
        const lvl = p[s.turn]!.botLevel!;
        const act = game.engine.bot(s, s.turn, lvl, botRng, steps);
        expect(act).not.toBeNull();
        const next = game.engine.apply(s, s.turn, act!, steps);
        expect(next).not.toBeNull();
        s = next!;
        steps++;
      }
      expect(s.over).toBe(true);
      const hardSeats = hardEven ? [0, 2] : [1, 3];
      if (s.winners[0] === hardSeats[0]) hardTeamWins++;
      else easyTeamWins++;
    }
    expect(hardTeamWins).toBeGreaterThan(easyTeamWins);
  });
});
