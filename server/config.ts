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
  origin: process.env.APP_ORIGIN || "http://127.0.0.1:3083",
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
  codeExecutor: codeExecutor as "openai" | "docker",
  dockerContext: process.env.DOCKER_CONTEXT || "colima-july2023-revival",
  dockerImage: process.env.DOCKER_SANDBOX_IMAGE || "july2023-python:1",
  sandboxIdleMs: number("SANDBOX_IDLE_MINUTES", 20, 1, 1440) * 60000,
  // Concurrent local Python containers. At the cap, the least recently used
  // idle sandbox is reclaimed instead of refusing the new conversation.
  maxSandboxes: number("MAX_SANDBOXES", 4, 1, 32),
  dataDir: path.resolve(process.env.DATA_DIR || "data"),
  maxUploadBytes: number("MAX_UPLOAD_MB", 20, 1, 100) * 1024 ** 2,
  maxSessionBytes: number("MAX_SESSION_MB", 100, 1, 1000) * 1024 ** 2,
  timeout: number("EXECUTION_TIMEOUT_MS", 120000, 1000, 300000),
  maxToolRounds: number("MAX_TOOL_ROUNDS", 5, 1, 12),
  maxToolCalls: number("MAX_TOOL_CALLS", 8, 1, 24),
  // August 3, 2023: "stay logged in longer" (the two-week logout was dropped).
  sessionTTL: number("SESSION_TTL_HOURS", 720, 1, 8760) * 3600000,
  // August 3, 2023 "suggested replies" (follow-up chips). SUGGESTED_REPLIES=off disables.
  suggestedReplies: (process.env.SUGGESTED_REPLIES || "on") !== "off",
  // Chats created with "Chat history & training" off are purged after this.
  ephemeralRetentionMs:
    number("EPHEMERAL_RETENTION_DAYS", 30, 1, 365) * 24 * 3600000,
  // Optional simulated GPT-4 message cap, e.g. "50/3h". Empty = off.
  gpt4Cap: parseCap(process.env.GPT4_CAP || ""),
  fileTTL: number("FILE_TTL_HOURS", 24, 1, 720) * 3600000,
};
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
