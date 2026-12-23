import '@fontsource/archivo/latin-500.css';
import '@fontsource/archivo/latin-900.css';
import './theme.css';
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
import { renderHero } from './hero';
import { renderResults } from './results';
import { createUI } from './ui';

/** Home-card icon: a two-ink poster with a flipped line. viewBox 0 0 100 100. */
const icon = `
  <rect x="8" y="8" width="84" height="84" fill="#141414"/>
  <path d="M12 12h24v24h-24zM38 12h24v24h-24zM64 12h24v24h-24zM12 38h24v24h-24zM38 38h24v24h-24zM64 38h24v24h-24zM12 64h24v24h-24zM38 64h24v24h-24zM64 64h24v24h-24z" fill="#e8432d"/>
  <circle cx="24" cy="24" r="10" fill="#141414"/><circle cx="76" cy="76" r="10" fill="#141414"/>
  <circle cx="50" cy="24" r="10" fill="#f5f0e4"/><circle cx="50" cy="24" r="3" fill="#141414"/>
  <circle cx="24" cy="50" r="10" fill="#f5f0e4"/><circle cx="24" cy="50" r="3" fill="#141414"/>
  <ellipse cx="50" cy="50" rx="3.5" ry="10" fill="#f2a900"/>`;

const game: GameDef<ReversiState, ReversiAction, ReversiView, ReversiSettings> = {
  id: 'reversi',
  name: 'Reversi',
  blurb: 'Outflank your opponent and flip their discs to your colour.',
  rules: [
    'Black starts. Place a disc so that a straight line of the other side’s discs lies between it and one of yours: across, down or diagonal.',
    'Every disc trapped that way flips to your colour, in all directions at once.',
    'You must flip at least one disc. If you can’t, your turn is passed for you.',
    'The game ends when nobody can move. Most discs wins.',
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
            'Show where you can play',
            () => get().showHints,
            (showHints) => set({ ...get(), showHints }),
            { disabled, hint: 'Each number is how many discs that square flips' },
          ),
        ),
      );
    },
  },
  seatColor: (seat) => (seat === 0 ? '#141414' : '#8d8a82'),
  tips: [
    'Tap a numbered square to place a disc. The number is how many discs it flips.',
    'Corners can never be flipped back. The squares next to an empty corner often give it away.',
    'If you have no move, PASS is stamped on the board and the other side plays again.',
  ],
  engine,
  createUI,
  renderHero,
  renderResults,
  botWorker: () => new Worker(new URL('./bot.worker.ts', import.meta.url), { type: 'module' }),
};

export default game;
