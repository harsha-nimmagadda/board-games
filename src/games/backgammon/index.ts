import '@fontsource/el-messiri/latin-700.css';
import '@fontsource/karla/latin-400.css';
import '@fontsource/karla/latin-700.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import { SIDES } from './art';
import { engine, parseSettings } from './engine';
import { renderHero } from './hero';
import { renderResults } from './results';
import { DEFAULT_SETTINGS, type BGAction, type BGSettings, type BGState, type BGView, type MatchTarget } from './types';
import { createUI } from './ui';

/** Home-card icon: a corner of the inlaid table. viewBox 0 0 100 100. */
const icon = `
  <rect x="8" y="8" width="84" height="84" rx="12" fill="#1d1311"/>
  <rect x="14" y="14" width="72" height="72" rx="5" fill="#6a3624"/>
  <path d="M14 14h18l-9 38zM50 14h18l-9 38zM32 86h18l-9-38zM68 86h18l-9-38z" fill="#1f6e74"/>
  <path d="M32 14h18l-9 38zM68 14h18l-9 38zM14 86h18l-9-38zM50 86h18l-9-38z" fill="#d9c7a4"/>
  <circle cx="23" cy="23" r="8.500" fill="#f7efdd" stroke="#6a4630" stroke-width="1.800"/><circle cx="23" cy="23" r="4.500" fill="none" stroke="#6a4630" stroke-width="1.500"/>
  <circle cx="23" cy="40" r="8.500" fill="#f7efdd" stroke="#6a4630" stroke-width="1.800"/><circle cx="23" cy="40" r="4.500" fill="none" stroke="#6a4630" stroke-width="1.500"/>
  <circle cx="77" cy="77" r="8.500" fill="#33201a" stroke="#e0a052" stroke-width="1.800"/><circle cx="77" cy="77" r="3.500" fill="#e0a052"/>
  <circle cx="77" cy="60" r="8.500" fill="#33201a" stroke="#e0a052" stroke-width="1.800"/><circle cx="77" cy="60" r="3.500" fill="#e0a052"/>
  <rect x="40" y="39" width="22" height="22" rx="5" fill="#e0a052" stroke="#1d1311" stroke-width="2" transform="rotate(-10 51 50)"/>
  <g fill="#1d1311"><circle cx="45" cy="45" r="2.300"/><circle cx="51" cy="50" r="2.300"/><circle cx="57" cy="55" r="2.300"/></g>`;

const game: GameDef<BGState, BGAction, BGView, BGSettings> = {
  id: 'backgammon',
  name: 'Backgammon',
  blurb: 'Race your fifteen checkers home and off the board, and hit the stragglers on the way.',
  rules: [
    'Your checkers move from point 24 down to your home, points 1 to 6 at the bottom right. Then you take them off the board.',
    'Roll two dice and move one checker for each die, or the same checker with both. A double gives you four moves.',
    'A point with two or more of the other side’s checkers is closed to you. A single checker can be hit: it goes to the bar in the middle.',
    'A checker on the bar has to come back in on the far side before you can move anything else.',
    'You must play both dice if you can, and the higher one if only one can be played.',
    'When all your checkers are home you can take them off, with the exact number, or a higher one from your furthest point.',
    'In a match, a win counts 1 point, 2 if the other side has none off (a gammon), and 3 if one is also still on the bar or in your home (a backgammon).',
    'With the doubling cube you can offer to double the points before you roll. The other side plays on for double, or gives up the game. When someone needs just one more point, the next game has no doubling.',
  ],
  minPlayers: 2,
  maxPlayers: 2,
  hiddenInfo: false,
  order: 110,
  seatColor: (seat) => SIDES[seat === 0 ? 0 : 1].main,
  tips: [
    'Ringed checkers can move. Tap or drag one to a lit point.',
    'Your home is at the bottom right. Bring every checker there, then take them off.',
    'Leave no checker alone where the other side can hit it.',
  ],
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const parts = [s.match === 1 ? 'Single game' : `Match to ${s.match}`];
      if (s.match > 1) parts.push(s.cube ? 'Doubling' : 'No doubling');
      if (!s.autoEnd) parts.push('End turns yourself');
      return parts.join(' · ');
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<MatchTarget>(
          'Match length',
          [
            { value: 1, text: 'Single', sub: '1 game' },
            { value: 3, text: 'To 3', sub: '3 points' },
            { value: 5, text: 'To 5', sub: '5 points' },
            { value: 7, text: 'To 7', sub: '7 points' },
          ],
          () => get().match,
          (match) => set({ ...get(), match }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle(
            'Doubling cube',
            () => get().cube,
            (cube) => set({ ...get(), cube }),
            { disabled: disabled || get().match === 1, hint: 'Matches only: raise the points before you roll' },
          ),
          toggle(
            'End turns by themselves',
            () => get().autoEnd,
            (autoEnd) => set({ ...get(), autoEnd }),
            { disabled, hint: 'Turn this off to check or undo your last move before it counts' },
          ),
        ),
      );
    },
  },
  engine,
  botWorker: () => new Worker(new URL('./bot.worker.ts', import.meta.url), { type: 'module' }),
  createUI,
  renderHero,
  renderResults,
};

export default game;
