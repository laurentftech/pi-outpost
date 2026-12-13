/** A model that reads the file it is told, for a `pi` under test: what its tool answered is left in SCRIPTED_READER_TRACE. */
import { writeFileSync } from "node:fs";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai/compat";

const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost };

export default (pi) =>
  pi.registerProvider("scripted-reader", {
    baseUrl: "http://127.0.0.1",
    apiKey: "scripted",
    api: "scripted-reader-api",
    models: [{ id: "reader", name: "Reader", reasoning: false, input: ["text"], cost, contextWindow: 200_000, maxTokens: 4_000 }],
    streamSimple(model, context) {
      const out = createAssistantMessageEventStream();
      const answer = context.messages.find((message) => message.role === "toolResult");
      const asked = context.messages.find((message) => message.role === "user").content;
      const path = typeof asked === "string" ? asked : asked.map((part) => part.text ?? "").join("");
      if (answer) writeFileSync(process.env.SCRIPTED_READER_TRACE, JSON.stringify(answer.content));
      const content = answer ? [{ type: "text", text: "Done." }] : [{ type: "toolCall", id: "call-1", name: "read", arguments: { path } }];
      const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id, usage, timestamp: Date.now(), content, stopReason: answer ? "stop" : "toolUse" };
      queueMicrotask(() => {
        out.push({ type: "start", partial: message });
        out.push({ type: "done", reason: message.stopReason, message });
      });
      return out;
    },
  });
