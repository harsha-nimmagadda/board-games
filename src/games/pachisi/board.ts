/**
 * Pachisi 19×19 cross-shaped cloth board geometry, 68-square anticlockwise outer track,
 * 12 castle (safe) squares, middle columns and the resting places off the track.
 * Arms: 0 = red (bottom), 1 = green (right), 2 = orange (top), 3 = blue (left).
 * Pure, deterministic, no DOM.
 */
import { cellCenter, cellRect, type Pt, type SquareGrid } from '../../board';

export interface PachisiCell {
  col: number;
  row: number;
}

/** Seat-to-arm assignment: 2 players sit opposite (0 & 2); 3 sit at 0,1,2; 4 sit anticlockwise 0,1,2,3. */
export function seatArms(nPlayers: number): number[] {
  if (nPlayers === 2) return [0, 2];
  if (nPlayers === 3) return [0, 1, 2];
  return [0, 1, 2, 3];
}

/**
 * 68-square shared outer track, anticlockwise starting at Bottom arm outer tip (9, 18).
 * Each arm contributes 17 squares (8 inner-right + 8 outer-side + 1 outer tip).
 */
export const OUTER_TRACK: readonly PachisiCell[] = [
  // 0: Bottom tip (Red outer tip castle)
  { col: 9, row: 18 },
  // 1..8: Bottom arm right column going up toward centre
  { col: 10, row: 18 },
  { col: 10, row: 17 },
  { col: 10, row: 16 },
  { col: 10, row: 15 },
  { col: 10, row: 14 },
  { col: 10, row: 13 },
  { col: 10, row: 12 },
  { col: 10, row: 11 },
  // 9..16: Right arm bottom row going right toward outer tip
  { col: 11, row: 10 },
  { col: 12, row: 10 },
  { col: 13, row: 10 },
  { col: 14, row: 10 },
  { col: 15, row: 10 },
  { col: 16, row: 10 },
  { col: 17, row: 10 },
  { col: 18, row: 10 },
  // 17: Right tip (Green outer tip castle)
  { col: 18, row: 9 },
  // 18..25: Right arm top row going left toward centre
  { col: 18, row: 8 },
  { col: 17, row: 8 },
  { col: 16, row: 8 },
  { col: 15, row: 8 },
  { col: 14, row: 8 },
  { col: 13, row: 8 },
  { col: 12, row: 8 },
  { col: 11, row: 8 },
  // 26..33: Top arm right column going up toward outer tip
  { col: 10, row: 7 },
  { col: 10, row: 6 },
  { col: 10, row: 5 },
  { col: 10, row: 4 },
  { col: 10, row: 3 },
  { col: 10, row: 2 },
  { col: 10, row: 1 },
  { col: 10, row: 0 },
  // 34: Top tip (Yellow outer tip castle)
  { col: 9, row: 0 },
  // 35..42: Top arm left column going down toward centre
  { col: 8, row: 0 },
  { col: 8, row: 1 },
  { col: 8, row: 2 },
  { col: 8, row: 3 },
  { col: 8, row: 4 },
  { col: 8, row: 5 },
  { col: 8, row: 6 },
  { col: 8, row: 7 },
  // 43..50: Left arm top row going left toward outer tip
  { col: 7, row: 8 },
  { col: 6, row: 8 },
  { col: 5, row: 8 },
  { col: 4, row: 8 },
  { col: 3, row: 8 },
  { col: 2, row: 8 },
  { col: 1, row: 8 },
  { col: 0, row: 8 },
  // 51: Left tip (Blue outer tip castle)
  { col: 0, row: 9 },
  // 52..59: Left arm bottom row going right toward centre
  { col: 0, row: 10 },
  { col: 1, row: 10 },
  { col: 2, row: 10 },
  { col: 3, row: 10 },
  { col: 4, row: 10 },
  { col: 5, row: 10 },
  { col: 6, row: 10 },
  { col: 7, row: 10 },
  // 60..67: Bottom arm left column going down toward outer tip
  { col: 8, row: 11 },
  { col: 8, row: 12 },
  { col: 8, row: 13 },
  { col: 8, row: 14 },
  { col: 8, row: 15 },
  { col: 8, row: 16 },
  { col: 8, row: 17 },
  { col: 8, row: 18 },
];

/** 12 Castle (safe) outer-track indices: 3 per arm (outer tip + 4th square from outer end on both sides). */
export const CASTLE_TRACK_INDICES = [0, 4, 13, 17, 21, 30, 34, 38, 47, 51, 55, 64] as const;
export const CASTLE_TRACK_SET = new Set<number>(CASTLE_TRACK_INDICES);

/**
 * 7 inner middle-column cells per arm (progress 1..7 on exit from Charkoni, and 83..77 on return to Charkoni).
 * Index 0 is nearest Charkoni; index 6 is adjacent to the outer tip square.
 */
export const MIDDLE_COLUMNS: readonly (readonly PachisiCell[])[] = [
  // Arm 0 (Bottom, Red): col 9, rows 11..17
  [
    { col: 9, row: 11 },
    { col: 9, row: 12 },
    { col: 9, row: 13 },
    { col: 9, row: 14 },
    { col: 9, row: 15 },
    { col: 9, row: 16 },
    { col: 9, row: 17 },
  ],
  // Arm 1 (Right, Green): cols 11..17, row 9
  [
    { col: 11, row: 9 },
    { col: 12, row: 9 },
    { col: 13, row: 9 },
    { col: 14, row: 9 },
    { col: 15, row: 9 },
    { col: 16, row: 9 },
    { col: 17, row: 9 },
  ],
  // Arm 2 (Top, Yellow): col 9, rows 7..1
  [
    { col: 9, row: 7 },
    { col: 9, row: 6 },
    { col: 9, row: 5 },
    { col: 9, row: 4 },
    { col: 9, row: 3 },
    { col: 9, row: 2 },
    { col: 9, row: 1 },
  ],
  // Arm 3 (Left, Blue): cols 7..1, row 9
  [
    { col: 7, row: 9 },
    { col: 6, row: 9 },
    { col: 5, row: 9 },
    { col: 4, row: 9 },
    { col: 3, row: 9 },
    { col: 2, row: 9 },
    { col: 1, row: 9 },
  ],
];

/** Charkoni quadrant cells for start (0) and home (84). */
export const CHARKONI_CELLS: readonly PachisiCell[] = [
  { col: 9, row: 10 }, // Arm 0 (Bottom)
  { col: 10, row: 9 }, // Arm 1 (Right)
  { col: 9, row: 8 },  // Arm 2 (Top)
  { col: 8, row: 9 },  // Arm 3 (Left)
];

/** Convert a piece's progress (8..76) to its global 68-square outer track index (0..67). */
export function progressToTrack(arm: number, progress: number): number {
  return (arm * 17 + (progress - 8)) % 68;
}

/** True if progress `pos` (0..84) lies on the shared outer track (8..76, note 76 is arm's castle tip). */
export function isOnOuterTrack(pos: number): boolean {
  return pos >= 8 && pos <= 76;
}

/** True if progress `pos` for `arm` lands on one of the 12 castle squares. */
export function isCastleProgress(arm: number, pos: number): boolean {
  if (!isOnOuterTrack(pos)) return false;
  return CASTLE_TRACK_SET.has(progressToTrack(arm, pos));
}

/** Convert a piece's progress (0..84) to its 19×19 board cell. */
export function progressToCell(arm: number, progress: number): PachisiCell {
  if (progress <= 0 || progress >= 84) return CHARKONI_CELLS[arm]!;
  if (progress <= 7) return MIDDLE_COLUMNS[arm]![progress - 1]!;
  if (progress <= 76) return OUTER_TRACK[progressToTrack(arm, progress)]!;
  return MIDDLE_COLUMNS[arm]![83 - progress]!;
}

/** Pixel centre of a board cell `(col, row)` on the 19×19 grid. */
export function boardCellPoint(grid: SquareGrid, cell: PachisiCell): Pt {
  return cellCenter(grid, cell.col, cell.row);
}

/** Pixel rectangle of a board cell `(col, row)`. */
export function boardCellRect(grid: SquareGrid, cell: PachisiCell) {
  return cellRect(grid, cell.col, cell.row);
}

/** Unit vector from the centre towards each arm: bottom, right, top, left. */
export const ARM_DIR: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
];

/** Empty corner of the board where each arm's waiting pieces rest, as its centre in cells from the top left. */
export const PATCH: readonly (readonly [number, number])[] = [
  [3.6, 15.4],
  [15.4, 15.4],
  [15.4, 3.6],
  [3.6, 3.6],
];

/** Where waiting piece `i` of `arm` rests. */
export function patchPoint(grid: SquareGrid, arm: number, i: number): Pt {
  const [px, py] = PATCH[arm]!;
  return { x: grid.x + (px + (i % 2 ? 1.2 : -1.2)) * grid.cell, y: grid.y + (py + (i < 2 ? -1.2 : 1.2)) * grid.cell };
}

/** Where pieces of `arm` that are home stand, inside the centre. */
export function homePoint(grid: SquareGrid, arm: number): Pt {
  const [dx, dy] = ARM_DIR[arm]!;
  return { x: grid.x + (9.5 + dx * 0.92) * grid.cell, y: grid.y + (9.5 + dy * 0.92) * grid.cell };
}

/** True if `(col, row)` is part of the cross-shaped board (arms or central 3×3 Charkoni). */
export function isCrossCell(col: number, row: number): boolean {
  if (col < 0 || col > 18 || row < 0 || row > 18) return false;
  return (col >= 8 && col <= 10) || (row >= 8 && row <= 10);
}
