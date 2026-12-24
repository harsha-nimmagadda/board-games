/**
 * GAME CONTRACT. Every game lives in src/games/<id>/ and default-exports a GameDef from src/games/<id>/index.ts.
 * The registry (src/games/registry.ts) discovers games automatically: adding a game never touches shared files.
 *
 * Model: host-authoritative, turn-based (with optional timers).
 *  - The ENGINE is pure and deterministic: (state, seat, action, now) -> new state. No DOM, no Math.random
 *    (use the seeded rng in src/games/rng.ts and keep its seed in the state), no Date.now() (use `now`).
 *    It runs on the host (online) or locally (offline / pass-and-play). Guests never run it.
 *  - The VIEW is what one seat may see (hide the other fleet in Battleship, the word in Hangman...).
 *    view(state, null) is the full omniscient view (used for results and spectators).
 *    Views go over the wire as JSON and must be validated with parseView on arrival.
 *  - The UI renders a view and turns clicks into actions. It never mutates state.
 */
import type { BotLevel } from '../net/api';

export type { BotLevel };
export type Seat = number;

export interface PlayerInfo {
  seat: Seat;
  name: string;
  kind: 'human' | 'bot';
  botLevel?: BotLevel;
}

export interface Outcome {
  /** Winning seats (several = shared win). Empty = draw / nobody. */
  winners: Seat[];
  /** One line shown under the result title, e.g. "Blue wins 9 boxes to 7". */
  text?: string;
}

/** Cheap facts about a view that the shell needs (turn indicator, player strip, results, bots). */
export interface ViewSummary {
  /** Seats that may act right now. Empty while nobody can act (animation, round over...). */
  toAct: Seat[];
  /** Per-seat score shown in the player strip (index = seat). Omit if the game has no score. */
  scores?: (number | string)[];
  /** Short status line, e.g. "Red's turn", "Round 2 · letter K". */
  status?: string;
  /** True when acting is only housekeeping (e.g. "Next round"), so the shell skips its "Your turn!" alert. */
  quiet?: boolean;
  /**
   * Hidden-info pass & play: when the turn passes to another person on this device, keep showing the current
   * player's own view (input off) for this long before the "pass the device" screen, so they see their result.
   */
  lingerMs?: number;
  /** Non-null once the match is over. */
  outcome: Outcome | null;
}

/** Deterministic random source (see src/games/rng.ts). */
export interface Rng {
  next(): number; // [0, 1)
  int(n: number): number; // 0..n-1
}

export interface GameEngine<S, A, V, St> {
  /** New match. `seed` is random per match; `now` is ms (wall clock on the host). */
  init(players: PlayerInfo[], settings: St, seed: number, now: number): S;
  /** Validate an untrusted action from the wire (or the UI). */
  parseAction(x: unknown): A | null;
  /** Apply `seat`'s action. Return null if it is illegal (not their turn, bad move...). Must not mutate `s`. */
  apply(s: S, seat: Seat, a: A, now: number): S | null;
  /**
   * Optional: called ~5x per second by the host for timed games (round timers, turn timers, animations that
   * must finish before the next turn). Return a new state when something changed, or null.
   */
  tick?(s: S, now: number): S | null;
  /** What `seat` may see. `null` = everything. Must be JSON-serialisable. */
  view(s: S, seat: Seat | null): V;
  /** Validate an untrusted view from the wire. */
  parseView(x: unknown): V | null;
  summary(v: V): ViewSummary;
  /**
   * Bot move for `seat` (only called when seat is in summary.toAct). May use `rng` freely.
   * Return null to pass on this call (it will be asked again on the next tick).
   */
  bot(s: S, seat: Seat, level: BotLevel, rng: Rng, now: number): A | null;
  /** Thinking pause before a bot move, ms (default 600). */
  botDelayMs?: number;
  /** Instead of `botDelayMs`: a pause that depends on what the last action has to show (a long sail, a card to read). */
  botPauseMs?(s: S): number;
}

export interface UICtx<A, St> {
  /** Element the game renders into. It fills the play area below the shell's top bar; it is cleared on destroy. */
  mount: HTMLElement;
  players: PlayerInfo[];
  settings: St;
  /** Seats controlled on this device (online: just mine; pass-and-play: all humans; vs bots: the human). */
  localSeats: Seat[];
  /** Submit an action for the current viewer seat (shell routes it to the host / local engine). */
  act(a: A): void;
  /** Play a shared sound (see src/shell/sfx.ts). */
  sound(name: import('../shell/sfx').SfxName): void;
}

export interface GameUI<V> {
  /**
   * Render a view. The shell calls this after every state change (and when the device is passed on).
   * `viewer`: whose perspective `view` is (the local seat holding the device), or null for the omniscient view
   *   (match over, or a pass-and-play game without hidden info and nobody local to move).
   * `canAct`: whether the UI should accept input now; `act()` submits for `viewer`.
   */
  update(view: V, viewer: Seat | null, canAct: boolean): void;
  /**
   * Optional: ms until the last move has finished playing on screen (asked right after `update`). The shell holds the
   * status line, the player strip, the "Your turn!" banner and the results until then, so they never give a roll or
   * a shot away.
   */
  settleMs?(): number;
  /** Optional: keyboard shortcut handling etc. is the game's business; remove listeners here. */
  destroy(): void;
}

export interface SettingsDef<St> {
  defaults: St;
  /** Validate/clamp untrusted settings (from prefs or the wire). Never throws. */
  parse(x: unknown): St;
  /** Form for the lobby / local setup. `set` receives the full new settings. `disabled` for guests. */
  form(get: () => St, set: (s: St) => void, disabled: boolean): HTMLElement;
  /** One line, e.g. "5×5 grid". */
  summary(s: St): string;
}

export interface GameDef<S = any, A = any, V = any, St = any> {
  /** Folder name, lowercase-kebab. */
  id: string;
  name: string;
  /** One line for the home card. */
  blurb: string;
  /** How-to-play bullet points. */
  rules: string[];
  minPlayers: number;
  maxPlayers: number;
  /**
   * True if a seat must not see what other seats see (Battleship fleets, Hangman word, NPAT answers).
   * Pass-and-play then shows a "pass the device to X" screen between seats.
   */
  hiddenInfo: boolean;
  /** Order on the home screen (lower first). */
  order: number;
  /** Inline SVG markup (viewBox 0 0 100 100) drawn in pen style, for the home card. */
  icon: string;
  /**
   * Optional: the colour of `seat` in a match of `n` players, when the game has its own piece colours
   * (Ludo red/green/yellow/blue, Chess white/black). The shell uses it for the player strip and lobby dots.
   */
  seatColor?(seat: Seat, n: number): string;
  settings: SettingsDef<St>;
  engine: GameEngine<S, A, V, St>;
  createUI(ctx: UICtx<A, St>): GameUI<V>;
  /**
   * Optional title art for the game page (replaces the small icon): a hero panel in the game's own style.
   * Theme: import the game's own stylesheet from its index.ts and scope every rule under html[data-game="<id>"]
   * (see src/shell/theme.ts); the shell sets that attribute on the game page, lobby and match screens.
   */
  renderHero?(): HTMLElement;
  /** Optional custom results panel shown in the results dialog (match stats, final board, score sheet...). */
  renderResults?(ctx: ResultsCtx<V>): HTMLElement;
  /** Optional: up to three short tips shown over the first match (and again from the help button). */
  tips?: string[];
  /** Optional worker that runs normal and hard bots off the page's thread (see src/games/botWorker.ts). */
  botWorker?(): Worker;
}

export interface ResultsCtx<V> {
  /** Final view: omniscient for local games, the guest's own view online. */
  view: V;
  outcome: Outcome;
  players: PlayerInfo[];
  localSeats: Seat[];
}
