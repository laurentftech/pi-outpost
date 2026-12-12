import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { keyboardFrame, useKeyboardFrame } from "./useKeyboardFrame";

const view = (innerHeight: number, visual: { height: number; offsetTop?: number; scale?: number } | null) =>
  ({ innerHeight, visualViewport: visual && { offsetTop: 0, scale: 1, ...visual } }) as unknown as Window;

describe("keyboardFrame", () => {
  it("is the visible part once a keyboard covers the page", () => {
    expect(keyboardFrame(view(800, { height: 460.4, offsetTop: 20.6 }))).toEqual({ top: 21, height: 460 });
  });

  it.each([
    ["nothing covers it", view(800, { height: 800 })],
    ["only the browser's bars moved", view(800, { height: 740 })],
    ["the reader zoomed in", view(800, { height: 400, scale: 2 })],
    ["the browser has no visual viewport", view(800, null)],
  ])("is nothing when %s", (_, window) => {
    expect(keyboardFrame(window)).toBeNull();
  });
});

describe("useKeyboardFrame", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("follows the keyboard, puts the page iOS panned back, and lets go when disabled", () => {
    const visual = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0, scale: 1 });
    vi.stubGlobal("visualViewport", visual);
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    const { result, rerender } = renderHook(({ on }) => useKeyboardFrame(on), { initialProps: { on: true } });
    expect(result.current).toBeNull();

    const move = (change: object) => act(() => void (Object.assign(visual, change), visual.dispatchEvent(new Event("resize"))));
    move({ height: 300, offsetTop: 80 });
    expect(result.current).toEqual({ top: 80, height: 300 });
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    move({ offsetTop: 0 });
    expect(result.current).toEqual({ top: 0, height: 300 });

    rerender({ on: false });
    expect(result.current).toBeNull();
    move({ height: 250 });
    expect(result.current).toBeNull();
  });
});
