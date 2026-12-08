import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import { seatShade } from './board';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type CCAction,
  type CCSettings,
  type CCState,
  type CCView,
} from './engine';
import { createUI } from './ui';

/** Home-card icon: wooden six-pointed star with coloured points and glass marbles. viewBox 0 0 100 100. */
const icon = `
  <polygon points="50,8 61,29 85,29 73,50 85,71 61,71 50,92 39,71 15,71 27,50 15,29 39,29"
    fill="#d8b27c" stroke="#5c3317" stroke-width="3" stroke-linejoin="round"/>
  <!-- Coloured triangle points -->
  <polygon points="50,11 60,29 40,29" fill="#16a34a" opacity="0.55"/>
  <polygon points="50,89 60,71 40,71" fill="#e11d48" opacity="0.55"/>
  <polygon points="18,31 38,31 28,49" fill="#eab308" opacity="0.5"/>
  <polygon points="82,31 62,31 72,49" fill="#2563eb" opacity="0.5"/>
  <polygon points="18,69 38,69 28,51" fill="#8b5cf6" opacity="0.5"/>
  <polygon points="82,69 62,69 72,51" fill="#ea580c" opacity="0.5"/>
  <!-- Glass marbles -->
  <circle cx="50" cy="18" r="3.4" fill="#16a34a" stroke="#14532d" stroke-width="0.9"/>
  <circle cx="46" cy="24" r="3.4" fill="#16a34a" stroke="#14532d" stroke-width="0.9"/>
  <circle cx="54" cy="24" r="3.4" fill="#16a34a" stroke="#14532d" stroke-width="0.9"/>
  <circle cx="50" cy="82" r="3.4" fill="#e11d48" stroke="#881337" stroke-width="0.9"/>
  <circle cx="46" cy="76" r="3.4" fill="#e11d48" stroke="#881337" stroke-width="0.9"/>
  <circle cx="54" cy="76" r="3.4" fill="#e11d48" stroke="#881337" stroke-width="0.9"/>
  <circle cx="50" cy="50" r="3.6" fill="#f8fafc" stroke="#5c3317" stroke-width="1"/>
  <circle cx="49" cy="17" r="1" fill="#ffffff" opacity="0.85"/>
  <circle cx="49" cy="81" r="1" fill="#ffffff" opacity="0.85"/>`;

const game: GameDef<CCState, CCAction, CCView, CCSettings> = {
  id: 'chinese-checkers',
  name: 'Chinese Checkers',
  blurb: 'Hop marbles across the wooden star to fill the opposite point first.',
  rules: [
    'Supports 2, 3, 4, or 6 players. Each player starts with 10 marbles (or 6 for a quicker match) in one star point and races to fill the opposite point.',
    'On your turn, step one marble to an adjacent empty hole OR chain jumps over single adjacent marbles (of any colour) into the empty hole beyond.',
    'Marbles are never captured. Tap a marble to highlight all reachable holes, then tap a destination.',
    'Anti-blocking rule: if opponent marbles remain inside your target point, you win once every other hole of that point is filled with your marbles.',
    'First player to fill their target point wins (or enable Play to end to rank all players).',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: false,
  order: 90,
  seatColor: (seat) => seatShade(seat).main,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const parts = [s.pieces === 6 ? '6 pieces (quick)' : '10 pieces'];
      if (s.playToEnd) parts.push('Rank all');
      return parts.join(' · ');
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<10 | 6>(
          'Marbles per player',
          [
            { value: 10, text: '10 pieces', sub: 'Classic star' },
            { value: 6, text: '6 pieces', sub: 'Smaller points, quicker' },
          ],
          () => get().pieces,
          (pieces) => set({ ...get(), pieces }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle(
            'Play to rank everyone',
            () => get().playToEnd,
            (playToEnd) => set({ ...get(), playToEnd }),
            { disabled, hint: 'Keep playing after 1st place until remaining seats are ranked' },
          ),
        ),
      );
    },
  },
  engine,
  createUI,
};

export default game;
