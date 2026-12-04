// TEST ONLY. This server emits synthetic Responses API protocol events.
// It never runs Python and is never imported by the application.
import { createServer, type ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
export function fixtureProvider({
  rejectPreviousResponseId = false,
  omitAnnotations = false,
  rejectEmptyToolsWithToolOutputs = false,
}: {
  rejectPreviousResponseId?: boolean;
  omitAnnotations?: boolean;
  rejectEmptyToolsWithToolOutputs?: boolean;
} = {}) {
  const requests: { url: string; body: any }[] = [];
  let expired = false;
  let turns = 0;
  const responseModes = new Map<string, string>();
  const csv = Buffer.from(
    "TEST FIXTURE ONLY — not Python execution\nvalue\n4\n"
  );
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.from(c));
    const raw = Buffer.concat(chunks);
    let body: any;
    try {
      body = JSON.parse(raw.toString());
    } catch {
      body = raw.toString();
    }
    const url = new URL(req.url || "/", "http://127.0.0.1").pathname;
    requests.push({ url, body });
    const json = (value: unknown) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(value));
    };
    if (
      url === "/v1/responses" &&
      rejectPreviousResponseId &&
      body.previous_response_id
    ) {
      res.statusCode = 400;
      return json({
        error: {
          code: "RESPONSES_FEATURE_NOT_SUPPORTED",
          message: "previous_response_id is unsupported by this fixture",
        },
      });
    }
    if (
      url === "/v1/responses" &&
      rejectEmptyToolsWithToolOutputs &&
      (!Array.isArray(body.tools) || body.tools.length === 0) &&
      (body.input?.some((i: any) => i.type === "function_call_output") ||
        body.previous_response_id)
    ) {
      res.statusCode = 400;
      return json({
        error: {
          code: "TOOLS_REQUIRED_FOR_TOOL_HISTORY",
          message: "tools must be provided when tool outputs exist in history",
        },
      });
    }
    // Simulates a text-only model: image input with this marker is refused.
    if (
      url === "/v1/responses" &&
      JSON.stringify(body.input || "").includes("TEST_REJECT_IMAGES") &&
      JSON.stringify(body.input || "").includes('"input_image"')
    ) {
      res.statusCode = 400;
      return json({
        error: { message: "This model does not support image input" },
      });
    }
    // Image model (Image Generator plugin): a 1×1 PNG, or a refusal on request.
    if (url === "/v1/images/generations") {
      if (String(body.prompt || "").includes("SQUARE_ONLY") && body.size !== "1024x1024") {
        res.statusCode = 400;
        return json({ error: { message: "size not supported (fixture)" } });
      }
      if (String(body.prompt || "").includes("FAIL_IMAGE")) {
        res.statusCode = 400;
        return json({ error: { message: "image model unavailable (fixture)" } });
      }
      return json({
        created: 1,
        data: [
          {
            b64_json:
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
          },
        ],
      });
    }
    if (req.method === "DELETE") return json({ deleted: true });
    if (url === "/v1/tools/search") {
      if (!req.headers.authorization?.startsWith("Bearer sk-")) {
        res.statusCode = 401;
        return json({ error: { message: "Missing Bearer DeepSeek key" } });
      }
      return json({
        results: [
          {
            rerank_score: 2.64,
            title: "TEST FIXTURE DeepSeek Search Result",
            url: "https://example.org/deepseek-search-fixture",
            snippet: "Synthetic DeepSeek search snippet for " + body.query,
            summary: "Detailed synthetic summary from DeepSeek Search API.",
            content: body.need_content ? "Full fixture page markdown" : "",
          },
          {
            rerank_score: 2.11,
            title: "Secondary Fixture Web Reference",
            url: "https://example.org/reference-2",
            snippet: "Second ranked web result snippet.",
            summary: "Secondary summary.",
            content: "",
          },
        ],
      });
    }
    if (url === "/v1/tools/fetch") {
      if (!req.headers.authorization?.startsWith("Bearer sk-")) {
        res.statusCode = 401;
        return json({ error: { message: "Missing Bearer DeepSeek key" } });
      }
      return json({
        title: "Fetched Fixture Page",
        content: "# Fixture Markdown\n\nFetched content for " + body.url,
      });
    }
    if (url === "/v1/files")
      return json({
        id: "file_" + randomUUID(),
        object: "file",
        bytes: raw.length,
        filename: "fixture.csv",
        purpose: "user_data",
      });
    if (url.endsWith("/content")) {
      res.setHeader("Content-Type", "text/csv");
      return res.end(csv);
    }
    if (url.match(/\/containers\/[^/]+\/files\/[^/]+$/))
      return json({
        id: "cfile_fixture",
        bytes: csv.length,
        path: "/mnt/data/fixture.csv",
        source: "assistant",
      });
    if (url.match(/\/containers\/[^/]+\/files$/))
      return json(
        req.method === "POST"
          ? { id: "cfile_uploaded" }
          : {
              object: "list",
              data: [
                {
                  id: "cfile_fixture",
                  bytes: csv.length,
                  path: "/mnt/data/fixture.csv",
                  source: "assistant",
                },
              ],
              has_more: false,
            }
      );
    if (url.match(/\/containers\/[^/]+$/))
      return json({
        id: url.split("/").at(-1),
        status: expired ? "expired" : "running",
      });
    if (url === "/v1/responses") {
      turns++;
      // Non-streaming "suggested replies" request (generateSuggestions).
      if (!body.stream && String(body.instructions || "").startsWith("Suggest"))
        return json({
          id: "resp_" + randomUUID(),
          object: "response",
          status: "completed",
          output: [
            {
              type: "message",
              id: "msg_" + randomUUID(),
              role: "assistant",
              status: "completed",
              content: [
                {
                  type: "output_text",
                  annotations: [],
                  text: '["Show it as a chart", "Explain the method", "Show it as a chart"]',
                },
              ],
            },
          ],
        });
      const id = "resp_" + randomUUID(),
        container =
          typeof body.tools?.[0]?.container === "string"
            ? body.tools[0].container
            : "cn_" + randomUUID();
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      let sequence = 0;
      const send = (type: string, data: object) => {
        if (!res.destroyed)
          res.write(
            `event: ${type}\ndata: ${JSON.stringify({
              type,
              sequence_number: sequence++,
              ...data,
            })}\n\n`
          );
      };
      send("response.created", { response: { id, status: "in_progress" } });
      if (
        String(
          body.input
            ?.filter(
              (i: any) =>
                i.role === "user" &&
                !String(i.content).startsWith("Available uploaded files:")
            )
            .at(-1)?.content
        ).includes("SLOW_FIXTURE")
      ) {
        const t = setTimeout(() => {
          if (!res.destroyed) res.end();
        }, 10000);
        res.on("close", () => clearTimeout(t));
        return;
      }
      const output: any[] = [];
      if (body.tools?.[0]?.type === "code_interpreter") {
        const item = {
          id: "ci_" + randomUUID(),
          type: "code_interpreter_call",
          code: "# TEST FIXTURE ONLY — no Python executed\nprint(2 + 2)",
          status: "completed",
          container_id: container,
          outputs: [{ type: "logs", logs: "TEST FIXTURE ONLY: 4" }],
        };
        send("response.output_item.added", {
          output_index: 0,
          item: { ...item, status: "in_progress", code: "" },
        });
        send("response.code_interpreter_call_code.delta", {
          item_id: item.id,
          output_index: 0,
          delta: item.code,
        });
        send("response.output_item.done", { output_index: 0, item });
        output.push(item);
      }
      const userText = String(
        body.input
          ?.filter(
            (i: any) =>
              i.role === "user" &&
              !String(i.content).startsWith("Available uploaded files:")
          )
          .at(-1)?.content || ""
      );
      const inheritedMode = body.previous_response_id
        ? responseModes.get(body.previous_response_id) || ""
        : "";
      const activeMode = userText.includes("LOOP_TOOL_FIXTURE")
        ? "loop"
        : userText.includes("PARALLEL_TOOL_FIXTURE")
        ? "parallel"
        : inheritedMode;
      if (activeMode) responseModes.set(id, activeMode);
      const hasFunctionTool =
        body.tools?.[0]?.type === "function" && body.tool_choice !== "none";
      const hasToolOutput = body.input?.some(
        (i: any) => i.type === "function_call_output"
      );
      if (hasFunctionTool && activeMode === "loop") {
        const fnName = body.tools[0].name;
        output.push({
          id: "fc_" + randomUUID(),
          type: "function_call",
          call_id: "call_loop_" + turns,
          name: fnName,
          arguments: '{"value":2,"from":"km","to":"m"}',
          status: "completed",
        });
      } else if (hasFunctionTool && activeMode === "parallel" && !hasToolOutput) {
        const fnName = body.tools[0].name;
        for (let k = 1; k <= 4; k++) {
          output.push({
            id: "fc_" + randomUUID(),
            type: "function_call",
            call_id: `call_par_${turns}_${k}`,
            name: fnName,
            arguments: JSON.stringify({ value: k, from: "km", to: "m" }),
            status: "completed",
          });
        }
      } else if (hasFunctionTool && !hasToolOutput) {
        const fnName = body.tools[0].name;
        output.push({
          id: "fc_" + randomUUID(),
          type: "function_call",
          call_id: "call_fixture",
          name: fnName,
          arguments:
            fnName === "diagram_maker"
              ? JSON.stringify({
                  title: "Flow",
                  // "MERMAID:<source>" in the message picks the diagram (UI checks).
                  mermaid: userText.includes("MERMAID:")
                    ? userText.split("MERMAID:")[1].trim()
                    : "flowchart LR\n  A --> B",
                })
              : fnName === "generate_image"
              ? JSON.stringify({
                  prompt: userText.includes("SQUARE_ONLY") ? "SQUARE_ONLY cat" : "A watercolour cat",
                  shape: "landscape",
                })
              : fnName === "qr_code"
              ? '{"text":"https://example.com/menu","label":"menu"}'
              : fnName === "world_time"
              ? '{"timezone":"UTC"}'
              : fnName === "internet_search"
              ? '{"query":"DeepSeek Search API 2026","count":2}'
              : '{"value":1,"from":"km","to":"m"}',
          status: "completed",
        });
      } else {
        const text =
          activeMode === "loop" || activeMode === "parallel"
            ? "DIRECT SYNTHESIS REPORT: Tool access was paused cleanly after reaching the budget, and all gathered conversion results (2000 m / 1000 m) have been summarized directly."
            : "TEST FIXTURE ONLY — this is not a model response or Python execution.\n\n**Markdown** and \\(x^2\\). Display: \\[\\frac{1}{2}\\]. Price: $20.\n\n```python\nprint(2 + 2)\n# Literal \\(code\\) stays code\n```\n\n<script>window.fixtureXSS = true</script>";
        // A long answer that keeps streaming: 10 deltas over ~3 s.
        if (userText.includes("SLOW_STREAM_FIXTURE")) {
          for (let k = 0; k < 10; k++) {
            await new Promise((r) => setTimeout(r, 300));
            send("response.output_text.delta", {
              item_id: "msg_fixture",
              content_index: 0,
              output_index: output.length,
              delta: "",
            });
          }
        }
        send("response.output_text.delta", {
          item_id: "msg_fixture",
          content_index: 0,
          output_index: output.length,
          delta: text,
        });
        output.push({
          id: "msg_fixture",
          type: "message",
          role: "assistant",
          status: "completed",
          content: [
            {
              type: "output_text",
              text,
              annotations: omitAnnotations
                ? undefined
                : body.tools?.[0]?.type === "code_interpreter"
                ? [
                    {
                      type: "container_file_citation",
                      container_id: container,
                      file_id: "cfile_fixture",
                      filename: "fixture.csv",
                      start_index: 0,
                      end_index: 0,
                    },
                  ]
                : [],
            },
          ],
        });
      }
      send("response.completed", {
        response: {
          id,
          object: "response",
          created_at: Date.now() / 1000,
          status: "completed",
          output,
        },
      });
      res.end();
      return;
    }
    res.statusCode = 404;
    json({ error: { message: "Fixture endpoint not found" } });
  });
  return {
    server,
    requests,
    setExpired: (value: boolean) => {
      expired = value;
    },
    get turns() {
      return turns;
    },
  };
}
if (process.argv[1]?.endsWith("fixture-provider.ts")) {
  fixtureProvider().server.listen(3185, "127.0.0.1", () =>
    console.log("TEST FIXTURE ONLY on 3185; no Python or model calls")
  );
}
