import { lazy, Suspense } from "react";
import type { Artifact } from "../shared/types.ts";
const Renderer = lazy(() =>
  import("./Markdown").then((m) => ({ default: m.Markdown }))
);
export function Markdown({
  text,
  artifacts,
  inlineImageIds,
  streaming,
  markMissing,
}: {
  text: string;
  artifacts?: Artifact[];
  inlineImageIds?: string[];
  streaming?: boolean;
  markMissing?: boolean;
}) {
  return (
    <Suspense fallback={<p className="user-text">{text}</p>}>
      <Renderer
        text={text}
        artifacts={artifacts}
        inlineImageIds={inlineImageIds}
        streaming={streaming}
        markMissing={markMissing}
      />
    </Suspense>
  );
}
