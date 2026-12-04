import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { DatabaseSync } from "node:sqlite";
import { fixtureProvider } from "./fixture-provider.ts";

// Behaviour taken from the archived August 23, 2023 ChatGPT build:
// share name choice + disclaimers, "Delete all shared links", report,
// 6-hour expiry of history-off chats, and the recent-login rule for
// Delete account.
test(
  "August 2023 parity: shares, report, history-off expiry, recent login",
  { timeout: 40000 },
  async () => {
    const fixture = fixtureProvider();
    await new Promise<void>((r) => fixture.server.listen(3212, "127.0.0.1", r));
    const data = await mkdtemp(path.join(tmpdir(), "revival-aug23-"));
    const child = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
      env: {
        ...process.env,
        NODE_ENV: "production",
        OPENAI_API_KEY: "TEST_FIXTURE_ONLY",
        OPENAI_BASE_URL: "http://127.0.0.1:3212/v1",
        PORT: "3211",
        HOST: "127.0.0.1",
        APP_ORIGIN: "http://127.0.0.1:3211",
        DATA_DIR: data,
        ACCESS_TOKEN: "",
        SUGGESTED_REPLIES: "off",
      },
      stdio: "pipe",
    });
    let logs = "";
    child.stderr.on("data", (c) => (logs += c));
    child.stdout.on("data", (c) => (logs += c));
    const origin = "http://127.0.0.1:3211";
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

      const email = "parity@example.test";
      assert.equal(
        (await req("/auth/register", { email, password: "secret-pass", name: "Alex Parity" })).status,
        201
      );
      const after = await (await req("/bootstrap")).json();
      assert.equal(typeof after.loginAt, "number");
      assert.ok(Date.now() - after.loginAt < 60000);

      // Custom instructions on, then a chat with one reply.
      assert.equal(
        (await req("/custom-instructions", { about: "I like tea", response: "", enabled: true }, "PUT")).status,
        200
      );
      const chat = await (
        await req("/chats", { model: "gpt35", mode: "default", plugins: [] })
      ).json();
      const sent = await req("/chats/" + chat.id + "/messages", { text: "HELLO" });
      assert.equal(sent.status, 200);
      assert.match(await sent.text(), /"status":"completed"/);

      // Shared anonymously by default; disclaimers flags in the snapshot.
      const share = await (await req("/chats/" + chat.id + "/share", {})).json();
      assert.equal(share.anonymous, true);
      let snap = await (await req("/share/" + share.id)).json();
      assert.equal(snap.author, undefined);
      assert.equal(snap.hasCustomInstructions, true);
      assert.equal(snap.hasCodeOutputs, false);
      // "Share your name" keeps the same link and adds the author.
      const named = await (
        await req("/chats/" + chat.id + "/share", { anonymous: false })
      ).json();
      assert.equal(named.id, share.id);
      snap = await (await req("/share/" + share.id)).json();
      assert.equal(snap.author, "Alex Parity");
      const current = await (await req("/chats/" + chat.id + "/share")).json();
      assert.equal(current.share.anonymous, false);

      // Report content is stored for the operator.
      assert.equal(
        (await req("/share/" + share.id + "/report", { reasons: ["harmful"], text: "test" })).status,
        200
      );
      const db = new DatabaseSync(path.join(data, "revival.sqlite"));
      const reports = db.prepare("SELECT COUNT(*) AS n FROM share_reports").get() as { n: number };
      assert.equal(reports.n, 1);

      // Delete all shared links.
      assert.equal((await req("/shares", undefined, "DELETE")).status, 200);
      assert.deepEqual(await (await req("/shares")).json(), []);

      // History-off chat: fine while fresh, 410 after 6 idle hours, still deletable.
      const off = await (
        await req("/chats", { model: "gpt35", mode: "default", plugins: [], history: false })
      ).json();
      assert.equal((await req("/chats/" + off.id)).status, 200);
      db.prepare("UPDATE chats SET body=json_set(body,'$.updated',?) WHERE id=?").run(
        Date.now() - 7 * 3600 * 1000,
        off.id
      );
      const expired = await req("/chats/" + off.id);
      assert.equal(expired.status, 410);
      assert.equal((await expired.json()).code, "history_off_expired");
      const blocked = await req("/chats/" + off.id + "/messages", { text: "late" });
      assert.equal(blocked.status, 410);
      assert.equal((await req("/chats/" + off.id, undefined, "DELETE")).status, 200);

      // Delete account needs a login within 10 minutes.
      db.prepare("UPDATE sessions SET logged_in_at=? WHERE user_id IS NOT NULL AND csrf<>'anchor'").run(
        Date.now() - 11 * 60 * 1000
      );
      const old = await req("/account", { email, confirm: "DELETE" }, "DELETE");
      assert.equal(old.status, 403);
      assert.equal((await old.json()).code, "session_too_old");
      db.prepare("UPDATE sessions SET logged_in_at=? WHERE user_id IS NOT NULL AND csrf<>'anchor'").run(
        Date.now()
      );
      db.close();
      assert.equal(
        (await req("/account", { email, confirm: "DELETE" }, "DELETE")).status,
        200
      );
    } finally {
      child.kill();
      fixture.server.close();
      await rm(data, { recursive: true, force: true });
    }
  }
);
