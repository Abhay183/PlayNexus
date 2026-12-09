# Architecture

## Shape: modular monolith

Two deployables plus a database:

```
Browser ──HTTP──▶ Next.js (web)  ──rewrite /api/*──▶ NestJS API ──▶ PostgreSQL
   │                                                    ▲
   └──────────── Socket.IO (direct, token auth) ────────┘
```

* **Web** renders public pages on the server (SEO: catalogue, game pages, categories, profiles) and personal pages on the client with TanStack Query.
* `/api/*` is proxied by Next.js rewrites, so the **session cookie is first-party** (no third-party-cookie problems, simple CSRF story).
* **Socket.IO** connects straight to the API. The browser first calls `POST /api/auth/socket-token` (cookie-authenticated) to get a 2-minute token, which it sends in the handshake. A new token is fetched on every reconnect.

### API modules (`apps/api/src`)

| Module | Responsibility |
|---|---|
| `auth` | register/login/logout, sessions, password reset, email verification, socket tokens |
| `games` | catalogue, search/filter/sort, home collections, similar/recommended, favorites, reviews, game reports |
| `sessions` | start/finish single-player runs, **score validation**, history, personal bests |
| `progression` | XP, levels, streaks, daily rewards, daily challenges, achievements |
| `leaderboards` | global/period/game/friends rankings (SQL aggregates + 30 s in-process cache) |
| `users` | public profiles, profile/privacy settings, username, avatar, dashboard aggregates |
| `media` | small images stored in Postgres (survives ephemeral free-tier disks) with magic-byte validation |
| `notifications` | in-app notifications (+ realtime push), per-type preferences |
| `multiplayer` | live rooms, matchmaking queue, server-authoritative engines, match persistence |
| `community` | public activity feed for the homepage |
| `social` | friends (requests, accept/decline, crossed requests auto-accept), follow, block (severs all ties both ways), user reports, direct messages with realtime push, friend invites to multiplayer rooms |
| `admin` | staff panel API: analytics, game/category management, user moderation and roles, report queue, announcements, audit log |
| `common` | config, global auth guard + RBAC, CSRF middleware, exception filter, audit log, cache, mailer |

Realtime: signed-in web clients keep one Socket.IO connection (`RealtimeBridge` in the header). It drives presence (“online”), and server pushes for `notification` and `message:new` refresh badges immediately; polling every 2 minutes is the fallback.

Cross-cutting: a global `AuthGuard` resolves the session cookie on every request (DB lookup, so logout/ban is immediate) and enforces `@RequireAuth()` / `@RequirePermission()`. `HttpThrottlerGuard` rate-limits HTTP routes; sockets have their own token bucket.

### Web (`apps/web/src`)

* `app/` – routes. `(auth)` and `(account)` are route groups; the account group gates on the session client-side (the API enforces auth regardless).
* `components/launcher` – the reusable **game launcher** (client-only).
* `games/` – game modules. `registry.ts` maps `Game.moduleKey` → dynamic import, so each game is its own chunk.
* `lib/` – API client (adds CSRF header, forwards cookies server-side), hooks, socket singleton.

## Game integration contract

`games/types.ts` defines `GameModule.create(ctx) → GameInstance { start, pause, resume, restart, destroy }`. The launcher owns all chrome; games only render gameplay and call `ctx.reportScore()` / `ctx.gameOver()`. Most games use `engine/canvas-game.ts` (fixed virtual resolution, DPR scaling, letterboxing, RAF loop, input mapping). See [ADDING_GAMES.md](ADDING_GAMES.md).

Each game's `meta.json` is the single source of truth for both the launcher (touch controls, aspect) and the database (title, descriptions, controls, categories, anti-cheat rules); the seed upserts it.

## Anti-cheat model (be precise about what it does)

Single-player games run on the player's device, so **no browser game can make forged scores impossible**. What the server does guarantee:

1. A score can only be attached to a session the server started (server timestamp).
2. Each session is submitted once (atomic `STARTED → COMPLETED/REJECTED` transition).
3. Elapsed time is measured by the server; scores must satisfy `minSessionSec`, `maxScore` and `score ≤ maxScorePerSecond × seconds + 50`.
4. XP, levels, achievements and challenge rewards are computed only on the server; reward grants are idempotent (`XpEvent` unique on `(user, reason, refKey)`), and game-run XP is capped per day.
5. Guest sessions count plays but never enter leaderboards or progression.

Rejected runs are stored with a reason (visible to admins/audits). The per-game limits in `meta.json` are estimates and should be tuned from real score distributions.

**Multiplayer** is fully server-authoritative: clients send intents (`game:move`), the engine validates turn, legality and outcome, and only the server writes results.

## Data model

See `apps/api/prisma/schema.prisma` (commented). Notes:

* Roles are an enum + a code-defined permission matrix (`common/permissions.ts`) – simpler to audit than role/permission tables for a fixed role set.
* `UserStats` is the aggregated "UserXP" entity; `XpEvent` is the reward history and idempotency ledger.
* Leaderboards are derived from `GameScore` / `XpEvent` / `UserStats`; there is no duplicated leaderboard table.
* Friendships are stored in both directions for simple queries.

## Scaling limits & next steps

| Limit today | When it matters | Next step |
|---|---|---|
| Live multiplayer state is in API memory | More than one API instance, or restarts mid-match (open matches are marked `ABORTED` on boot) | Socket.IO Redis adapter + room state in Redis |
| In-process TTL cache | Multiple API instances | Redis (only when infrastructure permits) |
| Sorting "trending" in memory | Catalogue of many thousands of games | Materialised 7-day counts updated by a scheduled job |
| Images in Postgres (≤ 512 KB each) | Large media volumes | Object storage (e.g. an S3-compatible free tier) behind the same `/api/media/:id` URL |
