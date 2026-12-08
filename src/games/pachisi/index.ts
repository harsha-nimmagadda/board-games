import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import { PACHISI_COLORS, seatArms } from './board';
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
  <rect x="8" y="8" width="84" height="84" rx="12" fill="#470c16" stroke="#eab308" stroke-width="2.6"/>
  <!-- Cross cloth shape -->
  <path d="M40 14 H60 V40 H86 V60 H60 V86 H40 V60 H14 V40 H40 Z" fill="#f5e7c9" stroke="#eab308" stroke-width="2"/>
  <!-- Middle coloured columns -->
  <rect x="46.5" y="15" width="7" height="25" fill="#eab83e"/>
  <rect x="46.5" y="60" width="7" height="25" fill="#d95367"/>
  <rect x="15" y="46.5" width="25" height="7" fill="#4776d0"/>
  <rect x="60" y="46.5" width="25" height="7" fill="#43a065"/>
  <!-- Castle crosses -->
  <g stroke="#7c2d12" stroke-width="1.8" stroke-linecap="round">
    <path d="M48 16 L52 20 M52 16 L48 20"/>
    <path d="M48 80 L52 84 M52 80 L48 84"/>
    <path d="M16 48 L20 52 M20 48 L16 52"/>
    <path d="M80 48 L84 52 M84 48 L80 52"/>
  </g>
  <!-- Central Charkoni -->
  <rect x="40" y="40" width="20" height="20" fill="#3b0a13" stroke="#eab308" stroke-width="1.8"/>
  <polygon points="40,40 60,40 50,50" fill="#eab308"/>
  <polygon points="60,40 60,60 50,50" fill="#16a34a"/>
  <polygon points="40,60 60,60 50,50" fill="#e11d48"/>
  <polygon points="40,40 40,60 50,50" fill="#2563eb"/>
  <circle cx="50" cy="50" r="3.5" fill="#fdf3dc" stroke="#eab308" stroke-width="1.2"/>
  <!-- Corner cowrie shell accent -->
  <ellipse cx="25" cy="25" rx="7" ry="4.5" transform="rotate(-35 25 25)" fill="#fbf3e0" stroke="#b08d57" stroke-width="1.4"/>
  <line x1="21.5" y1="27.5" x2="28.5" y2="22.5" stroke="#3b2112" stroke-width="1.8" stroke-linecap="round"/>`;

const game: GameDef<PachisiState, PachisiAction, PachisiView, PachisiSettings> = {
  id: 'pachisi',
  name: 'Pachisi',
  blurb: 'Toss cowrie shells, race down the royal cloth cross, and guard your castles.',
  rules: [
    'Throw 6 cowrie shells: mouths up give 25 (0 up), 10 (1 up), or 2–6 (2–6 up). Throws of 6, 10, and 25 grant another throw.',
    'Pieces enter from the centre (Charkoni) only on a grace throw (10 or 25 by default), and banked throws can be split across your pieces.',
    'Travel down your middle column, anticlockwise around the outer track, then back up your middle column to Home by exact throw (you cannot stop 1 step short of Home).',
    'Capture opponents on unprotected squares to send them back to the centre and earn a bonus throw; the 12 crossed castles are safe.',
    'With 4 players and Teams ON, opposite seats partner up (Red + Yellow vs Green + Blue) and never capture each other.',
  ],
  minPlayers: 2,
  maxPlayers: 4,
  hiddenInfo: false,
  order: 80,
  seatColor: (seat, n) => PACHISI_COLORS[seatArms(n)[seat] ?? seat % 4]!.main,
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
            { disabled, hint: 'Pair opposite seats (Red + Yellow vs Green + Blue)' },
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
  engine,
  createUI,
};

export default game;
