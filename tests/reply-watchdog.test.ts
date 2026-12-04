import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fixtureProvider } from "./fixture-provider.ts";
import { planReclaim } from "../server/docker-sandbox.ts";

test(
  "a reply that keeps streaming is not cut off at EXECUTION_TIMEOUT_MS",
  { timeout: 40000 },
  async () => {
    const fixture = fixtureProvider();
    await new Promise<void>((r) => fixture.server.listen(3242, "127.0.0.1", r));
    const data = await mkdtemp(path.join(tmpdir(), "revival-watchdog-"));
    const child = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
      env: {
        ...process.env,
        NODE_ENV: "production",
        OPENAI_API_KEY: "TEST_FIXTURE_ONLY",
        OPENAI_BASE_URL: "http://127.0.0.1:3242/v1",
        PORT: "3241",
        HOST: "127.0.0.1",
        APP_ORIGIN: "http://127.0.0.1:3241",
        DATA_DIR: data,
        ACCESS_TOKEN: "",
        // Before the fix this capped the whole reply: the ~3 s stream below
        // was stopped as "The request took too long".
        EXECUTION_TIMEOUT_MS: "1000",
        // Deltas arrive every 300 ms, so a 1.5 s idle limit never fires.
        REPLY_IDLE_TIMEOUT_MS: "1500",
        SUGGESTED_REPLIES: "off",
      },
      stdio: "pipe",
    });
    let logs = "";
    child.stderr.on("data", (c) => (logs += c));
    const origin = "http://127.0.0.1:3241";
    try {
      for (let i = 0; i < 100; i++) {
        try {
          if ((await fetch(origin + "/api/bootstrap")).ok) break;
        } catch {}
        await delay(100);
        if (i === 99) throw new Error("Server did not start: " + logs);
      }
      const r = await fetch(origin + "/api/bootstrap");
      const boot = await r.json();
      const headers = {
        Cookie: r.headers.get("set-cookie")!.split(";")[0],
        "X-Revival-CSRF": boot.csrf,
        "Content-Type": "application/json",
      };
      const post = (url: string, body: unknown) =>
        fetch(origin + "/api" + url, { method: "POST", headers, body: JSON.stringify(body) });
      const chat = await (
        await post("/chats", { model: "gpt4", mode: "default", plugins: [] })
      ).json();
      const started = Date.now();
      const res = await post("/chats/" + chat.id + "/messages", {
        text: "SLOW_STREAM_FIXTURE write a long answer",
      });
      assert.equal(res.status, 200);
      const body = await res.text();
      assert.ok(Date.now() - started > 2500, "the fixture streamed for ~3 s");
      assert.doesNotMatch(body, /"code":"timeout"/);
      assert.match(body, /"status":"completed"/);
    } finally {
      child.kill();
      fixture.server.close();
      await rm(data, { recursive: true, force: true });
    }
  }
);

test("a sandbox whose chat is mid-reply is never reclaimed", () => {
  const now = 1_000_000;
  const running = [
    { id: "old-busy", chat: "busy", lastActive: now - 600_000 },
    { id: "old-idle", chat: "idle", lastActive: now - 500_000 },
  ];
  assert.deepEqual(
    planReclaim(running, 2, "new", now, 150_000, new Set(["busy"])),
    { evict: ["old-idle"], ok: true }
  );
  assert.deepEqual(
    planReclaim(running.slice(0, 1), 1, "new", now, 150_000, new Set(["busy"])),
    { evict: [], ok: false }
  );
});
