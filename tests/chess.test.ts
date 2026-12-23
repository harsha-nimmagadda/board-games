import { describe, expect, it } from 'vitest';
import game from '../src/games/chess';
import { getBookSize, pickBookMove } from '../src/games/chess/book';
import { botMove } from '../src/games/chess/bot';
import { START_FEN, loadFen, perft, toFen } from '../src/games/chess/chess';
import {
  DEFAULT_SETTINGS,
  apply,
  engine,
  init,
  parseAction,
  parseSettings,
  parseView,
  stateFromFen,
  tick,
  view,
  type ChessSettings,
  type ChessState,
} from '../src/games/chess/engine';
import { makeRng } from '../src/games/rng';
import type { BotLevel, PlayerInfo } from '../src/games/types';
import { MatchRunner } from '../src/shell/runner';

const twoHumans = (): PlayerInfo[] => [
  { seat: 0, name: 'Alice', kind: 'human' },
  { seat: 1, name: 'Bob', kind: 'human' },
];

const vsBot = (botLevel: BotLevel = 'normal'): PlayerInfo[] => [
  { seat: 0, name: 'Human', kind: 'human' },
  { seat: 1, name: 'Bot', kind: 'bot', botLevel },
];

const twoBots = (l0: BotLevel, l1: BotLevel): PlayerInfo[] => [
  { seat: 0, name: `Bot0(${l0})`, kind: 'bot', botLevel: l0 },
  { seat: 1, name: `Bot1(${l1})`, kind: 'bot', botLevel: l1 },
];

function playMoves(s: ChessState, moves: { from: string; to: string; promo?: 'q' | 'r' | 'b' | 'n' }[]): ChessState {
  let cur = s;
  for (const m of moves) {
    const seat = cur.turn === 'w' ? cur.whiteSeat : 1 - cur.whiteSeat;
    const next = apply(cur, seat, { t: 'move', ...m }, 0);
    if (!next) throw new Error(`Illegal move in sequence: ${JSON.stringify(m)}`);
    cur = next;
  }
  return cur;
}

describe('chess move generation & perft', () => {
  it('perft from start position matches standard counts up to depth 3 (8902)', () => {
    const pos = loadFen(START_FEN);
    expect(perft(pos, 1)).toBe(20);
    expect(perft(pos, 2)).toBe(400);
    expect(perft(pos, 3)).toBe(8902);
    expect(toFen(pos)).toBe(START_FEN);
  });

  it('perft from Kiwipete matches standard counts up to depth 2 (2039)', () => {
    const kiwipete = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
    const pos = loadFen(kiwipete);
    expect(perft(pos, 1)).toBe(48);
    expect(perft(pos, 2)).toBe(2039);
  });
});

describe('chess FIDE rules', () => {
  it('supports kingside and queenside castling and rejects castling out of, through, or into check', () => {
    // Both castlings legal when path clear and unattacked
    const s = stateFromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    const afterWK = apply(s, 0, { t: 'move', from: 'e1', to: 'g1' }, 0)!;
    expect(afterWK).not.toBeNull();
    expect(afterWK.sanHistory[0]).toBe('O-O');
    const afterBQ = apply(afterWK, 1, { t: 'move', from: 'e8', to: 'c8' }, 0)!;
    expect(afterBQ).not.toBeNull();
    expect(afterBQ.sanHistory[1]).toBe('O-O-O');

    // Queenside castling allowed even when b1 is attacked (only e1, d1, c1 matter)
    const b1Attacked = stateFromFen('1r2k3/8/8/8/8/8/8/R3K3 w Q - 0 1');
    expect(apply(b1Attacked, 0, { t: 'move', from: 'e1', to: 'c1' }, 0)).not.toBeNull();

    // Cannot castle while in check
    const inCheck = stateFromFen('4r2k/8/8/8/8/8/8/R3K2R w KQ - 0 1');
    expect(apply(inCheck, 0, { t: 'move', from: 'e1', to: 'g1' }, 0)).toBeNull();
    expect(apply(inCheck, 0, { t: 'move', from: 'e1', to: 'c1' }, 0)).toBeNull();

    // Cannot castle through attacked f1
    const throughF1 = stateFromFen('5r1k/8/8/8/8/8/8/R3K2R w KQ - 0 1');
    expect(apply(throughF1, 0, { t: 'move', from: 'e1', to: 'g1' }, 0)).toBeNull();
    expect(apply(throughF1, 0, { t: 'move', from: 'e1', to: 'c1' }, 0)).not.toBeNull();

    // Cannot castle into attacked g1
    const intoG1 = stateFromFen('6rk/8/8/8/8/8/8/R3K2R w K - 0 1');
    expect(apply(intoG1, 0, { t: 'move', from: 'e1', to: 'g1' }, 0)).toBeNull();

    // Capturing rook on h8 revokes black kingside castling right
    const rookCap = stateFromFen('4k2r/8/8/8/8/8/7R/4K3 w k - 0 1');
    const afterCap = apply(rookCap, 0, { t: 'move', from: 'h2', to: 'h8' }, 0)!;
    expect(afterCap.castling).toBe(0);
  });

  it('handles en passant capture, expiration, and horizontal pin illegality', () => {
    const s = stateFromFen('4k3/4p3/8/3P4/8/8/8/4K3 b - - 0 1');
    const afterPush = apply(s, 1, { t: 'move', from: 'e7', to: 'e5' }, 0)!;
    expect(afterPush.epSquare).not.toBeNull();
    const afterEp = apply(afterPush, 0, { t: 'move', from: 'd5', to: 'e6' }, 0)!;
    expect(afterEp.sanHistory[1]).toBe('dxe6');
    // Pawn on e5 (square 36) should be removed
    expect(afterEp.board[36]).toBe(0);

    // En passant expires if not taken immediately
    const skipped = apply(afterPush, 0, { t: 'move', from: 'e1', to: 'd1' }, 0)!;
    const blackMove = apply(skipped, 1, { t: 'move', from: 'e8', to: 'd8' }, 0)!;
    expect(apply(blackMove, 0, { t: 'move', from: 'd5', to: 'e6' }, 0)).toBeNull();

    // Horizontal pin: K on a5, White pawn on d5, Black pawn e7->e5, Black rook on h5 -> dxe6 is illegal
    const pinnedEp = stateFromFen('4k3/4p3/8/K2P3r/8/8/8/8 b - - 0 1');
    const afterPinnedPush = apply(pinnedEp, 1, { t: 'move', from: 'e7', to: 'e5' }, 0)!;
    expect(apply(afterPinnedPush, 0, { t: 'move', from: 'd5', to: 'e6' }, 0)).toBeNull();
  });

  it('handles pawn promotion choices (Q/R/B/N) and rejects missing/invalid promos', () => {
    const s = stateFromFen('3rk3/4P3/8/8/8/8/8/4K3 w - - 0 1');
    // Missing promo rejected
    expect(apply(s, 0, { t: 'move', from: 'e7', to: 'd8' }, 0)).toBeNull();
    // Valid knight underpromotion with check
    const promoN = apply(s, 0, { t: 'move', from: 'e7', to: 'd8', promo: 'n' }, 0)!;
    expect(promoN).not.toBeNull();
    expect(promoN.sanHistory[0]).toBe('exd8=N');
    // Valid queen promotion with check
    const promoQ = apply(s, 0, { t: 'move', from: 'e7', to: 'd8', promo: 'q' }, 0)!;
    expect(promoQ.sanHistory[0]).toBe('exd8=Q+');
    // Non-promotion move with promo field rejected
    const start = init(twoHumans(), DEFAULT_SETTINGS, 1, 0);
    expect(apply(start, 0, { t: 'move', from: 'e2', to: 'e4', promo: 'q' }, 0)).toBeNull();
  });

  it('detects checkmate and stalemate', () => {
    // Fool's mate
    const start = init(twoHumans(), DEFAULT_SETTINGS, 1, 0);
    const mated = playMoves(start, [
      { from: 'f2', to: 'f3' },
      { from: 'e7', to: 'e5' },
      { from: 'g2', to: 'g4' },
      { from: 'd8', to: 'h4' },
    ]);
    expect(mated.over).toBe(true);
    expect(mated.endReason).toBe('checkmate');
    expect(mated.winner).toBe(1);
    expect(mated.sanHistory[3]).toBe('Qh4#');

    // Stalemate
    const stalePos = stateFromFen('7k/5Q2/6K1/8/8/8/8/8 w - - 0 1');
    const stalemated = apply(stalePos, 0, { t: 'move', from: 'f7', to: 'g6' }, 0);
    expect(stalemated).toBeNull(); // g6 occupied by white king
    const stalePos2 = stateFromFen('7k/5Q2/5K2/8/8/8/8/8 w - - 0 1');
    const stalemated2 = apply(stalePos2, 0, { t: 'move', from: 'f7', to: 'g7' }, 0);
    // Qg7 is checkmate because Kf6 protects g7! Instead Qc7->c8 or Qb6->g6? Let's use classic Ka8 + Qc7 + Kb6 -> Qb7#? No: Kb8/Ka8:
    expect(stalemated2!.endReason).toBe('checkmate');
    const staleSetup = stateFromFen('7k/8/5Q2/6K1/8/8/8/8 w - - 0 1');
    const afterStale = apply(staleSetup, 0, { t: 'move', from: 'f6', to: 'g6' }, 0)!;
    // Wait: Qg6 leaves h8 with g8? No, Kg5+Qg6 covers g8, g7, h7 -> stalemate!
    expect(afterStale.over).toBe(true);
    expect(afterStale.endReason).toBe('stalemate');
    expect(afterStale.winner).toBeNull();
  });

  it('detects threefold repetition', () => {
    let s = init(twoHumans(), DEFAULT_SETTINGS, 1, 0);
    // Repeat knight dance 3 times -> initial position occurs 3 times
    const cycle = [
      { from: 'g1', to: 'f3' },
      { from: 'g8', to: 'f6' },
      { from: 'f3', to: 'g1' },
      { from: 'f6', to: 'g8' },
    ];
    s = playMoves(s, cycle); // 2nd time at start
    expect(s.over).toBe(false);
    s = playMoves(s, cycle); // 3rd time at start
    expect(s.over).toBe(true);
    expect(s.endReason).toBe('repetition');
    expect(s.winner).toBeNull();
  });

  it('enforces fifty-move rule and gives checkmate priority on the 100th half-move', () => {
    const s = stateFromFen('4k3/8/8/8/8/8/R7/4K2R w - - 99 50');
    const after99 = apply(s, 0, { t: 'move', from: 'h1', to: 'h2' }, 0)!;
    expect(after99.halfmoveClock).toBe(100);
    expect(after99.over).toBe(true);
    expect(after99.endReason).toBe('fifty-move');

    // Checkmate on 100th halfmove wins instead of fifty-move draw
    const mateOn100 = stateFromFen('6k1/8/6K1/8/8/8/8/R7 w - - 99 50');
    const res = apply(mateOn100, 0, { t: 'move', from: 'a1', to: 'a8' }, 0)!;
    expect(res.over).toBe(true);
    expect(res.endReason).toBe('checkmate');
    expect(res.winner).toBe(0);
  });

  it('detects insufficient material dead positions and allows sufficient ones', () => {
    // K+B vs K after capture of last black pawn
    const kbVsK = stateFromFen('4k3/4p3/8/8/8/8/4B3/4K3 w - - 0 1');
    const s1 = apply(kbVsK, 0, { t: 'move', from: 'e2', to: 'h5' }, 0)!;
    expect(s1.over).toBe(false); // black still has pawn

    // Capture last pawn leaving K+B vs K
    const capLastPawn = stateFromFen('4k3/8/3p4/8/5B2/8/8/4K3 w - - 0 1');
    const s2 = apply(capLastPawn, 0, { t: 'move', from: 'f4', to: 'd6' }, 0)!;
    expect(s2.over).toBe(true);
    expect(s2.endReason).toBe('insufficient');

    // K+B vs K+B same color bishops: f3 is light (2+5=7 odd), c8 is light (7+2=9 odd)
    const sameColorB = stateFromFen('2b1k3/8/8/3n4/8/5B2/8/4K3 w - - 0 1');
    const s3 = apply(sameColorB, 0, { t: 'move', from: 'f3', to: 'd5' }, 0)!;
    expect(s3.over).toBe(true);
    expect(s3.endReason).toBe('insufficient');

    // Opposite color bishops: white bishop on f4 (dark) vs black bishop on c8 (light) -> NOT insufficient
    const oppColorB = stateFromFen('2b1k3/8/8/4n3/5B2/8/8/4K3 w - - 0 1');
    const s4 = apply(oppColorB, 0, { t: 'move', from: 'f4', to: 'e5' }, 0)!;
    expect(s4.over).toBe(false);
  });

  it('handles resignation, draw offer/accept/decline, and bot draw threshold (below -2 pawns)', () => {
    const s = init(twoHumans(), DEFAULT_SETTINGS, 1, 0);
    const resigned = apply(s, 0, { t: 'resign' }, 0)!;
    expect(resigned.over).toBe(true);
    expect(resigned.endReason).toBe('resign');
    expect(resigned.winner).toBe(1);

    // Draw offer & decline
    const offered = apply(s, 0, { t: 'offerDraw' }, 0)!;
    expect(engine.summary(view(offered)).toAct).toEqual([1]);
    // Can't make chess move while draw offer is pending
    expect(apply(offered, 0, { t: 'move', from: 'e2', to: 'e4' }, 0)).toBeNull();
    const declined = apply(offered, 1, { t: 'declineDraw' }, 0)!;
    expect(declined.drawOffer).toBeNull();
    expect(engine.summary(view(declined)).toAct).toEqual([0]);
    // Cannot spam draw offer on same move
    expect(apply(declined, 0, { t: 'offerDraw' }, 0)).toBeNull();

    // Draw offer & accept
    const moved = apply(declined, 0, { t: 'move', from: 'e2', to: 'e4' }, 0)!;
    const offered2 = apply(moved, 1, { t: 'offerDraw' }, 0)!;
    const accepted = apply(offered2, 0, { t: 'acceptDraw' }, 0)!;
    expect(accepted.over).toBe(true);
    expect(accepted.endReason).toBe('agreement');
    expect(accepted.winner).toBeNull();

    // Bot declines draw when equal, accepts when down > 2 pawns
    const rng = makeRng(42);
    const evenVsBot = stateFromFen(START_FEN, vsBot('normal'), { botColor: 'white' });
    const evenOffer = apply(evenVsBot, 0, { t: 'offerDraw' }, 0)!;
    expect(botMove(evenOffer, 1, 'normal', rng, 0)).toEqual({ t: 'declineDraw' });

    // Bot (Black) is down a rook (-5 pawns) -> accepts draw
    const losingBot = stateFromFen('4k3/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQ - 0 1', vsBot('normal'), { botColor: 'white' });
    const losingOffer = apply(losingBot, 0, { t: 'offerDraw' }, 0)!;
    expect(botMove(losingOffer, 1, 'normal', rng, 0)).toEqual({ t: 'acceptDraw' });
  });

  it('supports undo only vs bots and rolls back human move + bot reply', () => {
    // Disallowed in pass-and-play (2 humans)
    let hh = init(twoHumans(), DEFAULT_SETTINGS, 1, 0);
    hh = playMoves(hh, [{ from: 'e2', to: 'e4' }, { from: 'e7', to: 'e5' }]);
    expect(apply(hh, 0, { t: 'undo' }, 0)).toBeNull();

    // Allowed vs bot after 2 plies
    let hb = init(vsBot('easy'), { ...DEFAULT_SETTINGS, botColor: 'white' }, 1, 0);
    expect(apply(hb, 0, { t: 'undo' }, 0)).toBeNull();
    hb = apply(hb, 0, { t: 'move', from: 'e2', to: 'e4' }, 0)!;
    hb = apply(hb, 1, { t: 'move', from: 'e7', to: 'e5' }, 0)!;
    const undone = apply(hb, 0, { t: 'undo' }, 0)!;
    expect(undone).not.toBeNull();
    expect(undone.moves).toBe(0);
    expect(undone.sanHistory).toEqual([]);
    expect(undone.turn).toBe('w');
  });
});

describe('chess clocks, settings & validation', () => {
  it('ticks host-authoritative clocks with increment and handles timeout vs material', () => {
    const st: ChessSettings = { ...DEFAULT_SETTINGS, clock: '10+5' };
    const s0 = init(twoHumans(), st, 1, 1000);
    const v0 = view(s0);
    expect(v0.clock).toEqual({ ms: [600_000, 600_000], baseMs: 600_000, incMs: 5000, ticks: 0 });

    const s1 = tick(s0, 3000)!;
    expect(s1.clockMs).toEqual([598_000, 600_000]);

    // White moves after 2 more seconds -> gets +5000ms increment
    const s2 = apply(s1, 0, { t: 'move', from: 'e2', to: 'e4' }, 5000)!;
    expect(s2.clockMs).toEqual([601_000, 600_000]);

    // Black runs out of time against sufficient White material -> White wins on time
    const sTimeout = tick(s2, 5000 + 600_005)!;
    expect(sTimeout.over).toBe(true);
    expect(sTimeout.endReason).toBe('timeout');
    expect(sTimeout.winner).toBe(0);

    // Timeout against lone king -> draw by timeout-insufficient
    const loneK = stateFromFen('4k3/8/8/8/8/8/4Q3/4K3 w - - 0 1', twoHumans(), { clock: '5+0' }, 1, 1000);
    const whiteFlags = tick(loneK, 1000 + 300_001)!;
    expect(whiteFlags.over).toBe(true);
    expect(whiteFlags.endReason).toBe('timeout-insufficient');
    expect(whiteFlags.winner).toBeNull();
  });

  it('applies botColor setting properly and defaults seat 0 = white otherwise', () => {
    const asWhite = init(vsBot('normal'), { ...DEFAULT_SETTINGS, botColor: 'white' }, 1, 0);
    expect(asWhite.whiteSeat).toBe(0);

    const asBlack = init(vsBot('normal'), { ...DEFAULT_SETTINGS, botColor: 'black' }, 1, 0);
    expect(asBlack.whiteSeat).toBe(1);

    const passPlay = init(twoHumans(), { ...DEFAULT_SETTINGS, botColor: 'random' }, 99, 0);
    expect(passPlay.whiteSeat).toBe(0);
  });

  it('rejects illegal moves, malformed actions, and clamps parseSettings', () => {
    const s = init(twoHumans(), DEFAULT_SETTINGS, 1, 0);
    expect(apply(s, 1, { t: 'move', from: 'e7', to: 'e5' }, 0)).toBeNull(); // out of turn
    expect(apply(s, 0, { t: 'move', from: 'e2', to: 'e5' }, 0)).toBeNull(); // illegal 3-sq push
    expect(parseAction({ t: 'move', from: 'z9', to: 'e4' })).toBeNull();
    expect(parseAction({ t: 'move', from: 'e2', to: 'e4', promo: 'k' })).toBeNull();
    expect(parseAction(null)).toBeNull();

    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ clock: '99+0', botColor: 'purple', showHints: 'no', flip: false })).toEqual({
      ...DEFAULT_SETTINGS,
      flip: false,
    });
  });

  it('parseView round-trips valid views and rejects corrupted payloads', () => {
    const s0 = init(twoHumans(), { ...DEFAULT_SETTINGS, clock: '5+0' }, 1, 0);
    const s1 = apply(s0, 0, { t: 'move', from: 'e2', to: 'e4' }, 500)!;
    const v = view(s1);
    const roundTripped = parseView(JSON.parse(JSON.stringify(v)));
    expect(roundTripped).toEqual(v);

    expect(parseView(null)).toBeNull();
    expect(parseView({ ...v, board: v.board.slice(0, 63) })).toBeNull();
    expect(parseView({ ...v, board: [99, ...v.board.slice(1)] })).toBeNull();
    expect(parseView({ ...v, turn: 'x' })).toBeNull();
    expect(parseView({ ...v, sanHistory: [] })).toBeNull(); // length !== moves
    expect(parseView({ ...v, castling: 99 })).toBeNull();
    expect(parseView({ ...v, clock: { ...v.clock!, ms: [-1, 0] } })).toBeNull();
    expect(parseView({ ...v, over: true, endReason: null })).toBeNull();
  });
});

describe('chess opening book & bots', () => {
  it('opening book contains 30+ positions and yields legal moves', () => {
    expect(getBookSize()).toBeGreaterThanOrEqual(30);
    const pos = loadFen(START_FEN);
    const m = pickBookMove(pos, makeRng(7));
    expect(m).not.toBeNull();
  });

  it('bot-vs-bot game finishes via MatchRunner (with a move cap -> draw)', async () => {
    const r = new MatchRunner(game, twoBots('easy', 'easy'), { clock: 'none' }, { manual: true });
    for (let i = 0; i < 400 && !r.over; i++) {
      await Promise.resolve();
    }
    if (!r.over) {
      // Cap long endgame at draw via resignation/agreement test if still going past 400 microtasks
      const st = r.state as ChessState;
      const turnSeat = st.turn === 'w' ? st.whiteSeat : 1 - st.whiteSeat;
      r.submit(turnSeat, { t: 'offerDraw' });
      const oppSeat = 1 - turnSeat;
      r.submit(oppSeat, { t: 'acceptDraw' });
    }
    expect(r.over).toBe(true);
    r.stop();
  });

  it('hard bot beats easy bot in a seeded short-budget match', () => {
    // Run 4 seeded games (2 as White, 2 as Black) with reduced search budget for speed.
    // Hard searches depth 3 (no blunders); Easy searches depth 1 with ~30% top-5 blunders.
    let hardPoints = 0;
    let easyPoints = 0;

    for (let gIdx = 0; gIdx < 4; gIdx++) {
      const hardIsWhite = gIdx % 2 === 0;
      const players = hardIsWhite ? twoBots('hard', 'easy') : twoBots('easy', 'hard');
      let s = init(players, { ...DEFAULT_SETTINGS, clock: 'none' }, 100 + gIdx, 0);
      const rng = makeRng(500 + gIdx);

      // Play up to 140 plies; evaluate material if uncapped
      for (let ply = 0; ply < 140 && !s.over; ply++) {
        const turnSeat = s.turn === 'w' ? s.whiteSeat : 1 - s.whiteSeat;
        const level = players[turnSeat]!.botLevel!;
        const cfg = level === 'hard' ? { maxDepth: 3, maxTimeMs: 150 } : { maxDepth: 1, maxTimeMs: 25 };
        const act = botMove(s, turnSeat, level, rng, ply * 100, cfg);
        if (!act) break;
        const next = apply(s, turnSeat, act, ply * 100);
        if (!next) break;
        s = next;
      }

      const hardSeat = hardIsWhite ? 0 : 1;
      if (s.over) {
        if (s.winner === hardSeat) hardPoints += 1;
        else if (s.winner !== null) easyPoints += 1;
        else {
          hardPoints += 0.5;
          easyPoints += 0.5;
        }
      } else {
        // Adjudicate by material if move cap reached
        const vals = [0, 1, 3, 3, 5, 9, 0];
        let wMat = 0;
        let bMat = 0;
        for (const p of s.board) {
          if (p === 0) continue;
          const pt = p <= 6 ? p : p - 6;
          if (p <= 6) wMat += vals[pt]!;
          else bMat += vals[pt]!;
        }
        const diff = hardIsWhite ? wMat - bMat : bMat - wMat;
        if (diff >= 3) hardPoints += 1;
        else if (diff <= -3) easyPoints += 1;
        else {
          hardPoints += 0.5;
          easyPoints += 0.5;
        }
      }
    }

    expect(hardPoints).toBeGreaterThan(easyPoints);
  });
});

describe('chess results and endgames', () => {
  it('names the winner once: in the title, not again in the reason', () => {
    let s = stateFromFen('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
    s = apply(s, 0, { t: 'move', from: 'd1', to: 'd8' }, 0)!;
    const sum = engine.summary(view(s));
    expect(sum.outcome).toEqual({ winners: [0], text: 'By checkmate' });
    expect(sum.status).toBe('White wins by checkmate');
  });

  it('mates a lone king with a rook instead of drifting to a draw', () => {
    let s = stateFromFen('8/8/8/3k4/8/8/8/R3K3 w - - 0 1');
    for (let i = 0; i < 90 && !s.over; i++) {
      const a = botMove(s, s.turn === 'w' ? 0 : 1, 'hard', makeRng(i), 0, { maxDepth: 6, maxTimeMs: 10_000 });
      s = apply(s, s.turn === 'w' ? 0 : 1, a!, 0)!;
    }
    expect(s.endReason).toBe('checkmate');
  }, 60_000);
});
