import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLayerStack } from "./phoneLayers";

/** A browser history that answers `go` later, as browsers do, with one entry already in it. */
function fakeWindow(initial: unknown = null) {
  const entries: unknown[] = [initial];
  let at = 0;
  const listeners = new Set<(event: { state: unknown }) => void>();
  const go = (delta: number) => {
    setTimeout(() => {
      const next = Math.min(entries.length - 1, at + delta);
      if (next < 0) throw new Error("left the page");
      at = next;
      for (const listener of listeners) listener({ state: entries[at] });
    }, 5);
  };
  return {
    history: {
      get state() {
        return entries[at];
      },
      pushState(state: unknown) {
        entries.splice(at + 1, entries.length, state);
        at += 1;
      },
      replaceState(state: unknown) {
        entries[at] = state;
      },
      go: vi.fn(go),
    },
    addEventListener: (_: string, listener: (event: { state: unknown }) => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: (event: { state: unknown }) => void) => listeners.delete(listener),
    back: () => go(-1),
    forward: () => at < entries.length - 1 && go(1),
    position: () => at,
  };
}

const settle = () => vi.advanceTimersByTimeAsync(5_000);

describe("the phone's layers and the browser's history", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  function setup(initial?: unknown) {
    const view = fakeWindow(initial);
    const stack = createLayerStack(view as unknown as Window);
    stack.attach();
    /** A layer as the interface has it: shown until it is told to close. */
    const open = (id: string) => stack.open(id, () => stack.remove(id));
    return { view, stack, open };
  }

  it("BackPeelsOneLayer: each back closes one, and the page is not left", async () => {
    const { view, stack, open } = setup();
    open("files");
    await settle();
    open("file");
    await settle();
    expect(view.position()).toBe(2);
    view.back();
    await settle();
    expect([stack.size, view.position()]).toEqual([1, 1]);
    view.back();
    await settle();
    expect([stack.size, view.position()]).toEqual([0, 0]);
  });

  it("a back that comes as a layer opens closes that layer, not the one under it", async () => {
    const { view, stack, open } = setup();
    open("repository");
    await settle();
    open("question");
    // Already there, with no tick in between: the back may be the very next thing to happen.
    expect(view.position()).toBe(2);
    view.back();
    await settle();
    expect([stack.size, view.position()]).toEqual([1, 1]);
  });

  it("closing from the interface takes its entry away, and a replaced layer costs none", async () => {
    const { view, stack, open } = setup();
    open("files");
    await settle();
    stack.remove("files");
    open("sessions");
    await settle();
    expect(view.position()).toBe(1);
    expect(view.history.go).not.toHaveBeenCalled();
    expect(stack.closeTop()).toBe(true);
    await settle();
    expect(view.position()).toBe(0);
    expect(stack.closeTop()).toBe(false);
  });

  it("a layer that refuses to close stays, and back works again after it", async () => {
    const { view, stack } = setup();
    let refuses = true;
    stack.open("draft", () => {
      if (!refuses) stack.remove("draft");
    });
    await settle();
    view.back();
    await settle();
    expect([stack.size, view.position()]).toEqual([1, 1]);
    refuses = false;
    view.back();
    await settle();
    expect([stack.size, view.position()]).toEqual([0, 0]);
  });

  it("a forward step opens nothing: history returns to what is shown", async () => {
    const { view, stack, open } = setup();
    open("files");
    await settle();
    view.back();
    await settle();
    view.forward();
    await settle();
    expect([stack.size, view.position()]).toEqual([0, 0]);
  });

  it("other state on the entry is kept", async () => {
    const { view, open } = setup({ mine: 1 });
    open("files");
    await settle();
    expect(view.history.state).toEqual({ mine: 1, piOutpostLayer: 1 });
  });

  it("a reload with layers open goes back to the conversation's entry", async () => {
    const { view, stack, open } = setup();
    open("files");
    open("file");
    await settle();
    expect(view.position()).toBe(2);
    const reloaded = createLayerStack(view as unknown as Window);
    reloaded.attach();
    await settle();
    expect(view.position()).toBe(0);
    expect(stack.size).toBe(0);
  });

  it("a step back that the browser never answers does not block the next", async () => {
    const { view, stack, open } = setup();
    open("files");
    await settle();
    view.history.go.mockImplementationOnce(() => {});
    stack.remove("files");
    await settle();
    open("sessions");
    await settle();
    view.back();
    await settle();
    expect(stack.size).toBe(0);
  });

  it("its own step back, answered late by a busy device, does not close what was opened since", async () => {
    const { view, stack, open } = setup();
    open("sheet");
    await settle();
    view.history.go.mockImplementationOnce((delta) => void setTimeout(() => (view.back as () => void)(), delta === -1 ? 1_500 : 0));
    stack.remove("sheet");
    await vi.advanceTimersByTimeAsync(10);
    open("files");
    await settle();
    expect([stack.size, view.position()]).toEqual([1, 1]);
  });

  it("QuickTapsLeaveNoStaleSurface: random opens, closes, backs and forwards end in step, never off the page", async () => {
    let seed = 20261212;
    const random = (below: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % below;
    };
    for (let run = 0; run < 60; run++) {
      const { view, stack, open } = setup();
      for (let step = 0; step < 40; step++) {
        const action = random(6);
        if (action <= 1) open(`layer-${random(4)}`);
        else if (action === 2) stack.remove(`layer-${random(4)}`);
        else if (action === 3) stack.closeTop();
        // Back with nothing open leaves the page, as it should: not this test's matter.
        else if (action === 4 && view.position() > 0 && stack.size > 0) {
          await settle();
          if (view.position() > 0) view.back();
          // A tap within the same few milliseconds as the gesture is not one a hand can make.
          await vi.advanceTimersByTimeAsync(6);
        } else if (action === 5) view.forward();
        if (random(3) === 0) await vi.advanceTimersByTimeAsync(random(12));
      }
      await settle();
      expect(view.position()).toBe(stack.size);
    }
  });
});
