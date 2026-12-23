/**
 * Deterministic fixed-step 2D Carrom physics in normalized board coordinates [0, 1] x [0, 1].
 * Pure math, zero DOM, zero Math.random. Used by engine, bots, and UI shot replay.
 *
 * Online, each device replays the shot itself. Only + - * / and Math.sqrt are exact everywhere, so the simulation uses
 * nothing else, and the sine and cosine of the aim are rounded before use. Otherwise two browsers drift apart on a break.
 */

export type PieceKind = 'white' | 'black' | 'queen';
export type BodyKind = PieceKind | 'striker';
export type Side = 0 | 1 | 2 | 3; // 0 = bottom, 1 = left, 2 = top, 3 = right

export interface BoardPiece {
  id: number;
  kind: PieceKind;
  x: number;
  y: number;
  pocketed: boolean;
}

export interface PieceSnapshot {
  id: number;
  kind: PieceKind;
  x: number;
  y: number;
}

export interface StrikeInput {
  /** Striker position along the player's baseline [BASELINE_MIN, BASELINE_MAX]. */
  x: number;
  /** Strike angle in radians relative to straight ahead [-MAX_STRIKE_ANGLE, MAX_STRIKE_ANGLE]. */
  angle: number;
  /** Strike power (0, 1]. */
  power: number;
}

export const BOARD_SIZE = 1;
export const PIECE_R = 0.0215;
export const STRIKER_R = 0.0285;
export const PIECE_MASS = 1.0;
export const STRIKER_MASS = 2.8;

export const POCKET_INSET = 0.038;
export const POCKET_R = 0.035;
export const POCKETS: readonly { x: number; y: number }[] = [
  { x: POCKET_INSET, y: POCKET_INSET },
  { x: 1 - POCKET_INSET, y: POCKET_INSET },
  { x: POCKET_INSET, y: 1 - POCKET_INSET },
  { x: 1 - POCKET_INSET, y: 1 - POCKET_INSET },
];

export const BASELINE_OFFSET = 0.145;
export const BASELINE_MIN = 0.18;
export const BASELINE_MAX = 0.82;
export const MAX_STRIKE_ANGLE = (80 * Math.PI) / 180;

export const DT = 1 / 240;
export const SUBSTEPS = 4;
export const SUB_DT = DT / SUBSTEPS;
export const SOLVER_ITERS = 10;
export const MAX_STEPS = 2400; // 10 seconds hard cap
export const MAX_SPEED = 2.75;
export const FRICTION_DECEL = 1.15;
export const STOP_SPEED = 0.004;
export const PIECE_RESTITUTION = 0.88;
export const WALL_RESTITUTION = 0.8;

export interface SimBody {
  id: number; // -1 for striker, 0..18 for pieces
  kind: BodyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  m: number;
  invM: number;
  pocketed: boolean;
  /** Moving, or pushed aside, in this sub-step. Two bodies at rest need no collision check. */
  awake: boolean;
}

export interface SimState {
  bodies: SimBody[];
  steps: number;
  anyHit: boolean;
  /** The last sub-step ended with bodies still overlapping, so everyone has to be checked again. */
  crowded: boolean;
  pocketedOrder: { id: number; kind: BodyKind; pocket: number }[];
}

export interface StepEvents {
  moving: boolean;
  pieceHits: number;
  wallHits: number;
  /** Speed of the hardest knock between two bodies, and against a cushion, in this step. */
  knock: number;
  thud: number;
  pocketed: { id: number; kind: BodyKind; pocket: number }[];
}

export interface ShotResult {
  pieces: BoardPiece[];
  pocketedOrder: { id: number; kind: BodyKind; pocket: number }[];
  strikerPocketed: boolean;
  anyHit: boolean;
  steps: number;
  finalEnergy: number;
}

/** Map a seat index and player count to board side (0=bottom, 1=left, 2=top, 3=right). */
export function seatToSide(seat: number, nPlayers: number): Side {
  if (nPlayers === 2) return seat === 0 ? 0 : 2;
  return (seat % 4) as Side;
}

/**
 * Transform a point from a player's local view (where their baseline is at the bottom: y = 1 - BASELINE_OFFSET)
 * into canonical board coordinates [0, 1] x [0, 1].
 */
export function localToBoardPoint(lx: number, ly: number, side: Side): { x: number; y: number } {
  const dx = lx - 0.5;
  const dy = ly - 0.5;
  switch (side) {
    case 0:
      return { x: 0.5 + dx, y: 0.5 + dy };
    case 1:
      return { x: 0.5 - dy, y: 0.5 + dx };
    case 2:
      return { x: 0.5 - dx, y: 0.5 - dy };
    case 3:
      return { x: 0.5 + dy, y: 0.5 - dx };
  }
}

/** Inverse of `localToBoardPoint`: transform canonical board coordinates into viewer's local space. */
export function boardToLocalPoint(bx: number, by: number, side: Side): { x: number; y: number } {
  const dx = bx - 0.5;
  const dy = by - 0.5;
  switch (side) {
    case 0:
      return { x: 0.5 + dx, y: 0.5 + dy };
    case 1:
      return { x: 0.5 + dy, y: 0.5 - dx };
    case 2:
      return { x: 0.5 - dx, y: 0.5 - dy };
    case 3:
      return { x: 0.5 - dy, y: 0.5 + dx };
  }
}

/** Transform a direction vector from player's local space (where (0, -1) is straight ahead) to board space. */
export function localToBoardDir(vx: number, vy: number, side: Side): { x: number; y: number } {
  switch (side) {
    case 0:
      return { x: vx, y: vy };
    case 1:
      return { x: -vy, y: vx };
    case 2:
      return { x: -vx, y: -vy };
    case 3:
      return { x: vy, y: -vx };
  }
}

const exact = (v: number): number => Math.round(v * 1e9) / 1e9;

/** Compute the striker's starting board position and unit launch direction for a strike on `side`. */
export function strikeOriginAndDir(
  strike: StrikeInput,
  side: Side,
): { x: number; y: number; dx: number; dy: number } {
  const pos = localToBoardPoint(strike.x, 1 - BASELINE_OFFSET, side);
  const dir = localToBoardDir(exact(Math.sin(strike.angle)), -exact(Math.cos(strike.angle)), side);
  return { x: pos.x, y: pos.y, dx: dir.x, dy: dir.y };
}

/** Check whether placing the striker at `x` along `side`'s baseline overlaps any unpocketed piece. */
export function isStrikerPlacementFree(
  pieces: readonly { x: number; y: number; pocketed?: boolean }[],
  x: number,
  side: Side,
): boolean {
  if (!Number.isFinite(x) || x < BASELINE_MIN - 1e-9 || x > BASELINE_MAX + 1e-9) return false;
  const pos = localToBoardPoint(x, 1 - BASELINE_OFFSET, side);
  const minD = STRIKER_R + PIECE_R - 1e-6;
  const minD2 = minD * minD;
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i]!;
    if (p.pocketed) continue;
    const dx = p.x - pos.x;
    const dy = p.y - pos.y;
    if (dx * dx + dy * dy < minD2) return false;
  }
  return true;
}

/** Find a free striker `x` on the baseline closest to `preferredX`, or null if completely blocked. */
export function findNearestFreeStrikerX(
  pieces: readonly { x: number; y: number; pocketed?: boolean }[],
  side: Side,
  preferredX = 0.5,
): number | null {
  const clamped = Math.max(BASELINE_MIN, Math.min(BASELINE_MAX, preferredX));
  if (isStrikerPlacementFree(pieces, clamped, side)) return clamped;
  const step = 0.008;
  for (let d = step; d <= BASELINE_MAX - BASELINE_MIN + step; d += step) {
    const left = clamped - d;
    if (left >= BASELINE_MIN && isStrikerPlacementFree(pieces, left, side)) return left;
    const right = clamped + d;
    if (right <= BASELINE_MAX && isStrikerPlacementFree(pieces, right, side)) return right;
  }
  return null;
}

/** Create the standard 19-piece Carrom rosette centred at (0.5, 0.5). */
export function createInitialPieces(): BoardPiece[] {
  const pieces: BoardPiece[] = [];
  const gap = 0.0005;
  const d1 = PIECE_R * 2 + gap;

  // id 0: Red Queen in the exact centre
  pieces.push({ id: 0, kind: 'queen', x: 0.5, y: 0.5, pocketed: false });

  const whites: { x: number; y: number }[] = [];
  const blacks: { x: number; y: number }[] = [];

  // Inner ring of 6: alternating White (Y-arms at -90, 30, 150 deg) and Black (-30, 90, 210 deg)
  for (let k = 0; k < 6; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 3;
    const pt = { x: 0.5 + Math.cos(a) * d1, y: 0.5 + Math.sin(a) * d1 };
    if (k % 2 === 0) whites.push(pt);
    else blacks.push(pt);
  }

  // Outer ring of 12: 6 corners (White) and 6 edge midpoints (Black) -> 9 White, 9 Black total
  const dCorner = d1 * 2;
  const dMid = d1 * Math.sqrt(3);
  for (let k = 0; k < 6; k++) {
    const ac = -Math.PI / 2 + (k * Math.PI) / 3;
    whites.push({ x: 0.5 + Math.cos(ac) * dCorner, y: 0.5 + Math.sin(ac) * dCorner });
    const am = ac + Math.PI / 6;
    blacks.push({ x: 0.5 + Math.cos(am) * dMid, y: 0.5 + Math.sin(am) * dMid });
  }

  for (let i = 0; i < 9; i++) {
    pieces.push({ id: 1 + i, kind: 'white', x: whites[i]!.x, y: whites[i]!.y, pocketed: false });
  }
  for (let i = 0; i < 9; i++) {
    pieces.push({ id: 10 + i, kind: 'black', x: blacks[i]!.x, y: blacks[i]!.y, pocketed: false });
  }

  return pieces;
}

/** Initialise a physics simulation from unpocketed pieces and a strike. */
export function createSim(
  pieces: readonly (BoardPiece | PieceSnapshot)[],
  strike: StrikeInput,
  side: Side,
): SimState {
  const bodies: SimBody[] = [];
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i]!;
    if ('pocketed' in p && p.pocketed) continue;
    bodies.push({
      id: p.id,
      kind: p.kind,
      x: p.x,
      y: p.y,
      vx: 0,
      vy: 0,
      r: PIECE_R,
      m: PIECE_MASS,
      invM: 1 / PIECE_MASS,
      pocketed: false,
      awake: false,
    });
  }

  const origin = strikeOriginAndDir(strike, side);
  const speed = Math.max(0, Math.min(1, strike.power)) * MAX_SPEED;
  bodies.push({
    id: -1,
    kind: 'striker',
    x: origin.x,
    y: origin.y,
    vx: origin.dx * speed,
    vy: origin.dy * speed,
    r: STRIKER_R,
    m: STRIKER_MASS,
    invM: 1 / STRIKER_MASS,
    pocketed: false,
    awake: true,
  });

  return { bodies, steps: 0, anyHit: false, crowded: true, pocketedOrder: [] };
}

const clampVal = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function pocketBody(
  sim: SimState,
  b: SimBody,
  pocket: number,
  pocketedNow: { id: number; kind: BodyKind; pocket: number }[],
): void {
  b.pocketed = true;
  b.vx = 0;
  b.vy = 0;
  const ev = { id: b.id, kind: b.kind, pocket };
  sim.pocketedOrder.push(ev);
  pocketedNow.push(ev);
}

/** Check if body center is currently inside any pocket mouth. */
function checkPocketPoint(
  sim: SimState,
  b: SimBody,
  pocketedNow: { id: number; kind: BodyKind; pocket: number }[],
): boolean {
  const pkR2 = POCKET_R * POCKET_R;
  for (let k = 0; k < 4; k++) {
    const pk = POCKETS[k]!;
    const dx = b.x - pk.x;
    const dy = b.y - pk.y;
    if (dx * dx + dy * dy <= pkR2) {
      pocketBody(sim, b, k, pocketedNow);
      return true;
    }
  }
  return false;
}

/** Swept check along `(x0, y0) -> (b.x, b.y)` so fast pieces cannot skip across a pocket mouth. */
function checkPocketSegment(
  sim: SimState,
  b: SimBody,
  x0: number,
  y0: number,
  pocketedNow: { id: number; kind: BodyKind; pocket: number }[],
): boolean {
  const sx = b.x - x0;
  const sy = b.y - y0;
  const len2 = sx * sx + sy * sy;
  if (len2 <= 1e-16) return checkPocketPoint(sim, b, pocketedNow);

  const pkR2 = POCKET_R * POCKET_R;
  let bestT = 2;
  let bestPocket = -1;
  for (let k = 0; k < 4; k++) {
    const pk = POCKETS[k]!;
    const t = clampVal(((pk.x - x0) * sx + (pk.y - y0) * sy) / len2, 0, 1);
    const dx = x0 + sx * t - pk.x;
    const dy = y0 + sy * t - pk.y;
    if (dx * dx + dy * dy <= pkR2 && t < bestT) {
      bestT = t;
      bestPocket = k;
    }
  }
  if (bestPocket >= 0) {
    b.x = clampVal(x0 + sx * bestT, b.r, 1 - b.r);
    b.y = clampVal(y0 + sy * bestT, b.r, 1 - b.r);
    pocketBody(sim, b, bestPocket, pocketedNow);
    return true;
  }
  return false;
}

/** Clamp a body inside `[b.r, 1 - b.r]` and reflect inward-pointing cushion velocity. Returns wall hit count. */
function clampAndReboundWall(b: SimBody): number {
  let hits = 0;
  const r = b.r;
  if (b.x <= r) {
    b.x = r;
    if (b.vx < 0) {
      b.vx = -b.vx * WALL_RESTITUTION;
      hits++;
    }
  } else if (b.x >= 1 - r) {
    b.x = 1 - r;
    if (b.vx > 0) {
      b.vx = -b.vx * WALL_RESTITUTION;
      hits++;
    }
  }
  if (b.y <= r) {
    b.y = r;
    if (b.vy < 0) {
      b.vy = -b.vy * WALL_RESTITUTION;
      hits++;
    }
  } else if (b.y >= 1 - r) {
    b.y = 1 - r;
    if (b.vy > 0) {
      b.vy = -b.vy * WALL_RESTITUTION;
      hits++;
    }
  }
  return hits;
}

/** Advance the simulation by one fixed DT step (using internal sub-stepping for tunnel-free collisions). */
export function stepSim(sim: SimState): StepEvents {
  const bodies = sim.bodies;
  const n = bodies.length;
  let pieceHits = 0;
  let wallHits = 0;
  let knock = 0;
  let thud = 0;
  const pocketedNow: { id: number; kind: BodyKind; pocket: number }[] = [];

  for (let sub = 0; sub < SUBSTEPS; sub++) {
    // 1. Integrate positions with swept pocket check & cushion rebounds
    for (let i = 0; i < n; i++) {
      const b = bodies[i]!;
      if (b.pocketed) continue;
      b.awake = b.vx !== 0 || b.vy !== 0;
      if (!b.awake) continue;
      const x0 = b.x;
      const y0 = b.y;
      b.x += b.vx * SUB_DT;
      b.y += b.vy * SUB_DT;
      if (checkPocketSegment(sim, b, x0, y0, pocketedNow)) continue;
      const into = Math.max(b.x <= b.r ? -b.vx : b.x >= 1 - b.r ? b.vx : 0, b.y <= b.r ? -b.vy : b.y >= 1 - b.r ? b.vy : 0);
      if (into > thud) thud = into;
      wallHits += clampAndReboundWall(b);
      checkPocketPoint(sim, b, pocketedNow);
    }

    // 2. Iterative circle-circle collision + wall-safe overlap resolution
    const everyone = sim.crowded;
    sim.crowded = true;
    for (let iter = 0; iter < SOLVER_ITERS; iter++) {
      let anyOverlap = false;
      for (let i = 0; i < n; i++) {
        const a = bodies[i]!;
        if (a.pocketed) continue;
        for (let j = i + 1; j < n; j++) {
          const b = bodies[j]!;
          if (b.pocketed || !(a.awake || b.awake || everyone)) continue;
          const minDist = a.r + b.r;
          const dx = b.x - a.x;
          if (dx >= minDist || dx <= -minDist) continue;
          const dy = b.y - a.y;
          if (dy >= minDist || dy <= -minDist) continue;
          const d2 = dx * dx + dy * dy;
          if (d2 >= minDist * minDist) continue;

          const dist = Math.sqrt(d2);
          const overlap = minDist - dist;
          if (overlap > 1e-7) anyOverlap = true;
          a.awake = true;
          b.awake = true;

          const nx = dist > 1e-9 ? dx / dist : 1;
          const ny = dist > 1e-9 ? dy / dist : 0;
          const invSum = a.invM + b.invM;
          const corrA = overlap * (a.invM / invSum);
          const corrB = overlap * (b.invM / invSum);

          // Separate along normal, clamping to cushions and redirecting wall-blocked displacement to the other body
          const axRaw = a.x - nx * corrA;
          const ayRaw = a.y - ny * corrA;
          const bxRaw = b.x + nx * corrB;
          const byRaw = b.y + ny * corrB;

          const axClamped = clampVal(axRaw, a.r, 1 - a.r);
          const ayClamped = clampVal(ayRaw, a.r, 1 - a.r);
          const bxAdj = bxRaw + (axClamped - axRaw);
          const byAdj = byRaw + (ayClamped - ayRaw);

          const bxClamped = clampVal(bxAdj, b.r, 1 - b.r);
          const byClamped = clampVal(byAdj, b.r, 1 - b.r);
          a.x = clampVal(axClamped + (bxClamped - bxAdj), a.r, 1 - a.r);
          a.y = clampVal(ayClamped + (byClamped - byAdj), a.r, 1 - a.r);
          b.x = bxClamped;
          b.y = byClamped;

          // Relative velocity along normal
          const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (vn < 0) {
            const jImp = (-(1 + PIECE_RESTITUTION) * vn) / invSum;
            a.vx -= jImp * a.invM * nx;
            a.vy -= jImp * a.invM * ny;
            b.vx += jImp * b.invM * nx;
            b.vy += jImp * b.invM * ny;
            pieceHits++;
            if (-vn > knock) knock = -vn;
            if (a.id === -1 || b.id === -1) sim.anyHit = true;
          }
        }
      }
      if (!anyOverlap) {
        sim.crowded = false;
        break;
      }
    }

    // 3. Final substep wall clamp, cushion guard, pocket check, and linear surface friction
    const subDecel = FRICTION_DECEL * SUB_DT;
    for (let i = 0; i < n; i++) {
      const b = bodies[i]!;
      if (b.pocketed || !b.awake) continue;
      wallHits += clampAndReboundWall(b);
      if (checkPocketPoint(sim, b, pocketedNow)) continue;
      if (b.vx !== 0 || b.vy !== 0) {
        const spd = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
        if (spd <= subDecel) {
          b.vx = 0;
          b.vy = 0;
        } else {
          const s = (spd - subDecel) / spd;
          b.vx *= s;
          b.vy *= s;
        }
      }
    }
  }

  // 4. Stop threshold at the end of the DT step
  let moving = false;
  for (let i = 0; i < n; i++) {
    const b = bodies[i]!;
    if (b.pocketed) continue;
    if (b.vx === 0 && b.vy === 0) continue;
    const spd = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
    if (spd <= STOP_SPEED) {
      b.vx = 0;
      b.vy = 0;
    } else {
      moving = true;
    }
  }

  sim.steps++;
  return { moving, pieceHits, wallHits, knock, thud, pocketed: pocketedNow };
}

/** Total kinetic energy of all unpocketed bodies in a simulation. */
export function simEnergy(sim: SimState): number {
  let e = 0;
  for (let i = 0; i < sim.bodies.length; i++) {
    const b = sim.bodies[i]!;
    if (b.pocketed) continue;
    e += 0.5 * b.m * (b.vx * b.vx + b.vy * b.vy);
  }
  return e;
}

/**
 * Run a full deterministic shot simulation until all bodies come to rest or `MAX_STEPS` is reached.
 * Returns the updated full 19-piece array (preserving already-pocketed pieces from `allPieces`).
 */
export function simulateShot(
  allPieces: readonly BoardPiece[],
  strike: StrikeInput,
  side: Side,
): ShotResult {
  const sim = createSim(allPieces, strike, side);
  for (let s = 0; s < MAX_STEPS; s++) {
    const ev = stepSim(sim);
    if (!ev.moving) break;
  }

  const byId = new Map<number, SimBody>();
  let strikerPocketed = false;
  for (const b of sim.bodies) {
    if (b.id === -1) strikerPocketed = b.pocketed;
    else byId.set(b.id, b);
  }

  const pieces: BoardPiece[] = allPieces.map((p) => {
    const b = byId.get(p.id);
    if (!b) return { ...p };
    return {
      id: p.id,
      kind: p.kind,
      x: b.x,
      y: b.y,
      pocketed: b.pocketed,
    };
  });

  return {
    pieces,
    pocketedOrder: sim.pocketedOrder,
    strikerPocketed,
    anyHit: sim.anyHit,
    steps: sim.steps,
    finalEnergy: simEnergy(sim),
  };
}
