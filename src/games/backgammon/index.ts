import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import { engine, parseSettings } from './engine';
import { DEFAULT_SETTINGS, type BGAction, type BGSettings, type BGState, type BGView, type MatchTarget } from './types';
import { createUI } from './ui';

/** Home-card icon: classic wooden backgammon board with triangles, ivory & crimson checkers, and dice. viewBox 0 0 100 100. */
const icon = `
  <rect x="10" y="12" width="80" height="76" rx="8" fill="#361e0f" stroke="#c99b49" stroke-width="3"/>
  <rect x="16" y="18" width="68" height="64" rx="3" fill="#2a1a10"/>
  <!-- Top triangles -->
  <polygon points="16,18 26,18 21,46" fill="#e4cda4"/>
  <polygon points="26,18 36,18 31,46" fill="#7b2919"/>
  <polygon points="36,18 46,18 41,46" fill="#e4cda4"/>
  <polygon points="54,18 64,18 59,46" fill="#7b2919"/>
  <polygon points="64,18 74,18 69,46" fill="#e4cda4"/>
  <polygon points="74,18 84,18 79,46" fill="#7b2919"/>
  <!-- Bottom triangles -->
  <polygon points="16,82 26,82 21,54" fill="#7b2919"/>
  <polygon points="26,82 36,82 31,54" fill="#e4cda4"/>
  <polygon points="36,82 46,82 41,54" fill="#7b2919"/>
  <polygon points="54,82 64,82 59,54" fill="#e4cda4"/>
  <polygon points="64,82 74,82 69,54" fill="#7b2919"/>
  <polygon points="74,82 84,82 79,54" fill="#e4cda4"/>
  <!-- Bar -->
  <rect x="46" y="18" width="8" height="64" fill="#3f2414" stroke="#b5883c" stroke-width="1"/>
  <!-- Checkers -->
  <circle cx="21" cy="24" r="4.5" fill="#f6eedb" stroke="#7b6142" stroke-width="1.2"/>
  <circle cx="21" cy="33" r="4.5" fill="#f6eedb" stroke="#7b6142" stroke-width="1.2"/>
  <circle cx="79" cy="76" r="4.5" fill="#b32722" stroke="#54120f" stroke-width="1.2"/>
  <circle cx="79" cy="67" r="4.5" fill="#b32722" stroke="#54120f" stroke-width="1.2"/>
  <!-- Dice -->
  <rect x="57" y="43" width="11" height="11" rx="2.5" fill="#fdfcf7" stroke="#1e293b" stroke-width="1"/>
  <circle cx="62.5" cy="48.5" r="1.4" fill="#dc2626"/>
  <rect x="70" y="45" width="11" height="11" rx="2.5" fill="#fdfcf7" stroke="#1e293b" stroke-width="1"/>
  <circle cx="73" cy="48" r="1.2" fill="#1e293b"/>
  <circle cx="78" cy="53" r="1.2" fill="#1e293b"/>`;

const game: GameDef<BGState, BGAction, BGView, BGSettings> = {
  id: 'backgammon',
  name: 'Backgammon',
  blurb: 'Race your checkers home, hit blots, and master the doubling cube.',
  rules: [
    'Opening roll decides who starts using both dice. On your turn, roll two dice and move checkers toward your home board (bottom-right).',
    'Doubles grant four moves of that number. You must use both dice if possible — or the larger die if only one can be played.',
    'Landing on a lone opponent checker (blot) sends it to the bar. Checkers on the bar must re-enter before any other move.',
    'Once all 15 checkers are in your home board, bear them off with exact rolls or higher rolls from your farthest occupied point.',
    'Win by bearing off all 15 checkers first: Gammon (2×) if the opponent has borne off none, Backgammon (3×) if they still have a checker on the bar or in your home board.',
    'With the doubling cube enabled, offer a double before rolling; the opponent must take (doubling the stakes) or drop (forfeiting the game). Crawford rule applies in matches.',
  ],
  minPlayers: 2,
  maxPlayers: 2,
  hiddenInfo: false,
  order: 110,
  seatColor: (seat) => (seat === 0 ? '#f0dfb8' : '#ef6456'),
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const parts = [s.match === 1 ? 'Single game' : `Match to ${s.match}`];
      parts.push(s.cube ? 'Cube on' : 'No cube');
      if (!s.autoEnd) parts.push('Manual end turn');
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
            { value: 3, text: 'To 3', sub: '3 pts' },
            { value: 5, text: 'To 5', sub: '5 pts' },
            { value: 7, text: 'To 7', sub: '7 pts' },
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
            { disabled, hint: 'Allow doubling the stakes before rolling (Crawford rule in matches)' },
          ),
          toggle(
            'Auto-end turn',
            () => get().autoEnd,
            (autoEnd) => set({ ...get(), autoEnd }),
            { disabled, hint: 'End your turn automatically as soon as all usable dice are played' },
          ),
        ),
      );
    },
  },
  engine,
  createUI,
};

export default game;
