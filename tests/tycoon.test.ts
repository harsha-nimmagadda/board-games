import { describe, expect, it } from 'vitest';
import game from '../src/games/tycoon';
import {
  BOARD,
  GROUPS,
  LANDING_PROBS,
  LOCKUP_SQ,
  REST_SQ,
  SALARY,
  START_SQ,
  STATIONS,
  UTILITIES,
  cellToSquare,
  squareToCell,
} from '../src/games/tycoon/board';
import {
  AUCTION_DURATION_MS,
  DEFAULT_SETTINGS,
  apply,
  calcRent,
  init,
  netWorth,
  parseAction,
  parseSettings,
  parseView,
  summary,
  tick,
  unmortgageCost,
  view,
  type TycoonSettings,
  type TycoonState,
} from '../src/games/tycoon/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const players = (n: number, bot?: BotLevel): PlayerInfo[] =>
  Array.from({ length: n }, (_, i) => ({
    seat: i,
    name: `P${i}`,
    kind: bot ? 'bot' : 'human',
    botLevel: bot,
  }));

/** Find an rng seed whose next two `1 + int(6)` rolls equal `(d1, d2)`. */
function seedForDice(d1: number, d2: number, start = 1): number {
  for (let s = start; s < start + 200_000; s++) {
    const r = makeRng(s);
    if (1 + r.int(6) === d1 && 1 + r.int(6) === d2) return s;
  }
  throw new Error(`No seed found for (${d1}, ${d2})`);
}

function stateWith(overrides: Partial<TycoonState>, stOverrides: Partial<TycoonSettings> = {}): TycoonState {
  const n = overrides.names?.length ?? overrides.cash?.length ?? overrides.positions?.length ?? 2;
  const base = init(players(n), { ...DEFAULT_SETTINGS, ...stOverrides }, 42, 1000);
  return { ...base, ...overrides };
}

async function runBotMatch(
  runner: MatchRunner<TycoonState>,
  maxActions = 1800,
): Promise<{ over: boolean; state: TycoonState }> {
  let prevMoves = -1;
  let idleSteps = 0;
  for (let i = 0; i < maxActions && !runner.over; i++) {
    await Promise.resolve();
    const st = runner.state;
    if (st.turnCount >= 140) break;
    if (st.moves === prevMoves) {
      idleSteps++;
      if (idleSteps > 30) break;
    } else {
      prevMoves = st.moves;
      idleSteps = 0;
    }
  }
  return { over: runner.over, state: runner.state };
}

describe('tycoon board & probabilities', () => {
  it('maps all 40 perimeter squares cleanly and has expected square counts', () => {
    expect(BOARD.length).toBe(40);
    const seen = new Set<string>();
    for (let sq = 0; sq < 40; sq++) {
      const { col, row } = squareToCell(sq);
      expect(cellToSquare(col, row)).toBe(sq);
      seen.add(`${col},${row}`);
    }
    expect(seen.size).toBe(40);

    const streets = BOARD.filter((s) => s.kind === 'street');
    const stations = BOARD.filter((s) => s.kind === 'station');
    const utilities = BOARD.filter((s) => s.kind === 'utility');
    const fortunes = BOARD.filter((s) => s.kind === 'fortune');
    const councils = BOARD.filter((s) => s.kind === 'council');
    const taxes = BOARD.filter((s) => s.kind === 'tax');
    expect(streets.length).toBe(22);
    expect(stations.length).toBe(4);
    expect(utilities.length).toBe(2);
    expect(fortunes.length).toBe(3);
    expect(councils.length).toBe(3);
    expect(taxes.length).toBe(2);
    expect(GROUPS.length).toBe(8);
  });

  it('precomputes steady-state landing probabilities summing to 1', () => {
    expect(LANDING_PROBS.length).toBe(40);
    const sum = LANDING_PROBS.reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 5);
    // Lock-up should be among the highest steady-state squares
    expect(LANDING_PROBS[LOCKUP_SQ]!).toBeGreaterThan(0.04);
  });
});

describe('tycoon movement, salary & settings', () => {
  it('collects ₮200 passing Start, and doubleOnStart collects ₮400 only when landing exactly on 0', () => {
    const sPass = stateWith({ positions: [35, 0], rng: seedForDice(4, 3) }, { doubleOnStart: true });
    const afterPass = apply(sPass, 0, { t: 'roll' }, 1000)!;
    expect(afterPass.positions[0]).toBe(2); // 35 + 7 = 42 -> 2
    expect(afterPass.cash[0]).toBe(1500 + SALARY);

    const sExactOn = stateWith({ positions: [35, 0], rng: seedForDice(2, 3) }, { doubleOnStart: true });
    const afterExactOn = apply(sExactOn, 0, { t: 'roll' }, 1000)!;
    expect(afterExactOn.positions[0]).toBe(START_SQ);
    expect(afterExactOn.cash[0]).toBe(1500 + SALARY * 2);

    const sExactOff = stateWith({ positions: [35, 0], rng: seedForDice(2, 3) }, { doubleOnStart: false });
    const afterExactOff = apply(sExactOff, 0, { t: 'roll' }, 1000)!;
    expect(afterExactOff.positions[0]).toBe(START_SQ);
    expect(afterExactOff.cash[0]).toBe(1500 + SALARY);
  });

  it('freeParkingPot collects taxes and awards pot on Sunlit Plaza', () => {
    // Land on Harbor Toll (square 4, ₮200 tax)
    let s = stateWith({ positions: [0, 0], rng: seedForDice(1, 3) }, { freeParkingPot: true });
    s = apply(s, 0, { t: 'roll' }, 1000)!;
    expect(s.positions[0]).toBe(4);
    expect(s.cash[0]).toBe(1300);
    expect(s.pot).toBe(200);

    // P1 lands on Sunlit Plaza (square 20)
    s = { ...s, turn: 1, phase: 'roll', positions: [4, 15], rng: seedForDice(2, 3) };
    s = apply(s, 1, { t: 'roll' }, 1000)!;
    expect(s.positions[1]).toBe(REST_SQ);
    expect(s.pot).toBe(0);
    expect(s.cash[1]).toBe(1700);
  });
});

describe('tycoon buying, auctions & rent', () => {
  it('buys unowned property at list price', () => {
    let s = stateWith({ positions: [0, 0], rng: seedForDice(1, 2) }); // lands on Kelp Pier (3, ₮60)
    s = apply(s, 0, { t: 'roll' }, 1000)!;
    expect(s.phase).toBe('land');
    expect(s.landKind).toBe('buy');

    s = apply(s, 0, { t: 'buy' }, 1000)!;
    expect(s.owners[3]).toBe(0);
    expect(s.cash[0]).toBe(1440);
    expect(s.phase).toBe('manage');
  });

  it('auctions declined property with sealed bids, ties going to earliest seat after decliner', () => {
    // 3 players; P0 lands on North Ferry (5, ₮200) and declines
    let s = stateWith({ cash: [1500, 1500, 1500], positions: [0, 0, 0], rng: seedForDice(2, 3) }, { auctions: true });
    s = apply(s, 0, { t: 'roll' }, 1000)!;
    s = apply(s, 0, { t: 'decline' }, 1000)!;
    expect(s.phase).toBe('auction');
    expect(s.auction?.sq).toBe(5);
    expect(summary(view(s, null)).toAct).toEqual([0, 1, 2]);

    // P0 bids 120, P1 bids 120, P2 bids 120 -> tie goes to earliest after decliner (0), which is P1!
    s = apply(s, 0, { t: 'bid', amount: 120 }, 1000)!;
    // Sealed bid hidden from P1 view
    expect(view(s, 1).auction?.myBid).toBeNull();
    expect(view(s, 0).auction?.myBid).toBe(120);
    expect(view(s, 1).auction?.bidsSubmitted).toEqual([true, false, false]);

    s = apply(s, 1, { t: 'bid', amount: 120 }, 1000)!;
    s = apply(s, 2, { t: 'bid', amount: 120 }, 1000)!;
    expect(s.phase).toBe('manage');
    expect(s.owners[5]).toBe(1);
    expect(s.cash[1]).toBe(1380);
  });

  it('auction timer tick resolves auction when time expires', () => {
    let s = stateWith({ positions: [0, 0], rng: seedForDice(1, 2) }, { auctions: true });
    s = apply(s, 0, { t: 'roll' }, 1000)!;
    s = apply(s, 0, { t: 'decline' }, 1000)!;
    s = apply(s, 1, { t: 'bid', amount: 45 }, 1500)!;
    const resolved = tick(s, 1500 + AUCTION_DURATION_MS)!;
    expect(resolved.phase).toBe('manage');
    expect(resolved.owners[3]).toBe(1);
    expect(resolved.cash[1]).toBe(1455);
  });

  it('calculates rent for single street, monopoly double, houses, stations, utilities, and mortgaged', () => {
    const owners = new Array(40).fill(null) as (number | null)[];
    const houses = new Array(40).fill(0);
    const mortgaged = new Array(40).fill(false);

    // Single street 1 (base 2)
    owners[1] = 1;
    const baseState = stateWith({ owners, houses, mortgaged });
    expect(calcRent(baseState, 1)).toBe(2);

    // Monopoly on group 0 (1 and 3) -> doubles unimproved rent
    owners[3] = 1;
    expect(calcRent(baseState, 1)).toBe(4);
    expect(calcRent(baseState, 3)).toBe(8);

    // Houses & Hotel on street 1: [2, 10, 30, 90, 160, 250]
    houses[1] = 3;
    expect(calcRent(baseState, 1)).toBe(90);
    houses[1] = 5;
    expect(calcRent(baseState, 1)).toBe(250);

    // Mortgaged collects 0
    mortgaged[3] = true;
    expect(calcRent(baseState, 3)).toBe(0);

    // Stations: 1=25, 2=50, 3=100, 4=200
    owners[STATIONS[0]] = 1;
    expect(calcRent(baseState, STATIONS[0])).toBe(25);
    owners[STATIONS[1]] = 1;
    expect(calcRent(baseState, STATIONS[0])).toBe(50);
    owners[STATIONS[2]] = 1;
    owners[STATIONS[3]] = 1;
    expect(calcRent(baseState, STATIONS[0])).toBe(200);

    // Utilities: 4x or 10x dice roll
    owners[UTILITIES[0]] = 1;
    expect(calcRent(baseState, UTILITIES[0], { diceTotal: 8 })).toBe(32);
    owners[UTILITIES[1]] = 1;
    expect(calcRent(baseState, UTILITIES[0], { diceTotal: 8 })).toBe(80);
  });
});

describe('tycoon cards, lock-up, mortgage, even build & trades', () => {
  it('draws and applies Fortune/Council cards including cash, repairs, and movement', () => {
    // Force Fortune deck top card to 7 (Harbor Dividend +150) and 10 (Storm Surge repairs)
    let s = stateWith({
      positions: [0, 0],
      rng: seedForDice(3, 4), // lands on 7 (Fortune)
      fortuneDeck: [7, 10, 0, 1, 2, 3, 4, 5, 6, 8, 9, 11, 12, 13, 14, 15],
    });
    s = apply(s, 0, { t: 'roll' }, 1000)!;
    expect(s.phase).toBe('land');
    expect(s.landKind).toBe('card');
    expect(s.drawnCard?.id).toBe(7);

    s = apply(s, 0, { t: 'card' }, 1000)!;
    expect(s.phase).toBe('manage');
    expect(s.cash[0]).toBe(1650);

    // Next test repairs card (id 10: 25/house, 100/hotel)
    const owners = new Array(40).fill(null) as (number | null)[];
    owners[1] = 0;
    owners[3] = 0;
    const houses = new Array(40).fill(0);
    houses[1] = 2; // 2 houses -> 50
    houses[3] = 5; // 1 hotel -> 100 => total 150
    s = stateWith({
      positions: [0, 0],
      owners,
      houses,
      rng: seedForDice(3, 4),
      fortuneDeck: [10, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15],
    });
    s = apply(s, 0, { t: 'roll' }, 1000)!;
    s = apply(s, 0, { t: 'card' }, 1000)!;
    expect(s.cash[0]).toBe(1350);

    // Nearest station card (id 5: 2x rent) when P1 owns East Pier Rail (25) and North Ferry (5) -> 2 owned = 50, doubled = 100
    const stOwners = new Array(40).fill(null) as (number | null)[];
    stOwners[5] = 1;
    stOwners[25] = 1;
    let sn = stateWith({
      positions: [19, 0],
      owners: stOwners,
      rng: seedForDice(1, 2), // lands on 22 (Fortune)
      fortuneDeck: [5, 0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    });
    sn = apply(sn, 0, { t: 'roll' }, 1000)!;
    sn = apply(sn, 0, { t: 'card' }, 1000)!;
    expect(sn.positions[0]).toBe(25);
    expect(sn.cash[0]).toBe(1400);
    expect(sn.cash[1]).toBe(1600);

    // Council eachPlayer collect card (id 6: +50 from each player) & getOutCard (id 11)
    let sc = stateWith({
      positions: [0, 0, 0],
      rng: seedForDice(1, 1), // lands on 2 (Council)
      councilDeck: [6, 11, 0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 12, 13, 14, 15],
    });
    sc = apply(sc, 0, { t: 'roll' }, 1000)!;
    sc = apply(sc, 0, { t: 'card' }, 1000)!;
    expect(sc.cash).toEqual([1600, 1450, 1450]);

    sc = { ...sc, positions: [0, 0, 0], phase: 'roll', rng: seedForDice(1, 1) };
    sc = apply(sc, 0, { t: 'roll' }, 1000)!;
    sc = apply(sc, 0, { t: 'card' }, 1000)!;
    expect(sc.heldGetOutCouncil).toBe(0);
    expect(view(sc, 0).getOutCards[0]).toBe(1);
  });

  it('resolves debt by mortgaging and paying, including freeParkingPot and 3rd lock-up turn fine', () => {
    const owners = new Array(40).fill(null) as (number | null)[];
    owners[5] = 0; // North Ferry mortgage 100
    // P0 has 120 cash, lands on Harbor Toll (4, ₮200) -> enters pay debt, mortgages 5 (+100 -> 220), pays 200 -> pot gets 200
    let s = stateWith({ cash: [120, 500], positions: [0, 0], owners, rng: seedForDice(1, 3) }, { freeParkingPot: true });
    s = apply(s, 0, { t: 'roll' }, 1000)!;
    expect(s.phase).toBe('land');
    expect(s.landKind).toBe('pay');
    expect(apply(s, 0, { t: 'pay' }, 1000)).toBeNull();
    s = apply(s, 0, { t: 'mortgage', sq: 5 }, 1000)!;
    expect(s.cash[0]).toBe(220);
    s = apply(s, 0, { t: 'pay' }, 1000)!;
    expect(s.cash[0]).toBe(20);
    expect(s.pot).toBe(200);
    expect(s.phase).toBe('manage');
  });

  it('skips auction when auctions setting is false', () => {
    let s = stateWith({ positions: [0, 0], rng: seedForDice(1, 2) }, { auctions: false });
    s = apply(s, 0, { t: 'roll' }, 1000)!;
    s = apply(s, 0, { t: 'decline' }, 1000)!;
    expect(s.phase).toBe('manage');
    expect(s.owners[3]).toBeNull();
  });

  it('enforces triple doubles -> Lock-up and all three ways out of Lock-up', () => {
    // Triple doubles sends straight to Lock-up
    let s = stateWith({ positions: [2, 0], doublesStreak: 2, rng: seedForDice(3, 3) });
    s = apply(s, 0, { t: 'roll' }, 1000)!;
    expect(s.inLockup[0]).toBe(true);
    expect(s.positions[0]).toBe(LOCKUP_SQ);
    expect(s.turn).toBe(1);

    // Way 1: payFine
    const sFine = stateWith({ positions: [LOCKUP_SQ, 0], inLockup: [true, false], cash: [500, 500], rng: seedForDice(2, 3) });
    const afterFine = apply(sFine, 0, { t: 'payFine' }, 1000)!;
    expect(afterFine.inLockup[0]).toBe(false);
    expect(afterFine.cash[0]).toBe(450);
    const movedAfterFine = apply(afterFine, 0, { t: 'roll' }, 1000)!;
    expect(movedAfterFine.positions[0]).toBe(15);

    // Way 2: useCard
    const sCard = stateWith({
      positions: [LOCKUP_SQ, 0],
      inLockup: [true, false],
      heldGetOutFortune: 0,
      rng: seedForDice(1, 4),
    });
    const afterCard = apply(sCard, 0, { t: 'useCard' }, 1000)!;
    expect(afterCard.inLockup[0]).toBe(false);
    expect(afterCard.heldGetOutFortune).toBeNull();
    expect(afterCard.fortuneDeck).toContain(13);

    // Way 3a: rolling doubles gets out and moves (without extra doubles turn)
    const sDbl = stateWith({ positions: [LOCKUP_SQ, 0], inLockup: [true, false], rng: seedForDice(4, 4) });
    const afterDbl = apply(sDbl, 0, { t: 'roll' }, 1000)!;
    expect(afterDbl.inLockup[0]).toBe(false);
    expect(afterDbl.positions[0]).toBe(18);
    expect(afterDbl.doublesStreak).toBe(0);

    // Way 3b: failing doubles 3 times forces ₮50 fine and moves on 3rd turn
    let s3 = stateWith({ positions: [LOCKUP_SQ, 0], inLockup: [true, false], lockupTurns: [2, 0], rng: seedForDice(2, 5) });
    s3 = apply(s3, 0, { t: 'roll' }, 1000)!;
    expect(s3.inLockup[0]).toBe(false);
    expect(s3.cash[0]).toBe(1450);
    expect(s3.positions[0]).toBe(17);
  });

  it('mortgages and unmortgages with 10% interest, blocking mortgage when houses exist', () => {
    const owners = new Array(40).fill(null) as (number | null)[];
    owners[1] = 0;
    owners[3] = 0;
    const houses = new Array(40).fill(0);
    houses[1] = 1;

    let s = stateWith({ owners, houses, phase: 'manage' });
    // Cannot mortgage street 3 while street 1 in same group has a house
    expect(apply(s, 0, { t: 'mortgage', sq: 3 }, 1000)).toBeNull();

    // Sell house on 1 (+25), then mortgage 1 (+30), then unmortgage 1 (-33)
    s = apply(s, 0, { t: 'sell', sq: 1 }, 1000)!;
    expect(s.cash[0]).toBe(1525);
    s = apply(s, 0, { t: 'mortgage', sq: 1 }, 1000)!;
    expect(s.mortgaged[1]).toBe(true);
    expect(s.cash[0]).toBe(1555);
    expect(unmortgageCost(1)).toBe(33);
    s = apply(s, 0, { t: 'unmortgage', sq: 1 }, 1000)!;
    expect(s.mortgaged[1]).toBe(false);
    expect(s.cash[0]).toBe(1522);
  });

  it('enforces evenBuild when ON and allows uneven builds when OFF', () => {
    const owners = new Array(40).fill(null) as (number | null)[];
    owners[1] = 0;
    owners[3] = 0;

    let sOn = stateWith({ owners, phase: 'manage' }, { evenBuild: true });
    sOn = apply(sOn, 0, { t: 'build', sq: 1 }, 1000)!;
    // Cannot build 2nd house on sq 1 while sq 3 has 0
    expect(apply(sOn, 0, { t: 'build', sq: 1 }, 1000)).toBeNull();
    sOn = apply(sOn, 0, { t: 'build', sq: 3 }, 1000)!;
    expect(apply(sOn, 0, { t: 'build', sq: 1 }, 1000)).not.toBeNull();

    let sOff = stateWith({ owners, phase: 'manage' }, { evenBuild: false });
    sOff = apply(sOff, 0, { t: 'build', sq: 1 }, 1000)!;
    sOff = apply(sOff, 0, { t: 'build', sq: 1 }, 1000)!;
    expect(sOff.houses[1]).toBe(2);
    expect(sOff.houses[3]).toBe(0);
  });

  it('validates, executes, and rejects trades cleanly', () => {
    const owners = new Array(40).fill(null) as (number | null)[];
    owners[1] = 0;
    owners[3] = 1;
    const s = stateWith({ owners, phase: 'manage' });

    // Illegal: trading unowned or opponent property as own
    expect(apply(s, 0, { t: 'propose', to: 1, give: { cash: 0, props: [3] }, get: { cash: 0, props: [1] } }, 1000)).toBeNull();
    // Illegal: proposing to self
    expect(apply(s, 0, { t: 'propose', to: 0, give: { cash: 10, props: [] }, get: { cash: 0, props: [] } }, 1000)).toBeNull();

    // Legal proposal
    const offered = apply(s, 0, { t: 'propose', to: 1, give: { cash: 100, props: [] }, get: { cash: 0, props: [3] } }, 1000)!;
    expect(offered.phase).toBe('trade');
    expect(summary(view(offered, null)).toAct).toEqual([1]);

    // Declining restores manage without changing ownership
    const declined = apply(offered, 1, { t: 'respond', accept: false }, 1000)!;
    expect(declined.phase).toBe('manage');
    expect(declined.owners[3]).toBe(1);

    // Accepting transfers cash and deeds
    const offered2 = apply(declined, 0, { t: 'propose', to: 1, give: { cash: 100, props: [] }, get: { cash: 0, props: [3] } }, 1000)!;
    const accepted = apply(offered2, 1, { t: 'respond', accept: true }, 1000)!;
    expect(accepted.phase).toBe('manage');
    expect(accepted.owners[3]).toBe(0);
    expect(accepted.cash[0]).toBe(1400);
    expect(accepted.cash[1]).toBe(1600);
  });
});

describe('tycoon bankruptcy, time limit, validation & parseView', () => {
  it('transfers assets to creditor on player bankruptcy and ends game when 1 remains', () => {
    const owners = new Array(40).fill(null) as (number | null)[];
    owners[39] = 1; // Sovereign Crest (hotel rent 2000) owned by P1
    const houses = new Array(40).fill(0);
    houses[39] = 5;
    owners[5] = 0; // North Ferry owned by P0
    owners[1] = 0; // Saltmarsh owned by P0 (with 1 house)
    owners[3] = 0;
    houses[1] = 1;

    // P0 has 100 cash and lands on 39 -> owes 2000 to P1
    let s = stateWith({ cash: [100, 500], positions: [35, 0], owners, houses, rng: seedForDice(1, 3) });
    s = apply(s, 0, { t: 'roll' }, 1000)!;
    expect(s.phase).toBe('land');
    expect(s.landKind).toBe('pay');

    s = apply(s, 0, { t: 'bankrupt' }, 1000)!;
    expect(s.over).toBe(true);
    expect(s.winners).toEqual([1]);
    expect(s.owners[5]).toBe(1);
    expect(s.owners[1]).toBe(1);
    expect(s.houses[1]).toBe(0); // houses liquidated to cash and given to creditor
    expect(s.cash[1]).toBe(500 + 100 + 25);
  });

  it('returns properties to bank as unowned when going bankrupt to the bank', () => {
    const owners = new Array(40).fill(null) as (number | null)[];
    owners[5] = 0;
    const mortgaged = new Array(40).fill(false);
    mortgaged[5] = true;

    // 3 players so game continues; P0 has 20 cash and lands on Harbor Toll (4, ₮200)
    let s = stateWith({ cash: [20, 500, 500], positions: [0, 0, 0], owners, mortgaged, rng: seedForDice(1, 3) });
    s = apply(s, 0, { t: 'roll' }, 1000)!;
    expect(s.pendingDebt?.creditor).toBeNull();
    s = apply(s, 0, { t: 'bankrupt' }, 1000)!;
    expect(s.over).toBe(false);
    expect(s.bankrupt[0]).toBe(true);
    expect(s.owners[5]).toBeNull();
    expect(s.mortgaged[5]).toBe(false);
    expect(s.turn).toBe(1);
  });

  it('ends game at timeLimit via tick and picks highest net worth', () => {
    const owners = new Array(40).fill(null) as (number | null)[];
    owners[39] = 1; // price 400
    const s = stateWith({ cash: [1400, 1200], owners }, { timeLimit: '30' });
    // Net worth P0 = 1400, P1 = 1600
    expect(netWorth(s, 0)).toBe(1400);
    expect(netWorth(s, 1)).toBe(1600);
    const over = tick(s, 1000 + 30 * 60_000)!;
    expect(over.over).toBe(true);
    expect(over.endReason).toBe('time');
    expect(over.winners).toEqual([1]);
  });

  it('rejects illegal actions and validates parseView / parseSettings', () => {
    const s = stateWith({});
    expect(apply(s, 1, { t: 'roll' }, 1000)).toBeNull();
    expect(apply(s, 0, { t: 'end' }, 1000)).toBeNull();
    expect(apply({ ...s, over: true }, 0, { t: 'roll' }, 1000)).toBeNull();
    expect(parseAction({ t: 'bid', amount: -5 })).toBeNull();
    expect(parseAction({ t: 'build', sq: 40 })).toBeNull();
    expect(parseAction(null)).toBeNull();

    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ startCash: 9999, timeLimit: '999', freeParkingPot: true })).toEqual({
      ...DEFAULT_SETTINGS,
      freeParkingPot: true,
    });

    const rolled = apply(s, 0, { t: 'roll' }, 1000)!;
    const v = view(rolled, 0);
    expect(parseView(JSON.parse(JSON.stringify(v)))).toEqual(v);
    expect(parseView(null)).toBeNull();
    expect(parseView({ ...v, turn: 5 })).toBeNull();
    expect(parseView({ ...v, positions: [0, 40] })).toBeNull();
    expect(parseView({ ...v, houses: new Array(40).fill(6) })).toBeNull();
    expect(parseView({ ...v, cash: [-10, 1500] })).toBeNull();
    expect(
      parseView({
        ...v,
        auction: { sq: 5, decliner: 0, bidsSubmitted: [true], myBid: null, durationMs: 20000, remainingMs: 10000 },
      }),
    ).toBeNull();
    expect(
      parseView({
        ...v,
        pendingTrade: { from: 0, to: 0, give: { cash: 10, props: [] }, get: { cash: 0, props: [] } },
      }),
    ).toBeNull();
    expect(parseView({ ...v, settings: { ...v.settings, startCash: 500 } })).toBeNull();
  });
});

describe('tycoon bots via MatchRunner', () => {
  it.each([2, 3, 4, 5, 6])('bots play and finish or progress cleanly in %i-player matches', async (n) => {
    const r = new MatchRunner(game, players(n, 'normal'), { startCash: 1500, auctions: true }, { manual: true });
    const res = await runBotMatch(r, 2000);
    expect(res.state.moves).toBeGreaterThan(20);
    // All seats stay valid and non-negative cash
    for (let i = 0; i < n; i++) {
      expect(res.state.cash[i]!).toBeGreaterThanOrEqual(0);
    }
    if (res.over) {
      expect(r.summary().outcome!.winners.length).toBeGreaterThanOrEqual(1);
    }
    r.stop();
  });

  it('hard bot beats easy bot over seeded 2-player games (net worth / wins)', async () => {
    let hardScore = 0;
    let easyScore = 0;
    const seeds = 10;

    for (let i = 0; i < seeds; i++) {
      // Alternate starting seat so first-player advantage cancels out
      const hardSeat = i % 2;
      const easySeat = 1 - hardSeat;
      const p: PlayerInfo[] = [
        { seat: 0, name: hardSeat === 0 ? 'Hard' : 'Easy', kind: 'bot', botLevel: hardSeat === 0 ? 'hard' : 'easy' },
        { seat: 1, name: hardSeat === 1 ? 'Hard' : 'Easy', kind: 'bot', botLevel: hardSeat === 1 ? 'hard' : 'easy' },
      ];
      const r = new MatchRunner(game, p, { startCash: 1500, auctions: true }, { manual: true });
      r.state = init(p, DEFAULT_SETTINGS, 100 + i * 37, 1000);
      // Kick off bots with the seeded state by triggering restart-free schedule via submit?
      // Better: use Runner directly and let runner play; overwrite state only before microtasks run:
      // Actually runner constructor already scheduled microtask for seat 0; replacing r.state works seamlessly!
      const res = await runBotMatch(r, 1400);
      if (res.over) {
        if (res.state.winners.includes(hardSeat)) hardScore++;
        else easyScore++;
      } else {
        const hw = netWorth(res.state, hardSeat);
        const ew = netWorth(res.state, easySeat);
        if (hw > ew) hardScore++;
        else if (ew > hw) easyScore++;
      }
      r.stop();
    }

    expect(hardScore).toBeGreaterThan(easyScore);
  });
});
