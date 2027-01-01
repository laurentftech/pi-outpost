/**
 * An agent that calls every tool the server gives it, once for each of its arguments that names a file,
 * with EVERY_PATH_NAMED and an extension there. The tools are the session's own, so a new one is tried
 * too. Each call is appended to EVERY_PATH_LOG: `{ tool, argument, text }`.
 */
import { createRequire } from "node:module";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai/compat";

const require = createRequire(import.meta.url);
const EXTENSIONS = ["", ".md", ".pdf", ".docx", ".xlsx", ".pptx", ".eml", ".json", ".drawio", ".bpmn", ".poster.html", ".png"];
const NAMES_A_FILE = /path|target|template|file|document|original|revised|before|after|^root$|director|folder|output|picture|image/i;
/** They wait for the user, or run what they are given. */
const LEFT_OUT = /^(bash|powershell|ask_.*|question.*|btw)$/;

/** The smallest value a schema accepts, and where in it a file is named. */
function sample(schema, key, at, places) {
  const one = schema.anyOf?.[0] ?? schema.oneOf?.[0];
  if (one && !schema.type) return sample(one, key, at, places);
  if (schema.const !== undefined) return schema.const;
  if (schema.enum) return schema.enum[0];
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  if (type === "object") return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([name, inner]) => [name, sample(inner, name, [...at, name], places)]));
  if (type === "array") return [sample(schema.items ?? { type: "string" }, key, [...at, 0], places)];
  if (type === "number" || type === "integer") return schema.minimum ?? 1;
  if (type === "boolean") return false;
  if (NAMES_A_FILE.test(key)) places.push(at);
  return NAMES_A_FILE.test(key) ? "dir/a.txt" : "x";
}

function callsOf(tools) {
  const calls = [];
  for (const { name, parameters } of tools) {
    if (LEFT_OUT.test(name)) continue;
    const places = [];
    const args = sample({ type: "object", ...parameters }, "", [], places);
    for (const place of places) {
      for (const extension of EXTENSIONS) {
        const own = structuredClone(args);
        // What only some tools take: alone, the argument is enough for the others.
        const required = new Set([...(parameters.required ?? []), place[0]]);
        // An Office tool that writes stops at once without a place to write to.
        const written = /^(docx|pptx)_(create|update|restyle|compare)$/.exec(name)?.[1];
        for (const key of Object.keys(own)) {
          if (written && /^(output_path|template_path|original|revised)$/.test(key)) own[key] = `dir/b.${written}`;
          else if (key === "overwrite") own[key] = true;
          else if (!required.has(key)) delete own[key];
        }
        let holder = own;
        for (const step of place.slice(0, -1)) holder = holder[step];
        holder[place.at(-1)] = `${process.env.EVERY_PATH_NAMED}${extension}`;
        calls.push({ tool: name, argument: place.join("."), args: own });
      }
    }
  }
  return calls;
}

export default function (pi) {
  let calls;
  const stream = (model, context) => {
    calls ??= callsOf(pi.getAllTools());
    const messages = context.messages ?? [];
    const last = messages.at(-1);
    const done = messages.filter((item) => item.role === "toolResult").length;
    if (last?.role === "toolResult") {
      const { tool, argument } = calls[done - 1];
      const text = (last.content ?? []).map((part) => part.text ?? "").join("");
      require("node:fs").appendFileSync(process.env.EVERY_PATH_LOG, `${JSON.stringify({ tool, argument, text: text.slice(0, 300) })}\n`);
    }
    const next = messages.some((item) => item.role === "user" && JSON.stringify(item.content).includes("go")) ? calls[done] : undefined;
    const content = next ? [{ type: "toolCall", id: `every-${done}`, name: next.tool, arguments: next.args }] : [{ type: "text", text: "done" }];
    const stopReason = next ? "toolUse" : "stop";
    const message = {
      role: "assistant", content, api: model.api, provider: model.provider, model: model.id, stopReason, timestamp: Date.now(),
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    };
    const out = createAssistantMessageEventStream();
    queueMicrotask(() => {
      out.push({ type: "start", partial: message });
      out.push({ type: next ? "toolcall_start" : "text_start", contentIndex: 0, partial: message });
      out.push(next ? { type: "toolcall_end", contentIndex: 0, toolCall: content[0], partial: message } : { type: "text_end", contentIndex: 0, content: "done", partial: message });
      out.push({ type: "done", reason: stopReason, message });
    });
    return out;
  };
  pi.registerProvider("every-path", {
    baseUrl: "http://127.0.0.1", apiKey: "test", api: "every-path-api",
    models: [{ id: "every-path", name: "every-path", reasoning: false, input: ["text", "image"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 10_000_000, maxTokens: 4_000 }],
    streamSimple: stream,
  });
}
