# PlayNexus – Roadmap & honest status

Status as of 2026‑12‑07. “Verified” means exercised end‑to‑end locally (curl, socket scripts or a headless
browser) – **not** load-tested, security-audited or deployed to production. Nothing here is production-ready
until it has been deployed to a staging environment and reviewed.

## Done and verified locally

| Area | What exists | How it was checked |
|---|---|---|
| Foundation | pnpm monorepo, Next.js web, NestJS API, Postgres + Prisma, Docker Compose, design tokens, nav (desktop, sidebar, mobile bottom bar) | `next build`, both Docker images build, lint 0 problems |
| Catalogue | 30 categories, search, filters, sorts, pagination, game details, reviews, favorites, reports, SEO (metadata, JSON‑LD, sitemap, robots) | Browser runs, curl |
| Games | 14 original, playable games (canvas + WebAudio, no third‑party assets) with start/pause/resume/restart, difficulty, keyboard + touch, sound toggle, fullscreen, instructions, personal best | Every game mounted headless with no JS errors; screenshots reviewed |
| Accounts | Email/password register & login, sessions in DB, email verification, forgot/reset password, change password, avatar upload, privacy settings | curl + browser e2e |
| Anti-cheat | Server-timed sessions, per-game score caps & rate limits, single-use session claim, rejected runs counted | curl (too fast, implausible rate, replay all rejected) + unit tests |
| Progression | XP & levels (idempotent, daily cap), 15 achievements, daily challenges, login reward & streaks | Unit tests + e2e run awarded XP |
| Leaderboards | Global/daily/weekly/monthly, per game, friends | curl |
| Dashboard | Real stats, 7‑day XP chart, history, favorites, achievements, notifications | Browser |
| Multiplayer | Tic‑Tac‑Toe: rooms + codes, quick match, server-authoritative moves, reconnect (30 s grace) & forfeit, rematch | Two-browser match; socket script (forged token, illegal moves, forfeit) |
| Social | Friends (request/accept/decline/cancel/remove, crossed requests auto-accept), follow, block, report player, direct messages (realtime, unread counts, privacy rules), invite friends to multiplayer rooms, presence, notification badges that update live | curl (28 cases incl. permission and block edge cases) + two-browser test: request → live bell → accept → live chat → room invite → match start → block disables chat; mobile overflow check |
| Admin panel | Overview analytics, games (edit, status, featured, categories, thumbnail, anti-cheat limits), users (suspend/ban, roles), reports queue, announcements, category copy, audit log. RBAC with rank checks | curl as super admin / moderator / player; browser test of each page and role; mobile overflow check |

## Not built yet (planned order)

1. **Tournaments** – single/double elimination and round robin, free entry only, brackets, results, champion achievement, admin management. *Schema exists; the `tournaments.manage` permission is reserved. Tournaments is intentionally hidden from navigation until it works.*
2. **More multiplayer engines** – Chess, Ludo, Carrom (the `TurnEngine` interface is ready).
3. **Weekly challenges**, match-history view on `/history`.
4. **More games** toward the 45 target (see `docs/ADDING_GAMES.md`).
5. **Google login** – only if it can stay free; needs an OAuth client the owner creates.
6. **Monetization hooks** – architecture placeholder only; no payment provider (none may be added without owner approval).

## Known limitations / risks

- Multiplayer state is in memory on one API instance. Horizontal scaling needs a shared adapter (e.g. Redis), which may not be free.
- Email sending needs `SMTP_URL`; without it, links are logged to the API console (dev only).
- Free-tier hosts may sleep idle services and change limits; see `docs/DEPLOYMENT.md` and verify current terms before deploying.
- Privacy policy and terms are drafts and need legal review (GDPR applies if EU players are accepted).
- Homepage and listing pages are cached for 30–60 s, so admin changes can take a minute or two to appear publicly.
- No automated browser test suite in the repo yet; the e2e scripts used so far were ad hoc.
- No self-service account deletion or data export yet (needed for GDPR); messages are not end-to-end encrypted.
