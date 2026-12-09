/**
 * Unit tests for the delivery state machine (no React / DOM).
 * The web app has no test runner, so these use Node's built-in runner via the API's tsx loader:
 *   cd apps/api && node --import tsx --test ../web/src/components/league/match/state/delivery-machine.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { batPhaseOf, DeliveryMachine, deliveryReducer, INITIAL_DELIVERY, TimerBag, type DeliveryEvent, type DeliveryState } from "./delivery-machine";

const run = (events: DeliveryEvent[], from: DeliveryState = INITIAL_DELIVERY) => events.reduce(deliveryReducer, from);

test("batting: full lifecycle back to READY, one completed delivery", () => {
  const m = new DeliveryMachine();
  const id = m.newId("bat");
  for (const e of [
    { type: "FACE", id }, { type: "RELEASED", id }, { type: "SWING", id, timing: 12 }, { type: "SUBMIT", id },
    { type: "SUBMIT_OK", id }, { type: "ANIM_DONE", id }, { type: "COMMITTED", id },
  ] as DeliveryEvent[]) assert.equal(m.send(e), true, e.type);
  assert.equal(m.state.phase, "READY");
  assert.equal(m.state.id, null);
  assert.equal(m.state.completed, 1);
});

test("bowling: READY → METER → SUBMITTING → OUTCOME → COMPLETE → READY", () => {
  const s = run([
    { type: "START_BOWL", id: "b1" }, { type: "LOCK", id: "b1", accuracy: 1.7 },
  ]);
  assert.equal(s.phase, "SUBMITTING");
  assert.equal(s.accuracy, 1, "accuracy is clamped to 0..1");
  const end = run([{ type: "SUBMIT_OK", id: "b1" }, { type: "ANIM_DONE", id: "b1" }, { type: "COMMITTED", id: "b1" }], s);
  assert.equal(end.phase, "READY");
  assert.equal(end.completed, 1);
});

test("repeated Space / clicks: a second FACE, START_BOWL or SWING is rejected (same state object)", () => {
  const m = new DeliveryMachine();
  assert.equal(m.send({ type: "FACE", id: "a" }), true);
  const s1 = m.state;
  assert.equal(m.send({ type: "FACE", id: "a" }), false);
  assert.equal(m.send({ type: "FACE", id: "b" }), false, "a new delivery can't start over an active one");
  assert.equal(m.send({ type: "START_BOWL", id: "c" }), false);
  assert.equal(m.send({ type: "BEGIN", id: "d" }), false);
  assert.equal(m.state, s1);
  assert.equal(m.send({ type: "SWING", id: "a", timing: -40 }), true);
  for (let i = 0; i < 20; i++) assert.equal(m.send({ type: "SWING", id: "a", timing: i }), false);
  assert.deepEqual(m.state.swing, { timing: -40, late: false });
  // The meter: one LOCK only.
  const b = run([{ type: "START_BOWL", id: "m" }]);
  const locked = deliveryReducer(b, { type: "LOCK", id: "m", accuracy: 0.5 });
  assert.equal(deliveryReducer(locked, { type: "LOCK", id: "m", accuracy: 0.9 }), locked);
});

test("late-swing timer vs manual swing race: whichever comes first wins, the other is ignored", () => {
  // manual first
  let s = run([{ type: "FACE", id: "x" }, { type: "RELEASED", id: "x" }, { type: "SWING", id: "x", timing: 5 }]);
  assert.equal(deliveryReducer(s, { type: "SWING", id: "x", timing: 120, late: true }), s);
  assert.deepEqual(s.swing, { timing: 5, late: false });
  // timer first
  s = run([{ type: "FACE", id: "y" }, { type: "RELEASED", id: "y" }, { type: "SWING", id: "y", timing: 120, late: true }]);
  assert.equal(deliveryReducer(s, { type: "SWING", id: "y", timing: 3 }), s);
  assert.deepEqual(s.swing, { timing: 120, late: true });
  // a timer left over from an earlier delivery never swings for the current one
  s = run([{ type: "FACE", id: "z" }]);
  assert.equal(deliveryReducer(s, { type: "SWING", id: "y", timing: 120, late: true }), s);
});

test("a swing during the run-up is accepted (timed as early); the release then no longer matters", () => {
  const s = run([{ type: "FACE", id: "r" }, { type: "SWING", id: "r", timing: -120 }]);
  assert.equal(s.phase, "BATTER_INTERACTION");
  assert.equal(deliveryReducer(s, { type: "RELEASED", id: "r" }), s);
});

test("can't start the next ball while the current one is unresolved", () => {
  const phases: DeliveryEvent[][] = [
    [{ type: "FACE", id: "p" }],
    [{ type: "FACE", id: "p" }, { type: "RELEASED", id: "p" }],
    [{ type: "FACE", id: "p" }, { type: "SWING", id: "p", timing: 0 }],
    [{ type: "FACE", id: "p" }, { type: "SWING", id: "p", timing: 0 }, { type: "SUBMIT", id: "p" }],
    [{ type: "FACE", id: "p" }, { type: "SWING", id: "p", timing: 0 }, { type: "SUBMIT", id: "p" }, { type: "SUBMIT_OK", id: "p" }],
    [{ type: "FACE", id: "p" }, { type: "SWING", id: "p", timing: 0 }, { type: "SUBMIT", id: "p" }, { type: "SUBMIT_OK", id: "p" }, { type: "ANIM_DONE", id: "p" }],
    [{ type: "START_BOWL", id: "p" }],
    [{ type: "START_BOWL", id: "p" }, { type: "LOCK", id: "p", accuracy: 0.5 }],
    [{ type: "BEGIN", id: "p" }],
  ];
  for (const evs of phases) {
    const s = run(evs);
    for (const start of [{ type: "FACE", id: "n" }, { type: "START_BOWL", id: "n" }, { type: "BEGIN", id: "n" }] as DeliveryEvent[]) {
      assert.equal(deliveryReducer(s, start), s, `${start.type} in ${s.phase}`);
    }
    assert.equal(batPhaseOf(s) === "ready", false);
  }
});

test("events out of order or for another delivery are ignored", () => {
  const s = run([{ type: "FACE", id: "o" }]);
  for (const e of [
    { type: "SUBMIT", id: "o" }, { type: "SUBMIT_OK", id: "o" }, { type: "ANIM_DONE", id: "o" }, { type: "COMMITTED", id: "o" },
    { type: "RELEASED", id: "other" }, { type: "SUBMIT_FAIL", id: "o" }, { type: "LOCK", id: "o", accuracy: 1 },
  ] as DeliveryEvent[]) assert.equal(deliveryReducer(s, e), s, e.type);
  assert.equal(deliveryReducer(INITIAL_DELIVERY, { type: "ANIM_DONE", id: "o" }), INITIAL_DELIVERY);
});

test("animation callback after unmount does nothing", () => {
  const m = new DeliveryMachine();
  let renders = 0;
  m.subscribe(() => renders++);
  m.send({ type: "FACE", id: "u" });
  m.send({ type: "SWING", id: "u", timing: 0 });
  m.send({ type: "SUBMIT", id: "u" });
  m.send({ type: "SUBMIT_OK", id: "u" });
  const before = renders;
  m.dispose();
  assert.equal(m.isActive("u"), false, "async flows see the delivery as gone");
  assert.equal(m.send({ type: "ANIM_DONE", id: "u" }), false);
  assert.equal(m.send({ type: "COMMITTED", id: "u" }), false);
  assert.equal(m.send({ type: "FACE", id: "v" }), false);
  assert.equal(renders, before, "no state updates after unmount");
});

test("StrictMode remount (dispose → revive) leaves a usable READY machine", () => {
  const m = new DeliveryMachine();
  m.send({ type: "START_BOWL", id: "s" });
  m.dispose();
  m.revive();
  assert.equal(m.state.phase, "READY");
  assert.equal(m.send({ type: "FACE", id: "t" }), true);
});

test("CANCEL abandons only unsent deliveries; a sent one always completes", () => {
  for (const evs of [[{ type: "FACE", id: "c" }], [{ type: "FACE", id: "c" }, { type: "RELEASED", id: "c" }], [{ type: "START_BOWL", id: "c" }]] as DeliveryEvent[][]) {
    assert.equal(run([...evs, { type: "CANCEL" }]).phase, "READY");
  }
  const sent = run([{ type: "START_BOWL", id: "c" }, { type: "LOCK", id: "c", accuracy: 0.4 }]);
  assert.equal(deliveryReducer(sent, { type: "CANCEL" }), sent);
  const anim = deliveryReducer(sent, { type: "SUBMIT_OK", id: "c" });
  assert.equal(deliveryReducer(anim, { type: "CANCEL" }), anim);
  // a CANCEL aimed at an earlier delivery doesn't touch the current one
  const cur = run([{ type: "FACE", id: "now" }]);
  assert.equal(deliveryReducer(cur, { type: "CANCEL", id: "old" }), cur);
});

test("failure returns to READY so the ball can be retried; RESYNC recovers from any phase", () => {
  const s = run([{ type: "FACE", id: "f" }, { type: "SWING", id: "f", timing: 1 }, { type: "SUBMIT", id: "f" }, { type: "SUBMIT_FAIL", id: "f" }]);
  assert.equal(s.phase, "READY");
  assert.equal(s.completed, 0);
  assert.equal(deliveryReducer(s, { type: "FACE", id: "g" }).phase, "BOWLER_RUNUP");
  const mid = run([{ type: "START_BOWL", id: "h" }, { type: "LOCK", id: "h", accuracy: 0 }, { type: "SUBMIT_OK", id: "h" }]);
  assert.equal(deliveryReducer(mid, { type: "RESYNC" }).phase, "READY");
});

test("batPhaseOf maps the machine onto the bat controls", () => {
  assert.equal(batPhaseOf(INITIAL_DELIVERY), "ready");
  assert.equal(batPhaseOf(run([{ type: "FACE", id: "q" }])), "incoming");
  assert.equal(batPhaseOf(run([{ type: "FACE", id: "q" }, { type: "RELEASED", id: "q" }])), "incoming");
  assert.equal(batPhaseOf(run([{ type: "FACE", id: "q" }, { type: "SWING", id: "q", timing: 0 }])), "sent");
  assert.equal(batPhaseOf(run([{ type: "START_BOWL", id: "q" }])), "sent");
});

test("delivery ids are unique", () => {
  const m = new DeliveryMachine();
  const ids = new Set(Array.from({ length: 500 }, () => m.newId()));
  assert.equal(ids.size, 500);
});

test("TimerBag: disposed timers never fire; waits after dispose never resolve", async () => {
  const bag = new TimerBag();
  let fired = 0;
  bag.set(() => fired++, 5);
  const id = bag.set(() => fired++, 5);
  bag.clear(id);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fired, 1);
  bag.set(() => fired++, 5);
  let resolved = false;
  void bag.wait(5).then(() => { resolved = true; });
  bag.dispose();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fired, 1, "callback after unmount suppressed");
  assert.equal(resolved, false);
  assert.equal(bag.set(() => fired++, 0), null, "no new timers after dispose");
  assert.equal(bag.size, 0);
});
