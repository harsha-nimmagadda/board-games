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
  boardToLocalPoint,
  createInitialPieces,
  isStrikerPlacementFree,
  seatToSide,
  simulateShot,
  type BoardPiece,
  type BodyKind,
  type PieceKind,
  type PieceSnapshot,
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

export interface CarromLastShot {
  seat: Seat;
  side: Side;
  strike: StrikeInput;
  beforePieces: PieceSnapshot[];
  pocketed: BodyKind[];
  returned: PieceSnapshot[];
  foul: boolean;
  continueTurn: boolean;
  queenEvent: 'pocketed' | 'covered' | 'returned' | null;
  boardWonBy: (0 | 1) | null;
  boardPoints: number;
  /** True when the board was ended by the no-pocket safety net (MAX_DRY_SHOTS). */
  stalemate?: boolean;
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
  over: boolean;
  winningTeam: 0 | 1 | 'draw' | null;
  settings: CarromSettings;
  rng: number;
}

export type CarromAction = {
  t: 'strike';
  x: number;
  angle: number;
  power: number;
};

export type CarromView = Omit<CarromState, 'rng'>;

/** Map seat index to team (0 = White, 1 = Black). Seats 0 & 2 are White; 1 & 3 are Black. */
export function seatTeam(seat: Seat): 0 | 1 {
  return (seat % 2) as 0 | 1;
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
    over: false,
    winningTeam: null,
    settings,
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
export function applyStrike(s: CarromState, seat: Seat, a: CarromAction): CarromState | null {
  const n = s.names.length;
  if (s.over || seat !== s.turn || seat < 0 || seat >= n) return null;

  const valid = parseAction(a);
  if (!valid) return null;

  const side = seatToSide(seat, n);
  if (!isStrikerPlacementFree(s.pieces, valid.x, side)) return null;

  const beforePieces: PieceSnapshot[] = [];
  for (const p of s.pieces) {
    if (!p.pocketed) beforePieces.push({ id: p.id, kind: p.kind, x: p.x, y: p.y });
  }

  const strike: StrikeInput = { x: valid.x, angle: valid.angle, power: valid.power };
  const sim = simulateShot(s.pieces, strike, side);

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

  // 2. Striker foul penalty: return one of shooter's pocketed pieces
  if (foul) {
    const retP = returnPieceToCenter(pieces, myColor);
    if (retP) returned.push(retP);
  }

  // 3. Last-piece rule while queen is on the board or uncovered
  if (queenState !== 'covered') {
    if (countRemaining(pieces, myColor) === 0) {
      const retLast = returnPieceToCenter(pieces, myColor);
      if (retLast) returned.push(retLast);
    }
    if (countRemaining(pieces, oppColor) === 0) {
      const retOppLast = returnPieceToCenter(pieces, oppColor);
      if (retOppLast) returned.push(retOppLast);
    }
  }

  // 4. Check board win
  const remMy = countRemaining(pieces, myColor);
  const remOpp = countRemaining(pieces, oppColor);
  let boardWonBy: (0 | 1) | null = null;
  if (remMy === 0 && remOpp === 0) {
    boardWonBy = foul ? ((1 - team) as 0 | 1) : team;
  } else if (remMy === 0) {
    boardWonBy = team;
  } else if (remOpp === 0) {
    boardWonBy = (1 - team) as 0 | 1;
  }

  // 4b. Safety net: too many consecutive shots with nothing pocketed ends the board.
  const anyPocketed = pocketedKinds.some((k) => k !== 'striker');
  const dryShots = anyPocketed ? 0 : s.dryShots + 1;
  let stalemate = false;
  if (boardWonBy === null && dryShots >= MAX_DRY_SHOTS) {
    stalemate = true;
    if (remMy !== remOpp) boardWonBy = remMy < remOpp ? team : ((1 - team) as 0 | 1);
    else boardWonBy = queenHolder !== null ? queenHolder : 0;
  }

  const teamScores: [number, number] = [s.teamScores[0], s.teamScores[1]];
  let boardPoints = 0;
  let over = false;
  let winningTeam: 0 | 1 | 'draw' | null = null;
  let nextBoard = s.board;
  let nextPieces = pieces;
  let nextQueenState: QueenState = queenState;
  let nextQueenHolder: 0 | 1 | null = queenHolder;
  let nextDry = dryShots;
  let nextTurn: Seat;
  let continueTurn = false;

  if (boardWonBy !== null) {
    const loserColor = teamColor((1 - boardWonBy) as 0 | 1);
    const loserRem = countRemaining(pieces, loserColor);
    const qBonus = queenState === 'covered' && queenHolder === boardWonBy ? 3 : 0;
    boardPoints = Math.min(12, loserRem + qBonus);
    teamScores[boardWonBy] += boardPoints;

    if (s.settings.match === 'one') {
      over = true;
      winningTeam = boardWonBy;
    } else if (s.settings.match === '25') {
      if (teamScores[boardWonBy] >= 25) {
        over = true;
        winningTeam = boardWonBy;
      }
    } else if (s.board >= 3) {
      over = true;
      winningTeam = teamScores[0] > teamScores[1] ? 0 : teamScores[1] > teamScores[0] ? 1 : 'draw';
    }

    if (!over) {
      nextBoard = s.board + 1;
      nextPieces = createInitialPieces();
      nextDry = 0;
      nextQueenState = 'on-board';
      nextQueenHolder = null;
      nextTurn = (nextBoard - 1) % n;
    } else {
      nextTurn = s.turn;
    }
  } else {
    continueTurn = !foul && (pocketedOwn > 0 || queenEvent === 'pocketed');
    nextTurn = continueTurn ? seat : (seat + 1) % n;
  }

  return {
    ...s,
    pieces: nextPieces,
    turn: nextTurn,
    board: nextBoard,
    teamScores,
    queenState: nextQueenState,
    queenHolder: nextQueenHolder,
    lastShot: {
      seat,
      side,
      strike,
      beforePieces,
      pocketed: pocketedKinds,
      returned,
      foul,
      continueTurn,
      queenEvent,
      boardWonBy,
      boardPoints,
      ...(stalemate ? { stalemate: true } : {}),
    },
    moves: s.moves + 1,
    dryShots: nextDry,
    over,
    winningTeam,
  };
}

export function view(s: CarromState): CarromView {
  return {
    names: s.names,
    pieces: s.pieces,
    turn: s.turn,
    board: s.board,
    teamScores: s.teamScores,
    queenState: s.queenState,
    queenHolder: s.queenHolder,
    lastShot: s.lastShot,
    moves: s.moves,
    dryShots: s.dryShots,
    over: s.over,
    winningTeam: s.winningTeam,
    settings: s.settings,
  };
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

  if (x.dryShots !== undefined && !isInt(x.dryShots, 0, MAX_DRY_SHOTS)) return null;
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
    if (!isInt(lastShot.seat, 0, n - 1)) return null;
    if (lastShot.side !== 0 && lastShot.side !== 1 && lastShot.side !== 2 && lastShot.side !== 3) return null;
    if (!parseAction({ t: 'strike', ...(isObj(lastShot.strike) ? lastShot.strike : {}) })) return null;
    if (!Array.isArray(lastShot.beforePieces) || lastShot.beforePieces.length > 19) return null;
    const seenIds = new Set<number>();
    for (const bp of lastShot.beforePieces) {
      if (!isValidSnapshot(bp) || seenIds.has(bp.id)) return null;
      seenIds.add(bp.id);
    }
    if (!Array.isArray(lastShot.pocketed) || lastShot.pocketed.length > 20) return null;
    for (const pk of lastShot.pocketed) {
      if (pk !== 'white' && pk !== 'black' && pk !== 'queen' && pk !== 'striker') return null;
    }
    if (!Array.isArray(lastShot.returned) || lastShot.returned.length > 5) return null;
    for (const rp of lastShot.returned) {
      if (!isValidSnapshot(rp)) return null;
    }
    if (typeof lastShot.foul !== 'boolean' || typeof lastShot.continueTurn !== 'boolean') return null;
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

function sideLabel(team: 0 | 1): string {
  return team === 0 ? 'White' : 'Black';
}

export function summary(v: CarromView): ViewSummary {
  const n = v.names.length;
  const remWhite = countRemaining(v.pieces, 'white');
  const remBlack = countRemaining(v.pieces, 'black');

  const scores = v.names.map((_, seat) => {
    const t = seatTeam(seat);
    if (v.settings.match === 'one' && !v.over) {
      return `${t === 0 ? remWhite : remBlack} left`;
    }
    return `${v.teamScores[t]} pts`;
  });

  let status: string | undefined;
  const ls = v.lastShot;
  if (ls) {
    const who = v.names[ls.seat] ?? '?';
    if (ls.boardWonBy !== null) {
      status = ls.stalemate
        ? `Stalemate: ${MAX_DRY_SHOTS} shots with no pocket · ${sideLabel(ls.boardWonBy)} takes the board (+${ls.boardPoints} pts)`
        : `${sideLabel(ls.boardWonBy)} won the board (+${ls.boardPoints} pts)`;
    } else if (ls.foul) {
      status = `${who} pocketed the striker · foul!`;
    } else if (ls.queenEvent === 'covered') {
      status = `${who} covered the Queen!`;
    } else if (ls.queenEvent === 'pocketed') {
      status = `${who} pocketed the Queen · sink your piece to cover!`;
    } else if (ls.queenEvent === 'returned') {
      status = `Queen returned to centre`;
    } else {
      const myColor = teamColor(seatTeam(ls.seat));
      const ownCount = ls.pocketed.filter((k) => k === myColor).length;
      const oppCount = ls.pocketed.filter((k) => k !== myColor && k !== 'queen' && k !== 'striker').length;
      if (ownCount > 0) {
        status = `${who} pocketed ${ownCount} ${myColor}${ls.continueTurn ? ' · shoot again!' : ''}`;
      } else if (oppCount > 0) {
        status = `${who} pocketed opponent piece`;
      } else {
        status = `${who} missed`;
      }
    }
  } else if (v.settings.match !== 'one') {
    status = `Board ${v.board}`;
  }

  if (!v.over) {
    return { toAct: [v.turn], scores, status, outcome: null };
  }

  if (v.winningTeam === 'draw' || v.winningTeam === null) {
    return {
      toAct: [],
      scores,
      status,
      outcome: { winners: [], text: `Match tied ${v.teamScores[0]}–${v.teamScores[1]}` },
    };
  }

  const winTeam = v.winningTeam;
  const loseTeam = (1 - winTeam) as 0 | 1;
  const winners = Array.from({ length: n }, (_, i) => i).filter((i) => seatTeam(i) === winTeam);
  const winNames = winners.map((i) => v.names[i]!).join(' & ');
  const text =
    v.settings.match === 'one'
      ? `${winNames} (${sideLabel(winTeam)}) won ${v.teamScores[winTeam]} pts`
      : `${winNames} (${sideLabel(winTeam)}) won ${v.teamScores[winTeam]}–${v.teamScores[loseTeam]}`;

  return {
    toAct: [],
    scores,
    status,
    outcome: { winners, text },
  };
}

/** Helper for UI/tests: transform a board piece into the viewer's local coordinates. */
export function pieceToViewer(p: { x: number; y: number }, viewerSide: Side): { x: number; y: number } {
  return boardToLocalPoint(p.x, p.y, viewerSide);
}

export const engine: GameEngine<CarromState, CarromAction, CarromView, CarromSettings> = {
  init: (players, st, seed) => init(players, st, seed),
  parseAction,
  apply: (s, seat, a) => applyStrike(s, seat, a),
  view: (s) => view(s),
  parseView,
  summary,
  bot: botMove,
  botDelayMs: 550,
};
