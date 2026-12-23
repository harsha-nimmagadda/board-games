/** Shells on stone, wood on cloth, and a plucked string for the big moments. */
import { sfx } from '../../shell/sfx';

export type PachisiSound = 'shells' | 'step' | 'enter' | 'castle' | 'caught' | 'home' | 'again' | 'stuck' | 'end';

export function playPachisi(name: PachisiSound, n = 0): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  const pluck = (freq: number, at = 0, gain = 0.17) => {
    s.tone({ freq, dur: 0.5, type: 'triangle', gain, attack: 0.002, at });
    s.tone({ freq: freq * 2.01, dur: 0.22, type: 'sawtooth', gain: gain * 0.18, attack: 0.001, at });
  };
  switch (name) {
    case 'shells': // six little clacks, one for each shell as it settles
      for (let i = 0; i < 6; i++) {
        const at = 0.36 + i * 0.085;
        s.noise({ dur: 0.022, gain: 0.13, freq: 4200 - i * 230, to: 2400, q: 2.2, at });
        s.tone({ freq: 1900 + ((i * 370) % 700), dur: 0.03, type: 'sine', gain: 0.07, attack: 0.001, at });
      }
      s.noise({ dur: 0.3, gain: 0.05, freq: 3000, to: 1800, q: 0.8 });
      return;
    case 'step':
      s.tone({ freq: n % 2 ? 300 : 340, to: 220, dur: 0.05, type: 'sine', gain: 0.15, attack: 0.001 });
      s.noise({ dur: 0.02, gain: 0.05, freq: 1100, q: 1 });
      return;
    case 'enter':
      pluck(294);
      return pluck(440, 0.09);
    case 'castle':
      return pluck(587, 0, 0.12);
    case 'caught':
      s.tone({ freq: 420, to: 110, dur: 0.36, type: 'triangle', gain: 0.22 });
      s.noise({ dur: 0.12, gain: 0.1, freq: 700, to: 300, q: 0.9 });
      return;
    case 'home':
      return [294, 370, 440, 587].forEach((f, i) => pluck(f, i * 0.1));
    case 'again':
      pluck(440, 0, 0.13);
      return pluck(554, 0.09, 0.13);
    case 'stuck':
      s.tone({ freq: 190, to: 150, dur: 0.16, type: 'triangle', gain: 0.15 });
      return;
    case 'end':
      return [294, 370, 440, 587, 494, 587, 740].forEach((f, i) => pluck(f, i * 0.14, 0.18));
  }
}
