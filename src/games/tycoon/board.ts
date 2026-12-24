/**
 * Solis Bay: a ferry line of 30 stops that winds between six islands. Names, prices, rents, the route and the
 * postcards are all this game's own.
 */
export type StopKind = 'home' | 'stop' | 'light' | 'yard' | 'card' | 'dues' | 'customs' | 'sandbar' | 'patrol';

export interface Island {
  name: string;
  color: string;
  stops: readonly number[];
  /** Price of each building. */
  build: number;
}

export interface Stop {
  name: string;
  kind: StopKind;
  island?: number;
  price?: number;
  /** Rent with 0 to 4 buildings. */
  rents?: readonly number[];
}

export const STOPS = 30;
export const SALARY = 150;
export const FINE = 60;
export const DUES = 120;
export const HOME = 0;
export const CUSTOMS = 13;
export const SANDBAR = 23;
export const PATROL = 25;
export const TOP_LEVEL = 4;
export const LEVELS = ['no buildings', 'a kiosk', 'a café', 'an inn', 'a grand hotel'] as const;
export const LIGHT_RENT = [30, 75, 160] as const;
export const YARD_RENT = [5, 12] as const;

export const ISLANDS: readonly Island[] = [
  { name: 'Reed Isle', color: '#e8cf8d', stops: [1, 2, 3], build: 60 },
  { name: 'Salt Isle', color: '#e58a86', stops: [6, 7, 8], build: 80 },
  { name: 'Fig Isle', color: '#86b88f', stops: [10, 11, 12], build: 100 },
  { name: 'Lantern Isle', color: '#f4a259', stops: [14, 15, 16], build: 130 },
  { name: 'Glass Isle', color: '#b79bd3', stops: [19, 20, 21], build: 160 },
  { name: 'Crown Isle', color: '#8fcbe4', stops: [26, 27, 28], build: 190 },
];

const st = (name: string, island: number, price: number, rents: readonly number[]): Stop => ({ name, kind: 'stop', island, price, rents });
const light = (name: string): Stop => ({ name, kind: 'light', price: 170 });
const yard = (name: string): Stop => ({ name, kind: 'yard', price: 130 });

export const BOARD: readonly Stop[] = [
  { name: 'Home Pier', kind: 'home' },
  st('Netmakers', 0, 90, [7, 40, 115, 240, 380]),
  st('Eel Steps', 0, 90, [7, 40, 115, 240, 380]),
  st('Reed Quay', 0, 110, [9, 50, 140, 290, 450]),
  { name: 'Postcard', kind: 'card' },
  light('South Light'),
  st('Saltworks', 1, 140, [11, 65, 175, 365, 570]),
  st('Brine Lane', 1, 140, [11, 65, 175, 365, 570]),
  st('Pan House', 1, 160, [13, 75, 200, 420, 650]),
  { name: 'Harbour Dues', kind: 'dues' },
  st('Mill Steps', 2, 180, [15, 85, 230, 470, 740]),
  st('Fig Terrace', 2, 180, [15, 85, 230, 470, 740]),
  st('Olive Court', 2, 200, [17, 95, 255, 525, 820]),
  { name: 'Customs', kind: 'customs' },
  st('Lantern Row', 3, 230, [20, 110, 290, 600, 940]),
  st('Wick Street', 3, 230, [20, 110, 290, 600, 940]),
  st('Paper Moon', 3, 260, [23, 125, 330, 680, 1060]),
  light('Middle Light'),
  { name: 'Postcard', kind: 'card' },
  st('Kiln Yard', 4, 290, [26, 140, 370, 760, 1180]),
  st('Prism Walk', 4, 290, [26, 140, 370, 760, 1180]),
  st('Mirror Basin', 4, 320, [30, 155, 410, 840, 1300]),
  yard('Ice House'),
  { name: 'Sandbar', kind: 'sandbar' },
  light('North Light'),
  { name: 'Coast Patrol', kind: 'patrol' },
  st('Gull Point', 5, 370, [36, 180, 470, 960, 1500]),
  st('Silk Harbour', 5, 370, [36, 180, 470, 960, 1500]),
  st('Palace Mole', 5, 430, [45, 215, 560, 1130, 1750]),
  yard('Boatyard'),
];

export const LIGHTS = BOARD.flatMap((s, i) => (s.kind === 'light' ? [i] : []));
export const YARDS = BOARD.flatMap((s, i) => (s.kind === 'yard' ? [i] : []));
export const OWNABLE = BOARD.flatMap((s, i) => (s.price ? [i] : []));
export const loanOf = (i: number): number => (BOARD[i]?.price ?? 0) / 2;
export const buildCost = (i: number): number => ISLANDS[BOARD[i]?.island ?? -1]?.build ?? 0;

/** The line on a grid of 5 columns and 6 rows (upright); a wide board swaps columns and rows. */
export const ROUTE: readonly (readonly [number, number])[] = [
  [0, 5], [1, 5], [1, 4], [2, 4], [2, 5], [3, 5], [4, 5], [4, 4], [3, 4], [3, 3],
  [4, 3], [4, 2], [4, 1], [4, 0], [3, 0], [3, 1], [3, 2], [2, 2], [2, 3], [1, 3],
  [1, 2], [1, 1], [2, 1], [2, 0], [1, 0], [0, 0], [0, 1], [0, 2], [0, 3], [0, 4],
];

export type CardEffect =
  | { k: 'cash'; n: number }
  | { k: 'each'; n: number }
  | { k: 'repairs'; small: number; grand: number }
  | { k: 'to'; stop: number }
  | { k: 'back'; n: number }
  | { k: 'nearest'; kind: 'light' | 'yard' }
  | { k: 'customs' }
  | { k: 'pass' };

export interface Postcard {
  title: string;
  text: string;
  fx: CardEffect;
}

export const CARDS: readonly Postcard[] = [
  { title: 'Fair wind', text: `Sail home to Home Pier and collect $${SALARY}.`, fx: { k: 'to', stop: HOME } },
  { title: 'Dinner at the palace', text: 'Sail to Palace Mole.', fx: { k: 'to', stop: 28 } },
  { title: 'Moonlight cruise', text: 'Sail to Paper Moon.', fx: { k: 'to', stop: 16 } },
  { title: 'Figs are ripe', text: 'Sail to Fig Terrace.', fx: { k: 'to', stop: 11 } },
  { title: 'Follow the light', text: 'Sail to the next lighthouse. If someone owns it, pay double.', fx: { k: 'nearest', kind: 'light' } },
  { title: 'Engine trouble', text: 'Sail to the next yard. If someone owns it, pay 12 times your roll.', fx: { k: 'nearest', kind: 'yard' } },
  { title: 'Wrong tide', text: 'Drift back 3 stops.', fx: { k: 'back', n: 3 } },
  { title: 'Papers, please', text: 'Go straight to Customs. No pay for passing Home Pier.', fx: { k: 'customs' } },
  { title: 'Harbour pass', text: 'Keep it. It gets you out of Customs once.', fx: { k: 'pass' } },
  { title: 'A friend in Customs', text: 'Keep it. It gets you out of Customs once.', fx: { k: 'pass' } },
  { title: 'Regatta prize', text: 'You won the small boats race. Collect $100.', fx: { k: 'cash', n: 100 } },
  { title: 'Sold out season', text: 'Every ferry was full. Collect $150.', fx: { k: 'cash', n: 150 } },
  { title: 'A pearl!', text: 'It was in your lunch. Collect $80.', fx: { k: 'cash', n: 80 } },
  { title: 'Lantern festival', text: 'Your stall did well. Collect $60.', fx: { k: 'cash', n: 60 } },
  { title: 'Lost parasol', text: 'It belonged to the mayor. Pay $40.', fx: { k: 'cash', n: -40 } },
  { title: 'Barnacles', text: 'The hull needs a scrape. Pay $90.', fx: { k: 'cash', n: -90 } },
  { title: 'New sails', text: 'The old ones blew away. Pay $120.', fx: { k: 'cash', n: -120 } },
  { title: 'Storm damage', text: 'Pay $30 for each building you own, and $110 for each grand hotel.', fx: { k: 'repairs', small: 30, grand: 110 } },
  { title: 'Your birthday', text: 'Collect $30 from every other player.', fx: { k: 'each', n: 30 } },
  { title: 'Drinks for the crew', text: 'Pay every other player $30.', fx: { k: 'each', n: -30 } },
];
export const PASS_CARDS = CARDS.flatMap((c, i) => (c.fx.k === 'pass' ? [i] : []));

/** The next stop of a kind after `from`. */
export const nextOf = (from: number, list: readonly number[]): number => list.find((i) => i > from) ?? list[0]!;

/** How often a boat ends up on each stop in the long run (dice, patrol and postcards). */
function landingOdds(): number[] {
  let p = new Array<number>(STOPS).fill(1 / STOPS);
  const drop = (out: number[], at: number, w: number) => {
    const kind = BOARD[at]!.kind;
    if (kind === 'patrol') out[CUSTOMS]! += w;
    else if (kind === 'card') {
      const each = w / CARDS.length;
      for (const { fx } of CARDS) {
        const to = fx.k === 'to' ? fx.stop : fx.k === 'back' ? at - fx.n : fx.k === 'nearest' ? nextOf(at, fx.kind === 'light' ? LIGHTS : YARDS) : fx.k === 'customs' ? CUSTOMS : at;
        out[to]! += each;
      }
    } else out[at]! += w;
  };
  for (let i = 0; i < 60; i++) {
    const next = new Array<number>(STOPS).fill(0);
    for (let from = 0; from < STOPS; from++) {
      for (let sum = 2; sum <= 12; sum++) drop(next, (from + sum) % STOPS, (p[from]! * (6 - Math.abs(sum - 7))) / 36);
    }
    p = next;
  }
  return p;
}
export const ODDS: readonly number[] = landingOdds();
