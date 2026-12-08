/**
 * Carrom AI bots (easy / normal / hard).
 * - easy: aims at a random own piece with noise.
 * - normal: ghost-ball geometry candidates evaluated by running the deterministic physics simulator, small noise.
 * - hard: wider candidate set including cushion rebounds & queen strategy, evaluated by physics, minimal noise.
 */
import type { BotLevel, Rng, Seat } from '../types';
import type { CarromAction, CarromState } from './engine';
import {
  BASELINE_MAX,
  BASELINE_MIN,
  BASELINE_OFFSET,
  MAX_STRIKE_ANGLE,
  PIECE_R,
  POCKETS,
  STRIKER_R,
  boardToLocalPoint,
  findNearestFreeStrikerX,
  isStrikerPlacementFree,
  localToBoardPoint,
  seatToSide,
  simulateShot,
  type BoardPiece,
  type PieceKind,
  type Side,
} from './physics';

interface Candidate {
  x: number;
  angle: number;
  power: number;
  geoScore: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Check if segment A->B is obstructed by any piece other than `ignoreId`. */
function pathClearance(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  rad: number,
  pieces: readonly BoardPiece[],
  ignoreId: number,
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  if (len2 < 1e-8) return 1;
  let blockers = 0;
  const checkR = rad + PIECE_R * 0.92;
  const checkR2 = checkR * checkR;

  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i]!;
    if (p.pocketed || p.id === ignoreId) continue;
    const t = ((p.x - ax) * vx + (p.y - ay) * vy) / len2;
    if (t <= 0.02 || t >= 0.98) continue;
    const px = ax + vx * t;
    const py = ay + vy * t;
    const dx = p.x - px;
    const dy = p.y - py;
    if (dx * dx + dy * dy < checkR2) blockers++;
  }
  return blockers === 0 ? 1 : Math.max(0, 1 - blockers * 0.45);
}

/** Collect valid evenly-spaced striker X positions along `side`'s baseline. */
function sampleBaselineXs(pieces: readonly BoardPiece[], side: Side, count: number): number[] {
  const xs: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const x = BASELINE_MIN + t * (BASELINE_MAX - BASELINE_MIN);
    if (isStrikerPlacementFree(pieces, x, side)) xs.push(x);
  }
  if (xs.length === 0) {
    const fallback = findNearestFreeStrikerX(pieces, side, 0.5);
    if (fallback !== null) xs.push(fallback);
  }
  return xs;
}

/** Compute local strike angle from striker `(sx, sy)` toward board point `(tx, ty)`. */
function aimAtBoardPoint(sx: number, sy: number, tx: number, ty: number, side: Side): { angle: number; dist: number } {
  const sLocal = boardToLocalPoint(sx, sy, side);
  const tLocal = boardToLocalPoint(tx, ty, side);
  const dx = tLocal.x - sLocal.x;
  const dy = tLocal.y - sLocal.y;
  // In local coords straight ahead is (0, -1), so angle = atan2(dx, -dy)
  const angle = Math.atan2(dx, -dy);
  return { angle, dist: Math.hypot(dx, dy) };
}

/** Generate ghost-ball pocket candidates and rebound/break candidates. */
function buildCandidates(
  s: CarromState,
  seat: Seat,
  level: 'normal' | 'hard',
): Candidate[] {
  const side = seatToSide(seat, s.names.length);
  const team = (seat % 2) as 0 | 1;
  const myColor: PieceKind = team === 0 ? 'white' : 'black';
  const bxCount = level === 'hard' ? 7 : 5;
  const xs = sampleBaselineXs(s.pieces, side, bxCount);
  if (xs.length === 0) return [];

  const ownPieces = s.pieces.filter((p) => !p.pocketed && p.kind === myColor);
  const queen = s.pieces.find((p) => !p.pocketed && p.kind === 'queen') ?? null;

  // Targets: if queen is pending for our team, we MUST pocket an own piece to cover it!
  const mustCoverQueen = s.queenState === 'pending' && s.queenHolder === team;
  const targets: BoardPiece[] = [...ownPieces];
  const wantQueen =
    !mustCoverQueen &&
    queen !== null &&
    s.queenState === 'on-board' &&
    (level === 'hard' ? ownPieces.length >= 1 : ownPieces.length <= 4);
  if (wantQueen && queen) targets.push(queen);

  const candidates: Candidate[] = [];
  const impactDist = PIECE_R + STRIKER_R;

  // 1. Direct ghost-ball pocket shots: striker -> ghost ball -> target -> pocket
  for (const target of targets) {
    const isQueen = target.kind === 'queen';
    // Avoid shooting the last own piece if queen is still on board (except in hard? no, rule returns it!)
    const lastOwnWhileQueenOnBoard =
      !isQueen && ownPieces.length === 1 && s.queenState === 'on-board';

    for (let pkIdx = 0; pkIdx < 4; pkIdx++) {
      const pk = POCKETS[pkIdx]!;
      const tpx = pk.x - target.x;
      const tpy = pk.y - target.y;
      const dTP = Math.hypot(tpx, tpy);
      if (dTP < 1e-5) continue;
      const ux = tpx / dTP;
      const uy = tpy / dTP;

      // Ghost ball position where striker contacts target
      const gx = target.x - ux * impactDist;
      const gy = target.y - uy * impactDist;
      if (gx < STRIKER_R || gx > 1 - STRIKER_R || gy < STRIKER_R || gy > 1 - STRIKER_R) continue;

      const tpClear = pathClearance(target.x, target.y, pk.x, pk.y, PIECE_R, s.pieces, target.id);

      for (const x of xs) {
        const sPos = localToBoardPoint(x, 1 - BASELINE_OFFSET, side);
        const sgx = gx - sPos.x;
        const sgy = gy - sPos.y;
        const dSG = Math.hypot(sgx, sgy);
        if (dSG < 1e-4) continue;
        const wx = sgx / dSG;
        const wy = sgy / dSG;

        const cutDot = wx * ux + wy * uy;
        if (cutDot < 0.22) continue;

        const { angle } = aimAtBoardPoint(sPos.x, sPos.y, gx, gy, side);
        if (Math.abs(angle) > MAX_STRIKE_ANGLE) continue;

        const sgClear = pathClearance(sPos.x, sPos.y, gx, gy, STRIKER_R, s.pieces, target.id);
        const distScore = 1 - clamp((dSG + dTP) / 2.2, 0, 0.85);
        let geoScore = cutDot * 3.0 + sgClear * 2.5 + tpClear * 2.5 + distScore * 1.2;
        if (isQueen && ownPieces.length <= 6) geoScore += 1.0;
        if (lastOwnWhileQueenOnBoard) geoScore -= 3.5;

        const basePower = clamp(0.32 + (dSG + dTP) * 0.36 + (1 - cutDot) * 0.22, 0.28, 0.96);
        candidates.push({ x, angle, power: basePower, geoScore });
      }
    }
  }

  // 2. Hard bot: cushion rebound shots (especially useful for pieces behind or near baseline)
  if (level === 'hard') {
    const walls = [
      { axis: 'y' as const, coord: STRIKER_R },
      { axis: 'y' as const, coord: 1 - STRIKER_R },
      { axis: 'x' as const, coord: STRIKER_R },
      { axis: 'x' as const, coord: 1 - STRIKER_R },
    ];
    for (const target of targets) {
      for (let pkIdx = 0; pkIdx < 4; pkIdx++) {
        const pk = POCKETS[pkIdx]!;
        const tpx = pk.x - target.x;
        const tpy = pk.y - target.y;
        const dTP = Math.hypot(tpx, tpy);
        if (dTP < 1e-5) continue;
        const ux = tpx / dTP;
        const uy = tpy / dTP;
        const gx = target.x - ux * impactDist;
        const gy = target.y - uy * impactDist;
        if (gx < STRIKER_R || gx > 1 - STRIKER_R || gy < STRIKER_R || gy > 1 - STRIKER_R) continue;

        for (const w of walls) {
          const rx = w.axis === 'x' ? 2 * w.coord - gx : gx;
          const ry = w.axis === 'y' ? 2 * w.coord - gy : gy;
          for (const x of [xs[0]!, xs[Math.floor(xs.length / 2)]!, xs[xs.length - 1]!]) {
            const sPos = localToBoardPoint(x, 1 - BASELINE_OFFSET, side);
            const { angle, dist } = aimAtBoardPoint(sPos.x, sPos.y, rx, ry, side);
            if (Math.abs(angle) > MAX_STRIKE_ANGLE) continue;
            const geoScore = 1.6 - clamp(dist / 2.5, 0, 1.2);
            candidates.push({ x, angle, power: clamp(0.65 + dist * 0.2, 0.6, 0.98), geoScore });
          }
        }
      }
    }
  }

  // 3. Direct hit / break shots (when clustered or no clear pocket shot)
  for (const target of targets) {
    for (const x of [xs[0]!, xs[Math.floor(xs.length / 2)]!, xs[xs.length - 1]!]) {
      const sPos = localToBoardPoint(x, 1 - BASELINE_OFFSET, side);
      const { angle, dist } = aimAtBoardPoint(sPos.x, sPos.y, target.x, target.y, side);
      if (Math.abs(angle) <= MAX_STRIKE_ANGLE) {
        candidates.push({
          x,
          angle,
          power: ownPieces.length >= 8 ? 0.92 : clamp(0.55 + dist * 0.25, 0.45, 0.9),
          geoScore: 0.9 - clamp(dist / 2.5, 0, 0.7),
        });
      }
    }
  }

  // Fallback forward shot if all pieces are behind the baseline
  if (candidates.length === 0) {
    const midX = xs[Math.floor(xs.length / 2)]!;
    candidates.push({ x: midX, angle: 0, power: 0.88, geoScore: 0.1 });
  }

  candidates.sort((a, b) => b.geoScore - a.geoScore);
  return candidates;
}

/** Score a simulated shot outcome from the bot's perspective. */
function evaluateSim(
  s: CarromState,
  seat: Seat,
  res: ReturnType<typeof simulateShot>,
): number {
  const team = (seat % 2) as 0 | 1;
  const myColor: PieceKind = team === 0 ? 'white' : 'black';
  const oppColor: PieceKind = team === 0 ? 'black' : 'white';

  let ownPocketed = 0;
  let oppPocketed = 0;
  let queenPocketed = false;
  for (const ev of res.pocketedOrder) {
    if (ev.kind === myColor) ownPocketed++;
    else if (ev.kind === oppColor) oppPocketed++;
    else if (ev.kind === 'queen') queenPocketed = true;
  }

  let score = 0;
  if (res.strikerPocketed) score -= 240;

  if (s.queenState === 'pending' && s.queenHolder === team) {
    if (!res.strikerPocketed && ownPocketed > 0) score += 260;
    else score -= 120; // Failed to cover queen
  } else if (queenPocketed && !res.strikerPocketed) {
    if (!s.settings.queenCover || ownPocketed > 0) score += 170;
    else score += 90;
  }

  // Remaining count check for last-piece rule
  const remOwnBefore = s.pieces.filter((p) => !p.pocketed && p.kind === myColor).length;
  const effectiveOwn =
    remOwnBefore === ownPocketed && s.queenState === 'on-board' && !queenPocketed
      ? Math.max(0, ownPocketed - 1)
      : ownPocketed;

  score += effectiveOwn * 110;
  score -= oppPocketed * 75;
  if (res.anyHit) score += 6;

  // Reward moving own pieces closer to pockets when nothing was pocketed
  if (effectiveOwn === 0) {
    let minPocketDist = 99;
    for (const p of res.pieces) {
      if (p.pocketed || p.kind !== myColor) continue;
      for (const pk of POCKETS) {
        const d = Math.hypot(p.x - pk.x, p.y - pk.y);
        if (d < minPocketDist) minPocketDist = d;
      }
    }
    score += Math.max(0, 4 - minPocketDist * 4);

    // Progress: own/queen pieces must actually be moved, ideally toward a pocket and off the cushions.
    const prog = progressOf(s, res, myColor);
    score += prog.score;
  }

  return score;
}

const nearestPocketDist = (x: number, y: number): number => {
  let m = 99;
  for (const pk of POCKETS) {
    const d = Math.hypot(x - pk.x, y - pk.y);
    if (d < m) m = d;
  }
  return m;
};

/** How much a shot moved the player's own pieces (and queen) toward pockets. `moved` is the largest displacement. */
function progressOf(
  s: CarromState,
  res: ReturnType<typeof simulateShot>,
  myColor: PieceKind,
): { moved: number; score: number } {
  let moved = 0;
  let gain = 0;
  for (let i = 0; i < s.pieces.length; i++) {
    const b = s.pieces[i]!;
    if (b.pocketed || (b.kind !== myColor && b.kind !== 'queen')) continue;
    const a = res.pieces[i]!;
    if (a.pocketed) continue;
    const disp = Math.hypot(a.x - b.x, a.y - b.y);
    if (disp > moved) moved = disp;
    const cushionBefore = Math.min(b.x, 1 - b.x, b.y, 1 - b.y);
    const cushionAfter = Math.min(a.x, 1 - a.x, a.y, 1 - a.y);
    const g = nearestPocketDist(b.x, b.y) - nearestPocketDist(a.x, a.y) + Math.min(0.05, cushionAfter - cushionBefore);
    if (g > 0) gain += g;
  }
  const contact = moved > 0.004;
  return { moved, score: (contact ? 8 : -40) + Math.min(moved, 0.3) * 20 + Math.min(gain, 0.5) * 40 };
}

function easyMove(s: CarromState, seat: Seat, rng: Rng): CarromAction | null {
  const side = seatToSide(seat, s.names.length);
  const team = (seat % 2) as 0 | 1;
  const myColor: PieceKind = team === 0 ? 'white' : 'black';
  const own = s.pieces.filter((p) => !p.pocketed && p.kind === myColor);
  const xs = sampleBaselineXs(s.pieces, side, 7);
  if (xs.length === 0) return null;

  const target = own.length > 0 ? own[rng.int(own.length)]! : s.pieces.find((p) => !p.pocketed);
  let bestX = xs[rng.int(xs.length)]!;
  let bestAngle = 0;

  if (target) {
    // Try sampled x positions to find one that can legally aim at target within ±80°
    let found = false;
    const startIdx = rng.int(xs.length);
    for (let i = 0; i < xs.length; i++) {
      const x = xs[(startIdx + i) % xs.length]!;
      const sPos = localToBoardPoint(x, 1 - BASELINE_OFFSET, side);
      const { angle } = aimAtBoardPoint(sPos.x, sPos.y, target.x, target.y, side);
      if (Math.abs(angle) <= MAX_STRIKE_ANGLE) {
        bestX = x;
        bestAngle = angle;
        found = true;
        break;
      }
    }
    if (!found) {
      // Bounce off far cushion if target is behind baseline
      const sPos = localToBoardPoint(bestX, 1 - BASELINE_OFFSET, side);
      const localTarget = boardToLocalPoint(target.x, target.y, side);
      const reflBoard = localToBoardPoint(localTarget.x, 2 * STRIKER_R - localTarget.y, side);
      const { angle } = aimAtBoardPoint(sPos.x, sPos.y, reflBoard.x, reflBoard.y, side);
      bestAngle = clamp(angle, -MAX_STRIKE_ANGLE, MAX_STRIKE_ANGLE);
    }
  }

  const noisyAngle = clamp(bestAngle + (rng.next() * 2 - 1) * 0.14, -MAX_STRIKE_ANGLE, MAX_STRIKE_ANGLE);
  const noisyPower = clamp(0.62 + (rng.next() * 2 - 1) * 0.22, 0.3, 0.95);
  return { t: 'strike', x: bestX, angle: noisyAngle, power: noisyPower };
}

/** Wide pool of contact-seeking candidates: banks, pushes around a piece, side/thumb shots. */
function buildContactCandidates(s: CarromState, seat: Seat, level: 'normal' | 'hard'): Candidate[] {
  const side = seatToSide(seat, s.names.length);
  const team = (seat % 2) as 0 | 1;
  const myColor: PieceKind = team === 0 ? 'white' : 'black';
  const xs = sampleBaselineXs(s.pieces, side, 7);
  const out: Candidate[] = [];
  if (xs.length === 0) return out;
  const targets = s.pieces.filter((p) => !p.pocketed && (p.kind === myColor || p.kind === 'queen'));
  const impactDist = PIECE_R + STRIKER_R;
  const lo = STRIKER_R;
  const hi = 1 - STRIKER_R;
  const nGhost = 12;
  const seen = new Set<string>();

  const push = (x: number, tx: number, ty: number, power: number, geoScore: number): void => {
    const sPos = localToBoardPoint(x, 1 - BASELINE_OFFSET, side);
    const { angle } = aimAtBoardPoint(sPos.x, sPos.y, tx, ty, side);
    if (Math.abs(angle) > MAX_STRIKE_ANGLE) return;
    const key = `${x.toFixed(3)}|${angle.toFixed(3)}|${power.toFixed(2)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ x, angle, power, geoScore });
  };

  for (const t of targets) {
    for (let k = 0; k < nGhost; k++) {
      const a = (k / nGhost) * Math.PI * 2;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const gx = t.x + dx * impactDist;
      const gy = t.y + dy * impactDist;
      if (gx < lo || gx > hi || gy < lo || gy > hi) continue;
      // Striker arrives at the ghost spot; the piece is pushed along (-dx,-dy).
      let dir = -1e9;
      for (const pk of POCKETS) {
        const px = pk.x - t.x;
        const py = pk.y - t.y;
        const d = Math.hypot(px, py);
        dir = Math.max(dir, (-dx * px - dy * py) / d - d * 0.3);
      }
      for (const x of xs) {
        const sPos = localToBoardPoint(x, 1 - BASELINE_OFFSET, side);
        const dist = Math.hypot(gx - sPos.x, gy - sPos.y);
        const pw = clamp(0.5 + dist * 0.3, 0.45, 0.95);
        push(x, gx, gy, pw, dir);
        if (level === 'hard') push(x, gx, gy, clamp(pw * 0.7, 0.3, 0.8), dir - 0.05);
      }
      // Bank the striker off a cushion into the ghost spot.
      for (let w = 0; w < 4; w++) {
        const rx = w === 0 ? 2 * lo - gx : w === 1 ? 2 * hi - gx : gx;
        const ry = w === 2 ? 2 * lo - gy : w === 3 ? 2 * hi - gy : gy;
        for (const x of [xs[0]!, xs[xs.length >> 1]!, xs[xs.length - 1]!]) {
          push(x, rx, ry, 0.85, dir - 0.4);
        }
      }
    }
    // Bank the piece itself: aim straight at its mirror image over each cushion.
    for (let w = 0; w < 4; w++) {
      const rx = w === 0 ? 2 * lo - t.x : w === 1 ? 2 * hi - t.x : t.x;
      const ry = w === 2 ? 2 * lo - t.y : w === 3 ? 2 * hi - t.y : t.y;
      for (const x of [xs[0]!, xs[xs.length >> 1]!, xs[xs.length - 1]!]) push(x, rx, ry, 0.8, -0.8);
    }
  }
  out.sort((a, b) => b.geoScore - a.geoScore);
  return out;
}

export function botMove(s: CarromState, seat: Seat, level: BotLevel, rng: Rng): CarromAction | null {
  if (s.over || s.turn !== seat) return null;
  if (level === 'easy') return easyMove(s, seat, rng);

  const side = seatToSide(seat, s.names.length);
  const team = (seat % 2) as 0 | 1;
  const myColor: PieceKind = team === 0 ? 'white' : 'black';
  const candidates = buildCandidates(s, seat, level);
  if (candidates.length === 0) return null;

  const limit = level === 'hard' ? 46 : 24;
  const evalCount = Math.min(limit, candidates.length);

  let best = candidates[0]!;
  let bestScore = -Infinity;
  let bestMoved = 0;
  let bestPocketed = false;

  const tryCandidate = (c: Candidate): void => {
    const res = simulateShot(s.pieces, { x: c.x, angle: c.angle, power: c.power }, side);
    const sc = evaluateSim(s, seat, res) + c.geoScore * 0.5;
    if (sc > bestScore) {
      bestScore = sc;
      best = c;
      bestMoved = progressOf(s, res, myColor).moved;
      bestPocketed = res.pocketedOrder.some((e) => e.kind === myColor || e.kind === 'queen');
    }
  };

  for (let i = 0; i < evalCount; i++) tryCandidate(candidates[i]!);

  // No shot sank anything and none even moved a piece of ours: widen the search with contact-seeking shots.
  if (!bestPocketed && bestMoved <= 0.004) {
    const extra = buildContactCandidates(s, seat, level);
    const cap = level === 'hard' ? 60 : 40;
    for (let i = 0; i < Math.min(cap, extra.length); i++) {
      tryCandidate(extra[i]!);
      if (bestPocketed || bestMoved > 0.02) {
        if (i >= 12) break;
      }
    }
  }

  const angleNoise = level === 'hard' ? 0.004 : 0.024;
  const powerNoise = level === 'hard' ? 0.015 : 0.05;
  const angle = clamp(best.angle + (rng.next() * 2 - 1) * angleNoise, -MAX_STRIKE_ANGLE, MAX_STRIKE_ANGLE);
  const power = clamp(best.power + (rng.next() * 2 - 1) * powerNoise, 0.18, 0.98);

  return { t: 'strike', x: best.x, angle, power };
}
