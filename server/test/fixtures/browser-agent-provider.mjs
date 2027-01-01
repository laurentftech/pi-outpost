/**
 * An agent that does on a page what the prompt says: `DO` and a JSON array of `[tool, args]`, one call
 * per round trip. A step's `ref` may be `@` and a text: the reference the last page gave to it.
 * It ends with `done:` and what the last tool answered.
 *
 * BROWSER_AGENT_LOG: a file given, at each request, all the texts the model was sent.
 */
import { createRequire } from "node:module";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai/compat";
import { promptOf, toolsOf } from "./transcriptContext.mjs";

const require = createRequire(import.meta.url);
const textOf = ({ content }) => (typeof content === "string" ? content : (content ?? []).map((part) => part.text ?? `[${part.type}]`).join("\n"));

function stream(model, context) {
  const messages = context.messages ?? [];
  const texts = messages.map((item) => ({ role: item.role, text: textOf(item) }));
  // Without tools it is not the agent that asks: a title, say.
  if (process.env.BROWSER_AGENT_LOG && toolsOf(context).length > 0) require("node:fs").writeFileSync(process.env.BROWSER_AGENT_LOG, JSON.stringify({ prompt: promptOf(context), texts, tools: toolsOf(context).map((tool) => tool.name) }));
  const asked = texts.findLastIndex((item) => item.role === "user" && item.text.startsWith("DO "));
  const steps = asked < 0 ? [] : JSON.parse(texts[asked].text.slice(3));
  const results = texts.filter((item, index) => index > asked && item.role === "toolResult");
  const refIn = (wanted) => {
    for (const { text } of texts.toReversed()) {
      const line = text.split("\n").find((candidate) => candidate.includes(wanted) && /\[e\d+\]$/.test(candidate));
      if (line) return /\[(e\d+)\]$/.exec(line)[1];
    }
    return wanted;
  };
  const named = (value) => {
    if (Array.isArray(value)) return value.map(named);
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, key === "ref" && String(inner).startsWith("@") ? refIn(inner.slice(1)) : named(inner)]));
  };
  const step = steps[results.length];
  const content = step ? [{ type: "toolCall", id: `browser-${Date.now()}`, name: step[0], arguments: named(step[1]) }] : [{ type: "text", text: `done: ${results.at(-1)?.text ?? "nothing asked"}` }];
  const stopReason = step ? "toolUse" : "stop";
  const partial = {
    role: "assistant", content, api: model.api, provider: model.provider, model: model.id, stopReason, timestamp: Date.now(),
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  };
  const out = createAssistantMessageEventStream();
  queueMicrotask(() => {
    out.push({ type: "start", partial });
    if (step) {
      out.push({ type: "toolcall_start", contentIndex: 0, partial });
      out.push({ type: "toolcall_end", contentIndex: 0, toolCall: content[0], partial });
    } else {
      out.push({ type: "text_start", contentIndex: 0, partial });
      out.push({ type: "text_end", contentIndex: 0, content: content[0].text, partial });
    }
    out.push({ type: "done", reason: stopReason, message: partial });
  });
  return out;
}

export default function (pi) {
  const model = (id, input) => ({ id, name: id, reasoning: false, input, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 100_000, maxTokens: 4_000 });
  pi.registerProvider("browser-agent", {
    baseUrl: "http://127.0.0.1",
    apiKey: "test",
    api: "browser-agent-api",
    models: [model("sees", ["text", "image"]), model("reads", ["text"])],
    streamSimple: stream,
  });
}
