import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Copy, Check, Link2, Pencil } from "lucide-react";
import { api, bootstrap } from "./api";
import { Modal, MessageRow, CodeInterpreterIcon } from "./components";
import type { Chat, SharedChat } from "../shared/types.ts";

/* ------------------------------------------------------------------ Toasts */

export type Toast = {
  id: string;
  text: string;
  intent: "success" | "error";
  state: "open" | "closing";
};

/** Top-centred toast stack (July 2023: max-w-[560px], toast-open/close). */
export function ToastViewport({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="toast-viewport" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={"toast-root " + t.intent}
          data-state={t.state}
        >
          {t.intent === "success" ? (
            <CheckCircle2 size={16} />
          ) : (
            <AlertCircle size={16} />
          )}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------- Share modal */

const modelLabel = (c: Pick<Chat, "model" | "mode">) =>
  c.model === "gpt35"
    ? "Default (GPT-3.5)"
    : c.mode === "code"
    ? "Code Interpreter"
    : c.mode === "plugins"
    ? "Plugins"
    : "Default (GPT-4)";

export function ShareModal({
  chatId,
  onClose,
  onCopied,
}: {
  chatId: string;
  onClose: () => void;
  onCopied: () => void;
}) {
  const [chat, setChat] = useState<Chat>();
  const [existing, setExisting] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [editing, setEditing] = useState(false);
  const [phase, setPhase] = useState<"idle" | "copying" | "copied">("idle");
  // Clipboard access can be refused (permissions, unfocused page); the link
  // is then shown for manual copying. Errors stay inside the dialog because
  // a modal <dialog> sits above any toast in the top layer.
  const [manualLink, setManualLink] = useState("");
  const [inlineError, setInlineError] = useState("");

  useEffect(() => {
    let alive = true;
    Promise.all([
      api<Chat>("/chats/" + chatId),
      api<{ share: { id: string; title: string } | null }>(
        "/chats/" + chatId + "/share"
      ),
    ])
      .then(([c, s]) => {
        if (!alive) return;
        setChat(c);
        setTitle(s.share?.title || c.title);
        setExisting(s.share?.id || null);
      })
      .catch((e) => setInlineError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [chatId]);

  async function copyLink() {
    setPhase("copying");
    setInlineError("");
    try {
      const share = await api<{ id: string }>("/chats/" + chatId + "/share", {
        method: "POST",
        body: JSON.stringify({ title: title.trim() || chat?.title }),
      });
      setExisting(share.id);
      const url = `${location.origin}/share/${share.id}`;
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        setManualLink(url);
        setPhase("idle");
        return;
      }
      setPhase("copied");
      // Bundle behaviour: close 500ms after copying, then confirm by toast.
      window.setTimeout(() => {
        onClose();
        onCopied();
      }, 500);
    } catch (e) {
      setPhase("idle");
      setInlineError((e as Error).message);
    }
  }

  const preview = (chat?.messages || []).slice(0, 4);
  return (
    <Modal title="Share Link to Chat" onClose={onClose}>
      <div className="confirm-body">
        <p className="muted">
          Messages you send after creating your link won't be shared. Anyone
          with the URL will be able to view the shared chat.
        </p>
        {existing && (
          <p className="muted">
            You have shared this chat{" "}
            <a href={"/share/" + existing} target="_blank" rel="noreferrer">
              before
            </a>
            . Copying the link again updates the shared snapshot.
          </p>
        )}
        <div className="share-preview" aria-hidden="true">
          {preview.map((m) => (
            <div key={m.id} className={"share-preview-row " + m.role}>
              <strong>{m.role === "user" ? "U" : "AI"}</strong>
              <span>{m.text.slice(0, 220) || "…"}</span>
            </div>
          ))}
        </div>
        <div className="share-title-row">
          <div style={{ flex: 1, minWidth: 0 }}>
            {editing ? (
              <input
                autoFocus
                aria-label="Shared chat title"
                value={title}
                maxLength={100}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") setEditing(false);
                }}
                onBlur={() => setEditing(false)}
              />
            ) : (
              <strong>{title || "Untitled"}</strong>
            )}
            <small>
              {chat ? new Date(chat.updated).toLocaleDateString() : ""}
            </small>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Edit title"
            onClick={() => setEditing(true)}
          >
            <Pencil size={15} />
          </button>
        </div>
        {manualLink && (
          <div className="share-manual">
            <span className="muted">
              Link created. Copy it manually (clipboard access was blocked):
            </span>
            <input
              readOnly
              aria-label="Shared link URL"
              value={manualLink}
              onFocus={(e) => e.currentTarget.select()}
              autoFocus
            />
          </div>
        )}
        {inlineError && (
          <p role="alert" className="message-error">
            {inlineError}
          </p>
        )}
        <div className="edit-actions" style={{ justifyContent: "flex-end" }}>
          <button
            type="button"
            className="primary"
            disabled={!chat || phase !== "idle"}
            onClick={() => void copyLink()}
          >
            {phase === "copied" ? (
              <Check size={15} />
            ) : phase === "copying" ? (
              <span className="spinner" />
            ) : (
              <Link2 size={15} />
            )}
            {phase === "copied"
              ? "Copied!"
              : phase === "copying"
              ? "Copying..."
              : existing
              ? "Update and Copy Link"
              : "Copy Link"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------- Shared chat page */

export function SharedChatPage({ shareId }: { shareId: string }) {
  const [data, setData] = useState<SharedChat>();
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    document.documentElement.dataset.theme =
      localStorage.getItem("revival-theme") === "light" ? "light" : "dark";
    bootstrap()
      .catch(() => undefined)
      .then(() => api<SharedChat>("/share/" + shareId))
      .then((d) => {
        setData(d);
        document.title = d.title;
      })
      .catch((e) => setError((e as Error).message));
  }, [shareId]);

  if (error)
    return (
      <div className="shared-page">
        <div className="shared-title">
          <h1>Shared link not found</h1>
          <p>{error}</p>
        </div>
      </div>
    );
  if (!data) return <div className="shared-page" />;
  return (
    <div className="shared-page">
      <div className="conversation-label is-shared">
        <span>Shared Chat</span>
        <span className="header-sep">•</span>
        {data.model === "gpt4" && data.mode === "code" && (
          <CodeInterpreterIcon size={15} className="purple" />
        )}
        <span>Model: {modelLabel(data)}</span>
      </div>
      <div className="shared-title">
        <h1>{data.title}</h1>
        <p>{new Date(data.created).toLocaleDateString(undefined, { dateStyle: "long" })}</p>
      </div>
      {data.messages.map((m) => (
        <MessageRow
          key={m.id}
          message={m}
          model={data.model}
          mode={data.mode}
          busy={false}
          shared
          onEdit={() => {}}
        />
      ))}
      <div className="shared-footer">
        <a className="primary" href="/" style={{ display: "inline-flex" }}>
          Continue this conversation
        </a>
        <p>
          <button
            type="button"
            className="secondary"
            onClick={() =>
              void navigator.clipboard.writeText(location.href).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1800);
              })
            }
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            {copied ? "Copied!" : "Copy link"}
          </button>
        </p>
      </div>
    </div>
  );
}
