import '@fontsource/josefin-sans/latin-600.css';
import '@fontsource/josefin-sans/latin-700.css';
import '@fontsource/work-sans/latin-400.css';
import '@fontsource/work-sans/latin-600.css';
import '@fontsource/work-sans/latin-700.css';
import './theme.css';
import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import { FLAGS } from './art';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type TycoonAction,
  type TycoonSettings,
  type TycoonState,
  type TycoonView,
} from './engine';
import { renderHero } from './hero';
import { renderResults } from './results';
import { createUI } from './ui';

/** Home-card icon: a sailboat on the line, a sun and an island. viewBox 0 0 100 100. */
const icon = `
  <rect x="8" y="8" width="84" height="84" rx="12" fill="#f4a259"/>
  <circle cx="66" cy="32" r="12" fill="#fff3cf"/>
  <path d="M8 56q14-20 32-12t22 12z" fill="#5b8e7d"/>
  <path d="M8 55h84v25a12 12 0 0 1-12 12H20A12 12 0 0 1 8 80z" fill="#0e5a73"/>
  <path d="M8 84C30 66 48 92 92 70" fill="none" stroke="#f7f0df" stroke-width="6"/><path d="M8 84C30 66 48 92 92 70" fill="none" stroke="#0a3947" stroke-width="1.6" stroke-dasharray="4 4"/>
  <path d="M28 64h46l-8 13H37z" fill="#0a2a35" stroke="#f7f0df" stroke-width="2"/>
  <path d="M33 60q-3-24 12-34 25 8 25 34z" fill="#d8434e" stroke="#f7f0df" stroke-width="2"/>
  <circle cx="50" cy="48" r="6" fill="#f7f0df"/>`;

const game: GameDef<TycoonState, TycoonAction, TycoonView, TycoonSettings> = {
  id: 'tycoon',
  name: 'Tycoon',
  blurb: 'Buy ferry stops, build on whole islands, bid in secret and stay afloat longest.',
  rules: [
    'Roll two dice and sail the ferry line. A double gives you another turn, but the third double in a row ends in Customs.',
    'Stop where nobody owns the place and you can buy it. If you do not, it goes to a sealed auction: everyone bids once, in secret, and the highest bid gets it.',
    'Others pay you rent when they stop at your places. Own all three stops of an island and the rent doubles.',
    'On a whole island you can build: a kiosk, a café, an inn and then a grand hotel. Each one raises the rent a lot.',
    'Lighthouses earn more the more of them you own. Yards charge a multiple of the dice.',
    'You collect $150 each time you pass Home Pier. The Coast Patrol takes you to Customs: pay $60, use a pass, or roll a double.',
    'Trade stops and cash with anyone on your turn. Short of money? Sell buildings, or pawn a stop for half its price.',
    'If you cannot pay even then, you are out. The last one afloat wins, or the richest when the time is up.',
  ],
  tips: ['Tap any stop on the map to see its rent and who owns it.', 'Try to get all three stops of one island. Then you can build there.', 'Tap a player’s name to see their stops, and offer them a trade on your turn.'],
  seatColor: (seat) => FLAGS[seat % FLAGS.length]!.color,
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: false,
  order: 100,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const parts = [`$${s.startCash} to start`];
      parts.push(s.auctions ? 'Auctions' : 'No auctions');
      if (s.sandbarPot) parts.push('Sandbar pot');
      if (s.doubleHome) parts.push('Double pay at Home Pier');
      if (!s.evenBuild) parts.push('Build anywhere');
      if (s.timeLimit !== 'none') parts.push(`${s.timeLimit} minutes`);
      return parts.join(' · ');
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<1500 | 2000>(
          'Starting cash',
          [
            { value: 1500, text: '$1,500', sub: 'Normal' },
            { value: 2000, text: '$2,000', sub: 'Quicker' },
          ],
          () => get().startCash,
          (startCash) => set({ ...get(), startCash }),
          { disabled },
        ),
        segmented<'none' | '30' | '60'>(
          'Time limit',
          [
            { value: 'none', text: 'None', sub: 'Last one afloat' },
            { value: '30', text: '30 min', sub: 'Richest wins' },
            { value: '60', text: '60 min', sub: 'Richest wins' },
          ],
          () => get().timeLimit,
          (timeLimit) => set({ ...get(), timeLimit }),
          { disabled },
        ),
        h(
          'div',
          { class: 'toggles' },
          toggle(
            'Sealed-bid auctions',
            () => get().auctions,
            (auctions) => set({ ...get(), auctions }),
            { disabled, hint: 'Stops nobody buys go to the highest secret bid' },
          ),
          toggle(
            'Pot on the Sandbar',
            () => get().sandbarPot,
            (sandbarPot) => set({ ...get(), sandbarPot }),
            { disabled, hint: 'Fees and fines go to whoever stops there next' },
          ),
          toggle(
            'Double pay at Home Pier',
            () => get().doubleHome,
            (doubleHome) => set({ ...get(), doubleHome }),
            { disabled, hint: 'Stopping exactly there pays $300 instead of $150' },
          ),
          toggle(
            'Build evenly',
            () => get().evenBuild,
            (evenBuild) => set({ ...get(), evenBuild }),
            { disabled, hint: 'No stop may get two buildings ahead of the others on its island' },
          ),
        ),
      );
    },
  },
  engine,
  createUI,
  renderHero,
  renderResults,
};

export default game;
