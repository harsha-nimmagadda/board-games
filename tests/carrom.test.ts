import { describe, expect, it } from 'vitest';
import game from '../src/games/carrom';
import {
  DEFAULT_SETTINGS,
  MAX_DRY_SHOTS,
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
  POCKET_R,
  STRIKER_R,
  createInitialPieces,
  createSim,
  isStrikerPlacementFree,
  localToBoardPoint,
  simEnergy,
  simulateShot,
  stepSim,
  type BoardPiece,
  type Side,
} from '../src/games/carrom/physics';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';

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

  it('handles high-speed pocket-mouth and cushion-corner shots cleanly', () => {
    // Shoot directly toward and grazing the top-left pocket mouth & adjacent cushions at max power
    const pk = POCKETS[0]!;
    for (let offset = -0.05; offset <= 0.05; offset += 0.004) {
      const pieces = emptyPieces();
      withPiece(pieces, 0, 0.14, 0.14);
      withPiece(pieces, 1, 0.09, 0.09);
      const sx = 0.28;
      const angle = aimAngleSide0(sx, pk.x + offset, pk.y);
      const sim = createSim(pieces, { x: sx, angle, power: 1.0 }, 0);
      for (let s = 0; s < MAX_STEPS; s++) {
        const ev = stepSim(sim);
        for (const b of sim.bodies) {
          if (b.pocketed) continue;
          expect(b.x).toBeGreaterThanOrEqual(b.r - 1e-7);
          expect(b.x).toBeLessThanOrEqual(1 - b.r + 1e-7);
          expect(b.y).toBeGreaterThanOrEqual(b.r - 1e-7);
          expect(b.y).toBeLessThanOrEqual(1 - b.r + 1e-7);
        }
        if (!ev.moving) break;
      }
    }
  });

  it('never lets pieces escape or overlap across 2000 random strong break shots', () => {
    const rng = makeRng(2026);
    const startPieces = createInitialPieces();
    const minDist = 2 * PIECE_R - 1e-4;
    let outOfBounds = 0;
    let overlaps = 0;

    for (let i = 0; i < 2000; i++) {
      const side = (i % 4) as Side;
      const x = BASELINE_MIN + rng.next() * (BASELINE_MAX - BASELINE_MIN);
      const angle = (rng.next() * 2 - 1) * MAX_STRIKE_ANGLE;
      const power = 0.75 + rng.next() * 0.25;
      const res = simulateShot(startPieces, { x, angle, power }, side);

      for (let a = 0; a < res.pieces.length; a++) {
        const pa = res.pieces[a]!;
        if (pa.pocketed) continue;
        if (
          !Number.isFinite(pa.x) ||
          !Number.isFinite(pa.y) ||
          pa.x < PIECE_R - 1e-6 ||
          pa.x > 1 - PIECE_R + 1e-6 ||
          pa.y < PIECE_R - 1e-6 ||
          pa.y > 1 - PIECE_R + 1e-6
        ) {
          outOfBounds++;
        }

        for (let b = a + 1; b < res.pieces.length; b++) {
          const pb = res.pieces[b]!;
          if (pb.pocketed) continue;
          if (Math.hypot(pa.x - pb.x, pa.y - pb.y) < minDist) {
            overlaps++;
          }
        }
      }
    }
    expect(outOfBounds).toBe(0);
    expect(overlaps).toBe(0);
  }, 20000);

  it('never lets pieces escape or overlap across 2000 random layouts including cushion/pocket clusters', () => {
    const rng = makeRng(7777);
    const minDist = 2 * PIECE_R - 1e-4;
    let midStepOutOfBounds = 0;
    let finalOutOfBounds = 0;
    let overlaps = 0;

    for (let i = 0; i < 2000; i++) {
      const pcs = emptyPieces();
      const placed: BoardPiece[] = [];
      const count = 4 + rng.int(12);

      for (let k = 0; k < count; k++) {
        for (let tries = 0; tries < 40; tries++) {
          // Half the pieces biased near the top-left corner/cushions to stress pocket mouths
          const nearCorner = k < Math.ceil(count / 2);
          const x = nearCorner
            ? PIECE_R + rng.next() * 0.14
            : PIECE_R + rng.next() * (1 - 2 * PIECE_R);
          const y = nearCorner
            ? PIECE_R + rng.next() * 0.14
            : PIECE_R + rng.next() * (1 - 2 * PIECE_R);
          let ok = true;
          for (const pk of POCKETS) {
            if (Math.hypot(x - pk.x, y - pk.y) <= POCKET_R + 1e-3) {
              ok = false;
              break;
            }
          }
          if (!ok) continue;
          for (const q of placed) {
            if (Math.hypot(x - q.x, y - q.y) < 2 * PIECE_R + 2e-4) {
              ok = false;
              break;
            }
          }
          if (ok) {
            withPiece(pcs, k, x, y);
            placed.push(pcs[k]!);
            break;
          }
        }
      }

      const side = rng.int(4) as Side;
      let x = BASELINE_MIN + rng.next() * (BASELINE_MAX - BASELINE_MIN);
      if (!isStrikerPlacementFree(pcs, x, side)) {
        let found = false;
        for (let t = 0; t <= 20; t++) {
          const cand = BASELINE_MIN + (t / 20) * (BASELINE_MAX - BASELINE_MIN);
          if (isStrikerPlacementFree(pcs, cand, side)) {
            x = cand;
            found = true;
            break;
          }
        }
        if (!found) continue;
      }

      const angle = (rng.next() * 2 - 1) * MAX_STRIKE_ANGLE;
      const power = 0.7 + rng.next() * 0.3;
      const sim = createSim(pcs, { x, angle, power }, side);
      const checkMidSteps = i < 400;

      for (let s = 0; s < MAX_STEPS; s++) {
        const ev = stepSim(sim);
        if (checkMidSteps) {
          for (const b of sim.bodies) {
            if (b.pocketed) continue;
            if (b.x < b.r - 1e-6 || b.x > 1 - b.r + 1e-6 || b.y < b.r - 1e-6 || b.y > 1 - b.r + 1e-6) {
              midStepOutOfBounds++;
            }
          }
        }
        if (!ev.moving) break;
      }

      const unpocketed = sim.bodies.filter((b) => !b.pocketed && b.id !== -1);
      for (let a = 0; a < unpocketed.length; a++) {
        const pa = unpocketed[a]!;
        if (pa.x < PIECE_R - 1e-6 || pa.x > 1 - PIECE_R + 1e-6 || pa.y < PIECE_R - 1e-6 || pa.y > 1 - PIECE_R + 1e-6) {
          finalOutOfBounds++;
        }
        for (let b = a + 1; b < unpocketed.length; b++) {
          const pb = unpocketed[b]!;
          if (Math.hypot(pa.x - pb.x, pa.y - pb.y) < minDist) {
            overlaps++;
          }
        }
      }
    }

    expect(midStepOutOfBounds).toBe(0);
    expect(finalOutOfBounds).toBe(0);
    expect(overlaps).toBe(0);
  }, 20000);

  it('replay simulation matches final engine piece positions deterministically', () => {
    let s = init(players(2), DEFAULT_SETTINGS, 99);
    const rng = makeRng(99);
    for (let m = 0; m < 12 && !s.over; m++) {
      const act = game.engine.bot(s, s.turn, 'normal', rng, 0)!;
      const next = applyStrike(s, s.turn, act)!;
      expect(next).not.toBeNull();
      const ls = next.lastShot!;
      const replaySim = createSim(ls.beforePieces, ls.strike, ls.side);
      for (let step = 0; step < MAX_STEPS; step++) {
        const ev = stepSim(replaySim);
        if (!ev.moving) break;
      }
      if (ls.returned.length === 0 && ls.boardWonBy === null) {
        for (const p of next.pieces) {
          const b = replaySim.bodies.find((body) => body.id === p.id);
          if (!b) {
            expect(p.pocketed).toBe(true);
          } else {
            expect(b.pocketed).toBe(p.pocketed);
            expect(b.x).toBeCloseTo(p.x, 12);
            expect(b.y).toBeCloseTo(p.y, 12);
          }
        }
      }
      s = next;
    }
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
  /** Play one all-bot board to the end with fixed seeds; returns shots used and the final state. */
  function playBotBoard(n: number, seed: number, cap = 350): { shots: number; s: CarromState } {
    let s = init(players(n, 'normal'), { match: 'one', queenCover: true, aimGuide: 'long' }, seed);
    const rng = makeRng(seed * 7);
    let shots = 0;
    while (!s.over && shots < cap) {
      const act = game.engine.bot(s, s.turn, 'normal', rng, 0);
      expect(act).not.toBeNull();
      const next = game.engine.apply(s, s.turn, act!, 0);
      expect(next).not.toBeNull();
      s = next!;
      shots++;
    }
    return { shots, s };
  }

  it('completes 2-player and 4-player bot games within shot cap (fixed seeds)', () => {
    for (const n of [2, 4]) {
      for (const seed of [1, 2, 3]) {
        const { shots, s } = playBotBoard(n, seed);
        expect(s.over, `n=${n} seed=${seed} shots=${shots}`).toBe(true);
        const sum = game.engine.summary(game.engine.view(s, null));
        expect(sum.outcome).not.toBeNull();
        expect(sum.outcome!.winners.length).toBe(n === 2 ? 1 : 2);
      }
    }
  });

  // Seeds 1..150 (2p and 4p) all finish; the full sweep takes minutes, so CI keeps the seeds that used to stall
  // (late-board pieces resting on cushions) plus a spread of others. Run with CARROM_FULL=1 for the whole range.
  it('regression: formerly stuck boards finish within 350 shots', () => {
    const full = process.env.CARROM_FULL === '1';
    const seeds2 = full ? Array.from({ length: 150 }, (_, i) => i + 1) : [4, 17, 28, 42, 66, 109, 126, 128, 144];
    const seeds4 = full ? Array.from({ length: 150 }, (_, i) => i + 1) : [4, 17, 42, 66];
    for (const [n, seeds] of [[2, seeds2], [4, seeds4]] as const) {
      for (const seed of seeds) {
        const { shots, s } = playBotBoard(n, seed);
        expect(s.over, `n=${n} seed=${seed} shots=${shots}`).toBe(true);
      }
    }
  }, process.env.CARROM_FULL === '1' ? 900000 : 120000);

  it('bot always aims to touch one of its own pieces when pieces rest on cushions', () => {
    const pieces = emptyPieces();
    withPiece(pieces, 1, 0.73, 0.88); // white, on the bottom cushion
    withPiece(pieces, 10, 0.96, 0.13); // black on right cushion
    withPiece(pieces, 11, 0.74, 0.04);
    const s = stateWith({ pieces, turn: 0 });
    const act = game.engine.bot(s, 0, 'normal', makeRng(1), 0)!;
    const res = simulateShot(s.pieces, { x: act.x, angle: act.angle, power: act.power }, 0);
    const white = res.pieces.find((p) => p.id === 1)!;
    expect(Math.hypot(white.x - 0.73, white.y - 0.88) > 0.004 || white.pocketed).toBe(true);
  });

  it('safety net: a board with no pocketing for MAX_DRY_SHOTS shots is awarded by pieces left', () => {
    const pieces = emptyPieces();
    withPiece(pieces, 1, 0.3, 0.3);
    withPiece(pieces, 2, 0.4, 0.3);
    withPiece(pieces, 10, 0.7, 0.3);
    const s = stateWith({ pieces, turn: 0, dryShots: MAX_DRY_SHOTS - 1 });
    const next = game.engine.apply(s, 0, { t: 'strike', x: 0.5, angle: 0, power: 0.2 }, 0)!;
    expect(next.over).toBe(true);
    expect(next.lastShot!.stalemate).toBe(true);
    expect(next.lastShot!.boardWonBy).toBe(1); // black has fewer pieces left
    expect(game.rules.join(' ')).toContain(String(MAX_DRY_SHOTS));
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
