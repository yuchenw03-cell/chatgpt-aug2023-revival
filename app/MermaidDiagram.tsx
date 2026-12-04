import { useEffect, useState } from "react";
import { Markdown } from "./FormattedText";
import { tx } from "./i18n";

/**
 * Diagrams plugin: Mermaid source drawn in the browser with the bundled
 * library (loaded on first use). No network and no image model.
 */
type MermaidApi = typeof import("mermaid").default;
let mermaidReady: Promise<MermaidApi> | null = null;
let renderQueue: Promise<unknown> = Promise.resolve();
let counter = 0;

function loadMermaid() {
  mermaidReady ??= import("mermaid").then(({ default: mermaid }) => {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "default",
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      fontFamily:
        'Söhne, ui-sans-serif, system-ui, -apple-system, "Segoe UI", "PingFang SC", "Hiragino Sans", "Microsoft YaHei", sans-serif',
    });
    return mermaid;
  });
  return mermaidReady;
}

/** Mermaid keeps global state, so diagrams are drawn one at a time. */
function renderMermaid(source: string): Promise<string> {
  const job = renderQueue.then(async () => {
    const mermaid = await loadMermaid();
    const id = `revival-mermaid-${++counter}`;
    try {
      return (await mermaid.render(id, source)).svg;
    } finally {
      document.getElementById(id)?.remove();
      document.getElementById("d" + id)?.remove();
    }
  });
  renderQueue = job.catch(() => undefined);
  return job;
}

function fileBase(title: string) {
  return title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 40) || "diagram";
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function svgToPng(svg: string): Promise<Blob> {
  const el = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  const box = (el.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number);
  const width = Math.ceil(box[2] || 800);
  const height = Math.ceil(box[3] || 600);
  el.setAttribute("width", String(width));
  el.setAttribute("height", String(height));
  el.removeAttribute("style");
  const img = new Image();
  img.src =
    "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(el));
  await img.decode();
  const scale = Math.min(2, 4096 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG export failed"))), "image/png")
  );
}

export function MermaidDiagram({ title, source }: { title: string; source: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);

  useEffect(() => {
    let alive = true;
    setSvg(null);
    setError(null);
    renderMermaid(source).then(
      (out) => alive && setSvg(out),
      (e) => alive && setError(String((e as Error)?.message || e).split("\n")[0].slice(0, 300))
    );
    return () => {
      alive = false;
    };
  }, [source]);

  const code = "```mermaid\n" + source + "\n```";
  if (error) {
    return (
      <div className="mermaid-diagram failed" role="group" aria-label={title}>
        <div className="mermaid-error" role="status">
          {tx("This diagram could not be drawn")}: {error}
        </div>
        <Markdown text={code} />
      </div>
    );
  }
  return (
    <div className="mermaid-diagram" role="group" aria-label={title}>
      <div className="inline-plot mermaid-canvas" aria-busy={!svg}>
        {svg ? (
          <div role="img" aria-label={title} dangerouslySetInnerHTML={{ __html: svg }} />
        ) : (
          <div className="mermaid-loading">{tx("Drawing diagram…")}</div>
        )}
      </div>
      <div className="plugin-image-caption mermaid-actions">
        <span>{tx("Drawn locally")}</span>
        {svg && (
          <>
            <button
              type="button"
              onClick={() => download(new Blob([svg], { type: "image/svg+xml" }), fileBase(title) + ".svg")}
            >
              SVG
            </button>
            <button
              type="button"
              onClick={() =>
                svgToPng(svg).then(
                  (b) => download(b, fileBase(title) + ".png"),
                  () => download(new Blob([svg], { type: "image/svg+xml" }), fileBase(title) + ".svg")
                )
              }
            >
              PNG
            </button>
          </>
        )}
        <button type="button" aria-expanded={showSource} onClick={() => setShowSource((v) => !v)}>
          {showSource ? tx("Hide source") : tx("Show source")}
        </button>
      </div>
      {showSource && <Markdown text={code} />}
    </div>
  );
}
