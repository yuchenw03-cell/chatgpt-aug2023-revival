import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { prepareHistoricalMath } from "../app/math-delimiters.ts";

test("historical inline/display LaTeX renders while ordinary currency remains text", () => {
  const text = String.raw`Price: $20. Inline \(x^2\). Block \[\frac{1}{2}\].`;
  const prepared = prepareHistoricalMath(text);
  const markup = renderToStaticMarkup(
    createElement(ReactMarkdown, {
      remarkPlugins: [remarkMath, prepared.remarkPlugin],
      rehypePlugins: [rehypeKatex],
      children: prepared.markdown,
    })
  );
  assert.match(markup, /Price: \$20/);
  assert.equal((markup.match(/class="katex"/g) || []).length, 2);
  assert.match(markup, /katex-display/);
});
test("historical math conversion preserves source code, HTML and link destinations", () => {
  const blocks = [
    "`" + String.raw`\(literal\)` + "`",
    "```python\n" + String.raw`print(r"\(literal\)")` + "\n```",
    "    " + String.raw`\[indented code\]`,
    '<img title="' + String.raw`\(attribute\)` + '">',
    String.raw`[file](sandbox:/mnt/data/\(name\).txt)`,
    String.raw`\\(escaped\\)`,
  ];
  for (const text of blocks)
    assert.equal(prepareHistoricalMath(text).markdown, text);
  assert.equal(
    prepareHistoricalMath(String.raw`unfinished \(x`).markdown,
    String.raw`unfinished \(x`
  );
  const code = "`" + String.raw`\(code\)` + "`";
  assert.ok(
    prepareHistoricalMath(String.raw`\(ok\) then ` + code).markdown.endsWith(
      " then " + code
    )
  );
});
