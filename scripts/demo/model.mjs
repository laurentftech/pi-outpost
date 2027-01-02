/**
 * The scripted model behind the demos. Only its words and its choice of tools are written in advance:
 * every tool it calls is the real one, and what the tools answer is what the demo shows.
 */
const usage = { input: 8200, output: 640, cacheRead: 0, cacheWrite: 0, totalTokens: 8840, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const textOf = (content) => (typeof content === "string" ? content : (content ?? []).filter((part) => part.type === "text").map((part) => part.text).join(" "));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const streamOf = (turns, createStream) => (model, context) => {
  const out = createStream();
  const messages = context.messages ?? [];
  const asked = messages.findLastIndex((item) => item.role === "user");
  const prompt = textOf(messages[asked]?.content);
  const turn = turns.find(({ when }) => when.test(prompt)) ?? { steps: [{ say: "Ready." }] };
  const step = turn.steps[messages.slice(asked).filter((item) => item.role === "assistant").length] ?? { say: "Done." };
  const { tool } = step;
  const say = typeof step.say === "function" ? step.say(textOf(messages.at(-1).content)) : step.say;
  const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id, usage, timestamp: Date.now(), content: [], stopReason: tool ? "toolUse" : "stop" };
  void (async () => {
    await wait(500);
    out.push({ type: "start", partial: message });
    if (say) {
      const part = { type: "text", text: "" };
      message.content.push(part);
      out.push({ type: "text_start", contentIndex: 0, partial: message });
      for (const delta of say.match(/\S+\s*/g)) {
        part.text += delta;
        out.push({ type: "text_delta", contentIndex: 0, delta, partial: message });
        await wait(say.includes("```") ? 18 : 45);
      }
      out.push({ type: "text_end", contentIndex: 0, content: part.text, partial: message });
    }
    if (tool) {
      const call = { type: "toolCall", id: `call-${Date.now()}`, name: tool[0], arguments: tool[1] };
      const contentIndex = message.content.push(call) - 1;
      out.push({ type: "toolcall_start", contentIndex, partial: message });
      out.push({ type: "toolcall_end", contentIndex, toolCall: call, partial: message });
    }
    out.push({ type: "done", reason: message.stopReason, message });
  })();
  return out;
};

/** The extension that offers the scripted model, given what it does for each prompt. */
export const scriptedModel = (turns) => async (pi) => {
  // Here, where pi provides it: the forum film reads the same files outside pi, for what they say.
  const { createAssistantMessageEventStream } = await import("@earendil-works/pi-ai/compat");
  pi.registerProvider("demo", {
    baseUrl: "http://127.0.0.1",
    apiKey: "demo",
    api: "demo-api",
    models: [{ id: "scripted-model", name: "Scripted model", reasoning: true, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 200_000, maxTokens: 4_000 }],
    streamSimple: streamOf(turns, createAssistantMessageEventStream),
  });
};
