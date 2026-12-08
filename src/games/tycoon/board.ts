/**
 * Tycoon board data, decks, geometry, and precomputed landing probabilities for Solis Bay.
 * Original coastal-city districts, stations, utilities, and Fortune/Council cards.
 */
import type { Pt } from '../../board';

export type SquareKind =
  | 'start'
  | 'street'
  | 'station'
  | 'utility'
  | 'fortune'
  | 'council'
  | 'tax'
  | 'lockup'
  | 'rest'
  | 'goto-lockup';

export interface GroupInfo {
  id: number;
  name: string;
  color: string;
  dark: string;
  squares: readonly number[];
}

export interface SquareDef {
  id: number;
  name: string;
  shortName: string;
  kind: SquareKind;
  group?: number;
  price?: number;
  mortgage?: number;
  houseCost?: number;
  /** [base, 1 house, 2 houses, 3 houses, 4 houses, hotel] */
  rents?: readonly [number, number, number, number, number, number];
  taxAmount?: number;
}

export const SALARY = 200;
export const LOCKUP_FINE = 50;
export const LOCKUP_SQ = 10;
export const REST_SQ = 20;
export const GOTO_LOCKUP_SQ = 30;
export const START_SQ = 0;

export const GROUPS: readonly GroupInfo[] = [
  { id: 0, name: 'Timber Quay', color: '#a16207', dark: '#713f12', squares: [1, 3] },
  { id: 1, name: 'Lagoon', color: '#0891b2', dark: '#155e75', squares: [6, 8, 9] },
  { id: 2, name: 'Old Quarter', color: '#9333ea', dark: '#581c87', squares: [11, 13, 14] },
  { id: 3, name: 'Sunset Mile', color: '#ea580c', dark: '#9a3412', squares: [16, 18, 19] },
  { id: 4, name: 'Headland', color: '#dc2626', dark: '#991b1b', squares: [21, 23, 24] },
  { id: 5, name: 'Marina', color: '#ca8a04', dark: '#854d0e', squares: [26, 27, 29] },
  { id: 6, name: 'Emerald Bluff', color: '#16a34a', dark: '#166534', squares: [31, 32, 34] },
  { id: 7, name: 'Sovereign Bay', color: '#1d4ed8', dark: '#1e3a8a', squares: [37, 39] },
];

export const BOARD: readonly SquareDef[] = [
  { id: 0, name: 'Harbor Start', shortName: 'START', kind: 'start' },
  {
    id: 1,
    name: 'Saltmarsh Lane',
    shortName: 'Saltmarsh',
    kind: 'street',
    group: 0,
    price: 60,
    mortgage: 30,
    houseCost: 50,
    rents: [2, 10, 30, 90, 160, 250],
  },
  { id: 2, name: 'Council', shortName: 'Council', kind: 'council' },
  {
    id: 3,
    name: 'Kelp Pier',
    shortName: 'Kelp Pier',
    kind: 'street',
    group: 0,
    price: 60,
    mortgage: 30,
    houseCost: 50,
    rents: [4, 20, 60, 180, 320, 450],
  },
  { id: 4, name: 'Harbor Toll', shortName: 'Toll ₮200', kind: 'tax', taxAmount: 200 },
  { id: 5, name: 'North Ferry', shortName: 'N. Ferry', kind: 'station', price: 200, mortgage: 100 },
  {
    id: 6,
    name: 'Gull Cove',
    shortName: 'Gull Cove',
    kind: 'street',
    group: 1,
    price: 100,
    mortgage: 50,
    houseCost: 50,
    rents: [6, 30, 90, 270, 400, 550],
  },
  { id: 7, name: 'Fortune', shortName: 'Fortune', kind: 'fortune' },
  {
    id: 8,
    name: 'Shellwalk',
    shortName: 'Shellwalk',
    kind: 'street',
    group: 1,
    price: 100,
    mortgage: 50,
    houseCost: 50,
    rents: [6, 30, 90, 270, 400, 550],
  },
  {
    id: 9,
    name: 'Tidepool Terrace',
    shortName: 'Tidepool',
    kind: 'street',
    group: 1,
    price: 120,
    mortgage: 60,
    houseCost: 50,
    rents: [8, 40, 100, 300, 450, 600],
  },
  { id: 10, name: 'Lock-up', shortName: 'LOCK-UP', kind: 'lockup' },
  {
    id: 11,
    name: 'Lantern Alley',
    shortName: 'Lantern',
    kind: 'street',
    group: 2,
    price: 140,
    mortgage: 70,
    houseCost: 100,
    rents: [10, 50, 150, 450, 625, 750],
  },
  { id: 12, name: 'Solis Power Grid', shortName: 'Power Grid', kind: 'utility', price: 150, mortgage: 75 },
  {
    id: 13,
    name: 'Coral Market',
    shortName: 'Coral Mkt',
    kind: 'street',
    group: 2,
    price: 140,
    mortgage: 70,
    houseCost: 100,
    rents: [10, 50, 150, 450, 625, 750],
  },
  {
    id: 14,
    name: 'Saffron Quay',
    shortName: 'Saffron',
    kind: 'street',
    group: 2,
    price: 160,
    mortgage: 80,
    houseCost: 100,
    rents: [12, 60, 180, 500, 700, 900],
  },
  { id: 15, name: 'Metro Central', shortName: 'Metro Ctrl', kind: 'station', price: 200, mortgage: 100 },
  {
    id: 16,
    name: 'Driftwood Row',
    shortName: 'Driftwood',
    kind: 'street',
    group: 3,
    price: 180,
    mortgage: 90,
    houseCost: 100,
    rents: [14, 70, 200, 550, 750, 950],
  },
  { id: 17, name: 'Council', shortName: 'Council', kind: 'council' },
  {
    id: 18,
    name: 'Breeze Boulevard',
    shortName: 'Breeze Blvd',
    kind: 'street',
    group: 3,
    price: 180,
    mortgage: 90,
    houseCost: 100,
    rents: [14, 70, 200, 550, 750, 950],
  },
  {
    id: 19,
    name: 'Pelican Wharf',
    shortName: 'Pelican',
    kind: 'street',
    group: 3,
    price: 200,
    mortgage: 100,
    houseCost: 100,
    rents: [16, 80, 220, 600, 800, 1000],
  },
  { id: 20, name: 'Sunlit Plaza', shortName: 'PLAZA', kind: 'rest' },
  {
    id: 21,
    name: 'Beacon Hill',
    shortName: 'Beacon Hill',
    kind: 'street',
    group: 4,
    price: 220,
    mortgage: 110,
    houseCost: 150,
    rents: [18, 90, 250, 700, 875, 1050],
  },
  { id: 22, name: 'Fortune', shortName: 'Fortune', kind: 'fortune' },
  {
    id: 23,
    name: 'Lighthouse Road',
    shortName: 'Lighthouse',
    kind: 'street',
    group: 4,
    price: 220,
    mortgage: 110,
    houseCost: 150,
    rents: [18, 90, 250, 700, 875, 1050],
  },
  {
    id: 24,
    name: 'Osprey Point',
    shortName: 'Osprey Pt',
    kind: 'street',
    group: 4,
    price: 240,
    mortgage: 120,
    houseCost: 150,
    rents: [20, 100, 300, 750, 925, 1100],
  },
  { id: 25, name: 'East Pier Rail', shortName: 'East Rail', kind: 'station', price: 200, mortgage: 100 },
  {
    id: 26,
    name: 'Amber Promenade',
    shortName: 'Amber',
    kind: 'street',
    group: 5,
    price: 260,
    mortgage: 130,
    houseCost: 150,
    rents: [22, 110, 330, 800, 975, 1150],
  },
  {
    id: 27,
    name: 'Marina Crescent',
    shortName: 'Marina',
    kind: 'street',
    group: 5,
    price: 260,
    mortgage: 130,
    houseCost: 150,
    rents: [22, 110, 330, 800, 975, 1150],
  },
  { id: 28, name: 'Bay Waterworks', shortName: 'Waterworks', kind: 'utility', price: 150, mortgage: 75 },
  {
    id: 29,
    name: 'Starboard Avenue',
    shortName: 'Starboard',
    kind: 'street',
    group: 5,
    price: 280,
    mortgage: 140,
    houseCost: 150,
    rents: [24, 120, 360, 850, 1025, 1200],
  },
  { id: 30, name: 'Go to Lock-up', shortName: 'TO LOCK', kind: 'goto-lockup' },
  {
    id: 31,
    name: 'Cypress Gardens',
    shortName: 'Cypress',
    kind: 'street',
    group: 6,
    price: 300,
    mortgage: 150,
    houseCost: 200,
    rents: [26, 130, 390, 900, 1100, 1275],
  },
  {
    id: 32,
    name: 'Cliffside Drive',
    shortName: 'Cliffside',
    kind: 'street',
    group: 6,
    price: 300,
    mortgage: 150,
    houseCost: 200,
    rents: [26, 130, 390, 900, 1100, 1275],
  },
  { id: 33, name: 'Council', shortName: 'Council', kind: 'council' },
  {
    id: 34,
    name: 'Emerald Bay',
    shortName: 'Emerald',
    kind: 'street',
    group: 6,
    price: 320,
    mortgage: 160,
    houseCost: 200,
    rents: [28, 150, 450, 1000, 1200, 1400],
  },
  { id: 35, name: 'South Skytram', shortName: 'Skytram', kind: 'station', price: 200, mortgage: 100 },
  { id: 36, name: 'Fortune', shortName: 'Fortune', kind: 'fortune' },
  {
    id: 37,
    name: 'Royal Breakwater',
    shortName: 'Breakwater',
    kind: 'street',
    group: 7,
    price: 350,
    mortgage: 175,
    houseCost: 200,
    rents: [35, 175, 500, 1100, 1300, 1500],
  },
  { id: 38, name: 'Luxury Levy', shortName: 'Levy ₮100', kind: 'tax', taxAmount: 100 },
  {
    id: 39,
    name: 'Sovereign Crest',
    shortName: 'Sovereign',
    kind: 'street',
    group: 7,
    price: 400,
    mortgage: 200,
    houseCost: 200,
    rents: [50, 200, 600, 1400, 1700, 2000],
  },
];

export const STATIONS = [5, 15, 25, 35] as const;
export const UTILITIES = [12, 28] as const;
export const OWNABLE_SQUARES = BOARD.filter((sq) => sq.price !== undefined).map((sq) => sq.id);

export type DeckKind = 'fortune' | 'council';

export type CardEffect =
  | { kind: 'cash'; amount: number }
  | { kind: 'eachPlayer'; amount: number }
  | { kind: 'repairs'; perHouse: number; perHotel: number }
  | { kind: 'moveTo'; target: number; collectStart: boolean }
  | { kind: 'moveRel'; delta: number }
  | { kind: 'nearest'; targetType: 'station' | 'utility'; mult: number }
  | { kind: 'gotoLockup' }
  | { kind: 'getOutCard' };

export interface CardDef {
  id: number;
  deck: DeckKind;
  title: string;
  text: string;
  effect: CardEffect;
}

export const FORTUNE_CARDS: readonly CardDef[] = [
  { id: 0, deck: 'fortune', title: 'Clear Skies', text: 'Advance to Harbor Start and collect salary.', effect: { kind: 'moveTo', target: 0, collectStart: true } },
  { id: 1, deck: 'fortune', title: 'Coastal Express', text: 'Advance to Beacon Hill. Collect salary if you pass Start.', effect: { kind: 'moveTo', target: 21, collectStart: true } },
  { id: 2, deck: 'fortune', title: 'Sovereign Invitation', text: 'Advance to Sovereign Crest.', effect: { kind: 'moveTo', target: 39, collectStart: true } },
  { id: 3, deck: 'fortune', title: 'Ferry Pass', text: 'Sail to North Ferry. Collect salary if you pass Start.', effect: { kind: 'moveTo', target: 5, collectStart: true } },
  { id: 4, deck: 'fortune', title: 'Market Tour', text: 'Advance to Lantern Alley. Collect salary if you pass Start.', effect: { kind: 'moveTo', target: 11, collectStart: true } },
  { id: 5, deck: 'fortune', title: 'Express Transit', text: 'Advance to the nearest Station. If owned, pay double rent.', effect: { kind: 'nearest', targetType: 'station', mult: 2 } },
  { id: 6, deck: 'fortune', title: 'Grid Inspection', text: 'Advance to the nearest Utility. If owned, pay 10× dice roll.', effect: { kind: 'nearest', targetType: 'utility', mult: 10 } },
  { id: 7, deck: 'fortune', title: 'Harbor Dividend', text: 'Port bonds mature. Collect ₮150.', effect: { kind: 'cash', amount: 150 } },
  { id: 8, deck: 'fortune', title: 'Regatta Winner', text: 'Your yacht club places first! Collect ₮50.', effect: { kind: 'cash', amount: 50 } },
  { id: 9, deck: 'fortune', title: 'Sea Breeze Detour', text: 'Go back 3 spaces.', effect: { kind: 'moveRel', delta: -3 } },
  { id: 10, deck: 'fortune', title: 'Storm Surge', text: 'Seawall repairs: pay ₮25 per house and ₮100 per hotel.', effect: { kind: 'repairs', perHouse: 25, perHotel: 100 } },
  { id: 11, deck: 'fortune', title: 'Docking Fine', text: 'Overstayed berth limit. Pay ₮15.', effect: { kind: 'cash', amount: -15 } },
  { id: 12, deck: 'fortune', title: 'Civic Gala', text: 'Host the harbor gala: pay ₮50 to each active player.', effect: { kind: 'eachPlayer', amount: -50 } },
  { id: 13, deck: 'fortune', title: 'Harbor Bailout', text: 'Keep this card to leave Lock-up free on a future turn.', effect: { kind: 'getOutCard' } },
  { id: 14, deck: 'fortune', title: 'Curfew Breach', text: 'Go straight to Lock-up. Do not pass Start.', effect: { kind: 'gotoLockup' } },
  { id: 15, deck: 'fortune', title: 'Tourism Boom', text: 'Festival weekend swells bookings. Collect ₮100.', effect: { kind: 'cash', amount: 100 } },
];

export const COUNCIL_CARDS: readonly CardDef[] = [
  { id: 0, deck: 'council', title: 'Civic Rebate', text: 'Advance to Harbor Start and collect salary.', effect: { kind: 'moveTo', target: 0, collectStart: true } },
  { id: 1, deck: 'council', title: 'Treasury Grant', text: 'City development grant approved. Collect ₮200.', effect: { kind: 'cash', amount: 200 } },
  { id: 2, deck: 'council', title: 'Seaport Audit', text: 'Accounting error in your favour! Collect ₮100.', effect: { kind: 'cash', amount: 100 } },
  { id: 3, deck: 'council', title: 'Ferry Subsidy', text: 'Transit refund issued. Collect ₮45.', effect: { kind: 'cash', amount: 45 } },
  { id: 4, deck: 'council', title: 'Harbor Heritage', text: 'Preservation bonus awarded. Collect ₮25.', effect: { kind: 'cash', amount: 25 } },
  { id: 5, deck: 'council', title: 'Bond Yield', text: 'Municipal interest payout. Collect ₮50.', effect: { kind: 'cash', amount: 50 } },
  { id: 6, deck: 'council', title: 'Pier Charter', text: 'Collect ₮50 from every active player for pier access.', effect: { kind: 'eachPlayer', amount: 50 } },
  { id: 7, deck: 'council', title: 'Clinic Levy', text: 'Harbor health clinic fee. Pay ₮50.', effect: { kind: 'cash', amount: -50 } },
  { id: 8, deck: 'council', title: 'School Dredging', text: 'Bay education & channel fund. Pay ₮100.', effect: { kind: 'cash', amount: -100 } },
  { id: 9, deck: 'council', title: 'Maritime License', text: 'Annual port license renewal. Pay ₮150.', effect: { kind: 'cash', amount: -150 } },
  { id: 10, deck: 'council', title: 'Street Assessment', text: 'Paving assessment: pay ₮40 per house and ₮115 per hotel.', effect: { kind: 'repairs', perHouse: 40, perHotel: 115 } },
  { id: 11, deck: 'council', title: 'Mayor’s Pardon', text: 'Keep this card to leave Lock-up free on a future turn.', effect: { kind: 'getOutCard' } },
  { id: 12, deck: 'council', title: 'Port Warrant', text: 'Go straight to Lock-up. Do not pass Start.', effect: { kind: 'gotoLockup' } },
  { id: 13, deck: 'council', title: 'Fishery Share', text: 'Seasonal catch dividend. Collect ₮100.', effect: { kind: 'cash', amount: 100 } },
  { id: 14, deck: 'council', title: 'Lightship Duty', text: 'Beacon upkeep surcharge. Pay ₮20.', effect: { kind: 'cash', amount: -20 } },
  { id: 15, deck: 'council', title: 'Charter Refund', text: 'Overpaid mooring dues returned. Collect ₮20.', effect: { kind: 'cash', amount: 20 } },
];

export function getCard(deck: DeckKind, id: number): CardDef {
  return (deck === 'fortune' ? FORTUNE_CARDS : COUNCIL_CARDS)[id]!;
}

/** Map square index (0..39) to 11×11 perimeter grid coordinates (col 0..10, row 0..10). */
export function squareToCell(sq: number): { col: number; row: number } {
  const s = ((sq % 40) + 40) % 40;
  if (s <= 10) return { col: 10 - s, row: 10 };
  if (s <= 20) return { col: 0, row: 20 - s };
  if (s <= 30) return { col: s - 20, row: 0 };
  return { col: 10, row: s - 30 };
}

export function cellToSquare(col: number, row: number): number | null {
  if (row === 10 && col >= 0 && col <= 10) return 10 - col;
  if (col === 0 && row >= 0 && row <= 10) return 20 - row;
  if (row === 0 && col >= 0 && col <= 10) return 20 + col;
  if (col === 10 && row >= 0 && row <= 10) return 30 + row;
  return null;
}

export type SideEdge = 'bottom' | 'left' | 'top' | 'right' | 'corner';

export interface SquareBox {
  x: number;
  y: number;
  w: number;
  h: number;
  side: SideEdge;
}

export const CORNER_RATIO = 1.45;
export const BOARD_UNITS = 9 + 2 * CORNER_RATIO; // 11.9

/** Exact rectangle of square `sq` (0..39) inside a board square at `(bx, by)` of side `size`. */
export function squareRect(bx: number, by: number, size: number, sq: number): SquareBox {
  const u = size / BOARD_UNITS;
  const c = CORNER_RATIO * u;
  const { col, row } = squareToCell(sq);
  const x = col === 0 ? bx : bx + c + (col - 1) * u;
  const y = row === 0 ? by : by + c + (row - 1) * u;
  const w = col === 0 || col === 10 ? c : u;
  const h = row === 0 || row === 10 ? c : u;

  let side: SideEdge = 'corner';
  if ((col === 0 || col === 10) && (row === 0 || row === 10)) side = 'corner';
  else if (row === 10) side = 'bottom';
  else if (col === 0) side = 'left';
  else if (row === 0) side = 'top';
  else side = 'right';

  return { x, y, w, h, side };
}

export function squareCenter(bx: number, by: number, size: number, sq: number): Pt {
  const r = squareRect(bx, by, size, sq);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

export function boardInnerRect(bx: number, by: number, size: number): { x: number; y: number; w: number; h: number } {
  const u = size / BOARD_UNITS;
  const c = CORNER_RATIO * u;
  return { x: bx + c, y: by + c, w: 9 * u, h: 9 * u };
}

export function hitBoardSquare(bx: number, by: number, size: number, p: Pt): number | null {
  if (p.x < bx || p.y < by || p.x > bx + size || p.y > by + size) return null;
  const u = size / BOARD_UNITS;
  const c = CORNER_RATIO * u;
  const lx = p.x - bx;
  const ly = p.y - by;

  let col: number;
  if (lx < c) col = 0;
  else if (lx >= c + 9 * u) col = 10;
  else col = 1 + Math.floor((lx - c) / u);

  let row: number;
  if (ly < c) row = 0;
  else if (ly >= c + 9 * u) row = 10;
  else row = 1 + Math.floor((ly - c) / u);

  return cellToSquare(col, row);
}

/** Precompute approximate steady-state landing probabilities (2d6 + Go-to-Lockup + movement cards). */
function computeLandingProbs(): readonly number[] {
  const T = Array.from({ length: 40 }, () => new Float64Array(40));
  const twoDiceProb = (sum: number): number => (6 - Math.abs(sum - 7)) / 36;

  const resolveSquare = (sq: number, weight: number, row: Float64Array) => {
    if (sq === GOTO_LOCKUP_SQ) {
      row[LOCKUP_SQ]! += weight;
      return;
    }
    const def = BOARD[sq]!;
    if (def.kind === 'fortune') {
      const moveCards = FORTUNE_CARDS.filter(
        (c) => c.effect.kind === 'moveTo' || c.effect.kind === 'moveRel' || c.effect.kind === 'nearest' || c.effect.kind === 'gotoLockup',
      );
      const stayProb = (FORTUNE_CARDS.length - moveCards.length) / FORTUNE_CARDS.length;
      row[sq]! += weight * stayProb;
      const perCard = weight / FORTUNE_CARDS.length;
      for (const c of moveCards) {
        if (c.effect.kind === 'moveTo') row[c.effect.target]! += perCard;
        else if (c.effect.kind === 'gotoLockup') row[LOCKUP_SQ]! += perCard;
        else if (c.effect.kind === 'moveRel') row[(sq + c.effect.delta + 40) % 40]! += perCard;
        else if (c.effect.kind === 'nearest') {
          const list = c.effect.targetType === 'station' ? STATIONS : UTILITIES;
          const dest = list.find((idx) => idx > sq) ?? list[0]!;
          row[dest]! += perCard;
        }
      }
      return;
    }
    if (def.kind === 'council') {
      const pLockup = 1 / COUNCIL_CARDS.length;
      const pStart = 1 / COUNCIL_CARDS.length;
      row[LOCKUP_SQ]! += weight * pLockup;
      row[START_SQ]! += weight * pStart;
      row[sq]! += weight * (1 - pLockup - pStart);
      return;
    }
    row[sq]! += weight;
  };

  for (let from = 0; from < 40; from++) {
    // Include ~1/216 chance of triple doubles sending straight to lock-up
    const tripleProb = 1 / 216;
    T[from]![LOCKUP_SQ]! += tripleProb;
    const rem = 1 - tripleProb;
    for (let sum = 2; sum <= 12; sum++) {
      const dest = (from + sum) % 40;
      resolveSquare(dest, rem * twoDiceProb(sum), T[from]!);
    }
  }

  let dist = new Float64Array(40).fill(1 / 40);
  for (let iter = 0; iter < 80; iter++) {
    const next = new Float64Array(40);
    for (let i = 0; i < 40; i++) {
      const p = dist[i]!;
      if (p === 0) continue;
      const row = T[i]!;
      for (let j = 0; j < 40; j++) next[j]! += p * row[j]!;
    }
    dist = next;
  }
  return Array.from(dist);
}

export const LANDING_PROBS: readonly number[] = computeLandingProbs();
