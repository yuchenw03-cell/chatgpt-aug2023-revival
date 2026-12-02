import type { Bootstrap } from "../shared/types.ts";
let csrf = "";

async function parseJsonSafe(response: Response): Promise<any> {
  const raw = await response.text();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    if (response.status === 404) {
      throw new Error(
        "API endpoint not found (HTTP 404). Please restart the server (npm start) so the backend matches the latest frontend."
      );
    }
    throw new Error(
      `Server returned a non-JSON response (HTTP ${response.status}). Check that the latest backend server is running.`
    );
  }
}

export async function api<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || "GET").toUpperCase();
  if (!csrf && method !== "GET" && method !== "HEAD" && path !== "/bootstrap") {
    try {
      await bootstrap();
    } catch {}
  }
  const response = await fetch("/api" + path, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
      "X-Revival-CSRF": csrf,
      ...options.headers,
    },
  });
  const data = await parseJsonSafe(response);
  if (!response.ok)
    throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}
export async function bootstrap() {
  const b = await api<Bootstrap>("/bootstrap");
  csrf = b.csrf;
  return b;
}
export async function stream(
  path: string,
  body: unknown,
  signal: AbortSignal,
  onEvent: (type: string, data: any) => void
) {
  if (!csrf) {
    try {
      await bootstrap();
    } catch {}
  }
  const response = await fetch("/api" + path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Revival-CSRF": csrf },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const data = await parseJsonSafe(response);
    // Keep machine-readable fields (e.g. code "gpt4_cap", resetAt) for the UI.
    throw Object.assign(new Error(data.error || "Request failed"), {
      code: data.code as string | undefined,
      resetAt: data.resetAt as number | undefined,
      status: response.status,
    });
  }
  const reader = response.body!.getReader(),
    decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      let end: number;
      while ((end = buffer.indexOf("\n\n")) !== -1) {
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const event = frame
          .split("\n")
          .find((l) => l.startsWith("event: "))
          ?.slice(7);
        const data = frame
          .split("\n")
          .filter((l) => l.startsWith("data: "))
          .map((l) => l.slice(6))
          .join("\n");
        if (event && data) {
          onEvent(event, JSON.parse(data));
          if (event === "done") finished = true;
        }
      }
    }
    if (!finished)
      throw new Error(
        "Connection ended before completion. Reload this chat to recover its saved state."
      );
  } finally {
    reader.releaseLock();
  }
}

/**
 * Multipart upload with progress events (fetch cannot report upload
 * progress). Used for the composer file card's circular progress ring.
 */
export async function uploadWithProgress<T>(
  path: string,
  form: FormData,
  onProgress: (fraction: number) => void
): Promise<T> {
  if (!csrf) {
    try {
      await bootstrap();
    } catch {}
  }
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api" + path);
    xhr.withCredentials = true;
    xhr.setRequestHeader("X-Revival-CSRF", csrf);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let data: any = {};
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : {};
      } catch {
        return reject(
          new Error(
            `Server returned a non-JSON response (HTTP ${xhr.status}). Check that the latest backend server is running.`
          )
        );
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else reject(new Error(data.error || `Request failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection."));
    xhr.send(form);
  });
}
