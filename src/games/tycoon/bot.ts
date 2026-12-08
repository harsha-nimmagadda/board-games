/**
 * Tycoon AI bots: easy, normal, hard.
 * Hard uses precomputed Markov landing probabilities (LANDING_PROBS), dynamic opponent-threat reserves,
 * marginal building ROI, and monopoly-completing trades.
 */
import type { BotLevel, Rng, Seat } from '../types';
import {
  BOARD,
  GROUPS,
  LANDING_PROBS,
  LOCKUP_FINE,
  OWNABLE_SQUARES,
  STATIONS,
  UTILITIES,
} from './board';
import {
  calcRent,
  canBuild,
  canMortgage,
  canSellHouse,
  canTradeProp,
  canUnmortgage,
  getOutCardCount,
  maxLiquidatable,
  ownsGroup,
  unmortgageCost,
  type TradeBundle,
  type TycoonAction,
  type TycoonState,
} from './engine';

function countUnowned(s: TycoonState): number {
  let c = 0;
  for (const sq of OWNABLE_SQUARES) if (s.owners[sq] === null) c++;
  return c;
}

function ownedInGroup(s: TycoonState, seat: Seat, group: number): number {
  let c = 0;
  for (const sq of GROUPS[group]!.squares) if (s.owners[sq] === seat) c++;
  return c;
}

function opponentAlmostMonopoly(s: TycoonState, seat: Seat, group: number): boolean {
  const squares = GROUPS[group]!.squares;
  for (let o = 0; o < s.names.length; o++) {
    if (o === seat || s.bankrupt[o]) continue;
    let cnt = 0;
    for (const sq of squares) if (s.owners[sq] === o) cnt++;
    if (cnt === squares.length - 1) return true;
  }
  return false;
}

function completesMonopoly(s: TycoonState, seat: Seat, sq: number): boolean {
  const def = BOARD[sq];
  if (!def || def.kind !== 'street' || def.group === undefined) return false;
  const squares = GROUPS[def.group]!.squares;
  return squares.every((id) => id === sq || s.owners[id] === seat);
}

function opponentThreat(s: TycoonState, seat: Seat): number {
  let expectedHit = 0;
  let maxRent = 0;
  for (const sq of OWNABLE_SQUARES) {
    const owner = s.owners[sq];
    if (owner === null || owner === seat || s.bankrupt[owner] || s.mortgaged[sq]) continue;
    const rent = calcRent(s, sq);
    expectedHit += LANDING_PROBS[sq]! * rent;
    if (rent > maxRent) maxRent = rent;
  }
  return Math.round(expectedHit * 2.2 + maxRent * 0.35);
}

function evalPropertyValue(s: TycoonState, seat: Seat, sq: number): number {
  const def = BOARD[sq];
  if (!def || def.price === undefined) return 0;
  const price = def.price;
  const probFactor = 0.8 + LANDING_PROBS[sq]! * 15;

  if (def.kind === 'station') {
    let owned = 0;
    for (const st of STATIONS) if (s.owners[st] === seat) owned++;
    return Math.round([180, 260, 340, 440][Math.min(3, owned)]! * (0.85 + LANDING_PROBS[sq]! * 8));
  }

  if (def.kind === 'utility') {
    let owned = 0;
    for (const u of UTILITIES) if (s.owners[u] === seat) owned++;
    return owned >= 1 ? 210 : 105;
  }

  // Street
  const group = def.group!;
  const groupLen = GROUPS[group]!.squares.length;
  const owned = ownedInGroup(s, seat, group);
  let val = price * probFactor;

  if (owned === groupLen - 1) {
    val += price * 1.45 + 200;
  } else if (owned >= 1 && groupLen === 3) {
    val += price * 0.45;
  }
  if (opponentAlmostMonopoly(s, seat, group)) {
    val += price * 0.9 + 90;
  }
  return Math.round(val);
}

function portfolioScore(s: TycoonState, seat: Seat): number {
  let score = s.cash[seat] ?? 0;
  for (const sq of OWNABLE_SQUARES) {
    if (s.owners[sq] !== seat) continue;
    const def = BOARD[sq]!;
    const p = def.price ?? 0;
    let v = s.mortgaged[sq] ? p * 0.45 : p * (0.95 + LANDING_PROBS[sq]! * 8);
    if (def.kind === 'street' && def.group !== undefined) {
      if (ownsGroup(s.owners, seat, def.group)) v *= 1.85;
      else if (ownedInGroup(s, seat, def.group) === GROUPS[def.group]!.squares.length - 1) v *= 1.2;
    } else if (def.kind === 'station') {
      let stCount = 0;
      for (const st of STATIONS) if (s.owners[st] === seat) stCount++;
      v += (stCount - 1) * 55;
    }
    score += v;
  }
  return score;
}

function pickLiquidationAction(s: TycoonState, seat: Seat, level: BotLevel, rng: Rng): TycoonAction {
  const debt = s.pendingDebt!.amount;
  if (s.cash[seat]! >= debt) return { t: 'pay' };
  if (maxLiquidatable(s, seat) < debt) return { t: 'bankrupt' };

  // Prefer mortgaging non-monopoly properties first (normal/hard), or selling houses if needed.
  const mortgageable = OWNABLE_SQUARES.filter((sq) => canMortgage(s, seat, sq));
  if (mortgageable.length > 0) {
    if (level === 'easy') {
      return { t: 'mortgage', sq: mortgageable[rng.int(mortgageable.length)]! };
    }
    mortgageable.sort((a, b) => {
      const aMono = BOARD[a]!.group !== undefined && ownsGroup(s.owners, seat, BOARD[a]!.group!) ? 1 : 0;
      const bMono = BOARD[b]!.group !== undefined && ownsGroup(s.owners, seat, BOARD[b]!.group!) ? 1 : 0;
      if (aMono !== bMono) return aMono - bMono;
      return LANDING_PROBS[a]! - LANDING_PROBS[b]!;
    });
    return { t: 'mortgage', sq: mortgageable[0]! };
  }

  const sellable = OWNABLE_SQUARES.filter((sq) => canSellHouse(s, seat, sq));
  if (sellable.length > 0) {
    sellable.sort((a, b) => LANDING_PROBS[a]! - LANDING_PROBS[b]!);
    return { t: 'sell', sq: sellable[0]! };
  }

  return { t: 'bankrupt' };
}

function pickBestBuild(s: TycoonState, seat: Seat, level: BotLevel, reserve: number): number | null {
  const candidates = OWNABLE_SQUARES.filter((sq) => canBuild(s, seat, sq));
  if (candidates.length === 0) return null;

  let bestSq: number | null = null;
  let bestScore = -1;
  for (const sq of candidates) {
    const def = BOARD[sq]!;
    const h = s.houses[sq] ?? 0;
    const cost = def.houseCost!;
    const minCashAfter = level === 'hard' && h < 3 ? Math.round(reserve * 0.55) : reserve;
    if (s.cash[seat]! - cost < minCashAfter) continue;

    if (level === 'normal') {
      // Build evenly up to 4 houses first, then hotel if flush.
      if (h >= 4 && s.cash[seat]! - cost < reserve + 250) continue;
      const score = (def.rents![h + 1]! - def.rents![h]!) / cost;
      if (score > bestScore) {
        bestScore = score;
        bestSq = sq;
      }
    } else {
      // Hard: marginal rent jump * landing probability / house cost, extra boost for 3-house sweet spot.
      const jump = def.rents![h + 1]! - def.rents![h]!;
      const sweetBoost = h === 2 ? 1.35 : h < 2 ? 1.15 : h === 3 ? 0.85 : 0.7;
      const roi = (jump * LANDING_PROBS[sq]! * sweetBoost) / cost;
      if (roi > bestScore) {
        bestScore = roi;
        bestSq = sq;
      }
    }
  }
  return bestSq;
}

function findHardTradeProposal(s: TycoonState, seat: Seat): TycoonAction | null {
  if (s.tradesThisTurn >= 2) return null;
  const myCash = s.cash[seat]!;
  if (myCash < 120) return null;

  // Look for street groups where we own all but 1 square.
  const targets: { group: number; sq: number; owner: Seat; priority: number }[] = [];
  for (const g of GROUPS) {
    if (ownsGroup(s.owners, seat, g.id)) continue;
    const missing = g.squares.filter((sq) => s.owners[sq] !== seat);
    if (missing.length !== 1) continue;
    const targetSq = missing[0]!;
    const owner = s.owners[targetSq];
    if (owner === null || owner === undefined || owner === seat || s.bankrupt[owner]) continue;
    if (!canTradeProp(s, owner, targetSq)) continue;
    const houseCost = BOARD[targetSq]!.houseCost ?? 100;
    const priority = LANDING_PROBS[targetSq]! * (BOARD[targetSq]!.rents![3]! / houseCost);
    targets.push({ group: g.id, sq: targetSq, owner, priority });
  }
  if (targets.length === 0) return null;
  targets.sort((a, b) => b.priority - a.priority);

  const pickIdx = s.tradesThisTurn % targets.length;
  const tgt = targets[pickIdx]!;
  const targetPrice = BOARD[tgt.sq]!.price ?? 100;
  const myGiveCandidates = OWNABLE_SQUARES.filter(
    (sq) => canTradeProp(s, seat, sq) && BOARD[sq]!.group !== tgt.group && !ownsGroup(s.owners, seat, BOARD[sq]!.group ?? -1),
  );

  // Case 1: Mutual monopoly swap or spare property + fair cash
  for (const giveSq of myGiveCandidates) {
    const giveCompletesThem = completesMonopoly(s, tgt.owner, giveSq);
    const givePrice = BOARD[giveSq]!.price ?? 100;
    if (giveCompletesThem && (BOARD[giveSq]!.group ?? 0) <= tgt.group) {
      const cashDiff = Math.max(0, targetPrice - givePrice);
      if (myCash - cashDiff >= 150) {
        const give: TradeBundle = { cash: cashDiff, props: [giveSq] };
        const get: TradeBundle = { cash: 0, props: [tgt.sq] };
        return { t: 'propose', to: tgt.owner, give, get };
      }
    }
  }

  // Case 2: Offer cash + optional spare single property worth ~1.3x targetPrice, keeping build cash
  const houseCost = BOARD[tgt.sq]!.houseCost ?? 100;
  const reserveAfter = houseCost * 2 + 80;
  const spare = myGiveCandidates.find((sq) => (BOARD[sq]!.price ?? 0) <= targetPrice * 1.2);
  if (spare !== undefined) {
    const sparePrice = BOARD[spare]!.price ?? 0;
    const cashSweetener = Math.max(20, Math.round(targetPrice * 1.3 - sparePrice));
    if (myCash - cashSweetener >= reserveAfter) {
      return {
        t: 'propose',
        to: tgt.owner,
        give: { cash: cashSweetener, props: [spare] },
        get: { cash: 0, props: [tgt.sq] },
      };
    }
  }

  const pureCashOffer = Math.round(targetPrice * 1.45);
  if (myCash - pureCashOffer >= reserveAfter) {
    return {
      t: 'propose',
      to: tgt.owner,
      give: { cash: pureCashOffer, props: [] },
      get: { cash: 0, props: [tgt.sq] },
    };
  }

  return null;
}

function evaluateTradeResponse(s: TycoonState, seat: Seat, level: BotLevel, rng: Rng): boolean {
  const tr = s.pendingTrade!;
  if (level === 'easy') {
    // Easy accepts weak/random trades ~45% of the time if not giving away huge cash.
    return tr.give.cash > 0 || rng.next() < 0.45;
  }

  // Simulate post-trade state for portfolio scoring.
  const cashAfter = s.cash.slice();
  const ownersAfter = s.owners.slice();
  cashAfter[tr.from] = cashAfter[tr.from]! - tr.give.cash + tr.get.cash;
  cashAfter[tr.to] = cashAfter[tr.to]! - tr.get.cash + tr.give.cash;
  for (const sq of tr.give.props) ownersAfter[sq] = tr.to;
  for (const sq of tr.get.props) ownersAfter[sq] = tr.from;

  const afterState: TycoonState = { ...s, cash: cashAfter, owners: ownersAfter };
  const myBefore = portfolioScore(s, seat);
  const myAfter = portfolioScore(afterState, seat);
  const myDelta = myAfter - myBefore;

  const fromBefore = portfolioScore(s, tr.from);
  const fromAfter = portfolioScore(afterState, tr.from);
  const fromDelta = fromAfter - fromBefore;

  if (level === 'normal') {
    return myDelta >= 15;
  }

  // Hard: reject trades that give the proposer a big monopoly gain unless we also gain strongly.
  const givesProposerMonopoly = tr.get.props.some(
    (sq) => BOARD[sq]!.group !== undefined && ownsGroup(ownersAfter, tr.from, BOARD[sq]!.group!),
  );
  const weGainMonopoly = tr.give.props.some(
    (sq) => BOARD[sq]!.group !== undefined && ownsGroup(ownersAfter, seat, BOARD[sq]!.group!),
  );

  if (givesProposerMonopoly && !weGainMonopoly) {
    return myDelta >= Math.max(140, fromDelta * 0.75);
  }
  return myDelta > 10 && myDelta >= fromDelta * 0.45;
}

export function botMove(s: TycoonState, seat: Seat, level: BotLevel, rng: Rng): TycoonAction | null {
  if (s.over || s.bankrupt[seat]) return null;

  // 1. Auction
  if (s.phase === 'auction' && s.auction) {
    if (s.auction.bids[seat] !== null) return null;
    const cash = s.cash[seat]!;
    const price = BOARD[s.auction.sq]!.price ?? 100;

    if (level === 'easy') {
      if (cash < 10 || rng.next() < 0.55) return { t: 'bid', amount: 0 };
      const maxBid = Math.max(1, Math.min(cash, Math.floor(price * 0.7)));
      return { t: 'bid', amount: 1 + rng.int(maxBid) };
    }

    if (level === 'normal') {
      const cap = Math.max(0, cash - (completesMonopoly(s, seat, s.auction.sq) ? 20 : 120));
      const val = Math.round(price * (completesMonopoly(s, seat, s.auction.sq) ? 1.3 : 0.85));
      return { t: 'bid', amount: Math.min(cap, val) };
    }

    // Hard: bid up to strategic value minus threat reserve
    const val = evalPropertyValue(s, seat, s.auction.sq);
    const reserve = completesMonopoly(s, seat, s.auction.sq) ? 40 : Math.round(opponentThreat(s, seat) * 0.5);
    const cap = Math.max(0, cash - reserve);
    return { t: 'bid', amount: Math.min(cap, val) };
  }

  // 2. Pending Trade response
  if (s.phase === 'trade' && s.pendingTrade) {
    if (s.pendingTrade.to !== seat) return null;
    return { t: 'respond', accept: evaluateTradeResponse(s, seat, level, rng) };
  }

  if (s.turn !== seat) return null;

  // 3. Roll phase (including Lock-up decisions)
  if (s.phase === 'roll') {
    if (s.inLockup[seat]) {
      const unowned = countUnowned(s);
      const threat = opponentThreat(s, seat);
      if (level === 'easy') {
        return { t: 'roll' };
      }
      if (level === 'normal') {
        if (unowned > 5) {
          if (getOutCardCount(s, seat) > 0) return { t: 'useCard' };
          if (s.cash[seat]! >= LOCKUP_FINE + 180) return { t: 'payFine' };
        }
        return { t: 'roll' };
      }
      // Hard: leave Lock-up quickly early game to buy properties; stay inside late game if threat is high!
      const shouldLeave = unowned >= 4 && threat < 160;
      if (shouldLeave) {
        if (getOutCardCount(s, seat) > 0) return { t: 'useCard' };
        if (s.cash[seat]! >= LOCKUP_FINE + 120) return { t: 'payFine' };
      }
      return { t: 'roll' };
    }
    return { t: 'roll' };
  }

  // 4. Land phase
  if (s.phase === 'land') {
    if (s.landKind === 'card') return { t: 'card' };
    if (s.landKind === 'pay' && s.pendingDebt) {
      return pickLiquidationAction(s, seat, level, rng);
    }
    if (s.landKind === 'buy') {
      const sq = s.positions[seat]!;
      const price = BOARD[sq]!.price ?? 0;
      const cash = s.cash[seat]!;
      if (cash < price) return { t: 'decline' };

      if (level === 'easy') {
        return rng.next() < 0.55 ? { t: 'buy' } : { t: 'decline' };
      }

      if (level === 'normal') {
        const mono = completesMonopoly(s, seat, sq);
        if (mono || cash - price >= 160) return { t: 'buy' };
        return { t: 'decline' };
      }

      // Hard
      const mono = completesMonopoly(s, seat, sq);
      const block = BOARD[sq]!.group !== undefined && opponentAlmostMonopoly(s, seat, BOARD[sq]!.group!);
      if (mono || block) return { t: 'buy' };

      const threat = opponentThreat(s, seat);
      const reserve = Math.min(420, Math.max(80, Math.round(threat * 0.75)));
      if (s.settings.auctions) {
        let maxOppCash = 0;
        for (let i = 0; i < s.names.length; i++) {
          if (i !== seat && !s.bankrupt[i] && s.cash[i]! > maxOppCash) maxOppCash = s.cash[i]!;
        }
        if (maxOppCash < price * 0.6) return { t: 'decline' };
      }
      return cash - price >= Math.round(reserve * 0.65) ? { t: 'buy' } : { t: 'decline' };
    }
  }

  // 5. Manage phase (unmortgage, build, trade, end)
  if (s.phase === 'manage') {
    if (level === 'easy') {
      // Easy rarely builds and never smartly
      if (s.cash[seat]! > 900 && rng.next() < 0.15) {
        const b = pickBestBuild(s, seat, 'easy', 600);
        if (b !== null && (s.houses[b] ?? 0) < 2) return { t: 'build', sq: b };
      }
      return { t: 'end' };
    }

    const reserve =
      level === 'normal'
        ? 200
        : Math.min(480, Math.max(90, opponentThreat(s, seat)));

    // Unmortgage monopolies or high-value properties first
    const mortgagedOwned = OWNABLE_SQUARES.filter((sq) => canUnmortgage(s, seat, sq));
    if (mortgagedOwned.length > 0) {
      mortgagedOwned.sort((a, b) => evalPropertyValue(s, seat, b) - evalPropertyValue(s, seat, a));
      const bestUnm = mortgagedOwned[0]!;
      if (s.cash[seat]! - unmortgageCost(bestUnm) >= reserve) {
        return { t: 'unmortgage', sq: bestUnm };
      }
    }

    // Build houses/hotels
    const buildSq = pickBestBuild(s, seat, level, reserve);
    if (buildSq !== null) {
      return { t: 'build', sq: buildSq };
    }

    // Hard: attempt monopoly-completing trade
    if (level === 'hard') {
      const prop = findHardTradeProposal(s, seat);
      if (prop) return prop;
    }

    return { t: 'end' };
  }

  return null;
}
