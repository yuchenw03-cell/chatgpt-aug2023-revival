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
  source?: "inline-plot" | "file";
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
  /** Created while "Chat history & training" was off: hidden from history, purged after 30 days. */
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
};
export type ShareSummary = {
  id: string;
  chatId: string;
  title: string;
  created: number;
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
    | "Utilities";
  tags: ("popular" | "new")[];
  requiresApiKey?: boolean;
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
  user?: UserAccount;
  invoices?: Invoice[];
  maxUploadBytes: number;
  suggestedReplies?: boolean;
  /** Simulated GPT-4 cap when GPT4_CAP is set on the server. */
  gpt4Cap?: { messages: number; hours: number };
  sessionExpires: number;
  customInstructions?: CustomInstructions;
  requiresLogin?: boolean;
};
