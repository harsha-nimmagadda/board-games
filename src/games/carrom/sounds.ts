/** The club table: wood on wood that gets louder and brighter with the speed of the hit, powder hiss, a net that catches. */
import { sfx } from '../../shell/sfx';

export type ClubSound = 'strike' | 'knock' | 'thud' | 'pocket' | 'queen' | 'foul' | 'covered' | 'place' | 'setup' | 'cleared';

/** `force`: speed of the hit in boards a second (0 to about 3.5), or the strength of the strike (0 to 1). */
export function playClub(name: ClubSound, force = 1): void {
  if (sfx.muted || !sfx.synth.ready) return;
  const s = sfx.synth;
  const v = Math.min(1, force / 2.6);
  switch (name) {
    case 'strike':
      s.noise({ dur: 0.05, gain: 0.1 + force * 0.22, freq: 1500 + force * 1200, q: 1.4 });
      s.noise({ dur: 0.25 + force * 0.25, gain: 0.02 + force * 0.05, freq: 5200, to: 2600, q: 0.6 });
      return;
    case 'knock':
      s.noise({ dur: 0.02 + v * 0.02, gain: 0.03 + v * v * 0.5, freq: 1700 + v * 2200, q: 2.6 });
      s.tone({ freq: 560 + v * 420, to: 380 + v * 180, dur: 0.035 + v * 0.03, type: 'triangle', gain: 0.02 + v * v * 0.3, attack: 0.001 });
      return;
    case 'thud':
      s.noise({ dur: 0.05, gain: 0.02 + v * 0.24, freq: 420 + v * 260, q: 1.6 });
      s.tone({ freq: 170, to: 95, dur: 0.08, type: 'sine', gain: 0.03 + v * 0.3, attack: 0.002 });
      return;
    case 'pocket':
      s.tone({ freq: 210, to: 88, dur: 0.16, type: 'sine', gain: 0.36, attack: 0.002 });
      s.noise({ dur: 0.12, gain: 0.14, freq: 900, to: 350, q: 1, at: 0.05 });
      return;
    case 'queen':
      [659, 880].forEach((f, i) => s.tone({ freq: f, dur: 0.5, type: 'sine', gain: 0.13, attack: 0.004, at: i * 0.13 }));
      return;
    case 'covered':
      [659, 880, 1109].forEach((f, i) => s.tone({ freq: f, dur: 0.6, type: 'sine', gain: 0.13, attack: 0.004, at: i * 0.11 }));
      return;
    case 'foul':
      [233, 175].forEach((f, i) => s.tone({ freq: f, dur: 0.24, type: 'triangle', gain: 0.24, attack: 0.006, at: i * 0.17 }));
      return;
    case 'place':
      s.noise({ dur: 0.03, gain: 0.16, freq: 1300, q: 2 });
      return;
    case 'setup':
      for (let i = 0; i < 6; i++) s.noise({ dur: 0.03, gain: 0.12, freq: 1300 + (i % 3) * 260, q: 2.4, at: i * 0.055 });
      return;
    case 'cleared':
      [392, 494, 587, 784].forEach((f, i) => s.tone({ freq: f, dur: 0.55, type: 'triangle', gain: 0.13, attack: 0.004, at: i * 0.1 }));
  }
}
