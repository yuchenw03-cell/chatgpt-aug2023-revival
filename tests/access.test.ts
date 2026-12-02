import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
test(
  "private access password, lock, no-key boundary and secret non-disclosure",
  { timeout: 15000 },
  async () => {
    const data = await mkdtemp(path.join(tmpdir(), "revival-access-"));
    const token = "TEST_PRIVATE_PASSWORD_32_CHARACTERS";
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "server/index.ts"],
      {
        env: {
          ...process.env,
          NODE_ENV: "production",
          OPENAI_API_KEY: "",
          ACCESS_TOKEN: token,
          DATA_DIR: data,
          PORT: "3187",
          HOST: "127.0.0.1",
          APP_ORIGIN: "http://127.0.0.1:3187",
        },
        stdio: "pipe",
      }
    );
    try {
      const origin = "http://127.0.0.1:3187";
      for (let i = 0; i < 100; i++) {
        try {
          if ((await fetch(origin + "/api/bootstrap")).ok) break;
        } catch {}
        await delay(100);
      }
      const r = await fetch(origin + "/api/bootstrap");
      const b = await r.json();
      assert.equal(b.requiresLogin, true);
      assert.equal(b.configured, false);
      assert.ok(!JSON.stringify(b).includes(token));
      const cookie = r.headers.get("set-cookie")!.split(";")[0];
      const headers = {
        Cookie: cookie,
        "X-Revival-CSRF": b.csrf,
        "Content-Type": "application/json",
      };
      const req = (url: string, body?: unknown) =>
        fetch(origin + "/api" + url, {
          method: body === undefined ? "GET" : "POST",
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      assert.equal((await req("/chats")).status, 401);
      assert.equal((await req("/login", { token: "wrong" })).status, 401);
      assert.equal((await req("/login", { token })).status, 200);
      const c = await (
        await req("/chats", { model: "gpt35", mode: "default", plugins: [] })
      ).json();
      assert.ok(c.id);
      const failed = await req("/chats/" + c.id + "/messages", {
        text: "No fake results",
      });
      assert.equal(failed.status, 503);
      assert.equal(
        (await (await req("/chats/" + c.id)).json()).messages.length,
        0
      );
      await req("/logout", {});
      assert.equal((await req("/chats")).status, 401);
    } finally {
      child.kill("SIGTERM");
      await new Promise<void>((r) => child.once("exit", () => r()));
      await rm(data, { recursive: true, force: true });
    }
  }
);
