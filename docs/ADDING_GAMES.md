# Adding a game

1. Create `apps/web/src/games/<moduleKey>/index.ts` exporting `default` a `GameModule`.
   Most games use `canvasGame({ width, height, init, update, render, onKeyDown?, onPointerDown?, ... })` from `../engine/canvas-game`.
2. Add `apps/web/src/games/<moduleKey>/meta.json` (copy `snake/meta.json`):
   * `slug` (SEO URL), `title`, `shortDescription` (≤ 160 chars), `description`, `instructions`, `controls`
   * `categories` – existing category slugs, first is primary (see `apps/api/prisma/categories.ts`)
   * Anti-cheat: `scoreOrder`, `maxScore` (hard cap or `null`), `maxScorePerSecond` (generous upper bound for an expert), `minSessionSec`
   * `client`: `touchControls` (`none` | `dpad` | `dpad+action` | `leftright` | `leftright+action`), `hasDifficulty`, `aspect`
3. Add an original 640×360 thumbnail at `apps/web/public/games/<moduleKey>/thumb.svg` (or PNG/WebP).
4. Register the module in `apps/web/src/games/registry.ts` (loader + meta import).
5. Run `pnpm db:seed` – the game appears in the catalogue.
   Re-running the seed only creates new games and syncs code-owned fields (controls, module key, multiplayer flags) for existing ones; listing text, anti-cheat limits, thumbnails and categories that admins can edit are left alone. To push `meta.json` changes over admin edits, run it with `SEED_OVERWRITE_GAMES=true`.

## Rules for game code

* Call `ctx.reportScore(n)` whenever the score changes and `ctx.gameOver({ score, won? })` **exactly once**.
* `init()` must build a complete fresh state – `restart()` calls it.
* Don't draw start/pause/game-over screens; the launcher does that.
* Support keyboard **and** pointer/touch. The launcher's on-screen buttons dispatch `ArrowUp/Down/Left/Right` and `" "` key events.
* Use `ctx.difficulty` (`EASY | NORMAL | HARD`) when `hasDifficulty` is true.
* No external assets unless they are properly licensed and recorded in the repo; prefer procedural art and `ctx.sound`.

## Multiplayer games

1. Implement `TurnEngine` in `apps/api/src/multiplayer/engines/` (`init`, `parseMove`, `apply`, `outcome`, `currentSeat`, `view`) and register it in `engines/index.ts`. Add tests in `apps/api/test/engines.test.ts`.
   * `turnTimeMs` – optional per-turn clock; whoever still owes a move when it runs out forfeits (`endReason: "timeout"`).
   * `actingSeats(state)` – for simultaneous secret picks (Cricket Duel, Penalty Duel): the seats that haven't locked in. `view()` must never include a pending pick.
2. Set `"multiplayer": true` in `meta.json`. An online-only game also sets `"singlePlayer": false` and needs no `index.ts` or registry entry – `/play/<slug>` redirects to the lobby.
3. Add a board in `apps/web/src/components/multiplayer/boards/` (props: `BoardProps<View>`) and register it, with seat labels, rules and an optional side panel, in `components/multiplayer/game-ui.tsx`.
4. Run `pnpm db:seed`.

The server copy of the chess rules (`engines/chess-rules.ts`) must stay identical to `apps/web/src/games/chess/rules.ts`; a test fails if they drift.
