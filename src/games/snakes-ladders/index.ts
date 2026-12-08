import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type SLAction, type SLSettings, type SLState, type SLView } from './engine';
import { createUI } from './ui';

/** Home-card icon: a ladder, a winding snake, and a die on bright squares. viewBox 0 0 100 100. */
const icon = `
  <rect x="12" y="12" width="76" height="76" rx="12" fill="#fef3c7" stroke="#d97706" stroke-width="3"/>
  <path d="M50 14 V86 M14 50 H86" stroke="#f59e0b" stroke-width="1.5" opacity=".45"/>
  <!-- Ladder -->
  <g stroke="#92400e" stroke-width="3.2" stroke-linecap="round">
    <line x1="25" y1="78" x2="43" y2="24"/>
    <line x1="37" y1="82" x2="55" y2="28"/>
    <line x1="28" y1="68" x2="40" y2="72"/>
    <line x1="33" y1="53" x2="45" y2="57"/>
    <line x1="38" y1="38" x2="50" y2="42"/>
  </g>
  <!-- Snake -->
  <path d="M74 26 C86 38 56 48 68 62 C78 73 62 82 54 78" stroke="#16a34a" stroke-width="8" fill="none" stroke-linecap="round"/>
  <path d="M74 26 C86 38 56 48 68 62 C78 73 62 82 54 78" stroke="#86efac" stroke-width="3" stroke-dasharray="4 6" fill="none" stroke-linecap="round"/>
  <circle cx="74" cy="25" r="6" fill="#16a34a" stroke="#14532d" stroke-width="1.5"/>
  <circle cx="72" cy="24" r="1.4" fill="#fff"/>
  <circle cx="76" cy="24" r="1.4" fill="#fff"/>`;

const game: GameDef<SLState, SLAction, SLView, SLSettings> = {
  id: 'snakes-ladders',
  name: 'Snakes & Ladders',
  blurb: 'Roll the die, climb ladders, dodge snakes, race to 100.',
  rules: [
    'Take turns rolling the die and hopping forward square by square.',
    'Land at the foot of a ladder to climb straight up to the top.',
    'Land on a snake head and slide down to its tail.',
    'By default, rolling a 6 grants another roll — but three 6s in a row sends you back to where your turn began.',
    'First player to reach square 100 wins!',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: false,
  order: 10,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const parts = [s.board === 'classic' ? 'Classic board' : 'Random board'];
      parts.push(s.exactFinish ? (s.bounceBack ? 'Bounce on 100' : 'Exact 100') : 'Any roll wins');
      if (s.sixAgain) parts.push('6 rolls again');
      if (s.playToEnd) parts.push('Rank all');
      return parts.join(' · ');
    },
    form(get, set, disabled) {
      const s = get();
      return h(
        'div',
        { class: 'settings-form' },
        segmented<'classic' | 'random'>(
          'Board layout',
          [
            { value: 'classic', text: 'Classic', sub: 'Fixed 10×10' },
            { value: 'random', text: 'Random', sub: 'New each match' },
          ],
          () => get().board,
          (board) => set({ ...get(), board }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle(
            'Exact finish on 100',
            () => get().exactFinish,
            (exactFinish) => set({ ...get(), exactFinish }),
            { disabled, hint: 'Must roll the exact number to land on 100' },
          ),
          toggle(
            'Bounce back on overshoot',
            () => get().bounceBack,
            (bounceBack) => set({ ...get(), bounceBack }),
            { disabled: disabled || !s.exactFinish, hint: 'Overshooting 100 steps backwards instead of staying put' },
          ),
          toggle(
            'Roll again on 6',
            () => get().sixAgain,
            (sixAgain) => set({ ...get(), sixAgain }),
            { disabled, hint: 'Three 6s in a row loses the turn and resets to turn start' },
          ),
          toggle(
            'Play to rank everyone',
            () => get().playToEnd,
            (playToEnd) => set({ ...get(), playToEnd }),
            { disabled, hint: 'Keep playing after 1st place until all seats are ranked' },
          ),
        ),
      );
    },
  },
  engine,
  createUI,
};

export default game;
