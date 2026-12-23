/** Glass marbles in brass: a soft roll, bell-like clicks that climb with each hop, a chord for a filled point. */
import { sfx } from '../../shell/sfx';

export type StarSound = 'pick' | 'aim' | 'step' | 'hop' | 'home' | 'filled';

const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

export function playStar(name: StarSound, n = 0): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  const click = (at = 0) => s.noise({ dur: 0.025, gain: 0.16, freq: 3600, q: 3, at });
  switch (name) {
    case 'pick':
      click();
      s.tone({ freq: 880, dur: 0.08, type: 'sine', gain: 0.09, attack: 0.002 });
      return;
    case 'aim':
      s.tone({ freq: 1320, dur: 0.03, type: 'sine', gain: 0.04, attack: 0.002 });
      return;
    case 'step':
      s.noise({ dur: 0.12, gain: 0.06, freq: 700, q: 1.5 });
      click(0.13);
      return;
    case 'hop': {
      const f = 587 * 2 ** (SCALE[Math.min(n, SCALE.length - 1)]! / 12);
      click();
      s.tone({ freq: f, dur: 0.28, type: 'sine', gain: 0.13, attack: 0.002 });
      s.tone({ freq: f * 2.76, dur: 0.12, type: 'sine', gain: 0.035, attack: 0.002 });
      return;
    }
    case 'home':
      s.tone({ freq: 784, dur: 0.2, type: 'sine', gain: 0.1, attack: 0.003 });
      s.tone({ freq: 1175, dur: 0.35, type: 'sine', gain: 0.1, attack: 0.003, at: 0.09 });
      return;
    case 'filled':
      [294, 440, 587, 740, 880, 1175].forEach((f, i) => s.tone({ freq: f, dur: 0.9, type: 'sine', gain: 0.1, attack: 0.004, at: i * 0.09 }));
  }
}
