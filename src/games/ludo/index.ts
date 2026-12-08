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
import { LUDO_COLORS, seatColors } from './board';

/** Home-card icon: classic cross-shaped Ludo board with four coloured yards & centre triangles. viewBox 0 0 100 100. */
const icon = `
  <rect x="10" y="10" width="80" height="80" rx="10" fill="#fffdf7" stroke="#334155" stroke-width="3"/>
  <!-- Four corner yards -->
  <rect x="12" y="12" width="30" height="30" rx="4" fill="#16a34a"/>
  <rect x="58" y="12" width="30" height="30" rx="4" fill="#eab308"/>
  <rect x="12" y="58" width="30" height="30" rx="4" fill="#e11d48"/>
  <rect x="58" y="58" width="30" height="30" rx="4" fill="#2563eb"/>
  <!-- Inner white yard pads -->
  <rect x="17" y="17" width="20" height="20" rx="3" fill="#fffdf7"/>
  <rect x="63" y="17" width="20" height="20" rx="3" fill="#fffdf7"/>
  <rect x="17" y="63" width="20" height="20" rx="3" fill="#fffdf7"/>
  <rect x="63" y="63" width="20" height="20" rx="3" fill="#fffdf7"/>
  <!-- Home columns -->
  <rect x="14" y="45" width="26" height="10" fill="#86efac"/>
  <rect x="60" y="45" width="26" height="10" fill="#93c5fd"/>
  <rect x="45" y="14" width="10" height="26" fill="#fef08a"/>
  <rect x="45" y="60" width="10" height="26" fill="#fda4af"/>
  <!-- Centre home triangles -->
  <polygon points="40,40 60,40 50,50" fill="#eab308" stroke="#334155" stroke-width="1.2"/>
  <polygon points="60,40 60,60 50,50" fill="#2563eb" stroke="#334155" stroke-width="1.2"/>
  <polygon points="40,60 60,60 50,50" fill="#e11d48" stroke="#334155" stroke-width="1.2"/>
  <polygon points="40,40 40,60 50,50" fill="#16a34a" stroke="#334155" stroke-width="1.2"/>
  <circle cx="50" cy="50" r="4" fill="#fef08a" stroke="#854d0e" stroke-width="1.2"/>`;

const game: GameDef<LudoState, LudoAction, LudoView, LudoSettings> = {
  id: 'ludo',
  name: 'Ludo',
  blurb: 'Race four tokens from your yard around the track and into home.',
  rules: [
    'Roll a 6 (or 1 or 6, depending on house rules) to move a token out of your yard onto your start square.',
    'Tap any highlighted token to hop it forward clockwise around the 52-square track and into your home column.',
    'Land on an opponent token on an unprotected square to send it back to its yard and earn a bonus roll.',
    'Star and start squares are safe by default; optionally enable blocks or require a capture before entering home.',
    'First player to get all tokens into the centre home triangle wins (or play on to rank everyone)!',
  ],
  minPlayers: 2,
  maxPlayers: 4,
  hiddenInfo: false,
  order: 20,
  seatColor: (seat, n) => LUDO_COLORS[seatColors(n)[seat] ?? seat % 4]!.main,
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
  engine,
  createUI,
};

export default game;
