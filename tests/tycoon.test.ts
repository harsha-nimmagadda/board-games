import { describe, expect, it } from 'vitest';
import game from '../src/games/tycoon';
import { BOARD, CARDS, CUSTOMS, DUES, FINE, HOME, ISLANDS, LIGHTS, ODDS, PATROL, ROUTE, SALARY, SANDBAR, STOPS, YARDS, nextOf } from '../src/games/tycoon/board';
import { BID_MS, DEFAULT_SETTINGS, apply, init, netWorth, parseAction, parseSettings, parseView, rentAt, summary, tick, view, type TycoonAction, type TycoonSettings, type TycoonState } from '../src/games/tycoon/engine';
import { makeRng } from '../src/games/rng';
import type { PlayerInfo } from '../src/games/types';

const players = (n: number): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ seat: i, name: `P${i}`, kind: 'human' }));

/** A seed whose next two dice are these. */
function dice(a: number, b: number): number {
  for (let s = 1; ; s++) {
    const r = makeRng(s);
    if (1 + r.int(6) === a && 1 + r.int(6) === b) return s;
  }
}
function make(over: Partial<TycoonState> = {}, st: Partial<TycoonSettings> = {}, n = 2): TycoonState {
  return { ...init(players(n), { ...DEFAULT_SETTINGS, ...st }, 42, 1000), ...over };
}
const owners = (o: Record<number, number>): (number | null)[] => Array.from({ length: STOPS }, (_, i) => o[i] ?? null);
const levels = (o: Record<number, number>): number[] => Array.from({ length: STOPS }, (_, i) => o[i] ?? 0);
const cardFirst = (title: string): number[] => {
  const id = CARDS.findIndex((c) => c.title === title);
  expect(id).toBeGreaterThanOrEqual(0);
  return [id, ...CARDS.map((_, i) => i).filter((i) => i !== id)];
};
function run(s: TycoonState, ...steps: [number, TycoonAction][]): TycoonState {
  for (const [seat, a] of steps) {
    const n = apply(s, seat, a);
    if (!n) throw new Error(`illegal ${JSON.stringify(a)} in ${s.phase}`);
    s = n;
  }
  return s;
}
const ROLL: TycoonAction = { t: 'roll' };

describe('the ferry line', () => {
  it('is one closed loop of 30 neighbouring stops, with each island in one piece', () => {
    expect(BOARD.length).toBe(STOPS);
    expect(new Set(ROUTE.map((p) => p.join())).size).toBe(30);
    ROUTE.forEach(([c, r], i) => {
      const [c2, r2] = ROUTE[(i + 1) % STOPS]!;
      expect(Math.abs(c - c2) + Math.abs(r - r2)).toBe(1);
    });
    for (const [g, isle] of ISLANDS.entries()) {
      expect(isle.stops.length).toBe(3);
      isle.stops.forEach((i, k) => {
        expect(BOARD[i]!.island).toBe(g);
        if (k) expect(i).toBe(isle.stops[k - 1]! + 1);
      });
    }
    expect([LIGHTS.length, YARDS.length]).toEqual([3, 2]);
    expect(BOARD[CUSTOMS]!.kind).toBe('customs');
    expect(BOARD[SANDBAR]!.kind).toBe('sandbar');
    expect(BOARD[PATROL]!.kind).toBe('patrol');
  });

  it('gives whole-number loans and sales, and rents that grow with every building', () => {
    for (const s of BOARD) if (s.price) expect(s.price % 2).toBe(0);
    for (const g of ISLANDS) expect(g.build % 2).toBe(0);
    for (const s of BOARD) s.rents?.forEach((r, i) => i && expect(r).toBeGreaterThan(s.rents![i - 1]!));
  });

  it('knows how often boats land where', () => {
    expect(ODDS.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
    expect(ODDS[PATROL]).toBe(0);
    expect(Math.max(...ODDS)).toBe(ODDS[CUSTOMS]);
  });
});

describe('sailing', () => {
  it('pays for passing Home Pier, and double for stopping there if that is on', () => {
    const past = run(make({ pos: [28, 0], rng: dice(1, 5) }), [0, ROLL]);
    expect(past.pos[0]).toBe(4);
    expect(past.cash[0]).toBe(1500 + SALARY);
    for (const [on, pay] of [[false, SALARY], [true, SALARY * 2]] as const) {
      const at = run(make({ pos: [25, 0], rng: dice(2, 3) }, { doubleHome: on }), [0, ROLL]);
      expect(at.pos[0]).toBe(HOME);
      expect(at.cash[0]).toBe(1500 + pay);
    }
  });

  it('collects dues in the Sandbar pot', () => {
    let s = run(make({ pos: [4, 18], rng: dice(2, 3) }, { sandbarPot: true }), [0, ROLL], [0, { t: 'end' }]);
    expect(s.pot).toBe(DUES);
    s = run({ ...s, rng: dice(1, 4) }, [1, ROLL]);
    expect(s.pot).toBe(0);
    expect(s.cash).toEqual([1500 - DUES, 1500 + DUES]);
  });

  it('gives another turn after a double, and Customs after three', () => {
    let s = run(make({ pos: [1, 0], rng: dice(4, 4) }), [0, ROLL], [0, { t: 'end' }]);
    expect(s.turn).toBe(0);
    s = run({ ...s, doubles: 2, rng: dice(2, 2) }, [0, ROLL]);
    expect(s.held[0]).toBe(true);
    expect(s.pos[0]).toBe(CUSTOMS);
    expect(s.turn).toBe(1);
  });

  it('lets a boat out of Customs by fine, pass, double or after the third try', () => {
    const held = { pos: [CUSTOMS, 0], held: [true, false] };
    expect(run(make(held), [0, { t: 'fine' }])).toMatchObject({ held: [false, false], cash: [1500 - FINE, 1500], phase: 'roll' });
    const pass = run(make({ ...held, passes: [{ card: 8, seat: 0 }], deck: [1] }), [0, { t: 'pass' }]);
    expect(pass).toMatchObject({ held: [false, false], passes: [], deck: [1, 8] });
    const dbl = run(make({ ...held, rng: dice(4, 4) }), [0, ROLL]);
    expect([dbl.pos[0], dbl.held[0], dbl.doubles]).toEqual([21, false, 0]);
    const stay = run(make({ ...held, rng: dice(1, 2) }), [0, ROLL]);
    expect([stay.pos[0], stay.tries[0], stay.phase]).toEqual([CUSTOMS, 1, 'manage']);
    const third = run(make({ ...held, tries: [2, 0], rng: dice(1, 2) }), [0, ROLL]);
    expect([third.pos[0], third.held[0], third.cash[0]]).toEqual([16, false, 1500 - FINE]);
    // Too poor for the fine: raise it first, then sail
    let poor = run(make({ ...held, tries: [2, 0], cash: [10, 1500], owner: owners({ 5: 0 }), rng: dice(1, 2) }), [0, ROLL]);
    expect(poor.phase).toBe('debt');
    poor = run(poor, [0, { t: 'pawn', stop: 5 }], [0, { t: 'pay' }]);
    expect([poor.pos[0], poor.held[0], poor.cash[0]]).toEqual([16, false, 10 + 85 - FINE]);
  });
});

describe('stops, rent and buildings', () => {
  it('sells a free stop, or skips it without auctions', () => {
    const s = run(make({ rng: dice(1, 2) }, { auctions: false }), [0, ROLL]);
    expect(s.phase).toBe('buy');
    expect(run(s, [0, { t: 'buy' }])).toMatchObject({ cash: [1390, 1500], phase: 'manage' });
    expect(run(s, [0, { t: 'decline' }])).toMatchObject({ phase: 'manage', auction: null });
  });

  it('charges the right rent', () => {
    const s = make({ owner: owners({ 1: 1, 2: 1, 5: 1, 17: 1, 22: 1 }) });
    expect(rentAt(s, 1, 7)).toBe(7);
    expect(rentAt(s, 5, 7)).toBe(75);
    expect(rentAt(s, 5, 7, true)).toBe(150);
    expect(rentAt(s, 22, 8)).toBe(40);
    expect(rentAt(s, 22, 8, true)).toBe(96);
    const full = { ...s, owner: owners({ 1: 1, 2: 1, 3: 1 }), level: levels({ 2: 4 }) };
    expect(rentAt(full, 1, 7)).toBe(14);
    expect(rentAt(full, 2, 7)).toBe(380);
    expect(rentAt({ ...full, pawned: full.pawned.map((_, i) => i === 1) }, 1, 7)).toBe(0);
    const paid = run({ ...full, rng: dice(1, 1) }, [0, ROLL]);
    expect(paid.cash).toEqual([1120, 1880]);
    expect(paid.rentIn).toEqual([0, 380]);
  });

  it('builds evenly on whole islands only', () => {
    const s = make({ phase: 'manage', owner: owners({ 1: 0, 2: 0, 3: 0, 6: 0 }) });
    expect(apply(s, 0, { t: 'build', stop: 6 })).toBeNull();
    const one = run(s, [0, { t: 'build', stop: 1 }]);
    expect(apply(one, 0, { t: 'build', stop: 1 })).toBeNull();
    expect(apply({ ...one, settings: { ...one.settings, evenBuild: false } }, 0, { t: 'build', stop: 1 })).not.toBeNull();
    // With buildings on the island nothing there can be pawned
    expect(apply(one, 0, { t: 'pawn', stop: 2 })).toBeNull();
    const back = run(one, [0, { t: 'sell', stop: 1 }], [0, { t: 'pawn', stop: 1 }]);
    expect(back.cash[0]).toBe(1500 - 60 + 30 + 45);
    expect(apply(back, 0, { t: 'build', stop: 2 })).toBeNull();
    expect(run(back, [0, { t: 'redeem', stop: 1 }]).cash[0]).toBe(1515 - 50);
    expect(apply({ ...s, level: levels({ 1: 4, 2: 4, 3: 4 }) }, 0, { t: 'build', stop: 1 })).toBeNull();
  });
});

describe('sealed auctions', () => {
  const open = () => run(make({ rng: dice(2, 3) }, {}, 3), [0, ROLL], [0, { t: 'decline' }]);

  it('hides bids, and gives a tie to the first player after the one who passed', () => {
    let s = run(open(), [2, { t: 'bid', amount: 90 }]);
    expect(view(s, 2).auction!.mine).toBe(90);
    for (const seat of [0, 1, null]) {
      expect(view(s, seat).auction!.mine).toBeNull();
      // No trace of the number anywhere in what the others get
      expect(JSON.stringify({ ...view(s, seat), cash: 0 })).not.toMatch(/\b90\b/);
    }
    expect(summary(view(s, null)).toAct).toEqual([0, 1]);
    expect(apply(s, 2, { t: 'bid', amount: 95 })).toBeNull();
    expect(apply(s, 1, { t: 'bid', amount: 1501 })).toBeNull();
    s = run(s, [0, { t: 'bid', amount: 90 }], [1, { t: 'bid', amount: 90 }]);
    expect(s.owner[5]).toBe(1);
    expect(s.cash).toEqual([1500, 1410, 1500]);
    expect(s.turn).toBe(0);
  });

  it('starts the clock when the auction starts, and again after each bid', () => {
    const s = make({ phase: 'buy', pos: [5, 0] });
    const a = apply(s, 0, { t: 'decline' }, 500_000)!;
    // The match had no clock before, so the time until now must not count
    expect(tick(a, 500_100)).toBeNull();
    const later = tick(a, 530_000)!;
    expect(later.auction!.leftMs).toBe(BID_MS - 30_000);
    const bid = apply(later, 0, { t: 'bid', amount: 10 }, 530_000)!;
    expect(bid.auction!.leftMs).toBe(BID_MS);
    const done = tick(bid, 530_000 + BID_MS)!;
    expect(done.auction).toBeNull();
    expect(done.owner[5]).toBe(0);
  });

  it('leaves the stop for sale when nobody bids, and does not wait for players without cash', () => {
    const s = run(open(), [0, { t: 'bid', amount: 0 }], [1, { t: 'bid', amount: 0 }], [2, { t: 'bid', amount: 0 }]);
    expect(s.owner[5]).toBeNull();
    const broke = run(make({ phase: 'buy', pos: [5, 0], cash: [50, 0] }), [0, { t: 'decline' }]);
    expect(summary(view(broke, null)).toAct).toEqual([0]);
  });
});

describe('postcards', () => {
  const draw = (title: string, over: Partial<TycoonState> = {}, n = 2) => run(make({ rng: dice(1, 3), deck: cardFirst(title), ...over }, {}, n), [0, ROLL], [0, { t: 'card' }]);

  it('moves money', () => {
    expect(draw('Regatta prize').cash[0]).toBe(1600);
    expect(draw('Barnacles').cash[0]).toBe(1410);
    expect(draw('Your birthday', { cash: [1500, 10, 1500] }, 3).cash).toEqual([1540, 0, 1470]);
    expect(draw('Drinks for the crew', {}, 3).cash).toEqual([1440, 1530, 1530]);
    expect(draw('Storm damage', { owner: owners({ 6: 0, 7: 0 }), level: levels({ 6: 2, 7: 4 }) }).cash[0]).toBe(1500 - 60 - 110);
  });

  it('moves boats', () => {
    expect(draw('Fair wind')).toMatchObject({ pos: [0, 0], cash: [1650, 1500] });
    expect(draw('Moonlight cruise')).toMatchObject({ pos: [16, 0], phase: 'buy' });
    expect(draw('Wrong tide')).toMatchObject({ pos: [1, 0], phase: 'buy', cash: [1500, 1500] });
    expect(draw('Papers, please')).toMatchObject({ pos: [CUSTOMS, 0], held: [true, false], turn: 1 });
    expect(draw('Follow the light', { owner: owners({ 5: 1 }) }).cash).toEqual([1440, 1560]);
    expect(draw('Engine trouble', { owner: owners({ 22: 1 }) }).cash).toEqual([1500 - 48, 1548]);
    expect(nextOf(24, LIGHTS)).toBe(5);
  });

  it('keeps a pass out of the deck until it is used', () => {
    const s = draw('Harbour pass');
    expect(view(s, 1).passes).toEqual([1, 0]);
    expect(s.deck.length).toBe(CARDS.length - 1);
  });
});

describe('trades', () => {
  const s = make({ phase: 'manage', owner: owners({ 1: 0, 6: 1, 7: 1, 8: 1 }) });
  const offer = (give: [number, number[]], get: [number, number[]], to = 1): TycoonAction => ({ t: 'offer', to, give: { cash: give[0], stops: give[1] }, get: { cash: get[0], stops: get[1] } });

  it('swaps stops and cash when the other side agrees', () => {
    const o = run(s, [0, offer([100, [1]], [0, [6]])]);
    expect(summary(view(o, null)).toAct).toEqual([1]);
    expect(run(o, [1, { t: 'answer', yes: false }])).toMatchObject({ phase: 'manage', cash: [1500, 1500] });
    const y = run(o, [1, { t: 'answer', yes: true }]);
    expect(y.cash).toEqual([1400, 1600]);
    expect([y.owner[1], y.owner[6]]).toEqual([1, 0]);
  });

  it('refuses trades nobody could keep', () => {
    expect(apply(s, 0, offer([0, [6]], [0, []]))).toBeNull(); // not theirs to give
    expect(apply(s, 0, offer([1501, []], [0, [6]]))).toBeNull();
    expect(apply(s, 0, offer([10, []], [20, []]))).toBeNull(); // cash for cash
    expect(apply(s, 0, offer([10, []], [0, [6]], 0))).toBeNull();
    expect(apply({ ...s, level: levels({ 7: 1 }) }, 0, offer([10, []], [0, [6]]))).toBeNull(); // buildings on the island
  });
});

describe('going under and the end', () => {
  it('only lets a player give up who really cannot pay, and hands everything over', () => {
    const base = { pos: [22, 0], rng: dice(1, 3), owner: owners({ 1: 0, 26: 1, 27: 1, 28: 1 }), level: levels({ 26: 4 }), cash: [100, 200] };
    const debt = run(make(base), [0, ROLL]);
    expect(debt).toMatchObject({ phase: 'debt', debt: { amount: 1500, to: 1 } });
    expect(apply(debt, 0, { t: 'pay' })).toBeNull();
    const over = run(debt, [0, { t: 'quit' }]);
    expect(over).toMatchObject({ over: true, winners: [1], endReason: 'afloat', cash: [0, 300], out: [true, false] });
    expect(over.owner[1]).toBe(1);
    expect(apply(run(make({ ...base, cash: [1470, 200] }), [0, ROLL]), 0, { t: 'quit' })).toBeNull();
    const v = view(over, null);
    expect(summary(v).outcome!.winners).toEqual([1]);
    expect(parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
  });

  it('puts stops back on sale when the harbour office is owed', () => {
    const s = run(make({ pos: [4, 0, 0], rng: dice(2, 3), cash: [5, 900, 900], owner: owners({ 1: 0 }), pawned: BOARD.map((_, i) => i === 1), passes: [{ card: 8, seat: 0 }], deck: [1] }, {}, 3), [0, ROLL], [0, { t: 'quit' }]);
    expect(s).toMatchObject({ over: false, turn: 1, out: [true, false, false], passes: [], deck: [1, 8] });
    expect([s.owner[1], s.pawned[1]]).toEqual([null, false]);
  });

  it('ends on time with the highest worth', () => {
    const s = make({ owner: owners({ 28: 1 }), cash: [1600, 1300] }, { timeLimit: '30' });
    expect(netWorth(s, 1)).toBe(1730);
    const over = tick(s, 1000 + 30 * 60_000)!;
    expect(over).toMatchObject({ over: true, winners: [1], endReason: 'time' });
    expect(over.wealth[over.wealth.length - 1]).toEqual([1600, 1730]);
  });
});

describe('views, actions and settings', () => {
  it('keeps the deck, the dice seed and the passes’ cards private', () => {
    const v = view(make(), 0) as unknown as Record<string, unknown>;
    for (const k of ['rng', 'deck', 'lastTickAt', 'pace', 'lastOffer']) expect(k in v).toBe(false);
  });

  it('checks everything that arrives', () => {
    const v = view(run(make({ rng: dice(1, 2) }), [0, ROLL]), 0);
    expect(parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    const bad: Record<string, unknown>[] = [
      { cash: [1] }, { pos: [0, 30] }, { owner: owners({ 1: 2 }) }, { level: levels({ 1: 5 }) }, { phase: 'x' }, { phase: 'debt' }, { turn: 2 },
      { roll: [0, 1] }, { card: 99 }, { say: ['x'.repeat(300)] }, { wealth: [] }, { winners: [0, 0] }, { settings: { startCash: 1 } },
      { lastMove: { seat: 0, from: 0, path: [31], rolled: true, towed: false } },
      { phase: 'auction', auction: { stop: 1, by: 0, done: [true], mine: null, leftMs: 1 } },
      { phase: 'trade', trade: { from: 0, to: 0, give: { cash: 0, stops: [] }, get: { cash: 0, stops: [] } } },
    ];
    for (const b of bad) expect(parseView({ ...v, ...b })).toBeNull();
    for (const a of [null, { t: 'bid', amount: -1 }, { t: 'bid', amount: 1.5 }, { t: 'build', stop: 30 }, { t: 'offer', to: 1, give: { cash: 0, stops: [1, 1] }, get: { cash: 0, stops: [] } }, { t: 'answer' }]) expect(parseAction(a)).toBeNull();
    expect(parseSettings({ startCash: 7, timeLimit: '5', evenBuild: false })).toEqual({ ...DEFAULT_SETTINGS, evenBuild: false });
    expect(apply(make(), 1, ROLL)).toBeNull();
    expect(game.engine.botPauseMs!(run(make({ rng: dice(6, 5) }), [0, ROLL]))).toBeGreaterThan(2500);
  });
});
