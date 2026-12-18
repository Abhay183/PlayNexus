import { test } from "node:test";
import assert from "node:assert/strict";
import { cacheSession, forgetSession, forgetUser, getCachedSession, getStaleSession, SESSION_STALE_MS, SESSION_TTL_MS, type CachedSession } from "../src/common/session-cache";

const s = (userId: string): CachedSession => ({ userId, username: userId, role: "USER", status: "ACTIVE", revoked: false, expiresAt: Date.now() + 60_000, lastSeenAt: 0 });

test("unknown sessions are a cache miss, not a cached 'no session'", () => {
  assert.equal(getCachedSession("nope"), undefined);
  cacheSession("gone", null);
  assert.equal(getCachedSession("gone"), null);
});

test("forgetSession drops one session", () => {
  cacheSession("a1", s("alice"));
  forgetSession("a1");
  assert.equal(getCachedSession("a1"), undefined);
});

test("forgetUser drops every session of that user only", () => {
  cacheSession("b1", s("bob")); cacheSession("b2", s("bob")); cacheSession("c1", s("carol"));
  forgetUser("bob");
  assert.equal(getCachedSession("b1"), undefined);
  assert.equal(getCachedSession("b2"), undefined);
  assert.equal(getCachedSession("c1")?.userId, "carol");
});

test("stale-while-revalidate: past the TTL a session is served stale (never a 'no session'), until the stale limit", (t) => {
  const now = Date.now();
  t.mock.method(Date, "now", () => now);
  cacheSession("d1", s("dave"));
  cacheSession("d0", null);
  assert.equal(getCachedSession("d1")?.userId, "dave");
  assert.equal(getStaleSession("d1"), undefined, "fresh entries are not stale");
  t.mock.method(Date, "now", () => now + SESSION_TTL_MS + 1);
  assert.equal(getCachedSession("d1"), undefined);
  assert.equal(getStaleSession("d1")?.userId, "dave");
  assert.equal(getStaleSession("d0"), undefined, "a cached 'no session' is never served stale");
  forgetUser("dave");
  assert.equal(getStaleSession("d1"), undefined, "logout / ban clears the stale copy too");
  t.mock.method(Date, "now", () => now);
  cacheSession("d2", s("dave"));
  t.mock.method(Date, "now", () => now + SESSION_STALE_MS + 1);
  assert.equal(getStaleSession("d2"), undefined);
});
