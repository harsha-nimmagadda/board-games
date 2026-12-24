/** Harbour sounds, made in code: dice on a deck, water, a ferry horn, coins, hammering. */
import { sfx } from '../../shell/sfx';

export type BaySound = 'dice' | 'stop' | 'buy' | 'pay' | 'get' | 'build' | 'card' | 'customs' | 'gavel' | 'bid' | 'trade' | 'out' | 'end';

export function playBay(name: BaySound, n = 0): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  const coin = (at: number, f: number) => {
    s.tone({ freq: f, dur: 0.09, type: 'triangle', gain: 0.1, attack: 0.002, at });
    s.tone({ freq: f * 1.5, dur: 0.14, type: 'sine', gain: 0.07, attack: 0.002, at: at + 0.04 });
  };
  const wood = (at: number, f: number, gain = 0.2) => s.noise({ dur: 0.04, gain, freq: f, q: 2, at });
  switch (name) {
    case 'dice':
      [0, 0.07, 0.15, 0.24, 0.36, 0.5].forEach((at, i) => wood(at, 2100 - i * 160, 0.2 - i * 0.02));
      return;
    case 'stop':
      s.noise({ dur: 0.12, gain: 0.05, freq: 520 + (n % 3) * 90, q: 1.2 });
      return;
    case 'buy':
      wood(0, 900, 0.24);
      coin(0.08, 880);
      coin(0.17, 1175);
      return;
    case 'get':
      [784, 988, 1175].forEach((f, i) => coin(i * 0.07, f));
      return;
    case 'pay':
      [988, 784, 587].forEach((f, i) => coin(i * 0.08, f));
      return;
    case 'build':
      [0, 0.13, 0.26].forEach((at) => wood(at, 1500, 0.26));
      return;
    case 'card':
      s.noise({ dur: 0.14, gain: 0.12, freq: 3200, q: 0.8 });
      s.tone({ freq: 1319, dur: 0.2, type: 'sine', gain: 0.08, at: 0.1 });
      return;
    case 'customs':
      s.tone({ freq: 233, dur: 0.35, type: 'sawtooth', gain: 0.05 });
      s.tone({ freq: 196, dur: 0.5, type: 'sawtooth', gain: 0.05, at: 0.36 });
      return;
    case 'gavel':
      wood(0, 700, 0.34);
      wood(0.2, 700, 0.34);
      return;
    case 'bid':
      s.noise({ dur: 0.1, gain: 0.1, freq: 2400, q: 0.9 });
      return;
    case 'trade':
      [523, 659, 784].forEach((f, i) => s.tone({ freq: f, dur: 0.2, type: 'triangle', gain: 0.1, at: i * 0.09 }));
      return;
    case 'out':
      [330, 277, 220].forEach((f, i) => s.tone({ freq: f, dur: 0.3, type: 'triangle', gain: 0.12, at: i * 0.18 }));
      return;
    case 'end':
      s.tone({ freq: 175, dur: 0.9, type: 'sawtooth', gain: 0.05 });
      s.tone({ freq: 220, dur: 0.9, type: 'sawtooth', gain: 0.04 });
      [523, 659, 784, 1047].forEach((f, i) => s.tone({ freq: f, dur: 0.35, type: 'triangle', gain: 0.11, at: 0.5 + i * 0.12 }));
  }
}
