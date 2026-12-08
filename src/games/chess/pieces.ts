/**
 * Original Staunton-style chess piece silhouettes (K, Q, R, B, N, P) drawn with Canvas 2D paths
 * and cached to offscreen canvases per quantized device-pixel size for 60 fps mobile performance.
 */
import {
  PT_BISHOP,
  PT_KING,
  PT_KNIGHT,
  PT_PAWN,
  PT_QUEEN,
  PT_ROOK,
  pieceColorIdx,
  pieceType,
} from './types';

const spriteCache = new Map<string, HTMLCanvasElement>();
const MAX_CACHE_ENTRIES = 128;

function drawBase(g: CanvasRenderingContext2D, topW = 22, botW = 28, topY = 74, botY = 88): void {
  const cx = 50;
  g.moveTo(cx - topW, topY);
  g.lineTo(cx + topW, topY);
  g.quadraticCurveTo(cx + botW + 2, topY + 5, cx + botW, botY - 3);
  g.quadraticCurveTo(cx + botW, botY, cx + botW - 3, botY);
  g.lineTo(cx - botW + 3, botY);
  g.quadraticCurveTo(cx - botW, botY, cx - botW, botY - 3);
  g.quadraticCurveTo(cx - botW - 2, topY + 5, cx - topW, topY);
  g.closePath();
}

function tracePieceBody(g: CanvasRenderingContext2D, pt: number): void {
  g.beginPath();
  if (pt === PT_PAWN) {
    // Head + collar + concave stem + base
    g.arc(50, 31, 12.5, 0, Math.PI * 2);
    g.moveTo(35, 45);
    g.quadraticCurveTo(50, 42, 65, 45);
    g.quadraticCurveTo(66, 49, 62, 50);
    g.quadraticCurveTo(60, 63, 70, 75);
    g.lineTo(30, 75);
    g.quadraticCurveTo(40, 63, 38, 50);
    g.quadraticCurveTo(34, 49, 35, 45);
    g.closePath();
    drawBase(g, 20, 26, 75, 88);
  } else if (pt === PT_ROOK) {
    // Battlements -> tower -> base
    g.moveTo(29, 20);
    g.lineTo(37, 20);
    g.lineTo(37, 27);
    g.lineTo(45, 27);
    g.lineTo(45, 20);
    g.lineTo(55, 20);
    g.lineTo(55, 27);
    g.lineTo(63, 27);
    g.lineTo(63, 20);
    g.lineTo(71, 20);
    g.lineTo(71, 34);
    g.lineTo(65, 39);
    g.lineTo(67, 74);
    g.lineTo(33, 74);
    g.lineTo(35, 39);
    g.lineTo(29, 34);
    g.closePath();
    drawBase(g, 21, 28, 74, 88);
  } else if (pt === PT_KNIGHT) {
    // Classic Staunton horse head profile facing left
    g.moveTo(32, 74);
    g.quadraticCurveTo(33, 58, 43, 47);
    g.quadraticCurveTo(35, 49, 27, 48);
    g.quadraticCurveTo(22, 46, 23, 40);
    g.quadraticCurveTo(27, 31, 38, 24);
    g.lineTo(39, 14);
    g.lineTo(47, 20);
    g.lineTo(54, 15);
    g.lineTo(56, 22);
    g.quadraticCurveTo(72, 27, 74, 49);
    g.quadraticCurveTo(74, 63, 69, 74);
    g.closePath();
    drawBase(g, 22, 29, 74, 88);
  } else if (pt === PT_BISHOP) {
    // Finial ball
    g.arc(50, 17, 4.5, 0, Math.PI * 2);
    // Mitre + collar + stem
    g.moveTo(50, 21);
    g.quadraticCurveTo(66, 32, 62, 50);
    g.quadraticCurveTo(65, 53, 61, 56);
    g.quadraticCurveTo(60, 66, 71, 74);
    g.lineTo(29, 74);
    g.quadraticCurveTo(40, 66, 39, 56);
    g.quadraticCurveTo(35, 53, 38, 50);
    g.quadraticCurveTo(34, 32, 50, 21);
    g.closePath();
    drawBase(g, 21, 28, 74, 88);
  } else if (pt === PT_QUEEN) {
    // 5-pointed coronet + orb tips + waist
    const tips: [number, number][] = [
      [23, 27],
      [35, 20],
      [50, 17],
      [65, 20],
      [77, 27],
    ];
    for (const [ox, oy] of tips) {
      g.moveTo(ox + 3.5, oy);
      g.arc(ox, oy, 3.5, 0, Math.PI * 2);
    }
    g.moveTo(24, 31);
    g.lineTo(34, 44);
    g.lineTo(36, 24);
    g.lineTo(44, 42);
    g.lineTo(50, 21);
    g.lineTo(56, 42);
    g.lineTo(64, 24);
    g.lineTo(66, 44);
    g.lineTo(76, 31);
    g.lineTo(68, 52);
    g.quadraticCurveTo(64, 63, 71, 74);
    g.lineTo(29, 74);
    g.quadraticCurveTo(36, 63, 32, 52);
    g.closePath();
    drawBase(g, 22, 29, 74, 88);
  } else if (pt === PT_KING) {
    // Cross finial
    g.moveTo(47, 10);
    g.lineTo(53, 10);
    g.lineTo(53, 15);
    g.lineTo(59, 15);
    g.lineTo(59, 20);
    g.lineTo(53, 20);
    g.lineTo(53, 27);
    g.lineTo(47, 27);
    g.lineTo(47, 20);
    g.lineTo(41, 20);
    g.lineTo(41, 15);
    g.lineTo(47, 15);
    g.closePath();
    // Crown arches + stem
    g.moveTo(50, 29);
    g.bezierCurveTo(62, 21, 78, 28, 72, 47);
    g.lineTo(66, 52);
    g.quadraticCurveTo(64, 64, 71, 74);
    g.lineTo(29, 74);
    g.quadraticCurveTo(36, 64, 34, 52);
    g.lineTo(28, 47);
    g.bezierCurveTo(22, 28, 38, 21, 50, 29);
    g.closePath();
    drawBase(g, 22, 29, 74, 88);
  }
}

function drawPieceDetails(g: CanvasRenderingContext2D, pt: number, detailColor: string): void {
  g.save();
  g.strokeStyle = detailColor;
  g.fillStyle = detailColor;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = 2.4;

  // Base molding line
  g.beginPath();
  g.moveTo(25, 81);
  g.lineTo(75, 81);
  g.stroke();

  if (pt === PT_PAWN) {
    g.beginPath();
    g.moveTo(38, 48);
    g.lineTo(62, 48);
    g.stroke();
  } else if (pt === PT_ROOK) {
    g.beginPath();
    g.moveTo(35, 38);
    g.lineTo(65, 38);
    g.moveTo(33, 71);
    g.lineTo(67, 71);
    g.stroke();
  } else if (pt === PT_KNIGHT) {
    // Eye
    g.beginPath();
    g.arc(36, 32, 2.2, 0, Math.PI * 2);
    g.fill();
    // Nostril
    g.beginPath();
    g.arc(28, 42, 1.5, 0, Math.PI * 2);
    g.fill();
    // Mane curve
    g.beginPath();
    g.moveTo(55, 25);
    g.quadraticCurveTo(68, 36, 66, 66);
    g.stroke();
  } else if (pt === PT_BISHOP) {
    // Mitre cleft slash + collar
    g.beginPath();
    g.moveTo(43, 31);
    g.lineTo(57, 42);
    g.moveTo(39, 53);
    g.lineTo(61, 53);
    g.stroke();
  } else if (pt === PT_QUEEN) {
    g.beginPath();
    g.moveTo(33, 52);
    g.quadraticCurveTo(50, 48, 67, 52);
    g.moveTo(34, 57);
    g.quadraticCurveTo(50, 53, 66, 57);
    g.stroke();
  } else if (pt === PT_KING) {
    g.beginPath();
    g.moveTo(34, 51);
    g.quadraticCurveTo(50, 47, 66, 51);
    g.moveTo(50, 29);
    g.lineTo(50, 48);
    g.stroke();
  }

  g.restore();
}

function renderSprite(piece: number, pxSize: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = pxSize;
  c.height = pxSize;
  const g = c.getContext('2d')!;
  const scale = pxSize / 100;
  g.scale(scale, scale);

  const isWhite = pieceColorIdx(piece) === 0;
  const pt = pieceType(piece);

  // Subtle baked drop shadow
  g.save();
  g.translate(1.2, 2.4);
  tracePieceBody(g, pt);
  g.fillStyle = 'rgba(0, 0, 0, 0.28)';
  g.fill();
  g.restore();

  // Main fill gradient
  const grad = g.createLinearGradient(25, 16, 75, 88);
  if (isWhite) {
    grad.addColorStop(0, '#fffcf2');
    grad.addColorStop(0.55, '#f4e8cd');
    grad.addColorStop(1, '#dac69e');
  } else {
    grad.addColorStop(0, '#463c35');
    grad.addColorStop(0.5, '#251f1b');
    grad.addColorStop(1, '#120e0c');
  }

  tracePieceBody(g, pt);
  g.fillStyle = grad;
  g.fill();

  g.lineWidth = 3.2;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = isWhite ? '#2b1d14' : '#e6d8be';
  g.stroke();

  drawPieceDetails(g, pt, isWhite ? '#3a271b' : '#d5c5a8');

  return c;
}

/**
 * Draw a Staunton chess piece centred at `(cx, cy)` with box side `size` (CSS pixels).
 * Uses an offscreen canvas cache quantized by device-pixel size.
 */
export function drawChessPiece(
  ctx: CanvasRenderingContext2D,
  piece: number,
  cx: number,
  cy: number,
  size: number,
  dpr = 1,
): void {
  if (piece < 1 || piece > 12 || size <= 2) return;
  const pxSize = Math.max(16, Math.round(size * Math.min(2, dpr)));
  const key = `${piece}_${pxSize}`;
  let sprite = spriteCache.get(key);
  if (!sprite) {
    if (spriteCache.size >= MAX_CACHE_ENTRIES) spriteCache.clear();
    sprite = renderSprite(piece, pxSize);
    spriteCache.set(key, sprite);
  }
  ctx.drawImage(sprite, cx - size / 2, cy - size / 2, size, size);
}
