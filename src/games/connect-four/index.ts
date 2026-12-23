import '@fontsource/bungee/latin-400.css';
import '@fontsource/rubik/latin-500.css';
import '@fontsource/rubik/latin-700.css';
import './theme.css';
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
import { renderHero } from './hero';
import { renderResults } from './results';
import { createUI } from './ui';

/** Home-card icon: the booth's teal cabinet under its awning. viewBox 0 0 100 100. */
const icon = `
  <rect x="12" y="24" width="76" height="64" rx="8" fill="#0f766e"/>
  <path d="M8 12h84v14a7 7 0 0 1-14 0a7 7 0 0 1-14 0a7 7 0 0 1-14 0a7 7 0 0 1-14 0a7 7 0 0 1-14 0a7 7 0 0 1-14 0z" fill="#fff1cf"/>
  <path d="M8 12h14v14a7 7 0 0 1-14 0zM36 12h14v14a7 7 0 0 1-14 0zM64 12h14v14a7 7 0 0 1-14 0z" fill="#ff6f59"/>
  <g fill="#22112f"><circle cx="50" cy="46" r="8"/><circle cx="28" cy="46" r="8"/></g>
  <g fill="#ff6f59"><circle cx="72" cy="46" r="8"/><circle cx="50" cy="70" r="8"/></g>
  <g fill="#fff1cf"><circle cx="28" cy="70" r="8"/><circle cx="72" cy="70" r="8"/>
  <path d="M72 40l1.8 4 4.2.4-3.200 2.900 1 4.200-3.800-2.200-3.800 2.200 1-4.200-3.200-2.900 4.200-.4zM50 64l1.800 4 4.200.4-3.200 2.900 1 4.200-3.800-2.200-3.800 2.200 1-4.200-3.200-2.900 4.200-.4z"/></g>
  <path d="M31 65a5.500 5.500 0 1 1-6 9a7 7 0 0 0 6-9zM75 65a5.500 5.500 0 1 1-6 9a7 7 0 0 0 6-9z" fill="#3a1f4d"/>`;

const game: GameDef<ConnectFourState, ConnectFourAction, ConnectFourView, ConnectFourSettings> = {
  id: 'connect-four',
  name: 'Four in a Row',
  blurb: 'Drop tokens into the cabinet and line up four before your rival does.',
  rules: [
    'Stars go first. Take turns dropping one token into any column that has room.',
    'A token falls to the lowest empty space in its column.',
    'The first to line up four of their own wins: across, upright or diagonal. On the bigger boards you can play for five.',
    'If the cabinet fills up with no line, it’s a draw.',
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
      return `${dims} · ${s.connect} in a row`;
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
            { value: 5, text: '5 in a row', sub: 'Bigger boards' },
          ],
          () => get().connect,
          (connect) => set({ ...get(), connect: get().size === '7x6' ? 4 : connect }),
          { disabled: disabled || s.size === '7x6' },
        ),
      );
    },
  },
  seatColor: (seat) => (seat === 0 ? '#ff6f59' : '#fff1cf'),
  tips: [
    'Tap a column to drop your token. You can slide to another column before you let go.',
    'The middle column is part of the most lines, so it’s worth fighting for.',
    'Look for a drop that threatens two lines at once. Only one can be blocked.',
  ],
  engine,
  createUI,
  renderHero,
  renderResults,
  botWorker: () => new Worker(new URL('./bot.worker.ts', import.meta.url), { type: 'module' }),
};

export default game;
