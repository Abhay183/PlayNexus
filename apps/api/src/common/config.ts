/** Centralised, validated environment configuration. Fails fast on boot. */
function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable ${name}`);
  return v;
}

export const config = {
  get nodeEnv() { return process.env.NODE_ENV ?? "development"; },
  get isProd() { return process.env.NODE_ENV === "production"; },
  get port() { return Number(process.env.PORT ?? 4000); },
  get jwtSecret() {
    const s = required("JWT_SECRET");
    if (s.length < 32) throw new Error("JWT_SECRET must be at least 32 characters");
    return s;
  },
  get webOrigins() { return (process.env.WEB_ORIGIN ?? "http://localhost:3000").split(",").map((s) => s.trim()).filter(Boolean); },
  get cookieSecure() { return process.env.COOKIE_SECURE === "true"; },
  /**
   * Fast league balls (see LeagueService.actOnce): mid-match rows are kept in memory between balls and saved in the
   * background, so a ball is answered without waiting on the database. On by default;
   * LEAGUE_FAST_BALLS=false turns it off (tests that edit match rows directly do that).
   */
  get leagueFastBalls() {
    return process.env.LEAGUE_FAST_BALLS !== "false";
  },
  /**
   * Outgoing email (optional). Either SMTP_URL (smtps://user:pass@host:465) or SMTP_HOST + SMTP_PORT + SMTP_USER + SMTP_PASS.
   * Without either, emails are logged to the API console in development and skipped in production.
   */
  get smtp(): { url: string } | { host: string; port: number; secure: boolean; user?: string; pass?: string } | null {
    const url = process.env.SMTP_URL?.trim();
    if (url) return { url };
    const host = process.env.SMTP_HOST?.trim();
    if (!host) return null;
    const port = Number(process.env.SMTP_PORT || 587);
    const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE.trim() === "true" : port === 465;
    return { host, port, secure, user: process.env.SMTP_USER?.trim() || undefined, pass: process.env.SMTP_PASS || undefined };
  },
  /** Sender shown on every email, e.g. "PlayNexus <no-reply@yourdomain.com>". Must be an address your SMTP provider lets you send from. */
  get mailFrom() { return process.env.SMTP_FROM?.trim() || "PlayNexus <no-reply@playnexus.local>"; },
  /**
   * Whether accounts must confirm their email before playing online (multiplayer rooms, quick match, tournaments).
   * EMAIL_VERIFICATION_REQUIRED=true|false; defaults to on only when email can actually be sent, so nobody gets locked out.
   */
  get emailVerificationRequired() {
    const v = process.env.EMAIL_VERIFICATION_REQUIRED?.trim();
    if (v === "true" || v === "false") return v === "true" && !!config.smtp;
    return !!config.smtp;
  },
  /** Number of reverse proxies in front of the API (express "trust proxy"); req.ip must be the real client for rate limits. */
  get trustProxy() {
    const n = Number(process.env.TRUST_PROXY ?? 1);
    if (!Number.isInteger(n) || n < 0 || n > 5) throw new Error("TRUST_PROXY must be an integer 0-5");
    return n;
  },
  /**
   * Sign in with Google (optional). All three must be set, or the feature stays off and the button is hidden.
   * GOOGLE_REDIRECT_URI is the web domain's proxied callback, e.g. https://<app>.vercel.app/api/auth/google/callback,
   * so the session cookie is set first-party exactly like a password login.
   */
  get google() {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim();
    return clientId && clientSecret && redirectUri ? { clientId, clientSecret, redirectUri } : null;
  },
  sessionCookie: "pn_session",
  oauthCookie: "pn_oauth",
  sessionDays: 30,
  csrfHeader: "x-playnexus-client",
};

export function assertConfig() {
  void config.jwtSecret;
  void config.trustProxy;
  const g = config.google;
  if (g && !/^https?:\/\/[^/]+\/api\/auth\/google\/callback$/.test(g.redirectUri)) throw new Error("GOOGLE_REDIRECT_URI must end in /api/auth/google/callback");
  if (g && config.isProd && !g.redirectUri.startsWith("https://")) throw new Error("GOOGLE_REDIRECT_URI must use https in production");
  const port = process.env.SMTP_PORT?.trim();
  if (port && !(Number.isInteger(Number(port)) && Number(port) > 0 && Number(port) < 65536)) throw new Error("SMTP_PORT must be a port number");
  if (config.smtp && config.isProd && /@playnexus\.local>?$/.test(config.mailFrom)) console.warn("SMTP_FROM is not set: most providers reject mail from no-reply@playnexus.local");
  const db = required("DATABASE_URL");
  required("DIRECT_URL"); // prisma migrate; same as DATABASE_URL when no pooler is used
  // ALLOW_LOCAL_PROD=true only for the docker-compose "full" profile (production build against the local Postgres).
  if (config.isProd && process.env.ALLOW_LOCAL_PROD !== "true") {
    const local = /@(localhost|127\.0\.0\.1|db)(:|\/)/.test(db);
    if (local) throw new Error("DATABASE_URL points at a local database in production");
    if (!/sslmode=(require|verify-full|verify-ca)/.test(db)) throw new Error("DATABASE_URL must use sslmode=require in production");
    if (!config.cookieSecure) throw new Error("COOKIE_SECURE must be true in production (HTTPS)");
  }
}
