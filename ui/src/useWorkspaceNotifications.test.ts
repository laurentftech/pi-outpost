/**
 * The three levels of raising attention from a background project — and the
 * third one is a prohibition. See the hook's own header, and the spec's
 * RaiseAttentionFromABackgroundWorkspace.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import type { WorkspaceInfo } from "@pi-outpost/shared";
import { useWorkspaceNotifications } from "./useWorkspaceNotifications";

const raised: { title: string; options?: NotificationOptions }[] = [];

class FakeNotification {
  static permission: NotificationPermission = "granted";
  static last: FakeNotification | undefined;
  onclick: (() => void) | null = null;
  close = vi.fn();
  constructor(title: string, options?: NotificationOptions) {
    raised.push({ title, options });
    FakeNotification.last = this;
  }
}

function workspace(overrides: Partial<WorkspaceInfo> = {}): WorkspaceInfo {
  return { root: "/srv/alpha", name: "alpha", activity: "idle", needsAttention: false, ...overrides };
}

/** The document's attention, which is what separates a badge from a notification. */
function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
}

beforeEach(() => {
  raised.length = 0;
  FakeNotification.permission = "granted";
  vi.stubGlobal("Notification", FakeNotification);
  setVisibility("hidden");
});

afterEach(() => {
  vi.unstubAllGlobals();
  setVisibility("visible");
});

describe("raising attention from a workspace nobody is watching", () => {
  it("stays silent while the document is in the foreground", () => {
    setVisibility("visible");
    renderHook(() =>
      useWorkspaceNotifications(
        [
          workspace({ root: "/srv/beta", name: "beta", activity: "waiting", needsAttention: true }),
          workspace({ root: "/srv/gamma", name: "gamma", activity: "ready-for-review", needsAttention: true }),
        ],
        "/srv/alpha",
      ),
    );

    // The selector's badge is the whole of it: interrupting someone who is
    // looking at the app is the level this design refuses.
    expect(raised).toHaveLength(0);
  });

  it("names each waiting project when two ask at once", () => {
    renderHook(() =>
      useWorkspaceNotifications(
        [
          workspace({ root: "/srv/beta", name: "beta", activity: "waiting", needsAttention: true }),
          workspace({ root: "/srv/gamma", name: "gamma", activity: "waiting", needsAttention: true }),
        ],
        "/srv/alpha",
      ),
    );

    // A coalesced "2 projects need you" cannot be acted on — it does not say
    // where to click.
    expect(raised.map((n) => n.title)).toEqual(["beta needs you", "gamma needs you"]);
    expect(raised.map((n) => n.options?.tag)).toEqual(["pi-outpost:/srv/beta", "pi-outpost:/srv/gamma"]);
  });

  it("distinguishes ready workspaces without including plan content", () => {
    renderHook(() =>
      useWorkspaceNotifications(
        [
          workspace({ root: "/srv/beta", name: "beta", activity: "ready-for-review", needsAttention: true }),
          workspace({ root: "/srv/gamma", name: "gamma", activity: "waiting", needsAttention: true }),
        ],
        "/srv/alpha",
      ),
    );

    expect(raised).toEqual([
      {
        title: "beta is ready for review",
        options: { body: "The agent's work is ready for review.", tag: "pi-outpost:/srv/beta" },
      },
      {
        title: "gamma needs you",
        options: { body: "The agent needs an answer to continue.", tag: "pi-outpost:/srv/gamma" },
      },
    ]);
    expect(JSON.stringify(raised)).not.toMatch(/task|artifact|result/i);
  });

  // openlore: scenario=TheOnlyProjectAsksWhileUnattended spec=multi-project-workspaces
  it("TheOnlyProjectAsksWhileUnattended: the project in view notifies too, once", () => {
    const { rerender } = renderHook(({ list }) => useWorkspaceNotifications(list, "/srv/alpha"), {
      initialProps: { list: [workspace({ activity: "working" })] },
    });
    expect(raised).toHaveLength(0);

    rerender({ list: [workspace({ activity: "waiting", needsAttention: true })] });
    rerender({ list: [workspace({ activity: "waiting", needsAttention: true })] });
    expect(raised).toEqual([
      { title: "alpha needs you", options: { body: "The agent needs an answer to continue.", tag: "pi-outpost:/srv/alpha" } },
    ]);
  });

  // openlore: scenario=AlreadySeenIsNotNotified spec=multi-project-workspaces
  it("AlreadySeenIsNotNotified: a question seen before leaving the page is not announced, the next one is", () => {
    setVisibility("visible");
    const waiting = () => [workspace({ activity: "waiting", needsAttention: true })];
    const { rerender } = renderHook(({ list }) => useWorkspaceNotifications(list, "/srv/alpha"), {
      initialProps: { list: waiting() },
    });

    setVisibility("hidden");
    rerender({ list: waiting() });
    expect(raised).toHaveLength(0);

    rerender({ list: [workspace({ activity: "working" })] });
    rerender({ list: waiting() });
    expect(raised.map((n) => n.title)).toEqual(["alpha needs you"]);
  });

  // openlore: scenario=NotificationBringsTheWindowForward spec=multi-project-workspaces
  it("NotificationBringsTheWindowForward: a click focuses the window", () => {
    const focus = vi.spyOn(window, "focus").mockImplementation(() => {});
    renderHook(() => useWorkspaceNotifications([workspace({ activity: "waiting", needsAttention: true })], "/srv/alpha"));
    expect(focus).not.toHaveBeenCalled();

    FakeNotification.last?.onclick?.();
    expect(focus).toHaveBeenCalledOnce();
    focus.mockRestore();
  });

  it("raises one notification per blocked turn, not one per render", () => {
    const waiting = [workspace({ root: "/srv/beta", name: "beta", activity: "waiting", needsAttention: true })];
    const { rerender } = renderHook(({ list }) => useWorkspaceNotifications(list, "/srv/alpha"), {
      initialProps: { list: waiting },
    });

    rerender({ list: [...waiting] });
    expect(raised).toHaveLength(1);

    // Answered, then asked again: the second question is not swallowed as a
    // duplicate of the first.
    rerender({ list: [workspace({ root: "/srv/beta", name: "beta", activity: "working" })] });
    rerender({ list: [...waiting] });
    expect(raised).toHaveLength(2);
  });

  it("does not clear review notification deduplication when the workspace is selected", () => {
    const ready = [workspace({ root: "/srv/beta", name: "beta", activity: "ready-for-review", needsAttention: true })];
    const { rerender } = renderHook(
      ({ activeRoot }) => useWorkspaceNotifications(ready, activeRoot),
      { initialProps: { activeRoot: "/srv/alpha" } },
    );
    expect(raised).toHaveLength(1);

    rerender({ activeRoot: "/srv/beta" });
    rerender({ activeRoot: "/srv/alpha" });
    expect(raised).toHaveLength(1);

    rerender({ activeRoot: "/srv/alpha" });
    expect(raised).toHaveLength(1);
  });

  it("notifies again when the authoritative attention kind changes", () => {
    const { rerender } = renderHook(({ list }) => useWorkspaceNotifications(list, "/srv/alpha"), {
      initialProps: { list: [workspace({ root: "/srv/beta", name: "beta", activity: "waiting", needsAttention: true })] },
    });
    rerender({ list: [workspace({ root: "/srv/beta", name: "beta", activity: "ready-for-review", needsAttention: true })] });

    expect(raised.map((notification) => notification.title)).toEqual(["beta needs you", "beta is ready for review"]);
  });

  it("never asks for permission on its own", () => {
    FakeNotification.permission = "default";
    const requestPermission = vi.fn();
    vi.stubGlobal("Notification", Object.assign(FakeNotification, { requestPermission }));

    renderHook(() =>
      useWorkspaceNotifications([workspace({ root: "/srv/beta", name: "beta", activity: "waiting", needsAttention: true })], "/srv/alpha"),
    );

    expect(requestPermission).not.toHaveBeenCalled();
    expect(raised).toHaveLength(0);
  });
});
