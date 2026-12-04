import { test } from "node:test";
import assert from "node:assert/strict";
import {
  executePlugin,
  isToolAllowedForPlugins,
  pluginDisplayName,
  pluginToolDefinitions,
  runPlugin,
} from "../server/plugins.ts";
test("unit converter respects dimensions and absolute zero", () => {
  assert.deepEqual(
    runPlugin("convert_units", '{"value":1,"from":"km","to":"m"}'),
    { value: 1, from: "km", to: "m", result: 1000 }
  );
  assert.equal(
    (runPlugin("convert_units", '{"value":32,"from":"F","to":"C"}') as any)
      .result,
    0
  );
  assert.throws(() =>
    runPlugin("convert_units", '{"value":1,"from":"kg","to":"km"}')
  );
  assert.throws(() =>
    runPlugin("convert_units", '{"value":-1,"from":"K","to":"C"}')
  );
  assert.throws(() =>
    runPlugin(
      "convert_units",
      '{"value":1,"from":"m","to":"km","__proto__":{}}'
    )
  );
});
test("world clock validates zone; unknown tools cannot execute", () => {
  assert.ok(
    (runPlugin("world_time", '{"timezone":"Asia/Shanghai"}') as any).time
  );
  assert.throws(() =>
    runPlugin("world_time", '{"timezone":"../../../etc/passwd"}')
  );
  assert.throws(() => runPlugin("exec", '{"command":"whoami"}'));
});
test("wolfram_math, diagram_maker, and deterministic finance calculations work safely", async () => {
  assert.equal(
    (
      runPlugin(
        "wolfram_math",
        '{"operation":"evaluate","expression":"(2 + 3) * 4 + 5! / 10"}'
      ) as any
    ).result,
    32
  );
  assert.deepEqual(
    (
      runPlugin(
        "wolfram_math",
        '{"operation":"solve_quadratic","a":1,"b":-5,"c":6}'
      ) as any
    ).roots,
    [3, 2]
  );
  assert.deepEqual(
    (runPlugin("wolfram_math", '{"operation":"primes","n":360}') as any)
      .factors,
    [2, 2, 2, 3, 3, 5]
  );
  assert.equal(
    (
      runPlugin(
        "wolfram_math",
        '{"operation":"matrix_det","matrix":[[3,8],[4,6]]}'
      ) as any
    ).determinant,
    -14
  );
  assert.throws(() =>
    runPlugin(
      "wolfram_math",
      '{"operation":"evaluate","expression":"process.exit(1)"}'
    )
  );
  const diag = runPlugin(
    "diagram_maker",
    '{"title":"Flow","mermaid":"flowchart LR\\n  A --> B"}'
  ) as any;
  assert.equal(diag.valid, true);
  assert.equal(diag.mermaid, "flowchart LR\n  A --> B");
  const drawn = (await executePlugin(
    "diagram_maker",
    '{"title":"Flow","mermaid":"flowchart LR\\n  A --> B"}'
  )) as any;
  assert.equal(drawn.mermaid, undefined); // the source goes to the chat part, not back to the model
  assert.match(drawn.status, /Rendered locally/);
  assert.throws(() =>
    runPlugin("diagram_maker", '{"mermaid":"<script>alert(1)</script>"}')
  );
  const loan = (await executePlugin(
    "finance_fx",
    '{"operation":"loan","principal":120000,"annual_rate_pct":6,"years":30}'
  )) as any;
  assert.equal(loan.monthly_payment, 719.46);
});
test("internet_research expands search/fetch tools and enforces key + SSRF guards", async () => {
  const defs = pluginToolDefinitions(["internet_research"]);
  assert.deepEqual(
    defs.map((d) => d.name),
    ["internet_search", "internet_fetch"]
  );
  assert.equal(
    isToolAllowedForPlugins("internet_search", ["internet_research"]),
    true
  );
  assert.equal(
    isToolAllowedForPlugins("internet_fetch", ["internet_research"]),
    true
  );
  assert.equal(pluginDisplayName("internet_search"), "Internet Research");
  await assert.rejects(
    executePlugin("internet_search", '{"query":"test"}', {
      deepseekSearch: { apiKey: "", baseURL: "https://api.deepseek.com" },
    }),
    /DeepSeek API key/
  );
  await assert.rejects(
    executePlugin("web_pilot_reader", '{"url":"http://127.0.0.1:3083/api/bootstrap"}'),
    /Private IP|blocked/i
  );
  await assert.rejects(
    executePlugin("web_pilot_reader", '{"url":"http://169.254.169.254/latest/meta-data/"}'),
    /Private IP|blocked/i
  );
});
