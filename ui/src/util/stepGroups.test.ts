import { describe, expect, it } from "vitest";
import type { ChatItem } from "@pi-outpost/shared";
import type { ToolItem } from "../presentations/types";
import { groupSteps } from "./stepGroups";

const tool = (id: string, extra: Partial<ToolItem> = {}): ToolItem => ({ kind: "tool", toolCallId: id, toolName: "read", args: { path: id }, output: "out", ...extra });
const text = (value: string): ChatItem => ({ kind: "assistant", blocks: [{ type: "text", text: value }] });
const thinking: ChatItem = { kind: "assistant", blocks: [{ type: "thinking", text: "hmm" }] };
const bare: ChatItem = { kind: "assistant", blocks: [] };

/** Each group as the ids it stands for, with the index of its row. */
function groups(items: ChatItem[], { live = false, kept = [] as string[] } = {}) {
  const found = new Set(groupSteps(items, live, new Set(kept)).values());
  return [...found].map((group) => ({ at: group.at, steps: group.steps.map((step) => step.toolCallId) }));
}

describe("groupSteps", () => {
  it("joins calls across the bare messages that made them", () => {
    expect(groups([{ kind: "user", text: "go" }, bare, tool("a"), bare, tool("b"), text("done")])).toEqual([{ at: 2, steps: ["a", "b"] }]);
  });

  // openlore: scenario=TextSeparatesRows spec=conversation-steps
  it("TextSeparatesRows: text, a prompt or an error ends the run", () => {
    expect(groups([tool("a"), tool("b"), text("so"), tool("c"), tool("d")])).toEqual([{ at: 0, steps: ["a", "b"] }, { at: 3, steps: ["c", "d"] }]);
    expect(groups([tool("a"), { kind: "user", text: "wait" }, tool("b")])).toEqual([]);
    expect(groups([tool("a"), { kind: "assistant", blocks: [], errorMessage: "overloaded" }, tool("b")])).toEqual([]);
  });

  // openlore: scenario=OneCallKeepsItsCard spec=conversation-steps
  it("OneCallKeepsItsCard: a lone call is not grouped, with or without reasoning", () => {
    expect(groups([text("a"), tool("a"), text("b")])).toEqual([]);
    expect(groups([thinking, tool("a"), thinking])).toEqual([]);
  });

  it("folds the reasoning between calls, but not a message still being written", () => {
    const items = [thinking, tool("a"), tool("b"), thinking];
    expect([...groupSteps(items, false, new Set()).keys()]).toEqual([0, 1, 2, 3]);
    expect([...groupSteps(items, true, new Set()).keys()]).toEqual([0, 1, 2]);
  });

  // openlore: scenario=ShortCallsDoNotFlicker spec=conversation-steps
  it("ShortCallsDoNotFlicker: while the agent works, the last run has its row from its first call, running or not", () => {
    const running = tool("b", { running: true });
    expect(groups([text("so"), tool("a", { running: true })], { live: true })).toEqual([{ at: 1, steps: ["a"] }]);
    expect(groups([tool("a"), running], { live: true })).toEqual([{ at: 0, steps: ["a", "b"] }]);
    expect(groups([tool("a"), tool("b"), text("so"), tool("c")], { live: true })).toEqual([{ at: 0, steps: ["a", "b"] }, { at: 3, steps: ["c"] }]);
    // Said to last: on its own card. Not at work any more: nothing is running.
    expect(groups([tool("a"), running], { live: true, kept: ["b"] })).toEqual([{ at: 0, steps: ["a"] }]);
    expect(groups([tool("a"), tool("c"), running])).toEqual([{ at: 0, steps: ["a", "c"] }]);
  });

  it("leaves out what shows its own result, runs, or was kept, without splitting the run", () => {
    const items = [
      tool("a"),
      tool("picture", { images: [{ data: "AA", mimeType: "image/png" }] }),
      tool("edit", { toolName: "edit", args: { path: "x", edits: [{ oldText: "a", newText: "b" }] } }),
      tool("app", { app: { id: "scope", data: {} } }),
      tool("b"),
      tool("kept"),
      tool("running", { running: true }),
    ];
    expect(groups(items, { live: false, kept: ["kept"] })).toEqual([{ at: 0, steps: ["a", "b"] }]);
  });
});
