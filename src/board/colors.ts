/**
 * Seat and piece colours.
 * `SEAT` / `seatColor` / `seatName` are used by the shell strip, lobby, chat, and up to 8-seat games.
 * `PIECE_COLORS` provides classic board-game colours (red, green, yellow, blue) with light/dark shades for Ludo/Pachisi.
 */
export const SEAT = [
  { name: 'Gold', ink: '#f5b82e' },
  { name: 'Sky', ink: '#38bdf8' },
  { name: 'Rose', ink: '#fb7185' },
  { name: 'Mint', ink: '#34d399' },
  { name: 'Violet', ink: '#a78bfa' },
  { name: 'Orange', ink: '#fb923c' },
  { name: 'Pink', ink: '#f472b6' },
  { name: 'Lime', ink: '#a3e635' },
] as const;

export const seatColor = (seat: number): string => SEAT[((seat % SEAT.length) + SEAT.length) % SEAT.length]!.ink;
export const seatName = (seat: number): string => SEAT[((seat % SEAT.length) + SEAT.length) % SEAT.length]!.name;

export interface PieceShade {
  name: string;
  main: string;
  light: string;
  dark: string;
}

/** Classic 4-player board colours (Ludo, Pachisi, Chinese Checkers, etc.) with light & dark shades. */
export const PIECE_COLORS = {
  red: { name: 'Red', main: '#e11d48', light: '#fda4af', dark: '#881337' },
  green: { name: 'Green', main: '#16a34a', light: '#86efac', dark: '#14532d' },
  yellow: { name: 'Yellow', main: '#eab308', light: '#fef08a', dark: '#854d0e' },
  blue: { name: 'Blue', main: '#2563eb', light: '#93c5fd', dark: '#1e3a8a' },
} as const satisfies Record<string, PieceShade>;

export const CLASSIC_SEAT_COLORS: readonly PieceShade[] = [
  PIECE_COLORS.red,
  PIECE_COLORS.green,
  PIECE_COLORS.yellow,
  PIECE_COLORS.blue,
  { name: 'Violet', main: '#8b5cf6', light: '#ddd6fe', dark: '#4c1d95' },
  { name: 'Orange', main: '#ea580c', light: '#fed7aa', dark: '#7c2d12' },
];

export const pieceColor = (seat: number): PieceShade =>
  CLASSIC_SEAT_COLORS[((seat % CLASSIC_SEAT_COLORS.length) + CLASSIC_SEAT_COLORS.length) % CLASSIC_SEAT_COLORS.length]!;

const shadeCache = new Map<string, PieceShade>();

function mixHex(hex: string, target: number, t: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h[0]! + h[0]! + h[1]! + h[1]! + h[2]! + h[2]! : h;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return hex;
  const n = parseInt(full, 16);
  const r = Math.round(((n >> 16) & 255) * (1 - t) + target * t);
  const g = Math.round(((n >> 8) & 255) * (1 - t) + target * t);
  const b = Math.round((n & 255) * (1 - t) + target * t);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** Accept either a `PieceShade` or a CSS hex colour string and return main/light/dark shades (cached). */
export function resolveShade(color: string | PieceShade): PieceShade {
  if (typeof color !== 'string') return color;
  let cached = shadeCache.get(color);
  if (!cached) {
    cached = {
      name: color,
      main: color,
      light: mixHex(color, 255, 0.48),
      dark: mixHex(color, 0, 0.45),
    };
    shadeCache.set(color, cached);
  }
  return cached;
}
