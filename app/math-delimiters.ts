import { unified, type Plugin } from "unified";
import remarkParse from "remark-parse";

const parser = unified().use(remarkParse);
type Node = {
  type: string;
  value?: string;
  data?: Record<string, unknown>;
  position?: { start: { offset?: number }; end: { offset?: number } };
  children?: Node[];
};
const protectedTypes = new Set([
  "code",
  "inlineCode",
  "html",
  "link",
  "image",
  "definition",
  "linkReference",
  "imageReference",
]);

function escaped(text: string, index: number) {
  let slashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i--) slashes++;
  return slashes % 2 === 1;
}
// Do not translate to dollars: a new $ delimiter could pair with a price like
// $20. Source offsets protect code and URLs before Markdown consumes escapes.
export function prepareHistoricalMath(text: string) {
  let prefix = "\uE000REVIVAL_MATH_";
  while (text.includes(prefix)) prefix += "_";
  const expressions = new Map<string, { value: string; display: boolean }>();
  const convert = (source: string) => {
    let result = "";
    for (let i = 0; i < source.length; i++) {
      const open = source[i + 1];
      if (
        source[i] !== "\\" ||
        (open !== "(" && open !== "[") ||
        escaped(source, i)
      ) {
        result += source[i];
        continue;
      }
      const close = open === "(" ? ")" : "]";
      let end = i + 2;
      while (
        end < source.length &&
        !(
          source[end] === "\\" &&
          source[end + 1] === close &&
          !escaped(source, end)
        )
      )
        end++;
      const value = source.slice(i + 2, end);
      if (end >= source.length || !value.trim()) {
        result += source[i];
        continue;
      }
      const token = prefix + expressions.size + "\uE001";
      expressions.set(token, { value, display: open === "[" });
      result += token;
      i = end + 1;
    }
    return result;
  };
  let markdown = text;
  if (text.includes("\\(") || text.includes("\\[")) {
    const ranges: [number, number][] = [];
    const collect = (node: Node) => {
      if (protectedTypes.has(node.type)) {
        const start = node.position?.start.offset,
          end = node.position?.end.offset;
        if (start !== undefined && end !== undefined) ranges.push([start, end]);
        return;
      }
      node.children?.forEach(collect);
    };
    collect(parser.parse(text) as Node);
    let offset = 0;
    markdown = "";
    for (const [start, end] of ranges.sort((a, b) => a[0] - b[0])) {
      markdown += convert(text.slice(offset, start)) + text.slice(start, end);
      offset = end;
    }
    markdown += convert(text.slice(offset));
  }
  const remarkPlugin: Plugin = () => (tree) => {
    const pattern = new RegExp(prefix + "\\d+\uE001", "g");
    const visit = (node: Node) => {
      if (!node.children) return;
      node.children = node.children.flatMap((child) => {
        if (child.type !== "text" || !child.value) {
          visit(child);
          return [child];
        }
        const parts: Node[] = [];
        let offset = 0;
        for (const match of child.value.matchAll(pattern)) {
          const expression = expressions.get(match[0]);
          if (!expression) continue;
          if (match.index! > offset)
            parts.push({
              type: "text",
              value: child.value.slice(offset, match.index),
            });
          parts.push({
            type: "revivalMath",
            value: expression.value,
            data: {
              hName: "span",
              hProperties: {
                className: [
                  expression.display ? "math-display" : "math-inline",
                ],
              },
              hChildren: [{ type: "text", value: expression.value }],
            },
          });
          offset = match.index! + match[0].length;
        }
        if (!offset) return [child];
        if (offset < child.value.length)
          parts.push({ type: "text", value: child.value.slice(offset) });
        return parts;
      });
    };
    visit(tree as Node);
  };
  return { markdown, remarkPlugin };
}
