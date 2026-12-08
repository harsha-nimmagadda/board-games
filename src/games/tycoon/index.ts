import { h } from '../../ui/dom';
import { segmented, toggle } from '../../ui/widgets';
import type { GameDef } from '../types';
import {
  DEFAULT_SETTINGS,
  engine,
  parseSettings,
  type TycoonAction,
  type TycoonSettings,
  type TycoonState,
  type TycoonView,
} from './engine';
import { createUI } from './ui';

/** Home-card icon: coastal skyline tower, golden ₮ coin, and twin dice. viewBox 0 0 100 100. */
const icon = `
  <rect x="10" y="10" width="80" height="80" rx="12" fill="#e2edf4" stroke="#0f172a" stroke-width="2.6"/>
  <path d="M12 72 Q35 66 50 72 Q65 78 88 72 V88 H12 Z" fill="#0891b2" opacity="0.32"/>
  <!-- Harbour Tower -->
  <rect x="20" y="34" width="24" height="44" rx="3" fill="#1e293b" stroke="#0f172a" stroke-width="2"/>
  <polygon points="32,20 18,34 46,34" fill="#ea580c" stroke="#0f172a" stroke-width="2"/>
  <rect x="25" y="42" width="5" height="6" rx="1" fill="#fde047"/>
  <rect x="34" y="42" width="5" height="6" rx="1" fill="#fde047"/>
  <rect x="25" y="54" width="5" height="6" rx="1" fill="#fde047"/>
  <rect x="34" y="54" width="5" height="6" rx="1" fill="#fde047"/>
  <!-- Golden Currency Coin -->
  <circle cx="67" cy="40" r="16" fill="#f59e0b" stroke="#78350f" stroke-width="2.4"/>
  <circle cx="67" cy="40" r="11.5" fill="none" stroke="#fef3c7" stroke-width="1.4"/>
  <text x="67" y="45" text-anchor="middle" font-size="16" font-weight="800" fill="#78350f" font-family="sans-serif">₮</text>
  <!-- Pair of Dice -->
  <rect x="49" y="61" width="16" height="16" rx="3.5" fill="#fdfcf7" stroke="#0f172a" stroke-width="1.8"/>
  <circle cx="57" cy="69" r="2" fill="#dc2626"/>
  <rect x="68" y="65" width="16" height="16" rx="3.5" fill="#fdfcf7" stroke="#0f172a" stroke-width="1.8"/>
  <circle cx="73" cy="70" r="1.7" fill="#0f172a"/>
  <circle cx="79" cy="76" r="1.7" fill="#0f172a"/>`;

const game: GameDef<TycoonState, TycoonAction, TycoonView, TycoonSettings> = {
  id: 'tycoon',
  name: 'Tycoon',
  blurb: 'Buy coastal districts, build hotels, auction deeds, and outlast your rivals.',
  rules: [
    'Roll two dice and travel around Solis Bay. Rolling doubles grants another roll — three doubles in a row sends you to Lock-up.',
    'Land on an unowned district, ferry, or utility to buy it at list price, or send it to a sealed-bid auction.',
    'Own every street in a colour group to double base rent and build houses and hotels evenly.',
    'Tap any property on the board to view its deed, mortgage for cash, or build/sell structures; trade with rivals on your turn.',
    'Leave Lock-up by paying ₮50, using a Get-Out card, or rolling doubles within three turns.',
    'Last solvent player wins — or highest net worth when a match time limit expires.',
  ],
  minPlayers: 2,
  maxPlayers: 6,
  hiddenInfo: false,
  order: 100,
  icon,
  settings: {
    defaults: DEFAULT_SETTINGS,
    parse: parseSettings,
    summary(s) {
      const parts = [`₮${s.startCash} start`];
      parts.push(s.auctions ? 'Auctions on' : 'No auctions');
      if (s.freeParkingPot) parts.push('Plaza pot');
      if (s.doubleOnStart) parts.push('Double Start');
      if (!s.evenBuild) parts.push('Free build');
      if (s.timeLimit !== 'none') parts.push(`${s.timeLimit}m limit`);
      return parts.join(' · ');
    },
    form(get, set, disabled) {
      return h(
        'div',
        { class: 'settings-form' },
        segmented<1500 | 2000>(
          'Starting cash',
          [
            { value: 1500, text: '₮1,500', sub: 'Classic' },
            { value: 2000, text: '₮2,000', sub: 'Fast start' },
          ],
          () => get().startCash,
          (startCash) => set({ ...get(), startCash }),
          { disabled },
        ),
        segmented<'none' | '30' | '60'>(
          'Time limit',
          [
            { value: 'none', text: 'None', sub: 'Last standing' },
            { value: '30', text: '30 min', sub: 'Timed' },
            { value: '60', text: '60 min', sub: 'Extended' },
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
            { disabled, hint: 'Declined properties go to a simultaneous sealed-bid auction' },
          ),
          toggle(
            'Sunlit Plaza tax pot',
            () => get().freeParkingPot,
            (freeParkingPot) => set({ ...get(), freeParkingPot }),
            { disabled, hint: 'Taxes and bank fines collect in a pot won on Sunlit Plaza' },
          ),
          toggle(
            'Double salary on Start',
            () => get().doubleOnStart,
            (doubleOnStart) => set({ ...get(), doubleOnStart }),
            { disabled, hint: 'Landing exactly on Harbor Start pays ₮400 instead of ₮200' },
          ),
          toggle(
            'Even building rule',
            () => get().evenBuild,
            (evenBuild) => set({ ...get(), evenBuild }),
            { disabled, hint: 'Houses must be built and sold evenly across a colour group' },
          ),
        ),
      );
    },
  },
  engine,
  createUI,
};

export default game;
