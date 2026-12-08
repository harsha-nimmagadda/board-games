import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type BoardSize,
  type ReversiAction,
  type ReversiSettings,
  type ReversiState,
  type ReversiView,
} from './engine';
import { createUI } from './ui';

/** Home-card icon: green baize grid with four black & white discs. viewBox 0 0 100 100. */
const icon = `
  <rect x="10" y="10" width="80" height="80" rx="10" fill="#15803d" stroke="#3b2110" stroke-width="4"/>
  <path d="M30 12 V88 M50 12 V88 M70 12 V88 M12 30 H88 M12 50 H88 M12 70 H88" stroke="#0a0f0c" stroke-width="1.8" opacity=".85"/>
  <circle cx="40" cy="40" r="7.5" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/>
  <circle cx="60" cy="40" r="7.5" fill="#18181b" stroke="#52525b" stroke-width="1.5"/>
  <circle cx="40" cy="60" r="7.5" fill="#18181b" stroke="#52525b" stroke-width="1.5"/>
  <circle cx="60" cy="60" r="7.5" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/>
  <circle cx="40" cy="20" r="2.8" fill="#0f172a" opacity=".5"/>
  <circle cx="20" cy="40" r="2.8" fill="#0f172a" opacity=".5"/>
  <circle cx="80" cy="60" r="2.8" fill="#0f172a" opacity=".5"/>
  <circle cx="60" cy="80" r="2.8" fill="#0f172a" opacity=".5"/>`;

const game: GameDef<ReversiState, ReversiAction, ReversiView, ReversiSettings> = {
  id: 'reversi',
  name: 'Reversi',
  blurb: 'Outflank your opponent and flip their discs to your colour.',
  rules: [
    'Black moves first. Place a disc so it brackets one or more lines of opponent discs (horizontally, vertically, or diagonally) with another of your discs.',
    'All bracketed opponent discs flip to your colour.',
    'If you have no legal move that flips at least one disc, your turn passes automatically.',
    'The match ends when the board is full or neither player can move. Most discs wins!',
  ],
  minPlayers: 2,
  maxPlayers: 2,
  hiddenInfo: false,
  order: 50,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      return `${s.size}×${s.size}${s.showHints ? ' · Move hints' : ''}`;
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<BoardSize>(
          'Board size',
          [
            { value: 6, text: '6×6', sub: 'Quick' },
            { value: 8, text: '8×8', sub: 'Standard' },
            { value: 10, text: '10×10', sub: 'Large' },
          ],
          () => get().size,
          (size) => set({ ...get(), size }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle(
            'Show legal move hints',
            () => get().showHints,
            (showHints) => set({ ...get(), showHints }),
            { disabled, hint: 'Display dots on squares where you can play' },
          ),
        ),
      );
    },
  },
  engine,
  createUI,
};

export default game;
