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
  ChevronRight,
  Lock,
  User,
  Share,
  FilePlus,
  Link2,
  ExternalLink,
} from "lucide-react";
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
          ? d.toLocaleString("en-US", { month: "long" })
          : d.toLocaleString("en-US", { month: "long", year: "numeric" });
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
    } | null>(null),
    [comparisonFor, setComparisonFor] = useState<string | null>(null),
    [shareOpen, setShareOpen] = useState<string | null>(null),
    [sharedLinksOpen, setSharedLinksOpen] = useState(false),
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
  const userInitial = (user?.name?.trim()?.[0] || "U").toUpperCase();
  const userAvatarColor = user?.avatarColor || "#bc6938";

  const effectiveModel: Model = isPlus ? model : "gpt35";
  const effectiveMode: Mode = isPlus ? mode : "default";
  const selectedModel = current?.model || effectiveModel,
    selectedMode = current?.mode || effectiveMode,
    empty = !current?.messages.length;

  const groupedChats = useMemo(() => groupChatsByTime(chats), [chats]);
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
    setInstalled((prev) => prev.filter((id) => validIds.has(id)));
    setEnabledPlugins((prev) =>
      prev.filter((id) => validIds.has(id)).slice(0, 3)
    );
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

  const newChat = useCallback(() => {
    if (busy || uploading) return;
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
          setNotice("Copied last response to clipboard.");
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
          setNotice("Copied last code block to clipboard.");
          setTimeout(() => setNotice(""), 2000);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [newChat, openCustomInstructions]);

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
    if (settings && settingsTab === "Backend") void checkSandbox();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings, settingsTab]);

  async function switchChat(c: ChatSummary) {
    if (busy || uploading) return;
    try {
      const next = await api<Chat>("/chats/" + c.id);
      setCurrent(next);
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

  function toggleInstallPlugin(id: string) {
    if (installed.includes(id)) {
      setInstalled((prev) => prev.filter((x) => x !== id));
      setEnabledPlugins((prev) => prev.filter((x) => x !== id));
      return;
    }
    setInstalled((prev) => [...prev, id]);
    setEnabledPlugins((prev) =>
      prev.length < 3 && !prev.includes(id) ? [...prev, id] : prev
    );
    if (id === "internet_research" && !boot?.searchPlugin?.configured) {
      openSearchKeyModal();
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
      setNotice("Internet Research (DeepSeek Search API) configuration saved.");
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
        text: "Session API key cleared.",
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
    if (!remaining) {
      setError("Maximum 10 files per message.");
      return;
    }
    const batch = filesArr.slice(0, remaining);
    if (filesArr.length > remaining) {
      setNotice(`Only the first ${remaining} files were queued (max 10 per message).`);
    }
    setUploading(true);
    setError("");
    try {
      const c = await ensureChat();
      for (const f of batch) {
        if (boot && f.size > boot.maxUploadBytes) {
          setError(
            `${f.name} is too large. Maximum ${
              boot.maxUploadBytes / 1024 ** 2
            } MB.`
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
      if (feedback)
        setFeedbackDraft({ messageId, value: feedback, text: "", reasons: [] });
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

  async function openSharedLinks() {
    try {
      setSharedLinks(await api<ShareSummary[]>("/shares"));
      setSharedLinksOpen(true);
    } catch (e) {
      setError((e as Error).message);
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
    try {
      const saved = await api<CustomInstructions>("/custom-instructions", {
        method: "PUT",
        body: JSON.stringify(next),
      });
      setCustomInstructions(saved);
      setCiOpen(false);
    } catch (e) {
      setError((e as Error).message);
    }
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
      <div className="model-switch" aria-label="Model selector">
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
          GPT-3.5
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
          GPT-4
          {!isPlus && <Lock size={13} className="gpt4-lock-icon" />}
        </button>
      </div>
      {menu === "gpt35" && empty && (
        <div className="model-menu model-menu-info" role="tooltip">
          <div className="model-description">
            <strong>
              Our fastest model, great for most everyday tasks.
            </strong>
            <small>Available to Free and Plus users</small>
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
                Our most capable model, great for tasks that require creativity
                and advanced reasoning.
              </strong>
              <small>Available exclusively to Plus users</small>
              <small>
                GPT-4 currently has a cap of {boot?.gpt4Cap?.messages ?? 50}{" "}
                {(boot?.gpt4Cap?.messages ?? 50) === 1 ? "message" : "messages"}{" "}
                every{" "}
                {(boot?.gpt4Cap?.hours ?? 3) === 1
                  ? "hour"
                  : `${boot?.gpt4Cap?.hours ?? 3} hours`}
                .
              </small>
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
                    {labels[m]} {m !== "default" && <em>Beta</em>}
                  </span>
                  {selectedModel === "gpt4" && mode === m && (
                    <Check size={16} className="check-blue" />
                  )}
                </button>
              ))
            ) : (
              <div className="model-upsell-box">
                <p>
                  Unlock GPT-4, Code Interpreter, and 10 Plugins with ChatGPT
                  Plus (USD $20/mo simulated).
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
                  Upgrade to ChatGPT Plus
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
              <span>No plugins enabled</span>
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
                      <span>Enabled ({enabledPlugins.length}/3)</span>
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
                  <span>Plugin store</span>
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
      ? "Model: Default (GPT-3.5)"
      : selectedMode === "code"
      ? "Model: Code Interpreter"
      : selectedMode === "plugins"
      ? "Model: Plugins"
      : "Model: Default (GPT-4)";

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
        aria-label="Chat history"
      >
        <div className="sidebar-top">
          <button
            type="button"
            className="new-chat"
            onClick={newChat}
            disabled={busy || uploading}
          >
            <Plus size={16} />
            New chat
          </button>
          <IconButton label="Close sidebar" onClick={() => setSidebar(false)}>
            <PanelLeftClose size={17} />
          </IconButton>
        </div>
        {!historyEnabled ? (
          <div className="history-off" role="status">
            <p>
              <strong>Chat History is off for this browser.</strong>
            </p>
            <p>
              When history is turned off, new chats on this browser won&apos;t
              appear in your history or be stored on this server for longer
              than 30 days. This setting does not sync across browsers or
              devices.
            </p>
            <button
              type="button"
              className="history-off-enable"
              onClick={() => setHistoryEnabled(true)}
            >
              <Power size={15} />
              Enable chat history
            </button>
          </div>
        ) : (
        <nav className="history">
          {groupedChats.map((group) => (
            <div className="history-group" key={group.label}>
              <div className="history-label">{group.label}</div>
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
                          aria-label="Rename conversation"
                          value={inlineRenameVal}
                          maxLength={100}
                          onChange={(e) => setInlineRenameVal(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") setInlineRenameId(null);
                          }}
                        />
                        <IconButton
                          label="Save title"
                          onClick={() => void commitInlineRename(c.id)}
                        >
                          <Check size={14} />
                        </IconButton>
                        <IconButton
                          label="Cancel rename"
                          onClick={() => setInlineRenameId(null)}
                        >
                          <X size={14} />
                        </IconButton>
                      </form>
                    ) : isDeleting ? (
                      <div className="history-inline-confirm">
                        <Trash2 size={14} />
                        <span>Delete “{c.title}”?</span>
                        <div className="history-inline-btns">
                          <IconButton
                            label={"Confirm delete " + c.title}
                            onClick={() => void deleteSingleChat(c.id)}
                          >
                            <Check size={14} />
                          </IconButton>
                          <IconButton
                            label="Cancel delete"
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
                            label={"Rename " + c.title}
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
                            label={"Share " + c.title}
                            disabled={busy}
                            onClick={() => setShareOpen(c.id)}
                          >
                            <Share size={14} />
                          </IconButton>
                          <IconButton
                            label={"Delete " + c.title}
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
              <span>Upgrade to Plus</span>
              <span className="new-pill">NEW</span>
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
                    {isPlus ? "My plan" : "Upgrade to Plus"}
                    {!isPlus && <span className="new-pill">NEW</span>}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={openCustomInstructions}
                  >
                    <SlidersHorizontal size={16} />
                    Custom instructions
                    {customInstructions.enabled && (
                      <span className="menu-dot" aria-label="Enabled" />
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
                    {isPlus ? "Settings & Beta" : "Settings"}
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
                    Clear conversations
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleAccountLogout()}
                  >
                    <LogOut size={16} />
                    Log out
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
              <strong>{user?.name || "Revival User"}</strong>
              {isPlus && <span className="plan">PLUS</span>}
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
              <strong>Drop files to upload to Code Interpreter</strong>
              <span>Up to 10 files per message · CSV, Excel, PDF, ZIP, images &amp; code</span>
            </div>
          </div>
        )}
        {!sidebar && (
          <button
            type="button"
            className="open-sidebar icon-button"
            onClick={() => setSidebar(true)}
            aria-label="Open sidebar"
          >
            <PanelLeftOpen size={18} />
          </button>
        )}
        <header className="mobile-header">
          <IconButton label="Open history" onClick={() => setSidebar(true)}>
            <PanelLeftOpen size={20} />
          </IconButton>
          <span>{current?.title || "New chat"}</span>
          <IconButton label="New chat" onClick={newChat}>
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
              {modelSelector}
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
                {selectedModel === "gpt4" &&
                  selectedMode === "plugins" &&
                  current?.plugins?.length ? (
                    <span className="header-plugin-badges">
                      <span className="header-sep">•</span>
                      <span>Enabled plugins:</span>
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
              aria-label="Scroll to bottom"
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
              <IconButton label="Dismiss notice" onClick={() => setNotice("")}>
                <X size={14} />
              </IconButton>
            </div>
          )}
          {capInfo && (
            <div className="cap-banner" role="alert">
              <span>
                You&apos;ve reached the current usage cap for GPT-4. You can
                continue with the default model now
                {capInfo.resetAt
                  ? `, or try again after ${new Date(
                      capInfo.resetAt
                    ).toLocaleTimeString([], {
                      hour: "numeric",
                      minute: "2-digit",
                    })}`
                  : ""}
                .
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
                Use default model
              </button>
              <IconButton label="Dismiss" onClick={() => setCapInfo(null)}>
                <X size={14} />
              </IconButton>
            </div>
          )}
          {selectedModel === "gpt4" &&
            selectedMode === "code" &&
            boot?.codeExecutor === "docker" &&
            sandboxState &&
            !sandboxState.ok && (
              <div className="sandbox-down" role="status">
                <span>
                  Code interpreter is unavailable right now ·{" "}
                  {sandboxState.reason}.
                  {sandboxState.startCommand && (
                    <>
                      {" "}
                      Start it on the server with{" "}
                      <code>{sandboxState.startCommand}</code>
                    </>
                  )}
                </span>
                <button
                  type="button"
                  className="secondary compact-btn"
                  onClick={() => void checkSandbox(true)}
                >
                  Check again
                </button>
              </div>
            )}
          {error && (
            <div className="error-banner" role="alert">
              <span>{error}</span>
              <IconButton label="Dismiss error" onClick={() => setError("")}>
                <X size={15} />
              </IconButton>
            </div>
          )}
          {suggestionsPresence.mounted && (
            <SuggestedReplies
              items={shownSuggestions.current}
              state={suggestionsPresence.state}
              onSelect={(text) => void send("send", undefined, text)}
            />
          )}
          {promptGridPresence.mounted && (
            <PromptExamplesGrid
              state={promptGridPresence.state}
              mode={selectedModel === "gpt4" ? selectedMode : "default"}
              onSelect={(prompt) => {
                void send("send", undefined, prompt);
              }}
            />
          )}
          {!empty && (
            <div className="generation-actions">
              {busy ? (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => void stop()}
                >
                  <Square size={12} />
                  Stop generating
                </button>
              ) : (
                <>
                  {canContinue && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => void send("continue")}
                    >
                      <Play size={13} />
                      Continue generating
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => void send("regenerate")}
                  >
                    <RotateCcw size={13} />
                    Regenerate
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
                    aria-label="Upload file"
                    title="Upload file"
                    disabled={busy || uploading || attached.length >= 10}
                    onClick={() => fileInput.current?.click()}
                  >
                    <FilePlus size={16} strokeWidth={2} />
                  </button>
                </>
              )}
              <textarea
                ref={textarea}
                aria-label="Send a message"
                placeholder={uploading ? "Uploading file…" : "Send a message"}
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
                <span className="loading-dots" aria-label="Generating">
                  <span>·</span>
                  <span>·</span>
                  <span>·</span>
                </span>
              ) : (
                <button
                  className="send-button"
                  data-model={selectedModel}
                  type="submit"
                  aria-label="Send message"
                  disabled={uploading || (!draft.trim() && !attached.length)}
                >
                  <Send size={16} />
                </button>
              )}
            </div>
          </form>
          <footer>
            Free Research Preview. ChatGPT may produce inaccurate information
            about people, places, or facts.{" "}
            <button
              type="button"
              onClick={() => {
                setSettings(true);
                setSettingsTab("Backend");
              }}
            >
              ChatGPT August 2023 Revival
            </button>
            {!boot?.configured && " · Backend not configured"}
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
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setHelpMenu(false);
                      setSettings(true);
                      setSettingsTab("Backend");
                    }}
                  >
                    <Terminal size={15} />
                    Backend &amp; prompt info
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
                    Keyboard shortcuts
                  </button>
                </div>
              </>
            )}
            <button
              type="button"
              className="help-fab"
              aria-label="Help and shortcuts"
              title="Help & shortcuts (⌘/)"
              onClick={() => setHelpMenu((v) => !v)}
            >
              <HelpCircle size={15} />
            </button>
          </div>
        </div>
      </main>
      {settings && (
        <Modal title="Settings" onClose={() => setSettings(false)}>
          <div className="settings-layout">
            <nav aria-label="Settings sections">
              {[
                { name: "General", icon: <Settings size={16} /> },
                // 2023: Beta features was a Plus-only settings section.
                ...(isPlus
                  ? [{ name: "Beta features", icon: <FlaskConical size={16} /> }]
                  : []),
                { name: "Data controls", icon: <Database size={16} /> },
                { name: "Backend", icon: <Terminal size={16} /> },
              ].map((t) => (
                <button
                  type="button"
                  className={settingsTab === t.name ? "selected" : ""}
                  key={t.name}
                  onClick={() => setSettingsTab(t.name)}
                >
                  {t.icon}
                  {t.name}
                </button>
              ))}
            </nav>
            <div className="settings-content">
              {settingsTab === "General" && (
                <>
                  <div className="setting-row">
                    <span>Theme</span>
                    <select
                      aria-label="Theme"
                      value={theme}
                      onChange={(e) => setTheme(e.target.value)}
                    >
                      <option value="system">System</option>
                      <option value="dark">Dark</option>
                      <option value="light">Light</option>
                    </select>
                  </div>
                  <div className="setting-row">
                    <span>Clear all chats</span>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setConfirmDeleteAll(true)}
                    >
                      Clear
                    </button>
                  </div>
                  <p className="muted">
                    An independent reconstruction of the July–August 2023
                    interface. No OpenAI sign-in is required. The Plus badge and
                    version text are historical presentation backed by your
                    configured server models.
                  </p>
                </>
              )}
              {settingsTab === "Beta features" && isPlus && (
                <>
                  <p>
                    As a Plus user, enjoy early access to experimental new
                    features, which may change during development.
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
                      name: "Code interpreter",
                      description:
                        "Try a version of ChatGPT that knows how to write and execute python code, and can work with file uploads. Try asking for help with data analysis, image conversions, or editing a code file. Note: files will not persist beyond a single session.",
                      value: betaCode,
                      set: setBetaCode,
                    },
                  ].map((t) => (
                    <div className="beta-setting" key={t.name}>
                      <div>
                        <span>{t.name}</span>
                        <button
                          type="button"
                          className={"toggle " + (t.value ? "on" : "")}
                          role="switch"
                          aria-checked={t.value}
                          aria-label={t.name}
                          onClick={() => t.set(!t.value)}
                        >
                          <span />
                        </button>
                      </div>
                      <p>{t.description}</p>
                    </div>
                  ))}
                </>
              )}
              {settingsTab === "Data controls" && (
                <>
                  <div className="beta-setting">
                    <div>
                      <span>Chat history &amp; training</span>
                      <button
                        type="button"
                        className={"toggle " + (historyEnabled ? "on" : "")}
                        role="switch"
                        aria-checked={historyEnabled}
                        aria-label="Chat history & training"
                        onClick={() => setHistoryEnabled((v) => !v)}
                      >
                        <span />
                      </button>
                    </div>
                    <p>
                      Save new chats on this browser to your history. Unsaved
                      chats will be deleted from this server within 30 days.
                      This setting does not sync across browsers or devices.
                      This local project never trains models on your chats.
                    </p>
                  </div>
                  <div className="setting-row">
                    <span>Shared links</span>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => {
                        setSettings(false);
                        void openSharedLinks();
                      }}
                    >
                      Manage
                    </button>
                  </div>
                  <div className="setting-row">
                    <span>Export data</span>
                    <a className="secondary" href="/api/export">
                      <Download size={14} />
                      Export
                    </a>
                  </div>
                  <p>
                    Conversations are stored on this server, isolated by your
                    browser session.
                  </p>
                  <p className="muted">
                    Session access expires{" "}
                    {boot ? new Date(boot.sessionExpires).toLocaleString() : ""}
                    . Clearing browser cookies loses access. Files are kept for
                    24 hours by default. Model requests and uploads are sent to
                    the configured provider.
                  </p>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => setConfirmDeleteAll(true)}
                  >
                    Delete all conversations
                  </button>
                </>
              )}
              {settingsTab === "Backend" && (
                <>
                  <p>
                    <strong>
                      {boot?.configured
                        ? "API key configured · live availability unverified"
                        : "Backend not configured"}
                    </strong>
                  </p>
                  <dl className="backend-mapping">
                    <dt>GPT-3.5 label</dt>
                    <dd>{boot?.models.gpt35}</dd>
                    <dt>GPT-4 label</dt>
                    <dd>{boot?.models.gpt4}</dd>
                    <dt>Code Interpreter</dt>
                    <dd>{boot?.codeModel}</dd>
                    <dt>Python runtime</dt>
                    <dd>
                      {(current?.mode === "code"
                        ? current.codeExecutor || "openai"
                        : boot?.codeExecutor) === "docker"
                        ? "Local Docker sandbox · network disabled"
                        : "OpenAI hosted Code Interpreter"}
                    </dd>
                    {boot?.codeExecutor === "docker" && (
                      <>
                        <dt>Sandbox status</dt>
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
                              ? "Checking…"
                              : sandboxState.ok
                              ? `Running · Docker ${sandboxState.dockerVersion}`
                              : `${sandboxState.reason} — run: ${sandboxState.startCommand}`}
                          </span>
                          <button
                            type="button"
                            className="secondary compact-btn"
                            onClick={() => void checkSandbox(true)}
                          >
                            Check again
                          </button>
                        </dd>
                      </>
                    )}
                    <dt>Active prompt</dt>
                    <dd>
                      {boot?.promptProfiles?.[selectedMode]?.title ||
                        "Restart server to load prompt profiles"}
                    </dd>
                    <dt>Conversation state</dt>
                    <dd>
                      {boot?.responsesStateMode === "stateless"
                        ? "Local history replay"
                        : "Provider response chain"}
                    </dd>
                    <dt>Internet Research (DeepSeek Search API)</dt>
                    <dd className="backend-search-row">
                      <span>
                        {boot?.searchPlugin?.configured
                          ? `Configured (${boot.searchPlugin.maskedKey} · ${boot.searchPlugin.source}) · ${boot.searchPlugin.baseURL}`
                          : "Not configured"}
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
                        Configure
                      </button>
                    </dd>
                    {current && (
                      <>
                        <dt>Current conversation</dt>
                        <dd>{current.backend}</dd>
                      </>
                    )}
                  </dl>
                  <p className="muted">
                    {boot?.promptProfiles?.[selectedMode]?.notes}
                  </p>
                  <p className="muted">
                    {boot?.codeExecutor === "docker"
                      ? "Code interpreter runs Python in an isolated local Docker container with networking disabled. Uploads stay on this server and persist within a session."
                      : "Code interpreter runs Python in the OpenAI-hosted Responses sandbox."}{" "}
                    Plugins are rebuilt local tools called through modern
                    function calling; the original plugin platform is not used.
                  </p>
                  <p className="muted">
                    Set OPENAI_API_KEY and model mappings in the server’s .env
                    file. Keys never enter this page. Historical GPT-3.5 / GPT-4
                    weights and the old plugin platform are not used.
                  </p>
                </>
              )}
            </div>
          </div>
        </Modal>
      )}
      {ciOpen && (
        <Modal title="Custom instructions" onClose={() => setCiOpen(false)}>
          <form
            className="ci-body"
            onSubmit={(e) => {
              e.preventDefault();
              void saveCustomInstructions(ciDraft);
            }}
          >
            <p className="muted">
              Custom instructions allow you to share anything you’d like ChatGPT
              to consider in its response. Your instructions will be added to
              new conversations going forward.
            </p>
            <label className="ci-field">
              <span>
                What would you like ChatGPT to know about you to provide better
                responses?
              </span>
              <textarea
                rows={4}
                maxLength={1500}
                value={ciDraft.about}
                onChange={(e) =>
                  setCiDraft((d) => ({ ...d, about: e.target.value }))
                }
                placeholder="Where are you based? What do you do for work? What are your hobbies and interests?"
              />
              <small>{ciDraft.about.length}/1500</small>
            </label>
            <label className="ci-field">
              <span>How would you like ChatGPT to respond?</span>
              <textarea
                rows={4}
                maxLength={1500}
                value={ciDraft.response}
                onChange={(e) =>
                  setCiDraft((d) => ({ ...d, response: e.target.value }))
                }
                placeholder="How formal or casual should ChatGPT be? How long or short should responses generally be?"
              />
              <small>{ciDraft.response.length}/1500</small>
            </label>
            <div className="ci-footer">
              <label className="ci-toggle-label">
                <span>Enable for new chats</span>
                <button
                  type="button"
                  className={"toggle " + (ciDraft.enabled ? "on" : "")}
                  role="switch"
                  aria-checked={ciDraft.enabled}
                  onClick={() =>
                    setCiDraft((d) => ({ ...d, enabled: !d.enabled }))
                  }
                >
                  <span />
                </button>
              </label>
              <div className="ci-buttons">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setCiOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="primary">
                  Save
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}
      {shortcutsOpen && (
        <Modal
          title="Keyboard shortcuts"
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
                <span>{item.label}</span>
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
        <Modal title="Plugin store" onClose={() => setStore(false)} wide>
          <div className="store-body">
            <p className="store-disclaimer">
              Summer 2023-style plugin ecosystem rebuilt on modern function
              calling. Install plugins below, then enable up to 3 per Plugins
              chat.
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
                    {t}
                    {t === "Installed" && installed.length > 0
                      ? ` (${installed.length})`
                      : ""}
                  </button>
                ))}
              </div>
              <input
                aria-label="Search plugins"
                placeholder="Search plugins"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="store-categories" aria-label="Plugin categories">
              {[
                "All",
                "Web",
                "Science",
                "Research",
                "Finance",
                "Productivity",
                "Utilities",
              ].map((cat) => (
                <button
                  type="button"
                  key={cat}
                  className={storeCategory === cat ? "selected" : ""}
                  onClick={() => setStoreCategory(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div className="plugin-grid">
              {boot?.plugins
                .filter((p) => {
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
                })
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
                              API Key
                            </button>
                          )}
                          <button
                            type="button"
                            className={isInstalled ? "secondary" : "primary"}
                            disabled={busy}
                            onClick={() => toggleInstallPlugin(p.id)}
                          >
                            {isInstalled ? "Uninstall" : "Install"}
                          </button>
                        </div>
                      </div>
                      <div className="plugin-title-row">
                        <h3>{p.name}</h3>
                        <span className="plugin-cat-tag">{p.category}</span>
                      </div>
                      <p>{p.description}</p>
                      <div className="plugin-card-foot">
                        <small>{p.author}</small>
                        {isSearch && (
                          <span
                            className={
                              "key-status-pill " +
                              (keyReady ? "ready" : "missing")
                            }
                          >
                            {keyReady
                              ? `Key ${boot?.searchPlugin?.maskedKey || "set"}`
                              : "API key required"}
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
            </div>
            <p className="muted store-foot-note">
              Up to 3 installed plugins can be enabled simultaneously for each
              new Plugins conversation. Existing conversations retain their
              active plugins.
            </p>
          </div>
        </Modal>
      )}
      {searchKeyOpen && (
        <Modal
          title="Internet Research · DeepSeek Search API"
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
              Powered by DeepSeek’s native Search &amp; Fetch APIs (
              <code>/v1/tools/search</code> &amp; <code>/v1/tools/fetch</code>).
              Your API key is saved only on this local server for your browser
              session and is never returned to the browser in plaintext.
            </p>
            <label className="ci-field">
              <span>DeepSeek API Key</span>
              <input
                type="password"
                autoFocus
                autoComplete="off"
                value={searchKeyInput}
                onChange={(e) => setSearchKeyInput(e.target.value)}
                placeholder={
                  boot?.searchPlugin?.configured
                    ? `Currently configured (${boot.searchPlugin.maskedKey}) — enter a new key to replace`
                    : "sk-..."
                }
              />
            </label>
            <label className="ci-field">
              <span>API Base URL</span>
              <input
                type="url"
                value={searchBaseInput}
                onChange={(e) => setSearchBaseInput(e.target.value)}
                placeholder="https://api.deepseek.com"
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
                  {searchTesting ? "Testing…" : "Test connection"}
                </button>
                {boot?.searchPlugin?.source === "session" && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => void clearSearchConfig()}
                  >
                    Clear key
                  </button>
                )}
              </div>
              <div className="ci-buttons">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setSearchKeyOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="primary">
                  Save &amp; Enable
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}
      {confirmDeleteCurrent && current && (
        <Modal
          title="Delete chat?"
          onClose={() => setConfirmDeleteCurrent(false)}
        >
          <div className="confirm-body">
            <p>
              This will delete <strong>{current.title}</strong>
              {/[.!?。！？]$/.test(current.title) ? "" : "."}
            </p>
            <div className="edit-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setConfirmDeleteCurrent(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  setConfirmDeleteCurrent(false);
                  void deleteSingleChat(current.id);
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </Modal>
      )}
      {confirmDeleteAll && (
        <Modal
          title="Clear all conversations?"
          onClose={() => setConfirmDeleteAll(false)}
        >
          <div className="confirm-body">
            <p>This deletes this browser session’s chats and files.</p>
            <p className="muted">
              This cannot be undone. Provider cleanup retries in the background.
            </p>
            <div className="edit-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => setConfirmDeleteAll(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => void deleteAllChats()}
              >
                Delete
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
              "Welcome to ChatGPT Plus! GPT-4, Code Interpreter, and Plugins are now unlocked."
            );
          }}
        />
      )}
      {shareOpen && (
        <ShareModal
          chatId={shareOpen}
          onClose={() => setShareOpen(null)}
          onCopied={() =>
            pushToast("Copied shared conversation URL to clipboard!")
          }
        />
      )}
      {sharedLinksOpen && (
        <Modal title="Shared Links" onClose={() => setSharedLinksOpen(false)}>
          <div className="confirm-body">
            {sharedLinks.length === 0 ? (
              <p className="muted">You have no shared links.</p>
            ) : (
              <div className="share-link-list">
                {sharedLinks.map((l) => (
                  <div className="share-link-row" key={l.id}>
                    <Link2 size={15} />
                    <a href={"/share/" + l.id} target="_blank" rel="noreferrer">
                      {l.title}
                    </a>
                    <small>{new Date(l.created).toLocaleDateString()}</small>
                    <IconButton
                      label="View source chat"
                      onClick={() => {
                        const c = chats.find((x) => x.id === l.chatId);
                        if (c) {
                          setSharedLinksOpen(false);
                          void switchChat(c);
                        }
                      }}
                    >
                      <ExternalLink size={14} />
                    </IconButton>
                    <IconButton
                      label="Delete shared link"
                      onClick={() => void deleteSharedLink(l.id)}
                    >
                      <Trash2 size={14} />
                    </IconButton>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
      {feedbackDraft && (
        <Modal
          title="Provide additional feedback"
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
              aria-label="Additional feedback"
              maxLength={2000}
              value={feedbackDraft.text}
              placeholder={
                feedbackDraft.value === "down"
                  ? "What was the issue with the response? How could it be improved?"
                  : "What do you like about the response?"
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
                    {label}
                  </label>
                ))}
              </div>
            )}
            <div className="feedback-actions">
              <button type="submit" className="primary">
                Submit feedback
              </button>
            </div>
          </form>
        </Modal>
      )}
      <ToastViewport toasts={toasts} />
      {boot?.requiresLogin && (
        <Modal title="Private revival" onClose={() => {}}>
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
            <p>Enter the private access password for this server.</p>
            <input
              autoFocus
              type="password"
              autoComplete="current-password"
              aria-label="Private access password"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
            />
            <p className="muted">
              Do not enter OpenAI credentials. This is an unofficial local
              application.
            </p>
            <button type="submit" className="primary">
              Continue
            </button>
            {error && <p role="alert">{error}</p>}
          </form>
        </Modal>
      )}
    </div>
  );
}
