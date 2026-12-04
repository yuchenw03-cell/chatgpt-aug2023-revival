import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import multer from "multer";
import { timingSafeEqual } from "node:crypto";
import path from "node:path";
import { z, ZodError } from "zod";
import OpenAI from "openai";
import { config } from "./config.ts";
import {
  db,
  chat,
  save,
  list,
  listVisible,
  file,
  files,
  newSession,
  session,
  hash,
  queue,
  randomUUID,
  getCustomInstructions,
  setCustomInstructions,
  getSearchPluginConfig,
  getSearchPluginStatus,
  getPluginPrefs,
  setPluginPrefs,
  setSearchPluginConfig,
  ownerForSession,
  getUserById,
  registerUser,
  authenticateUser,
  getOrCreateDemoUser,
  bindSessionUser,
  listInvoices,
  upgradeUserToPlus,
  setUserPlan,
  shareForChat,
  upsertShare,
  listShares,
  deleteShare,
  deleteAllShares,
  reportShare,
  getShare,
  deleteSharesForChat,
  usageSince,
  recordUsage,
  pruneUsage,
  deleteUserAccount,
  type Session,
  type StoredFile,
} from "./store.ts";
import { exportChatHtml, zipStore } from "./zip.ts";
import {
  appendMessageNode,
  ensureTree,
  switchBranch,
  syncActiveNodes,
  capWindow,
  tokenChunks,
} from "./chat-helpers.ts";
import { classifyGenerationError } from "./errors.ts";
import {
  client,
  generate,
  generateTitle,
  generateSuggestions,
  upload,
  filePath,
  publicFile,
  removeLocalFile,
  flushRemoteCleanup,
  tokenStats,
  budgetStats,
} from "./provider.ts";
import {
  plugins,
  testDeepSeekSearchConfig,
  validPluginIds,
} from "./plugins.ts";
import { promptProfiles } from "./prompts.ts";
import {
  generatingChats,
  localContainer,
  reapOrphanSandboxes,
  removeSandbox,
  SandboxError,
  sandboxHealth,
  invalidateSandboxHealth,
} from "./docker-sandbox.ts";
import type { Chat, Message } from "../shared/types.ts";
export const app = express();
app.disable("x-powered-by");
const production = process.env.NODE_ENV === "production";
app.use(
  helmet({
    contentSecurityPolicy: production
      ? {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", "data:"],
            connectSrc: ["'self'"],
            fontSrc: ["'self'", "data:"],
            objectSrc: ["'none'"],
            frameAncestors: ["'none'"],
            upgradeInsecureRequests: null,
          },
        }
      : false,
    hsts: config.secureCookie ? undefined : false,
    crossOriginEmbedderPolicy: false,
  })
);
const allowedOrigins = config.origins.map((value) => new URL(value));
app.use((req, res, next) => {
  // Each request must arrive through one of the APP_ORIGIN hosts, and a
  // browser Origin header (if any) must match that same origin.
  const origin = allowedOrigins.find((o) => o.host === req.headers.host);
  if (!origin) return res.status(403).json({ error: "Host not allowed" });
  if (req.headers.origin && req.headers.origin !== origin.origin)
    return res.status(403).json({ error: "Origin not allowed" });
  if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
  next();
});
app.use(
  "/api",
  rateLimit({
    windowMs: 60000,
    limit: 180,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  })
);
app.use(express.json({ limit: "256kb" }));
const cookie = (token: string) =>
  `revival_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(
    config.sessionTTL / 1000
  )}${config.secureCookie ? "; Secure" : ""}`;
app.use("/api", (req, res, next) => {
  const token = req.headers.cookie
    ?.split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith("revival_session="))
    ?.slice(16);
  let s = token ? session(token) : undefined;
  if (!s) {
    const fresh = newSession();
    s = fresh;
    res.setHeader("Set-Cookie", cookie(fresh.token));
  }
  res.locals.session = s;
  if (
    !["GET", "HEAD"].includes(req.method) &&
    req.get("X-Revival-CSRF") !== s.csrf
  )
    return res
      .status(403)
      .json({ error: "Invalid CSRF token. Reload the page." });
  if (!s.authenticated && !["/bootstrap", "/login"].includes(req.path))
    return res.status(401).json({ error: "Private access password required" });
  next();
});
app.get("/api/bootstrap", (_req, res) => {
  const s: Session = res.locals.session;
  const owner = ownerForSession(s);
  const user = s.authenticated && s.user_id ? getUserById(s.user_id) : undefined;
  res.json({
    csrf: s.csrf,
    configured: Boolean(client),
    requiresLogin: !s.authenticated,
    models: config.models,
    codeModel: config.codeModel,
    codeExecutor: config.codeExecutor,
    responsesStateMode: config.responsesStateMode,
    promptProfiles,
    plugins,
    pluginPrefs: s.authenticated ? getPluginPrefs(owner) : null,
    imageModel: config.imageModel || undefined,
    searchPlugin: s.authenticated
      ? getSearchPluginStatus(owner)
      : {
          configured: false,
          source: "none" as const,
          baseURL: config.deepseekSearchBaseURL,
        },
    user,
    invoices: user ? listInvoices(user.id) : [],
    maxUploadBytes: config.maxUploadBytes,
    suggestedReplies: config.suggestedReplies,
    promptCache: {
      keyEnabled: config.promptCacheKey && !tokenStats.cacheKeyRejected,
      keyRejected: tokenStats.cacheKeyRejected,
      retention: config.promptCacheRetention || "default",
      requests: tokenStats.requests,
      inputTokens: tokenStats.inputTokens,
      cachedTokens: tokenStats.cachedTokens,
      outputTokens: tokenStats.outputTokens,
    },
    toolBudget: {
      mode: config.toolBudgetMode,
      fixedRounds: config.maxToolRounds,
      fixedCalls: config.maxToolCalls,
      last: budgetStats.last,
    },
    gpt4Cap: config.gpt4Cap
      ? {
          messages: config.gpt4Cap.messages,
          hours: config.gpt4Cap.windowMs / 3600000,
        }
      : undefined,
    sessionExpires: s.expires,
    loginAt: s.user_id && s.logged_in_at ? s.logged_in_at : undefined,
    customInstructions: s.authenticated
      ? getCustomInstructions(owner)
      : undefined,
  });
});
const registerSchema = z
  .object({
    email: z.string().trim().email().max(160),
    password: z.string().min(6).max(200),
    name: z.string().trim().max(60).optional(),
  })
  .strict();
const authLoginSchema = z
  .object({
    email: z.string().trim().email().max(160),
    password: z.string().min(1).max(200),
  })
  .strict();
app.post(
  "/api/auth/register",
  rateLimit({ windowMs: 60000, limit: 15, legacyHeaders: false }),
  (req, res) => {
    const value = registerSchema.parse(req.body);
    try {
      const user = registerUser(value.email, value.password, value.name);
      bindSessionUser(res.locals.session.id, user.id);
      res.status(201).json({ user, invoices: [] });
    } catch (e) {
      res.status(409).json({
        error: e instanceof Error ? e.message : "Could not create account",
      });
    }
  }
);
app.post(
  "/api/auth/login",
  rateLimit({ windowMs: 60000, limit: 20, legacyHeaders: false }),
  (req, res) => {
    const value = authLoginSchema.parse(req.body);
    const user = authenticateUser(value.email, value.password);
    if (!user) {
      return res.status(401).json({ error: "Wrong email or password" });
    }
    bindSessionUser(res.locals.session.id, user.id);
    res.json({ user, invoices: listInvoices(user.id) });
  }
);
app.post(
  "/api/auth/demo",
  rateLimit({ windowMs: 60000, limit: 20, legacyHeaders: false }),
  (_req, res) => {
    const user = getOrCreateDemoUser();
    bindSessionUser(res.locals.session.id, user.id);
    res.json({ user, invoices: listInvoices(user.id) });
  }
);
app.post("/api/auth/logout", (_req, res) => {
  bindSessionUser(res.locals.session.id, null);
  res.json({ ok: true });
});
const upgradeSchema = z
  .object({
    cardLast4: z.string().regex(/^\d{4}$/),
    cardBrand: z.string().trim().min(1).max(30).default("Visa"),
  })
  .strict();
app.post(
  "/api/billing/upgrade",
  rateLimit({ windowMs: 60000, limit: 15, legacyHeaders: false }),
  (req, res) => {
    const s: Session = res.locals.session;
    if (!s.user_id) {
      return res
        .status(401)
        .json({ error: "Sign in to a Revival account before upgrading." });
    }
    const { cardLast4, cardBrand } = upgradeSchema.parse(req.body);
    const result = upgradeUserToPlus(s.user_id, cardLast4, cardBrand);
    res.json(result);
  }
);
app.post("/api/billing/downgrade", (_req, res) => {
  const s: Session = res.locals.session;
  if (!s.user_id) {
    return res
      .status(401)
      .json({ error: "Sign in to a Revival account first." });
  }
  const user = setUserPlan(s.user_id, "free");
  res.json({ user, invoices: listInvoices(user.id) });
});
function validateSearchBaseURL(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  const parsed = new URL(trimmed);
  if (!["http:", "https:"].includes(parsed.protocol))
    throw new Error("Base URL must use http or https");
  if (
    parsed.protocol !== "https:" &&
    !["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname)
  )
    throw new Error("Remote DeepSeek Search Base URL requires HTTPS");
  return trimmed;
}
const searchConfigSchema = z
  .object({
    apiKey: z.string().max(512).optional(),
    baseURL: z.string().max(512).optional(),
  })
  .strict();
app.put("/api/plugins/internet-research/config", (req, res) => {
  const value = searchConfigSchema.parse(req.body);
  let normalizedBase: string | undefined;
  if (value.baseURL !== undefined) {
    try {
      normalizedBase = validateSearchBaseURL(value.baseURL);
    } catch (e) {
      return res
        .status(400)
        .json({ error: e instanceof Error ? e.message : "Invalid Base URL" });
    }
  }
  const status = setSearchPluginConfig(ownerForSession(res.locals.session), {
    apiKey: value.apiKey,
    baseURL: normalizedBase,
  });
  res.json(status);
});
// Plugin store: installed / enabled plugins are saved per account.
const pluginPrefsSchema = z
  .object({
    installed: z.array(z.enum(validPluginIds as [string, ...string[]])).max(50),
    enabled: z.array(z.enum(validPluginIds as [string, ...string[]])).max(3),
  })
  .strict();
app.put("/api/plugins/prefs", (req, res) => {
  const value = pluginPrefsSchema.parse(req.body);
  const installed = [...new Set(value.installed)];
  const enabled = [...new Set(value.enabled)].filter((id) => installed.includes(id));
  res.json(setPluginPrefs(ownerForSession(res.locals.session), { installed, enabled }));
});
app.delete("/api/plugins/internet-research/config", (_req, res) => {
  const status = setSearchPluginConfig(ownerForSession(res.locals.session), {
    apiKey: "",
    baseURL: "",
  });
  res.json(status);
});
app.post(
  "/api/plugins/internet-research/test",
  rateLimit({ windowMs: 60000, limit: 10, legacyHeaders: false }),
  async (req, res) => {
    const value = searchConfigSchema.parse(req.body || {});
    const saved = getSearchPluginConfig(ownerForSession(res.locals.session));
    const apiKey = value.apiKey?.trim() || saved.apiKey;
    let baseURL = saved.baseURL;
    if (value.baseURL !== undefined && value.baseURL.trim()) {
      try {
        baseURL = validateSearchBaseURL(value.baseURL);
      } catch (e) {
        return res
          .status(400)
          .json({ error: e instanceof Error ? e.message : "Invalid Base URL" });
      }
    }
    if (!apiKey) {
      return res
        .status(400)
        .json({ error: "Enter a DeepSeek API key before testing." });
    }
    try {
      const result = await testDeepSeekSearchConfig(apiKey, baseURL);
      res.json({
        ok: true,
        count: result.count,
        sampleTitle: result.results[0]?.title || "",
      });
    } catch (e) {
      res.status(502).json({
        error:
          e instanceof Error
            ? e.message.slice(0, 300)
            : "DeepSeek Search API test failed",
      });
    }
  }
);
const customInstructionsSchema = z
  .object({
    about: z.string().max(1500),
    response: z.string().max(1500),
    enabled: z.boolean(),
  })
  .strict();
app.put("/api/custom-instructions", (req, res) => {
  const value = customInstructionsSchema.parse(req.body);
  res.json(setCustomInstructions(ownerForSession(res.locals.session), value));
});
// Local Python sandbox availability (Settings → Backend, composer notice).
app.get("/api/sandbox/health", async (req, res) => {
  if (config.codeExecutor !== "docker")
    return res.json({ ok: true, checkedAt: Date.now(), hosted: true });
  res.json(await sandboxHealth(req.query.refresh === "1"));
});
app.get("/api/export", (req, res) => {
  const owner = ownerForSession(res.locals.session);
  const fullChats = list(owner)
    .map((summary) => chat(summary.id, owner))
    .filter(Boolean);
  // Optional 2023-style export: a .zip with chat.html and JSON files.
  if (req.query.format === "zip") {
    const chats = fullChats as Chat[];
    const s = res.locals.session as Session;
    const account = s.user_id ? getUserById(s.user_id) : undefined;
    const json = (v: unknown) => Buffer.from(JSON.stringify(v, null, 2));
    const feedback = chats.flatMap((c) =>
      c.messages
        .filter((m) => m.feedback)
        .map((m) => ({
          conversation_id: c.id,
          message_id: m.id,
          rating: m.feedback === "up" ? "thumbsUp" : "thumbsDown",
          content: m.feedbackDetail || null,
        }))
    );
    const comparisons = chats.flatMap((c) =>
      c.messages
        .filter((m) => m.comparison)
        .map((m) => ({
          conversation_id: c.id,
          message_id: m.id,
          choice: m.comparison,
        }))
    );
    const zip = zipStore([
      { name: "chat.html", data: Buffer.from(exportChatHtml(chats)) },
      { name: "conversations.json", data: json(chats) },
      { name: "message_feedback.json", data: json(feedback) },
      { name: "model_comparisons.json", data: json(comparisons) },
      {
        name: "shared_conversations.json",
        data: json(
          listShares(owner).map((sh) => ({
            id: sh.id,
            conversation_id: sh.chatId,
            title: sh.title,
            created: sh.created,
          }))
        ),
      },
      {
        name: "user.json",
        data: json({
          id: account?.id ?? null,
          email: account?.email ?? null,
          name: account?.name ?? null,
          plan: account?.plan ?? null,
          created: account?.createdAt ?? null,
          custom_instructions: getCustomInstructions(owner),
        }),
      },
    ]);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="chatgpt-export-${new Date()
        .toISOString()
        .slice(0, 10)}.zip"`
    );
    return res.send(zip);
  }
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="chatgpt-revival-export-${new Date()
      .toISOString()
      .slice(0, 10)}.json"`
  );
  res.json({
    exportedAt: new Date().toISOString(),
    customInstructions: getCustomInstructions(owner),
    conversations: fullChats,
  });
});
app.post(
  "/api/login",
  rateLimit({ windowMs: 60000, limit: 8, legacyHeaders: false }),
  (req, res) => {
    const token = z
      .object({ token: z.string().max(512) })
      .parse(req.body).token;
    if (
      !timingSafeEqual(
        Buffer.from(hash(token)),
        Buffer.from(hash(config.accessToken))
      )
    )
      return res
        .status(401)
        .json({ error: "Incorrect private access password" });
    db.prepare("UPDATE sessions SET authenticated=1 WHERE id=?").run(
      res.locals.session.id
    );
    res.json({ ok: true });
  }
);
app.post("/api/logout", (_req, res) => {
  db.prepare("UPDATE sessions SET authenticated=0 WHERE id=?").run(
    res.locals.session.id
  );
  res.json({ ok: true });
});
app.get("/api/chats", (_req, res) =>
  res.json(listVisible(ownerForSession(res.locals.session)))
);
const createSchema = z
  .object({
    model: z.enum(["gpt35", "gpt4"]),
    mode: z.enum(["default", "code", "plugins"]),
    plugins: z
      .array(z.string().refine((id) => validPluginIds.includes(id)))
      .max(3)
      .default([]),
    // "Chat history & training" (per browser in 2023). false = unsaved chat.
    history: z.boolean().default(true),
  })
  .strict();
app.post("/api/chats", (req, res) => {
  const s: Session = res.locals.session;
  const owner = ownerForSession(s);
  const { history, ...value } = createSchema.parse(req.body);
  if (value.model === "gpt35" && value.mode !== "default")
    return res
      .status(400)
      .json({ error: "Beta modes require the historical GPT-4 label" });
  if (s.user_id) {
    const user = getUserById(s.user_id);
    if (
      user &&
      user.plan === "free" &&
      (value.model === "gpt4" || value.mode !== "default")
    ) {
      return res.status(403).json({
        error:
          "GPT-4, Code Interpreter, and Plugins require ChatGPT Plus ($20/mo simulated). Click Upgrade to Plus to unlock.",
      });
    }
  }
  if (list(owner).length >= 500)
    return res
      .status(429)
      .json({ error: "Conversation limit reached. Delete old chats first." });
  const now = Date.now();
  const customInstructions = getCustomInstructions(owner);
  const c: Chat = {
    id: randomUUID(),
    title: "New chat",
    ...value,
    messages: [],
    mapping: {},
    customInstructions: customInstructions.enabled
      ? customInstructions
      : undefined,
    created: now,
    updated: now,
    ...(history ? {} : { ephemeral: true }),
    backend:
      value.mode === "code" ? config.codeModel : config.models[value.model],
    codeExecutor: value.mode === "code" ? config.codeExecutor : undefined,
  };
  save(c, owner);
  res.status(201).json(c);
});
const active = new Map<
  string,
  { controller: AbortController; owner: string }
>();
const uploading = new Set<string>();
const deleting = new Set<string>();
function getChat(req: express.Request, res: express.Response) {
  if (req.method !== "GET" && deleting.has(String(req.params.id))) {
    res.status(409).json({ error: "Conversation update is in progress" });
    return;
  }
  const owner = ownerForSession(res.locals.session);
  const c = chat(String(req.params.id), owner);
  if (!c) {
    res.status(404).json({ error: "Conversation not found" });
    return;
  }
  // August 2023: a chat created with history off stops working after
  // 6 hours of inactivity (it is still purged later by cleanup()).
  if (
    c.ephemeral &&
    req.method !== "DELETE" &&
    !active.has(c.id) &&
    Date.now() - c.updated > config.ephemeralIdleMs
  ) {
    res.status(410).json({
      code: "history_off_expired",
      error:
        "Sorry, conversations created when Chat History is off expire after 6 hours of inactivity. Please start a new conversation to continue using ChatGPT.",
    });
    return;
  }
  // Empty legacy chats can adopt the newly configured local backend safely.
  if (c.mode === "code" && !c.messages.length && !c.containerId) {
    c.backend = config.codeModel;
    c.codeExecutor = config.codeExecutor;
    save(c, owner);
  }
  return c;
}
app.get("/api/chats/:id", (req, res) => {
  const c = getChat(req, res);
  if (c) res.json(c);
});
app.patch("/api/chats/:id", (req, res) => {
  const c = getChat(req, res);
  if (!c) return;
  if (active.has(c.id))
    return res.status(409).json({ error: "Stop generation first" });
  c.title = z
    .object({ title: z.string().trim().min(1).max(100) })
    .strict()
    .parse(req.body).title;
  save(c, ownerForSession(res.locals.session));
  res.json(c);
});
async function deleteChat(c: Chat, owner: string) {
  await retireContainer(c, owner);
  for (const f of files(c.id, owner)) await removeLocalFile(f);
  deleteSharesForChat(c.id, owner);
  db.prepare("DELETE FROM chats WHERE id=? AND owner=?").run(c.id, owner);
}
async function retireContainer(c: Chat, owner: string) {
  queue("container", c.containerId);
  if (c.containerId && localContainer(c.containerId))
    await removeSandbox(c.containerId, owner, c.id).catch(() => {});
}
app.delete("/api/chats/:id", async (req, res) => {
  const c = getChat(req, res);
  if (!c) return;
  const owner = ownerForSession(res.locals.session);
  if (active.has(c.id) || uploading.has(owner))
    return res.status(409).json({ error: "Stop generation or upload first" });
  deleting.add(c.id);
  try {
    await deleteChat(c, owner);
  } finally {
    deleting.delete(c.id);
  }
  res.json({ ok: true });
});
app.delete("/api/chats", async (_req, res) => {
  const owner = ownerForSession(res.locals.session);
  if (
    [...active.values()].some((v) => v.owner === owner) ||
    uploading.has(owner)
  )
    return res.status(409).json({ error: "Stop generation or upload first" });
  const items = list(owner);
  items.forEach((c) => deleting.add(c.id));
  try {
    for (const c of items) {
      const full = chat(c.id, owner);
      if (full) await deleteChat(full, owner);
    }
  } finally {
    items.forEach((c) => deleting.delete(c.id));
  }
  res.json({ ok: true });
});
// Optional "Delete account" (Settings → Optional features).
app.delete("/api/account", async (req, res) => {
  const s = res.locals.session as Session;
  const account = s.user_id ? getUserById(s.user_id) : undefined;
  if (!account) return res.status(401).json({ error: "Log in first" });
  const { email, confirm } = z
    .object({ email: z.string().max(320), confirm: z.string().max(20) })
    .strict()
    .parse(req.body);
  if (
    confirm !== "DELETE" ||
    email.trim().toLowerCase() !== account.email.toLowerCase()
  )
    return res
      .status(400)
      .json({ error: "Type your account email and DELETE to confirm." });
  if (account.email === "demo@revival.local")
    return res
      .status(403)
      .json({ error: "The demo account can't be deleted." });
  // August 2023: deleting requires a login within the last 10 minutes.
  if (!s.logged_in_at || Date.now() - s.logged_in_at > 10 * 60 * 1000)
    return res.status(403).json({
      code: "session_too_old",
      error:
        "Your login session is too old. Please log in again before deleting your account.",
    });
  const owner = ownerForSession(s);
  if (
    [...active.values()].some((v) => v.owner === owner) ||
    uploading.has(owner)
  )
    return res.status(409).json({ error: "Stop generation or upload first" });
  const items = list(owner);
  items.forEach((c) => deleting.add(c.id));
  try {
    for (const c of items) {
      const full = chat(c.id, owner);
      if (full) await deleteChat(full, owner);
    }
  } finally {
    items.forEach((c) => deleting.delete(c.id));
  }
  deleteUserAccount(account.id);
  res.json({ ok: true });
});
app.post("/api/chats/:id/reset", async (req, res) => {
  const c = getChat(req, res);
  if (!c) return;
  const owner = ownerForSession(res.locals.session);
  if (active.has(c.id) || uploading.has(owner))
    return res.status(409).json({ error: "Stop generation first" });
  deleting.add(c.id);
  try {
    await retireContainer(c, owner);
  } finally {
    deleting.delete(c.id);
  }
  delete c.containerId;
  delete c.containerUploads;
  c.containerExpired = false;
  c.codeExecutor = config.codeExecutor;
  if (c.mode === "code") c.backend = config.codeModel;
  for (const m of c.messages) delete m.responseId;
  if (c.mapping) {
    for (const node of Object.values(c.mapping)) delete node.message.responseId;
  }
  save(c, owner);
  res.json(c);
});
const uploadParser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes, files: 1, fields: 0, parts: 1 },
}).single("file");
app.post(
  "/api/chats/:id/files",
  (req, res, next) => {
    const c = getChat(req, res);
    if (!c) return;
    if (c.mode !== "code")
      return res
        .status(400)
        .json({ error: "Select Code Interpreter to upload files" });
    if (!client)
      return res
        .status(503)
        .json({ error: "Set OPENAI_API_KEY on the server before uploading" });
    const owner = ownerForSession(res.locals.session);
    if (active.has(c.id) || uploading.has(owner) || uploading.size >= 4)
      return res
        .status(409)
        .json({ error: "Another upload or generation is in progress" });
    uploading.add(owner);
    let parsing = true;
    req.once("aborted", () => {
      if (parsing) uploading.delete(owner);
    });
    uploadParser(req, res, (error) => {
      parsing = false;
      if (error || req.aborted) {
        uploading.delete(owner);
        return next(error || new Error("Upload interrupted"));
      }
      next();
    });
  },
  async (req, res) => {
    const owner = ownerForSession(res.locals.session);
    try {
      const c = getChat(req, res);
      if (!c) return;
      const f = req.file;
      if (!f || !f.size)
        return res.status(400).json({ error: "A non-empty file is required" });
      const used = db
        .prepare(
          "SELECT COALESCE(SUM(bytes),0) AS n,COUNT(*) AS count FROM files WHERE owner=?"
        )
        .get(owner) as { n: number; count: number };
      if (used.n + f.size > config.maxSessionBytes || used.count >= 50)
        return res.status(413).json({ error: "Session file quota exceeded" });
      // Exclude executable web documents (HTML/SVG/JS). Archives/Office docs stay inert bytes for sandbox analysis.
      if (
        !/\.(csv|tsv|txt|json|pdf|xlsx|xls|docx|pptx|zip|png|jpe?g|webp|gif|py|md)$/i.test(
          f.originalname
        )
      )
        return res.status(415).json({ error: "Unsupported file type" });
      res
        .status(201)
        .json(await upload(f.buffer, f.originalname, c, owner, f.mimetype));
    } finally {
      uploading.delete(owner);
    }
  }
);
app.delete("/api/files/:fileId", async (req, res) => {
  const f = file(String(req.params.fileId), ownerForSession(res.locals.session));
  if (!f) return res.status(404).json({ error: "File not found or expired" });
  if (active.has(f.chat) || uploading.has(f.owner))
    return res.status(409).json({ error: "Stop generation or upload first" });
  await removeLocalFile(f);
  res.json({ ok: true });
});
app.get("/api/files/:fileId", (req, res) => {
  const f = file(String(req.params.fileId), ownerForSession(res.locals.session));
  if (!f) return res.status(404).json({ error: "File not found or expired" });
  res.set("X-Content-Type-Options", "nosniff");
  if (
    req.query.inline === "1" &&
    ["image/png", "image/jpeg", "image/webp", "image/gif"].includes(f.mime)
  ) {
    res.type(f.mime);
    res.sendFile(filePath(f.id));
  } else res.download(filePath(f.id), f.name);
});
app.post("/api/chats/:id/branch", async (req, res) => {
  const c = getChat(req, res);
  if (!c) return;
  const owner = ownerForSession(res.locals.session);
  if (active.has(c.id) || uploading.has(owner))
    return res.status(409).json({ error: "Stop generation or upload first" });
  const { nodeId } = z.object({ nodeId: z.string().uuid() }).strict().parse(req.body);
  if (!switchBranch(c, nodeId))
    return res.status(404).json({ error: "Branch not found" });
  if (c.mode === "code" && c.containerId) {
    deleting.add(c.id);
    try {
      await retireContainer(c, owner);
    } finally {
      deleting.delete(c.id);
    }
    delete c.containerId;
    delete c.containerUploads;
    for (const m of c.messages) delete m.responseId;
  }
  syncActiveNodes(c);
  save(c, owner);
  res.json(c);
});
app.post("/api/chats/:id/messages/:messageId/feedback", (req, res) => {
  const c = getChat(req, res);
  if (!c) return;
  const { feedback, detail } = z
    .object({
      feedback: z.enum(["up", "down"]).nullable(),
      detail: z
        .object({
          text: z.string().trim().max(2000),
          reasons: z
            .array(z.enum(["harmful", "untrue", "unhelpful"]))
            .max(3),
        })
        .strict()
        .optional(),
    })
    .strict()
    .parse(req.body);
  ensureTree(c);
  const msgId = String(req.params.messageId);
  const target = c.messages.find((m) => m.id === msgId) || c.mapping?.[msgId]?.message;
  if (!target || target.role !== "assistant")
    return res.status(404).json({ error: "Assistant message not found" });
  // A changed (or cleared) rating invalidates the earlier written detail.
  if (detail) target.feedbackDetail = detail;
  else if (target.feedback !== (feedback ?? undefined))
    target.feedbackDetail = undefined;
  target.feedback = feedback ?? undefined;
  if (c.mapping?.[msgId]) {
    c.mapping[msgId].message.feedback = target.feedback;
    c.mapping[msgId].message.feedbackDetail = target.feedbackDetail;
  }
  save(c, ownerForSession(res.locals.session));
  res.json(c);
});
// "Was this response better or worse?" after a regeneration.
app.post("/api/chats/:id/messages/:messageId/comparison", (req, res) => {
  const c = getChat(req, res);
  if (!c) return;
  const { choice } = z
    .object({ choice: z.enum(["new", "original", "same"]) })
    .strict()
    .parse(req.body);
  ensureTree(c);
  const msgId = String(req.params.messageId);
  const target =
    c.messages.find((m) => m.id === msgId) || c.mapping?.[msgId]?.message;
  if (!target || target.role !== "assistant")
    return res.status(404).json({ error: "Assistant message not found" });
  target.comparison = choice;
  if (c.mapping?.[msgId]) c.mapping[msgId].message.comparison = choice;
  save(c, ownerForSession(res.locals.session));
  res.json(c);
});
// August 3, 2023 suggested replies. Requested by the page after a reply
// finishes, so generation and the Stop button are never held up by it.
app.post(
  "/api/chats/:id/messages/:messageId/suggestions",
  rateLimit({ windowMs: 60000, limit: 20, legacyHeaders: false }),
  async (req, res) => {
    const c = getChat(req, res);
    if (!c) return;
    const owner = ownerForSession(res.locals.session);
    const msgId = String(req.params.messageId);
    const last = c.messages.at(-1);
    if (!last || last.id !== msgId || last.role !== "assistant")
      return res.status(404).json({ error: "Assistant message not found" });
    if (last.suggestions?.length) return res.json({ suggestions: last.suggestions });
    if (!config.suggestedReplies || last.status !== "completed" || active.has(c.id))
      return res.json({ suggestions: [] });
    let suggestions: string[];
    try {
      suggestions = await generateSuggestions(c);
    } catch (e) {
      // Not cached: a later request may succeed.
      console.warn(
        "Suggested replies failed",
        e instanceof Error ? e.message.slice(0, 200) : "unknown error"
      );
      return res.json({ suggestions: [] });
    }
    if (!suggestions.length) return res.json({ suggestions: [] });
    // The conversation may have moved on while the model was answering.
    const fresh = chat(c.id, owner);
    const target = fresh?.messages.at(-1);
    if (!fresh || !target || target.id !== msgId || active.has(c.id))
      return res.json({ suggestions: [] });
    target.suggestions = suggestions;
    ensureTree(fresh);
    if (fresh.mapping?.[msgId]) fresh.mapping[msgId].message.suggestions = suggestions;
    save(fresh, owner);
    res.json({ suggestions });
  }
);
/* Shared links: owner-scoped management, link-holder read access. */
app.get("/api/chats/:id/share", (req, res) => {
  const c = getChat(req, res);
  if (!c) return;
  const share = shareForChat(c.id, ownerForSession(res.locals.session));
  res.json({ share: share || null });
});
app.post("/api/chats/:id/share", (req, res) => {
  const c = getChat(req, res);
  if (!c) return;
  if (active.has(c.id))
    return res.status(409).json({ error: "Wait for the response to finish" });
  if (!c.messages.length)
    return res.status(400).json({ error: "Nothing to share yet" });
  const { title, anonymous } = z
    .object({
      title: z.string().trim().min(1).max(100).optional(),
      anonymous: z.boolean().default(true),
    })
    .strict()
    .parse(req.body);
  const s: Session = res.locals.session;
  const account = s.user_id ? getUserById(s.user_id) : undefined;
  res.json(
    upsertShare(c, ownerForSession(s), title || c.title, {
      anonymous,
      authorName: account?.name,
    })
  );
});
app.delete("/api/shares", (_req, res) => {
  deleteAllShares(ownerForSession(res.locals.session));
  res.json({ ok: true });
});
// "Report content" on a shared page (stored for the server operator).
app.post(
  "/api/share/:shareId/report",
  rateLimit({ windowMs: 60000, limit: 10, legacyHeaders: false }),
  (req, res) => {
    const id = z.string().uuid().safeParse(String(req.params.shareId));
    if (!id.success || !getShare(id.data))
      return res.status(404).json({ error: "This shared link does not exist or was deleted." });
    const { reasons, text } = z
      .object({
        reasons: z
          .array(z.enum(["harmful", "sexual", "copyright", "other"]))
          .max(4)
          .default([]),
        text: z.string().max(2000).default(""),
      })
      .strict()
      .parse(req.body);
    reportShare(id.data, reasons, text.trim());
    console.log(`[report] shared link ${id.data}: ${reasons.join(",") || "-"}`);
    res.json({ ok: true });
  }
);
app.get("/api/shares", (_req, res) =>
  res.json(listShares(ownerForSession(res.locals.session)))
);
app.delete("/api/shares/:shareId", (req, res) => {
  const removed = deleteShare(
    String(req.params.shareId),
    ownerForSession(res.locals.session)
  );
  if (!removed) return res.status(404).json({ error: "Shared link not found" });
  res.json({ ok: true });
});
app.get("/api/share/:shareId", (req, res) => {
  const id = z.string().uuid().safeParse(String(req.params.shareId));
  const share = id.success ? getShare(id.data) : undefined;
  if (!share) return res.status(404).json({ error: "This shared link does not exist or was deleted." });
  res.json(share);
});
const sendSchema = z
  .object({
    text: z.string().trim().max(32000).default(""),
    files: z.array(z.string().uuid()).max(10).default([]),
    action: z
      .enum(["send", "regenerate", "edit", "continue"])
      .default("send"),
    messageId: z.string().uuid().optional(),
    // Settings → Optional features that the server acts on.
    options: z
      .object({
        verifyExecution: z.boolean().default(false),
        style2023: z.boolean().default(false),
        context8k: z.boolean().default(false),
        speed2023: z.boolean().default(false),
        adaptiveBudget: z.boolean().default(true),
        unlimitedGpt4: z.boolean().default(false),
        visionUploads: z.boolean().default(false),
      })
      .strict()
      .default({
        verifyExecution: false,
        style2023: false,
        context8k: false,
        speed2023: false,
        adaptiveBudget: true,
        unlimitedGpt4: false,
        visionUploads: false,
      }),
  })
  .strict();
app.post(
  "/api/chats/:id/messages",
  rateLimit({ windowMs: 60000, limit: 20, legacyHeaders: false }),
  async (req, res) => {
    const c = getChat(req, res);
    if (!c) return;
    const owner = ownerForSession(res.locals.session);
    const value = sendSchema.parse(req.body);
    if (!client)
      return res.status(503).json({
        error:
          "Backend not configured. Set OPENAI_API_KEY in the server .env file. No response or execution was fabricated.",
      });
    if (
      active.has(c.id) ||
      uploading.has(owner) ||
      [...active.values()].filter((v) => v.owner === owner).length >= 2
    )
      return res.status(409).json({ error: "Another request is in progress" });
    if (active.size >= 8)
      return res
        .status(429)
        .json({ error: "Server is busy. Try again later." });
    // Settings → Optional features → Unlimited GPT-4 messages lifts both the
    // per-chat message limit and the GPT4_CAP window for GPT-4 chats.
    const unlimited = c.model === "gpt4" && value.options.unlimitedGpt4;
    if (c.messages.length >= 200 && !unlimited)
      return res
        .status(413)
        .json({ error: "Conversation limit reached. Start a new chat." });
    // Optional 2023 GPT-4 cap ("50 messages every 3 hours"); off unless GPT4_CAP is set.
    const capNow = Date.now();
    if (config.gpt4Cap && c.model === "gpt4" && !unlimited) {
      const verdict = capWindow(
        usageSince(owner, "gpt4", capNow - config.gpt4Cap.windowMs),
        config.gpt4Cap,
        capNow
      );
      if (!verdict.allowed)
        return res.status(429).json({
          error: "You've reached the current usage cap for GPT-4.",
          code: "gpt4_cap",
          resetAt: verdict.resetAt,
        });
    }
    ensureTree(c);
    let answer: Message;
    const continuing = value.action === "continue";
    if (continuing) {
      const last = c.messages.at(-1);
      if (!last || last.role !== "assistant")
        return res.status(400).json({ error: "No assistant response to continue" });
      answer = last;
      answer.status = "working";
      answer.error = undefined;
      answer.errorCode = undefined;
      answer.errorDetail = undefined;
      answer.suggestions = undefined;
      answer.incomplete = false;
    } else if (value.action === "regenerate") {
      const index = c.messages.findLastIndex((m) => m.role === "user");
      if (index < 0)
        return res.status(400).json({ error: "No message to regenerate" });
      const parentUser = c.messages[index];
      answer = {
        id: randomUUID(),
        role: "assistant",
        text: "",
        parts: [],
        status: "working",
        work: [],
        artifacts: [],
      };
      appendMessageNode(c, answer, parentUser.id);
    } else if (value.action === "edit") {
      const index = c.messages.findIndex(
        (m) => m.id === value.messageId && m.role === "user"
      );
      if (index < 0 || !value.text)
        return res.status(400).json({ error: "Invalid message edit" });
      const original = c.messages[index];
      const parentId = c.mapping?.[original.id]?.parentId ?? null;
      const editedUser: Message = {
        id: randomUUID(),
        role: "user",
        text: value.text,
        files: original.files,
      };
      appendMessageNode(c, editedUser, parentId);
      answer = {
        id: randomUUID(),
        role: "assistant",
        text: "",
        parts: [],
        status: "working",
        work: [],
        artifacts: [],
      };
      appendMessageNode(c, answer, editedUser.id);
    } else {
      if (!value.text && !value.files.length)
        return res
          .status(400)
          .json({ error: "Enter a message or attach a file" });
      const attachments = value.files.map((id) => file(id, owner));
      if (
        attachments.some((f) => !f || f.chat !== c.id || Boolean(f.container))
      )
        return res.status(404).json({ error: "Uploaded file not found" });
      if (attachments.length && c.mode !== "code")
        return res
          .status(400)
          .json({ error: "Files require Code Interpreter" });
      const userMsg: Message = {
        id: randomUUID(),
        role: "user",
        text: value.text || "Please examine the attached files.",
        files: (attachments as StoredFile[]).map((f) => publicFile(f, "file")),
      };
      appendMessageNode(c, userMsg);
      answer = {
        id: randomUUID(),
        role: "assistant",
        text: "",
        parts: [],
        status: "working",
        work: [],
        artifacts: [],
      };
      appendMessageNode(c, answer, userMsg.id);
    }
    // A new branch must not retain Python variables created by the discarded future.
    if (value.action !== "send" && !continuing && c.containerId) {
      deleting.add(c.id);
      try {
        await retireContainer(c, owner);
      } finally {
        deleting.delete(c.id);
      }
      delete c.containerId;
      delete c.containerUploads;
      for (const m of c.messages) delete m.responseId;
    }
    if (config.gpt4Cap && c.model === "gpt4" && !unlimited)
      recordUsage(owner, "gpt4", capNow);
    syncActiveNodes(c);
    save(c, owner);
    const controller = new AbortController();
    active.set(c.id, { controller, owner });
    // Reply watchdogs: stop only when the reply has gone quiet for
    // REPLY_IDLE_TIMEOUT_MS or has run past REPLY_TIMEOUT_MS. A long answer
    // that keeps streaming, or keeps running tools, is left alone.
    let timedOut: false | "idle" | "total" = false;
    const stopFor = (why: "idle" | "total") => {
      if (timedOut || controller.signal.aborted) return;
      timedOut = why;
      controller.abort();
    };
    const timeout = setTimeout(() => stopFor("total"), config.replyTimeoutMs);
    let idleTimer = setTimeout(() => stopFor("idle"), config.replyIdleMs);
    let toolsRunning = 0;
    const progress = () => {
      clearTimeout(idleTimer);
      if (toolsRunning > 0) return; // a tool run has its own time limit
      idleTimer = setTimeout(() => stopFor("idle"), config.replyIdleMs);
    };
    const onToolActivity = (running: boolean) => {
      toolsRunning = Math.max(0, toolsRunning + (running ? 1 : -1));
      progress();
    };
    generatingChats.add(c.id);
    res.status(200).set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    const write = (event: string, data: unknown) => {
      progress();
      if (!res.destroyed && !res.writableEnded)
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    // Optional "2023 GPT-4 typing speed": events keep their order, text is
    // released at ~12 tokens/s. Stop (abort) flushes the rest at once.
    let paced: Promise<void> = Promise.resolve();
    const emit = !value.options.speed2023
      ? write
      : (event: string, data: unknown) => {
          paced = paced.then(async () => {
            if (event !== "delta" || controller.signal.aborted)
              return write(event, data);
            for (const chunk of tokenChunks((data as { text: string }).text)) {
              if (controller.signal.aborted || res.destroyed) {
                write(event, { text: chunk });
                continue;
              }
              write(event, { text: chunk });
              await new Promise((r) => setTimeout(r, 1000 / 12));
            }
          });
        };
    const heartbeat = setInterval(() => {
      if (!res.destroyed) res.write(": heartbeat\n\n");
    }, 15000);
    res.on("close", () => {
      if (!res.writableEnded) controller.abort();
    });
    emit("chat", c);
    try {
      await generate(c, answer, owner, controller.signal, emit, {
        continuing,
        verifyExecution: value.options.verifyExecution,
        style2023: value.options.style2023,
        context8k: value.options.context8k,
        adaptiveBudget: value.options.adaptiveBudget,
        visionUploads: value.options.visionUploads,
        onProgress: progress,
        onToolActivity,
      });
      answer.status = "completed";
    } catch (e) {
      if (
        c.codeExecutor === "docker" &&
        c.containerId &&
        controller.signal.aborted
      ) {
        c.containerExpired = true;
        queue("container", c.containerId);
        await removeSandbox(c.containerId, owner, c.id).catch(() => {});
      }
      answer.status = controller.signal.aborted ? "stopped" : "failed";
      const failure = classifyGenerationError(e, {
        timedOut: Boolean(timedOut),
        aborted: controller.signal.aborted,
        executor: c.codeExecutor === "docker" ? "docker" : "openai",
      });
      if (timedOut)
        failure.detail =
          (timedOut === "idle"
            ? `No output from the model for ${Math.round(config.replyIdleMs / 1000)} s (REPLY_IDLE_TIMEOUT_MS).`
            : `The reply ran longer than ${Math.round(config.replyTimeoutMs / 60000)} min (REPLY_TIMEOUT_MS).`) +
          (failure.detail ? `\n${failure.detail}` : "");
      answer.error = failure.error;
      answer.errorCode = failure.code;
      answer.errorDetail = failure.detail;
      if (failure.detail && failure.code !== "stopped")
        console.warn(`Generation failed [${failure.code}]`, failure.detail.split("\n")[0]);
      if (failure.code === "sandbox_unavailable") invalidateSandboxHealth();
      answer.work?.forEach((w) => {
        if (w.status === "working") {
          w.status = controller.signal.aborted ? "stopped" : "failed";
          w.phase = undefined;
        }
      });
      emit("failure", failure);
    } finally {
      clearTimeout(timeout);
      clearTimeout(idleTimer);
      generatingChats.delete(c.id);
      clearInterval(heartbeat);
      // July 2023: the sidebar kept "New chat" until the first reply, then a
      // generated title was typed in. Fall back to the first message.
      if (c.title === "New chat" && c.messages.length) {
        let title: string | undefined;
        // Unsaved (history-off) chats never reach the sidebar: skip the call.
        if (answer.status === "completed" && !res.destroyed && !c.ephemeral)
          title = await generateTitle(c).catch(() => undefined);
        c.title = title || c.messages[0].text.slice(0, 60) || "New chat";
        emit("title", { id: c.id, title: c.title });
      }
      syncActiveNodes(c);
      save(c, owner);
      emit("done", c);
      // Let paced text finish; Stop still works while it drains.
      await paced;
      active.delete(c.id);
      res.end();
    }
  }
);
app.post("/api/chats/:id/stop", (req, res) => {
  const c = getChat(req, res);
  if (!c) return;
  active.get(c.id)?.controller.abort();
  res.json({ ok: true });
});
// Periodic cleanup keeps expired sessions/files bounded; remote deletions retry.
let cleaning = false;
export async function cleanup() {
  if (cleaning || active.size || uploading.size) return;
  cleaning = true;
  try {
    const liveSandboxes = new Set<string>();
    for (const row of db.prepare("SELECT owner,body FROM chats").all() as {
      owner: string;
      body: string;
    }[]) {
      const c: Chat = JSON.parse(row.body);
      if (
        localContainer(c.containerId) &&
        !c.containerExpired &&
        Date.now() - (c.containerLastUsed || 0) > config.sandboxIdleMs
      ) {
        queue("container", c.containerId);
        c.containerExpired = true;
        save(c, row.owner);
      } else if (localContainer(c.containerId) && !c.containerExpired)
        liveSandboxes.add(c.containerId!);
    }
    // Containers no conversation references (deleted chats, interrupted
    // tests) would otherwise occupy a sandbox slot forever.
    if (config.codeExecutor === "docker")
      await reapOrphanSandboxes(liveSandboxes).catch(() => {});
    for (const f of db
      .prepare("SELECT * FROM files WHERE expires<?")
      .all(Date.now()) as StoredFile[])
      await removeLocalFile(f);
    for (const s of db
      .prepare("SELECT id FROM sessions WHERE expires<?")
      .all(Date.now()) as { id: string }[]) {
      for (const item of list(s.id)) {
        const full = chat(item.id, s.id);
        if (full) await deleteChat(full, s.id);
      }
      db.prepare("DELETE FROM sessions WHERE id=?").run(s.id);
    }
    pruneUsage(Date.now() - 7 * 24 * 3600000);
    // Unsaved chats ("Chat history & training" off) live for 30 days.
    for (const row of db
      .prepare(
        "SELECT id,owner FROM chats WHERE json_extract(body,'$.ephemeral')=1 AND updated<?"
      )
      .all(Date.now() - config.ephemeralRetentionMs) as {
      id: string;
      owner: string;
    }[]) {
      const full = chat(row.id, row.owner);
      if (full) await deleteChat(full, row.owner);
    }
    await flushRemoteCleanup();
  } finally {
    cleaning = false;
  }
}
setInterval(
  () =>
    void cleanup().catch(() =>
      console.error("Retention cleanup failed; will retry")
    ),
  60000
).unref();
app.all("/api/{*path}", (_req, res) =>
  res.status(404).json({ error: "API endpoint not found" })
);
if (production) {
  app.use(express.static(path.resolve("dist"), { index: false }));
  app.get("/{*path}", (_req, res) =>
    res.sendFile(path.resolve("dist/index.html"))
  );
} else {
  const { createServer } = await import("vite");
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.use(vite.middlewares);
}
app.use(
  (
    error: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    if (res.headersSent) return;
    if (error instanceof ZodError)
      return res.status(400).json({ error: "Invalid request fields" });
    if (error instanceof multer.MulterError)
      return res
        .status(413)
        .json({ error: "Upload exceeds the file size or count limit" });
    if (error instanceof SandboxError)
      return res.status(503).json({ error: error.message });
    if (error instanceof OpenAI.APIError)
      return res.status(502).json({
        error: `Provider request failed (${
          error.status || "network"
        }). Check the server configuration.`,
      });
    console.error(
      "Request failed",
      error instanceof Error ? error.name : "UnknownError"
    );
    res.status(500).json({ error: "Request failed. Check the server log." });
  }
);
app.listen(config.port, config.host, () => {
  console.log(
    `July 2023 Revival: ${config.origins.join("  ")}\nBackend: ${
      client
        ? "configured (not yet verified)"
        : "not configured — UI available, live chat disabled"
    }`
  );
  if (config.codeExecutor === "docker")
    void sandboxHealth().then((h) => {
      if (!h.ok)
        console.warn(
          `Code interpreter: ${h.reason}. Start it with: ${h.startCommand}`
        );
    });
});
