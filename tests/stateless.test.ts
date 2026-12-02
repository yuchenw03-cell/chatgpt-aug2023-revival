import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fixtureProvider } from "./fixture-provider.ts";

test(
  "stateless gateway replays chat history and matching plugin calls without previous_response_id",
  { timeout: 15000 },
  async () => {
    const fixture = fixtureProvider({
      rejectPreviousResponseId: true,
      omitAnnotations: true,
    });
    await new Promise<void>((resolve) =>
      fixture.server.listen(3192, "127.0.0.1", resolve)
    );
    const dir = await mkdtemp(path.join(tmpdir(), "revival-stateless-"));
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "server/index.ts"],
      {
        env: {
          ...process.env,
          NODE_ENV: "production",
          OPENAI_API_KEY: "TEST_FIXTURE_ONLY",
          OPENAI_BASE_URL: "http://127.0.0.1:3192/v1",
          RESPONSES_STATE_MODE: "stateless",
          PORT: "3193",
          HOST: "127.0.0.1",
          APP_ORIGIN: "http://127.0.0.1:3193",
          DATA_DIR: dir,
          ACCESS_TOKEN: "",
        },
        stdio: "pipe",
      }
    );
    try {
      const origin = "http://127.0.0.1:3193/api";
      for (let i = 0; i < 80; i++) {
        try {
          if ((await fetch(origin + "/bootstrap")).ok) break;
        } catch {}
        await delay(100);
      }
      const bootResponse = await fetch(origin + "/bootstrap"),
        boot = await bootResponse.json();
      assert.equal(boot.responsesStateMode, "stateless");
      const headers = {
        "Content-Type": "application/json",
        Cookie: bootResponse.headers.get("set-cookie")!.split(";")[0],
        "X-Revival-CSRF": boot.csrf,
      };
      const post = (url: string, body: unknown) =>
        fetch(origin + url, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
        });
      const chat = await (
        await post("/chats", { model: "gpt35", mode: "default", plugins: [] })
      ).json();
      await (
        await post("/chats/" + chat.id + "/messages", {
          text: "STATELESS_FIRST_MARKER",
        })
      ).text();
      const next = await (
        await post("/chats/" + chat.id + "/messages", {
          text: "STATELESS_SECOND_MARKER",
        })
      ).text();
      assert.match(next, /"status":"completed"/);
      const sent = fixture.requests
        .filter((r) => r.url === "/v1/responses")
        .at(-1)!.body;
      assert.equal(sent.previous_response_id, undefined);
      assert.equal(sent.store, false);
      assert.deepEqual(
        sent.input.map((item: any) => item.role),
        ["user", "assistant", "user"]
      );
      assert.equal(sent.input[0].content, "STATELESS_FIRST_MARKER");
      assert.equal(sent.input[2].content, "STATELESS_SECOND_MARKER");
      const plugins = await (
        await post("/chats", {
          model: "gpt4",
          mode: "plugins",
          plugins: ["convert_units"],
        })
      ).json();
      const toolReply = await (
        await post("/chats/" + plugins.id + "/messages", {
          text: "STATELESS_PLUGIN_MARKER",
        })
      ).text();
      assert.match(toolReply, /1000/);
      assert.match(toolReply, /"status":"completed"/);
      const continuation = fixture.requests
        .filter(
          (r) =>
            r.url === "/v1/responses" &&
            !String(r.body?.instructions || "").startsWith("Write a concise title")
        )
        .at(-1)!.body;
      assert.equal(continuation.previous_response_id, undefined);
      const call = continuation.input.find(
        (i: any) => i.type === "function_call"
      );
      const result = continuation.input.find(
        (i: any) => i.type === "function_call_output"
      );
      assert.ok(call && result);
      assert.equal(call.call_id, result.call_id);
      assert.equal(continuation.input[0].content, "STATELESS_PLUGIN_MARKER");
    } finally {
      child.kill("SIGTERM");
      await new Promise<void>((resolve) => child.once("exit", () => resolve()));
      await new Promise<void>((resolve) =>
        fixture.server.close(() => resolve())
      );
      await rm(dir, { recursive: true, force: true });
    }
  }
);
