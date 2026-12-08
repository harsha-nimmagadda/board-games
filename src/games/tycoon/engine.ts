/**
 * Tycoon: pure, deterministic property-trading board game engine (see src/games/types.ts and PLAN.md).
 * Solis Bay edition: 40 squares, 8 street groups, 4 stations, 2 utilities, Fortune & Council decks,
 * sealed-bid auctions with timer, trading, lock-up, even-build houses/hotels, mortgage & bankruptcy.
 */
import { makeRng, shuffle } from '../rng';
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isIntArray, isObj, pick } from '../util';
import {
  BOARD,
  COUNCIL_CARDS,
  FORTUNE_CARDS,
  GROUPS,
  LOCKUP_FINE,
  LOCKUP_SQ,
  OWNABLE_SQUARES,
  SALARY,
  START_SQ,
  STATIONS,
  UTILITIES,
  getCard,
  type DeckKind,
} from './board';
import { botMove } from './bot';

export const AUCTION_DURATION_MS = 20_000;
export const MAX_TRADES_PER_TURN = 8;

export interface TycoonSettings {
  startCash: 1500 | 2000;
  auctions: boolean;
  freeParkingPot: boolean;
  doubleOnStart: boolean;
  timeLimit: 'none' | '30' | '60';
  evenBuild: boolean;
}

export const DEFAULT_SETTINGS: TycoonSettings = {
  startCash: 1500,
  auctions: true,
  freeParkingPot: false,
  doubleOnStart: false,
  timeLimit: 'none',
  evenBuild: true,
};

export function parseSettings(x: unknown): TycoonSettings {
  const o = isObj(x) ? x : {};
  const startCash = o.startCash === 2000 ? 2000 : o.startCash === 1500 ? 1500 : DEFAULT_SETTINGS.startCash;
  return {
    startCash,
    auctions: bool(o.auctions, DEFAULT_SETTINGS.auctions),
    freeParkingPot: bool(o.freeParkingPot, DEFAULT_SETTINGS.freeParkingPot),
    doubleOnStart: bool(o.doubleOnStart, DEFAULT_SETTINGS.doubleOnStart),
    timeLimit: pick(o.timeLimit, ['none', '30', '60'] as const, DEFAULT_SETTINGS.timeLimit),
    evenBuild: bool(o.evenBuild, DEFAULT_SETTINGS.evenBuild),
  };
}

export interface TradeBundle {
  cash: number;
  props: number[];
}

export interface PendingTrade {
  from: Seat;
  to: Seat;
  give: TradeBundle;
  get: TradeBundle;
}

export interface PendingDebt {
  amount: number;
  creditor: Seat | null;
  reason: string;
  /** Non-null when debt is the forced 3rd-turn lock-up fine before moving. */
  afterRoll?: number;
  /** True when payment to bank should feed the Sunlit Plaza pot if freeParkingPot is on. */
  toPot?: boolean;
  /** Non-null when debt is owed equally to every other active player. */
  eachOther?: number;
}

export interface AuctionState {
  sq: number;
  decliner: Seat;
  bids: (number | null)[];
  durationMs: number;
  remainingMs: number;
}

export interface AuctionView {
  sq: number;
  decliner: Seat;
  bidsSubmitted: boolean[];
  myBid: number | null;
  durationMs: number;
  remainingMs: number;
}

export interface DrawnCard {
  deck: DeckKind;
  id: number;
  by: Seat;
}

export interface TycoonLastMove {
  seat: Seat;
  d1: number;
  d2: number;
  from: number;
  path: number[];
  to: number;
  passedStart: boolean;
  sentToLockup: boolean;
  rolled: boolean;
}

export type TycoonPhase = 'roll' | 'land' | 'auction' | 'manage' | 'trade';
export type LandKind = 'buy' | 'card' | 'pay' | null;

export interface TycoonState {
  names: string[];
  cash: number[];
  positions: number[];
  inLockup: boolean[];
  lockupTurns: number[];
  bankrupt: boolean[];
  owners: (Seat | null)[];
  houses: number[];
  mortgaged: boolean[];
  pot: number;
  turn: Seat;
  phase: TycoonPhase;
  landKind: LandKind;
  doublesStreak: number;
  lastRoll: [number, number] | null;
  lastMove: TycoonLastMove | null;
  drawnCard: DrawnCard | null;
  lastCard: DrawnCard | null;
  pendingDebt: PendingDebt | null;
  auction: AuctionState | null;
  pendingTrade: PendingTrade | null;
  tradesThisTurn: number;
  log: string[];
  moves: number;
  turnCount: number;
  over: boolean;
  winners: Seat[];
  endReason: 'elimination' | 'time' | null;
  timeLimitMs: number | null;
  timeRemainingMs: number | null;
  settings: TycoonSettings;
  // Server-only fields
  rng: number;
  fortuneDeck: number[];
  councilDeck: number[];
  heldGetOutFortune: Seat | null;
  heldGetOutCouncil: Seat | null;
  lastTickAt: number;
}

export interface TycoonView {
  names: string[];
  cash: number[];
  positions: number[];
  inLockup: boolean[];
  lockupTurns: number[];
  getOutCards: number[];
  bankrupt: boolean[];
  owners: (Seat | null)[];
  houses: number[];
  mortgaged: boolean[];
  pot: number;
  turn: Seat;
  phase: TycoonPhase;
  landKind: LandKind;
  doublesStreak: number;
  lastRoll: [number, number] | null;
  lastMove: TycoonLastMove | null;
  drawnCard: DrawnCard | null;
  lastCard: DrawnCard | null;
  pendingDebt: PendingDebt | null;
  auction: AuctionView | null;
  pendingTrade: PendingTrade | null;
  tradesThisTurn: number;
  log: string[];
  moves: number;
  turnCount: number;
  over: boolean;
  winners: Seat[];
  endReason: 'elimination' | 'time' | null;
  timeLimitMs: number | null;
  timeRemainingMs: number | null;
  settings: TycoonSettings;
}

export type TycoonAction =
  | { t: 'roll' }
  | { t: 'payFine' }
  | { t: 'useCard' }
  | { t: 'buy' }
  | { t: 'decline' }
  | { t: 'bid'; amount: number }
  | { t: 'card' }
  | { t: 'pay' }
  | { t: 'bankrupt' }
  | { t: 'build'; sq: number }
  | { t: 'sell'; sq: number }
  | { t: 'mortgage'; sq: number }
  | { t: 'unmortgage'; sq: number }
  | { t: 'propose'; to: Seat; give: TradeBundle; get: TradeBundle }
  | { t: 'respond'; accept: boolean }
  | { t: 'end' };

// ---------- Rule helpers (shared by engine, bot, and UI) ----------

export function unmortgageCost(sq: number): number {
  const m = BOARD[sq]?.mortgage ?? 0;
  return Math.ceil(m * 1.1);
}

export function ownsGroup(owners: readonly (Seat | null)[], seat: Seat, group: number): boolean {
  const g = GROUPS[group];
  if (!g) return false;
  return g.squares.every((id) => owners[id] === seat);
}

export function groupHasHouses(houses: readonly number[], group: number): boolean {
  const g = GROUPS[group];
  if (!g) return false;
  return g.squares.some((id) => (houses[id] ?? 0) > 0);
}

export function groupHasMortgaged(mortgaged: readonly boolean[], group: number): boolean {
  const g = GROUPS[group];
  if (!g) return false;
  return g.squares.some((id) => !!mortgaged[id]);
}

export function calcRent(
  s: Pick<TycoonView, 'owners' | 'houses' | 'mortgaged' | 'bankrupt' | 'lastRoll'>,
  sq: number,
  opts: { diceTotal?: number; cardMult?: number } = {},
): number {
  const def = BOARD[sq];
  if (!def) return 0;
  const owner = s.owners[sq];
  if (owner === null || owner === undefined || s.bankrupt[owner] || s.mortgaged[sq]) return 0;

  if (def.kind === 'street') {
    const h = s.houses[sq] ?? 0;
    const rents = def.rents!;
    if (h > 0) return rents[h]!;
    return ownsGroup(s.owners, owner, def.group!) ? rents[0] * 2 : rents[0];
  }

  if (def.kind === 'station') {
    let count = 0;
    for (const st of STATIONS) if (s.owners[st] === owner) count++;
    const base = 25 * (1 << Math.max(0, count - 1));
    return base * (opts.cardMult ?? 1);
  }

  if (def.kind === 'utility') {
    const roll = opts.diceTotal ?? (s.lastRoll ? s.lastRoll[0] + s.lastRoll[1] : 7);
    if (opts.cardMult) return roll * opts.cardMult;
    let count = 0;
    for (const u of UTILITIES) if (s.owners[u] === owner) count++;
    return roll * (count >= 2 ? 10 : 4);
  }

  return 0;
}

export function canBuild(
  s: Pick<TycoonView, 'owners' | 'houses' | 'mortgaged' | 'cash' | 'settings'>,
  seat: Seat,
  sq: number,
): boolean {
  const def = BOARD[sq];
  if (!def || def.kind !== 'street' || def.group === undefined || def.houseCost === undefined) return false;
  if (s.owners[sq] !== seat) return false;
  if ((s.houses[sq] ?? 0) >= 5) return false;
  if ((s.cash[seat] ?? 0) < def.houseCost) return false;
  if (!ownsGroup(s.owners, seat, def.group)) return false;
  if (groupHasMortgaged(s.mortgaged, def.group)) return false;
  if (s.settings.evenBuild) {
    const minH = Math.min(...GROUPS[def.group]!.squares.map((id) => s.houses[id] ?? 0));
    if ((s.houses[sq] ?? 0) !== minH) return false;
  }
  return true;
}

export function canSellHouse(
  s: Pick<TycoonView, 'owners' | 'houses' | 'settings'>,
  seat: Seat,
  sq: number,
): boolean {
  const def = BOARD[sq];
  if (!def || def.kind !== 'street' || def.group === undefined) return false;
  if (s.owners[sq] !== seat) return false;
  const h = s.houses[sq] ?? 0;
  if (h <= 0) return false;
  if (s.settings.evenBuild) {
    const maxH = Math.max(...GROUPS[def.group]!.squares.map((id) => s.houses[id] ?? 0));
    if (h !== maxH) return false;
  }
  return true;
}

export function canMortgage(
  s: Pick<TycoonView, 'owners' | 'houses' | 'mortgaged'>,
  seat: Seat,
  sq: number,
): boolean {
  const def = BOARD[sq];
  if (!def || def.mortgage === undefined) return false;
  if (s.owners[sq] !== seat || s.mortgaged[sq]) return false;
  if (def.kind === 'street' && def.group !== undefined && groupHasHouses(s.houses, def.group)) return false;
  return true;
}

export function canUnmortgage(
  s: Pick<TycoonView, 'owners' | 'mortgaged' | 'cash'>,
  seat: Seat,
  sq: number,
): boolean {
  const def = BOARD[sq];
  if (!def || def.mortgage === undefined) return false;
  if (s.owners[sq] !== seat || !s.mortgaged[sq]) return false;
  return (s.cash[seat] ?? 0) >= unmortgageCost(sq);
}

export function canTradeProp(
  s: Pick<TycoonView, 'owners' | 'houses'>,
  seat: Seat,
  sq: number,
): boolean {
  const def = BOARD[sq];
  if (!def || def.price === undefined) return false;
  if (s.owners[sq] !== seat) return false;
  if (def.kind === 'street' && def.group !== undefined && groupHasHouses(s.houses, def.group)) return false;
  return true;
}

export function maxLiquidatable(
  s: Pick<TycoonView, 'cash' | 'owners' | 'houses' | 'mortgaged'>,
  seat: Seat,
): number {
  let total = s.cash[seat] ?? 0;
  for (const sq of OWNABLE_SQUARES) {
    if (s.owners[sq] !== seat) continue;
    const def = BOARD[sq]!;
    const h = s.houses[sq] ?? 0;
    if (h > 0 && def.houseCost) total += h * Math.floor(def.houseCost / 2);
    if (!s.mortgaged[sq] && def.mortgage) total += def.mortgage;
  }
  return total;
}

export function netWorth(
  s: Pick<TycoonView, 'cash' | 'owners' | 'houses' | 'mortgaged' | 'bankrupt'>,
  seat: Seat,
): number {
  if (s.bankrupt[seat]) return 0;
  let total = s.cash[seat] ?? 0;
  for (const sq of OWNABLE_SQUARES) {
    if (s.owners[sq] !== seat) continue;
    const def = BOARD[sq]!;
    total += s.mortgaged[sq] ? (def.mortgage ?? 0) : (def.price ?? 0);
    const h = s.houses[sq] ?? 0;
    if (h > 0 && def.houseCost) total += h * def.houseCost;
  }
  return total;
}

export function getOutCardCount(s: Pick<TycoonState, 'heldGetOutFortune' | 'heldGetOutCouncil'>, seat: Seat): number {
  return (s.heldGetOutFortune === seat ? 1 : 0) + (s.heldGetOutCouncil === seat ? 1 : 0);
}

// ---------- Internal state helpers ----------

function pushLog(log: string[], msg: string): string[] {
  const next = log.slice(-5);
  next.push(msg);
  return next;
}

function activeSeats(bankrupt: readonly boolean[]): Seat[] {
  const out: Seat[] = [];
  for (let i = 0; i < bankrupt.length; i++) if (!bankrupt[i]) out.push(i);
  return out;
}

function nextActiveSeat(current: Seat, bankrupt: readonly boolean[]): Seat {
  const n = bankrupt.length;
  for (let i = 1; i <= n; i++) {
    const c = (current + i) % n;
    if (!bankrupt[c]) return c;
  }
  return current;
}

function cloneArrays(s: TycoonState) {
  return {
    cash: s.cash.slice(),
    positions: s.positions.slice(),
    inLockup: s.inLockup.slice(),
    lockupTurns: s.lockupTurns.slice(),
    bankrupt: s.bankrupt.slice(),
    owners: s.owners.slice(),
    houses: s.houses.slice(),
    mortgaged: s.mortgaged.slice(),
    fortuneDeck: s.fortuneDeck.slice(),
    councilDeck: s.councilDeck.slice(),
  };
}

function sendToLockup(s: TycoonState, seat: Seat, reason: string, d1 = 0, d2 = 0): TycoonState {
  const positions = s.positions.slice();
  const inLockup = s.inLockup.slice();
  const lockupTurns = s.lockupTurns.slice();
  const from = positions[seat]!;
  positions[seat] = LOCKUP_SQ;
  inLockup[seat] = true;
  lockupTurns[seat] = 0;

  const nextTurn = nextActiveSeat(seat, s.bankrupt);
  return {
    ...s,
    positions,
    inLockup,
    lockupTurns,
    turn: nextTurn,
    phase: 'roll',
    landKind: null,
    doublesStreak: 0,
    drawnCard: null,
    pendingDebt: null,
    lastMove: {
      seat,
      d1: d1 || (s.lastRoll?.[0] ?? 1),
      d2: d2 || (s.lastRoll?.[1] ?? 1),
      from,
      path: [LOCKUP_SQ],
      to: LOCKUP_SQ,
      passedStart: false,
      sentToLockup: true,
      rolled: d1 > 0,
    },
    log: pushLog(s.log, reason),
    moves: s.moves + 1,
    turnCount: s.turnCount + 1,
  };
}

function chargeOrDebt(
  s: TycoonState,
  seat: Seat,
  amount: number,
  creditor: Seat | null,
  reason: string,
  toPot = false,
): TycoonState {
  if (amount <= 0) return { ...s, phase: 'manage', landKind: null, log: pushLog(s.log, reason) };
  if (s.cash[seat]! >= amount) {
    const cash = s.cash.slice();
    cash[seat]! -= amount;
    let pot = s.pot;
    if (creditor !== null && !s.bankrupt[creditor]) {
      cash[creditor]! += amount;
    } else if (toPot && s.settings.freeParkingPot) {
      pot += amount;
    }
    return {
      ...s,
      cash,
      pot,
      phase: 'manage',
      landKind: null,
      pendingDebt: null,
      log: pushLog(s.log, reason),
    };
  }
  return {
    ...s,
    phase: 'land',
    landKind: 'pay',
    pendingDebt: { amount, creditor, reason, toPot },
    log: pushLog(s.log, `${s.names[seat]} owes ₮${amount} (${reason})`),
  };
}

function resolveLanding(
  s: TycoonState,
  seat: Seat,
  sq: number,
  opts: { diceTotal?: number; cardMult?: number } = {},
): TycoonState {
  const def = BOARD[sq]!;
  const who = s.names[seat]!;

  if (def.kind === 'goto-lockup') {
    return sendToLockup(s, seat, `${who} sent to Lock-up!`);
  }

  if (def.kind === 'rest') {
    if (s.settings.freeParkingPot && s.pot > 0) {
      const cash = s.cash.slice();
      const won = s.pot;
      cash[seat]! += won;
      return {
        ...s,
        cash,
        pot: 0,
        phase: 'manage',
        landKind: null,
        log: pushLog(s.log, `${who} collected ₮${won} from Sunlit Plaza!`),
      };
    }
    return {
      ...s,
      phase: 'manage',
      landKind: null,
      log: pushLog(s.log, `${who} rested at ${def.name}`),
    };
  }

  if (def.kind === 'start' || def.kind === 'lockup') {
    return {
      ...s,
      phase: 'manage',
      landKind: null,
      log: pushLog(s.log, def.kind === 'lockup' ? `${who} visited Lock-up` : `${who} landed on Harbor Start`),
    };
  }

  if (def.kind === 'tax') {
    const amt = def.taxAmount ?? 100;
    return chargeOrDebt(s, seat, amt, null, `${who} paid ₮${amt} ${def.name}`, true);
  }

  if (def.kind === 'fortune' || def.kind === 'council') {
    const deckKey: DeckKind = def.kind;
    const deck = deckKey === 'fortune' ? s.fortuneDeck.slice() : s.councilDeck.slice();
    const cardId = deck.shift()!;
    const card = getCard(deckKey, cardId);
    // Non-get-out cards return immediately to bottom of deck; get-out cards stay held until used.
    if (card.effect.kind !== 'getOutCard') deck.push(cardId);
    const drawn: DrawnCard = { deck: deckKey, id: cardId, by: seat };
    return {
      ...s,
      fortuneDeck: deckKey === 'fortune' ? deck : s.fortuneDeck,
      councilDeck: deckKey === 'council' ? deck : s.councilDeck,
      phase: 'land',
      landKind: 'card',
      drawnCard: drawn,
      lastCard: drawn,
      log: pushLog(s.log, `${who} drew ${deckKey === 'fortune' ? 'Fortune' : 'Council'}: ${card.title}`),
    };
  }

  // Ownable property: street, station, utility
  const owner = s.owners[sq];
  if (owner === null || owner === undefined) {
    return {
      ...s,
      phase: 'land',
      landKind: 'buy',
      log: pushLog(s.log, `${who} landed on ${def.name} (₮${def.price})`),
    };
  }

  if (owner === seat || s.mortgaged[sq] || s.bankrupt[owner]) {
    const note = owner === seat ? 'owns it' : 'mortgaged';
    return {
      ...s,
      phase: 'manage',
      landKind: null,
      log: pushLog(s.log, `${who} landed on ${def.name} (${note})`),
    };
  }

  const rent = calcRent(s, sq, opts);
  return chargeOrDebt(s, seat, rent, owner, `${who} paid ₮${rent} rent to ${s.names[owner]}`);
}

function advanceAndLand(
  s: TycoonState,
  seat: Seat,
  steps: number,
  d1: number,
  d2: number,
): TycoonState {
  const from = s.positions[seat]!;
  const path: number[] = [];
  for (let i = 1; i <= steps; i++) path.push((from + i) % 40);
  const to = path[path.length - 1] ?? from;
  const passedStart = from + steps >= 40;

  const positions = s.positions.slice();
  positions[seat] = to;
  const cash = s.cash.slice();
  let salaryNote = '';
  if (passedStart) {
    const bonus = to === START_SQ && s.settings.doubleOnStart ? SALARY * 2 : SALARY;
    cash[seat]! += bonus;
    salaryNote = ` (+₮${bonus} Start)`;
  }

  const moved: TycoonState = {
    ...s,
    positions,
    cash,
    lastRoll: [d1, d2],
    lastMove: {
      seat,
      d1,
      d2,
      from,
      path,
      to,
      passedStart,
      sentToLockup: false,
      rolled: true,
    },
    moves: s.moves + 1,
    log: salaryNote ? pushLog(s.log, `${s.names[seat]} passed Start${salaryNote}`) : s.log,
  };

  return resolveLanding(moved, seat, to, { diceTotal: d1 + d2 });
}

function resolveAuction(s: TycoonState): TycoonState {
  const auc = s.auction;
  if (!auc) return s;
  const n = s.names.length;
  let bestSeat: Seat | null = null;
  let bestBid = 0;

  for (let offset = 1; offset <= n; offset++) {
    const cand = (auc.decliner + offset) % n;
    if (s.bankrupt[cand]) continue;
    const raw = auc.bids[cand] ?? 0;
    const bid = Math.min(s.cash[cand]!, Math.max(0, raw));
    if (bid > bestBid) {
      bestBid = bid;
      bestSeat = cand;
    }
  }

  const sqName = BOARD[auc.sq]!.name;
  if (bestSeat !== null && bestBid > 0) {
    const cash = s.cash.slice();
    const owners = s.owners.slice();
    cash[bestSeat]! -= bestBid;
    owners[auc.sq] = bestSeat;
    return {
      ...s,
      cash,
      owners,
      auction: null,
      phase: 'manage',
      landKind: null,
      log: pushLog(s.log, `${s.names[bestSeat]} won ${sqName} at auction for ₮${bestBid}`),
    };
  }

  return {
    ...s,
    auction: null,
    phase: 'manage',
    landKind: null,
    log: pushLog(s.log, `Auction ended: ${sqName} remains unowned`),
  };
}

function bankruptPlayer(s: TycoonState, seat: Seat, creditor: Seat | null): TycoonState {
  const { cash, owners, houses, mortgaged, bankrupt, inLockup, lockupTurns, fortuneDeck, councilDeck } = cloneArrays(s);
  let heldF = s.heldGetOutFortune;
  let heldC = s.heldGetOutCouncil;

  // Liquidate houses first so no partial-group buildings transfer.
  for (const sq of OWNABLE_SQUARES) {
    if (owners[sq] === seat && houses[sq]! > 0) {
      const hc = BOARD[sq]!.houseCost ?? 0;
      cash[seat]! += houses[sq]! * Math.floor(hc / 2);
      houses[sq] = 0;
    }
  }

  if (creditor !== null && !bankrupt[creditor] && creditor !== seat) {
    cash[creditor]! += cash[seat]!;
    for (const sq of OWNABLE_SQUARES) {
      if (owners[sq] === seat) owners[sq] = creditor;
    }
    if (heldF === seat) heldF = creditor;
    if (heldC === seat) heldC = creditor;
  } else {
    for (const sq of OWNABLE_SQUARES) {
      if (owners[sq] === seat) {
        owners[sq] = null;
        houses[sq] = 0;
        mortgaged[sq] = false;
      }
    }
    if (heldF === seat) {
      heldF = null;
      fortuneDeck.push(13);
    }
    if (heldC === seat) {
      heldC = null;
      councilDeck.push(11);
    }
  }

  cash[seat] = 0;
  bankrupt[seat] = true;
  inLockup[seat] = false;
  lockupTurns[seat] = 0;

  const remaining = activeSeats(bankrupt);
  const msg =
    creditor !== null && creditor !== seat
      ? `${s.names[seat]} went bankrupt to ${s.names[creditor]}!`
      : `${s.names[seat]} went bankrupt to the Bank!`;

  if (remaining.length <= 1) {
    return {
      ...s,
      cash,
      owners,
      houses,
      mortgaged,
      bankrupt,
      inLockup,
      lockupTurns,
      fortuneDeck,
      councilDeck,
      heldGetOutFortune: heldF,
      heldGetOutCouncil: heldC,
      pendingDebt: null,
      pendingTrade: null,
      auction: null,
      landKind: null,
      over: true,
      winners: remaining,
      endReason: 'elimination',
      log: pushLog(s.log, msg),
    };
  }

  const nextTurn = seat === s.turn ? nextActiveSeat(seat, bankrupt) : s.turn;
  return {
    ...s,
    cash,
    owners,
    houses,
    mortgaged,
    bankrupt,
    inLockup,
    lockupTurns,
    fortuneDeck,
    councilDeck,
    heldGetOutFortune: heldF,
    heldGetOutCouncil: heldC,
    turn: nextTurn,
    phase: 'roll',
    landKind: null,
    doublesStreak: seat === s.turn ? 0 : s.doublesStreak,
    drawnCard: null,
    pendingDebt: null,
    pendingTrade: null,
    tradesThisTurn: seat === s.turn ? 0 : s.tradesThisTurn,
    log: pushLog(s.log, msg),
    turnCount: seat === s.turn ? s.turnCount + 1 : s.turnCount,
  };
}

function finishOnTime(s: TycoonState): TycoonState {
  const active = activeSeats(s.bankrupt);
  let best = -1;
  let winners: Seat[] = [];
  for (const seat of active) {
    const w = netWorth(s, seat);
    if (w > best) {
      best = w;
      winners = [seat];
    } else if (w === best) {
      winners.push(seat);
    }
  }
  const winStr = winners.map((w) => s.names[w]).join(' & ');
  return {
    ...s,
    over: true,
    winners,
    endReason: 'time',
    timeRemainingMs: 0,
    auction: null,
    pendingTrade: null,
    pendingDebt: null,
    log: pushLog(s.log, `Time up! ${winStr} won with ₮${best} net worth`),
  };
}

// ---------- Public Engine Functions ----------

export function init(players: PlayerInfo[], st: TycoonSettings, seed: number, now = 0): TycoonState {
  const rng = makeRng(seed);
  const settings = parseSettings(st);
  const fortuneDeck = shuffle(
    FORTUNE_CARDS.map((c) => c.id),
    rng,
  );
  const councilDeck = shuffle(
    COUNCIL_CARDS.map((c) => c.id),
    rng,
  );
  const timeLimitMs = settings.timeLimit === 'none' ? null : Number(settings.timeLimit) * 60_000;

  return {
    names: players.map((p) => p.name),
    cash: players.map(() => settings.startCash),
    positions: players.map(() => 0),
    inLockup: players.map(() => false),
    lockupTurns: players.map(() => 0),
    bankrupt: players.map(() => false),
    owners: new Array(40).fill(null),
    houses: new Array(40).fill(0),
    mortgaged: new Array(40).fill(false),
    pot: 0,
    turn: 0,
    phase: 'roll',
    landKind: null,
    doublesStreak: 0,
    lastRoll: null,
    lastMove: null,
    drawnCard: null,
    lastCard: null,
    pendingDebt: null,
    auction: null,
    pendingTrade: null,
    tradesThisTurn: 0,
    log: [`Welcome to Solis Bay! Starting cash ₮${settings.startCash}`],
    moves: 0,
    turnCount: 0,
    over: false,
    winners: [],
    endReason: null,
    timeLimitMs,
    timeRemainingMs: timeLimitMs,
    settings,
    rng: rng.state(),
    fortuneDeck,
    councilDeck,
    heldGetOutFortune: null,
    heldGetOutCouncil: null,
    lastTickAt: now,
  };
}

function parseTradeBundle(x: unknown): TradeBundle | null {
  if (!isObj(x)) return null;
  if (!isInt(x.cash, 0, 1_000_000)) return null;
  if (!isIntArray(x.props, null, 0, 39) || x.props.length > 28) return null;
  if (new Set(x.props).size !== x.props.length) return null;
  return { cash: x.cash, props: x.props.slice() };
}

export function parseAction(x: unknown): TycoonAction | null {
  if (!isObj(x) || typeof x.t !== 'string') return null;
  switch (x.t) {
    case 'roll':
    case 'payFine':
    case 'useCard':
    case 'buy':
    case 'decline':
    case 'card':
    case 'pay':
    case 'bankrupt':
    case 'end':
      return { t: x.t };
    case 'bid':
      return isInt(x.amount, 0, 1_000_000) ? { t: 'bid', amount: x.amount } : null;
    case 'build':
    case 'sell':
    case 'mortgage':
    case 'unmortgage':
      return isInt(x.sq, 0, 39) ? { t: x.t, sq: x.sq } : null;
    case 'propose': {
      if (!isInt(x.to, 0, 5)) return null;
      const give = parseTradeBundle(x.give);
      const get = parseTradeBundle(x.get);
      if (!give || !get) return null;
      return { t: 'propose', to: x.to, give, get };
    }
    case 'respond':
      return typeof x.accept === 'boolean' ? { t: 'respond', accept: x.accept } : null;
    default:
      return null;
  }
}

export function apply(s: TycoonState, seat: Seat, a: TycoonAction, now = 0): TycoonState | null {
  const n = s.names.length;
  if (s.over || seat < 0 || seat >= n || s.bankrupt[seat]) return null;

  const base: TycoonState = now > s.lastTickAt ? { ...s, lastTickAt: now } : s;

  // Auction phase: any active non-bankrupt seat who hasn't bid yet can bid.
  if (base.phase === 'auction') {
    if (a.t !== 'bid' || !base.auction) return null;
    if (base.auction.bids[seat] !== null) return null;
    if (a.amount < 0 || a.amount > base.cash[seat]!) return null;
    const bids = base.auction.bids.slice();
    bids[seat] = a.amount;
    const updated: TycoonState = {
      ...base,
      auction: { ...base.auction, bids },
    };
    const allBid = bids.every((b, idx) => base.bankrupt[idx] || b !== null);
    return allBid ? resolveAuction(updated) : updated;
  }

  // Trade phase: only pendingTrade.to can respond.
  if (base.phase === 'trade') {
    if (a.t !== 'respond' || !base.pendingTrade || seat !== base.pendingTrade.to) return null;
    const tr = base.pendingTrade;
    if (!a.accept) {
      return {
        ...base,
        phase: 'manage',
        pendingTrade: null,
        log: pushLog(base.log, `${base.names[tr.to]} declined ${base.names[tr.from]}’s trade`),
      };
    }
    const cash = base.cash.slice();
    const owners = base.owners.slice();
    cash[tr.from]! = cash[tr.from]! - tr.give.cash + tr.get.cash;
    cash[tr.to]! = cash[tr.to]! - tr.get.cash + tr.give.cash;
    for (const sq of tr.give.props) owners[sq] = tr.to;
    for (const sq of tr.get.props) owners[sq] = tr.from;
    return {
      ...base,
      cash,
      owners,
      phase: 'manage',
      pendingTrade: null,
      log: pushLog(base.log, `${base.names[tr.from]} & ${base.names[tr.to]} completed a trade!`),
    };
  }

  // All other actions require it to be `seat`'s turn.
  if (seat !== base.turn) return null;

  // --- ROLL PHASE ---
  if (base.phase === 'roll') {
    if (a.t === 'payFine') {
      if (!base.inLockup[seat] || base.cash[seat]! < LOCKUP_FINE) return null;
      const cash = base.cash.slice();
      const inLockup = base.inLockup.slice();
      const lockupTurns = base.lockupTurns.slice();
      cash[seat]! -= LOCKUP_FINE;
      inLockup[seat] = false;
      lockupTurns[seat] = 0;
      return {
        ...base,
        cash,
        inLockup,
        lockupTurns,
        log: pushLog(base.log, `${base.names[seat]} paid ₮${LOCKUP_FINE} to leave Lock-up`),
      };
    }

    if (a.t === 'useCard') {
      if (!base.inLockup[seat] || getOutCardCount(base, seat) <= 0) return null;
      const inLockup = base.inLockup.slice();
      const lockupTurns = base.lockupTurns.slice();
      inLockup[seat] = false;
      lockupTurns[seat] = 0;
      let heldF = base.heldGetOutFortune;
      let heldC = base.heldGetOutCouncil;
      const fortuneDeck = base.fortuneDeck.slice();
      const councilDeck = base.councilDeck.slice();
      if (heldF === seat) {
        heldF = null;
        fortuneDeck.push(13);
      } else if (heldC === seat) {
        heldC = null;
        councilDeck.push(11);
      }
      return {
        ...base,
        inLockup,
        lockupTurns,
        heldGetOutFortune: heldF,
        heldGetOutCouncil: heldC,
        fortuneDeck,
        councilDeck,
        log: pushLog(base.log, `${base.names[seat]} used a Get-Out card`),
      };
    }

    if (a.t !== 'roll') return null;

    const rng = makeRng(base.rng);
    const d1 = 1 + rng.int(6);
    const d2 = 1 + rng.int(6);
    const isDoubles = d1 === d2;
    const withRng: TycoonState = { ...base, rng: rng.state(), lastRoll: [d1, d2] };

    if (withRng.inLockup[seat]) {
      if (isDoubles) {
        const inLockup = withRng.inLockup.slice();
        const lockupTurns = withRng.lockupTurns.slice();
        inLockup[seat] = false;
        lockupTurns[seat] = 0;
        const freed: TycoonState = {
          ...withRng,
          inLockup,
          lockupTurns,
          doublesStreak: 0,
          log: pushLog(withRng.log, `${withRng.names[seat]} rolled doubles (${d1}+${d2}) to leave Lock-up!`),
        };
        return advanceAndLand(freed, seat, d1 + d2, d1, d2);
      }

      const nextTries = withRng.lockupTurns[seat]! + 1;
      if (nextTries < 3) {
        const lockupTurns = withRng.lockupTurns.slice();
        lockupTurns[seat] = nextTries;
        return {
          ...withRng,
          lockupTurns,
          phase: 'manage',
          landKind: null,
          doublesStreak: 0,
          lastMove: {
            seat,
            d1,
            d2,
            from: LOCKUP_SQ,
            path: [],
            to: LOCKUP_SQ,
            passedStart: false,
            sentToLockup: false,
            rolled: true,
          },
          moves: withRng.moves + 1,
          log: pushLog(withRng.log, `${withRng.names[seat]} rolled ${d1}+${d2} (still in Lock-up ${nextTries}/3)`),
        };
      }

      // 3rd failed roll: forced ₮50 fine and move d1 + d2.
      if (withRng.cash[seat]! >= LOCKUP_FINE) {
        const cash = withRng.cash.slice();
        const inLockup = withRng.inLockup.slice();
        const lockupTurns = withRng.lockupTurns.slice();
        cash[seat]! -= LOCKUP_FINE;
        inLockup[seat] = false;
        lockupTurns[seat] = 0;
        const paidOut: TycoonState = {
          ...withRng,
          cash,
          inLockup,
          lockupTurns,
          doublesStreak: 0,
          log: pushLog(withRng.log, `${withRng.names[seat]} paid ₮${LOCKUP_FINE} after 3 turns in Lock-up`),
        };
        return advanceAndLand(paidOut, seat, d1 + d2, d1, d2);
      }

      // Cannot afford ₮50 fine yet: enter debt resolution before moving.
      return {
        ...withRng,
        phase: 'land',
        landKind: 'pay',
        doublesStreak: 0,
        pendingDebt: {
          amount: LOCKUP_FINE,
          creditor: null,
          reason: 'Lock-up 3rd-turn release fine',
          afterRoll: d1 + d2,
        },
        moves: withRng.moves + 1,
        log: pushLog(withRng.log, `${withRng.names[seat]} owes ₮${LOCKUP_FINE} Lock-up fine`),
      };
    }

    // Normal roll outside Lock-up
    if (isDoubles && withRng.doublesStreak >= 2) {
      return sendToLockup(withRng, seat, `${withRng.names[seat]} rolled 3 doubles in a row → Lock-up!`, d1, d2);
    }

    const rolledState: TycoonState = {
      ...withRng,
      doublesStreak: isDoubles ? withRng.doublesStreak + 1 : 0,
    };
    return advanceAndLand(rolledState, seat, d1 + d2, d1, d2);
  }

  // --- LAND PHASE ---
  if (base.phase === 'land') {
    if (base.landKind === 'buy') {
      const sq = base.positions[seat]!;
      const def = BOARD[sq]!;
      if (a.t === 'buy') {
        if (def.price === undefined || base.owners[sq] !== null || base.cash[seat]! < def.price) return null;
        const cash = base.cash.slice();
        const owners = base.owners.slice();
        cash[seat]! -= def.price;
        owners[sq] = seat;
        return {
          ...base,
          cash,
          owners,
          phase: 'manage',
          landKind: null,
          log: pushLog(base.log, `${base.names[seat]} bought ${def.name} for ₮${def.price}`),
        };
      }
      if (a.t === 'decline') {
        if (!base.settings.auctions) {
          return {
            ...base,
            phase: 'manage',
            landKind: null,
            log: pushLog(base.log, `${base.names[seat]} passed on ${def.name}`),
          };
        }
        return {
          ...base,
          phase: 'auction',
          landKind: null,
          auction: {
            sq,
            decliner: seat,
            bids: base.names.map(() => null),
            durationMs: AUCTION_DURATION_MS,
            remainingMs: AUCTION_DURATION_MS,
          },
          log: pushLog(base.log, `Auction started for ${def.name}!`),
        };
      }
      if (a.t === 'sell') return applySell(base, seat, a.sq);
      if (a.t === 'mortgage') return applyMortgage(base, seat, a.sq);
      return null;
    }

    if (base.landKind === 'card') {
      if (a.t !== 'card' || !base.drawnCard) return null;
      const card = getCard(base.drawnCard.deck, base.drawnCard.id);
      const eff = card.effect;
      const cleared: TycoonState = { ...base, drawnCard: null, landKind: null };

      switch (eff.kind) {
        case 'cash': {
          if (eff.amount >= 0) {
            const cash = cleared.cash.slice();
            cash[seat]! += eff.amount;
            return {
              ...cleared,
              cash,
              phase: 'manage',
              log: pushLog(cleared.log, `${cleared.names[seat]} collected ₮${eff.amount}`),
            };
          }
          return chargeOrDebt(cleared, seat, -eff.amount, null, `${cleared.names[seat]} paid ₮${-eff.amount} (${card.title})`, true);
        }
        case 'eachPlayer': {
          const others = activeSeats(cleared.bankrupt).filter((o) => o !== seat);
          if (eff.amount >= 0) {
            const cash = cleared.cash.slice();
            let got = 0;
            for (const o of others) {
              const paid = Math.min(cash[o]!, eff.amount);
              cash[o]! -= paid;
              cash[seat]! += paid;
              got += paid;
            }
            return {
              ...cleared,
              cash,
              phase: 'manage',
              log: pushLog(cleared.log, `${cleared.names[seat]} collected ₮${got} from players`),
            };
          }
          const per = -eff.amount;
          const total = per * others.length;
          if (cleared.cash[seat]! >= total) {
            const cash = cleared.cash.slice();
            cash[seat]! -= total;
            for (const o of others) cash[o]! += per;
            return {
              ...cleared,
              cash,
              phase: 'manage',
              log: pushLog(cleared.log, `${cleared.names[seat]} paid ₮${per} to each player`),
            };
          }
          const soleOther = others.length === 1 ? others[0]! : null;
          return {
            ...cleared,
            phase: 'land',
            landKind: 'pay',
            pendingDebt: {
              amount: total,
              creditor: soleOther,
              reason: card.title,
              eachOther: soleOther === null ? per : undefined,
            },
            log: pushLog(cleared.log, `${cleared.names[seat]} owes ₮${total} (${card.title})`),
          };
        }
        case 'repairs': {
          let total = 0;
          for (const sq of OWNABLE_SQUARES) {
            if (cleared.owners[sq] !== seat) continue;
            const h = cleared.houses[sq] ?? 0;
            if (h === 5) total += eff.perHotel;
            else if (h > 0) total += h * eff.perHouse;
          }
          return chargeOrDebt(cleared, seat, total, null, `${cleared.names[seat]} paid ₮${total} repairs`, true);
        }
        case 'moveTo': {
          const from = cleared.positions[seat]!;
          const steps = eff.target === from ? (eff.target === START_SQ ? 40 : 0) : (eff.target - from + 40) % 40;
          if (steps === 0) return resolveLanding(cleared, seat, eff.target);
          const path: number[] = [];
          for (let i = 1; i <= steps; i++) path.push((from + i) % 40);
          const positions = cleared.positions.slice();
          positions[seat] = eff.target;
          const cash = cleared.cash.slice();
          const passed = eff.collectStart && (eff.target === START_SQ || eff.target < from);
          if (passed) {
            const bonus = eff.target === START_SQ && cleared.settings.doubleOnStart ? SALARY * 2 : SALARY;
            cash[seat]! += bonus;
          }
          const moved: TycoonState = {
            ...cleared,
            positions,
            cash,
            lastMove: {
              seat,
              d1: cleared.lastRoll?.[0] ?? 1,
              d2: cleared.lastRoll?.[1] ?? 1,
              from,
              path,
              to: eff.target,
              passedStart: passed,
              sentToLockup: false,
              rolled: false,
            },
            moves: cleared.moves + 1,
          };
          return resolveLanding(moved, seat, eff.target);
        }
        case 'moveRel': {
          const from = cleared.positions[seat]!;
          const to = (from + eff.delta + 40) % 40;
          const positions = cleared.positions.slice();
          positions[seat] = to;
          const moved: TycoonState = {
            ...cleared,
            positions,
            lastMove: {
              seat,
              d1: cleared.lastRoll?.[0] ?? 1,
              d2: cleared.lastRoll?.[1] ?? 1,
              from,
              path: [to],
              to,
              passedStart: false,
              sentToLockup: false,
              rolled: false,
            },
            moves: cleared.moves + 1,
          };
          return resolveLanding(moved, seat, to);
        }
        case 'nearest': {
          const from = cleared.positions[seat]!;
          const list = eff.targetType === 'station' ? STATIONS : UTILITIES;
          const target = list.find((idx) => idx > from) ?? list[0]!;
          const steps = (target - from + 40) % 40;
          const path: number[] = [];
          for (let i = 1; i <= steps; i++) path.push((from + i) % 40);
          const positions = cleared.positions.slice();
          positions[seat] = target;
          const cash = cleared.cash.slice();
          const passed = target < from;
          if (passed) cash[seat]! += SALARY;
          const moved: TycoonState = {
            ...cleared,
            positions,
            cash,
            lastMove: {
              seat,
              d1: cleared.lastRoll?.[0] ?? 1,
              d2: cleared.lastRoll?.[1] ?? 1,
              from,
              path,
              to: target,
              passedStart: passed,
              sentToLockup: false,
              rolled: false,
            },
            moves: cleared.moves + 1,
          };
          return resolveLanding(moved, seat, target, { cardMult: eff.mult });
        }
        case 'gotoLockup':
          return sendToLockup(cleared, seat, `${cleared.names[seat]} sent to Lock-up (${card.title})`);
        case 'getOutCard': {
          return {
            ...cleared,
            heldGetOutFortune: base.drawnCard.deck === 'fortune' ? seat : cleared.heldGetOutFortune,
            heldGetOutCouncil: base.drawnCard.deck === 'council' ? seat : cleared.heldGetOutCouncil,
            phase: 'manage',
            log: pushLog(cleared.log, `${cleared.names[seat]} kept a Get-Out card`),
          };
        }
      }
    }

    if (base.landKind === 'pay' && base.pendingDebt) {
      const debt = base.pendingDebt;
      if (a.t === 'pay') {
        if (base.cash[seat]! < debt.amount) return null;
        const cash = base.cash.slice();
        cash[seat]! -= debt.amount;
        let pot = base.pot;
        if (debt.creditor !== null && !base.bankrupt[debt.creditor]) {
          cash[debt.creditor]! += debt.amount;
        } else if (debt.eachOther !== undefined) {
          const others = activeSeats(base.bankrupt).filter((o) => o !== seat);
          for (const o of others) cash[o]! += debt.eachOther;
        } else if (debt.toPot && base.settings.freeParkingPot) {
          pot += debt.amount;
        }
        const afterDebt: TycoonState = {
          ...base,
          cash,
          pot,
          pendingDebt: null,
          landKind: null,
          phase: 'manage',
          log: pushLog(base.log, `${base.names[seat]} settled ₮${debt.amount} (${debt.reason})`),
        };
        if (debt.afterRoll !== undefined) {
          const inLockup = afterDebt.inLockup.slice();
          const lockupTurns = afterDebt.lockupTurns.slice();
          inLockup[seat] = false;
          lockupTurns[seat] = 0;
          const d1 = afterDebt.lastRoll?.[0] ?? 1;
          const d2 = afterDebt.lastRoll?.[1] ?? 1;
          return advanceAndLand({ ...afterDebt, inLockup, lockupTurns }, seat, debt.afterRoll, d1, d2);
        }
        return afterDebt;
      }

      if (a.t === 'bankrupt') {
        return bankruptPlayer(base, seat, debt.creditor);
      }

      // Allow selling houses and mortgaging while resolving debt!
      if (a.t === 'sell') return applySell(base, seat, a.sq);
      if (a.t === 'mortgage') return applyMortgage(base, seat, a.sq);
      return null;
    }

    return null;
  }

  // --- MANAGE PHASE ---
  if (base.phase === 'manage') {
    if (a.t === 'build') {
      if (!canBuild(base, seat, a.sq)) return null;
      const def = BOARD[a.sq]!;
      const cash = base.cash.slice();
      const houses = base.houses.slice();
      cash[seat]! -= def.houseCost!;
      houses[a.sq]! += 1;
      const label = houses[a.sq] === 5 ? 'a hotel' : `house #${houses[a.sq]}`;
      return {
        ...base,
        cash,
        houses,
        log: pushLog(base.log, `${base.names[seat]} built ${label} on ${def.shortName}`),
      };
    }

    if (a.t === 'sell') return applySell(base, seat, a.sq);
    if (a.t === 'mortgage') return applyMortgage(base, seat, a.sq);

    if (a.t === 'unmortgage') {
      if (!canUnmortgage(base, seat, a.sq)) return null;
      const cost = unmortgageCost(a.sq);
      const cash = base.cash.slice();
      const mortgaged = base.mortgaged.slice();
      cash[seat]! -= cost;
      mortgaged[a.sq] = false;
      return {
        ...base,
        cash,
        mortgaged,
        log: pushLog(base.log, `${base.names[seat]} unmortgaged ${BOARD[a.sq]!.shortName} (₮${cost})`),
      };
    }

    if (a.t === 'propose') {
      if (base.tradesThisTurn >= MAX_TRADES_PER_TURN) return null;
      if (a.to === seat || a.to < 0 || a.to >= n || base.bankrupt[a.to]) return null;
      if (a.give.cash > base.cash[seat]! || a.get.cash > base.cash[a.to]!) return null;
      if (a.give.cash + a.give.props.length + a.get.cash + a.get.props.length === 0) return null;
      if (!a.give.props.every((sq) => canTradeProp(base, seat, sq))) return null;
      if (!a.get.props.every((sq) => canTradeProp(base, a.to, sq))) return null;
      return {
        ...base,
        phase: 'trade',
        pendingTrade: { from: seat, to: a.to, give: a.give, get: a.get },
        tradesThisTurn: base.tradesThisTurn + 1,
        log: pushLog(base.log, `${base.names[seat]} offered a trade to ${base.names[a.to]}`),
      };
    }

    if (a.t === 'end') {
      if (base.doublesStreak > 0 && !base.inLockup[seat]) {
        return {
          ...base,
          phase: 'roll',
          landKind: null,
          tradesThisTurn: 0,
          log: pushLog(base.log, `${base.names[seat]} rolls again (doubles)!`),
        };
      }
      const nextTurn = nextActiveSeat(seat, base.bankrupt);
      return {
        ...base,
        turn: nextTurn,
        phase: 'roll',
        landKind: null,
        doublesStreak: 0,
        drawnCard: null,
        tradesThisTurn: 0,
        turnCount: base.turnCount + 1,
      };
    }
  }

  return null;
}

function applySell(s: TycoonState, seat: Seat, sq: number): TycoonState | null {
  if (!canSellHouse(s, seat, sq)) return null;
  const def = BOARD[sq]!;
  const cash = s.cash.slice();
  const houses = s.houses.slice();
  const refund = Math.floor(def.houseCost! / 2);
  cash[seat]! += refund;
  houses[sq]! -= 1;
  return {
    ...s,
    cash,
    houses,
    log: pushLog(s.log, `${s.names[seat]} sold building on ${def.shortName} (+₮${refund})`),
  };
}

function applyMortgage(s: TycoonState, seat: Seat, sq: number): TycoonState | null {
  if (!canMortgage(s, seat, sq)) return null;
  const def = BOARD[sq]!;
  const cash = s.cash.slice();
  const mortgaged = s.mortgaged.slice();
  cash[seat]! += def.mortgage!;
  mortgaged[sq] = true;
  return {
    ...s,
    cash,
    mortgaged,
    log: pushLog(s.log, `${s.names[seat]} mortgaged ${def.shortName} (+₮${def.mortgage})`),
  };
}

export function tick(s: TycoonState, now: number): TycoonState | null {
  if (s.over) return null;
  const dt = Math.max(0, now - s.lastTickAt);
  if (dt === 0) return null;

  let next: TycoonState = { ...s, lastTickAt: now };
  let changed = false;

  if (next.timeRemainingMs !== null) {
    const prevSec = Math.ceil(next.timeRemainingMs / 1000);
    const rem = Math.max(0, next.timeRemainingMs - dt);
    if (rem === 0) {
      return finishOnTime(next);
    }
    if (Math.ceil(rem / 1000) !== prevSec) {
      next = { ...next, timeRemainingMs: rem };
      changed = true;
    } else {
      next = { ...next, timeRemainingMs: rem };
    }
  }

  if (next.phase === 'auction' && next.auction) {
    const prevSec = Math.ceil(next.auction.remainingMs / 1000);
    const rem = Math.max(0, next.auction.remainingMs - dt);
    if (rem === 0) {
      return resolveAuction({ ...next, auction: { ...next.auction, remainingMs: 0 } });
    }
    const nextAuc = { ...next.auction, remainingMs: rem };
    if (Math.ceil(rem / 1000) !== prevSec) {
      next = { ...next, auction: nextAuc };
      changed = true;
    } else {
      next = { ...next, auction: nextAuc };
    }
  }

  return changed ? next : null;
}

export function view(s: TycoonState, seat: Seat | null): TycoonView {
  return {
    names: s.names,
    cash: s.cash,
    positions: s.positions,
    inLockup: s.inLockup,
    lockupTurns: s.lockupTurns,
    getOutCards: s.names.map((_, i) => getOutCardCount(s, i)),
    bankrupt: s.bankrupt,
    owners: s.owners,
    houses: s.houses,
    mortgaged: s.mortgaged,
    pot: s.pot,
    turn: s.turn,
    phase: s.phase,
    landKind: s.landKind,
    doublesStreak: s.doublesStreak,
    lastRoll: s.lastRoll,
    lastMove: s.lastMove,
    drawnCard: s.drawnCard,
    lastCard: s.lastCard,
    pendingDebt: s.pendingDebt,
    auction: s.auction
      ? {
          sq: s.auction.sq,
          decliner: s.auction.decliner,
          bidsSubmitted: s.auction.bids.map((b) => b !== null),
          myBid: seat !== null && seat >= 0 && seat < s.names.length ? (s.auction.bids[seat] ?? null) : null,
          durationMs: s.auction.durationMs,
          remainingMs: s.auction.remainingMs,
        }
      : null,
    pendingTrade: s.pendingTrade,
    tradesThisTurn: s.tradesThisTurn,
    log: s.log,
    moves: s.moves,
    turnCount: s.turnCount,
    over: s.over,
    winners: s.winners,
    endReason: s.endReason,
    timeLimitMs: s.timeLimitMs,
    timeRemainingMs: s.timeRemainingMs,
    settings: s.settings,
  };
}

function isValidTradeBundle(x: unknown): x is TradeBundle {
  if (!isObj(x)) return false;
  if (!isInt(x.cash, 0, 1_000_000)) return false;
  if (!isIntArray(x.props, null, 0, 39) || x.props.length > 28) return false;
  return new Set(x.props).size === x.props.length;
}

export function parseView(x: unknown): TycoonView | null {
  if (!isObj(x)) return null;
  const {
    names,
    cash,
    positions,
    inLockup,
    lockupTurns,
    getOutCards,
    bankrupt,
    owners,
    houses,
    mortgaged,
    pot,
    turn,
    phase,
    landKind,
    doublesStreak,
    lastRoll,
    lastMove,
    drawnCard,
    lastCard,
    pendingDebt,
    auction,
    pendingTrade,
    tradesThisTurn,
    log,
    moves,
    turnCount,
    over,
    winners,
    endReason,
    timeLimitMs,
    timeRemainingMs,
    settings,
  } = x;

  if (!Array.isArray(names) || names.length < 2 || names.length > 6) return null;
  if (!names.every((nm) => typeof nm === 'string' && nm.length <= 40)) return null;
  const n = names.length;

  if (!isIntArray(cash, n, 0, 10_000_000)) return null;
  if (!isIntArray(positions, n, 0, 39)) return null;
  if (!Array.isArray(inLockup) || inLockup.length !== n || !inLockup.every((b) => typeof b === 'boolean')) return null;
  if (!isIntArray(lockupTurns, n, 0, 3)) return null;
  if (!isIntArray(getOutCards, n, 0, 2)) return null;
  if (!Array.isArray(bankrupt) || bankrupt.length !== n || !bankrupt.every((b) => typeof b === 'boolean')) return null;

  if (!Array.isArray(owners) || owners.length !== 40) return null;
  if (!owners.every((o) => o === null || isInt(o, 0, n - 1))) return null;
  if (!isIntArray(houses, 40, 0, 5)) return null;
  if (!Array.isArray(mortgaged) || mortgaged.length !== 40 || !mortgaged.every((b) => typeof b === 'boolean')) return null;

  if (!isInt(pot, 0, 10_000_000)) return null;
  if (!isInt(turn, 0, n - 1)) return null;
  if (phase !== 'roll' && phase !== 'land' && phase !== 'auction' && phase !== 'manage' && phase !== 'trade') return null;
  if (landKind !== null && landKind !== 'buy' && landKind !== 'card' && landKind !== 'pay') return null;
  if (!isInt(doublesStreak, 0, 2)) return null;

  if (lastRoll !== null) {
    if (!isIntArray(lastRoll, 2, 1, 6)) return null;
  }

  if (lastMove !== null) {
    if (!isObj(lastMove)) return null;
    if (!isInt(lastMove.seat, 0, n - 1) || !isInt(lastMove.d1, 1, 6) || !isInt(lastMove.d2, 1, 6)) return null;
    if (!isInt(lastMove.from, 0, 39) || !isInt(lastMove.to, 0, 39)) return null;
    if (!isIntArray(lastMove.path, null, 0, 39) || lastMove.path.length > 42) return null;
    if (
      typeof lastMove.passedStart !== 'boolean' ||
      typeof lastMove.sentToLockup !== 'boolean' ||
      typeof lastMove.rolled !== 'boolean'
    ) {
      return null;
    }
  }

  const checkCard = (c: unknown): boolean =>
    c === null ||
    (isObj(c) && (c.deck === 'fortune' || c.deck === 'council') && isInt(c.id, 0, 15) && isInt(c.by, 0, n - 1));
  if (!checkCard(drawnCard) || !checkCard(lastCard)) return null;

  if (pendingDebt !== null) {
    if (!isObj(pendingDebt)) return null;
    if (!isInt(pendingDebt.amount, 1, 10_000_000)) return null;
    if (pendingDebt.creditor !== null && !isInt(pendingDebt.creditor, 0, n - 1)) return null;
    if (typeof pendingDebt.reason !== 'string' || pendingDebt.reason.length > 80) return null;
    if (pendingDebt.afterRoll !== undefined && !isInt(pendingDebt.afterRoll, 2, 12)) return null;
    if (pendingDebt.toPot !== undefined && typeof pendingDebt.toPot !== 'boolean') return null;
    if (pendingDebt.eachOther !== undefined && !isInt(pendingDebt.eachOther, 1, 10_000_000)) return null;
  }

  if (auction !== null) {
    if (!isObj(auction)) return null;
    if (!isInt(auction.sq, 0, 39) || !isInt(auction.decliner, 0, n - 1)) return null;
    if (
      !Array.isArray(auction.bidsSubmitted) ||
      auction.bidsSubmitted.length !== n ||
      !auction.bidsSubmitted.every((b) => typeof b === 'boolean')
    ) {
      return null;
    }
    if (auction.myBid !== null && !isInt(auction.myBid, 0, 10_000_000)) return null;
    if (!isInt(auction.durationMs, 1000, 120_000) || !isInt(auction.remainingMs, 0, 120_000)) return null;
  }

  if (pendingTrade !== null) {
    if (!isObj(pendingTrade)) return null;
    if (!isInt(pendingTrade.from, 0, n - 1) || !isInt(pendingTrade.to, 0, n - 1) || pendingTrade.from === pendingTrade.to) return null;
    if (!isValidTradeBundle(pendingTrade.give) || !isValidTradeBundle(pendingTrade.get)) return null;
  }

  if (!isInt(tradesThisTurn, 0, 100) || !isInt(moves, 0, 1e7) || !isInt(turnCount, 0, 1e7)) return null;
  if (!Array.isArray(log) || log.length > 20 || !log.every((l) => typeof l === 'string' && l.length <= 160)) return null;
  if (typeof over !== 'boolean') return null;
  if (!isIntArray(winners, null, 0, n - 1) || winners.length > n || new Set(winners).size !== winners.length) return null;
  if (endReason !== null && endReason !== 'elimination' && endReason !== 'time') return null;
  if (timeLimitMs !== null && !isInt(timeLimitMs, 60_000, 7_200_000)) return null;
  if (timeRemainingMs !== null && !isInt(timeRemainingMs, 0, 7_200_000)) return null;

  if (!isObj(settings)) return null;
  if (settings.startCash !== 1500 && settings.startCash !== 2000) return null;
  if (
    typeof settings.auctions !== 'boolean' ||
    typeof settings.freeParkingPot !== 'boolean' ||
    typeof settings.doubleOnStart !== 'boolean' ||
    typeof settings.evenBuild !== 'boolean'
  ) {
    return null;
  }
  if (settings.timeLimit !== 'none' && settings.timeLimit !== '30' && settings.timeLimit !== '60') return null;

  return x as unknown as TycoonView;
}

export function summary(v: TycoonView): ViewSummary {
  const n = v.names.length;
  const scores = v.cash.map((c, i) => (v.bankrupt[i] ? 'Out' : `₮${c}`));
  const status = v.log[v.log.length - 1];

  if (v.over) {
    const winNames = v.winners.map((w) => v.names[w] ?? '?').join(' & ');
    const text =
      v.endReason === 'time'
        ? `${winNames} win${v.winners.length === 1 ? 's' : ''} on net worth at time limit!`
        : `${winNames} wins Solis Bay!`;
    return {
      toAct: [],
      scores,
      status: text,
      outcome: { winners: v.winners, text },
    };
  }

  let toAct: Seat[];
  if (v.phase === 'auction' && v.auction) {
    toAct = [];
    for (let i = 0; i < n; i++) {
      if (!v.bankrupt[i] && !v.auction.bidsSubmitted[i]) toAct.push(i);
    }
  } else if (v.phase === 'trade' && v.pendingTrade) {
    toAct = [v.pendingTrade.to];
  } else {
    toAct = [v.turn];
  }

  return { toAct, scores, status, outcome: null };
}

export const engine: GameEngine<TycoonState, TycoonAction, TycoonView, TycoonSettings> = {
  init: (players, st, seed, now) => init(players, st, seed, now),
  parseAction,
  apply,
  tick,
  view,
  parseView,
  summary,
  bot: botMove,
  botDelayMs: 450,
};
