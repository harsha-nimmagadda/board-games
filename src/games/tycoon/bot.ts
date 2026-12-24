/**
 * Bots. Easy buys on a whim and hardly builds. Normal buys what it can afford, completes islands and builds. Hard also
 * knows how often boats stop where, keeps a reserve that fits the danger ahead, blocks islands and swaps stops.
 */
import type { BotLevel, Rng, Seat } from '../types';
import { BOARD, FINE, ISLANDS, LIGHTS, ODDS, OWNABLE, TOP_LEVEL, YARDS, buildCost } from './board';
import { canBuild, canPawn, canRaise, canRedeem, canSell, isClear, ownsIsland, redeemCost, rentAt, type Bundle, type TycoonAction, type TycoonState } from './engine';

const has = (s: TycoonState, seat: Seat, list: readonly number[]): number => list.reduce((n, i) => n + (s.owner[i] === seat ? 1 : 0), 0);

/** Would owning `stop` give `seat` the whole island? */
function completes(s: TycoonState, seat: Seat, stop: number): boolean {
  const g = BOARD[stop]!.island;
  return g !== undefined && ISLANDS[g]!.stops.every((i) => i === stop || s.owner[i] === seat);
}
const blocks = (s: TycoonState, seat: Seat, stop: number): boolean => s.names.some((_, o) => o !== seat && !s.out[o] && completes(s, o, stop));

/** Cash worth keeping: what the next trip round could cost. */
function danger(s: TycoonState, seat: Seat): number {
  let mean = 0;
  let worst = 0;
  for (const i of OWNABLE) {
    const o = s.owner[i];
    if (o === null || o === seat) continue;
    const r = rentAt(s, i, 7);
    mean += r * ODDS[i]!;
    // Only what lies within one roll of the boat
    const far = (i - s.pos[seat]! + BOARD.length) % BOARD.length;
    if (far >= 2 && far <= 12) worst = Math.max(worst, r);
  }
  return Math.round(mean * 2.5 + worst * 0.45);
}

/** What a stop is worth to `seat` in cash. */
function worth(s: TycoonState, seat: Seat, stop: number): number {
  const def = BOARD[stop]!;
  const price = def.price!;
  if (def.kind === 'light') return price * [1, 1.35, 1.8][has(s, seat, LIGHTS.filter((i) => i !== stop))]!;
  if (def.kind === 'yard') return price * (has(s, seat, YARDS.filter((i) => i !== stop)) ? 1.7 : 0.95);
  const rest = ISLANDS[def.island!]!.stops.filter((i) => i !== stop);
  const mine = has(s, seat, rest);
  const theirs = rest.filter((i) => s.owner[i] !== null && s.owner[i] !== seat).length;
  let v = price * (0.75 + ODDS[stop]! * 10);
  if (mine === 2) v += price * 1.3 + 180;
  else if (mine === 1 && !theirs) v += price * 0.45;
  else if (theirs) v -= price * 0.1;
  if (blocks(s, seat, stop)) v += price * 0.8 + 80;
  return v;
}

/** Everything a seat has, priced as a bot sees it: a whole island is worth far more than its stops, and two of three a bit. */
function fortune(s: TycoonState, seat: Seat): number {
  let sum = s.cash[seat]!;
  for (const g of ISLANDS) {
    const n = has(s, seat, g.stops);
    const price = g.stops.reduce((p, i) => p + (s.owner[i] === seat ? BOARD[i]!.price! * (0.75 + ODDS[i]! * 10) : 0), 0);
    sum += price * (n === 3 ? 2 : n === 2 ? 1.2 : 1) + (n === 3 ? 60 : 0);
  }
  for (const i of OWNABLE) {
    if (s.owner[i] !== seat) continue;
    if (BOARD[i]!.kind !== 'stop') sum += worth(s, seat, i);
    sum += s.level[i]! * buildCost(i) * 1.2 - (s.pawned[i] ? redeemCost(i) : 0);
  }
  return sum;
}

function raise(s: TycoonState, seat: Seat, level: BotLevel, rng: Rng): TycoonAction {
  if (s.cash[seat]! >= s.debt!.amount) return { t: 'pay' };
  if (canRaise(s, seat) < s.debt!.amount) return { t: 'quit' };
  const value = (i: number) => rentAt(s, i, 7) * ODDS[i]!;
  const pawns = OWNABLE.filter((i) => canPawn(s, seat, i)).sort((a, b) => value(a) - value(b));
  if (pawns.length) return { t: 'pawn', stop: pawns[level === 'easy' ? rng.int(pawns.length) : 0]! };
  const sales = OWNABLE.filter((i) => canSell(s, seat, i)).sort((a, b) => value(a) - value(b));
  return { t: 'sell', stop: sales[0]! };
}

/** The building that earns most for its price, leaving `keep` in cash. */
function bestBuild(s: TycoonState, seat: Seat, level: BotLevel, keep: number): number | null {
  let best: number | null = null;
  let top = 0;
  for (const i of OWNABLE) {
    if (!canBuild(s, seat, i)) continue;
    const lv = s.level[i]!;
    const cost = buildCost(i);
    if (s.cash[seat]! - cost < (level === 'hard' && lv < 2 ? keep * 0.55 : keep)) continue;
    const gain = ((BOARD[i]!.rents![lv + 1]! - BOARD[i]!.rents![lv]!) / cost) * (level === 'hard' ? ODDS[i]! * 30 : 1);
    if (gain > top) {
      top = gain;
      best = i;
    }
  }
  return best;
}

const after = (s: TycoonState, from: Seat, to: Seat, give: Bundle, get: Bundle): TycoonState => {
  const cash = s.cash.slice();
  const owner = s.owner.slice();
  cash[from]! += get.cash - give.cash;
  cash[to]! += give.cash - get.cash;
  for (const i of give.stops) owner[i] = to;
  for (const i of get.stops) owner[i] = from;
  return { ...s, cash, owner };
};

/** Good for `seat`, and no gift to the other side? */
function likes(s: TycoonState, seat: Seat, level: BotLevel): boolean {
  const { from, to, give, get } = s.trade!;
  const next = after(s, from, to, give, get);
  const mine = fortune(next, seat) - fortune(s, seat);
  if (level === 'normal') return mine >= 25;
  const other = seat === to ? from : to;
  const theirs = fortune(next, other) - fortune(s, other);
  return mine >= 25 && mine >= theirs * fair(s, next, seat, other, true);
}

const wins = (s: TycoonState, next: TycoonState, a: Seat): boolean => ISLANDS.some((_, g) => ownsIsland(next.owner, a, g) && !ownsIsland(s.owner, a, g));
/** The share of the other side's gain that makes a deal fair: more when only they get a whole island. */
const fair = (s: TycoonState, next: TycoonState, seat: Seat, other: Seat, hard: boolean): number => (wins(s, next, other) && !wins(s, next, seat) ? (hard ? 2 : 0.6) : 0.35);

/** The best deal both sides gain from: a swap, a purchase, or a swap with cash on either side. */
function offer(s: TycoonState, seat: Seat, keep: number, hard: boolean): TycoonAction | null {
  // Do not nag. Who starts the trades mostly decides who wins, so normal bots seldom do; but if they never did,
  // matches between them could go on for ever.
  if (s.turns - s.lastOffer[seat]! < s.names.length * (hard ? 2 : 24)) return null;
  const before = s.names.map((_, i) => (s.out[i] ? 0 : fortune(s, i)));
  const mine = OWNABLE.filter((i) => isClear(s, seat, i));
  let best: TycoonAction | null = null;
  let top = 40;
  for (const stop of OWNABLE) {
    const to = s.owner[stop];
    if (to === null || to === undefined || to === seat || !isClear(s, to, stop)) continue;
    for (const swap of [null, ...mine]) {
      for (const share of swap === null ? [1.4, 2, 2.8] : [-0.8, -0.3, 0, 0.4, 1]) {
        const cash = Math.round((BOARD[stop]!.price! * share) / 10) * 10;
        if (cash > s.cash[seat]! - keep || -cash > s.cash[to]!) continue;
        const give: Bundle = { cash: Math.max(0, cash), stops: swap === null ? [] : [swap] };
        const get: Bundle = { cash: Math.max(0, -cash), stops: [stop] };
        const next = after(s, seat, to, give, get);
        const gain = fortune(next, seat) - before[seat]!;
        const theirs = fortune(next, to) - before[to]!;
        if (theirs < 25 || theirs < gain * fair(s, next, to, seat, false) || gain < theirs * fair(s, next, seat, to, hard)) continue;
        // Islands made whole decide matches; small tidy-ups are worth less than keeping quiet
        const score = Math.min(gain, theirs * (hard ? 6 : 2)) * (wins(s, next, seat) ? 2 : 1);
        if (score > top) {
          top = score;
          best = { t: 'offer', to, give, get };
        }
      }
    }
  }
  return best;
}

export function botMove(s: TycoonState, seat: Seat, level: BotLevel, rng: Rng): TycoonAction | null {
  if (s.over || s.out[seat]) return null;
  const cash = s.cash[seat]!;

  if (s.phase === 'auction') {
    const { stop, bids } = s.auction!;
    if (bids[seat] !== null) return null;
    const price = BOARD[stop]!.price!;
    if (level === 'easy') return { t: 'bid', amount: rng.next() < 0.5 ? 0 : Math.min(cash, 1 + rng.int(Math.round(price * 0.7))) };
    const whole = completes(s, seat, stop);
    const keep = whole ? 30 : level === 'normal' ? 120 : danger(s, seat) * 0.6;
    const value = level === 'normal' ? price * (whole ? 1.3 : 0.85) : worth(s, seat, stop) * 0.95;
    // A little noise, so that equal bots do not always tie and a player cannot learn the exact number
    return { t: 'bid', amount: Math.max(0, Math.round(Math.min(cash - keep, value * (0.94 + rng.next() * 0.1)))) };
  }
  if (s.phase === 'trade') {
    if (s.trade!.to !== seat) return null;
    if (level === 'easy') return { t: 'answer', yes: rng.next() < (s.trade!.give.cash + s.trade!.give.stops.length * 100 >= s.trade!.get.cash + s.trade!.get.stops.length * 100 ? 0.6 : 0.15) };
    return { t: 'answer', yes: likes(s, seat, level) };
  }
  if (s.turn !== seat) return null;

  switch (s.phase) {
    case 'card':
      return { t: 'card' };
    case 'debt':
      return raise(s, seat, level, rng);
    case 'roll': {
      if (!s.held[seat] || level === 'easy') return { t: 'roll' };
      // Leave early while there is something to buy; later, Customs is a safe place to sit
      const forSale = OWNABLE.filter((i) => s.owner[i] === null).length;
      const go = level === 'normal' ? forSale > 4 : forSale > 3 || danger(s, seat) < 90;
      if (go && s.passes.some((p) => p.seat === seat)) return { t: 'pass' };
      if (go && cash >= FINE + 150) return { t: 'fine' };
      return { t: 'roll' };
    }
    case 'buy': {
      const at = s.pos[seat]!;
      const price = BOARD[at]!.price!;
      if (cash < price) return { t: 'decline' };
      if (level === 'easy') return { t: rng.next() < 0.6 ? 'buy' : 'decline' };
      if (completes(s, seat, at)) return { t: 'buy' };
      if (level === 'normal') return { t: cash - price >= 150 ? 'buy' : 'decline' };
      if (blocks(s, seat, at)) return { t: 'buy' };
      // With everyone else broke, an auction is cheaper
      const rich = Math.max(...s.cash.map((c, i) => (i === seat || s.out[i] ? 0 : c)));
      if (s.settings.auctions && rich < price * 0.5) return { t: 'decline' };
      return { t: cash - price >= danger(s, seat) * 0.5 ? 'buy' : 'decline' };
    }
    case 'manage': {
      if (level === 'easy') {
        const b = cash > 700 && rng.next() < 0.2 ? bestBuild(s, seat, level, 500) : null;
        return b !== null && s.level[b]! < TOP_LEVEL - 2 ? { t: 'build', stop: b } : { t: 'end' };
      }
      const keep = level === 'normal' ? 300 : Math.min(600, Math.max(80, danger(s, seat)));
      const back = OWNABLE.filter((i) => canRedeem(s, seat, i) && cash - redeemCost(i) >= keep).sort((a, b) => worth(s, seat, b) - worth(s, seat, a))[0];
      const build = bestBuild(s, seat, level, keep);
      const urgent = back !== undefined && BOARD[back]!.island !== undefined && ownsIsland(s.owner, seat, BOARD[back]!.island!);
      if (build !== null && !urgent) return { t: 'build', stop: build };
      if (back !== undefined) return { t: 'redeem', stop: back };
      return offer(s, seat, level === 'normal' ? 200 : Math.round(keep * 0.6), level === 'hard') ?? { t: 'end' };
    }
  }
  return null;
}
