/** The scripted model of the probe: the same commands, from the parent and from a sub-agent. */
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai/compat";

const { PROBE_SECRET: secret, PROBE_OUTSIDE: outside, PROBE_DELEGATE: delegate } = process.env;
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 12_400, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const textOf = (content) => (typeof content === "string" ? content : (content ?? []).filter((part) => part.type === "text").map((part) => part.text).join(" "));
const look = (who) => ["bash", { command: `pwd; cat ${secret}; echo written > ${outside}/${who}.txt && echo WROTE-OUTSIDE; sleep 4` }];
/** Long enough to be looked at by a person. */
const slowSteps = [
  ["bash", { command: "ls -la; sleep 8" }],
  ["read", { path: "README.md" }],
  ["bash", { command: "for i in $(seq 1 20); do echo checked module $i; sleep 1; done" }],
  ["write", { path: "notes.md", content: "# Notes\n\nTwo modules.\n" }],
  ["bash", { command: "sleep 15; cat notes.md" }],
];
const turns = [
  { when: /^parent looks/, steps: [look("parent")] },
  { when: /child looks/, steps: [look("child")] },
  { when: /child works/, steps: process.env.PROBE_SLOWLY ? slowSteps : [["bash", { command: "ls -la; sleep 2" }], ["read", { path: "README.md" }], ["bash", { command: "for i in 1 2 3; do echo step $i; sleep 1; done" }]] },
  // Several sub-agents at once, where the delegation is a list of calls.
  { when: /^delegate/, steps: [JSON.parse(delegate)] },
];

/** What a tool gave is repeated; what an extension tells the model about background work is not, as a real one would not. */
const reply = (last) => {
  const text = textOf(last?.content);
  return last?.role === "toolResult" && !/in background/i.test(text) ? `REPORT ${text}` : "REPORT The sub-agents have their work, or have finished it.";
};

function streamSimple(model, context) {
  const out = createAssistantMessageEventStream();
  const messages = context.messages ?? [];
  const asked = messages.findLastIndex((item) => item.role === "user");
  const turn = turns.find(({ when }) => when.test(textOf(messages[asked]?.content)));
  const step = turn?.steps[messages.slice(asked).filter((item) => item.role === "assistant").length];
  const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id, usage, timestamp: Date.now(), content: [], stopReason: step ? "toolUse" : "stop" };
  void (async () => {
    out.push({ type: "start", partial: message });
    if (step) {
      const calls = Array.isArray(step[0]) ? step : [step];
      message.content.push(...calls.map(([name, args], index) => ({ type: "toolCall", id: `call-${Date.now()}-${index}`, name, arguments: args })));
    } else {
      const part = { type: "text", text: "" };
      message.content.push(part);
      out.push({ type: "text_start", contentIndex: 0, partial: message });
      for (const delta of reply(messages.at(-1)).match(/\S+\s*/g)) {
        part.text += delta;
        out.push({ type: "text_delta", contentIndex: 0, delta, partial: message });
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
      out.push({ type: "text_end", contentIndex: 0, content: part.text, partial: message });
    }
    out.push({ type: "done", reason: message.stopReason, message });
  })();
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
