/**
 * Snakes & Ladders 10×10 board geometry, classic layout, and seeded random board generator.
 * Pure, deterministic, no DOM.
 */
import type { Rng } from '../types';

export interface SLJump {
  /** Square where the snake head or ladder foot sits (2..99). */
  from: number;
  /** Destination square (2..99). `to > from` is a ladder; `to < from` is a snake. */
  to: number;
}

/**
 * Convert square `1..100` to `{ col, row }` in 0..9 (`row = 0` is top, `row = 9` is bottom).
 * Boustrophedon numbering: 1 is bottom-left (col 0, row 9), 10 is bottom-right, 11 is above 10, ..., 100 is top-left.
 */
export function squareToCell(sq: number): { col: number; row: number } {
  const s = Math.min(100, Math.max(1, Math.round(sq)));
  const rBottom = Math.floor((s - 1) / 10);
  const row = 9 - rBottom;
  const off = (s - 1) % 10;
  const col = rBottom % 2 === 0 ? off : 9 - off;
  return { col, row };
}

/** Inverse of `squareToCell`: `{ col, row }` in 0..9 -> square `1..100`. */
export function cellToSquare(col: number, row: number): number {
  const rBottom = 9 - row;
  const off = rBottom % 2 === 0 ? col : 9 - col;
  return rBottom * 10 + off + 1;
}

/**
 * Original classic 10×10 layout: 8 ladders and 9 snakes.
 * All 34 endpoints are strictly disjoint, within 4..98, and span at least one row.
 */
export const CLASSIC_JUMPS: readonly SLJump[] = [
  // Ladders (8)
  { from: 4, to: 25 },
  { from: 9, to: 31 },
  { from: 21, to: 42 },
  { from: 28, to: 76 },
  { from: 36, to: 57 },
  { from: 51, to: 67 },
  { from: 71, to: 92 },
  { from: 80, to: 96 },
  // Snakes (9)
  { from: 17, to: 7 },
  { from: 34, to: 14 },
  { from: 47, to: 26 },
  { from: 62, to: 19 },
  { from: 64, to: 44 },
  { from: 74, to: 53 },
  { from: 87, to: 38 },
  { from: 93, to: 73 },
  { from: 98, to: 79 },
];

/** True if square 100 is reachable from 0 with rolls 1..6 (BFS). */
export function isBoardWinnable(jumps: readonly SLJump[]): boolean {
  const map = new Map<number, number>();
  for (const j of jumps) map.set(j.from, j.to);
  const seen = new Uint8Array(101);
  const q: number[] = [0];
  seen[0] = 1;
  for (let head = 0; head < q.length; head++) {
    const cur = q[head]!;
    if (cur === 100) return true;
    for (let r = 1; r <= 6; r++) {
      let next = cur + r;
      if (next > 100) continue;
      const dest = map.get(next);
      if (dest !== undefined) next = dest;
      if (!seen[next]) {
        seen[next] = 1;
        q.push(next);
      }
    }
  }
  return false;
}

/**
 * Validate a board's jumps:
 * - every endpoint in 2..99, `from !== to`
 * - all `from` and `to` endpoints are pairwise distinct (so no loops, no chains, no shared squares)
 * - square 100 is reachable
 */
export function isValidBoard(jumps: readonly SLJump[]): boolean {
  if (jumps.length > 30) return false;
  const used = new Set<number>();
  for (const j of jumps) {
    if (!Number.isInteger(j.from) || !Number.isInteger(j.to)) return false;
    if (j.from < 2 || j.from > 99 || j.to < 2 || j.to > 99 || j.from === j.to) return false;
    if (used.has(j.from) || used.has(j.to)) return false;
    used.add(j.from);
    used.add(j.to);
  }
  return isBoardWinnable(jumps);
}

/**
 * Generate a seeded random 10×10 board:
 * 8–10 snakes, 7–9 ladders, no snake/ladder starting on 1 or 100 or on another's end, no loops, guaranteed winnable.
 */
export function generateRandomBoard(rng: Rng): SLJump[] {
  for (let attempt = 0; attempt < 25; attempt++) {
    const snakeTarget = 8 + rng.int(3); // 8..10
    const ladderTarget = 7 + rng.int(3); // 7..9
    const used = new Set<number>([1, 100]);
    const jumps: SLJump[] = [];

    const pickFree = (lo: number, hi: number): number | null => {
      for (let t = 0; t < 40; t++) {
        const sq = lo + rng.int(hi - lo + 1);
        if (!used.has(sq)) return sq;
      }
      return null;
    };

    // Place ladders first (climbing at least 1 row, length 11..52).
    for (let i = 0; i < ladderTarget; i++) {
      for (let t = 0; t < 60; t++) {
        const from = pickFree(2, 82);
        if (from === null) break;
        const minTo = Math.min(98, from + 11);
        const maxTo = Math.min(98, from + 52);
        if (minTo > maxTo) continue;
        const to = pickFree(minTo, maxTo);
        if (to === null || to <= from) continue;
        if (Math.floor((to - 1) / 10) <= Math.floor((from - 1) / 10)) continue;
        used.add(from);
        used.add(to);
        jumps.push({ from, to });
        break;
      }
    }

    // Place snakes (descending at least 1 row, length 11..55, keeping at most 2 heads in 94..99).
    let lateSnakes = 0;
    for (let i = 0; i < snakeTarget; i++) {
      for (let t = 0; t < 60; t++) {
        const from = pickFree(14, 99);
        if (from === null) break;
        if (from >= 94 && lateSnakes >= 2) continue;
        const minTo = Math.max(2, from - 55);
        const maxTo = Math.max(2, from - 11);
        if (minTo > maxTo) continue;
        const to = pickFree(minTo, maxTo);
        if (to === null || to >= from) continue;
        if (Math.floor((from - 1) / 10) <= Math.floor((to - 1) / 10)) continue;
        used.add(from);
        used.add(to);
        if (from >= 94) lateSnakes++;
        jumps.push({ from, to });
        break;
      }
    }

    jumps.sort((a, b) => a.from - b.from);
    if (
      jumps.filter((j) => j.to > j.from).length === ladderTarget &&
      jumps.filter((j) => j.to < j.from).length === snakeTarget &&
      isValidBoard(jumps)
    ) {
      return jumps;
    }
  }
  return CLASSIC_JUMPS.map((j) => ({ ...j }));
}
