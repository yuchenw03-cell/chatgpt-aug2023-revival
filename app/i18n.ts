/**
 * Interface language: English (source text), 简体中文 and 日本語.
 * Keys are the English strings; a missing translation falls back to English.
 * The choice is stored per browser ("auto" follows the browser language).
 */
import { useSyncExternalStore } from "react";
import { zh } from "./locales/zh";
import { ja } from "./locales/ja";

export type Lang = "en" | "zh" | "ja";
export type LangSetting = Lang | "auto";
const KEY = "revival-language";
export const LANGUAGE_NAMES: Record<LangSetting, string> = {
  auto: "Auto-detect",
  en: "English",
  zh: "简体中文",
  ja: "日本語",
};

function detect(): Lang {
  const langs =
    typeof navigator === "undefined"
      ? []
      : navigator.languages?.length
      ? navigator.languages
      : [navigator.language];
  for (const l of langs) {
    const code = (l || "").toLowerCase();
    if (code.startsWith("zh")) return "zh";
    if (code.startsWith("ja")) return "ja";
    if (code.startsWith("en")) return "en";
  }
  return "en";
}
function readSetting(): LangSetting {
  try {
    const v = localStorage.getItem(KEY);
    return v === "en" || v === "zh" || v === "ja" || v === "auto" ? v : "auto";
  } catch {
    return "auto";
  }
}

let setting: LangSetting = readSetting();
let lang: Lang = setting === "auto" ? detect() : setting;
const listeners = new Set<() => void>();
const HTML_LANG: Record<Lang, string> = { en: "en", zh: "zh-CN", ja: "ja" };
if (typeof document !== "undefined") document.documentElement.lang = HTML_LANG[lang];

export const getLang = () => lang;
export const getLangSetting = () => setting;
export function setLangSetting(next: LangSetting) {
  setting = next;
  lang = next === "auto" ? detect() : next;
  try {
    localStorage.setItem(KEY, next);
  } catch {}
  if (typeof document !== "undefined") document.documentElement.lang = HTML_LANG[lang];
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};
/** Re-renders the caller (and its subtree) when the language changes. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, getLang);
}

const DICTS: Record<Lang, Record<string, string> | undefined> = {
  en: undefined,
  zh,
  ja,
};
/** Translates an English UI string. `{name}` placeholders are filled from vars. */
export function tx(key: string, vars?: Record<string, string | number>): string {
  let s = DICTS[lang]?.[key] ?? key;
  if (vars)
    s = s.replace(/\{(\w+)\}/g, (m, k: string) =>
      k in vars ? String(vars[k]) : m
    );
  return s;
}
/** Date formatting in the interface language. */
export function formatDate(d: Date | number, opts?: Intl.DateTimeFormatOptions) {
  return new Date(d).toLocaleString(HTML_LANG[lang], opts);
}
