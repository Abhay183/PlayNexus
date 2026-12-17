import { test } from "node:test";
import assert from "node:assert/strict";
import { cacheSession, forgetSession, forgetUser, getCachedSession, type CachedSession } from "../src/common/session-cache";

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
