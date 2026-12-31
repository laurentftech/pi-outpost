import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatItem } from "@pi-outpost/shared";
import { SLOW_STEP_MS, SLOW_STEP_STAYS_MS, useSlowSteps } from "./useSlowSteps";

const call = (id: string, running: boolean): ChatItem => ({ kind: "tool", toolCallId: id, toolName: "bash", args: {}, output: "", ...(running ? { running } : {}) });
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe("useSlowSteps", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const follow = (items: ChatItem[]) => renderHook(({ items }) => [...useSlowSteps(items)], { initialProps: { items } });

  it("ShortCallsDoNotFlicker: a call that ends early is never shown apart", () => {
    const { result, rerender } = follow([call("a", true)]);
    pass(SLOW_STEP_MS - 1);
    rerender({ items: [call("a", false)] });
    pass(10_000);
    expect(result.current).toEqual([]);
  });

  it("ARunningCallIsShown: once it lasts, whatever streams meanwhile, and long enough to be read", () => {
    const { result, rerender } = follow([call("a", true)]);
    for (let i = 0; i < 4; i++) {
      pass(SLOW_STEP_MS / 4 - 1);
      rerender({ items: [call("a", true)] });
    }
    expect(result.current).toEqual([]);
    pass(4);
    expect(result.current).toEqual(["a"]);
    rerender({ items: [call("a", false), call("b", true)] });
    pass(SLOW_STEP_STAYS_MS - 1);
    expect(result.current).toEqual(["a"]);
    pass(1);
    expect(result.current).not.toContain("a");
  });

  it("leaves nothing behind when the conversation is replaced", () => {
    const { result, rerender, unmount } = follow([call("a", true)]);
    pass(SLOW_STEP_MS);
    rerender({ items: [] });
    pass(SLOW_STEP_STAYS_MS);
    expect(result.current).toEqual([]);
    rerender({ items: [call("b", true)] });
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
