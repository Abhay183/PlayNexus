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
  get smtpUrl() { return process.env.SMTP_URL || null; },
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
