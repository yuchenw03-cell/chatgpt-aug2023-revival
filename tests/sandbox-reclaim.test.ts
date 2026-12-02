import { test } from "node:test";
import assert from "node:assert/strict";
import { planReclaim } from "../server/docker-sandbox.ts";

const id = (n: number) => `revival-ci-0000000${n}-0000-0000-0000-000000000000`;
const now = 10_000_000;
const protect = 150_000;
const sandbox = (n: number, chat: string, idleMs: number) => ({
  id: id(n),
  chat,
  lastActive: now - idleMs,
});

test("at the cap the least recently used idle sandbox is reclaimed instead of failing", () => {
  const running = [
    sandbox(1, "a", 20 * 60_000),
    sandbox(2, "b", 60 * 60_000), // oldest
    sandbox(3, "c", 5 * 60_000),
    sandbox(4, "d", 10 * 60_000),
  ];
  assert.deepEqual(planReclaim(running, 4, "new", now, protect), {
    evict: [id(2)],
    ok: true,
  });
  // Below the cap nothing is touched.
  assert.deepEqual(planReclaim(running.slice(0, 3), 4, "new", now, protect), {
    evict: [],
    ok: true,
  });
});

test("sandboxes active inside the protection window or owned by the chat are never reclaimed", () => {
  const busy = [
    sandbox(1, "a", 10_000),
    sandbox(2, "b", 20_000),
    sandbox(3, "new", 60 * 60_000),
    sandbox(4, "d", 30_000),
  ];
  assert.deepEqual(planReclaim(busy, 4, "new", now, protect), {
    evict: [],
    ok: false,
  });
  // Over the cap (e.g. after lowering MAX_SANDBOXES) several are reclaimed.
  const many = [1, 2, 3, 4, 5].map((n) => sandbox(n, "c" + n, n * 600_000));
  assert.deepEqual(planReclaim(many, 3, "new", now, protect).evict, [
    id(5),
    id(4),
    id(3),
  ]);
});
