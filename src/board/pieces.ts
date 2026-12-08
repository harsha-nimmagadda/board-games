/**
 * Board game piece primitives: glossy top-down pawns (with optional stack count), discs (checkers/carrom/reversi),
 * and cell/square highlights. Designed for 60 fps on phones (no per-frame shadowBlur).
 */
import { resolveShade, type PieceShade } from './colors';
import { roundRect, UI_FONT } from './render';

export interface PawnOpts {
  selected?: boolean;
  dim?: boolean;
  /** When > 1, draws a crisp stack badge showing how many pieces share the square. */
  stackCount?: number;
  /** Optional rim override. */
  rim?: string;
}

/** Draw a glossy top-down pawn centred at `(cx, cy)` with radius `r`. */
export function drawPawn(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string | PieceShade,
  o: PawnOpts = {},
): void {
  const shade = resolveShade(color);
  ctx.save();

  // Soft drop shadow
  ctx.beginPath();
  ctx.arc(cx + r * 0.08, cy + r * 0.16, r * 1.02, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.fill();

  // Selection halo
  if (o.selected) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.32, 0, Math.PI * 2);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = Math.max(2, r * 0.24);
    ctx.stroke();
  }

  // Base skirt
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = shade.dark;
  ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.12);
  ctx.strokeStyle = o.rim ?? 'rgba(255, 255, 255, 0.72)';
  ctx.stroke();

  // Main body
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.04, r * 0.82, 0, Math.PI * 2);
  ctx.fillStyle = shade.main;
  ctx.fill();

  // Top crown knob
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.08, r * 0.5, 0, Math.PI * 2);
  ctx.fillStyle = shade.light;
  ctx.fill();
  ctx.lineWidth = Math.max(0.8, r * 0.08);
  ctx.strokeStyle = shade.dark;
  ctx.stroke();

  // Glossy specular dot
  ctx.beginPath();
  ctx.arc(cx - r * 0.18, cy - r * 0.24, r * 0.18, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.fill();

  if (o.dim) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.fill();
  }

  if (o.stackCount && o.stackCount > 1) {
    const br = Math.max(6.5, r * 0.48);
    const bx = cx + r * 0.68;
    const by = cy - r * 0.68;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = '#fdfcf7';
    ctx.stroke();
    ctx.fillStyle = '#fdfcf7';
    ctx.font = `800 ${Math.max(10, Math.round(br * 1.2))}px ${UI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(o.stackCount), bx, by + 0.5);
  }

  ctx.restore();
}

export interface DiscOpts {
  selected?: boolean;
  king?: boolean;
  dim?: boolean;
  /** Draw concentric checker/carrom rings (default true). */
  rings?: boolean;
}

/** Draw a flat board disc (checkers, carrom men/striker, reversi stone) centred at `(cx, cy)`. */
export function drawDisc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  fill: string,
  rim = 'rgba(0, 0, 0, 0.35)',
  o: DiscOpts = {},
): void {
  ctx.save();

  // Offset shadow
  ctx.beginPath();
  ctx.arc(cx + r * 0.06, cy + r * 0.13, r * 1.01, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.fill();

  if (o.selected) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.24, 0, Math.PI * 2);
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = Math.max(2, r * 0.2);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(1.2, r * 0.12);
  ctx.strokeStyle = rim;
  ctx.stroke();

  if (o.rings !== false) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1, r * 0.08);
    ctx.strokeStyle = rim;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.42, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (o.king) {
    // Simple inner star/crown ring for kinged checkers.
    ctx.beginPath();
    const kr = r * 0.36;
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? kr : kr * 0.46;
      const px = cx + Math.cos(a) * rad;
      const py = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
  }

  if (o.dim) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.fill();
  }

  ctx.restore();
}

export type HighlightKind = 'target' | 'last' | 'select';

/** Highlight a board cell `(x, y, w, h)` for selection, legal targets, or the last move. */
export function drawHighlight(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  kind: HighlightKind,
): void {
  ctx.save();
  const pad = Math.max(1, Math.min(w, h) * 0.04);
  const rx = Math.min(w, h) * 0.14;
  if (kind === 'last') {
    ctx.fillStyle = 'rgba(250, 204, 21, 0.28)';
    ctx.fillRect(x, y, w, h);
  } else if (kind === 'select') {
    ctx.fillStyle = 'rgba(245, 158, 11, 0.26)';
    ctx.fillRect(x, y, w, h);
    roundRect(ctx, x + pad, y + pad, w - pad * 2, h - pad * 2, rx);
    ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.07);
    ctx.strokeStyle = '#f59e0b';
    ctx.stroke();
  } else {
    // 'target': crisp centred dot + soft ring
    const cx = x + w / 2;
    const cy = y + h / 2;
    const rad = Math.min(w, h) * 0.18;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(22, 163, 74, 0.55)';
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, rad * 0.25);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.stroke();
  }
  ctx.restore();
}
