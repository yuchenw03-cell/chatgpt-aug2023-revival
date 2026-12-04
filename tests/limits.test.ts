import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fixtureProvider } from "./fixture-provider.ts";

test(
  "simulated GPT-4 cap, cap copy in bootstrap, and sandbox health when Docker is unreachable",
  { timeout: 40000 },
  async () => {
    const fixture = fixtureProvider();
    await new Promise<void>((r) => fixture.server.listen(3205, "127.0.0.1", r));
    const data = await mkdtemp(path.join(tmpdir(), "revival-limits-"));
    const child = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
      env: {
        ...process.env,
        NODE_ENV: "production",
        OPENAI_API_KEY: "TEST_FIXTURE_ONLY",
        OPENAI_BASE_URL: "http://127.0.0.1:3205/v1",
        PORT: "3203",
        HOST: "127.0.0.1",
        APP_ORIGIN: "http://127.0.0.1:3203",
        DATA_DIR: data,
        ACCESS_TOKEN: "",
        GPT4_CAP: "2/3h",
        CODE_EXECUTOR: "docker",
        DOCKER_CONTEXT: "colima-revival-test-missing",
      },
      stdio: "pipe",
    });
    let logs = "";
    child.stderr.on("data", (c) => (logs += c));
    child.stdout.on("data", (c) => (logs += c));
    const origin = "http://127.0.0.1:3203";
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
      assert.deepEqual(boot.gpt4Cap, { messages: 2, hours: 3 });
      const headers = {
        Cookie: r.headers.get("set-cookie")!.split(";")[0],
        "X-Revival-CSRF": boot.csrf,
        "Content-Type": "application/json",
      };
      const post = (url: string, body: unknown) =>
        fetch(origin + "/api" + url, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
        });

      // Unreachable Docker context: short reason plus the matching start command.
      const health = await (
        await fetch(origin + "/api/sandbox/health?refresh=1", { headers })
      ).json();
      assert.equal(health.ok, false);
      assert.equal(health.reason, "Docker is not running");
      assert.equal(health.startCommand, "colima start -p revival-test-missing");

      const chat = await (
        await post("/chats", { model: "gpt4", mode: "default", plugins: [] })
      ).json();
      for (const text of ["CAP_ONE", "CAP_TWO"]) {
        const res = await post("/chats/" + chat.id + "/messages", { text });
        assert.equal(res.status, 200);
        assert.match(await res.text(), /"status":"completed"/);
      }
      const capped = await post("/chats/" + chat.id + "/messages", {
        text: "CAP_THREE",
      });
      assert.equal(capped.status, 429);
      const body = await capped.json();
      assert.equal(body.code, "gpt4_cap");
      assert.ok(body.resetAt > Date.now() + 2.9 * 3600_000);
      // Capped requests must not add messages to the conversation.
      const after = await (
        await fetch(origin + "/api/chats/" + chat.id, { headers })
      ).json();
      assert.equal(after.messages.length, 4);

      // Optional features → Unlimited GPT-4 messages skips the cap.
      const unlimited = await post("/chats/" + chat.id + "/messages", {
        text: "CAP_UNLIMITED",
        options: { unlimitedGpt4: true },
      });
      assert.equal(unlimited.status, 200);
      assert.match(await unlimited.text(), /"status":"completed"/);
      // Unlimited messages are not counted, and the cap still applies without the option.
      const stillCapped = await post("/chats/" + chat.id + "/messages", {
        text: "CAP_FOUR",
      });
      assert.equal(stillCapped.status, 429);
      await stillCapped.text();

      // GPT-3.5 chats are never capped.
      const free = await (
        await post("/chats", { model: "gpt35", mode: "default", plugins: [] })
      ).json();
      const ok = await post("/chats/" + free.id + "/messages", { text: "CAP_35" });
      assert.equal(ok.status, 200);
      await ok.text();
    } finally {
      child.kill();
      fixture.server.close();
      await rm(data, { recursive: true, force: true });
    }
  }
);
