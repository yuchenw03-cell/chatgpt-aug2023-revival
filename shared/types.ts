export type Mode = "default" | "code" | "plugins";
export type PromptProfileInfo = {
  id: string;
  title: string;
  provenance: "application" | "community-capture";
  captureDate?: string;
  sourceURL?: string;
  sha256?: string;
  notes: string;
};
export type Model = "gpt35" | "gpt4";
export type Artifact = {
  id: string;
  name: string;
  image: boolean;
  size?: number;
  source?: "inline-plot" | "file" | "plugin";
};
export type Work = {
  id: string;
  kind: "python" | "plugin";
  name?: string;
  code: string;
  outputs: string[];
  status: "working" | "completed" | "failed" | "stopped";
  phase?: "writing" | "running";
};
export type MessagePart =
  | { type: "text"; text: string }
  | { type: "work"; workId: string }
  | { type: "image"; artifactId: string }
  /** Mermaid source drawn in the browser (Diagrams plugin); no image model. */
  | { type: "diagram"; title: string; mermaid: string }
  | { type: "notice"; text: string };
export type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  parts?: MessagePart[];
  files?: Artifact[];
  work?: Work[];
  artifacts?: Artifact[];
  responseId?: string;
  status?: "completed" | "working" | "failed" | "stopped";
  incomplete?: boolean;
  feedback?: "up" | "down";
  feedbackDetail?: { text: string; reasons: FeedbackReason[] };
  /** Regeneration comparison ("Was this response better or worse?"). */
  comparison?: "new" | "original" | "same";
  error?: string;
  /** Category of `error`; the raw backend reason stays in `errorDetail`. */
  errorCode?: ErrorCode;
  errorDetail?: string;
  /** August 3, 2023 "suggested replies" for the latest assistant reply. */
  suggestions?: string[];
  /** Adaptive tool budget chosen for this reply (local Docker Code Interpreter). */
  budget?: MessageBudget;
};
export type BudgetTier = "T0" | "T1" | "T2" | "T3" | "T4";
export type MessageBudget = {
  tier: BudgetTier;
  reasons: string[];
  rounds: number;
  calls: number;
  /** The reply ran out of tool budget (or stopped on a repeated error / time). */
  tripped?: boolean;
};
export type ErrorCode =
  | "timeout"
  | "stopped"
  | "sandbox_unavailable"
  | "sandbox_busy"
  | "sandbox_error"
  | "rate_limited"
  | "too_long"
  | "network"
  | "upstream"
  | "unknown";
export type SandboxHealth = {
  ok: boolean;
  /** Short reason when not ok, e.g. "Docker is not running". */
  reason?: string;
  detail?: string;
  startCommand?: string;
  dockerVersion?: string;
  checkedAt: number;
};
export type FeedbackReason = "harmful" | "untrue" | "unhelpful";
export type BranchNode = {
  id: string;
  parentId: string | null;
  childrenIds: string[];
  message: Message;
};
export type CustomInstructions = {
  about: string;
  response: string;
  enabled: boolean;
};
export type Chat = {
  id: string;
  title: string;
  model: Model;
  mode: Mode;
  plugins: string[];
  messages: Message[];
  mapping?: Record<string, BranchNode>;
  currentNodeId?: string;
  customInstructions?: CustomInstructions;
  created: number;
  updated: number;
  containerId?: string;
  containerUploads?: string[];
  /** Stable original-name mapping (file id -> name inside /mnt/data). */
  containerNames?: Record<string, string>;
  containerExpired?: boolean;
  codeExecutor?: "openai" | "docker";
  containerLastUsed?: number;
  /** Created while "Chat history & training" was off: hidden from history,
   * unavailable after 6 hours of inactivity, purged after 30 days. */
  ephemeral?: boolean;
  backend: string;
  providerResponses?: string[];
};
export type ChatSummary = Pick<
  Chat,
  "id" | "title" | "model" | "mode" | "updated"
>;
export type SharedChat = {
  id: string;
  title: string;
  model: Model;
  mode: Mode;
  plugins: string[];
  created: number;
  messages: Message[];
  /** Present only when the owner chose "Share your name". */
  author?: string;
  hasCustomInstructions?: boolean;
  hasCodeOutputs?: boolean;
};
export type ShareSummary = {
  id: string;
  chatId: string;
  title: string;
  created: number;
  anonymous?: boolean;
};
export type Plugin = {
  id: string;
  name: string;
  description: string;
  icon: string;
  author: string;
  category:
    | "Web"
    | "Science"
    | "Research"
    | "Finance"
    | "Productivity"
    | "Creative"
    | "Travel"
    | "Utilities";
  tags: ("popular" | "new")[];
  requiresApiKey?: boolean;
  /** Plugin store card → Developer info. */
  developer: {
    name: string;
    /** What the plugin sends where, in one sentence. */
    data: string;
    website?: string;
    terms?: string;
    privacy?: string;
  };
};
export type SearchPluginStatus = {
  configured: boolean;
  source: "session" | "env" | "none";
  maskedKey?: string;
  baseURL: string;
};
export type PlanTier = "free" | "plus";
export type UserAccount = {
  id: string;
  email: string;
  name: string;
  avatarColor: string;
  plan: PlanTier;
  plusSince?: number;
  plusRenewsAt?: number;
  createdAt: number;
};
export type Invoice = {
  id: string;
  amountCents: number;
  currency: string;
  cardLast4: string;
  cardBrand: string;
  description: string;
  status: "paid" | "cancelled";
  createdAt: number;
};
export type PluginPrefs = { installed: string[]; enabled: string[] };
export type Bootstrap = {
  csrf: string;
  configured: boolean;
  models: Record<Model, string>;
  codeModel: string;
  codeExecutor: "openai" | "docker";
  responsesStateMode: "stateful" | "stateless";
  promptProfiles: Record<Mode, PromptProfileInfo>;
  plugins: Plugin[];
  searchPlugin: SearchPluginStatus;
  /** Installed / enabled plugins saved for this account (null: never saved). */
  pluginPrefs?: PluginPrefs | null;
  /** Image model used by the Diagrams plugin (MODEL_IMAGE). */
  imageModel?: string;
  user?: UserAccount;
  invoices?: Invoice[];
  maxUploadBytes: number;
  suggestedReplies?: boolean;
  /** Prompt caching status and token totals since the server started. */
  promptCache?: {
    keyEnabled: boolean;
    keyRejected: boolean;
    retention: string;
    requests: number;
    inputTokens: number;
    cachedTokens: number;
    outputTokens: number;
  };
  /** Tool budget mode and the tier of the latest adaptive reply. */
  toolBudget?: {
    mode: "adaptive" | "fixed";
    fixedRounds: number;
    fixedCalls: number;
    last?: MessageBudget;
  };
  /** Simulated GPT-4 cap when GPT4_CAP is set on the server. */
  gpt4Cap?: { messages: number; hours: number };
  sessionExpires: number;
  /** When this session last logged in (Delete account needs it within 10 minutes). */
  loginAt?: number;
  customInstructions?: CustomInstructions;
  requiresLogin?: boolean;
};
