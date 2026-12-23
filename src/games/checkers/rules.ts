/**
 * Checkers / Draughts board geometry, move generation, and move application
 * for English (8x8) and International (10x10) variants.
 */
import {
  KING_0,
  KING_1,
  MAN_0,
  MAN_1,
  type CheckersMove,
  type CheckersSettings,
  type CheckersVariant,
} from './types';

const CAPTURED_MARKER = 99;
const ALL_DIRS: readonly [number, number][] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

export function boardSize(variant: CheckersVariant): 8 | 10 {
  return variant === 'international' ? 10 : 8;
}

export function initialPieceCount(size: 8 | 10): number {
  return size === 10 ? 20 : 12;
}

export function isDarkSquare(sq: number, size: 8 | 10): boolean {
  const r = Math.floor(sq / size);
  const c = sq % size;
  return ((r + c) & 1) === 1;
}

export function createInitialBoard(size: 8 | 10): number[] {
  const board = new Array<number>(size * size).fill(0);
  const rowsPerSide = size === 10 ? 4 : 3;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (((r + c) & 1) === 0) continue;
      if (r < rowsPerSide) {
        board[r * size + c] = MAN_1;
      } else if (r >= size - rowsPerSide) {
        board[r * size + c] = MAN_0;
      }
    }
  }
  return board;
}

export function pieceOwner(p: number): 0 | 1 | null {
  if (p > 0 && p < CAPTURED_MARKER) return 0;
  if (p < 0) return 1;
  return null;
}

export function isKing(p: number): boolean {
  return p === KING_0 || p === KING_1;
}

export function countPieces(board: readonly number[]): { s0: number; s1: number; s0Kings: number; s1Kings: number } {
  let s0 = 0;
  let s1 = 0;
  let s0Kings = 0;
  let s1Kings = 0;
  for (let i = 0; i < board.length; i++) {
    const p = board[i]!;
    if (p === MAN_0) s0++;
    else if (p === KING_0) {
      s0++;
      s0Kings++;
    } else if (p === MAN_1) s1++;
    else if (p === KING_1) {
      s1++;
      s1Kings++;
    }
  }
  return { s0, s1, s0Kings, s1Kings };
}

/** Compact canonical key over dark squares + turn for threefold repetition tracking. */
export function positionKey(board: readonly number[], turn: 0 | 1, size: 8 | 10): string {
  let out = turn === 0 ? '0:' : '1:';
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (((r + c) & 1) === 0) continue;
      const p = board[r * size + c]!;
      out += p === 0 ? '.' : p === MAN_0 ? 'r' : p === KING_0 ? 'R' : p === MAN_1 ? 'b' : 'B';
    }
  }
  return out;
}

function forwardDr(turn: 0 | 1): -1 | 1 {
  return turn === 0 ? -1 : 1;
}

function promoRow(turn: 0 | 1, size: 8 | 10): number {
  return turn === 0 ? 0 : size - 1;
}

function isOpponentPiece(p: number, turn: 0 | 1): boolean {
  return turn === 0 ? p < 0 : p > 0 && p < CAPTURED_MARKER;
}

function exploreCaptures(
  b: number[],
  startSq: number,
  curSq: number,
  piece: number,
  turn: 0 | 1,
  size: 8 | 10,
  variant: CheckersVariant,
  path: number[],
  captured: number[],
  out: CheckersMove[],
): void {
  const r = Math.floor(curSq / size);
  const c = curSq % size;
  const king = isKing(piece);
  const pRow = promoRow(turn, size);
  const fwd = forwardDr(turn);

  let foundExtension = false;

  if (variant === 'international' && king) {
    // Flying king capture: scan each of the 4 diagonal rays for the first non-empty square.
    for (const [dr, dc] of ALL_DIRS) {
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < size && nc >= 0 && nc < size && b[nr * size + nc] === 0) {
        nr += dr;
        nc += dc;
      }
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
      const midSq = nr * size + nc;
      const midPiece = b[midSq]!;
      if (!isOpponentPiece(midPiece, turn)) continue;

      // Any empty squares behind the captured piece along the same ray are legal landing squares.
      let lr = nr + dr;
      let lc = nc + dc;
      while (lr >= 0 && lr < size && lc >= 0 && lc < size && b[lr * size + lc] === 0) {
        foundExtension = true;
        const landSq = lr * size + lc;
        b[midSq] = CAPTURED_MARKER;
        path.push(landSq);
        captured.push(midSq);
        exploreCaptures(b, startSq, landSq, piece, turn, size, variant, path, captured, out);
        captured.pop();
        path.pop();
        b[midSq] = midPiece;
        lr += dr;
        lc += dc;
      }
    }
  } else {
    // 1-square jump over adjacent enemy piece:
    // - English man: forward diagonals only
    // - International man: all 4 diagonals
    // - English king: all 4 diagonals
    for (const [dr, dc] of ALL_DIRS) {
      if (!king && variant === 'english' && dr !== fwd) continue;
      const mr = r + dr;
      const mc = c + dc;
      const lr = r + dr * 2;
      const lc = c + dc * 2;
      if (lr < 0 || lr >= size || lc < 0 || lc >= size) continue;
      const midSq = mr * size + mc;
      const landSq = lr * size + lc;
      const midPiece = b[midSq]!;
      if (!isOpponentPiece(midPiece, turn) || b[landSq] !== 0) continue;

      foundExtension = true;
      b[midSq] = CAPTURED_MARKER;
      path.push(landSq);
      captured.push(midSq);

      // English: reaching the promotion row ends the move immediately and crowns the man.
      if (!king && variant === 'english' && lr === pRow) {
        out.push({ path: path.slice(), captured: captured.slice(), promoted: true });
      } else {
        exploreCaptures(b, startSq, landSq, piece, turn, size, variant, path, captured, out);
      }

      captured.pop();
      path.pop();
      b[midSq] = midPiece;
    }
  }

  if (!foundExtension && captured.length > 0) {
    // International: a man is crowned only if it ends its move on the promotion row.
    const endRow = Math.floor(curSq / size);
    const promoted = !king && endRow === pRow;
    out.push({ path: path.slice(), captured: captured.slice(), promoted });
  }
}

export function generateCaptureMoves(
  board: readonly number[],
  turn: 0 | 1,
  size: 8 | 10,
  variant: CheckersVariant,
): CheckersMove[] {
  const b = board.slice();
  const raw: CheckersMove[] = [];

  for (let sq = 0; sq < b.length; sq++) {
    const piece = b[sq]!;
    if (pieceOwner(piece) !== turn) continue;
    b[sq] = 0;
    exploreCaptures(b, sq, sq, piece, turn, size, variant, [sq], [], raw);
    b[sq] = piece;
  }

  if (variant === 'international' && raw.length > 1) {
    let maxCap = 0;
    for (let i = 0; i < raw.length; i++) {
      if (raw[i]!.captured.length > maxCap) maxCap = raw[i]!.captured.length;
    }
    return raw.filter((m) => m.captured.length === maxCap);
  }

  return raw;
}

export function generateQuietMoves(
  board: readonly number[],
  turn: 0 | 1,
  size: 8 | 10,
  variant: CheckersVariant,
): CheckersMove[] {
  const out: CheckersMove[] = [];
  const fwd = forwardDr(turn);
  const pRow = promoRow(turn, size);

  for (let sq = 0; sq < board.length; sq++) {
    const piece = board[sq]!;
    if (pieceOwner(piece) !== turn) continue;
    const king = isKing(piece);
    const r = Math.floor(sq / size);
    const c = sq % size;

    if (variant === 'international' && king) {
      for (const [dr, dc] of ALL_DIRS) {
        let nr = r + dr;
        let nc = c + dc;
        while (nr >= 0 && nr < size && nc >= 0 && nc < size && board[nr * size + nc] === 0) {
          out.push({ path: [sq, nr * size + nc], captured: [], promoted: false });
          nr += dr;
          nc += dc;
        }
      }
    } else {
      for (const [dr, dc] of ALL_DIRS) {
        if (!king && dr !== fwd) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
        const toSq = nr * size + nc;
        if (board[toSq] !== 0) continue;
        const promoted = !king && nr === pRow;
        out.push({ path: [sq, toSq], captured: [], promoted });
      }
    }
  }
  return out;
}

export function generateLegalMoves(
  board: readonly number[],
  turn: 0 | 1,
  size: 8 | 10,
  settings: CheckersSettings,
): CheckersMove[] {
  const captures = generateCaptureMoves(board, turn, size, settings.variant);
  const forced = settings.variant === 'international' || settings.forcedCapture;
  if (captures.length > 0 && forced) {
    return captures;
  }
  const quiet = generateQuietMoves(board, turn, size, settings.variant);
  if (captures.length === 0) return quiet;
  return [...captures, ...quiet];
}

export function applyMoveToBoard(
  board: readonly number[],
  move: CheckersMove,
  turn: 0 | 1,
): number[] {
  const next = board.slice();
  const fromSq = move.path[0]!;
  const toSq = move.path[move.path.length - 1]!;
  const piece = next[fromSq]!;
  next[fromSq] = 0;
  for (let i = 0; i < move.captured.length; i++) {
    next[move.captured[i]!] = 0;
  }
  const kingVal = turn === 0 ? KING_0 : KING_1;
  next[toSq] = move.promoted ? kingVal : piece;
  return next;
}

/** Standard draughts number (1-32 or 1-50) of a dark square, counted from the top left. */
export function squareNumber(sq: number, size: 8 | 10): number {
  return Math.floor(sq / size) * (size / 2) + ((sq % size) >> 1) + 1;
}

/** A jump or a move by a man. Neither can be undone, so both restart the draw count. */
export function isProgress(board: readonly number[], m: CheckersMove): boolean {
  return m.captured.length > 0 || !isKing(board[m.path[0]!]!);
}

export function moveText(m: CheckersMove, size: 8 | 10): string {
  return m.path.map((sq) => squareNumber(sq, size)).join(m.captured.length ? 'x' : '-') + (m.promoted ? 'K' : '');
}

export function matchLegalMove(legal: readonly CheckersMove[], path: readonly number[]): CheckersMove | null {
  for (let i = 0; i < legal.length; i++) {
    const m = legal[i]!;
    if (m.path.length !== path.length) continue;
    let same = true;
    for (let j = 0; j < path.length; j++) {
      if (m.path[j] !== path[j]) {
        same = false;
        break;
      }
    }
    if (same) return m;
  }
  return null;
}
