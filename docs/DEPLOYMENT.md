# Deploying PlayNexus: Neon (database) + Render (API) + Vercel (web)

```
browser ──HTTPS──> Vercel (Next.js, apps/web) ──/api/* rewrite──> Render (NestJS, apps/api) ──> Neon Postgres
   └────────── Socket.IO (wss, short-lived token) ──────────────────┘
```
The browser only calls the Vercel domain for REST (the session cookie stays first-party); Socket.IO connects to Render directly with a short-lived token.

## 1. Neon
1. Create a project (Postgres 16 or 17) and a database.
2. Dashboard -> **Connect** -> copy two strings:
   - **Pooled** (host contains `-pooler`) -> `DATABASE_URL`, and append `&pgbouncer=true&connect_timeout=15`.
   - **Direct** (pooling off) -> `DIRECT_URL`, append `&connect_timeout=15`.
   Both must contain `sslmode=require`.
3. Load the schema and data – pick ONE:
   - **Fresh database:** from `apps/api` with the Neon values in `.env`:
     `pnpm prisma:deploy` (migrations), `pnpm prisma:seed` (games + admin user), optional `pnpm import:cricsheet` (only needed to rebuild the league dataset; nothing on the site reads it).
   - **Copy the local data** (users, seasons, datasets, Cricsheet build data): Neon database must be empty, docker Postgres running:
     put the direct string in `NEON_DIRECT_URL` in `apps/api/.env`, then `sh scripts/copy-local-db-to-neon.sh`.
     It refuses a non-empty target and prints row counts local vs Neon.

## 2. Render (API)
- New -> Blueprint (uses `render.yaml`), or a Docker web service with Dockerfile `apps/api/Dockerfile`, context = repo root.
- Environment: `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `WEB_ORIGIN=https://<app>.vercel.app`, `COOKIE_SECURE=true`, `TRUST_PROXY=2`, `NODE_ENV=production`, optional `SMTP_URL`.
- Optional Google sign-in: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=https://<app>.vercel.app/api/auth/google/callback` (the **Vercel** domain: the callback goes through the web proxy so the session cookie is first-party). The same URI must be listed under "Authorized redirect URIs" on the Google OAuth client. Without all three the Google button is hidden.
- On every start the container runs `prisma migrate deploy` (via `DIRECT_URL`) and then the API. Health check: `/api/health`.
- In production the API refuses to start with a local database URL, without `sslmode=require`, or with `COOKIE_SECURE` not `true`.
- Free plan: the service sleeps after ~15 min idle; the first request then takes ~1 min. Neon free also suspends compute when idle (first query slower).

## 3. Vercel (web)
- Import the repo, **Root Directory = `apps/web`**, framework Next.js (pnpm workspace is detected).
- Environment: `API_INTERNAL_URL=https://<api>.onrender.com`, `NEXT_PUBLIC_SOCKET_URL=https://<api>.onrender.com`, `NEXT_PUBLIC_SITE_URL=https://<app>.vercel.app`.
- Redeploy after changing `NEXT_PUBLIC_*` (they are baked in at build time).

## 4. After the first deploy – check
- `https://<api>.onrender.com/api/health` -> `{"status":"ok"}`.
- Sign up / log in on the Vercel URL, play a game, open a multiplayer room (Socket.IO).
- **Rate limiting / client IP:** confirm the API sees real client IPs (e.g. two different networks are not rate-limited together). If all users share one IP, adjust `TRUST_PROXY` (1–3) – this depends on the headers Vercel and Render add and has not been verified yet.
- Change the seeded admin password immediately.

## Local development
`docker compose up -d db` and keep the local URLs in `apps/api/.env`. The DB-backed tests use `TEST_DATABASE_URL` and refuse any non-local database, so `pnpm --filter api test` never writes to Neon.
