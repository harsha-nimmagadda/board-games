/**
 * Chinese Checkers 121-hole six-pointed star geometry, axial coordinates,
 * adjacency/jump tables, point assignments, and BFS move search.
 * Pure, deterministic, no DOM.
 */
import type { Seat } from '../types';

export interface Hole {
  id: number;
  q: number;
  r: number;
  s: number;
  /** Unit hex-grid planar coordinates (adjacent holes have Euclidean distance 1.0). */
  x: number;
  y: number;
  /** 0..5 for the 6 star points (clockwise from South), or null for the 61-hole central hexagon. */
  point: number | null;
  /** 0 (outer tip) .. 3 (base row) inside a point, or -1 in the central hexagon. */
  rowInPoint: number;
}

export interface JumpEdge {
  over: number;
  land: number;
}

export const NUM_HOLES = 121;
export const NUM_POINTS = 6;
export const POINT_SIZE_10 = 10;
export const POINT_SIZE_6 = 6;

const SQRT3 = Math.sqrt(3);

/** 6 axial unit directions: E, W, SE, NW, NE, SW. */
export const AXIAL_DIRS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, -1],
  [-1, 1],
];

/** Determine which point (0..5, clockwise from South) a cube coordinate belongs to, or null if central hex. */
function classifyPoint(q: number, r: number, s: number): { point: number | null; rowInPoint: number } {
  if (r >= 5) return { point: 0, rowInPoint: 8 - r }; // South (bottom)
  if (q <= -5) return { point: 1, rowInPoint: 8 + q }; // SW (bottom-left)
  if (s >= 5) return { point: 2, rowInPoint: 8 - s }; // NW (top-left)
  if (r <= -5) return { point: 3, rowInPoint: 8 + r }; // North (top)
  if (q >= 5) return { point: 4, rowInPoint: 8 - q }; // NE (top-right)
  if (s <= -5) return { point: 5, rowInPoint: 8 + s }; // SE (bottom-right)
  return { point: null, rowInPoint: -1 };
}

function buildBoard(): {
  holes: Hole[];
  coordToId: Map<string, number>;
  neighbors: number[][];
  jumpTargets: JumpEdge[][];
  pointHoles10: number[][];
  pointHoles6: number[][];
  pointTips: number[];
  distToTip: Uint8Array[];
  perpDistToAxis: Float32Array[];
} {
  const raw: { q: number; r: number; s: number }[] = [];
  for (let r = -8; r <= 8; r++) {
    for (let q = -8; q <= 8; q++) {
      const s = -q - r;
      if (Math.abs(s) > 8) continue;
      const inBounds =
        (Math.abs(q) <= 4 && Math.abs(r) <= 4) ||
        (Math.abs(q) <= 4 && Math.abs(s) <= 4) ||
        (Math.abs(r) <= 4 && Math.abs(s) <= 4);
      if (inBounds) raw.push({ q, r, s });
    }
  }

  // Deterministic ordering by r then q.
  raw.sort((a, b) => a.r - b.r || a.q - b.q);

  const coordToId = new Map<string, number>();
  const holes: Hole[] = raw.map((c, id) => {
    const x = c.q + c.r * 0.5;
    const y = (SQRT3 * 0.5) * c.r;
    const { point, rowInPoint } = classifyPoint(c.q, c.r, c.s);
    coordToId.set(`${c.q},${c.r}`, id);
    return { id, q: c.q, r: c.r, s: c.s, x, y, point, rowInPoint };
  });

  const neighbors: number[][] = holes.map(() => []);
  const jumpTargets: JumpEdge[][] = holes.map(() => []);

  for (const h of holes) {
    for (const [dq, dr] of AXIAL_DIRS) {
      const nId = coordToId.get(`${h.q + dq},${h.r + dr}`);
      if (nId !== undefined) {
        neighbors[h.id]!.push(nId);
        const lId = coordToId.get(`${h.q + 2 * dq},${h.r + 2 * dr}`);
        if (lId !== undefined) {
          jumpTargets[h.id]!.push({ over: nId, land: lId });
        }
      }
    }
  }

  const pointHoles10: number[][] = Array.from({ length: NUM_POINTS }, () => []);
  const pointHoles6: number[][] = Array.from({ length: NUM_POINTS }, () => []);
  const pointTips: number[] = new Array(NUM_POINTS).fill(-1);

  for (const h of holes) {
    if (h.point !== null) {
      pointHoles10[h.point]!.push(h.id);
      if (h.rowInPoint <= 2) pointHoles6[h.point]!.push(h.id);
      if (h.rowInPoint === 0) pointTips[h.point] = h.id;
    }
  }

  // Sort each point's holes from tip outward (rowInPoint ascending) for clean ordering.
  for (let p = 0; p < NUM_POINTS; p++) {
    pointHoles10[p]!.sort((a, b) => holes[a]!.rowInPoint - holes[b]!.rowInPoint || a - b);
    pointHoles6[p]!.sort((a, b) => holes[a]!.rowInPoint - holes[b]!.rowInPoint || a - b);
  }

  const distToTip: Uint8Array[] = Array.from({ length: NUM_POINTS }, (_, p) => {
    const tip = holes[pointTips[p]!]!;
    const arr = new Uint8Array(holes.length);
    for (const h of holes) {
      arr[h.id] = (Math.abs(h.q - tip.q) + Math.abs(h.r - tip.r) + Math.abs(h.s - tip.s)) / 2;
    }
    return arr;
  });

  // Perpendicular distance from the center-to-tip axis for each point `p`.
  const perpDistToAxis: Float32Array[] = Array.from({ length: NUM_POINTS }, (_, p) => {
    const tip = holes[pointTips[p]!]!;
    const len = Math.hypot(tip.x, tip.y) || 1;
    const ux = tip.x / len;
    const uy = tip.y / len;
    const arr = new Float32Array(holes.length);
    for (const h of holes) {
      arr[h.id] = Math.abs(h.x * uy - h.y * ux);
    }
    return arr;
  });

  return { holes, coordToId, neighbors, jumpTargets, pointHoles10, pointHoles6, pointTips, distToTip, perpDistToAxis };
}

const BUILT = buildBoard();

export const HOLES: readonly Hole[] = BUILT.holes;
export const NEIGHBORS: readonly (readonly number[])[] = BUILT.neighbors;
export const JUMP_TARGETS: readonly (readonly JumpEdge[])[] = BUILT.jumpTargets;
export const POINT_HOLES_10: readonly (readonly number[])[] = BUILT.pointHoles10;
export const POINT_HOLES_6: readonly (readonly number[])[] = BUILT.pointHoles6;
export const POINT_TIPS: readonly number[] = BUILT.pointTips;
export const DIST_TO_TIP: readonly Uint8Array[] = BUILT.distToTip;
export const PERP_DIST_TO_AXIS: readonly Float32Array[] = BUILT.perpDistToAxis;

export function holeByAxial(q: number, r: number): number | undefined {
  return BUILT.coordToId.get(`${q},${r}`);
}

export function pointHoles(point: number, pieces: 6 | 10): readonly number[] {
  return pieces === 6 ? POINT_HOLES_6[point]! : POINT_HOLES_10[point]!;
}

export function targetPointFor(startPoint: number): number {
  return (startPoint + 3) % NUM_POINTS;
}

/**
 * Starting point index (0..5, clockwise from South) for each seat:
 * - 2: opposite points [0, 3]
 * - 3: alternating points [0, 2, 4]
 * - 4: two opposite pairs [0, 1, 3, 4]
 * - 6: all six points [0, 1, 2, 3, 4, 5]
 * - (5 fallback if invoked from generic shell: [0, 1, 2, 3, 4])
 */
export function seatStartPoints(nPlayers: number): number[] {
  switch (nPlayers) {
    case 2:
      return [0, 3];
    case 3:
      return [0, 2, 4];
    case 4:
      return [0, 1, 3, 4];
    case 5:
      return [0, 1, 2, 3, 4];
    case 6:
      return [0, 1, 2, 3, 4, 5];
    default:
      return [0, 3];
  }
}

/** Rotate a unit hex-grid `(x, y)` clockwise by `point * 60°` so `viewerPoint` sits at South (bottom). */
export function rotateForViewer(x: number, y: number, viewerPoint: number): { x: number; y: number } {
  const step = ((viewerPoint % NUM_POINTS) + NUM_POINTS) % NUM_POINTS;
  if (step === 0) return { x, y };
  const ang = -step * (Math.PI / 3);
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return { x: x * c - y * s, y: x * s + y * c };
}

/**
 * Find all legal destinations from `from` on `board` using 1-step moves and BFS over jump chains.
 * Returns a map from destination hole ID -> move path `[from, ...landings]`.
 */
export function reachableMoves(board: readonly number[], from: number): Map<number, number[]> {
  const result = new Map<number, number[]>();
  if (from < 0 || from >= NUM_HOLES || board[from] === -1) return result;

  // 1. Single steps to adjacent empty holes.
  for (const adj of NEIGHBORS[from]!) {
    if (board[adj] === -1) {
      result.set(adj, [from, adj]);
    }
  }

  // 2. BFS over jump chains (any marble colour, empty landing beyond, no revisiting).
  const visited = new Uint8Array(NUM_HOLES);
  const parent = new Int16Array(NUM_HOLES);
  parent.fill(-1);
  const queue = new Int16Array(NUM_HOLES);
  let head = 0;
  let tail = 0;

  visited[from] = 1;
  queue[tail++] = from;

  while (head < tail) {
    const cur = queue[head++]!;
    for (const edge of JUMP_TARGETS[cur]!) {
      if (
        edge.over !== from &&
        board[edge.over] !== -1 &&
        edge.land !== from &&
        board[edge.land] === -1 &&
        !visited[edge.land]
      ) {
        visited[edge.land] = 1;
        parent[edge.land] = cur;
        queue[tail++] = edge.land;

        // Reconstruct path from `from` to `edge.land`.
        const rev: number[] = [edge.land];
        let p = cur;
        while (p !== -1) {
          rev.push(p);
          p = parent[p]!;
        }
        rev.reverse();
        // Prefer jump chain if hole was also adjacent? No, an adjacent hole can't be reached in 1 jump,
        // and keeping jump chain if reachable by both is completely legal too.
        result.set(edge.land, rev);
      }
    }
  }

  return result;
}

/** Whether `seat` has any legal move. */
export function canMove(board: readonly number[], seat: Seat): boolean {
  for (let i = 0; i < NUM_HOLES; i++) {
    if (board[i] !== seat) continue;
    if (NEIGHBORS[i]!.some((a) => board[a] === -1) || JUMP_TARGETS[i]!.some((e) => board[e.over] !== -1 && board[e.land] === -1)) return true;
  }
  return false;
}

/** Whether the move was a hop (or a chain of them) rather than a step. */
export function isHop(path: readonly number[]): boolean {
  return path.length > 2 || !NEIGHBORS[path[0]!]!.includes(path[1]!);
}

/** Validate whether `path` (`[from, ...landings]`) is a legal move for `seat` on `board`. */
export function isLegalMovePath(board: readonly number[], seat: Seat, path: readonly number[]): boolean {
  if (path.length < 2) return false;
  const from = path[0]!;
  if (!Number.isInteger(from) || from < 0 || from >= NUM_HOLES || board[from] !== seat) return false;

  const to = path[path.length - 1]!;
  if (!Number.isInteger(to) || to === from) return false;

  // Single-step move: [from, adj]
  if (path.length === 2) {
    const land = path[1]!;
    if (!Number.isInteger(land) || land < 0 || land >= NUM_HOLES || board[land] !== -1) return false;
    if (NEIGHBORS[from]!.includes(land)) return true;
    // Otherwise it must be a single jump.
    return JUMP_TARGETS[from]!.some((e) => e.land === land && e.over !== from && board[e.over] !== -1);
  }

  // Multi-hop jump chain: every hop must jump an occupied hole into an unvisited empty hole.
  const seen = new Uint8Array(NUM_HOLES);
  seen[from] = 1;
  for (let i = 0; i < path.length - 1; i++) {
    const cur = path[i]!;
    const nxt = path[i + 1]!;
    if (!Number.isInteger(nxt) || nxt < 0 || nxt >= NUM_HOLES || seen[nxt] || board[nxt] !== -1) return false;
    const ok = JUMP_TARGETS[cur]!.some((e) => e.land === nxt && e.over !== from && board[e.over] !== -1);
    if (!ok) return false;
    seen[nxt] = 1;
  }
  return true;
}

/** Count how many marbles of `seat` are in its target point and check win (including anti-blocking rule). */
export function targetStatus(
  board: readonly number[],
  seat: Seat,
  startPoint: number,
  pieces: 6 | 10,
): { own: number; opp: number; empty: number; won: boolean } {
  const tgt = targetPointFor(startPoint);
  const holes = pointHoles(tgt, pieces);
  let own = 0;
  let opp = 0;
  let empty = 0;
  for (const h of holes) {
    const occ = board[h]!;
    if (occ === -1) empty++;
    else if (occ === seat) own++;
    else opp++;
  }
  // Every hole taken, and more than half of them by this seat. The rest may be others who never left (anti-blocking).
  // Without the "more than half", one marble hopping into a point its owner has hardly left would win at once.
  const won = empty === 0 && own * 2 > holes.length;
  return { own, opp, empty, won };
}

/** Progress toward target tip (higher = closer; 0 at start, max when target is full). */
export function seatDistanceSum(board: readonly number[], seat: Seat, startPoint: number): number {
  const dist = DIST_TO_TIP[targetPointFor(startPoint)]!;
  let sum = 0;
  for (let i = 0; i < NUM_HOLES; i++) {
    if (board[i] === seat) sum += dist[i]!;
  }
  return sum;
}

/** Initial sum of distances from start holes to target tip (used to measure progress). */
export function initialDistanceSum(startPoint: number, pieces: 6 | 10): number {
  const dist = DIST_TO_TIP[targetPointFor(startPoint)]!;
  let sum = 0;
  for (const h of pointHoles(startPoint, pieces)) {
    sum += dist[h]!;
  }
  return sum;
}
