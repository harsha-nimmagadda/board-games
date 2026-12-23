/** A café table: dice rattling over wood, checkers knocking, the cube set down. */
import { sfx } from '../../shell/sfx';

export type TableSound = 'dice' | 'lift' | 'knock' | 'hit' | 'off' | 'cube' | 'stuck' | 'game' | 'match';

export function playTable(name: TableSound, n = 0): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  const wood = (at: number, freq: number, gain: number) => {
    s.noise({ dur: 0.035, gain, freq, q: 2.2, at });
    s.tone({ freq: freq * 0.16, dur: 0.06, type: 'sine', gain: gain * 0.8, attack: 0.002, at });
  };
  switch (name) {
    case 'dice':
      [0, 0.06, 0.13, 0.19, 0.27, 0.34, 0.45].forEach((at, i) => wood(at, 2300 - i * 150 + (i % 2) * 400, 0.2 - i * 0.02));
      return;
    case 'lift':
      s.noise({ dur: 0.03, gain: 0.07, freq: 2600, q: 2 });
      return;
    case 'knock':
      wood(0, 1250 + (n % 4) * 130, 0.24);
      return;
    case 'hit':
      wood(0, 1500, 0.3);
      wood(0.09, 700, 0.32);
      s.tone({ freq: 160, to: 80, dur: 0.2, type: 'triangle', gain: 0.16, at: 0.09 });
      return;
    case 'off':
      wood(0, 1900, 0.18);
      s.tone({ freq: 660 * 2 ** ((n % 15) / 12), dur: 0.12, type: 'triangle', gain: 0.1, attack: 0.003, at: 0.03 });
      return;
    case 'cube':
      wood(0, 900, 0.3);
      s.tone({ freq: 392, dur: 0.16, type: 'triangle', gain: 0.12, at: 0.06 });
      s.tone({ freq: 587, dur: 0.24, type: 'triangle', gain: 0.12, at: 0.18 });
      return;
    case 'stuck':
      s.tone({ freq: 220, dur: 0.12, type: 'triangle', gain: 0.12 });
      s.tone({ freq: 175, dur: 0.2, type: 'triangle', gain: 0.12, at: 0.13 });
      return;
    case 'game':
      [392, 494, 587].forEach((f, i) => s.tone({ freq: f, dur: 0.3, type: 'triangle', gain: 0.12, attack: 0.004, at: i * 0.11 }));
      return;
    case 'match':
      [392, 466, 587, 698, 784, 1175].forEach((f, i) => s.tone({ freq: f, dur: 0.42, type: 'triangle', gain: 0.12, attack: 0.004, at: i * 0.11 }));
  }
}
