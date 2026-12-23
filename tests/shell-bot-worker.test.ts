import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BotReply, BotRequest } from '../src/games/botWorker';
import connectFour from '../src/games/connect-four';
import { MatchRunner } from '../src/shell/runner';
import type { GameDef, PlayerInfo } from '../src/games/types';

const players = (): PlayerInfo[] => [
  { seat: 0, name: 'Bot', kind: 'bot', botLevel: 'hard' },
  { seat: 1, name: 'Me', kind: 'human' },
];

class FakeWorker {
  static last: FakeWorker;
  onmessage: ((e: { data: BotReply }) => void) | null = null;
  onerror: (() => void) | null = null;
  asked: BotRequest[] = [];
  terminated = false;
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(r: BotRequest): void {
    this.asked.push(r);
  }
  terminate(): void {
    this.terminated = true;
  }
}

const withWorker = (): GameDef => ({ ...connectFour, botWorker: () => new FakeWorker() as unknown as Worker });

describe('hard bots in a worker', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks once, plays the reply, and ignores replies after a restart', () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
    const r = new MatchRunner(withWorker(), players(), {});
    vi.advanceTimersByTime(4000);
    const w = FakeWorker.last;
    expect(w.asked).toHaveLength(1);
    const stale = w.asked[0]!.id;
    r.restart();
    w.onmessage?.({ data: { id: stale, action: { t: 'drop', col: 3 } } });
    expect(r.summary().toAct).toEqual([0]);
    vi.advanceTimersByTime(4000);
    expect(w.asked).toHaveLength(2);
    w.onmessage?.({ data: { id: w.asked[1]!.id, action: { t: 'drop', col: 3 } } });
    expect(r.summary().toAct).toEqual([1]);
    r.stop();
    expect(w.terminated).toBe(true);
  });

  it('thinks on the page when the worker fails', () => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
    const r = new MatchRunner(withWorker(), players(), {});
    vi.advanceTimersByTime(4000);
    FakeWorker.last.onerror?.();
    vi.advanceTimersByTime(4000);
    expect(r.summary().toAct).toEqual([1]);
    r.stop();
  });
});
