/**
 * Checkers / Draughts bot AI:
 * - Easy: random legal move (prefers captures 50% when both captures and quiet moves exist).
 * - Normal: fixed-depth 4 alpha-beta with material (king = 1.5 men) + advancement.
 * - Hard: iterative deepening (~800ms) with positional eval + transposition table.
 */
import type { BotLevel, Rng, Seat } from '../types';
import { generateLegalMoves } from './rules';
import { searchBestMove, type SearchConfig } from './search';
import type { CheckersAction, CheckersMove, CheckersState } from './types';

function toAction(m: CheckersMove): CheckersAction {
  return { t: 'move', path: m.path.slice() };
}

export function botMove(
  s: CheckersState,
  seat: Seat,
  level: BotLevel,
  rng: Rng,
  _now: number,
  override?: SearchConfig,
): CheckersAction | null {
  if (s.over || seat !== s.turn) return null;

  const legal = generateLegalMoves(s.board, s.turn, s.size, s.settings);
  if (legal.length === 0) return null;

  if (level === 'easy') {
    const captures = legal.filter((m) => m.captured.length > 0);
    if (captures.length > 0 && captures.length < legal.length && rng.next() < 0.5) {
      return toAction(captures[rng.int(captures.length)]!);
    }
    return toAction(legal[rng.int(legal.length)]!);
  }

  if (level === 'normal') {
    const res = searchBestMove(s.board, s.turn, s.size, s.settings, s.noProgress, s.positionCounts, {
      maxDepth: override?.maxDepth ?? 4,
      maxTimeMs: override?.maxTimeMs ?? 1200,
      useHardEval: false,
      useTT: false,
    });
    return res.move ? toAction(res.move) : toAction(legal[0]!);
  }

  // Hard: iterative deepening ~800ms with full positional eval + transposition table
  const res = searchBestMove(s.board, s.turn, s.size, s.settings, s.noProgress, s.positionCounts, {
    maxDepth: override?.maxDepth ?? 16,
    maxTimeMs: override?.maxTimeMs ?? 800,
    useHardEval: true,
    useTT: true,
  });
  return res.move ? toAction(res.move) : toAction(legal[0]!);
}
