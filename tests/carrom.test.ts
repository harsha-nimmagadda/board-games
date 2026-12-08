import { describe, expect, it } from 'vitest';
import game from '../src/games/carrom';
import {
  DEFAULT_SETTINGS,
  applyStrike,
  countRemaining,
  init,
  parseSettings,
  type CarromSettings,
  type CarromState,
} from '../src/games/carrom/engine';
import {
  BASELINE_MAX,
  BASELINE_MIN,
  BASELINE_OFFSET,
  MAX_STEPS,
  MAX_STRIKE_ANGLE,
  PIECE_R,
  POCKETS,
  STRIKER_R,
  createInitialPieces,
  createSim,
  localToBoardPoint,
  simEnergy,
  simulateShot,
  stepSim,
  type BoardPiece,
} from '../src/games/carrom/physics';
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

function emptyPieces(): BoardPiece[] {
  return createInitialPieces().map((p) => ({ ...p, pocketed: true }));
}

function withPiece(pieces: BoardPiece[], id: number, x: number, y: number): void {
  const p = pieces.find((q) => q.id === id)!;
  p.pocketed = false;
  p.x = x;
  p.y = y;
}

function stateWith(overrides: Partial<CarromState>, stOverrides: Partial<CarromSettings> = {}): CarromState {
  const base = init(players(overrides.names?.length ?? 2), { ...DEFAULT_SETTINGS, ...stOverrides }, 42);
  return { ...base, ...overrides };
}

/** Aim angle from striker at (x, 1 - BASELINE_OFFSET) on side 0 to board point (tx, ty). */
function aimAngleSide0(x: number, tx: number, ty: number): number {
  const sy = 1 - BASELINE_OFFSET;
  return Math.atan2(tx - x, sy - ty);
}

async function playWithCap(r: MatchRunner, maxShots = 400): Promise<void> {
  for (let i = 0; i < maxShots * 4 && !r.over; i++) {
    await Promise.resolve();
    if ((r.state as CarromState).moves >= maxShots) break;
  }
}

describe('carrom physics', () => {
  it('is strictly deterministic: identical shots produce identical outcomes', () => {
    const pieces = createInitialPieces();
    const strike = { x: 0.48, angle: 0.03, power: 0.92 };
    const r1 = simulateShot(pieces, strike, 0);
    const r2 = simulateShot(pieces, strike, 0);
    expect(r1).toEqual(r2);
    expect(r1.anyHit).toBe(true);
    expect(r1.steps).toBeLessThan(MAX_STEPS);
    expect(r1.finalEnergy).toBe(0);
  });

  it('pockets a piece aligned toward a corner pocket', () => {
    const pieces = emptyPieces();
    // Place white piece 1 on the line from striker (0.5, 0.855) to top-right pocket
    const pk = POCKETS[1]!;
    const sx = 0.5;
    const sy = 1 - BASELINE_OFFSET;
    const tx = sx + (pk.x - sx) * 0.65;
    const ty = sy + (pk.y - sy) * 0.65;
    withPiece(pieces, 1, tx, ty);

    const angle = aimAngleSide0(sx, tx, ty);
    const res = simulateShot(pieces, { x: sx, angle, power: 0.7 }, 0);
    expect(res.pieces.find((p) => p.id === 1)!.pocketed).toBe(true);
    expect(res.pocketedOrder.some((e) => e.id === 1)).toBe(true);
  });

  it('rebounds cleanly off cushions', () => {
    const pieces = emptyPieces();
    // Shoot striker angled into the right cushion without any pieces
    const sim = createSim(pieces, { x: 0.65, angle: 0.8, power: 0.65 }, 0);
    let wallHits = 0;
    for (let i = 0; i < MAX_STEPS; i++) {
      const ev = stepSim(sim);
      wallHits += ev.wallHits;
      if (!ev.moving) break;
    }
    expect(wallHits).toBeGreaterThanOrEqual(1);
    const striker = sim.bodies.find((b) => b.id === -1)!;
    expect(striker.x).toBeGreaterThanOrEqual(STRIKER_R);
    expect(striker.x).toBeLessThanOrEqual(1 - STRIKER_R);
    // Reflected off right wall back leftward (x < 0.9)
    expect(striker.x).toBeLessThan(0.9);
  });

  it('monotonically decreases kinetic energy to zero within step cap', () => {
    const pieces = createInitialPieces();
    const sim = createSim(pieces, { x: 0.5, angle: 0.02, power: 1.0 }, 0);
    let prevE = simEnergy(sim);
    expect(prevE).toBeGreaterThan(0);

    for (let i = 0; i < MAX_STEPS; i++) {
      const ev = stepSim(sim);
      const currE = simEnergy(sim);
      expect(currE).toBeLessThanOrEqual(prevE + 1e-12);
      prevE = currE;
      if (!ev.moving) break;
    }

    expect(sim.steps).toBeLessThan(MAX_STEPS);
    expect(simEnergy(sim)).toBe(0);
  });
});

describe('carrom rules & engine', () => {
  it('continues turn when own piece is pocketed, and passes when missed', () => {
    const pieces = emptyPieces();
    const pk = POCKETS[0]!;
    const sx = 0.5;
    const sy = 1 - BASELINE_OFFSET;
    const tx = sx + (pk.x - sx) * 0.6;
    const ty = sy + (pk.y - sy) * 0.6;
    withPiece(pieces, 1, tx, ty);
    withPiece(pieces, 2, 0.7, 0.3);
    withPiece(pieces, 10, 0.8, 0.4);
    withPiece(pieces, 0, 0.5, 0.5);

    const s0 = stateWith({ pieces, turn: 0 });
    const afterSink = applyStrike(s0, 0, { t: 'strike', x: sx, angle: aimAngleSide0(sx, tx, ty), power: 0.7 })!;
    expect(afterSink).not.toBeNull();
    expect(afterSink.pieces.find((p) => p.id === 1)!.pocketed).toBe(true);
    expect(afterSink.turn).toBe(0);
    expect(afterSink.lastShot!.continueTurn).toBe(true);

    // Next shot misses into empty space
    const afterMiss = applyStrike(afterSink, 0, { t: 'strike', x: 0.25, angle: 0, power: 0.3 })!;
    expect(afterMiss.turn).toBe(1);
    expect(afterMiss.lastShot!.continueTurn).toBe(false);
  });

  it('handles striker foul by losing turn and returning one pocketed own piece to centre', () => {
    const pieces = emptyPieces();
    // Piece 1 already pocketed; piece 2 and 10 and queen still on board
    withPiece(pieces, 2, 0.75, 0.4);
    withPiece(pieces, 10, 0.25, 0.4);
    withPiece(pieces, 0, 0.6, 0.6);

    const s0 = stateWith({ pieces, turn: 0 });
    // Aim striker straight into top-left pocket!
    const pk = POCKETS[0]!;
    const sx = 0.25;
    const angle = aimAngleSide0(sx, pk.x, pk.y);
    const afterFoul = applyStrike(s0, 0, { t: 'strike', x: sx, angle, power: 0.85 })!;
    expect(afterFoul.lastShot!.foul).toBe(true);
    expect(afterFoul.turn).toBe(1);
    // Pocketed piece 1 returned near centre
    const returned = afterFoul.pieces.find((p) => p.id === 1)!;
    expect(returned.pocketed).toBe(false);
    expect(Math.hypot(returned.x - 0.5, returned.y - 0.5)).toBeLessThan(0.1);
    expect(afterFoul.lastShot!.returned.length).toBe(1);
  });

  it('enforces Queen cover rules (same shot, next shot, fail-to-cover return, and queenCover off)', () => {
    const pk0 = POCKETS[0]!;
    const pk1 = POCKETS[1]!;
    const sy = 1 - BASELINE_OFFSET;

    // 1. Pocket Queen alone -> pending -> fail to cover on next shot -> Queen returns
    const p1 = emptyPieces();
    withPiece(p1, 0, 0.5 + (pk0.x - 0.5) * 0.6, sy + (pk0.y - sy) * 0.6);
    withPiece(p1, 1, 0.75, 0.5);
    withPiece(p1, 2, 0.7, 0.3);
    withPiece(p1, 10, 0.8, 0.4);

    let s = stateWith({ pieces: p1, turn: 0 });
    const q = s.pieces[0]!;
    s = applyStrike(s, 0, { t: 'strike', x: 0.5, angle: aimAngleSide0(0.5, q.x, q.y), power: 0.75 })!;
    expect(s.queenState).toBe('pending');
    expect(s.queenHolder).toBe(0);
    expect(s.turn).toBe(0); // gets cover shot!

    // Miss on cover shot -> Queen returns to centre and turn passes
    s = applyStrike(s, 0, { t: 'strike', x: 0.25, angle: 0, power: 0.25 })!;
    expect(s.queenState).toBe('on-board');
    expect(s.queenHolder).toBeNull();
    expect(s.pieces[0]!.pocketed).toBe(false);
    expect(s.turn).toBe(1);

    // 2. Pocket Queen alone -> pending -> pocket own piece on next shot -> covered!
    const p2 = emptyPieces();
    withPiece(p2, 0, 0.5 + (pk0.x - 0.5) * 0.6, sy + (pk0.y - sy) * 0.6);
    const w1x = 0.5 + (pk1.x - 0.5) * 0.6;
    const w1y = sy + (pk1.y - sy) * 0.6;
    withPiece(p2, 1, w1x, w1y);
    withPiece(p2, 2, 0.8, 0.6);
    withPiece(p2, 10, 0.2, 0.6);

    let s2 = stateWith({ pieces: p2, turn: 0 });
    s2 = applyStrike(s2, 0, { t: 'strike', x: 0.5, angle: aimAngleSide0(0.5, s2.pieces[0]!.x, s2.pieces[0]!.y), power: 0.75 })!;
    expect(s2.queenState).toBe('pending');
    s2 = applyStrike(s2, 0, { t: 'strike', x: 0.5, angle: aimAngleSide0(0.5, w1x, w1y), power: 0.75 })!;
    expect(s2.queenState).toBe('covered');
    expect(s2.queenHolder).toBe(0);
    expect(s2.turn).toBe(0);

    // 3. Last own piece pocketed while Queen still on board -> piece returns to centre
    const p3 = emptyPieces();
    const lastX = 0.5 + (pk1.x - 0.5) * 0.6;
    const lastY = sy + (pk1.y - sy) * 0.6;
    withPiece(p3, 1, lastX, lastY);
    withPiece(p3, 0, 0.25, 0.5); // queen still on board
    withPiece(p3, 10, 0.8, 0.5);
    const s3 = stateWith({ pieces: p3, turn: 0 });
    const afterLast = applyStrike(s3, 0, { t: 'strike', x: 0.5, angle: aimAngleSide0(0.5, lastX, lastY), power: 0.75 })!;
    expect(afterLast.over).toBe(false);
    expect(countRemaining(afterLast.pieces, 'white')).toBe(1);
    expect(afterLast.lastShot!.returned.some((r) => r.kind === 'white')).toBe(true);

    // 4. queenCover: false -> Queen covered immediately without needing own piece
    const s4 = stateWith({ pieces: p1, turn: 0 }, { queenCover: false });
    const afterNoCov = applyStrike(s4, 0, { t: 'strike', x: 0.5, angle: aimAngleSide0(0.5, q.x, q.y), power: 0.75 })!;
    expect(afterNoCov.queenState).toBe('covered');
    expect(afterNoCov.queenHolder).toBe(0);
  });

  it('scores board wins accurately and handles one / 25 / 3boards match modes', () => {
    const pk1 = POCKETS[1]!;
    const sy = 1 - BASELINE_OFFSET;
    const wx = 0.5 + (pk1.x - 0.5) * 0.6;
    const wy = sy + (pk1.y - sy) * 0.6;

    const makeNearWin = () => {
      const pcs = emptyPieces();
      withPiece(pcs, 1, wx, wy); // 1 white left
      withPiece(pcs, 10, 0.2, 0.5);
      withPiece(pcs, 11, 0.3, 0.5);
      withPiece(pcs, 12, 0.4, 0.5);
      withPiece(pcs, 13, 0.5, 0.5); // 4 black left
      return pcs;
    };

    // One board mode: 4 black + 3 queen bonus = 7 pts, match ends
    const sOne = stateWith(
      { pieces: makeNearWin(), turn: 0, queenState: 'covered', queenHolder: 0 },
      { match: 'one' },
    );
    const afterOne = applyStrike(sOne, 0, { t: 'strike', x: 0.5, angle: aimAngleSide0(0.5, wx, wy), power: 0.75 })!;
    expect(afterOne.over).toBe(true);
    expect(afterOne.teamScores).toEqual([7, 0]);
    expect(afterOne.winningTeam).toBe(0);
    expect(game.engine.summary(game.engine.view(afterOne, null)).outcome!.winners).toEqual([0]);

    // First to 25: 19 + 7 = 26 -> wins match; 10 + 7 = 17 -> starts Board 2!
    const s25Continue = stateWith(
      { pieces: makeNearWin(), turn: 0, board: 1, teamScores: [10, 0], queenState: 'covered', queenHolder: 0 },
      { match: '25' },
    );
    const afterCont = applyStrike(s25Continue, 0, { t: 'strike', x: 0.5, angle: aimAngleSide0(0.5, wx, wy), power: 0.75 })!;
    expect(afterCont.over).toBe(false);
    expect(afterCont.board).toBe(2);
    expect(afterCont.teamScores).toEqual([17, 0]);
    expect(afterCont.pieces.filter((p) => !p.pocketed).length).toBe(19);
    expect(afterCont.queenState).toBe('on-board');

    const s25Win = stateWith(
      { pieces: makeNearWin(), turn: 0, board: 3, teamScores: [19, 12], queenState: 'covered', queenHolder: 0 },
      { match: '25' },
    );
    const after25Win = applyStrike(s25Win, 0, { t: 'strike', x: 0.5, angle: aimAngleSide0(0.5, wx, wy), power: 0.75 })!;
    expect(after25Win.over).toBe(true);
    expect(after25Win.teamScores).toEqual([26, 12]);
    expect(after25Win.winningTeam).toBe(0);

    // 3 boards mode: ends after board 3 even if < 25 pts
    const s3B = stateWith(
      { pieces: makeNearWin(), turn: 0, board: 3, teamScores: [2, 12], queenState: 'covered', queenHolder: 0 },
      { match: '3boards' },
    );
    const after3B = applyStrike(s3B, 0, { t: 'strike', x: 0.5, angle: aimAngleSide0(0.5, wx, wy), power: 0.75 })!;
    expect(after3B.over).toBe(true);
    expect(after3B.teamScores).toEqual([9, 12]);
    expect(after3B.winningTeam).toBe(1);
  });

  it('rejects illegal strikes (out of turn, baseline bounds, overlap, angle > 80 deg, bad power)', () => {
    const pieces = emptyPieces();
    // Place piece right at (0.5, 1 - BASELINE_OFFSET) on seat 0's baseline
    const blPt = localToBoardPoint(0.5, 1 - BASELINE_OFFSET, 0);
    withPiece(pieces, 1, blPt.x, blPt.y);
    withPiece(pieces, 10, 0.5, 0.5);

    const s = stateWith({ pieces, turn: 0 });
    // Overlapping striker at x=0.5
    expect(applyStrike(s, 0, { t: 'strike', x: 0.5, angle: 0, power: 0.5 })).toBeNull();
    // Overlapping slightly offset within STRIKER_R + PIECE_R
    expect(applyStrike(s, 0, { t: 'strike', x: 0.5 + PIECE_R, angle: 0, power: 0.5 })).toBeNull();
    // Legal non-overlapping position at x=0.3
    expect(applyStrike(s, 0, { t: 'strike', x: 0.3, angle: 0, power: 0.5 })).not.toBeNull();
    // Out of turn
    expect(applyStrike(s, 1, { t: 'strike', x: 0.3, angle: 0, power: 0.5 })).toBeNull();
    // Outside baseline
    expect(applyStrike(s, 0, { t: 'strike', x: BASELINE_MIN - 0.05, angle: 0, power: 0.5 })).toBeNull();
    expect(applyStrike(s, 0, { t: 'strike', x: BASELINE_MAX + 0.05, angle: 0, power: 0.5 })).toBeNull();
    // Angle > 80 degrees
    expect(applyStrike(s, 0, { t: 'strike', x: 0.3, angle: MAX_STRIKE_ANGLE + 0.05, power: 0.5 })).toBeNull();
    expect(applyStrike(s, 0, { t: 'strike', x: 0.3, angle: -MAX_STRIKE_ANGLE - 0.05, power: 0.5 })).toBeNull();
    // Invalid power
    expect(applyStrike(s, 0, { t: 'strike', x: 0.3, angle: 0, power: 0 })).toBeNull();
    expect(applyStrike(s, 0, { t: 'strike', x: 0.3, angle: 0, power: 1.2 })).toBeNull();
    // Malformed actions
    expect(game.engine.parseAction(null)).toBeNull();
    expect(game.engine.parseAction({ t: 'strike', x: '0.5', angle: 0, power: 0.5 })).toBeNull();
    // Post-game
    expect(applyStrike({ ...s, over: true }, 0, { t: 'strike', x: 0.3, angle: 0, power: 0.5 })).toBeNull();
  });

  it('parseSettings clamps and parseView validates round-trips and rejects corrupted views', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ match: 'bad', queenCover: 'nope', aimGuide: 'short' })).toEqual({
      ...DEFAULT_SETTINGS,
      aimGuide: 'short',
    });

    const s0 = init(players(2), DEFAULT_SETTINGS, 7);
    const s1 = applyStrike(s0, 0, { t: 'strike', x: 0.5, angle: 0.01, power: 0.9 })!;
    const v = game.engine.view(s1, 0);
    const rt = game.engine.parseView(JSON.parse(JSON.stringify(v)));
    expect(rt).toEqual(v);

    expect(game.engine.parseView(null)).toBeNull();
    expect(game.engine.parseView({ ...v, pieces: v.pieces.slice(0, 18) })).toBeNull();
    expect(game.engine.parseView({ ...v, pieces: [{ ...v.pieces[0]!, kind: 'white' }, ...v.pieces.slice(1)] })).toBeNull();
    expect(game.engine.parseView({ ...v, turn: 4 })).toBeNull();
    expect(game.engine.parseView({ ...v, queenState: 'on-board', queenHolder: 0 })).toBeNull();
    expect(game.engine.parseView({ ...v, queenState: 'covered', queenHolder: null })).toBeNull();
    expect(game.engine.parseView({ ...v, over: true, winningTeam: null })).toBeNull();
    expect(game.engine.parseView({ ...v, lastShot: { ...v.lastShot!, strike: { x: 0.5, angle: 0, power: 2 } } })).toBeNull();
  });
});

describe('carrom bots', () => {
  it('completes 2-player and 4-player bot games within shot cap', async () => {
    for (const n of [2, 4]) {
      const r = new MatchRunner(game, players(n, 'normal'), { match: 'one' }, { manual: true });
      await playWithCap(r, 350);
      expect(r.over).toBe(true);
      const sum = r.summary();
      expect(sum.outcome).not.toBeNull();
      expect(sum.outcome!.winners.length).toBe(n === 2 ? 1 : 2);
      r.stop();
    }
  });

  it('hard bot decisions stay fast (< 300ms) and hard beats easy across seeded games', () => {
    let hardWins = 0;
    const totalGames = 6;

    for (let gIdx = 0; gIdx < totalGames; gIdx++) {
      const hardSeat = gIdx % 2;
      const ps: PlayerInfo[] = [
        { seat: 0, name: 'P0', kind: 'bot', botLevel: hardSeat === 0 ? 'hard' : 'easy' },
        { seat: 1, name: 'P1', kind: 'bot', botLevel: hardSeat === 1 ? 'hard' : 'easy' },
      ];
      let s = init(ps, { match: 'one', queenCover: true, aimGuide: 'long' }, 100 + gIdx);
      const rng = makeRng(2000 + gIdx);

      for (let shot = 0; shot < 220 && !s.over; shot++) {
        const level = ps[s.turn]!.botLevel!;
        const t0 = performance.now();
        const act = game.engine.bot(s, s.turn, level, rng, 0)!;
        const dt = performance.now() - t0;
        expect(dt).toBeLessThan(300);
        expect(act).not.toBeNull();
        const next = game.engine.apply(s, s.turn, act, 0);
        expect(next).not.toBeNull();
        s = next!;
      }

      if (s.over && s.winningTeam === hardSeat) {
        hardWins++;
      } else if (!s.over) {
        const hardRem = countRemaining(s.pieces, hardSeat === 0 ? 'white' : 'black');
        const easyRem = countRemaining(s.pieces, hardSeat === 0 ? 'black' : 'white');
        if (hardRem < easyRem) hardWins++;
      }
    }

    expect(hardWins).toBeGreaterThanOrEqual(4);
  });
});
