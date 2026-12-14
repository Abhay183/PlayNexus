import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { AuthService, NO_PASSWORD } from "../src/auth/auth.service";
import { authUrl, decodeJwtPayload, exchangeCode, safeNext, usernameBase, verifyClaims } from "../src/auth/google";

const CFG = { clientId: "client-123.apps.googleusercontent.com", clientSecret: "secret", redirectUri: "http://localhost:3000/api/auth/google/callback" };
const now = 1_800_000_000;
const claims = (over: Record<string, unknown> = {}) => ({ iss: "https://accounts.google.com", aud: CFG.clientId, exp: now + 300, sub: "g-1", email: "Ana@Example.com", email_verified: true, name: "Ana María", ...over });
const jwtOf = (payload: object) => `x.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;

describe("google: id_token claims", () => {
  it("accepts a valid token and normalises the email", () => {
    assert.deepEqual(verifyClaims(claims(), CFG.clientId, now), { sub: "g-1", email: "ana@example.com", name: "Ana María" });
  });
  it("rejects wrong issuer, audience, expiry, missing sub and unverified email", () => {
    assert.throws(() => verifyClaims(claims({ iss: "https://evil.example" }), CFG.clientId, now), /issuer/);
    assert.throws(() => verifyClaims(claims({ aud: "other-client" }), CFG.clientId, now), /audience/);
    assert.throws(() => verifyClaims(claims({ exp: now - 3600 }), CFG.clientId, now), /expired/);
    assert.throws(() => verifyClaims(claims({ sub: "" }), CFG.clientId, now), /subject/);
    assert.throws(() => verifyClaims(claims({ email_verified: false }), CFG.clientId, now), /not verified/);
  });
  it("decodes the payload segment", () => {
    assert.equal(decodeJwtPayload(jwtOf({ a: 1 })).a, 1);
    assert.throws(() => decodeJwtPayload("nodots"), /Malformed/);
  });
});

describe("google: redirect safety", () => {
  it("allows only same-site relative paths", () => {
    assert.equal(safeNext("/league/new?team=x"), "/league/new?team=x");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", undefined, 42, "/login", "/register?next=/x"]) assert.equal(safeNext(bad), "/", String(bad));
  });
});

describe("google: authorization URL", () => {
  it("uses the code flow with S256 PKCE and our redirect URI", () => {
    const u = new URL(authUrl(CFG, "state-1", "verifier-1"));
    assert.equal(u.origin + u.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.equal(u.searchParams.get("response_type"), "code");
    assert.equal(u.searchParams.get("redirect_uri"), CFG.redirectUri);
    assert.equal(u.searchParams.get("state"), "state-1");
    assert.equal(u.searchParams.get("code_challenge_method"), "S256");
    assert.equal(u.searchParams.get("code_challenge"), createHash("sha256").update("verifier-1").digest("base64url"));
    assert.equal(u.searchParams.get("scope"), "openid email profile");
  });
});

describe("google: code exchange", () => {
  it("posts the code + verifier and returns the verified profile", async () => {
    let body = "";
    const fake = (async (_url: string, init: RequestInit) => { body = String(init.body); return new Response(JSON.stringify({ id_token: jwtOf(claims({ exp: Math.floor(Date.now() / 1000) + 300 })) }), { status: 200 }); }) as unknown as typeof fetch;
    const p = await exchangeCode(CFG, "code-1", "ver-1", fake);
    assert.equal(p.sub, "g-1");
    const sent = new URLSearchParams(body);
    assert.equal(sent.get("code"), "code-1"); assert.equal(sent.get("code_verifier"), "ver-1"); assert.equal(sent.get("grant_type"), "authorization_code");
  });
  it("fails on a non-200 response", async () => {
    const fake = (async () => new Response("{}", { status: 400 })) as unknown as typeof fetch;
    await assert.rejects(exchangeCode(CFG, "c", "v", fake), /400/);
  });
});

describe("google: usernames", () => {
  it("derives a valid username from the name or email", () => {
    assert.equal(usernameBase({ name: "Ana María", email: "a@x.com" }), "Ana_Maria");
    assert.equal(usernameBase({ name: null, email: "j.smith+games@x.com" }), "j_smith_games");
    assert.match(usernameBase({ name: "李", email: "li@x.com" }), /^[a-zA-Z0-9_]{3,20}$/);
  });
});

/* ------------------------------------------------------------ account linking */

type U = { id: string; email: string; username: string; passwordHash: string; googleSub: string | null; emailVerifiedAt: Date | null; status: string };
function fakeService(users: U[]) {
  const revoked: string[] = [];
  const prisma = {
    user: {
      findUnique: async ({ where }: { where: { googleSub?: string; email?: string } }) => users.find((u) => (where.googleSub ? u.googleSub === where.googleSub : u.email === where.email)) ?? null,
      findFirst: async ({ where }: { where: { username: { equals: string } } }) => users.find((u) => u.username.toLowerCase() === where.username.equals.toLowerCase()) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<U> }) => { const u = users.find((x) => x.id === where.id)!; Object.assign(u, data); return u; },
      create: async ({ data }: { data: U }) => { const u = { ...data, id: `u${users.length + 1}`, status: "ACTIVE" }; users.push(u); return u; },
    },
    authSession: {
      updateMany: async ({ where }: { where: { userId: string } }) => { revoked.push(where.userId); return { count: 1 }; },
      create: async () => ({ id: "s1" }),
    },
    $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
  };
  const jwt = { signAsync: async () => "token" };
  const audit = { record: async () => undefined };
  const svc = new AuthService(prisma as never, jwt as never, {} as never, audit as never);
  return { svc, users, revoked };
}
const G = { sub: "g-9", email: "sam@example.com", name: "Sam" };
const base = (over: Partial<U>): U => ({ id: "u1", email: "sam@example.com", username: "sam", passwordHash: "$argon2id$real", googleSub: null, emailVerifiedAt: new Date(), status: "ACTIVE", ...over });

describe("google: account linking", () => {
  it("links a verified account by email and keeps its password", async () => {
    const { svc, users, revoked } = fakeService([base({})]);
    await svc.loginWithGoogle(G, {});
    assert.equal(users[0].googleSub, "g-9"); assert.equal(users[0].passwordHash, "$argon2id$real"); assert.deepEqual(revoked, []);
  });
  it("clears the password and revokes sessions when the existing account's email was never verified", async () => {
    const { svc, users, revoked } = fakeService([base({ emailVerifiedAt: null })]);
    await svc.loginWithGoogle(G, {});
    assert.equal(users[0].passwordHash, NO_PASSWORD); assert.ok(users[0].emailVerifiedAt); assert.deepEqual(revoked, ["u1"]);
  });
  it("refuses an email already linked to another Google account", async () => {
    const { svc } = fakeService([base({ googleSub: "g-other" })]);
    await assert.rejects(svc.loginWithGoogle(G, {}), /different Google account/);
  });
  it("creates a new account with a free username and no usable password", async () => {
    const { svc, users } = fakeService([base({ email: "other@example.com", username: "Sam" })]);
    await svc.loginWithGoogle(G, {});
    const u = users[1];
    assert.equal(u.email, "sam@example.com"); assert.notEqual(u.username.toLowerCase(), "sam"); assert.match(u.username, /^Sam\d{3}$/);
    assert.equal(u.passwordHash, NO_PASSWORD); assert.equal(u.googleSub, "g-9");
  });
  it("blocks banned accounts", async () => {
    const { svc } = fakeService([base({ googleSub: "g-9", status: "BANNED" })]);
    await assert.rejects(svc.loginWithGoogle(G, {}), /banned/);
  });
});
