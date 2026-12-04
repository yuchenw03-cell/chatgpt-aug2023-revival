import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fixtureProvider } from "./fixture-provider.ts";
import { executePlugin, PLUGIN_IMAGE, plugins, pluginToolDefinitions } from "../server/plugins.ts";

/** Swaps global fetch for canned JSON by URL pattern; returns the URLs asked for. */
function mockFetch(routes: Array<[RegExp, unknown, number?]>) {
  const original = globalThis.fetch;
  const seen: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    seen.push(url);
    const hit = routes.find(([re]) => re.test(url));
    if (!hit) return new Response("<html>not mocked</html>", { status: 502 });
    return new Response(JSON.stringify(hit[1]), { status: hit[2] ?? 200 });
  }) as typeof fetch;
  return { seen, restore: () => (globalThis.fetch = original) };
}

test("the four new plugins are in the store with their tools", () => {
  for (const id of ["image_generator", "market_quotes", "maps_routes", "qr_code"]) {
    const p = plugins.find((x) => x.id === id);
    assert.ok(p, id);
    assert.equal(pluginToolDefinitions([id]).length, 1, id);
  }
});

test("QR Code returns a PNG image that is not sent to the model", async () => {
  const out: any = await executePlugin(
    "qr_code",
    JSON.stringify({ text: "WIFI:T:WPA;S:Home;P:pw;;", label: "home wifi" })
  );
  const image = out[PLUGIN_IMAGE];
  assert.equal(image.mime, "image/png");
  assert.equal(image.name, "home-wifi.png");
  assert.equal(image.data.subarray(1, 4).toString("latin1"), "PNG");
  assert.equal(image.data.readUInt32BE(16), 512); // width from the IHDR chunk
  assert.equal(out.encodes, "wifi");
  assert.doesNotMatch(JSON.stringify(out), /PNG|data/);
  await assert.rejects(executePlugin("qr_code", JSON.stringify({ text: "x".repeat(1201) })));
});

test("Image Generator maps shapes to sizes and needs an image model", async () => {
  const sizes: Array<string | undefined> = [];
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const ctx = {
    generateImage: async (_p: string, _s?: AbortSignal, size?: string) => {
      sizes.push(size);
      return { data: png, mime: "image/png" };
    },
  };
  const out: any = await executePlugin(
    "generate_image",
    JSON.stringify({ prompt: "A red fox in snow, watercolour", shape: "portrait" }),
    ctx
  );
  assert.equal(out[PLUGIN_IMAGE].name, "A-red-fox-in-snow.png");
  await executePlugin("generate_image", JSON.stringify({ prompt: "x" }), ctx);
  assert.deepEqual(sizes, ["720x1280", undefined]);
  await assert.rejects(
    executePlugin("generate_image", JSON.stringify({ prompt: "x" })),
    /No image model/
  );
});

test("Market Quotes reads Yahoo chart data and resolves names by search", async () => {
  const chart = {
    chart: {
      result: [
        {
          meta: {
            symbol: "600519.SS",
            longName: "Kweichow Moutai Co., Ltd.",
            fullExchangeName: "Shanghai",
            instrumentType: "EQUITY",
            currency: "CNY",
            exchangeTimezoneName: "Asia/Shanghai",
            regularMarketPrice: 1500,
            regularMarketChangePercent: 1.234,
            regularMarketTime: 1764800000,
            fiftyTwoWeekHigh: 1568,
            fiftyTwoWeekLow: 1151,
          },
          timestamp: Array.from({ length: 60 }, (_, i) => 1760000000 + i * 86400),
          indicators: {
            quote: [{ close: Array.from({ length: 60 }, (_, i) => (i === 5 ? null : 1000 + i)) }],
          },
        },
      ],
    },
  };
  const m = mockFetch([
    [/v1\/finance\/search/, { quotes: [{ symbol: "600519.SS", longname: "Kweichow Moutai" }] }],
    [/chart\/MOUTAI/, { chart: { result: null, error: { code: "Not Found" } } }, 404],
    [/chart\/600519\.SS/, chart],
  ]);
  try {
    const out: any = await executePlugin(
      "market_quote",
      JSON.stringify({ operation: "quote", symbol: "Moutai", range: "3mo" })
    );
    assert.equal(out.symbol, "600519.SS");
    assert.equal(out.resolved_from, "Moutai");
    assert.equal(out.day_change_pct, 1.23);
    assert.equal(out.history.length, 30);
    assert.equal(out.history[0].close, 1000);
    assert.equal(out.range_change_pct, 50);
    assert.match(out.note, /not investment advice/);
    assert.ok(m.seen.some((u) => u.includes("range=3mo&interval=1d")));
  } finally {
    m.restore();
  }
});

test("Maps & Routes: nearby filters by category and radius; route returns distance and time", async () => {
  const m = mockFetch([
    [
      /photon\.komoot\.io/,
      {
        features: [
          {
            geometry: { coordinates: [121.4737, 31.2304] },
            properties: { name: "People's Square", city: "Shanghai", country: "China" },
          },
        ],
      },
    ],
    [
      /nominatim\.openstreetmap\.org/,
      [
        { name: "Far Cafe", category: "amenity", type: "cafe", lat: "31.2600", lon: "121.4737" },
        { name: "Near Cafe", category: "amenity", type: "cafe", lat: "31.2310", lon: "121.4737" },
        { name: "Art Centre", category: "amenity", type: "arts_centre", lat: "31.2305", lon: "121.4737" },
        { name: "Mid Cafe", category: "amenity", type: "cafe", lat: "31.2350", lon: "121.4737" },
      ],
    ],
    [/routing\.openstreetmap\.de\/routed-bike/, { code: "Ok", routes: [{ distance: 4321, duration: 1260 }] }],
  ]);
  try {
    const near: any = await executePlugin(
      "maps",
      JSON.stringify({ operation: "nearby", query: "People's Square", category: "cafe", radius_m: 1000 })
    );
    assert.deepEqual(
      near.places.map((p: any) => p.name),
      ["Near Cafe", "Mid Cafe"]
    );
    assert.ok(m.seen.some((u) => u.includes("bounded=1") && u.includes("q=cafe")));

    const route: any = await executePlugin(
      "maps",
      JSON.stringify({ operation: "route", from: "31.2304,121.4737", to: "People's Square", mode: "bike" })
    );
    assert.equal(route.distance_km, 4.3);
    assert.equal(route.duration_min, 21);
    assert.match(route.directions, /engine=fossgis_osrm_bike/);
    assert.match(route.note, /without live traffic/);
  } finally {
    m.restore();
  }
});

test(
  "Image Generator and QR Code images become inline chat files",
  { timeout: 40000 },
  async () => {
    const fixture = fixtureProvider();
    await new Promise<void>((r) => fixture.server.listen(3262, "127.0.0.1", r));
    const data = await mkdtemp(path.join(tmpdir(), "revival-newplug-"));
    const child = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
      env: {
        ...process.env,
        NODE_ENV: "production",
        OPENAI_API_KEY: "TEST_FIXTURE_ONLY",
        OPENAI_BASE_URL: "http://127.0.0.1:3262/v1",
        PORT: "3261",
        HOST: "127.0.0.1",
        APP_ORIGIN: "http://127.0.0.1:3261",
        DATA_DIR: data,
        ACCESS_TOKEN: "",
        MODEL_IMAGE: "wan2.7-image",
        IMAGE_SIZE: "1024x1024",
        SUGGESTED_REPLIES: "off",
      },
      stdio: "pipe",
    });
    let logs = "";
    child.stderr.on("data", (c) => (logs += c));
    const origin = "http://127.0.0.1:3261";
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
      const req = (url: string, body?: unknown) =>
        fetch(origin + "/api" + url, {
          method: body ? "POST" : "GET",
          headers,
          body: body ? JSON.stringify(body) : undefined,
        });
      const runPlugin = async (plugin: string, text: string) => {
        const chat = await (await req("/chats", { model: "gpt4", mode: "plugins", plugins: [plugin] })).json();
        const sent = await req("/chats/" + chat.id + "/messages", { text });
        assert.equal(sent.status, 200);
        assert.match(await sent.text(), /"status":"completed"/);
        const after = await (await req("/chats/" + chat.id)).json();
        return after.messages.at(-1);
      };
      const images = () => fixture.requests.filter((q) => q.url === "/v1/images/generations");

      // Landscape asks the image model for 1280x720.
      let reply = await runPlugin("image_generator", "Paint a cat");
      let art = reply.artifacts.find((a: any) => a.source === "plugin");
      assert.ok(art, "generated image artifact: " + JSON.stringify(reply.work));
      assert.ok(reply.parts.some((p: any) => p.type === "image" && p.artifactId === art.id));
      assert.equal(images().at(-1)?.body.size, "1280x720");

      // A gateway that only draws squares falls back to IMAGE_SIZE.
      reply = await runPlugin("image_generator", "SQUARE_ONLY cat");
      assert.ok(reply.artifacts.some((a: any) => a.source === "plugin"));
      assert.deepEqual(
        images().slice(-2).map((q) => q.body.size),
        ["1280x720", "1024x1024"]
      );

      // QR Code: made locally, no image model call.
      const before = images().length;
      reply = await runPlugin("qr_code", "QR for my menu link");
      art = reply.artifacts.find((a: any) => a.source === "plugin");
      assert.equal(art?.name, "menu.png");
      assert.equal(images().length, before);
      const file = await fetch(origin + "/api/files/" + art.id + "?inline=1", { headers });
      assert.equal(file.headers.get("content-type"), "image/png");
    } finally {
      child.kill();
      fixture.server.close();
      await rm(data, { recursive: true, force: true });
    }
  }
);
