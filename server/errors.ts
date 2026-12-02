import OpenAI from "openai";
import { SandboxError, sandboxStartCommand } from "./docker-sandbox.ts";
import type { ErrorCode } from "../shared/types.ts";

/**
 * 2023 ChatGPT showed one short sentence inside the failed message plus a
 * Regenerate button; it never surfaced backend internals. We keep the raw
 * reason as `detail` (collapsed under "Details") for whoever runs the server.
 */
export type ClassifiedError = { code: ErrorCode; error: string; detail?: string };

const SOMETHING_WRONG =
  "Something went wrong. If this issue persists, open Settings → Backend to check the server.";

const SANDBOX_DOWN =
  /failed to connect to the docker api|cannot connect to the docker daemon|docker\.sock|docker is unavailable|is the docker daemon running|unable to resolve docker endpoint|context not found|context ".*?":? ?(does not exist|not found)|docker operation timed out/i;
const NETWORK =
  /network|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|fetch failed|stream ended before completion/i;
const TOO_LONG =
  /context[_ ]length|maximum context|too many tokens|prompt is too long|input.*too long|string too long/i;

export function classifyGenerationError(
  e: unknown,
  ctx: { timedOut: boolean; aborted: boolean; executor: "openai" | "docker" }
): ClassifiedError {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  const detail = raw.slice(0, 1200) || undefined;
  if (ctx.timedOut)
    return {
      code: "timeout",
      error:
        ctx.executor === "docker"
          ? "The request took too long and was stopped. The Python session was reset, so earlier variables are gone; send a message to continue."
          : "The request took too long and was stopped. Regenerate to try again.",
      detail,
    };
  if (ctx.aborted) return { code: "stopped", error: "Generation stopped." };
  if (e instanceof SandboxError) {
    if (SANDBOX_DOWN.test(raw))
      return {
        code: "sandbox_unavailable",
        error:
          "Code interpreter is unavailable right now. Regenerate once the Python sandbox is running.",
        detail: `${raw.slice(0, 900)}\n\nStart it on the server with:\n${sandboxStartCommand()}`,
      };
    if (/sessions are busy/i.test(raw))
      return { code: "sandbox_busy", error: raw };
    return { code: "sandbox_error", error: SOMETHING_WRONG, detail };
  }
  if (e instanceof OpenAI.APIError) {
    const status = e.status;
    const providerDetail = `Provider request failed (${status ?? "network"}). ${raw}`.slice(0, 1200);
    if (status === 429)
      return {
        code: "rate_limited",
        error: "Too many requests in 1 hour. Try again later.",
        detail: providerDetail,
      };
    if ((status === 400 || status === 413) && TOO_LONG.test(raw))
      return {
        code: "too_long",
        error:
          "The message you submitted was too long, please reload the conversation and submit something shorter.",
        detail: providerDetail,
      };
    if (!status || e instanceof OpenAI.APIConnectionError)
      return { code: "network", error: "network error", detail: providerDetail };
    return { code: "upstream", error: SOMETHING_WRONG, detail: providerDetail };
  }
  if (NETWORK.test(raw)) return { code: "network", error: "network error", detail };
  return { code: "unknown", error: SOMETHING_WRONG, detail };
}
