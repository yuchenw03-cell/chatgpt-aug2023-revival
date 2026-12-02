import { useEffect, useRef, useState } from "react";

/**
 * Motion helpers for the July/August 2023 reconstruction.
 *
 * Durations and easings follow the 2023-07-07 production bundle (Tailwind
 * defaults plus Headless UI / Radix transitions). Every helper honours
 * `prefers-reduced-motion`, so reduced-motion users get instant state changes.
 */
export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export type PresenceState = "open" | "closing";

/**
 * Keeps an element mounted while its exit animation plays.
 * React would otherwise unmount it immediately when `open` turns false.
 */
export function usePresence(open: boolean, exitMs: number) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (prefersReducedMotion()) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), exitMs);
    return () => window.clearTimeout(timer);
  }, [open, exitMs]);
  return {
    mounted: open || mounted,
    state: (open ? "open" : "closing") as PresenceState,
  };
}

/**
 * Types a newly generated conversation title into the sidebar one character
 * at a time. Only titles announced during this page session animate;
 * reloads, renames and reduced-motion users see the full text immediately.
 */
export function useTypewriter(text: string, active: boolean, msPerChar = 35) {
  const [shown, setShown] = useState(active ? "" : text);
  const target = useRef(text);
  useEffect(() => {
    target.current = text;
    if (!active || prefersReducedMotion()) {
      setShown(text);
      return;
    }
    setShown("");
    let i = 0;
    const timer = window.setInterval(() => {
      i += 1;
      setShown(target.current.slice(0, i));
      if (i >= target.current.length) window.clearInterval(timer);
    }, msPerChar);
    return () => window.clearInterval(timer);
  }, [text, active, msPerChar]);
  return shown;
}
