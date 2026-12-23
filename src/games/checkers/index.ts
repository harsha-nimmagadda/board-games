import '@fontsource/shrikhand/latin-400.css';
import '@fontsource/nunito-sans/latin-600.css';
import '@fontsource/nunito-sans/latin-700.css';
import '@fontsource/nunito-sans/latin-800.css';
import './theme.css';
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
import { renderHero } from './hero';
import { renderResults } from './results';
import { createUI, SEAT_COLORS } from './ui';

/** Home-card icon: bottle caps on a checked cloth. viewBox 0 0 100 100. */
const icon = `
  <rect x="10" y="10" width="80" height="80" rx="12" fill="#fff6e6" stroke="#17375e" stroke-width="3"/>
  <rect x="50" y="16" width="34" height="34" fill="#e06a5f"/>
  <rect x="16" y="50" width="34" height="34" fill="#e06a5f"/>
  <circle cx="67" cy="33" r="14" fill="#17375e" stroke="#fff6e6" stroke-width="3" stroke-dasharray="3.2 1.2"/><circle cx="67" cy="33" r="9" fill="none" stroke="#fff6e6" stroke-width="1.6"/>
  <circle cx="67" cy="33" r="4" fill="#fff6e6"/>
  <circle cx="33" cy="67" r="14" fill="#9c1914" stroke="#fff6e6" stroke-width="3" stroke-dasharray="3.2 1.2"/><circle cx="33" cy="67" r="9" fill="none" stroke="#fff6e6" stroke-width="1.6"/>
  <polygon points="33,59 35.4,64.2 41,64.8 36.8,68.6 38,74 33,71.2 28,74 29.2,68.6 25,64.8 30.6,64.2" fill="#f2b33d"/>`;

const game: GameDef<CheckersState, CheckersAction, CheckersView, CheckersSettings> = {
  id: 'checkers',
  name: 'Checkers',
  blurb: 'Classic 8×8 English checkers and 10×10 International draughts with flying kings.',
  rules: [
    'Red moves first. Caps step diagonally forward on the red squares, and jump over the other side’s caps to win them.',
    'If you can jump, you must (you can switch this off in English rules). A jump goes on in the same turn while there is more to take.',
    'Reach the far row and your cap is turned over: it is a king and may go backwards. In English rules (8×8) kings go one square at a time.',
    'In International rules (10×10) every cap may jump backwards, kings go any distance, and you must take the jump that wins the most.',
    'You win when the other side has no caps or no move left. It is a draw if a position comes up three times, or after 40 moves each (you can change this) without a jump or a move by a man.',
  ],
  minPlayers: 2,
  maxPlayers: 2,
  hiddenInfo: false,
  order: 40,
  seatColor: (seat) => SEAT_COLORS[seat === 0 ? 0 : 1],
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const parts = [s.variant === 'international' ? 'International 10×10' : 'English 8×8'];
      if (s.variant === 'english' && !s.forcedCapture) parts.push('Optional capture');
      parts.push(`Draw after ${s.drawAfter} quiet moves each`);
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
          'Draw after quiet king moves, each side',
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
  tips: [
    'Tap a cap, then tap where it should go. You can also drag it.',
    'A dashed ring means that cap can jump, and you have to take one.',
    'For a long jump, tap the last square, or each landing on the way.',
  ],
  engine,
  createUI,
  renderHero,
  renderResults,
  botWorker: () => new Worker(new URL('./bot.worker.ts', import.meta.url), { type: 'module' }),
};

export default game;
