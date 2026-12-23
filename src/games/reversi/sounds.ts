/** A print shop: the thump of a block, a dry click for each disc, the rubber stamp. */
import { sfx } from '../../shell/sfx';

export type ReversiSound = 'place' | 'flip' | 'pass' | 'end' | 'no';

export function playReversi(name: ReversiSound, n = 0): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  const thump = (at = 0, gain = 0.26) => {
    s.tone({ freq: 150, to: 70, dur: 0.1, type: 'sine', gain, attack: 0.001, at });
    s.noise({ dur: 0.04, gain: gain * 0.5, freq: 900, to: 400, q: 0.8, at });
  };
  switch (name) {
    case 'place':
      return thump();
    case 'flip': // rises along the line
      s.noise({ dur: 0.02, gain: 0.12, freq: 2600 + n * 150, q: 2 });
      s.tone({ freq: 420 * 2 ** (Math.min(n, 9) / 12), dur: 0.05, type: 'triangle', gain: 0.11, attack: 0.001 });
      return;
    case 'pass':
      s.noise({ dur: 0.09, gain: 0.2, freq: 500, to: 200, q: 0.7 });
      return thump(0.02, 0.3);
    case 'no':
      s.tone({ freq: 160, dur: 0.07, type: 'triangle', gain: 0.12 });
      return;
    case 'end':
      [0, 0.16, 0.32].forEach((at) => thump(at, 0.2));
      [330, 415, 494, 659].forEach((f, i) => s.tone({ freq: f, dur: 0.3, type: 'triangle', gain: 0.13, attack: 0.003, at: 0.4 + i * 0.09 }));
  }
}
