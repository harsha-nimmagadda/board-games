/** Tin toys: a clockwork tick for each step, a rattling die, a spring running down, a little fanfare. */
import { sfx } from '../../shell/sfx';

export type LudoSound = 'die' | 'step' | 'out' | 'caught' | 'home' | 'again' | 'stuck' | 'end';

export function playLudo(name: LudoSound, n = 0): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  const bell = (freq: number, at = 0, gain = 0.13) => {
    s.tone({ freq, dur: 0.26, type: 'sine', gain, attack: 0.002, at });
    s.tone({ freq: freq * 3.01, dur: 0.1, type: 'sine', gain: gain * 0.35, attack: 0.001, at });
  };
  switch (name) {
    case 'die':
      [0, 0.09, 0.17, 0.27, 0.38, 0.47].forEach((at, i) => {
        s.noise({ dur: 0.03, gain: 0.12 - i * 0.012, freq: 2600 - i * 160, to: 1300, q: 1.6, at });
        s.tone({ freq: 820 - i * 60, dur: 0.03, type: 'triangle', gain: 0.07, attack: 0.001, at });
      });
      return;
    case 'step': // tick, tock
      s.tone({ freq: n % 2 ? 1480 : 1840, dur: 0.028, type: 'square', gain: 0.055, attack: 0.001 });
      s.noise({ dur: 0.018, gain: 0.07, freq: 3400, q: 2 });
      return;
    case 'out': // the key is wound
      [0, 0.05, 0.1, 0.15].forEach((at, i) => s.tone({ freq: 700 + i * 130, dur: 0.03, type: 'square', gain: 0.05, attack: 0.001, at }));
      return bell(1046, 0.2);
    case 'caught': // the spring runs down
      s.tone({ freq: 900, to: 160, dur: 0.42, type: 'triangle', gain: 0.2 });
      [0, 0.07, 0.15, 0.25, 0.37].forEach((at) => s.noise({ dur: 0.03, gain: 0.09, freq: 2000, to: 900, q: 1.5, at }));
      return;
    case 'home':
      return [784, 988, 1175, 1568].forEach((f, i) => bell(f, i * 0.09));
    case 'again':
      bell(1318);
      return bell(1760, 0.1);
    case 'stuck':
      s.tone({ freq: 220, to: 170, dur: 0.14, type: 'triangle', gain: 0.14 });
      return;
    case 'end':
      return [523, 659, 784, 1046, 784, 1046].forEach((f, i) => bell(f, i * 0.13, 0.15));
  }
}
