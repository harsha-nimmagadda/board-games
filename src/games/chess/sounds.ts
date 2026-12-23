/** The congress hall: felted wood on wood, a small desk bell, the lever of a chess clock. */
import { sfx } from '../../shell/sfx';

export type ChessSound = 'lift' | 'place' | 'take' | 'castle' | 'check' | 'end' | 'no';

export function playChess(name: ChessSound): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  const thud = (at = 0, gain = 1) => {
    s.tone({ freq: 172, to: 84, dur: 0.09, type: 'sine', gain: 0.34 * gain, attack: 0.002, at });
    s.noise({ dur: 0.03, gain: 0.13 * gain, freq: 900, to: 380, q: 0.9, at });
  };
  switch (name) {
    case 'lift':
      s.noise({ dur: 0.035, gain: 0.05, freq: 1500, to: 2300, q: 1 });
      return;
    case 'place':
      return thud();
    case 'take': // the captured piece is knocked, then the new one lands
      s.tone({ freq: 620, to: 430, dur: 0.045, type: 'triangle', gain: 0.17, attack: 0.002 });
      return thud(0.07);
    case 'castle':
      thud(0, 0.8);
      return thud(0.13);
    case 'check':
      thud();
      s.tone({ freq: 1318, dur: 0.5, type: 'sine', gain: 0.12, at: 0.08, attack: 0.002 });
      s.tone({ freq: 2637, dur: 0.28, type: 'sine', gain: 0.05, at: 0.08, attack: 0.002 });
      return;
    case 'end': // the clock lever, then the bell twice
      s.tone({ freq: 380, to: 210, dur: 0.05, type: 'square', gain: 0.07, at: 0.1 });
      [0.28, 0.62].forEach((at) => s.tone({ freq: 988, dur: 0.7, type: 'sine', gain: 0.14, at, attack: 0.002 }));
      return;
    case 'no':
      s.tone({ freq: 130, to: 105, dur: 0.08, type: 'triangle', gain: 0.13 });
  }
}
