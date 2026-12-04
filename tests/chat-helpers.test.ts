import { test } from "node:test";
import assert from "node:assert/strict";
import {
  appendMessageNode,
  appendTextPart,
  assignSandboxName,
  ensureImagePart,
  ensureTree,
  ensureWorkPart,
  extractPartialJsonString,
  isAutoPlotName,
  projectMessages,
  switchBranch,
} from "../server/chat-helpers.ts";
import {
  applicationPrompt,
  buildInstructions,
  historicalCodePrompt,
} from "../server/prompts.ts";
import type { Chat, Message } from "../shared/types.ts";

test("extractPartialJsonString streams escaped Python code incrementally", () => {
  assert.equal(extractPartialJsonString('{"co', "code"), undefined);
  assert.equal(
    extractPartialJsonString('{"code":"import pandas as pd\\npri', "code"),
    "import pandas as pd\npri"
  );
  assert.equal(
    extractPartialJsonString('{"code":"print(\\"hi\\")\\', "code"),
    'print("hi")'
  );
  assert.equal(
    extractPartialJsonString('{"code":"x = 1\\nprint(x)"}', "code"),
    "x = 1\nprint(x)"
  );
  assert.equal(
    extractPartialJsonString('{"code":"\\u0041\\u00', "code"),
    "A"
  );
});

test("interleaved message parts preserve chronological text, work, and plot order", () => {
  const m: Message = { id: "m1", role: "assistant", text: "" };
  appendTextPart(m, "Let me ");
  appendTextPart(m, "load the CSV.");
  ensureWorkPart(m, "w1");
  appendTextPart(m, "Now plotting.");
  ensureWorkPart(m, "w2");
  ensureImagePart(m, "img1");
  appendTextPart(m, "Done!");

  assert.equal(m.text, "Let me load the CSV.Now plotting.Done!");
  assert.deepEqual(m.parts, [
    { type: "text", text: "Let me load the CSV." },
    { type: "work", workId: "w1" },
    { type: "text", text: "Now plotting." },
    { type: "work", workId: "w2" },
    { type: "image", artifactId: "img1" },
    { type: "text", text: "Done!" },
  ]);
  assert.equal(isAutoPlotName("plot-f3473a98d38a4ea5bc54a2996e13e952.png"), true);
  assert.equal(isAutoPlotName("chart.png"), false);
});

test("branch tree migrates legacy flat chats and switches sibling branches cleanly", () => {
  const chat: Chat = {
    id: "c1",
    title: "Branch test",
    model: "gpt4",
    mode: "code",
    plugins: [],
    backend: "gpt-4.1",
    created: 1,
    updated: 1,
    messages: [
      { id: "u1", role: "user", text: "v1 question" },
      { id: "a1", role: "assistant", text: "v1 answer" },
    ],
  };

  ensureTree(chat);
  assert.equal(chat.currentNodeId, "a1");

  // Regenerate creates sibling assistant node a2 under u1
  appendMessageNode(chat, { id: "a2", role: "assistant", text: "v2 answer" }, "u1");
  assert.deepEqual(
    chat.messages.map((m) => m.id),
    ["u1", "a2"]
  );
  assert.deepEqual(chat.mapping!["u1"].childrenIds, ["a1", "a2"]);

  // Switch back to v1 answer
  assert.equal(switchBranch(chat, "a1"), true);
  assert.deepEqual(
    chat.messages.map((m) => m.id),
    ["u1", "a1"]
  );

  // Edit root user message creates sibling root u2
  appendMessageNode(chat, { id: "u2", role: "user", text: "v2 question" }, null);
  appendMessageNode(chat, { id: "a3", role: "assistant", text: "v2 branch answer" }, "u2");
  assert.deepEqual(
    chat.messages.map((m) => m.id),
    ["u2", "a3"]
  );

  // Switch back to u1 selects latest leaf along u1 (a2)
  assert.equal(switchBranch(chat, "u1"), true);
  assert.deepEqual(
    projectMessages(chat).map((m) => m.id),
    ["u1", "a2"]
  );
});

test("custom instructions append cleanly without mutating historical Code Interpreter capture", () => {
  assert.equal(
    buildInstructions("default", {
      customInstructions: { about: "Data scientist", response: "Be terse", enabled: false },
    }),
    applicationPrompt
  );
  const withCustom = buildInstructions("code", {
    customInstructions: {
      about: "Data scientist in Tokyo",
      response: "Prefer concise bullet points",
      enabled: true,
    },
  });
  assert.ok(withCustom.startsWith(historicalCodePrompt));
  assert.match(withCustom, /Data scientist in Tokyo/);
  assert.match(withCustom, /Prefer concise bullet points/);
});

test("assignSandboxName keeps original upload names and suffixes collisions", () => {
  const chat = { containerNames: undefined } as unknown as Chat;
  assert.equal(assignSandboxName(chat, "a", "sales_2023.csv"), "sales_2023.csv");
  assert.equal(assignSandboxName(chat, "b", "sales_2023.csv"), "sales_2023 (1).csv");
  assert.equal(assignSandboxName(chat, "c", "sales_2023.csv"), "sales_2023 (2).csv");
  assert.equal(assignSandboxName(chat, "d", "README"), "README");
  assert.equal(assignSandboxName(chat, "e", "README"), "README (1)");
  // Stable across turns: the same file id keeps its first assigned name.
  assert.equal(assignSandboxName(chat, "b", "sales_2023.csv"), "sales_2023 (1).csv");
  assert.equal(assignSandboxName(chat, "f", "../evil.py"), ".._evil.py");
});

test("truncateForModel keeps head and tail of long output within the token budget", async () => {
  const { truncateForModel, estimateTokens, errorSignature } = await import(
    "../server/chat-helpers.ts"
  );
  const short = "x = 1\nprint(x)";
  assert.equal(truncateForModel(short, 6400), short);
  const long = Array.from({ length: 20000 }, (_, i) => `row ${i}: value`).join("\n");
  const cut = truncateForModel(long, 6400);
  assert.ok(cut.startsWith("row 0: value"));
  assert.ok(cut.endsWith("row 19999: value"));
  assert.match(cut, /\[\.\.\. \d+ characters truncated \.\.\.\]/);
  assert.ok(estimateTokens(cut) <= 6400 + 40);
  const cjk = "数据".repeat(10000);
  const cjkCut = truncateForModel(cjk, 1000);
  assert.ok(estimateTokens(cjkCut) <= 1000 + 40);

  assert.equal(
    errorSignature(
      "Traceback (most recent call last):\n  File \"<cell>\", line 1\nZeroDivisionError: division by zero\n"
    ),
    "ZeroDivisionError: division by zero"
  );
  assert.equal(
    errorSignature("KeyError: 'col'\n\nsome trailing note"),
    "KeyError: 'col'"
  );
  assert.equal(errorSignature(""), undefined);
});
