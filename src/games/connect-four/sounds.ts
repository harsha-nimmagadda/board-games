/** A wooden booth: tokens tick past the rows, knock on the one below, and a bell rings for a line. */
import { sfx } from '../../shell/sfx';

export type BoothSound = 'tick' | 'land' | 'full' | 'line' | 'draw';

export function playBooth(name: BoothSound, n = 0): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  switch (name) {
    case 'tick':
      s.noise({ dur: 0.016, gain: 0.05 + 0.012 * n, freq: 2400 - n * 110, q: 3 });
      return;
    case 'land': // harder after a longer fall
      s.tone({ freq: 300 - n * 12, to: 170, dur: 0.09, type: 'triangle', gain: 0.16 + 0.015 * n, attack: 0.001 });
      s.noise({ dur: 0.035, gain: 0.15, freq: 1300, to: 600, q: 1 });
      return;
    case 'full':
      s.tone({ freq: 170, dur: 0.07, type: 'triangle', gain: 0.13 });
      s.tone({ freq: 140, dur: 0.09, type: 'triangle', gain: 0.13, at: 0.09 });
      return;
    case 'line': // one bell for each token in the line, going up
      s.tone({ freq: [659, 784, 988, 1319, 1568][Math.min(n, 4)]!, dur: 0.42, type: 'sine', gain: 0.16, attack: 0.002 });
      s.tone({ freq: [659, 784, 988, 1319, 1568][Math.min(n, 4)]! * 2.76, dur: 0.12, type: 'sine', gain: 0.04, attack: 0.001 });
      return;
    case 'draw':
      [440, 392, 330].forEach((f, i) => s.tone({ freq: f, dur: 0.2, type: 'triangle', gain: 0.13, attack: 0.003, at: i * 0.15 }));
  }
}
