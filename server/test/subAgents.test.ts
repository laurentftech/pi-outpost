/** The roster of a conversation's sub-agents, on a session that says what a real one says (subAgentsWire.test.mjs has real ones). */
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { customMessageToItem } from "../src/convert.ts";
import { ExtensionRenderer } from "../src/extensionRender.ts";
import { SubAgentRoster, type ChildSession } from "../src/subAgents.ts";

function child(name?: string, file?: string) {
  const listeners = new Set<(event: never) => void>();
  const messages: unknown[] = [{ role: "system" }, { role: "user", content: [{ type: "text", text: "\n  Survey the code\nand more" }] }];
  const state: { streamingMessage?: unknown } = {};
  const session: ChildSession = {
    subscribe: (listener) => {
      listeners.add(listener as never);
      return () => listeners.delete(listener as never);
    },
    dispose: () => listeners.clear(),
    stop: async () => {},
    messages,
    agent: { state },
    sessionManager: { getHeader: () => null, getSessionName: () => name, getSessionFile: () => file },
    model: { provider: "acme", id: "m" },
  };
  return { session, messages, state, emit: (event: object) => listeners.forEach((listener) => listener(event as never)) };
}

function roster() {
  const told: string[] = [];
  const subAgents = new SubAgentRoster((id) => told.push(id));
  return { subAgents, told };
}

test("SubAgentsAtWorkAreShown: what one is called, was asked, runs and has run", () => {
  const { subAgents, told } = roster();
  const { session, emit } = child("Explore#ab12cd34");
  subAgents.add(session);
  assert.deepEqual(subAgents.list(), [], "made, not started");
  emit({ type: "agent_start" });
  emit({ type: "tool_execution_start", toolName: "bash", args: { command: "npm test\nsecond line" } });
  emit({ type: "tool_execution_start", toolName: "work_plan", args: { steps: [] } });
  emit({ type: "message_end", message: { usage: { totalTokens: 1234 } } });
  const [info] = subAgents.list();
  assert.deepEqual({ ...info, id: "", startedAt: 0 }, {
    id: "",
    startedAt: 0,
    name: "Explore",
    task: "Survey the code",
    status: "running",
    toolCalls: 2,
    lastCall: { tool: "work_plan" },
    contextTokens: 1234,
    model: "acme/m",
  });
  assert.deepEqual([...new Set(told)], [info!.id]);
});

test("SubAgentsAtWorkAreShown: under its name, without the id an extension added to it", () => {
  const { subAgents } = roster();
  for (const name of ["subagent-worker-cdc751cc-2bef-4f95-8fae-d294313ca9cb-1", "reviewer-7", "face-to-face"]) {
    const { session, emit } = child(name);
    subAgents.add(session);
    emit({ type: "agent_start" });
  }
  assert.deepEqual(subAgents.list().map(({ name }) => name).sort(), ["face-to-face", "reviewer-7", "subagent-worker"]);
});

test("a call's subject is one short line", () => {
  const { subAgents } = roster();
  const { session, emit } = child();
  subAgents.add(session);
  emit({ type: "agent_start" });
  emit({ type: "tool_execution_start", toolName: "bash", args: { command: `${"x".repeat(500)}\nsecond` } });
  assert.equal(subAgents.list()[0]!.lastCall!.detail!.length, 200);
});

test("ASubAgentsEndIsTold: finished, failed, stopped, disposed of while it ran, and running again", () => {
  const { subAgents } = roster();
  const ended = (last?: object) => {
    const made = child();
    subAgents.add(made.session);
    made.emit({ type: "agent_start" });
    if (last) {
      made.messages.push({ role: "assistant", ...last });
      made.emit({ type: "agent_end" });
    } else made.session.dispose();
    return made;
  };
  const done = ended({ stopReason: "stop" });
  ended({ stopReason: "error" });
  ended({ stopReason: "aborted" });
  ended();
  assert.deepEqual(subAgents.list().map((agent) => agent.status), ["done", "failed", "stopped", "stopped"]);
  assert.ok(subAgents.list().every((agent) => agent.endedAt !== undefined));
  done.emit({ type: "agent_start" });
  const [again] = subAgents.list();
  assert.equal(again!.status, "running");
  assert.equal(again!.endedAt, undefined);
});

test("disposing of one that had finished changes nothing", () => {
  const { subAgents } = roster();
  const { session, messages, emit } = child();
  subAgents.add(session);
  emit({ type: "agent_start" });
  messages.push({ role: "assistant", stopReason: "stop" });
  emit({ type: "agent_end" });
  session.dispose();
  assert.equal(subAgents.list()[0]!.status, "done");
});

test("ASubAgentsConversationIsReadLive: with the message being written, and after its end", () => {
  const { subAgents } = roster();
  const { session, messages, state, emit } = child();
  subAgents.add(session);
  emit({ type: "agent_start" });
  const { id } = subAgents.list()[0]!;
  state.streamingMessage = { role: "assistant", content: [] };
  assert.equal(subAgents.conversation(id)!.messages.at(-1), state.streamingMessage);
  assert.equal(subAgents.conversation(id)!.running, true);
  state.streamingMessage = undefined;
  session.dispose();
  assert.deepEqual(subAgents.conversation(id), { messages, running: false });
  assert.equal(subAgents.conversation("other"), undefined);
});

test("the finished are kept to twenty, the running all, and a new conversation starts with none", () => {
  const { subAgents, told } = roster();
  const running = child("Still");
  subAgents.add(running.session);
  running.emit({ type: "agent_start" });
  for (let index = 0; index < 25; index += 1) {
    const { session, emit } = child(`n${index}`);
    subAgents.add(session);
    emit({ type: "agent_start" });
    session.dispose();
  }
  assert.equal(subAgents.list().length, 21);
  assert.ok(subAgents.list().some((agent) => agent.name === "Still"));
  subAgents.clear();
  const before = told.length;
  running.emit({ type: "tool_execution_start", toolName: "read", args: {} });
  assert.deepEqual(subAgents.list(), []);
  assert.equal(told.length, before, "one of the conversation left is heard of no more");
});

test("ANoticeOpensItsSubAgentsConversation: the sub-agent is known by its transcript, whose path is left out", () => {
  const { subAgents } = roster();
  const file = path.join(tmpdir(), "no-such-folder", "child.jsonl");
  const { session, emit } = child("Explore", file);
  subAgents.add(session);
  emit({ type: "agent_start" });
  const { id } = subAgents.list()[0]!;

  const renderer = new ExtensionRenderer();
  const drawn: unknown[] = [];
  renderer.configure({
    getToolRenderers: () => undefined,
    getMessageRenderer: () => (message: { details?: unknown }) => {
      drawn.push(message.details);
      return { render: () => [JSON.stringify(message.details)], invalidate() {} } as never;
    },
    subAgentNamedIn: (details) => subAgents.namedIn(details),
    cwd: tmpdir(),
    themeName: "dark",
  });
  const details = { description: "Look", outputFile: file };
  const item = (about: unknown) => customMessageToItem({ role: "custom", customType: "subagent-notification", content: "done", details: about } as never, renderer) as { subAgentId?: string; details?: unknown };

  const notice = item(details);
  assert.equal(notice.subAgentId, id);
  assert.deepEqual(drawn, [{ description: "Look" }, { description: "Look" }]);
  assert.deepEqual(notice.details, details, "what was recorded is still all there, unfolded");

  // Another's transcript, or no longer in the roster: the message as its extension draws it.
  const other = { description: "Look", outputFile: path.join(tmpdir(), "other.jsonl") };
  drawn.length = 0;
  assert.equal(item(other).subAgentId, undefined);
  assert.deepEqual(drawn[0], other);
  for (const odd of [undefined, null, "child.jsonl", [file], { outputFile: "child.jsonl" }, { outputFile: 3 }]) assert.equal(item(odd).subAgentId, undefined);
  subAgents.clear();
  drawn.length = 0;
  assert.equal(item(details).subAgentId, undefined);
  assert.deepEqual(drawn[0], details);
});
