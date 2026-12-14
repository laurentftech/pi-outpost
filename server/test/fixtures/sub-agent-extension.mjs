/**
 * An extension that runs a sub-agent in the background, as `@gotgenes/pi-subagents` does: a session of
 * its own on a model runtime of its own, naming its parent by id. `/delegate` starts one, whose scripted
 * model reads a file, writes a sentence slowly and stops; `/delegate nobody` names no parent.
 * How it ended, as the extension was told, is left in `delegate.outcome`.
 * `/delegate-apart` does the same in a process of its own, as the background runs of `pi-subagents`;
 * `/delegate-apart leaving` works without a pause and ends that process the moment it is done, as those do.
 */
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai/compat";
import { createAgentSession, DefaultResourceLoader, getAgentDir, ModelRegistry, ModelRuntime, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Between two words of the reply. */
let beat = 600;
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 321, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const provider = {
  baseUrl: "http://127.0.0.1",
  apiKey: "scripted",
  api: "scripted-api",
  models: [{ id: "scripted-model", name: "Scripted", reasoning: false, input: ["text"], cost: usage.cost, contextWindow: 200_000, maxTokens: 4_000 }],
  streamSimple(model, context, options) {
    const out = createAssistantMessageEventStream();
    const first = !context.messages.some((message) => message.role === "assistant");
    const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id, usage, timestamp: Date.now(), content: [], stopReason: first ? "toolUse" : "stop" };
    void (async () => {
      out.push({ type: "start", partial: message });
      if (first) message.content.push({ type: "toolCall", id: "call-1", name: "read", arguments: { path: "README.md" } });
      else {
        const part = { type: "text", text: "" };
        message.content.push(part);
        out.push({ type: "text_start", contentIndex: 0, partial: message });
        for (const delta of ["The ", "README ", "is ", "short."]) {
          part.text += delta;
          out.push({ type: "text_delta", contentIndex: 0, delta, partial: message });
          if (beat > 0) await pause(beat);
          if (options?.signal?.aborted) {
            message.stopReason = "aborted";
            out.push({ type: "error", reason: "aborted", error: message });
            return;
          }
        }
        out.push({ type: "text_end", contentIndex: 0, content: part.text, partial: message });
      }
      out.push({ type: "done", reason: message.stopReason, message });
    })();
    return out;
  },
};

export default (pi) => {
  pi.registerCommand("delegate-apart", {
    description: "Start a sub-agent in a process of its own",
    handler: async (args, ctx) => {
      const program = fileURLToPath(new URL("./delegating-program.mjs", import.meta.url));
      spawn(process.execPath, [program, args.trim(), ctx.sessionManager.getSessionId()], { cwd: ctx.cwd, detached: true, stdio: "ignore", windowsHide: true }).unref();
    },
  });
  pi.registerCommand("delegate", {
    description: "Start a sub-agent",
    handler: async (args, ctx) => {
      if (args.trim() === "leaving") beat = 0;
      const agentDir = getAgentDir();
      const modelRuntime = await ModelRuntime.create({ allowModelNetwork: false });
      new ModelRegistry(modelRuntime).registerProvider("scripted", provider);
      const settingsManager = SettingsManager.create(ctx.cwd, agentDir);
      const resourceLoader = new DefaultResourceLoader({ cwd: ctx.cwd, agentDir, settingsManager, noExtensions: true, noSkills: true });
      await resourceLoader.reload();
      const sessionManager = SessionManager.inMemory(ctx.cwd);
      sessionManager.newSession(args.trim() === "nobody" ? {} : { parentSession: ctx.sessionManager.getSessionId() });
      const { session } = await createAgentSession({ cwd: ctx.cwd, agentDir, modelRuntime, model: modelRuntime.getModel("scripted", "scripted-model"), settingsManager, resourceLoader, sessionManager });
      session.setSessionName("Reader#0123abcd");
      const told = (how) => writeFileSync(path.join(ctx.cwd, "delegate.outcome"), how);
      void session
        .prompt("Read the README")
        .then(() => told("finished"), (error) => told(`${error.message} | ${session.messages.at(-1).errorMessage}`))
        .finally(() => (args.trim() === "leaving" ? process.exit(0) : session.dispose()));
    },
  });
};
