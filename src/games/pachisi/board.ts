/**
 * Pachisi 19×19 cross-shaped cloth board geometry, 68-square anticlockwise outer track,
 * 12 castle (safe) squares, middle columns, and rich maroon-and-gold cloth theme.
 * Pure, deterministic, no DOM.
 */
import { PIECE_COLORS, UI_FONT, cellCenter, cellRect, type PieceShade, type Pt, type SquareGrid, type Theme } from '../../board';

export interface PachisiCell {
  col: number;
  row: number;
}

/** Anticlockwise arm colours: 0 = Red (bottom), 1 = Green (right), 2 = Yellow (top), 3 = Blue (left). */
export const PACHISI_COLORS: readonly PieceShade[] = [
  PIECE_COLORS.red,
  PIECE_COLORS.green,
  PIECE_COLORS.yellow,
  PIECE_COLORS.blue,
];

/** Deep maroon cloth tabletop with subtle woven crosshatch & gold corner accents baked into the static layer. */
export const PACHISI_THEME: Theme = {
  name: 'pachisi-cloth',
  ink: '#fdf3dc',
  dimInk: '#d9c198',
  accent: '#eab308',
  plateBg: 'rgba(34, 8, 13, 0.90)',
  plateBorder: 'rgba(234, 179, 8, 0.52)',
  plateInk: '#fdf3dc',
  plateSub: '#facc15',
  font: UI_FONT,
  barBg: 'linear-gradient(rgba(36,7,12,0), rgba(26,5,9,0.94) 32%)',
  bg(ctx, w, h) {
    const g = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.08, w * 0.5, h * 0.5, Math.max(w, h) * 0.85);
    g.addColorStop(0, '#5e1320');
    g.addColorStop(0.55, '#400b14');
    g.addColorStop(1, '#23050a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Subtle woven cloth texture baked once per resize.
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 226, 170, 0.032)';
    ctx.lineWidth = 1;
    const step = 14;
    ctx.beginPath();
    for (let x = 0; x < w; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = 0; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    // Faint diagonal twill sheen.
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
    ctx.beginPath();
    for (let d = -h; d < w + h; d += step * 2) {
      ctx.moveTo(d, 0);
      ctx.lineTo(d + h, h);
    }
    ctx.stroke();
    ctx.restore();
  },
};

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

/** Pixel spot inside the 3×3 Charkoni for start (`pos=0`) or finished (`pos=84`) pieces of `arm`. */
export function charkoniSlotPoint(grid: SquareGrid, arm: number, kind: 'start' | 'home'): Pt {
  const cx = grid.x + 9.5 * grid.cell;
  const cy = grid.y + 9.5 * grid.cell;
  const c = grid.cell;
  // Unit vectors toward each arm: Bottom (0,1), Right (1,0), Top (0,-1), Left (-1,0)
  const dirs: readonly [number, number][] = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ];
  const [dx, dy] = dirs[arm]!;
  // Perpendicular vector
  const px = -dy;
  const py = dx;
  if (kind === 'start') {
    return { x: cx + dx * c * 0.96 - px * c * 0.34, y: cy + dy * c * 0.96 - py * c * 0.34 };
  }
  return { x: cx + dx * c * 0.62 + px * c * 0.32, y: cy + dy * c * 0.62 + py * c * 0.32 };
}

/** True if `(col, row)` is part of the cross-shaped board (arms or central 3×3 Charkoni). */
export function isCrossCell(col: number, row: number): boolean {
  if (col < 0 || col > 18 || row < 0 || row > 18) return false;
  return (col >= 8 && col <= 10) || (row >= 8 && row <= 10);
}
