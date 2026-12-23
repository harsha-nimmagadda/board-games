import '@fontsource/baloo-2/latin-500.css';
import '@fontsource/baloo-2/latin-600.css';
import '@fontsource/baloo-2/latin-700.css';
import '@fontsource/baloo-2/latin-800.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type LudoAction,
  type LudoSettings,
  type LudoState,
  type LudoView,
} from './engine';
import { createUI } from './ui';
import { seatColors } from './board';
import { renderHero } from './hero';
import { renderResults } from './results';
import { TOY } from './toys';

/** Home-card icon: classic cross-shaped Ludo board with four coloured yards & centre triangles. viewBox 0 0 100 100. */
const icon = `
  <rect x="10" y="10" width="80" height="80" rx="10" fill="#fdf3dc" stroke="#7d4a2b" stroke-width="3"/>
  <!-- Four corner yards -->
  <rect x="12" y="12" width="30" height="30" rx="4" fill="#3a9d5d"/>
  <rect x="58" y="12" width="30" height="30" rx="4" fill="#f3b61f"/>
  <rect x="12" y="58" width="30" height="30" rx="4" fill="#e4572e"/>
  <rect x="58" y="58" width="30" height="30" rx="4" fill="#2e86ab"/>
  <!-- Inner white yard pads -->
  <rect x="17" y="17" width="20" height="20" rx="3" fill="#fdf3dc"/>
  <rect x="63" y="17" width="20" height="20" rx="3" fill="#fdf3dc"/>
  <rect x="17" y="63" width="20" height="20" rx="3" fill="#fdf3dc"/>
  <rect x="63" y="63" width="20" height="20" rx="3" fill="#fdf3dc"/>
  <!-- Home columns -->
  <rect x="14" y="45" width="26" height="10" fill="#86efac"/>
  <rect x="60" y="45" width="26" height="10" fill="#93c5fd"/>
  <rect x="45" y="14" width="10" height="26" fill="#fef08a"/>
  <rect x="45" y="60" width="10" height="26" fill="#fda4af"/>
  <!-- Centre home triangles -->
  <polygon points="40,40 60,40 50,50" fill="#f3b61f" stroke="#7d4a2b" stroke-width="1.2"/>
  <polygon points="60,40 60,60 50,50" fill="#2e86ab" stroke="#7d4a2b" stroke-width="1.2"/>
  <polygon points="40,60 60,60 50,50" fill="#e4572e" stroke="#7d4a2b" stroke-width="1.2"/>
  <polygon points="40,40 40,60 50,50" fill="#3a9d5d" stroke="#7d4a2b" stroke-width="1.2"/>
  <circle cx="50" cy="50" r="4" fill="#fef08a" stroke="#854d0e" stroke-width="1.2"/>`;

const game: GameDef<LudoState, LudoAction, LudoView, LudoSettings> = {
  id: 'ludo',
  name: 'Ludo',
  blurb: 'Race four tin toys from your yard around the track and into home.',
  rules: [
    'Tap the die. A 6 brings a toy out of its yard (the host can also allow a 1).',
    'Toys walk clockwise around the track, then up their own coloured lane to the middle.',
    'Land on another player’s toy to catch it: it goes back to its yard and you roll again.',
    'Toys on stars and on the coloured start squares are safe. The host can change this and other house rules.',
    'A 6 rolls again, but a third 6 in a row loses the turn. First to bring every toy home wins.',
  ],
  minPlayers: 2,
  maxPlayers: 4,
  hiddenInfo: false,
  order: 20,
  seatColor: (seat, n) => TOY[seatColors(n)[seat] ?? seat % 4]!.main,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const parts = [
        `${s.tokens} tokens`,
        s.openOn === '1or6' ? 'Open 1/6' : 'Open 6',
        s.safeSquares ? 'Safe stars' : 'No safe squares',
      ];
      if (s.blocks) parts.push('Blocks');
      if (s.mustCaptureToEnterHome) parts.push('Capture to enter');
      if (s.finish === 'all') parts.push('Rank all');
      return parts.join(' · ');
    },
    form(get, set, disabled) {
      const s = get();
      return h(
        'div',
        { class: 'settings-form' },
        segmented<'6' | '1or6'>(
          'Leave yard on',
          [
            { value: '6', text: '6 only', sub: 'Classic' },
            { value: '1or6', text: '1 or 6', sub: 'Faster start' },
          ],
          () => get().openOn,
          (openOn) => set({ ...get(), openOn }),
          { disabled },
        ),
        segmented<2 | 4>(
          'Tokens per player',
          [
            { value: 4, text: '4 tokens', sub: 'Standard' },
            { value: 2, text: '2 tokens', sub: 'Quick game' },
          ],
          () => get().tokens,
          (tokens) => set({ ...get(), tokens }),
          { disabled },
        ),
        segmented<'first' | 'all'>(
          'Game finish',
          [
            { value: 'first', text: 'First home', sub: 'Instant win' },
            { value: 'all', text: 'Rank all', sub: 'Play to end' },
          ],
          () => get().finish,
          (finish) => set({ ...get(), finish }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle(
            'Roll again on 6',
            () => get().sixAgain,
            (sixAgain) => set({ ...get(), sixAgain }),
            { disabled, hint: 'Rolling a 6 grants another roll' },
          ),
          toggle(
            'Three 6s forfeit turn',
            () => get().threeSixes,
            (threeSixes) => set({ ...get(), threeSixes }),
            { disabled: disabled || !s.sixAgain, hint: 'Three 6s in a row forfeit the turn without moving' },
          ),
          toggle(
            'Capture bonus roll',
            () => get().captureBonus,
            (captureBonus) => set({ ...get(), captureBonus }),
            { disabled, hint: 'Capturing an opponent token grants another roll' },
          ),
          toggle(
            'Home bonus roll',
            () => get().homeBonus,
            (homeBonus) => set({ ...get(), homeBonus }),
            { disabled, hint: 'Landing a token in the centre home grants another roll' },
          ),
          toggle(
            'Safe star & start squares',
            () => get().safeSquares,
            (safeSquares) => set({ ...get(), safeSquares }),
            { disabled, hint: 'Tokens on start and star squares cannot be captured' },
          ),
          toggle(
            'Must capture to enter home',
            () => get().mustCaptureToEnterHome,
            (mustCaptureToEnterHome) => set({ ...get(), mustCaptureToEnterHome }),
            { disabled, hint: 'Keep circling until you capture at least one opponent token' },
          ),
          toggle(
            'Pair blocks',
            () => get().blocks,
            (blocks) => set({ ...get(), blocks }),
            { disabled, hint: 'Two tokens of the same colour block opponents from passing or landing' },
          ),
          toggle(
            'Exact roll to reach home',
            () => get().exactHome,
            (exactHome) => set({ ...get(), exactHome }),
            { disabled, hint: 'Must roll the exact remaining steps to enter the centre triangle' },
          ),
          toggle(
            'Auto-move single option',
            () => get().autoMove,
            (autoMove) => set({ ...get(), autoMove }),
            { disabled, hint: 'Automatically plays your only legal move after a brief pause' },
          ),
        ),
      );
    },
  },
  tips: [
    'Tap the die to roll. A 6 brings a toy out of your yard.',
    'Ringed toys can move. Tap one, or tap the dashed ring where it would land.',
    'Stars and coloured start squares are safe. Anywhere else, toys can be caught.',
  ],
  engine,
  createUI,
  renderHero,
  renderResults,
};

export default game;
