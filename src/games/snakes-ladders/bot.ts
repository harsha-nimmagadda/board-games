/** Snakes & Ladders bots: all levels simply roll when it is their turn. */
import type { BotLevel, Rng, Seat } from '../types';
import type { SLAction, SLState } from './engine';

export function botMove(s: SLState, seat: Seat, _level: BotLevel, _rng: Rng): SLAction | null {
  if (s.over || s.turn !== seat) return null;
  return { t: 'roll' };
}
