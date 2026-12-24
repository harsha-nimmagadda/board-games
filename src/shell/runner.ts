/**
 * Runs a game engine authoritatively: offline, pass-and-play, and as the online host.
 * Applies actions, ticks timers, and plays bot seats. No DOM.
 */
import type { BotReply, BotRequest } from '../games/botWorker';
import { makeRng, randomSeed } from '../games/rng';
import type { BotLevel, GameDef, PlayerInfo, Seat, ViewSummary } from '../games/types';

export const TICK_MS = 200;
const BOT_DELAY_MS = 600;

export interface RunnerOpts {
  /** Clock (tests pass a fake). */
  now?: () => number;
  /** Disable the timers (tests drive tick() by hand). */
  manual?: boolean;
}

export class MatchRunner<S = unknown> {
  state: S;
  /** Fires after every state change. */
  onChange: (() => void) | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private botTimers = new Map<Seat, ReturnType<typeof setTimeout>>();
  private botRng = makeRng(randomSeed());
  private stopped = false;
  private worker: Worker | null = null;
  private workerFailed = false;
  private askId = 0;
  private readonly now: () => number;

  constructor(
    readonly game: GameDef<S>,
    readonly players: PlayerInfo[],
    readonly settings: unknown,
    private opts: RunnerOpts = {},
  ) {
    this.now = opts.now ?? (() => Date.now());
    this.state = game.engine.init(players, game.settings.parse(settings), randomSeed(), this.now());
    if (!opts.manual) this.timer = setInterval(() => this.tick(), TICK_MS);
    this.scheduleBots();
  }

  summary(): ViewSummary {
    return this.game.engine.summary(this.game.engine.view(this.state, null));
  }

  get over(): boolean {
    return this.summary().outcome !== null;
  }

  view(seat: Seat | null): unknown {
    return this.game.engine.view(this.state, seat);
  }

  /** Untrusted action from `seat` (UI or network). Returns true if it was legal and applied. */
  submit(seat: Seat, raw: unknown): boolean {
    if (this.stopped) return false;
    const a = this.game.engine.parseAction(raw);
    if (a === null) return false;
    const next = this.game.engine.apply(this.state, seat, a, this.now());
    if (next === null) return false;
    this.set(next);
    return true;
  }

  tick(): void {
    if (this.stopped) return;
    // A bot that returned null ("wait") is asked again on the next tick, also for games without a tick().
    if (!this.game.engine.tick) return this.scheduleBots();
    const next = this.game.engine.tick(this.state, this.now());
    if (next !== null) this.set(next);
    else this.scheduleBots();
  }

  /** A human seat became a bot (guest disconnected), or a bot seat changed level. */
  setBot(seat: Seat, level: BotLevel): void {
    const p = this.players[seat];
    if (!p) return;
    p.kind = 'bot';
    p.botLevel = level;
    this.onChange?.(); // the player strip shows the bot marker
    this.scheduleBots();
  }

  /** Start over with the same players and settings. */
  restart(): void {
    this.clearBots();
    this.stopped = false;
    this.state = this.game.engine.init(this.players, this.game.settings.parse(this.settings), randomSeed(), this.now());
    if (!this.opts.manual && !this.timer) this.timer = setInterval(() => this.tick(), TICK_MS);
    this.onChange?.();
    this.scheduleBots();
  }

  private set(next: S): void {
    this.state = next;
    this.onChange?.();
    this.scheduleBots();
  }

  private clearBots(): void {
    for (const t of this.botTimers.values()) clearTimeout(t);
    this.botTimers.clear();
  }

  private scheduleBots(): void {
    if (this.stopped) return;
    const sum = this.summary();
    if (sum.outcome) return;
    for (const seat of sum.toAct) {
      const p = this.players[seat];
      if (!p || p.kind !== 'bot' || this.botTimers.has(seat)) continue;
      const delay = this.game.engine.botPauseMs?.(this.state) ?? this.game.engine.botDelayMs ?? BOT_DELAY_MS;
      const before = this.state;
      const run = () => {
        this.botTimers.delete(seat);
        if (this.stopped) return;
        // Another change happened meanwhile; re-check it is still this bot's move.
        if (this.state !== before && !this.summary().toAct.includes(seat)) return;
        if (p.botLevel !== 'easy' && this.askWorker(seat)) return;
        this.playBot(seat, this.game.engine.bot(this.state, seat, p.botLevel ?? 'normal', this.botRng, this.now()));
      };
      if (this.opts.manual) {
        this.botTimers.set(seat, setTimeout(() => undefined, 0));
        queueMicrotask(run);
      } else {
        this.botTimers.set(seat, setTimeout(run, delay * (0.75 + Math.random() * 0.5)));
      }
    }
  }

  private playBot(seat: Seat, a: unknown): void {
    if (a === null) return; // asked again on the next change/tick
    const next = this.game.engine.apply(this.state, seat, a, this.now());
    if (next === null) {
      console.warn(`[${this.game.id}] bot for seat ${seat} returned an illegal action`, a);
      return;
    }
    this.set(next);
  }

  /** Let the game's worker think for `seat`. False if there is none (then the caller thinks right here). */
  private askWorker(seat: Seat): boolean {
    if (!this.game.botWorker || this.opts.manual || this.workerFailed || typeof Worker === 'undefined') return false;
    try {
      this.worker ??= this.game.botWorker();
    } catch {
      this.workerFailed = true;
      return false;
    }
    const w = this.worker;
    const id = ++this.askId;
    // Holds the seat's slot in botTimers so it is not asked twice; clearing it (restart, stop) drops the reply.
    const slot = setTimeout(() => undefined, 0);
    this.botTimers.set(seat, slot);
    const mine = () => !this.stopped && this.botTimers.get(seat) === slot;
    w.onerror = () => {
      this.workerFailed = true;
      this.worker?.terminate();
      this.worker = null;
      if (!mine()) return;
      this.botTimers.delete(seat);
      this.scheduleBots();
    };
    w.onmessage = (e: MessageEvent<BotReply>) => {
      if (e.data.id !== id || !mine()) return;
      this.botTimers.delete(seat);
      if (this.summary().toAct.includes(seat)) this.playBot(seat, e.data.action);
    };
    const req: BotRequest = { id, state: this.state, seat, level: this.players[seat]?.botLevel ?? 'normal', seed: this.botRng.int(0x7fffffff), now: this.now() };
    w.postMessage(req);
    return true;
  }

  stop(): void {
    this.stopped = true;
    this.worker?.terminate();
    this.worker = null;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.clearBots();
    this.onChange = null;
  }
}
