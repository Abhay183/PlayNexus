import { test } from "node:test";
import assert from "node:assert/strict";
import { TtlCache } from "../src/common/cache";

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("fresh hits do not reload", async () => {
  const c = new TtlCache(); let n = 0;
  await c.wrap("k", 1000, async () => ++n);
  assert.equal(await c.wrap("k", 1000, async () => ++n), 1);
});

test("concurrent misses share one load", async () => {
  const c = new TtlCache(); let n = 0;
  const load = async () => { n++; await tick(20); return n; };
  const [a, b, d] = await Promise.all([c.wrap("k", 1000, load), c.wrap("k", 1000, load), c.wrap("k", 1000, load)]);
  assert.deepEqual([a, b, d, n], [1, 1, 1, 1]);
});

test("stale value is served instantly while one background refresh runs", async () => {
  const c = new TtlCache(); let n = 0;
  await c.wrap("k", 10, async () => ++n);
  await tick(20);
  const t0 = Date.now();
  const v = await c.wrap("k", 10, async () => { await tick(50); return ++n; });
  assert.equal(v, 1);
  assert.ok(Date.now() - t0 < 30);
  await tick(70);
  assert.equal(await c.wrap("k", 10_000, async () => 99), 2);
});

test("failed background refresh keeps the stale value", async () => {
  const c = new TtlCache();
  await c.wrap("k", 10, async () => "old");
  await tick(20);
  assert.equal(await c.wrap("k", 10, async () => { throw new Error("db down"); }), "old");
  await tick(5);
  assert.equal(await c.wrap("k", 10, async () => "x"), "old");
});

test("invalidate drops the value and ignores a load already in flight", async () => {
  const c = new TtlCache();
  const slow = c.wrap("lb:1", 1000, async () => { await tick(30); return "before"; });
  c.invalidate("lb:");
  assert.equal(await slow, "before");
  assert.equal(await c.wrap("lb:1", 1000, async () => "after"), "after");
});
