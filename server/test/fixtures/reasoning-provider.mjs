/**
 * A model that reasons before it answers: every reply is a thinking block, then a short answer.
 * For what shows the reasoning (the HTML export folds it).
 */
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai/compat";

const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const THINKING = "The user asks which option to take. The first one is simpler and already tested.";
const ANSWER = "Take the first option.";

function stream(model) {
  const out = createAssistantMessageEventStream();
  const message = {
    role: "assistant",
    content: [
      { type: "thinking", thinking: THINKING },
      { type: "text", text: ANSWER },
    ],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage,
    stopReason: "stop",
    timestamp: Date.now(),
  };
  queueMicrotask(() => {
    out.push({ type: "start", partial: message });
    out.push({ type: "thinking_start", contentIndex: 0, partial: message });
    out.push({ type: "thinking_end", contentIndex: 0, content: THINKING, partial: message });
    out.push({ type: "text_start", contentIndex: 1, partial: message });
    out.push({ type: "text_end", contentIndex: 1, content: ANSWER, partial: message });
    out.push({ type: "done", reason: "stop", message });
  });
  return out;
}

export default function (pi) {
  pi.registerProvider("reasoning-test", {
    baseUrl: "http://127.0.0.1",
    apiKey: "test",
    api: "reasoning-test-api",
    models: [{
      id: "reasoning-test",
      name: "Reasoning Test",
      reasoning: true,
      input: ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 16_000,
      maxTokens: 1_000,
    }],
    streamSimple: stream,
  });
}
