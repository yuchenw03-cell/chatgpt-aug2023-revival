import React, { useState, isValidElement } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { Copy, Check } from "lucide-react";
import type { Artifact } from "../shared/types.ts";
import { prepareHistoricalMath } from "./math-delimiters";
import "katex/dist/katex.min.css";
import "highlight.js/styles/atom-one-dark.css";
import { tx } from "./i18n";
function textOf(node: React.ReactNode): string {
  if (typeof node === "string") return node;
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: React.ReactNode }>(node))
    return textOf(node.props.children);
  return "";
}
export function Code({ children }: { children?: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  const el = React.Children.toArray(children)[0];
  const language = isValidElement<{ className?: string }>(el)
    ? el.props.className?.match(/language-([\w-]+)/)?.[1] || "text"
    : "text";
  return (
    <div className="code-block">
      <div className="code-title">
        <span>{language}</span>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(textOf(children));
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}{" "}
          {copied ? tx("Copied!") : tx("Copy code")}
        </button>
      </div>
      <pre>{children}</pre>
    </div>
  );
}
/** Sandbox references: `sandbox:/mnt/data/x`, `sandbox:x` or a bare `/mnt/data/x`. */
const MISSING_FILE = "missing-file:";
export const isSandboxUrl = (url: string) =>
  url.startsWith("sandbox:") || url.startsWith("/mnt/data/");

export function Markdown({
  text,
  artifacts = [],
  inlineImageIds = [],
  streaming = false,
  markMissing = true,
}: {
  /** Strike through sandbox links no code produced (off on shared pages). */
  markMissing?: boolean;
  text: string;
  artifacts?: Artifact[];
  /** Images already rendered from tool output; not repeated inside the text. */
  inlineImageIds?: string[];
  /** Adds the July 2023 `.result-streaming` trailing cursor. */
  streaming?: boolean;
}) {
  const historicalMath = prepareHistoricalMath(text);
  const resolve = (url: string) => {
    if (isSandboxUrl(url)) {
      let name: string;
      try {
        name = decodeURIComponent(url.split("/").at(-1) || "");
      } catch {
        return "";
      }
      const f = artifacts.find((a) => a.name === name);
      return f ? `/api/files/${f.id}` : "";
    }
    return url;
  };
  return (
    <div className={"markdown" + (streaming ? " result-streaming" : "")}>
      <ReactMarkdown
        urlTransform={(url) =>
          isSandboxUrl(url)
            ? resolve(url) || MISSING_FILE + url
            : defaultUrlTransform(url)
        }
        remarkPlugins={[remarkGfm, remarkMath, historicalMath.remarkPlugin]}
        rehypePlugins={[
          [rehypeKatex, { strict: false, trust: false }],
          rehypeHighlight,
        ]}
        components={{
          pre: Code,
          a: ({ href, children }) => {
            // No code produced this sandbox file: show it as missing instead
            // of plain text, so a claimed download can't pass unnoticed.
            // While streaming, hosted files may still be on their way.
            const unresolved = (href || "").startsWith(MISSING_FILE);
            const missing = unresolved && !streaming && markMissing;
            const url = unresolved ? "" : resolve(href || "");
            return url ? (
              <a
                href={url}
                target={url.startsWith("/api/") ? undefined : "_blank"}
                rel="noreferrer"
              >
                {children}
              </a>
            ) : missing ? (
              <span className="missing-file" title={tx("File not found")}>
                {children}
              </span>
            ) : unresolved && !markMissing ? (
              // Shared chats (August 2023 SandboxDownload.downloadUnavailable).
              <span
                className="shared-download"
                title={tx("File download not supported in a shared chat")}
              >
                {children}
              </span>
            ) : (
              <span>{children}</span>
            );
          },
          img: ({ src, alt }) => {
            if (String(src || "").startsWith(MISSING_FILE))
              return streaming || !markMissing ? null : (
                <span className="missing-file" title={tx("File not found")}>
                  [{alt || "image"}]
                </span>
              );
            const url = resolve(String(src || ""));
            const id = url.startsWith("/api/files/")
              ? url.slice("/api/files/".length)
              : "";
            // July 2023 showed plots once, from the Python output; a Markdown
            // embed of the same file inside the answer is not repeated.
            if (id && inlineImageIds.includes(id)) return null;
            return url.startsWith("/api/files/") ? (
              <img src={url + "?inline=1"} alt={alt || tx("Generated image")} />
            ) : (
              <span className="muted">
                {tx("[External image omitted:")}{" "}{alt || "image"}]
              </span>
            );
          },
        }}
      >
        {historicalMath.markdown}
      </ReactMarkdown>
    </div>
  );
}
