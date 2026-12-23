import '@fontsource/alegreya-sans/latin-500.css';
import '@fontsource/alegreya-sans/latin-800.css';
import '@fontsource/marcellus/latin-400.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import { planet } from './art';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type CCAction,
  type CCSettings,
  type CCState,
  type CCView,
} from './engine';
import { renderHero } from './hero';
import { renderResults } from './results';
import { createUI } from './ui';

/** Home-card icon: a corner of the star chart. viewBox 0 0 100 100. */
const icon = `
  <rect x="8" y="8" width="84" height="84" rx="14" fill="#101b3b"/>
  <path d="M50 14L81 68H19zM50 86L19 32h62z" fill="#1f3168" stroke="#d9b45b" stroke-width="2.500" stroke-linejoin="round"/>
  <path d="M34 62L42 48 58 48 66 34" stroke="#0a1129" stroke-width="7" fill="none" stroke-linejoin="round"/>
  <path d="M34 62L42 48 58 48 66 34" stroke="#d9b45b" stroke-width="3.500" fill="none" stroke-linejoin="round"/>
  <circle cx="42" cy="48" r="3.500" fill="#f3eedd"/><circle cx="58" cy="48" r="3.500" fill="#f3eedd"/>
  <circle cx="34" cy="62" r="8.500" fill="#5cd0ba" stroke="#0a1129" stroke-width="2"/><path d="M34 53.500a8.500 8.500 0 0 1 0 17q5-8.500 0-17z" fill="#12604f"/>
  <circle cx="66" cy="34" r="8.500" fill="#ee7d97" stroke="#0a1129" stroke-width="2"/><path d="M58.500 31.500h15M58.500 36.800h15" stroke="#8e2745" stroke-width="2.400"/>`;

const game: GameDef<CCState, CCAction, CCView, CCSettings> = {
  id: 'chinese-checkers',
  name: 'Chinese Checkers',
  blurb: 'Hop your marbles across the star and be first to fill the point opposite.',
  rules: [
    'You start in one point of the star. Be the first to fill the point straight across, which is lit in your colour.',
    'On your turn, move one marble. Either step into an empty hole next to it, or hop.',
    'To hop, jump over one marble right next to yours, of any colour, into the empty hole just behind it. You can keep hopping in the same turn.',
    'Nothing is ever captured. A player with no move at all misses the turn.',
    'If others are still sitting in your point, you win once every other hole there is yours, as long as you hold more than half of it.',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: false,
  order: 90,
  seatColor: (seat) => planet(seat).main,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const parts = [s.pieces === 6 ? '6 marbles (quick)' : '10 marbles'];
      if (s.playToEnd) parts.push('Every place');
      return parts.join(' · ');
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<10 | 6>(
          'Marbles per player',
          [
            { value: 10, text: '10 marbles', sub: 'The full game' },
            { value: 6, text: '6 marbles', sub: 'Smaller points, quicker' },
          ],
          () => get().pieces,
          (pieces) => set({ ...get(), pieces }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle(
            'Play for every place',
            () => get().playToEnd,
            (playToEnd) => set({ ...get(), playToEnd }),
            { disabled, hint: 'Play on after the first player finishes until everyone has a place' },
          ),
        ),
      );
    },
  },
  tips: [
    'Tap one of your marbles, then a glowing hole. You can also drag it there.',
    'Hop over a marble next to you, and keep hopping if you can.',
    'Fill the lit point on the far side to win.',
  ],
  engine,
  createUI,
  renderHero,
  renderResults,
};

export default game;
