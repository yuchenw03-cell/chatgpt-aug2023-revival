import { DatabaseSync } from "node:sqlite";
import { mkdirSync, chmodSync } from "node:fs";
import {
  randomUUID,
  randomBytes,
  createHash,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import path from "node:path";
import { config } from "./config.ts";
import type {
  Chat,
  ChatSummary,
  CustomInstructions,
  Invoice,
  PlanTier,
  PluginPrefs,
  SearchPluginStatus,
  SharedChat,
  ShareSummary,
  UserAccount,
} from "../shared/types.ts";
mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
mkdirSync(path.join(config.dataDir, "files"), { recursive: true, mode: 0o700 });
export const db = new DatabaseSync(path.join(config.dataDir, "revival.sqlite"));
chmodSync(path.join(config.dataDir, "revival.sqlite"), 0o600);
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,csrf TEXT NOT NULL,expires INTEGER NOT NULL,authenticated INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES sessions(id),body TEXT NOT NULL,updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES sessions(id),chat TEXT NOT NULL, name TEXT NOT NULL,provider TEXT,container TEXT, bytes INTEGER NOT NULL,mime TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS remote_cleanup(kind TEXT NOT NULL,id TEXT NOT NULL,PRIMARY KEY(kind,id));
CREATE TABLE IF NOT EXISTS session_prefs(owner TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,custom_instructions TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS plugin_secrets(owner TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,deepseek_key TEXT NOT NULL DEFAULT '',deepseek_base_url TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,password_hash TEXT NOT NULL,salt TEXT NOT NULL,avatar_color TEXT NOT NULL,plan TEXT NOT NULL DEFAULT 'free',plus_since INTEGER,plus_renews_at INTEGER,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS shares(id TEXT PRIMARY KEY,owner TEXT NOT NULL,chat TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS model_usage(owner TEXT NOT NULL,model TEXT NOT NULL,at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS model_usage_owner ON model_usage(owner,model,at);
CREATE TABLE IF NOT EXISTS invoices(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,amount_cents INTEGER NOT NULL,currency TEXT NOT NULL,card_last4 TEXT NOT NULL,card_brand TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL,created_at INTEGER NOT NULL);`);
{
  const cols = db.prepare("PRAGMA table_info(sessions)").all() as {
    name: string;
  }[];
  if (!cols.some((c) => c.name === "user_id")) {
    db.exec("ALTER TABLE sessions ADD COLUMN user_id TEXT");
  }
  // Shared links: anonymous unless the owner chooses "Share your name".
  const shareCols = db.prepare("PRAGMA table_info(shares)").all() as {
    name: string;
  }[];
  if (!shareCols.some((c) => c.name === "anonymous")) {
    db.exec("ALTER TABLE shares ADD COLUMN anonymous INTEGER NOT NULL DEFAULT 1");
  }
  db.exec(
    "CREATE TABLE IF NOT EXISTS share_reports(id TEXT PRIMARY KEY,share TEXT NOT NULL,reasons TEXT NOT NULL,text TEXT NOT NULL,created INTEGER NOT NULL)"
  );
  // Plugin store: installed / enabled plugins follow the account.
  db.exec(
    "CREATE TABLE IF NOT EXISTS plugin_prefs(owner TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,installed TEXT NOT NULL,enabled TEXT NOT NULL,updated INTEGER NOT NULL)"
  );
  // When this session last logged in (Delete account needs a recent login).
  if (!cols.some((c) => c.name === "logged_in_at")) {
    db.exec("ALTER TABLE sessions ADD COLUMN logged_in_at INTEGER");
  }
}
// After a restart, interrupted generations must never appear completed.
for (const row of db.prepare("SELECT id,body FROM chats").all() as {
  id: string;
  body: string;
}[]) {
  const c: Chat = JSON.parse(row.body);
  let dirty = false;
  const fixMessage = (m: Chat["messages"][number]) => {
    if (m.status === "working") {
      m.status = "stopped";
      m.error = "The server restarted. Regenerate to try again.";
      m.work?.forEach((w) => {
        if (w.status === "working") w.status = "stopped";
      });
      dirty = true;
      if (c.codeExecutor === "docker" && c.containerId) {
        db.prepare("INSERT OR IGNORE INTO remote_cleanup VALUES(?,?)").run(
          "container",
          c.containerId
        );
        c.containerExpired = true;
      }
    }
  };
  for (const m of c.messages) fixMessage(m);
  if (c.mapping) {
    for (const node of Object.values(c.mapping)) fixMessage(node.message);
  }
  if (dirty)
    db.prepare("UPDATE chats SET body=? WHERE id=?").run(
      JSON.stringify(c),
      c.id
    );
}
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export function newSession() {
  const token = randomBytes(32).toString("base64url"),
    id = hash(token),
    csrf = randomBytes(24).toString("base64url"),
    expires = Date.now() + config.sessionTTL;
  db.prepare(
    "INSERT INTO sessions(id,csrf,expires,authenticated,user_id) VALUES(?,?,?,?,NULL)"
  ).run(id, csrf, expires, config.accessToken ? 0 : 1);
  return {
    token,
    id,
    csrf,
    expires,
    authenticated: config.accessToken ? 0 : 1,
    user_id: null as string | null,
  };
}
export type Session = {
  id: string;
  csrf: string;
  expires: number;
  authenticated: number;
  user_id?: string | null;
  logged_in_at?: number | null;
};
export function session(token: string) {
  return db
    .prepare("SELECT * FROM sessions WHERE id=? AND expires>?")
    .get(hash(token), Date.now()) as Session | undefined;
}
export const userOwnerId = (userId: string) => `usr_${userId}`;
export function ownerForSession(s: Session): string {
  return s.user_id ? userOwnerId(s.user_id) : s.id;
}
function ensureUserOwnerAnchor(userId: string) {
  const anchor = userOwnerId(userId);
  const farFuture = Date.now() + 100 * 365 * 86400000;
  db.prepare(
    "INSERT OR IGNORE INTO sessions(id,csrf,expires,authenticated,user_id) VALUES(?,?,?,?,?)"
  ).run(anchor, "anchor", farFuture, 0, userId);
}
const AVATAR_COLORS = [
  "#bc6938",
  "#10a37f",
  "#6b4fbb",
  "#2b7de9",
  "#c2410c",
  "#0f766e",
];
type UserRow = {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  salt: string;
  avatar_color: string;
  plan: string;
  plus_since: number | null;
  plus_renews_at: number | null;
  created_at: number;
};
function toPublicUser(row: UserRow): UserAccount {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatarColor: row.avatar_color,
    plan: row.plan === "plus" ? "plus" : "free",
    plusSince: row.plus_since ?? undefined,
    plusRenewsAt: row.plus_renews_at ?? undefined,
    createdAt: row.created_at,
  };
}
export function getUserById(id: string): UserAccount | undefined {
  const row = db.prepare("SELECT * FROM users WHERE id=?").get(id) as
    | UserRow
    | undefined;
  return row ? toPublicUser(row) : undefined;
}
export function registerUser(
  email: string,
  password: string,
  name?: string
): UserAccount {
  const normalizedEmail = email.trim().toLowerCase();
  const existing = db
    .prepare("SELECT 1 FROM users WHERE email=?")
    .get(normalizedEmail);
  if (existing) {
    throw new Error("An account with this email already exists.");
  }
  const id = randomUUID();
  const salt = randomBytes(16).toString("hex");
  const passwordHash = scryptSync(password, salt, 64).toString("hex");
  const displayName =
    (name || "").trim().slice(0, 60) ||
    normalizedEmail.split("@")[0].slice(0, 60) ||
    "Revival User";
  const colorIndex =
    normalizedEmail.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0) %
    AVATAR_COLORS.length;
  const avatarColor = AVATAR_COLORS[colorIndex];
  const now = Date.now();
  db.prepare(
    "INSERT INTO users(id,email,name,password_hash,salt,avatar_color,plan,plus_since,plus_renews_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)"
  ).run(
    id,
    normalizedEmail,
    displayName,
    passwordHash,
    salt,
    avatarColor,
    "free",
    null,
    null,
    now
  );
  ensureUserOwnerAnchor(id);
  return {
    id,
    email: normalizedEmail,
    name: displayName,
    avatarColor,
    plan: "free",
    createdAt: now,
  };
}
export function authenticateUser(
  email: string,
  password: string
): UserAccount | undefined {
  const normalizedEmail = email.trim().toLowerCase();
  const row = db
    .prepare("SELECT * FROM users WHERE email=?")
    .get(normalizedEmail) as UserRow | undefined;
  if (!row) return undefined;
  const derived = scryptSync(password, row.salt, 64);
  const stored = Buffer.from(row.password_hash, "hex");
  if (derived.length !== stored.length || !timingSafeEqual(derived, stored)) {
    return undefined;
  }
  ensureUserOwnerAnchor(row.id);
  return toPublicUser(row);
}
export function getOrCreateDemoUser(): UserAccount {
  const email = "demo@revival.local";
  const row = db.prepare("SELECT * FROM users WHERE email=?").get(email) as
    | UserRow
    | undefined;
  if (row) {
    ensureUserOwnerAnchor(row.id);
    return toPublicUser(row);
  }
  return registerUser(email, randomBytes(18).toString("hex"), "Demo User");
}
export function bindSessionUser(sessionId: string, userId: string | null) {
  if (userId) ensureUserOwnerAnchor(userId);
  db.prepare("UPDATE sessions SET user_id=?,logged_in_at=? WHERE id=?").run(
    userId,
    userId ? Date.now() : null,
    sessionId
  );
}
export function listInvoices(userId: string): Invoice[] {
  const rows = db
    .prepare(
      "SELECT id,amount_cents,currency,card_last4,card_brand,description,status,created_at FROM invoices WHERE user_id=? ORDER BY created_at DESC LIMIT 20"
    )
    .all(userId) as Array<{
    id: string;
    amount_cents: number;
    currency: string;
    card_last4: string;
    card_brand: string;
    description: string;
    status: string;
    created_at: number;
  }>;
  return rows.map((r) => ({
    id: r.id,
    amountCents: r.amount_cents,
    currency: r.currency,
    cardLast4: r.card_last4,
    cardBrand: r.card_brand,
    description: r.description,
    status: r.status === "cancelled" ? "cancelled" : "paid",
    createdAt: r.created_at,
  }));
}
export function upgradeUserToPlus(
  userId: string,
  cardLast4: string,
  cardBrand: string
): { user: UserAccount; invoice: Invoice; invoices: Invoice[] } {
  const now = Date.now();
  const renewsAt = now + 30 * 86400000;
  db.prepare(
    "UPDATE users SET plan='plus', plus_since=COALESCE(plus_since, ?), plus_renews_at=? WHERE id=?"
  ).run(now, renewsAt, userId);
  const invoice: Invoice = {
    id: `inv_${randomUUID().slice(0, 8)}`,
    amountCents: 2000,
    currency: "USD",
    cardLast4,
    cardBrand,
    description: "ChatGPT Plus Subscription (Simulated)",
    status: "paid",
    createdAt: now,
  };
  db.prepare(
    "INSERT INTO invoices(id,user_id,amount_cents,currency,card_last4,card_brand,description,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)"
  ).run(
    invoice.id,
    userId,
    invoice.amountCents,
    invoice.currency,
    invoice.cardLast4,
    invoice.cardBrand,
    invoice.description,
    invoice.status,
    invoice.createdAt
  );
  const user = getUserById(userId)!;
  return { user, invoice, invoices: listInvoices(userId) };
}
export function setUserPlan(userId: string, plan: PlanTier): UserAccount {
  if (plan === "free") {
    db.prepare(
      "UPDATE users SET plan='free', plus_renews_at=NULL WHERE id=?"
    ).run(userId);
  } else {
    const now = Date.now();
    db.prepare(
      "UPDATE users SET plan='plus', plus_since=COALESCE(plus_since, ?), plus_renews_at=? WHERE id=?"
    ).run(now, now + 30 * 86400000, userId);
  }
  return getUserById(userId)!;
}
export function chat(id: string, owner: string) {
  const row = db
    .prepare("SELECT body FROM chats WHERE id=? AND owner=?")
    .get(id, owner) as { body: string } | undefined;
  return row ? (JSON.parse(row.body) as Chat) : undefined;
}
export function save(c: Chat, owner: string) {
  c.updated = Date.now();
  db.prepare(
    "INSERT INTO chats VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body,updated=excluded.updated WHERE chats.owner=excluded.owner"
  ).run(c.id, owner, JSON.stringify(c), c.updated);
}
export function list(owner: string): ChatSummary[] {
  return (
    db
      .prepare(
        "SELECT body FROM chats WHERE owner=? ORDER BY updated DESC LIMIT 500"
      )
      .all(owner) as { body: string }[]
  ).map((r) => {
    const c: Chat = JSON.parse(r.body);
    return {
      id: c.id,
      title: c.title,
      model: c.model,
      mode: c.mode,
      updated: c.updated,
    };
  });
}
/**
 * Sidebar history. A chat appears only once something was sent: uploading a
 * file creates the conversation early and must not leave empty "New chat"
 * rows behind (July 2023 listed sent conversations only). Limits and
 * retention cleanup keep using the unfiltered list().
 */
export function listVisible(owner: string): ChatSummary[] {
  const hidden = new Set(
    (
      db
        .prepare(
          "SELECT id FROM chats WHERE owner=? AND (json_array_length(body,'$.messages')=0 OR json_extract(body,'$.ephemeral')=1)"
        )
        .all(owner) as { id: string }[]
    ).map((r) => r.id)
  );
  return list(owner).filter((c) => !hidden.has(c.id));
}
export type StoredFile = {
  id: string;
  owner: string;
  chat: string;
  name: string;
  provider: string | null;
  container: string | null;
  bytes: number;
  mime: string;
  expires: number;
};
export function file(id: string, owner: string) {
  return db
    .prepare("SELECT * FROM files WHERE id=? AND owner=? AND expires>?")
    .get(id, owner, Date.now()) as StoredFile | undefined;
}
export function files(chatId: string, owner: string) {
  return db
    .prepare("SELECT * FROM files WHERE chat=? AND owner=? AND expires>?")
    .all(chatId, owner, Date.now()) as StoredFile[];
}
export function queue(kind: string, id?: string | null) {
  if (id)
    db.prepare("INSERT OR IGNORE INTO remote_cleanup VALUES(?,?)").run(
      kind,
      id
    );
}
export function getCustomInstructions(owner: string): CustomInstructions {
  const row = db
    .prepare("SELECT custom_instructions FROM session_prefs WHERE owner=?")
    .get(owner) as { custom_instructions: string } | undefined;
  if (!row) return { about: "", response: "", enabled: false };
  try {
    const parsed = JSON.parse(row.custom_instructions);
    return {
      about: String(parsed.about || "").slice(0, 1500),
      response: String(parsed.response || "").slice(0, 1500),
      enabled: Boolean(parsed.enabled),
    };
  } catch {
    return { about: "", response: "", enabled: false };
  }
}
export function setCustomInstructions(
  owner: string,
  value: CustomInstructions
) {
  const normalized: CustomInstructions = {
    about: value.about.slice(0, 1500),
    response: value.response.slice(0, 1500),
    enabled: Boolean(value.enabled),
  };
  db.prepare(
    "INSERT INTO session_prefs VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET custom_instructions=excluded.custom_instructions"
  ).run(owner, JSON.stringify(normalized));
  return normalized;
}
function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) return "••••";
  return trimmed.slice(0, 4) + "••••" + trimmed.slice(-4);
}
export function getPluginPrefs(owner: string): PluginPrefs | null {
  const row = db
    .prepare("SELECT installed,enabled FROM plugin_prefs WHERE owner=?")
    .get(owner) as { installed: string; enabled: string } | undefined;
  if (!row) return null;
  return { installed: JSON.parse(row.installed), enabled: JSON.parse(row.enabled) };
}
export function setPluginPrefs(owner: string, prefs: PluginPrefs) {
  db.prepare(
    "INSERT INTO plugin_prefs VALUES(?,?,?,?) ON CONFLICT(owner) DO UPDATE SET installed=excluded.installed,enabled=excluded.enabled,updated=excluded.updated"
  ).run(owner, JSON.stringify(prefs.installed), JSON.stringify(prefs.enabled), Date.now());
  return prefs;
}
export function getSearchPluginConfig(owner: string): {
  apiKey: string;
  baseURL: string;
  source: "session" | "env" | "none";
} {
  const row = db
    .prepare(
      "SELECT deepseek_key, deepseek_base_url FROM plugin_secrets WHERE owner=?"
    )
    .get(owner) as
    | { deepseek_key: string; deepseek_base_url: string }
    | undefined;
  const sessionKey = row?.deepseek_key?.trim() || "";
  const baseURL = (
    row?.deepseek_base_url?.trim() || config.deepseekSearchBaseURL
  ).replace(/\/+$/, "");
  if (sessionKey) {
    return { apiKey: sessionKey, baseURL, source: "session" };
  }
  if (config.deepseekSearchApiKey) {
    return {
      apiKey: config.deepseekSearchApiKey,
      baseURL,
      source: "env",
    };
  }
  return { apiKey: "", baseURL, source: "none" };
}
export function getSearchPluginStatus(owner: string): SearchPluginStatus {
  const cfg = getSearchPluginConfig(owner);
  return {
    configured: Boolean(cfg.apiKey),
    source: cfg.source,
    maskedKey: cfg.apiKey ? maskApiKey(cfg.apiKey) : undefined,
    baseURL: cfg.baseURL,
  };
}
export function setSearchPluginConfig(
  owner: string,
  patch: { apiKey?: string; baseURL?: string }
): SearchPluginStatus {
  const existing = db
    .prepare(
      "SELECT deepseek_key, deepseek_base_url FROM plugin_secrets WHERE owner=?"
    )
    .get(owner) as
    | { deepseek_key: string; deepseek_base_url: string }
    | undefined;
  const nextKey =
    patch.apiKey !== undefined
      ? patch.apiKey.trim()
      : existing?.deepseek_key || "";
  const nextBase =
    patch.baseURL !== undefined
      ? patch.baseURL.trim().replace(/\/+$/, "")
      : existing?.deepseek_base_url || "";
  db.prepare(
    "INSERT INTO plugin_secrets VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET deepseek_key=excluded.deepseek_key, deepseek_base_url=excluded.deepseek_base_url"
  ).run(owner, nextKey, nextBase);
  return getSearchPluginStatus(owner);
}
export { randomUUID };

/* ------------------------------------------------------------ Shared links */
// A share is an immutable snapshot of the visible branch at creation time
// (July 2023: "Messages you send after creating your link won't be shared").
// Re-sharing the same chat replaces the snapshot but keeps the URL.
function snapshotMessages(c: Chat): Chat["messages"] {
  return c.messages
    .filter((m) => m.status !== "working")
    .map((m) => ({
      id: m.id,
      role: m.role,
      text: m.text,
      parts: m.parts,
      files: m.files,
      work: m.work,
      artifacts: m.artifacts,
      status: m.status,
    }));
}
export function shareForChat(chatId: string, owner: string) {
  const row = db
    .prepare("SELECT id,title,anonymous FROM shares WHERE chat=? AND owner=?")
    .get(chatId, owner) as
    | { id: string; title: string; anonymous: number }
    | undefined;
  return row
    ? { id: row.id, title: row.title, anonymous: row.anonymous !== 0 }
    : undefined;
}
export function upsertShare(
  c: Chat,
  owner: string,
  title: string,
  options: { anonymous?: boolean; authorName?: string } = {}
): ShareSummary {
  const existing = shareForChat(c.id, owner);
  const id = existing?.id || randomUUID();
  const created = Date.now();
  const anonymous = options.anonymous !== false || !options.authorName;
  const messages = snapshotMessages(c);
  const body: SharedChat = {
    id,
    title,
    model: c.model,
    mode: c.mode,
    plugins: c.plugins,
    created,
    messages,
    ...(anonymous ? {} : { author: options.authorName }),
    // August 2023 share disclaimers.
    hasCustomInstructions: !!(
      c.customInstructions?.enabled &&
      (c.customInstructions.about.trim() || c.customInstructions.response.trim())
    ),
    hasCodeOutputs: messages.some(
      (m) =>
        !!m.artifacts?.length || !!m.work?.some((w) => w.kind === "python")
    ),
  };
  db.prepare(
    "INSERT INTO shares(id,owner,chat,title,body,created,anonymous) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,body=excluded.body,created=excluded.created,anonymous=excluded.anonymous"
  ).run(id, owner, c.id, title, JSON.stringify(body), created, anonymous ? 1 : 0);
  return { id, chatId: c.id, title, created, anonymous };
}
/** "Report content" on a shared page; kept for the server operator. */
export function reportShare(shareId: string, reasons: string[], text: string) {
  db.prepare(
    "INSERT INTO share_reports(id,share,reasons,text,created) VALUES(?,?,?,?,?)"
  ).run(randomUUID(), shareId, JSON.stringify(reasons), text, Date.now());
}
export function getShare(id: string): SharedChat | undefined {
  const row = db.prepare("SELECT body FROM shares WHERE id=?").get(id) as
    | { body: string }
    | undefined;
  return row ? (JSON.parse(row.body) as SharedChat) : undefined;
}
export function listShares(owner: string): ShareSummary[] {
  return (
    db
      .prepare(
        "SELECT id,chat,title,created FROM shares WHERE owner=? ORDER BY created DESC"
      )
      .all(owner) as { id: string; chat: string; title: string; created: number }[]
  ).map((r) => ({ id: r.id, chatId: r.chat, title: r.title, created: r.created }));
}
export function deleteShare(id: string, owner: string) {
  return db.prepare("DELETE FROM shares WHERE id=? AND owner=?").run(id, owner)
    .changes;
}
export function deleteAllShares(owner: string) {
  return db.prepare("DELETE FROM shares WHERE owner=?").run(owner).changes;
}
export function deleteSharesForChat(chatId: string, owner: string) {
  db.prepare("DELETE FROM shares WHERE chat=? AND owner=?").run(chatId, owner);
}
// ---- Simulated GPT-4 message cap (GPT4_CAP) ----
export function usageSince(owner: string, model: string, since: number): number[] {
  return (
    db
      .prepare(
        "SELECT at FROM model_usage WHERE owner=? AND model=? AND at>=? ORDER BY at"
      )
      .all(owner, model, since) as { at: number }[]
  ).map((r) => r.at);
}
export function recordUsage(owner: string, model: string, at = Date.now()) {
  db.prepare("INSERT INTO model_usage(owner,model,at) VALUES(?,?,?)").run(
    owner,
    model,
    at
  );
}
export function pruneUsage(before: number) {
  db.prepare("DELETE FROM model_usage WHERE at<?").run(before);
}
/**
 * Optional "Delete account": removes the user and everything owned through
 * the user's owner anchor. Chats and files must already be deleted with
 * their containers and local files (see DELETE /api/account).
 */
export function deleteUserAccount(userId: string) {
  const owner = userOwnerId(userId);
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM shares WHERE owner=?").run(owner);
    db.prepare("DELETE FROM model_usage WHERE owner=?").run(owner);
    db.prepare("DELETE FROM files WHERE owner=?").run(owner);
    db.prepare("DELETE FROM chats WHERE owner=?").run(owner);
    db.prepare("UPDATE sessions SET user_id=NULL WHERE user_id=? AND id<>?").run(
      userId,
      owner
    );
    // Cascades custom instructions and plugin keys.
    db.prepare("DELETE FROM sessions WHERE id=?").run(owner);
    // Cascades invoices.
    db.prepare("DELETE FROM users WHERE id=?").run(userId);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
