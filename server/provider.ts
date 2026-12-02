import OpenAI, { toFile } from "openai";
import type {
  Response as AIResponse,
  ResponseInput,
  Tool,
} from "openai/resources/responses/responses";
import { writeFile, unlink, readFile } from "node:fs/promises";
import path from "node:path";
import { config } from "./config.ts";
import {
  db,
  files,
  getSearchPluginConfig,
  queue,
  randomUUID,
  save,
  type StoredFile,
} from "./store.ts";
import {
  executePlugin,
  isToolAllowedForPlugins,
  pluginDisplayName,
  pluginToolDefinitions,
} from "./plugins.ts";
import {
  ensureSandbox,
  sandboxRPC,
  localContainer,
  removeSandbox,
  SandboxError,
} from "./docker-sandbox.ts";
import { buildInstructions, type ToolBudgetState } from "./prompts.ts";
import {
  appendNoticePart,
  appendTextPart,
  assignSandboxName,
  ensureImagePart,
  ensureWorkPart,
  extractPartialJsonString,
  isAutoPlotName,
  replaceImagePart,
} from "./chat-helpers.ts";
import type { Chat, Message, Work, Artifact } from "../shared/types.ts";
export const client = config.apiKey
  ? new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.baseURL,
      timeout: config.timeout,
      maxRetries: 0,
    })
  : undefined;
export const filePath = (id: string) => path.join(config.dataDir, "files", id);
export const safeName = (s: string) =>
  path
    .basename(s.replaceAll("\\", "/"))
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .slice(0, 180) || "file";
export const publicFile = (
  f: StoredFile,
  source: "inline-plot" | "file" = "file"
): Artifact => ({
  id: f.id,
  name: f.name,
  image: ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(
    f.mime
  ),
  size: f.bytes,
  source,
});
export async function upload(
  buffer: Buffer,
  name: string,
  chat: Chat,
  owner: string,
  mime: string
) {
  if (!client) throw new Error("Backend is not configured");
  const local = (chat.codeExecutor || config.codeExecutor) === "docker";
  if (local && buffer.length > 20 * 1024 ** 2)
    throw new SandboxError(
      "Local Python uploads are limited to 20 MB per file"
    );
  const remote = local
    ? undefined
    : await client.files.create({
        file: await toFile(buffer, safeName(name)),
        purpose: "user_data",
        expires_after: {
          anchor: "created_at",
          seconds: Math.max(3600, Math.floor(config.fileTTL / 1000)),
        },
      });
  const id = randomUUID();
  try {
    await writeFile(filePath(id), buffer, { mode: 0o600 });
    db.prepare("INSERT INTO files VALUES(?,?,?,?,?,?,?,?,?)").run(
      id,
      owner,
      chat.id,
      safeName(name),
      remote?.id || null,
      null,
      buffer.length,
      mime,
      Date.now() + config.fileTTL
    );
  } catch (e) {
    queue("file", remote?.id || null);
    await unlink(filePath(id)).catch(() => {});
    throw e;
  }
  return publicFile({
    id,
    owner,
    chat: chat.id,
    name: safeName(name),
    provider: remote?.id || null,
    container: null,
    bytes: buffer.length,
    mime,
    expires: Date.now() + config.fileTTL,
  });
}
async function boundedBody(
  response: globalThis.Response,
  max: number,
  signal: AbortSignal
) {
  if (Number(response.headers.get("content-length")) > max) {
    await response.body?.cancel();
    throw new Error("Generated file exceeds the size limit");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Empty generated file");
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > max) throw new Error("Generated file exceeds the size limit");
      parts.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return Buffer.concat(parts);
}
async function cacheArtifact(
  container: string,
  remoteId: string,
  name: string,
  c: Chat,
  owner: string,
  signal: AbortSignal,
  turnCache: Map<string, Artifact>
) {
  const cacheKey = `${container}:${remoteId}`;
  const existing = turnCache.get(cacheKey);
  if (existing) return existing;
  const meta = await client!.containers.files.retrieve(
    remoteId,
    { container_id: container },
    { signal }
  );
  const used = (
    db
      .prepare("SELECT COALESCE(SUM(bytes),0) AS n FROM files WHERE owner=?")
      .get(owner) as { n: number }
  ).n;
  if (
    meta.bytes > config.maxUploadBytes ||
    used + meta.bytes > config.maxSessionBytes
  )
    throw new Error("Generated file quota exceeded");
  const response = await client!.containers.files.content.retrieve(
    remoteId,
    { container_id: container },
    { signal }
  );
  const buffer = await boundedBody(
    response,
    Math.min(config.maxUploadBytes, config.maxSessionBytes - used),
    signal
  );
  const filename = safeName(name || meta.path),
    ext = path.extname(filename).toLowerCase();
  // Only raster images are ever rendered inline. HTML/SVG always download as attachments.
  const mime =
    (
      {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".gif": "image/gif",
      } as Record<string, string>
    )[ext] || "application/octet-stream";
  const id = randomUUID();
  await writeFile(filePath(id), buffer, { mode: 0o600 });
  try {
    const latestUsed = (
      db
        .prepare("SELECT COALESCE(SUM(bytes),0) AS n FROM files WHERE owner=?")
        .get(owner) as { n: number }
    ).n;
    if (latestUsed + buffer.length > config.maxSessionBytes)
      throw new Error("Generated file quota exceeded");
    db.prepare("INSERT INTO files VALUES(?,?,?,?,?,?,?,?,?)").run(
      id,
      owner,
      c.id,
      filename,
      remoteId,
      container,
      buffer.length,
      mime,
      Date.now() + config.fileTTL
    );
  } catch (e) {
    await unlink(filePath(id)).catch(() => {});
    throw e;
  }
  const artifact: Artifact = {
    id,
    name: filename,
    image: mime.startsWith("image/"),
    size: buffer.length,
    source: isAutoPlotName(filename) ? "inline-plot" : "file",
  };
  turnCache.set(cacheKey, artifact);
  return artifact;
}
async function cacheDockerArtifact(
  name: string,
  c: Chat,
  owner: string,
  signal: AbortSignal,
  source: "inline-plot" | "file" = "file"
): Promise<Artifact> {
  const used = db
    .prepare(
      "SELECT COALESCE(SUM(bytes),0) AS n,COUNT(*) AS count FROM files WHERE owner=?"
    )
    .get(owner) as { n: number; count: number };
  if (used.count >= 50) throw new SandboxError("Session file count exceeded");
  const result = await sandboxRPC<{ data: string }>(
    c,
    owner,
    { op: "get", path: name },
    signal
  );
  const buffer = Buffer.from(result.data, "base64");
  if (
    buffer.length > config.maxUploadBytes ||
    used.n + buffer.length > config.maxSessionBytes
  )
    throw new SandboxError("Generated file quota exceeded");
  const id = randomUUID(),
    filename = safeName(name);
  const mime =
    (
      {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".gif": "image/gif",
      } as Record<string, string>
    )[path.extname(filename).toLowerCase()] || "application/octet-stream";
  await writeFile(filePath(id), buffer, { mode: 0o600 });
  try {
    const latest = db
      .prepare(
        "SELECT COALESCE(SUM(bytes),0) AS n,COUNT(*) AS count FROM files WHERE owner=?"
      )
      .get(owner) as { n: number; count: number };
    if (latest.count >= 50 || latest.n + buffer.length > config.maxSessionBytes)
      throw new SandboxError("Generated file quota exceeded");
    db.prepare("INSERT INTO files VALUES(?,?,?,?,?,?,?,?,?)").run(
      id,
      owner,
      c.id,
      filename,
      null,
      c.containerId!,
      buffer.length,
      mime,
      Date.now() + config.fileTTL
    );
  } catch (e) {
    await unlink(filePath(id)).catch(() => {});
    throw e;
  }
  return {
    id,
    name: filename,
    image: mime.startsWith("image/"),
    size: buffer.length,
    source,
  };
}
type Emit = (type: string, data: unknown) => void;

function formatToolOutputWithBudget(
  payload: unknown,
  budget: ToolBudgetState
): string {
  const remainingRounds = Math.max(0, budget.maxRounds - budget.usedRounds);
  const remainingCalls = Math.max(0, budget.maxCalls - budget.usedCalls);
  const tripped =
    budget.tripped || remainingRounds === 0 || remainingCalls === 0;
  const budgetMeta = {
    rounds_used: budget.usedRounds,
    rounds_limit: budget.maxRounds,
    rounds_remaining: remainingRounds,
    calls_used: budget.usedCalls,
    calls_limit: budget.maxCalls,
    calls_remaining: remainingCalls,
    status: tripped
      ? "CIRCUIT_BREAKER_TRIPPED"
      : remainingRounds === 1 || remainingCalls <= 2
      ? "FINAL_ROUND_WARNING"
      : "OK",
    instruction: tripped
      ? "Tool call budget reached. Tool access is now paused for this turn. Do NOT call any more tools; immediately write a direct, thorough final report from the evidence already gathered."
      : remainingRounds === 1 || remainingCalls <= 2
      ? `Only ${remainingRounds} tool round(s) and ${remainingCalls} tool call(s) remain. Gather any critical missing evidence now or answer directly; after the next round, tool access will be revoked.`
      : `Remaining tool budget: ${remainingRounds} round(s), ${remainingCalls} call(s). Plan ahead to uncover all root causes within this limit.`,
  };
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    return JSON.stringify({
      ...(payload as Record<string, unknown>),
      _tool_budget: budgetMeta,
    });
  }
  return JSON.stringify({
    result: payload,
    _tool_budget: budgetMeta,
  });
}
const SESSION_EXPIRED = "Code interpreter session expired";
/** Starts over after an expired sandbox the way July 2023 did: the turn
 * continues in a fresh session, the transcript shows the expiry inline and
 * the model is told that earlier Python state is gone. */
function restartExpiredSession(
  c: Chat,
  answer: Message,
  input: ResponseInput,
  emit: (event: string, data: unknown) => void
) {
  delete c.containerId;
  delete c.containerUploads;
  c.containerExpired = false;
  appendNoticePart(answer, SESSION_EXPIRED);
  emit("breaker", { text: SESSION_EXPIRED });
  input.push({
    role: "user",
    content:
      "[System note] The previous Python session expired and a new one was started. Variables, imports and generated files from earlier turns are gone; uploaded files have been restored under /mnt/data. Re-run any setup code you need.",
  });
}

export async function generate(
  c: Chat,
  answer: Message,
  owner: string,
  signal: AbortSignal,
  emit: Emit,
  options: { continuing?: boolean } = {}
) {
  if (!client) throw new Error("Backend is not configured");
  const dockerCode =
    c.mode === "code" && (c.codeExecutor || "openai") === "docker";
  // Each turn snapshots files anew: Python may overwrite the same remote file ID.
  const turnCache = new Map<string, Artifact>();
  const preceding = c.messages.at(-3);
  const stateful = config.responsesStateMode === "stateful";
  let previous = options.continuing
    ? stateful && answer.responseId
      ? answer.responseId
      : undefined
    : stateful &&
      preceding?.role === "assistant" &&
      preceding.status === "completed"
    ? preceding.responseId
    : undefined;
  // A session already marked expired (idle reaper, timeout, Stop) restarts.
  let expiredHosted = c.mode === "code" && Boolean(c.containerExpired);
  if (c.mode === "code" && c.containerId && !dockerCode && !expiredHosted) {
    let expired = false;
    try {
      const meta = await client.containers.retrieve(c.containerId, { signal });
      expired = meta.status !== "running";
    } catch (e) {
      if (
        e instanceof OpenAI.APIError &&
        (e.status === 404 || e.status === 410)
      )
        expired = true;
      else throw e;
    }
    if (expired) expiredHosted = true;
  }
  const continueInstruction =
    "Continue generating seamlessly from exactly where you left off, without repeating what was already written.";
  let input: ResponseInput = options.continuing
    ? previous
      ? [{ role: "user", content: continueInstruction }]
      : [
          ...c.messages.map((m) => ({
            role: m.role,
            content: m.text || "[Attached file]",
          })),
          { role: "user", content: continueInstruction },
        ]
    : previous
    ? [{ role: "user", content: c.messages.at(-2)!.text }]
    : c.messages
        .filter((m) => m.id !== answer.id)
        .map((m) => ({ role: m.role, content: m.text || "[Attached file]" }));
  const uploads = files(c.id, owner).filter(
    (f) => !f.container && (dockerCode || f.provider)
  );
  if (expiredHosted) {
    if (dockerCode && c.containerId)
      await removeSandbox(c.containerId, owner, c.id).catch(() => {});
    restartExpiredSession(c, answer, input, emit);
  }
  if (dockerCode) {
    try {
      await ensureSandbox(c, owner, signal);
    } catch (e) {
      if (!(e instanceof SandboxError) || !c.containerExpired) throw e;
      restartExpiredSession(c, answer, input, emit);
      await ensureSandbox(c, owner, signal);
    }
    c.containerUploads ??= [];
    for (const f of uploads) {
      if (c.containerUploads.includes(f.id)) continue;
      await sandboxRPC(
        c,
        owner,
        {
          op: "put",
          path: assignSandboxName(c, f.id, f.name),
          data: (await readFile(filePath(f.id))).toString("base64"),
        },
        signal
      );
      c.containerUploads.push(f.id);
      save(c, owner);
    }
  }
  const autoContainer = c.mode === "code" && !c.containerId;
  if (uploads.length) {
    input.push({
      role: "user",
      content: `Available uploaded files: ${uploads
        .map((f) =>
          dockerCode ? `/mnt/data/${assignSandboxName(c, f.id, f.name)}` : f.name
        )
        .join(
          ", "
        )}. In Code Interpreter these files are supplied to the sandbox.`,
    });
  }
  const tools: Tool[] = dockerCode
    ? [
        {
          type: "function",
          name: "python",
          description:
            "Execute Python in a persistent isolated local sandbox. Use /mnt/data for files. Return real output, errors and generated files. No network access.",
          strict: true,
          parameters: {
            type: "object",
            properties: { code: { type: "string" } },
            required: ["code"],
            additionalProperties: false,
          },
        },
      ]
    : c.mode === "code"
    ? [
        {
          type: "code_interpreter",
          container: c.containerId || {
            type: "auto",
            file_ids: uploads.map((f) => f.provider!),
          },
        },
      ]
    : c.mode === "plugins"
    ? pluginToolDefinitions(c.plugins)
    : [];
  if (c.mode === "code" && c.containerId && !dockerCode) {
    c.containerUploads ??= [];
    for (const f of uploads) {
      if (c.containerUploads.includes(f.provider!)) continue;
      await client.containers.files.create(
        c.containerId,
        { file_id: f.provider! },
        { signal }
      );
      c.containerUploads.push(f.provider!);
    }
  }
  const hasFunctionTools = tools.some((t) => t.type === "function");
  let usedRounds = 0;
  let usedCalls = 0;
  let breakerTripped = false;
  while (true) {
    let completed: AIResponse | undefined;
    let incompleteResponse: AIResponse | undefined;
    const streamingCalls = new Map<
      string,
      { workId: string; rawArgs: string }
    >();
    const toolBudget: ToolBudgetState | undefined = hasFunctionTools
      ? {
          maxRounds: config.maxToolRounds,
          usedRounds,
          maxCalls: config.maxToolCalls,
          usedCalls,
          tripped: breakerTripped,
        }
      : undefined;
    const requestBase = {
      model: c.backend,
      input,
      previous_response_id: previous,
      stream: true as const,
      store: stateful,
      max_output_tokens: 8192,
      include:
        c.mode === "code" && !dockerCode
          ? (["code_interpreter_call.outputs"] as ("code_interpreter_call.outputs")[])
          : undefined,
      instructions: buildInstructions(c.mode, {
        timeoutMs: config.timeout,
        executor: dockerCode ? "docker" : "openai",
        customInstructions: c.customInstructions,
        toolBudget,
      }),
    };
    let stream;
    if (breakerTripped) {
      // Soft circuit breaker: strip tool access completely so the model must
      // report directly from gathered evidence. If a strict gateway requires
      // tool schemas whenever function_call_output appears in history, fall
      // back once to keeping the schema with tool_choice: "none".
      try {
        stream = await client.responses.create(
          { ...requestBase, tools: [] },
          { signal }
        );
      } catch (err) {
        if (
          err instanceof OpenAI.APIError &&
          err.status === 400 &&
          tools.length > 0
        ) {
          stream = await client.responses.create(
            { ...requestBase, tools, tool_choice: "none" },
            { signal }
          );
        } else {
          throw err;
        }
      }
    } else {
      stream = await client.responses.create(
        { ...requestBase, tools },
        { signal }
      );
    }
    for await (const event of stream) {
      if (event.type === "response.created") {
        if (stateful) {
          queue("response", event.response.id);
          (c.providerResponses ??= []).push(event.response.id);
        }
      }
      if (event.type === "response.output_text.delta") {
        appendTextPart(answer, event.delta);
        emit("delta", { text: event.delta });
      }
      if (
        event.type === "response.output_item.added" &&
        event.item.type === "code_interpreter_call"
      ) {
        if (dockerCode)
          throw new Error(
            "Provider returned an unregistered hosted Python tool"
          );
        const item = event.item;
        c.containerId = item.container_id;
        if (autoContainer) c.containerUploads = uploads.map((f) => f.provider!);
        const w: Work = {
          id: item.id,
          kind: "python",
          code: item.code || "",
          outputs: [],
          status: "working",
          phase: "writing",
        };
        answer.work!.push(w);
        ensureWorkPart(answer, w.id);
        emit("work", w);
      }
      if (
        dockerCode &&
        event.type === "response.output_item.added" &&
        event.item.type === "function_call" &&
        event.item.name === "python"
      ) {
        const item = event.item;
        const workId = item.call_id || item.id || randomUUID();
        let w = answer.work!.find((x) => x.id === workId);
        if (!w) {
          w = {
            id: workId,
            kind: "python",
            code: "",
            outputs: [],
            status: "working",
            phase: "writing",
          };
          answer.work!.push(w);
        }
        ensureWorkPart(answer, w.id);
        if (item.id) {
          streamingCalls.set(item.id, { workId: w.id, rawArgs: "" });
        }
        emit("work", w);
      }
      if (
        dockerCode &&
        event.type === "response.function_call_arguments.delta"
      ) {
        const tracked = streamingCalls.get(event.item_id);
        if (tracked) {
          tracked.rawArgs += event.delta;
          const partialCode = extractPartialJsonString(tracked.rawArgs, "code");
          if (partialCode !== undefined) {
            const w = answer.work!.find((x) => x.id === tracked.workId);
            if (w && w.code !== partialCode) {
              w.code = partialCode;
              emit("work", w);
            }
          }
        }
      }
      if (event.type === "response.code_interpreter_call_code.delta") {
        const w = answer.work!.find((w) => w.id === event.item_id);
        if (w) {
          w.code += event.delta;
          emit("work", w);
        }
      }
      if (
        event.type === "response.output_item.done" &&
        event.item.type === "code_interpreter_call"
      ) {
        if (dockerCode)
          throw new Error(
            "Provider returned an unregistered hosted Python tool"
          );
        const item = event.item;
        c.containerId = item.container_id;
        let w = answer.work!.find((w) => w.id === item.id);
        if (!w) {
          w = {
            id: item.id,
            kind: "python",
            code: "",
            outputs: [],
            status: "working",
          };
          answer.work!.push(w);
          ensureWorkPart(answer, w.id);
        }
        w.code = item.code || w.code;
        w.phase = undefined;
        w.status =
          item.status === "completed"
            ? "completed"
            : item.status === "failed"
            ? "failed"
            : "stopped";
        w.outputs = (item.outputs || [])
          .filter((o) => o.type === "logs")
          .map((o) => o.logs);
        emit("work", w);
      }
      if (event.type === "response.completed") {
        completed = event.response;
      }
      if (event.type === "response.failed")
        throw new Error("The model provider could not complete the response.");
      if (event.type === "response.incomplete") {
        incompleteResponse = event.response;
      }
      if (event.type === "error")
        throw new Error("The provider returned a streaming error.");
    }
    if (incompleteResponse) {
      answer.responseId = incompleteResponse.id;
      answer.incomplete = true;
      if (answer.text || answer.work?.length) {
        return;
      }
      throw new Error(
        "The provider stopped before completing the response (for example, an output limit)."
      );
    }
    if (!completed)
      throw new Error("The provider stream ended before completion.");
    answer.responseId = completed.id;
    answer.incomplete = false;
    previous = stateful ? completed.id : undefined;
    // Download artifacts immediately: the hosted container is ephemeral.
    for (const item of completed.output) {
      if (dockerCode && item.type === "code_interpreter_call")
        throw new Error("Provider returned an unregistered hosted Python tool");
      if (item.type === "code_interpreter_call")
        c.containerId = item.container_id;
      if (item.type === "message")
        for (const content of item.content) {
          if (content.type !== "output_text") continue;
          for (const a of content.annotations || []) {
            if (a.type !== "container_file_citation") continue;
            try {
              const artifact = await cacheArtifact(
                a.container_id,
                a.file_id,
                a.filename,
                c,
                owner,
                signal,
                turnCache
              );
              if (!answer.artifacts!.some((f) => f.id === artifact.id)) {
                answer.artifacts!.push(artifact);
                if (artifact.image) ensureImagePart(answer, artifact.id);
                emit("artifact", artifact);
              }
            } catch (e) {
              signal.throwIfAborted();
              emit("notice", {
                message: `A generated file could not be cached: ${safeName(
                  a.filename
                )}. It may have expired or exceeded the quota.`,
              });
            }
          }
        }
    }
    // Also list files for plots emitted only inside a code tool output (no text citation).
    if (c.mode === "code" && c.containerId && !dockerCode) {
      try {
        let count = 0;
        for await (const f of client.containers.files.list(
          c.containerId,
          { limit: 100 },
          { signal }
        )) {
          if (++count > 100) break;
          if (f.source === "user") continue;
          if (uploads.some((u) => u.name === safeName(f.path))) continue;
          const a = await cacheArtifact(
            c.containerId,
            f.id,
            f.path,
            c,
            owner,
            signal,
            turnCache
          );
          if (!answer.artifacts!.some((x) => x.id === a.id)) {
            answer.artifacts!.push(a);
            if (a.image) ensureImagePart(answer, a.id);
            emit("artifact", a);
          }
        }
      } catch (e) {
        signal.throwIfAborted();
        emit("notice", {
          message:
            "Some container files could not be cached. Existing downloaded files remain available until their retention deadline.",
        });
      }
    }
    // Once the soft circuit breaker has tripped, this final pass is strictly
    // for direct reporting; never execute additional tool calls.
    if (breakerTripped) {
      if (!answer.text.trim()) {
        const fallback =
          "Tool access reached the per-turn limit before a final summary was generated. You can expand the tool results above or ask a focused follow-up question to continue.";
        appendTextPart(answer, fallback);
        emit("delta", { text: fallback });
      }
      return;
    }
    const calls = completed.output.filter((o) => o.type === "function_call");
    if (!calls.length) return;
    usedRounds += 1;
    const allowedInRound = Math.max(0, config.maxToolCalls - usedCalls);
    const executedInRound = Math.min(calls.length, allowedInRound);
    const skippedInRound = Math.max(0, calls.length - allowedInRound);
    const projectedCalls = usedCalls + executedInRound;
    const willTripAfterRound =
      usedRounds >= config.maxToolRounds ||
      projectedCalls >= config.maxToolCalls ||
      skippedInRound > 0;
    const roundEndBudget: ToolBudgetState = {
      maxRounds: config.maxToolRounds,
      usedRounds,
      maxCalls: config.maxToolCalls,
      usedCalls: projectedCalls,
      tripped: willTripAfterRound,
    };
    // Gateways without previous_response_id need the original request and the
    // function-call items replayed alongside their matching tool results.
    input = stateful
      ? []
      : [
          ...input,
          ...completed.output.filter(
            (item) =>
              item.type === "message" ||
              item.type === "function_call" ||
              item.type === "reasoning"
          ),
        ];
    for (let callIdx = 0; callIdx < calls.length; callIdx++) {
      const call = calls[callIdx];
      if (callIdx >= allowedInRound) {
        input.push({
          type: "function_call_output",
          call_id: call.call_id,
          output: formatToolOutputWithBudget(
            {
              skipped: true,
              reason:
                "Per-turn tool call budget reached; this extra call was skipped and tool access is now paused.",
            },
            roundEndBudget
          ),
        });
        continue;
      }
      usedCalls += 1;
      if (dockerCode && call.name === "python") {
        const args = JSON.parse(call.arguments);
        if (typeof args.code !== "string" || args.code.length > 100000)
          throw new SandboxError("Invalid Python tool arguments");
        const trackedId = call.id ? streamingCalls.get(call.id)?.workId : undefined;
        let w = answer.work!.find(
          (x) => x.id === call.call_id || (trackedId && x.id === trackedId)
        );
        if (!w) {
          w = {
            id: call.call_id,
            kind: "python",
            code: args.code,
            outputs: [],
            status: "working",
            phase: "running",
          };
          answer.work!.push(w);
        } else {
          w.code = args.code;
          w.phase = "running";
          w.status = "working";
        }
        ensureWorkPart(answer, w.id);
        emit("work", w);
        const result = await sandboxRPC<{
          ok: boolean;
          logs: string;
          files: string[];
        }>(c, owner, { op: "run", code: args.code }, signal);
        w.outputs = [
          result.logs ||
            (result.ok ? "(No text output)" : "Python execution failed"),
        ];
        w.phase = undefined;
        w.status = result.ok ? "completed" : "failed";
        emit("work", w);
        const explicitImages = result.files.filter(
          (name) =>
            !isAutoPlotName(name) &&
            /\.(png|jpe?g|webp|gif)$/i.test(name)
        );
        const filteredFiles = explicitImages.length
          ? result.files.filter((name) => !isAutoPlotName(name))
          : result.files;
        for (const name of filteredFiles) {
          try {
            const source = isAutoPlotName(name) ? "inline-plot" : "file";
            const artifact = await cacheDockerArtifact(
              name,
              c,
              owner,
              signal,
              source
            );
            const prev = answer.artifacts!.find(
              (f) => f.name === artifact.name
            );
            answer.artifacts = answer.artifacts!.filter(
              (f) => f.name !== artifact.name
            );
            answer.artifacts.push(artifact);
            if (artifact.image) {
              if (prev) replaceImagePart(answer, prev.id, artifact.id);
              else ensureImagePart(answer, artifact.id);
            }
            emit("artifact", artifact);
          } catch (error) {
            signal.throwIfAborted();
            if (c.containerExpired) throw error;
            emit("notice", {
              message: "A generated file exceeded the download quota.",
            });
          }
        }
        input.push({
          type: "function_call_output",
          call_id: call.call_id,
          output: formatToolOutputWithBudget(
            {
              success: result.ok,
              output: result.logs,
              files: filteredFiles.map((p) => `sandbox:/mnt/data/${p}`),
            },
            roundEndBudget
          ),
        });
        continue;
      }
      if (!isToolAllowedForPlugins(call.name, c.plugins) || c.mode !== "plugins")
        throw new Error("Provider requested a tool that is not enabled");
      const w: Work = {
        id: call.call_id,
        kind: "plugin",
        name: pluginDisplayName(call.name),
        code: call.arguments,
        outputs: [],
        status: "working",
        phase: "running",
      };
      answer.work!.push(w);
      ensureWorkPart(answer, w.id);
      emit("work", w);
      let toolPayload: unknown;
      try {
        const searchCfg = getSearchPluginConfig(owner);
        const pluginOutput = await executePlugin(call.name, call.arguments, {
          deepseekSearch: {
            apiKey: searchCfg.apiKey,
            baseURL: searchCfg.baseURL,
          },
          signal,
        });
        w.outputs = [JSON.stringify(pluginOutput, null, 2)];
        w.phase = undefined;
        w.status = "completed";
        toolPayload = pluginOutput;
      } catch (err) {
        w.phase = undefined;
        const errMsg =
          err instanceof Error && err.message
            ? `Tool error: ${err.message.slice(0, 600)}`
            : "Tool error: invalid arguments or upstream tool failure.";
        w.outputs = [errMsg];
        w.status = "failed";
        toolPayload = { error: errMsg };
      }
      emit("work", w);
      input.push({
        type: "function_call_output",
        call_id: call.call_id,
        output: formatToolOutputWithBudget(toolPayload, roundEndBudget),
      });
    }
    if (willTripAfterRound) {
      breakerTripped = true;
      const breakerText =
        skippedInRound > 0
          ? `Tool call budget reached (${usedRounds}/${config.maxToolRounds} rounds, ${usedCalls}/${config.maxToolCalls} calls; ${skippedInRound} excess call${skippedInRound > 1 ? "s" : ""} skipped). Tool access paused — synthesizing direct report from gathered findings.`
          : `Tool call budget reached (${usedRounds}/${config.maxToolRounds} rounds, ${usedCalls}/${config.maxToolCalls} calls). Tool access paused — synthesizing direct report from gathered findings.`;
      appendNoticePart(answer, breakerText);
      emit("breaker", {
        text: breakerText,
        usedRounds,
        maxRounds: config.maxToolRounds,
        usedCalls,
        maxCalls: config.maxToolCalls,
      });
    }
  }
}
export async function removeLocalFile(f: StoredFile) {
  if (!f.container) queue("file", f.provider);
  await unlink(filePath(f.id)).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  db.prepare("DELETE FROM files WHERE id=?").run(f.id);
}
export async function flushRemoteCleanup() {
  for (const row of db
    .prepare("SELECT * FROM remote_cleanup LIMIT 100")
    .all() as { kind: string; id: string }[]) {
    // Responses are retained while a conversation references them. Their deletion is
    // queued at creation but held until the owning local conversation is removed.
    if (
      row.kind === "response" &&
      db
        .prepare("SELECT 1 FROM chats WHERE body LIKE ? LIMIT 1")
        .get(`%${row.id}%`)
    )
      continue;
    try {
      if (row.kind === "container" && localContainer(row.id))
        await removeSandbox(row.id);
      else if (!client) continue;
      else if (row.kind === "file") await client.files.delete(row.id);
      else if (row.kind === "container") await client.containers.delete(row.id);
      else await client.responses.delete(row.id);
      db.prepare("DELETE FROM remote_cleanup WHERE kind=? AND id=?").run(
        row.kind,
        row.id
      );
    } catch (e) {
      if (e instanceof OpenAI.APIError && [404, 410].includes(e.status || 0))
        db.prepare("DELETE FROM remote_cleanup WHERE kind=? AND id=?").run(
          row.kind,
          row.id
        );
    }
  }
}

/**
 * Generates the short sidebar title ChatGPT showed after the first reply
 * (typed in character by character on the client). Uses the GPT-3.5 label's
 * model, a small output budget and a hard timeout; returns undefined on any
 * failure so the caller can fall back to the first message.
 */
export async function generateTitle(c: Chat): Promise<string | undefined> {
  if (!client) return undefined;
  const user = c.messages.find((m) => m.role === "user");
  const assistant = c.messages.find((m) => m.role === "assistant");
  if (!user) return undefined;
  const response = await client.responses.create(
    {
      model: config.models.gpt35,
      instructions:
        "Write a concise title (2 to 6 words) for this conversation in the language of the user's message. Reply with the title only: no quotes, no trailing punctuation.",
      input: [
        {
          role: "user",
          content: `User: ${user.text.slice(0, 1200)}\n\nAssistant: ${(
            assistant?.text || ""
          ).slice(0, 800)}`,
        },
      ],
      max_output_tokens: 400,
      store: false,
    },
    { timeout: 15000, maxRetries: 0 }
  );
  const title = (response.output_text || "")
    .split("\n")
    .map((l) => l.trim())
    .find(Boolean)
    ?.replace(/^(title\s*:\s*)/i, "")
    .replace(/^["'“”「『*#\s]+|["'“”」』*.。\s]+$/g, "")
    .slice(0, 80);
  return title || undefined;
}

/** Parse a model reply into at most three short follow-up suggestions. */
export function parseSuggestions(raw: string): string[] {
  let items: unknown[] = [];
  const json = raw.match(/\[[\s\S]*\]/);
  if (json)
    try {
      const parsed = JSON.parse(json[0]);
      if (Array.isArray(parsed)) items = parsed;
    } catch {
      /* fall back to lines */
    }
  if (!items.length)
    items = raw.split("\n").map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, ""));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    const text = item.trim().replace(/^["'“”「]+|["'“”」]+$/g, "").trim();
    if (!text || text.length > 90 || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    out.push(text);
    if (out.length === 3) break;
  }
  return out;
}

/**
 * August 3, 2023 "suggested replies": short follow-ups the user might send
 * next. Uses the GPT-3.5 mapping, like title generation.
 */
export async function generateSuggestions(c: Chat): Promise<string[]> {
  if (!client) return [];
  const assistant = c.messages.at(-1);
  const user = c.messages.findLast((m) => m.role === "user");
  if (!assistant || assistant.role !== "assistant" || !user) return [];
  const response = await client.responses.create(
    {
      model: config.models.gpt35,
      instructions:
        "Suggest 2 or 3 short follow-up messages the USER might send next to go deeper on this conversation. Each is at most 10 words, written as the user, in the language of the user's message. Reply with a JSON array of strings only.",
      input: [
        {
          role: "user",
          content: `User: ${user.text.slice(0, 1200)}\n\nAssistant: ${assistant.text.slice(
            0,
            1600
          )}`,
        },
      ],
      max_output_tokens: 300,
      store: false,
    },
    { timeout: 15000, maxRetries: 0 }
  );
  return parseSuggestions(response.output_text || "");
}
