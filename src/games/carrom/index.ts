import '@fontsource/hind/latin-500.css';
import '@fontsource/hind/latin-700.css';
import '@fontsource/rozha-one/latin-400.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  MAX_DRY_SHOTS,
  engine,
  parseSettings,
  type AimGuideMode,
  type CarromAction,
  type CarromSettings,
  type CarromState,
  type CarromView,
  type MatchMode,
} from './engine';
import { renderHero } from './hero';
import { renderResults } from './results';
import { createUI } from './ui';

/** Home-card icon: a corner of the lamplit table. viewBox 0 0 100 100. */
const icon = `
  <rect x="8" y="8" width="84" height="84" rx="14" fill="#2a1a12" stroke="#8a5a35" stroke-width="2.500"/>
  <path d="M18 18H90.700V78a12.700 12.700 0 0 1-12.700 12.700H18z" fill="#e9c98b"/>
  <circle cx="56" cy="52" r="30" fill="#fff3cf" opacity=".5"/>
  <circle cx="27" cy="27" r="13" fill="#6b4226"/><circle cx="27" cy="27" r="10.500" fill="#120b07"/>
  <path d="M71 73L52 53" stroke="#2a1a12" stroke-width="2.600" stroke-dasharray="4 4.500"/>
  <circle cx="46" cy="46" r="8.500" fill="#c1272d" stroke="#6d0f16" stroke-width="1.800"/>
  <path d="M46 40l1.700 3.800 4.200.400-3.200 2.800.900 4.100-3.600-2.200-3.600 2.200.900-4.100-3.200-2.800 4.200-.400z" fill="#ffe9b8"/>
  <circle cx="70" cy="33" r="8.500" fill="#f8f0dc" stroke="#8a6a3f" stroke-width="1.800"/><circle cx="70" cy="33" r="4.200" fill="none" stroke="#a47c48" stroke-width="1.400"/>
  <circle cx="33" cy="67" r="8.500" fill="#33221a" stroke="#120a06" stroke-width="1.800"/><g fill="#dcc7a4"><circle cx="33" cy="62.600" r="1.400"/><circle cx="33" cy="71.400" r="1.400"/><circle cx="29.200" cy="64.800" r="1.400"/><circle cx="36.800" cy="64.800" r="1.400"/><circle cx="29.200" cy="69.200" r="1.400"/><circle cx="36.800" cy="69.200" r="1.400"/></g>
  <circle cx="74" cy="76" r="12" fill="#fffaf0" stroke="#2a1a12" stroke-width="2"/><circle cx="74" cy="76" r="7.800" fill="none" stroke="#5f8a6b" stroke-width="3"/><circle cx="74" cy="76" r="2.600" fill="#2f5a41"/>`;

const game: GameDef<CarromState, CarromAction, CarromView, CarromSettings> = {
  id: 'carrom',
  name: 'Carrom',
  blurb: 'Flick the striker, sink your nine and cover the queen.',
  rules: [
    'White and Black each have nine pieces. Sink all of yours first. White shoots first; on later boards the start goes round the table.',
    'Slide the striker along your line, then flick it at the pieces. Sink one of your own and you shoot again.',
    'If the striker goes in, it is a foul: your turn ends, pieces of yours sunk with it come back, and one more is put back as a penalty. With none to give, you owe it.',
    'The red queen must be covered: sink one of your own pieces with her or on the very next shot, or she goes back to the centre. The host can switch this off.',
    'Your last piece may not go before the queen has been covered. If it does, it comes back and your turn ends.',
    'Sink a piece of the other side and it stays down.',
    'The winner of a board gets one point for each piece the other side has left, and three more for having covered the queen.',
    'With four players, those facing each other are partners. With three, one player shoots for Black after every White shot.',
    `If ${MAX_DRY_SHOTS} shots in a row sink nothing, the board ends. The side with fewer pieces left wins it by the difference; if level, whoever covered the queen; otherwise it is drawn.`,
  ],
  minPlayers: 2,
  maxPlayers: 4,
  hiddenInfo: false,
  order: 70,
  seatColor: (seat) => (seat % 2 === 0 ? '#f8f0dc' : '#33221a'),
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const m = s.match === 'one' ? 'One board' : s.match === '25' ? 'First to 25' : '3 boards';
      return `${m} · ${s.queenCover ? 'Queen must be covered' : 'Free queen'} · ${s.aimGuide === 'off' ? 'No aim line' : `${s.aimGuide === 'long' ? 'Long' : 'Short'} aim line`}`;
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<MatchMode>(
          'Match length',
          [
            { value: 'one', text: 'One board' },
            { value: '25', text: 'First to 25' },
            { value: '3boards', text: '3 boards' },
          ],
          () => get().match,
          (match) => set({ ...get(), match }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle(
            'Queen must be covered',
            () => get().queenCover,
            (queenCover) => set({ ...get(), queenCover }),
            { disabled, hint: 'Sink one of your own pieces with her or on the next shot' },
          ),
        ),
        segmented<AimGuideMode>(
          'Aim line',
          [
            { value: 'long', text: 'Long' },
            { value: 'short', text: 'Short' },
            { value: 'off', text: 'Off' },
          ],
          () => get().aimGuide,
          (aimGuide) => set({ ...get(), aimGuide }),
          { disabled },
        ),
      );
    },
  },
  tips: [
    'Slide the striker with the rail under the board.',
    'Then press anywhere on the board, pull back and let go. Pull further for more strength.',
    'Changed your mind? Move back to where you pressed and let go.',
  ],
  engine,
  createUI,
  renderHero,
  renderResults,
  botWorker: () => new Worker(new URL('./bot.worker.ts', import.meta.url), { type: 'module' }),
};

export default game;
