import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type CheckersAction,
  type CheckersSettings,
  type CheckersState,
  type CheckersView,
} from './engine';
import type { CheckersVariant } from './types';
import { BLACK_SEAT_COLOR, createUI, RED_SEAT_COLOR } from './ui';

/** Home-card icon: diner-style red & black checkerboard with two checker discs and a gold king crown. viewBox 0 0 100 100. */
const icon = `
  <rect x="10" y="10" width="80" height="80" rx="10" fill="#181414" stroke="#b91c1c" stroke-width="3.2"/>
  <rect x="16" y="16" width="34" height="34" fill="#f3e6cb"/>
  <rect x="50" y="16" width="34" height="34" fill="#2e2322"/>
  <rect x="16" y="50" width="34" height="34" fill="#2e2322"/>
  <rect x="50" y="50" width="34" height="34" fill="#f3e6cb"/>
  <!-- Red King Disc -->
  <circle cx="33" cy="67" r="13" fill="#d62828" stroke="#7f1d1d" stroke-width="2"/>
  <circle cx="33" cy="67" r="9.2" fill="none" stroke="#7f1d1d" stroke-width="1.3"/>
  <polygon points="33,60 35,64.8 40,65 36.2,68.2 37.5,73 33,70.2 28.5,73 29.8,68.2 26,65 31,64.8" fill="#fbbf24"/>
  <!-- Black Man Disc -->
  <circle cx="67" cy="33" r="13" fill="#222227" stroke="#8b8b96" stroke-width="2"/>
  <circle cx="67" cy="33" r="9.2" fill="none" stroke="#8b8b96" stroke-width="1.2"/>
  <circle cx="67" cy="33" r="5" fill="none" stroke="#8b8b96" stroke-width="1.1"/>`;

const game: GameDef<CheckersState, CheckersAction, CheckersView, CheckersSettings> = {
  id: 'checkers',
  name: 'Checkers',
  blurb: 'Classic 8×8 English checkers and 10×10 International draughts with flying kings.',
  rules: [
    'Red moves first. Men step diagonally forward onto dark squares and capture by jumping over opponent pieces.',
    'Forced capture is on by default: when a jump is available, you must take it (multi-jumps continue in the same turn).',
    'In English (8×8), men move/capture forward only, kings move one square, and reaching the far row ends the move as a king.',
    'In International (10×10), men capture backwards too, kings fly along diagonals, and you must take the capture path with the most pieces.',
    'Win by capturing all opponent pieces or leaving them with no legal moves. Draws occur on threefold repetition or N moves without capture/promotion.',
  ],
  minPlayers: 2,
  maxPlayers: 2,
  hiddenInfo: false,
  order: 40,
  seatColor: (seat) => (seat === 0 ? RED_SEAT_COLOR : BLACK_SEAT_COLOR),
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const parts = [s.variant === 'international' ? 'International 10×10' : 'English 8×8'];
      if (s.variant === 'english' && !s.forcedCapture) parts.push('Optional capture');
      parts.push(`Draw ${s.drawAfter}`);
      return parts.join(' · ');
    },
    form(get, set, disabled) {
      const s = get();
      return h(
        'div',
        { class: 'settings-form' },
        segmented<CheckersVariant>(
          'Variant',
          [
            { value: 'english', text: 'English', sub: '8×8 · standard' },
            { value: 'international', text: 'International', sub: '10×10 · flying' },
          ],
          () => get().variant,
          (variant) => set({ ...get(), variant }),
          { disabled },
        ),
        segmented<number>(
          'Draw without capture/crown',
          [
            { value: 25, text: '25', sub: 'Fast' },
            { value: 40, text: '40', sub: 'Standard' },
            { value: 60, text: '60', sub: 'Long' },
            { value: 80, text: '80', sub: 'Extended' },
          ],
          () => get().drawAfter,
          (drawAfter) => set({ ...get(), drawAfter }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle(
            'Forced capture',
            () => (get().variant === 'international' ? true : get().forcedCapture),
            (forcedCapture) => set({ ...get(), forcedCapture }),
            {
              disabled: disabled || s.variant === 'international',
              hint:
                s.variant === 'international'
                  ? 'International rules always enforce majority capture'
                  : 'Must take a jump when one is available (off = captures optional)',
            },
          ),
        ),
      );
    },
  },
  engine,
  createUI,
};

export default game;
