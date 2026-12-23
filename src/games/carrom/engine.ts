/**
 * Carrom game engine: pure, deterministic state transitions, rules, scoring, and view validation.
 */
import type { GameEngine, PlayerInfo, Seat, ViewSummary } from '../types';
import { bool, isInt, isObj, pick } from '../util';
import { botMove } from './bot';
import {
  BASELINE_MAX,
  BASELINE_MIN,
  MAX_STRIKE_ANGLE,
  PIECE_R,
  DT,
  createInitialPieces,
  isStrikerPlacementFree,
  seatToSide,
  simulateShot,
  type BoardPiece,
  type BodyKind,
  type PieceKind,
  type PieceSnapshot,
  type ShotResult,
  type Side,
  type StrikeInput,
} from './physics';

export type MatchMode = 'one' | '25' | '3boards';
export type AimGuideMode = 'long' | 'short' | 'off';
export type QueenState = 'on-board' | 'pending' | 'covered';

export interface CarromSettings {
  match: MatchMode;
  queenCover: boolean;
  aimGuide: AimGuideMode;
}

/** A board ends when this many consecutive shots pocket nothing (by anyone); see the rules text. */
export const MAX_DRY_SHOTS = 60;

export const DEFAULT_SETTINGS: CarromSettings = {
  match: 'one',
  queenCover: true,
  aimGuide: 'long',
};

export function parseSettings(x: unknown): CarromSettings {
  const o = isObj(x) ? x : {};
  return {
    match: pick(o.match, ['one', '25', '3boards'] as const, DEFAULT_SETTINGS.match),
    queenCover: bool(o.queenCover, DEFAULT_SETTINGS.queenCover),
    aimGuide: pick(o.aimGuide, ['long', 'short', 'off'] as const, DEFAULT_SETTINGS.aimGuide),
  };
}

/** How a shot plays on screen, in ms. The bots wait for it too, so the table never falls behind the game. */
export const LINE_UP_MS = 620; // someone else's striker slides into place and is drawn back
export const CALL_MS = 850; // the pocket stays lit before a foul or the queen is called
export const RETURN_MS = 420; // pieces come back to the centre
export const NEW_BOARD_MS = 1500; // the finished board stays before the next is set up
const THINK_MS = 700;
/** Boards kept for the score sheet. */
const MAX_BOARDS = 40;

export interface CarromLastShot {
  seat: Seat;
  side: Side;
  strike: StrikeInput;
  beforePieces: PieceSnapshot[];
  pocketed: BodyKind[];
  returned: PieceSnapshot[];
  /** Pieces that came back as a penalty (part of `returned`). */
  paid: number;
  foul: boolean;
  /** The shooter sank their last piece before the queen was theirs, so it came back. */
  early: boolean;
  continueTurn: boolean;
  queenEvent: 'pocketed' | 'covered' | 'returned' | null;
  boardWonBy: (0 | 1) | null;
  boardPoints: number;
  /** True when the board was ended by the no-pocket safety net (MAX_DRY_SHOTS). */
  stalemate?: boolean;
}

export interface BoardResult {
  by: 0 | 1 | null;
  points: number;
  /** The side that covered the queen, whoever won. */
  queen: 0 | 1 | null;
}

export interface BestShot {
  seat: Seat;
  side: Side;
  strike: StrikeInput;
  beforePieces: PieceSnapshot[];
  /** Own pieces sunk, and whether the queen was among the catch. */
  own: number;
  queen: boolean;
}

export interface CarromState {
  names: string[];
  pieces: BoardPiece[];
  turn: Seat;
  board: number;
  teamScores: [number, number];
  queenState: QueenState;
  queenHolder: 0 | 1 | null;
  lastShot: CarromLastShot | null;
  moves: number;
  /** Consecutive shots on this board with no piece pocketed. */
  dryShots: number;
  /** Penalty pieces each side still owes, because it had none to give back. */
  owed: [number, number];
  /** Finished boards, for the score sheet. */
  boards: BoardResult[];
  best: BestShot | null;
  /** Per seat: shots taken, own pieces sunk, fouls. */
  shots: number[];
  sunk: number[];
  fouls: number[];
  over: boolean;
  winningTeam: 0 | 1 | 'draw' | null;
  settings: CarromSettings;
  /** Place in the shooting order (see `order`). */
  slot: number;
  /** Host clock: bots wait until the last shot has finished on the table. */
  restUntil: number;
  rng: number;
}

export type CarromAction = {
  t: 'strike';
  x: number;
  angle: number;
  power: number;
};

export type CarromView = Omit<CarromState, 'rng' | 'slot' | 'restUntil'>;

/** Map seat index to team (0 = White, 1 = Black). Seats 0 & 2 are White; 1 & 3 are Black. */
export function seatTeam(seat: Seat): 0 | 1 {
  return (seat % 2) as 0 | 1;
}

/** Who shoots when. With three players the single Black player answers every White shot, so both sides shoot equally often. */
export function order(n: number): Seat[] {
  return n === 3 ? [0, 1, 2, 1] : Array.from({ length: n }, (_, i) => i);
}

export function teamColor(team: 0 | 1): 'white' | 'black' {
  return team === 0 ? 'white' : 'black';
}

export function countRemaining(pieces: readonly BoardPiece[], kind: PieceKind): number {
  let c = 0;
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i]!;
    if (!p.pocketed && p.kind === kind) c++;
  }
  return c;
}

/** Return one pocketed piece of `kind` back to a free spot near the board centre (0.5, 0.5). */
function returnPieceToCenter(pieces: BoardPiece[], kind: PieceKind): PieceSnapshot | null {
  const target = pieces.find((p) => p.kind === kind && p.pocketed);
  if (!target) return null;

  const minD = PIECE_R * 2 + 0.001;
  const minD2 = minD * minD;
  const margin = PIECE_R + 0.03;

  const isFree = (x: number, y: number): boolean => {
    if (x < margin || x > 1 - margin || y < margin || y > 1 - margin) return false;
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i]!;
      if (p.pocketed) continue;
      const dx = p.x - x;
      const dy = p.y - y;
      if (dx * dx + dy * dy < minD2) return false;
    }
    return true;
  };

  let rx = 0.5;
  let ry = 0.5;
  if (!isFree(rx, ry)) {
    const golden = 2.399963229728653;
    for (let k = 1; k <= 2000; k++) {
      const r = 0.004 * Math.sqrt(k);
      const a = k * golden;
      const cx = 0.5 + Math.cos(a) * r;
      const cy = 0.5 + Math.sin(a) * r;
      if (isFree(cx, cy)) {
        rx = cx;
        ry = cy;
        break;
      }
    }
  }

  target.pocketed = false;
  target.x = rx;
  target.y = ry;
  return { id: target.id, kind: target.kind, x: rx, y: ry };
}

export function init(players: PlayerInfo[], st: CarromSettings, seed: number): CarromState {
  const settings = parseSettings(st);
  return {
    names: players.map((p) => p.name),
    pieces: createInitialPieces(),
    turn: 0,
    board: 1,
    teamScores: [0, 0],
    queenState: 'on-board',
    queenHolder: null,
    lastShot: null,
    moves: 0,
    dryShots: 0,
    owed: [0, 0],
    boards: [],
    best: null,
    shots: players.map(() => 0),
    sunk: players.map(() => 0),
    fouls: players.map(() => 0),
    over: false,
    winningTeam: null,
    settings,
    slot: 0,
    restUntil: 0,
    rng: seed >>> 0,
  };
}

export function parseAction(x: unknown): CarromAction | null {
  if (!isObj(x) || x.t !== 'strike') return null;
  if (typeof x.x !== 'number' || typeof x.angle !== 'number' || typeof x.power !== 'number') return null;
  if (!Number.isFinite(x.x) || !Number.isFinite(x.angle) || !Number.isFinite(x.power)) return null;
  if (x.x < BASELINE_MIN - 1e-6 || x.x > BASELINE_MAX + 1e-6) return null;
  if (Math.abs(x.angle) > MAX_STRIKE_ANGLE + 1e-6) return null;
  if (x.power <= 0 || x.power > 1 + 1e-6) return null;
  return {
    t: 'strike',
    x: Math.max(BASELINE_MIN, Math.min(BASELINE_MAX, x.x)),
    angle: Math.max(-MAX_STRIKE_ANGLE, Math.min(MAX_STRIKE_ANGLE, x.angle)),
    power: Math.min(1, Math.max(1e-4, x.power)),
  };
}

/** Apply a strike for `seat`. Returns null if out of turn, game over, or illegal placement/parameters. */
export function applyStrike(s: CarromState, seat: Seat, a: CarromAction, now = 0): CarromState | null {
  const n = s.names.length;
  if (s.over || seat !== s.turn || seat < 0 || seat >= n) return null;

  const valid = parseAction(a);
  if (!valid) return null;

  const side = seatToSide(seat, n);
  if (!isStrikerPlacementFree(s.pieces, valid.x, side)) return null;

  const strike: StrikeInput = { x: valid.x, angle: valid.angle, power: valid.power };
  return settleShot(s, strike, simulateShot(s.pieces, strike, side), now);
}

/** The rules: what a shot that has come to rest means for the player whose turn it is. Also used by the bots. */
export function settleShot(s: CarromState, strike: StrikeInput, sim: ShotResult, now = 0): CarromState {
  const n = s.names.length;
  const seat = s.turn;
  const side = seatToSide(seat, n);
  const beforePieces: PieceSnapshot[] = [];
  for (const p of s.pieces) {
    if (!p.pocketed) beforePieces.push({ id: p.id, kind: p.kind, x: p.x, y: p.y });
  }

  const team = seatTeam(seat);
  const myColor = teamColor(team);
  const oppColor = teamColor((1 - team) as 0 | 1);

  let pocketedOwn = 0;
  let pocketedQueen = false;
  const pocketedKinds: BodyKind[] = [];
  for (const ev of sim.pocketedOrder) {
    pocketedKinds.push(ev.kind);
    if (ev.kind === myColor) pocketedOwn++;
    else if (ev.kind === 'queen') pocketedQueen = true;
  }
  const foul = sim.strikerPocketed;

  const pieces: BoardPiece[] = sim.pieces.map((p) => ({ ...p }));
  const returned: PieceSnapshot[] = [];
  let queenState: QueenState = s.queenState;
  let queenHolder: 0 | 1 | null = s.queenHolder;
  let queenEvent: 'pocketed' | 'covered' | 'returned' | null = null;

  // 1. Queen state transitions
  if (s.queenState === 'on-board') {
    if (pocketedQueen) {
      if (foul) {
        const retQ = returnPieceToCenter(pieces, 'queen');
        if (retQ) returned.push(retQ);
        queenState = 'on-board';
        queenHolder = null;
        queenEvent = 'returned';
      } else if (!s.settings.queenCover || pocketedOwn > 0) {
        queenState = 'covered';
        queenHolder = team;
        queenEvent = 'covered';
      } else {
        queenState = 'pending';
        queenHolder = team;
        queenEvent = 'pocketed';
      }
    }
  } else if (s.queenState === 'pending') {
    if (!foul && pocketedOwn > 0) {
      queenState = 'covered';
      queenHolder = s.queenHolder;
      queenEvent = 'covered';
    } else {
      const retQ = returnPieceToCenter(pieces, 'queen');
      if (retQ) returned.push(retQ);
      queenState = 'on-board';
      queenHolder = null;
      queenEvent = 'returned';
    }
  }

  // 2. A foul costs whatever the shooter sank with it, and one piece more. A side with none to give owes it.
  const owed: [number, number] = [s.owed[0], s.owed[1]];
  if (foul) {
    for (let i = 0; i < pocketedOwn; i++) {
      const p = returnPieceToCenter(pieces, myColor);
      if (p) returned.push(p);
    }
    owed[team]++;
  }
  let paid = 0;
  while (owed[team] > 0) {
    const p = returnPieceToCenter(pieces, myColor);
    if (!p) break;
    returned.push(p);
    owed[team]--;
    paid++;
  }

  // 3. Nobody's last piece may go before the queen is covered: it comes back.
  let early = false;
  if (queenState !== 'covered') {
    if (countRemaining(pieces, myColor) === 0) {
      const p = returnPieceToCenter(pieces, myColor);
      if (p) returned.push(p);
      early = true;
    }
    if (countRemaining(pieces, oppColor) === 0) {
      const p = returnPieceToCenter(pieces, oppColor);
      if (p) returned.push(p);
    }
  }

  // 4. Has a side cleared the board?
  const remMy = countRemaining(pieces, myColor);
  const remOpp = countRemaining(pieces, oppColor);
  const opp = (1 - team) as 0 | 1;
  let boardWonBy: (0 | 1) | null = null;
  if (remMy === 0) boardWonBy = team;
  else if (remOpp === 0) boardWonBy = opp;

  // 4b. Safety net: too many shots in a row with nothing pocketed end the board.
  const anyPocketed = pocketedKinds.some((k) => k !== 'striker');
  const dryShots = anyPocketed ? 0 : s.dryShots + 1;
  let stalemate = false;
  if (boardWonBy === null && dryShots >= MAX_DRY_SHOTS) {
    stalemate = true;
    if (remMy !== remOpp) boardWonBy = remMy < remOpp ? team : opp;
    else if (queenState === 'covered') boardWonBy = queenHolder;
  }
  const boardDone = boardWonBy !== null || stalemate;

  const teamScores: [number, number] = [s.teamScores[0], s.teamScores[1]];
  let boardPoints = 0;
  let over = false;
  let winningTeam: 0 | 1 | 'draw' | null = null;
  const turns = order(n);
  let slot = s.slot;
  let continueTurn = false;

  if (boardWonBy !== null) {
    // One point for each piece the loser has left; the winner's own leftovers after a stalemate count against it.
    const loserRem = boardWonBy === team ? remOpp : remMy;
    const winnerRem = boardWonBy === team ? remMy : remOpp;
    boardPoints = loserRem - winnerRem + (queenState === 'covered' && queenHolder === boardWonBy ? 3 : 0);
    teamScores[boardWonBy] += boardPoints;
  }
  if (boardDone) {
    if (s.settings.match === 'one') {
      over = true;
      winningTeam = boardWonBy ?? 'draw';
    } else if (s.settings.match === '25') {
      if (boardWonBy !== null && teamScores[boardWonBy] >= 25) {
        over = true;
        winningTeam = boardWonBy;
      }
    } else if (s.board >= 3) {
      over = true;
      winningTeam = teamScores[0] > teamScores[1] ? 0 : teamScores[1] > teamScores[0] ? 1 : 'draw';
    }
    if (!over) slot = s.board % turns.length;
  } else {
    continueTurn = !foul && !early && (pocketedOwn > 0 || queenEvent === 'pocketed');
    if (!continueTurn) slot = (s.slot + 1) % turns.length;
  }
  const fresh = boardDone && !over;

  const queenSunk = pocketedQueen && !foul;
  const worth = (own: number, queen: boolean) => own * 2 + (queen ? 3 : 0);
  let best = s.best;
  if (!foul && !early && worth(pocketedOwn, queenSunk) > (best ? worth(best.own, best.queen) : 0)) {
    best = { seat, side, strike, beforePieces, own: pocketedOwn, queen: queenSunk };
  }
  const add = (list: number[], by: number) => (by ? list.map((x, i) => (i === seat ? x + by : x)) : list);
  const called = foul || queenEvent !== null || returned.length > 0;

  return {
    ...s,
    pieces: fresh ? createInitialPieces() : pieces,
    turn: over ? s.turn : turns[slot]!,
    slot,
    board: fresh ? s.board + 1 : s.board,
    teamScores,
    queenState: fresh ? 'on-board' : queenState,
    queenHolder: fresh ? null : queenHolder,
    lastShot: {
      seat,
      side,
      strike,
      beforePieces,
      pocketed: pocketedKinds,
      returned,
      paid,
      foul,
      early,
      continueTurn,
      queenEvent,
      boardWonBy,
      boardPoints,
      ...(stalemate ? { stalemate: true } : {}),
    },
    moves: s.moves + 1,
    dryShots: fresh ? 0 : dryShots,
    owed: fresh ? [0, 0] : owed,
    boards: boardDone ? [...s.boards, { by: boardWonBy, points: boardPoints, queen: queenState === 'covered' ? queenHolder : null }].slice(-MAX_BOARDS) : s.boards,
    best,
    shots: add(s.shots, 1),
    sunk: add(s.sunk, foul ? 0 : pocketedOwn - (early ? 1 : 0)),
    fouls: add(s.fouls, foul ? 1 : 0),
    restUntil: now + LINE_UP_MS + sim.steps * DT * 1000 + (called ? CALL_MS : 0) + (returned.length ? RETURN_MS : 0) + (fresh ? NEW_BOARD_MS : 0),
    over,
    winningTeam,
  };
}

export function view(s: CarromState): CarromView {
  const { rng: _rng, slot: _slot, restUntil: _rest, ...v } = s;
  return v;
}

function isValidSnapshot(p: unknown): p is PieceSnapshot {
  if (!isObj(p)) return false;
  if (!isInt(p.id, 0, 18)) return false;
  const expectedKind: PieceKind = p.id === 0 ? 'queen' : p.id <= 9 ? 'white' : 'black';
  if (p.kind !== expectedKind) return false;
  if (typeof p.x !== 'number' || typeof p.y !== 'number') return false;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
  return p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
}

/** The part of a shot a device needs to replay it. */
function isShot(o: Record<string, unknown>, n: number): boolean {
  if (!isInt(o.seat, 0, n - 1) || !isInt(o.side, 0, 3)) return false;
  if (!isObj(o.strike) || !parseAction({ ...o.strike, t: 'strike' })) return false;
  if (!Array.isArray(o.beforePieces) || o.beforePieces.length > 19) return false;
  const seen = new Set<number>();
  for (const p of o.beforePieces) {
    if (!isValidSnapshot(p) || seen.has(p.id)) return false;
    seen.add(p.id);
  }
  return true;
}

export function parseView(x: unknown): CarromView | null {
  if (!isObj(x)) return null;
  const { names, pieces, turn, board, teamScores, queenState, queenHolder, lastShot, moves, over, winningTeam, settings } = x;

  if (!Array.isArray(names) || names.length < 2 || names.length > 4) return null;
  if (!names.every((nm) => typeof nm === 'string' && nm.length <= 40)) return null;
  const n = names.length;

  if (!Array.isArray(pieces) || pieces.length !== 19) return null;
  for (let i = 0; i < 19; i++) {
    const p = pieces[i];
    if (!isValidSnapshot(p) || p.id !== i) return null;
    if (typeof (p as BoardPiece).pocketed !== 'boolean') return null;
  }

  if (!isInt(turn, 0, n - 1)) return null;
  if (!isInt(board, 1, 1000)) return null;
  if (!Array.isArray(teamScores) || teamScores.length !== 2) return null;
  if (!isInt(teamScores[0], 0, 10000) || !isInt(teamScores[1], 0, 10000)) return null;

  if (queenState !== 'on-board' && queenState !== 'pending' && queenState !== 'covered') return null;
  if (queenState === 'on-board' && queenHolder !== null) return null;
  if (queenState !== 'on-board' && queenHolder !== 0 && queenHolder !== 1) return null;

  if (!isInt(x.dryShots, 0, MAX_DRY_SHOTS)) return null;
  const side = (t: unknown) => t === null || t === 0 || t === 1;
  if (!Array.isArray(x.owed) || x.owed.length !== 2 || !x.owed.every((o) => isInt(o, 0, 1000))) return null;
  if (!Array.isArray(x.boards) || x.boards.length > MAX_BOARDS) return null;
  if (!x.boards.every((b) => isObj(b) && side(b.by) && side(b.queen) && isInt(b.points, 0, 12))) return null;
  for (const list of [x.shots, x.sunk, x.fouls]) if (!Array.isArray(list) || list.length !== n || !list.every((c) => isInt(c, 0, 1e7))) return null;
  const best = x.best;
  if (best !== null && (!isObj(best) || !isShot(best, n) || !isInt(best.own, 0, 9) || typeof best.queen !== 'boolean')) return null;
  if (!isInt(moves, 0, 1e7) || typeof over !== 'boolean') return null;
  if (winningTeam !== null && winningTeam !== 0 && winningTeam !== 1 && winningTeam !== 'draw') return null;
  if (over && winningTeam === null) return null;
  if (!over && winningTeam !== null) return null;

  if (!isObj(settings)) return null;
  if (settings.match !== 'one' && settings.match !== '25' && settings.match !== '3boards') return null;
  if (typeof settings.queenCover !== 'boolean') return null;
  if (settings.aimGuide !== 'long' && settings.aimGuide !== 'short' && settings.aimGuide !== 'off') return null;

  if (lastShot !== null) {
    if (!isObj(lastShot)) return null;
    if (!isShot(lastShot, n)) return null;
    if (!Array.isArray(lastShot.pocketed) || lastShot.pocketed.length > 20) return null;
    for (const pk of lastShot.pocketed) {
      if (pk !== 'white' && pk !== 'black' && pk !== 'queen' && pk !== 'striker') return null;
    }
    if (!Array.isArray(lastShot.returned) || lastShot.returned.length > 19) return null;
    for (const rp of lastShot.returned) {
      if (!isValidSnapshot(rp)) return null;
    }
    if (typeof lastShot.foul !== 'boolean' || typeof lastShot.continueTurn !== 'boolean' || typeof lastShot.early !== 'boolean') return null;
    if (lastShot.stalemate !== undefined && typeof lastShot.stalemate !== 'boolean') return null;
    if (!isInt(lastShot.paid, 0, 19)) return null;
    if (
      lastShot.queenEvent !== null &&
      lastShot.queenEvent !== 'pocketed' &&
      lastShot.queenEvent !== 'covered' &&
      lastShot.queenEvent !== 'returned'
    ) {
      return null;
    }
    if (lastShot.boardWonBy !== null && lastShot.boardWonBy !== 0 && lastShot.boardWonBy !== 1) return null;
    if (!isInt(lastShot.boardPoints, 0, 12)) return null;
  }

  return x as unknown as CarromView;
}

export function sideName(team: 0 | 1): string {
  return team === 0 ? 'White' : 'Black';
}

const points = (n: number) => `${n} point${n === 1 ? '' : 's'}`;

/** Why a board ended, e.g. "White cleared the board with 4 black left and the queen: 7 points." */
export function boardReason(v: CarromView): string {
  const ls = v.lastShot;
  const b = v.boards[v.boards.length - 1];
  if (!ls || !b) return '';
  if (b.by === null) return `${MAX_DRY_SHOTS} shots without a pocket, and level on pieces: the board is drawn.`;
  const w = sideName(b.by);
  if (ls.stalemate) return `${MAX_DRY_SHOTS} shots without a pocket. ${w} was ahead: ${points(b.points)}.`;
  const queen = b.queen === b.by;
  const left = b.points - (queen ? 3 : 0);
  const how = seatTeam(ls.seat) === b.by ? `${w} cleared the board` : `${sideName((1 - b.by) as 0 | 1)} sank ${w}'s last piece`;
  return `${how} with ${left} ${teamColor((1 - b.by) as 0 | 1)} left${queen ? ' and the queen' : ''}: ${points(b.points)}.`;
}

export function summary(v: CarromView): ViewSummary {
  const scores = v.names.map((_, seat) => {
    const t = seatTeam(seat);
    return v.settings.match === 'one' && !v.over ? `${countRemaining(v.pieces, teamColor(t))} left` : points(v.teamScores[t]);
  });
  if (!v.over) return { toAct: [v.turn], scores, status: `${v.names[v.turn] ?? '?'}'s turn`, outcome: null };

  const winTeam = v.winningTeam === 0 || v.winningTeam === 1 ? v.winningTeam : null;
  const winners = v.names.map((_, i) => i).filter((i) => seatTeam(i) === winTeam);
  const sheet = `White ${v.teamScores[0]}, Black ${v.teamScores[1]} after ${v.board} boards.`;
  return {
    toAct: [],
    scores,
    status: winTeam === null ? 'Drawn' : `${sideName(winTeam)} wins`,
    outcome: { winners, text: v.settings.match === 'one' ? boardReason(v) : sheet },
  };
}

export const engine: GameEngine<CarromState, CarromAction, CarromView, CarromSettings> = {
  init: (players, st, seed) => init(players, st, seed),
  parseAction,
  apply: applyStrike,
  view: (s) => view(s),
  parseView,
  summary,
  // A bot waits until the last shot is about to come to rest on the table.
  bot: (s, seat, level, rng, now) => (now < s.restUntil - THINK_MS ? null : botMove(s, seat, level, rng)),
  botDelayMs: 350,
};
