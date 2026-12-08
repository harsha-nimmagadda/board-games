/**
 * Standard playing cards as short strings: rank + suit, e.g. 'AS' (ace of spades), 'TD' (ten of diamonds), '7H'.
 * Ranks: A 2 3 4 5 6 7 8 9 T J Q K. Suits: S H D C. Jokers: 'X1' and 'X2' (printed jokers).
 * Strings keep views small and readable over the wire. With several decks the same code appears more than once:
 * identify a card in a hand by its code (remove the first match) or by its index, never by object identity.
 * Pure: no DOM, safe in engines and tests.
 */
import type { Rng } from '../games/types';
import { shuffle } from '../games/rng';

export type Card = string;
export type Suit = 'S' | 'H' | 'D' | 'C';

export const RANKS = 'A23456789TJQK';
export const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];
export const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const SUIT_NAME: Record<Suit, string> = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };
const RANK_NAME = ['', 'Ace', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Jack', 'Queen', 'King'];

const CARD_RE = /^([A2-9TJQK][SHDC]|X[12])$/;

export const isCard = (x: unknown): x is Card => typeof x === 'string' && CARD_RE.test(x);
export const isJoker = (c: Card): boolean => c[0] === 'X';
/** 1 (ace) .. 13 (king); 0 for a joker. */
export const rankOf = (c: Card): number => (isJoker(c) ? 0 : RANKS.indexOf(c[0]!) + 1);
/** Ace high: 2 .. 14 (ace); 0 for a joker. */
export const rankHigh = (c: Card): number => {
  const r = rankOf(c);
  return r === 1 ? 14 : r;
};
export const suitOf = (c: Card): Suit | null => (isJoker(c) ? null : (c[1] as Suit));
export const isRed = (c: Card): boolean => c[1] === 'H' || c[1] === 'D' || c === 'X2';
export const makeCard = (rank: number, suit: Suit): Card => RANKS[(rank === 14 ? 1 : rank) - 1]! + suit;

/** 'A♠', '10♦', 'Joker'. */
export function cardLabel(c: Card): string {
  if (isJoker(c)) return 'Joker';
  const r = c[0] === 'T' ? '10' : c[0]!;
  return r + SUIT_SYMBOL[c[1] as Suit];
}
/** 'Ace of Spades'. */
export function cardName(c: Card): string {
  if (isJoker(c)) return 'Joker';
  return `${RANK_NAME[rankOf(c)]} of ${SUIT_NAME[c[1] as Suit]}`;
}

/** 52 × decks cards, plus `jokers` printed jokers (alternating X1/X2), unshuffled. */
export function makeDeck(opts: { decks?: number; jokers?: number } = {}): Card[] {
  const out: Card[] = [];
  for (let d = 0; d < (opts.decks ?? 1); d++) for (const s of SUITS) for (const r of RANKS) out.push(r + s);
  for (let j = 0; j < (opts.jokers ?? 0); j++) out.push(j % 2 === 0 ? 'X1' : 'X2');
  return out;
}

export function shuffledDeck(rng: Rng, opts: { decks?: number; jokers?: number } = {}): Card[] {
  return shuffle(makeDeck(opts), rng);
}

/** Validate an untrusted card list (views/actions). */
export function parseCards(x: unknown, maxLen = 120): Card[] | null {
  return Array.isArray(x) && x.length <= maxLen && x.every(isCard) ? (x as Card[]) : null;
}

/** Remove `cards` (a multiset) from `hand`. Returns the new hand, or null if any card is missing. */
export function removeCards(hand: readonly Card[], cards: readonly Card[]): Card[] | null {
  const out = hand.slice();
  for (const c of cards) {
    const i = out.indexOf(c);
    if (i < 0) return null;
    out.splice(i, 1);
  }
  return out;
}

/** True if `cards` (multiset) are all in `hand`. */
export const hasCards = (hand: readonly Card[], cards: readonly Card[]): boolean => removeCards(hand, cards) !== null;

/** Sort for display: by suit (S H C D alternates colours) then rank; jokers last. */
export function sortHand(cards: readonly Card[], opts: { aceHigh?: boolean; bySuit?: boolean } = {}): Card[] {
  const aceHigh = opts.aceHigh ?? true;
  const bySuit = opts.bySuit ?? true;
  const suitIdx = (c: Card) => (isJoker(c) ? 9 : 'SHCD'.indexOf(c[1]!));
  const rk = (c: Card) => (isJoker(c) ? 99 : aceHigh ? rankHigh(c) : rankOf(c));
  return cards.slice().sort((a, b) => (bySuit ? suitIdx(a) - suitIdx(b) || rk(a) - rk(b) : rk(a) - rk(b) || suitIdx(a) - suitIdx(b)));
}

/** Draw `n` cards from the top (end) of a pile. Returns [drawn, rest]. Fewer if the pile runs out. */
export function draw(pile: readonly Card[], n: number): [Card[], Card[]] {
  const k = Math.max(0, Math.min(n, pile.length));
  return [pile.slice(pile.length - k).reverse(), pile.slice(0, pile.length - k)];
}
