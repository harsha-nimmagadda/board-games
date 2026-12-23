import '@fontsource/bodoni-moda/latin-700.css';
import '@fontsource/bodoni-moda/latin-800.css';
import '@fontsource/libre-franklin/latin-500.css';
import '@fontsource/libre-franklin/latin-600.css';
import '@fontsource/libre-franklin/latin-700.css';
import '@fontsource/kalam/latin-400.css';
import '@fontsource/kalam/latin-700.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type ChessAction,
  type ChessSettings,
  type ChessState,
  type ChessView,
} from './engine';
import type { BotColorSetting, ClockSetting } from './types';
import { renderHero } from './hero';
import { renderResults } from './results';
import { createUI } from './ui';

/** Home-card icon: bottle-green and cream board with ivory knight & ebony crown. viewBox 0 0 100 100. */
const icon = `
  <rect x="10" y="10" width="80" height="80" rx="6" fill="#14201c" stroke="#c9a24b" stroke-width="2.5"/>
  <rect x="16" y="16" width="34" height="34" fill="#f3ead6"/>
  <rect x="50" y="16" width="34" height="34" fill="#2a5f4e"/>
  <rect x="16" y="50" width="34" height="34" fill="#2a5f4e"/>
  <rect x="50" y="50" width="34" height="34" fill="#f3ead6"/>
  <!-- Ivory Knight -->
  <path d="M27 72 Q29 58 37 51 Q31 52 25 51 Q21 49 23 43 Q27 35 34 31 L36 22 L43 27 L49 23 L50 29 Q62 34 62 54 Q61 65 57 72 Z" fill="#fbf5e6" stroke="#2b1d14" stroke-width="2.6"/>
  <rect x="24" y="72" width="36" height="7" rx="3" fill="#efe2c4" stroke="#2b1d14" stroke-width="2.4"/>
  <circle cx="33" cy="37" r="2" fill="#2b1d14"/>
  <!-- Ebony King crown accent -->
  <path d="M68 25 V33 M64 29 H72" stroke="#e6d8be" stroke-width="2.6"/>
  <path d="M58 53 C54 41 61 34 68 38 C75 34 82 41 78 53 L75 68 H61 Z" fill="#221c18" stroke="#e6d8be" stroke-width="2.2"/>
  <rect x="57" y="68" width="22" height="6" rx="2.5" fill="#221c18" stroke="#e6d8be" stroke-width="2"/>`;

const game: GameDef<ChessState, ChessAction, ChessView, ChessSettings> = {
  id: 'chess',
  name: 'Chess',
  blurb: 'Classic strategy on 64 squares with optional clocks and a built-in engine.',
  rules: [
    'White moves first. Checkmate the opponent’s king to win.',
    'Tap a piece (or drag and drop) to move. Castling, en passant, and pawn promotion follow FIDE rules.',
    'Draws occur automatically on stalemate, threefold repetition, the 50-move rule, or insufficient material.',
    'You can resign, offer a draw, or flip the board anytime. Against bots, you may undo your last turn.',
  ],
  minPlayers: 2,
  maxPlayers: 2,
  hiddenInfo: false,
  order: 30,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const parts = [s.clock === 'none' ? 'No clock' : `${s.clock} clock`];
      if (s.botColor !== 'random') parts.push(`Play ${s.botColor} vs bot`);
      if (!s.showHints) parts.push('Hints off');
      if (!s.flip) parts.push('No auto-flip');
      return parts.join(' · ');
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<ClockSetting>(
          'Time control',
          [
            { value: 'none', text: 'None', sub: 'Untimed' },
            { value: '5+0', text: '5+0', sub: 'Blitz' },
            { value: '10+5', text: '10+5', sub: 'Rapid' },
            { value: '15+10', text: '15+10', sub: 'Classical' },
          ],
          () => get().clock,
          (clock) => set({ ...get(), clock }),
          { disabled },
        ),
        segmented<BotColorSetting>(
          'Your colour against a bot',
          [
            { value: 'random', text: 'Random', sub: 'Fair coin' },
            { value: 'white', text: 'White', sub: 'First move' },
            { value: 'black', text: 'Black', sub: 'Second' },
          ],
          () => get().botColor,
          (botColor) => set({ ...get(), botColor }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle(
            'Show legal move hints',
            () => get().showHints,
            (showHints) => set({ ...get(), showHints }),
            { disabled, hint: 'Highlight legal destination squares when a piece is selected' },
          ),
          toggle(
            'Flip board for Black',
            () => get().flip,
            (flip) => set({ ...get(), flip }),
            { disabled, hint: 'Orient the board from the active player’s / viewer’s side' },
          ),
        ),
      );
    },
  },
  tips: [
    'Tap a piece, then tap where it should go. You can also drag it.',
    'Dots are free squares. Rings are pieces you can take.',
    'Your moves are written on the score sheet. Playing a bot? Undo takes back your last move.',
  ],
  engine,
  createUI,
  renderHero,
  renderResults,
  botWorker: () => new Worker(new URL('./bot.worker.ts', import.meta.url), { type: 'module' }),
};

export default game;
