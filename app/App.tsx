import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Plus,
  PanelLeftClose,
  PanelLeftOpen,
  Power,
  MessageSquare,
  Trash2,
  Pencil,
  MoreHorizontal,
  Settings,
  Zap,
  ChevronDown,
  Check,
  Sparkles,
  Puzzle,
  FlaskConical,
  Database,
  X,
  Send,
  Clock,
  Ruler,
  RotateCcw,
  Square,
  LogOut,
  ArrowDown,
  Terminal,
  SlidersHorizontal,
  HelpCircle,
  Keyboard,
  Download,
  Play,
  Upload,
  KeyRound,
  Search,
  ChevronRight,
  Lock,
  User,
  Share,
  FilePlus,
  Link2,
  ExternalLink,
  Menu,
  FileText,
  ChevronLeft,
  Info,
  MessageCircle,
  ShieldAlert,
  CircleAlert,
} from "lucide-react";
import {
  OPTION_GROUPS,
  ciName,
  loadOptions,
  saveOptions,
  serverOptions,
  type OptionalFeatures,
} from "./options";
import { api, bootstrap, stream, uploadWithProgress } from "./api";
import {
  CodeInterpreterIcon,
  IconButton,
  Modal,
  MessageRow,
  Home,
  FileChip,
  PromptExamplesGrid,
  SuggestedReplies,
  PluginGlyph,
  type BranchInfo,
} from "./components";
import { AuthPages } from "./AuthPages";
import { CustomInstructionsModal } from "./CustomInstructions";
import { Markdown } from "./FormattedText";
import { usePresence, useTypewriter } from "./motion";
import { ShareModal, ToastViewport, type Toast } from "./Share";
import { PlanModal, SimulatedCheckoutView } from "./BillingModals";
import type {
  Bootstrap,
  Chat,
  ChatSummary,
  CustomInstructions,
  Invoice,
  Mode,
  Model,
  Artifact,
  FeedbackReason,
  MessagePart,
  SearchPluginStatus,
  SandboxHealth,
  ShareSummary,
  UserAccount,
} from "../shared/types.ts";
import { tx, formatDate, useLang, getLangSetting, setLangSetting, LANGUAGE_NAMES, type LangSetting } from "./i18n";

const labels: Record<Mode, string> = {
  default: "Default",
  code: "Code Interpreter",
  plugins: "Plugins",
};

const ACCEPT_EXTENSIONS =
  ".csv,.tsv,.txt,.json,.pdf,.xlsx,.xls,.docx,.pptx,.zip,.png,.jpg,.jpeg,.webp,.gif,.py,.md";

type ChatGroup = { label: string; items: ChatSummary[] };

function groupChatsByTime(items: ChatSummary[]): ChatGroup[] {
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const dayMs = 86400000;
  const buckets = new Map<string, ChatSummary[]>();
  const push = (label: string, item: ChatSummary) => {
    const arr = buckets.get(label);
    if (arr) arr.push(item);
    else buckets.set(label, [item]);
  };
  for (const item of items) {
    const t = item.updated || 0;
    if (t >= startOfToday) push("Today", item);
    else if (t >= startOfToday - dayMs) push("Yesterday", item);
    else if (t >= startOfToday - 7 * dayMs) push("Previous 7 Days", item);
    else if (t >= startOfToday - 30 * dayMs) push("Previous 30 Days", item);
    else {
      const d = new Date(t);
      const label =
        d.getFullYear() === now.getFullYear()
          ? formatDate(d, { month: "long" })
          : formatDate(d, { month: "long", year: "numeric" });
      push(label, item);
    }
  }
  return Array.from(buckets.entries()).map(([label, list]) => ({
    label,
    items: list,
  }));
}

function HistoryTitle({ title, animate }: { title: string; animate: boolean }) {
  const shown = useTypewriter(title, animate);
  return <span className="history-title">{shown}</span>;
}

function getBranchInfo(chat: Chat, messageId: string): BranchInfo | undefined {
  if (!chat.mapping || !chat.mapping[messageId]) return undefined;
  const node = chat.mapping[messageId];
  const siblings =
    node.parentId && chat.mapping[node.parentId]
      ? chat.mapping[node.parentId].childrenIds
      : Object.values(chat.mapping)
          .filter((n) => n.parentId === null)
          .map((n) => n.id);
  if (siblings.length <= 1) return undefined;
  const index = siblings.indexOf(messageId);
  if (index < 0) return undefined;
  return {
    index,
    count: siblings.length,
    prevId: index > 0 ? siblings[index - 1] : undefined,
    nextId: index < siblings.length - 1 ? siblings[index + 1] : undefined,
  };
}

/** August 2023: info icon beside the model name when the chat was started
 * with Custom instructions; hovering shows what was applied. */
function CustomInstructionsInfo({ ci }: { ci: CustomInstructions }) {
  return (
    <span className="ci-info" tabIndex={0} aria-label={tx("Custom instructions details")}>
      <Info size={16} />
      <span className="ci-info-pop" role="tooltip">
        <span className="ci-info-note">
          {tx("Custom instructions are on and can only be changed at the beginning of the chat.")}
        </span>
        {ci.about.trim() && (
          <span className="ci-info-section">
            <strong>{tx("What would you like ChatGPT to know about you to provide better responses?")}</strong>
            <span>{ci.about.trim()}</span>
          </span>
        )}
        {ci.response.trim() && (
          <span className="ci-info-section">
            <strong>{tx("How would you like ChatGPT to respond?")}</strong>
            <span>{ci.response.trim()}</span>
          </span>
        )}
      </span>
    </span>
  );
}

function lastCodeBlock(text: string): string | undefined {
  const matches = [...text.matchAll(/```[\w-]*\n([\s\S]*?)```/g)];
  return matches.at(-1)?.[1]?.trimEnd();
}

export function App() {
  const [boot, setBoot] = useState<Bootstrap>(),
    [chats, setChats] = useState<ChatSummary[]>([]),
    [current, setCurrent] = useState<Chat>();

  const [betaCode, setBetaCode] = useState(
      () => localStorage.getItem("revival-code") !== "false"
    ),
    // "Chat history & training" was a per-browser setting in 2023.
    [historyEnabled, setHistoryEnabled] = useState(
      () => localStorage.getItem("revival-history") !== "false"
    ),
    [betaPlugins, setBetaPlugins] = useState(
      () => localStorage.getItem("revival-plugins") !== "false"
    );

  // August 3, 2023 update: Plus remembers GPT-4 (and defaults to GPT-4 Code Interpreter)
  const [model, setModel] = useState<Model>(() => {
      const saved = localStorage.getItem("revival-model");
      return saved === "gpt35" || saved === "gpt4" ? saved : "gpt4";
    }),
    [mode, setMode] = useState<Mode>(() => {
      const saved = localStorage.getItem("revival-mode");
      if (saved === "default" || saved === "code" || saved === "plugins") {
        return saved;
      }
      return localStorage.getItem("revival-code") !== "false"
        ? "code"
        : "default";
    });

  const [menu, setMenu] = useState<"gpt4" | "gpt35" | null>(null),
    [menuPinned, setMenuPinned] = useState(false),
    [account, setAccount] = useState(false),
    [helpMenu, setHelpMenu] = useState(false),
    [sidebar, setSidebar] = useState(() => innerWidth >= 768),
    [settings, setSettings] = useState(false),
    [store, setStore] = useState(false),
    [shortcutsOpen, setShortcutsOpen] = useState(false),
    [ciOpen, setCiOpen] = useState(false),
    [planOpen, setPlanOpen] = useState(false),
    [checkoutOpen, setCheckoutOpen] = useState(false),
    [bootReady, setBootReady] = useState(false),
    [settingsTab, setSettingsTab] = useState("General");
  // Settings → Optional features (per browser).
  const [opts, setOpts] = useState<OptionalFeatures>(loadOptions);
  const setOpt = <K extends keyof OptionalFeatures>(
    key: K,
    value: OptionalFeatures[K]
  ) =>
    setOpts((o) => {
      const next = { ...o, [key]: value };
      saveOptions(next);
      return next;
    });
  // Interface language (per browser): Auto-detect, English, 中文, 日本語.
  const [langSetting, setLangSettingState] =
    useState<LangSetting>(getLangSetting);
  // ?info=terms|privacy|help opens a local page (linked from shared chats).
  const [infoPage, setInfoPage] = useState<
    | null
    | "help"
    | "releases"
    | "terms"
    | "privacy"
    | "about-plugins"
    | "develop-plugin"
  >(() => {
    const p = new URLSearchParams(location.search).get("info");
    return p === "terms" || p === "privacy" || p === "help" ? p : null;
  });
  const [unverifiedOpen, setUnverifiedOpen] = useState(false);
  const [unverifiedDomain, setUnverifiedDomain] = useState("");
  const [unverifiedChecked, setUnverifiedChecked] = useState(false);
  const [storePage, setStorePage] = useState(0);
  const [exportConfirm, setExportConfirm] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deleteEmail, setDeleteEmail] = useState("");
  const [deleteWord, setDeleteWord] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState("");
  // Re-evaluated whenever the modal opens (the clock moves on).
  const loginIsRecent = useMemo(
    () => !!boot?.loginAt && Date.now() - boot.loginAt < 10 * 60 * 1000,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [boot?.loginAt, deleteAccountOpen]
  );

  const [theme, setTheme] = useState(
    () => localStorage.getItem("revival-theme") || "dark"
  );
  const [customInstructions, setCustomInstructions] =
    useState<CustomInstructions>({
      about: "",
      response: "",
      enabled: false,
    });
  const [ciDraft, setCiDraft] = useState<CustomInstructions>({
    about: "",
    response: "",
    enabled: false,
  });

  const [installed, setInstalled] = useState<string[]>(() => {
      try {
        const a = JSON.parse(
          localStorage.getItem("revival-plugins-installed") || "[]"
        );
        return Array.isArray(a)
          ? a.filter((x): x is string => typeof x === "string")
          : [];
      } catch {
        return [];
      }
    }),
    [enabledPlugins, setEnabledPlugins] = useState<string[]>(() => {
      try {
        const a = JSON.parse(
          localStorage.getItem("revival-plugins-enabled") || "null"
        );
        if (Array.isArray(a)) {
          return a
            .filter((x): x is string => typeof x === "string")
            .slice(0, 3);
        }
        const legacy = JSON.parse(
          localStorage.getItem("revival-plugins-installed") || "[]"
        );
        return Array.isArray(legacy)
          ? legacy
              .filter((x): x is string => typeof x === "string")
              .slice(0, 3)
          : [];
      } catch {
        return [];
      }
    }),
    [pluginPickerOpen, setPluginPickerOpen] = useState(false),
    // Plugin store (August 2023): first-visit disclaimer, Developer info,
    // and the Installing / Uninstalling button state while the server saves.
    [storeDisclaimer, setStoreDisclaimer] = useState(false),
    [devInfoFor, setDevInfoFor] = useState<string | null>(null),
    [pluginPending, setPluginPending] = useState<Record<string, "installing" | "uninstalling">>({}),
    [storeTab, setStoreTab] = useState("Popular"),
    [storeCategory, setStoreCategory] = useState("All"),
    [search, setSearch] = useState(""),
    [searchKeyOpen, setSearchKeyOpen] = useState(false),
    [searchKeyInput, setSearchKeyInput] = useState(""),
    [searchBaseInput, setSearchBaseInput] = useState("https://api.deepseek.com"),
    [searchTesting, setSearchTesting] = useState(false),
    [searchTestMsg, setSearchTestMsg] = useState<{
      ok: boolean;
      text: string;
    } | null>(null);

  const [draft, setDraft] = useState(""),
    [attached, setAttached] = useState<Artifact[]>([]),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false),
    [dragging, setDragging] = useState(false),
    [showScrollDown, setShowScrollDown] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [login, setLogin] = useState(""),
    [confirmDeleteAll, setConfirmDeleteAll] = useState(false),
    [confirmDeleteCurrent, setConfirmDeleteCurrent] = useState(false),
    [capInfo, setCapInfo] = useState<{ resetAt?: number } | null>(null),
    [historyExpired, setHistoryExpired] = useState(false),
    [capExpired, setCapExpired] = useState(false),
    [sandboxState, setSandboxState] = useState<SandboxHealth | null>(null),
    [inlineRenameId, setInlineRenameId] = useState<string | null>(null),
    [inlineRenameVal, setInlineRenameVal] = useState(""),
    [inlineDeleteId, setInlineDeleteId] = useState<string | null>(null),
    [uploadQueue, setUploadQueue] = useState<
      { key: string; name: string; progress: number }[]
    >([]),
    [animatedTitles, setAnimatedTitles] = useState<Set<string>>(
      () => new Set()
    ),
    [feedbackDraft, setFeedbackDraft] = useState<{
      messageId: string;
      value: "up" | "down";
      text: string;
      reasons: FeedbackReason[];
      /** August 2023: thumbs-down on a regenerated reply first asks which
       * answer is better (side by side), then for the critique. */
      stage?: "compare" | "critique";
      originalId?: string;
    } | null>(null),
    [comparisonFor, setComparisonFor] = useState<string | null>(null),
    [shareOpen, setShareOpen] = useState<string | null>(null),
    [sharedLinksOpen, setSharedLinksOpen] = useState(false),
    [sharedMenu, setSharedMenu] = useState(false),
    [sharedLinks, setSharedLinks] = useState<ShareSummary[]>([]),
    [toasts, setToasts] = useState<Toast[]>([]);

  const textarea = useRef<HTMLTextAreaElement>(null),
    fileInput = useRef<HTMLInputElement>(null),
    scroll = useRef<HTMLDivElement>(null),
    abort = useRef<AbortController | null>(null),
    currentRef = useRef<Chat | undefined>(undefined),
    hoverTimer = useRef<number | null>(null);

  const user = boot?.user;
  const invoices = boot?.invoices || [];
  const isPlus = user ? user.plan === "plus" : false;
  // August 2023: brand-new accounts see "Tips for getting started" once.
  const [onboardingDone, setOnboardingDone] = useState(0);
  const onboardingFor = useMemo(() => {
    if (!user) return null;
    if (Date.now() - user.createdAt > 24 * 3600 * 1000) return null;
    if (localStorage.getItem("revival-onboarded-" + user.id)) return null;
    return user.id;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.createdAt, onboardingDone]);
  const finishOnboarding = () => {
    if (user) localStorage.setItem("revival-onboarded-" + user.id, "1");
    setOnboardingDone((n) => n + 1);
  };
  const deleteReady =
    deleteWord === "DELETE" &&
    deleteEmail.trim().toLowerCase() === (user?.email || "").toLowerCase();
  const userInitial = (user?.name?.trim()?.[0] || "U").toUpperCase();
  const userAvatarColor = user?.avatarColor || "#bc6938";

  const effectiveModel: Model = isPlus ? model : "gpt35";
  const effectiveMode: Mode = isPlus ? mode : "default";
  const selectedModel = current?.model || effectiveModel,
    selectedMode = current?.mode || effectiveMode,
    empty = !current?.messages.length;

  const lang = useLang();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const groupedChats = useMemo(() => groupChatsByTime(chats), [chats, lang]);
  const pluginIcons = useMemo(
    () => Object.fromEntries((boot?.plugins || []).map((p) => [p.name, p.icon])),
    [boot?.plugins]
  );

  // Exit animations need the element to stay mounted briefly after closing.
  const accountPresence = usePresence(account, 150);
  const helpPresence = usePresence(helpMenu, 150);
  const pluginPickerPresence = usePresence(pluginPickerOpen, 150);
  const promptGridPresence = usePresence(empty, 150);
  const lastMessage = current?.messages.at(-1);
  const showSuggestions =
    !busy &&
    !uploading &&
    !draft.trim() &&
    !attached.length &&
    lastMessage?.role === "assistant" &&
    lastMessage.status === "completed" &&
    Boolean(lastMessage.suggestions?.length);
  const suggestionsPresence = usePresence(showSuggestions, 150);
  // Keep the chips on screen while they fade out after a send.
  const shownSuggestions = useRef<string[]>([]);
  if (showSuggestions) shownSuggestions.current = lastMessage!.suggestions!;

  const pushToast = useCallback(
    (text: string, intent: Toast["intent"] = "success") => {
      const id = Math.random().toString(36).slice(2);
      setToasts((t) => [...t, { id, text, intent, state: "open" }]);
      window.setTimeout(
        () =>
          setToasts((t) =>
            t.map((x) => (x.id === id ? { ...x, state: "closing" } : x))
          ),
        3500
      );
      window.setTimeout(
        () => setToasts((t) => t.filter((x) => x.id !== id)),
        3650
      );
    },
    []
  );

  const canContinue =
    !busy &&
    lastMessage?.role === "assistant" &&
    Boolean(lastMessage.incomplete);

  useEffect(() => {
    currentRef.current = current;
  }, [current]);

  useEffect(() => {
    void import("./Markdown");
    const onResize = () => {
      if (window.innerWidth < 768) setSidebar(false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const loadSessionState = useCallback(async () => {
    const b = await bootstrap();
    setBoot(b);
    const validIds = new Set(b.plugins.map((p) => p.id));
    if (b.pluginPrefs) {
      // Saved for this account on the server: that wins over this browser.
      const inst = b.pluginPrefs.installed.filter((id) => validIds.has(id));
      const en = b.pluginPrefs.enabled.filter((id) => inst.includes(id)).slice(0, 3);
      savedPluginPrefs.current = JSON.stringify({ installed: inst, enabled: en });
      setInstalled(inst);
      setEnabledPlugins(en);
    } else if (b.user && localStorage.getItem("revival-plugins-migrated")) {
      // A new account on a browser whose list already moved to another one.
      savedPluginPrefs.current = "";
      setInstalled([]);
      setEnabledPlugins([]);
    } else {
      // First run with server-side prefs: this browser's list is uploaded.
      savedPluginPrefs.current = "";
      setInstalled((prev) => prev.filter((id) => validIds.has(id)));
      setEnabledPlugins((prev) =>
        prev.filter((id) => validIds.has(id)).slice(0, 3)
      );
    }
    pluginPrefsReady.current = Boolean(b.user);
    if (b.searchPlugin?.baseURL) {
      setSearchBaseInput(b.searchPlugin.baseURL);
    }
    if (b.customInstructions) {
      setCustomInstructions(b.customInstructions);
    }
    if (!b.requiresLogin && b.user) {
      setChats(await api<ChatSummary[]>("/chats"));
      if (b.user.plan === "free") {
        setModel("gpt35");
        setMode("default");
      }
    } else {
      setChats([]);
    }
    setBootReady(true);
    return b;
  }, []);

  useEffect(() => {
    void loadSessionState().catch((e) => {
      setError((e as Error).message);
      setBootReady(true);
    });
  }, [loadSessionState]);

  useEffect(() => {
    document.documentElement.dataset.theme =
      theme === "system"
        ? matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : theme;
    localStorage.setItem("revival-theme", theme);
    if (theme === "system") {
      const m = matchMedia("(prefers-color-scheme: dark)");
      const update = () => {
        document.documentElement.dataset.theme = m.matches ? "dark" : "light";
      };
      m.addEventListener("change", update);
      return () => m.removeEventListener("change", update);
    }
  }, [theme]);

  useEffect(() => {
    localStorage.setItem("revival-code", String(betaCode));
    localStorage.setItem("revival-plugins", String(betaPlugins));
    localStorage.setItem("revival-history", String(historyEnabled));
    if (!betaCode && mode === "code") setMode("default");
    if (!betaPlugins && mode === "plugins") setMode("default");
  }, [betaCode, betaPlugins, historyEnabled, mode]);

  useEffect(() => {
    localStorage.removeItem("revival-home-style");
  }, []);

  useEffect(() => {
    localStorage.setItem("revival-model", model);
    localStorage.setItem("revival-mode", mode);
  }, [model, mode]);

  useEffect(() => {
    localStorage.setItem(
      "revival-plugins-installed",
      JSON.stringify(installed)
    );
    setEnabledPlugins((prev) => prev.filter((id) => installed.includes(id)));
  }, [installed]);

  useEffect(() => {
    localStorage.setItem(
      "revival-plugins-enabled",
      JSON.stringify(enabledPlugins)
    );
  }, [enabledPlugins]);

  // Installed / enabled plugins follow the account (server), like 2023.
  const savedPluginPrefs = useRef(""),
    pluginPrefsReady = useRef(false);
  const savePluginPrefs = useCallback(
    async (prefs: { installed: string[]; enabled: string[] }) => {
      const json = JSON.stringify(prefs);
      if (json === savedPluginPrefs.current) return;
      await api("/plugins/prefs", { method: "PUT", body: json });
      savedPluginPrefs.current = json;
      localStorage.setItem("revival-plugins-migrated", "1");
    },
    []
  );
  useEffect(() => {
    if (!pluginPrefsReady.current) return;
    const enabled = enabledPlugins.filter((id) => installed.includes(id));
    const t = window.setTimeout(() => {
      savePluginPrefs({ installed, enabled }).catch(() => {});
    }, 300);
    return () => window.clearTimeout(t);
  }, [installed, enabledPlugins, savePluginPrefs]);

  useEffect(() => {
    if (store && !localStorage.getItem("revival-plugin-store-disclaimer"))
      setStoreDisclaimer(true);
    if (!store) setDevInfoFor(null);
  }, [store]);

  const updateScrollState = useCallback(() => {
    const el = scroll.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollDown(distance > 120);
  }, []);

  useEffect(() => {
    const el = scroll.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 260) {
      el.scrollTo({ top: el.scrollHeight });
    }
    updateScrollState();
  }, [current?.messages, updateScrollState]);

  useEffect(() => {
    const el = textarea.current;
    if (el) {
      el.style.height = "0px";
      el.style.height = Math.min(el.scrollHeight, 200) + "px";
    }
  }, [draft]);

  const refresh = useCallback(
    async () => setChats(await api<ChatSummary[]>("/chats")),
    []
  );

  // August 2023: once the GPT-4 cap window has passed, the banner says so.
  useEffect(() => {
    setCapExpired(false);
    if (!capInfo?.resetAt) return;
    const wait = capInfo.resetAt - Date.now();
    if (wait <= 0) {
      setCapExpired(true);
      return;
    }
    const t = window.setTimeout(() => setCapExpired(true), Math.min(wait, 2 ** 31 - 1));
    return () => window.clearTimeout(t);
  }, [capInfo]);
  useEffect(() => {
    if (opts.unlimitedGpt4) setCapInfo(null);
  }, [opts.unlimitedGpt4]);

  const newChat = useCallback(() => {
    if (busy || uploading) return;
    setHistoryExpired(false);
    setCurrent(undefined);
    currentRef.current = undefined;
    setAttached([]);
    setDraft("");
    setError("");
    setNotice("");
    setMenu(null);
    setMenuPinned(false);
    setInlineRenameId(null);
    setInlineDeleteId(null);
    if (innerWidth < 768) setSidebar(false);
    textarea.current?.focus();
  }, [busy, uploading]);

  const openCustomInstructions = useCallback(() => {
    setCiDraft(customInstructions);
    setCiOpen(true);
    setAccount(false);
  }, [customInstructions]);

  // August 3, 2023 keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key === "/") {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        newChat();
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        setSidebar((v) => !v);
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "i") {
        e.preventDefault();
        openCustomInstructions();
        return;
      }
      if (e.shiftKey && e.key === "Escape") {
        e.preventDefault();
        textarea.current?.focus();
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "c") {
        const lastAssistant = [...(currentRef.current?.messages || [])]
          .reverse()
          .find((m) => m.role === "assistant" && m.text);
        if (lastAssistant) {
          e.preventDefault();
          void navigator.clipboard.writeText(lastAssistant.text);
          setNotice(tx("Copied last response to clipboard."));
          setTimeout(() => setNotice(""), 2000);
        }
        return;
      }
      if (
        mod &&
        e.shiftKey &&
        (e.key === "Backspace" || e.key === "Delete")
      ) {
        if (currentRef.current?.id) {
          e.preventDefault();
          setConfirmDeleteCurrent(true);
        }
        return;
      }
      if (mod && e.shiftKey && e.key === ";") {
        const lastAssistant = [...(currentRef.current?.messages || [])]
          .reverse()
          .find((m) => m.role === "assistant");
        const code =
          lastAssistant?.work?.at(-1)?.code ||
          (lastAssistant ? lastCodeBlock(lastAssistant.text) : undefined);
        if (code) {
          e.preventDefault();
          void navigator.clipboard.writeText(code);
          setNotice(tx("Copied last code block to clipboard."));
          setTimeout(() => setNotice(""), 2000);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [newChat, openCustomInstructions]);

  // Escape closes the "?" menu and the account menu like the other popovers.
  useEffect(() => {
    if (!helpMenu && !account) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.shiftKey) {
        setHelpMenu(false);
        setAccount(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [helpMenu, account]);

  useEffect(() => {
    setStorePage(0);
  }, [storeTab, storeCategory, search]);

  // Local Docker sandbox availability: checked when Code Interpreter is
  // selected, when the window regains focus, and on the Backend settings page.
  useEffect(() => {
    if (
      selectedModel !== "gpt4" ||
      selectedMode !== "code" ||
      boot?.codeExecutor !== "docker"
    )
      return;
    void checkSandbox();
    const onFocus = () => void checkSandbox();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedModel, selectedMode, boot?.codeExecutor]);
  useEffect(() => {
    if (settings && settingsTab === "Backend") {
      void checkSandbox();
      // Refresh token / prompt-cache totals shown on this tab.
      void bootstrap()
        .then((b) => setBoot(b))
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings, settingsTab]);

  async function switchChat(c: ChatSummary) {
    if (busy || uploading) return;
    try {
      const next = await api<Chat>("/chats/" + c.id);
      setCurrent(next);
      setHistoryExpired(false);
      setAttached([]);
      setDraft("");
      setError("");
      setNotice("");
      setInlineRenameId(null);
      setInlineDeleteId(null);
      if (innerWidth < 768) setSidebar(false);
      setTimeout(() => {
        if (scroll.current) {
          scroll.current.scrollTop = scroll.current.scrollHeight;
          updateScrollState();
        }
      }, 30);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function ensureChat() {
    if (currentRef.current) return currentRef.current;
    const c = await api<Chat>("/chats", {
      method: "POST",
      body: JSON.stringify({
        model: effectiveModel,
        mode: effectiveModel === "gpt4" ? effectiveMode : "default",
        plugins:
          effectiveModel === "gpt4" && effectiveMode === "plugins"
            ? enabledPlugins.slice(0, 3)
            : [],
        history: historyEnabled,
      }),
    });
    setCurrent(c);
    currentRef.current = c;
    return c;
  }

  async function handleAccountLogout() {
    setAccount(false);
    try {
      await api("/auth/logout", { method: "POST" });
      setCurrent(undefined);
      currentRef.current = undefined;
      setChats([]);
      setAttached([]);
      setDraft("");
      setError("");
      setNotice("");
      setPlanOpen(false);
      setCheckoutOpen(false);
      setBoot((b) => (b ? { ...b, user: undefined, invoices: [] } : b));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function openSearchKeyModal() {
    setSearchKeyInput("");
    setSearchBaseInput(
      boot?.searchPlugin?.baseURL || "https://api.deepseek.com"
    );
    setSearchTestMsg(null);
    setSearchKeyOpen(true);
  }

  async function toggleInstallPlugin(id: string) {
    if (pluginPending[id]) return;
    const removing = installed.includes(id);
    const nextInstalled = removing
      ? installed.filter((x) => x !== id)
      : [...installed, id];
    const nextEnabled = removing
      ? enabledPlugins.filter((x) => x !== id)
      : enabledPlugins.length < 3 && !enabledPlugins.includes(id)
      ? [...enabledPlugins, id]
      : enabledPlugins;
    setPluginPending((p) => ({ ...p, [id]: removing ? "uninstalling" : "installing" }));
    try {
      if (pluginPrefsReady.current)
        await savePluginPrefs({ installed: nextInstalled, enabled: nextEnabled });
      setInstalled(nextInstalled);
      setEnabledPlugins(nextEnabled);
      if (!removing && id === "internet_research" && !boot?.searchPlugin?.configured)
        openSearchKeyModal();
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setPluginPending(({ [id]: _, ...rest }) => rest);
    }
  }

  function toggleEnablePlugin(id: string) {
    setEnabledPlugins((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) return prev;
      return [...prev, id];
    });
  }

  async function saveSearchConfig() {
    setSearchTestMsg(null);
    try {
      const payload: { apiKey?: string; baseURL?: string } = {
        baseURL: searchBaseInput.trim(),
      };
      if (searchKeyInput.trim()) payload.apiKey = searchKeyInput.trim();
      const status = await api<SearchPluginStatus>(
        "/plugins/internet-research/config",
        {
          method: "PUT",
          body: JSON.stringify(payload),
        }
      );
      setBoot((b) => (b ? { ...b, searchPlugin: status } : b));
      setInstalled((prev) =>
        prev.includes("internet_research")
          ? prev
          : [...prev, "internet_research"]
      );
      setEnabledPlugins((prev) =>
        prev.includes("internet_research") || prev.length >= 3
          ? prev
          : [...prev, "internet_research"]
      );
      setSearchKeyInput("");
      setSearchKeyOpen(false);
      setNotice(tx("Internet Research (DeepSeek Search API) configuration saved."));
    } catch (e) {
      setSearchTestMsg({ ok: false, text: (e as Error).message });
    }
  }

  async function clearSearchConfig() {
    try {
      const status = await api<SearchPluginStatus>(
        "/plugins/internet-research/config",
        { method: "DELETE" }
      );
      setBoot((b) => (b ? { ...b, searchPlugin: status } : b));
      setSearchKeyInput("");
      setSearchTestMsg({
        ok: true,
        text: tx("Session API key cleared."),
      });
    } catch (e) {
      setSearchTestMsg({ ok: false, text: (e as Error).message });
    }
  }

  async function testSearchConnection() {
    setSearchTesting(true);
    setSearchTestMsg(null);
    try {
      const res = await api<{ ok: boolean; count: number; sampleTitle: string }>(
        "/plugins/internet-research/test",
        {
          method: "POST",
          body: JSON.stringify({
            ...(searchKeyInput.trim()
              ? { apiKey: searchKeyInput.trim() }
              : {}),
            ...(searchBaseInput.trim()
              ? { baseURL: searchBaseInput.trim() }
              : {}),
          }),
        }
      );
      setSearchTestMsg({
        ok: true,
        text: `Connected · returned ${res.count} result${
          res.sampleTitle ? ` (“${res.sampleTitle.slice(0, 60)}”)` : ""
        }`,
      });
    } catch (e) {
      setSearchTestMsg({ ok: false, text: (e as Error).message });
    } finally {
      setSearchTesting(false);
    }
  }

  const storeMatches = (p: NonNullable<typeof boot>["plugins"][number]) => {
    if (storeTab === "Installed" && !installed.includes(p.id))
      return false;
    if (storeTab === "Popular" && !p.tags.includes("popular"))
      return false;
    if (storeTab === "New" && !p.tags.includes("new"))
      return false;
    if (storeCategory !== "All" && p.category !== storeCategory)
      return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name +
      " " +
      p.description +
      " " +
      p.category +
      " " +
      p.author
    )
      .toLowerCase()
      .includes(q);
  };
  const storeMatchCount = boot?.plugins.filter(storeMatches).length ?? 0;
  const storePages = Math.max(1, Math.ceil(storeMatchCount / 8));
  const storePageSafe = Math.min(storePage, storePages - 1);

  async function deleteAccount() {
    setDeletingAccount(true);
    setDeleteAccountError("");
    try {
      await api("/account", {
        method: "DELETE",
        body: JSON.stringify({ email: deleteEmail.trim(), confirm: deleteWord }),
      });
      setDeleteAccountOpen(false);
      setSettings(false);
      setCurrent(undefined);
      currentRef.current = undefined;
      setChats([]);
      await loadSessionState();
    } catch (e) {
      setDeleteAccountError((e as Error).message);
    } finally {
      setDeletingAccount(false);
    }
  }

  function choose(next: Mode) {
    setModel("gpt4");
    setMode(next);
    setMenu(null);
    setMenuPinned(false);
    setPluginPickerOpen(false);
    setAttached([]);
    if (current && !current.messages.length) {
      setCurrent(undefined);
      currentRef.current = undefined;
    }
  }

  async function send(
    action: "send" | "regenerate" | "edit" | "continue" = "send",
    messageId?: string,
    text?: string
  ) {
    const outgoingText = text ?? draft;
    if (
      busy ||
      uploading ||
      (!outgoingText.trim() && !attached.length && action === "send")
    )
      return;
    if (selectedMode === "plugins" && !enabledPlugins.length && !current) {
      setStore(true);
      return;
    }
    setError("");
    setNotice("");
    setCapInfo(null);
    setComparisonFor(null);
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    let lastAssistantId: string | undefined;
    try {
      const c = await ensureChat();
      await stream(
        "/chats/" + c.id + "/messages",
        {
          action,
          text: outgoingText,
          files: action === "send" ? attached.map((f) => f.id) : [],
          messageId,
          options: serverOptions(opts),
        },
        controller.signal,
        (event, data) => {
          if (event === "chat") {
            setCurrent(data);
            currentRef.current = data;
            setChats((prev) =>
              data.ephemeral || prev.some((x) => x.id === data.id)
                ? prev
                : [
                    {
                      id: data.id,
                      title: data.title,
                      model: data.model,
                      mode: data.mode,
                      updated: Date.now(),
                    },
                    ...prev,
                  ]
            );
            if (action === "send") {
              setDraft("");
              setAttached([]);
            }
          }
          if (event === "delta")
            setCurrent((old) => {
              if (!old) return old;
              const msgs = old.messages.map((m, i) => {
                if (i !== old.messages.length - 1) return m;
                const parts: MessagePart[] = [...(m.parts || [])];
                const lastPart = parts.at(-1);
                if (lastPart && lastPart.type === "text") {
                  parts[parts.length - 1] = {
                    type: "text",
                    text: lastPart.text + data.text,
                  };
                } else {
                  parts.push({ type: "text", text: data.text });
                }
                return { ...m, text: m.text + data.text, parts };
              });
              return { ...old, messages: msgs };
            });
          if (event === "work")
            setCurrent((old) => {
              if (!old) return old;
              const msgs = old.messages.map((m, i) => {
                if (i !== old.messages.length - 1) return m;
                const existingIdx = (m.work || []).findIndex(
                  (w) => w.id === data.id
                );
                const nextWork =
                  existingIdx >= 0
                    ? (m.work || []).map((w, idx) =>
                        idx === existingIdx ? data : w
                      )
                    : [...(m.work || []), data];
                const parts: MessagePart[] = [...(m.parts || [])];
                if (!parts.some((p) => p.type === "work" && p.workId === data.id)) {
                  parts.push({ type: "work", workId: data.id });
                }
                return { ...m, work: nextWork, parts };
              });
              return { ...old, messages: msgs };
            });
          if (event === "artifact")
            setCurrent((old) => {
              if (!old) return old;
              return {
                ...old,
                messages: old.messages.map((m, i) => {
                  if (i !== old.messages.length - 1) return m;
                  const prev = (m.artifacts || []).find(
                    (a) => a.name === data.name
                  );
                  const nextArtifacts = [
                    ...(m.artifacts || []).filter((a) => a.name !== data.name),
                    data,
                  ];
                  const parts: MessagePart[] = [...(m.parts || [])];
                  if (data.image) {
                    if (prev) {
                      const idx = parts.findIndex(
                        (p) => p.type === "image" && p.artifactId === prev.id
                      );
                      if (idx >= 0) {
                        parts[idx] = { type: "image", artifactId: data.id };
                      } else {
                        parts.push({ type: "image", artifactId: data.id });
                      }
                    } else if (
                      !parts.some(
                        (p) => p.type === "image" && p.artifactId === data.id
                      )
                    ) {
                      parts.push({ type: "image", artifactId: data.id });
                    }
                  }
                  return { ...m, artifacts: nextArtifacts, parts };
                }),
              };
            });
          if (event === "container_expired") {
            setNotice(data.message);
            setCurrent((old) =>
              old ? { ...old, containerExpired: true } : old
            );
          }
          if (event === "breaker")
            setCurrent((old) => {
              if (!old) return old;
              return {
                ...old,
                messages: old.messages.map((m, i) => {
                  if (i !== old.messages.length - 1) return m;
                  const parts: MessagePart[] = [
                    ...(m.parts || []),
                    { type: "notice", text: data.text },
                  ];
                  return { ...m, parts };
                }),
              };
            });
          if (event === "diagram")
            setCurrent((old) => {
              if (!old) return old;
              return {
                ...old,
                messages: old.messages.map((m, i) =>
                  i === old.messages.length - 1
                    ? { ...m, parts: [...(m.parts || []), data as MessagePart] }
                    : m
                ),
              };
            });
          if (event === "notice") setNotice(data.message);
          // 2023: the failure shows inside the reply (short sentence +
          // Regenerate), not as a page banner.
          if (event === "failure") {
            setCurrent((old) => {
              if (!old) return old;
              const messages = old.messages.map((m, i) =>
                i === old.messages.length - 1 && m.role === "assistant"
                  ? {
                      ...m,
                      error: data.error,
                      errorCode: data.code,
                      errorDetail: data.detail,
                    }
                  : m
              );
              return { ...old, messages };
            });
            if (data.code === "sandbox_unavailable") void checkSandbox(true);
          }
          if (event === "title") {
            setAnimatedTitles((prev) => new Set(prev).add(data.id));
            setChats((prev) => {
              const exists = prev.some((x) => x.id === data.id);
              return exists
                ? prev.map((x) =>
                    x.id === data.id ? { ...x, title: data.title } : x
                  )
                : prev;
            });
            setCurrent((old) =>
              old && old.id === data.id ? { ...old, title: data.title } : old
            );
          }
          if (event === "done") {
            setCurrent(data);
            currentRef.current = data;
            const last = (data as Chat).messages.at(-1);
            if (last?.role === "assistant" && last.status === "completed")
              lastAssistantId = last.id;
          }
        }
      );
      await refresh();
      if (action === "regenerate" && lastAssistantId)
        setComparisonFor(lastAssistantId);
      const finished = currentRef.current;
      const reply = finished?.messages.at(-1);
      if (
        boot?.suggestedReplies &&
        finished &&
        reply?.role === "assistant" &&
        reply.status === "completed" &&
        !reply.suggestions
      )
        void loadSuggestions(finished.id, reply.id);
    } catch (e) {
      const err = e as Error & { code?: string; resetAt?: number };
      if (err.code === "gpt4_cap") setCapInfo({ resetAt: err.resetAt });
      else if (err.code === "history_off_expired") setHistoryExpired(true);
      else if (err.name !== "AbortError") setError(err.message);
      const c = currentRef.current;
      if (c) {
        const recovered = await api<Chat>("/chats/" + c.id).catch(
          () => undefined
        );
        if (recovered) setCurrent(recovered);
      }
    } finally {
      setBusy(false);
      abort.current = null;
      textarea.current?.focus();
    }
  }

  async function stop() {
    if (current) {
      try {
        await api("/chats/" + current.id + "/stop", { method: "POST" });
      } catch (e) {
        setError((e as Error).message);
      }
    }
  }

  async function uploadFiles(list: FileList | File[]) {
    if (busy || uploading) return;
    const filesArr = Array.from(list);
    if (!filesArr.length) return;
    const remaining = Math.max(0, 10 - attached.length);
    // August 2023 wording (PromptFilePicker).
    const tooMany = tx(
      "Too many files uploaded. Maximum number of files at a time is {maxNum}",
      { maxNum: 10 }
    );
    if (!remaining) {
      setError(tooMany);
      return;
    }
    const batch = filesArr.slice(0, remaining);
    if (filesArr.length > remaining) setNotice(tooMany);
    setUploading(true);
    setError("");
    try {
      const c = await ensureChat();
      for (const f of batch) {
        if (boot && f.size > boot.maxUploadBytes) {
          setError(
            tx("File is too large. Maximum file size is {size}MB", {
              size: Math.round(boot.maxUploadBytes / 1024 ** 2),
            })
          );
          continue;
        }
        const key = Math.random().toString(36).slice(2);
        setUploadQueue((q) => [...q, { key, name: f.name, progress: 0 }]);
        const form = new FormData();
        form.append("file", f);
        try {
          const result = await uploadWithProgress<Artifact>(
            "/chats/" + c.id + "/files",
            form,
            (progress) =>
              setUploadQueue((q) =>
                q.map((u) => (u.key === key ? { ...u, progress } : u))
              )
          );
          setAttached((old) => [...old, result]);
        } finally {
          setUploadQueue((q) => q.filter((u) => u.key !== key));
        }
      }
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function removeAttachment(f: Artifact) {
    try {
      await api("/files/" + f.id, { method: "DELETE" });
      setAttached((a) => a.filter((x) => x.id !== f.id));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function loadSuggestions(chatId: string, messageId: string) {
    try {
      const { suggestions } = await api<{ suggestions: string[] }>(
        `/chats/${chatId}/messages/${messageId}/suggestions`,
        { method: "POST", body: "{}" }
      );
      if (!suggestions.length) return;
      const patch = (c: Chat | undefined) =>
        c && c.id === chatId
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.id === messageId ? { ...m, suggestions } : m
              ),
            }
          : c;
      currentRef.current = patch(currentRef.current);
      setCurrent((old) => patch(old));
    } catch {
      /* suggestions are optional */
    }
  }

  async function checkSandbox(refresh = false) {
    if (boot?.codeExecutor !== "docker") return;
    try {
      setSandboxState(
        await api<SandboxHealth>(
          "/sandbox/health" + (refresh ? "?refresh=1" : "")
        )
      );
    } catch {
      /* keep the last known state */
    }
  }

  async function deleteSingleChat(id: string) {
    try {
      await api("/chats/" + id, { method: "DELETE" });
      if (current?.id === id) newChat();
      setInlineDeleteId(null);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
      setInlineDeleteId(null);
    }
  }

  async function deleteAllChats() {
    try {
      await api("/chats", { method: "DELETE" });
      newChat();
      setConfirmDeleteAll(false);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
      setConfirmDeleteAll(false);
    }
  }

  async function commitInlineRename(id: string) {
    const trimmed = inlineRenameVal.trim();
    if (!trimmed) {
      setInlineRenameId(null);
      return;
    }
    try {
      await api("/chats/" + id, {
        method: "PATCH",
        body: JSON.stringify({ title: trimmed }),
      });
      setCurrent((c) => (c?.id === id ? { ...c, title: trimmed } : c));
      setInlineRenameId(null);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleFeedback(messageId: string, feedback: "up" | "down" | null) {
    if (!current) return;
    try {
      const updated = await api<Chat>(
        `/chats/${current.id}/messages/${messageId}/feedback`,
        { method: "POST", body: JSON.stringify({ feedback }) }
      );
      setCurrent(updated);
      // July 2023: a rating opens "Provide additional feedback".
      const branch = getBranchInfo(updated, messageId);
      const target = updated.mapping?.[messageId]?.message;
      const compare =
        feedback === "down" &&
        branch?.prevId &&
        !target?.comparison &&
        updated.mapping?.[branch.prevId]?.message.status === "completed";
      if (feedback)
        setFeedbackDraft({
          messageId,
          value: feedback,
          text: "",
          reasons: [],
          stage: compare ? "compare" : "critique",
          originalId: compare ? branch!.prevId : undefined,
        });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function submitFeedbackDetail() {
    if (!current || !feedbackDraft) return;
    try {
      const updated = await api<Chat>(
        `/chats/${current.id}/messages/${feedbackDraft.messageId}/feedback`,
        {
          method: "POST",
          body: JSON.stringify({
            feedback: feedbackDraft.value,
            detail: {
              text: feedbackDraft.text.trim(),
              reasons: feedbackDraft.value === "down" ? feedbackDraft.reasons : [],
            },
          }),
        }
      );
      setCurrent(updated);
      setFeedbackDraft(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleComparison(
    messageId: string,
    choice: "new" | "original" | "same"
  ) {
    if (!current) return;
    setComparisonFor(null);
    try {
      const updated = await api<Chat>(
        `/chats/${current.id}/messages/${messageId}/comparison`,
        { method: "POST", body: JSON.stringify({ choice }) }
      );
      setCurrent(updated);
      currentRef.current = updated;
    } catch (e) {
      setError((e as Error).message);
    }
  }

  /** "Pick the best answer" step; the conversation continues with the pick. */
  async function pickBestAnswer(choice: "new" | "original" | "same" | "skip") {
    const draftNow = feedbackDraft;
    if (!draftNow) return;
    setFeedbackDraft({ ...draftNow, stage: "critique" });
    if (choice === "skip") return;
    await handleComparison(draftNow.messageId, choice);
    if (choice === "original" && draftNow.originalId)
      await handleSwitchBranch(draftNow.originalId);
  }

  async function openSharedLinks() {
    try {
      setSharedLinks(await api<ShareSummary[]>("/shares"));
      setSharedLinksOpen(true);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function deleteAllSharedLinks() {
    try {
      await api("/shares", { method: "DELETE" });
      setSharedLinks([]);
    } catch (e) {
      setError(tx("Deleting shared links failed"));
    }
  }

  async function deleteSharedLink(id: string) {
    try {
      await api("/shares/" + id, { method: "DELETE" });
      setSharedLinks((l) => l.filter((x) => x.id !== id));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleSwitchBranch(nodeId: string) {
    if (!current || busy) return;
    try {
      const updated = await api<Chat>(`/chats/${current.id}/branch`, {
        method: "POST",
        body: JSON.stringify({ nodeId }),
      });
      setCurrent(updated);
      currentRef.current = updated;
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function saveCustomInstructions(next: CustomInstructions) {
    // Errors surface inside the dialog.
    const saved = await api<CustomInstructions>("/custom-instructions", {
      method: "PUT",
      body: JSON.stringify(next),
    });
    setCustomInstructions(saved);
    setCiOpen(false);
  }

  const openHoverMenu = (target: "gpt4" | "gpt35") => {
    if (!empty || busy) return;
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    setMenu(target);
  };

  const closeHoverMenu = () => {
    if (menuPinned) return;
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => {
      setMenu(null);
    }, 180);
  };

  const gpt4PillIcon =
    selectedMode === "code" ? (
      <CodeInterpreterIcon size={17} className="purple" />
    ) : selectedMode === "plugins" ? (
      <Puzzle size={17} className="purple" />
    ) : (
      <Sparkles size={17} className="purple" />
    );

  const modelSelector = (
    <div
      className="model-area"
      onMouseLeave={closeHoverMenu}
      onMouseEnter={() => {
        if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
      }}
    >
      <div className="model-switch" aria-label={tx("Model selector")}>
        <button
          type="button"
          aria-pressed={selectedModel === "gpt35"}
          disabled={!empty || busy}
          onMouseEnter={() => openHoverMenu("gpt35")}
          onClick={() => {
            setModel("gpt35");
            setMode("default");
            setMenu(null);
            setMenuPinned(false);
            setAttached([]);
            if (current && !current.messages.length) {
              setCurrent(undefined);
              currentRef.current = undefined;
            }
          }}
        >
          <Zap
            size={16}
            fill="currentColor"
            className={selectedModel === "gpt35" ? "gpt35-active-icon" : ""}
          />
          {tx("GPT-3.5")}
        </button>
        <button
          type="button"
          aria-pressed={selectedModel === "gpt4"}
          aria-expanded={menu === "gpt4"}
          disabled={!empty || busy}
          onMouseEnter={() => openHoverMenu("gpt4")}
          onClick={() => {
            if (!isPlus) {
              const willOpen = !(menu === "gpt4" && menuPinned);
              setMenu(willOpen ? "gpt4" : null);
              setMenuPinned(willOpen);
              return;
            }
            setModel("gpt4");
            if (current && !current.messages.length) {
              setCurrent(undefined);
              currentRef.current = undefined;
            }
            const willOpen = !(menu === "gpt4" && menuPinned);
            setMenu(willOpen ? "gpt4" : null);
            setMenuPinned(willOpen);
          }}
        >
          {gpt4PillIcon}
          {tx("GPT-4")}
          {!isPlus && <Lock size={13} className="gpt4-lock-icon" />}
        </button>
      </div>
      {menu === "gpt35" && empty && (
        <div className="model-menu model-menu-info" role="tooltip">
          <div className="model-description">
            <strong>
              {tx("Our fastest model, great for most everyday tasks.")}
            </strong>
            <small>{tx("Available to Free and Plus users")}</small>
          </div>
        </div>
      )}
      {menu === "gpt4" && empty && (
        <>
          {menuPinned && (
            <div
              className="click-away"
              onClick={() => {
                setMenu(null);
                setMenuPinned(false);
              }}
            />
          )}
          <div className="model-menu" role="menu">
            <div className="model-description">
              <strong>
                {tx("Our most capable model, great for tasks that require creativity and advanced reasoning.")}
              </strong>
              <small>{tx("Available exclusively to Plus users")}</small>
              {!opts.unlimitedGpt4 && (
              <small>
                {tx(
                  (boot?.gpt4Cap?.messages ?? 50) === 1
                    ? (boot?.gpt4Cap?.hours ?? 3) === 1
                      ? "GPT-4 currently has a cap of {n} message every hour."
                      : "GPT-4 currently has a cap of {n} message every {h} hours."
                    : (boot?.gpt4Cap?.hours ?? 3) === 1
                    ? "GPT-4 currently has a cap of {n} messages every hour."
                    : "GPT-4 currently has a cap of {n} messages every {h} hours.",
                  {
                    n: boot?.gpt4Cap?.messages ?? 50,
                    h: boot?.gpt4Cap?.hours ?? 3,
                  }
                )}
              </small>
              )}
            </div>
            {isPlus ? (
              (["default", "code", "plugins"] as Mode[]).map((m) => (
                <button
                  type="button"
                  key={m}
                  role="menuitem"
                  disabled={
                    (m === "code" && !betaCode) ||
                    (m === "plugins" && !betaPlugins)
                  }
                  onClick={() => choose(m)}
                >
                  {m === "default" ? (
                    <Sparkles size={16} />
                  ) : m === "code" ? (
                    <CodeInterpreterIcon size={17} className="purple" />
                  ) : (
                    <Puzzle size={16} />
                  )}
                  <span>
                    {tx(m === "code" ? ciName(opts.uiVersion) : labels[m])}{" "}
                    {m !== "default" && <em>{tx("Beta")}</em>}
                  </span>
                  {selectedModel === "gpt4" && mode === m && (
                    <Check size={16} className="check-blue" />
                  )}
                </button>
              ))
            ) : (
              <div className="model-upsell-box">
                <p>
                  {tx("Unlock GPT-4, Code Interpreter, and 10 Plugins with ChatGPT Plus (USD $20/mo simulated).")}
                </p>
                <button
                  type="button"
                  className="primary model-upsell-btn"
                  onClick={() => {
                    setMenu(null);
                    setMenuPinned(false);
                    setPlanOpen(true);
                  }}
                >
                  {tx("Upgrade to ChatGPT Plus")}
                </button>
              </div>
            )}
          </div>
        </>
      )}
      {selectedModel === "gpt4" && selectedMode === "plugins" && empty && (
        <div className="plugins-picker-wrap">
          <button
            type="button"
            className="plugins-picker"
            aria-expanded={pluginPickerOpen}
            onClick={() => setPluginPickerOpen((v) => !v)}
          >
            {enabledPlugins.length > 0 ? (
              <span className="picker-icons">
                {enabledPlugins.map((id) => {
                  const p = boot?.plugins.find((x) => x.id === id);
                  if (!p) return null;
                  return (
                    <span
                      key={id}
                      className={"plugin-mini-badge " + p.icon}
                      title={p.name}
                    >
                      <PluginGlyph icon={p.icon} size={13} />
                    </span>
                  );
                })}
              </span>
            ) : (
              <span>{tx("No plugins enabled")}</span>
            )}
            <ChevronDown size={14} />
          </button>
          {pluginPickerPresence.mounted && (
            <>
              {pluginPickerOpen && (
                <div
                  className="click-away"
                  onClick={() => setPluginPickerOpen(false)}
                />
              )}
              <div
                className="plugins-dropdown popover-anim"
                data-state={pluginPickerPresence.state}
                role="menu"
              >
                {installed.length > 0 ? (
                  <>
                    <div className="plugins-dropdown-meta">
                      <span>
                        {tx("Enabled ({n}/3)", { n: enabledPlugins.length })}
                      </span>
                    </div>
                    {installed.map((id) => {
                      const p = boot?.plugins.find((x) => x.id === id);
                      if (!p) return null;
                      const checked = enabledPlugins.includes(id);
                      const disabled = !checked && enabledPlugins.length >= 3;
                      return (
                        <button
                          type="button"
                          key={id}
                          role="menuitemcheckbox"
                          aria-checked={checked}
                          disabled={disabled}
                          className="plugins-dropdown-item"
                          onClick={() => toggleEnablePlugin(id)}
                        >
                          <span className={"plugin-mini-badge " + p.icon}>
                            <PluginGlyph icon={p.icon} size={14} />
                          </span>
                          <span className="plugins-dropdown-name">{p.name}</span>
                          <span
                            className={"plugin-checkbox" + (checked ? " on" : "")}
                          >
                            {checked && <Check size={12} />}
                          </span>
                        </button>
                      );
                    })}
                    <div className="menu-divider" />
                  </>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  className="plugins-dropdown-store"
                  onClick={() => {
                    setPluginPickerOpen(false);
                    setStore(true);
                  }}
                >
                  <span>{tx("Plugin store")}</span>
                  <ChevronRight size={15} />
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );

  const conversationModelHeader =
    selectedModel === "gpt35"
      ? tx("Model: Default (GPT-3.5)")
      : selectedMode === "code"
      ? tx("Model: {name}", { name: tx(ciName(opts.uiVersion)) })
      : selectedMode === "plugins"
      ? tx("Model: Plugins")
      : tx("Model: Default (GPT-4)");

  if (bootReady && !boot?.requiresLogin && !user) {
    return (
      <AuthPages
        onAuthenticated={async ({ user: nextUser }) => {
          await loadSessionState();
          if (nextUser.plan === "plus") {
            setModel("gpt4");
          } else {
            setModel("gpt35");
            setMode("default");
          }
        }}
      />
    );
  }

  return (
    <div className="shell">
      <div
        className={"sidebar-backdrop" + (sidebar ? " shown" : "")}
        onClick={() => setSidebar(false)}
        aria-hidden="true"
      />
      <aside
        className={"sidebar " + (sidebar ? "shown" : "")}
        aria-label={tx("Chat history")}
      >
        <div className="sidebar-top">
          <button
            type="button"
            className="new-chat"
            onClick={newChat}
            disabled={busy || uploading}
          >
            <Plus size={16} />
            {tx("New chat")}
          </button>
          <IconButton label={tx("Close sidebar")} onClick={() => setSidebar(false)}>
            <PanelLeftClose size={17} />
          </IconButton>
        </div>
        {!historyEnabled ? (
          <div className="history-off" role="status">
            <p>
              <strong>{tx("Chat History is off for this browser.")}</strong>
            </p>
            <p>
              {tx("When history is turned off, new chats on this browser won't appear in your history or be stored on this server for longer than 30 days. This setting does not sync across browsers or devices.")}
            </p>
            <button
              type="button"
              className="history-off-enable"
              onClick={() => setHistoryEnabled(true)}
            >
              <Power size={15} />
              {tx("Enable chat history")}
            </button>
          </div>
        ) : (
        <nav className="history">
          {groupedChats.map((group) => (
            <div className="history-group" key={group.label}>
              <div className="history-label">{tx(group.label)}</div>
              {group.items.map((c) => {
                const isActive = current?.id === c.id;
                const isRenaming = inlineRenameId === c.id;
                const isDeleting = inlineDeleteId === c.id;
                return (
                  <div
                    key={c.id}
                    className={
                      "history-item" +
                      (isActive ? " active" : "") +
                      (isRenaming || isDeleting ? " editing" : "")
                    }
                  >
                    {isRenaming ? (
                      <form
                        className="history-inline-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void commitInlineRename(c.id);
                        }}
                      >
                        <MessageSquare size={15} />
                        <input
                          autoFocus
                          aria-label={tx("Rename conversation")}
                          value={inlineRenameVal}
                          maxLength={100}
                          onChange={(e) => setInlineRenameVal(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") setInlineRenameId(null);
                          }}
                        />
                        <IconButton
                          label={tx("Save title")}
                          onClick={() => void commitInlineRename(c.id)}
                        >
                          <Check size={14} />
                        </IconButton>
                        <IconButton
                          label={tx("Cancel rename")}
                          onClick={() => setInlineRenameId(null)}
                        >
                          <X size={14} />
                        </IconButton>
                      </form>
                    ) : isDeleting ? (
                      <div className="history-inline-confirm">
                        <Trash2 size={14} />
                        <span>{tx("Delete “{title}”?", { title: c.title })}</span>
                        <div className="history-inline-btns">
                          <IconButton
                            label={tx("Confirm delete {title}", { title: c.title })}
                            onClick={() => void deleteSingleChat(c.id)}
                          >
                            <Check size={14} />
                          </IconButton>
                          <IconButton
                            label={tx("Cancel delete")}
                            onClick={() => setInlineDeleteId(null)}
                          >
                            <X size={14} />
                          </IconButton>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="history-select"
                          onClick={() => void switchChat(c)}
                          disabled={busy || uploading}
                        >
                          <MessageSquare size={15} />
                          <HistoryTitle
                            title={c.title}
                            animate={animatedTitles.has(c.id)}
                          />
                          <span className="history-fade" aria-hidden="true" />
                        </button>
                        <div className="history-actions">
                          <IconButton
                            label={tx("Rename {title}", { title: c.title })}
                            disabled={busy}
                            onClick={() => {
                              setInlineDeleteId(null);
                              setInlineRenameId(c.id);
                              setInlineRenameVal(c.title);
                            }}
                          >
                            <Pencil size={14} />
                          </IconButton>
                          <IconButton
                            label={tx("Share {title}", { title: c.title })}
                            disabled={busy}
                            onClick={() => setShareOpen(c.id)}
                          >
                            <Share size={14} />
                          </IconButton>
                          <IconButton
                            label={tx("Delete {title}", { title: c.title })}
                            disabled={busy}
                            onClick={() => {
                              setInlineRenameId(null);
                              setInlineDeleteId(c.id);
                            }}
                          >
                            <Trash2 size={14} />
                          </IconButton>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </nav>
        )}
        <div className="sidebar-bottom">
          {!isPlus && (
            <button
              type="button"
              className="upgrade-sidebar-btn"
              onClick={() => setPlanOpen(true)}
            >
              <User size={16} />
              <span>{tx("Upgrade to Plus")}</span>
              <span className="new-pill">{tx("NEW")}</span>
            </button>
          )}
          <div className="account-wrap">
            {accountPresence.mounted && (
              <>
                {account && (
                  <div
                    className="click-away"
                    onClick={() => setAccount(false)}
                  />
                )}
                <div
                  className="account-menu popover-anim"
                  data-state={accountPresence.state}
                  role="menu"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setPlanOpen(true);
                      setAccount(false);
                    }}
                  >
                    <Sparkles size={16} />
                    {isPlus ? tx("My plan") : tx("Upgrade to Plus")}
                    {!isPlus && <span className="new-pill">{tx("NEW")}</span>}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={openCustomInstructions}
                  >
                    <SlidersHorizontal size={16} />
                    {tx("Custom instructions")}
                    {customInstructions.enabled && (
                      <span className="menu-dot" aria-label={tx("Enabled")} />
                    )}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setSettings(true);
                      setSettingsTab("General");
                      setAccount(false);
                    }}
                  >
                    <Settings size={16} />
                    {isPlus ? tx("Settings & Beta") : tx("Settings")}
                  </button>
                  <div className="menu-divider" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setConfirmDeleteAll(true);
                      setAccount(false);
                    }}
                  >
                    <Trash2 size={16} />
                    {tx("Clear conversations")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleAccountLogout()}
                  >
                    <LogOut size={16} />
                    {tx("Log out")}
                  </button>
                </div>
              </>
            )}
            <button
              type="button"
              className="account-button"
              onClick={() => setAccount(!account)}
              aria-expanded={account}
            >
              <span
                className="account-avatar"
                style={{ background: userAvatarColor }}
              >
                {userInitial}
              </span>
              <strong>{user?.name || tx("Revival User")}</strong>
              {isPlus && <span className="plan">{tx("PLUS")}</span>}
              <MoreHorizontal size={16} />
            </button>
          </div>
        </div>
      </aside>
      <main
        className="main"
        onDragOver={(e) => {
          if (selectedMode === "code" && e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDragging(false);
        }}
        onDrop={(e) => {
          if (selectedMode === "code" && e.dataTransfer.files.length) {
            e.preventDefault();
            setDragging(false);
            void uploadFiles(e.dataTransfer.files);
          } else {
            setDragging(false);
          }
        }}
      >
        {dragging && selectedMode === "code" && (
          <div className="drop-overlay" aria-live="polite">
            <div className="drop-overlay-card">
              <Upload size={28} />
              <strong>
                {tx("Drop files to upload to {name}", {
                  name: tx(ciName(opts.uiVersion)),
                })}
              </strong>
              <span>{tx("Up to 10 files per message · CSV, Excel, PDF, ZIP, images & code")}</span>
            </div>
          </div>
        )}
        {!sidebar && (
          <button
            type="button"
            className="open-sidebar icon-button"
            onClick={() => setSidebar(true)}
            aria-label={tx("Open sidebar")}
          >
            <PanelLeftOpen size={18} />
          </button>
        )}
        <header className="mobile-header">
          <IconButton label={tx("Open history")} onClick={() => setSidebar(true)}>
            {opts.mobileHamburger ? <Menu size={22} /> : <PanelLeftOpen size={20} />}
          </IconButton>
          <span>{current?.title || tx("New chat")}</span>
          <IconButton label={tx("New chat")} onClick={newChat}>
            <Plus size={22} />
          </IconButton>
        </header>
        <div
          className="chat-scroll"
          ref={scroll}
          onScroll={updateScrollState}
        >
          {empty ? (
            <div className="empty-stage">
              {/* Until the account (plan) is known, a placeholder keeps the
                  switcher from flashing GPT-3.5 for Plus users. */}
              {bootReady ? (
                modelSelector
              ) : (
                <div className="model-area model-area-placeholder" aria-hidden="true" />
              )}
              <Home isPlus={isPlus} />
            </div>
          ) : (
            <>
              <div className="conversation-label">
                {selectedModel === "gpt4" && selectedMode === "code" && (
                  <CodeInterpreterIcon size={15} className="purple" />
                )}
                {selectedModel === "gpt4" && selectedMode === "plugins" && (
                  <Puzzle size={14} className="purple" />
                )}
                <span>{conversationModelHeader}</span>
                {current?.customInstructions?.enabled &&
                  (current.customInstructions.about.trim() ||
                    current.customInstructions.response.trim()) && (
                    <CustomInstructionsInfo ci={current.customInstructions} />
                  )}
                {selectedModel === "gpt4" &&
                  selectedMode === "plugins" &&
                  current?.plugins?.length ? (
                    <span className="header-plugin-badges">
                      <span className="header-sep">•</span>
                      <span>{tx("Enabled plugins:")}</span>
                      {current.plugins.map((id) => {
                        const p = boot?.plugins.find((x) => x.id === id);
                        if (!p) return null;
                        return (
                          <span
                            key={id}
                            className={"plugin-mini-badge " + p.icon}
                            title={p.name}
                          >
                            <PluginGlyph icon={p.icon} size={12} />
                          </span>
                        );
                      })}
                    </span>
                  ) : null}
              </div>
              {current?.messages.map((m) => (
                <MessageRow
                  key={m.id}
                  message={m}
                  model={current.model}
                  mode={current.mode}
                  busy={busy}
                  branch={getBranchInfo(current, m.id)}
                  userInitial={userInitial}
                  userAvatarColor={userAvatarColor}
                  onEdit={(id, text) => void send("edit", id, text)}
                  onFeedback={handleFeedback}
                  onSwitchBranch={handleSwitchBranch}
                  pluginIcons={pluginIcons}
                  comparison={
                    comparisonFor === m.id && !busy && !m.comparison
                      ? {
                          onChoose: (choice) =>
                            void handleComparison(m.id, choice),
                          onDismiss: () => setComparisonFor(null),
                        }
                      : undefined
                  }
                />
              ))}
              {historyExpired && (
                <div className="history-expired">
                  <div role="alert" className="message-error">
                    <p>
                      {tx("Sorry, conversations created when Chat History is off expire after 6 hours of inactivity. Please start a new conversation to continue using ChatGPT.")}
                    </p>
                  </div>
                </div>
              )}
              {opts.suggestionsBelowReply && suggestionsPresence.mounted && (
                <div className="suggested-replies-inline">
                  <SuggestedReplies
                    items={shownSuggestions.current}
                    state={suggestionsPresence.state}
                    onSelect={(text) => void send("send", undefined, text)}
                  />
                </div>
              )}
              <div className="scroll-cushion" aria-hidden="true" />
            </>
          )}
        </div>
        <div className="composer-area">
          {!empty && (
            <button
              type="button"
              className={
                "scroll-bottom-btn" + (showScrollDown ? " visible" : "")
              }
              tabIndex={showScrollDown ? 0 : -1}
              aria-hidden={!showScrollDown}
              aria-label={tx("Scroll to bottom")}
              onClick={() =>
                scroll.current?.scrollTo({
                  top: scroll.current.scrollHeight,
                  behavior: "smooth",
                })
              }
            >
              <ArrowDown size={16} />
            </button>
          )}
          {notice && (
            <div className="notice" role="status">
              <span>{notice}</span>
              <IconButton label={tx("Dismiss notice")} onClick={() => setNotice("")}>
                <X size={14} />
              </IconButton>
            </div>
          )}
          {capInfo && capExpired && (
            <div className="cap-banner" role="status">
              <span>
                {tx("You previously reached your usage cap for GPT-4, but you can now try sending your message again")}
              </span>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setCapInfo(null);
                  void send();
                }}
              >
                {tx("Try again")}
              </button>
              <IconButton label={tx("Dismiss")} onClick={() => setCapInfo(null)}>
                <X size={14} />
              </IconButton>
            </div>
          )}
          {capInfo && !capExpired && (
            <div className="cap-banner" role="alert">
              <span>
                {capInfo.resetAt
                  ? tx(
                      "You've reached the current usage cap for GPT-4. You can continue with the default model now, or try again after {time}.",
                      {
                        time: formatDate(capInfo.resetAt, {
                          hour: "numeric",
                          minute: "2-digit",
                        }),
                      }
                    )
                  : tx(
                      "You've reached the current usage cap for GPT-4. You can continue with the default model now."
                    )}
              </span>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setCapInfo(null);
                  setModel("gpt35");
                  const keep = draft;
                  newChat();
                  setDraft(keep);
                }}
              >
                {tx("Use default model")}
              </button>
              <IconButton label={tx("Dismiss")} onClick={() => setCapInfo(null)}>
                <X size={14} />
              </IconButton>
            </div>
          )}
          {selectedModel === "gpt4" &&
            selectedMode === "code" &&
            boot?.codeExecutor === "docker" &&
            sandboxState &&
            !sandboxState.ok &&
            opts.compactSandboxNotice &&
            empty && (
              <details className="sandbox-down sandbox-down-compact" role="status">
                <summary>
                  {tx("{name} is unavailable right now · Details", {
                    name: tx(ciName(opts.uiVersion)),
                  })}
                </summary>
                <div className="sandbox-down-detail">
                  <span>
                    {tx(sandboxState.reason || "")}
                    {tx(".")}
                    {sandboxState.startCommand && (
                      <>
                        {" "}
                        {tx("Start it on the server with")}{" "}
                        <code>{sandboxState.startCommand}</code>
                      </>
                    )}
                  </span>
                  <button
                    type="button"
                    className="secondary compact-btn"
                    onClick={() => void checkSandbox(true)}
                  >
                    {tx("Check again")}
                  </button>
                </div>
              </details>
            )}
          {selectedModel === "gpt4" &&
            selectedMode === "code" &&
            boot?.codeExecutor === "docker" &&
            sandboxState &&
            !sandboxState.ok &&
            !opts.compactSandboxNotice && (
              <div className="sandbox-down" role="status">
                <span>
                  {tx("Code interpreter is unavailable right now ·")}{" "}
                  {tx(sandboxState.reason || "")}
                  {tx(".")}
                  {sandboxState.startCommand && (
                    <>
                      {" "}
                      {tx("Start it on the server with")}{" "}
                      <code>{sandboxState.startCommand}</code>
                    </>
                  )}
                </span>
                <button
                  type="button"
                  className="secondary compact-btn"
                  onClick={() => void checkSandbox(true)}
                >
                  {tx("Check again")}
                </button>
              </div>
            )}
          {error && (
            <div className="error-banner" role="alert">
              <span>{error}</span>
              <IconButton label={tx("Dismiss error")} onClick={() => setError("")}>
                <X size={15} />
              </IconButton>
            </div>
          )}
          {promptGridPresence.mounted && bootReady && (
            <PromptExamplesGrid
              state={promptGridPresence.state}
              mode={selectedModel === "gpt4" ? selectedMode : "default"}
              onSelect={(prompt) => {
                void send("send", undefined, prompt);
              }}
            />
          )}
          {!empty && (
            <div
              className={
                "generation-actions" +
                (!busy && !opts.suggestionsBelowReply && suggestionsPresence.mounted
                  ? " with-suggestions"
                  : "")
              }
            >
              {busy ? (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => void stop()}
                >
                  <Square size={12} />
                  {tx("Stop generating")}
                </button>
              ) : (
                <>
                  {/* August 2023: suggestions share the Regenerate row (cards on
                      the left, buttons on the right), so they add no height. */}
                  {!opts.suggestionsBelowReply && suggestionsPresence.mounted && (
                    <SuggestedReplies
                      items={shownSuggestions.current.slice(0, 2)}
                      state={suggestionsPresence.state}
                      onSelect={(text) => void send("send", undefined, text)}
                    />
                  )}
                  {canContinue && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => void send("continue")}
                    >
                      <Play size={13} />
                      {tx("Continue generating")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => void send("regenerate")}
                  >
                    <RotateCcw size={13} />
                    {opts.regenerateResponse ? tx("Regenerate response") : tx("Regenerate")}
                  </button>
                </>
              )}
            </div>
          )}
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            {(attached.length > 0 || uploadQueue.length > 0) && (
              <div className="attachments">
                {attached.map((f) => (
                  <FileChip
                    key={f.id}
                    f={f}
                    variant="composer"
                    onRemove={() => void removeAttachment(f)}
                  />
                ))}
                {uploadQueue.map((u) => (
                  <FileChip
                    key={u.key}
                    f={{ id: u.key, name: u.name, image: false }}
                    variant="composer"
                    linked={false}
                    progress={u.progress}
                  />
                ))}
              </div>
            )}
            <div className="input-row">
              {selectedMode === "code" && (
                <>
                  <input
                    type="file"
                    multiple
                    ref={fileInput}
                    className="visually-hidden"
                    tabIndex={-1}
                    accept={ACCEPT_EXTENSIONS}
                    onChange={(e) => {
                      if (e.target.files?.length) {
                        void uploadFiles(e.target.files);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="upload-plus-btn"
                    aria-label={tx("Upload file")}
                    title={tx("Upload file")}
                    disabled={busy || uploading || attached.length >= 10}
                    onClick={() => fileInput.current?.click()}
                  >
                    <FilePlus size={16} strokeWidth={2} />
                  </button>
                </>
              )}
              <textarea
                ref={textarea}
                aria-label={tx("Send a message")}
                placeholder={uploading ? tx("Uploading file…") : tx("Send a message")}
                rows={1}
                maxLength={32000}
                value={draft}
                disabled={busy || uploading}
                onChange={(e) => setDraft(e.target.value)}
                onPaste={(e) => {
                  if (selectedMode !== "code") return;
                  const pastedFiles = Array.from(e.clipboardData.files || []);
                  if (pastedFiles.length) {
                    e.preventDefault();
                    void uploadFiles(pastedFiles);
                  }
                }}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    void send();
                  }
                }}
              />
              {busy ? (
                <span className="loading-dots" aria-label={tx("Generating")}>
                  <span>·</span>
                  <span>·</span>
                  <span>·</span>
                </span>
              ) : (
                <button
                  className="send-button"
                  data-model={selectedModel}
                  type="submit"
                  aria-label={tx("Send message")}
                  disabled={uploading || (!draft.trim() && !attached.length)}
                >
                  <Send size={16} />
                </button>
              )}
            </div>
          </form>
          <footer>
            {/* August 2023 bundle: Plus accounts see no "Free Research
                Preview." prefix; the version string links to release notes. */}
            {!isPlus && tx("Free Research Preview. ")}{tx("ChatGPT may produce inaccurate information about people, places, or facts.")}{" "}
            <button type="button" onClick={() => setInfoPage("releases")}>
              {`ChatGPT ${opts.uiVersion === "aug29" ? "August 29" : "August 3"} Version`}
            </button>
            {" "}
            <button
              type="button"
              className="footer-revival"
              title={tx("Settings → Backend")}
              onClick={() => {
                setSettings(true);
                setSettingsTab("Backend");
              }}
            >
              {tx("(Revival)")}
            </button>
            {!boot?.configured && tx(" · Backend not configured")}
          </footer>
          <div className="help-fab-wrap">
            {helpPresence.mounted && (
              <>
                {helpMenu && (
                  <div
                    className="click-away"
                    onClick={() => setHelpMenu(false)}
                  />
                )}
                <div
                  className="help-menu popover-anim"
                  data-state={helpPresence.state}
                  role="menu"
                >
                  {/* August 2023 bundle: exactly two items. */}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHelpMenu(false);
                      setInfoPage("help");
                    }}
                  >
                    <ExternalLink size={14} />
                    {tx("Help & FAQ")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHelpMenu(false);
                      setShortcutsOpen(true);
                    }}
                  >
                    <Keyboard size={15} />
                    {tx("Keyboard shortcuts")}
                  </button>
                </div>
              </>
            )}
            <button
              type="button"
              className="help-fab"
              aria-label={tx("Help and shortcuts")}
              title={tx("Help & shortcuts (⌘/)")}
              onClick={() => setHelpMenu((v) => !v)}
            >
              <HelpCircle size={15} />
            </button>
          </div>
        </div>
      </main>
      {settings && (
        <Modal title={tx("Settings")} onClose={() => setSettings(false)}>
          <div className="settings-layout">
            <nav aria-label={tx("Settings sections")}>
              {[
                { name: "General", icon: <Settings size={16} /> },
                // 2023: Beta features was a Plus-only settings section.
                ...(isPlus
                  ? [{ name: "Beta features", icon: <FlaskConical size={16} /> }]
                  : []),
                { name: "Data controls", icon: <Database size={16} /> },
                {
                  name: "Optional features",
                  icon: <SlidersHorizontal size={16} />,
                },
                { name: "Backend", icon: <Terminal size={16} /> },
              ].map((t) => (
                <button
                  type="button"
                  className={settingsTab === t.name ? "selected" : ""}
                  key={t.name}
                  onClick={() => setSettingsTab(t.name)}
                >
                  {t.icon}
                  {tx(t.name)}
                </button>
              ))}
            </nav>
            <div className="settings-content">
              {settingsTab === "General" && (
                <>
                  <div className="setting-row">
                    <span>{tx("Theme")}</span>
                    <select
                      aria-label={tx("Theme")}
                      value={theme}
                      onChange={(e) => setTheme(e.target.value)}
                    >
                      <option value="system">{tx("System")}</option>
                      <option value="dark">{tx("Dark")}</option>
                      <option value="light">{tx("Light")}</option>
                    </select>
                  </div>
                  <div className="setting-row">
                    <span>{tx("Language")}</span>
                    <select
                      aria-label={tx("Language")}
                      value={langSetting}
                      onChange={(e) => {
                        const next = e.target.value as LangSetting;
                        setLangSetting(next);
                        setLangSettingState(next);
                      }}
                    >
                      {(["auto", "en", "zh", "ja"] as LangSetting[]).map((l) => (
                        <option key={l} value={l}>
                          {l === "auto" ? tx(LANGUAGE_NAMES.auto) : LANGUAGE_NAMES[l]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="setting-row">
                    <span>{tx("Clear all chats")}</span>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setConfirmDeleteAll(true)}
                    >
                      {tx("Clear")}
                    </button>
                  </div>
                  <p className="muted">
                    {tx("An independent reconstruction of the July–August 2023 interface. No OpenAI sign-in is required. The Plus badge and version text are historical presentation backed by your configured server models.")}
                  </p>
                </>
              )}
              {settingsTab === "Beta features" && isPlus && (
                <>
                  <p>
                    {tx("As a Plus user, enjoy early access to experimental new features, which may change during development.")}
                  </p>
                  {[
                    {
                      name: "Plugins",
                      description:
                        "Try a version of ChatGPT that knows when and how to use third-party plugins that you enable.",
                      value: betaPlugins,
                      set: setBetaPlugins,
                    },
                    {
                      name:
                        opts.uiVersion === "aug29"
                          ? "Advanced data analysis"
                          : "Code interpreter",
                      description:
                        "Try a version of ChatGPT that knows how to write and execute python code, and can work with file uploads. Try asking for help with data analysis, image conversions, or editing a code file. Note: files will not persist beyond a single session.",
                      value: betaCode,
                      set: setBetaCode,
                    },
                  ].map((t) => (
                    <div className="beta-setting" key={t.name}>
                      <div>
                        <span>{tx(t.name)}</span>
                        <button
                          type="button"
                          className={"toggle " + (t.value ? "on" : "")}
                          role="switch"
                          aria-checked={t.value}
                          aria-label={tx(t.name)}
                          onClick={() => t.set(!t.value)}
                        >
                          <span />
                        </button>
                      </div>
                      <p>{tx(t.description)}</p>
                    </div>
                  ))}
                </>
              )}
              {settingsTab === "Data controls" && (
                <>
                  <div className="beta-setting">
                    <div>
                      <span>{tx("Chat history & training")}</span>
                      <button
                        type="button"
                        className={"toggle " + (historyEnabled ? "on" : "")}
                        role="switch"
                        aria-checked={historyEnabled}
                        aria-label={tx("Chat history & training")}
                        onClick={() => setHistoryEnabled((v) => !v)}
                      >
                        <span />
                      </button>
                    </div>
                    <p>
                      {tx("Save new chats on this browser to your history. Unsaved chats will be deleted from this server within 30 days. This setting does not sync across browsers or devices. This local project never trains models on your chats.")}{" "}
                      <button
                        type="button"
                        className="inline-link"
                        onClick={() => {
                          setSettings(false);
                          setInfoPage("privacy");
                        }}
                      >
                        {tx("Learn more")}
                      </button>
                    </p>
                  </div>
                  <div className="setting-row">
                    <span>{tx("Shared links")}</span>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => {
                        setSettings(false);
                        void openSharedLinks();
                      }}
                    >
                      {tx("Manage")}
                    </button>
                  </div>
                  <div className="setting-row">
                    <span>{tx("Export data")}</span>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setExportConfirm(true)}
                    >
                      {tx("Export")}
                    </button>
                  </div>
                  <div className="setting-row">
                    <span>{tx("Delete account")}</span>
                    <button
                      type="button"
                      className="danger"
                      disabled={!user || user.email === "demo@revival.local"}
                      title={
                        user?.email === "demo@revival.local"
                          ? tx("Not available for the demo account")
                          : undefined
                      }
                      onClick={() => {
                        setDeleteEmail("");
                        setDeleteWord("");
                        setDeleteAccountError("");
                        setDeleteAccountOpen(true);
                      }}
                    >
                      {tx("Delete")}
                    </button>
                  </div>
                </>
              )}
              {settingsTab === "Optional features" && (
                <div className="optional-features">
                  <p className="muted">
                    {tx("Extra 2023 details and conveniences. Each switch applies to this browser only.")}
                  </p>
                  {OPTION_GROUPS.map((group) => (
                    <section key={group.title}>
                      <h3>{tx(group.title)}</h3>
                      {group.items.map((item) => (
                        <div className="beta-setting" key={item.key}>
                          <div>
                            <span>{tx(item.name)}</span>
                            <button
                              type="button"
                              className={"toggle " + (opts[item.key] ? "on" : "")}
                              role="switch"
                              aria-checked={opts[item.key]}
                              aria-label={tx(item.name)}
                              onClick={() => setOpt(item.key, !opts[item.key])}
                            >
                              <span />
                            </button>
                          </div>
                          <p>{tx(item.description)}</p>
                        </div>
                      ))}
                      {group.title === "Code Interpreter" && (
                        <div className="beta-setting">
                          <div>
                            <span>{tx("Interface version")}</span>
                            <select
                              aria-label={tx("Interface version")}
                              value={opts.uiVersion}
                              onChange={(e) =>
                                setOpt(
                                  "uiVersion",
                                  e.target.value === "aug29" ? "aug29" : "aug3"
                                )
                              }
                            >
                              <option value="aug3">{tx("August 3 · Code Interpreter")}</option>
                              <option value="aug29">
                                {tx("August 29 · Advanced Data Analysis")}
                              </option>
                            </select>
                          </div>
                          <p>
                            {tx("Late August 2023 renamed Code Interpreter to Advanced Data Analysis. This changes the GPT-4 menu, the conversation header, the Beta toggle and the footer version.")}
                          </p>
                        </div>
                      )}
                    </section>
                  ))}
                </div>
              )}
              {settingsTab === "Backend" && (
                <>
                  <p>
                    <strong>
                      {boot?.configured
                        ? tx("API key configured · live availability unverified")
                        : tx("Backend not configured")}
                    </strong>
                  </p>
                  <dl className="backend-mapping">
                    <dt>{tx("GPT-3.5 label")}</dt>
                    <dd>{boot?.models.gpt35}</dd>
                    <dt>{tx("GPT-4 label")}</dt>
                    <dd>{boot?.models.gpt4}</dd>
                    <dt>{tx("Code Interpreter")}</dt>
                    <dd>{boot?.codeModel}</dd>
                    <dt>{tx("Python runtime")}</dt>
                    <dd>
                      {(current?.mode === "code"
                        ? current.codeExecutor || "openai"
                        : boot?.codeExecutor) === "docker"
                        ? tx("Local Docker sandbox · network disabled")
                        : tx("OpenAI hosted Code Interpreter")}
                    </dd>
                    {boot?.codeExecutor === "docker" && (
                      <>
                        <dt>{tx("Sandbox status")}</dt>
                        <dd className="backend-search-row">
                          <span className="sandbox-status">
                            <i
                              className={
                                "status-dot " +
                                (sandboxState
                                  ? sandboxState.ok
                                    ? "ok"
                                    : "down"
                                  : "unknown")
                              }
                              aria-hidden="true"
                            />
                            {!sandboxState
                              ? tx("Checking…")
                              : sandboxState.ok
                              ? tx("Running · Docker {version}", {
                                  version: sandboxState.dockerVersion || "",
                                })
                              : tx("{reason} — run: {command}", {
                                  reason: tx(sandboxState.reason || ""),
                                  command: sandboxState.startCommand || "",
                                })}
                          </span>
                          <button
                            type="button"
                            className="secondary compact-btn"
                            onClick={() => void checkSandbox(true)}
                          >
                            {tx("Check again")}
                          </button>
                        </dd>
                      </>
                    )}
                    <dt>{tx("Active prompt")}</dt>
                    <dd>
                      {boot?.promptProfiles?.[selectedMode]?.title ||
                        tx("Restart server to load prompt profiles")}
                    </dd>
                    <dt>{tx("Prompt cache")}</dt>
                    <dd>
                      {boot?.promptCache
                        ? `${
                            boot.promptCache.keyRejected
                              ? tx("Provider automatic caching only (gateway rejected prompt_cache_key)")
                              : boot.promptCache.keyEnabled
                              ? tx("prompt_cache_key per conversation")
                              : tx("Provider automatic caching only")
                          } · ${
                            boot.promptCache.inputTokens
                              ? tx("{pct}% of {total} input tokens cached since server start", {
                                  pct: Math.round(
                                    (boot.promptCache.cachedTokens /
                                      boot.promptCache.inputTokens) *
                                      100
                                  ),
                                  total: boot.promptCache.inputTokens.toLocaleString(),
                                })
                              : tx("no requests since server start")
                          }`
                        : tx("Restart server to load prompt cache status")}
                    </dd>
                    <dt>{tx("Tool budget")}</dt>
                    <dd>
                      {!boot?.toolBudget
                        ? tx("Restart server to load tool budget status")
                        : boot.toolBudget.mode === "fixed" || !opts.adaptiveBudget
                        ? `${tx("Fixed · {rounds} rounds / {calls} calls", {
                            rounds: boot.toolBudget.fixedRounds,
                            calls: boot.toolBudget.fixedCalls,
                          })}${
                            boot.toolBudget.mode === "adaptive"
                              ? " · " + tx("adaptive budget is off in this browser")
                              : ""
                          }`
                        : `${tx("Adaptive (local Python sandbox)")}${
                            boot.toolBudget.last
                              ? " · " +
                                tx("last reply {tier}: {rounds} rounds / {calls} calls", {
                                  tier: boot.toolBudget.last.tier,
                                  rounds: boot.toolBudget.last.rounds,
                                  calls: boot.toolBudget.last.calls,
                                })
                              : ""
                          }`}
                    </dd>
                    <dt>{tx("Conversation state")}</dt>
                    <dd>
                      {boot?.responsesStateMode === "stateless"
                        ? tx("Local history replay")
                        : tx("Provider response chain")}
                    </dd>
                    <dt>{tx("Internet Research (DeepSeek Search API)")}</dt>
                    <dd className="backend-search-row">
                      <span>
                        {boot?.searchPlugin?.configured
                          ? `Configured (${boot.searchPlugin.maskedKey} · ${boot.searchPlugin.source}) · ${boot.searchPlugin.baseURL}`
                          : tx("Not configured")}
                      </span>
                      <button
                        type="button"
                        className="secondary compact-btn"
                        onClick={() => {
                          setSettings(false);
                          openSearchKeyModal();
                        }}
                      >
                        <KeyRound size={13} />
                        {tx("Configure")}
                      </button>
                    </dd>
                    {current && (
                      <>
                        <dt>{tx("Current conversation")}</dt>
                        <dd>{current.backend}</dd>
                      </>
                    )}
                  </dl>
                  <p className="muted">
                    {boot?.promptProfiles?.[selectedMode]?.notes}
                  </p>
                  <p className="muted">
                    {boot?.codeExecutor === "docker"
                      ? tx("Code interpreter runs Python in an isolated local Docker container with networking disabled. Uploads stay on this server and persist within a session.")
                      : tx("Code interpreter runs Python in the OpenAI-hosted Responses sandbox.")}{" "}
                    {tx("Plugins are rebuilt local tools called through modern function calling; the original plugin platform is not used.")}
                  </p>
                  <p className="muted">
                    {tx("Set OPENAI_API_KEY and model mappings in the server’s .env file. Keys never enter this page. Historical GPT-3.5 / GPT-4 weights and the old plugin platform are not used.")}
                  </p>
                </>
              )}
            </div>
          </div>
        </Modal>
      )}
      {ciOpen && (
        <CustomInstructionsModal
          initial={ciDraft}
          onSave={saveCustomInstructions}
          onClose={() => setCiOpen(false)}
          onLearnMore={() => {
            setCiOpen(false);
            setInfoPage("help");
          }}
        />
      )}
      {shortcutsOpen && (
        <Modal
          title={tx("Keyboard shortcuts")}
          onClose={() => setShortcutsOpen(false)}
        >
          <div className="shortcuts-grid">
            {[
              { label: "Open new chat", keys: ["⌘", "⇧", "O"] },
              { label: "Focus chat input", keys: ["⇧", "Esc"] },
              { label: "Copy last code block", keys: ["⌘", "⇧", ";"] },
              { label: "Copy last response", keys: ["⌘", "⇧", "C"] },
              { label: "Set custom instructions", keys: ["⌘", "⇧", "I"] },
              { label: "Toggle sidebar", keys: ["⌘", "⇧", "S"] },
              { label: "Delete chat", keys: ["⌘", "⇧", "⌫"] },
              { label: "Show shortcuts", keys: ["⌘", "/"] },
            ].map((item) => (
              <div className="shortcut-row" key={item.label}>
                <span>{tx(item.label)}</span>
                <span className="keycaps">
                  {item.keys.map((k) => (
                    <kbd key={k}>{k}</kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {store && (
        <Modal title={tx("Plugin store")} onClose={() => setStore(false)} wide>
          <div className="store-body">
            <p className="store-disclaimer">
              {tx("Summer 2023-style plugin ecosystem rebuilt on modern function calling. Install plugins below, then enable up to 3 per Plugins chat.")}
            </p>
            <div className="store-toolbar">
              <div className="store-tabs">
                {["Popular", "New", "All", "Installed"].map((t) => (
                  <button
                    type="button"
                    key={t}
                    className={storeTab === t ? "selected" : ""}
                    onClick={() => setStoreTab(t)}
                  >
                    {tx(t)}
                    {t === "Installed" && installed.length > 0
                      ? ` (${installed.length})`
                      : ""}
                  </button>
                ))}
              </div>
              <input
                aria-label={tx("Search plugins")}
                placeholder={tx("Search plugins")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="store-categories" aria-label={tx("Plugin categories")}>
              {[
                "All",
                "Web",
                "Science",
                "Research",
                "Creative",
                "Finance",
                "Travel",
                "Productivity",
                "Utilities",
              ].map((cat) => (
                <button
                  type="button"
                  key={cat}
                  className={storeCategory === cat ? "selected" : ""}
                  onClick={() => setStoreCategory(cat)}
                >
                  {tx(cat)}
                </button>
              ))}
            </div>
            {storeMatchCount === 0 && (
              <div className="store-empty" role="status">
                <Search size={20} aria-hidden="true" />
                <span>{tx("Try a different query or category")}</span>
              </div>
            )}
            <div className="plugin-grid">
              {boot?.plugins
                .filter(storeMatches)
                .filter(
                  (_, i) =>
                    i >= storePageSafe * 8 && i < storePageSafe * 8 + 8
                )
                .map((p) => {
                  const isInstalled = installed.includes(p.id);
                  const isSearch = p.id === "internet_research";
                  const keyReady = Boolean(boot?.searchPlugin?.configured);
                  return (
                    <article className="plugin-card" key={p.id}>
                      <div className="plugin-card-header">
                        <div className={"plugin-icon " + p.icon}>
                          <PluginGlyph icon={p.icon} size={22} />
                        </div>
                        <div className="plugin-card-btns">
                          {isSearch && (
                            <button
                              type="button"
                              className="secondary compact-btn"
                              onClick={openSearchKeyModal}
                            >
                              <KeyRound size={13} />
                              {tx("API Key")}
                            </button>
                          )}
                          <button
                            type="button"
                            className={isInstalled ? "secondary" : "primary"}
                            disabled={busy || Boolean(pluginPending[p.id])}
                            onClick={() => void toggleInstallPlugin(p.id)}
                          >
                            {pluginPending[p.id] === "installing"
                              ? tx("Installing")
                              : pluginPending[p.id] === "uninstalling"
                              ? tx("Uninstalling")
                              : isInstalled
                              ? tx("Uninstall")
                              : tx("Install")}
                          </button>
                        </div>
                      </div>
                      <div className="plugin-title-row">
                        <h3>{p.name}</h3>
                        <span className="plugin-cat-tag">{tx(p.category)}</span>
                      </div>
                      <p>{tx(p.description)}</p>
                      <div className="plugin-card-foot">
                        <span className="plugin-dev">
                          <button
                            type="button"
                            className="plugin-dev-link"
                            aria-expanded={devInfoFor === p.id}
                            onClick={() =>
                              setDevInfoFor((v) => (v === p.id ? null : p.id))
                            }
                          >
                            {tx("Developer info")}
                          </button>
                          {devInfoFor === p.id && (
                            <span className="plugin-dev-pop" role="dialog" aria-label={tx("Developer info")}>
                              <strong>{p.developer.name}</strong>
                              <span>{tx(p.developer.data)}</span>
                              {(p.developer.website || p.developer.terms || p.developer.privacy) && (
                                <span className="plugin-dev-links">
                                  {p.developer.website && (
                                    <a href={p.developer.website} target="_blank" rel="noreferrer">
                                      {tx("Website")}
                                    </a>
                                  )}
                                  {p.developer.terms && (
                                    <a href={p.developer.terms} target="_blank" rel="noreferrer">
                                      {tx("Terms of use")}
                                    </a>
                                  )}
                                  {p.developer.privacy && (
                                    <a href={p.developer.privacy} target="_blank" rel="noreferrer">
                                      {tx("Privacy policy")}
                                    </a>
                                  )}
                                </span>
                              )}
                            </span>
                          )}
                        </span>
                        {isSearch && (
                          <span
                            className={
                              "key-status-pill " +
                              (keyReady ? "ready" : "missing")
                            }
                          >
                            {keyReady
                              ? `Key ${boot?.searchPlugin?.maskedKey || "set"}`
                              : tx("API key required")}
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
            </div>
            {(
              <div className="store-footer">
                <div className="store-pager" aria-label={tx("Plugin pages")}>
                  <button
                    type="button"
                    className="secondary compact-btn"
                    disabled={storePageSafe === 0}
                    aria-label={tx("Previous page")}
                    onClick={() => setStorePage(storePageSafe - 1)}
                  >
                    <ChevronLeft size={14} />
                  </button>
                  {Array.from({ length: storePages }, (_, i) => (
                    <button
                      type="button"
                      key={i}
                      className={
                        "compact-btn " +
                        (i === storePageSafe ? "selected" : "secondary")
                      }
                      onClick={() => setStorePage(i)}
                    >
                      {i + 1}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="secondary compact-btn"
                    disabled={storePageSafe >= storePages - 1}
                    aria-label={tx("Next page")}
                    onClick={() => setStorePage(storePageSafe + 1)}
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
                <div className="store-links">
                  <button type="button" onClick={() => setInfoPage("about-plugins")}>
                    {tx("About plugins")}
                  </button>
                  <button type="button" onClick={() => setInfoPage("develop-plugin")}>
                    {tx("Develop your own plugin")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUnverifiedDomain("");
                      setUnverifiedChecked(false);
                      setUnverifiedOpen(true);
                    }}
                  >
                    {tx("Install an unverified plugin")}
                  </button>
                </div>
              </div>
            )}
            <p className="muted store-foot-note">
              {tx("Up to 3 installed plugins can be enabled simultaneously for each new Plugins conversation. Existing conversations retain their active plugins.")}
            </p>
          </div>
        </Modal>
      )}
      {store && storeDisclaimer && (
        <Modal
          title={tx("About plugins")}
          className="store-disclaimer-modal"
          onClose={() => {
            localStorage.setItem("revival-plugin-store-disclaimer", "1");
            setStoreDisclaimer(false);
          }}
        >
          <div className="store-disclaimer-body">
            <p>
              {tx("Plugins are powered by third party applications that are not controlled by OpenAI. Be sure you trust a plugin before installation.")}
            </p>
            <p>
              {tx("Plugins connect ChatGPT to external apps. If you enable a plugin, ChatGPT may send your conversation, Custom Instructions, and the country or state you're in to the plugin.")}
            </p>
            <p>
              {tx("ChatGPT automatically chooses when to use plugins during a conversation, depending on the plugins you've enabled.")}
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setInfoPage("about-plugins")}
              >
                {tx("About plugins")}
              </button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  localStorage.setItem("revival-plugin-store-disclaimer", "1");
                  setStoreDisclaimer(false);
                }}
              >
                {tx("OK")}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {infoPage && (
        <Modal
          title={tx(
            {
              help: "Help & FAQ",
              releases: "Release notes",
              terms: "Terms of use",
              privacy: "Privacy policy",
              "about-plugins": "About plugins",
              "develop-plugin": "Develop your own plugin",
            }[infoPage]
          )
          }
          onClose={() => {
            setInfoPage(null);
            if (location.search.includes("info="))
              history.replaceState(null, "", location.pathname);
          }}
        >
          <div className="info-page">
            {infoPage === "help" && (
              <>
                <h3>{tx("Getting started")}</h3>
                <p>
                  {tx(
                    "Pick GPT-3.5 or GPT-4 above the conversation. Hover GPT-4 to choose Default, {name} or Plugins. Beta modes are switched on in Settings → Beta features.",
                    { name: tx(ciName(opts.uiVersion)) }
                  )}
                </p>
                <h3>{ciName(opts.uiVersion)}</h3>
                <p>
                  {tx("Attach up to 10 files with the file button or drag and drop. Python runs in a sandbox on this server; expand “Show work” to see the code and its output. Files are kept for a limited time and the Python session restarts after it has been idle.")}
                </p>
                <h3>{tx("Keyboard shortcuts")}</h3>
                <p>{tx("Press ⌘/ (Ctrl / on Windows) to see every shortcut.")}</p>
                <h3>{tx("Something went wrong?")}</h3>
                <p>
                  {tx("Open Settings → Backend to see which models are configured and whether the Python sandbox is running. Regenerate retries the last reply.")}
                </p>
                <p className="muted">
                  {tx("This is a local help page for the revival project. It is not OpenAI’s help center.")}
                </p>
              </>
            )}
            {infoPage === "releases" && (
              <>
                <h3>{tx("ChatGPT in 2023 (as reconstructed here)")}</h3>
                <ul>
                  <li><strong>{tx("Apr 25")}</strong>{" "}{tx("· Chat history & training switch")}</li>
                  <li><strong>{tx("May")}</strong>{" "}{tx("· Shared links")}</li>
                  <li><strong>{tx("Jul 6")}</strong>{" "}{tx("· Code Interpreter for all Plus users (Beta)")}</li>
                  <li><strong>{tx("Jul 20")}</strong>{" "}{tx("· Custom instructions (Plus Beta)")}</li>
                  <li>
                    <strong>{tx("Aug 3")}</strong>{" "}{tx("· Prompt examples, suggested replies, GPT-4 by default, multiple file uploads, staying logged in longer, keyboard shortcuts")}
                  </li>
                  <li><strong>{tx("Aug 10")}</strong>{" "}{tx("· Custom instructions for Free users")}</li>
                  <li><strong>{tx("Late Aug")}</strong>{" "}{tx("· Code Interpreter renamed Advanced Data Analysis")}</li>
                </ul>
                <h3>{tx("This project")}</h3>
                <ul>
                  <li>{tx("Phase A–C · August 2023 GPT-4 Code Interpreter interface")}</li>
                  <li>{tx("Phase D · Error messages, sandbox status, GPT-4 cap, longer sessions")}</li>
                  <li>{tx("Phase E · Suggested replies, history-off mode, MIT license")}</li>
                  <li>{tx("Optional features · Settings → Optional features")}</li>
                </ul>
              </>
            )}
            {infoPage === "terms" && (
              <>
                <p>
                  {tx("ChatGPT August 2023 Revival is an independent, non-official reconstruction. It is not affiliated with or endorsed by OpenAI.")}
                </p>
                <p>
                  {tx("The project’s own code is released under the MIT License (see LICENSE). The assistant avatars, the captured 2023 system prompt and third-party packages are not covered by it; see THIRD_PARTY_NOTICES.md and ACKNOWLEDGEMENTS.md.")}
                </p>
                <p>
                  {tx("Messages and uploads are stored on this server and sent to the model provider configured by its operator. Do not enter real OpenAI credentials.")}
                </p>
              </>
            )}
            {infoPage === "privacy" && (
              <>
                <p>
                  {tx("Conversations are stored on this server, isolated by your account or browser session.")}
                </p>
                <p>
                  {tx(
                    "Session access expires {date}. Clearing browser cookies loses access. Files are kept for 24 hours by default. Model requests and uploads are sent to the configured provider.",
                    { date: boot ? formatDate(boot.sessionExpires) : "" }
                  )}
                </p>
                <p>
                  {tx("When Chat history & training is off, new chats stay out of the sidebar, stop working after 6 hours of inactivity and are deleted from this server within 30 days. This project never trains models on your chats.")}
                </p>
                <p className="muted">
                  {tx("This is a local page for the revival project. It is not OpenAI’s privacy policy.")}
                </p>
              </>
            )}
            {infoPage === "about-plugins" && (
              <>
                <p>
                  {tx("Plugins let GPT-4 call outside tools. Install plugins from the store, then enable up to 3 for each new Plugins chat.")}
                </p>
                <p>
                  {tx("In this project every plugin is built in and runs through modern function calling on the server. Plugins that reach the internet only work when their API key is configured.")}
                </p>
              </>
            )}
            {infoPage === "develop-plugin" && (
              <>
                <p>
                  {tx("In 2023 a plugin was a web API described by an ai-plugin.json manifest and an OpenAPI file.")}
                </p>
                <p>
                  {tx("Here, plugins are defined in the server code: add a tool definition and its handler next to the built-in plugins (see docs/implementation.md, “Plugins”), then restart the server.")}
                </p>
              </>
            )}
          </div>
        </Modal>
      )}
      {unverifiedOpen && (
        <Modal
          title={tx("Install an unverified plugin")}
          onClose={() => setUnverifiedOpen(false)}
        >
          <form
            className="ci-body"
            onSubmit={(e) => {
              e.preventDefault();
              setUnverifiedChecked(true);
            }}
          >
            <p>{tx("Enter the website domain of the plugin you want to install.")}</p>
            <input
              aria-label={tx("Plugin domain")}
              placeholder={tx("example.com")}
              value={unverifiedDomain}
              onChange={(e) => {
                setUnverifiedDomain(e.target.value);
                setUnverifiedChecked(false);
              }}
            />
            {unverifiedChecked && (
              <p className="muted" role="status">
                {tx(
                  "This project supports built-in plugins only, so {domain} was not contacted and nothing was installed.",
                  { domain: unverifiedDomain.trim() || tx("that domain") }
                )}
              </p>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setUnverifiedOpen(false)}
              >
                {tx("Cancel")}
              </button>
              <button
                type="submit"
                className="primary"
                disabled={!unverifiedDomain.trim()}
              >
                {tx("Find manifest file")}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {exportConfirm && (
        <Modal title={tx("Request data export - are you sure?")} onClose={() => setExportConfirm(false)}>
          <div className="ci-body">
            <ul className="export-list">
              <li>{tx("Your account details and chats will be included in the export.")}</li>
              <li>
                {tx("The file contains chat.html, conversations.json, message_feedback.json, model_comparisons.json, shared_conversations.json and user.json.")}
              </li>
              <li>
                {tx("Locally the .zip downloads right away instead of being emailed.")}
              </li>
            </ul>
            <div className="modal-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setExportConfirm(false)}
              >
                {tx("Cancel")}
              </button>
              <a
                className="primary button-link"
                href="/api/export?format=zip"
                onClick={() => setExportConfirm(false)}
              >
                {tx("Confirm export")}
              </a>
            </div>
          </div>
        </Modal>
      )}
      {deleteAccountOpen && (
        <Modal
          title={tx("Delete account - are you sure?")}
          onClose={() => !deletingAccount && setDeleteAccountOpen(false)}
        >
          {/* August 2023 bundle: warnings, then either the confirmation
              inputs (login within 10 minutes) or "Refresh login". */}
          <form
            className="ci-body delete-account-body"
            onSubmit={(e) => {
              e.preventDefault();
              void deleteAccount();
            }}
          >
            <ul className="export-list">
              <li>{tx("Deleting your account is permanent and cannot be undone.")}</li>
              <li>{tx("You can sign up again with the same email afterwards.")}</li>
              <li>
                {tx("All your data on this server, including profile, conversations, files, shared links and invoices, will be removed.")}
              </li>
            </ul>
            {loginIsRecent ? (
              <>
                <label className="field-label">
                  {tx("Please type your account email.")}
                  <input
                    aria-label={tx("Account email")}
                    autoComplete="off"
                    placeholder={user?.email}
                    value={deleteEmail}
                    onChange={(e) => setDeleteEmail(e.target.value)}
                  />
                </label>
                <label className="field-label">
                  {tx("To proceed, type “DELETE” in the input field below.")}
                  <input
                    aria-label={tx("Type DELETE to confirm")}
                    autoComplete="off"
                    value={deleteWord}
                    onChange={(e) => setDeleteWord(e.target.value)}
                  />
                </label>
                {deleteAccountError && (
                  <p className="form-error" role="alert">
                    {deleteAccountError}
                  </p>
                )}
                <button
                  type="submit"
                  className={"wide-button " + (deleteReady ? "danger" : "locked")}
                  disabled={deletingAccount || !deleteReady}
                >
                  {deleteReady ? <Trash2 size={15} /> : <Lock size={15} />}
                  {deletingAccount
                    ? tx("Deleting…")
                    : deleteReady
                      ? tx("Permanently delete my account")
                      : tx("Locked")}
                </button>
              </>
            ) : (
              <>
                <p className="muted small-print">
                  {tx("You may only delete your account if you have logged in within the last 10 minutes. Please log in again, then return here to continue.")}
                </p>
                <button
                  type="button"
                  className="primary wide-button"
                  onClick={() => {
                    setDeleteAccountOpen(false);
                    setSettings(false);
                    void handleAccountLogout();
                  }}
                >
                  {tx("Refresh login")}
                </button>
              </>
            )}
          </form>
        </Modal>
      )}
      {searchKeyOpen && (
        <Modal
          title={tx("Internet Research · DeepSeek Search API")}
          onClose={() => setSearchKeyOpen(false)}
        >
          <form
            className="ci-body"
            onSubmit={(e) => {
              e.preventDefault();
              void saveSearchConfig();
            }}
          >
            <p className="muted">
              {tx("Powered by DeepSeek’s native Search & Fetch APIs (")}
              <code>/v1/tools/search</code> &amp; <code>/v1/tools/fetch</code>{tx("). Your API key is saved only on this local server for your browser session and is never returned to the browser in plaintext.")}
            </p>
            <label className="ci-field">
              <span>{tx("DeepSeek API Key")}</span>
              <input
                type="password"
                autoFocus
                autoComplete="off"
                value={searchKeyInput}
                onChange={(e) => setSearchKeyInput(e.target.value)}
                placeholder={
                  boot?.searchPlugin?.configured
                    ? `Currently configured (${boot.searchPlugin.maskedKey}) — enter a new key to replace`
                    : tx("sk-...")
                }
              />
            </label>
            <label className="ci-field">
              <span>{tx("API Base URL")}</span>
              <input
                type="url"
                value={searchBaseInput}
                onChange={(e) => setSearchBaseInput(e.target.value)}
                placeholder={tx("https://api.deepseek.com")}
              />
            </label>
            {searchTestMsg && (
              <div
                className={
                  "search-test-status " + (searchTestMsg.ok ? "ok" : "err")
                }
                role="status"
              >
                {searchTestMsg.text}
              </div>
            )}
            <div className="ci-footer">
              <div className="ci-buttons">
                <button
                  type="button"
                  className="secondary"
                  disabled={searchTesting}
                  onClick={() => void testSearchConnection()}
                >
                  {searchTesting ? tx("Testing…") : tx("Test connection")}
                </button>
                {boot?.searchPlugin?.source === "session" && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => void clearSearchConfig()}
                  >
                    {tx("Clear key")}
                  </button>
                )}
              </div>
              <div className="ci-buttons">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setSearchKeyOpen(false)}
                >
                  {tx("Cancel")}
                </button>
                <button type="submit" className="primary">
                  {tx("Save & Enable")}
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}
      {confirmDeleteCurrent && current && (
        <Modal
          title={tx("Delete chat?")}
          onClose={() => setConfirmDeleteCurrent(false)}
        >
          <div className="confirm-body">
            <p>
              {tx("This will delete {title}", { title: current.title })}
              {/[.!?。！？]$/.test(current.title) ? "" : tx(".")}
            </p>
            <div className="edit-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setConfirmDeleteCurrent(false)}
              >
                {tx("Cancel")}
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  setConfirmDeleteCurrent(false);
                  void deleteSingleChat(current.id);
                }}
              >
                {tx("Delete")}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {confirmDeleteAll && (
        <Modal
          title={tx("Clear your conversation history - are you sure?")}
          onClose={() => setConfirmDeleteAll(false)}
        >
          <div className="confirm-body">
            <div className="edit-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setConfirmDeleteAll(false)}
              >
                {tx("Cancel")}
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => void deleteAllChats()}
              >
                {tx("Confirm deletion")}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {planOpen && user && (
        <PlanModal
          user={user}
          invoices={invoices}
          onClose={() => setPlanOpen(false)}
          onStartCheckout={() => {
            setPlanOpen(false);
            setCheckoutOpen(true);
          }}
          onDowngraded={({ user: nextUser, invoices: nextInvoices }) => {
            setBoot((b) =>
              b ? { ...b, user: nextUser, invoices: nextInvoices } : b
            );
            setModel("gpt35");
            setMode("default");
            setNotice("Plan updated to Free plan (GPT-3.5).");
          }}
        />
      )}
      {checkoutOpen && user && (
        <SimulatedCheckoutView
          user={user}
          onBack={() => {
            setCheckoutOpen(false);
            setPlanOpen(true);
          }}
          onUpgraded={({ user: nextUser, invoices: nextInvoices }) => {
            setBoot((b) =>
              b ? { ...b, user: nextUser, invoices: nextInvoices } : b
            );
            setCheckoutOpen(false);
            setPlanOpen(false);
            setModel("gpt4");
            setMode(betaCode ? "code" : "default");
            setNotice(
              tx("Welcome to ChatGPT Plus! GPT-4, Code Interpreter, and Plugins are now unlocked.")
            );
          }}
        />
      )}
      {shareOpen && (
        <ShareModal
          chatId={shareOpen}
          userName={user?.name}
          onClose={() => setShareOpen(null)}
          onCopied={() =>
            pushToast(tx("Copied shared conversation URL to clipboard!"))
          }
        />
      )}
      {sharedLinksOpen && (
        <Modal title={tx("Shared Links")} onClose={() => setSharedLinksOpen(false)}>
          <div className="confirm-body">
            {sharedLinks.length === 0 ? (
              <p className="muted">{tx("You have no shared links.")}</p>
            ) : (
              <table className="share-link-table">
                <thead>
                  <tr>
                    <th>{tx("Name")}</th>
                    <th>{tx("Date shared")}</th>
                    <th className="share-link-menu-cell">
                      <IconButton
                        label={tx("More")}
                        onClick={() => setSharedMenu((v) => !v)}
                      >
                        <MoreHorizontal size={16} />
                      </IconButton>
                      {sharedMenu && (
                        <div className="share-link-menu" role="menu">
                          <button
                            type="button"
                            role="menuitem"
                            className="danger-text"
                            onClick={() => {
                              setSharedMenu(false);
                              if (
                                confirm(
                                  tx("Are you sure you want to delete all your shared links?")
                                )
                              )
                                void deleteAllSharedLinks();
                            }}
                          >
                            <Trash2 size={14} />
                            {tx("Delete all shared links")}
                          </button>
                        </div>
                      )}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sharedLinks.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <a href={"/share/" + l.id} target="_blank" rel="noreferrer">
                          <Link2 size={15} />
                          {l.title}
                        </a>
                      </td>
                      <td>
                        {formatDate(l.created, {
                          month: "long",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </td>
                      <td className="share-link-actions">
                        <IconButton
                          label={tx("View source chat")}
                          onClick={() => {
                            const c = chats.find((x) => x.id === l.chatId);
                            if (c) {
                              setSharedLinksOpen(false);
                              void switchChat(c);
                            }
                          }}
                        >
                          <MessageSquare size={14} />
                        </IconButton>
                        <IconButton
                          label={tx("Delete shared link")}
                          onClick={() => void deleteSharedLink(l.id)}
                        >
                          <Trash2 size={14} />
                        </IconButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Modal>
      )}
      {feedbackDraft?.stage === "compare" && current?.mapping && (
        <Modal
          wide
          title={tx("Pick the best answer to improve the model")}
          onClose={() => setFeedbackDraft(null)}
        >
          <div className="compare-body">
            <p className="muted">
              {tx("The conversation will continue with the answer you choose.")}
            </p>
            <div className="compare-columns">
              {(
                [
                  ["original", "Original Answer", "Original answer is better", feedbackDraft.originalId],
                  ["new", "New Answer", "New answer is better", feedbackDraft.messageId],
                ] as const
              ).map(([choice, label, button, id]) => {
                const m = id ? current.mapping?.[id]?.message : undefined;
                return (
                  <div className="compare-column" key={choice}>
                    <h3>{tx(label)}</h3>
                    <div className="compare-answer">
                      {m ? <Markdown text={m.text} artifacts={m.artifacts} /> : null}
                    </div>
                    <button
                      type="button"
                      className="secondary dark-button"
                      onClick={() => void pickBestAnswer(choice)}
                    >
                      {tx(button)}
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="compare-actions">
              <button
                type="button"
                className="primary"
                onClick={() => void pickBestAnswer("same")}
              >
                {tx("Neither answer is better")}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => void pickBestAnswer("skip")}
              >
                {tx("Skip this step")}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {feedbackDraft && feedbackDraft.stage !== "compare" && (
        <Modal
          title={tx("Provide additional feedback")}
          onClose={() => setFeedbackDraft(null)}
        >
          <form
            className="feedback-body"
            onSubmit={(e) => {
              e.preventDefault();
              void submitFeedbackDetail();
            }}
          >
            <textarea
              autoFocus
              aria-label={tx("Additional feedback")}
              maxLength={2000}
              value={feedbackDraft.text}
              placeholder={
                feedbackDraft.value === "down"
                  ? tx("What was the issue with the response? How could it be improved?")
                  : tx("What do you like about the response?")
              }
              onChange={(e) =>
                setFeedbackDraft((d) => (d ? { ...d, text: e.target.value } : d))
              }
            />
            {feedbackDraft.value === "down" && (
              <div className="feedback-reasons">
                {(
                  [
                    ["harmful", "This is harmful / unsafe"],
                    ["untrue", "This isn't true"],
                    ["unhelpful", "This isn't helpful"],
                  ] as [FeedbackReason, string][]
                ).map(([key, label]) => (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={feedbackDraft.reasons.includes(key)}
                      onChange={(e) =>
                        setFeedbackDraft((d) =>
                          d
                            ? {
                                ...d,
                                reasons: e.target.checked
                                  ? [...d.reasons, key]
                                  : d.reasons.filter((r) => r !== key),
                              }
                            : d
                        )
                      }
                    />
                    {tx(label)}
                  </label>
                ))}
              </div>
            )}
            <div className="feedback-actions">
              <button type="submit" className="primary">
                {tx("Submit feedback")}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {user && onboardingFor === user.id && (
        <Modal
          title="ChatGPT"
          className="onboarding-modal"
          onClose={() => {}}
        >
          {/* August 2023 personal onboarding: "Tips for getting started". */}
          <div className="onboarding-body">
            <p className="onboarding-sub">{tx("Tips for getting started")}</p>
            <div className="onboarding-item">
              <MessageCircle size={18} />
              <div>
                <h3>{tx("Ask away")}</h3>
                <p>
                  {tx("ChatGPT can answer questions, help you learn, write code, brainstorm together, and much more.")}
                </p>
              </div>
            </div>
            <div className="onboarding-item">
              <ShieldAlert size={18} />
              <div>
                <h3>{tx("Don’t share sensitive info")}</h3>
                <p>
                  {tx("Chats are stored on this server and sent to the model provider its operator configured. Learn more about your choices in the")}{" "}
                  <button
                    type="button"
                    className="inline-link"
                    onClick={() => {
                      finishOnboarding();
                      setInfoPage("privacy");
                    }}
                  >
                    {tx("Privacy policy")}
                  </button>
                  .
                </p>
              </div>
            </div>
            <div className="onboarding-item">
              <CircleAlert size={18} />
              <div>
                <h3>{tx("Check your facts")}</h3>
                <p>
                  {tx("While we have safeguards, ChatGPT may give you inaccurate information. It’s not intended to give advice.")}
                </p>
              </div>
            </div>
            <button type="button" className="primary wide-button" onClick={finishOnboarding}>
              {tx("Okay, let’s go")}
            </button>
          </div>
        </Modal>
      )}
      <ToastViewport toasts={toasts} />
      {boot?.requiresLogin && (
        <Modal title={tx("Private revival")} onClose={() => {}}>
          <form
            className="confirm-body"
            onSubmit={(e) => {
              e.preventDefault();
              void api("/login", {
                method: "POST",
                body: JSON.stringify({ token: login }),
              })
                .then(async () => {
                  await loadSessionState();
                  setLogin("");
                })
                .catch((e) => setError(e.message));
            }}
          >
            <p>{tx("Enter the private access password for this server.")}</p>
            <input
              autoFocus
              type="password"
              autoComplete="current-password"
              aria-label={tx("Private access password")}
              value={login}
              onChange={(e) => setLogin(e.target.value)}
            />
            <p className="muted">
              {tx("Do not enter OpenAI credentials. This is an unofficial local application.")}
            </p>
            <button type="submit" className="primary">
              {tx("Continue")}
            </button>
            {error && <p role="alert">{error}</p>}
          </form>
        </Modal>
      )}
    </div>
  );
}
