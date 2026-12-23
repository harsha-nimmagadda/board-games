/**
 * A small neural net that judges positions, taught by self-play (tools/train-backgammon.mjs).
 * It always looks from the side of the player on roll.
 */
import type { Seat } from '../types';
import { HIDDEN, SCALE, WEIGHTS } from './net.data';

const IN = 196;
const OUT = 3;

function load(): Float32Array {
  const bin = atob(WEIGHTS);
  const raw = new DataView(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) raw.setUint8(i, bin.charCodeAt(i));
  return Float32Array.from({ length: bin.length / 2 }, (_, i) => raw.getInt16(i * 2, true) * SCALE[i < IN * HIDDEN ? 0 : 1]);
}

let w: Float32Array | null = null;
const hid = new Float32Array(HIDDEN);

export interface Odds {
  /** Chance that the player on roll wins, wins at least a gammon, and loses at least a gammon. */
  win: number;
  gammon: number;
  lostGammon: number;
}

export function judge(board: readonly number[], bar: readonly [number, number], off: readonly [number, number], roller: Seat): Odds {
  const W = (w ??= load());
  const biases = IN * HIDDEN;
  for (let h = 0; h < HIDDEN; h++) hid[h] = W[biases + h]!;
  const add = (f: number, v: number) => {
    const at = f * HIDDEN;
    for (let h = 0; h < HIDDEN; h++) hid[h]! += W[at + h]! * v;
  };
  const point = (base: number, n: number, p: number) => {
    const f = base + (p - 1) * 4;
    add(f, 1);
    if (n > 1) add(f + 1, 1);
    if (n > 2) add(f + 2, 1);
    if (n > 3) add(f + 3, (n - 3) / 2);
  };
  // Each side's points are counted the way that side moves: 24 down to 1
  for (let p = 1; p <= 24; p++) {
    const n = board[p - 1]!;
    if (n > 0) point(roller === 0 ? 0 : 98, n, p);
    else if (n < 0) point(roller === 1 ? 0 : 98, -n, 25 - p);
  }
  const opp = 1 - roller;
  if (bar[roller]) add(96, bar[roller]! / 2);
  if (off[roller]) add(97, off[roller]! / 15);
  if (bar[opp]) add(194, bar[opp]! / 2);
  if (off[opp]) add(195, off[opp]! / 15);
  for (let h = 0; h < HIDDEN; h++) hid[h] = 1 / (1 + Math.exp(-hid[h]!));
  const o = [0, 0, 0];
  for (let k = 0; k < OUT; k++) {
    let s = W[biases + HIDDEN + HIDDEN * OUT + k]!;
    const at = biases + HIDDEN + k * HIDDEN;
    for (let h = 0; h < HIDDEN; h++) s += W[at + h]! * hid[h]!;
    o[k] = 1 / (1 + Math.exp(-s));
  }
  // A side with a checker off cannot lose a gammon any more
  return { win: o[0]!, gammon: off[opp] ? 0 : Math.min(o[0]!, o[1]!), lostGammon: off[roller] ? 0 : Math.min(1 - o[0]!, o[2]!) };
}
