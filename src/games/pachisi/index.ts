import '@fontsource/yatra-one/latin-400.css';
import '@fontsource/mukta/latin-500.css';
import '@fontsource/mukta/latin-600.css';
import '@fontsource/mukta/latin-700.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import { seatArms } from './board';
import { renderHero } from './hero';
import { DYE } from './pieces';
import { renderResults } from './results';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type PachisiAction,
  type PachisiSettings,
  type PachisiState,
  type PachisiView,
} from './engine';
import { createUI } from './ui';

/** Home-card icon: maroon-and-gold cross cloth board with castle crosses, charkoni & cowrie shell. viewBox 0 0 100 100. */
const icon = `
  <rect x="8" y="8" width="84" height="84" rx="12" fill="#8d8577" stroke="#e08a1e" stroke-width="2.6"/>
  <!-- Cross cloth shape -->
  <path d="M40 14 H60 V40 H86 V60 H60 V86 H40 V60 H14 V40 H40 Z" fill="#f4e4c4" stroke="#e08a1e" stroke-width="2"/>
  <!-- Middle coloured columns -->
  <rect x="46.5" y="15" width="7" height="25" fill="#e08a1e"/>
  <rect x="46.5" y="60" width="7" height="25" fill="#b8433a"/>
  <rect x="15" y="46.5" width="25" height="7" fill="#24406e"/>
  <rect x="60" y="46.5" width="25" height="7" fill="#3f6b45"/>
  <!-- Castle crosses -->
  <g stroke="#7b1e2b" stroke-width="1.8" stroke-linecap="round">
    <path d="M48 16 L52 20 M52 16 L48 20"/>
    <path d="M48 80 L52 84 M52 80 L48 84"/>
    <path d="M16 48 L20 52 M20 48 L16 52"/>
    <path d="M80 48 L84 52 M84 48 L80 52"/>
  </g>
  <!-- Central Charkoni -->
  <rect x="40" y="40" width="20" height="20" fill="#7b1e2b" stroke="#e08a1e" stroke-width="1.8"/>
  <polygon points="40,40 60,40 50,50" fill="#e08a1e"/>
  <polygon points="60,40 60,60 50,50" fill="#3f6b45"/>
  <polygon points="40,60 60,60 50,50" fill="#b8433a"/>
  <polygon points="40,40 40,60 50,50" fill="#24406e"/>
  <circle cx="50" cy="50" r="3.5" fill="#fdf3dc" stroke="#e08a1e" stroke-width="1.2"/>
  <!-- Corner cowrie shell accent -->
  <ellipse cx="25" cy="25" rx="7" ry="4.5" transform="rotate(-35 25 25)" fill="#fbf3e0" stroke="#b08d57" stroke-width="1.4"/>
  <line x1="21.5" y1="27.5" x2="28.5" y2="22.5" stroke="#3b2112" stroke-width="1.8" stroke-linecap="round"/>`;

const game: GameDef<PachisiState, PachisiAction, PachisiView, PachisiSettings> = {
  id: 'pachisi',
  name: 'Pachisi',
  blurb: 'Toss cowrie shells, race around the stitched cloth, and rest safely on castles.',
  rules: [
    'Throw six cowrie shells. The mouths facing up give the count: 2 to 6 as shown, but one mouth is 10 and none is 25.',
    'A 6, 10 or 25 throws again. You can share the throws of one turn between your pieces.',
    'A piece enters from the centre on a 10 or 25 (the host can also allow a 6). It goes down your own lane, anticlockwise around the edge, and back up your lane.',
    'Land on a rival to send it back and throw again. The 12 squares with a stitched cross are castles: nobody is caught there.',
    'You need the exact count to get home. With four players, the pieces facing each other are partners and win together.',
  ],
  minPlayers: 2,
  maxPlayers: 4,
  hiddenInfo: false,
  order: 80,
  seatColor: (seat, n) => DYE[seatArms(n)[seat] ?? seat % 4]!.main,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const parts = [
        s.graceThrows === '6,10,25' ? 'Grace 6/10/25' : 'Grace 10/25',
        s.teams ? '4P teams' : 'Free-for-all',
      ];
      if (s.extraOnCapture) parts.push('Capture bonus');
      return parts.join(' · ');
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<'10,25' | '6,10,25'>(
          'Grace throws (to enter)',
          [
            { value: '10,25', text: '10 & 25', sub: 'Traditional' },
            { value: '6,10,25', text: '6, 10 & 25', sub: 'Faster entry' },
          ],
          () => get().graceThrows,
          (graceThrows) => set({ ...get(), graceThrows }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle(
            'Partner teams (4 players)',
            () => get().teams,
            (teams) => set({ ...get(), teams }),
            { disabled, hint: 'Opposite sides are partners: Lotus and Sun against Leaf and Moon' },
          ),
          toggle(
            'Extra throw on capture',
            () => get().extraOnCapture,
            (extraOnCapture) => set({ ...get(), extraOnCapture }),
            { disabled, hint: 'Capturing an opponent piece grants another cowrie throw' },
          ),
        ),
      );
    },
  },
  tips: [
    'Tap the shells to throw. You need a 10 or 25 to bring a piece in, unless the host also allows a 6.',
    'Ringed pieces can move. Tap one, or tap the dashed ring where it would land. With several throws, pick which to use first.',
    'Squares with a stitched cross are castles. Pieces there are safe.',
  ],
  engine,
  createUI,
  renderHero,
  renderResults,
};

export default game;
