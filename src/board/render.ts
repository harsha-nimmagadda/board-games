/**
 * Shared canvas drawing primitives: rounded rectangles, pills, text labels, and seat plates.
 * Positions are CSS pixels (TableCanvas handles devicePixelRatio).
 */
import type { Theme } from './theme';

export const UI_FONT = "'Segoe UI', system-ui, -apple-system, Roboto, sans-serif";
export const SERIF = "Georgia, 'Times New Roman', serif";
export const RED = '#c8102e';
export const BLACK = '#161616';
export const GOLD = '#e8b64c';
export const CREAM = '#f3ead3';

/** Trace a rounded rectangle path at `(x, y, w, h)` with corner radius `r`. */
export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Rounded text label. `(cx, cy)` is the centre, or the top-centre when `top` is true. */
export function pill(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  o: { size?: number; bg?: string; fg?: string; top?: boolean; bold?: boolean; border?: string; font?: string } = {},
): { w: number; h: number } {
  const size = Math.max(11, o.size ?? 12);
  ctx.save();
  ctx.font = `${o.bold === false ? 500 : 700} ${size}px ${o.font ?? UI_FONT}`;
  const tw = ctx.measureText(text).width;
  const w = tw + size * 1.15;
  const h = size * 1.65;
  const y = o.top ? cy : cy - h / 2;
  roundRect(ctx, cx - w / 2, y, w, h, h / 2);
  ctx.fillStyle = o.bg ?? 'rgba(24, 15, 10, 0.82)';
  ctx.fill();
  if (o.border) {
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = o.border;
    ctx.stroke();
  }
  ctx.fillStyle = o.fg ?? CREAM;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, y + h / 2 + 0.5);
  ctx.restore();
  return { w, h };
}

/** Crisp text with optional outline so it reads cleanly over any board or table background. */
export function drawText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  o: {
    size?: number;
    color?: string;
    outline?: string | null;
    align?: CanvasTextAlign;
    baseline?: CanvasTextBaseline;
    weight?: number;
    serif?: boolean;
    font?: string;
    maxWidth?: number;
  } = {},
): void {
  ctx.save();
  const size = o.size ?? 14;
  ctx.font = `${o.weight ?? 600} ${size}px ${o.font ?? (o.serif ? SERIF : UI_FONT)}`;
  ctx.textAlign = o.align ?? 'center';
  ctx.textBaseline = o.baseline ?? 'middle';
  if (o.outline !== null) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2.5, size * 0.22);
    ctx.strokeStyle = o.outline ?? 'rgba(0,0,0,0.42)';
    ctx.strokeText(text, x, y, o.maxWidth);
  }
  ctx.fillStyle = o.color ?? CREAM;
  ctx.fillText(text, x, y, o.maxWidth);
  ctx.restore();
}

export interface SeatPlate {
  name: string;
  color: string;
  /** Second line: square, score, pieces remaining... */
  sub?: string;
  /** Active turn glow/ring. */
  active?: boolean;
  /** Dimmed (eliminated / finished). */
  out?: boolean;
  /** Small badge on top-right corner, e.g. '1st' or '★'. */
  badge?: string;
  /** 0..1 turn-timer arc around the avatar. */
  timer?: number;
  bot?: boolean;
}

/** Player name plate centred at `(cx, cy)`. Returns its `{ w, h }`. */
export function drawSeatPlate(
  ctx: CanvasRenderingContext2D,
  p: SeatPlate,
  cx: number,
  cy: number,
  scale = 1,
  theme?: Theme,
): { w: number; h: number } {
  const fs = Math.max(11, 12.5 * scale);
  const subFs = Math.max(11, fs * 0.88);
  const font = theme?.font ?? UI_FONT;
  const bg = theme?.plateBg ?? 'rgba(28, 15, 8, 0.88)';
  const border = theme?.plateBorder ?? 'rgba(201, 164, 76, 0.45)';
  const ink = theme?.plateInk ?? CREAM;
  const subInk = theme?.plateSub ?? GOLD;
  const accent = theme?.accent ?? GOLD;

  ctx.save();
  ctx.font = `700 ${fs}px ${font}`;
  const nameW = Math.min(ctx.measureText(p.name).width, 108 * scale);
  ctx.font = `600 ${subFs}px ${font}`;
  const subW = p.sub ? ctx.measureText(p.sub).width : 0;
  const av = Math.max(20, 26 * scale);
  const w = Math.max(nameW, subW) + av + 22 * scale;
  const h = (p.sub ? 40 : 30) * scale;
  const x = cx - w / 2;
  const y = cy - h / 2;

  ctx.globalAlpha = p.out ? 0.55 : 1;

  // Soft active halo (no shadowBlur for mobile 60fps perf).
  if (p.active) {
    roundRect(ctx, x - 3.5, y - 3.5, w + 7, h + 7, (h + 7) / 2);
    ctx.fillStyle = p.color;
    ctx.globalAlpha = (p.out ? 0.55 : 1) * 0.28;
    ctx.fill();
    ctx.globalAlpha = p.out ? 0.55 : 1;
  }

  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = p.active ? 2.5 : 1.25;
  ctx.strokeStyle = p.active ? p.color : border;
  ctx.stroke();

  if (p.timer !== undefined && p.active) {
    ctx.beginPath();
    ctx.arc(x + h / 2, cy, av / 2 + 3 * scale, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, p.timer)));
    ctx.lineWidth = 3 * scale;
    ctx.strokeStyle = p.timer < 0.25 ? '#ef4444' : accent;
    ctx.stroke();
  }

  // Colour avatar dot
  ctx.beginPath();
  ctx.arc(x + h / 2, cy, av / 2, 0, Math.PI * 2);
  ctx.fillStyle = p.color;
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${av * 0.48}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(p.bot ? 'B' : (p.name.trim()[0] ?? '?').toUpperCase(), x + h / 2, cy + 0.5);

  // Name and sub-line
  ctx.textAlign = 'left';
  const tx = x + h / 2 + av / 2 + 7 * scale;
  ctx.fillStyle = ink;
  ctx.font = `700 ${fs}px ${font}`;
  ctx.fillText(p.name, tx, p.sub ? cy - fs * 0.52 : cy, 108 * scale);
  if (p.sub) {
    ctx.fillStyle = subInk;
    ctx.font = `600 ${subFs}px ${font}`;
    ctx.fillText(p.sub, tx, cy + fs * 0.62, 108 * scale);
  }

  if (p.badge) {
    const bx = x + w - 4 * scale;
    const by = y + 3 * scale;
    ctx.beginPath();
    ctx.arc(bx, by, 9.5 * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#fdfcf7';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#111827';
    ctx.stroke();
    ctx.fillStyle = '#111827';
    ctx.font = `800 ${Math.max(10, 9.5 * scale)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.fillText(p.badge, bx, by + 0.5);
  }

  ctx.restore();
  return { w, h };
}
