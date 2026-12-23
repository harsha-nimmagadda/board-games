/**
 * Optional background thread for bots that think long enough to drop frames.
 *
 *   // src/games/<id>/bot.worker.ts
 *   import { serveBot } from '../botWorker';
 *   import { botMove } from './bot';
 *   serveBot(botMove);
 *
 *   // index.ts
 *   botWorker: () => new Worker(new URL('./bot.worker.ts', import.meta.url), { type: 'module' }),
 *
 * The runner uses it for `normal` and `hard` bots and falls back to thinking on the page if the worker cannot start.
 */
import type { BotLevel, Rng, Seat } from './types';
import { makeRng } from './rng';

export interface BotRequest {
  id: number;
  state: unknown;
  seat: Seat;
  level: BotLevel;
  seed: number;
  now: number;
}

export interface BotReply {
  id: number;
  action: unknown;
}

export function serveBot(bot: (s: any, seat: Seat, level: BotLevel, rng: Rng, now: number) => unknown): void {
  const scope = globalThis as unknown as { onmessage: ((e: MessageEvent<BotRequest>) => void) | null; postMessage(r: BotReply): void };
  scope.onmessage = (e) => {
    const { id, state, seat, level, seed, now } = e.data;
    scope.postMessage({ id, action: bot(state, seat, level, makeRng(seed), now) });
  };
}
