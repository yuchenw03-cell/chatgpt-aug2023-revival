import { test } from "node:test";
import assert from "node:assert/strict";
import OpenAI from "openai";
import { classifyGenerationError } from "../server/errors.ts";
import { SandboxError } from "../server/docker-sandbox.ts";
import { capWindow } from "../server/chat-helpers.ts";

const ctx = { timedOut: false, aborted: false, executor: "docker" as const };
const apiError = (status: number, message: string) =>
  OpenAI.APIError.generate(status, { message }, message, new Headers());

test("a stopped Docker engine becomes one short sentence plus a start command in the details", () => {
  const raw =
    "Docker operation failed: failed to connect to the docker API at unix:///Users/x/.colima/july2023-revival/docker.sock; check if the path is correct and if the daemon is running: dial unix /Users/x/.colima/july2023-revival/docker.sock: connect: no such file or directory";
  const r = classifyGenerationError(new SandboxError(raw), ctx);
  assert.equal(r.code, "sandbox_unavailable");
  assert.doesNotMatch(r.error, /docker\.sock|\/Users\//);
  assert.match(r.detail!, /docker\.sock/);
  assert.match(r.detail!, /colima start -p july2023-revival/);
  // A deleted or misspelled Docker context is the same situation for the user.
  const missing = classifyGenerationError(
    new SandboxError(
      'Docker operation failed: Failed to initialize: unable to resolve docker endpoint: context "colima-x": context not found: open /Users/x/.docker/contexts/meta/abc/meta.json: no such file or directory'
    ),
    ctx
  );
  assert.equal(missing.code, "sandbox_unavailable");
});

test("2023 wording for rate limits, over-long input and network failures", () => {
  assert.deepEqual(
    [
      classifyGenerationError(apiError(429, "Rate limit reached"), ctx).error,
      classifyGenerationError(
        apiError(400, "This model's maximum context length is 128000 tokens"),
        ctx
      ).error,
      classifyGenerationError(
        new OpenAI.APIConnectionError({ message: "Connection error." }),
        ctx
      ).error,
      classifyGenerationError(
        new Error("The provider stream ended before completion."),
        ctx
      ).error,
    ],
    [
      "Too many requests in 1 hour. Try again later.",
      "The message you submitted was too long, please reload the conversation and submit something shorter.",
      "network error",
      "network error",
    ]
  );
});

test("other upstream failures hide the provider message but keep it as detail", () => {
  const r = classifyGenerationError(apiError(401, "Incorrect API key provided: sk-***"), ctx);
  assert.equal(r.code, "upstream");
  assert.match(r.error, /^Something went wrong\./);
  assert.match(r.detail!, /401/);
});

test("timeouts, user stops and busy sandboxes keep their own wording", () => {
  assert.equal(
    classifyGenerationError(new Error("x"), { ...ctx, timedOut: true, aborted: true }).code,
    "timeout"
  );
  assert.equal(
    classifyGenerationError(new Error("x"), { ...ctx, aborted: true }).error,
    "Generation stopped."
  );
  const busy = classifyGenerationError(
    new SandboxError("All 4 Python sessions are busy right now. Try again in a minute."),
    ctx
  );
  assert.equal(busy.code, "sandbox_busy");
  assert.match(busy.error, /busy right now/);
});

test("GPT-4 cap is a sliding window: the next slot opens when the oldest message ages out", () => {
  const cap = { messages: 3, windowMs: 3 * 3600_000 };
  const now = 100 * 3600_000;
  assert.deepEqual(capWindow([], cap, now), { allowed: true });
  assert.deepEqual(capWindow([now - 3000, now - 2000], cap, now), { allowed: true });
  const times = [now - 2 * 3600_000, now - 3600_000, now - 60_000];
  assert.deepEqual(capWindow(times, cap, now), {
    allowed: false,
    resetAt: now - 2 * 3600_000 + cap.windowMs,
  });
  // Messages older than the window no longer count.
  assert.deepEqual(capWindow([now - 4 * 3600_000, ...times.slice(1)], cap, now), {
    allowed: true,
  });
});
