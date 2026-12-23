import { describe, expect, it } from 'vitest';
import game from '../src/games/chinese-checkers';
import {
  DIST_TO_TIP,
  HOLES,
  holeByAxial,
  isLegalMovePath,
  NEIGHBORS,
  NUM_HOLES,
  NUM_POINTS,
  POINT_HOLES_10,
  POINT_HOLES_6,
  pointHoles,
  reachableMoves,
  seatStartPoints,
  targetPointFor,
} from '../src/games/chinese-checkers/board';
import {
  applyMove,
  DEFAULT_SETTINGS,
  init,
  maxMovesFor,
  parseSettings,
  type CCSettings,
  type CCState,
} from '../src/games/chinese-checkers/engine';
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

async function play(r: MatchRunner, maxSteps = 5000): Promise<void> {
  for (let i = 0; i < maxSteps && !r.over; i++) await Promise.resolve();
}

describe('chinese checkers board geometry', () => {
  it('has 121 holes: 61 central hex holes + 6 points of 10 holes (and 6-hole sub-points)', () => {
    expect(HOLES.length).toBe(121);
    expect(NUM_HOLES).toBe(121);

    const central = HOLES.filter((h) => h.point === null);
    expect(central.length).toBe(61);

    for (let p = 0; p < NUM_POINTS; p++) {
      expect(POINT_HOLES_10[p]!.length).toBe(10);
      expect(POINT_HOLES_6[p]!.length).toBe(6);
      // Tip has distance 0 to its own tip and 16 to opposite tip.
      const tipId = POINT_HOLES_10[p]![0]!;
      const oppTipId = POINT_HOLES_10[targetPointFor(p)]![0]!;
      expect(DIST_TO_TIP[p]![tipId]).toBe(0);
      expect(DIST_TO_TIP[targetPointFor(p)]![tipId]).toBe(16);
      expect(DIST_TO_TIP[p]![oppTipId]).toBe(16);
    }

    // All 121 holes are unique.
    const seen = new Set(HOLES.map((h) => `${h.q},${h.r},${h.s}`));
    expect(seen.size).toBe(121);
  });

  it('has symmetric hex adjacency with valid neighbor counts (2 at tips, 4 at base corners, 6 interior)', () => {
    for (const h of HOLES) {
      const adjs = NEIGHBORS[h.id]!;
      expect(adjs.length).toBeGreaterThanOrEqual(2);
      expect(adjs.length).toBeLessThanOrEqual(6);
      for (const nId of adjs) {
        expect(NEIGHBORS[nId]!).toContain(h.id);
        const n = HOLES[nId]!;
        const dist = (Math.abs(h.q - n.q) + Math.abs(h.r - n.r) + Math.abs(h.s - n.s)) / 2;
        expect(dist).toBe(1);
      }
      if (h.point !== null && h.rowInPoint === 0) {
        expect(adjs.length).toBe(2);
      }
    }
    // Center hole (0, 0) has 6 neighbors.
    const center = holeByAxial(0, 0)!;
    expect(NEIGHBORS[center]!.length).toBe(6);
  });

  it('assigns start points properly for 2, 3, 4, and 6 players', () => {
    expect(seatStartPoints(2)).toEqual([0, 3]);
    expect(seatStartPoints(3)).toEqual([0, 2, 4]);
    expect(seatStartPoints(4)).toEqual([0, 1, 3, 4]);
    expect(seatStartPoints(6)).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe('chinese checkers movement & jump chains', () => {
  it('supports single steps and multi-hop jump chains over any marble colour', () => {
    const board = new Array<number>(NUM_HOLES).fill(-1);
    const start = holeByAxial(0, 0)!;
    const adj1 = holeByAxial(1, 0)!;
    const land1 = holeByAxial(2, 0)!;
    const adj2 = holeByAxial(2, -1)!;
    const land2 = holeByAxial(2, -2)!;

    board[start] = 0;
    board[adj1] = 0; // own marble
    board[adj2] = 1; // opponent marble

    const reach = reachableMoves(board, start);
    // Can step to empty adjacent holes (5 empty neighbors, adj1 is occupied)
    expect(reach.has(holeByAxial(-1, 0)!)).toBe(true);
    expect(reach.has(adj1)).toBe(false);
    // Can single-jump to land1 and double-jump to land2
    expect(reach.get(land1)).toEqual([start, land1]);
    expect(reach.get(land2)).toEqual([start, land1, land2]);

    expect(isLegalMovePath(board, 0, [start, land1, land2])).toBe(true);
  });

  it('forbids moving or jumping into occupied holes, jumping over empty holes, or revisiting', () => {
    const board = new Array<number>(NUM_HOLES).fill(-1);
    const start = holeByAxial(0, 0)!;
    const adj = holeByAxial(1, 0)!;
    const land = holeByAxial(2, 0)!;
    const emptyAdj = holeByAxial(-1, 0)!;
    const emptyJumpLand = holeByAxial(-2, 0)!;

    board[start] = 0;
    board[adj] = 1;
    board[land] = 0; // occupied landing!

    const reach = reachableMoves(board, start);
    expect(reach.has(adj)).toBe(false);
    expect(reach.has(land)).toBe(false);
    expect(reach.has(emptyJumpLand)).toBe(false);
    expect(reach.has(emptyAdj)).toBe(true);

    expect(isLegalMovePath(board, 0, [start, adj])).toBe(false);
    expect(isLegalMovePath(board, 0, [start, land])).toBe(false);
    expect(isLegalMovePath(board, 0, [start, emptyJumpLand])).toBe(false);
    expect(isLegalMovePath(board, 0, [start, start])).toBe(false);
    expect(isLegalMovePath(board, 0, [start, holeByAxial(0, 1)!, start])).toBe(false);
  });
});

describe('chinese checkers engine & rules', () => {
  it.each([2, 3, 4, 6])('detects win for %i players once a player fills their target point', (n) => {
    const s0 = init(players(n), DEFAULT_SETTINGS, 1);
    // Construct a state where seat (n - 1) is 1 step away from filling its target point.
    const targetSeat = n - 1;
    const sp = s0.startPoints[targetSeat]!;
    const tp = targetPointFor(sp);
    const tgtHoles = pointHoles(tp, 10);

    const board = new Array<number>(NUM_HOLES).fill(-1);
    // Put 9 of targetSeat's marbles in tgtHoles[0..8], and place the 10th adjacent to tgtHoles[9].
    for (let k = 0; k < 9; k++) board[tgtHoles[k]!] = targetSeat;
    const lastTgt = tgtHoles[9]!;
    const outsideAdj = NEIGHBORS[lastTgt]!.find((id) => !tgtHoles.includes(id))!;

    // Give other seats their marbles in neutral spots excluding outsideAdj.
    let idx = 0;
    const neutralPool = HOLES.filter((h) => h.point === null && h.id !== outsideAdj).map((h) => h.id);
    for (let s = 0; s < n; s++) {
      if (s === targetSeat) continue;
      for (let k = 0; k < 10; k++) board[neutralPool[idx++]!] = s;
    }
    board[outsideAdj] = targetSeat;

    const nearWin: CCState = { ...s0, board, turn: targetSeat };
    const won = applyMove(nearWin, targetSeat, { t: 'move', path: [outsideAdj, lastTgt] });
    expect(won).not.toBeNull();
    expect(won!.over).toBe(true);
    expect(won!.finished).toEqual([targetSeat]);
    const sum = game.engine.summary(game.engine.view(won!, null));
    expect(sum.outcome!.winners).toEqual([targetSeat]);
  });

  it('handles anti-blocking rule: wins when opponent holds target holes and remaining holes are filled', () => {
    const s0 = init(players(2), DEFAULT_SETTINGS, 1);
    const tgtHoles = pointHoles(targetPointFor(s0.startPoints[0]!), 10);
    const board = new Array<number>(NUM_HOLES).fill(-1);

    // Seat 1 still leaves 2 marbles inside seat 0's target point (e.g. tgtHoles[0] and tgtHoles[1]).
    board[tgtHoles[0]!] = 1;
    board[tgtHoles[1]!] = 1;
    const lastHole = tgtHoles[9]!;
    const adj = NEIGHBORS[lastHole]!.find((id) => !tgtHoles.includes(id))!;
    const neutralPool = HOLES.filter((h) => h.point === null && h.id !== adj).map((h) => h.id);
    for (let k = 0; k < 8; k++) board[neutralPool[k]!] = 1;

    // Seat 0 fills 7 of the remaining 8 target holes, and steps into the 8th.
    for (let k = 2; k < 9; k++) board[tgtHoles[k]!] = 0;
    board[adj] = 0;

    // Before moving into the last hole, seat 0 has NOT won (1 empty hole remains).
    const preState: CCState = { ...s0, board, turn: 0 };
    expect(preState.over).toBe(false);

    // Moving into the last empty hole triggers anti-blocking win!
    const after = applyMove(preState, 0, { t: 'move', path: [adj, lastHole] });
    expect(after).not.toBeNull();
    expect(after!.over).toBe(true);
    expect(after!.finished).toEqual([0]);
  });

  it('does not falsely trigger anti-blocking at game start when opponent holds all 10 target holes', () => {
    const s0 = init(players(2), DEFAULT_SETTINGS, 1);
    const moves0 = reachableMoves(s0.board, pointHoles(0, 10)[6]!);
    const [dest, path] = [...moves0.entries()][0]!;
    expect(dest).toBeDefined();
    const s1 = applyMove(s0, 0, { t: 'move', path })!;
    expect(s1.over).toBe(false);
    expect(s1.finished).toEqual([]);
  });

  it('does not hand out a win for one marble in a point its owner has hardly left', () => {
    const s0 = init(players(6), DEFAULT_SETTINGS, 1);
    const tgt = pointHoles(targetPointFor(s0.startPoints[0]!), 10);
    const gap = tgt[9]!;
    const outside = NEIGHBORS[gap]!.find((id) => HOLES[id]!.point === null)!;
    const board = s0.board.slice();
    board[gap] = -1;
    board[holeByAxial(0, 0)!] = 3; // seat 3 moved one marble out
    board[pointHoles(0, 10)[9]!] = -1;
    board[outside] = 0;
    const s1 = applyMove({ ...s0, board }, 0, { t: 'move', path: [outside, gap] })!;
    expect(s1.over).toBe(false);
    expect(s1.finished).toEqual([]);
  });

  it('skips a player who is shut in, and keeps each longest chain and move count', () => {
    const s0 = init(players(2), { pieces: 6, playToEnd: false }, 1);
    const board = new Array<number>(NUM_HOLES).fill(-1);
    // Seat 1 fills its tip; seat 0 stands in every hole seat 1 could step or hop to
    const home = pointHoles(3, 6);
    home.forEach((x) => (board[x] = 1));
    pointHoles(3, 10).slice(6).forEach((x) => (board[x] = 0));
    const row = HOLES.filter((x) => x.point === null && x.r === -4);
    row.forEach((x) => (board[x.id] = 0));
    const spare = holeByAxial(0, 4)!;
    board[spare] = 0;
    const path = [spare, NEIGHBORS[spare]!.find((x) => board[x] === -1)!];
    const s1 = applyMove({ ...s0, board }, 0, { t: 'move', path })!;
    expect(s1.turn).toBe(0);
    expect(s1.counts).toEqual([1, 0]);
    expect(s1.best).toEqual([[], []]); // a step is not a hop

    let s: CCState = init(players(2), DEFAULT_SETTINGS, 1);
    const rng = makeRng(4);
    for (let i = 0; i < 30; i++) {
      const a = game.engine.bot(s, s.turn, 'hard', rng, 0)!;
      const seat = s.turn;
      const was = s.best[seat]!.length;
      s = applyMove(s, seat, a)!;
      expect(s.best[seat]!.length).toBeGreaterThanOrEqual(was);
    }
    expect(s.counts).toEqual([15, 15]);
    const v = game.engine.view(s, 0);
    expect(game.engine.parseView(v)).not.toBeNull();
    expect(game.engine.parseView({ ...v, counts: [1] })).toBeNull();
    expect(game.engine.parseView({ ...v, best: [[1], []] })).toBeNull();
    expect(game.engine.parseView({ ...v, best: undefined })).toBeNull();
  });

  it('supports pieces: 6 smaller points and playToEnd ranking', () => {
    const st: CCSettings = { pieces: 6, playToEnd: true };
    const s0 = init(players(3), st, 1);
    expect(s0.board.filter((x) => x === 0).length).toBe(6);
    expect(s0.board.filter((x) => x === 1).length).toBe(6);
    expect(s0.board.filter((x) => x === 2).length).toBe(6);

    // Seat 0 fills its 6-hole target -> game continues for seats 1 and 2.
    const tgt0 = pointHoles(targetPointFor(s0.startPoints[0]!), 6);
    const board = new Array<number>(NUM_HOLES).fill(-1);
    for (let k = 0; k < 5; k++) board[tgt0[k]!] = 0;
    const last0 = tgt0[5]!;
    const adj0 = NEIGHBORS[last0]!.find((id) => !tgt0.includes(id))!;
    board[adj0] = 0;
    for (let k = 0; k < 6; k++) board[pointHoles(s0.startPoints[1]!, 6)[k]!] = 1;
    for (let k = 0; k < 6; k++) board[pointHoles(s0.startPoints[2]!, 6)[k]!] = 2;

    const s1 = applyMove({ ...s0, board, turn: 0 }, 0, { t: 'move', path: [adj0, last0] })!;
    expect(s1.over).toBe(false);
    expect(s1.finished).toEqual([0]);
    expect(s1.turn).toBe(1);
  });

  it('enforces move cap and ranks unfinished seats by progress', () => {
    const s0 = init(players(2), DEFAULT_SETTINGS, 1);
    const cap = maxMovesFor(2);
    // Advance one marble of seat 0 forward so seat 0 leads in progress.
    const h = pointHoles(0, 10)[6]!;
    const nextH = [...reachableMoves(s0.board, h).keys()][0]!;
    const nearCap: CCState = { ...s0, moves: cap - 1 };
    const ended = applyMove(nearCap, 0, { t: 'move', path: [h, nextH] })!;
    expect(ended.over).toBe(true);
    const sum = game.engine.summary(game.engine.view(ended, null));
    expect(sum.outcome).not.toBeNull();
    expect(sum.outcome!.winners).toEqual([0]);
    expect(sum.outcome!.text).toContain('Move limit reached');
  });

  it('rejects illegal moves, out-of-turn actions, post-game actions, and malformed payloads', () => {
    const s0 = init(players(2), DEFAULT_SETTINGS, 1);
    const h0 = pointHoles(0, 10)[6]!;
    const [dest0, path0] = [...reachableMoves(s0.board, h0).entries()][0]!;

    // Out of turn
    expect(game.engine.apply(s0, 1, { t: 'move', path: [pointHoles(3, 10)[6]!, holeByAxial(0, -4)!] }, 0)).toBeNull();
    // Invalid seat
    expect(game.engine.apply(s0, -1, { t: 'move', path: path0 }, 0)).toBeNull();
    // Moving opponent's marble
    expect(game.engine.apply(s0, 0, { t: 'move', path: [pointHoles(3, 10)[6]!, dest0] }, 0)).toBeNull();
    // Game already over
    expect(game.engine.apply({ ...s0, over: true }, 0, { t: 'move', path: path0 }, 0)).toBeNull();
    // Non-adjacent jump/teleport
    expect(game.engine.apply(s0, 0, { t: 'move', path: [h0, holeByAxial(0, 0)!] }, 0)).toBeNull();

    // parseAction checks
    expect(game.engine.parseAction({ t: 'move', path: [0, 1] })).toEqual({ t: 'move', path: [0, 1] });
    expect(game.engine.parseAction({ t: 'move', path: [0] })).toBeNull();
    expect(game.engine.parseAction({ t: 'move', path: [0, 121] })).toBeNull();
    expect(game.engine.parseAction({ t: 'roll' })).toBeNull();
    expect(game.engine.parseAction(null)).toBeNull();
  });

  it('parseSettings and parseView validate cleanly', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ pieces: 6, playToEnd: true })).toEqual({ pieces: 6, playToEnd: true });
    expect(parseSettings({ pieces: 99, playToEnd: 'yes' })).toEqual(DEFAULT_SETTINGS);

    const s0 = init(players(4), DEFAULT_SETTINGS, 7);
    const h = pointHoles(0, 10)[6]!;
    const path = [...reachableMoves(s0.board, h).values()][0]!;
    const s1 = applyMove(s0, 0, { t: 'move', path })!;
    const v = game.engine.view(s1, 0);
    const roundTripped = game.engine.parseView(JSON.parse(JSON.stringify(v)));
    expect(roundTripped).toEqual(v);

    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView({ ...v, board: v.board.slice(0, 120) })).toBeNull();
    expect(game.engine.parseView({ ...v, board: v.board.map((x, i) => (i === 0 ? 5 : x)) })).toBeNull();
    // Wrong piece count (removed a marble)
    const missingMarble = v.board.slice();
    missingMarble[missingMarble.indexOf(0)] = -1;
    expect(game.engine.parseView({ ...v, board: missingMarble })).toBeNull();
    expect(game.engine.parseView({ ...v, turn: 9 })).toBeNull();
    expect(game.engine.parseView({ ...v, finished: [0, 0] })).toBeNull();
    expect(game.engine.parseView({ ...v, lastMove: { ...v.lastMove!, path: [1] } })).toBeNull();
  });
});

describe('chinese checkers bots', () => {
  it.each([2, 3, 4, 6])('bots finish a %i-player game via MatchRunner', async (n) => {
    const r = new MatchRunner(game, players(n, 'normal'), { pieces: 6 }, { manual: true });
    await play(r);
    expect(r.over).toBe(true);
    const st = r.state as CCState;
    expect(st.finished.length).toBeGreaterThanOrEqual(1);
    expect(st.moves).toBeLessThan(maxMovesFor(n));
    expect(r.summary().outcome!.winners.length).toBeGreaterThanOrEqual(1);
    r.stop();
  });

  it.each([2, 3, 4, 6])('hard bots finish a %i-player 10-piece game without hitting move cap', async (n) => {
    const r = new MatchRunner(game, players(n, 'hard'), { pieces: 10 }, { manual: true });
    await play(r);
    expect(r.over).toBe(true);
    const st = r.state as CCState;
    expect(st.finished.length).toBe(1);
    expect(st.moves).toBeLessThan(maxMovesFor(n));
    r.stop();
  });

  it('bots finish a playToEnd 3-player game', async () => {
    const r = new MatchRunner(game, players(3, 'hard'), { pieces: 6, playToEnd: true }, { manual: true });
    await play(r);
    expect(r.over).toBe(true);
    const st = r.state as CCState;
    expect(st.finished.length).toBe(2);
    r.stop();
  });

  it('hard bot beats easy bot decisively', () => {
    const playDirect = (firstIsHard: boolean, seed: number): number => {
      const p: PlayerInfo[] = firstIsHard
        ? [
            { seat: 0, name: 'Hard', kind: 'bot', botLevel: 'hard' },
            { seat: 1, name: 'Easy', kind: 'bot', botLevel: 'easy' },
          ]
        : [
            { seat: 0, name: 'Easy', kind: 'bot', botLevel: 'easy' },
            { seat: 1, name: 'Hard', kind: 'bot', botLevel: 'hard' },
          ];
      let s = init(p, { pieces: 6, playToEnd: false }, seed);
      const rng = makeRng(seed);
      while (!s.over) {
        const level = p[s.turn]!.botLevel!;
        const act = game.engine.bot(s, s.turn, level, rng, 0)!;
        s = applyMove(s, s.turn, act)!;
      }
      const winners = game.engine.summary(game.engine.view(s, null)).outcome!.winners;
      const hardSeat = firstIsHard ? 0 : 1;
      return winners.includes(hardSeat) ? 1 : 0;
    };

    let hardWins = 0;
    const games = 8;
    for (let i = 0; i < games; i++) {
      hardWins += playDirect(i % 2 === 0, 100 + i);
    }
    expect(hardWins).toBeGreaterThanOrEqual(7);
  });
});
