/**
 * BOARD KIT (src/board/) — shared canvas layout, themes, dice, pieces, and animation helpers.
 *
 * Layout & Canvas:
 *   new BoardTable(ctx.mount, draw, { theme: WOOD | PAPER | PLAY, staticDraw })
 *     Creates a `TableCanvas` (`t.pc`) + bottom DOM `ActionBar` (`t.bar.set([...])`).
 *     `theme.bg` and `staticDraw` bake once per resize into an offscreen static layer (`t.pc.invalidateStatic()`).
 *     Per-frame `draw(ctx, w, h, now)` should only draw moving pieces, dice, and highlights.
 *   fitSquareGrid(w, h, n, margins?, pad?) -> SquareGrid { x, y, size, n, cell }
 *   cellRect(grid, col, row), cellCenter(grid, col, row), hitGrid(grid, pt), seatSpots(n, viewer, w, h)
 *
 * Themes & Colours (`theme.ts`, `colors.ts`):
 *   Themes: `WOOD` (warm walnut), `PAPER` (light cream), `PLAY` (bright pastel sky).
 *   Seat colours: `seatColor(seat)` (8-colour shell palette), `PIECE_COLORS` (red/green/yellow/blue with light/dark),
 *   `pieceColor(seat)` (6-colour classic shades), `resolveShade(color)`.
 *
 * Pieces, Dice & Labels (`pieces.ts`, `dice.ts`, `render.ts`):
 *   drawPawn(ctx, cx, cy, r, color, { selected, dim, stackCount })
 *   drawDisc(ctx, cx, cy, r, fill, rim, { selected, king, dim, rings })
 *   drawHighlight(ctx, x, y, w, h, 'target' | 'last' | 'select')
 *   drawDie(ctx, val, cx, cy, size, { color, pipColor, tilt, scale, highlight }), hitDie(cx, cy, size, pt)
 *   new DiceRoll(): call `.start(val, now)` then `.frame(now)` for a deterministic 600 ms tumble + bounce.
 *   drawSeatPlate(ctx, plate, cx, cy, scale, theme), pill(...), drawText(...), roundRect(...)
 *
 * Animation (`anim.ts`, `path.ts`):
 *   new Motion(): `motion.at(key, target, now)` glides smoothly; `motion.path(key, pts, msPerStep)` hops step-by-step.
 *   Call `motion.endFrame()` after drawing and `t.pc.animate(motion.remaining(now))` while `motion.busy(now)`.
 *
 * Performance: keep `draw()` free of `shadowBlur`, `filter`, and per-frame allocations; check `?debug` for fps.
 */
export * from './anim';
export * from './canvas';
export * from './colors';
export * from './controls';
export * from './dice';
export * from './grid';
export * from './layout';
export * from './path';
export * from './perf';
export * from './pieces';
export * from './render';
export * from './theme';
export * from './motion';
