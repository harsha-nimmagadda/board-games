/**
 * Chess bot AI:
 * - Easy: depth 1–2 with ~30% random blunders among top 5 moves
 * - Normal: opening book + ~300 ms / depth 4 alpha-beta
 * - Hard: opening book + ~1200 ms iterative deepening alpha-beta
 * - Draw offers: bots accept a draw only when their evaluation is below -2 pawns (-200 cp)
 */
import type { BotLevel, Rng, Seat } from '../types';
import { pickBookMove } from './book';
import { generateLegalMoves, moveToUci, positionFromArrays } from './chess';
import type { ChessAction, ChessState } from './engine';
import { chooseEasyMove, evaluateBoard, searchBestMove } from './search';
import { moveFrom, movePromo, moveTo, promoTypeToChar, sqToName } from './types';

export interface BotSearchConfig {
  maxDepth?: number;
  maxTimeMs?: number;
}

function packedMoveToAction(m: number): ChessAction {
  const promo = promoTypeToChar(movePromo(m));
  return promo
    ? { t: 'move', from: sqToName(moveFrom(m)), to: sqToName(moveTo(m)), promo }
    : { t: 'move', from: sqToName(moveFrom(m)), to: sqToName(moveTo(m)) };
}

export function botMove(
  s: ChessState,
  seat: Seat,
  level: BotLevel,
  rng: Rng,
  _now: number,
  override?: BotSearchConfig,
): ChessAction | null {
  if (s.over) return null;

  // Respond to pending draw offer
  if (s.drawOffer !== null) {
    if (seat !== 1 - s.drawOffer) return null;
    // Evaluate from the bot's own perspective
    const botColor = seat === s.whiteSeat ? 'w' : 'b';
    const evalCp = evaluateBoard(s.board, botColor, s.castling, s.epSquare, 2);
    return evalCp < -200 ? { t: 'acceptDraw' } : { t: 'declineDraw' };
  }

  const turnSeat = s.turn === 'w' ? s.whiteSeat : 1 - s.whiteSeat;
  if (seat !== turnSeat) return null;

  const pos = positionFromArrays(s.board, s.turn, s.castling, s.epSquare, s.halfmoveClock, s.fullmoveNumber);

  // Use opening book for normal and hard bots
  if (level !== 'easy') {
    const bookMove = pickBookMove(pos, rng);
    if (bookMove !== null) {
      const legal = generateLegalMoves(pos);
      const uci = moveToUci(bookMove);
      const matched = legal.find((m) => moveToUci(m) === uci);
      if (matched) return packedMoveToAction(matched);
    }
  }

  const maxDepth =
    override?.maxDepth ?? (level === 'easy' ? 2 : level === 'normal' ? 4 : 10);
  const maxTimeMs =
    override?.maxTimeMs ?? (level === 'easy' ? 80 : level === 'normal' ? 300 : 1200);

  const res = searchBestMove(pos, {
    maxDepth,
    maxTimeMs,
    historyHashes: s.hashHistory,
    collectTopMoves: level === 'easy',
  });

  if (res.move === 0) return null;
  const chosen = level === 'easy' ? chooseEasyMove(res, rng) : res.move;
  return packedMoveToAction(chosen);
}
