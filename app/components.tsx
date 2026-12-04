import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  X,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Copy,
  Download,
  Zap,
  ThumbsUp,
  ThumbsDown,
  ArrowUp,
  Globe,
  Calculator,
  BookOpen,
  Library,
  Link2,
  GitBranch,
  TrendingUp,
  CloudSun,
  Ruler,
  ImagePlus,
  ChartCandlestick,
  MapPinned,
  QrCode,
  Clock,
  Puzzle,
  ExternalLink,
  Minus,
  ImageOff,
  Type,
  PieChart,
  Layers,
} from "lucide-react";
import { Markdown } from "./FormattedText";
import { MermaidDiagram } from "./MermaidDiagram";
import { classifyPython, VERBS, type PythonTask } from "./task-kind";
import type {
  Work,
  Artifact,
  Message,
  Model,
  Mode,
  MessagePart,
} from "../shared/types.ts";
import gpt35Avatar from "./assets/avatars/gpt-35.png";
import gpt4Avatar from "./assets/avatars/gpt-4.png";
import { tx } from "./i18n";

/**
 * Iconic July/August 2023 GPT-4 Code Interpreter terminal-with-sparkle SVG.
 */
export function CodeInterpreterIcon({
  size = 16,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="2.5"
        y="4.5"
        width="17"
        height="15"
        rx="3.2"
        fill="currentColor"
      />
      <path
        d="M6.8 9.4L10 12L6.8 14.6"
        stroke="#202123"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M11.6 14.6H15.2"
        stroke="#202123"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M19.5 1.5L20.3 3.9L22.7 4.7L20.3 5.5L19.5 7.9L18.7 5.5L16.3 4.7L18.7 3.9L19.5 1.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function IconButton({
  label,
  onClick,
  children,
  disabled = false,
  className = "",
  active = false,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  className?: string;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      className={
        "icon-button" +
        (active ? " active" : "") +
        (className ? " " + className : "")
      }
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

export function Modal({
  title,
  onClose,
  children,
  wide = false,
  titleExtra,
  className,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  /** Rendered right after the title (e.g. an info icon). */
  titleExtra?: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={(wide ? "modal wide" : "modal") + (className ? " " + className : "")}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = ref.current!.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onClose();
        }
      }}
    >
      <header>
        <h2>
          {title}
          {titleExtra}
        </h2>
        <IconButton label={tx("Close dialog")} onClick={onClose}>
          <X size={20} />
        </IconButton>
      </header>
      {children}
    </dialog>
  );
}

export function PluginGlyph({
  icon,
  size = 20,
}: {
  icon: string;
  size?: number;
}) {
  switch (icon) {
    case "globe":
      return <Globe size={size} />;
    case "sigma":
      return <Calculator size={size} />;
    case "book":
      return <BookOpen size={size} />;
    case "library":
      return <Library size={size} />;
    case "link":
      return <Link2 size={size} />;
    case "git":
      return <GitBranch size={size} />;
    case "trending":
      return <TrendingUp size={size} />;
    case "cloud":
      return <CloudSun size={size} />;
    case "clock":
      return <Clock size={size} />;
    case "ruler":
      return <Ruler size={size} />;
    case "image":
      return <ImagePlus size={size} />;
    case "candles":
      return <ChartCandlestick size={size} />;
    case "map":
      return <MapPinned size={size} />;
    case "qr":
      return <QrCode size={size} />;
    default:
      return <Puzzle size={size} />;
  }
}

function tryParseSearchResults(outputs: string[]) {
  if (!outputs.length) return null;
  try {
    const parsed = JSON.parse(outputs[0]);
    if (
      parsed &&
      parsed.engine === "deepseek-search" &&
      Array.isArray(parsed.results)
    ) {
      return parsed as {
        query: string;
        count: number;
        results: Array<{
          title: string;
          url: string;
          rerank_score?: number;
          snippet?: string;
        }>;
      };
    }
  } catch {}
  return null;
}

/** Heroicons v1 "code" outline (MIT), the July 2023 `code` avatar glyph. */
function CodeGlyph({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"
      />
    </svg>
  );
}

type LiveAvatar =
  | { kind: "text" }
  | { kind: "code" }
  | { kind: "chart" }
  | { kind: "plugin"; icon?: string };

/**
 * While a turn is generating, the July 2023 avatar followed the newest step
 * (text → "T", code / code output → code glyph, plugin → its logo) on the
 * model colour, then returned to the normal avatar when the turn finished.
 */
function liveAvatarFor(
  message: Message,
  parts: MessagePart[],
  pluginIcons: Record<string, string>
): LiveAvatar | undefined {
  if (message.role !== "assistant" || message.status !== "working") return;
  // Plot images and inline notices belong to the preceding tool step
  // (July 2023: code execution output kept the code avatar).
  const last = [...parts].reverse().find((p) => p.type === "text" || p.type === "work");
  if (!last) return;
  if (last.type === "text") return last.text.trim() ? { kind: "text" } : undefined;
  const w = message.work?.find((x) => x.id === last.workId);
  if (!w) return;
  if (w.kind === "plugin")
    return { kind: "plugin", icon: w.name ? pluginIcons[w.name] : undefined };
  return pythonTaskFor(message, w) === "calculating"
    ? { kind: "chart" }
    : { kind: "code" };
}

/** Classifies a Python step, inheriting the previous step's kind while the
 * code is still empty so the label does not flicker as code streams in. */
function pythonTaskFor(message: Message, work: Work): PythonTask {
  const own = classifyPython(work.code);
  if (own) return own;
  const python = (message.work || []).filter((w) => w.kind === "python");
  const index = python.findIndex((w) => w.id === work.id);
  for (let i = index - 1; i >= 0; i--) {
    const prev = classifyPython(python[i].code);
    if (prev) return prev;
  }
  return "working";
}

function WorkPanel({ work, task }: { work: Work; task: PythonTask }) {
  const [open, setOpen] = useState(false);
  const running = work.status === "working";
  const failed = work.status === "failed";
  const isPlugin = work.kind === "plugin";
  const pluginLabel = work.name || tx("Plugin");
  // July 2023 bundle: the Python expander only ever said "Working..." or
  // "Finished working"; errors appeared as a traceback inside the results.
  const label = isPlugin
    ? running
      ? tx("Using {name}...", { name: pluginLabel })
      : work.status === "completed"
      ? tx("Used {name}", { name: pluginLabel })
      : failed
      ? tx("Error using {name}", { name: pluginLabel })
      : tx("Stopped {name}", { name: pluginLabel })
    : tx(VERBS[task][running ? 0 : 1]);
  const searchPreview = isPlugin ? tryParseSearchResults(work.outputs) : null;
  const hasOutput = work.outputs.some((o) => o.trim());

  return (
    <div
      className={
        "work-panel" +
        (open ? " expanded" : " collapsed") +
        (running ? " is-working" : " is-complete") +
        (failed ? " is-failed" : "")
      }
    >
      <div className="work-pill" data-complete={!running}>
        <span className="work-label">{label}</span>
        {running && (
          <span
            className={"spinner work-spinner" + (open ? "" : " gap-left")}
            aria-hidden="true"
          />
        )}
        <button
          type="button"
          className="work-toggle"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
        >
          <span>{open ? tx("Hide work") : tx("Show work")}</span>
          <ChevronDown size={14} className="work-chevron" />
        </button>
      </div>
      {open && (
        <div className="work-body">
          {isPlugin && (
            <div className="work-sub-header">
              {tx("REQUEST TO")}{" "}{pluginLabel.toUpperCase()}
            </div>
          )}
          {work.code ? (
            <Markdown
              text={
                "```" +
                (work.kind === "python" ? "python" : "json") +
                "\n" +
                work.code +
                "\n```"
              }
            />
          ) : (
            <div className="work-placeholder">
              {running ? tx("Writing Python code…") : tx("(Empty input)")}
            </div>
          )}
          {isPlugin ? (
            (hasOutput || !running) && (
              <div className="work-output-block">
                <div className="work-output-label">
                  {tx("RESPONSE FROM")}{" "}{pluginLabel.toUpperCase()}
                </div>
                {searchPreview && searchPreview.results.length > 0 ? (
                  <div className="search-result-list">
                    {searchPreview.results.map((r, i) => (
                      <a
                        key={i}
                        className="search-result-item"
                        href={r.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <div className="search-result-top">
                          <strong>{r.title || r.url}</strong>
                          <ExternalLink size={12} />
                        </div>
                        <span className="search-result-url">
                          {r.url}
                          {r.rerank_score !== undefined
                            ? ` · score ${r.rerank_score}`
                            : ""}
                        </span>
                        {r.snippet && (
                          <p className="search-result-snippet">{r.snippet}</p>
                        )}
                      </a>
                    ))}
                  </div>
                ) : (
                  <div className="work-output-scroll">
                    <pre>{hasOutput ? work.outputs.join("\n") : "(No output)"}</pre>
                  </div>
                )}
              </div>
            )
          ) : failed && hasOutput ? (
            <div className="work-traceback">
              <div className="work-output-scroll">
                <pre>{work.outputs.join("\n")}</pre>
              </div>
            </div>
          ) : (
            hasOutput && (
              <div className="work-output-block">
                <div className="work-output-label">{tx("STDOUT/STDERR")}</div>
                <div className="work-output-scroll">
                  <pre>{work.outputs.join("\n")}</pre>
                </div>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}

/** Heroicons v2 solid "document" (MIT), the July 2023 FileTile glyph. */
function DocumentGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M5.625 1.5c-1.036 0-1.875.84-1.875 1.875v17.25c0 1.035.84 1.875 1.875 1.875h12.75c1.035 0 1.875-.84 1.875-1.875V12.75A3.75 3.75 0 0016.5 9h-1.875a1.875 1.875 0 01-1.875-1.875V5.25A3.75 3.75 0 009 1.5H5.625z" />
      <path d="M12.971 1.816A5.23 5.23 0 0114.25 5.25v1.875c0 .207.168.375.375.375H16.5a5.23 5.23 0 013.434 1.279 9.768 9.768 0 00-6.963-6.963z" />
    </svg>
  );
}

/**
 * July 2023 `FileTile` (2023-07-07 bundle): a compact two-part tile, text-xs.
 * Grey icon block + light filename block; images become a 40px thumbnail.
 * In the composer, removal is a small round badge on the top-right corner
 * (hover on desktop) and upload progress is a ring badge in the same spot.
 * In messages, hovering the icon block turns it black with a download arrow.
 */
export function FileChip({
  f,
  onRemove,
  variant = "message",
  linked = true,
  progress,
}: {
  f: Artifact;
  onRemove?: () => void;
  variant?: "composer" | "message";
  linked?: boolean;
  /** 0–1 while uploading: shows the circular progress badge. */
  progress?: number;
}) {
  const uploading = progress !== undefined;
  // Bundle: the composer tile only offers removal; download-on-hover is for
  // tiles inside sent messages.
  const downloadable = linked && !uploading && variant === "message";
  const thumb = f.image && !uploading ? `/api/files/${f.id}?inline=1` : "";
  const body = thumb ? (
    <span
      className="file-tile-thumb"
      style={{ backgroundImage: `url(${thumb})` }}
    >
      {downloadable && <Download className="file-tile-dl" size={20} />}
    </span>
  ) : (
    <>
      <span className="file-tile-icon" aria-hidden="true">
        <span className="file-tile-doc">
          <DocumentGlyph />
        </span>
        {downloadable && <Download className="file-tile-dl" size={20} />}
      </span>
      <span className="file-tile-name">
        <span>{f.name}</span>
      </span>
    </>
  );
  return (
    <span
      className={
        "file-tile tile-" +
        variant +
        (downloadable ? " downloadable" : "") +
        (uploading ? " uploading" : "")
      }
      title={f.name}
    >
      {downloadable ? (
        <a className="file-tile-body" href={"/api/files/" + f.id}>
          {body}
        </a>
      ) : (
        <span className="file-tile-body">{body}</span>
      )}
      {uploading && progress < 1 && (
        <span className="file-tile-badge progress" aria-label={tx("Uploading")}>
          <ProgressRing value={progress} />
        </span>
      )}
      {onRemove && !uploading && (
        <button
          type="button"
          className="file-tile-badge remove"
          aria-label={tx("Remove {name}", { name: f.name })}
          title={tx("Remove file")}
          onClick={onRemove}
        >
          <X size={12} strokeWidth={2} />
        </button>
      )}
    </span>
  );
}

function ProgressRing({ value }: { value: number }) {
  // Bundle geometry: 120×120 viewBox, r=45, stroke 20, gray-200 track.
  const c = 2 * Math.PI * 45;
  const pct = Math.min(1, Math.max(0, value));
  return (
    <svg
      className="progress-ring"
      viewBox="0 0 120 120"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct * 100)}
    >
      <circle cx="60" cy="60" r="45" className="progress-ring-track" />
      <circle
        cx="60"
        cy="60"
        r="45"
        className="progress-ring-value"
        strokeDasharray={`${c} ${c}`}
        strokeDashoffset={c - pct * c}
      />
    </svg>
  );
}

export type BranchInfo = {
  index: number;
  count: number;
  prevId?: string;
  nextId?: string;
};

export function MessageRow({
  message,
  model,
  mode,
  onEdit,
  onFeedback,
  onSwitchBranch,
  branch,
  busy,
  userInitial = "U",
  userAvatarColor = "#bc6938",
  shared = false,
  comparison,
  pluginIcons = {},
}: {
  message: Message;
  model: Model;
  mode: Mode;
  onEdit: (id: string, text: string) => void;
  onFeedback?: (id: string, value: "up" | "down" | null) => void;
  onSwitchBranch?: (nodeId: string) => void;
  branch?: BranchInfo;
  busy: boolean;
  userInitial?: string;
  userAvatarColor?: string;
  /** Read-only rendering for a shared link snapshot. */
  shared?: boolean;
  /** "Was this response better or worse?" after a regeneration. */
  comparison?: {
    onChoose: (choice: "new" | "original" | "same") => void;
    onDismiss: () => void;
  };
  /** Plugin display name -> glyph id, for the live plugin avatar. */
  pluginIcons?: Record<string, string>;
}) {
  const [edit, setEdit] = useState(false),
    [text, setText] = useState(message.text),
    [copied, setCopied] = useState(false);

  // July 2023 bundle: at rest every assistant turn shows the OpenAI logo on
  // the model colour (Code Interpreter included); task icons appear only
  // while the turn is generating (see liveAvatarFor).
  const avatar = model === "gpt4" ? gpt4Avatar : gpt35Avatar;
  const avatarLabel =
    model === "gpt4"
      ? mode === "code"
        ? tx("GPT-4 Code Interpreter")
        : "GPT-4"
      : "GPT-3.5";

  const workById = new Map((message.work || []).map((w) => [w.id, w]));
  const artifactById = new Map((message.artifacts || []).map((a) => [a.id, a]));

  // Build ordered render parts with full backward compatibility for legacy messages
  const parts: MessagePart[] =
    message.parts && message.parts.length > 0
      ? message.parts
      : [
          ...(message.work || []).map(
            (w): MessagePart => ({ type: "work", workId: w.id })
          ),
          ...(message.text
            ? [{ type: "text" as const, text: message.text }]
            : []),
        ];

  const renderedImageIds = new Set(
    parts
      .filter((p): p is { type: "image"; artifactId: string } => p.type === "image")
      .map((p) => p.artifactId)
  );

  const inlineImageIds = [...renderedImageIds];
  const isMentionedInText = (name: string) => {
    const encoded = encodeURIComponent(name);
    return (
      message.text.includes(`/mnt/data/${name}`) ||
      message.text.includes(`/mnt/data/${encoded}`) ||
      message.text.includes(`sandbox:${name}`)
    );
  };
  const working = message.status === "working";
  const lastPart = parts.at(-1);
  const runningWork = (message.work || []).some((w) => w.status === "working");
  // July 2023 `.result-streaming`: the ▋ cursor trails the last streamed
  // character; before any text (or between tool calls) it stands alone.
  const standaloneCursor =
    working && !runningWork && (!lastPart || lastPart.type !== "text");
  const live = shared ? undefined : liveAvatarFor(message, parts, pluginIcons);
  const modelColor = model === "gpt4" ? "#ab68ff" : "#19c37d";

  // Show unreferenced artifacts at the bottom without duplicating inline plots or cited sandbox links
  const trailingArtifacts = (message.artifacts || []).filter((a) => {
    if (a.source === "inline-plot" || a.source === "plugin") {
      return !renderedImageIds.has(a.id);
    }
    if (a.image && renderedImageIds.has(a.id)) {
      return !isMentionedInText(a.name);
    }
    return !isMentionedInText(a.name);
  });

  const branchNav =
    branch && branch.count > 1 && onSwitchBranch ? (
      <div className="branch-nav" aria-label={tx("Message versions")}>
        <button
          type="button"
          disabled={busy || !branch.prevId}
          aria-label={tx("Previous version")}
          onClick={() => branch.prevId && onSwitchBranch(branch.prevId)}
        >
          <ChevronLeft size={14} />
        </button>
        <span>
          {branch.index + 1} / {branch.count}
        </span>
        <button
          type="button"
          disabled={busy || !branch.nextId}
          aria-label={tx("Next version")}
          onClick={() => branch.nextId && onSwitchBranch(branch.nextId)}
        >
          <ChevronRight size={14} />
        </button>
      </div>
    ) : null;

  return (
    <article className={"message " + message.role}>
      <div className="message-inner">
        <div className="avatar-col">
          <div
            className={
              "avatar " + (message.role === "assistant" ? "ai" : "human")
            }
            style={
              message.role === "user"
                ? { background: userAvatarColor }
                : undefined
            }
          >
            {message.role === "assistant" ? (
              live ? (
                <span
                  key={live.kind + (live.kind === "plugin" ? live.icon : "")}
                  className={"live-avatar live-" + live.kind}
                  style={{ background: modelColor }}
                  role="img"
                  aria-label={avatarLabel + " avatar"}
                >
                  {live.kind === "text" ? (
                    <Type size={20} strokeWidth={2} />
                  ) : live.kind === "code" ? (
                    <CodeGlyph size={20} />
                  ) : live.kind === "chart" ? (
                    <PieChart size={20} strokeWidth={2} />
                  ) : live.icon ? (
                    <PluginGlyph icon={live.icon} size={20} />
                  ) : (
                    <Layers size={20} strokeWidth={2} />
                  )}
                </span>
              ) : (
                <img src={avatar} alt={avatarLabel + " avatar"} />
              )
            ) : (
              userInitial
            )}
          </div>
          {branchNav}
        </div>
        <div className="message-content">
          {edit ? (
            <div className="inline-edit-wrap">
              <textarea
                aria-label={tx("Edit message")}
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="edit-text"
                autoFocus
                rows={Math.max(2, text.split("\n").length)}
              />
              <div className="edit-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={!text.trim()}
                  onClick={() => {
                    onEdit(message.id, text);
                    setEdit(false);
                  }}
                >
                  {tx("Save & Submit")}
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setEdit(false)}
                >
                  {tx("Cancel")}
                </button>
              </div>
            </div>
          ) : (
            <>
              {message.role === "user" ? (
                <>
                  <p className="user-text">{message.text}</p>
                  {message.files && message.files.length > 0 && (
                    <div className="user-files">
                      {message.files.map((f) => (
                        <FileChip
                          key={f.id}
                          f={f}
                          variant="message"
                          linked={!shared}
                        />
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <>
                  {parts.map((part, idx) => {
                    if (part.type === "work") {
                      const w = workById.get(part.workId);
                      return w ? (
                        <WorkPanel
                          key={w.id}
                          work={w}
                          task={pythonTaskFor(message, w)}
                        />
                      ) : null;
                    }
                    if (part.type === "image") {
                      const a = artifactById.get(part.artifactId);
                      if (!a) return null;
                      return shared ? (
                        <SharedImagePlaceholder key={"img-" + a.id} />
                      ) : (
                        <div key={"img-" + a.id} className="inline-plot">
                          <img
                            src={"/api/files/" + a.id + "?inline=1"}
                            alt={a.name}
                            loading="lazy"
                          />
                          {a.source === "plugin" && (
                            <div className="plugin-image-caption">
                              {tx("Generated by plugin")}
                            </div>
                          )}
                        </div>
                      );
                    }
                    if (part.type === "diagram") {
                      return (
                        <MermaidDiagram
                          key={"diagram-" + idx}
                          title={part.title}
                          source={part.mermaid}
                        />
                      );
                    }
                    if (part.type === "notice") {
                      return (
                        <div
                          key={"notice-" + idx}
                          className="tool-breaker-pill"
                          role="status"
                        >
                          <Zap size={14} aria-hidden="true" />
                          <span>{part.text}</span>
                        </div>
                      );
                    }
                    return (
                      <Markdown
                        key={"txt-" + idx}
                        text={part.text}
                        artifacts={shared ? [] : message.artifacts}
                        markMissing={!shared}
                        inlineImageIds={inlineImageIds}
                        streaming={working && idx === parts.length - 1}
                      />
                    );
                  })}
                  {standaloneCursor && (
                    <span className="typing-cursor" aria-hidden="true" />
                  )}
                  {!shared && trailingArtifacts.length > 0 && (
                    <div className="trailing-artifacts">
                      {trailingArtifacts.map((f) => (
                        <div key={f.id} className="artifact">
                          {f.image && !renderedImageIds.has(f.id) && (
                            <div className="inline-plot">
                              <img
                                src={"/api/files/" + f.id + "?inline=1"}
                                alt={f.name}
                                loading="lazy"
                              />
                            </div>
                          )}
                          {f.source !== "inline-plot" && (
                            <a
                              className="download-link"
                              href={"/api/files/" + f.id}
                            >
                              <Download size={15} />
                              {f.name}
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
              {message.error && (
                <div role="alert" className="message-error">
                  <p>{tx(message.error)}</p>
                  {message.errorDetail && (
                    <details className="message-error-detail">
                      <summary>{tx("Details")}</summary>
                      <pre>{message.errorDetail}</pre>
                    </details>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        {!shared && !(message.role === "assistant" && working) && (
        <div
          className={
            "message-actions" + (message.feedback ? " has-feedback" : "")
          }
        >
          {message.role === "user" ? (
            <IconButton
              label={tx("Edit message")}
              disabled={busy}
              onClick={() => {
                setText(message.text);
                setEdit(true);
              }}
            >
              <Pencil size={15} />
            </IconButton>
          ) : (
            <>
              <IconButton
                label={tx("Copy response")}
                onClick={() =>
                  void navigator.clipboard.writeText(message.text).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  })
                }
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
              </IconButton>
              {onFeedback && (
                <>
                  <IconButton
                    label={tx("Good response")}
                    active={message.feedback === "up"}
                    onClick={() =>
                      onFeedback(
                        message.id,
                        message.feedback === "up" ? null : "up"
                      )
                    }
                  >
                    <ThumbsUp size={15} />
                  </IconButton>
                  <IconButton
                    label={tx("Bad response")}
                    active={message.feedback === "down"}
                    onClick={() =>
                      onFeedback(
                        message.id,
                        message.feedback === "down" ? null : "down"
                      )
                    }
                  >
                    <ThumbsDown size={15} />
                  </IconButton>
                </>
              )}
            </>
          )}
        </div>
        )}
      </div>
      {comparison && (
        <div className="comparison-bar" role="group">
          <span className="comparison-question">
            {tx("Was this response better or worse?")}
          </span>
          <button
            type="button"
            title={tx("This response was better than the previous response")}
            onClick={() => comparison.onChoose("new")}
          >
            <ThumbsUp size={14} />
            {tx("Better")}
          </button>
          <button
            type="button"
            title={tx("This response was worse than the previous response")}
            onClick={() => comparison.onChoose("original")}
          >
            <ThumbsDown size={14} />
            {tx("Worse")}
          </button>
          <button
            type="button"
            title={tx("This response was the same in quality")}
            onClick={() => comparison.onChoose("same")}
          >
            <Minus size={14} />
            {tx("Same")}
          </button>
          <IconButton label={tx("Dismiss")} onClick={comparison.onDismiss}>
            <X size={14} />
          </IconButton>
        </div>
      )}
    </article>
  );
}

function SharedImagePlaceholder() {
  return (
    <div className="shared-image-placeholder">
      <ImageOff size={20} />
      <span>{tx("Image output is not supported in a shared chat")}</span>
    </div>
  );
}

export type PromptCard = {
  title: string;
  subtitle: string;
  prompt: string;
};

export const AUGUST_GENERAL_PROMPTS: PromptCard[] = [
  {
    title: "Compare storytelling techniques",
    subtitle: "in novels and in films",
    prompt: "Compare storytelling techniques in novels and in films",
  },
  {
    title: "Explain nostalgia",
    subtitle: "to a kindergartener",
    prompt: "Explain nostalgia to a kindergartener",
  },
  {
    title: "Create a content calendar",
    subtitle: "for a TikTok account",
    prompt: "Create a content calendar for a TikTok account",
  },
  {
    title: "Design a database schema",
    subtitle: "for an online merch store",
    prompt: "Design a database schema for an online merch store",
  },
];

export const AUGUST_CODE_PROMPTS: PromptCard[] = [
  {
    title: "Analyze an uploaded CSV",
    subtitle: "summary statistics, missing values, and trends",
    prompt:
      "Write Python to generate a small sample sales dataset, compute monthly summary statistics, and plot a clean revenue chart.",
  },
  {
    title: "Simulate a Monte Carlo forecast",
    subtitle: "plot distribution with 10th/50th/90th percentiles",
    prompt:
      "Run a 5,000-trial Monte Carlo simulation in Python for a portfolio over 20 years and plot the outcome distribution with key percentiles.",
  },
  {
    title: "Create a publication-ready chart",
    subtitle: "clean Matplotlib styling and exportable PNG",
    prompt:
      "Generate a clean multi-series comparison chart in Python with Matplotlib, save it to /mnt/data/comparison.png, and give me a download link.",
  },
  {
    title: "Verify a mathematical proof",
    subtitle: "symbolically and numerically with Python",
    prompt:
      "Use Python to numerically verify the Basel problem sum and plot the convergence error on a log-log scale.",
  },
];

export const AUGUST_PLUGINS_PROMPTS: PromptCard[] = [
  {
    title: "Research a topic on the live web",
    subtitle: "using DeepSeek Search & Fetch with citations",
    prompt:
      "Search the web for the latest developments in open-source AI agents and summarize the top sources with links.",
  },
  {
    title: "Find recent arXiv papers",
    subtitle: "titles, authors, abstracts, and PDF links",
    prompt:
      "Use arXiv Papers to find recent arXiv papers on test-time compute scaling and summarize their main contributions.",
  },
  {
    title: "Compute math, stats & FX rates",
    subtitle: "exact calculations and live ECB exchange rates",
    prompt:
      "Convert 1,000 USD to EUR and JPY at live ECB exchange rates, and calculate the monthly payment on a $300,000 30-year loan at 6.2% APR.",
  },
  {
    title: "Sketch a system architecture diagram",
    subtitle: "validated Mermaid flowchart ready to inspect",
    prompt:
      "Create a clean Mermaid architecture diagram showing a RAG pipeline with web search, document chunking, vector index, and reranker.",
  },
];

export function PromptExamplesGrid({
  mode,
  onSelect,
  state = "open",
}: {
  mode: Mode;
  onSelect: (prompt: string) => void;
  state?: "open" | "closing";
}) {
  const cards =
    mode === "code"
      ? AUGUST_CODE_PROMPTS
      : mode === "plugins"
      ? AUGUST_PLUGINS_PROMPTS
      : AUGUST_GENERAL_PROMPTS;
  return (
    <div
      className="prompt-examples-grid"
      data-state={state}
      aria-label={tx("Prompt examples")}
      aria-hidden={state === "closing"}
    >
      {cards.map((card) => (
        <button
          key={card.title}
          type="button"
          className="prompt-example-card"
          onClick={() => onSelect(tx(card.prompt))}
        >
          <div className="prompt-example-text">
            <strong>{tx(card.title)}</strong>
            <span>{tx(card.subtitle)}</span>
          </div>
          <span className="prompt-example-send" aria-hidden="true">
            <ArrowUp size={14} />
          </span>
        </button>
      ))}
    </div>
  );
}

/** August 3, 2023 "suggested replies": follow-ups above the composer. */
export function SuggestedReplies({
  items,
  onSelect,
  state = "open",
}: {
  items: string[];
  onSelect: (text: string) => void;
  state?: "open" | "closing";
}) {
  return (
    <div
      className="suggested-replies"
      data-state={state}
      aria-label={tx("Suggested replies")}
      aria-hidden={state === "closing"}
    >
      {items.map((text) => (
        <button
          key={text}
          type="button"
          className="suggested-reply"
          onClick={() => onSelect(text)}
        >
          <span>{text}</span>
          <ArrowUp size={13} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

export function Home({ isPlus = true }: { isPlus?: boolean }) {
  return (
    <div className="home home-august">
      <h1>
        {tx("ChatGPT")}{" "}{isPlus && <span className="plus-badge">{tx("PLUS")}</span>}
      </h1>
    </div>
  );
}
