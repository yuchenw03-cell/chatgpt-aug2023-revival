import { useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Info } from "lucide-react";
import type { CustomInstructions } from "../shared/types.ts";
import { Modal } from "./components";
import { tx } from "./i18n";

/** August 2023 limit; longer text turns red and blocks Save. */
export const CI_LIMIT = 1500;
const INTRO_KEY = "revival-ci-intro-seen";

const ABOUT_TIPS = [
  "Where are you based?",
  "What do you do for work?",
  "What are your hobbies and interests?",
  "What subjects can you talk about for hours?",
  "What are some goals you have?",
];
const RESPONSE_TIPS = [
  "How formal or casual should ChatGPT be?",
  "How long or short should responses generally be?",
  "How do you want to be addressed?",
  "Should ChatGPT have opinions on topics or remain neutral?",
];

/**
 * Custom instructions dialog as in the August 23, 2023 build: an info icon
 * beside the title, "Thought starters" beside the focused field with a
 * Show tips / Hide tips switch, a red counter past 1,500 characters, an
 * unsaved-changes check, and a one-time "Introducing Custom Instructions".
 */
export function CustomInstructionsModal({
  initial,
  onSave,
  onClose,
  onLearnMore,
}: {
  initial: CustomInstructions;
  onSave: (next: CustomInstructions) => Promise<void>;
  onClose: () => void;
  onLearnMore: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirmClose, setConfirmClose] = useState(false);
  const [introSeen, setIntroSeen] = useState(
    () => localStorage.getItem(INTRO_KEY) === "1"
  );
  const changed =
    draft.about !== initial.about ||
    draft.response !== initial.response ||
    draft.enabled !== initial.enabled;
  const overLimit =
    draft.about.length > CI_LIMIT || draft.response.length > CI_LIMIT;
  const requestClose = () => (changed ? setConfirmClose(true) : onClose());

  if (!introSeen) {
    const dismiss = () => {
      localStorage.setItem(INTRO_KEY, "1");
      setIntroSeen(true);
    };
    return (
      <Modal title={tx("Introducing Custom Instructions")} onClose={dismiss}>
        <div className="ci-intro">
          <p>
            {tx("Customize your interactions with ChatGPT by providing specific details and guidelines for your chats.")}
          </p>
          <p>
            {tx("Whenever you edit your custom instructions, they'll take effect in all new chats you create. Existing chats won't be updated.")}
          </p>
          <p className="muted">
            {tx("Your instructions are stored on this server and sent to the configured model with each new chat. They may be shared with any plugins you've enabled.")}
          </p>
          <div className="modal-actions">
            <button type="button" className="primary" onClick={dismiss}>
              {tx("OK")}
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  if (confirmClose) {
    return (
      <Modal
        title={tx("You have unsaved changes.")}
        onClose={() => setConfirmClose(false)}
      >
        <div className="confirm-body">
          <p>
            {tx("Are you sure you want to exit? Any changes you made will be permanently lost.")}
          </p>
          <div className="edit-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => setConfirmClose(false)}
            >
              {tx("Back")}
            </button>
            <button type="button" className="danger" onClick={onClose}>
              {tx("Exit")}
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  async function submit() {
    if (overLimit) {
      setError(
        tx("Please limit your responses to {limit} characters or less.", {
          limit: CI_LIMIT,
        })
      );
      return;
    }
    if (!changed || saving) return;
    setSaving(true);
    setError("");
    try {
      await onSave(draft);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={tx("Custom instructions")}
      className="ci-modal"
      onClose={requestClose}
      titleExtra={
        <span className="ci-title-info" tabIndex={0}>
          <Info size={20} />
          <span className="ci-title-tip" role="tooltip">
            <button type="button" className="inline-link" onClick={onLearnMore}>
              {tx("Learn more")}
            </button>{" "}
            {tx("about Custom instructions and how they’re used to help ChatGPT provide better responses.")}
          </span>
        </span>
      }
    >
      <form
        className="ci-body"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="ci-help">
          {tx("What would you like ChatGPT to know about you to provide better responses?")}
        </p>
        <TipsField
          label={tx("What would you like ChatGPT to know about you to provide better responses?")}
          value={draft.about}
          disabled={!draft.enabled}
          onChange={(about) => setDraft((d) => ({ ...d, about }))}
          onSubmit={() => void submit()}
          tips={ABOUT_TIPS}
        />
        <p className="ci-help">{tx("How would you like ChatGPT to respond?")}</p>
        <TipsField
          label={tx("How would you like ChatGPT to respond?")}
          value={draft.response}
          disabled={!draft.enabled}
          onChange={(response) => setDraft((d) => ({ ...d, response }))}
          onSubmit={() => void submit()}
          tips={RESPONSE_TIPS}
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="ci-footer">
          <label className="ci-toggle-label">
            <span>{tx("Enable for new chats")}</span>
            <button
              type="button"
              className={"toggle " + (draft.enabled ? "on" : "")}
              role="switch"
              aria-checked={draft.enabled}
              aria-label={
                draft.enabled
                  ? tx("Disable chat preferences")
                  : tx("Enable chat preferences")
              }
              onClick={() => setDraft((d) => ({ ...d, enabled: !d.enabled }))}
            >
              <span />
            </button>
          </label>
          <div className="ci-buttons">
            <button type="button" className="secondary" onClick={requestClose}>
              {tx("Cancel")}
            </button>
            <button
              type="submit"
              className={"primary" + (overLimit ? " visually-disabled" : "")}
              disabled={!changed || saving}
            >
              {tx("Save")}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

const TIPS_HIDDEN_KEY = "revival-ci-tips-hidden";

function TipsField({
  label,
  value,
  disabled,
  onChange,
  onSubmit,
  tips,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onChange: (v: string) => void;
  onSubmit: () => void;
  tips: string[];
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(
    () => localStorage.getItem(TIPS_HIDDEN_KEY) === "1"
  );
  const over = value.length > CI_LIMIT;
  const toggleTips = () => {
    const next = !hidden;
    setHidden(next);
    localStorage.setItem(TIPS_HIDDEN_KEY, next ? "1" : "0");
    ref.current?.focus();
  };
  return (
    <div className="ci-field">
      <div className="ci-textarea-wrap">
        <textarea
          ref={ref}
          aria-label={label}
          className={over ? "over-limit" : ""}
          rows={7}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              e.metaKey &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              onSubmit();
            }
          }}
        />
        {focused && !hidden && (
          <ThoughtStarters>
            <ul>
              {tips.map((t) => (
                <li key={t}>{tx(t)}</li>
              ))}
            </ul>
          </ThoughtStarters>
        )}
      </div>
      <div className={"ci-field-meta" + (over ? " over" : "")}>
        <span>
          {value.length}/{CI_LIMIT}
        </span>
        {focused && (
          <button
            type="button"
            tabIndex={-1}
            className="ci-tips-toggle"
            // Keep the textarea focused while toggling.
            onMouseDown={(e) => e.preventDefault()}
            onClick={toggleTips}
          >
            {hidden ? tx("Show tips") : tx("Hide tips")}
            {hidden ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
          </button>
        )}
      </div>
    </div>
  );
}

function ThoughtStarters({ children }: { children: ReactNode }) {
  return (
    <div className="ci-tips" role="note">
      <strong>{tx("Thought starters")}</strong>
      {children}
    </div>
  );
}
