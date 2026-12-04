import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fixtureProvider } from "./fixture-provider.ts";
import { historicalCodePrompt } from "../server/prompts.ts";
test(
  "HTTP ownership, CSRF, upload limits, Responses protocol, lifecycle and cancellation (synthetic upstream)",
  { timeout: 40000 },
  async () => {
    const fixture = fixtureProvider();
    await new Promise<void>((r) => fixture.server.listen(3185, "127.0.0.1", r));
    const data = await mkdtemp(path.join(tmpdir(), "revival-test-"));
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "server/index.ts"],
      {
        env: {
          ...process.env,
          NODE_ENV: "production",
          OPENAI_API_KEY: "TEST_FIXTURE_ONLY",
          OPENAI_BASE_URL: "http://127.0.0.1:3185/v1",
          PORT: "3183",
          HOST: "127.0.0.1",
          APP_ORIGIN: "http://127.0.0.1:3183",
          DATA_DIR: data,
          ACCESS_TOKEN: "",
          MAX_UPLOAD_MB: "1",
          EXECUTION_TIMEOUT_MS: "1500",
          // A provider that goes silent is stopped by the reply idle watchdog.
          REPLY_IDLE_TIMEOUT_MS: "1500",
        },
        stdio: "pipe",
      }
    );
    let logs = "";
    child.stderr.on("data", (c) => {
      logs += c;
    });
    const origin = "http://127.0.0.1:3183";
    try {
      for (let i = 0; i < 100; i++) {
        try {
          if ((await fetch(origin + "/api/bootstrap")).ok) break;
        } catch {}
        await delay(100);
        if (i === 99) throw new Error("Server did not start: " + logs);
      }
      const session = async () => {
        const r = await fetch(origin + "/api/bootstrap");
        const b = await r.json();
        return {
          Cookie: r.headers.get("set-cookie")!.split(";")[0],
          "X-Revival-CSRF": b.csrf,
        };
      };
      const a = await session(),
        b = await session();
      const request = (
        url: string,
        body?: unknown,
        headers = a,
        method = body === undefined ? "GET" : "POST"
      ) =>
        fetch(origin + "/api" + url, {
          method,
          headers: {
            ...headers,
            ...(body instanceof FormData
              ? {}
              : { "Content-Type": "application/json" }),
          },
          body:
            body === undefined
              ? undefined
              : body instanceof FormData
              ? body
              : JSON.stringify(body),
        });
      assert.equal(
        (
          await fetch(origin + "/api/chats", {
            method: "POST",
            headers: { Cookie: a.Cookie, "Content-Type": "application/json" },
            body: "{}",
          })
        ).status,
        403
      );
      assert.equal(
        (
          await fetch(origin + "/api/bootstrap", {
            headers: { Origin: "https://attacker.example" },
          })
        ).status,
        403
      );
      const created = await request("/chats", {
        model: "gpt4",
        mode: "code",
        plugins: [],
      });
      assert.equal(created.status, 201);
      const c = await created.json();
      assert.equal((await request("/chats/" + c.id, undefined, b)).status, 404);
      assert.equal(
        (await request("/chats", { model: "gpt35", mode: "code", plugins: [] }))
          .status,
        400
      );
      const upload = async (name: string, size: number) => {
        const f = new FormData();
        f.append(
          "file",
          new Blob([Buffer.alloc(size, 65)], { type: "text/csv" }),
          name
        );
        return request("/chats/" + c.id + "/files", f);
      };
      assert.equal((await upload("too-large.csv", 1024 ** 2 + 1)).status, 413);
      assert.equal((await upload("unsafe.html", 10)).status, 415);
      const zipUp = await upload("bundle.zip", 64);
      assert.equal(zipUp.status, 201);
      const zipFile = await zipUp.json();
      await request("/files/" + zipFile.id, undefined, a, "DELETE");
      const up = await upload("data.csv", 100);
      assert.equal(up.status, 201);
      const attached = await up.json();
      assert.equal(
        (await request("/files/" + attached.id, undefined, b)).status,
        404
      );
      const response = await request("/chats/" + c.id + "/messages", {
        text: "TEST_FIXTURE Python protocol",
        files: [attached.id],
      });
      assert.equal(response.status, 200);
      const sse = await response.text();
      assert.match(sse, /event: work/);
      assert.match(sse, /TEST FIXTURE ONLY/);
      assert.match(sse, /event: done/);
      // The first exchange announces a sidebar title before "done".
      assert.match(sse, /event: title\ndata: \{"id":"[^"]+","title":"[^"]+"\}/);
      assert.ok(sse.indexOf("event: title") < sse.indexOf("event: done"));
      const full = await (await request("/chats/" + c.id)).json();
      assert.notEqual(full.title, "New chat");
      assert.equal(full.messages.at(-1).status, "completed");
      // Shared links: snapshot, stable URL on re-share, link-holder access,
      // owner-only management, and no file links inside the snapshot.
      const firstShare = await (
        await request("/chats/" + c.id + "/share", { title: "Fixture share" })
      ).json();
      assert.match(firstShare.id, /^[0-9a-f-]{36}$/);
      const again = await (
        await request("/chats/" + c.id + "/share", { title: "Renamed share" })
      ).json();
      assert.equal(again.id, firstShare.id);
      const snapshot = await (await request("/share/" + firstShare.id)).json();
      assert.equal(snapshot.title, "Renamed share");
      assert.equal(snapshot.messages.length, full.messages.length);
      assert.equal(snapshot.messages[1].responseId, undefined);
      assert.equal((await request("/share/" + firstShare.id, undefined, b)).status, 200);
      assert.equal(
        (await request("/shares/" + firstShare.id, undefined, b, "DELETE")).status,
        404
      );
      assert.equal((await (await request("/shares")).json()).length, 1);
      // Thumbs feedback with "Provide additional feedback" detail.
      const assistantId = full.messages.at(-1).id;
      const rated = await (
        await request(`/chats/${c.id}/messages/${assistantId}/feedback`, {
          feedback: "down",
          detail: { text: "fixture detail", reasons: ["untrue"] },
        })
      ).json();
      assert.deepEqual(rated.messages.at(-1).feedbackDetail, {
        text: "fixture detail",
        reasons: ["untrue"],
      });
      const compared = await (
        await request(`/chats/${c.id}/messages/${assistantId}/comparison`, {
          choice: "same",
        })
      ).json();
      assert.equal(compared.messages.at(-1).comparison, "same");
      const flipped = await (
        await request(`/chats/${c.id}/messages/${assistantId}/feedback`, {
          feedback: "up",
        })
      ).json();
      // Changing the rating drops the detail written for the old rating.
      assert.equal(flipped.messages.at(-1).feedbackDetail, undefined);
      assert.ok(Array.isArray(full.messages.at(-1).parts));
      assert.ok(
        full.messages.at(-1).parts.some((p: any) => p.type === "work") &&
          full.messages.at(-1).parts.some((p: any) => p.type === "text")
      );
      const fb = await request(
        `/chats/${c.id}/messages/${full.messages.at(-1).id}/feedback`,
        { feedback: "up" }
      );
      assert.equal(fb.status, 200);
      assert.equal((await fb.json()).messages.at(-1).feedback, "up");
      assert.ok(full.containerId);
      const artifact = full.messages.at(-1).artifacts[0];
      assert.ok(artifact);
      assert.equal(
        (await request("/files/" + artifact.id, undefined, b)).status,
        404
      );
      assert.match(
        await (await request("/files/" + artifact.id)).text(),
        /TEST FIXTURE ONLY/
      );
      const forwarded = fixture.requests.find(
        (r) => r.url === "/v1/responses"
      )!.body;
      assert.equal(forwarded.tools[0].type, "code_interpreter");
      assert.ok(forwarded.instructions.startsWith(historicalCodePrompt));
      assert.match(forwarded.instructions, /1.5 seconds/);
      assert.equal(forwarded.tools[0].container.type, "auto");
      assert.ok(forwarded.tools[0].container.file_ids[0].startsWith("file_"));
      assert.deepEqual(forwarded.include, ["code_interpreter_call.outputs"]);
      const follow = await request("/chats/" + c.id + "/messages", {
        text: "TEST_FIXTURE followup",
      });
      await follow.text();
      const nextTurn = await (await request("/chats/" + c.id)).json();
      assert.notEqual(
        nextTurn.messages.at(-1).artifacts[0].id,
        artifact.id,
        "each turn creates an immutable file snapshot even when remote IDs are reused"
      );
      const sent = fixture.requests
        .filter((r) => r.url === "/v1/responses")
        .at(-1)!.body;
      assert.ok(sent.previous_response_id);
      assert.ok(
        sent.instructions.startsWith(historicalCodePrompt),
        "historical prompt is resent on chained turns"
      );
      assert.equal(sent.tools[0].container, full.containerId);
      // July 2023 behaviour: an expired sandbox does not block the turn. The
      // transcript shows "Code interpreter session expired" inline, the model
      // is told earlier state is gone and a fresh container is requested.
      fixture.setExpired(true);
      const exp = await request("/chats/" + c.id + "/messages", {
        text: "TEST_FIXTURE expired",
      });
      const expText = await exp.text();
      assert.match(expText, /Code interpreter session expired/);
      assert.doesNotMatch(expText, /event: failure/);
      const restarted = fixture.requests
        .filter((r) => r.url === "/v1/responses")
        .at(-1)!.body;
      assert.equal(restarted.tools[0].container.type, "auto");
      assert.ok(
        restarted.input.some((i: any) =>
          String(i.content || "").includes("previous Python session expired")
        )
      );
      const afterExpiry = await (await request("/chats/" + c.id)).json();
      assert.equal(afterExpiry.containerExpired, false);
      assert.equal(afterExpiry.messages.at(-1).parts[0].type, "notice");
      fixture.setExpired(false);
      const slow = await request("/chats/" + c.id + "/messages", {
        text: "SLOW_FIXTURE timeout",
      });
      const timed = await slow.text();
      assert.match(timed, /took too long and was stopped/);
      assert.match(timed, /"code":"timeout"/);
      assert.match(timed, /"status":"stopped"/);
      const stopping = await request("/chats/" + c.id + "/messages", {
        text: "SLOW_FIXTURE stop",
      });
      assert.equal((await request("/chats/" + c.id + "/stop", {})).status, 200);
      assert.match(await stopping.text(), /Generation stopped/);
      const plugins = await (
        await request("/chats", {
          model: "gpt4",
          mode: "plugins",
          plugins: ["convert_units"],
        })
      ).json();
      const p = await request("/chats/" + plugins.id + "/messages", {
        text: "TEST_FIXTURE convert",
      });
      const ps = await p.text();
      assert.match(ps, /1000/);
      assert.match(ps, /"kind":"plugin"/);
      // DeepSeek Search API key config, live test endpoint, masking, and Internet Research plugin roundtrip
      const savedSearch = await request(
        "/plugins/internet-research/config",
        {
          apiKey: "sk-test-deepseek-9999",
          baseURL: "http://127.0.0.1:3185",
        },
        a,
        "PUT"
      );
      assert.equal(savedSearch.status, 200);
      const searchStatus = await savedSearch.json();
      assert.equal(searchStatus.configured, true);
      assert.equal(searchStatus.source, "session");
      assert.equal(searchStatus.maskedKey, "sk-t••••9999");
      assert.ok(!JSON.stringify(searchStatus).includes("sk-test-deepseek-9999"));
      const testedSearch = await request("/plugins/internet-research/test", {});
      assert.equal(testedSearch.status, 200);
      const testPayload = await testedSearch.json();
      assert.equal(testPayload.ok, true);
      assert.equal(testPayload.count, 2);
      const webChat = await (
        await request("/chats", {
          model: "gpt4",
          mode: "plugins",
          plugins: ["internet_research"],
        })
      ).json();
      const webResp = await request("/chats/" + webChat.id + "/messages", {
        text: "TEST_FIXTURE search DeepSeek API",
      });
      const webSse = await webResp.text();
      assert.match(webSse, /Internet Research/);
      assert.match(webSse, /TEST FIXTURE DeepSeek Search Result/);
      const clearedSearch = await request(
        "/plugins/internet-research/config",
        undefined,
        a,
        "DELETE"
      );
      assert.equal((await clearedSearch.json()).configured, false);
      const edited = await request("/chats/" + c.id + "/messages", {
        action: "edit",
        messageId: full.messages[0].id,
        text: "TEST_FIXTURE edited",
      });
      await edited.text();
      const after = await (await request("/chats/" + c.id)).json();
      assert.equal(after.messages.length, 2);
      assert.equal(after.messages[0].text, "TEST_FIXTURE edited");
      const switched = await request("/chats/" + c.id + "/branch", {
        nodeId: full.messages[0].id,
      });
      assert.equal(switched.status, 200);
      const switchedChat = await switched.json();
      assert.equal(switchedChat.messages[0].id, full.messages[0].id);
      const savedCi = await request(
        "/custom-instructions",
        { about: "Quant analyst", response: "Be brief", enabled: true },
        a,
        "PUT"
      );
      assert.equal(savedCi.status, 200);
      const ciChat = await (
        await request("/chats", { model: "gpt4", mode: "default", plugins: [] })
      ).json();
      assert.equal(ciChat.customInstructions.enabled, true);
      const exported = await request("/export");
      assert.equal(exported.status, 200);
      const exportBody = await exported.json();
      assert.ok(exportBody.conversations.length >= 2);
      await request("/chats/" + c.id, { title: "Renamed" }, a, "PATCH");
      assert.equal(
        (await (await request("/chats/" + c.id)).json()).title,
        "Renamed"
      );
      assert.equal(
        (await request("/chats/" + c.id, undefined, a, "DELETE")).status,
        200
      );
      assert.equal((await request("/files/" + artifact.id)).status, 404);
      assert.equal((await request("/chats/" + c.id)).status, 404);
    } finally {
      child.kill("SIGTERM");
      await new Promise<void>((resolve) => child.once("exit", () => resolve()));
      await new Promise<void>((resolve) =>
        fixture.server.close(() => resolve())
      );
      await rm(data, { recursive: true, force: true });
    }
  }
);
