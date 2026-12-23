import '@fontsource/andika/latin-400.css';
import '@fontsource/andika/latin-700.css';
import '@fontsource/grandstander/latin-800.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import { DEFAULT_SETTINGS, engine, parseSettings, type SLAction, type SLSettings, type SLState, type SLView } from './engine';
import { CRITTERS } from './art';
import { renderHero } from './hero';
import { renderResults } from './results';
import { createUI } from './ui';

/** Home-card icon: a page of the picture book. viewBox 0 0 100 100. */
const icon = `
  <rect x="8" y="8" width="84" height="84" rx="14" fill="#1f6f5c"/>
  <path d="M8 74q10-6 21 0t21 0 21 0 21 0v4a14 14 0 0 1-14 14H22a14 14 0 0 1-14-14z" fill="#2b8a9a"/>
  <path d="M22 82L36 20M36 85L50 23M25 70l14 3M28 56l14 3M31 42l14 3M34 29l14 3" stroke="#5d3714" stroke-width="7" stroke-linecap="round"/>
  <path d="M22 82L36 20M36 85L50 23M25 70l14 3M28 56l14 3M31 42l14 3M34 29l14 3" stroke="#d99a4e" stroke-width="3.500" stroke-linecap="round"/>
  <path d="M74 30C54 40 88 50 72 62S72 78 56 82" stroke="#8f2f16" stroke-width="12" fill="none" stroke-linecap="round"/>
  <path d="M74 30C54 40 88 50 72 62S72 78 56 82" stroke="#e4633f" stroke-width="8" fill="none" stroke-linecap="round"/>
  <ellipse cx="75" cy="26" rx="13" ry="10" fill="#e4633f" stroke="#8f2f16" stroke-width="2.500"/>
  <circle cx="70" cy="23" r="4" fill="#fff"/><circle cx="80" cy="23" r="4" fill="#fff"/><circle cx="70.500" cy="24" r="2" fill="#1c1420"/><circle cx="79.500" cy="24" r="2" fill="#1c1420"/>`;

const game: GameDef<SLState, SLAction, SLView, SLSettings> = {
  id: 'snakes-ladders',
  name: 'Snakes & Ladders',
  blurb: 'Climb the ladders, dodge the snakes and be first to the lantern on 100.',
  rules: [
    'Take turns to roll the die and walk that many squares, from the river bank up to the lantern on 100.',
    'Stop at the foot of a ladder and you climb to its top. Stop on a snake’s head and it swallows you down to its tail.',
    'A six gives you another roll, but three sixes in a row send you back to where your turn began.',
    'You need the exact number to land on 100. If you roll too much, you stay where you are.',
    'The first to reach the lantern wins. You can change these rules in the settings.',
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
            { value: 'classic', text: 'Classic', sub: 'Same every time' },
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
            'Land exactly on 100',
            () => get().exactFinish,
            (exactFinish) => set({ ...get(), exactFinish }),
            { disabled, hint: 'Roll too much and you stay where you are' },
          ),
          toggle(
            'Bounce back',
            () => get().bounceBack,
            (bounceBack) => set({ ...get(), bounceBack }),
            { disabled: disabled || !s.exactFinish, hint: 'Roll too much and you walk back from 100' },
          ),
          toggle(
            'Roll again on a six',
            () => get().sixAgain,
            (sixAgain) => set({ ...get(), sixAgain }),
            { disabled, hint: 'Three in a row send you back to where your turn began' },
          ),
          toggle(
            'Play for every place',
            () => get().playToEnd,
            (playToEnd) => set({ ...get(), playToEnd }),
            { disabled, hint: 'Play on after the first arrival until everyone has a place' },
          ),
        ),
      );
    },
  },
  seatColor: (seat) => CRITTERS[seat % CRITTERS.length]!.color,
  tips: [
    'Tap the die to roll. Your animal walks by itself.',
    'Yellow squares start a ladder. Pink squares are snakes’ heads.',
    'You need the exact number to land on 100.',
  ],
  engine,
  createUI,
  renderHero,
  renderResults,
};

export default game;
