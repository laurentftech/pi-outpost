/**
 * A scripted agent for driving the phone layout: a real runtime, real tools, no network.
 *
 * It answers `heard: <the prompt, as JSON>`, so a test reads what was sent, line breaks included.
 * Words in the prompt change that:
 *
 * - `LINES` answers with sixty numbered paragraphs, the twentieth of which links to `docs/guide.md`.
 * - `PLAN` writes a plan of four tasks, two of them done, with the real `work_plan` tool.
 * - `ASK` asks the user to choose, with the choices repeated in the question, then says what was chosen.
 * - `WITHDRAW` asks the same and withdraws it after two seconds.
 * - `HOLD` keeps the turn open until the file named by `PHONE_WORLD_RELEASE` exists.
 */
import { existsSync } from "node:fs";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai/compat";

const usage = { input: 1200, output: 300, cacheRead: 0, cacheWrite: 0, totalTokens: 1500, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };

const textOf = (content) => (typeof content === "string" ? content : (content ?? []).filter((part) => part.type === "text").map((part) => part.text).join(" "));

const PLAN = {
  action: "create",
  title: "Ship the phone layout",
  tasks: [
    { id: "one", title: "Draw the shell", status: "done" },
    { id: "two", title: "Split the menus", status: "done" },
    { id: "three", title: "Wire the surfaces", status: "in_progress" },
    { id: "four", title: "Try it on a phone", status: "pending" },
  ],
};

const lines = () =>
  Array.from({ length: 60 }, (_, i) => (i === 19 ? "Paragraph 20: read [the guide](docs/guide.md) before going on." : `Paragraph ${i + 1}: one step of the answer, long enough to take two lines on a narrow screen.`)).join("\n\n");

function stream(model, context) {
  const out = createAssistantMessageEventStream();
  const base = { role: "assistant", api: model.api, provider: model.provider, model: model.id, usage, timestamp: Date.now() };
  const messages = context.messages ?? [];
  const prompt = textOf([...messages].reverse().find((item) => item.role === "user")?.content);
  const result = messages.at(-1)?.role === "toolResult" ? textOf(messages.at(-1).content) : null;

  const tool = result !== null ? null : prompt.includes("PLAN") ? ["work_plan", PLAN] : prompt.includes("ASK") ? ["ask", {}] : prompt.includes("WITHDRAW") ? ["ask", { withdraw: true }] : null;
  if (tool) {
    const call = { type: "toolCall", id: `call-${Date.now()}`, name: tool[0], arguments: tool[1] };
    const message = { ...base, content: [call], stopReason: "toolUse" };
    queueMicrotask(() => {
      out.push({ type: "start", partial: message });
      out.push({ type: "toolcall_start", contentIndex: 0, partial: message });
      out.push({ type: "toolcall_end", contentIndex: 0, toolCall: call, partial: message });
      out.push({ type: "done", reason: "toolUse", message });
    });
    return out;
  }

  const text = result !== null ? `tool said: ${result}` : prompt.includes("LINES") ? lines() : `heard: \`${JSON.stringify(prompt)}\``;
  const message = { ...base, content: [{ type: "text", text }], stopReason: "stop" };
  void (async () => {
    out.push({ type: "start", partial: message });
    while (prompt.includes("HOLD") && !existsSync(process.env.PHONE_WORLD_RELEASE)) await new Promise((resolve) => setTimeout(resolve, 50));
    out.push({ type: "text_start", contentIndex: 0, partial: message });
    out.push({ type: "text_end", contentIndex: 0, content: text, partial: message });
    out.push({ type: "done", reason: "stop", message });
  })();
  return out;
}

export default function (pi) {
  pi.registerProvider("phone-world", {
    baseUrl: "http://127.0.0.1",
    apiKey: "test",
    api: "phone-world-api",
    models: [
      { id: "scripted-agent", name: "Scripted agent", reasoning: true, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 200_000, maxTokens: 4_000 },
    ],
    streamSimple: stream,
  });
  pi.registerTool({
    name: "ask",
    label: "ask",
    description: "Ask the user to choose.",
    parameters: { type: "object", properties: { withdraw: { type: "boolean" } } },
    async execute(_id, params, _signal, _update, ctx) {
      const options = ["1. Keep the file — Nothing changes on disk", "2. Delete the file — It stays in git", "3. Type something."];
      const signal = params.withdraw ? AbortSignal.timeout(2_000) : undefined;
      const answer = await ctx.ui.select("What about the old report?\nIt was last opened in March.\n\n1. Keep the file — Nothing changes on disk\n2. Delete the file — It stays in git", options, { signal });
      return { content: [{ type: "text", text: answer ?? "no answer" }], details: {} };
    },
  });
  pi.on("session_start", (_event, ctx) => {
    ctx.ui.setStatus("tests", "\u001b[32mTests: 128 passed\u001b[0m on the last run, 2 skipped because they need a Windows machine");
  });
  pi.registerCommand("status", { description: "Change the published status", handler: async (args, ctx) => ctx.ui.setStatus("tests", args) });
}
