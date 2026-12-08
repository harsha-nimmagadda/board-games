# Card Games: plan and architecture

A single web app of card games on a casino felt table. Every game supports **vs computer** (bots: easy / normal / hard),
**pass & play** on one device, and **online** peer-to-peer (2–6 players where the game allows). Solo games (Solitaire) only offer "Play".

Vite + TypeScript, Canvas 2D + a DOM action bar, no framework. PeerJS for online play. The shell, net layer, chat/voice,
dialogs, synth and service worker come from the author's Notebook Games (`../notebook games`).

## Games

| id | Game | Players | Notes |
|---|---|---|---|
| `go-fish` | Go Fish (REFERENCE implementation) | 2–6 | |
| `texas-holdem` | Texas Hold'em (no-limit, per-match chips) | 2–6 | side pots |
| `teen-patti` | Teen Patti | 2–6 | blind/seen, show, sideshow |
| `blackjack` | Blackjack vs dealer | 1–6 | |
| `indian-rummy` | Indian Rummy (13 cards) | 2–6 | pure sequence, jokers |
| `least-count` | Least Count | 2–6 | configurable house rules |
| `crazy-eights` | Crazy Eights (Uno-style action deck, original design) | 2–6 | custom deck |
| `hearts` | Hearts | 4 (3) | |
| `spades` | Spades | 4 (2 teams) | |
| `solitaire` | Klondike Solitaire | 1 | |
| `bluff` | Bluff (Cheat) | 3–6 | |

## Architecture

```
src/games/types.ts      THE GAME CONTRACT (read this first). GameDef = engine + view + settings + UI.
src/games/registry.ts   auto-discovers src/games/<id>/index.ts (never edit it to add a game).
src/games/rng.ts        seeded RNG + shuffle (keep the rng state in your game state).
src/games/util.ts       validation helpers for parseAction / parseView / settings.parse.
src/games/<id>/         one folder per game: index.ts (GameDef), engine.ts, bot.ts, ui.ts.
src/cards/deck.ts       Card = 'AS' | 'TD' | '7H' | 'X1' (joker): makeDeck/shuffledDeck/draw/removeCards/sortHand/rankOf/rankHigh/suitOf/parseCards.
src/cards/render.ts     drawCard (cached faces/backs), drawCustomCard + paintBlank (custom decks), drawPile, drawSlot, drawChips,
                        drawSeatPlate (name plate: active ring, badge, timer), pill, feltText, drawFelt, drawSuit.
src/cards/layout.ts     cardWidth, seatSpots (viewer at the bottom), fan (hand), row, hitCard/inCard/inRect.
src/cards/anim.ts       Motion: give each card a stable key and it glides to its new place (deals, plays, takes). keysFor().
src/cards/controls.ts   CardTable = felt TableCanvas + ActionBar (DOM buttons + optional bet slider under the table).
src/cards/colors.ts     seatColor(seat) accent per seat.
src/shell/*             runner (MatchRunner), match screen, online room, home/game pages. src/net/*: PeerJS.
tests/                  Vitest. tests/go-fish.test.ts is the pattern for a game's tests.
```

### Online model
Host-authoritative. The host runs the engine in a `MatchRunner`. Guests send actions; the host validates them with
`parseAction` + `apply`, then sends **each guest its own view** (`engine.view(state, seat)`), so hidden cards never leave the host.
Bots run on the host. If a guest drops mid-match, a normal bot takes their seat.

### Pass & play
All human seats are local. For `hiddenInfo` games (all card games except Solitaire) the shell shows a "Pass the device to X"
curtain whenever the seat that must act changes, and the UI is only ever given that seat's view.

## Writing a game (checklist for each game session)

1. Create `src/games/<id>/` with `index.ts` default-exporting a `GameDef` (copy the shape of `src/games/go-fish/`).
2. **Engine** (`engine.ts`): pure and deterministic. No DOM, no `Math.random` (use `makeRng(state.rng)`), no `Date.now()` (use `now`).
   `apply` returns `null` for anything illegal, including acting out of turn. Never mutate the input state.
   Use `src/cards/deck.ts` for standard cards. Keep the deck/draw pile in the state, never in the view.
3. **View**: strip everything the seat may not see: other hands become counts, the deck becomes a count, face-down cards become null.
   `view(s, null)` is the omniscient view used after the game ends. Reveal hands at showdown / round end in every view.
   `parseView` must fully validate untrusted JSON (shape, ranges, array lengths, `parseCards`) and return null otherwise.
   Views carry no clock: for countdowns include the limit plus a counter that changes when the timer restarts.
4. **summary(view)**: `toAct`, `scores` (chips / points shown in the player strip), `status` (one line: what just happened), `outcome` when over.
   Multi-round games: keep a `phase` ('play' | 'roundOver' | 'over'); the round-over phase shows the round result and waits for a
   `{ t: 'next' }` action from any human seat or a `tick` after ~4 s, so everyone sees the result.
5. **Bots** (`bot.ts`): `easy` makes mistakes, `normal` plays sensibly, `hard` plays well. Bots must always return a legal
   action (or null to wait). Bots may only use what their seat could know (`view(s, seat)`), never other hands or the deck order.
   Keep them fast (< 50 ms per move on a phone).
6. **UI** (`ui.ts`): `new CardTable(ctx.mount, draw)` gives the felt canvas and the action bar. Lay out with `seatSpots` (viewer at the
   bottom) and `fan`, draw with `drawCard` / `drawSeatPlate` / `drawChips`, animate with `Motion` + stable keys. Hit-test what you drew.
   Put actions in `table.bar.set([...])` (big buttons, slider for bets). Only call `ctx.act()` when `canAct`. Sounds: `deal`, `flip`,
   `shuffle`, `chip`, `chips`, `knock`, `claim`, `win`, `lose`, `error`, `click`, `turn`. Must work with touch and mouse, portrait and
   landscape, from 360 px wide. Keep the hand clear of the action bar (fan arc!). Clean up listeners and timers in `destroy()`.
7. **Settings**: `defaults`, `parse` (clamp everything, never throw), `form` (use `segmented`/`toggle` from `src/ui/widgets.ts`;
   honour `disabled` for guests), `summary`.
8. **Icon**: inline SVG markup (viewBox 0 0 100 100): white cards with dark outlines on transparent, gold/red accents. **order**: position on the shelf.
9. **Tests** (`tests/<id>.test.ts`): rules, scoring, illegal moves, view redaction (a seat's view JSON must not contain any card it may
   not see), `parseView` round-trip and rejection, and full bot-vs-bot games for every player count via `MatchRunner` in `manual` mode
   (see `tests/go-fish.test.ts`), and hard beats easy over many games where that is meaningful.
10. Do not edit shared files (`src/shell`, `src/net`, `src/cards`, `src/games/types.ts`, `src/style.css`) unless the game
    truly cannot be built otherwise. If you must, keep the change small and generic and say so in your report.
    Game-specific CSS goes in the game folder (inject a `<style>` from `createUI`).
11. `npm test` and `npm run build` must pass.

## Performance rules (from Coil; keep these when adding art)

Budget: a mid-range phone must hold 60 fps while animating. Check with `?debug` in the URL (fps, worst frame gap, draw time).

- **Static layer**: anything that rarely changes (graph paper, board grid, track outlines, notebook desk) goes in the
  static layer of `TableCanvas` (CardTable passes `drawFelt`). It is baked into an offscreen canvas and only
  redrawn on resize or `pc.invalidateStatic()`. Per-frame `draw` should only paint what moves or changes.
- **Pixels**: DPR is capped at 2 (`MAX_DPR` in `src/cards/canvas.ts`).
- **No layout reads in the frame**: the canvas size comes from the ResizeObserver; use `pc.w` / `pc.h`.
- **Only animate when needed**: call `pc.redraw()` after a change and `pc.animate(ms)` for short pen animations;
  do not run a permanent requestAnimationFrame loop.
- **No per-frame `shadowBlur`, `filter` or big gradients**, and no per-frame allocation in hot loops.
- **Network**: views are sent after every change; keep them small (a few KB). Large ones are chunked by the transport
  but still cost time on phones.
