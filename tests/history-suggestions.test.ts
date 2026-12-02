import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fixtureProvider } from "./fixture-provider.ts";
import { parseSuggestions } from "../server/provider.ts";

test("suggested replies parse JSON or bullet lists, dedupe and cap at three", () => {
  assert.deepEqual(parseSuggestions('```json\n["A?", "B", "a?", "C", "D"]\n```'), [
    "A?",
    "B",
    "C",
  ]);
  assert.deepEqual(parseSuggestions("1. Plot it\n- “Explain more”\n\n"), [
    "Plot it",
    "Explain more",
  ]);
  assert.deepEqual(parseSuggestions("x".repeat(120)), []);
});

test(
  "history-off chats stay out of the sidebar list; suggested replies are generated once and stored",
  { timeout: 40000 },
  async () => {
    const fixture = fixtureProvider();
    await new Promise<void>((r) => fixture.server.listen(3209, "127.0.0.1", r));
    const data = await mkdtemp(path.join(tmpdir(), "revival-history-"));
    const child = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
      env: {
        ...process.env,
        NODE_ENV: "production",
        OPENAI_API_KEY: "TEST_FIXTURE_ONLY",
        OPENAI_BASE_URL: "http://127.0.0.1:3209/v1",
        PORT: "3207",
        HOST: "127.0.0.1",
        APP_ORIGIN: "http://127.0.0.1:3207",
        DATA_DIR: data,
        ACCESS_TOKEN: "",
      },
      stdio: "pipe",
    });
    let logs = "";
    child.stderr.on("data", (c) => (logs += c));
    const origin = "http://127.0.0.1:3207";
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
      assert.equal(boot.suggestedReplies, true);
      const headers = {
        Cookie: r.headers.get("set-cookie")!.split(";")[0],
        "X-Revival-CSRF": boot.csrf,
        "Content-Type": "application/json",
      };
      const post = (url: string, body: unknown) =>
        fetch(origin + "/api" + url, { method: "POST", headers, body: JSON.stringify(body) });
      const get = async (url: string) =>
        (await fetch(origin + "/api" + url, { headers })).json();

      const saved = await (
        await post("/chats", { model: "gpt35", mode: "default", plugins: [] })
      ).json();
      const unsaved = await (
        await post("/chats", { model: "gpt35", mode: "default", plugins: [], history: false })
      ).json();
      assert.equal(saved.ephemeral, undefined);
      assert.equal(unsaved.ephemeral, true);
      for (const c of [saved, unsaved])
        await (await post("/chats/" + c.id + "/messages", { text: "HISTORY_FIXTURE" })).text();

      const listed = (await get("/chats")).map((c: { id: string }) => c.id);
      assert.ok(listed.includes(saved.id));
      assert.ok(!listed.includes(unsaved.id), "history-off chat must not be listed");
      // Still reachable directly (the open page keeps working).
      const reopened = await get("/chats/" + unsaved.id);
      assert.equal(reopened.messages.length, 2);
      // No title call is spent on a chat that never shows in the sidebar.
      assert.equal(reopened.title, "HISTORY_FIXTURE");

      const reply = (await get("/chats/" + saved.id)).messages.at(-1);
      const first = await (
        await post(`/chats/${saved.id}/messages/${reply.id}/suggestions`, {})
      ).json();
      assert.deepEqual(first.suggestions, ["Show it as a chart", "Explain the method"]);
      const calls = fixture.requests.filter((q) =>
        String(q.body?.instructions || "").startsWith("Suggest")
      ).length;
      const again = await (
        await post(`/chats/${saved.id}/messages/${reply.id}/suggestions`, {})
      ).json();
      assert.deepEqual(again.suggestions, first.suggestions);
      assert.equal(
        fixture.requests.filter((q) => String(q.body?.instructions || "").startsWith("Suggest"))
          .length,
        calls,
        "stored suggestions are reused"
      );
      const stored = (await get("/chats/" + saved.id)).messages.at(-1);
      assert.deepEqual(stored.suggestions, first.suggestions);
      // Only the latest assistant reply can get suggestions.
      const userMsg = (await get("/chats/" + saved.id)).messages[0];
      assert.equal(
        (await post(`/chats/${saved.id}/messages/${userMsg.id}/suggestions`, {})).status,
        404
      );
    } finally {
      child.kill();
      fixture.server.close();
      await rm(data, { recursive: true, force: true });
    }
  }
);
