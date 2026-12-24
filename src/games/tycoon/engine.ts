/**
 * Tycoon: pure, deterministic rules (see src/games/types.ts). Players sail the ferry line of Solis Bay, buy stops,
 * put up buildings on islands they own whole, bid in sealed auctions, trade, and try to stay afloat longest.
 */
import { makeRng, shuffle } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj, pick } from '../util';
import {
  BOARD,
  CARDS,
  CUSTOMS,
  DUES,
  FINE,
  HOME,
  ISLANDS,
  LEVELS,
  LIGHTS,
  LIGHT_RENT,
  OWNABLE,
  SALARY,
  STOPS,
  TOP_LEVEL,
  YARDS,
  YARD_RENT,
  buildCost,
  loanOf,
  nextOf,
} from './board';
import { botMove } from './bot';

/** Time for each sealed bid. It starts again after every bid, so a phone can go around the table. */
export const BID_MS = 40_000;
export const MAX_TRADES = 5;
const WEALTH_MAX = 160;

export interface TycoonSettings {
  startCash: 1500 | 2000;
  auctions: boolean;
  sandbarPot: boolean;
  doubleHome: boolean;
  timeLimit: 'none' | '30' | '60';
  evenBuild: boolean;
}

export const DEFAULT_SETTINGS: TycoonSettings = { startCash: 1500, auctions: true, sandbarPot: false, doubleHome: false, timeLimit: 'none', evenBuild: true };

export function parseSettings(x: unknown): TycoonSettings {
  const o = isObj(x) ? x : {};
  const d = DEFAULT_SETTINGS;
  return {
    startCash: o.startCash === 2000 ? 2000 : 1500,
    auctions: bool(o.auctions, d.auctions),
    sandbarPot: bool(o.sandbarPot, d.sandbarPot),
    doubleHome: bool(o.doubleHome, d.doubleHome),
    timeLimit: pick(o.timeLimit, ['none', '30', '60'] as const, d.timeLimit),
    evenBuild: bool(o.evenBuild, d.evenBuild),
  };
}

export interface Bundle {
  cash: number;
  stops: number[];
}
export interface Trade {
  from: Seat;
  to: Seat;
  give: Bundle;
  get: Bundle;
}
export interface Debt {
  amount: number;
  /** null: the harbour office. */
  to: Seat | null;
  why: string;
  toPot: boolean;
  /** Owed to every other player, this much each. */
  each: number;
  /** The Customs fine after a third try: then sail this far. */
  sail: number;
}
export interface LastMove {
  seat: Seat;
  from: number;
  path: number[];
  /** The dice were rolled for this move (not a postcard). */
  rolled: boolean;
  /** Taken to Customs. */
  towed: boolean;
}

export type Phase = 'roll' | 'buy' | 'card' | 'debt' | 'auction' | 'trade' | 'manage';

interface Common {
  names: string[];
  cash: number[];
  pos: number[];
  held: boolean[];
  tries: number[];
  out: boolean[];
  owner: (Seat | null)[];
  level: number[];
  pawned: boolean[];
  pot: number;
  turn: Seat;
  phase: Phase;
  doubles: number;
  roll: [number, number] | null;
  lastMove: LastMove | null;
  /** The postcard being read, or read last. */
  card: number | null;
  debt: Debt | null;
  trade: Trade | null;
  trades: number;
  /** What the last action did, in words. */
  say: string[];
  /** Counts boat moves; `turns` counts turns. */
  moves: number;
  turns: number;
  /** Net worth of everyone after each round. */
  wealth: number[][];
  rentIn: number[];
  over: boolean;
  winners: Seat[];
  endReason: 'afloat' | 'time' | null;
  timeLeftMs: number | null;
  settings: TycoonSettings;
}

export interface TycoonState extends Common {
  auction: { stop: number; by: Seat; bids: (number | null)[]; leftMs: number } | null;
  rng: number;
  deck: number[];
  /** Who holds each of the two harbour passes: card id to seat. */
  passes: { card: number; seat: Seat }[];
  lastTickAt: number;
  /** How long the last action takes to show, ms; bots wait for it. */
  pace: number;
  /** Turn number of each seat's last trade offer, so bots do not nag. */
  lastOffer: number[];
}

export interface TycoonView extends Common {
  auction: { stop: number; by: Seat; done: boolean[]; mine: number | null; leftMs: number } | null;
  passes: number[];
}

export type TycoonAction =
  | { t: 'roll' | 'fine' | 'pass' | 'buy' | 'decline' | 'card' | 'pay' | 'quit' | 'end' }
  | { t: 'bid'; amount: number }
  | { t: 'build' | 'sell' | 'pawn' | 'redeem'; stop: number }
  | { t: 'offer'; to: Seat; give: Bundle; get: Bundle }
  | { t: 'answer'; yes: boolean };

// ---------- Rules shared by the engine, the bots and the screen ----------

type Holdings = Pick<Common, 'owner' | 'level' | 'pawned'>;

export const money = (n: number): string => `$${n.toLocaleString('en-US')}`;
export const redeemCost = (stop: number): number => Math.ceil(loanOf(stop) * 1.1);
export const ownsIsland = (owner: readonly (Seat | null)[], seat: Seat, island: number): boolean => ISLANDS[island]!.stops.every((i) => owner[i] === seat);
const mates = (stop: number): readonly number[] => {
  const g = BOARD[stop]?.island;
  return g === undefined ? [] : ISLANDS[g]!.stops;
};
const count = (owner: readonly (Seat | null)[], seat: Seat, list: readonly number[]): number => list.reduce((n, i) => n + (owner[i] === seat ? 1 : 0), 0);

export function rentAt(s: Holdings, stop: number, dice: number, card = false): number {
  const def = BOARD[stop]!;
  const o = s.owner[stop];
  if (o === null || o === undefined || s.pawned[stop]) return 0;
  if (def.kind === 'light') return LIGHT_RENT[count(s.owner, o, LIGHTS) - 1]! * (card ? 2 : 1);
  if (def.kind === 'yard') return dice * (card ? YARD_RENT[1] : YARD_RENT[count(s.owner, o, YARDS) - 1]!);
  const lv = s.level[stop]!;
  return lv ? def.rents![lv]! : def.rents![0]! * (ownsIsland(s.owner, o, def.island!) ? 2 : 1);
}

export function canBuild(s: Holdings & Pick<Common, 'cash' | 'settings'>, seat: Seat, stop: number): boolean {
  const g = BOARD[stop]?.island;
  if (g === undefined || !ownsIsland(s.owner, seat, g) || s.level[stop]! >= TOP_LEVEL || s.cash[seat]! < buildCost(stop)) return false;
  if (mates(stop).some((i) => s.pawned[i])) return false;
  return !s.settings.evenBuild || mates(stop).every((i) => s.level[i]! >= s.level[stop]!);
}

export function canSell(s: Holdings & Pick<Common, 'settings'>, seat: Seat, stop: number): boolean {
  if (s.owner[stop] !== seat || !s.level[stop]) return false;
  return !s.settings.evenBuild || mates(stop).every((i) => s.level[i]! <= s.level[stop]!);
}

/** Stops with buildings on their island cannot be pawned or traded. */
export const isClear = (s: Pick<Common, 'owner' | 'level'>, seat: Seat, stop: number): boolean => s.owner[stop] === seat && !mates(stop).some((i) => s.level[i]);
export const canPawn = (s: Holdings, seat: Seat, stop: number): boolean => isClear(s, seat, stop) && !s.pawned[stop];
export const canRedeem = (s: Holdings & Pick<Common, 'cash'>, seat: Seat, stop: number): boolean => s.owner[stop] === seat && !!s.pawned[stop] && s.cash[seat]! >= redeemCost(stop);

/** The most cash a seat could raise by selling every building and pawning every stop. */
export function canRaise(s: Holdings & Pick<Common, 'cash'>, seat: Seat): number {
  return OWNABLE.reduce((n, i) => (s.owner[i] === seat ? n + (s.level[i]! * buildCost(i)) / 2 + (s.pawned[i] ? 0 : loanOf(i)) : n), s.cash[seat]!);
}

export function netWorth(s: Holdings & Pick<Common, 'cash' | 'out'>, seat: Seat): number {
  if (s.out[seat]) return 0;
  return OWNABLE.reduce((n, i) => (s.owner[i] === seat ? n + (s.pawned[i] ? loanOf(i) : BOARD[i]!.price!) + s.level[i]! * buildCost(i) : n), s.cash[seat]!);
}

// ---------- Changing a private copy of the state ----------

function draft(s: TycoonState): TycoonState {
  return {
    ...s,
    cash: s.cash.slice(),
    pos: s.pos.slice(),
    held: s.held.slice(),
    tries: s.tries.slice(),
    out: s.out.slice(),
    owner: s.owner.slice(),
    level: s.level.slice(),
    pawned: s.pawned.slice(),
    rentIn: s.rentIn.slice(),
    deck: s.deck.slice(),
    passes: s.passes.slice(),
    lastOffer: s.lastOffer.slice(),
    say: [],
  };
}

const afloat = (s: Common): Seat[] => s.names.flatMap((_, i) => (s.out[i] ? [] : [i]));

function nextTurn(d: TycoonState): void {
  const n = d.names.length;
  const was = d.turn;
  do d.turn = (d.turn + 1) % n;
  while (d.out[d.turn]);
  if (d.turn <= was) sample(d);
  d.phase = 'roll';
  d.doubles = 0;
  d.trades = 0;
  d.card = null;
  d.turns++;
}

/** Note everyone's worth. A long match keeps every second note, so the list stays short. */
function sample(d: TycoonState): void {
  d.wealth = [...d.wealth, d.names.map((_, i) => netWorth(d, i))];
  if (d.wealth.length > WEALTH_MAX) d.wealth = d.wealth.filter((_, i) => i % 2 === 0);
}

function finish(d: TycoonState, why: 'afloat' | 'time', winners: Seat[]): void {
  sample(d);
  d.over = true;
  d.endReason = why;
  d.winners = winners;
  d.debt = d.trade = d.auction = null;
}

function tow(d: TycoonState, seat: Seat): void {
  d.lastMove = { seat, from: d.pos[seat]!, path: [CUSTOMS], rolled: false, towed: true };
  d.moves++;
  d.pos[seat] = CUSTOMS;
  d.held[seat] = true;
  d.tries[seat] = 0;
  nextTurn(d);
}

/** Pay now, or stop until the money is there. */
function charge(d: TycoonState, seat: Seat, debt: Debt): void {
  if (d.cash[seat]! < debt.amount) {
    d.debt = debt;
    d.phase = 'debt';
    d.say.push(`${d.names[seat]} owes ${money(debt.amount)} ${debt.why}.`);
    return;
  }
  d.cash[seat]! -= debt.amount;
  d.debt = null;
  d.phase = 'manage';
  if (debt.each) for (const o of afloat(d)) o !== seat && (d.cash[o]! += debt.each);
  else if (debt.to !== null) {
    d.cash[debt.to]! += debt.amount;
    d.rentIn[debt.to]! += debt.amount;
  } else if (debt.toPot && d.settings.sandbarPot) d.pot += debt.amount;
  d.say.push(`${d.names[seat]} paid ${debt.to === null ? '' : `${d.names[debt.to]} `}${money(debt.amount)} ${debt.why}.`);
  if (debt.sail) {
    d.held[seat] = false;
    d.tries[seat] = 0;
    sail(d, seat, debt.sail, true);
  }
}
const owe = (amount: number, why: string, over: Partial<Debt> = {}): Debt => ({ amount, to: null, why, toPot: false, each: 0, sail: 0, ...over });

function sail(d: TycoonState, seat: Seat, steps: number, rolled: boolean, card = false): void {
  const from = d.pos[seat]!;
  const back = steps < 0;
  const path = Array.from({ length: Math.abs(steps) }, (_, i) => (from + (back ? -1 - i : 1 + i) + STOPS) % STOPS);
  const to = path[path.length - 1] ?? from;
  d.lastMove = { seat, from, path, rolled, towed: false };
  d.moves++;
  d.pos[seat] = to;
  if (!back && path.includes(HOME)) {
    const pay = to === HOME && d.settings.doubleHome ? SALARY * 2 : SALARY;
    d.cash[seat]! += pay;
    d.say.push(`${d.names[seat]} ${to === HOME ? 'reached' : 'passed'} Home Pier: +${money(pay)}.`);
  }
  land(d, seat, card);
}

function land(d: TycoonState, seat: Seat, card: boolean): void {
  const at = d.pos[seat]!;
  const def = BOARD[at]!;
  const who = d.names[seat]!;
  d.phase = 'manage';
  switch (def.kind) {
    case 'home':
      return;
    case 'customs':
      d.say.push(`${who} is only visiting Customs.`);
      return;
    case 'patrol':
      d.say.push(`The Coast Patrol took ${who} to Customs.`);
      return tow(d, seat);
    case 'sandbar':
      if (d.pot) {
        d.say.push(`${who} found ${money(d.pot)} on the Sandbar!`);
        d.cash[seat]! += d.pot;
        d.pot = 0;
      } else d.say.push(`${who} rests on the Sandbar.`);
      return;
    case 'dues':
      return charge(d, seat, owe(DUES, 'in Harbour Dues', { toPot: true }));
    case 'card': {
      d.card = d.deck.shift()!;
      if (CARDS[d.card]!.fx.k !== 'pass') d.deck.push(d.card);
      d.phase = 'card';
      d.say.push(`${who} got a postcard.`);
      return;
    }
  }
  const o = d.owner[at];
  if (o === null || o === undefined) {
    d.phase = 'buy';
    d.say.push(`${who} landed on ${def.name}. It is for sale.`);
  } else if (o === seat) d.say.push(`${who} is at ${def.name}, ${who}’s own stop.`);
  else if (d.pawned[at]) d.say.push(`${who} landed on ${def.name}. It is pawned, so there is no rent.`);
  else charge(d, seat, owe(rentAt(d, at, d.roll![0] + d.roll![1], card), `rent at ${def.name}`, { to: o }));
}

function rollDice(d: TycoonState, seat: Seat): void {
  const rng = makeRng(d.rng);
  const a = 1 + rng.int(6);
  const b = 1 + rng.int(6);
  d.rng = rng.state();
  d.roll = [a, b];
  d.card = null;
  const who = d.names[seat]!;
  if (d.held[seat]) {
    d.doubles = 0;
    if (a !== b && ++d.tries[seat]! < 3) {
      d.lastMove = { seat, from: CUSTOMS, path: [], rolled: true, towed: false };
      d.moves++;
      d.phase = 'manage';
      d.say.push(`${who} rolled ${a}-${b}. No double, so ${who} stays in Customs (try ${d.tries[seat]} of 3).`);
      return;
    }
    if (a !== b) return charge(d, seat, owe(FINE, 'to leave Customs after three tries', { toPot: true, sail: a + b }));
    d.held[seat] = false;
    d.tries[seat] = 0;
    d.say.push(`A double! ${who} leaves Customs.`);
  } else {
    d.doubles = a === b ? d.doubles + 1 : 0;
    if (d.doubles === 3) {
      d.say.push(`A third double in a row: the Coast Patrol took ${who} to Customs.`);
      tow(d, seat);
      d.lastMove = { ...d.lastMove!, rolled: true };
      return;
    }
  }
  sail(d, seat, a + b, true);
}

function readCard(d: TycoonState, seat: Seat): void {
  const id = d.card!;
  const c = CARDS[id]!;
  const fx = c.fx;
  const who = d.names[seat]!;
  const others = afloat(d).filter((o) => o !== seat);
  const at = d.pos[seat]!;
  const why = `(${c.title})`;
  d.phase = 'manage';
  switch (fx.k) {
    case 'cash':
      if (fx.n < 0) return charge(d, seat, owe(-fx.n, why, { toPot: true }));
      d.cash[seat]! += fx.n;
      d.say.push(`${who} got ${money(fx.n)} ${why}.`);
      return;
    case 'each': {
      if (fx.n < 0) return charge(d, seat, owe(-fx.n * others.length, why, others.length === 1 ? { to: others[0]! } : { each: -fx.n }));
      let sum = 0;
      for (const o of others) {
        const p = Math.min(d.cash[o]!, fx.n);
        d.cash[o]! -= p;
        sum += p;
      }
      d.cash[seat]! += sum;
      d.say.push(`${who} got ${money(sum)} from the others ${why}.`);
      return;
    }
    case 'repairs': {
      const sum = OWNABLE.reduce((n, i) => (d.owner[i] !== seat ? n : n + (d.level[i] === TOP_LEVEL ? fx.grand : d.level[i]! * fx.small)), 0);
      if (sum) return charge(d, seat, owe(sum, why, { toPot: true }));
      d.say.push(`${who} has no buildings to repair.`);
      return;
    }
    case 'to':
      return sail(d, seat, (fx.stop - at + STOPS) % STOPS || STOPS, false);
    case 'back':
      return sail(d, seat, -fx.n, false);
    case 'nearest':
      return sail(d, seat, (nextOf(at, fx.kind === 'light' ? LIGHTS : YARDS) - at + STOPS) % STOPS, false, true);
    case 'customs':
      d.say.push(`${who} goes to Customs ${why}.`);
      return tow(d, seat);
    case 'pass':
      d.passes.push({ card: id, seat });
      d.say.push(`${who} keeps a pass for Customs.`);
  }
}

function closeAuction(d: TycoonState): void {
  const { stop, by, bids } = d.auction!;
  const n = d.names.length;
  let best = 0;
  let win: Seat | null = null;
  // On a tie the first after the player who passed gets it
  for (let i = 1; i <= n; i++) {
    const o = (by + i) % n;
    if (!d.out[o] && (bids[o] ?? 0) > best) {
      best = bids[o]!;
      win = o;
    }
  }
  d.auction = null;
  d.phase = 'manage';
  if (win === null) d.say.push(`Nobody bid for ${BOARD[stop]!.name}.`);
  else {
    d.cash[win]! -= best;
    d.owner[stop] = win;
    d.say.push(`${d.names[win]} won ${BOARD[stop]!.name} with a bid of ${money(best)}.`);
  }
}

function goUnder(d: TycoonState, seat: Seat, to: Seat | null): void {
  for (const i of OWNABLE) {
    if (d.owner[i] !== seat) continue;
    d.cash[seat]! += (d.level[i]! * buildCost(i)) / 2;
    d.level[i] = 0;
    d.owner[i] = to;
    if (to === null) d.pawned[i] = false;
  }
  if (to !== null) d.cash[to]! += d.cash[seat]!;
  for (const p of d.passes) if (p.seat === seat && to === null) d.deck.push(p.card);
  d.passes = d.passes.flatMap((p) => (p.seat !== seat ? [p] : to === null ? [] : [{ card: p.card, seat: to }]));
  d.cash[seat] = 0;
  d.out[seat] = true;
  d.held[seat] = false;
  d.debt = null;
  d.say.push(`${d.names[seat]} is out${to === null ? ', and the stops are for sale again.' : `. ${d.names[to]} takes everything.`}`);
  const left = afloat(d);
  if (left.length === 1) finish(d, 'afloat', left);
  else nextTurn(d);
}

/** The rules: change `d` and say whether the action was legal. */
function step(d: TycoonState, seat: Seat, a: TycoonAction): boolean {
  const who = d.names[seat]!;
  if (d.phase === 'auction') {
    const q = d.auction!;
    if (a.t !== 'bid' || q.bids[seat] !== null || a.amount > d.cash[seat]!) return false;
    d.auction = { ...q, bids: q.bids.map((b, i) => (i === seat ? a.amount : b)), leftMs: BID_MS };
    if (d.auction.bids.every((b, i) => b !== null || d.out[i])) closeAuction(d);
    else d.say.push(`${who} has bid.`);
    return true;
  }
  if (d.phase === 'trade') {
    const q = d.trade!;
    if (a.t !== 'answer' || seat !== q.to) return false;
    d.trade = null;
    d.phase = 'manage';
    if (!a.yes) {
      d.say.push(`${who} said no to ${d.names[q.from]}’s trade.`);
      return true;
    }
    d.cash[q.from]! += q.get.cash - q.give.cash;
    d.cash[q.to]! += q.give.cash - q.get.cash;
    for (const i of q.give.stops) d.owner[i] = q.to;
    for (const i of q.get.stops) d.owner[i] = q.from;
    d.say.push(`${d.names[q.from]} and ${who} traded.`);
    return true;
  }
  if (seat !== d.turn) return false;

  if (a.t === 'sell' || a.t === 'pawn') {
    if (d.phase !== 'manage' && d.phase !== 'debt' && d.phase !== 'buy') return false;
    if (a.t === 'sell') {
      if (!canSell(d, seat, a.stop)) return false;
      d.level[a.stop]!--;
      d.cash[seat]! += buildCost(a.stop) / 2;
      d.say.push(`${who} sold a building at ${BOARD[a.stop]!.name}: +${money(buildCost(a.stop) / 2)}.`);
    } else {
      if (!canPawn(d, seat, a.stop)) return false;
      d.pawned[a.stop] = true;
      d.cash[seat]! += loanOf(a.stop);
      d.say.push(`${who} pawned ${BOARD[a.stop]!.name}: +${money(loanOf(a.stop))}.`);
    }
    return true;
  }

  switch (d.phase) {
    case 'roll':
      if (a.t === 'roll') return rollDice(d, seat), true;
      if (!d.held[seat]) return false;
      if (a.t === 'fine') {
        if (d.cash[seat]! < FINE) return false;
        d.cash[seat]! -= FINE;
        if (d.settings.sandbarPot) d.pot += FINE;
        d.say.push(`${who} paid ${money(FINE)} to leave Customs.`);
      } else if (a.t === 'pass') {
        const i = d.passes.findIndex((p) => p.seat === seat);
        if (i < 0) return false;
        d.deck.push(d.passes.splice(i, 1)[0]!.card);
        d.say.push(`${who} used a pass to leave Customs.`);
      } else return false;
      d.held[seat] = false;
      d.tries[seat] = 0;
      return true;

    case 'buy': {
      const at = d.pos[seat]!;
      const def = BOARD[at]!;
      if (a.t === 'buy') {
        if (d.cash[seat]! < def.price!) return false;
        d.cash[seat]! -= def.price!;
        d.owner[at] = seat;
        d.phase = 'manage';
        d.say.push(`${who} bought ${def.name} for ${money(def.price!)}.`);
        return true;
      }
      if (a.t !== 'decline') return false;
      if (d.settings.auctions) {
        d.phase = 'auction';
        d.auction = { stop: at, by: seat, bids: d.cash.map((c) => (c > 0 ? null : 0)), leftMs: BID_MS };
        d.say.push(`${def.name} goes to a sealed auction.`);
      } else {
        d.phase = 'manage';
        d.say.push(`${who} did not buy ${def.name}.`);
      }
      return true;
    }

    case 'card':
      if (a.t !== 'card') return false;
      readCard(d, seat);
      return true;

    case 'debt':
      if (a.t === 'pay') {
        if (d.cash[seat]! < d.debt!.amount) return false;
        charge(d, seat, d.debt!);
        return true;
      }
      // Giving up is only for those who cannot pay, whatever they sell
      if (a.t !== 'quit' || canRaise(d, seat) >= d.debt!.amount) return false;
      goUnder(d, seat, d.debt!.to);
      return true;

    case 'manage':
      if (a.t === 'build') {
        if (!canBuild(d, seat, a.stop)) return false;
        d.cash[seat]! -= buildCost(a.stop);
        d.level[a.stop]!++;
        d.say.push(`${who} built ${LEVELS[d.level[a.stop]!]} at ${BOARD[a.stop]!.name}.`);
        return true;
      }
      if (a.t === 'redeem') {
        if (!canRedeem(d, seat, a.stop)) return false;
        d.cash[seat]! -= redeemCost(a.stop);
        d.pawned[a.stop] = false;
        d.say.push(`${who} bought back ${BOARD[a.stop]!.name} for ${money(redeemCost(a.stop))}.`);
        return true;
      }
      if (a.t === 'offer') {
        const { to, give, get } = a;
        if (d.trades >= MAX_TRADES || to === seat || to >= d.names.length || d.out[to]) return false;
        if (give.cash > d.cash[seat]! || get.cash > d.cash[to]! || (give.cash && get.cash)) return false;
        if (!give.stops.length && !get.stops.length) return false;
        if (!give.stops.every((i) => isClear(d, seat, i)) || !get.stops.every((i) => isClear(d, to, i))) return false;
        d.trade = { from: seat, to, give, get };
        d.trades++;
        d.lastOffer[seat] = d.turns;
        d.phase = 'trade';
        d.say.push(`${who} offers ${d.names[to]} a trade.`);
        return true;
      }
      if (a.t !== 'end') return false;
      if (d.doubles) {
        d.phase = 'roll';
        d.card = null;
        d.say.push(`${who} rolled a double and goes again.`);
      } else nextTurn(d);
      return true;
  }
  return false;
}

// ---------- The engine ----------

export function init(players: PlayerInfo[], st: TycoonSettings, seed: number, now = 0): TycoonState {
  const rng = makeRng(seed);
  const settings = parseSettings(st);
  const zero = players.map(() => 0);
  const no = players.map(() => false);
  return {
    names: players.map((p) => p.name),
    cash: players.map(() => settings.startCash),
    pos: zero,
    held: no,
    tries: zero,
    out: no,
    owner: new Array(STOPS).fill(null),
    level: new Array(STOPS).fill(0),
    pawned: new Array(STOPS).fill(false),
    pot: 0,
    turn: 0,
    phase: 'roll',
    doubles: 0,
    roll: null,
    lastMove: null,
    card: null,
    debt: null,
    trade: null,
    trades: 0,
    say: [`Everyone starts at Home Pier with ${money(settings.startCash)}.`],
    moves: 0,
    turns: 0,
    wealth: [players.map(() => settings.startCash)],
    rentIn: zero,
    over: false,
    winners: [],
    endReason: null,
    timeLeftMs: settings.timeLimit === 'none' ? null : Number(settings.timeLimit) * 60_000,
    settings,
    auction: null,
    deck: shuffle(CARDS.map((_, i) => i), rng),
    rng: rng.state(),
    passes: [],
    lastTickAt: now,
    pace: 0,
    lastOffer: players.map(() => -99),
  };
}

function parseBundle(x: unknown): Bundle | null {
  if (!isObj(x) || !isInt(x.cash, 0, 1e7) || !isIntArray(x.stops, null, 0, STOPS - 1)) return null;
  if (x.stops.length > STOPS || new Set(x.stops).size !== x.stops.length) return null;
  return { cash: x.cash, stops: x.stops.slice() };
}

export function parseAction(x: unknown): TycoonAction | null {
  if (!isObj(x)) return null;
  switch (x.t) {
    case 'roll':
    case 'fine':
    case 'pass':
    case 'buy':
    case 'decline':
    case 'card':
    case 'pay':
    case 'quit':
    case 'end':
      return { t: x.t };
    case 'bid':
      return isInt(x.amount, 0, 1e7) ? { t: 'bid', amount: x.amount } : null;
    case 'build':
    case 'sell':
    case 'pawn':
    case 'redeem':
      return isInt(x.stop, 0, STOPS - 1) ? { t: x.t, stop: x.stop } : null;
    case 'offer': {
      const give = parseBundle(x.give);
      const get = parseBundle(x.get);
      return give && get && isInt(x.to, 0, 5) ? { t: 'offer', to: x.to, give, get } : null;
    }
    case 'answer':
      return typeof x.yes === 'boolean' ? { t: 'answer', yes: x.yes } : null;
    default:
      return null;
  }
}

export function apply(s: TycoonState, seat: Seat, a: TycoonAction, now = s.lastTickAt): TycoonState | null {
  if (s.over || !isInt(seat, 0, s.names.length - 1) || s.out[seat]) return null;
  const d = draft(s);
  if (!step(d, seat, a)) return null;
  // No clock was running, so nobody kept the time: a new auction starts from now
  if (s.timeLeftMs === null && !s.auction) d.lastTickAt = now;
  d.pace = d.moves !== s.moves ? 1200 + 140 * Math.min(12, d.lastMove!.path.length) + (d.phase === 'card' ? 1300 : 0) : 500;
  return d;
}

export function tick(s: TycoonState, now: number): TycoonState | null {
  const dt = now - s.lastTickAt;
  if (s.over || dt <= 0) return null;
  const { timeLeftMs: left, auction } = s;
  if (left === null && !auction) return null;
  const sec = (ms: number) => Math.ceil(ms / 1000);
  if (left !== null && left <= dt) {
    const d = draft(s);
    d.timeLeftMs = 0;
    const worth = d.names.map((_, i) => netWorth(d, i));
    const top = Math.max(...worth);
    finish(d, 'time', afloat(d).filter((i) => worth[i] === top));
    d.say.push('Time is up.');
    return d;
  }
  if (auction && auction.leftMs <= dt) {
    const d = draft(s);
    d.lastTickAt = now;
    if (left !== null) d.timeLeftMs = left - dt;
    closeAuction(d);
    return d;
  }
  // Only once a second, or every view would go over the wire five times as often
  if (!(left !== null && sec(left - dt) !== sec(left)) && !(auction && sec(auction.leftMs - dt) !== sec(auction.leftMs))) return null;
  return { ...s, lastTickAt: now, timeLeftMs: left === null ? null : left - dt, auction: auction && { ...auction, leftMs: auction.leftMs - dt } };
}

export function view(s: TycoonState, seat: Seat | null): TycoonView {
  const { rng: _r, deck: _d, lastTickAt: _l, pace: _p, lastOffer: _o, passes, auction, ...pub } = s;
  return {
    ...pub,
    passes: s.names.map((_, i) => passes.filter((p) => p.seat === i).length),
    auction: auction && { stop: auction.stop, by: auction.by, done: auction.bids.map((b) => b !== null), mine: seat === null ? null : (auction.bids[seat] ?? null), leftMs: auction.leftMs },
  };
}

const PHASES: readonly Phase[] = ['roll', 'buy', 'card', 'debt', 'auction', 'trade', 'manage'];
const isBool = (x: unknown): x is boolean => typeof x === 'boolean';
const isList = (x: unknown, len: number, ok: (v: unknown) => boolean): boolean => Array.isArray(x) && x.length === len && x.every(ok);
const isText = (x: unknown): boolean => typeof x === 'string' && x.length <= 240;

export function parseView(x: unknown): TycoonView | null {
  if (!isObj(x) || !Array.isArray(x.names)) return null;
  const n = x.names.length;
  const v = x as unknown as TycoonView;
  const seat = (q: unknown) => isInt(q, 0, n - 1);
  const stop = (q: unknown) => isInt(q, 0, STOPS - 1);
  const MAX = 1e8;
  if (n < 2 || n > 6 || !isList(v.names, n, (q) => isText(q) && (q as string).length <= 40)) return null;
  if (!isIntArray(v.cash, n, 0, MAX) || !isIntArray(v.pos, n, 0, STOPS - 1) || !isIntArray(v.tries, n, 0, 3) || !isIntArray(v.passes, n, 0, 2) || !isIntArray(v.rentIn, n, 0, MAX)) return null;
  if (!isList(v.held, n, isBool) || !isList(v.out, n, isBool) || !isList(v.pawned, STOPS, isBool)) return null;
  if (!isList(v.owner, STOPS, (q) => q === null || seat(q)) || !isIntArray(v.level, STOPS, 0, TOP_LEVEL)) return null;
  if (!isInt(v.pot, 0, MAX) || !seat(v.turn) || !PHASES.includes(v.phase) || !isInt(v.doubles, 0, 3)) return null;
  if (v.roll !== null && !isIntArray(v.roll, 2, 1, 6)) return null;
  const m: unknown = v.lastMove;
  if (m !== null && !(isObj(m) && seat(m.seat) && stop(m.from) && isIntArray(m.path, null, 0, STOPS - 1) && m.path.length <= STOPS && isBool(m.rolled) && isBool(m.towed))) return null;
  if (v.card !== null && !isInt(v.card, 0, CARDS.length - 1)) return null;
  const q: unknown = v.debt;
  if (q !== null && !(isObj(q) && isInt(q.amount, 1, MAX) && (q.to === null || seat(q.to)) && isText(q.why) && isBool(q.toPot) && isInt(q.each, 0, MAX) && isInt(q.sail, 0, 12))) return null;
  const t: unknown = v.trade;
  if (t !== null && !(isObj(t) && seat(t.from) && seat(t.to) && t.from !== t.to && parseBundle(t.give) && parseBundle(t.get))) return null;
  const u: unknown = v.auction;
  if (u !== null && !(isObj(u) && stop(u.stop) && seat(u.by) && isList(u.done, n, isBool) && (u.mine === null || isInt(u.mine, 0, MAX)) && isInt(u.leftMs, 0, BID_MS))) return null;
  // The phase and what it needs come together
  if ((v.phase === 'debt') !== (q !== null) || (v.phase === 'trade') !== (t !== null) || (v.phase === 'auction') !== (u !== null) || (v.phase === 'card' && v.card === null)) {
    if (!v.over) return null;
  }
  if (!isInt(v.trades, 0, MAX_TRADES) || !isInt(v.moves, 0, MAX) || !isInt(v.turns, 0, MAX)) return null;
  if (!Array.isArray(v.say) || v.say.length > 8 || !v.say.every(isText)) return null;
  if (!Array.isArray(v.wealth) || v.wealth.length < 1 || v.wealth.length > WEALTH_MAX || !v.wealth.every((r) => isIntArray(r, n, 0, MAX))) return null;
  if (!isBool(v.over) || !isIntArray(v.winners, null, 0, n - 1) || new Set(v.winners).size !== v.winners.length) return null;
  if (v.endReason !== null && v.endReason !== 'afloat' && v.endReason !== 'time') return null;
  if (v.timeLeftMs !== null && !isInt(v.timeLeftMs, 0, 3_600_000)) return null;
  const s: unknown = v.settings;
  if (!isObj(s)) return null;
  const clean = parseSettings(s);
  return (Object.keys(clean) as (keyof TycoonSettings)[]).every((k) => clean[k] === s[k]) ? v : null;
}

export function summary(v: TycoonView): ViewSummary {
  const scores = v.cash.map((c, i) => (v.out[i] ? 'Out' : money(c)));
  if (v.over) {
    const worth = money(Math.max(...v.winners.map((w) => netWorth(v, w))));
    return { toAct: [], scores, status: 'Game over', outcome: { winners: v.winners, text: v.endReason === 'time' ? `Time is up. Worth the most: ${worth}` : `The last one afloat, worth ${worth}` } };
  }
  const name = (i: Seat) => v.names[i] ?? '?';
  if (v.auction) {
    const toAct = v.auction.done.flatMap((b, i) => (b || v.out[i] ? [] : [i]));
    return { toAct, scores, status: `Sealed bids for ${BOARD[v.auction.stop]!.name}`, outcome: null };
  }
  if (v.trade) return { toAct: [v.trade.to], scores, status: `${name(v.trade.to)} answers a trade`, outcome: null };
  return { toAct: [v.turn], scores, status: `${name(v.turn)}'s turn`, outcome: null };
}

export const engine: GameEngine<TycoonState, TycoonAction, TycoonView, TycoonSettings> = {
  init,
  parseAction,
  apply,
  tick,
  view,
  parseView,
  summary,
  bot: botMove,
  botPauseMs: (s) => s.pace + 350,
};
