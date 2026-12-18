import type { ReactNode, RefObject } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FileIo } from "../fileIo";
import { DrawioFilesContext, type DrawioFiles } from "./drawioFiles";
import { useFileText, useNearViewport } from "./diagramFile";

function withFiles(files: Partial<DrawioFiles> = {}) {
  return function FilesWrapper({ children }: { children: ReactNode }) {
    return <DrawioFilesContext.Provider value={{ serverUrl: "", ...files }}>{children}</DrawioFilesContext.Provider>;
  };
}

function fakeFileIo(overrides: Partial<FileIo> = {}): FileIo {
  return {
    read: vi.fn<FileIo["read"]>().mockResolvedValue({ content: "diagram", mtimeMs: 1 }),
    write: vi.fn<FileIo["write"]>(),
    onChanged: vi.fn<FileIo["onChanged"]>(() => () => {}),
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useFileText", () => {
  it("waits until reading is enabled and visible", async () => {
    const fileIo = fakeFileIo();
    const { result, rerender } = renderHook(
      ({ enabled, visible }) => useFileText("order.bpmn", enabled, visible),
      { initialProps: { enabled: false, visible: false }, wrapper: withFiles({ fileIo }) },
    );
    expect(result.current).toEqual({ status: "loading" });
    expect(fileIo.read).not.toHaveBeenCalled();

    rerender({ enabled: true, visible: false });
    expect(fileIo.read).not.toHaveBeenCalled();

    rerender({ enabled: true, visible: true });
    await waitFor(() => expect(result.current).toEqual({ status: "loaded", content: "diagram" }));
    expect(fileIo.read).toHaveBeenCalledWith("order.bpmn");
  });

  it("reports when file reading is unavailable", async () => {
    const { result } = renderHook(() => useFileText("order.bpmn", true, true), { wrapper: withFiles() });
    await waitFor(() => expect(result.current).toEqual({ status: "failed", message: "files cannot be read here" }));
  });

  it("reloads on a file change and unsubscribes on unmount", async () => {
    let listener: (() => void) | undefined;
    const unsubscribe = vi.fn();
    const fileIo = fakeFileIo({
      onChanged: vi.fn<FileIo["onChanged"]>((_path, changed) => {
        listener = changed;
        return unsubscribe;
      }),
    });
    const { result, unmount } = renderHook(() => useFileText("order.bpmn", true, true), { wrapper: withFiles({ fileIo }) });
    await waitFor(() => expect(result.current).toEqual({ status: "loaded", content: "diagram" }));

    act(() => listener!());
    await waitFor(() => expect(fileIo.read).toHaveBeenCalledTimes(2));
    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("keeps the newest content when an older read finishes late", async () => {
    const old = deferred<{ content: string; mtimeMs: number }>();
    const fileIo = fakeFileIo({
      read: vi.fn<FileIo["read"]>((path) => path === "old.bpmn"
        ? old.promise
        : Promise.resolve({ content: "new", mtimeMs: 2 })),
    });
    const { result, rerender } = renderHook(
      ({ path }) => useFileText(path, true, true),
      { initialProps: { path: "old.bpmn" }, wrapper: withFiles({ fileIo }) },
    );
    rerender({ path: "new.bpmn" });
    await waitFor(() => expect(result.current).toEqual({ status: "loaded", content: "new" }));

    await act(async () => {
      old.resolve({ content: "old", mtimeMs: 1 });
      await old.promise;
    });
    expect(result.current).toEqual({ status: "loaded", content: "new" });
  });

  it("formats Error failures", async () => {
    const fileIo = fakeFileIo({ read: vi.fn<FileIo["read"]>().mockRejectedValue(new Error("bad XML")) });
    const { result } = renderHook(() => useFileText("order.bpmn", true, true), { wrapper: withFiles({ fileIo }) });
    await waitFor(() => expect(result.current).toEqual({ status: "failed", message: "bad XML" }));
  });

  it("formats other failures and ignores an older failure", async () => {
    const old = deferred<{ content: string; mtimeMs: number }>();
    const fileIo = fakeFileIo({
      read: vi.fn<FileIo["read"]>((path) => path === "old.bpmn" ? old.promise : Promise.reject("new failure")),
    });
    const { result, rerender } = renderHook(
      ({ path }) => useFileText(path, true, true),
      { initialProps: { path: "old.bpmn" }, wrapper: withFiles({ fileIo }) },
    );
    rerender({ path: "new.bpmn" });
    await waitFor(() => expect(result.current).toEqual({ status: "failed", message: "new failure" }));

    await act(async () => {
      old.reject(new Error("old failure"));
      await old.promise.catch(() => {});
    });
    expect(result.current).toEqual({ status: "failed", message: "new failure" });
  });
});

describe("useNearViewport", () => {
  it("is immediately near when disabled or IntersectionObserver is unavailable", () => {
    const ref: RefObject<HTMLElement | null> = { current: document.createElement("div") };
    const observer = vi.fn();
    vi.stubGlobal("IntersectionObserver", observer);
    const disabled = renderHook(() => useNearViewport(ref, false));
    expect(disabled.result.current).toBe(true);
    expect(observer).not.toHaveBeenCalled();
    disabled.unmount();

    vi.stubGlobal("IntersectionObserver", undefined);
    const unavailable = renderHook(() => useNearViewport(ref, true));
    expect(unavailable.result.current).toBe(true);
    expect(observer).not.toHaveBeenCalled();
  });

  it("does not create an observer for a null ref", () => {
    const observer = vi.fn();
    vi.stubGlobal("IntersectionObserver", observer);
    const ref: RefObject<HTMLElement | null> = { current: null };
    const { result } = renderHook(() => useNearViewport(ref, true));
    expect(result.current).toBe(false);
    expect(observer).not.toHaveBeenCalled();
  });

  it("observes the element, follows intersection and disconnects", () => {
    let notify!: (entries: Array<{ isIntersecting: boolean }>) => void;
    const observe = vi.fn();
    const disconnect = vi.fn();
    class FakeObserver {
      constructor(callback: typeof notify) {
        notify = callback;
      }
      observe = observe;
      disconnect = disconnect;
    }
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    const element = document.createElement("div");
    const ref: RefObject<HTMLElement | null> = { current: element };
    const { result, unmount } = renderHook(() => useNearViewport(ref, true));
    expect(result.current).toBe(false);
    expect(observe).toHaveBeenCalledWith(element);

    act(() => notify([{ isIntersecting: false }]));
    expect(result.current).toBe(false);
    act(() => notify([{ isIntersecting: true }]));
    expect(result.current).toBe(true);
    unmount();
    expect(disconnect).toHaveBeenCalled();
  });
});
