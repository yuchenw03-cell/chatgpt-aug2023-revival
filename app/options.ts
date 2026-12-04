/**
 * "Optional features" (Settings → Optional features). Every item is a
 * per-browser switch stored in localStorage, like "Chat history & training".
 * Server-side items travel with each message request (see sendSchema).
 */
export type UiVersion = "aug3" | "aug29";
export type OptionalFeatures = {
  // Code Interpreter
  verifyExecution: boolean;
  adaptiveBudget: boolean;
  compactSandboxNotice: boolean;
  visionUploads: boolean;
  uiVersion: UiVersion;
  // 2023 model behaviour (server)
  style2023: boolean;
  context8k: boolean;
  speed2023: boolean;
  // Usage limits (server)
  unlimitedGpt4: boolean;
  // Interface details still lacking firm evidence
  regenerateResponse: boolean;
  suggestionsBelowReply: boolean;
  mobileHamburger: boolean;
};
export const DEFAULT_OPTIONS: OptionalFeatures = {
  verifyExecution: true,
  adaptiveBudget: true,
  compactSandboxNotice: false,
  visionUploads: false,
  uiVersion: "aug3",
  style2023: false,
  context8k: false,
  speed2023: false,
  unlimitedGpt4: false,
  regenerateResponse: false,
  suggestionsBelowReply: false,
  mobileHamburger: false,
};
const KEY = "revival-optional-features";
export function loadOptions(): OptionalFeatures {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "{}");
    const out = { ...DEFAULT_OPTIONS };
    for (const k of Object.keys(DEFAULT_OPTIONS) as (keyof OptionalFeatures)[]) {
      if (typeof raw[k] === typeof DEFAULT_OPTIONS[k])
        (out as Record<string, unknown>)[k] = raw[k];
    }
    if (out.uiVersion !== "aug3" && out.uiVersion !== "aug29")
      out.uiVersion = "aug3";
    return out;
  } catch {
    return { ...DEFAULT_OPTIONS };
  }
}
export function saveOptions(o: OptionalFeatures) {
  localStorage.setItem(KEY, JSON.stringify(o));
}
/** The subset the server acts on; sent with every message request. */
export function serverOptions(o: OptionalFeatures) {
  return {
    verifyExecution: o.verifyExecution,
    adaptiveBudget: o.adaptiveBudget,
    visionUploads: o.visionUploads,
    style2023: o.style2023,
    context8k: o.context8k,
    speed2023: o.speed2023,
    unlimitedGpt4: o.unlimitedGpt4,
  };
}
/** Late-August 2023 renamed Code Interpreter to Advanced Data Analysis. */
export const ciName = (v: UiVersion) =>
  v === "aug29" ? "Advanced Data Analysis" : "Code Interpreter";

type BoolKey = {
  [K in keyof OptionalFeatures]: OptionalFeatures[K] extends boolean ? K : never;
}[keyof OptionalFeatures];
export type OptionItem = {
  key: BoolKey;
  name: string;
  description: string;
};
export const OPTION_GROUPS: { title: string; items: OptionItem[] }[] = [
  {
    title: "Code Interpreter",
    items: [
      {
        key: "verifyExecution",
        name: "Verify that code actually ran",
        description:
          "If a reply links to /mnt/data files that no code produced this turn, the server asks the model once more to really run the code. Missing file links are greyed out with “File not found”.",
      },
      {
        key: "adaptiveBudget",
        name: "Adaptive tool budget",
        description:
          "Size the Python tool budget to each request: 2–4 rounds for a quick calculation, 6–12 for maths problems, several files or reports. A failed run earns extra rounds to fix it. Off: a fixed 5 rounds / 8 calls. Local Docker sandbox only.",
      },
      {
        key: "visionUploads",
        name: "Let the model see uploaded images",
        description:
          "Send uploaded pictures (PNG, JPEG, WebP, GIF) to the model as images, so it can read photographed problems, screenshots and charts directly. July 2023 Code Interpreter could not see images and could only try OCR. Up to 4 images per message; uses more API credit.",
      },
      {
        key: "compactSandboxNotice",
        name: "Compact sandbox notice",
        description:
          "Show the “Code interpreter is unavailable” notice as a single line with the start command under Details, and only in new chats.",
      },
    ],
  },
  {
    title: "2023 model behaviour",
    items: [
      {
        key: "style2023",
        name: "2023 answer style",
        description:
          "Ask the model for plain, moderate-length prose with fewer headings and lists, closer to GPT-4 in mid-2023. May lower answer quality.",
      },
      {
        key: "context8k",
        name: "2023 context window",
        description:
          "Limit what the model sees to about 8K tokens for GPT-4 (4K for GPT-3.5) and cap replies at 2,048 tokens, so long chats forget early turns and “Continue generating” appears like in 2023.",
      },
      {
        key: "speed2023",
        name: "2023 GPT-4 typing speed",
        description:
          "Stream replies at roughly 12 tokens per second, the pace GPT-4 typed at in 2023. Stop generating still works.",
      },
    ],
  },
  {
    title: "Usage limits",
    items: [
      {
        key: "unlimitedGpt4",
        name: "Unlimited GPT-4 messages",
        description:
          "Send as many GPT-4 messages as you like: no “50 messages every 3 hours” cap and no 200-message limit per chat. The model menu stops showing the cap. Long chats use more API credit.",
      },
    ],
  },
  {
    title: "Interface details",
    items: [
      {
        key: "regenerateResponse",
        name: "“Regenerate response” label",
        description: "Use the July 2023 button label. The August 2023 build says “Regenerate”.",
      },
      {
        key: "suggestionsBelowReply",
        name: "Suggested replies under the reply",
        description: "Show suggested replies at the end of the conversation, scrolling with it, instead of beside Regenerate.",
      },
      {
        key: "mobileHamburger",
        name: "Mobile menu icon",
        description: "Use a ☰ menu icon in the narrow-screen header instead of the sidebar icon.",
      },
    ],
  },
];
