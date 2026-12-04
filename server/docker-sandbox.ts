import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { config } from "./config.ts";
import { randomUUID, hash, save, queue, db } from "./store.ts";
import type { Chat, SandboxHealth } from "../shared/types.ts";

export class SandboxError extends Error {}
/** `colima-<profile>` contexts map to `colima start -p <profile>`. */
export function sandboxStartCommand() {
  const ctx = config.dockerContext;
  return ctx.startsWith("colima-")
    ? `colima start -p ${ctx.slice("colima-".length)}`
    : `docker --context ${ctx} info   # start the Docker engine for this context`;
}
export const localContainer = (id?: string) =>
  Boolean(id?.startsWith("revival-ci-"));
// Docker control stays in the trusted Node server. Never pass API credentials or
// mount its socket, project, home directory or other host paths into a sandbox.
export function docker(
  args: string[],
  input = "",
  signal?: AbortSignal,
  timeout = 30000
): Promise<string> {
  return new Promise((resolve, reject) => {
    const process = spawn(
      "docker",
      ["--context", config.dockerContext, ...args],
      {
        shell: false,
        env: {
          PATH: globalThis.process.env.PATH,
          HOME: globalThis.process.env.HOME,
        },
        stdio: ["pipe", "pipe", "pipe"],
      }
    );
    const output: Buffer[] = [];
    let error = "",
      bytes = 0,
      failure: Error | undefined;
    const stop = (reason: Error) => {
      failure ??= reason;
      process.kill("SIGKILL");
    };
    const timer = setTimeout(
      () =>
        stop(
          new SandboxError(
            "Docker operation timed out. Check the dedicated Colima VM."
          )
        ),
      timeout
    );
    const abort = () =>
      stop(
        new SandboxError(
          "Python execution stopped; reset the Python session before continuing."
        )
      );
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    process.stdout.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 30 * 1024 ** 2)
        stop(new SandboxError("Sandbox output exceeds the limit"));
      else output.push(chunk);
    });
    process.stderr.on("data", (chunk: Buffer) => {
      if (error.length < 8000) error += chunk.toString();
    });
    process.stdin.on("error", () => {});
    process.on("error", () => {
      failure = new SandboxError(
        "Docker is unavailable. Start the july2023-revival Colima VM and build the sandbox image (see README)."
      );
    });
    process.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (failure) reject(failure);
      else if (code !== 0)
        reject(
          new SandboxError(
            `Docker operation failed: ${error.slice(0, 600) || code}`
          )
        );
      else resolve(Buffer.concat(output).toString("utf8"));
    });
    process.stdin.end(input);
  });
}
const validId = (id: string) => /^revival-ci-[a-f0-9-]{36}$/.test(id);
async function inspect(id: string) {
  if (!validId(id)) throw new SandboxError("Invalid sandbox identifier");
  try {
    return JSON.parse(await docker(["inspect", id]))[0];
  } catch (e) {
    if (
      e instanceof SandboxError &&
      /No such (object|container)/i.test(e.message)
    )
      return undefined;
    throw e;
  }
}
export async function removeSandbox(id: string, owner?: string, chat?: string) {
  const meta = await inspect(id);
  if (!meta) return;
  const labels = meta.Config.Labels || {};
  if (
    labels["revival.sandbox"] !== "v1" ||
    (owner && labels["revival.owner"] !== hash(owner)) ||
    (chat && labels["revival.chat"] !== chat)
  )
    throw new SandboxError("Sandbox ownership mismatch");
  await docker(["rm", "--force", id]);
}
let creationLock = Promise.resolve();
// Last activity per sandbox in this server process. After a restart the
// container start time stands in until the sandbox is used again.
const lastUsed = new Map<string, number>();
const touch = (id: string) => lastUsed.set(id, Date.now());
/** A turn may run up to the execution timeout; never reclaim inside it. */
const protectMs = () => config.timeout + 30000;
/** Chats with a reply in progress: their sandbox is never reclaimed, even
 * when the model has been writing for longer than the protection window. */
export const generatingChats = new Set<string>();

/** Survives restarts: the chat record stores when its sandbox last ran. */
function savedLastUsed(chatId: string, containerId: string) {
  const row = db
    .prepare("SELECT body FROM chats WHERE id=?")
    .get(chatId) as { body: string } | undefined;
  if (!row) return 0;
  try {
    const c = JSON.parse(row.body) as Chat;
    return c.containerId === containerId ? c.containerLastUsed || 0 : 0;
  } catch {
    return 0;
  }
}
export type RunningSandbox = { id: string; chat: string; lastActive: number };
async function runningSandboxes(signal?: AbortSignal): Promise<RunningSandbox[]> {
  const ids = (
    await docker(
      ["ps", "--quiet", "--no-trunc", "--filter", "label=revival.sandbox=v1"],
      "",
      signal
    )
  )
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!ids.length) return [];
  const rows = await docker(
    [
      "inspect",
      "--format",
      '{{.Name}}\t{{index .Config.Labels "revival.chat"}}\t{{.State.StartedAt}}',
      ...ids,
    ],
    "",
    signal
  );
  return rows
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [name, chat, started] = line.split("\t");
      const id = name.replace(/^\//, "");
      return {
        id,
        chat,
        lastActive: Math.max(
          lastUsed.get(id) ?? 0,
          savedLastUsed(chat, id),
          Date.parse(started) || 0
        ),
      };
    })
    .filter((s) => validId(s.id));
}

/**
 * Makes room for a new sandbox by reclaiming the least recently used idle
 * ones. The reclaimed conversation is not broken: its next turn sees the
 * missing container, shows "Code interpreter session expired" and starts a
 * fresh session, like the July 2023 product.
 */
async function reclaimForNewSandbox(chatId: string, signal: AbortSignal) {
  const running = await runningSandboxes(signal);
  const plan = planReclaim(
    running,
    config.maxSandboxes,
    chatId,
    Date.now(),
    protectMs(),
    generatingChats
  );
  for (const id of plan.evict) {
    await docker(["rm", "--force", id], "", signal).catch(() => {});
    lastUsed.delete(id);
  }
  if (!plan.ok)
    throw new SandboxError(
      `All ${config.maxSandboxes} Python sessions are busy right now. Try again in a minute.`
    );
}

/** Pure eviction choice: oldest idle sandboxes first, never one that was
 * active inside the protection window, that belongs to the same chat, or
 * whose chat is generating a reply right now. */
export function planReclaim(
  running: RunningSandbox[],
  cap: number,
  chatId: string,
  now: number,
  protect: number,
  busyChats: ReadonlySet<string> = new Set()
): { evict: string[]; ok: boolean } {
  const excess = running.length - cap + 1;
  if (excess <= 0) return { evict: [], ok: true };
  const evict = running
    .filter(
      (s) =>
        s.chat !== chatId &&
        !busyChats.has(s.chat) &&
        now - s.lastActive > protect
    )
    .sort((a, b) => a.lastActive - b.lastActive)
    .slice(0, excess)
    .map((s) => s.id);
  return { evict, ok: evict.length >= excess };
}

/**
 * Removes running sandboxes that no live conversation references (for
 * example containers left by an interrupted test or deleted chats) once they
 * have been idle for the normal idle window.
 */
export async function reapOrphanSandboxes(referenced: Set<string>) {
  const now = Date.now();
  for (const s of await runningSandboxes()) {
    if (referenced.has(s.id)) continue;
    if (now - s.lastActive <= config.sandboxIdleMs) continue;
    await docker(["rm", "--force", s.id]).catch(() => {});
    lastUsed.delete(s.id);
  }
}
export async function ensureSandbox(
  c: Chat,
  owner: string,
  signal: AbortSignal
) {
  const previous = creationLock;
  let unlock!: () => void;
  creationLock = new Promise<void>((resolve) => {
    unlock = resolve;
  });
  await previous;
  try {
    return await ensureUnlocked(c, owner, signal);
  } finally {
    unlock();
  }
}
async function ensureUnlocked(c: Chat, owner: string, signal: AbortSignal) {
  if (c.containerId) {
    const meta = await inspect(c.containerId);
    if (
      !meta?.State.Running ||
      meta.Config.Labels["revival.owner"] !== hash(owner) ||
      meta.Config.Labels["revival.chat"] !== c.id ||
      Date.now() - (c.containerLastUsed || 0) > config.sandboxIdleMs
    ) {
      if (meta) await removeSandbox(c.containerId, owner, c.id);
      c.containerExpired = true;
      save(c, owner);
      throw new SandboxError(
        "Python session expired. Reset Python session to restore available uploads; variables are lost."
      );
    }
    c.containerLastUsed = Date.now();
    touch(c.containerId);
    save(c, owner);
    return c.containerId;
  }
  await reclaimForNewSandbox(c.id, signal);
  const id = `revival-ci-${randomUUID()}`;
  touch(id);
  // Save before creation, so interrupted startup can still be cleaned up.
  c.containerId = id;
  c.containerLastUsed = Date.now();
  save(c, owner);
  try {
    await docker(
      [
        "run",
        "--detach",
        "--name",
        id,
        "--pull=never",
        "--label",
        "revival.sandbox=v1",
        "--label",
        `revival.owner=${hash(owner)}`,
        "--label",
        `revival.chat=${c.id}`,
        "--network",
        "none",
        "--read-only",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--user",
        "1000:1000",
        "--cpus",
        String(config.sandboxCpus),
        "--memory",
        `${config.sandboxMemoryMb}m`,
        "--memory-swap",
        `${config.sandboxMemoryMb}m`,
        "--pids-limit",
        "64",
        "--log-driver",
        "none",
        "--ulimit",
        "nofile=128:128",
        "--tmpfs",
        `/mnt/data:rw,noexec,nosuid,nodev,size=${config.sandboxDataMb}m,uid=1000,gid=1000,mode=700`,
        "--tmpfs",
        "/tmp:rw,noexec,nosuid,nodev,size=64m,uid=1000,gid=1000,mode=700",
        config.dockerImage,
      ],
      "",
      signal
    );
    for (let i = 0; i < 30; i++) {
      signal.throwIfAborted();
      try {
        await docker(
          ["exec", id, "test", "-S", "/tmp/revival.sock"],
          "",
          signal,
          3000
        );
        return id;
      } catch {
        await delay(100, undefined, { signal });
      }
    }
    throw new SandboxError(
      "Python kernel did not start. Check the sandbox image."
    );
  } catch (e) {
    c.containerExpired = true;
    save(c, owner);
    queue("container", id);
    await removeSandbox(id, owner, c.id).catch(() => {});
    throw e;
  }
}
export async function sandboxRPC<T>(
  c: Chat,
  owner: string,
  request: object,
  signal: AbortSignal
): Promise<T> {
  const id = c.containerId!;
  touch(id);
  try {
    const raw = await docker(
      ["exec", "--interactive", id, "python", "/opt/revival/client.py"],
      JSON.stringify(request),
      signal,
      config.timeout
    );
    const result = JSON.parse(raw);
    if (result.error)
      throw new SandboxError(
        `Python sandbox: ${String(result.error).slice(0, 2000)}`
      );
    c.containerLastUsed = Date.now();
    touch(id);
    save(c, owner);
    return result;
  } catch (e) {
    // Killing the CLI alone cannot stop model code. Destroy the entire container
    // on timeout, abort, malformed output or kernel failure; no host execution.
    c.containerExpired = true;
    save(c, owner);
    queue("container", id);
    await removeSandbox(id, owner, c.id).catch(() => {});
    throw e;
  }
}

// ---- Libraries the image declares (prompt text) ----
// The image's revival.libraries label lists what the model may import. An
// older image without the label falls back to the prompt's default list.
let librariesCache: { image: string; libraries: string[] } | undefined;
const parseLibraries = (label: string) =>
  label.trim() === "<no value>"
    ? []
    : label
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
export async function imageLibraries(): Promise<string[]> {
  if (librariesCache?.image === config.dockerImage) return librariesCache.libraries;
  try {
    const label = await docker(
      [
        "image",
        "inspect",
        "--format",
        '{{index .Config.Labels "revival.libraries"}}',
        config.dockerImage,
      ],
      "",
      undefined,
      5000
    );
    librariesCache = { image: config.dockerImage, libraries: parseLibraries(label) };
    return librariesCache.libraries;
  } catch {
    return [];
  }
}

// ---- Availability check (Settings → Backend status dot, composer notice) ----
let healthCache: SandboxHealth | undefined;
let healthPending: Promise<SandboxHealth> | undefined;
const HEALTH_TTL_OK = 30000;
const HEALTH_TTL_DOWN = 5000;
export function invalidateSandboxHealth() {
  healthCache = undefined;
}
export async function sandboxHealth(force = false): Promise<SandboxHealth> {
  const now = Date.now();
  if (
    !force &&
    healthCache &&
    now - healthCache.checkedAt <
      (healthCache.ok ? HEALTH_TTL_OK : HEALTH_TTL_DOWN)
  )
    return healthCache;
  healthPending ??= (async (): Promise<SandboxHealth> => {
    const startCommand = sandboxStartCommand();
    try {
      const version = (
        await docker(["info", "--format", "{{.ServerVersion}}"], "", undefined, 5000)
      ).trim();
      try {
        await docker(
          ["image", "inspect", "--format", "{{.Id}}", config.dockerImage],
          "",
          undefined,
          5000
        );
      } catch (e) {
        return {
          ok: false,
          reason: `Sandbox image ${config.dockerImage} is missing`,
          detail: (e as Error).message.slice(0, 600),
          startCommand: "./scripts/setup-sandbox.sh",
          dockerVersion: version,
          checkedAt: Date.now(),
        };
      }
      return { ok: true, dockerVersion: version, checkedAt: Date.now() };
    } catch (e) {
      return {
        ok: false,
        reason: "Docker is not running",
        detail: (e as Error).message.slice(0, 600),
        startCommand,
        checkedAt: Date.now(),
      };
    }
  })().finally(() => {
    healthPending = undefined;
  });
  healthCache = await healthPending;
  return healthCache;
}
