/**
 * Sign in with Google: OAuth 2.0 authorization-code flow with PKCE (no SDK, no extra dependency).
 *
 * The ID token is taken straight from Google's token endpoint over TLS, authenticated with our client
 * secret, so per OpenID Connect Core 3.1.3.7 its signature need not be re-checked; issuer, audience,
 * expiry and email_verified still are.
 */
import { createHash, randomBytes } from "crypto";
import { USERNAME_RE } from "./auth.dto";

export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

export interface GoogleConfig { clientId: string; clientSecret: string; redirectUri: string }
export interface GoogleProfile { sub: string; email: string; name: string | null }

export const randomToken = () => randomBytes(32).toString("base64url");
export const pkceChallenge = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

export function authUrl(cfg: GoogleConfig, state: string, verifier: string) {
  const q = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: pkceChallenge(verifier),
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return `${GOOGLE_AUTH_URL}?${q}`;
}

/** Only same-site relative paths are allowed after sign-in (no open redirect). */
export function safeNext(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || next.length > 300) return "/";
  if (/^\/(login|register)(\/|\?|$)/.test(next)) return "/";
  return next;
}

/** Exchange the code for tokens and return the verified identity. Throws on anything unexpected. */
/**
 * The parts of fetch used here, typed locally: the Vercel build type-checks against a global `Response`
 * without ok/status/json (same reason as scripts/lib/cricsheet/source.ts).
 */
interface TokenResponse { ok: boolean; status: number; json(): Promise<unknown> }
export type FetchLike = (url: string, init: { method: "POST"; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<unknown>;

export async function exchangeCode(cfg: GoogleConfig, code: string, verifier: string, fetchImpl: FetchLike = fetch as unknown as FetchLike): Promise<GoogleProfile> {
  const res = (await fetchImpl(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri, grant_type: "authorization_code", code_verifier: verifier }).toString(),
    signal: AbortSignal.timeout(10_000),
  })) as TokenResponse;
  if (!res.ok) throw new Error(`Google token endpoint returned ${res.status}`);
  const body = (await res.json()) as { id_token?: unknown };
  if (typeof body.id_token !== "string") throw new Error("No id_token in Google response");
  return verifyClaims(decodeJwtPayload(body.id_token), cfg.clientId);
}

export function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const part = jwt.split(".")[1];
  if (!part) throw new Error("Malformed id_token");
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
}

export function verifyClaims(c: Record<string, unknown>, clientId: string, nowSec = Math.floor(Date.now() / 1000)): GoogleProfile {
  if (!ISSUERS.has(String(c.iss))) throw new Error("Unexpected id_token issuer");
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(clientId)) throw new Error("id_token audience mismatch");
  if (typeof c.exp !== "number" || c.exp < nowSec - 60) throw new Error("id_token expired");
  if (typeof c.sub !== "string" || !c.sub) throw new Error("id_token has no subject");
  if (typeof c.email !== "string" || !c.email.includes("@")) throw new Error("Google account has no email");
  if (c.email_verified !== true && c.email_verified !== "true") throw new Error("Google email is not verified");
  return { sub: c.sub, email: c.email.trim().toLowerCase(), name: typeof c.name === "string" && c.name.trim() ? c.name.trim().slice(0, 60) : null };
}

/** A username candidate from the Google name or email: letters, digits and underscores, 3–20 chars. */
export function usernameBase(p: Pick<GoogleProfile, "email" | "name">): string {
  const raw = (p.name ?? p.email.split("@")[0]).normalize("NFKD").replace(/[̀-ͯ]/g, "");
  let base = raw.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 16);
  if (base.length < 3) base = `player_${base}`.slice(0, 16).replace(/_+$/, "");
  return USERNAME_RE.test(base) ? base : "player";
}
