import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useViewport } from "./useViewport";

describe("useViewport", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("tells the width and the pointer apart, and follows each", () => {
    const queries = new Map<string, { matches: boolean; listeners: Set<() => void> }>();
    vi.stubGlobal("matchMedia", (query: string) => {
      if (!queries.has(query)) queries.set(query, { matches: false, listeners: new Set() });
      const entry = queries.get(query)!;
      return {
        get matches() {
          return entry.matches;
        },
        addEventListener: (_: string, listener: () => void) => entry.listeners.add(listener),
        removeEventListener: (_: string, listener: () => void) => entry.listeners.delete(listener),
      };
    });
    const set = (part: string, matches: boolean) =>
      act(() => {
        const entry = [...queries].find(([query]) => query.includes(part))![1];
        entry.matches = matches;
        for (const listener of entry.listeners) listener();
      });
    const { result, unmount } = renderHook(() => useViewport());
    expect(result.current).toEqual({ phone: false, coarse: false });
    set("max-width: 767px", true);
    expect(result.current).toEqual({ phone: true, coarse: false });
    set("pointer: coarse", true);
    expect(result.current).toEqual({ phone: true, coarse: true });
    set("max-width: 767px", false);
    expect(result.current).toEqual({ phone: false, coarse: true });
    unmount();
    expect([...queries.values()].every((entry) => entry.listeners.size === 0)).toBe(true);
  });
});
