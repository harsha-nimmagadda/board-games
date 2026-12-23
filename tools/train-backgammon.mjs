/**
 * Teaches the hard Backgammon bot by self-play (temporal differences, after Tesauro's TD-Gammon idea) and writes
 * src/games/backgammon/net.data.ts. Only needed to retrain:  node tools/train-backgammon.mjs <minutes> [threads]
 *
 * A position is seen by the player on roll: b[1..24] own checkers > 0 (moving 24 -> 1), the other side < 0,
 * b[25] own bar, b[0] the other side's bar (<= 0). The net gives the chance to win, to win a gammon, to lose one.
 */
import { Worker, isMainThread, workerData } from 'node:worker_threads';
import fs from 'node:fs';

const IN = 196, HID = 48, OUT = 3;
const N = IN * HID + HID + HID * OUT + OUT;
const OB = IN * HID, OV = OB + HID, OC = OV + HID * OUT;

if (isMainThread) {
  const minutes = +(process.argv[2] ?? 5), threads = +(process.argv[3] ?? 5);
  const sab = new SharedArrayBuffer(N * 4), w = new Float32Array(sab);
  for (let i = 0; i < N; i++) w[i] = i < OB || (i >= OV && i < OC) ? (Math.random() - 0.5) * 0.2 : 0;
  const cnt = new Int32Array(new SharedArrayBuffer(4));
  const end = Date.now() + minutes * 60000;
  const ws = Array.from({ length: threads }, (_, i) => new Worker(new URL(import.meta.url), { workerData: { sab, cnt: cnt.buffer, end, start: Date.now(), i } }));
  const save = () => {
    const max = [[0, OB], [OB, N]].map(([a, b]) => w.slice(a, b).reduce((m, x) => Math.max(m, Math.abs(x)), 0));
    const q = Int16Array.from(w, (x, i) => Math.round((x / max[i < OB ? 0 : 1]) * 32767));
    fs.writeFileSync(new URL('../src/games/backgammon/net.data.ts', import.meta.url), `/** Written by tools/train-backgammon.mjs after ${cnt[0]} games of self-play. */\nexport const HIDDEN = ${HID};\nexport const SCALE = [${max.map((m) => m / 32767)}] as const;\nexport const WEIGHTS =\n  '${Buffer.from(q.buffer).toString('base64')}';\n`);
    console.log(new Date().toISOString().slice(11, 19), cnt[0], 'games');
  };
  const t = setInterval(save, 60000);
  await Promise.all(ws.map((x) => new Promise((r) => x.on('exit', r).on('error', (e) => { console.error(e); r(); }))));
  clearInterval(t);
  save();
} else {
  const w = new Float32Array(workerData.sab), cnt = new Int32Array(workerData.cnt);
  const R = Array.from({ length: 26 }, () => Math.floor(Math.random() * 2 ** 47));
  const act = new Int32Array(128), val = new Float32Array(128), hid = new Float32Array(HID), out = new Float32Array(OUT);
  let na = 0;
  const side = (base, n, p) => {
    const f = base + (p - 1) * 4;
    act[na] = f; val[na++] = 1;
    if (n > 1) { act[na] = f + 1; val[na++] = 1; }
    if (n > 2) { act[na] = f + 2; val[na++] = 1; }
    if (n > 3) { act[na] = f + 3; val[na++] = (n - 3) / 2; }
  };
  /** `flip`: the board is seen by the player who just moved, so read it from the other side. */
  const forward = (b, flip) => {
    na = 0;
    let own = 0, opp = 0;
    for (let p = 1; p <= 24; p++) {
      const n = flip ? -b[25 - p] : b[p];
      if (n > 0) { side(0, n, p); own += n; } else if (n < 0) { side(98, -n, 25 - p); opp -= n; }
    }
    const ob = flip ? -b[0] : b[25], pb = flip ? b[25] : -b[0];
    if (ob) { act[na] = 96; val[na++] = ob / 2; }
    if (pb) { act[na] = 194; val[na++] = pb / 2; }
    const oo = 15 - own - ob, po = 15 - opp - pb;
    if (oo) { act[na] = 97; val[na++] = oo / 15; }
    if (po) { act[na] = 195; val[na++] = po / 15; }
    for (let h = 0; h < HID; h++) hid[h] = w[OB + h];
    for (let k = 0; k < na; k++) { const f = act[k] * HID, v = val[k]; for (let h = 0; h < HID; h++) hid[h] += w[f + h] * v; }
    for (let h = 0; h < HID; h++) hid[h] = 1 / (1 + Math.exp(-hid[h]));
    for (let o = 0; o < OUT; o++) { let s = w[OC + o]; const q = OV + o * HID; for (let h = 0; h < HID; h++) s += w[q + h] * hid[h]; out[o] = 1 / (1 + Math.exp(-s)); }
  };
  const learn = (b, t, lr) => {
    forward(b, false);
    const d = [0, 0, 0];
    for (let o = 0; o < OUT; o++) d[o] = (t[o] - out[o]) * lr;
    for (let h = 0; h < HID; h++) {
      let g = 0;
      for (let o = 0; o < OUT; o++) { const i = OV + o * HID + h; g += d[o] * w[i]; w[i] += d[o] * hid[h]; }
      hid[h] = g * hid[h] * (1 - hid[h]);
    }
    for (let o = 0; o < OUT; o++) w[OC + o] += d[o];
    for (let k = 0; k < na; k++) { const f = act[k] * HID, v = val[k]; for (let h = 0; h < HID; h++) w[f + h] += hid[h] * v; }
    for (let h = 0; h < HID; h++) w[OB + h] += hid[h];
  };
  const left = (b) => { let n = 0; for (let p = 1; p < 26; p++) if (b[p] > 0) n += b[p]; return n; };

  let leaves = [], deep = 0;
  const walk = (b, dice, i, hash, seen) => {
    let moved = false;
    if (i < dice.length) {
      const d = dice[i];
      let hi = 25;
      while (hi > 0 && b[hi] <= 0) hi--;
      const top = b[25] > 0 ? 25 : hi;
      for (let p = top; p >= (b[25] > 0 ? 25 : 1); p--) {
        if (b[p] <= 0) continue;
        const q = p - d;
        if (q >= 1 ? b[q] < -1 : hi > 6 || (q < 0 && p !== hi)) continue;
        moved = true;
        const c = b.slice();
        let x = hash - R[p];
        c[p]--;
        if (q >= 1) { if (c[q] === -1) { c[q] = 0; c[0]--; x += R[q] / 2 + R[0]; } c[q]++; x += R[q]; }
        const key = x * 8 + i;
        if (seen.has(key)) continue;
        seen.add(key);
        walk(c, dice, i + 1, x, seen);
      }
    }
    if (!moved && i >= deep) { if (i > deep) { leaves = []; deep = i; } leaves.push({ b, d: dice[0] }); }
  };
  const plays = (b, x, y) => {
    leaves = []; deep = 0;
    if (x === y) walk(b, [x, x, x, x], 0, 0, new Set());
    else {
      walk(b, [x, y], 0, 0, new Set());
      walk(b, [y, x], 0, 0, new Set());
      if (deep === 1) { const m = Math.max(...leaves.map((l) => l.d)); leaves = leaves.filter((l) => l.d === m); }
    }
    return leaves;
  };
  const flip = (b) => { const c = new Int8Array(26); for (let p = 0; p < 26; p++) c[p] = -b[25 - p]; return c; };
  const die = () => 1 + Math.floor(Math.random() * 6);
  const START = new Int8Array(26);
  for (const [p, n] of [[24, 2], [13, 5], [8, 3], [6, 5]]) { START[p] = n; START[25 - p] = -n; }

  while (Date.now() < workerData.end) {
    const done = (Date.now() - workerData.start) / (workerData.end - workerData.start);
    const lr = 0.1 * 0.03 ** done, lambda = done < 0.15 ? 0.8 : 0.4;
    let b = START.slice();
    const hist = [];
    let win = null;
    let x = die(), y = die();
    while (x === y) y = die();
    for (let n = 0; n < 600; n++) {
      hist.push(b);
      const ls = plays(b, x, y);
      let best = ls[0].b, top = -9;
      for (const l of ls) {
        if (!left(l.b)) { best = l.b; top = 9; break; }
        if (ls.length === 1) break;
        forward(l.b, true);
        const e = -(2 * out[0] - 1 + out[1] - out[2]);
        if (e > top) { top = e; best = l.b; }
      }
      if (!left(best)) { let o = -best[0]; for (let p = 1; p < 25; p++) if (best[p] < 0) o -= best[p]; win = [1, o === 15 ? 1 : 0, 0]; break; }
      b = flip(best);
      x = die(); y = die();
    }
    if (!win) continue;
    // Backwards: the target for a position mixes the next one's value with what really came of it
    let t = win;
    for (let k = hist.length - 1; k >= 0; k--) {
      if (k < hist.length - 1) {
        forward(hist[k + 1], false);
        const v = [1 - out[0], out[2], out[1]], r = [1 - t[0], t[2], t[1]];
        t = v.map((q, o) => q * (1 - lambda) + r[o] * lambda);
      }
      learn(hist[k], t, lr);
    }
    Atomics.add(cnt, 0, 1);
  }
}
