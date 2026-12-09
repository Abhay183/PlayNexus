# PlayNexus

**Play More. Compete Harder. Become Legendary.**

PlayNexus is a free-to-play browser gaming platform: a database-driven game library, a reusable game launcher, original playable games, accounts with XP/levels/achievements, server-verified leaderboards and real-time multiplayer. It is built entirely on free, open-source technology. No paid service is required to run it.

> **Status:** Phases 1–4 of the roadmap are implemented and tested locally; Phases 5–7 are partially done. See [docs/ROADMAP.md](docs/ROADMAP.md) for exactly what is and isn't built yet.

## What's inside

| Area | Highlights |
|---|---|
| **Games** | 14 original, fully playable canvas games (racing, shooter, runner, arcade, puzzle, sports, board). Procedural art and synthesised audio – no third-party assets. |
| **Launcher** | Code-split loading, instructions, difficulty, pause/resume (Esc/P, auto-pause on tab switch), restart, mute, fullscreen, on-screen touch controls, game-over screen, personal bests, score submission. |
| **Discovery** | Search (title + description), category/type/difficulty filters, 5 sort orders, pagination, category landing pages, trending (real 7-day sessions), new, similar games, personalised recommendations. |
| **Accounts** | Email/username login, Argon2id hashing, DB-backed revocable sessions (httpOnly cookie), password reset & email verification (SMTP optional), profile, avatar upload, privacy settings. |
| **Progression** | Server-computed XP & levels, 15 achievements, daily login rewards + streaks, daily challenges, reward history, per-day XP cap. |
| **Leaderboards** | Global XP (all-time/monthly/weekly/daily), per-game best scores by period, friends board; computed from stored records with caching. |
| **Multiplayer** | Socket.IO with server-authoritative engines, public/private rooms, room codes, quick-match queue, rematch (seats rotate), resign, reconnection with 30 s grace + forfeit, match history. Tic-Tac-Toe live now; engine interface ready for Chess/Ludo/Carrom. |
| **Security** | RBAC (5 roles), CSRF header check + SameSite cookies, rate limiting (HTTP + per-socket), validation on every DTO, magic-byte upload sniffing, Helmet, audit log, no secrets in the frontend. |

## Tech stack

- **Web:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · TanStack Query · Zustand-ready · lucide-react · socket.io-client
- **API:** NestJS 11 · Prisma 6 · PostgreSQL 16 · Socket.IO · argon2 · class-validator
- **Games:** TypeScript + Canvas 2D on a small shared engine (`apps/web/src/games/engine`)
- **Infra:** pnpm workspaces · Docker / Docker Compose

```
apps/
  api/            NestJS modular monolith (auth, games, sessions, progression, leaderboards,
                  users, media, notifications, multiplayer, community, admin) + Prisma schema/migrations/seed
  web/            Next.js app (pages, components, launcher) and src/games/* (game modules + meta.json)
docs/             Architecture, deployment, adding games, security & operations, roadmap
docker-compose.yml
```

## Quick start (local, ₹0)

Prerequisites: Node.js ≥ 20.12, pnpm 9 (`corepack enable`), Docker.

```bash
pnpm install
pnpm db:up                                   # Postgres 16 on localhost:5433
cp apps/api/.env.example apps/api/.env       # then set JWT_SECRET (see the comment in the file)
cp apps/web/.env.example apps/web/.env.local
pnpm db:migrate                              # apply Prisma migrations
pnpm db:seed                                 # categories, games, achievements, super admin
pnpm dev:api                                 # http://localhost:4000/api/health
pnpm dev:web                                 # http://localhost:3000
```

The seed creates a **super admin** from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`. Change that password right after first login.

Without `SMTP_URL`, password-reset and verification emails are **printed to the API console** (development only).

## Scripts

| Command | What it does |
|---|---|
| `pnpm dev:api` / `pnpm dev:web` | Run API / web in watch mode |
| `pnpm db:migrate` / `pnpm db:seed` | Prisma migrations / idempotent seed (safe to re-run; never overwrites real counters or admin edits) |
| `pnpm test` | API unit tests (score validation, levels, multiplayer engine, uploads, RBAC, periods) |
| `pnpm build` | Production build of both apps |
| `docker compose --profile full up -d --build` | Full stack in containers (migrations run on start) |
| `docker compose exec api npx tsx prisma/seed.ts` | Seed the database from inside the API container |
| `docker compose --profile full down` | Stop the containers (data is kept in the `playnexus_pgdata` volume) |

## Environment variables

**API (`apps/api/.env`)**

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | ✓ | PostgreSQL connection string |
| `JWT_SECRET` | ✓ | ≥ 32 random chars; signs session & socket tokens |
| `WEB_ORIGIN` | ✓ | Browser origin(s) of the web app, comma-separated (CORS + Socket.IO) |
| `PORT` | | Default `4000` |
| `COOKIE_SECURE` | | `true` in production (HTTPS) |
| `SMTP_URL` | | Optional SMTP URL for emails; unset = log to console |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | | Super-admin created by the seed |
| `SEED_OVERWRITE_GAMES` | `false` | `true` makes the seed resync titles, descriptions, limits, thumbnails and categories from `meta.json`, **overwriting admin edits** |

**Web (`apps/web/.env.local`)**

| Variable | Description |
|---|---|
| `API_INTERNAL_URL` | Server-side URL of the API (rewrites + server components) |
| `NEXT_PUBLIC_SOCKET_URL` | Public URL the browser uses for Socket.IO |
| `NEXT_PUBLIC_SITE_URL` | Canonical site URL (SEO, sitemap) |
| `NEXT_PUBLIC_CONTACT_EMAIL` | Optional address shown on the Contact page |

Only `NEXT_PUBLIC_*` values reach the browser; none of them are secrets.

## Documentation

- [Architecture](docs/ARCHITECTURE.md) – modules, data flow, anti-cheat model, scaling limits
- [Adding a game](docs/ADDING_GAMES.md) – the game contract and checklist
- [Deployment on free tiers](docs/DEPLOYMENT.md) – options, verification checklist, limits
- [Security & operations](docs/SECURITY.md) – controls, backups, recovery, incident basics
- [Roadmap & status](docs/ROADMAP.md)
