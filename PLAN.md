# Board Games: plan and architecture

A single web app of classic board games. Every game supports **vs computer** (bots: easy / normal / hard),
**pass & play** on one device, and **online** peer-to-peer (up to the game's player count).

Vite + TypeScript, Canvas 2D + a DOM action bar, no framework. PeerJS for online play. The shell, net layer, chat/voice,
dialogs, synth and service worker come from the author's Card Games (`../card games`), which came from Notebook Games.

**Look: per-game themes.** Each game has its own style (a wooden table and board for Chess, a bright painted board for Ludo,
a polished plywood board for Carrom, and so on). The board kit (`src/board/`) gives shared drawing (dice, pawns, discs, plates,
pills, highlights) that takes colours from a `Theme`, so the games still feel like one collection.

## Games

| id | Game | Players | Notes |
|---|---|---|---|
| `snakes-ladders` | Snakes & Ladders (REFERENCE implementation) | 2–6 | classic board + seeded random boards |
| `ludo` | Ludo | 2–4 | every house rule configurable by the host |
| `chess` | Chess | 2 | own alpha-beta engine in TS, clocks optional |
| `checkers` | Checkers / Draughts | 2 | English 8×8 and International 10×10 |
| `reversi` | Reversi | 2 | |
| `connect-four` | Four in a Row | 2 | |
| `carrom` | Carrom | 2 / 4 (teams) | deterministic physics, flick to strike |
| `pachisi` | Pachisi | 2–4 | cross board, cowrie shells |
| `chinese-checkers` | Chinese Checkers | 2, 3, 4, 6 | star board |
| `tycoon` | Tycoon (original property-trading game) | 2–6 | original board, names and cards |
| `backgammon` | Backgammon | 2 | doubling cube optional |

Build order: Snakes & Ladders (reference) → Ludo → Chess, Checkers, Reversi, Four in a Row → Carrom, Pachisi, Chinese Checkers → Tycoon, Backgammon.

## Architecture

```
src/games/types.ts      THE GAME CONTRACT (read this first). GameDef = engine + view + settings + UI.
src/games/registry.ts   auto-discovers src/games/<id>/index.ts (never edit it to add a game).
src/games/rng.ts        seeded RNG + shuffle (keep the rng state in your game state). All dice rolls use it.
src/games/util.ts       validation helpers for parseAction / parseView / settings.parse.
src/games/<id>/         one folder per game: index.ts (GameDef), engine.ts, bot.ts, ui.ts (+ board.ts / theme for the art).
src/board/              THE BOARD KIT (see its index.ts header): BoardTable (canvas + action bar), TableCanvas (static layer),
                        Theme, dice (drawDie, rolling animation), pieces (pawn, disc, stone), seat plates, pills, highlights,
                        Motion (pieces glide, hop along a path of squares), grid hit-testing, seat colours.
src/shell/*             runner (MatchRunner), match screen, online room, home/game pages. src/net/*: PeerJS.
tests/                  Vitest. tests/snakes-ladders.test.ts is the pattern for a game's tests.
```

### Online model
Host-authoritative. The host runs the engine in a `MatchRunner`. Guests send actions; the host validates them with
`parseAction` + `apply`, then sends each guest its view. Dice are rolled by the engine on the host with the seeded rng
(an action like `{ t: 'roll' }`), so nobody can cheat a roll. Bots run on the host. If a guest drops, a normal bot takes their seat.

### Pass & play
All human seats are local. Board games have no hidden information (`hiddenInfo: false`, except where noted), so there is no
"pass the device" curtain; the board turns to face nobody and the active seat is shown clearly.

## Writing a game (checklist for each game session)

1. Create `src/games/<id>/` with `index.ts` default-exporting a `GameDef` (copy the shape of `src/games/snakes-ladders/`).
2. **Engine** (`engine.ts`): pure and deterministic. No DOM, no `Math.random` (use `makeRng(state.rng)`), no `Date.now()` (use `now`).
   `apply` returns `null` for anything illegal, including acting out of turn. Never mutate the input state.
   Dice: roll inside `apply` with the state's rng; store the last roll in the state so the UI can animate it.
   Keep a `lastMove` (from, to, path of squares, captures) in the state/view so the UI can animate it.
3. **View**: usually the whole public state minus the rng. `parseView` must fully validate untrusted JSON (shape, ranges,
   array lengths) and return null otherwise. Views carry no clock: for countdowns include the limit plus a counter.
4. **summary(view)**: `toAct`, `scores`, `status` (one line: what just happened), `outcome` when over.
5. **Bots** (`bot.ts`): `easy` makes mistakes, `normal` plays sensibly, `hard` plays well. Bots must always return a legal
   action (or null to wait). Keep them fast (< 50 ms per move on a phone; search games use iterative deepening with a time/node cap).
6. **UI** (`ui.ts`): `new BoardTable(ctx.mount, { theme, background, draw })` gives the canvas and the action bar.
   Draw the board itself in the **static layer** (it never changes), pieces/highlights per frame. Animate moves with `Motion`
   (pieces hop square by square along `lastMove.path`), dice with the kit's roll animation. Tap/click a piece then a target
   (or drag where natural, e.g. Carrom's striker). Show legal targets when a piece is selected. Only call `ctx.act()` when `canAct`.
   Sounds (`src/shell/sfx.ts`): reuse `click`, `knock`, `claim`, `win`, `lose`, `error`, `turn`, `chip`; add `dice`, `hop`, `capture`,
   `slide` there if missing (kit task). Must work with touch and mouse, portrait and landscape, from 360 px wide: the board is the
   largest square that fits, player plates sit around/above/below it. Clean up listeners and timers in `destroy()`.
7. **Settings**: `defaults`, `parse` (clamp everything, never throw), `form` (use `segmented`/`toggle` from `src/ui/widgets.ts`;
   honour `disabled` for guests), `summary`. House rules are settings the host chooses.
8. **Icon**: inline SVG markup (viewBox 0 0 100 100), in the game's own theme colours. **order**: position on the shelf.
9. **Tests** (`tests/<id>.test.ts`): rules, illegal moves, edge cases of every house rule, `parseView` round-trip and rejection,
   full bot-vs-bot games for every player count via `MatchRunner` in `manual` mode, and hard beats easy where that is meaningful.
10. Do not edit shared files (`src/shell`, `src/net`, `src/board`, `src/games/types.ts`, `src/style.css`) unless the game
    truly cannot be built otherwise. If you must, keep the change small and generic and say so in your report.
    Game-specific CSS goes in the game folder (inject a `<style>` from `createUI`).
11. `npm test` and `npm run build` must pass.

## Performance rules (from Coil; keep these when adding art)

Budget: a mid-range phone must hold 60 fps while animating. Check with `?debug` in the URL (fps, worst frame gap, draw time).

- **Static layer**: anything that rarely changes (graph paper, board grid, track outlines, notebook desk) goes in the
  static layer of `TableCanvas` (BoardTable passes the theme background). It is baked into an offscreen canvas and only
  redrawn on resize or `pc.invalidateStatic()`. Per-frame `draw` should only paint what moves or changes.
- **Pixels**: DPR is capped at 2 (`MAX_DPR` in `src/board/canvas.ts`).
- **No layout reads in the frame**: the canvas size comes from the ResizeObserver; use `pc.w` / `pc.h`.
- **Only animate when needed**: call `pc.redraw()` after a change and `pc.animate(ms)` for short pen animations;
  do not run a permanent requestAnimationFrame loop.
- **No per-frame `shadowBlur`, `filter` or big gradients**, and no per-frame allocation in hot loops.
- **Network**: views are sent after every change; keep them small (a few KB). Large ones are chunked by the transport
  but still cost time on phones.

## Polish pass (started 2026-12-24)

Goal: AA polish, each game ready to become its own app. Reference: the Notebook Games repo (read only). Claude only, one game at a time.
Directions, families and order: `docs/art-direction.html`.

**Status** (2026-12-24): shared shell fixes done and live. Chess, Checkers, Ludo, Pachisi, Reversi, Four in a Row, Snakes & Ladders, Chinese Checkers, Backgammon, Carrom and Tycoon done: every game is polished.

| Game | State | Kit |
|---|---|---|
| Chess | polished: "The 1962 congress" | `src/kits/duel` |
| Checkers | polished: "The soda counter" | `src/kits/duel` |
| Ludo | polished: "Tin toy parade" | `src/kits/cross` |
| Pachisi | polished: "The stitched cloth" | `src/kits/cross` |
| Reversi | polished: "The poster press" | none |
| Four in a Row | polished: "The pier booth" | none |
| Snakes & Ladders | polished: "River to treetop" | none |
| Chinese Checkers | polished: "The star atlas" | none |
| Backgammon | polished: "The inlaid table" | none |
| Carrom | polished: "The Sunday club" | none |
| Tycoon | polished: "Solis Bay ferry map" | none |

### How a polished game is put together (copy Chess)

- `index.ts` imports the fonts (`@fontsource/<font>/latin-<weight>.css`) and `theme.css`; every rule is scoped by `html[data-game="<id>"]`
  or a prefix of the game's own (`ch-`). Colours come from overriding the shell's variables there.
- `hero.ts` (`renderHero`), `results.ts` (`renderResults`), `art.ts`, `sounds.ts`, `CREDITS.md`, `tips` (three, shown on the first match).
- `bot.worker.ts` + `botWorker`: normal and hard bots think off the page.
- `GameUI.settleMs()`: ms left of the last move's animation; the status, banner and results wait for it.
- Games import only their own folder, `src/board`, `src/ui`, `src/shell` and, for families, a kit in `src/kits/`. The duel kit has the page
  frame (cards, move sheet, bar) and `SquarePicker` (tap and drag). It has no colours: each game's theme supplies them.
- Checkers: the view carries `log` (moves in draughts notation) for the move list and the results. The board stays put in pass & play;
  only a single local player on Blue sees it turned. Cloth red is lighter than the red caps on purpose, and each side has its own print.
- Cross kit (Ludo, Pachisi): `CrossFrame` (seat cards at the board's corners, tray with throw, news and choices), `share`/`piles`
  (several pieces on a square), `nearest` (touch), `Stage` (plays rolls and walks one after another; feeds `settleMs`).
- Ludo: each colour is also an animal. Toys on the same square count as one choice (`choices` in `engine.ts`), so auto-move covers
  "a 6 with everyone in the yard". Its bots stay on the page: they only score up to four moves.
- Pachisi: each colour is also a sign (lotus, leaf, sun, moon). Waiting pieces rest on patches in the empty corners, not in the tiny centre.
  `CrossFrame.bank` shows the throws in hand; a throw with no move stays 2.4 s (`AUTO_PASS_DELAY_MS`) and has a Pass button. `best` in the
  view is the most squares thrown in one turn. Its bots stay on the page too.
- Reversi: white discs carry a dot. The numbers on open squares are how many discs they flip. `lead` in the view (Black minus White after
  each move) feeds the results chart. The normal bot now looks two moves ahead; the slow bot matches are in `tests/reversi-bots.test.ts`.
- Search bots: never pick at random between equal scores inside an alpha-beta loop. After a cut-off the score is only an upper bound, so an
  "equal" move may be much worse. Shuffle the moves first. This made Reversi's hard bot only as good as normal.
  Four in a Row had the same fault. To vary play, keep the window open by a margin so near-best scores are exact, then choose between those.
- A bot that searches until a deadline also needs a cap on positions: with fake timers in a test the clock never moves and the search never ends.
- Four in a Row: stars and moons, not red and yellow. The cabinet's front is a cached canvas laid over the falling token. A token drops on
  release, so a finger can slide to another column. Bot matches are in `tests/connect-four-bots.test.ts`.
- Snakes & Ladders: numbers are painted last, so nothing covers them. Players wait on a river strip under square 1. Moves queue up in
  `ui.ts` and play one after another; past 6 s behind, the board jumps to the present. `routes` and `rolls` in the view feed the results.
  Random boards: the least tangled of 60 tries.
- Chinese Checkers: a point with others still in it only counts as filled when more than half of it is yours; before, one marble could win a
  six-player game on turn 2. A seat with no move is skipped. Touch: a press snaps to the nearest usable hole (`REACH`), a magnifier shows it,
  and lifting makes the move. `best` (longest chain) and `counts` (moves) per seat are in the view.
- Backgammon: the hard bot judges positions with a small net (`net.ts`, weights in the generated `net.data.ts`) trained by self-play:
  `node tools/train-backgammon.mjs <minutes> [threads]` rewrites the weights. It looks at all 21 replies for its best few plays and beats the
  normal bot in about 84% of single games. The old hard bot was no better than normal. Bot tests are in `tests/backgammon-bots.test.ts`.
  No doubling in a single game: any win ends it. The view carries `lastPlay`, `race` (pips after each turn), `hits` and `log` (games).
  The screen queues rolls, moves and game ends; a move with several dice is sent step by step. Timers due together can fire in either
  order, so the end of one item must not overwrite what the next has already put on the table.
- Carrom: `settleShot` in `engine.ts` holds the rules; the bots judge their shots with it. Bot thinking is bounded by simulated steps
  (`STEP_BUDGET`), not by time, and the tests check that. Every device replays shots itself, so `physics.ts` may only use + - * / and
  `Math.sqrt` (sine and cosine are rounded), or browsers drift apart. `take.ts` films a shot once; `ui.ts` and the results play the film.
  Bots wait for `restUntil` (host clock), so tests must pass a `now` that moves on, or `Infinity`. A foul costs the pieces sunk with it plus one,
  or the side owes it (`owed`). With three players the order is 0, 1, 2, 1. Bot matches are in `tests/carrom-bots.test.ts`.
- Tycoon: 30 stops on a winding line (`ROUTE`, 5 x 6 upright, 6 x 5 on wide boards), own prices, rents and one deck of 20 postcards
  (`board.ts`). Bids are private: the view only says who has bid and your own bid. In pass & play each bid has its own hand-over screen
  (`auction` in `ui.ts`), and the 40 s bid clock restarts after every bid. Giving up is only allowed when the debt really cannot be raised.
  `botPauseMs(state)` in `GameEngine` is an optional pause that depends on what the last action has to show.
  Bots: who offers trades decides matches, so hard bots offer every 2 rounds and normal ones every 24. Without two-way swaps four hard
  bots never finished. Hard wins about 43% of four-player matches against three normal bots. Bot matches are in `tests/tycoon-bots.test.ts`.
- When the canvas layout changes, call `motion.clear()`, or pieces glide from their old places.

**Decisions** (2026-12-24): all directions kept as drawn; Tycoon gets a new ferry-route board with its own stops and prices;
Checkers draws after 40 moves by each side, and a move by a man resets the count; the offline cache bug is fixed in this repo only.

### Shared shell fixes (done)

From the reference (adapt, keep our `seatColor` hook and solo-game branch):
- `matchScreen.ts`: "Your turn" banner (1.5 s, removed once the player moves), tab title while hidden, vibration, `my-turn` pulse;
  `ViewSummary.quiet` and `lingerMs`; `GameDef.renderHero` / `renderResults`; `setActiveGame` (`html[data-game]`).
- `online.ts`: patch the lobby by section, so typing in chat keeps the phone keyboard and open selects stay open when pings arrive.
- `sfx.ts` volume plus `SampleBank`; volume slider; "2 players" instead of "2-2 players".
- Already the same as the reference: networking, runner, registry, canvas and its performance rules.

Found here:
- `sw.template.js` deletes every cache on the origin, so opening one collection removes the offline copies of the others
  (all collections have this line, so each repo needs the fix). Now a `bg-` prefix, deleting only `bg-*`. The old
  `cg-*` cache of this site is left alone because Card Games uses the same prefix.
- `cg.prefs.v1` and `cg.muted` are also Card Games' keys on the same origin. Move to `bg.*`, reading the old key once.
- The status line and results sheet do not wait for the last move's animation (Carrom shots, dice). Needs a "settled" signal from the UI.
- Canvas animations ignore reduced motion (only CSS honours it).
- Player names appear twice: shell strip and canvas plates. Start screens put the rules above the play buttons.
- Hard bots of Chess (1.2 s), Checkers (0.8 s), Reversi (0.55 s) and Four in a Row (0.5 s) block the page; move them to a Web Worker.
- The page background ends in a visible seam on scrolled start screens.

### Findings per game

Listed under "To fix along the way" in the direction page. Rule bugs: Checkers' no-progress draw counts single plies (40 = 20 each) and
quiet moves by men do not reset it (fixed: 40 by each side, and any move by a man resets); Tycoon's sealed bids had no hand-over screen in pass & play, and its board shape and prices matched
the commercial game (both fixed in its polish pass).

### What was checked (2026-12-24)

- 215 tests, type check, build. Move counts match published perft values for Chess (4 positions besides the start), Checkers 8x8 and
  10x10, Reversi; Four in a Row to depth 6. Backgammon's dice rule matched a brute-force check on 105,379 positions.
- Every game: start, play and results at 360x640, 740x360 and 1280x800 in headless Chromium; full matches vs bots, pass & play, and
  online between two browser contexts (moves were chosen by the bot code and submitted through the match screen). No console errors.
- Not checked: hand play by touch for whole matches, real phones, sound, frame rate, 3+ player online.
