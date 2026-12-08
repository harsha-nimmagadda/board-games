import { h } from '../../ui/dom';
import { segmented } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type BoardPreset,
  type ConnectFourAction,
  type ConnectFourSettings,
  type ConnectFourState,
  type ConnectFourView,
  type ConnectTarget,
} from './engine';
import { createUI } from './ui';

/** Home-card icon: bright blue upright grid with red & yellow discs. viewBox 0 0 100 100. */
const icon = `
  <rect x="10" y="16" width="80" height="68" rx="10" fill="#2563eb" stroke="#1e3a8a" stroke-width="3.5"/>
  <rect x="8" y="80" width="12" height="10" rx="3" fill="#1e40af" stroke="#1e3a8a" stroke-width="2"/>
  <rect x="80" y="80" width="12" height="10" rx="3" fill="#1e40af" stroke="#1e3a8a" stroke-width="2"/>
  <circle cx="26" cy="34" r="7.5" fill="#0f2557"/>
  <circle cx="50" cy="34" r="7.5" fill="#0f2557"/>
  <circle cx="74" cy="34" r="7.5" fill="#facc15" stroke="#a16207" stroke-width="1.5"/>
  <circle cx="26" cy="52" r="7.5" fill="#0f2557"/>
  <circle cx="50" cy="52" r="7.5" fill="#e11d48" stroke="#881337" stroke-width="1.5"/>
  <circle cx="74" cy="52" r="7.5" fill="#facc15" stroke="#a16207" stroke-width="1.5"/>
  <circle cx="26" cy="70" r="7.5" fill="#e11d48" stroke="#881337" stroke-width="1.5"/>
  <circle cx="50" cy="70" r="7.5" fill="#facc15" stroke="#a16207" stroke-width="1.5"/>
  <circle cx="74" cy="70" r="7.5" fill="#e11d48" stroke="#881337" stroke-width="1.5"/>`;

const game: GameDef<ConnectFourState, ConnectFourAction, ConnectFourView, ConnectFourSettings> = {
  id: 'connect-four',
  name: 'Four in a Row',
  blurb: 'Drop discs into the grid and connect a line of four before your rival.',
  rules: [
    'Red moves first. Players take turns dropping one coloured disc into any non-full column.',
    'Discs fall to the lowest unoccupied slot in that column.',
    'First player to connect four in a row (five when Connect 5 is enabled on a larger board) — horizontally, vertically, or diagonally — wins!',
    'If the entire grid fills up with no line of N, the match is a draw.',
  ],
  minPlayers: 2,
  maxPlayers: 2,
  hiddenInfo: false,
  order: 60,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const dims = s.size.replace('x', '×');
      return `${dims} · Connect ${s.connect}`;
    },
    form(get, set, disabled) {
      const s = get();
      return h(
        'div',
        { class: 'settings-form' },
        segmented<BoardPreset>(
          'Board size',
          [
            { value: '7x6', text: '7×6', sub: 'Classic' },
            { value: '8x7', text: '8×7', sub: 'Medium' },
            { value: '9x7', text: '9×7', sub: 'Wide' },
          ],
          () => get().size,
          (size) => {
            const cur = get();
            set({ size, connect: size === '7x6' ? 4 : cur.connect });
          },
          { disabled },
        ),
        segmented<ConnectTarget>(
          'Line to win',
          [
            { value: 4, text: '4 in a row', sub: 'Standard' },
            { value: 5, text: '5 in a row', sub: '8×7 / 9×7 only' },
          ],
          () => get().connect,
          (connect) => set({ ...get(), connect: get().size === '7x6' ? 4 : connect }),
          { disabled: disabled || s.size === '7x6' },
        ),
      );
    },
  },
  engine,
  createUI,
};

export default game;
