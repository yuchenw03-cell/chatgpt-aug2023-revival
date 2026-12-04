import type {
  BranchNode,
  Chat,
  Message,
  MessagePart,
} from "../shared/types.ts";

export function isAutoPlotName(name: string): boolean {
  return /^(plot|display)-[a-f0-9]{32}\.png$/i.test(name);
}

/**
 * Incrementally extracts a JSON string property from a partial JSON payload,
 * e.g. streaming `{"code":"import math\npri` -> `"import math\npri"`.
 */
export function extractPartialJsonString(
  partialJson: string,
  field: string
): string | undefined {
  const key = JSON.stringify(field);
  const keyIndex = partialJson.indexOf(key);
  if (keyIndex < 0) return undefined;
  let i = keyIndex + key.length;
  while (i < partialJson.length && /\s/.test(partialJson[i])) i++;
  if (partialJson[i] !== ":") return undefined;
  i++;
  while (i < partialJson.length && /\s/.test(partialJson[i])) i++;
  if (partialJson[i] !== '"') return undefined;
  i++;
  let out = "";
  while (i < partialJson.length) {
    const ch = partialJson[i];
    if (ch === '"') return out;
    if (ch === "\\") {
      if (i + 1 >= partialJson.length) break;
      const next = partialJson[i + 1];
      if (next === '"') {
        out += '"';
        i += 2;
      } else if (next === "\\") {
        out += "\\";
        i += 2;
      } else if (next === "/") {
        out += "/";
        i += 2;
      } else if (next === "n") {
        out += "\n";
        i += 2;
      } else if (next === "r") {
        out += "\r";
        i += 2;
      } else if (next === "t") {
        out += "\t";
        i += 2;
      } else if (next === "b") {
        out += "\b";
        i += 2;
      } else if (next === "f") {
        out += "\f";
        i += 2;
      } else if (next === "u") {
        if (i + 6 > partialJson.length) break;
        const hex = partialJson.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out += String.fromCharCode(parseInt(hex, 16));
          i += 6;
        } else {
          break;
        }
      } else {
        out += next;
        i += 2;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

export function appendTextPart(message: Message, delta: string) {
  message.text += delta;
  message.parts ??= [];
  const last = message.parts.at(-1);
  if (last && last.type === "text") {
    last.text += delta;
  } else {
    message.parts.push({ type: "text", text: delta });
  }
}

export function ensureWorkPart(message: Message, workId: string) {
  message.parts ??= [];
  if (!message.parts.some((p) => p.type === "work" && p.workId === workId)) {
    message.parts.push({ type: "work", workId });
  }
}

export function ensureImagePart(message: Message, artifactId: string) {
  message.parts ??= [];
  if (
    !message.parts.some((p) => p.type === "image" && p.artifactId === artifactId)
  ) {
    message.parts.push({ type: "image", artifactId });
  }
}

export function appendNoticePart(message: Message, text: string) {
  message.parts ??= [];
  message.parts.push({ type: "notice", text });
}

export function replaceImagePart(
  message: Message,
  oldArtifactId: string,
  newArtifactId: string
) {
  if (!message.parts) return;
  for (const part of message.parts) {
    if (part.type === "image" && part.artifactId === oldArtifactId) {
      part.artifactId = newArtifactId;
      return;
    }
  }
}

export function ensureTree(chat: Chat): Record<string, BranchNode> {
  if (chat.mapping && Object.keys(chat.mapping).length > 0) {
    return chat.mapping;
  }
  const mapping: Record<string, BranchNode> = {};
  let parentId: string | null = null;
  for (const m of chat.messages) {
    mapping[m.id] = {
      id: m.id,
      parentId,
      childrenIds: [],
      message: m,
    };
    if (parentId && mapping[parentId]) {
      mapping[parentId].childrenIds.push(m.id);
    }
    parentId = m.id;
  }
  chat.mapping = mapping;
  chat.currentNodeId = parentId ?? undefined;
  return mapping;
}

export function projectMessages(chat: Chat): Message[] {
  if (!chat.mapping || !chat.currentNodeId) {
    return chat.messages;
  }
  const chain: Message[] = [];
  const visited = new Set<string>();
  let cursor: string | null | undefined = chat.currentNodeId;
  while (cursor && chat.mapping[cursor] && !visited.has(cursor)) {
    visited.add(cursor);
    const node: BranchNode = chat.mapping[cursor];
    chain.push(node.message);
    cursor = node.parentId;
  }
  chain.reverse();
  chat.messages = chain;
  return chain;
}

export function appendMessageNode(
  chat: Chat,
  message: Message,
  parentId?: string | null
) {
  const mapping = ensureTree(chat);
  const resolvedParent =
    parentId === undefined ? chat.currentNodeId ?? null : parentId;
  mapping[message.id] = {
    id: message.id,
    parentId: resolvedParent,
    childrenIds: [],
    message,
  };
  if (resolvedParent && mapping[resolvedParent]) {
    if (!mapping[resolvedParent].childrenIds.includes(message.id)) {
      mapping[resolvedParent].childrenIds.push(message.id);
    }
  }
  chat.currentNodeId = message.id;
  projectMessages(chat);
}

export function switchBranch(chat: Chat, targetNodeId: string): boolean {
  const mapping = ensureTree(chat);
  if (!mapping[targetNodeId]) return false;
  let leaf = targetNodeId;
  const visited = new Set<string>([leaf]);
  while (mapping[leaf]?.childrenIds.length) {
    const next = mapping[leaf].childrenIds.at(-1)!;
    if (visited.has(next) || !mapping[next]) break;
    visited.add(next);
    leaf = next;
  }
  chat.currentNodeId = leaf;
  projectMessages(chat);
  return true;
}

export function syncActiveNodes(chat: Chat) {
  if (!chat.mapping) return;
  for (const m of chat.messages) {
    if (chat.mapping[m.id]) {
      chat.mapping[m.id].message = m;
    }
  }
}

export function findRootSiblings(chat: Chat): string[] {
  if (!chat.mapping) return chat.messages[0] ? [chat.messages[0].id] : [];
  return Object.values(chat.mapping)
    .filter((n) => n.parentId === null)
    .map((n) => n.id);
}

export function sanitizeParts(parts?: MessagePart[]): MessagePart[] | undefined {
  return parts && parts.length ? parts : undefined;
}

/**
 * Assigns the name an uploaded file has inside /mnt/data. July 2023 Code
 * Interpreter exposed uploads under their original names; collisions get a
 * " (n)" suffix before the extension. The mapping is stored on the chat so
 * names remain stable across turns and Python session resets.
 */
export function assignSandboxName(
  chat: Chat,
  fileId: string,
  originalName: string
): string {
  chat.containerNames ??= {};
  const existing = chat.containerNames[fileId];
  if (existing) return existing;
  const base = originalName.replace(/[\\/]/g, "_").trim() || "file";
  const taken = new Set(Object.values(chat.containerNames));
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot) : "";
  let candidate = base;
  for (let n = 1; taken.has(candidate); n++) candidate = `${stem} (${n})${ext}`;
  chat.containerNames[fileId] = candidate;
  return candidate;
}

/**
 * Sliding-window message cap ("50 messages every 3 hours" in 2023).
 * `times` are the timestamps already inside the window, oldest first.
 * When full, the next slot opens when the oldest message leaves the window.
 */
export function capWindow(
  times: number[],
  cap: { messages: number; windowMs: number },
  now: number
): { allowed: true } | { allowed: false; resetAt: number } {
  const inside = times.filter((t) => t > now - cap.windowMs).sort((a, b) => a - b);
  if (inside.length < cap.messages) return { allowed: true };
  return { allowed: false, resetAt: inside[inside.length - cap.messages] + cap.windowMs };
}

/** Rough token estimate: ~4 ASCII characters per token, 1 per other character. */
export function estimateTokens(text: string): number {
  let ascii = 0;
  let other = 0;
  for (const ch of text) {
    if (ch.charCodeAt(0) < 128) ascii++;
    else other++;
  }
  return Math.ceil(ascii / 4) + other + 4;
}

/**
 * A short signature of a failed Python run (normally the final
 * "SomeError: message" line), used to spot the same error repeating.
 */
export function errorSignature(logs: string): string | undefined {
  const lines = logs
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const errorLine =
    [...lines].reverse().find((l) => /^[A-Za-z_][\w.]*(Error|Exception|Exit|Interrupt)\b/.test(l)) ||
    lines.at(-1);
  return errorLine ? errorLine.replace(/0x[0-9a-f]+/gi, "0x").slice(0, 200) : undefined;
}

/**
 * Cuts long tool output to about `maxTokens` (estimateTokens scale), keeping
 * the beginning and the end, the way long Code Interpreter output was elided.
 */
export function truncateForModel(text: string, maxTokens: number): string {
  if (estimateTokens(text) <= maxTokens) return text;
  const chars = Array.from(text);
  const half = Math.max(16, Math.floor(maxTokens / 2) - 16);
  const take = (from: string[]) => {
    let cost = 0;
    let n = 0;
    for (const ch of from) {
      cost += ch.charCodeAt(0) < 128 ? 0.25 : 1;
      if (cost > half) break;
      n++;
    }
    return n;
  };
  const headLen = take(chars);
  const tailLen = take([...chars].reverse());
  if (headLen + tailLen >= chars.length) return text;
  const omitted = chars.length - headLen - tailLen;
  return (
    chars.slice(0, headLen).join("") +
    `\n[... ${omitted} characters truncated ...]\n` +
    chars.slice(chars.length - tailLen).join("")
  );
}

/**
 * Optional "2023 context window": keep the newest messages that fit the
 * budget. The last message is always kept, so the current turn is never lost.
 */
export function trimToTokenBudget<T>(items: T[], budget: number): T[] {
  const kept: T[] = [];
  let used = 0;
  for (let i = items.length - 1; i >= 0; i--) {
    const content = (items[i] as { content?: unknown }).content;
    const cost = estimateTokens(
      typeof content === "string" ? content : JSON.stringify(content ?? "")
    );
    if (kept.length && used + cost > budget) break;
    kept.unshift(items[i]);
    used += cost;
  }
  return kept;
}

/** 2023 ChatGPT context sizes: GPT-4 8K, GPT-3.5 4K. */
export function contextLimits(model: "gpt35" | "gpt4") {
  const window = model === "gpt4" ? 8192 : 4096;
  const maxOutput = model === "gpt4" ? 2048 : 1024;
  // Leave room for the system prompt and the reply.
  return { window, maxOutput, historyBudget: window - maxOutput - 1000 };
}

/**
 * File names a reply links under /mnt/data (sandbox:/mnt/data/x, sandbox:x
 * or a bare /mnt/data/x link target) that are not in `known`.
 */
export function findMissingSandboxRefs(text: string, known: string[]): string[] {
  const names = new Set<string>();
  const re = /\]\(\s*(sandbox:(?:\/mnt\/data\/)?|\/mnt\/data\/)([^)\s]+)\s*\)/g;
  for (const m of text.matchAll(re)) {
    let name = m[2].split("/").at(-1) || "";
    try {
      name = decodeURIComponent(name);
    } catch {}
    if (name) names.add(name);
  }
  const knownSet = new Set(known);
  return [...names].filter((n) => !knownSet.has(n));
}

/** Splits text into roughly one-token pieces (≈4 ASCII chars or 1 other char). */
export function tokenChunks(text: string): string[] {
  const out: string[] = [];
  let buf = "";
  for (const ch of text) {
    if (ch.charCodeAt(0) >= 128) {
      if (buf) out.push(buf);
      out.push(ch);
      buf = "";
      continue;
    }
    buf += ch;
    if (buf.length >= 4 && /\s/.test(ch)) {
      out.push(buf);
      buf = "";
    } else if (buf.length >= 8) {
      out.push(buf);
      buf = "";
    }
  }
  if (buf) out.push(buf);
  return out;
}
