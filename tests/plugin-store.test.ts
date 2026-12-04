import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fixtureProvider } from "./fixture-provider.ts";
import { plugins } from "../server/plugins.ts";

test("every plugin has developer info and a neutral name", () => {
  for (const p of plugins) {
    assert.ok(p.developer?.name && p.developer.data, p.id);
    assert.doesNotMatch(p.name + p.description, /ScholarAI|Show Me|Wolfram|Link Reader/);
  }
});

test(
  "plugin prefs follow the account, and the Diagrams plugin draws locally",
  { timeout: 40000 },
  async () => {
    const fixture = fixtureProvider();
    await new Promise<void>((r) => fixture.server.listen(3252, "127.0.0.1", r));
    const data = await mkdtemp(path.join(tmpdir(), "revival-plugstore-"));
    const child = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
      env: {
        ...process.env,
        NODE_ENV: "production",
        OPENAI_API_KEY: "TEST_FIXTURE_ONLY",
        OPENAI_BASE_URL: "http://127.0.0.1:3252/v1",
        PORT: "3251",
        HOST: "127.0.0.1",
        APP_ORIGIN: "http://127.0.0.1:3251",
        DATA_DIR: data,
        ACCESS_TOKEN: "",
        MODEL_IMAGE: "wan2.7-image",
        SUGGESTED_REPLIES: "off",
      },
      stdio: "pipe",
    });
    let logs = "";
    child.stderr.on("data", (c) => (logs += c));
    const origin = "http://127.0.0.1:3251";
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
      const req = (url: string, body?: unknown, method?: string) =>
        fetch(origin + "/api" + url, {
          method: method || (body === undefined ? "GET" : "POST"),
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      assert.equal(boot.pluginPrefs, null);
      assert.equal(boot.imageModel, "wan2.7-image");

      // Saved on the server; enabled must be installed; unknown ids refused.
      const saved = await req(
        "/plugins/prefs",
        { installed: ["diagram_maker", "world_time"], enabled: ["diagram_maker", "wiki_lookup"] },
        "PUT"
      );
      assert.equal(saved.status, 200);
      assert.deepEqual(await saved.json(), {
        installed: ["diagram_maker", "world_time"],
        enabled: ["diagram_maker"],
      });
      assert.deepEqual((await (await req("/bootstrap")).json()).pluginPrefs, {
        installed: ["diagram_maker", "world_time"],
        enabled: ["diagram_maker"],
      });
      assert.equal(
        (await req("/plugins/prefs", { installed: ["evil"], enabled: [] }, "PUT")).status,
        400
      );

      // Diagrams: drawn locally from Mermaid; the image model is never called.
      const chat = await (
        await req("/chats", { model: "gpt4", mode: "plugins", plugins: ["diagram_maker"] })
      ).json();
      const sent = await req("/chats/" + chat.id + "/messages", { text: "Draw a flow" });
      assert.equal(sent.status, 200);
      const stream = await sent.text();
      assert.match(stream, /"status":"completed"/);
      assert.match(stream, /event: diagram/);
      assert.equal(fixture.requests.filter((q) => q.url === "/v1/images/generations").length, 0);
      const after = await (await req("/chats/" + chat.id)).json();
      const reply = after.messages.at(-1);
      const part = reply.parts.find((p: any) => p.type === "diagram");
      assert.equal(part?.mermaid, "flowchart LR\n  A --> B");
      assert.equal(part?.title, "Flow");
      assert.equal((reply.artifacts || []).length, 0);
      // The model gets a short note, not a request to show the picture.
      const toolOutput = fixture.requests
        .filter((q) => q.url === "/v1/responses")
        .flatMap((q) => q.body.input || [])
        .find((i: any) => i.type === "function_call_output");
      assert.match(toolOutput.output, /Rendered locally/);
    } finally {
      child.kill();
      fixture.server.close();
      await rm(data, { recursive: true, force: true });
    }
  }
);
