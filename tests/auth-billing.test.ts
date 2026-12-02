import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

test(
  "local user auth, Free vs Plus gating, simulated $20 upgrade, invoice history, and cross-session persistence",
  { timeout: 35000 },
  async () => {
    const data = await mkdtemp(path.join(tmpdir(), "revival-auth-test-"));
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "server/index.ts"],
      {
        env: {
          ...process.env,
          NODE_ENV: "production",
          OPENAI_API_KEY: "",
          PORT: "3197",
          HOST: "127.0.0.1",
          APP_ORIGIN: "http://127.0.0.1:3197",
          DATA_DIR: data,
          ACCESS_TOKEN: "",
        },
        stdio: "pipe",
      }
    );
    const origin = "http://127.0.0.1:3197";
    try {
      for (let i = 0; i < 80; i++) {
        try {
          if ((await fetch(origin + "/api/bootstrap")).ok) break;
        } catch {}
        await delay(100);
      }

      const openSession = async () => {
        const r = await fetch(origin + "/api/bootstrap");
        const b = await r.json();
        return {
          Cookie: r.headers.get("set-cookie")!.split(";")[0],
          "X-Revival-CSRF": b.csrf,
        };
      };
      const req = (
        headers: Record<string, string>,
        url: string,
        body?: unknown,
        method = body === undefined ? "GET" : "POST"
      ) =>
        fetch(origin + "/api" + url, {
          method,
          headers: { ...headers, "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        });

      const s1 = await openSession();
      // 1. Register starts on Free plan
      const reg = await req(s1, "/auth/register", {
        email: "alice@example.com",
        password: "revival-password-123",
        name: "Alice",
      });
      assert.equal(reg.status, 201);
      const regData = await reg.json();
      assert.equal(regData.user.plan, "free");
      assert.equal(regData.user.name, "Alice");

      // Duplicate email rejected
      const dup = await req(s1, "/auth/register", {
        email: "alice@example.com",
        password: "another-password",
      });
      assert.equal(dup.status, 409);

      // 2. Free user allowed on GPT-3.5, blocked (403) on GPT-4 / Code Interpreter
      const gpt35Chat = await req(s1, "/chats", {
        model: "gpt35",
        mode: "default",
        plugins: [],
      });
      assert.equal(gpt35Chat.status, 201);
      const createdFreeChat = await gpt35Chat.json();

      const blockedGpt4 = await req(s1, "/chats", {
        model: "gpt4",
        mode: "code",
        plugins: [],
      });
      assert.equal(blockedGpt4.status, 403);

      // 3. Simulated $20/mo Plus upgrade unlocks GPT-4 + records $20.00 invoice
      const upg = await req(s1, "/billing/upgrade", {
        cardLast4: "4242",
        cardBrand: "Visa",
      });
      assert.equal(upg.status, 200);
      const upgData = await upg.json();
      assert.equal(upgData.user.plan, "plus");
      assert.equal(upgData.invoice.amountCents, 2000);
      assert.equal(upgData.invoice.cardLast4, "4242");

      const allowedGpt4 = await req(s1, "/chats", {
        model: "gpt4",
        mode: "code",
        plugins: [],
      });
      assert.equal(allowedGpt4.status, 201);

      // 4. Logout + login from brand-new cookie session restores Plus plan, invoices & chats
      assert.equal((await req(s1, "/auth/logout", {})).status, 200);
      const s2 = await openSession();
      const badLogin = await req(s2, "/auth/login", {
        email: "alice@example.com",
        password: "wrong-password",
      });
      assert.equal(badLogin.status, 401);

      const goodLogin = await req(s2, "/auth/login", {
        email: "alice@example.com",
        password: "revival-password-123",
      });
      assert.equal(goodLogin.status, 200);
      const loginData = await goodLogin.json();
      assert.equal(loginData.user.plan, "plus");
      assert.equal(loginData.invoices.length, 1);

      // The chat record follows the account to the new cookie session.
      const restored = await req(s2, "/chats/" + createdFreeChat.id);
      assert.equal(restored.status, 200);
      assert.equal((await restored.json()).id, createdFreeChat.id);
      // Unsent (empty) conversations stay out of the sidebar history.
      const restoredChats = await (await req(s2, "/chats")).json();
      assert.ok(!restoredChats.some((c: any) => c.id === createdFreeChat.id));

      // Another user cannot see Alice's chats
      const s3 = await openSession();
      await req(s3, "/auth/register", {
        email: "bob@example.com",
        password: "bob-password-456",
      });
      const bobChats = await (await req(s3, "/chats")).json();
      assert.equal(bobChats.length, 0);

      // 5. Downgrade returns Alice to Free and blocks GPT-4 again
      const down = await req(s2, "/billing/downgrade", {});
      assert.equal(down.status, 200);
      assert.equal((await down.json()).user.plan, "free");
      const blockedAgain = await req(s2, "/chats", {
        model: "gpt4",
        mode: "default",
        plugins: [],
      });
      assert.equal(blockedAgain.status, 403);
    } finally {
      child.kill("SIGTERM");
      await new Promise<void>((resolve) => child.once("exit", () => resolve()));
      await rm(data, { recursive: true, force: true });
    }
  }
);
