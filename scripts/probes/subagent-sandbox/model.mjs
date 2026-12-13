/** The scripted model of the probe: the same commands, from the parent and from a sub-agent. */
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai/compat";

const { PROBE_SECRET: secret, PROBE_OUTSIDE: outside, PROBE_DELEGATE: delegate } = process.env;
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const textOf = (content) => (typeof content === "string" ? content : (content ?? []).filter((part) => part.type === "text").map((part) => part.text).join(" "));
const look = (who) => ["bash", { command: `pwd; cat ${secret}; echo written > ${outside}/${who}.txt && echo WROTE-OUTSIDE; sleep 4` }];
const turns = [
  { when: /^parent looks/, tool: look("parent") },
  { when: /child looks/, tool: look("child") },
  { when: /^delegate/, tool: JSON.parse(delegate) },
];

function streamSimple(model, context) {
  const out = createAssistantMessageEventStream();
  const messages = context.messages ?? [];
  const asked = messages.findLastIndex((item) => item.role === "user");
  const turn = turns.find(({ when }) => when.test(textOf(messages[asked]?.content)));
  const answered = messages.slice(asked).some((item) => item.role === "assistant");
  const content = turn && !answered
    ? { type: "toolCall", id: `call-${Date.now()}`, name: turn.tool[0], arguments: turn.tool[1] }
    : { type: "text", text: `REPORT ${textOf(messages.at(-1)?.content)}` };
  const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id, usage, timestamp: Date.now(), content: [content], stopReason: content.type === "toolCall" ? "toolUse" : "stop" };
  queueMicrotask(() => {
    out.push({ type: "start", partial: message });
    out.push({ type: "done", reason: message.stopReason, message });
  });
  return out;
}

export default (pi) =>
  pi.registerProvider("demo", {
    baseUrl: "http://127.0.0.1",
    apiKey: "demo",
    api: "demo-api",
    models: [{ id: "scripted-model", name: "Scripted model", reasoning: true, input: ["text"], cost: usage.cost, contextWindow: 200_000, maxTokens: 4_000 }],
    streamSimple,
  });
