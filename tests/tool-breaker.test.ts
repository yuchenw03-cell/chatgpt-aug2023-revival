import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fixtureProvider } from "./fixture-provider.ts";
import { buildInstructions, buildToolBudgetBlock } from "../server/prompts.ts";

test("tool budget prompt instructions communicate remaining budget, final chance, and paused synthesis mode", () => {
  const normal = buildInstructions("plugins", {
    toolBudget: {
      maxRounds: 5,
      usedRounds: 1,
      maxCalls: 8,
      usedCalls: 1,
      tripped: false,
    },
  });
  assert.match(normal, /at most 5 tool rounds and 8 total tool calls/i);
  assert.match(normal, /1\/5 rounds used \(4 remaining\)/);
  assert.doesNotMatch(normal, /FINAL TOOL CHANCE/);

  const finalRound = buildToolBudgetBlock({
    maxRounds: 5,
    usedRounds: 4,
    maxCalls: 8,
    usedCalls: 4,
    tripped: false,
  });
  assert.match(finalRound, /FINAL TOOL CHANCE/);
  assert.match(finalRound, /1 tool round\(s\)/);

  const tripped = buildToolBudgetBlock({
    maxRounds: 5,
    usedRounds: 5,
    maxCalls: 8,
    usedCalls: 5,
    tripped: true,
  });
  assert.match(tripped, /Tool access paused — direct final report required/);
  assert.match(tripped, /Do NOT attempt any further tool calls/);
});

test(
  "soft circuit breaker revokes tool access at round/call cap and delivers direct synthesis report (stateful + strict-gateway fallback)",
  { timeout: 25000 },
  async () => {
    const fixture = fixtureProvider({
      rejectEmptyToolsWithToolOutputs: true,
    });
    await new Promise<void>((r) => fixture.server.listen(3198, "127.0.0.1", r));
    const dir = await mkdtemp(path.join(tmpdir(), "revival-breaker-"));
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "server/index.ts"],
      {
        env: {
          ...process.env,
          NODE_ENV: "production",
          OPENAI_API_KEY: "TEST_FIXTURE_ONLY",
          OPENAI_BASE_URL: "http://127.0.0.1:3198/v1",
          PORT: "3199",
          HOST: "127.0.0.1",
          APP_ORIGIN: "http://127.0.0.1:3199",
          DATA_DIR: dir,
          ACCESS_TOKEN: "",
          MAX_TOOL_ROUNDS: "3",
          MAX_TOOL_CALLS: "3",
        },
        stdio: "pipe",
      }
    );
    try {
      const origin = "http://127.0.0.1:3199/api";
      for (let i = 0; i < 80; i++) {
        try {
          if ((await fetch(origin + "/bootstrap")).ok) break;
        } catch {}
        await delay(100);
      }
      const bootRes = await fetch(origin + "/bootstrap");
      const boot = await bootRes.json();
      const headers = {
        "Content-Type": "application/json",
        Cookie: bootRes.headers.get("set-cookie")!.split(";")[0],
        "X-Revival-CSRF": boot.csrf,
      };
      const post = (url: string, body: unknown) =>
        fetch(origin + url, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
        });

      const chat = await (
        await post("/chats", {
          model: "gpt4",
          mode: "plugins",
          plugins: ["convert_units"],
        })
      ).json();

      // 1. Multi-round loop hits MAX_TOOL_ROUNDS=3 -> trips soft circuit breaker -> direct report
      const sse = await (
        await post(`/chats/${chat.id}/messages`, {
          text: "LOOP_TOOL_FIXTURE please investigate thoroughly",
        })
      ).text();
      assert.match(sse, /event: breaker/);
      assert.doesNotMatch(sse, /event: failure/);
      assert.match(sse, /DIRECT SYNTHESIS REPORT/);
      assert.match(sse, /"status":"completed"/);

      const saved = await (
        await fetch(origin + "/chats/" + chat.id, { headers })
      ).json();
      const assistant = saved.messages.at(-1);
      assert.equal(assistant.status, "completed");
      assert.equal(assistant.error, undefined);
      assert.equal(assistant.work.length, 3);
      // User-visible work output stays clean (no _tool_budget noise)
      assert.ok(!assistant.work[0].outputs.join("").includes("_tool_budget"));
      // Chronological parts include 3 works, 1 inline notice, and final synthesis text
      assert.deepEqual(
        assistant.parts.map((p: any) => p.type),
        ["work", "work", "work", "notice", "text"]
      );

      // The sidebar title request after the first reply is not a tool round.
      const responseReqs = fixture.requests.filter(
        (r) =>
          r.url === "/v1/responses" &&
          !String(r.body?.instructions || "").startsWith("Write a concise title")
      );
      // Round 1, 2, 3 + initial tools:[] attempt (400 rejected by strict fixture) + fallback tool_choice:"none"
      assert.equal(responseReqs.length, 5);
      assert.match(
        responseReqs[0].body.instructions,
        /at most 3 tool rounds and 3 total tool calls/
      );
      assert.match(responseReqs[2].body.instructions, /FINAL TOOL CHANCE/);
      assert.deepEqual(responseReqs[3].body.tools, []);
      assert.equal(responseReqs[4].body.tool_choice, "none");
      assert.match(
        responseReqs[4].body.instructions,
        /Tool access paused — direct final report required/
      );
      // Final round tool output carried CIRCUIT_BREAKER_TRIPPED metadata to the model
      const lastToolOutput = JSON.parse(responseReqs[4].body.input[0].output);
      assert.equal(lastToolOutput._tool_budget.status, "CIRCUIT_BREAKER_TRIPPED");

      // 2. Parallel burst (4 calls in 1 round when MAX_TOOL_CALLS=3) executes 3, skips 1, reports directly
      const burstChat = await (
        await post("/chats", {
          model: "gpt4",
          mode: "plugins",
          plugins: ["convert_units"],
        })
      ).json();
      const burstSse = await (
        await post(`/chats/${burstChat.id}/messages`, {
          text: "PARALLEL_TOOL_FIXTURE run four conversions",
        })
      ).text();
      assert.match(burstSse, /event: breaker/);
      assert.match(burstSse, /1 excess call skipped/);
      assert.match(burstSse, /DIRECT SYNTHESIS REPORT/);
      const burstSaved = await (
        await fetch(origin + "/chats/" + burstChat.id, { headers })
      ).json();
      assert.equal(burstSaved.messages.at(-1).status, "completed");
      assert.equal(burstSaved.messages.at(-1).work.length, 3);
    } finally {
      child.kill("SIGTERM");
      await new Promise<void>((r) => child.once("exit", () => r()));
      await new Promise<void>((r) => fixture.server.close(() => r()));
      await rm(dir, { recursive: true, force: true });
    }
  }
);
