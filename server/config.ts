import path from "node:path";
const codeExecutor = process.env.CODE_EXECUTOR || "openai";
if (codeExecutor !== "openai" && codeExecutor !== "docker")
  throw new Error("CODE_EXECUTOR must be openai or docker");
const responsesStateMode = process.env.RESPONSES_STATE_MODE || "stateful";
if (responsesStateMode !== "stateful" && responsesStateMode !== "stateless")
  throw new Error("RESPONSES_STATE_MODE must be stateful or stateless");
const number = (name: string, fallback: number, min: number, max: number) => {
  const n = Number(process.env[name] || fallback);
  if (!Number.isFinite(n) || n < min || n > max)
    throw new Error(`Invalid ${name}`);
  return n;
};
const promptCacheRetention = process.env.PROMPT_CACHE_RETENTION || undefined;
const toolBudgetMode = process.env.TOOL_BUDGET_MODE || "adaptive";
if (toolBudgetMode !== "adaptive" && toolBudgetMode !== "fixed")
  throw new Error("TOOL_BUDGET_MODE must be adaptive or fixed");
const appOrigins = (process.env.APP_ORIGIN || "http://127.0.0.1:3083")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean)
  .map((value) => {
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error(`APP_ORIGIN contains an invalid URL: ${value}`);
    }
    if (!["http:", "https:"].includes(parsed.protocol))
      throw new Error(`APP_ORIGIN must use http or https: ${value}`);
    return parsed.origin;
  });
if (!appOrigins.length) throw new Error("APP_ORIGIN is empty.");
if (
  promptCacheRetention !== undefined &&
  promptCacheRetention !== "in_memory" &&
  promptCacheRetention !== "24h"
)
  throw new Error("PROMPT_CACHE_RETENTION must be in_memory or 24h");
function parseCap(raw: string) {
  if (!raw.trim()) return undefined;
  const m = /^\s*(\d{1,4})\s*\/\s*(\d{1,3})\s*h\s*$/i.exec(raw);
  if (!m || Number(m[1]) < 1 || Number(m[2]) < 1)
    throw new Error('Invalid GPT4_CAP (expected e.g. "50/3h")');
  return { messages: Number(m[1]), windowMs: Number(m[2]) * 3600000 };
}
export const config = {
  host: process.env.HOST || "127.0.0.1",
  port: number("PORT", 3083, 1024, 65535),
  // APP_ORIGIN may list several comma-separated origins (for example the
  // loopback address plus a LAN address). The first one is the primary origin.
  origin: appOrigins[0],
  origins: appOrigins,
  accessToken: process.env.ACCESS_TOKEN || "",
  secureCookie: process.env.COOKIE_SECURE === "true",
  apiKey: process.env.OPENAI_API_KEY || "",
  baseURL: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
  deepseekSearchApiKey:
    process.env.DEEPSEEK_SEARCH_API_KEY || process.env.DEEPSEEK_API_KEY || "",
  deepseekSearchBaseURL: (
    process.env.DEEPSEEK_SEARCH_BASE_URL || "https://api.deepseek.com"
  ).replace(/\/+$/, ""),
  responsesStateMode,
  models: {
    gpt35: process.env.MODEL_GPT35 || "gpt-4.1-mini",
    gpt4: process.env.MODEL_GPT4 || "gpt-4.1",
  },
  codeModel: process.env.MODEL_CODE || "gpt-4.1",
  // Diagrams plugin: images come from this model on the same API
  // (OPENAI_BASE_URL / OPENAI_API_KEY, /images/generations). Empty = no images.
  imageModel: process.env.MODEL_IMAGE ?? "wan2.7-image",
  imageSize: process.env.IMAGE_SIZE || "1024x1024",
  codeExecutor: codeExecutor as "openai" | "docker",
  dockerContext: process.env.DOCKER_CONTEXT || "colima-july2023-revival",
  dockerImage: process.env.DOCKER_SANDBOX_IMAGE || "july2023-python:2",
  // Per-container limits. /mnt/data and /tmp are tmpfs and count against memory.
  sandboxMemoryMb: number("SANDBOX_MEMORY_MB", 1024, 256, 16384),
  sandboxDataMb: number("SANDBOX_DATA_MB", 256, 32, 4096),
  sandboxCpus: number("SANDBOX_CPUS", 1, 0.25, 16),
  sandboxIdleMs: number("SANDBOX_IDLE_MINUTES", 20, 1, 1440) * 60000,
  // Concurrent local Python containers. At the cap, the least recently used
  // idle sandbox is reclaimed instead of refusing the new conversation.
  maxSandboxes: number("MAX_SANDBOXES", 4, 1, 32),
  dataDir: path.resolve(process.env.DATA_DIR || "data"),
  maxUploadBytes: number("MAX_UPLOAD_MB", 20, 1, 100) * 1024 ** 2,
  maxSessionBytes: number("MAX_SESSION_MB", 100, 1, 1000) * 1024 ** 2,
  // One Python run (sandbox RPC) and one provider connect.
  timeout: number("EXECUTION_TIMEOUT_MS", 120000, 1000, 300000),
  // Whole-reply watchdogs. A reply is stopped when the model sends nothing
  // for REPLY_IDLE_TIMEOUT_MS (time inside a tool run does not count: tools
  // have their own limits), or when it runs longer than REPLY_TIMEOUT_MS in
  // total. Until 2026-12-03 the whole reply was capped at
  // EXECUTION_TIMEOUT_MS, which cut off long multi-tool answers.
  replyIdleMs: number("REPLY_IDLE_TIMEOUT_MS", 300000, 1000, 1800000),
  replyTimeoutMs: number("REPLY_TIMEOUT_MS", 1800000, 60000, 7200000),
  maxToolRounds: number("MAX_TOOL_ROUNDS", 5, 1, 12),
  maxToolCalls: number("MAX_TOOL_CALLS", 8, 1, 24),
  // "adaptive": Code Interpreter replies get a tier budget from
  // server/complexity.ts, capped by ADAPTIVE_MAX_*. "fixed": MAX_TOOL_* always.
  // Plugins always use the fixed MAX_TOOL_* budget.
  toolBudgetMode: toolBudgetMode as "adaptive" | "fixed",
  adaptiveMaxRounds: number("ADAPTIVE_MAX_ROUNDS", 12, 1, 24),
  adaptiveMaxCalls: number("ADAPTIVE_MAX_CALLS", 24, 1, 48),
  // Python output sent back to the model is cut to about this many tokens
  // (head and tail kept); "Show work" still shows the full output.
  toolOutputModelTokens: number("TOOL_OUTPUT_MODEL_TOKENS", 6400, 500, 100000),
  // August 3, 2023: "stay logged in longer" (the two-week logout was dropped).
  sessionTTL: number("SESSION_TTL_HOURS", 720, 1, 8760) * 3600000,
  // August 3, 2023 "suggested replies" (follow-up chips). SUGGESTED_REPLIES=off disables.
  suggestedReplies: (process.env.SUGGESTED_REPLIES || "on") !== "off",
  // Chats created with "Chat history & training" off are purged after this.
  ephemeralRetentionMs:
    number("EPHEMERAL_RETENTION_DAYS", 30, 1, 365) * 24 * 3600000,
  // August 2023: history-off chats expire after 6 hours of inactivity.
  ephemeralIdleMs: number("EPHEMERAL_IDLE_HOURS", 6, 1, 720) * 3600000,
  // Optional simulated GPT-4 message cap, e.g. "50/3h". Empty = off.
  gpt4Cap: parseCap(process.env.GPT4_CAP || ""),
  fileTTL: number("FILE_TTL_HOURS", 24, 1, 720) * 3600000,
  // Prompt caching: a per-conversation prompt_cache_key helps the provider
  // reuse the cached prefix. PROMPT_CACHE_KEY=off stops sending it.
  promptCacheKey: (process.env.PROMPT_CACHE_KEY || "on") !== "off",
  // Optional longer cache lifetime on models that support it ("24h").
  promptCacheRetention: promptCacheRetention as "in_memory" | "24h" | undefined,
};
if (config.sandboxDataMb + 64 > config.sandboxMemoryMb - 192)
  throw new Error(
    "SANDBOX_DATA_MB plus 64 MB of /tmp must leave at least 192 MB of SANDBOX_MEMORY_MB for Python."
  );
if (
  !["127.0.0.1", "localhost", "::1"].includes(config.host) &&
  config.accessToken.length < 24
)
  throw new Error(
    "A non-loopback host requires ACCESS_TOKEN with at least 24 characters."
  );
for (const rawUrl of [config.baseURL, config.deepseekSearchBaseURL]) {
  const parsed = new URL(rawUrl);
  if (!["http:", "https:"].includes(parsed.protocol))
    throw new Error("Invalid provider URL");
  if (
    parsed.protocol !== "https:" &&
    !["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname)
  )
    throw new Error("Remote provider requires HTTPS");
}
