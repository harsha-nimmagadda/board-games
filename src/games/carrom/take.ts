/** A shot simulated once and kept as a film, so the table can show any moment of it (and skip ahead after a slow frame). */
import { DT, MAX_STEPS, createSim, stepSim, type BodyKind, type PieceSnapshot, type Side, type StrikeInput } from './physics';

/** Every how many steps a frame is kept: 120 a second, with straight lines between. */
const KEEP = 2;
const FRAME_MS = DT * KEEP * 1000;

export interface TakeEvent {
  /** ms from the strike. */
  t: number;
  kind: 'knock' | 'thud' | 'pocket';
  /** Speed of the hit, in boards a second (about 0 to 3.5). */
  force: number;
}

export interface TakeBody {
  id: number;
  kind: BodyKind;
  /** When it dropped, in ms, or Infinity. */
  sunkAt: number;
  pocket: number;
}

export interface Take {
  ms: number;
  bodies: TakeBody[];
  events: TakeEvent[];
  frames: Float32Array;
  count: number;
}

export function film(before: readonly PieceSnapshot[], strike: StrikeInput, side: Side): Take {
  const sim = createSim(before, strike, side);
  const n = sim.bodies.length;
  const data: number[] = [];
  const keep = () => {
    for (const b of sim.bodies) data.push(b.x, b.y);
  };
  const events: TakeEvent[] = [];
  const bodies: TakeBody[] = sim.bodies.map((b) => ({ id: b.id, kind: b.kind, sunkAt: Infinity, pocket: -1 }));
  const last = { knock: -1e9, thud: -1e9 };
  const loud = (kind: 'knock' | 'thud', force: number, t: number) => {
    // Several hits within a few ms sound as one
    if (force < 0.05 || t - last[kind] < 28) return;
    last[kind] = t;
    events.push({ t, kind, force });
  };
  keep();
  for (let s = 1; s <= MAX_STEPS; s++) {
    const ev = stepSim(sim);
    const t = s * DT * 1000;
    loud('knock', ev.knock, t);
    loud('thud', ev.thud, t);
    for (const p of ev.pocketed) {
      const b = bodies.find((x) => x.id === p.id)!;
      b.sunkAt = t;
      b.pocket = p.pocket;
      events.push({ t, kind: 'pocket', force: 1 });
    }
    if (s % KEEP === 0 || !ev.moving) keep();
    if (!ev.moving) break;
  }
  return { ms: sim.steps * DT * 1000, bodies, events, frames: Float32Array.from(data), count: data.length / (n * 2) };
}

/** Where body `i` is `t` ms after the strike, on the board (0..1). */
export function spot(take: Take, i: number, t: number): { x: number; y: number } {
  const n = take.bodies.length;
  const f = Math.max(0, Math.min(take.count - 1, t / FRAME_MS));
  const a = Math.floor(f);
  const b = Math.min(take.count - 1, a + 1);
  const k = f - a;
  const p = (a * n + i) * 2;
  const q = (b * n + i) * 2;
  const d = take.frames;
  return { x: d[p]! + (d[q]! - d[p]!) * k, y: d[p + 1]! + (d[q + 1]! - d[p + 1]!) * k };
}
