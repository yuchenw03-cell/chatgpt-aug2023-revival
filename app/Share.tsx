import { useEffect, useState, type ReactNode } from "react";
import { AlertCircle, CheckCircle2, Copy, Check, Link2, Pencil, MoreHorizontal, User, Info } from "lucide-react";
import { api, bootstrap } from "./api";
import { Modal, MessageRow, CodeInterpreterIcon } from "./components";
import type { Chat, SharedChat } from "../shared/types.ts";
import { formatDate } from "./i18n";
import { tx } from "./i18n";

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
    ? tx("Default (GPT-3.5)")
    : c.mode === "code"
    ? tx("Code Interpreter")
    : c.mode === "plugins"
    ? tx("Plugins")
    : tx("Default (GPT-4)");

/** Title block shared by the share dialog and the shared page (August 2023:
 * title, "author • date", then the Code Interpreter / Custom instructions
 * disclaimers). */
function ShareHeading({
  title,
  author,
  date,
  codeOutputs,
  customInstructions,
  large = false,
}: {
  title: ReactNode;
  author?: string;
  date?: number;
  codeOutputs: boolean;
  customInstructions: boolean;
  large?: boolean;
}) {
  return (
    <>
      {large ? <h1>{title}</h1> : title}
      {(author || date) && (
        <p className="share-byline">
          {author && <span>{author}</span>}
          {author && date ? <span className="share-byline-sep">•</span> : null}
          {date ? (
            <span>
              {formatDate(date, { month: "long", day: "numeric", year: "numeric" })}
            </span>
          ) : null}
        </p>
      )}
      {codeOutputs && customInstructions ? (
        <ShareCallout>
          {tx("This conversation may reflect the link creator’s Custom Instructions, which aren’t shared and can meaningfully change how the model responds. The chat contains files or images produced by Code Interpreter which are not yet visible in Shared Chats.")}
        </ShareCallout>
      ) : (
        <>
          {codeOutputs && (
            <ShareCallout>
              {tx("This chat contains files or images produced by Code Interpreter which are not yet visible in Shared Chats.")}
            </ShareCallout>
          )}
          {customInstructions && (
            <ShareCallout>
              {tx("This conversation may reflect the link creator’s Custom Instructions, which aren’t shared and can meaningfully change how the model responds.")}
            </ShareCallout>
          )}
        </>
      )}
    </>
  );
}

function ShareCallout({ children }: { children: ReactNode }) {
  return (
    <div className="share-callout">
      <Info size={16} />
      <span>{children}</span>
    </div>
  );
}

const hasCodeOutputs = (c?: Chat) =>
  !!c?.messages.some(
    (m) => !!m.artifacts?.length || !!m.work?.some((w) => w.kind === "python")
  );
const hasCustomInstructions = (c?: Chat) =>
  !!(
    c?.customInstructions?.enabled &&
    (c.customInstructions.about.trim() || c.customInstructions.response.trim())
  );

export function ShareModal({
  chatId,
  userName,
  onClose,
  onCopied,
}: {
  chatId: string;
  userName?: string;
  onClose: () => void;
  onCopied: () => void;
}) {
  const [chat, setChat] = useState<Chat>();
  const [existing, setExisting] = useState<string | null>(null);
  // What the existing link was created with ("Update and Copy Link" only
  // appears once the title or the name choice differs).
  const [saved, setSaved] = useState<{ title: string; anonymous: boolean } | null>(null);
  const [anonymous, setAnonymous] = useState(true);
  const [nameMenu, setNameMenu] = useState(false);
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
      api<{
        share: { id: string; title: string; anonymous: boolean } | null;
      }>("/chats/" + chatId + "/share"),
    ])
      .then(([c, s]) => {
        if (!alive) return;
        setChat(c);
        setTitle(s.share?.title || c.title);
        setExisting(s.share?.id || null);
        if (s.share) {
          setSaved({ title: s.share.title, anonymous: s.share.anonymous });
          setAnonymous(s.share.anonymous);
        }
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
        body: JSON.stringify({ title: title.trim() || chat?.title, anonymous }),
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
    <Modal title={tx("Share Link to Chat")} onClose={onClose}>
      <div className="confirm-body">
        <p className="muted">
          {tx("Messages you send after creating your link won't be shared. Anyone with the URL will be able to view the shared chat.")}
        </p>
        {existing && (
          <p className="muted">
            {tx("You have shared this chat")}{" "}
            <a href={"/share/" + existing} target="_blank" rel="noreferrer">
              {tx("before")}
            </a>
            {tx(". Copying the link again updates the shared snapshot.")}
          </p>
        )}
        {(hasCodeOutputs(chat) || hasCustomInstructions(chat)) && (
          <p className="muted share-notes">
            {hasCodeOutputs(chat) && hasCustomInstructions(chat)
              ? tx("Recipients won’t be able to view images, download files, or custom profiles.")
              : hasCodeOutputs(chat)
                ? tx("Recipients won’t be able to view Code Interpreter images or download files.")
                : tx("Your Custom Instructions won’t be shared with viewers.")}
          </p>
        )}
        <div className="share-preview" aria-hidden="true">
          {preview.map((m) => (
            <div key={m.id} className={"share-preview-row " + m.role}>
              <strong>{m.role === "user" ? "U" : tx("AI")}</strong>
              <span>{m.text.slice(0, 220) || "…"}</span>
            </div>
          ))}
        </div>
        <div className="share-title-row">
          <div className="share-title-main">
            {editing ? (
              <input
                autoFocus
                aria-label={tx("Shared chat title")}
                value={title}
                maxLength={100}
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") setEditing(false);
                }}
                onBlur={() => setEditing(false)}
              />
            ) : (
              <strong>{title || tx("Untitled")}</strong>
            )}
            <small>
              {!anonymous && userName ? userName + " · " : ""}
              {formatDate(Date.now(), { month: "long", day: "numeric", year: "numeric" })}
            </small>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label={tx("Edit title")}
            onClick={() => setEditing(true)}
          >
            <Pencil size={15} />
          </button>
          {userName && (
            <div className="share-name-menu">
              <button
                type="button"
                className="icon-button"
                aria-label={tx("More")}
                aria-expanded={nameMenu}
                onClick={() => setNameMenu((v) => !v)}
              >
                <MoreHorizontal size={16} />
              </button>
              {nameMenu && (
                <div className="share-name-pop" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAnonymous((v) => !v);
                      setNameMenu(false);
                    }}
                  >
                    <User size={15} />
                    {anonymous ? tx("Share your name") : tx("Share anonymously")}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        {manualLink && (
          <div className="share-manual">
            <span className="muted">
              {tx("Link created. Copy it manually (clipboard access was blocked):")}
            </span>
            <input
              readOnly
              aria-label={tx("Shared link URL")}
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
              ? tx("Copied!")
              : phase === "copying"
              ? tx("Copying...")
              : existing &&
                  saved &&
                  ((title.trim() || chat?.title) !== saved.title ||
                    anonymous !== saved.anonymous)
              ? tx("Update and Copy Link")
              : tx("Copy Link")}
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
  const [reportOpen, setReportOpen] = useState(false);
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
          <h1>{tx("Shared link not found")}</h1>
          <p>{error}</p>
        </div>
      </div>
    );
  if (!data) return <div className="shared-page" />;
  return (
    <div className="shared-page">
      <div className="conversation-label is-shared">
        <span>{tx("Shared Chat")}</span>
        <span className="header-sep">•</span>
        {data.model === "gpt4" && data.mode === "code" && (
          <CodeInterpreterIcon size={15} className="purple" />
        )}
        <span>{tx("Model:")}{" "}{modelLabel(data)}</span>
      </div>
      <div className="shared-title">
        <ShareHeading
          large
          title={data.title}
          author={data.author}
          date={data.created}
          codeOutputs={!!data.hasCodeOutputs}
          customInstructions={!!data.hasCustomInstructions}
        />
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
          {tx("Continue this conversation")}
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
            {copied ? tx("Copied!") : tx("Copy link")}
          </button>
        </p>
        <nav className="shared-links" aria-label={tx("Shared chat links")}>
          <button type="button" className="inline-link" onClick={() => setReportOpen(true)}>
            {tx("Report content")}
          </button>
          <span>|</span>
          <a href="/?info=terms">{tx("Terms of use")}</a>
          <span>|</span>
          <a href="/?info=privacy">{tx("Privacy policy")}</a>
        </nav>
      </div>
      {reportOpen && (
        <ReportModal shareId={shareId} onClose={() => setReportOpen(false)} />
      )}
    </div>
  );
}

/** August 2023 "Report This Content"; stored on this server for its operator. */
function ReportModal({ shareId, onClose }: { shareId: string; onClose: () => void }) {
  const [reasons, setReasons] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  if (done)
    return (
      <Modal title={tx("Thank you for your report!")} onClose={onClose}>
        <div className="confirm-body">
          <p>{tx("Thank you for your report.")}</p>
          <p className="muted">{tx("Reports are kept on this server for its operator.")}</p>
          <div className="edit-actions" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="primary" onClick={onClose}>
              {tx("Close")}
            </button>
          </div>
        </div>
      </Modal>
    );
  return (
    <Modal title={tx("Report This Content")} onClose={onClose}>
      <form
        className="feedback-body"
        onSubmit={(e) => {
          e.preventDefault();
          setSending(true);
          setError("");
          api("/share/" + shareId + "/report", {
            method: "POST",
            body: JSON.stringify({ reasons, text }),
          })
            .then(() => setDone(true))
            .catch((err) => setError((err as Error).message))
            .finally(() => setSending(false));
        }}
      >
        <textarea
          autoFocus
          aria-label={tx("Report details")}
          maxLength={2000}
          value={text}
          placeholder={tx("What is wrong with the response? What about this response is harmful? Please be as specific as possible, and add any details that are not present in the checkboxes below.")}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="feedback-reasons">
          {(
            [
              ["harmful", "This content is harmful or offensive"],
              ["sexual", "This content contains sexual abuse"],
              ["copyright", "This content violates copyright law"],
              ["other", "I don't like this for some other reason (please describe)"],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={reasons.includes(key)}
                onChange={(e) =>
                  setReasons((r) =>
                    e.target.checked ? [...r, key] : r.filter((x) => x !== key)
                  )
                }
              />
              {tx(label)}
            </label>
          ))}
        </div>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        <div className="feedback-actions">
          <button
            type="submit"
            className="primary"
            disabled={sending || (!reasons.length && !text.trim())}
          >
            {tx("Submit report")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
