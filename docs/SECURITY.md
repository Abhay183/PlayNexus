# Security & operations

## Controls in place

| Concern | Control |
|---|---|
| Passwords | Argon2id; constant-time-ish login for unknown users; min 8 chars with letter + digit |
| Sessions | HS256 JWT in an `httpOnly`, `SameSite=Lax` cookie (`Secure` in prod) referencing a DB `AuthSession`; checked on every request; revoked on logout, password reset (all sessions) and password change (other sessions) |
| CSRF | State-changing requests must carry `x-playnexus-client: web`; cross-origin pages can't send it without a CORS preflight, which only allows `WEB_ORIGIN` |
| Authorization | Global guard; `@RequirePermission` with a code-defined role matrix; staff can't act on themselves or on equal/higher roles, nor grant a role at or above their own (enforced in `AdminService`) |
| Input | `ValidationPipe` with whitelist + forbid unknown fields on every DTO; slug/code regexes on params; Prisma parameterised queries (raw SQL uses tagged templates only) |
| Rate limits | 120 req/min default; stricter on auth, sessions, reports, uploads; per-socket token bucket |
| Uploads | 512 KB limit, PNG/JPEG/WebP verified by magic bytes, served with `nosniff` and a `default-src 'none'` CSP; SVG uploads are rejected |
| XSS | React escaping; JSON-LD escapes `<`; no user HTML rendering |
| Headers | Helmet on the API; nosniff/frame/referrer/permissions headers on the web |
| Enumeration | Forgot-password always returns the same message |
| Open redirects | `?next=` only accepts same-site relative paths |
| Anti-cheat | See ARCHITECTURE.md – server-timed sessions, plausibility limits, idempotent rewards, server-authoritative multiplayer |
| Social abuse | Blocking hides each user from the other (profile 404, search, requests, follows, messages) and removes friendship/follows/pending requests; messages honour the recipient's “who can message me” setting on every send; one report per target per day; rate limits on requests, reports, invites and messages (20 per 30 s) |
| Audit | `AuditLog` for registration, failed logins, password changes/resets and admin actions |
| Secrets | Only `.env` (git-ignored); frontend only receives `NEXT_PUBLIC_*` non-secrets |

## Privacy / regulatory notes

* Personal data: email, IP + user agent on sessions, gameplay history. Under GDPR-like regimes you need a lawful basis, a privacy notice (draft at `/privacy` – **needs legal review**), and processes for access/erasure requests.
* Children: if the audience includes minors, review COPPA (US) / age-of-consent rules before launch.
* Direct messages are stored in plain text in Postgres and are readable by anyone with database access; they are not end-to-end encrypted. Say so in the privacy notice. There is no self-service data export or account deletion yet – both are needed before a GDPR-regulated launch.
* Moderators can't read private messages through the admin panel; reports carry the reporter's own description.
* No payments are processed (no PCI DSS scope). No health data (no HIPAA scope).

## Backups & recovery

* **Managed Postgres:** enable the provider's backups / point-in-time restore if included in the free tier (verify); otherwise schedule logical backups.
* **Logical backup (works anywhere):**
  ```bash
  pg_dump "$DATABASE_URL" -Fc -f playnexus-$(date +%F).dump        # backup
  pg_restore --clean --no-owner -d "$DATABASE_URL" playnexus-YYYY-MM-DD.dump   # restore
  ```
  Keep at least 7 daily copies off the database host, and **test a restore** into a scratch database monthly.
* After a restore, run `pnpm --filter api prisma:deploy` to make sure migrations are current.

## Monitoring (free)

* `GET /api/health` checks DB connectivity – point any free uptime monitor at it.
* API logs go to stdout (unexpected errors include stack traces in logs, never in responses).
* Watch for spikes in `GameSession.status = REJECTED` (cheating attempts or mis-tuned limits) and `auth.login_failed` audit rows.

## Before production

- [ ] Rotate `JWT_SECRET`, change the seeded admin password
- [ ] `COOKIE_SECURE=true`, HTTPS everywhere, correct `WEB_ORIGIN`
- [ ] Legal review of privacy policy and terms
- [ ] Run `pnpm audit` and update dependencies
- [ ] Load-test the API on the chosen free tier to learn its real limits
