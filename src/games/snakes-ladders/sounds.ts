/** A storyteller's box of noises: a wooden die, soft footsteps, a run up the ladder, a slide whistle down the snake. */
import { sfx } from '../../shell/sfx';

export type TrailSound = 'die' | 'step' | 'ladder' | 'gulp' | 'snake' | 'stuck' | 'six' | 'home';

export function playTrail(name: TrailSound, n = 0): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  switch (name) {
    case 'die':
      [0, 0.07, 0.15, 0.25, 0.37].forEach((at, i) => s.noise({ dur: 0.03, gain: 0.2 - i * 0.025, freq: 1500 - i * 120, q: 2.5, at }));
      return;
    case 'step':
      s.tone({ freq: 392 * 2 ** ([0, 2, 4, 7, 9, 12][n % 6]! / 12), dur: 0.07, type: 'triangle', gain: 0.13, attack: 0.002 });
      return;
    case 'ladder':
      [0, 2, 4, 5, 7, 9, 11, 12].forEach((k, i) => s.tone({ freq: 523 * 2 ** (k / 12), dur: 0.1, type: 'triangle', gain: 0.13, attack: 0.002, at: i * 0.075 }));
      return;
    case 'gulp':
      s.tone({ freq: 190, to: 90, dur: 0.16, type: 'sine', gain: 0.24, attack: 0.004 });
      return;
    case 'snake':
      s.tone({ freq: 1180, to: 240, dur: 0.75, type: 'sine', gain: 0.13, attack: 0.02 });
      return;
    case 'stuck':
      s.tone({ freq: 196, dur: 0.1, type: 'triangle', gain: 0.13 });
      s.tone({ freq: 165, dur: 0.14, type: 'triangle', gain: 0.13, at: 0.12 });
      return;
    case 'six':
      s.tone({ freq: 784, dur: 0.1, type: 'triangle', gain: 0.12 });
      s.tone({ freq: 1047, dur: 0.16, type: 'triangle', gain: 0.12, at: 0.1 });
      return;
    case 'home':
      [523, 659, 784, 1047, 1319].forEach((f, i) => s.tone({ freq: f, dur: 0.35, type: 'triangle', gain: 0.13, attack: 0.003, at: i * 0.1 }));
  }
}
