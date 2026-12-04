import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fixtureProvider } from "./fixture-provider.ts";

// 1×1 transparent PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64"
);

test(
  "Optional features → Let the model see uploaded images sends input_image parts",
  { timeout: 40000 },
  async () => {
    const fixture = fixtureProvider();
    await new Promise<void>((r) => fixture.server.listen(3232, "127.0.0.1", r));
    const data = await mkdtemp(path.join(tmpdir(), "revival-vision-"));
    const child = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
      env: {
        ...process.env,
        NODE_ENV: "production",
        OPENAI_API_KEY: "TEST_FIXTURE_ONLY",
        OPENAI_BASE_URL: "http://127.0.0.1:3232/v1",
        PORT: "3231",
        HOST: "127.0.0.1",
        APP_ORIGIN: "http://127.0.0.1:3231",
        DATA_DIR: data,
        ACCESS_TOKEN: "",
        CODE_EXECUTOR: "openai",
        SUGGESTED_REPLIES: "off",
      },
      stdio: "pipe",
    });
    let logs = "";
    child.stderr.on("data", (c) => (logs += c));
    const origin = "http://127.0.0.1:3231";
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
      };
      const post = (url: string, body: unknown) =>
        fetch(origin + "/api" + url, {
          method: "POST",
          headers:
            body instanceof FormData
              ? headers
              : { ...headers, "Content-Type": "application/json" },
          body: body instanceof FormData ? body : JSON.stringify(body),
        });
      const chat = await (
        await post("/chats", { model: "gpt4", mode: "code", plugins: [] })
      ).json();
      const upload = async (name: string, bytes: Buffer, type: string) => {
        const f = new FormData();
        f.append("file", new Blob([new Uint8Array(bytes)], { type }), name);
        const res = await post("/chats/" + chat.id + "/files", f);
        assert.equal(res.status, 201);
        return (await res.json()).id as string;
      };
      const imagesIn = (body: any) =>
        (Array.isArray(body.input) ? body.input : []).flatMap((i: any) =>
          Array.isArray(i.content)
            ? i.content.filter((p: any) => p.type === "input_image")
            : []
        );
      const lastTurn = () =>
        fixture.requests.filter((q) => q.url === "/v1/responses").at(-1)!.body;

      // Off (default): the picture only goes to the sandbox.
      const first = await upload("problems.png", PNG, "image/png");
      let res = await post("/chats/" + chat.id + "/messages", {
        text: "Solve the problems in this picture",
        files: [first],
      });
      assert.equal(res.status, 200);
      await res.text();
      assert.equal(imagesIn(lastTurn()).length, 0);

      // On: the same kind of upload also reaches the model as an image.
      const second = await upload("page2.png", PNG, "image/png");
      // A file that only claims to be an image is not sent.
      const fake = await upload("fake.png", Buffer.from("not an image"), "image/png");
      res = await post("/chats/" + chat.id + "/messages", {
        text: "And these",
        files: [second, fake],
        options: { visionUploads: true },
      });
      assert.equal(res.status, 200);
      await res.text();
      const images = imagesIn(lastTurn());
      assert.ok(images.length >= 1, "expected an input_image part");
      assert.ok(
        images.every((p: any) => p.image_url.startsWith("data:image/png;base64,iVBOR")),
        "only real PNG bytes are sent"
      );
      assert.equal(
        images.filter((p: any) => p.image_url.includes(Buffer.from("not an image").toString("base64"))).length,
        0
      );

      // A text-only model rejects images: the reply is retried without them.
      const third = await upload("page3.png", PNG, "image/png");
      res = await post("/chats/" + chat.id + "/messages", {
        text: "TEST_REJECT_IMAGES read this",
        files: [third],
        options: { visionUploads: true },
      });
      assert.equal(res.status, 200);
      assert.match(await res.text(), /"status":"completed"/);
      const retried = lastTurn();
      assert.equal(imagesIn(retried).length, 0);
      assert.match(JSON.stringify(retried.input), /does not accept image input/);
    } finally {
      child.kill();
      fixture.server.close();
      await rm(data, { recursive: true, force: true });
    }
  }
);
