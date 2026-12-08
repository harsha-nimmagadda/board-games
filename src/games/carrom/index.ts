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
import { createUI } from './ui';

/** Home-card icon: dark-framed maple Carrom board, corner pockets, centre star, red Queen, and striker. */
const icon = `
  <rect x="10" y="10" width="80" height="80" rx="10" fill="#3b1e0e" stroke="#e8b64c" stroke-width="2.5"/>
  <rect x="16" y="16" width="68" height="68" rx="4" fill="#edd39c"/>
  <circle cx="21" cy="21" r="4.5" fill="#160c06"/>
  <circle cx="79" cy="21" r="4.5" fill="#160c06"/>
  <circle cx="21" cy="79" r="4.5" fill="#160c06"/>
  <circle cx="79" cy="79" r="4.5" fill="#160c06"/>
  <line x1="27" y1="74" x2="73" y2="74" stroke="#4a2614" stroke-width="1.8"/>
  <circle cx="27" cy="74" r="2.6" fill="#b91c1c"/>
  <circle cx="73" cy="74" r="2.6" fill="#b91c1c"/>
  <circle cx="50" cy="48" r="13" fill="none" stroke="#4a2614" stroke-width="1.5"/>
  <circle cx="50" cy="48" r="5" fill="#c81e3a" stroke="#7f1d1d" stroke-width="1.2"/>
  <circle cx="41" cy="44" r="4.2" fill="#f6ecd2" stroke="#9d7c4c" stroke-width="1.1"/>
  <circle cx="59" cy="44" r="4.2" fill="#2d221c" stroke="#6e5849" stroke-width="1.1"/>
  <circle cx="50" cy="74" r="5.6" fill="#fdf6e4" stroke="#b45309" stroke-width="1.6"/>`;

const game: GameDef<CarromState, CarromAction, CarromView, CarromSettings> = {
  id: 'carrom',
  name: 'Carrom',
  blurb: 'Flick the striker, sink your coins, and cover the Queen.',
  rules: [
    'Position the striker along your baseline (drag or use the slider), then pull back to aim and shoot.',
    'Seat 0 (and opposite partner in 4-player) plays White; the other side plays Black.',
    'Pocketing one of your own pieces continues your turn. Pocketing the striker is a foul: lose your turn and one pocketed piece returns to the centre.',
    'When Queen Cover is on, pocketing the red Queen must be covered by sinking one of your own pieces in the same or immediate next shot, or the Queen returns to the centre.',
    'You cannot sink your final piece while the Queen is still on the board or uncovered.',
    'Win a board by pocketing all your pieces; score 1 point per opponent piece left (+3 for covering the Queen).',
    `Stalemate: if ${MAX_DRY_SHOTS} shots in a row pocket nothing, the board ends and goes to the side with fewer pieces left (a tie goes to the side holding the Queen, otherwise White).`,
  ],
  minPlayers: 2,
  maxPlayers: 4,
  hiddenInfo: false,
  order: 70,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const m = s.match === 'one' ? 'One board' : s.match === '25' ? 'First to 25' : '3 boards';
      return `${m} · ${s.queenCover ? 'Queen cover' : 'Free queen'} · Aim: ${s.aimGuide}`;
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
            { disabled, hint: 'Sink one of your own pieces on the same or next shot to claim the Queen' },
          ),
        ),
        segmented<AimGuideMode>(
          'Aim guide',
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
  engine,
  createUI,
};

export default game;
