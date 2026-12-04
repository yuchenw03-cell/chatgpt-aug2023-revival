import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  historicalCodePrompt,
  applicationPrompt,
  buildInstructions,
  promptProfiles,
} from "../server/prompts.ts";

test("preserved Code Interpreter capture matches its raw Markdown source", () => {
  const raw = readFileSync(
    new URL(
      "../prompts/sources/code-interpreter-2023-07-12.quote.md",
      import.meta.url
    ),
    "utf8"
  );
  let expected = raw
    .trimEnd()
    .split("\n")
    .map((l) => (l.startsWith("> ") ? l.slice(2) : l.slice(1)))
    .join("\n");
  for (const delimiter of ["(", ")", "[", "]"])
    expected = expected.replaceAll("\\\\" + delimiter, "\\" + delimiter);
  assert.equal(historicalCodePrompt, expected + "\n");
  assert.equal(
    createHash("sha256").update(historicalCodePrompt).digest("hex"),
    promptProfiles.code.sha256
  );
  assert.match(historicalCodePrompt, /Current date: 2023-07-12/);
  assert.match(historicalCodePrompt, /Knowledge cutoff: 2021-09/);
  assert.match(historicalCodePrompt, /## python/);
});
test("captured instructions apply only to code mode and runtime additions are separate", () => {
  const instructions = buildInstructions("code", {
    timeoutMs: 1500,
    now: new Date("2026-12-01T04:00:00Z"),
  });
  assert.ok(instructions.startsWith(historicalCodePrompt));
  const adapter = instructions.slice(historicalCodePrompt.length);
  assert.match(adapter, /application additions/);
  // Day precision only, so the instruction prefix stays cacheable all day.
  assert.match(adapter, /Actual UTC date for this request: 2026-12-01\./);
  assert.doesNotMatch(adapter, /T04:00:00/);
  assert.match(adapter, /1.5 seconds/);
  assert.match(adapter, /code_interpreter/);
  const local = buildInstructions("code", { executor: "docker" });
  assert.ok(local.startsWith(historicalCodePrompt));
  assert.match(local, /registered python function/);
  assert.match(local, /host watchdog destroys the entire sandbox/);
  assert.equal(buildInstructions("default"), applicationPrompt);
  assert.equal(buildInstructions("plugins"), applicationPrompt);
  assert.doesNotMatch(applicationPrompt, /Current date: 2023-07-12|## python/);
});
