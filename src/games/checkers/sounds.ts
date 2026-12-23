/** The soda counter: tin caps on a tabletop, a note that climbs with every jump, a bottle opened at the end. */
import { sfx } from '../../shell/sfx';

export type CheckersSound = 'lift' | 'slide' | 'jump' | 'crown' | 'end' | 'no';

export function playCheckers(name: CheckersSound, step = 1): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  const clink = (freq: number, gain = 1, at = 0) => {
    s.tone({ freq, dur: 0.07, type: 'triangle', gain: 0.17 * gain, attack: 0.001, at });
    s.tone({ freq: freq * 2.76, dur: 0.045, type: 'sine', gain: 0.07 * gain, attack: 0.001, at });
    s.noise({ dur: 0.02, gain: 0.07 * gain, freq: 4200, to: 2600, q: 0.8, at });
  };
  switch (name) {
    case 'lift':
      return clink(1900, 0.45);
    case 'slide': // a short skid, then the cap stops
      s.noise({ dur: 0.11, gain: 0.05, freq: 2400, to: 1500, q: 1.4 });
      return clink(1250, 0.8, 0.09);
    case 'jump':
      return clink(1050 * 2 ** ((Math.min(step, 9) - 1) / 6), 1.15);
    case 'crown': // turned over, then a sparkle
      clink(1500);
      [1568, 1976, 2349].forEach((freq, i) => s.tone({ freq, dur: 0.16, type: 'sine', gain: 0.1, attack: 0.002, at: 0.08 + i * 0.07 }));
      return;
    case 'end': // pop, then fizz
      s.tone({ freq: 210, to: 620, dur: 0.07, type: 'sine', gain: 0.3, attack: 0.002, at: 0.1 });
      s.noise({ dur: 0.9, gain: 0.07, freq: 5200, to: 7800, q: 0.6, at: 0.17 });
      return;
    case 'no':
      s.tone({ freq: 190, to: 140, dur: 0.09, type: 'triangle', gain: 0.13 });
  }
}
