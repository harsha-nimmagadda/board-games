/**
 * Ludo 15×15 cross-shaped board geometry, colour mapping, safe squares, and PLAY-inspired theme.
 * Pure, deterministic, no DOM.
 */
import { PIECE_COLORS, UI_FONT, type PieceShade, type Pt, type SquareGrid, type Theme, cellCenter, cellRect } from '../../board';

export interface LudoCell {
  col: number;
  row: number;
}

/** Clockwise colours: 0 = Red (bottom-left), 1 = Green (top-left), 2 = Yellow (top-right), 3 = Blue (bottom-right). */
export const LUDO_COLORS: readonly PieceShade[] = [
  PIECE_COLORS.red,
  PIECE_COLORS.green,
  PIECE_COLORS.yellow,
  PIECE_COLORS.blue,
];

/** Bright, cheerful tabletop theme for Ludo based on PLAY. */
export const LUDO_THEME: Theme = {
  name: 'ludo-play',
  ink: '#1e293b',
  dimInk: '#475569',
  accent: '#f59e0b',
  plateBg: 'rgba(255, 255, 255, 0.94)',
  plateBorder: 'rgba(30, 41, 59, 0.18)',
  plateInk: '#0f172a',
  plateSub: '#0284c7',
  font: UI_FONT,
  barBg: 'linear-gradient(rgba(214,237,255,0), rgba(194,225,250,0.94) 32%)',
  bg(ctx, w, h) {
    const g = ctx.createRadialGradient(w * 0.5, h * 0.44, Math.min(w, h) * 0.1, w * 0.5, h * 0.5, Math.max(w, h) * 0.82);
    g.addColorStop(0, '#f7fbff');
    g.addColorStop(0.55, '#e2f1fe');
    g.addColorStop(1, '#c5e2fa');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Subtle pastel confetti dots baked once per resize.
    ctx.save();
    const step = 46;
    const tints = ['rgba(255,255,255,0.48)', 'rgba(253,224,71,0.16)', 'rgba(134,239,172,0.14)', 'rgba(253,164,175,0.14)'];
    for (let row = 0, y = step * 0.5; y < h; row++, y += step) {
      const offset = (row % 2) * (step * 0.5);
      for (let col = 0, x = offset; x < w; col++, x += step) {
        ctx.fillStyle = tints[(row + col) % tints.length]!;
        ctx.beginPath();
        ctx.arc(x, y, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  },
};

/** Seat-to-colour assignment: 2 players sit opposite (Red & Yellow); 3 & 4 sit clockwise. */
export function seatColors(nPlayers: number): number[] {
  if (nPlayers === 2) return [0, 2];
  if (nPlayers === 3) return [0, 1, 2];
  return [0, 1, 2, 3];
}

/**
 * 52-square shared outer track clockwise starting at Red's start square (6, 13).
 * Track indices:
 *   0 = Red start (6,13),   8 = Star (2,8),   11 = Green entry (0,7)
 *  13 = Green start (1,6), 21 = Star (6,2),   24 = Yellow entry (7,0)
 *  26 = Yellow start (8,1),34 = Star (12,6),  37 = Blue entry (14,7)
 *  39 = Blue start (13,8), 47 = Star (8,12),  50 = Red entry (7,14)
 */
export const TRACK_CELLS: readonly LudoCell[] = [
  // 0..4: Red arm up col 6
  { col: 6, row: 13 },
  { col: 6, row: 12 },
  { col: 6, row: 11 },
  { col: 6, row: 10 },
  { col: 6, row: 9 },
  // 5..10: Left arm left along row 8
  { col: 5, row: 8 },
  { col: 4, row: 8 },
  { col: 3, row: 8 },
  { col: 2, row: 8 },
  { col: 1, row: 8 },
  { col: 0, row: 8 },
  // 11..12: Left edge up
  { col: 0, row: 7 },
  { col: 0, row: 6 },
  // 13..17: Left arm right along row 6
  { col: 1, row: 6 },
  { col: 2, row: 6 },
  { col: 3, row: 6 },
  { col: 4, row: 6 },
  { col: 5, row: 6 },
  // 18..23: Top arm up along col 6
  { col: 6, row: 5 },
  { col: 6, row: 4 },
  { col: 6, row: 3 },
  { col: 6, row: 2 },
  { col: 6, row: 1 },
  { col: 6, row: 0 },
  // 24..25: Top edge right
  { col: 7, row: 0 },
  { col: 8, row: 0 },
  // 26..30: Top arm down along col 8
  { col: 8, row: 1 },
  { col: 8, row: 2 },
  { col: 8, row: 3 },
  { col: 8, row: 4 },
  { col: 8, row: 5 },
  // 31..36: Right arm right along row 6
  { col: 9, row: 6 },
  { col: 10, row: 6 },
  { col: 11, row: 6 },
  { col: 12, row: 6 },
  { col: 13, row: 6 },
  { col: 14, row: 6 },
  // 37..38: Right edge down
  { col: 14, row: 7 },
  { col: 14, row: 8 },
  // 39..43: Right arm left along row 8
  { col: 13, row: 8 },
  { col: 12, row: 8 },
  { col: 11, row: 8 },
  { col: 10, row: 8 },
  { col: 9, row: 8 },
  // 44..49: Bottom arm down along col 8
  { col: 8, row: 9 },
  { col: 8, row: 10 },
  { col: 8, row: 11 },
  { col: 8, row: 12 },
  { col: 8, row: 13 },
  { col: 8, row: 14 },
  // 50..51: Bottom edge left
  { col: 7, row: 14 },
  { col: 6, row: 14 },
];

export const START_TRACK_INDICES = [0, 13, 26, 39] as const;
export const ENTRY_TRACK_INDICES = [50, 11, 24, 37] as const;
export const STAR_TRACK_INDICES = [8, 21, 34, 47] as const;
export const SAFE_TRACK_SET = new Set<number>([...START_TRACK_INDICES, ...STAR_TRACK_INDICES]);

/** Five coloured home-column squares per colour (progress 53..57), plus the centre home triangle cell (progress 58). */
export const HOME_COLUMNS: readonly (readonly LudoCell[])[] = [
  // Red (bottom): up col 7
  [{ col: 7, row: 13 }, { col: 7, row: 12 }, { col: 7, row: 11 }, { col: 7, row: 10 }, { col: 7, row: 9 }],
  // Green (left): right row 7
  [{ col: 1, row: 7 }, { col: 2, row: 7 }, { col: 3, row: 7 }, { col: 4, row: 7 }, { col: 5, row: 7 }],
  // Yellow (top): down col 7
  [{ col: 7, row: 1 }, { col: 7, row: 2 }, { col: 7, row: 3 }, { col: 7, row: 4 }, { col: 7, row: 5 }],
  // Blue (right): left row 7
  [{ col: 13, row: 7 }, { col: 12, row: 7 }, { col: 11, row: 7 }, { col: 10, row: 7 }, { col: 9, row: 7 }],
];

export const HOME_GOAL_CELLS: readonly LudoCell[] = [
  { col: 7, row: 8 }, // Red centre triangle
  { col: 6, row: 7 }, // Green centre triangle
  { col: 7, row: 6 }, // Yellow centre triangle
  { col: 8, row: 7 }, // Blue centre triangle
];

/** Top-left (col, row) of each 6×6 home yard. */
export const YARD_ORIGINS: readonly LudoCell[] = [
  { col: 0, row: 9 }, // Red (bottom-left)
  { col: 0, row: 0 }, // Green (top-left)
  { col: 9, row: 0 }, // Yellow (top-right)
  { col: 9, row: 9 }, // Blue (bottom-right)
];

/** Convert a token's progress (1..52) on the shared track to global track index (0..51). */
export function progressToTrack(color: number, progress: number): number {
  return (START_TRACK_INDICES[color]! + (progress - 1)) % 52;
}

/** Convert a token's progress (1..58) to its 15×15 board cell. (Returns yard origin for progress 0.) */
export function progressToCell(color: number, progress: number): LudoCell {
  if (progress <= 0) return YARD_ORIGINS[color]!;
  if (progress <= 52) return TRACK_CELLS[progressToTrack(color, progress)]!;
  if (progress <= 57) return HOME_COLUMNS[color]![progress - 53]!;
  return HOME_GOAL_CELLS[color]!;
}

/** Centre pixel of a yard pad for `(color, tokenIdx)` in 0..3. */
export function yardSlotPoint(grid: SquareGrid, color: number, tokenIdx: number, totalTokens: number): Pt {
  const origin = YARD_ORIGINS[color]!;
  const yardX = grid.x + origin.col * grid.cell;
  const yardY = grid.y + origin.row * grid.cell;
  const yardSize = grid.cell * 6;
  const cx = yardX + yardSize / 2;
  const cy = yardY + yardSize / 2;
  const off = yardSize * 0.165;
  if (totalTokens === 2) {
    return { x: cx + (tokenIdx === 0 ? -off : off), y: cy };
  }
  const dx = tokenIdx % 2 === 0 ? -off : off;
  const dy = tokenIdx < 2 ? -off : off;
  return { x: cx + dx, y: cy + dy };
}

/** Centre pixel of a finished token inside its colour's centre home triangle. */
export function homeGoalSlotPoint(grid: SquareGrid, color: number, slotIdx: number, slotCount: number): Pt {
  const base = cellCenter(grid, 7, 7);
  const c = grid.cell;
  // Direction vectors toward each colour's triangle base
  const dirs: readonly [number, number][] = [
    [0, 1],  // Red (bottom)
    [-1, 0], // Green (left)
    [0, -1], // Yellow (top)
    [1, 0],  // Blue (right)
  ];
  const [dx, dy] = dirs[color]!;
  const px = -dy;
  const py = dx;
  const mainDist = c * 0.92;
  const spread = slotCount <= 1 ? 0 : (slotIdx - (slotCount - 1) / 2) * (c * 0.34);
  return {
    x: base.x + dx * mainDist + px * spread,
    y: base.y + dy * mainDist + py * spread,
  };
}

/** Pixel centre of a board cell (col, row). */
export function boardCellPoint(grid: SquareGrid, cell: LudoCell): Pt {
  return cellCenter(grid, cell.col, cell.row);
}

/** Pixel rectangle of a board cell (col, row). */
export function boardCellRect(grid: SquareGrid, cell: LudoCell) {
  return cellRect(grid, cell.col, cell.row);
}
