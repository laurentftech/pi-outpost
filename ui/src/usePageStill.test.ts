import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFieldInView, usePageStill } from "./usePageStill";

/** A finger put on `target` and moved. Returns whether the page was left free to follow. */
function drag(target: Element, dx: number, dy: number, fingers = 1): boolean {
  const at = (clientX: number, clientY: number) => Array.from({ length: fingers }, () => ({ clientX, clientY }));
  const event = (type: string, touches: object[]) => Object.assign(new Event(type, { bubbles: true, cancelable: true, composed: true }), { touches });
  target.dispatchEvent(event("touchstart", at(100, 100)));
  return target.dispatchEvent(event("touchmove", at(100 + dx, 100 + dy)));
}

function page() {
  document.body.innerHTML = '<header><button>Project</button></header><main style="overflow-y:auto"><p>text</p></main><textarea>some text</textarea>';
  const main = document.querySelector("main")!;
  Object.defineProperties(main, { scrollHeight: { value: 900 }, clientHeight: { value: 300 } });
  return { header: document.querySelector("header button")!, text: main.querySelector("p")!, field: document.querySelector("textarea")! };
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("usePageStill", () => {
  it("refuses a drag where nothing scrolls, and leaves the conversation to scroll", () => {
    const { header, text, field } = page();
    const { unmount } = renderHook(() => usePageStill(true));
    expect(drag(header, 2, 60)).toBe(false);
    expect(drag(field, 0, -60)).toBe(false);
    expect(drag(text, 0, 60)).toBe(true);
    unmount();
    expect(drag(header, 2, 60)).toBe(true);
  });

  it("leaves alone a sideways drag, two fingers, a zoomed page and a selection", () => {
    const { header, field } = page();
    renderHook(() => usePageStill(true));
    expect(drag(header, 60, 5)).toBe(true);
    expect(drag(header, 0, 60, 2)).toBe(true);
    field.setSelectionRange(0, 4);
    expect(drag(field, 0, 60)).toBe(true);
    vi.stubGlobal("visualViewport", { scale: 2 });
    expect(drag(header, 0, 60)).toBe(true);
  });

  it("does nothing outside the phone layout", () => {
    const { header } = page();
    renderHook(() => usePageStill(false));
    expect(drag(header, 0, 60)).toBe(true);
  });

  it("on iOS, moves a field out of the way for the frame in which it takes the focus", () => {
    const { header, field } = page();
    vi.stubGlobal("CSS", { supports: (property: string) => property === "-webkit-touch-callout" });
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
    renderHook(() => usePageStill(true));
    (header as HTMLElement).focus();
    expect(frames).toHaveLength(0);
    field.focus();
    expect(field.style.transform).toBe("translateY(-2000px)");
    frames[0]!(0);
    expect(field.style.transform).toBe("");
  });
});

describe("useFieldInView", () => {
  it("brings the focused field into view when the keyboard takes its place, and not before", () => {
    const { field } = page();
    const scrollIntoView = vi.fn();
    field.scrollIntoView = scrollIntoView;
    field.focus();
    const { rerender } = renderHook(({ height }: { height?: number }) => useFieldInView(height), { initialProps: {} });
    expect(scrollIntoView).not.toHaveBeenCalled();
    rerender({ height: 300 });
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("brings a message being edited into view with its buttons", () => {
    document.body.innerHTML = "<div data-prompt-editor><textarea></textarea><button>send</button></div>";
    const editor = document.querySelector<HTMLElement>("[data-prompt-editor]")!;
    const scrollIntoView = vi.fn();
    editor.scrollIntoView = scrollIntoView;
    document.querySelector("textarea")!.focus();
    renderHook(() => useFieldInView(300));
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  });
});
