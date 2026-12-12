import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { isCompactable } from "../src/compactable.ts";

// pi's own answer, from the module its package does not export.
const piEntry = fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"));
const { prepareCompaction } = (await import(pathToFileURL(path.join(path.dirname(piEntry), "core", "compaction", "compaction.js")).href)) as {
  prepareCompaction(branch: unknown[], settings: { enabled: boolean; reserveTokens: number; keepRecentTokens: number }): unknown;
};

const KEEP = 1_000;
const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
/** About that many tokens, at pi's four characters each. */
const text = (tokens: number) => "word".repeat(tokens);

function conversation() {
  const session = SessionManager.inMemory("/nowhere");
  const append = (message: unknown) => session.appendMessage(message as never);
  let calls = 0;
  return {
    session,
    user: (tokens: number) => append({ role: "user", content: text(tokens), timestamp: 1 }),
    reply: (tokens: number) =>
      append({ role: "assistant", content: [{ type: "text", text: text(tokens) }], api: "x", provider: "x", model: "x", usage, stopReason: "stop", timestamp: 1 }),
    tool: (tokens: number) => {
      const id = `call-${++calls}`;
      append({ role: "assistant", content: [{ type: "toolCall", id, name: "read", arguments: {} }], api: "x", provider: "x", model: "x", usage, stopReason: "toolUse", timestamp: 1 });
      append({ role: "toolResult", toolCallId: id, toolName: "read", content: [{ type: "text", text: text(tokens) }], isError: false, timestamp: 1 });
    },
    compactAt: (entryId: string) => session.appendCompaction("what came before", entryId, 5_000),
  };
}

/** Ours, once it is known to be pi's too. */
function compactable(session: SessionManager): boolean {
  const branch = session.getBranch();
  const ours = isCompactable(branch, KEEP);
  assert.equal(ours, prepareCompaction(branch, { enabled: true, reserveTokens: 100, keepRecentTokens: KEEP }) !== undefined, "pi answers otherwise");
  return ours;
}

describe("isCompactable", () => {
  it("says no to an empty conversation and to one shorter than what pi keeps", () => {
    const talk = conversation();
    assert.equal(compactable(talk.session), false);
    talk.user(100);
    talk.reply(200);
    assert.equal(compactable(talk.session), false);
  });

  it("says yes once something is older than what pi keeps", () => {
    const talk = conversation();
    talk.user(100);
    talk.reply(600);
    talk.user(100);
    talk.reply(1_200);
    assert.equal(compactable(talk.session), true);
  });

  it("says no right after a compaction, and yes again when the conversation has grown", () => {
    const talk = conversation();
    talk.user(800);
    talk.reply(800);
    const kept = talk.user(50);
    talk.compactAt(kept);
    assert.equal(compactable(talk.session), false);
    talk.reply(50);
    assert.equal(compactable(talk.session), false, "a few words later there is still nothing older to summarize");
    talk.user(900);
    talk.reply(900);
    assert.equal(compactable(talk.session), true);
  });

  it("answers as pi does on any conversation", () => {
    let seed = 7;
    const pick = (count: number) => (seed = (seed * 16_807) % 2_147_483_647) % count;
    const answers = new Set<boolean>();
    for (let run = 0; run < 60; run += 1) {
      const talk = conversation();
      const entries: string[] = [];
      for (let step = 0; step < 14; step += 1) {
        const size = [5, 80, 400, 1_500][pick(4)]!;
        const action = pick(8);
        if (action < 3) entries.push(talk.user(size));
        else if (action < 5) entries.push(talk.reply(size));
        else if (action < 7) talk.tool(size);
        else if (entries.length > 0) talk.compactAt(entries[pick(entries.length)]!);
        answers.add(compactable(talk.session));
      }
    }
    assert.deepEqual([...answers].sort(), [false, true]);
  });
});
