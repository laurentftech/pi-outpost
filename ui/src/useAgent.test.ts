import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useAgent } from "./useAgent";
import type { ClientMessage } from "@pi-outpost/shared";

// ---------------------------------------------------------------------------
// Mock WebSocket — gives us full control over connection lifecycle
// ---------------------------------------------------------------------------
let mockWs: MockWebSocket | null = null;

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;

  url: string;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  readyState: number = MockWebSocket.CONNECTING;
  sent: string[] = [];

  constructor(url: string) {
    this.url = url;
    mockWs = this;
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = MockWebSocket.CLOSED;
    if (this.onclose) {
      this.onclose(new CloseEvent("close", { code: 1000 }));
    }
  }

  /** Test helper: simulate the server opening the connection. */
  open() {
    this.readyState = MockWebSocket.OPEN;
    if (this.onopen) this.onopen();
  }

  /** Test helper: simulate a server message. */
  receive(msg: Record<string, unknown>) {
    if (this.onmessage) {
      this.onmessage(new MessageEvent("message", { data: JSON.stringify(msg) }));
    }
  }

  /** Test helper: simulate close with a given code. */
  disconnect(code: number) {
    this.readyState = MockWebSocket.CLOSED;
    if (this.onclose) {
      this.onclose(new CloseEvent("close", { code }));
    }
  }
}

// Make the hook use our mock
beforeEach(() => {
  mockWs = null;
  vi.stubGlobal("WebSocket", MockWebSocket);

  // Provide a stable crypto.randomUUID
  let id = 0;
  vi.stubGlobal("crypto", { randomUUID: () => `mock-id-${++id}` });

  // Branding fetch: respond with OK + empty branding
  vi.stubGlobal("fetch", () =>
    Promise.resolve({
      ok: true,
      json: () => Promise.resolve({}),
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});


// ---------------------------------------------------------------------------
// Shared harness: a connected hook with a session already established.
// ---------------------------------------------------------------------------
/** Renders the hook, opens the socket, and replays a `hello` with `items`. */
async function connected(items: unknown[] = [], hello: Record<string, unknown> = {}) {
  const { result } = renderHook(() => useAgent());
  act(() => mockWs!.open());
  await waitFor(() => expect(result.current.state.connected).toBe(true));
  act(() =>
    mockWs!.receive({
      type: "hello",
      sessionId: "sess_1",
      branding: {},
      model: "",
      thinkingLevel: "off",
      models: [],
      commands: [],
      isStreaming: false,
      items,
      contextUsage: null,
      gitAvailable: false,
      ...hello,
    }),
  );
  await waitFor(() => expect(result.current.state.sessionId).toBe("sess_1"));
  return result;
}

/** The requestId of the last frame the hook sent. */
function lastRequestId() {
  return JSON.parse(mockWs!.sent[mockWs!.sent.length - 1]).requestId as string;
}

const userItem = (text: string) => ({ kind: "user", text });

const outcome = (workspaceRoot = "/a", sessionId = "sess_1") => ({
  workspaceRoot,
  sessionId,
  sections: [
    { id: "work-plan", title: "Work Plan", order: 10, availability: "available", entries: [] },
    { id: "future", title: "Future", order: 20, availability: "unavailable", summary: "offline", entries: [] },
  ],
});

describe("workspace Outcome", () => {
  it("correlates a result and retains available sections beside an unavailable contributor", async () => {
    const result = await connected([], { workspace: { root: "/a", name: "a", activity: "idle" } });
    act(() => result.current.setOutcomeActive(true));
    const requestId = lastRequestId();
    expect(JSON.parse(mockWs!.sent.at(-1)!).type).toBe("get_outcome");
    act(() => mockWs!.receive({ type: "workspace_outcome", requestId, outcome: outcome() }));
    await waitFor(() => expect(result.current.state.outcome?.status).toBe("loaded"));
    const state = result.current.state.outcome;
    expect(state?.status === "loaded" && state.outcome.sections.map((section) => section.availability)).toEqual(["available", "unavailable"]);
  });

  it("discards stale request, session, and workspace responses", async () => {
    const result = await connected([], { workspace: { root: "/a", name: "a", activity: "idle" } });
    act(() => result.current.setOutcomeActive(true));
    const requestId = lastRequestId();
    act(() => mockWs!.receive({ type: "workspace_outcome", requestId: "older", outcome: outcome() }));
    expect(result.current.state.outcome?.status).toBe("loading");
    act(() => mockWs!.receive({
      type: "workspace_switched",
      sessionId: "sess_2",
      workspace: { root: "/b", name: "b", activity: "idle" },
      workspaces: [], branding: {}, model: "", thinkingLevel: "off", models: [], commands: [], isStreaming: false, items: [],
    }));
    expect(result.current.state.outcome).toBeNull();
    act(() => mockWs!.receive({ type: "workspace_outcome", requestId, outcome: outcome("/a", "sess_1") }));
    expect(result.current.state.outcome).toBeNull();
  });

  it("forgets a request the snapshot orphaned, so the drawer can ask again", async () => {
    // The answer to a request made before a switch is discarded on arrival — and
    // while it counted as outstanding it blocked every later request, Refresh
    // included. The drawer then sat on "Loading Outcome…" for the life of the
    // connection, because the answer that would have released it never came.
    const result = await connected([], { workspace: { root: "/a", name: "a", activity: "idle" } });
    act(() => result.current.setOutcomeActive(true));
    const orphaned = lastRequestId();
    const before = mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome").length;
    act(() => mockWs!.receive({
      type: "session_replaced",
      sessionId: "sess_9",
      workspace: { root: "/a", name: "a", activity: "idle" },
      workspaces: [], branding: {}, model: "", thinkingLevel: "off", models: [], commands: [], isStreaming: false, items: [],
    }));

    act(() => result.current.refreshOutcome());
    await waitFor(() => expect(mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome")).toHaveLength(before + 1));
    const asked = lastRequestId();
    expect(asked).not.toBe(orphaned);
    act(() => mockWs!.receive({ type: "workspace_outcome", requestId: asked, outcome: outcome("/a", "sess_9") }));
    await waitFor(() => expect(result.current.state.outcome?.status).toBe("loaded"));
  });

  it("asks again after a snapshot that changes neither the session nor the project", async () => {
    // Saving settings replaces the snapshot without changing what the drawer is
    // looking at, so the effect that re-asks on a session or project change never
    // fires. The Outcome on screen is dropped all the same — and nobody was left
    // to ask for its replacement.
    const result = await connected([], { workspace: { root: "/a", name: "a", activity: "idle" } });
    act(() => result.current.setOutcomeActive(true));
    act(() => mockWs!.receive({ type: "workspace_outcome", requestId: lastRequestId(), outcome: outcome() }));
    await waitFor(() => expect(result.current.state.outcome?.status).toBe("loaded"));

    const before = mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome").length;
    act(() => mockWs!.receive({
      type: "update_config_ack",
      sessionId: "sess_1",
      workspace: { root: "/a", name: "a", activity: "idle" },
      workspaces: [], branding: {}, model: "", thinkingLevel: "off", models: [], commands: [], isStreaming: false, items: [],
    }));
    await waitFor(() => expect(mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome")).toHaveLength(before + 1));
    act(() => mockWs!.receive({ type: "workspace_outcome", requestId: lastRequestId(), outcome: outcome() }));
    await waitFor(() => expect(result.current.state.outcome?.status).toBe("loaded"));
  });

  it("answers a composition failure with the reason, and stays refreshable", async () => {
    // The server answers every request, and a refusal is an answer: without one
    // the drawer sits on "Loading Outcome…" and its own Refresh button is a
    // no-op, because a request still counts as outstanding.
    const result = await connected([], { workspace: { root: "/a", name: "a", activity: "idle" } });
    act(() => result.current.setOutcomeActive(true));
    const requestId = lastRequestId();
    act(() => mockWs!.receive({ type: "workspace_outcome_error", requestId, message: "Cannot load the Work Plan" }));
    const failed = result.current.state.outcome;
    expect(failed?.status).toBe("error");
    expect(failed?.status === "error" && failed.message).toBe("Cannot load the Work Plan");

    const before = mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome").length;
    act(() => result.current.refreshOutcome());
    await waitFor(() => expect(mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome")).toHaveLength(before + 1));
    await waitFor(() => expect(result.current.state.outcome?.status).toBe("loading"));
  });

  it("gives up on a request the server never answers instead of loading forever", async () => {
    // A backend that has stopped answering leaves a socket that is still open and
    // silent, so nothing here ever closes and nothing ever arrives. Say so, and
    // re-arm Refresh: the alternative is a spinner for the life of the connection.
    const result = await connected([], { workspace: { root: "/a", name: "a", activity: "idle" } });
    // Fake timers only from here: connecting the hook runs on real ones.
    vi.useFakeTimers();
    try {
      act(() => result.current.setOutcomeActive(true));
      const before = mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome").length;
      expect(result.current.state.outcome?.status).toBe("loading");

      await act(async () => {
        await vi.advanceTimersByTimeAsync(45_000);
      });
      const failed = result.current.state.outcome;
      expect(failed?.status).toBe("error");
      expect(failed?.status === "error" && failed.message).toMatch(/too long/i);

      act(() => result.current.refreshOutcome());
      expect(mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome")).toHaveLength(before + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a loaded Outcome when the workspace or the session it describes is replaced", async () => {
    // Correlation only discards late answers. A result already on screen has to
    // go too: it is a claim about one workspace and one session, and the drawer
    // would otherwise render it under whichever comes next until a refresh lands.
    for (const replacement of [
      {
        type: "workspace_switched",
        sessionId: "sess_2",
        workspace: { root: "/b", name: "b", activity: "idle" },
        workspaces: [], branding: {}, model: "", thinkingLevel: "off", models: [], commands: [], isStreaming: false, items: [],
      },
      {
        type: "session_replaced",
        sessionId: "sess_3",
        workspace: { root: "/a", name: "a", activity: "idle" },
        workspaces: [], branding: {}, model: "", thinkingLevel: "off", models: [], commands: [], isStreaming: false, items: [],
      },
    ]) {
      const result = await connected([], { workspace: { root: "/a", name: "a", activity: "idle" } });
      act(() => result.current.setOutcomeActive(true));
      act(() => mockWs!.receive({ type: "workspace_outcome", requestId: lastRequestId(), outcome: outcome() }));
      await waitFor(() => expect(result.current.state.outcome?.status).toBe("loaded"));

      act(() => mockWs!.receive(replacement));
      expect(result.current.state.outcome).toBeNull();
    }
  });

  it("asks again for an open Outcome once the connection comes back", async () => {
    // The socket that owed the answer is gone and the close handler dropped what
    // was in flight. With nobody asking again the panel renders its loading state
    // for as long as the drawer stays open.
    const result = await connected([], { workspace: { root: "/a", name: "a", activity: "idle" } });
    act(() => result.current.setOutcomeActive(true));
    act(() => mockWs!.receive({ type: "workspace_outcome", requestId: lastRequestId(), outcome: outcome() }));
    await waitFor(() => expect(result.current.state.outcome?.status).toBe("loaded"));

    act(() => mockWs!.disconnect(1006));
    // The hook retries on a timer; wait for the socket it opens next.
    const dropped = mockWs;
    await waitFor(() => expect(mockWs).not.toBe(dropped), { timeout: 4_000 });
    const before = mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome").length;
    act(() => mockWs!.open());
    await waitFor(() => expect(mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome")).toHaveLength(before + 1));
  });

  it("coalesces a burst into one trailing refresh while Outcome is open", async () => {
    const result = await connected([], { workspace: { root: "/a", name: "a", activity: "idle" } });
    act(() => result.current.setOutcomeActive(true));
    const firstId = lastRequestId();
    const before = mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome").length;
    act(() => {
      mockWs!.receive({ type: "directory_changed", path: "src" });
      mockWs!.receive({ type: "work_plan_changed", workPlan: null });
      mockWs!.receive({ type: "agent_end" });
    });
    expect(mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome")).toHaveLength(before);
    act(() => mockWs!.receive({ type: "workspace_outcome", requestId: firstId, outcome: outcome() }));
    await waitFor(() => expect(mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome")).toHaveLength(before + 1));
  });

  it("shows the Outcome of a side session, whose identity is not its project's root", async () => {
    const result = await connected([], { workspace: { root: "/a", id: "/a#side-1", name: "a", activity: "idle" } });
    act(() => result.current.setOutcomeActive(true));
    act(() => mockWs!.receive({ type: "workspace_outcome", requestId: lastRequestId(), outcome: outcome() }));
    expect(result.current.state.outcome?.status).toBe("loaded");
  });

  it("keeps the Outcome on screen while a refresh is pending, through a run that never stops changing files", async () => {
    const result = await connected([], { workspace: { root: "/a", name: "a", activity: "idle" } });
    act(() => result.current.setOutcomeActive(true));
    act(() => mockWs!.receive({ type: "workspace_outcome", requestId: lastRequestId(), outcome: outcome() }));
    for (let turn = 0; turn < 3; turn += 1) {
      act(() => mockWs!.receive({ type: "directory_changed", path: "src" }));
      const requestId = JSON.parse(mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome").at(-1)!).requestId;
      const pending = result.current.state.outcome;
      expect(pending?.status === "loading" && pending.previous?.sections).toHaveLength(2);
      act(() => mockWs!.receive({ type: "directory_changed", path: "src" }));
      act(() => mockWs!.receive({ type: "workspace_outcome", requestId, outcome: outcome() }));
      await waitFor(() => expect(result.current.state.outcome?.requestId).not.toBe(requestId));
      const again = result.current.state.outcome;
      expect(again?.status === "loading" && again.previous?.sections).toHaveLength(2);
      act(() => mockWs!.receive({ type: "workspace_outcome", requestId: again!.requestId, outcome: outcome() }));
    }
  });

  it("settles queued refreshes across rapid drawer toggles and remains manually refreshable", async () => {
    const result = await connected([], { workspace: { root: "/a", name: "a", activity: "idle" } });
    act(() => result.current.setOutcomeActive(true));
    const firstId = lastRequestId();
    act(() => {
      result.current.setOutcomeActive(false);
      result.current.setOutcomeActive(true);
      result.current.setOutcomeActive(false);
      result.current.setOutcomeActive(true);
    });
    act(() => mockWs!.receive({ type: "workspace_outcome", requestId: firstId, outcome: outcome() }));
    await waitFor(() => expect(mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome")).toHaveLength(2));
    const trailingId = lastRequestId();
    act(() => mockWs!.receive({ type: "workspace_outcome", requestId: trailingId, outcome: outcome() }));
    act(() => result.current.refreshOutcome());
    await waitFor(() => expect(mockWs!.sent.filter((frame) => JSON.parse(frame).type === "get_outcome")).toHaveLength(3));
  });
});

// ---------------------------------------------------------------------------
// Connect lifecycle
// ---------------------------------------------------------------------------
describe("connect lifecycle", () => {
  it("creates a WebSocket to the default URL", () => {
    renderHook(() => useAgent());

    expect(mockWs).not.toBeNull();
    expect(mockWs!.url).toMatch(/\/ws$/);
  });

  it("transitions to connected when the socket opens", async () => {
    const { result } = renderHook(() => useAgent());

    act(() => mockWs!.open());

    await waitFor(() => expect(result.current.state.connected).toBe(true));
  });

  it("has no conversation to write to until the server has sent one, on every connection", async () => {
    const result = await connected();
    expect(result.current.state.conversationReady).toBe(true);

    const first = mockWs!;
    act(() => first.disconnect(1006));
    expect(result.current.state.conversationReady).toBe(false);

    await waitFor(() => expect(mockWs).not.toBe(first), { timeout: 5_000 });
    act(() => mockWs!.open());
    expect(result.current.state.connected).toBe(true);
    expect(result.current.state.conversationReady).toBe(false);

    act(() => mockWs!.receive({ type: "hello", sessionId: "sess_1", branding: {}, model: "", models: [], commands: [], items: [] }));
    expect(result.current.state.conversationReady).toBe(true);
  });

  it("transitions to disconnected when the socket closes", async () => {
    const { result } = renderHook(() => useAgent());

    act(() => mockWs!.open());
    await waitFor(() => expect(result.current.state.connected).toBe(true));

    act(() => mockWs!.disconnect(1000));
    await waitFor(() => expect(result.current.state.connected).toBe(false));
  });

  /**
   * An embedding host names the project its widget shows; the widget never offers
   * to change it. The name has to reach the server on the upgrade, because that
   * is the only moment the binding is decided — and a widget that silently showed
   * the server's default project instead would look like it worked.
   */
  it("names the workspace on the upgrade when the host supplies one", () => {
    renderHook(() => useAgent("", undefined, true, "/srv/beta"));

    expect(new URL(mockWs!.url).searchParams.get("workspace")).toBe("/srv/beta");
  });

  it("names no workspace when the host supplies none", () => {
    renderHook(() => useAgent("", undefined, true));

    expect(new URL(mockWs!.url).searchParams.has("workspace")).toBe(false);
  });

  it("carries the token and the workspace together", () => {
    renderHook(() => useAgent("http://example.test", "s3cret", true, "/srv/beta"));

    const params = new URL(mockWs!.url).searchParams;
    expect(params.get("token")).toBe("s3cret");
    expect(params.get("workspace")).toBe("/srv/beta");
  });

  it("shows authRequired when closed with code 4401", async () => {
    const { result } = renderHook(() => useAgent());

    act(() => mockWs!.open());
    await waitFor(() => expect(result.current.state.connected).toBe(true));

    act(() => mockWs!.disconnect(4401));
    await waitFor(() => expect(result.current.state.authRequired).toBe(true));
  });
});

// ---------------------------------------------------------------------------
// Hello message (session snapshot)
// ---------------------------------------------------------------------------
describe("switching projects", () => {
  /** The snapshot a switch answers with, as the server sends it. */
  function switched(root: string) {
    return {
      type: "workspace_switched",
      sessionId: `session-${root}`,
      branding: {},
      model: "",
      thinkingLevel: "off",
      models: [],
      commands: [],
      isStreaming: false,
      items: [],
      contextUsage: null,
      gitAvailable: false,
      workspace: { root, name: root.split("/").pop(), activity: "idle", needsAttention: false },
      workspaces: [
        { root: "/srv/alpha", name: "alpha", activity: "idle", needsAttention: false },
        { root: "/srv/beta", name: "beta", activity: "idle", needsAttention: false },
      ],
    };
  }

  it("forgets the screen the project was left on", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());

    // A file open, a diff up, a tree expanded — none of it belongs to the project
    // being switched to, and carrying it across would show one project's file
    // under another's conversation.
    act(() => result.current.readFile("notes.md"));
    const requestId = (JSON.parse(mockWs!.sent[mockWs!.sent.length - 1]) as { requestId: string }).requestId;
    act(() => mockWs!.receive({ type: "file_content", requestId, path: "notes.md", content: "hi", size: 2, mtimeMs: 1 }));
    await waitFor(() => expect(result.current.state.openFile?.status).toBe("loaded"));

    act(() => mockWs!.receive(switched("/srv/beta")));

    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/beta"));
    expect(result.current.state.openFile).toBeNull();
    expect(result.current.state.gitDiff).toBeNull();
    expect(result.current.state.fileTree).toEqual({});
  });

  it("keeps the project list current as activity arrives from elsewhere", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    act(() => mockWs!.receive(switched("/srv/beta")));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/beta"));

    act(() =>
      mockWs!.receive({
        type: "workspace_activity",
        workspaces: [
          { root: "/srv/alpha", name: "alpha", activity: "working", needsAttention: false },
          { root: "/srv/beta", name: "beta", activity: "waiting", needsAttention: true },
        ],
      }),
    );

    await waitFor(() => expect(result.current.state.workspaces[0].activity).toBe("working"));
    // The bound project's own entry follows the list, or the header would show a
    // state the menu contradicts.
    expect(result.current.state.workspace?.needsAttention).toBe(true);
  });

  /** The frames this client sent, newest last, as objects. */
  function sentFrames() {
    return mockWs!.sent.map((raw) => JSON.parse(raw) as ClientMessage);
  }

  it("asks for another project, and fades the conversation while it waits", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    act(() => mockWs!.receive(switched("/srv/beta")));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/beta"));

    act(() => result.current.switchWorkspace("/srv/alpha"));

    expect(sentFrames().at(-1)).toEqual({ type: "switch_workspace", root: "/srv/alpha" });
    // Fading rather than emptying: a blank pane makes a switch read as a reload.
    expect(result.current.state.switching).toBe(true);
  });

  it("says nothing when the project asked for is the one already bound", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    act(() => mockWs!.receive(switched("/srv/beta")));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/beta"));
    const before = mockWs!.sent.length;

    act(() => result.current.switchWorkspace("/srv/beta"));

    // A round trip that answers with the snapshot already on screen would still
    // fade the conversation and throw the open file away.
    expect(mockWs!.sent.length).toBe(before);
    expect(result.current.state.switching).toBe(false);
  });

  // openlore: scenario=FilesBeforeTheAgent spec=multi-project-workspaces
  it("shows a project's files while its agent starts, and keeps them when the agent arrives", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    act(() => mockWs!.receive(switched("/srv/beta")));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/beta"));

    act(() => result.current.switchWorkspace("/srv/alpha"));
    act(() => mockWs!.receive({ ...switched("/srv/alpha"), type: "workspace_starting", sessionId: "", agentStarting: true }));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/alpha"));
    expect(result.current.state.agentStarting).toBe(true);
    expect(result.current.state.switching).toBe(false);

    // The user works with alpha's files before its agent is there.
    act(() => result.current.listDirectory(""));
    const listing = JSON.parse(mockWs!.sent.at(-1)!) as { requestId: string };
    act(() => mockWs!.receive({ type: "directory_listing", requestId: listing.requestId, path: "", entries: [{ name: "alpha.md", type: "file" }] }));
    await waitFor(() => expect(result.current.state.fileTree[""]).toHaveLength(1));

    // The agent is ready: its conversation arrives, and the tree stays.
    act(() => mockWs!.receive({ ...switched("/srv/alpha"), items: [{ kind: "user", text: "hi" }] }));
    await waitFor(() => expect(result.current.state.agentStarting).toBe(false));
    expect(result.current.state.items).toHaveLength(1);
    expect(result.current.state.fileTree[""]).toEqual([{ name: "alpha.md", type: "file" }]);
  });

  it("drops the tree as before when the next project is another one", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    act(() => mockWs!.receive({ ...switched("/srv/alpha"), type: "workspace_starting", sessionId: "", agentStarting: true }));
    await waitFor(() => expect(result.current.state.agentStarting).toBe(true));
    act(() => result.current.listDirectory(""));
    const listing = JSON.parse(mockWs!.sent.at(-1)!) as { requestId: string };
    act(() => mockWs!.receive({ type: "directory_listing", requestId: listing.requestId, path: "", entries: [{ name: "alpha.md", type: "file" }] }));
    await waitFor(() => expect(result.current.state.fileTree[""]).toHaveLength(1));

    act(() => mockWs!.receive(switched("/srv/beta")));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/beta"));
    expect(result.current.state.fileTree[""]).not.toEqual([{ name: "alpha.md", type: "file" }]);
    expect(result.current.state.agentStarting).toBe(false);
  });

  // openlore: scenario=TheLastSwitchWins spec=multi-project-workspaces
  it("asks to come back to the bound project while a switch away is still in flight", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    act(() => mockWs!.receive(switched("/srv/beta")));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/beta"));

    act(() => result.current.switchWorkspace("/srv/alpha"));
    // Changed their mind before alpha answered: the server must hear it, or alpha,
    // answering later, takes the view to the project the user just left.
    act(() => result.current.switchWorkspace("/srv/beta"));

    expect(sentFrames().slice(-2)).toEqual([
      { type: "switch_workspace", root: "/srv/alpha" },
      { type: "switch_workspace", root: "/srv/beta" },
    ]);
  });

  it("opens a directory as a project, and waits the same way a switch does", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    act(() => mockWs!.receive(switched("/srv/beta")));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/beta"));

    act(() => result.current.openProject("/srv/gamma"));

    expect(sentFrames().at(-1)).toEqual({ type: "open_project", root: "/srv/gamma" });
    expect(result.current.state.switching).toBe(true);
  });

  it("closes a project without disturbing the one on screen", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    act(() => mockWs!.receive(switched("/srv/beta")));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/beta"));

    act(() => result.current.closeProject("/srv/alpha"));

    expect(sentFrames().at(-1)).toEqual({ type: "close_project", root: "/srv/alpha" });
    // Closing another project changes nothing here — and the server refuses it
    // outright while that project is streaming.
    expect(result.current.state.switching).toBe(false);
    expect(result.current.state.workspace?.root).toBe("/srv/beta");
  });

  it("sends a package update, keeps its answer, and marks a restart until the next snapshot", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    act(() => mockWs!.receive(switched("/srv/alpha")));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/alpha"));

    const packages = [{ source: "npm:openlore", name: "openlore", scope: "user", installed: "3.1.1", check: { state: "newer", latest: "3.2.0" } }];
    act(() => mockWs!.receive({ type: "pi_packages", packages }));
    expect(result.current.state.piPackages).toEqual(packages);

    act(() => result.current.updatePiPackage("npm:openlore"));
    const frame = sentFrames().at(-1) as { type: string; source: string; requestId: string };
    expect(frame).toMatchObject({ type: "update_pi_package", source: "npm:openlore" });
    expect(result.current.state.piPackageUpdate).toMatchObject({ status: "pending", source: "npm:openlore" });

    act(() => mockWs!.receive({ type: "pi_package_update_result", requestId: "someone-else", outcome: "failed", message: "x" }));
    expect(result.current.state.piPackageUpdate?.status).toBe("pending");
    act(() => mockWs!.receive({ type: "pi_package_update_result", requestId: frame.requestId, outcome: "installed", message: "installed — restart" }));
    expect(result.current.state.piPackageUpdate).toMatchObject({ status: "installed", message: "installed — restart" });

    act(() => result.current.restartServer());
    expect(sentFrames().at(-1)).toEqual({ type: "restart_server" });
    act(() => mockWs!.receive({ type: "server_restarting" }));
    expect(result.current.state.serverRestarting).toBe(true);
    act(() => mockWs!.receive(switched("/srv/alpha")));
    expect(result.current.state.serverRestarting).toBe(false);
  });

  it("looks a package up, installs, removes and restores it, keeping only the answers it asked for", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    act(() => mockWs!.receive(switched("/srv/alpha")));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/alpha"));

    act(() => result.current.lookupPiPackage("openlore", "2.3.0", "project"));
    const lookup = sentFrames().at(-1) as { requestId: string };
    expect(lookup).toMatchObject({ type: "lookup_pi_package", name: "openlore", version: "2.3.0", scope: "project" });
    expect(result.current.state.piPackageLookup).toMatchObject({ status: "pending", name: "openlore", scope: "project" });
    act(() => mockWs!.receive({ type: "pi_package_lookup_result", requestId: "stale", outcome: "refused", message: "x" }));
    expect(result.current.state.piPackageLookup?.status).toBe("pending");
    act(() => mockWs!.receive({ type: "pi_package_lookup_result", requestId: lookup.requestId, outcome: "found", version: "2.3.0", message: "openlore 2.3.0" }));
    expect(result.current.state.piPackageLookup).toMatchObject({ status: "found", resolved: "2.3.0", version: "2.3.0" });

    // A refusal keeps what was asked, so the form can show it beside the typed name.
    act(() => result.current.lookupPiPackage("nope-xyz", undefined, "user"));
    const refused = sentFrames().at(-1) as { requestId: string };
    expect(refused).not.toHaveProperty("version");
    act(() => mockWs!.receive({ type: "pi_package_lookup_result", requestId: refused.requestId, outcome: "refused", message: "nope-xyz was not found on the registry" }));
    expect(result.current.state.piPackageLookup).toMatchObject({ status: "refused", name: "nope-xyz", message: "nope-xyz was not found on the registry" });

    // Closed, a late answer is ignored.
    act(() => result.current.lookupPiPackage("openlore", undefined, "user"));
    const late = sentFrames().at(-1) as { requestId: string };
    act(() => result.current.closePiPackageLookup());
    act(() => mockWs!.receive({ type: "pi_package_lookup_result", requestId: late.requestId, outcome: "found", version: "2.4.1", message: "openlore 2.4.1" }));
    expect(result.current.state.piPackageLookup).toBeNull();

    act(() => result.current.lookupPiPackage("openlore", undefined, "user"));
    act(() => result.current.installPiPackage("openlore", undefined, "user", "2.4.1"));
    const install = sentFrames().at(-1) as { requestId: string };
    expect(install).toMatchObject({ type: "install_pi_package", name: "openlore", scope: "user", confirmed: "2.4.1" });
    expect(result.current.state.piPackageChange).toMatchObject({ status: "pending", key: "user:openlore", action: "install" });
    act(() => mockWs!.receive({ type: "pi_package_change_result", requestId: install.requestId, outcome: "installed", message: "openlore 2.4.1 is installed" }));
    expect(result.current.state.piPackageChange).toMatchObject({ status: "installed", key: "user:openlore" });
    expect(result.current.state.piPackageLookup).toBeNull();

    const entry = { source: "npm:pi-landstrip", name: "pi-landstrip", scope: "project" as const, installed: "0.9.0" };
    act(() => result.current.removePiPackage(entry));
    const remove = sentFrames().at(-1) as { requestId: string };
    expect(remove).toMatchObject({ type: "remove_pi_package", source: "npm:pi-landstrip", scope: "project" });
    act(() => mockWs!.receive({ type: "pi_package_change_result", requestId: remove.requestId, outcome: "removed", message: "removed" }));
    expect(result.current.state.piPackageChange).toMatchObject({ status: "removed", key: "project:pi-landstrip", action: "remove" });

    // A newer list speaks for itself: a settled answer about the old one is dropped.
    act(() => mockWs!.receive({ type: "pi_packages", packages: [] }));
    expect(result.current.state.piPackageChange).toBeNull();

    act(() => result.current.restorePiPackage({ ...entry, installed: undefined, removed: true, loaded: "0.9.0" } as never));
    expect(sentFrames().at(-1)).toMatchObject({ type: "restore_pi_package", name: "pi-landstrip", scope: "project" });

    // Another project: its list, its form and its answers are not this one's.
    act(() => mockWs!.receive({ type: "pi_packages", packages: [entry] }));
    act(() => result.current.lookupPiPackage("openlore", undefined, "project"));
    act(() => mockWs!.receive(switched("/srv/beta")));
    expect(result.current.state.piPackages).toBeNull();
    expect(result.current.state.piPackageLookup).toBeNull();
    expect(result.current.state.piPackageChange).toBeNull();
  });

  it("keeps each reply block's profile statement by key, until the next snapshot restates them", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    act(() => mockWs!.receive(switched("/srv/alpha")));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/alpha"));

    const conformance = { profile: "acme/requirements", state: "conforms", openValues: 0 };
    act(() => mockWs!.receive({ type: "reply_structured_conformance", key: "sx-1", conformance }));
    expect(result.current.state.replyConformance).toEqual({ "sx-1": conformance });

    // Another project's registry says nothing about this one's blocks.
    act(() => mockWs!.receive(switched("/srv/beta")));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/beta"));
    expect(result.current.state.replyConformance).toEqual({});
  });

  it("holds the project's kind colours across its own snapshots, and drops them for another project", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    act(() => mockWs!.receive(switched("/srv/alpha")));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/alpha"));
    expect(result.current.state.structuredAppearance).toBeNull();

    const appearance = { kinds: { SRR: { color: "#dc2626" } } };
    act(() => mockWs!.receive({ type: "structured_appearance", appearance }));
    expect(result.current.state.structuredAppearance).toEqual(appearance);

    // A snapshot of the same project keeps them until the server says again: no flash.
    act(() => mockWs!.receive({ ...switched("/srv/alpha"), type: "session_replaced" }));
    expect(result.current.state.structuredAppearance).toEqual(appearance);
    act(() => mockWs!.receive({ type: "structured_appearance", appearance: null }));
    expect(result.current.state.structuredAppearance).toBeNull();

    act(() => mockWs!.receive({ type: "structured_appearance", appearance }));
    act(() => mockWs!.receive(switched("/srv/beta")));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/beta"));
    expect(result.current.state.structuredAppearance).toBeNull();
  });

  it("starts, reaches and closes a side session by its id, and a project by its root", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    act(() => mockWs!.receive(switched("/srv/alpha")));
    await waitFor(() => expect(result.current.state.workspace?.root).toBe("/srv/alpha"));

    act(() => result.current.openSideSession("/srv/alpha"));
    expect(sentFrames().at(-1)).toEqual({ type: "open_side_session", root: "/srv/alpha" });
    expect(result.current.state.switching).toBe(true);

    const side = { root: "/srv/alpha", id: "/srv/alpha#side-1", sideOf: "/srv/alpha", label: "side session 1", name: "alpha · side session 1", activity: "idle", needsAttention: false };
    act(() => mockWs!.receive({ ...switched("/srv/alpha"), workspace: side }));
    await waitFor(() => expect(result.current.state.workspace?.id).toBe("/srv/alpha#side-1"));

    // Same root, other workspace: this is a switch, not a no-op.
    act(() => result.current.switchWorkspace("/srv/alpha"));
    expect(sentFrames().at(-1)).toEqual({ type: "switch_workspace", root: "/srv/alpha" });
    act(() => result.current.closeProject("/srv/alpha", "/srv/alpha#side-1"));
    expect(sentFrames().at(-1)).toEqual({ type: "close_project", root: "/srv/alpha", id: "/srv/alpha#side-1" });
  });
});

describe("hello message handling", () => {
  it("populates state from a hello message", async () => {
    const { result } = renderHook(() => useAgent());

    act(() => mockWs!.open());
    await waitFor(() => expect(result.current.state.connected).toBe(true));

    act(() =>
      mockWs!.receive({
        type: "hello",
        sessionId: "sess_abc",
        branding: { title: "Test" },
        model: "claude-sonnet-4",
        thinkingLevel: "off",
        models: [],
        commands: [],
        isStreaming: false,
        items: [
          { kind: "user", text: "hello", images: [] },
          { kind: "assistant", blocks: [], streaming: false },
        ],
        contextUsage: null,
        gitAvailable: false,
      }),
    );

    await waitFor(() => {
      expect(result.current.state.sessionId).toBe("sess_abc");
    });
    expect(result.current.state.branding.title).toBe("Test");
    expect(result.current.state.items).toHaveLength(2);
  });

  it("keeps WebSocket branding when the earlier HTTP request settles without branding", async () => {
    let settleBranding!: (response: { ok: boolean }) => void;
    vi.stubGlobal("fetch", () => new Promise<{ ok: boolean }>((resolve) => (settleBranding = resolve)));
    const { result } = renderHook(() => useAgent());

    act(() =>
      mockWs!.receive({
        type: "hello",
        sessionId: "sess_abc",
        branding: { title: "From WebSocket" },
        model: "",
        thinkingLevel: "off",
        models: [],
        commands: [],
        isStreaming: false,
        items: [],
        contextUsage: null,
        gitAvailable: false,
      }),
    );
    await waitFor(() => expect(result.current.state.branding.title).toBe("From WebSocket"));

    await act(async () => settleBranding({ ok: false }));

    expect(result.current.state.brandingReady).toBe(true);
    expect(result.current.state.branding.title).toBe("From WebSocket");
  });
});

describe("the prompt bubble, before the server has echoed it", () => {
  it("appears as soon as it is sent", async () => {
    // The server broadcasts `user` only once the runtime accepts the prompt —
    // after session creation, runtime start-up, and the wait for a loaded
    // provider to take the request. Until this, those seconds showed nothing:
    // the composer emptied and the transcript did not move.
    const result = await connected();
    act(() => result.current.prompt("what does this repo do?"));
    expect(result.current.state.pendingPrompt).toEqual({ text: "what does this repo do?" });
    // It is not in `items`: `user_entries` pairs bubbles to persisted entry ids
    // counting from the end, and an unsent one would take its neighbour's id.
    expect(result.current.state.items).toEqual([]);
    expect(JSON.parse(mockWs!.sent[mockWs!.sent.length - 1])).toEqual({
      type: "prompt",
      text: "what does this repo do?",
    });
  });

  it("gives way to the real bubble, without doubling it", async () => {
    const result = await connected();
    act(() => result.current.prompt("hello"));
    act(() => mockWs!.receive({ type: "user", text: "hello" }));
    expect(result.current.state.pendingPrompt).toBeNull();
    expect(result.current.state.items).toEqual([{ kind: "user", text: "hello" }]);
  });

  it("is not shown for an extension command, which the server handles and never echoes", async () => {
    // btw-side-question: AHandledCommandIsNotEchoed. With no echo to replace it, a
    // placeholder would stand there as a message the agent was never sent.
    const result = await connected([], {
      commands: [
        { name: "btw", description: "side question", source: "extension" },
        { name: "review", description: "a template", source: "prompt" },
      ],
    });
    act(() => result.current.prompt("/btw where are you at?"));
    expect(result.current.state.pendingPrompt).toBeNull();
    expect(JSON.parse(mockWs!.sent[mockWs!.sent.length - 1])).toEqual({ type: "prompt", text: "/btw where are you at?" });
    // A prompt template is expanded into a real message: it keeps its placeholder.
    act(() => result.current.prompt("/review the diff"));
    expect(result.current.state.pendingPrompt).toEqual({ text: "/review the diff" });
  });

  it("carries its attachments while it waits", async () => {
    const result = await connected();
    const images = [{ dataUrl: "data:image/png;base64,AAA", name: "shot.png" }];
    act(() => result.current.prompt("look", images as never));
    expect(result.current.state.pendingPrompt).toEqual({ text: "look", images });
  });

  it("disappears when the server refuses the prompt", async () => {
    // A refusal is an `error` and never a `user`. Left behind, the placeholder
    // would stand there as a message that was never sent.
    const result = await connected();
    act(() => result.current.prompt("during a session switch"));
    act(() => mockWs!.receive({ type: "error", message: "Session change already in progress" }));
    expect(result.current.state.pendingPrompt).toBeNull();
    expect(result.current.state.items).toEqual([]);
  });

  it("does not survive a snapshot that says what the conversation contains", async () => {
    const result = await connected();
    act(() => result.current.prompt("sent just before the switch"));
    act(() =>
      mockWs!.receive({
        type: "session_replaced",
        sessionId: "sess_2",
        branding: {},
        model: "",
        thinkingLevel: "off",
        models: [],
        commands: [],
        isStreaming: false,
        items: [],
        contextUsage: null,
        gitAvailable: false,
      }),
    );
    expect(result.current.state.pendingPrompt).toBeNull();
  });

  describe("for an edited prompt", () => {
    const rewound = (items: unknown[] = []) => ({
      type: "session_replaced",
      sessionId: "sess_1",
      branding: {},
      model: "",
      thinkingLevel: "off",
      models: [],
      commands: [],
      isStreaming: false,
      items,
      contextUsage: null,
      gitAvailable: false,
    });
    const exchange = [
      { kind: "user", text: "first" },
      { kind: "assistant", text: "answer" },
    ];

    it("stays on screen across the rewind, until the server echoes it", async () => {
      // `edit_prompt` rewinds, broadcasts the rewound conversation, and only then sends the
      // new text — echoed once the agent accepts it, seconds later. The snapshot emptied the
      // conversation from the edited message on, and the message was nowhere meanwhile.
      const result = await connected(exchange);
      act(() => result.current.editPrompt("e1", "first, reworded"));
      expect(result.current.state.pendingPrompt?.text).toBe("first, reworded");
      expect(JSON.parse(mockWs!.sent[mockWs!.sent.length - 1])).toEqual({ type: "edit_prompt", entryId: "e1", text: "first, reworded" });

      act(() => mockWs!.receive(rewound()));
      expect(result.current.state.items).toEqual([]);
      expect(result.current.state.pendingPrompt).toEqual({ text: "first, reworded", rewinding: true });

      act(() => mockWs!.receive({ type: "user", text: "first, reworded" }));
      expect(result.current.state.pendingPrompt).toBeNull();
      expect(result.current.state.items).toEqual([{ kind: "user", text: "first, reworded" }]);
    });

    it("keeps its pictures across the rewind", async () => {
      const images = [{ data: "aGk=", mimeType: "image/png" }];
      const result = await connected(exchange);
      act(() => result.current.editPrompt("e1", "look again", images));
      act(() => mockWs!.receive(rewound()));
      expect(result.current.state.pendingPrompt).toEqual({ text: "look again", images, rewinding: true });
    });

    it("waits across every snapshot of the rewind — the server sends two — until its echo", async () => {
      // Kept across only the first, the bubble was gone between the second and the echo: the
      // intermittent `sent-prompt-edit` e2e, which watches every change of the page.
      const result = await connected(exchange);
      act(() => result.current.editPrompt("e1", "first, reworded"));
      act(() => mockWs!.receive(rewound()));
      act(() => mockWs!.receive(rewound()));
      expect(result.current.state.pendingPrompt?.text).toBe("first, reworded");
      act(() => mockWs!.receive({ type: "user", text: "first, reworded" }));
      expect(result.current.state.pendingPrompt).toBeNull();
    });

    it("a prompt that is no edit does not wait across a snapshot", async () => {
      const result = await connected(exchange);
      act(() => result.current.prompt("plain"));
      act(() => mockWs!.receive(rewound()));
      expect(result.current.state.pendingPrompt).toBeNull();
    });

    it("goes when the edit is refused, with the conversation left as it was", async () => {
      const result = await connected(exchange);
      act(() => result.current.editPrompt("e1", "first, reworded"));
      act(() => mockWs!.receive({ type: "error", message: "Cannot edit a message while the agent is running" }));
      expect(result.current.state.pendingPrompt).toBeNull();
      expect(result.current.state.items).toEqual(exchange);
    });

    it("goes when an extension vetoes the rewind", async () => {
      const result = await connected(exchange);
      act(() => result.current.editPrompt("e1", "first, reworded"));
      act(() => mockWs!.receive({ type: "error", message: "Edit cancelled — the conversation was not rewound" }));
      expect(result.current.state.pendingPrompt).toBeNull();
      expect(result.current.state.items).toEqual(exchange);
    });
  });
});

describe("Sub-agents", () => {
  it("keeps the list and the conversation it is sent, and starts again from a snapshot's", async () => {
    const result = await connected();
    const agent = { id: "a", name: "Explore", task: "Survey", status: "running", startedAt: 1, toolCalls: 0 };
    act(() => {
      mockWs!.receive({ type: "sub_agents", agents: [agent] });
      mockWs!.receive({ type: "sub_agent_conversation", id: "a", items: [{ kind: "user", text: "Survey" }], omitted: 3 });
    });
    await waitFor(() => expect(result.current.state.subAgents).toEqual([agent]));
    expect(result.current.state.subAgentConversation).toEqual({ id: "a", items: [{ kind: "user", text: "Survey" }], omitted: 3 });
    act(() => result.current.watchSubAgent("a"));
    expect(JSON.parse(mockWs!.sent.at(-1)!)).toEqual({ type: "watch_sub_agent", id: "a" });
    const snapshot = { sessionId: "s2", branding: {}, model: "", thinkingLevel: "off", models: [], commands: [], items: [], isStreaming: false, contextUsage: null, gitAvailable: false };
    act(() => mockWs!.receive({ type: "session_replaced", ...snapshot }));
    await waitFor(() => expect(result.current.state.subAgents).toEqual([]));
    expect(result.current.state.subAgentConversation).toBeNull();
  });
});

describe("Work Plan synchronization", () => {
  it("applies live changes and replaces the plan with the selected session snapshot", async () => {
    const result = await connected();
    const first = { version: 1, id: "first", title: "First", updatedAt: "2026-08-23T00:00:00.000Z", tasks: [] };
    act(() => mockWs!.receive({ type: "work_plan_changed", workPlan: first }));
    await waitFor(() => expect(result.current.state.workPlan?.id).toBe("first"));

    act(() => mockWs!.receive({
      type: "session_replaced",
      sessionId: "sess_2",
      branding: {},
      model: "",
      thinkingLevel: "off",
      models: [],
      commands: [],
      isStreaming: false,
      items: [],
      workPlan: null,
      gitAvailable: false,
    }));
    await waitFor(() => expect(result.current.state.sessionId).toBe("sess_2"));
    expect(result.current.state.workPlan).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Streaming
// ---------------------------------------------------------------------------
describe("streaming", () => {
  it("tracks agent_start / agent_end", async () => {
    const { result } = renderHook(() => useAgent());

    act(() => mockWs!.open());
    await waitFor(() => expect(result.current.state.connected).toBe(true));

    // Send a hello to establish the session
    act(() =>
      mockWs!.receive({
        type: "hello",
        sessionId: "sess_1",
        branding: {},
        model: "",
        thinkingLevel: "off",
        models: [],
        commands: [],
        isStreaming: false,
        items: [],
        contextUsage: null,
        gitAvailable: false,
      }),
    );
    await waitFor(() => expect(result.current.state.sessionId).toBe("sess_1"));

    // Agent starts
    act(() => mockWs!.receive({ type: "agent_start" }));
    await waitFor(() => expect(result.current.state.isStreaming).toBe(true));

    // Block delta
    act(() =>
      mockWs!.receive({
        type: "block_delta",
        contentIndex: 0,
        block: "text",
        delta: "Hello ",
      }),
    );
    act(() =>
      mockWs!.receive({
        type: "block_delta",
        contentIndex: 0,
        block: "text",
        delta: "world!",
      }),
    );

    await waitFor(() => {
      const items = result.current.state.items;
      expect(items).toHaveLength(1);
      const last = items[0];
      if (last.kind === "assistant") {
        expect(last.blocks[0].text).toBe("Hello world!");
      }
    });

    // Agent ends
    act(() =>
      mockWs!.receive({
        type: "assistant_end",
        item: { kind: "assistant", blocks: [{ type: "text", text: "Hello world!" }], streaming: false },
      }),
    );
    act(() => mockWs!.receive({ type: "agent_end" }));
    await waitFor(() => expect(result.current.state.isStreaming).toBe(false));
  });
});

describe("the times of a turn", () => {
  const thinking = (delta: string) => act(() => mockWs!.receive({ type: "block_delta", block: "thinking", contentIndex: 0, delta }));

  // openlore: scenario=TheReasoningIsTimed spec=conversation-turns
  it("TheReasoningIsTimed: from its first piece to its last, kept when the finished message replaces it", async () => {
    const result = await connected();
    const clock = vi.spyOn(Date, "now");
    try {
      clock.mockReturnValue(10_000);
      act(() => mockWs!.receive({ type: "agent_start" }));
      act(() => mockWs!.receive({ type: "assistant_start" }));
      thinking("one ");
      clock.mockReturnValue(15_000);
      thinking("two");
      // Writing a long call after it is not thinking.
      clock.mockReturnValue(60_000);
      act(() => mockWs!.receive({ type: "assistant_end", item: { kind: "assistant", blocks: [{ type: "thinking", text: "one two", contentIndex: 0 }] } }));
      const last = result.current.state.items.at(-1);
      expect(last).toEqual({ kind: "assistant", blocks: [{ type: "thinking", text: "one two", contentIndex: 0, receivedFrom: 10_000, receivedTo: 15_000 }] });
      expect(result.current.state.turnStartedAt).toBe(10_000);
      act(() => mockWs!.receive({ type: "agent_end" }));
      expect(result.current.state.turnStartedAt).toBeNull();
    } finally {
      clock.mockRestore();
    }
  });
});

// ---------------------------------------------------------------------------
// API methods
// ---------------------------------------------------------------------------
describe("API methods", () => {
  it("TerminalRecoversAfterReconnect: restarts live tabs with their shell, latest cwd and size only once", async () => {
    const result = await connected();
    const onData = vi.fn();
    act(() => {
      result.current.subscribeTerminal("live", { onData });
      result.current.openTerminal("live", "/original", 80, 24, "git-bash");
      result.current.openTerminal("closed", "/original", 80, 24);
      result.current.closeTerminal("closed");
      result.current.openTerminal("exited", "/original", 80, 24);
      mockWs!.receive({ type: "terminal_exit", terminalId: "exited", exitCode: 0 });
      mockWs!.receive({ type: "terminal_cwd", terminalId: "live", cwd: "/latest" });
      result.current.resizeTerminal("live", 120, 40);
    });
    const previous = mockWs;
    act(() => result.current.submitToken("new-token"));
    await waitFor(() => expect(mockWs).not.toBe(previous));
    act(() => mockWs!.open());
    const hello = { type: "hello", sessionId: "sess_1", cwd: "/original", model: "", models: [], commands: [], items: [], isStreaming: false, thinkingLevel: "off", contextUsage: null, gitAvailable: false };
    act(() => mockWs!.receive(hello));
    const opens = () => mockWs!.sent.map(frame => JSON.parse(frame)).filter(frame => frame.type === "terminal_open");
    expect(opens()).toEqual([{ type: "terminal_open", terminalId: "live", cwd: "/latest", cols: 120, rows: 40, shellId: "git-bash" }]);
    expect(onData).toHaveBeenCalledWith(expect.stringContaining("starting a new terminal session"));
    act(() => mockWs!.receive(hello));
    expect(opens()).toHaveLength(1);
  });

  it("starts an account sign-in when randomUUID is unavailable on an HTTP LAN origin", async () => {
    vi.stubGlobal("crypto", {
      getRandomValues: (bytes: Uint8Array) => {
        bytes.fill(0);
        return bytes;
      },
    });
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());

    act(() => result.current.startLogin("openai-codex", "oauth"));

    expect(result.current.state.login).toMatchObject({
      flowId: "00000000-0000-4000-8000-000000000000",
      provider: "openai-codex",
      method: "oauth",
      events: [],
      done: null,
    });
    expect(JSON.parse(mockWs!.sent.at(-1)!)).toMatchObject({
      type: "start_login",
      flowId: "00000000-0000-4000-8000-000000000000",
      provider: "openai-codex",
      method: "oauth",
    });
  });

  it("submitToken stores the token and triggers reconnection", async () => {
    const { result } = renderHook(() => useAgent());

    act(() => mockWs!.open());
    await waitFor(() => expect(result.current.state.connected).toBe(true));

    // Track old socket to verify it gets replaced
    const oldWs = mockWs;

    act(() => {
      result.current.submitToken("new-token");
    });

    // Should create a new WebSocket
    await waitFor(() => {
      expect(mockWs).not.toBe(oldWs);
    });
  });

  it("prompt sends a message", async () => {
    const { result } = renderHook(() => useAgent());

    act(() => mockWs!.open());
    await waitFor(() => expect(result.current.state.connected).toBe(true));

    act(() => {
      result.current.prompt("Hello agent");
    });

    expect(mockWs!.sent).toHaveLength(1);
    const msg = JSON.parse(mockWs!.sent[0]);
    expect(msg.type).toBe("prompt");
    expect(msg.text).toBe("Hello agent");
  });

  it("abort sends an abort message", async () => {
    const { result } = renderHook(() => useAgent());

    act(() => mockWs!.open());
    await waitFor(() => expect(result.current.state.connected).toBe(true));

    act(() => {
      result.current.abort();
    });

    expect(mockWs!.sent).toHaveLength(1);
    expect(JSON.parse(mockWs!.sent[0]).type).toBe("abort");
  });
});

// ---------------------------------------------------------------------------
// user_entries — pairing bubbles to session entries
//
// The riskiest reducer in the hook: an entryId is what an edit rewinds to, so a
// mispaired bubble silently rewinds the wrong turn.
// ---------------------------------------------------------------------------
describe("user_entries pairing", () => {
  it("pairs bubbles to entries from the end", async () => {
    const result = await connected([userItem("first"), userItem("second")]);

    act(() =>
      mockWs!.receive({
        type: "user_entries",
        entries: [
          { entryId: "e1", text: "first" },
          { entryId: "e2", text: "second" },
        ],
      }),
    );

    await waitFor(() => {
      const items = result.current.state.items;
      expect(items[0].kind === "user" && items[0].entryId).toBe("e1");
      expect(items[1].kind === "user" && items[1].entryId).toBe("e2");
    });
  });

  it("pairs only the suffix when compaction dropped older entries", async () => {
    // The server keeps the whole branch; the transcript starts mid-way.
    const result = await connected([userItem("second"), userItem("third")]);

    act(() =>
      mockWs!.receive({
        type: "user_entries",
        entries: [
          { entryId: "e1", text: "first" },
          { entryId: "e2", text: "second" },
          { entryId: "e3", text: "third" },
        ],
      }),
    );

    await waitFor(() => {
      const items = result.current.state.items;
      expect(items[0].kind === "user" && items[0].entryId).toBe("e2");
      expect(items[1].kind === "user" && items[1].entryId).toBe("e3");
    });
  });

  it("stops at the first mismatch instead of shifting every id", async () => {
    // "local only" was never persisted (an extension command, an aborted steer).
    // Pairing past it would hand each older bubble its neighbour's entry.
    const result = await connected([userItem("first"), userItem("local only"), userItem("third")]);

    act(() =>
      mockWs!.receive({
        type: "user_entries",
        entries: [
          { entryId: "e1", text: "first" },
          { entryId: "e3", text: "third" },
        ],
      }),
    );

    await waitFor(() => {
      const items = result.current.state.items;
      expect(items[2].kind === "user" && items[2].entryId).toBe("e3");
      // Everything before the mismatch loses its id rather than getting a wrong one.
      expect(items[1].kind === "user" && items[1].entryId).toBeUndefined();
      expect(items[0].kind === "user" && items[0].entryId).toBeUndefined();
    });
  });

  it("drops an id that no longer pairs", async () => {
    const result = await connected([userItem("first")]);

    act(() => mockWs!.receive({ type: "user_entries", entries: [{ entryId: "e1", text: "first" }] }));
    await waitFor(() => expect(result.current.state.items[0].kind === "user" && result.current.state.items[0].entryId).toBe("e1"));

    act(() => mockWs!.receive({ type: "user_entries", entries: [{ entryId: "e9", text: "something else" }] }));
    await waitFor(() => {
      const item = result.current.state.items[0];
      expect(item.kind === "user" && "entryId" in item).toBe(false);
    });
  });
});

// ---------------------------------------------------------------------------
// Stale answers — every one of these guards a silent wrong-data bug
// ---------------------------------------------------------------------------
describe("stale responses", () => {
  it("ignores file content for a read the user has moved on from", async () => {
    const result = await connected();

    act(() => result.current.readFile("a.ts"));
    const first = lastRequestId();
    act(() => result.current.readFile("b.ts"));

    act(() =>
      mockWs!.receive({ type: "file_content", requestId: first, path: "a.ts", content: "old", size: 3, mtimeMs: 1 }),
    );

    await waitFor(() => expect(result.current.state.openFile?.status).toBe("loading"));
    expect(result.current.state.openFile?.path).toBe("b.ts");
  });

  it("ignores file search results from a superseded query", async () => {
    const result = await connected();

    act(() => result.current.searchFiles("a"));
    const first = lastRequestId();
    act(() => result.current.searchFiles("ab"));

    act(() => mockWs!.receive({ type: "file_search_results", requestId: first, results: ["stale.ts"] }));

    await waitFor(() => expect(result.current.state.fileSearch?.status).toBe("loading"));
    expect(result.current.state.fileSearch?.results).toEqual([]);
  });

  // openlore: scenario=TheExtensionPushesData spec=extension-apps
  it("gives an app's pushed data to the pages it is for", async () => {
    const result = await connected();
    const heard: string[] = [];
    const { onData } = result.current.extensionApps;
    onData("a", "t1", () => heard.push("a/t1"));
    const stop = onData("a", "t2", () => heard.push("a/t2"));
    onData("b", "t1", () => heard.push("b/t1"));
    act(() => mockWs!.receive({ type: "extension_app_data", id: "a", data: {} }));
    act(() => mockWs!.receive({ type: "extension_app_data", id: "a", data: {}, toolCallId: "t2" }));
    stop();
    act(() => mockWs!.receive({ type: "extension_app_data", id: "a", data: {} }));
    expect(heard).toEqual(["a/t1", "a/t2", "a/t2", "a/t1"]);
  });

  it("ALateAnswerIsDropped: keeps only the answer to the latest argument completion request", async () => {
    const result = await connected();

    act(() => result.current.completeArguments("mcp", "r"));
    const first = lastRequestId();
    act(() => result.current.completeArguments("mcp", "e"));
    const second = lastRequestId();

    act(() => mockWs!.receive({ type: "command_argument_completions", requestId: second, name: "mcp", argumentPrefix: "e", items: [{ value: "enable ", label: "enable" }] }));
    act(() => mockWs!.receive({ type: "command_argument_completions", requestId: first, name: "mcp", argumentPrefix: "r", items: [{ value: "reconnect ", label: "reconnect" }] }));

    await waitFor(() => expect(result.current.state.argumentCompletions?.status).toBe("loaded"));
    expect(result.current.state.argumentCompletions?.argumentPrefix).toBe("e");
    expect(result.current.state.argumentCompletions?.items).toEqual([{ value: "enable ", label: "enable" }]);
  });

  it("drops an argument completion answer that arrives after a switch to another project", async () => {
    const result = await connected();

    act(() => result.current.completeArguments("mcp", "reconnect "));
    const asked = lastRequestId();
    act(() =>
      mockWs!.receive({
        type: "workspace_switched",
        sessionId: "sess_2",
        workspace: { root: "/other", name: "other", activity: "idle" },
        workspaces: [], branding: {}, model: "", thinkingLevel: "off", models: [], commands: [], isStreaming: false, items: [],
      }),
    );
    expect(result.current.state.argumentCompletions).toBeNull();

    // The first project's servers, answered late: not this project's.
    act(() => mockWs!.receive({ type: "command_argument_completions", requestId: asked, name: "mcp", argumentPrefix: "reconnect ", items: [{ value: "reconnect github", label: "github" }] }));
    expect(result.current.state.argumentCompletions).toBeNull();
  });

  describe("content search", () => {
    const hit = { path: "src/a.ts", kind: "line", line: 2, column: 3, excerpt: "// needle" } as const;
    const switched = (root: string) => ({
      type: "workspace_switched",
      sessionId: "sess_2",
      workspace: { root, name: root, activity: "idle" },
      workspaces: [], branding: {}, model: "", thinkingLevel: "off", models: [], commands: [], isStreaming: false, items: [],
    });

    it("EmptyContentSearch: an empty or whitespace query sends nothing and shows nothing", async () => {
      const result = await connected();
      const before = mockWs!.sent.length;

      act(() => result.current.searchContent("   "));
      act(() => result.current.searchContent(""));

      expect(mockWs!.sent.length).toBe(before);
      expect(result.current.state.contentSearch).toBeNull();
    });

    it("shows the answer to the search still on screen", async () => {
      const result = await connected();

      act(() => result.current.searchContent("needle"));
      const sent = JSON.parse(mockWs!.sent.at(-1)!);
      expect(sent).toMatchObject({ type: "search_content", query: "needle" });
      expect(result.current.state.contentSearch?.status).toBe("loading");

      act(() =>
        mockWs!.receive({ type: "content_search_results", requestId: sent.requestId, query: "needle", hits: [hit], truncated: true, skipped: 1 }),
      );
      expect(result.current.state.contentSearch).toMatchObject({ status: "loaded", hits: [hit], truncated: true, skipped: 1 });
    });

    it("ignores the answer to a superseded search", async () => {
      const result = await connected();

      act(() => result.current.searchContent("nee"));
      const first = lastRequestId();
      act(() => result.current.searchContent("needle"));
      act(() => mockWs!.receive({ type: "content_search_results", requestId: first, query: "nee", hits: [hit], truncated: false, skipped: 0 }));

      expect(result.current.state.contentSearch?.status).toBe("loading");
      expect(result.current.state.contentSearch?.hits).toEqual([]);
    });

    it("WorkspaceChangesDuringSearch: an answer arriving after a switch is not shown", async () => {
      const result = await connected([], { workspace: { root: "/a", name: "a", activity: "idle" } });

      act(() => result.current.searchContent("needle"));
      const requestId = lastRequestId();
      act(() => mockWs!.receive(switched("/b")));
      expect(result.current.state.contentSearch).toBeNull();

      act(() => mockWs!.receive({ type: "content_search_results", requestId, query: "needle", hits: [hit], truncated: false, skipped: 0 }));
      expect(result.current.state.contentSearch).toBeNull();
    });

    it("a file opened at a hit carries the target once loaded, and a refresh drops it", async () => {
      const result = await connected();

      act(() => result.current.readFile("src/a.ts", undefined, { query: "needle", line: 2 }));
      const requestId = lastRequestId();
      expect(result.current.state.openFile).toMatchObject({ status: "loading", reveal: { query: "needle", line: 2 } });

      act(() => mockWs!.receive({ type: "file_content", requestId, path: "src/a.ts", content: "a\n// needle\n", size: 12, mtimeMs: 1 }));
      expect(result.current.state.openFile).toMatchObject({ status: "loaded", reveal: { query: "needle", line: 2 } });

      act(() => mockWs!.receive({ type: "file_changed", path: "src/a.ts" }));
      const refresh = lastRequestId();
      act(() => mockWs!.receive({ type: "file_content", requestId: refresh, path: "src/a.ts", content: "a\n// needle!\n", size: 13, mtimeMs: 2 }));
      expect(result.current.state.openFile?.status).toBe("loaded");
      expect(result.current.state.openFile && "reveal" in result.current.state.openFile).toBe(false);
    });
  });

  it("ignores session search results from a superseded query", async () => {
    const result = await connected();

    act(() => result.current.searchSessions("a"));
    const first = lastRequestId();
    act(() => result.current.searchSessions("ab"));

    act(() => mockWs!.receive({ type: "session_search_results", requestId: first, sessions: [{ id: "s1" }] }));

    await waitFor(() => expect(result.current.state.sessionSearch?.status).toBe("loading"));
    expect(result.current.state.sessionSearch?.results).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// File and directory creation
// ---------------------------------------------------------------------------
describe("file creation", () => {
  function lastSent() {
    return JSON.parse(mockWs!.sent[mockWs!.sent.length - 1]) as Record<string, unknown>;
  }

  it("asks for a file with its own message, never a write", async () => {
    const result = await connected();

    act(() => result.current.createFile("src/new.ts"));

    const sent = lastSent();
    expect(sent.type).toBe("create_file");
    expect(sent.path).toBe("src/new.ts");
    expect(String(sent.requestId)).toMatch(/^create:/);
  });

  it("asks for a directory with its own message", async () => {
    const result = await connected();

    act(() => result.current.createDirectory("src/newdir"));

    const sent = lastSent();
    expect(sent.type).toBe("create_directory");
    expect(sent.path).toBe("src/newdir");
  });

  it("opens the created file, empty and ready to edit", async () => {
    const result = await connected();
    act(() => result.current.createFile("src/new.ts"));

    act(() => mockWs!.receive({ type: "file_written", requestId: lastRequestId(), path: "src/new.ts", size: 0, mtimeMs: 42 }));

    await waitFor(() => {
      const file = result.current.state.openFile;
      expect(file?.status).toBe("loaded");
      expect(file?.status === "loaded" && file.content).toBe("");
      expect(file?.status === "loaded" && file.mtimeMs).toBe(42);
      expect(file?.status === "loaded" && file.justCreated).toBe(true);
    });
  });

  it("keeps a refusal on the tree instead of opening anything", async () => {
    const result = await connected();
    act(() => result.current.createFile("src/taken.ts"));

    act(() =>
      mockWs!.receive({
        type: "file_browser_error",
        requestId: lastRequestId(),
        path: "src/taken.ts",
        message: '"src/taken.ts" already exists',
        reason: "conflict",
      }),
    );

    await waitFor(() => expect(result.current.state.createError?.path).toBe("src/taken.ts"));
    expect(result.current.state.createError?.message).toMatch(/already exists/);
    expect(result.current.state.openFile).toBeNull();
  });

  it("clears the previous refusal when a new attempt starts", async () => {
    const result = await connected();
    act(() => result.current.createFile("src/taken.ts"));
    act(() =>
      mockWs!.receive({
        type: "file_browser_error",
        requestId: lastRequestId(),
        path: "src/taken.ts",
        message: "already exists",
        reason: "conflict",
      }),
    );
    await waitFor(() => expect(result.current.state.createError).not.toBeNull());

    act(() => result.current.createFile("src/other.ts"));

    expect(result.current.state.createError).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// File lifecycle operations
// ---------------------------------------------------------------------------
describe("file lifecycle operations", () => {
  function lastSent() {
    return JSON.parse(mockWs!.sent[mockWs!.sent.length - 1]) as Record<string, unknown>;
  }
  const sentCount = () => mockWs!.sent.length;

  async function withLoadedFile(path = "draft.docx") {
    const result = await connected();
    act(() => result.current.readFile(path));
    act(() =>
      mockWs!.receive({
        type: "file_content",
        requestId: lastRequestId(),
        path,
        content: "draft",
        size: 5,
        mtimeMs: 10,
      }),
    );
    await waitFor(() => expect(result.current.state.openFile?.status).toBe("loaded"));
    return result;
  }

  it("sends typed lifecycle requests with correlated ids", async () => {
    const result = await connected();

    act(() => result.current.openNative("report.docx"));
    expect(lastSent()).toMatchObject({ type: "open_native", path: "report.docx" });
    expect(String(lastSent().requestId)).toMatch(/^fileop:/);

    act(() => result.current.revealNative("docs"));
    expect(lastSent()).toMatchObject({ type: "reveal_native", path: "docs" });
    expect(String(lastSent().requestId)).toMatch(/^fileop:/);
    expect(result.current.state.fileOperation).toMatchObject({ status: "pending", operation: "reveal_native", path: "docs" });

    // The tail of a double-click is not a second request; another path is.
    const sentBefore = sentCount();
    act(() => result.current.revealNative("docs"));
    expect(sentCount()).toBe(sentBefore);
    act(() => result.current.revealNative("report.docx"));
    expect(lastSent()).toMatchObject({ type: "reveal_native", path: "report.docx" });

    act(() => result.current.renameFile("report.docx", "final.docx"));
    expect(lastSent()).toMatchObject({ type: "rename_file", path: "report.docx", name: "final.docx" });

    act(() => result.current.deleteFile("report.docx"));
    expect(lastSent()).toMatchObject({ type: "delete_file", path: "report.docx" });

    act(() => result.current.moveFile("report.docx", "archive"));
    expect(lastSent()).toMatchObject({ type: "move_file", path: "report.docx", destinationDirectory: "archive" });

    act(() => result.current.copyFile("readonly.docx", "archive"));
    expect(lastSent()).toMatchObject({ type: "copy_file", path: "readonly.docx", destinationDirectory: "archive" });
  });

  it("moves an open viewer to the acknowledged rename path", async () => {
    const result = await withLoadedFile();
    act(() => result.current.renameFile("draft.docx", "final.docx"));

    act(() =>
      mockWs!.receive({
        type: "file_operation_result",
        requestId: lastRequestId(),
        operation: "rename_file",
        previousPath: "draft.docx",
        path: "final.docx",
      }),
    );

    await waitFor(() => expect(result.current.state.openFile?.path).toBe("final.docx"));
    expect(result.current.state.fileOperation).toMatchObject({ status: "succeeded", resultPath: "final.docx" });
  });

  it("keeps a read-only source open after its copy is acknowledged", async () => {
    const result = await withLoadedFile("readonly.docx");
    act(() => result.current.copyFile("readonly.docx", "archive"));

    act(() =>
      mockWs!.receive({
        type: "file_operation_result",
        requestId: lastRequestId(),
        operation: "copy_file",
        path: "archive/readonly.docx",
      }),
    );

    await waitFor(() => expect(result.current.state.fileOperation?.status).toBe("succeeded"));
    expect(result.current.state.openFile?.path).toBe("readonly.docx");
  });

  it("does not reread a stale source path when rename notifications follow the acknowledgement", async () => {
    const result = await withLoadedFile();
    act(() => result.current.renameFile("draft.docx", "final.docx"));
    const requestId = lastRequestId();
    const sentBeforeResult = mockWs!.sent.length;

    act(() => {
      mockWs!.receive({
        type: "file_operation_result",
        requestId,
        operation: "rename_file",
        previousPath: "draft.docx",
        path: "final.docx",
      });
      mockWs!.receive({ type: "file_changed", path: "draft.docx" });
      mockWs!.receive({ type: "file_changed", path: "final.docx" });
    });

    const followUps = mockWs!.sent.slice(sentBeforeResult).map((raw) => JSON.parse(raw) as Record<string, unknown>);
    expect(followUps).not.toContainEqual(expect.objectContaining({ type: "read_file", path: "draft.docx" }));
    expect(followUps).toContainEqual(expect.objectContaining({ type: "read_file", path: "final.docx" }));
  });

  it("keeps the open file's content on screen while a self-triggered re-read is in flight", async () => {
    // Regression: file_read_started used to blank openFile to "loading" for this
    // re-read too, unmounting the rendered markdown for a moment on every save —
    // the same class of bug the file tree already guards against for directory
    // refreshes (see the "directory_changed" suite), just never carried over here.
    const result = await withLoadedFile();

    act(() => mockWs!.receive({ type: "file_changed", path: "draft.docx" }));
    expect(result.current.state.openFile).toMatchObject({ status: "loaded", path: "draft.docx", content: "draft" });

    act(() =>
      mockWs!.receive({
        type: "file_content",
        requestId: lastRequestId(),
        path: "draft.docx",
        content: "draft, edited elsewhere",
        size: 20,
        mtimeMs: 20,
      }),
    );
    expect(result.current.state.openFile).toMatchObject({ status: "loaded", content: "draft, edited elsewhere" });
  });

  it("moves an open viewer to the acknowledged destination path", async () => {
    const result = await withLoadedFile("inbox/report.docx");
    act(() => result.current.moveFile("inbox/report.docx", "archive"));

    act(() =>
      mockWs!.receive({
        type: "file_operation_result",
        requestId: lastRequestId(),
        operation: "move_file",
        previousPath: "inbox/report.docx",
        path: "archive/report.docx",
      }),
    );

    await waitFor(() => expect(result.current.state.openFile?.path).toBe("archive/report.docx"));
  });

  it("closes the viewer after the displayed file is deleted", async () => {
    const result = await withLoadedFile("delete-me.txt");
    act(() => result.current.deleteFile("delete-me.txt"));

    act(() =>
      mockWs!.receive({
        type: "file_operation_result",
        requestId: lastRequestId(),
        operation: "delete_file",
        path: "delete-me.txt",
      }),
    );

    await waitFor(() => expect(result.current.state.openFile).toBeNull());
  });

  it("keeps the viewer and exposes a correlated operation error", async () => {
    const result = await withLoadedFile();
    act(() => result.current.renameFile("draft.docx", "taken.docx"));

    act(() =>
      mockWs!.receive({
        type: "file_browser_error",
        requestId: lastRequestId(),
        path: "draft.docx",
        message: '"taken.docx" already exists',
        reason: "conflict",
      }),
    );

    await waitFor(() => expect(result.current.state.fileOperation?.status).toBe("error"));
    expect(result.current.state.openFile?.path).toBe("draft.docx");
    expect(result.current.state.fileOperation).toMatchObject({ operation: "rename_file", path: "draft.docx" });
  });

  it("sends a batch as one request and reports its refused paths in one sentence", async () => {
    const result = await connected();
    act(() => result.current.moveFiles(["a.txt", "outside/b.txt", "c.txt"], "archive"));
    expect(lastSent()).toMatchObject({ type: "move_files", paths: ["a.txt", "outside/b.txt", "c.txt"], destinationDirectory: "archive" });
    expect(result.current.state.fileOperation).toMatchObject({ status: "pending", operation: "move_file", paths: ["a.txt", "outside/b.txt", "c.txt"] });

    act(() =>
      mockWs!.receive({
        type: "file_batch_result",
        requestId: lastRequestId(),
        operation: "move_file",
        done: [
          { path: "a.txt", resultPath: "archive/a.txt" },
          { path: "c.txt", resultPath: "archive/c.txt" },
        ],
        refused: [{ path: "outside/b.txt", message: '"outside/b.txt" is outside the writable zone', reason: "denied" }],
      }),
    );

    await waitFor(() => expect(result.current.state.fileOperation?.status).toBe("error"));
    const operation = result.current.state.fileOperation;
    expect(operation?.status === "error" && operation.message).toBe('2 of 3 moved. Not moved: outside/b.txt: "outside/b.txt" is outside the writable zone');
    expect(operation?.status === "error" && operation.batch?.done).toHaveLength(2);
  });

  it("keeps the restore tokens a deletion answers, and restores them in one request", async () => {
    const result = await connected();
    act(() => result.current.deleteFile("old"));
    act(() => mockWs!.receive({ type: "file_operation_result", requestId: lastRequestId(), operation: "delete_file", path: "old", restoreToken: "a".repeat(32) }));
    await waitFor(() => expect(result.current.state.fileOperation).toMatchObject({ status: "succeeded", restoreToken: "a".repeat(32) }));

    act(() => result.current.deleteFiles(["x", "y"]));
    act(() =>
      mockWs!.receive({
        type: "file_batch_result",
        requestId: lastRequestId(),
        operation: "delete_file",
        done: [
          { path: "x", resultPath: "x", restoreToken: "b".repeat(32) },
          { path: "y", resultPath: "y", restoreToken: "c".repeat(32) },
        ],
        refused: [],
      }),
    );
    await waitFor(() => {
      const operation = result.current.state.fileOperation;
      expect(operation?.status === "succeeded" && operation.batch?.done.map((entry) => entry.restoreToken)).toEqual(["b".repeat(32), "c".repeat(32)]);
    });

    act(() => result.current.restoreDeleted(["b".repeat(32), "c".repeat(32)]));
    expect(lastSent()).toMatchObject({ type: "restore_deleted", tokens: ["b".repeat(32), "c".repeat(32)] });
    act(() =>
      mockWs!.receive({
        type: "file_batch_result",
        requestId: lastRequestId(),
        operation: "restore_deleted",
        done: [{ path: "x", resultPath: "x" }],
        refused: [{ path: "y", message: '"y" already exists', reason: "conflict" }],
      }),
    );
    await waitFor(() => expect(result.current.state.fileOperation).toMatchObject({ status: "error", operation: "restore_deleted", message: '1 of 2 restored. Not restored: y: "y" already exists' }));
  });

  it("a batch with nothing refused succeeds", async () => {
    const result = await connected();
    act(() => result.current.deleteFiles(["a.txt", "b.txt"]));
    expect(lastSent()).toMatchObject({ type: "delete_files", paths: ["a.txt", "b.txt"] });
    act(() =>
      mockWs!.receive({
        type: "file_batch_result",
        requestId: lastRequestId(),
        operation: "delete_file",
        done: [
          { path: "a.txt", resultPath: "a.txt" },
          { path: "b.txt", resultPath: "b.txt" },
        ],
        refused: [],
      }),
    );
    await waitFor(() => expect(result.current.state.fileOperation?.status).toBe("succeeded"));
  });

  it("closes the viewer when the folder holding the open file is deleted, alone or in a batch", async () => {
    const single = await withLoadedFile("docs/notes/draft.docx");
    act(() => single.current.deleteFile("docs"));
    act(() => mockWs!.receive({ type: "file_operation_result", requestId: lastRequestId(), operation: "delete_file", path: "docs" }));
    await waitFor(() => expect(single.current.state.openFile).toBeNull());

    const batch = await withLoadedFile("docs/notes/draft.docx");
    act(() => batch.current.deleteFiles(["other.txt", "docs/notes"]));
    act(() =>
      mockWs!.receive({
        type: "file_batch_result",
        requestId: lastRequestId(),
        operation: "delete_file",
        done: [
          { path: "other.txt", resultPath: "other.txt" },
          { path: "docs/notes", resultPath: "docs/notes" },
        ],
        refused: [],
      }),
    );
    await waitFor(() => expect(batch.current.state.openFile).toBeNull());
  });

  it("follows the open file when its folder is moved, and forgets the moved folder's cached listings", async () => {
    const result = await withLoadedFile("docs/notes/draft.docx");
    act(() => result.current.listDirectory("docs/notes"));
    act(() =>
      mockWs!.receive({
        type: "directory_listing",
        requestId: lastRequestId(),
        path: "docs/notes",
        entries: [{ name: "draft.docx", type: "file" }],
      }),
    );
    await waitFor(() => expect(result.current.state.fileTree["docs/notes"]).toBeDefined());

    act(() => result.current.moveFile("docs", "archive"));
    act(() =>
      mockWs!.receive({ type: "file_operation_result", requestId: lastRequestId(), operation: "move_file", previousPath: "docs", path: "archive/docs" }),
    );

    await waitFor(() => expect(result.current.state.openFile?.path).toBe("archive/docs/notes/draft.docx"));
    expect(result.current.state.fileTree["docs/notes"]).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// File writes and errors — routed by requestId prefix
// ---------------------------------------------------------------------------
describe("file writes", () => {
  async function withLoadedFile() {
    const result = await connected();
    act(() => result.current.readFile("a.ts"));
    act(() =>
      mockWs!.receive({
        type: "file_content",
        requestId: lastRequestId(),
        path: "a.ts",
        content: "before",
        size: 6,
        mtimeMs: 10,
      }),
    );
    await waitFor(() => expect(result.current.state.openFile?.status).toBe("loaded"));
    return result;
  }

  it("commits the saved buffer when the write is acknowledged", async () => {
    const result = await withLoadedFile();

    act(() => result.current.writeFile("a.ts", "after", 10));
    act(() => mockWs!.receive({ type: "file_written", requestId: lastRequestId(), size: 5, mtimeMs: 20 }));

    await waitFor(() => {
      const file = result.current.state.openFile;
      expect(file?.status === "loaded" && file.content).toBe("after");
      expect(file?.status === "loaded" && file.mtimeMs).toBe(20);
    });
  });

  it("reports a conflicting write as a retryable save error", async () => {
    const result = await withLoadedFile();

    act(() => result.current.writeFile("a.ts", "after", 10));
    act(() =>
      mockWs!.receive({
        type: "file_browser_error",
        requestId: lastRequestId(),
        path: "a.ts",
        message: "changed on disk",
        reason: "conflict",
      }),
    );

    await waitFor(() => {
      const file = result.current.state.openFile;
      expect(file?.status === "loaded" && file.saveError?.conflict).toBe(true);
      expect(file?.status === "loaded" && file.pendingSave).toBeUndefined();
      // The buffer on disk is not adopted: the editor keeps what the user typed.
      expect(file?.status === "loaded" && file.content).toBe("before");
    });
  });

  it("surfaces a lost connection instead of leaving the editor saving", async () => {
    const result = await withLoadedFile();

    act(() => result.current.writeFile("a.ts", "after", 10));
    act(() => mockWs!.disconnect(1006));

    await waitFor(() => {
      const file = result.current.state.openFile;
      expect(file?.status === "loaded" && file.pendingSave).toBeUndefined();
      expect(file?.status === "loaded" && file.saveError?.message).toMatch(/Connection lost/);
    });
  });

  it("routes a directory error to that directory, not the error banner", async () => {
    const result = await connected();

    act(() => result.current.listDirectory("src"));
    act(() =>
      mockWs!.receive({
        type: "file_browser_error",
        requestId: lastRequestId(),
        path: "src",
        message: "permission denied",
      }),
    );

    await waitFor(() => expect(result.current.state.fileTree["src"]).toEqual({ error: "permission denied" }));
    expect(result.current.state.errors).toEqual([]);
  });

  it("reports a failed read on the file preview itself", async () => {
    const result = await connected();

    act(() => result.current.readFile("missing.ts"));
    act(() =>
      mockWs!.receive({
        type: "file_browser_error",
        requestId: lastRequestId(),
        path: "missing.ts",
        message: "no such file",
      }),
    );

    await waitFor(() => expect(result.current.state.openFile?.status).toBe("error"));
  });
});

// ---------------------------------------------------------------------------
// Git
// ---------------------------------------------------------------------------
describe("git messages", () => {
  it("keys the working-tree status by path", async () => {
    const result = await connected();

    act(() =>
      mockWs!.receive({
        type: "git_status",
        repos: [{ repo: "", branch: "main", ahead: 1, behind: 0 }],
        files: [{ path: "a.ts", status: "modified" }],
      }),
    );

    await waitFor(() => expect(result.current.state.gitStatus?.files["a.ts"]).toBe("modified"));
    expect(result.current.state.gitStatus?.repos[0]?.branch).toBe("main");
  });

  it("carries every repository's branch, and files from all of them", async () => {
    const result = await connected();

    act(() =>
      mockWs!.receive({
        type: "git_status",
        repos: [
          { repo: "projA", branch: "main", ahead: 0, behind: 0 },
          { repo: "projB", branch: "release", ahead: 2, behind: 0 },
        ],
        files: [
          { path: "projA/a.ts", status: "modified" },
          { path: "projB/b.ts", status: "untracked" },
        ],
      }),
    );

    await waitFor(() => expect(result.current.state.gitStatus?.files["projA/a.ts"]).toBe("modified"));
    expect(result.current.state.gitStatus?.files["projB/b.ts"]).toBe("untracked");
    expect(result.current.state.gitStatus?.repos.map((repo) => repo.branch)).toEqual(["main", "release"]);
  });

  it("lets a scoped answer replace one repository's slice and leave the rest standing", async () => {
    const result = await connected();
    act(() =>
      mockWs!.receive({
        type: "git_status",
        repos: [
          { repo: "projA", branch: "main", ahead: 0, behind: 0 },
          { repo: "projB", branch: "release", ahead: 0, behind: 0 },
        ],
        files: [
          { path: "projA/a.ts", status: "modified" },
          { path: "projB/b.ts", status: "modified" },
        ],
      }),
    );
    await waitFor(() => expect(result.current.state.gitStatus?.files["projA/a.ts"]).toBe("modified"));

    // projA is now clean and one commit ahead; projB was not asked about at all
    act(() =>
      mockWs!.receive({
        type: "git_status",
        repo: "projA",
        repos: [{ repo: "projA", branch: "main", ahead: 1, behind: 0 }],
        files: [],
      }),
    );

    await waitFor(() => expect(result.current.state.gitStatus?.files["projA/a.ts"]).toBeUndefined());
    expect(result.current.state.gitStatus?.files["projB/b.ts"]).toBe("modified");
    expect(result.current.state.gitStatus?.repos).toEqual([
      { repo: "projA", branch: "main", ahead: 1, behind: 0 },
      { repo: "projB", branch: "release", ahead: 0, behind: 0 },
    ]);
  });

  // openlore: scenario=ARefreshSendsOnlyWhatChanged spec=git
  it("ARefreshSendsOnlyWhatChanged: applies a change answer onto the version held, and names it next time", async () => {
    const result = await connected([], { gitAvailable: true });
    await waitFor(() => expect(mockWs!.sent.some((raw) => JSON.parse(raw).type === "git_status")).toBe(true));
    const first = mockWs!.sent.map((raw) => JSON.parse(raw) as { type: string; requestId: string; base?: number }).find((f) => f.type === "git_status")!;
    expect(first.base).toBeUndefined();
    const many = Array.from({ length: 50 }, (_, i) => ({ path: `f${i}.ts`, status: "modified" as const }));
    act(() =>
      mockWs!.receive({
        type: "git_status",
        requestId: first.requestId,
        repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }],
        files: [...many, { path: "vendor", status: "untracked", atLeast: 2000 }],
        version: 4,
      }),
    );
    // Every connect-time request answered, so the next one goes out at once
    for (const raw of mockWs!.sent) {
      const frame = JSON.parse(raw) as { type: string; requestId: string };
      if (frame.type === "git_status" && frame.requestId !== first.requestId) {
        act(() => mockWs!.receive({ type: "git_status", requestId: frame.requestId, base: 4, repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }], files: [], removed: [], version: 4 }));
      }
    }
    await waitFor(() => expect(result.current.state.gitStatus?.version).toBe(4));
    expect(result.current.state.gitStatus?.atLeast).toEqual({ vendor: 2000 });

    const before = mockWs!.sent.length;
    act(() => mockWs!.receive({ type: "agent_end" } as never));
    await waitFor(() => expect(mockWs!.sent.slice(before).some((raw) => JSON.parse(raw).type === "git_status")).toBe(true));
    const again = mockWs!.sent.slice(before).map((raw) => JSON.parse(raw) as { type: string; requestId: string; base?: number }).find((f) => f.type === "git_status")!;
    expect(again.base).toBe(4);
    act(() =>
      mockWs!.receive({
        type: "git_status",
        requestId: again.requestId,
        repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }],
        files: [{ path: "new.ts", status: "untracked" }],
        removed: [],
        base: 4,
        version: 5,
      }),
    );
    await waitFor(() => expect(result.current.state.gitStatus?.version).toBe(5));
    expect(Object.keys(result.current.state.gitStatus!.files)).toHaveLength(52);
    expect(result.current.state.gitStatus?.files["f0.ts"]).toBe("modified");
    expect(result.current.state.gitStatus?.files["new.ts"]).toBe("untracked");
    expect(result.current.state.gitStatus?.atLeast).toEqual({ vendor: 2000 });
  });

  // openlore: scenario=AFileNoLongerChangedLeaves spec=git
  it("AFileNoLongerChangedLeaves: a removed path loses its badge, and a collapsed directory its count", async () => {
    const result = await connected();
    act(() =>
      mockWs!.receive({
        type: "git_status",
        repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }],
        files: [{ path: "a.ts", status: "modified" }, { path: "b.ts", status: "modified" }, { path: "vendor", status: "untracked", atLeast: 2000 }],
        version: 1,
      }),
    );
    await waitFor(() => expect(result.current.state.gitStatus?.version).toBe(1));
    act(() =>
      mockWs!.receive({
        type: "git_status",
        repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }],
        files: [],
        removed: ["a.ts", "vendor"],
        base: 1,
        version: 2,
      }),
    );
    await waitFor(() => expect(result.current.state.gitStatus?.version).toBe(2));
    expect(result.current.state.gitStatus?.files).toEqual({ "b.ts": "modified" });
    expect(result.current.state.gitStatus?.atLeast).toEqual({});
  });

  // openlore: scenario=ChangesAgainstAnotherVersionAreDropped spec=git
  it("ChangesAgainstAnotherVersionAreDropped: keeps its state and asks again in full", async () => {
    const result = await connected([], { gitAvailable: true });
    await waitFor(() => expect(mockWs!.sent.some((raw) => JSON.parse(raw).type === "git_status")).toBe(true));
    for (const raw of mockWs!.sent) {
      const frame = JSON.parse(raw) as { type: string; requestId: string };
      if (frame.type === "git_status") {
        act(() => mockWs!.receive({ type: "git_status", requestId: frame.requestId, repos: [], files: [{ path: "a.ts", status: "modified" }], version: 3 }));
      }
    }
    await waitFor(() => expect(result.current.state.gitStatus?.version).toBe(3));
    const held = result.current.state.gitStatus;
    const before = mockWs!.sent.length;
    act(() =>
      mockWs!.receive({ type: "git_status", requestId: "git:stray", repos: [], files: [{ path: "x.ts", status: "added" }], removed: ["a.ts"], base: 2, version: 9 }),
    );
    expect(result.current.state.gitStatus).toBe(held);
    await waitFor(() => expect(mockWs!.sent.slice(before).some((raw) => JSON.parse(raw).type === "git_status")).toBe(true));
    const asked = mockWs!.sent.slice(before).map((raw) => JSON.parse(raw) as { type: string; base?: number; repo?: string }).filter((f) => f.type === "git_status");
    expect(asked).toEqual([expect.not.objectContaining({ base: expect.anything() })]);
    expect(asked[0]?.repo).toBeUndefined();
  });

  // openlore: scenario=AnOutsideCommitIsAnnounced spec=git
  it("AnOutsideCommitIsAnnounced: re-reads the status of the repository the server says moved", async () => {
    await connected([], { gitAvailable: true });
    // Let the connect-time status requests go out first.
    await waitFor(() => expect(mockWs!.sent.some((raw) => JSON.parse(raw).type === "git_status")).toBe(true));
    for (const raw of mockWs!.sent) {
      const frame = JSON.parse(raw) as { type: string; requestId?: string };
      if (frame.type === "git_status") act(() => mockWs!.receive({ type: "git_status", requestId: frame.requestId, repos: [], files: [] }));
    }
    const before = mockWs!.sent.length;
    act(() => mockWs!.receive({ type: "git_changed", repo: "projB" }));
    const asked = mockWs!.sent.slice(before).map((raw) => JSON.parse(raw) as { type: string; repo?: string }).filter((frame) => frame.type === "git_status");
    expect(asked).toEqual([expect.objectContaining({ repo: "projB" })]);
  });

  // openlore: scenario=TheMapFollowsAnOutsideCommit spec=git
  it("TheMapFollowsAnOutsideCommit: asks again for the log held of the repository that moved, and only that one", async () => {
    const result = await connected([], { gitAvailable: true });
    act(() => result.current.fetchGitLog("projB"));
    const logsAfter = (from: number) =>
      mockWs!.sent.slice(from).map((raw) => JSON.parse(raw) as { type: string; repo?: string }).filter((frame) => frame.type === "git_log");

    let before = mockWs!.sent.length;
    act(() => mockWs!.receive({ type: "git_changed", repo: "projA" }));
    expect(logsAfter(before)).toEqual([]);

    before = mockWs!.sent.length;
    act(() => mockWs!.receive({ type: "git_changed", repo: "projB" }));
    expect(logsAfter(before)).toEqual([expect.objectContaining({ type: "git_log", repo: "projB" })]);
  });

  // openlore: scenario=AClosedMapIsNotAskedFor spec=git
  it("AClosedMapIsNotAskedFor: a closed history follows nothing, and opening it again asks afresh", async () => {
    const result = await connected([], { gitAvailable: true });
    const logsAfter = (from: number) =>
      mockWs!.sent.slice(from).map((raw) => JSON.parse(raw) as { type: string; repo?: string }).filter((frame) => frame.type === "git_log");
    act(() => result.current.fetchGitLog("projB"));
    act(() => result.current.closeGitLog());
    expect(result.current.state.gitLog).toBeNull();

    let before = mockWs!.sent.length;
    act(() => mockWs!.receive({ type: "git_changed", repo: "projB" }));
    expect(logsAfter(before)).toEqual([]);

    before = mockWs!.sent.length;
    act(() => result.current.fetchGitLog("projB"));
    expect(logsAfter(before)).toEqual([expect.objectContaining({ type: "git_log", repo: "projB" })]);
    expect(result.current.state.gitLog).toMatchObject({ repo: "projB", entries: null, error: null });
  });

  it("drops an answer that lands after the history closed", async () => {
    const result = await connected([], { gitAvailable: true });
    act(() => result.current.fetchGitLog("projB"));
    const requestId = lastRequestId();
    act(() => result.current.closeGitLog());
    act(() => mockWs!.receive({ type: "git_log", requestId, repo: "projB", entries: [] }));
    expect(result.current.state.gitLog).toBeNull();
  });

  // openlore: scenario=AFailedMapSaysSoInTheMenu spec=git
  it("AFailedMapSaysSoInTheMenu: the map's failure is held for its menu, and the conversation's banner is unchanged", async () => {
    const result = await connected([], { gitAvailable: true });
    act(() => result.current.fetchGitLog("projB"));
    const requestId = lastRequestId();
    act(() => mockWs!.receive({ type: "git_error", requestId, message: "git log took longer than 10 s and was stopped" }));
    expect(result.current.state.gitLog).toMatchObject({ repo: "projB", entries: null, error: "git log took longer than 10 s and was stopped" });
    expect(result.current.state.errors).toEqual([]);
  });

  it("a background refresh that fails while the history is open lands in the menu, not the banner", async () => {
    const result = await connected([], { gitAvailable: true });
    act(() => result.current.fetchGitLog("projB"));
    act(() => mockWs!.receive({ type: "git_log", requestId: lastRequestId(), repo: "projB", entries: [] }));
    act(() => mockWs!.receive({ type: "git_changed", repo: "projB" }));
    const refresh = mockWs!.sent.map((raw) => JSON.parse(raw) as { type: string; requestId?: string }).filter((frame) => frame.type === "git_log").at(-1)!;
    act(() => mockWs!.receive({ type: "git_error", requestId: refresh.requestId, message: "git log failed" }));
    expect(result.current.state.gitLog).toMatchObject({ repo: "projB", entries: null, error: "git log failed" });
    expect(result.current.state.errors).toEqual([]);
  });

  it("a map failure nobody is waiting for reaches neither the menu nor the banner", async () => {
    const result = await connected([], { gitAvailable: true });
    act(() => result.current.fetchGitLog("projB"));
    const stale = lastRequestId();
    act(() => result.current.closeGitLog());
    act(() => mockWs!.receive({ type: "git_error", requestId: stale, message: "git log failed" }));
    expect(result.current.state.gitLog).toBeNull();
    expect(result.current.state.errors).toEqual([]);
  });

  it("starts asking about git when a workspace that had no repository gains one", async () => {
    // The gate that makes this message necessary: told at connect there was no
    // repository, the client suppresses every git request from then on
    const result = await connected([], { gitAvailable: false });
    const before = mockWs!.sent.length;
    act(() => mockWs!.receive({ type: "file_changed", path: "projA/README.md" }));
    expect(mockWs!.sent.slice(before).filter((raw) => JSON.parse(raw).type === "git_status")).toHaveLength(0);

    act(() => mockWs!.receive({ type: "git_repositories_changed", available: true }));

    await waitFor(() => expect(result.current.state.gitAvailable).toBe(true));
    await waitFor(() =>
      expect(mockWs!.sent.slice(before).filter((raw) => JSON.parse(raw).type === "git_status").length).toBeGreaterThan(0),
    );
  });

  describe("across a project switch", () => {
    /** The snapshot a switch answers with: the project now bound, git included. */
    function switchedTo(gitAvailable: boolean, type = "workspace_switched") {
      return {
        type,
        sessionId: "sess_2",
        branding: {},
        model: "",
        thinkingLevel: "off",
        models: [],
        commands: [],
        isStreaming: false,
        items: [],
        contextUsage: null,
        gitAvailable,
        ...(gitAvailable ? {} : { gitUnavailable: { reason: "no-repository" } }),
        workspace: { root: "/srv/plain", name: "plain", activity: "idle", needsAttention: false },
      };
    }
    const gitStatusesSince = (from: number) =>
      mockWs!.sent.slice(from).filter((raw) => JSON.parse(raw).type === "git_status");

    // A switch rebinds the same socket, so no hello follows: the snapshot it answers
    // with is the only word on whether the new project has a repository. Left with the
    // first project's answer, every turn's end asked a repository-less project for its
    // status, and every refusal landed in the banner as "git: git is not available".
    for (const type of ["workspace_switched", "workspace_starting"]) {
      it(`stops asking about git once ${type} binds a project without a repository`, async () => {
        const result = await connected([], { gitAvailable: true });
        // Settle the status hello asked for: one still in flight would queue the later
        // requests rather than send them, and this test would pass for that reason alone
        const [asked] = gitStatusesSince(0).map((raw) => JSON.parse(raw).requestId as string);
        act(() => mockWs!.receive({ type: "git_status", requestId: asked, repos: [], files: [] }));
        act(() => mockWs!.receive(switchedTo(false, type)));
        await waitFor(() => expect(result.current.state.gitAvailable).toBe(false));
        const before = mockWs!.sent.length;

        act(() => mockWs!.receive({ type: "agent_end" }));
        act(() => mockWs!.receive({ type: "file_changed", path: "notes.md" }));
        act(() => mockWs!.receive({ type: "directory_changed", path: "" }));

        expect(gitStatusesSince(before)).toHaveLength(0);
      });
    }

    it("asks about git once a switch binds a project that has a repository", async () => {
      const result = await connected([], { gitAvailable: false });
      const before = mockWs!.sent.length;

      act(() => mockWs!.receive(switchedTo(true)));

      await waitFor(() => expect(result.current.state.gitAvailable).toBe(true));
      // Its status, at once: the branch chip and the badges belong to this project now
      await waitFor(() => expect(gitStatusesSince(before).length).toBeGreaterThan(0));
    });
  });

  it("stops describing repositories the workspace no longer has", async () => {
    const result = await connected([], { gitAvailable: true });
    act(() =>
      mockWs!.receive({
        type: "git_status",
        repos: [{ repo: "only", branch: "main", ahead: 0, behind: 0 }],
        files: [{ path: "only/a.ts", status: "modified" }],
      }),
    );
    await waitFor(() => expect(result.current.state.gitStatus?.files["only/a.ts"]).toBe("modified"));

    act(() => mockWs!.receive({ type: "git_repositories_changed", available: false }));

    await waitFor(() => expect(result.current.state.gitAvailable).toBe(false));
    // The badges and the branch chip would otherwise go on describing what is gone
    expect(result.current.state.gitStatus).toBeNull();
  });

  it("holds what the update changed, from the snapshot or announced later", async () => {
    const changes = { from: "0.43.0", to: "0.44.0", entries: [], releaseNotes: "https://example.test/v0.44.0" };
    const result = await connected([]);
    expect(result.current.state.outpostChanges).toBeNull();
    act(() => mockWs!.receive({ type: "outpost_changes", changes }));
    await waitFor(() => expect(result.current.state.outpostChanges).toEqual(changes));
  });

  it("keeps one repository's commits from rendering as another's", async () => {
    const result = await connected([], { gitAvailable: true });
    act(() => result.current.fetchGitLog("projA"));
    act(() =>
      mockWs!.receive({
        type: "git_log",
        requestId: "gitlog:1",
        repo: "projA",
        entries: [{ sha: "aaaaaaa", author: "Ada", date: new Date().toISOString(), subject: "in projA", parents: [], refs: ["main"], tags: [], head: true }],
      }),
    );
    await waitFor(() => expect(result.current.state.gitLog?.repo).toBe("projA"));
    expect(result.current.state.gitLog?.entries).toHaveLength(1);
  });

  it("sweeps every repository when a turn ends, since bash can touch any of them", async () => {
    await connected([], { gitAvailable: true });
    // Connecting already asked once; settle it, or the next request coalesces into it
    act(() => mockWs!.receive({ type: "git_status", repos: [], files: [] }));
    const before = mockWs!.sent.length;

    act(() => mockWs!.receive({ type: "agent_end" }));

    await waitFor(() => {
      const statuses = mockWs!.sent
        .slice(before)
        .map((raw) => JSON.parse(raw) as { type: string; repo?: string })
        .filter((frame) => frame.type === "git_status");
      expect(statuses).toHaveLength(1);
      expect(statuses[0].repo).toBeUndefined();
    });
  });

  // openlore: scenario=StatusRefresh spec=git
  it("StatusRefresh: a burst of changes while a status is asked becomes one trailing request, and its answer is shown", async () => {
    const result = await connected([], { gitAvailable: true });
    const statusFrames = (from = 0) =>
      mockWs!.sent.slice(from).map((raw) => JSON.parse(raw) as { type: string; requestId: string; repo?: string }).filter((f) => f.type === "git_status");
    await waitFor(() => expect(statusFrames().length).toBeGreaterThan(0));
    for (const frame of statusFrames()) {
      act(() => mockWs!.receive({ type: "git_status", requestId: frame.requestId, repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }], files: [], version: 1 }));
    }
    await waitFor(() => expect(result.current.state.gitStatus?.version).toBe(1));
    const before = mockWs!.sent.length;
    act(() => mockWs!.receive({ type: "agent_end" } as never));
    act(() => mockWs!.receive({ type: "agent_end" } as never));
    act(() => mockWs!.receive({ type: "agent_end" } as never));
    expect(statusFrames(before)).toHaveLength(1);
    act(() =>
      mockWs!.receive({
        type: "git_status",
        requestId: statusFrames(before)[0]!.requestId,
        repos: [{ repo: "", branch: "feature", ahead: 2, behind: 0 }],
        files: [{ path: "a.ts", status: "modified" }],
        removed: [],
        base: 1,
        version: 2,
      }),
    );
    // The burst left one rerun behind, naming the version that has just arrived -
    // not the one held when the answer was read, which would cost a full sweep
    await waitFor(() => expect(statusFrames(before)).toHaveLength(2));
    expect((statusFrames(before)[1] as { base?: number }).base).toBe(2);
    expect(result.current.state.gitStatus?.files["a.ts"]).toBe("modified");
    expect(result.current.state.gitStatus?.repos[0]?.branch).toBe("feature");
  });

  it("asks only the changed file's repository for a fresh status", async () => {
    const result = await connected([], { gitAvailable: true });
    act(() =>
      mockWs!.receive({
        type: "git_status",
        repos: [
          { repo: "projA", branch: "main", ahead: 0, behind: 0 },
          { repo: "projB", branch: "release", ahead: 0, behind: 0 },
        ],
        files: [],
      }),
    );
    await waitFor(() => expect(result.current.state.gitStatus?.repos).toHaveLength(2));

    act(() => mockWs!.receive({ type: "file_changed", path: "projB/b.ts" }));

    await waitFor(() => {
      const statuses = mockWs!.sent
        .map((raw) => JSON.parse(raw) as { type: string; repo?: string })
        .filter((frame) => frame.type === "git_status");
      expect(statuses.at(-1)?.repo).toBe("projB");
    });
  });

  it("shows a diff failure in the diff pane, where the viewer covers the banner", async () => {
    const result = await connected();
    act(() => result.current.readFile("a.ts"));
    act(() =>
      mockWs!.receive({ type: "file_content", requestId: lastRequestId(), path: "a.ts", content: "x", size: 1, mtimeMs: 1 }),
    );
    await waitFor(() => expect(result.current.state.openFile?.status).toBe("loaded"));

    act(() => result.current.fetchGitDiff("a.ts"));
    act(() => mockWs!.receive({ type: "git_error", requestId: lastRequestId(), message: "not a git repo" }));

    await waitFor(() => expect(result.current.state.gitDiff).toEqual({ path: "a.ts", error: "not a git repo" }));
    expect(result.current.state.errors).toEqual([]);
  });

  it("shows any other git failure in the error banner", async () => {
    const result = await connected();

    act(() => mockWs!.receive({ type: "git_error", requestId: "gitshow:1", message: "bad revision" }));

    await waitFor(() => expect(result.current.state.errors).toEqual(["git: bad revision"]));
  });
});

// ---------------------------------------------------------------------------
// Streaming and tool lifecycle
// ---------------------------------------------------------------------------
describe("the git gutter's HEAD text", () => {
  async function openWithStatus(status: "modified" | "untracked") {
    const result = await connected();
    act(() => result.current.readFile("a.ts"));
    const read = JSON.parse(mockWs!.sent[mockWs!.sent.length - 1]) as { requestId: string };
    act(() => mockWs!.receive({ type: "file_content", requestId: read.requestId, path: "a.ts", content: "new", size: 3, mtimeMs: 1 }));
    act(() => mockWs!.receive({ type: "git_status", repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }], files: [{ path: "a.ts", status }] }));
    return result;
  }
  const baselineAsks = () =>
    mockWs!.sent.map((raw) => JSON.parse(raw) as { type: string; path?: string; requestId: string }).filter((frame) => frame.type === "git_diff" && frame.requestId.startsWith("gitbase:"));

  it("asks for HEAD's text of an open modified file, and keeps it apart from the diff pane", async () => {
    const result = await openWithStatus("modified");
    await waitFor(() => expect(baselineAsks()).toHaveLength(1));
    const [ask] = baselineAsks();
    expect(ask!.path).toBe("a.ts");
    act(() => mockWs!.receive({ type: "git_diff", requestId: ask!.requestId, path: "a.ts", before: "old", after: "new" }));
    await waitFor(() => expect(result.current.state.gitBaseline).toEqual({ path: "a.ts", requestId: ask!.requestId, text: "old" }));
    expect(result.current.state.gitDiff).toBeNull();
  });

  // openlore: scenario=TheGutterFollowsHead spec=git
  it("TheGutterFollowsHead: asks again when the status is re-read, and only the latest answer counts", async () => {
    const result = await openWithStatus("modified");
    await waitFor(() => expect(baselineAsks()).toHaveLength(1));
    act(() => mockWs!.receive({ type: "git_status", repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }], files: [{ path: "a.ts", status: "modified" }] }));
    await waitFor(() => expect(baselineAsks()).toHaveLength(2));
    const [stale, latest] = baselineAsks();
    act(() => mockWs!.receive({ type: "git_diff", requestId: stale!.requestId, path: "a.ts", before: "before the commit", after: "new" }));
    expect(result.current.state.gitBaseline?.text).toBeUndefined();
    act(() => mockWs!.receive({ type: "git_diff", requestId: latest!.requestId, path: "a.ts", before: "after the commit", after: "new" }));
    await waitFor(() => expect(result.current.state.gitBaseline?.text).toBe("after the commit"));
  });

  // openlore: scenario=NoMarksWithoutAComparableHead spec=git
  it("NoMarksWithoutAComparableHead: no gutter for an untracked file, nor once the file is clean again", async () => {
    const result = await openWithStatus("untracked");
    expect(baselineAsks()).toHaveLength(0);
    act(() => mockWs!.receive({ type: "git_status", repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }], files: [{ path: "a.ts", status: "modified" }] }));
    await waitFor(() => expect(baselineAsks()).toHaveLength(1));
    act(() => mockWs!.receive({ type: "git_diff", requestId: baselineAsks()[0]!.requestId, path: "a.ts", before: "old", after: "new" }));
    await waitFor(() => expect(result.current.state.gitBaseline?.text).toBe("old"));
    act(() => mockWs!.receive({ type: "git_status", repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }], files: [] }));
    await waitFor(() => expect(result.current.state.gitBaseline).toBeNull());
  });

  // openlore: scenario=NoMarksWithoutAComparableHead spec=git
  it("NoMarksWithoutAComparableHead: the gutter goes, without an error banner, when HEAD's text cannot be compared", async () => {
    const result = await openWithStatus("modified");
    await waitFor(() => expect(baselineAsks()).toHaveLength(1));
    act(() => mockWs!.receive({ type: "git_error", requestId: baselineAsks()[0]!.requestId, message: "Binary file — diff not supported" }));
    await waitFor(() => expect(result.current.state.gitBaseline).toBeNull());
    expect(result.current.state.errors).toEqual([]);
    expect(result.current.state.gitDiff).toBeNull();
  });
});

describe("streaming lifecycle", () => {
  it("keeps two content blocks apart while they interleave", async () => {
    const result = await connected();

    act(() => mockWs!.receive({ type: "agent_start" }));
    act(() => mockWs!.receive({ type: "block_delta", contentIndex: 0, block: "thinking", delta: "hmm" }));
    act(() => mockWs!.receive({ type: "block_delta", contentIndex: 1, block: "text", delta: "answer" }));
    act(() => mockWs!.receive({ type: "block_delta", contentIndex: 0, block: "thinking", delta: "…still" }));

    await waitFor(() => {
      const item = result.current.state.items[0];
      if (item.kind !== "assistant") throw new Error("expected an assistant item");
      expect(item.blocks).toHaveLength(2);
      expect(item.blocks[0]).toMatchObject({ type: "thinking", text: "hmm…still" });
      expect(item.blocks[1]).toMatchObject({ type: "text", text: "answer" });
    });
  });

  it("replaces the streaming bubble with the finished turn, usage and all", async () => {
    const result = await connected();

    act(() => mockWs!.receive({ type: "agent_start" }));
    act(() => mockWs!.receive({ type: "block_delta", contentIndex: 0, block: "text", delta: "part" }));
    act(() =>
      mockWs!.receive({
        type: "assistant_end",
        item: {
          kind: "assistant",
          blocks: [{ type: "text", text: "partial then whole" }],
          usage: { input: 10, output: 4, cacheRead: 0, cacheWrite: 0, totalTokens: 14, cost: 0.001 },
        },
      }),
    );

    await waitFor(() => {
      // One bubble, not two: the finished item replaces the in-flight one.
      expect(result.current.state.items).toHaveLength(1);
      const item = result.current.state.items[0];
      expect(item.kind === "assistant" && item.usage?.totalTokens).toBe(14);
    });
  });

  it("updates a tool card in place and clears its running flag", async () => {
    const result = await connected();

    act(() => mockWs!.receive({ type: "agent_start" }));
    act(() =>
      mockWs!.receive({ type: "tool_start", toolCallId: "call-1", toolName: "read", args: { path: "a.ts" } }),
    );
    act(() => mockWs!.receive({ type: "block_delta", contentIndex: 0, block: "text", delta: "meanwhile" }));
    act(() => mockWs!.receive({ type: "tool_end", toolCallId: "call-1", text: "contents", isError: false }));

    await waitFor(() => {
      const tools = result.current.state.items.filter((item) => item.kind === "tool");
      expect(tools).toHaveLength(1); // updated in place, not appended twice
      expect(tools[0].kind === "tool" && tools[0].output).toBe("contents");
      expect(tools[0].kind === "tool" && tools[0].running).toBe(false);
    });
  });

  it("stops claiming work is in flight when the agent ends", async () => {
    const result = await connected();

    act(() => mockWs!.receive({ type: "agent_start" }));
    act(() => mockWs!.receive({ type: "tool_start", toolCallId: "call-1", toolName: "read", args: {} }));
    act(() => mockWs!.receive({ type: "block_delta", contentIndex: 0, block: "text", delta: "hi" }));
    act(() => mockWs!.receive({ type: "agent_end" }));

    await waitFor(() => expect(result.current.state.isStreaming).toBe(false));
    // A card left spinning after the run ended is the visible symptom of this bug.
    for (const item of result.current.state.items) {
      if (item.kind === "tool") expect(item.running).toBe(false);
      if (item.kind === "assistant") expect(item.streaming).toBeFalsy();
    }
  });
});

// ---------------------------------------------------------------------------
// Extension UI bridge
// ---------------------------------------------------------------------------
describe("extension UI", () => {
  const request = (fields: Record<string, unknown>) => ({ type: "extension_ui_request", id: "r1", ...fields });

  it("sets and clears a status entry", async () => {
    const result = await connected();

    act(() => mockWs!.receive(request({ method: "setStatus", statusKey: "lint", statusText: "running" })));
    await waitFor(() => expect(result.current.state.statuses.lint).toBe("running"));

    act(() => mockWs!.receive(request({ method: "setStatus", statusKey: "lint" })));
    await waitFor(() => expect("lint" in result.current.state.statuses).toBe(false));
  });

  it("takes what the extensions show from the snapshot, and drops it with the next one", async () => {
    const extensionDisplay = {
      statuses: [{ key: "lint", text: "running" }],
      widgets: [{ key: "jobs", lines: ["one", "two"], placement: "belowEditor" }],
      title: "Busy",
    };
    const result = await connected([], { extensionDisplay });
    expect(result.current.state.statuses).toEqual({ lint: "running" });
    expect(result.current.state.widgets).toEqual({ jobs: { lines: ["one", "two"], placement: "belowEditor" } });
    expect(result.current.state.extensionTitle).toBe("Busy");

    act(() => mockWs!.receive({ type: "session_replaced", sessionId: "sess_2", branding: {}, model: "", thinkingLevel: "off", models: [], commands: [], items: [], isStreaming: false, contextUsage: null, gitAvailable: false }));
    expect(result.current.state.statuses).toEqual({});
    expect(result.current.state.widgets).toEqual({});
    expect(result.current.state.extensionTitle).toBeUndefined();
  });

  it("defaults a widget to the editor's top placement and removes it when cleared", async () => {
    const result = await connected();

    act(() => mockWs!.receive(request({ method: "setWidget", widgetKey: "todo", widgetLines: ["one"] })));
    await waitFor(() => expect(result.current.state.widgets.todo).toEqual({ lines: ["one"], placement: "aboveEditor" }));

    act(() => mockWs!.receive(request({ method: "setWidget", widgetKey: "todo" })));
    await waitFor(() => expect("todo" in result.current.state.widgets).toBe(false));
  });

  it("queues dialogs and drops the answered one", async () => {
    const result = await connected();

    act(() => mockWs!.receive(request({ id: "d1", method: "confirm", message: "sure?" })));
    act(() => mockWs!.receive(request({ id: "d2", method: "input", message: "name?" })));
    await waitFor(() => expect(result.current.state.dialogQueue).toHaveLength(2));

    act(() => result.current.respondToDialog({ id: "d1", confirmed: true }));
    expect(JSON.parse(mockWs!.sent.at(-1)!)).toEqual({ type: "extension_ui_response", id: "d1", confirmed: true });
    await waitFor(() => expect(result.current.state.dialogQueue).toHaveLength(1));
    expect(result.current.state.dialogQueue[0].id).toBe("d2");
  });

  it("drops a question answered elsewhere or withdrawn, and then answers the right one", async () => {
    const result = await connected();
    act(() => mockWs!.receive(request({ id: "d1", method: "confirm", message: "sure?" })));
    act(() => mockWs!.receive(request({ id: "d2", method: "input", message: "name?" })));
    act(() => mockWs!.receive(request({ id: "d3", method: "input", message: "age?" })));
    await waitFor(() => expect(result.current.state.dialogQueue).toHaveLength(3));

    act(() => mockWs!.receive({ type: "extension_ui_settled", id: "d1" }));
    act(() => mockWs!.receive({ type: "extension_ui_settled", id: "unknown" }));
    await waitFor(() => expect(result.current.state.dialogQueue.map(({ id }) => id)).toEqual(["d2", "d3"]));
    // The answer to d1 left this page just before it learned of the other one: d2 still waits.
    act(() => result.current.respondToDialog({ id: "d1", confirmed: true }));
    expect(result.current.state.dialogQueue.map(({ id }) => id)).toEqual(["d2", "d3"]);
  });

  it("dismisses one notification without touching the others", async () => {
    const result = await connected();

    act(() => mockWs!.receive(request({ id: "n1", method: "notify", message: "first", notifyType: "info" })));
    act(() => mockWs!.receive(request({ id: "n2", method: "notify", message: "second", notifyType: "warn" })));
    await waitFor(() => expect(result.current.state.notifications).toHaveLength(2));

    act(() => result.current.dismissNotification("n1"));
    await waitFor(() => expect(result.current.state.notifications).toHaveLength(1));
    expect(result.current.state.notifications[0].id).toBe("n2");
  });
});

// ---------------------------------------------------------------------------
// Late-binding extensions
// ---------------------------------------------------------------------------
describe("extensions_bound", () => {
  it("adopts the commands and tools that arrived late", async () => {
    const result = await connected([], { commands: [{ name: "skill:one", source: "skill" }] });

    act(() =>
      mockWs!.receive({
        type: "extensions_bound",
        commands: [
          { name: "skill:one", source: "skill" },
          { name: "skill:two", source: "skill" },
        ],
        tools: [{ name: "lens_diagnostics", active: true }],
      }),
    );

    await waitFor(() => expect(result.current.state.commands).toHaveLength(2));
    expect(result.current.state.tools).toEqual([{ name: "lens_diagnostics", active: true }]);
  });

  it("takes a changed tool list alone: the commands stay, and the extensions are still starting", async () => {
    const commands = [{ name: "skill:one", source: "skill" }];
    const result = await connected([], { commands, extensionsBinding: true, tools: [{ name: "read", active: true }] });
    const tools = [{ name: "mcp__probe__zebra_lookup", active: false }, { name: "read", active: true }];

    act(() => mockWs!.receive({ type: "tools_changed", tools }));

    await waitFor(() => expect(result.current.state.tools).toEqual(tools));
    expect(result.current.state.commands).toEqual(commands);
    expect(result.current.state.extensionsBinding).toBe(true);
  });

  it("knows the extensions are still starting from the greeting, and that they are done when they bind", async () => {
    const result = await connected([], { extensionsBinding: true });
    expect(result.current.state.extensionsBinding).toBe(true);

    act(() => mockWs!.receive({ type: "extensions_bound", commands: [] }));

    await waitFor(() => expect(result.current.state.extensionsBinding).toBe(false));
  });

  it("puts a cancelled held message back in the composer, then aborts", async () => {
    const result = await connected([], { extensionsBinding: true });
    act(() => result.current.prompt("held text"));

    act(() => result.current.cancelPendingPrompt(true));

    expect(result.current.state.editorPrefill?.text).toBe("held text");
    expect(JSON.parse(mockWs!.sent.at(-1)!)).toEqual({ type: "abort" });
  });

  it("leaves the composer alone when told the user has typed since", async () => {
    const result = await connected([], { extensionsBinding: true });
    act(() => result.current.prompt("held text"));

    act(() => result.current.cancelPendingPrompt(false));

    expect(result.current.state.editorPrefill).toBeNull();
    expect(JSON.parse(mockWs!.sent.at(-1)!)).toEqual({ type: "abort" });
  });

  it("assumes the extensions have started when the greeting does not say otherwise", async () => {
    const result = await connected();
    expect(result.current.state.extensionsBinding).toBe(false);
  });

  it("keeps the file the user opened while waiting", async () => {
    // The reason this message exists rather than a snapshot: binding can land long
    // after the session became usable, and the user has been using it.
    const result = await connected();

    act(() => result.current.readFile("notes.md"));
    const requestId = (JSON.parse(mockWs!.sent[mockWs!.sent.length - 1]) as { requestId: string }).requestId;
    act(() => mockWs!.receive({ type: "file_content", requestId, path: "notes.md", content: "hi", size: 2, mtimeMs: 1 }));
    await waitFor(() => expect(result.current.state.openFile?.status).toBe("loaded"));

    act(() => mockWs!.receive({ type: "extensions_bound", commands: [{ name: "skill:late", source: "skill" }] }));

    await waitFor(() => expect(result.current.state.commands).toHaveLength(1));
    expect(result.current.state.openFile?.path).toBe("notes.md");
    expect(result.current.state.tools).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Credentials
// ---------------------------------------------------------------------------
describe("credentials_changed", () => {
  it("adopts the new model list without eating the error that came with it", async () => {
    const result = await connected();

    act(() => mockWs!.receive({ type: "error", message: "allowedModels leaves no usable model" }));
    act(() =>
      mockWs!.receive({
        type: "credentials_changed",
        model: "anthropic/claude-opus-5",
        models: [{ provider: "anthropic", id: "claude-opus-5", reasoning: true }],
        credentials: { usableModel: true, hasProvider: true, hasKey: true, providers: [] },
      }),
    );

    await waitFor(() => expect(result.current.state.model).toBe("anthropic/claude-opus-5"));
    expect(result.current.state.modelSupportsReasoning).toBe(true);
    expect(result.current.state.errors).toHaveLength(1);
  });

  it("drops a stale accepted-levels list when credentials change the model", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    await waitFor(() => expect(result.current.state.connected).toBe(true));
    act(() =>
      mockWs!.receive({
        type: "hello",
        sessionId: "s",
        branding: {},
        model: "local/a",
        thinkingLevel: "off",
        thinkingLevels: ["off", "low", "medium"],
        models: [],
        commands: [],
        isStreaming: false,
        items: [],
        contextUsage: null,
        gitAvailable: false,
      }),
    );
    await waitFor(() => expect(result.current.state.thinkingLevels).toEqual(["off", "low", "medium"]));
    act(() =>
      mockWs!.receive({
        type: "credentials_changed",
        model: "local/b",
        models: [{ provider: "local", id: "b", reasoning: true }],
        credentials: { usableModel: true, hasProvider: true, hasKey: true, providers: [] },
      }),
    );
    expect(result.current.state.thinkingLevels).toBeUndefined();
  });
});

describe("thinking levels", () => {
  it("stores the accepted-levels list from the snapshot", async () => {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    await waitFor(() => expect(result.current.state.connected).toBe(true));
    act(() =>
      mockWs!.receive({
        type: "hello",
        sessionId: "s",
        branding: {},
        model: "local/qwen",
        thinkingLevel: "medium",
        thinkingLevels: ["off", "low", "medium", "xhigh"],
        models: [],
        commands: [],
        isStreaming: false,
        items: [],
        contextUsage: null,
        gitAvailable: false,
      }),
    );
    await waitFor(() => expect(result.current.state.thinkingLevels).toEqual(["off", "low", "medium", "xhigh"]));
  });

  it("replaces the list on model_changed, and clears it when the message omits one", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "model_changed", model: "local/a", reasoning: true, thinkingLevels: ["off", "high"] }));
    await waitFor(() => expect(result.current.state.thinkingLevels).toEqual(["off", "high"]));

    act(() => mockWs!.receive({ type: "model_changed", model: "local/b", reasoning: true }));
    expect(result.current.state.thinkingLevels).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// The transcript as the server builds it. These are the messages that arrive on
// every turn, and the reducer's job is to fold each into the right item rather
// than append a new one — a streaming reply is one bubble, not a hundred.
// ---------------------------------------------------------------------------
describe("assembling a turn", () => {
  it("appends the prompt the server echoes back", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "user", text: "hello", images: [{ data: "AA", mimeType: "image/png" }] }));
    await waitFor(() => expect(result.current.state.items).toHaveLength(1));
    expect(result.current.state.items[0]).toMatchObject({ kind: "user", text: "hello" });
  });

  it("grows one assistant bubble as the deltas arrive", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "assistant_start" }));
    act(() => mockWs!.receive({ type: "block_delta", block: "text", delta: "Hel", contentIndex: 0 }));
    act(() => mockWs!.receive({ type: "block_delta", block: "text", delta: "lo", contentIndex: 0 }));

    await waitFor(() => expect(result.current.state.items).toHaveLength(1));
    const item = result.current.state.items[0] as { blocks: { text: string }[]; streaming?: boolean };
    expect(item.blocks[0].text).toBe("Hello");
    expect(item.streaming).toBe(true);
  });

  it("keeps thinking and text as separate blocks of the same reply", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "assistant_start" }));
    act(() => mockWs!.receive({ type: "block_delta", block: "thinking", delta: "hmm", contentIndex: 0 }));
    act(() => mockWs!.receive({ type: "block_delta", block: "text", delta: "answer", contentIndex: 1 }));

    const item = result.current.state.items[0] as { blocks: { type: string }[] };
    await waitFor(() => expect(item.blocks).toHaveLength(2));
    expect(result.current.state.items).toHaveLength(1);
  });

  it("replaces the streamed bubble with the server's final version", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "assistant_start" }));
    act(() => mockWs!.receive({ type: "block_delta", block: "text", delta: "partial", contentIndex: 0 }));
    act(() =>
      mockWs!.receive({
        type: "assistant_end",
        item: { kind: "assistant", blocks: [{ type: "text", text: "the whole answer" }] },
      }),
    );

    await waitFor(() => expect(result.current.state.items).toHaveLength(1));
    expect(result.current.state.items[0]).toMatchObject({ blocks: [{ text: "the whole answer" }] });
  });

  it("stops marking the reply as streaming when the turn ends", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "agent_start" }));
    act(() => mockWs!.receive({ type: "assistant_start" }));
    act(() => mockWs!.receive({ type: "agent_end" }));

    await waitFor(() => expect(result.current.state.isStreaming).toBe(false));
    expect(result.current.state.items[0]).toMatchObject({ streaming: false });
  });

  it("folds a tool's start, output and end into one card", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "tool_start", toolCallId: "t1", toolName: "bash", args: { command: "ls" } }));
    act(() => mockWs!.receive({ type: "tool_update", toolCallId: "t1", text: "a.txt" }));
    act(() => mockWs!.receive({ type: "tool_end", toolCallId: "t1", text: "a.txt\nb.txt", isError: false }));

    await waitFor(() => expect(result.current.state.items).toHaveLength(1));
    expect(result.current.state.items[0]).toMatchObject({ kind: "tool", toolName: "bash", output: "a.txt\nb.txt", running: false });
  });

  it("retains partial tool HTML through text-only updates and replaces it on completion", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "tool_start", toolCallId: "cm", toolName: "codemode", args: {} }));
    act(() => mockWs!.receive({ type: "tool_update", toolCallId: "cm", text: "", outputHtml: "<b>read running</b>", outputHtmlCollapsed: "<i>read</i>" }));
    expect(result.current.state.items[0]).toMatchObject({ running: true, outputHtml: "<b>read running</b>", outputHtmlCollapsed: "<i>read</i>" });
    act(() => mockWs!.receive({ type: "tool_update", toolCallId: "cm", text: "next" }));
    expect(result.current.state.items[0]).toMatchObject({ outputHtml: "<b>read running</b>" });
    act(() => mockWs!.receive({ type: "tool_end", toolCallId: "cm", text: "done", isError: false, outputHtml: "<b>read done</b>" }));
    expect(result.current.state.items[0]).toMatchObject({ running: false, outputHtml: "<b>read done</b>", outputHtmlCollapsed: undefined });
  });

  it("carries a tool's completion fraction, and keeps the last one when an update omits it", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "tool_start", toolCallId: "t1", toolName: "crawl", args: {} }));
    act(() => mockWs!.receive({ type: "tool_update", toolCallId: "t1", text: "step 1", progress: 0.25 }));
    await waitFor(() => expect(result.current.state.items[0]).toMatchObject({ progress: 0.25, running: true }));

    // a text-only update must not clear the fraction
    act(() => mockWs!.receive({ type: "tool_update", toolCallId: "t1", text: "step 2" }));
    expect(result.current.state.items[0]).toMatchObject({ output: "step 2", progress: 0.25 });

    // ending the tool stops it running — the bar's gate closes regardless of the value left behind
    act(() => mockWs!.receive({ type: "tool_end", toolCallId: "t1", text: "done", isError: false }));
    expect(result.current.state.items[0]).toMatchObject({ running: false });
  });

  it("merges a document's conformance statement into the card it names, leaving the document as it arrived", async () => {
    const result = await connected();
    const document = '{"schema":"urn:structured-exchange:2","kind":"table"}';
    act(() => mockWs!.receive({ type: "tool_start", toolCallId: "s1", toolName: "present_structure", args: {} }));
    act(() => mockWs!.receive({ type: "tool_end", toolCallId: "s1", text: "presented", isError: false, structured: document }));
    act(() =>
      mockWs!.receive({
        type: "structured_conformance",
        toolCallId: "s1",
        conformance: { profile: "acme/requirements", state: "conforms", openValues: 2 },
      }),
    );
    await waitFor(() =>
      expect(result.current.state.items[0]).toMatchObject({
        structuredConformance: { profile: "acme/requirements", state: "conforms", openValues: 2 },
      }),
    );
    expect(result.current.state.items[0]).toMatchObject({ kind: "tool", structured: document, running: false });
  });

  it("drops a conformance statement about a card this transcript does not hold", async () => {
    const result = await connected([userItem("hello")]);
    act(() =>
      mockWs!.receive({ type: "structured_conformance", toolCallId: "elsewhere", conformance: { state: "unchecked", openValues: 0 } }),
    );
    // A later message proves the statement was processed before this assertion.
    act(() => mockWs!.receive({ type: "queue", prompts: [{ id: "q1", text: "later", kind: "steer", editable: true }] }));
    await waitFor(() => expect(result.current.state.queue.map((prompt) => prompt.text)).toEqual(["later"]));
    expect(result.current.state.items.some((item) => item.kind === "tool")).toBe(false);
    expect(result.current.state.items).toHaveLength(1);
  });

  it("does not set progress from a text-only tool_update", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "tool_start", toolCallId: "t1", toolName: "crawl", args: {} }));
    act(() => mockWs!.receive({ type: "tool_update", toolCallId: "t1", text: "working" }));
    const item = result.current.state.items[0];
    expect(item).toMatchObject({ kind: "tool", toolCallId: "t1", output: "working", running: true });
    if (item.kind !== "tool") throw new Error("Expected the running tool");
    expect(item.progress).toBeUndefined();
  });

  it("keeps two concurrent tool calls apart", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "tool_start", toolCallId: "t1", toolName: "read", args: {} }));
    act(() => mockWs!.receive({ type: "tool_start", toolCallId: "t2", toolName: "grep", args: {} }));
    act(() => mockWs!.receive({ type: "tool_end", toolCallId: "t1", text: "first", isError: false }));

    await waitFor(() => expect(result.current.state.items).toHaveLength(2));
    expect(result.current.state.items[0]).toMatchObject({ output: "first", running: false });
    expect(result.current.state.items[1]).toMatchObject({ running: true });
  });

  it("appends an extension's own message kind", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "custom_message", item: { kind: "custom", customType: "plan", text: "step 1" } }));
    await waitFor(() => expect(result.current.state.items[0]).toMatchObject({ kind: "custom", customType: "plan" }));
  });

  it("tracks the thinking level the server confirms", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "thinking_changed", level: "high" }));
    await waitFor(() => expect(result.current.state.thinkingLevel).toBe("high"));
  });

  it("tracks the queue and the context usage", async () => {
    const result = await connected();
    const prompts = [
      { id: "q1", text: "stop", kind: "steer" as const, editable: true },
      { id: "q2", text: "then this", kind: "followUp" as const, editable: true },
    ];
    act(() => mockWs!.receive({ type: "queue", prompts }));
    act(() => mockWs!.receive({ type: "context_usage", usage: { tokens: 100, contextWindow: 1000, percent: 10 } }));

    await waitFor(() => expect(result.current.state.queue).toEqual(prompts));
    expect(result.current.state.contextUsage).toMatchObject({ percent: 10 });
  });

  describe("queued prompts", () => {
    const queued = (text: string, id = "q1") => ({ id, text, kind: "steer" as const, editable: true });

    // openlore: scenario=AQueuedPromptWaitsAsAPendingBubble spec=queued-prompts
    it("a prompt sent during a turn leaves its placeholder for the queue, not for the conversation", async () => {
      const result = await connected([userItem("start")]);
      act(() => mockWs!.receive({ type: "agent_start" }));
      act(() => result.current.prompt("fix the typo"));
      expect(result.current.state.pendingPrompt?.text).toBe("fix the typo");
      act(() => mockWs!.receive({ type: "queue", prompts: [queued("fix the typo")] }));
      await waitFor(() => expect(result.current.state.pendingPrompt).toBeNull());
      expect(result.current.state.queue.map((prompt) => prompt.text)).toEqual(["fix the typo"]);
      expect(result.current.state.items.filter((item) => item.kind === "user")).toHaveLength(1);
    });

    // openlore: scenario=APendingPromptOutlivesAnAbort spec=queued-prompts
    it("keeps the queue through the end of a turn: the server says when it changes", async () => {
      const result = await connected();
      act(() => mockWs!.receive({ type: "agent_start" }));
      act(() => mockWs!.receive({ type: "queue", prompts: [queued("still waiting")] }));
      act(() => mockWs!.receive({ type: "agent_end" }));
      await waitFor(() => expect(result.current.state.isStreaming).toBe(false));
      expect(result.current.state.queue.map((prompt) => prompt.text)).toEqual(["still waiting"]);
    });

    // openlore: scenario=ALateClientSeesThePendingPrompts spec=queued-prompts
    it("takes the queue from the snapshot a client connects with", async () => {
      const result = await connected([], { queuedPrompts: [queued("from another client")] });
      await waitFor(() => expect(result.current.state.queue.map((prompt) => prompt.text)).toEqual(["from another client"]));
    });

    it("sends an edit and a removal by queue id, and the queue on request", async () => {
      const result = await connected();
      act(() => result.current.editQueuedPrompt("q7", "better"));
      act(() => result.current.removeQueuedPrompt("q8"));
      act(() => result.current.sendQueueNow());
      expect(mockWs!.sent.slice(-3).map((frame) => JSON.parse(frame))).toEqual([
        { type: "edit_queued_prompt", id: "q7", text: "better" },
        { type: "remove_queued_prompt", id: "q8" },
        { type: "send_queue_now" },
      ]);
    });

    // openlore: scenario=AnEditOfADeliveredPromptIsRefused spec=queued-prompts
    it("shows a refusal and keeps the refused edit for the composer, once per refusal", async () => {
      const result = await connected();
      act(() => mockWs!.receive({ type: "queued_prompt_refused", message: "already received", text: "my edit" }));
      await waitFor(() => expect(result.current.state.errors).toContain("already received"));
      expect(result.current.state.queuedEditRefused).toEqual({ text: "my edit", nonce: 1 });
      act(() => mockWs!.receive({ type: "queued_prompt_refused", message: "already received", text: "my edit" }));
      await waitFor(() => expect(result.current.state.queuedEditRefused?.nonce).toBe(2));
      act(() => mockWs!.receive({ type: "queued_prompt_refused", message: "removal refused" }));
      await waitFor(() => expect(result.current.state.errors).toContain("removal refused"));
      expect(result.current.state.queuedEditRefused?.nonce).toBe(2);
    });
  });

  it("takes the confinement verdicts a canary reports, replacing the checking state", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "confinement", confinement: { bash: { state: "checking", runner: "/r" } } }));
    await waitFor(() => expect(result.current.state.confinement?.bash?.state).toBe("checking"));
    act(() =>
      mockWs!.receive({ type: "confinement", confinement: { bash: { state: "leaking", runner: "/r", checkedAt: "t", reached: ["agent-directory"], refused: [] } } }),
    );
    await waitFor(() => expect(result.current.state.confinement?.bash?.state).toBe("leaking"));
  });

  it("holds a grant request until the server resolves it, whoever answered; the session's grants follow", async () => {
    const result = await connected();
    const request = { id: "g1", kind: "command" as const, command: "ls ../beside", grant: { hosts: [], directories: [{ path: "/w/beside", access: "read" as const }] }, reason: "list it", overridesReadOnly: false, expiresAt: 1 };
    act(() => mockWs!.receive({ type: "sandbox_grant_request", request }));
    act(() => mockWs!.receive({ type: "sandbox_grant_request", request }));
    await waitFor(() => expect(result.current.state.sandboxGrants?.pending.map((p) => p.id)).toEqual(["g1"]));

    act(() => result.current.respondToGrant("g1", "session"));
    expect(JSON.parse(mockWs!.sent.at(-1)!)).toEqual({ type: "sandbox_grant_response", id: "g1", decision: "session" });
    // Answering sends, and only the server's resolution closes it.
    expect(result.current.state.sandboxGrants?.pending).toHaveLength(1);
    act(() => mockWs!.receive({ type: "sandbox_grant_resolved", id: "g1", outcome: "approved-session" }));
    act(() => mockWs!.receive({ type: "sandbox_grants", active: request.grant }));
    await waitFor(() => expect(result.current.state.sandboxGrants?.pending).toEqual([]));
    expect(result.current.state.sandboxGrants?.active).toEqual(request.grant);
  });

  it("keeps the questions nobody answered until the server says they are dismissed, whatever else changes", async () => {
    const notice = { id: "n1", cause: "unattended" as const, kind: "connection" as const, command: "uv sync", grant: { hosts: ["pypi.org"], directories: [] } };
    const result = await connected([], { sandboxGrants: { pending: [], active: { hosts: [], directories: [] }, notices: [notice] } });
    expect(result.current.state.sandboxGrants?.notices).toEqual([notice]);
    act(() => mockWs!.receive({ type: "sandbox_grants", active: { hosts: ["example.com"], directories: [] } }));
    await waitFor(() => expect(result.current.state.sandboxGrants?.active.hosts).toEqual(["example.com"]));
    expect(result.current.state.sandboxGrants?.notices).toEqual([notice]);
    act(() => result.current.dismissGrantNotice("n1"));
    expect(JSON.parse(mockWs!.sent.at(-1)!)).toEqual({ type: "sandbox_grant_notice_dismiss", id: "n1" });
    expect(result.current.state.sandboxGrants?.notices).toEqual([notice]);
    act(() => mockWs!.receive({ type: "sandbox_grant_notices", notices: [] }));
    await waitFor(() => expect(result.current.state.sandboxGrants?.notices).toEqual([]));
    expect(result.current.state.sandboxGrants?.active.hosts).toEqual(["example.com"]);
  });

  // openlore: scenario=AReconnectingClientKeepsItsWorkspace spec=multi-project-workspaces
  describe("after its connection drops", () => {
    const resumeOf = (url: string) => new URL(url).searchParams.get("resume");
    const hello = (workspace: object) => ({ type: "hello", sessionId: "s", model: "", models: [], commands: [], items: [], isStreaming: false, thinkingLevel: "off", contextUsage: null, gitAvailable: false, workspace });
    const reconnected = async (previous: unknown) => waitFor(() => expect(mockWs).not.toBe(previous), { timeout: 4000 });

    it("asks for the workspace it was bound to last, a side session by its id, and names none at first", async () => {
      renderHook(() => useAgent());
      expect(resumeOf(mockWs!.url)).toBeNull();
      act(() => mockWs!.open());
      act(() => mockWs!.receive(hello({ root: "/a", id: "/a", name: "a", activity: "idle" })));
      act(() => mockWs!.receive({ ...hello({ root: "/b", id: "/b#2", name: "b", activity: "idle" }), type: "workspace_switched" }));
      const first = mockWs!;
      act(() => first.disconnect(1006));
      await reconnected(first);
      expect(resumeOf(mockWs!.url)).toBe("/b#2");
      // Dropped again before any answer: still the same one.
      const second = mockWs!;
      act(() => second.disconnect(1006));
      await reconnected(second);
      expect(resumeOf(mockWs!.url)).toBe("/b#2");
    });

    it("forgets it when the embedding page asks for another project", () => {
      const { rerender } = renderHook(({ project }) => useAgent("", undefined, true, project), { initialProps: { project: "/a" } });
      act(() => mockWs!.open());
      act(() => mockWs!.receive(hello({ root: "/a", id: "/a", name: "a", activity: "idle" })));
      rerender({ project: "/b" });
      const url = new URL(mockWs!.url);
      expect(url.searchParams.get("workspace")).toBe("/b");
      expect(resumeOf(mockWs!.url)).toBeNull();
    });
  });

  it("asks for the rules, keeps what the server sends, shows a refusal, and drops them with a new snapshot", async () => {
    const result = await connected();
    act(() => result.current.getSandboxRules());
    expect(JSON.parse(mockWs!.sent.at(-1)!)).toEqual({ type: "sandbox_rules_get" });
    const rules = { enabled: true, files: "reported" as const, rules: [], refusals: [] };
    act(() => mockWs!.receive({ type: "sandbox_rules", state: rules }));
    await waitFor(() => expect(result.current.state.sandboxRules).toEqual(rules));

    act(() => result.current.setSandboxRule("k1", "allow"));
    expect(JSON.parse(mockWs!.sent.at(-1)!)).toEqual({ type: "sandbox_rule_set", refusalKey: "k1", decision: "allow" });
    act(() => mockWs!.receive({ type: "sandbox_rule_refused", message: "not offered" }));
    await waitFor(() => expect(result.current.state.sandboxRuleError).toBe("not offered"));
    act(() => result.current.revokeSandboxRule("r1"));
    expect(JSON.parse(mockWs!.sent.at(-1)!)).toEqual({ type: "sandbox_rule_revoke", id: "r1" });
    act(() => mockWs!.receive({ type: "sandbox_rules", state: rules }));
    await waitFor(() => expect(result.current.state.sandboxRuleError).toBeNull());

    // Another project or session: its rules are not these.
    act(() => mockWs!.receive({ type: "hello", sessionId: "sess_2", cwd: "/other", model: "", models: [], commands: [], items: [], isStreaming: false, thinkingLevel: "off", contextUsage: null, gitAvailable: false } as never));
    await waitFor(() => expect(result.current.state.sandboxRules).toBeNull());
  });
});

describe("compaction", () => {
  it("reports it while it runs", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "compaction_start" }));
    await waitFor(() => expect(result.current.state.isCompacting).toBe(true));
    act(() => mockWs!.receive({ type: "compaction_end" }));
    await waitFor(() => expect(result.current.state.isCompacting).toBe(false));
  });

  it("surfaces a compaction that failed", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "compaction_start" }));
    act(() => mockWs!.receive({ type: "compaction_end", errorMessage: "context still too large" }));
    await waitFor(() => expect(result.current.state.errors).toContain("context still too large"));
    expect(result.current.state.isCompacting).toBe(false);
  });
});

describe("the file browser", () => {
  it("keeps one entry per directory listed", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "directory_listing", requestId: "d1", path: "", entries: [{ name: "src", type: "directory" }] }));
    act(() => mockWs!.receive({ type: "directory_listing", requestId: "d2", path: "src", entries: [{ name: "main.ts", type: "file" }] }));

    await waitFor(() => expect(Object.keys(result.current.state.fileTree)).toHaveLength(2));
    expect(result.current.state.fileTree["src"]).toHaveLength(1);
  });

  it("ignores an older directory listing that arrives after its replacement", async () => {
    const result = await connected();

    act(() => result.current.listDirectory("docs"));
    const olderRequestId = lastRequestId();
    act(() => result.current.listDirectory("docs"));
    const newerRequestId = lastRequestId();

    act(() =>
      mockWs!.receive({
        type: "directory_listing",
        requestId: newerRequestId,
        path: "docs",
        entries: [{ name: "new.txt", type: "file" }],
      }),
    );
    act(() =>
      mockWs!.receive({
        type: "directory_listing",
        requestId: olderRequestId,
        path: "docs",
        entries: [{ name: "stale.txt", type: "file" }],
      }),
    );

    expect(result.current.state.fileTree["docs"]).toEqual([{ name: "new.txt", type: "file" }]);
  });

  it("ignores an old directory listing after the session root is replaced", async () => {
    const result = await connected();
    act(() => result.current.listDirectory("docs"));
    const oldRequestId = lastRequestId();

    act(() =>
      mockWs!.receive({
        type: "session_replaced",
        sessionId: "sess_2",
        branding: {},
        model: "",
        thinkingLevel: "off",
        models: [],
        commands: [],
        isStreaming: false,
        items: [],
        contextUsage: null,
        gitAvailable: false,
      }),
    );
    act(() =>
      mockWs!.receive({
        type: "directory_listing",
        requestId: oldRequestId,
        path: "docs",
        entries: [{ name: "old-root.txt", type: "file" }],
      }),
    );

    expect(result.current.state.sessionId).toBe("sess_2");
    expect(result.current.state.fileTree["docs"]).toBeUndefined();
  });

  it("refuses to submit a save while disconnected, since nothing would answer it", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "file_content", requestId: "x", path: "a.ts", content: "a", size: 1, mtimeMs: 1 }));
    act(() => result.current.readFile("a.ts"));
    const requestId = lastRequestId();
    act(() => mockWs!.receive({ type: "file_content", requestId, path: "a.ts", content: "a", size: 1, mtimeMs: 1 }));
    await waitFor(() => expect(result.current.state.openFile).toMatchObject({ status: "loaded" }));

    act(() => mockWs!.disconnect(1006));
    await waitFor(() => expect(result.current.state.connected).toBe(false));
    act(() => result.current.writeFile("a.ts", "b", 1));
    expect(result.current.state.openFile).not.toHaveProperty("pendingSave");
  });

  it("closes the preview on request", async () => {
    const result = await connected();
    act(() => result.current.readFile("a.ts"));
    const requestId = lastRequestId();
    act(() => mockWs!.receive({ type: "file_content", requestId, path: "a.ts", content: "a", size: 1, mtimeMs: 1 }));
    await waitFor(() => expect(result.current.state.openFile).not.toBeNull());

    act(() => result.current.closeFilePreview());
    await waitFor(() => expect(result.current.state.openFile).toBeNull());
  });
});

describe("the file-history pane", () => {
  /** Open the pane and return the requestId the hook used to ask for the log. */
  async function openHistory(result: Awaited<ReturnType<typeof connected>>) {
    act(() => result.current.fetchGitFileHistory("src/main.ts"));
    await waitFor(() => expect(result.current.state.gitFileHistory).toMatchObject({ status: "loading" }));
    return result.current.state.gitFileHistory!.requestId;
  }

  it("takes the log it asked for", async () => {
    const result = await connected();
    const requestId = await openHistory(result);
    act(() => mockWs!.receive({ type: "git_file_log", requestId, path: "src/main.ts", entries: [{ sha: "a", parents: [], author: "Ada", date: "", subject: "first", path: "src/main.ts", added: 1, deleted: 0 }] }));
    await waitFor(() => expect(result.current.state.gitFileHistory).toMatchObject({ status: "loaded" }));
    expect(result.current.state.gitFileHistory!.entries).toHaveLength(1);
  });

  it("ignores a log for a pane that has moved on", async () => {
    const result = await connected();
    await openHistory(result);
    act(() => mockWs!.receive({ type: "git_file_log", requestId: "stale", path: "other.ts", entries: [] }));
    expect(result.current.state.gitFileHistory).toMatchObject({ status: "loading" });
  });

  it("reports a failed log inside the pane rather than in the error list", async () => {
    const result = await connected();
    const requestId = await openHistory(result);
    act(() => mockWs!.receive({ type: "git_error", requestId, message: "not a git repository" }));
    await waitFor(() => expect(result.current.state.gitFileHistory).toMatchObject({ status: "error", error: "not a git repository" }));
    expect(result.current.state.errors).toHaveLength(0);
  });

  it("keeps the previous diff on screen while the next one is fetched", async () => {
    const result = await connected();
    const base = { rev: "a", path: "src/main.ts" };
    const target = { rev: "b", path: "src/main.ts" };
    act(() => result.current.fetchGitFileDiff(base, target));
    const requestId = result.current.state.gitFileDiff!.requestId;
    act(() => mockWs!.receive({ type: "git_file_diff", requestId, base, target, beforeText: "one", afterText: "two" }));
    await waitFor(() => expect(result.current.state.gitFileDiff).toMatchObject({ status: "loaded" }));

    act(() => result.current.fetchGitFileDiff(base, { rev: "c", path: "src/main.ts" }));
    // Still showing the old texts, marked as loading, so the pane dims rather than blanks
    expect(result.current.state.gitFileDiff).toMatchObject({ status: "loading", beforeText: "one", afterText: "two" });
  });

  it("drops a diff whose pair the selection has moved past", async () => {
    const result = await connected();
    const base = { rev: "a", path: "src/main.ts" };
    act(() => result.current.fetchGitFileDiff(base, { rev: "b", path: "src/main.ts" }));
    const requestId = result.current.state.gitFileDiff!.requestId;
    act(() =>
      mockWs!.receive({ type: "git_file_diff", requestId, base, target: { rev: "OTHER", path: "src/main.ts" }, beforeText: "x", afterText: "y" }),
    );
    expect(result.current.state.gitFileDiff).toMatchObject({ status: "loading" });
  });

  it("reports a failed diff inside the pane", async () => {
    const result = await connected();
    act(() => result.current.fetchGitFileDiff({ rev: "a", path: "a.ts" }, { rev: "b", path: "a.ts" }));
    const requestId = result.current.state.gitFileDiff!.requestId;
    act(() => mockWs!.receive({ type: "git_error", requestId, message: "Binary file" }));
    await waitFor(() => expect(result.current.state.gitFileDiff).toMatchObject({ status: "error", error: "Binary file" }));
    expect(result.current.state.errors).toHaveLength(0);
  });

  it("forgets everything when the pane closes", async () => {
    const result = await connected();
    await openHistory(result);
    act(() => result.current.closeGitFileHistory());
    await waitFor(() => expect(result.current.state.gitFileHistory).toBeNull());
    expect(result.current.state.gitFileDiff).toBeNull();
  });
});

describe("git errors that belong nowhere in particular", () => {
  it("land in the error list", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "git_error", requestId: "gitshow:1", message: "git is not available" }));
    await waitFor(() => expect(result.current.state.errors).toContain("git: git is not available"));
  });

  it("but a viewer diff failure lands in the viewer", async () => {
    const result = await connected();
    act(() => result.current.readFile("a.ts"));
    const readId = lastRequestId();
    act(() => mockWs!.receive({ type: "file_content", requestId: readId, path: "a.ts", content: "a", size: 1, mtimeMs: 1 }));
    await waitFor(() => expect(result.current.state.openFile).toMatchObject({ status: "loaded" }));

    act(() => result.current.fetchGitDiff("a.ts"));
    act(() => mockWs!.receive({ type: "git_error", requestId: lastRequestId(), message: "Binary file" }));
    await waitFor(() => expect(result.current.state.gitDiff).toMatchObject({ path: "a.ts", error: "Binary file" }));
    expect(result.current.state.errors).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// The outgoing commands. Each is a one-liner, but its frame is the contract the
// server validates: a wrong `type` or a missing field is refused there and shows
// up here as a button that silently does nothing.
// ---------------------------------------------------------------------------
describe("commands on the wire", () => {
  /** The last frame the hook sent, parsed. */
  function lastFrame() {
    return JSON.parse(mockWs!.sent[mockWs!.sent.length - 1]) as Record<string, unknown>;
  }

  const cases: Array<[string, (api: Awaited<ReturnType<typeof connected>>["current"]) => void, Record<string, unknown>]> = [
    ["prompt", (api) => api.prompt("hello"), { type: "prompt", text: "hello" }],
    ["prompt with images", (api) => api.prompt("look", [{ data: "AA", mimeType: "image/png" }]), { type: "prompt", text: "look", images: [{ data: "AA", mimeType: "image/png" }] }],
    ["abort", (api) => api.abort(), { type: "abort" }],
    ["setModel", (api) => api.setModel("anthropic", "opus"), { type: "set_model", provider: "anthropic", id: "opus" }],
    ["setThinking", (api) => api.setThinking("high"), { type: "set_thinking", level: "high" }],
    ["newSession", (api) => api.newSession(), { type: "new_session" }],
    ["switchSession", (api) => api.switchSession("/s/a.jsonl"), { type: "switch_session", path: "/s/a.jsonl" }],
    ["deleteSession", (api) => api.deleteSession("/s/a.jsonl"), { type: "delete_session", path: "/s/a.jsonl" }],
    ["listSessions", (api) => api.listSessions(), { type: "list_sessions" }],
    ["renameSession", (api) => api.renameSession("/s/a.jsonl", "notes"), { type: "rename_session", path: "/s/a.jsonl", name: "notes" }],
    ["listTree", (api) => api.listTree(), { type: "list_tree" }],
    ["navigateTree", (api) => api.navigateTree("e1"), { type: "navigate_tree", entryId: "e1" }],
    ["forkSession", (api) => api.forkSession("e1"), { type: "fork_session", entryId: "e1" }],
    ["editPrompt", (api) => api.editPrompt("e1", "again"), { type: "edit_prompt", entryId: "e1", text: "again" }],
    ["compact", (api) => api.compact(), { type: "compact" }],
    ["fetchGitLog", (api) => api.fetchGitLog("projA", 20), { type: "git_log", repo: "projA", limit: 20 }],
    ["fetchGitShow", (api) => api.fetchGitShow("projA", "abc1234"), { type: "git_show", repo: "projA", sha: "abc1234" }],
    ["setCredential", (api) => api.setCredential("openai", "sk-x"), { type: "set_credential", provider: "openai", apiKey: "sk-x" }],
    [
      "declareProvider",
      (api) => api.declareProvider({ provider: "corp", baseUrl: "https://x/v1", apiKey: "k", models: ["m"] }),
      { type: "declare_provider", provider: "corp", baseUrl: "https://x/v1", apiKey: "k", models: ["m"] },
    ],
    [
      "updateConfig",
      (api) => api.updateConfig({ sandbox: { root: "/w", allowWrite: true, allowBash: false }, userSkillPaths: ["/mnt/skills"] }),
      { type: "update_config", sandbox: { root: "/w", allowWrite: true, allowBash: false }, userSkillPaths: ["/mnt/skills"] },
    ],
    [
      "browseServerDirectory",
      (api) => api.browseServerDirectory("/mnt"),
      { type: "browse_server_directory", path: "/mnt" },
    ],
    [
      "suggestAgentResourceClonePath",
      (api) => api.suggestAgentResourceClonePath("https://example.test/resources.git"),
      { type: "suggest_agent_resource_clone_path", repositoryUrl: "https://example.test/resources.git" },
    ],
    [
      "cloneAgentResourceRepository",
      (api) => api.cloneAgentResourceRepository("https://example.test/resources.git", "/srv/resources"),
      { type: "clone_agent_resource_repository", repositoryUrl: "https://example.test/resources.git", destinationPath: "/srv/resources" },
    ],
    [
      "enrollAgentResourceRepository",
      (api) => api.enrollAgentResourceRepository("preview", ["/srv/resources/skills"], []),
      { type: "enroll_agent_resource_repository", previewToken: "preview", skillRoots: ["/srv/resources/skills"], extensionRoots: [] },
    ],
    [
      "refreshAgentResourceRepositories",
      (api) => api.refreshAgentResourceRepositories("repo-1"),
      { type: "refresh_agent_resource_repositories", repositoryId: "repo-1" },
    ],
    [
      "updateAgentResourceRepository",
      (api) => api.updateAgentResourceRepository("repo-1", "assessment", "local", "upstream", true),
      {
        type: "update_agent_resource_repository",
        repositoryId: "repo-1",
        assessmentToken: "assessment",
        localRevision: "local",
        upstreamRevision: "upstream",
        allowExecutableChanges: true,
      },
    ],
    [
      "enrollAgentResourceRepository with a collection selection",
      (api) => api.enrollAgentResourceRepository("preview", [], [], ["dev-skills/react"]),
      { type: "enroll_agent_resource_repository", previewToken: "preview", skillRoots: [], extensionRoots: [], enabledSkills: ["dev-skills/react"] },
    ],
    [
      "setAgentResourceSkills",
      (api) => api.setAgentResourceSkills("repo-1", ["dev-skills/react", "agent-skills/a2a"]),
      { type: "set_agent_resource_skills", repositoryId: "repo-1", enabledSkills: ["dev-skills/react", "agent-skills/a2a"] },
    ],
    [
      "removeAgentResourceRepository",
      (api) => api.removeAgentResourceRepository("repo-1"),
      { type: "remove_agent_resource_repository", repositoryId: "repo-1" },
    ],
  ];

  for (const [name, call, expected] of cases) {
    it(`sends the right frame for ${name}`, async () => {
      const result = await connected();
      act(() => call(result.current));
      expect(lastFrame()).toMatchObject(expected);
    });
  }

  it("omits an empty image list rather than sending one", async () => {
    const result = await connected();
    act(() => result.current.prompt("hello", []));
    expect(lastFrame()).not.toHaveProperty("images");
  });

  it("omits the limit when none was asked for", async () => {
    const result = await connected();
    act(() => result.current.fetchGitLog(""));
    expect(lastFrame()).not.toHaveProperty("limit");
  });

  it("answers a dialog and pops it from the queue", async () => {
    const result = await connected();
    act(() =>
      mockWs!.receive({ type: "extension_ui_request", id: "d1", method: "confirm", title: "Proceed?", message: "Really?" }),
    );
    await waitFor(() => expect(result.current.state.dialogQueue).toHaveLength(1));

    act(() => result.current.respondToDialog({ id: "d1", confirmed: true }));
    expect(lastFrame()).toMatchObject({ type: "extension_ui_response", id: "d1", confirmed: true });
    await waitFor(() => expect(result.current.state.dialogQueue).toHaveLength(0));
  });

  it("searches sessions and files under their own request ids", async () => {
    const result = await connected();
    act(() => result.current.searchSessions("parser"));
    expect(lastFrame()).toMatchObject({ type: "search_sessions", query: "parser" });
    expect(result.current.state.sessionSearch).toMatchObject({ status: "loading", query: "parser" });

    act(() => result.current.searchFiles("main"));
    expect(lastFrame()).toMatchObject({ type: "search_files", query: "main" });
    expect(result.current.state.fileSearch).toMatchObject({ status: "loading", query: "main" });
  });

  it("clears each search locally, without asking the server", async () => {
    const result = await connected();
    act(() => result.current.searchSessions("parser"));
    act(() => result.current.searchFiles("main"));
    const before = mockWs!.sent.length;

    act(() => result.current.clearSessionSearch());
    act(() => result.current.clearFileSearch());
    expect(mockWs!.sent).toHaveLength(before);
    expect(result.current.state.sessionSearch).toBeNull();
    expect(result.current.state.fileSearch).toBeNull();
  });

  it("dismisses a notification locally", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "extension_ui_request", id: "n1", method: "notify", message: "done" }));
    await waitFor(() => expect(result.current.state.notifications).toHaveLength(1));
    const id = result.current.state.notifications[0].id;

    act(() => result.current.dismissNotification(id));
    await waitFor(() => expect(result.current.state.notifications).toHaveLength(0));
  });
});

// ---------------------------------------------------------------------------
// Directory watching: the tree follows the disk, whoever moved it
// ---------------------------------------------------------------------------
describe("directory_changed", () => {
  /** Expand `path` and answer the listing, so the tree is actually holding it. */
  async function withExpanded(paths: string[]) {
    const result = await connected();
    for (const path of paths) {
      act(() => result.current.listDirectory(path));
      act(() =>
        mockWs!.receive({
          type: "directory_listing",
          requestId: lastRequestId(),
          path,
          entries: [{ name: "existing.txt", type: "file" }],
        }),
      );
    }
    await waitFor(() => expect(result.current.state.fileTree[paths[paths.length - 1]!]).toBeDefined());
    return result;
  }

  const sentSince = (from: number) => mockWs!.sent.slice(from).map((raw) => JSON.parse(raw) as Record<string, unknown>);

  it("re-lists a directory the tree is holding", async () => {
    await withExpanded(["docs"]);
    const before = mockWs!.sent.length;

    act(() => mockWs!.receive({ type: "directory_changed", path: "docs" }));

    expect(sentSince(before)).toContainEqual(expect.objectContaining({ type: "list_directory", path: "docs" }));
  });

  it("keeps a refreshed directory's entries on screen instead of blanking it", async () => {
    // Regression, and one only the running app produced: dispatching "loading"
    // here unmounts the directory's rows, and a row's expanded state is its own —
    // so re-listing the root collapsed the whole tree and lost the user's place,
    // while the wire traffic looked perfect. Entries stay until the new ones land.
    const result = await withExpanded(["", "docs"]);

    act(() => mockWs!.receive({ type: "directory_changed", path: "" }));
    expect(result.current.state.fileTree[""]).toEqual([{ name: "existing.txt", type: "file" }]);

    act(() => result.current.refreshFileTree());
    expect(result.current.state.fileTree[""]).toEqual([{ name: "existing.txt", type: "file" }]);
    expect(result.current.state.fileTree["docs"]).toEqual([{ name: "existing.txt", type: "file" }]);
  });

  it("does show loading when the directory has nothing to keep showing", async () => {
    const result = await connected();
    act(() => result.current.listDirectory("docs"));
    act(() =>
      mockWs!.receive({ type: "file_browser_error", requestId: lastRequestId(), path: "docs", message: "gone" }),
    );
    await waitFor(() => expect(result.current.state.fileTree["docs"]).toHaveProperty("error"));

    // Retrying a directory that errored has no stale rows to preserve, so the
    // placeholder is the honest thing to show.
    act(() => result.current.refreshFileTree());
    expect(result.current.state.fileTree["docs"]).toBe("loading");
  });

  it("ignores a directory the tree never expanded", async () => {
    // The server watches every directory ever listed, including ones since
    // collapsed — and it has no idea what this client is displaying. Deciding
    // here is what keeps a collapsed branch from costing a round trip.
    await withExpanded(["docs"]);
    const before = mockWs!.sent.length;

    act(() => mockWs!.receive({ type: "directory_changed", path: "never-opened" }));

    expect(sentSince(before)).not.toContainEqual(expect.objectContaining({ type: "list_directory", path: "never-opened" }));
  });

  // openlore: scenario=ThePreviousFileIsShownAgain spec=file
  it("ThePreviousFileIsShownAgain: a binary opened from the tree goes to its application and leaves no tab", async () => {
    const result = await connected();
    act(() => result.current.readFile("notes.md", undefined, undefined, { orOpen: true }));
    expect(JSON.parse(mockWs!.sent.at(-1)!)).toMatchObject({ type: "read_file", path: "notes.md", orOpen: true });
    act(() => mockWs!.receive({ type: "file_content", requestId: lastRequestId(), path: "notes.md", content: "n", size: 1, mtimeMs: 1 }));

    act(() => result.current.readFile("part.dwg", undefined, undefined, { orOpen: true }));
    const first = lastRequestId();
    act(() => result.current.readFile("part.dwg", undefined, undefined, { orOpen: true }));
    expect(lastRequestId(), "a second double-click while it opens asks nothing").toBe(first);
    act(() => mockWs!.receive({ type: "file_operation_result", requestId: first, operation: "open_native", path: "part.dwg" }));
    expect(result.current.state.openFile).toMatchObject({ status: "loaded", path: "notes.md", content: "n" });
    expect(result.current.state.openTabs).toEqual(["notes.md"]);

    // Gone on to another file before the answer: that one stays, and the binary's tab still goes.
    act(() => result.current.readFile("other.dwg", undefined, undefined, { orOpen: true }));
    const late = lastRequestId();
    act(() => result.current.readFile("b.md"));
    act(() => mockWs!.receive({ type: "file_operation_result", requestId: late, operation: "open_native", path: "other.dwg" }));
    expect(result.current.state.openFile).toMatchObject({ status: "loading", path: "b.md" });
    expect(result.current.state.openTabs).toEqual(["notes.md", "b.md"]);
  });

  it("asks for no application for what the viewer draws, nor when the file is not opened from the tree", async () => {
    const result = await connected();
    for (const path of ["photo.png", "paper.pdf"]) {
      act(() => result.current.readFile(path, undefined, undefined, { orOpen: true }));
      expect(JSON.parse(mockWs!.sent.at(-1)!)).not.toHaveProperty("orOpen");
    }
    act(() => result.current.readFile("part.dwg"));
    expect(JSON.parse(mockWs!.sent.at(-1)!)).not.toHaveProperty("orOpen");
  });

  it("re-reads the open preview when its own directory changed", async () => {
    const result = await connected();
    act(() => result.current.readFile("docs/note.md"));
    act(() =>
      mockWs!.receive({ type: "file_content", requestId: lastRequestId(), path: "docs/note.md", content: "old", size: 3, mtimeMs: 1 }),
    );
    await waitFor(() => expect(result.current.state.openFile?.status).toBe("loaded"));
    const before = mockWs!.sent.length;

    // The watcher names the directory, not the entry, so the file the viewer is
    // showing may well be the thing that moved.
    act(() => mockWs!.receive({ type: "directory_changed", path: "docs" }));

    expect(sentSince(before)).toContainEqual(expect.objectContaining({ type: "read_file", path: "docs/note.md" }));
  });

  it("keeps the open preview's content on screen while its directory's re-read is in flight", async () => {
    // Same regression as the file tree's "keeps a refreshed directory's entries on
    // screen" test above: flipping openFile to "loading" for this re-read unmounts
    // the rendered markdown for the length of the round trip, on every directory
    // event — chatty on Windows, where a single write can fire several.
    const result = await connected();
    act(() => result.current.readFile("docs/note.md"));
    act(() =>
      mockWs!.receive({ type: "file_content", requestId: lastRequestId(), path: "docs/note.md", content: "old", size: 3, mtimeMs: 1 }),
    );
    await waitFor(() => expect(result.current.state.openFile?.status).toBe("loaded"));

    act(() => mockWs!.receive({ type: "directory_changed", path: "docs" }));
    expect(result.current.state.openFile).toMatchObject({ status: "loaded", path: "docs/note.md", content: "old" });

    act(() =>
      mockWs!.receive({
        type: "file_content",
        requestId: lastRequestId(),
        path: "docs/note.md",
        content: "new",
        size: 3,
        mtimeMs: 2,
      }),
    );
    expect(result.current.state.openFile).toMatchObject({ status: "loaded", content: "new" });
  });

  it("invalidates a raw PDF preview when its directory changed", async () => {
    const result = await connected();
    act(() => result.current.readFile("docs/report.pdf"));
    act(() =>
      mockWs!.receive({
        type: "file_browser_error",
        requestId: lastRequestId(),
        path: "docs/report.pdf",
        message: "Binary file — preview not supported",
      }),
    );
    await waitFor(() => expect(result.current.state.openFile?.status).toBe("error"));
    const before = result.current.state.previewRevision;

    act(() => mockWs!.receive({ type: "directory_changed", path: "docs" }));

    expect(result.current.state.previewRevision).toBe(before + 1);
  });

  it("leaves a preview alone when some other directory changed", async () => {
    const result = await connected();
    act(() => result.current.readFile("docs/note.md"));
    act(() =>
      mockWs!.receive({ type: "file_content", requestId: lastRequestId(), path: "docs/note.md", content: "old", size: 3, mtimeMs: 1 }),
    );
    await waitFor(() => expect(result.current.state.openFile?.status).toBe("loaded"));
    const before = mockWs!.sent.length;

    act(() => mockWs!.receive({ type: "directory_changed", path: "elsewhere" }));

    expect(sentSince(before)).not.toContainEqual(expect.objectContaining({ type: "read_file" }));
  });

  it("re-lists every held directory on a manual refresh", async () => {
    const result = await withExpanded(["", "docs", "docs/deep"]);
    const before = mockWs!.sent.length;

    act(() => result.current.refreshFileTree());

    const sent = sentSince(before);
    for (const path of ["", "docs", "docs/deep"]) {
      expect(sent).toContainEqual(expect.objectContaining({ type: "list_directory", path }));
    }
  });

  it("still asks for the root on refresh when the tree came up empty", async () => {
    // The reconnect bug: a fresh `hello` clears `fileTree` while the sidebar is
    // open, so the old refresh — which only re-listed directories the tree was
    // already holding — had nothing to iterate and did nothing at all. A browser
    // reload was the only way back. The root is now always re-requested.
    const result = await connected();
    const before = mockWs!.sent.length;

    act(() => result.current.refreshFileTree());

    expect(sentSince(before)).toContainEqual(expect.objectContaining({ type: "list_directory", path: "" }));
    // ...and nothing else: there are no held directories to re-list.
    expect(sentSince(before).filter((frame) => frame.type === "list_directory")).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Keeping the file-browser root alive across reconnects and session snapshots.
//
// The rare-but-painful bug: the sidebar requested the root once, from its mount
// effect. Every WebSocket (re)connect answers with a `hello`, and applySnapshot
// clears `fileTree` — so a drop while the sidebar was open left the tree empty,
// the refresh button (held-directories only) unable to recover it, and a browser
// page reload the only way back.
// ---------------------------------------------------------------------------
describe("file-browser root across snapshots", () => {
  const helloFrame = (overrides: Record<string, unknown> = {}) => ({
    type: "hello",
    sessionId: "sess_2",
    branding: {},
    model: "",
    thinkingLevel: "off",
    models: [],
    commands: [],
    isStreaming: false,
    items: [],
    contextUsage: null,
    gitAvailable: false,
    ...overrides,
  });
  const sentSince = (from: number) => mockWs!.sent.slice(from).map((raw) => JSON.parse(raw) as Record<string, unknown>);
  const answerRootListing = () =>
    act(() =>
      mockWs!.receive({
        type: "directory_listing",
        requestId: lastRequestId(),
        path: "",
        entries: [{ name: "readme.md", type: "file" }],
      }),
    );

  it("re-requests the root on its own when a reconnect snapshot clears the tree", async () => {
    const result = await connected();

    // The sidebar's first open asks for the root; the server answers it.
    act(() => result.current.listDirectory(""));
    answerRootListing();
    await waitFor(() => expect(result.current.state.fileTree[""]).toHaveLength(1));

    // A reconnect delivers a fresh hello and applySnapshot wipes the tree — but
    // the hook re-asks for the root on its own, so it lands straight on "loading"
    // rather than staying blank until someone touches the refresh button.
    const before = mockWs!.sent.length;
    act(() => mockWs!.receive(helloFrame()));
    expect(result.current.state.fileTree[""]).toBe("loading");
    expect(sentSince(before)).toContainEqual(expect.objectContaining({ type: "list_directory", path: "" }));

    // ...and the tree fills back in once the answer lands.
    answerRootListing();
    await waitFor(() => expect(result.current.state.fileTree[""]).toHaveLength(1));
  });

  it("recovers the root after a workspace switch clears the tree with the sidebar open", async () => {
    const result = await connected();
    act(() => result.current.listDirectory(""));
    answerRootListing();
    await waitFor(() => expect(result.current.state.fileTree[""]).toHaveLength(1));

    const before = mockWs!.sent.length;
    act(() =>
      mockWs!.receive(
        helloFrame({
          type: "workspace_switched",
          sessionId: "session-beta",
          workspace: { root: "/srv/beta", name: "beta", activity: "idle", needsAttention: false },
        }),
      ),
    );

    // The switched-to project's root is requested on its own — only session_replaced
    // used to do this, so an open sidebar went blank until a manual refresh.
    expect(result.current.state.fileTree[""]).toBe("loading");
    expect(sentSince(before)).toContainEqual(expect.objectContaining({ type: "list_directory", path: "" }));
  });

  it("stays lazy: never asks for the root when the sidebar was never opened", async () => {
    const result = await connected();
    const before = mockWs!.sent.length;

    // Two more snapshots, as reconnects and a config reload would deliver them.
    act(() => mockWs!.receive(helloFrame()));
    act(() => mockWs!.receive(helloFrame({ sessionId: "sess_3" })));
    await waitFor(() => expect(result.current.state.sessionId).toBe("sess_3"));

    expect(sentSince(before)).not.toContainEqual(expect.objectContaining({ type: "list_directory" }));
  });

  it("fires once per gap, not in a loop", async () => {
    const result = await connected();
    act(() => result.current.listDirectory(""));
    answerRootListing();
    await waitFor(() => expect(result.current.state.fileTree[""]).toHaveLength(1));

    const before = mockWs!.sent.length;
    act(() => mockWs!.receive(helloFrame()));
    await waitFor(() =>
      expect(sentSince(before).filter((frame) => frame.type === "list_directory")).toHaveLength(1),
    );
    // `dir_list_started` marks the entry "loading"; the effect must not re-fire
    // on that state change.
    await waitFor(() => expect(result.current.state.fileTree[""]).toBe("loading"));
    expect(sentSince(before).filter((frame) => frame.type === "list_directory")).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Settings: server-directory browsing and the apply that must be persisted
// ---------------------------------------------------------------------------
describe("server path browsing", () => {
  it("holds the listing the server answered with", async () => {
    const result = await connected();
    act(() => result.current.browseServerDirectory("/mnt"));
    expect(result.current.state.serverBrowse?.status).toBe("loading");

    act(() =>
      mockWs!.receive({
        type: "server_directory",
        requestId: lastRequestId(),
        path: "/mnt",
        parent: "/",
        entries: [{ name: "skills", path: "/mnt/skills" }],
      }),
    );

    expect(result.current.state.serverBrowse).toMatchObject({
      status: "loaded",
      path: "/mnt",
      parent: "/",
      entries: [{ name: "skills", path: "/mnt/skills" }],
    });
  });

  it("ignores an answer to a browse the user has moved past", async () => {
    const result = await connected();
    act(() => result.current.browseServerDirectory("/mnt"));
    const stale = lastRequestId();
    act(() => result.current.browseServerDirectory("/srv"));
    const current = lastRequestId();

    act(() =>
      mockWs!.receive({ type: "server_directory", requestId: stale, path: "/mnt", parent: "/", entries: [{ name: "old", path: "/mnt/old" }] }),
    );

    // Still waiting on the browse the user actually asked for.
    expect(result.current.state.serverBrowse).toMatchObject({ status: "loading", requestId: current });
    expect(result.current.state.serverBrowse?.entries).toEqual([]);

    act(() =>
      mockWs!.receive({ type: "server_directory", requestId: current, path: "/srv", parent: "/", entries: [{ name: "new", path: "/srv/new" }] }),
    );
    expect(result.current.state.serverBrowse).toMatchObject({ status: "loaded", path: "/srv" });
  });

  it("keeps the directory on screen when the next one cannot be read", async () => {
    const result = await connected();
    act(() => result.current.browseServerDirectory("/"));
    act(() =>
      mockWs!.receive({
        type: "server_directory",
        requestId: lastRequestId(),
        path: "/",
        parent: null,
        entries: [{ name: "private", path: "/private" }],
      }),
    );
    act(() => result.current.browseServerDirectory("/private"));
    act(() =>
      mockWs!.receive({
        type: "server_directory_error",
        requestId: lastRequestId(),
        path: "/private",
        message: 'Cannot list "/private": permission denied',
      }),
    );

    expect(result.current.state.serverBrowse?.status).toBe("error");
    expect(result.current.state.serverBrowse?.error).toMatch(/permission denied/);
    expect(result.current.state.serverBrowse?.entries).toEqual([{ name: "private", path: "/private" }]);
    // Path and entries stay the same directory: otherwise "Use this directory"
    // would offer the path the server just refused to read.
    expect(result.current.state.serverBrowse?.path).toBe("/");
  });

  it("drops the listing when the picker is closed", async () => {
    const result = await connected();
    act(() => result.current.browseServerDirectory("/"));
    act(() => result.current.closeServerBrowser());
    expect(result.current.state.serverBrowse).toBeNull();
  });
});

describe("applying settings", () => {
  it("stays in flight until the server acknowledges a persisted change", async () => {
    const result = await connected();
    act(() => result.current.updateConfig({ userSkillPaths: ["/mnt/skills"] }));
    expect(result.current.state.settingsApply).toEqual({ status: "applying" });

    act(() =>
      mockWs!.receive({
        type: "update_config_ack",
        sessionId: "sess_2",
        branding: {},
        model: "",
        thinkingLevel: "off",
        models: [],
        commands: [],
        isStreaming: false,
        items: [],
        userSkillPaths: ["/mnt/skills"],
      }),
    );

    expect(result.current.state.settingsApply).toBeNull();
    expect(result.current.state.userSkillPaths).toEqual(["/mnt/skills"]);
  });

  it("carries the server's refusal back to the settings menu", async () => {
    const result = await connected();
    act(() => result.current.updateConfig({ userSkillPaths: ["/mnt/skills"] }));
    act(() => mockWs!.receive({ type: "error", message: "cannot save /etc/pi.json: read-only file system" }));

    expect(result.current.state.settingsApply).toEqual({
      status: "error",
      message: "cannot save /etc/pi.json: read-only file system",
    });
    // The configured paths are still the server's — nothing was applied.
    expect(result.current.state.userSkillPaths).toEqual([]);
  });

  it("leaves an unrelated error alone when no apply is waiting", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "error", message: "something else broke" }));
    expect(result.current.state.settingsApply).toBeNull();
    expect(result.current.state.errors).toEqual(["something else broke"]);
  });
});

describe("integrated terminal in useAgent", () => {
  const sentSince = (from: number) => mockWs!.sent.slice(from).map((raw) => JSON.parse(raw) as Record<string, unknown>);

  it("sends terminal wire messages and notifies listeners", async () => {
    const result = await connected();
    let before = mockWs!.sent.length;

    // openTerminal
    act(() => result.current.openTerminal("term-1", "/test/dir", 80, 24));
    expect(sentSince(before)).toContainEqual({
      type: "terminal_open",
      terminalId: "term-1",
      cwd: "/test/dir",
      cols: 80,
      rows: 24,
    });

    // sendTerminalInput
    before = mockWs!.sent.length;
    act(() => result.current.sendTerminalInput("term-1", "ls -la\n"));
    expect(sentSince(before)).toContainEqual({
      type: "terminal_input",
      terminalId: "term-1",
      data: "ls -la\n",
    });

    // getTerminalCwd
    before = mockWs!.sent.length;
    act(() => result.current.getTerminalCwd("term-1"));
    expect(sentSince(before)).toContainEqual({
      type: "terminal_get_cwd",
      terminalId: "term-1",
    });

    // resizeTerminal
    before = mockWs!.sent.length;
    act(() => result.current.resizeTerminal("term-1", 120, 40));
    expect(sentSince(before)).toContainEqual({
      type: "terminal_resize",
      terminalId: "term-1",
      cols: 120,
      rows: 40,
    });

    // subscribeTerminal
    const onData = vi.fn();
    const onCwd = vi.fn();
    const onExit = vi.fn();
    const onError = vi.fn();

    const unsubscribe = result.current.subscribeTerminal("term-1", {
      onData,
      onCwd,
      onExit,
      onError,
    });

    // Receive server events
    act(() => mockWs!.receive({ type: "terminal_data", terminalId: "term-1", data: "output text\n" }));
    expect(onData).toHaveBeenCalledWith("output text\n");

    act(() => mockWs!.receive({ type: "terminal_cwd", terminalId: "term-1", cwd: "/test/sub" }));
    expect(onCwd).toHaveBeenCalledWith("/test/sub");

    act(() => mockWs!.receive({ type: "terminal_exit", terminalId: "term-1", exitCode: 0 }));
    expect(onExit).toHaveBeenCalledWith(0);

    act(() => mockWs!.receive({ type: "terminal_error", terminalId: "term-1", message: "pty error" }));
    expect(onError).toHaveBeenCalledWith("pty error");

    // Unsubscribe
    act(() => unsubscribe());

    // closeTerminal
    before = mockWs!.sent.length;
    act(() => result.current.closeTerminal("term-1"));
    expect(sentSince(before)).toContainEqual({
      type: "terminal_close",
      terminalId: "term-1",
    });
  });
});

describe("agent resource operations", () => {
  const inventory = {
    capabilities: { skills: "available", extensions: "available" },
    resources: [{ id: "skill:a", kind: "skill", name: "a", origin: "runtime", path: "/repo/a/SKILL.md" }],
    repositories: [{
      id: "repo-1",
      name: "repo",
      path: "/repo",
      resourceIds: ["skill:a"],
      containsExtensions: false,
      assessment: { repositoryId: "repo-1", status: "unchecked" },
    }],
  };

  it("correlates refresh answers and merges only the matching assessment", async () => {
    const result = await connected([], { agentResources: inventory });
    act(() => result.current.refreshAgentResourceRepositories("repo-1"));
    const requestId = lastRequestId();
    act(() => mockWs!.receive({ type: "agent_resource_assessments", requestId: "stale", assessments: [{ repositoryId: "repo-1", status: "current" }] }));
    expect(result.current.state.agentResources?.repositories[0].assessment.status).toBe("unchecked");
    act(() => mockWs!.receive({ type: "agent_resource_assessments", requestId, assessments: [{ repositoryId: "repo-1", status: "dirty", reason: "local changes" }] }));
    expect(result.current.state.agentResources?.repositories[0].assessment.status).toBe("dirty");
    expect(result.current.state.agentResourceOperations.refresh?.status).toBe("ready");
  });

  it("routes a correlated failure into the manager instead of the shared error banner", async () => {
    const result = await connected([], { agentResources: inventory });
    act(() => result.current.cloneAgentResourceRepository("https://user:secret@example.test/repo.git", "/repo"));
    const requestId = lastRequestId();
    act(() => mockWs!.receive({ type: "agent_resource_error", requestId, message: "Could not clone https://***@example.test/repo.git" }));
    expect(result.current.state.agentResourceOperations.preview).toMatchObject({ status: "error" });
    expect(result.current.state.errors).toEqual([]);
  });

  it("keeps update results keyed by repository and accepts the inventory produced by the operation", async () => {
    const result = await connected([], { agentResources: inventory });
    act(() => result.current.updateAgentResourceRepository("repo-1", "token", "one", "two"));
    const requestId = lastRequestId();
    const currentInventory = {
      ...inventory,
      repositories: [{ ...inventory.repositories[0], assessment: { repositoryId: "repo-1", status: "current" } }],
    };
    act(() => mockWs!.receive({
      type: "agent_resource_update_result",
      requestId,
      result: { status: "updated", repositoryId: "repo-1", beforeRevision: "one", afterRevision: "two", submodulesUpdated: false, reloads: [] },
      inventory: currentInventory,
    }));
    expect(result.current.state.agentResourceOperations.updates["repo-1"].result?.status).toBe("updated");
    expect(result.current.state.agentResources?.repositories[0].assessment.status).toBe("current");
  });

  it("adopts a workspace-broadcast resource inventory without disturbing operations", async () => {
    const result = await connected([], { agentResources: inventory });
    act(() => result.current.refreshAgentResourceRepositories("repo-1"));
    const currentInventory = {
      ...inventory,
      repositories: [{ ...inventory.repositories[0], assessment: { repositoryId: "repo-1", status: "current" } }],
    };
    act(() => mockWs!.receive({ type: "agent_resource_inventory", inventory: currentInventory }));
    expect(result.current.state.agentResources?.repositories[0].assessment.status).toBe("current");
    expect(result.current.state.agentResourceOperations.refresh?.status).toBe("loading");
  });

  it("correlates a skill selection by request and repository, and adopts its inventory", async () => {
    const result = await connected([], { agentResources: inventory });
    act(() => result.current.setAgentResourceSkills("repo-1", ["a"]));
    const requestId = lastRequestId();
    expect(result.current.state.agentResourceOperations.skills["repo-1"]).toMatchObject({ status: "loading", requestId });
    const applied = { ...inventory, repositories: [{ ...inventory.repositories[0], name: "applied" }] };
    act(() => mockWs!.receive({ type: "agent_resource_skills_applied", requestId: "stale", repositoryId: "repo-1", inventory: applied }));
    expect(result.current.state.agentResourceOperations.skills["repo-1"].status).toBe("loading");
    expect(result.current.state.agentResources?.repositories[0].name).toBe("repo");
    act(() => mockWs!.receive({ type: "agent_resource_skills_applied", requestId, repositoryId: "repo-1", inventory: applied }));
    expect(result.current.state.agentResourceOperations.skills["repo-1"].status).toBe("ready");
    expect(result.current.state.agentResources?.repositories[0].name).toBe("applied");
  });

  it("routes a refused selection and a refused removal to their own entries, not the shared banner", async () => {
    const result = await connected([], { agentResources: inventory });
    act(() => result.current.setAgentResourceSkills("repo-1", ["a"]));
    const selection = lastRequestId();
    act(() => result.current.removeAgentResourceRepository("repo-1"));
    const removal = lastRequestId();
    act(() => mockWs!.receive({ type: "agent_resource_error", requestId: selection, message: "other is busy" }));
    act(() => mockWs!.receive({ type: "agent_resource_error", requestId: removal, message: "configuration file" }));
    expect(result.current.state.agentResourceOperations.skills["repo-1"]).toMatchObject({ status: "error", message: "other is busy" });
    expect(result.current.state.agentResourceOperations.removals["repo-1"]).toMatchObject({ status: "error", message: "configuration file" });
    expect(result.current.state.errors).toEqual([]);
  });

  it("keeps a removal's result after its repository leaves the inventory", async () => {
    const result = await connected([], { agentResources: inventory });
    act(() => result.current.removeAgentResourceRepository("repo-1"));
    const requestId = lastRequestId();
    act(() => mockWs!.receive({
      type: "agent_resource_removed",
      requestId,
      repositoryId: "repo-1",
      result: { status: "removed", path: "/repo" },
      inventory: { ...inventory, repositories: [] },
    }));
    expect(result.current.state.agentResources?.repositories).toEqual([]);
    expect(result.current.state.agentResourceOperations.removals["repo-1"]).toMatchObject({ status: "ready", result: { status: "removed", path: "/repo" } });
  });

  it("keeps a resource request through the session replacement it causes, and drops it on reconnect", async () => {
    // Removing a repository or applying skills replaces the session, and the
    // replacement's snapshot reaches the client before the operation's own answer.
    // Clearing pending requests on that snapshot dropped the answer on the floor.
    const workspace = { root: "/a", name: "a", activity: "idle" };
    const frame = (type: string) => ({
      type, sessionId: "sess_replaced", workspace, workspaces: [], branding: {}, model: "", thinkingLevel: "off",
      models: [], commands: [], isStreaming: false, items: [], agentResources: inventory,
    });
    const result = await connected([], { agentResources: inventory, workspace });
    act(() => result.current.removeAgentResourceRepository("repo-1"));
    const requestId = lastRequestId();
    act(() => mockWs!.receive(frame("session_replaced")));
    expect(result.current.state.agentResourceOperations.removals["repo-1"]).toMatchObject({ status: "loading", requestId });
    act(() => mockWs!.receive({
      type: "agent_resource_removed",
      requestId,
      repositoryId: "repo-1",
      result: { status: "removed", path: "/repo" },
      inventory: { ...inventory, repositories: [] },
    }));
    expect(result.current.state.agentResourceOperations.removals["repo-1"]).toMatchObject({ status: "ready", result: { status: "removed" } });

    act(() => result.current.setAgentResourceSkills("repo-1", ["a"]));
    act(() => mockWs!.receive(frame("update_config_ack")));
    expect(result.current.state.agentResourceOperations.skills["repo-1"]?.status).toBe("loading");
    act(() => mockWs!.receive(frame("hello")));
    expect(result.current.state.agentResourceOperations.skills).toEqual({});
    expect(result.current.state.agentResourceOperations.removals).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// Reading the conversation back past compaction
// ---------------------------------------------------------------------------
describe("older history", () => {
  it("takes the count of unreachable items from the snapshot, and nothing from an empty one", async () => {
    const result = await connected([userItem("kept")], { olderItems: 42 });
    expect(result.current.state.olderHistory).toEqual({ remaining: 42, have: 0, loading: false, error: null });

    act(() =>
      mockWs!.receive({
        type: "session_replaced",
        sessionId: "sess_2",
        branding: {},
        model: "",
        thinkingLevel: "off",
        models: [],
        commands: [],
        isStreaming: false,
        items: [userItem("fresh")],
        contextUsage: null,
        gitAvailable: false,
      }),
    );
    await waitFor(() => expect(result.current.state.sessionId).toBe("sess_2"));
    expect(result.current.state.olderHistory).toBeNull();
  });

  it("prepends what the server serves and advances the cursor", async () => {
    const result = await connected([userItem("kept")], { olderItems: 5 });

    act(() => {
      void result.current.loadOlderItems();
    });
    await waitFor(() => expect(result.current.state.olderHistory?.loading).toBe(true));
    const request = JSON.parse(mockWs!.sent[mockWs!.sent.length - 1]);
    expect(request.type).toBe("history_before");
    expect(request.have).toBe(0);
    expect(request.sessionId).toBe("sess_1");

    act(() =>
      mockWs!.receive({
        type: "history_items",
        requestId: request.requestId,
        items: [userItem("first"), userItem("second")],
        remaining: 3,
      }),
    );

    await waitFor(() => expect(result.current.state.items.length).toBe(3));
    expect(result.current.state.items.map((item) => (item.kind === "user" ? item.text : ""))).toEqual([
      "first",
      "second",
      "kept",
    ]);
    expect(result.current.state.olderHistory).toEqual({ remaining: 3, have: 2, loading: false, error: null });
  });

  it("issues one request while another is in flight", async () => {
    const result = await connected([userItem("kept")], { olderItems: 5 });
    const before = mockWs!.sent.length;

    act(() => {
      void result.current.loadOlderItems();
      void result.current.loadOlderItems();
      void result.current.loadOlderItems();
    });
    await waitFor(() => expect(result.current.state.olderHistory?.loading).toBe(true));

    const requests = mockWs!.sent.slice(before).filter((frame) => JSON.parse(frame).type === "history_before");
    expect(requests.length).toBe(1);
  });

  it("asks for nothing once the conversation's beginning has been reached", async () => {
    const result = await connected([userItem("kept")], { olderItems: 2 });
    act(() => {
      void result.current.loadOlderItems();
    });
    await waitFor(() => expect(result.current.state.olderHistory?.loading).toBe(true));
    const request = JSON.parse(mockWs!.sent[mockWs!.sent.length - 1]);
    act(() =>
      mockWs!.receive({
        type: "history_items",
        requestId: request.requestId,
        items: [userItem("first"), userItem("second")],
        remaining: 0,
      }),
    );
    await waitFor(() => expect(result.current.state.olderHistory?.remaining).toBe(0));

    const before = mockWs!.sent.length;
    act(() => {
      void result.current.loadOlderItems();
    });
    expect(mockWs!.sent.slice(before).filter((frame) => JSON.parse(frame).type === "history_before").length).toBe(0);
  });

  it("keeps the transcript and reports a refusal the reader can retry", async () => {
    const result = await connected([userItem("kept")], { olderItems: 5 });
    act(() => {
      void result.current.loadOlderItems();
    });
    await waitFor(() => expect(result.current.state.olderHistory?.loading).toBe(true));
    const request = JSON.parse(mockWs!.sent[mockWs!.sent.length - 1]);

    act(() =>
      mockWs!.receive({
        type: "history_unavailable",
        requestId: request.requestId,
        kind: "unsupported",
        reason: "reading further back is not available with the rpc agent runtime",
      }),
    );

    await waitFor(() => expect(result.current.state.olderHistory?.error).toMatch(/rpc agent runtime/));
    expect(result.current.state.items.length).toBe(1);
    expect(result.current.state.olderHistory?.loading).toBe(false);
    expect(result.current.state.olderHistory?.remaining).toBe(5);
  });

  it("says nothing to the reader when the session moved under the request", async () => {
    const result = await connected([userItem("kept")], { olderItems: 5 });
    act(() => {
      void result.current.loadOlderItems();
    });
    await waitFor(() => expect(result.current.state.olderHistory?.loading).toBe(true));
    const request = JSON.parse(mockWs!.sent[mockWs!.sent.length - 1]);

    act(() =>
      mockWs!.receive({
        type: "history_unavailable",
        requestId: request.requestId,
        kind: "stale",
        reason: "the session changed while the request was in flight",
      }),
    );

    await waitFor(() => expect(result.current.state.olderHistory?.loading).toBe(false));
    expect(result.current.state.olderHistory?.error).toBe("");
    expect(result.current.state.items.length).toBe(1);
  });

  it("ignores an answer to a request it is no longer waiting for", async () => {
    const result = await connected([userItem("kept")], { olderItems: 5 });
    act(() =>
      mockWs!.receive({
        type: "history_items",
        requestId: "history:never-asked",
        items: [userItem("stranger")],
        remaining: 0,
      }),
    );
    expect(result.current.state.items.map((item) => (item.kind === "user" ? item.text : ""))).toEqual(["kept"]);
  });
});

describe("fileIo: reading and writing a file that is not the open one", () => {
  function connected() {
    const { result } = renderHook(() => useAgent());
    act(() => mockWs!.open());
    return result;
  }
  const last = () => JSON.parse(mockWs!.sent[mockWs!.sent.length - 1]) as Record<string, unknown> & { requestId: string };

  it("answers a read and a write to their caller, without touching the open file", async () => {
    const result = connected();
    const reading = result.current.fileIo.read("docs/a.drawio");
    const read = last();
    expect(read).toMatchObject({ type: "read_file", path: "docs/a.drawio" });
    act(() => mockWs!.receive({ type: "file_content", requestId: read.requestId, path: "docs/a.drawio", content: "<mxfile/>", size: 9, mtimeMs: 1000 }));
    await expect(reading).resolves.toEqual({ content: "<mxfile/>", mtimeMs: 1000 });
    expect(result.current.state.openFile).toBeNull();

    const writing = result.current.fileIo.write("docs/a.drawio", "<mxfile></mxfile>", 1000);
    const write = last();
    expect(write).toMatchObject({ type: "write_file", path: "docs/a.drawio", content: "<mxfile></mxfile>", expectedMtimeMs: 1000 });
    act(() => mockWs!.receive({ type: "file_written", requestId: write.requestId, path: "docs/a.drawio", size: 17, mtimeMs: 2000 }));
    await expect(writing).resolves.toEqual({ mtimeMs: 2000 });
    expect(result.current.state.openFile).toBeNull();
  });

  it("rejects a refused write with the server's reason, so a conflict can be told apart", async () => {
    const result = connected();
    const writing = result.current.fileIo.write("docs/a.drawio", "x", 1000);
    const write = last();
    act(() => mockWs!.receive({ type: "file_browser_error", requestId: write.requestId, path: "docs/a.drawio", message: "changed on disk", reason: "conflict" }));
    await expect(writing).rejects.toMatchObject({ name: "FileIoError", reason: "conflict", message: "changed on disk" });
  });

  it("rejects what is pending when the connection drops", async () => {
    const result = connected();
    const reading = result.current.fileIo.read("docs/a.drawio");
    act(() => mockWs!.disconnect(1006));
    await expect(reading).rejects.toThrow("connection dropped");
  });

  it("calls a path's listeners when it, or its directory, changes, and stops once unsubscribed", () => {
    const result = connected();
    const mine = vi.fn();
    const other = vi.fn();
    const stop = result.current.fileIo.onChanged("docs/a.drawio", mine);
    result.current.fileIo.onChanged("docs/b.drawio", other);
    act(() => mockWs!.receive({ type: "file_changed", path: "docs/a.drawio" }));
    expect(mine).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
    // A removal or replacement is reported for the directory
    act(() => mockWs!.receive({ type: "directory_changed", path: "docs" }));
    expect(mine).toHaveBeenCalledTimes(2);
    expect(other).toHaveBeenCalledTimes(1);
    stop();
    act(() => mockWs!.receive({ type: "file_changed", path: "docs/a.drawio" }));
    expect(mine).toHaveBeenCalledTimes(2);
  });

  it("keeps the same fileIo across renders, so subscribers do not churn", () => {
    const { result, rerender } = renderHook(() => useAgent());
    const first = result.current.fileIo;
    rerender();
    expect(result.current.fileIo).toBe(first);
  });
});

/** The upload_file message, once the file has been read and sent. */
async function sentUpload() {
  await waitFor(() => expect(JSON.parse(mockWs!.sent.at(-1)!).type).toBe("upload_file"));
  return JSON.parse(mockWs!.sent.at(-1)!);
}

describe("directory import requests", () => {
  it("sends an explicit existing destination, including the root, and resolves the saved name", async () => {
    const result = await connected([], { workspace: { id: "work", root: "/work", name: "work", activity: "idle", needsAttention: false } });
    let promise!: Promise<string>;
    act(() => { promise = result.current.uploadFile("file.txt", new Blob(["a"]), ""); });
    const request = await sentUpload();
    expect(request).toMatchObject({ type: "upload_file", destinationDirectory: "", existingDirectory: true, name: "file.txt", workspaceId: "work" });
    act(() => mockWs!.receive({ type: "file_uploaded", requestId: request.requestId, path: "file-1.txt" }));
    await expect(promise).resolves.toBe("file-1.txt");
  });
  it("does not redirect an old callback after a switch is requested", async () => {
    const result = await connected();
    const oldUpload = result.current.uploadFile;
    act(() => result.current.switchWorkspace("/other"));
    const before = mockWs!.sent.length;
    await expect(oldUpload("file.txt", new Blob(["a"]), "src")).rejects.toThrow(/workspace changed/);
    expect(mockWs!.sent).toHaveLength(before);
  });
  it("refuses imports in a read-only workspace", async () => {
    const result = await connected([], { writableRoot: null });
    await expect(result.current.uploadFile("file.txt", new Blob(["a"]), "src")).rejects.toThrow(/read-only/);
  });
});

it("rejects an old import completion without listing its directory in the new project", async () => {
  const result = await connected();
  let pending!: Promise<string>;
  act(() => { pending = result.current.uploadFile("one.txt", new Blob(["a"]), "src"); });
  const request = await sentUpload();
  act(() => result.current.switchWorkspace("/other"));
  const before = mockWs!.sent.length;
  const outcome = pending.then(() => null, (error: Error) => error);
  act(() => mockWs!.receive({ type: "file_uploaded", requestId: request.requestId, path: "src/one.txt" }));
  expect(await outcome).toMatchObject({ message: expect.stringMatching(/workspace changed/) });
  expect(mockWs!.sent).toHaveLength(before);
});

it("refuses a new directory import while a workspace switch is still pending", async () => {
  const result = await connected();
  act(() => result.current.switchWorkspace("/other"));
  await waitFor(() => expect(result.current.state.switching).toBe(true));
  const before = mockWs!.sent.length;
  await expect(result.current.uploadFile("file.txt", new Blob(["a"]), "src")).rejects.toThrow(/workspace changed/);
  expect(mockWs!.sent).toHaveLength(before);
});

it("refreshes an imported symlink alias rather than just its canonical returned parent", async () => {
  const result = await connected();
  let promise!: Promise<string>;
  act(() => { promise = result.current.uploadFile("one.txt", new Blob(["a"]), "alias"); });
  const request = await sentUpload();
  act(() => mockWs!.receive({ type: "file_uploaded", requestId: request.requestId, path: "real/one.txt" }));
  await expect(promise).resolves.toBe("real/one.txt");
  expect(JSON.parse(mockWs!.sent.at(-1)!)).toMatchObject({ type: "list_directory", path: "alias" });
});

it("keeps an import callback usable across a new session with the same filesystem scope", async () => {
  const result = await connected();
  const upload = result.current.uploadFile;
  act(() => mockWs!.receive({ type: "session_replaced", sessionId: "new", items: [], model: "", thinkingLevel: "off", commands: [], models: [], isStreaming: false }));
  let promise!: Promise<string>;
  act(() => { promise = upload("one.txt", new Blob(["a"]), "src"); });
  const request = await sentUpload();
  expect(request).toMatchObject({ type: "upload_file", existingDirectory: true });
  act(() => mockWs!.receive({ type: "file_uploaded", requestId: request.requestId, path: "src/one.txt" }));
  await expect(promise).resolves.toBe("src/one.txt");
});

describe("uploads over HTTP", () => {
  const LIMIT = 512 * 1024 * 1024;
  const workspace = { id: "work", root: "/work", name: "work", activity: "idle", needsAttention: false };
  type Call = { url: string; init: RequestInit };

  /** A fetch that answers the upload route with `answer` and records what it was sent. */
  function uploadRoute(answer: { status: number; body: unknown }) {
    const calls: Call[] = [];
    vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
      if (String(url).includes("/files/upload")) {
        calls.push({ url: String(url), init });
        return Promise.resolve({ ok: answer.status < 300, status: answer.status, json: () => Promise.resolve(answer.body) });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });
    return calls;
  }

  it("UploadStreamedOverHttp: sends the file itself to the project shown, and nothing over the socket", async () => {
    const calls = uploadRoute({ status: 200, body: { path: "uploads/big.pdf" } });
    const read = vi.spyOn(FileReader.prototype, "readAsDataURL");
    const result = await connected([], { workspace, uploadMaxBytes: LIMIT, writableRoot: "" });
    const before = mockWs!.sent.length;
    const file = new Blob(["%PDF-1.7"], { type: "application/pdf" });

    await expect(result.current.uploadFile("big.pdf", file)).resolves.toBe("uploads/big.pdf");

    expect(calls).toHaveLength(1);
    const url = new URL(calls[0].url, "http://page");
    expect(url.pathname).toBe("/files/upload");
    expect(Object.fromEntries(url.searchParams)).toEqual({ name: "big.pdf", directory: "uploads", workspace: "work" });
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.body).toBe(file);
    expect((calls[0].init.headers as Record<string, string>)["Content-Type"]).toBe("application/octet-stream");
    expect(read).not.toHaveBeenCalled();
    expect(mockWs!.sent.slice(before).map((raw) => JSON.parse(raw).type)).not.toContain("upload_file");
    read.mockRestore();
  });

  it("a tree import names its existing folder, and the folder is listed again", async () => {
    const calls = uploadRoute({ status: 200, body: { path: "src/one.txt" } });
    const result = await connected([], { workspace, uploadMaxBytes: LIMIT });

    await expect(result.current.uploadFile("one.txt", new Blob(["a"]), "src")).resolves.toBe("src/one.txt");

    expect(Object.fromEntries(new URL(calls[0].url, "http://page").searchParams)).toMatchObject({ directory: "src", existing: "1" });
    expect(JSON.parse(mockWs!.sent.at(-1)!)).toMatchObject({ type: "list_directory", path: "src" });
  });

  it("UploadRefusedBeforeSending: a file over the announced ceiling is refused without being read or sent", async () => {
    const calls = uploadRoute({ status: 200, body: { path: "never" } });
    const read = vi.spyOn(FileReader.prototype, "readAsDataURL");
    const result = await connected([], { workspace, uploadMaxBytes: 1024 * 1024 });
    const large = new Blob(["x"]);
    Object.defineProperty(large, "size", { value: 1024 * 1024 + 1 });

    await expect(result.current.uploadFile("large.bin", large, "src")).rejects.toMatchObject({ reason: "too-large", message: "Files are limited to 1 MB" });

    expect(calls).toHaveLength(0);
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
  });

  it("the server's refusal comes back with its reason and its words", async () => {
    uploadRoute({ status: 403, body: { error: "denied", message: "\"secret\" is outside the writable zone" } });
    const result = await connected([], { workspace, uploadMaxBytes: LIMIT });

    await expect(result.current.uploadFile("one.txt", new Blob(["a"]), "secret")).rejects.toMatchObject({ reason: "denied", message: "\"secret\" is outside the writable zone" });
  });

  it("a server without the route is sent the file over the socket, within 25 MB", async () => {
    const calls = uploadRoute({ status: 200, body: { path: "never" } });
    const result = await connected([], { workspace });
    const large = new Blob(["x"]);
    Object.defineProperty(large, "size", { value: 25 * 1024 * 1024 + 1 });
    await expect(result.current.uploadFile("large.bin", large, "src")).rejects.toMatchObject({ reason: "too-large", message: "Files are limited to 25 MB" });

    let pending!: Promise<string>;
    act(() => { pending = result.current.uploadFile("one.txt", new Blob(["a"]), "src"); });
    const request = await sentUpload();
    expect(request).toMatchObject({ type: "upload_file", contentBase64: "YQ==" });
    act(() => mockWs!.receive({ type: "file_uploaded", requestId: request.requestId, path: "src/one.txt" }));
    await expect(pending).resolves.toBe("src/one.txt");
    expect(calls).toHaveLength(0);
  });
});

describe("useAgent — files open as tabs", () => {
  async function open(result: { current: ReturnType<typeof useAgent> }, path: string, content = `content of ${path}`) {
    act(() => result.current.readFile(path));
    act(() => mockWs!.receive({ type: "file_content", requestId: lastRequestId(), path, content, size: content.length, mtimeMs: 1 }));
    await waitFor(() => expect(result.current.state.openFile).toMatchObject({ status: "loaded", path }));
  }

  it("keeps every opened file as a tab, with the content it last had", async () => {
    const result = await connected();
    await open(result, "a.md");
    await open(result, "b.md");
    expect(result.current.state.openTabs).toEqual(["a.md", "b.md"]);
    expect(result.current.state.tabFiles["a.md"]).toMatchObject({ status: "loaded", content: "content of a.md" });

    // Shown again: no second tab, and the cached content stays while it is read.
    act(() => result.current.readFile("a.md"));
    expect(result.current.state.openTabs).toEqual(["a.md", "b.md"]);
    expect(result.current.state.tabFiles["a.md"]).toMatchObject({ status: "loaded", content: "content of a.md" });
  });

  it("carries a background tab through a rename, and drops it when its file is deleted", async () => {
    const result = await connected();
    await open(result, "a.md");
    await open(result, "b.md");

    act(() => result.current.renameFile("a.md", "renamed.md"));
    act(() => mockWs!.receive({ type: "file_operation_result", requestId: lastRequestId(), operation: "rename_file", previousPath: "a.md", path: "renamed.md" }));
    await waitFor(() => expect(result.current.state.openTabs).toEqual(["renamed.md", "b.md"]));
    expect(result.current.state.tabFiles["renamed.md"]).toMatchObject({ path: "renamed.md", content: "content of a.md" });
    expect(result.current.state.tabFiles["a.md"]).toBeUndefined();
    expect(result.current.state.openFile?.path).toBe("b.md");

    act(() => result.current.deleteFile("renamed.md"));
    act(() => mockWs!.receive({ type: "file_operation_result", requestId: lastRequestId(), operation: "delete_file", path: "renamed.md" }));
    await waitFor(() => expect(result.current.state.openTabs).toEqual(["b.md"]));
    expect(result.current.state.openFile?.path).toBe("b.md");
  });

  it("drops the shown file's tab when that file is deleted, keeping the others", async () => {
    const result = await connected();
    await open(result, "a.md");
    await open(result, "b.md");
    act(() => result.current.deleteFile("b.md"));
    act(() => mockWs!.receive({ type: "file_operation_result", requestId: lastRequestId(), operation: "delete_file", path: "b.md" }));
    await waitFor(() => expect(result.current.state.openFile).toBeNull());
    expect(result.current.state.openTabs).toEqual(["a.md"]);
  });

  it("closes one tab, the shown file with it only when it was that tab's", async () => {
    const result = await connected();
    await open(result, "a.md");
    await open(result, "b.md");
    act(() => result.current.closeTab("a.md"));
    expect(result.current.state.openTabs).toEqual(["b.md"]);
    expect(result.current.state.openFile?.path).toBe("b.md");
    act(() => result.current.closeTab("b.md"));
    expect(result.current.state.openTabs).toEqual([]);
    expect(result.current.state.openFile).toBeNull();
  });

  it("closing the viewer, or another session, closes every tab", async () => {
    const result = await connected();
    await open(result, "a.md");
    await open(result, "b.md");
    act(() => result.current.closeFilePreview());
    expect(result.current.state.openTabs).toEqual([]);

    await open(result, "a.md");
    await open(result, "b.md");
    act(() =>
      mockWs!.receive({ type: "session_replaced", sessionId: "sess_2", branding: {}, model: "", thinkingLevel: "off", models: [], commands: [], isStreaming: false, items: [] }),
    );
    await waitFor(() => expect(result.current.state.openTabs).toEqual([]));
    expect(result.current.state.tabFiles).toEqual({});
  });
});

describe("changing session", () => {
  /** The frames this client sent, as objects. */
  const frames = () => mockWs!.sent.map((raw) => JSON.parse(raw) as ClientMessage);
  const replaced = (sessionId: string) => ({
    type: "session_replaced",
    sessionId,
    branding: {},
    model: "",
    thinkingLevel: "off",
    models: [],
    commands: [],
    isStreaming: false,
    items: [],
    contextUsage: null,
    gitAvailable: false,
  });

  // openlore: scenario=TheWaitIsShownAtOnce spec=session-change-feedback
  it("TheWaitIsShownAtOnce: says which conversation it is opening, and fades the old one, until the server answers", async () => {
    const result = await connected([userItem("old")]);

    act(() => result.current.switchSession("/sessions/b.jsonl", "refactor the parser"));

    expect(frames().at(-1)).toEqual({ type: "switch_session", path: "/sessions/b.jsonl" });
    expect(result.current.state.sessionChange).toEqual({ path: "/sessions/b.jsonl", title: "refactor the parser" });

    act(() => mockWs!.receive(replaced("sess_2")));
    await waitFor(() => expect(result.current.state.sessionId).toBe("sess_2"));
    expect(result.current.state.sessionChange).toBeNull();
  });

  // openlore: scenario=ASecondAskIsNotSent spec=session-change-feedback
  it("ASecondAskIsNotSent: sends a second click while one is in flight nowhere", async () => {
    // The server refuses a second change with an error; asking again only queues one
    // more replacement behind a session rebuild that is already slow.
    const result = await connected();
    act(() => result.current.switchSession("/sessions/b.jsonl", "b"));
    const sent = mockWs!.sent.length;

    act(() => result.current.switchSession("/sessions/c.jsonl", "c"));
    act(() => result.current.newSession());

    expect(mockWs!.sent.length).toBe(sent);
    expect(result.current.state.sessionChange).toEqual({ path: "/sessions/b.jsonl", title: "b" });
  });

  // openlore: scenario=TheWaitEndsWithTheAnswer spec=session-change-feedback
  it("TheWaitEndsWithTheAnswer: stops waiting on an error, and can be asked again", async () => {
    const result = await connected();
    act(() => result.current.switchSession("/sessions/b.jsonl", "b"));

    act(() => mockWs!.receive({ type: "error", message: "An extension kept the current session: the switch was cancelled" }));

    expect(result.current.state.sessionChange).toBeNull();
    act(() => result.current.switchSession("/sessions/b.jsonl", "b"));
    expect(frames().filter((f) => f.type === "switch_session")).toHaveLength(2);
  });

  // openlore: scenario=TheWaitEndsWithTheConnection spec=session-change-feedback
  it("TheWaitEndsWithTheConnection: stops waiting when the connection goes, since the answer will not come on it", async () => {
    const result = await connected();
    act(() => result.current.newSession());
    expect(frames().at(-1)).toEqual({ type: "new_session" });
    expect(result.current.state.sessionChange).toEqual({ path: null, title: null });

    act(() => mockWs!.disconnect(1006));

    await waitFor(() => expect(result.current.state.connected).toBe(false));
    expect(result.current.state.sessionChange).toBeNull();
  });
});

describe("shell commands typed with !", () => {
  const sentFrames = () => mockWs!.sent.map((data) => JSON.parse(data) as ClientMessage);

  // openlore: scenario=TheStateSaysWhetherThereIsAShell spec=user-shell-commands
  // openlore: scenario=AnExtensionsShellCountsOnceBound spec=user-shell-commands
  it("TheStateSaysWhetherThereIsAShell: the page keeps what the snapshot, extensions_bound and user_shell say", async () => {
    const without = await connected();
    expect(without.current.state.userShell).toBe(false);
    act(() => mockWs!.receive({ type: "extensions_bound", commands: [], userShell: true }));
    expect(without.current.state.userShell).toBe(true);
    // A server that does not say leaves it as it was.
    act(() => mockWs!.receive({ type: "extensions_bound", commands: [] }));
    expect(without.current.state.userShell).toBe(true);
    act(() => mockWs!.receive({ type: "user_shell", available: false }));
    expect(without.current.state.userShell).toBe(false);
  });

  it("TheStateSaysWhetherThereIsAShell: a snapshot saying so offers the shell", async () => {
    const result = await connected([], { userShell: true });
    expect(result.current.state.userShell).toBe(true);
  });

  // openlore: scenario=EnterRunsTheCommand spec=user-shell-commands
  it("EnterRunsTheCommand: runUserBash sends a user_bash frame and no prompt; abortUserBash sends the stop", async () => {
    const result = await connected();
    act(() => result.current.runUserBash("ls -la", false));
    act(() => result.current.runUserBash("git status", true));
    act(() => result.current.abortUserBash());
    const frames = sentFrames().filter((frame) => frame.type === "user_bash" || frame.type === "abort_user_bash" || frame.type === "prompt");
    expect(frames).toEqual([
      { type: "user_bash", command: "ls -la", excludeFromContext: false },
      { type: "user_bash", command: "git status", excludeFromContext: true },
      { type: "abort_user_bash" },
    ]);
    expect(result.current.state.pendingPrompt).toBeFalsy();
  });

  // openlore: scenario=ABangRunsTheCommand spec=user-shell-commands
  it("ABangRunsTheCommand: a card appears at the start, grows with the output, and takes the finished item", async () => {
    const result = await connected([{ kind: "user", text: "before" }]);
    act(() => mockWs!.receive({ type: "user_bash_start", id: "b1", command: "echo hi", excludeFromContext: false }));
    expect(result.current.state.items[1]).toMatchObject({ kind: "bash", id: "b1", command: "echo hi", running: true, output: "" });
    act(() => mockWs!.receive({ type: "user_bash_output", id: "b1", delta: "h" }));
    act(() => mockWs!.receive({ type: "user_bash_output", id: "b1", delta: "i\n" }));
    expect(result.current.state.items[1]).toMatchObject({ output: "hi\n", running: true });
    act(() => mockWs!.receive({ type: "user_bash_end", id: "b1", item: { kind: "bash", command: "echo hi", output: "hi\n", exitCode: 0 } }));
    expect(result.current.state.items).toHaveLength(2);
    expect(result.current.state.items[1]).toEqual({ kind: "bash", id: "b1", command: "echo hi", output: "hi\n", exitCode: 0 });
    expect(result.current.state.isStreaming).toBe(false);
  });

  it("keeps only the end of a long running output", async () => {
    const result = await connected();
    act(() => mockWs!.receive({ type: "user_bash_start", id: "b1", command: "yes", excludeFromContext: false }));
    act(() => mockWs!.receive({ type: "user_bash_output", id: "b1", delta: `${"x".repeat(30_000)}END` }));
    const item = result.current.state.items[0];
    if (item.kind !== "bash") throw new Error("expected the command's card");
    expect(item.output.length).toBe(20_000);
    expect(item.output.endsWith("END")).toBe(true);
  });

  // openlore: scenario=NoShellMeansNoCommand spec=user-shell-commands
  it("NoShellMeansNoCommand: a refusal with no start shows the command with why it did not run", async () => {
    const result = await connected();
    act(() =>
      mockWs!.receive({ type: "user_bash_end", id: "b2", item: { kind: "bash", command: "ls", output: "", error: "This session has no shell" } }),
    );
    expect(result.current.state.items).toEqual([{ kind: "bash", id: "b2", command: "ls", output: "", error: "This session has no shell" }]);
  });
});
