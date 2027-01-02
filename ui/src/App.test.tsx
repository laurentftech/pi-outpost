import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ChatItem, TurnUsage } from "@pi-outpost/shared";
import App from "./App";
import { UploadError } from "./uploads";
import { editorElement, editorSelection, editorText, editorView, typeInEditor } from "./components/codeEditorTesting";
import { CONVERSATION_MIN_WIDTH, VIEWER_PANE_WIDTH } from "./util/panelWidth";
import { undo } from "@codemirror/commands";

// Mock useAgent to return a controlled state without WebSocket dependency
const mockUseAgent = vi.fn();
vi.mock("./useAgent", () => ({
  useAgent: (...args: unknown[]) => mockUseAgent(...args),
}));

vi.mock("./components/PdfViewer", () => ({
  default: ({ path, onLoaded }: { path: string; onLoaded?: (path: string) => void }) => (
    <button type="button" onClick={() => onLoaded?.(path)}>
      Confirm PDF render
    </button>
  ),
}));

// Mock useTheme to avoid matchMedia / message listeners
const setTheme = vi.hoisted(() => vi.fn());
vi.mock("./theme/useTheme", () => ({
  useTheme: () => ({ theme: "dark" as const, toggle: vi.fn(), setTheme }),
}));

/** The agent state App reads, with only the fields a test cares about overridden. */
function agentState(overrides: Record<string, unknown> = {}) {
  // useAgent's reducer adds a tab for the shown file; this stand-in does the same.
  const shown = (overrides.openFile ?? null) as { path: string } | null;
  return {
    openTabs: shown ? [shown.path] : [],
    tabFiles: {},
    connectPhone: true,
    connected: true,
    conversationReady: true,
    workspace: null,
    workspaces: [],
    workspaceLocked: false,
    switching: false,
    authRequired: false,
    branding: { title: "Test App" },
    sessionId: "sess_1",
    sessionName: null,
    model: "anthropic/claude-opus-5",
    thinkingLevel: "off",
    modelSupportsReasoning: false,
    models: [{ provider: "anthropic", id: "claude-opus-5" }],
    commands: [],
    sessions: null,
    sessionSearch: null,
    tree: null,
    isStreaming: false,
    items: [] as ChatItem[],
    olderHistory: null,
    workPlan: null,
    subAgents: [],
    subAgentConversation: null,
    outcome: null,
    queue: [],
    queuedEditRefused: null,
    errors: [],
    contextUsage: null,
    isCompacting: false,
    dialogQueue: [],
    notifications: [],
    statuses: {},
    widgets: {},
    editorPrefill: null,
    fileTree: {},
    directoryRequests: {},
    openFile: null,
    previewRevision: 0,
    credentials: null,
    fileSearch: null,
    extensionPaths: [],
    configuredExtensionPaths: [],
    userExtensionPaths: [],
    extensionLock: false,
    sandbox: null,
    userSkillPaths: [],
    serverBrowse: null,
    settingsApply: null,
    versions: null,
    gitAvailable: false,
    gitStatus: null,
    gitDiff: null,
    gitLog: null,
    gitShow: null,
    gitFileHistory: null,
    gitFileDiff: null,
    ...overrides,
  };
}

/** Every callback App destructures from useAgent, each a spy. */
function agentApi(state: ReturnType<typeof agentState>) {
  return {
    state,
    authToken: null,
    submitToken: vi.fn(),
    prompt: vi.fn(),
    abort: vi.fn(),
    cancelPendingPrompt: vi.fn(),
    setModel: vi.fn(),
    setThinking: vi.fn(),
    newSession: vi.fn(),
    switchSession: vi.fn(),
    deleteSession: vi.fn(),
    listSessions: vi.fn(),
    renameSession: vi.fn(),
    searchSessions: vi.fn(),
    clearSessionSearch: vi.fn(),
    listTree: vi.fn(),
    navigateTree: vi.fn(),
    forkSession: vi.fn(),
    editPrompt: vi.fn(),
    editQueuedPrompt: vi.fn(),
    removeQueuedPrompt: vi.fn(),
    sendQueueNow: vi.fn(),
    prefillComposer: vi.fn(),
    compact: vi.fn(),
    loadOlderItems: vi.fn(),
    fetchOlderItems: vi.fn(),
    respondToDialog: vi.fn(),
    dismissNotification: vi.fn(),
    listDirectory: vi.fn(),
    readFile: vi.fn(),
    writeFile: vi.fn(),
    transcribe: vi.fn(async () => ""),
    uploadFile: vi.fn(async (name: string) => `uploads/${name}`),
    closeFilePreview: vi.fn(),
    closeTab: vi.fn(),
    searchFiles: vi.fn(),
    clearFileSearch: vi.fn(),
    fetchGitDiff: vi.fn(),
    clearGitDiff: vi.fn(),
    watchSubAgent: vi.fn(),
    stopSubAgent: vi.fn(),
    fetchGitLog: vi.fn(),
    closeGitLog: vi.fn(),
    fetchGitShow: vi.fn(),
    clearGitShow: vi.fn(),
    fetchGitFileHistory: vi.fn(),
    closeGitFileHistory: vi.fn(),
    fetchGitFileDiff: vi.fn(),
    clearGitFileDiff: vi.fn(),
    setCredential: vi.fn(),
    declareProvider: vi.fn(),
    updateConfig: vi.fn(),
    browseServerDirectory: vi.fn(),
    switchWorkspace: vi.fn(),
    getSandboxRules: vi.fn(),
    openProject: vi.fn(),
    closeProject: vi.fn(),
    openSideSession: vi.fn(),
    setOutcomeActive: vi.fn(),
    refreshOutcome: vi.fn(),
    closeServerBrowser: vi.fn(),
    openTerminal: vi.fn(),
    sendTerminalInput: vi.fn(),
    getTerminalCwd: vi.fn(),
    resizeTerminal: vi.fn(),
    closeTerminal: vi.fn(),
    subscribeTerminal: vi.fn(() => () => {}),
  };
}

beforeEach(() => {
  mockUseAgent.mockReset();
});

describe("Workspace Outcome", () => {
  const workPlan = {
    version: 1 as const,
    id: "p",
    title: "Outcome plan",
    updatedAt: "2026-09-01T00:00:00Z",
    tasks: [{ id: "task", title: "Review task", status: "needs_review" as const, dependsOn: [], resources: [], evidence: [] }],
  };
  const outcome = {
    status: "loaded" as const,
    requestId: "r",
    workspaceRoot: null,
    sessionId: "sess_1",
    outcome: {
      workspaceRoot: "/work",
      sessionId: "sess_1",
      sections: [
        { id: "work-plan", title: "Work Plan", order: 10, availability: "available" as const, entries: [
          { id: "task", source: "Work Plan", title: "Review task", status: "needs_review" as const, target: { kind: "work-plan-task" as const, taskId: "task" } },
        ] },
        { id: "verification", title: "Verification", order: 20, availability: "empty" as const, summary: "Verification not recorded.", entries: [] },
        { id: "changed-files", title: "Changed files", order: 30, availability: "available" as const, entries: [
          { id: "file", source: "Git working tree", title: "src/app.ts", status: "modified" as const, target: { kind: "workspace-diff" as const, path: "src/app.ts" } },
        ] },
      ],
    },
  };

  const panel = () => screen.queryByRole("complementary", { name: "Work Plan" });

  // openlore: scenario="One panel for the plan and what came of it" spec=workspace-outcome
  it("One panel for the plan and what came of it: open with the plan, asking for its outcome only while shown", () => {
    const api = agentApi(agentState({ workPlan, outcome }));
    mockUseAgent.mockReturnValue(api);
    render(<App />);
    expect(within(panel()!).getByRole("treeitem", { name: /Review task/ })).toBeInTheDocument();
    expect(within(panel()!).getByText("Verification not recorded.")).toBeInTheDocument();
    expect(within(panel()!).getByText("src/app.ts")).toBeInTheDocument();
    expect(api.setOutcomeActive).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole("button", { name: /^Plan,/ }));
    expect(panel()).toBeNull();
    expect(api.setOutcomeActive).toHaveBeenLastCalledWith(false);
  });

  it("Review without a plan: closed until asked, then opened by itself when the agent makes a plan", () => {
    const api = agentApi(agentState({ workPlan: null, outcome }));
    mockUseAgent.mockReturnValue(api);
    const { rerender } = render(<App />);
    expect(panel()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Plan" }));
    expect(within(panel()!).getByText("src/app.ts")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close Work Plan" }));
    expect(panel()).toBeNull();
    mockUseAgent.mockReturnValue(agentApi(agentState({ workPlan, outcome })));
    rerender(<App />);
    expect(within(panel()!).getByRole("treeitem", { name: /Review task/ })).toBeInTheDocument();
  });

  it("routes changed files through the existing diff-opening path", () => {
    const api = agentApi(agentState({ workPlan, outcome }));
    mockUseAgent.mockReturnValue(api);
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /src\/app.ts/ }));
    expect(api.readFile).toHaveBeenCalledWith("src/app.ts");
  });
});

describe("the project arriving after the interface", () => {
  const inside = (root: string | null) => ({ workspace: root === null ? null : { root, name: root.slice(1), activity: "idle" } });
  const realMatchMedia = window.matchMedia;
  afterEach(() => {
    window.matchMedia = realMatchMedia;
  });
  /** App, and what the server says next. */
  function mount(state: Record<string, unknown>) {
    mockUseAgent.mockReturnValue(agentApi(agentState(state)));
    const { rerender } = render(<App />);
    return (next: Record<string, unknown>) => {
      mockUseAgent.mockReturnValue(agentApi(agentState(next)));
      rerender(<App />);
    };
  }

  it("on a phone, a menu opened before it stays open, through a reconnection too, and another project closes it", () => {
    window.matchMedia = ((query: string) => ({ matches: /max-width|coarse/.test(query), media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    const next = mount(inside(null));
    const menu = () => screen.queryByRole("button", { name: "Open settings" });
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    expect(menu()).toBeInTheDocument();
    next(inside("/first"));
    expect(menu()).toBeInTheDocument();
    next({ ...inside("/first"), connected: false });
    next(inside("/first"));
    expect(menu()).toBeInTheDocument();
    next(inside("/second"));
    expect(menu()).toBeNull();
  });

  it("the panel opened before it, without a plan, stays open, and another project closes it", () => {
    const next = mount(inside(null));
    const panel = () => screen.queryByRole("complementary", { name: "Work Plan" });
    fireEvent.click(screen.getByRole("button", { name: "Plan" }));
    expect(panel()).toBeInTheDocument();
    next(inside("/first"));
    expect(panel()).toBeInTheDocument();
    next(inside("/second"));
    expect(panel()).toBeNull();
  });
});

describe("App — sub-agents", () => {
  const agent = { id: "a", name: "Explore", task: "Survey the code", status: "running" as const, startedAt: 0, toolCalls: 1 };
  const conversation = { id: "a", items: [{ kind: "user", text: "Survey it all" }] as ChatItem[], omitted: 0 };
  const panel = () => screen.queryByRole("complementary", { name: "Sub-agent: Explore" });
  const show = (api: ReturnType<typeof agentApi>, over: Record<string, unknown>) => {
    api.state = agentState(over);
    mockUseAgent.mockReturnValue({ ...api });
  };

  it("AnOpenConversationSurvivesAReconnection: asked for on opening, again once reconnected, and no more once closed", () => {
    const api = agentApi(agentState({ subAgents: [agent] }));
    mockUseAgent.mockReturnValue(api);
    const { rerender } = render(<App />);
    expect(panel()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /running ?Explore/ }));
    expect(panel()).toHaveTextContent("Loading its conversation…");
    show(api, { subAgents: [agent], subAgentConversation: conversation });
    rerender(<App />);
    expect(panel()).toHaveTextContent("Survey it all");
    show(api, { subAgents: [agent], connected: false });
    rerender(<App />);
    api.watchSubAgent.mockClear();
    show(api, { subAgents: [agent] });
    rerender(<App />);
    expect(api.watchSubAgent.mock.calls).toEqual([["a"]]);
    fireEvent.click(within(panel()!).getByRole("button", { name: "Close the sub-agent's conversation" }));
    expect(panel()).toBeNull();
    expect(api.watchSubAgent).toHaveBeenLastCalledWith(null);
  });

  it("ANoticeOpensItsSubAgentsConversation: from its card, while the sub-agent is there to be read", () => {
    const notice = { kind: "custom" as const, customType: "subagent-notification", text: "Survey completed", subAgentId: "a" };
    const api = agentApi(agentState({ subAgents: [{ ...agent, status: "done", endedAt: 1 }], items: [notice] }));
    mockUseAgent.mockReturnValue(api);
    const { rerender } = render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Open conversation" }));
    expect(panel()).not.toBeNull();
    expect(api.watchSubAgent).toHaveBeenLastCalledWith("a");
    show(api, { subAgents: [], items: [notice] });
    rerender(<App />);
    expect(screen.queryByRole("button", { name: "Open conversation" })).toBeNull();
  });

  it("the plan and a sub-agent's conversation take each other's place, and it goes with the session it belongs to", () => {
    const api = agentApi(agentState({ subAgents: [agent] }));
    mockUseAgent.mockReturnValue(api);
    const { rerender } = render(<App />);
    const plan = () => screen.queryByRole("complementary", { name: /Work Plan/ });
    fireEvent.click(screen.getByRole("button", { name: "Plan" }));
    expect(plan()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /running ?Explore/ }));
    expect(plan()).toBeNull();
    expect(panel()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Plan" }));
    expect(panel()).toBeNull();
    expect(plan()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /running ?Explore/ }));
    show(api, { subAgents: [], sessionId: "sess_2" });
    rerender(<App />);
    expect(panel()).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// TokenGate path — authRequired: true
// ---------------------------------------------------------------------------
describe("App — authRequired", () => {
  beforeEach(() => {
    mockUseAgent.mockReturnValue(agentApi(agentState({ connected: false, authRequired: true, sessionId: "" })));
  });

  it("renders the TokenGate when auth is required", () => {
    render(<App />);
    // TokenGate should show some form of token input
    expect(screen.getByDisplayValue("")).toBeDefined(); // token input
  });
});

// ---------------------------------------------------------------------------
// Onboarding path — credentials without a usable model
// ---------------------------------------------------------------------------
describe("App — onboarding", () => {
  beforeEach(() => {
    mockUseAgent.mockReturnValue(
      agentApi(
        agentState({
          branding: { title: "Pi" },
          model: "",
          models: [],
          credentials: { usableModel: false, hasProvider: true, hasKey: false, providers: [] },
        }),
      ),
    );
  });

  it("renders the onboarding screen when no usable model", () => {
    render(<App />);
    // Should not render the main chat
    expect(screen.queryByPlaceholderText(/message/i)).toBeNull();
  });
});

function workspace(root: string) {
  return { root, name: root.split("/").at(-1)!, activity: "idle" as const, needsAttention: false };
}

// openlore: scenario=TheUnsentDraftIsRestored spec=multi-project-workspaces
describe("TheUnsentDraftIsRestored", () => {
  it("restores a project's draft after a round trip through another project", () => {
    const alpha = workspace("/srv/alpha");
    const beta = workspace("/srv/beta");
    let api = agentApi(agentState({ workspace: alpha, workspaces: [alpha, beta] }));
    mockUseAgent.mockImplementation(() => api);
    const view = render(<App />);

    fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: "alpha draft" } });
    api = agentApi(agentState({ workspace: beta, workspaces: [alpha, beta] }));
    view.rerender(<App />);
    fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: "beta draft" } });
    api = agentApi(agentState({ workspace: alpha, workspaces: [alpha, beta] }));
    view.rerender(<App />);

    expect(screen.getByPlaceholderText(/message/i)).toHaveValue("alpha draft");
  });
});

// openlore: scenario=DraftsDoNotFollowTheClient spec=multi-project-workspaces
describe("DraftsDoNotFollowTheClient", () => {
  it("shows an empty composer when a project with no draft is selected", () => {
    const alpha = workspace("/srv/alpha");
    const beta = workspace("/srv/beta");
    let api = agentApi(agentState({ workspace: alpha, workspaces: [alpha, beta] }));
    mockUseAgent.mockImplementation(() => api);
    const view = render(<App />);
    fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: "alpha only" } });

    api = agentApi(agentState({ workspace: beta, workspaces: [alpha, beta] }));
    view.rerender(<App />);

    expect(screen.getByPlaceholderText(/message/i)).toHaveValue("");
  });
});

// ---------------------------------------------------------------------------
// Session analysis — the conversation side of the panel: anchors and jumps.
// The panel's own content is covered in components/SessionAnalysis.test.tsx;
// what matters here is that the two agree about where an item lives.
// ---------------------------------------------------------------------------
describe("App — session analysis", () => {
  const usage = (cost?: number): TurnUsage => ({
    input: 1000,
    output: 200,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 1200,
    ...(cost === undefined ? {} : { cost }),
  });

  const items: ChatItem[] = [
    { kind: "user", text: "read the config" },
    // A turn that only called tools: nothing to show, but it is a turn and it
    // carries usage, so the analysis can point at it.
    { kind: "assistant", blocks: [], usage: usage(0.01) },
    { kind: "tool", toolCallId: "call-1", toolName: "read", args: { path: "a.ts" }, output: "contents" },
    { kind: "assistant", blocks: [{ type: "text", text: "done" }], usage: usage(0.02) },
  ];

  function renderApp(hideTools = false) {
    localStorage.setItem("pi-outpost:hide-tools", hideTools ? "1" : "0");
    mockUseAgent.mockReturnValue(agentApi(agentState({ items })));
    return render(<App />);
  }

  function anchor(index: number) {
    return document.querySelector(`[data-item-index="${index}"]`);
  }

  function openAnalysis() {
    fireEvent.click(screen.getByTitle(/turns? ·/));
  }

  beforeEach(() => {
    // jsdom has no layout, so scrollIntoView is not implemented.
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("anchors every item the analysis can point at, including tool-only turns", () => {
    renderApp();
    expect(anchor(0)).not.toBeNull(); // user message
    expect(anchor(1)).not.toBeNull(); // tool-only assistant turn: nothing rendered, still anchored
    expect(anchor(2)).not.toBeNull(); // tool card
    expect(anchor(3)).not.toBeNull(); // assistant message
  });

  it("opens and closes the analysis from the usage figure", () => {
    renderApp();
    expect(screen.queryByRole("complementary", { name: "Session analysis" })).toBeNull();

    openAnalysis();
    expect(screen.getByRole("complementary", { name: "Session analysis" })).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Close session analysis"));
    expect(screen.queryByRole("complementary", { name: "Session analysis" })).toBeNull();
  });

  it("scrolls to the turn behind a chart point and marks it", () => {
    renderApp();
    openAnalysis();
    fireEvent.click(screen.getAllByRole("button", { name: /^Turn 2:/ })[0]);

    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(anchor(3)?.className).toContain("ring-2");
    expect(anchor(0)?.className).not.toContain("ring-2");
  });

  it("scrolls to a turn that shows nothing without marking a neighbour instead", () => {
    // A tool-only turn has no card of its own; its anchor carries no mark, and
    // marking the message next to it would point at the wrong turn.
    renderApp();
    openAnalysis();
    fireEvent.click(screen.getAllByRole("button", { name: /^Turn 1:/ })[0]);

    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(anchor(3)?.className).not.toContain("ring-2");
    expect(anchor(0)?.className).not.toContain("ring-2");
  });

  it("reveals a hidden tool call before scrolling to it", () => {
    renderApp(true);
    expect(anchor(2)).toBeNull(); // tool cards filtered out of the conversation

    openAnalysis();
    fireEvent.click(screen.getByRole("button", { name: /Jump to the read call/ }));

    expect(anchor(2)).not.toBeNull();
    expect(anchor(2)?.className).toContain("ring-2");
  });

  it("reports the same token total in the bar and in the panel", () => {
    renderApp();
    expect(screen.getByTitle(/2 turns ·/).textContent).toContain("2k tok");

    openAnalysis();
    const heading = screen.getByText("tokens", { selector: "h3" });
    expect(within(heading.closest("section") as HTMLElement).getByLabelText("total: 2k")).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// Wiring: App holds the state the panes share, so these are the handovers
// between them rather than any single component's behaviour.
// ---------------------------------------------------------------------------
/** The sidebar toggle, told apart from the composer's "Attach files" by its glyph. */
const sidebarToggle = () => screen.getByRole("button", { name: "Files" });

describe("App — panes and handovers", () => {
  beforeEach(() => localStorage.removeItem("pi-outpost.files-sidebar-width.v1"));

  function mount(overrides: Record<string, unknown> = {}) {
    const api = agentApi(agentState(overrides));
    mockUseAgent.mockReturnValue(api);
    const view = render(<App />);
    return { api, ...view };
  }

  it("opens and closes the file sidebar", () => {
    mount();
    expect(screen.queryByText("Files")).not.toBeInTheDocument();
    fireEvent.click(sidebarToggle());
    expect(screen.getByText("Files")).toBeInTheDocument();
    fireEvent.click(sidebarToggle());
    expect(screen.getByText("Files")).not.toBeVisible();
    fireEvent.click(sidebarToggle());
    expect(screen.getByText("Files")).toBeVisible();
  });

  it("keeps the main column flexible while the Files sidebar is resized", () => {
    mount();
    fireEvent.click(sidebarToggle());
    const sidebar = screen.getByRole("complementary", { name: "Files" });
    const separator = screen.getByRole("separator", { name: "Resize Files sidebar" });
    const mainColumn = sidebar.nextElementSibling as HTMLElement;

    fireEvent.pointerDown(separator, { pointerId: 1, clientX: 288, button: 0, isPrimary: true });
    fireEvent.pointerMove(separator, { pointerId: 1, clientX: 416 });

    expect(sidebar).toHaveStyle({ width: "416px" });
    expect(mainColumn.className).toMatch(/\bmin-w-0\b/);
    expect(mainColumn.className).toMatch(/\bflex-1\b/);
  });

  it("shows the file viewer over the conversation when a file is open", () => {
    mount({ openFile: { status: "loaded", path: "src/main.ts", content: "const a = 1;", size: 12, mtimeMs: 1 } });
    expect(screen.getByRole("button", { name: "Close file viewer" })).toBeInTheDocument();
  });

  // openlore: scenario=TheChipFollowsADirectoryToo spec=git
  it("moves the branch chip when the user walks into another project's directory", () => {
    // The gap a component test could not see: GitMenu was right, and App fed it the
    // open FILE, so clicking a project's folder moved nothing.
    mount({
      gitAvailable: true,
      fileTree: {
        "": [
          { name: "projA", type: "directory" },
          { name: "projB", type: "directory" },
        ],
      },
      gitStatus: {
        repos: [
          { repo: "projA", branch: "main", ahead: 0, behind: 0 },
          { repo: "projB", branch: "release", ahead: 0, behind: 0 },
        ],
        files: {},
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Files" }));

    const chip = () => screen.getByRole("button", { name: /⎇/ });
    expect(chip()).toHaveTextContent("—");

    fireEvent.click(screen.getByRole("button", { name: /^[▸▾]\s*projB\s*\d*$/ }));
    expect(chip()).toHaveTextContent("release");

    fireEvent.click(screen.getByRole("button", { name: /^[▸▾]\s*projA\s*\d*$/ }));
    expect(chip()).toHaveTextContent("main");
  });

  it("offers no history for a file under no repository, though the workspace has git", () => {
    // A directory of projects: two repositories, and a loose file beside them. The
    // workspace has git; this file has no history, and the affordance would 404.
    mount({
      gitAvailable: true,
      gitStatus: {
        repos: [
          { repo: "projA", branch: "main", ahead: 0, behind: 0 },
          { repo: "projB", branch: "release", ahead: 0, behind: 0 },
        ],
        files: {},
      },
      openFile: { status: "loaded", path: "notes.md", content: "x", size: 1, mtimeMs: 1 },
    });
    expect(screen.queryByRole("button", { name: /history/ })).not.toBeInTheDocument();
  });

  it("offers history for a file inside one of several repositories", () => {
    const { api } = mount({
      gitAvailable: true,
      gitStatus: {
        repos: [
          { repo: "projA", branch: "main", ahead: 0, behind: 0 },
          { repo: "projB", branch: "release", ahead: 0, behind: 0 },
        ],
        files: {},
      },
      openFile: { status: "loaded", path: "projB/src/main.ts", content: "x", size: 1, mtimeMs: 1 },
    });
    fireEvent.click(screen.getByRole("button", { name: /history/ }));
    expect(api.fetchGitFileHistory).toHaveBeenCalledWith("projB/src/main.ts");
  });

  it("asks for a file's history from the viewer", () => {
    const { api } = mount({
      gitAvailable: true,
      gitStatus: { repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }], files: {} },
      openFile: { status: "loaded", path: "src/main.ts", content: "x", size: 1, mtimeMs: 1 },
    });
    fireEvent.click(screen.getByRole("button", { name: /history/ }));
    expect(api.fetchGitFileHistory).toHaveBeenCalledWith("src/main.ts");
  });

  it("shows the history pane once the answer arrives", () => {
    mount({
      gitAvailable: true,
      gitStatus: { repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }], files: {} },
      openFile: { status: "loaded", path: "src/main.ts", content: "x", size: 1, mtimeMs: 1 },
      gitFileHistory: { path: "src/main.ts", status: "loaded", entries: [], requestId: "r1" },
    });
    expect(screen.getByRole("button", { name: "Close file history" })).toBeInTheDocument();
    expect(screen.getByText("No commits touch this file yet.")).toBeInTheDocument();
  });

  it("surfaces errors from the agent", () => {
    mount({ errors: ["git: not a repository"] });
    expect(screen.getByText(/not a repository/)).toBeInTheDocument();
  });

  it("shows an extension notification", () => {
    mount({ notifications: [{ id: "n1", message: "OmniRoute ready", type: "info" }] });
    expect(screen.getByText("OmniRoute ready")).toBeInTheDocument();
  });

  it("queues an extension dialog for an answer", () => {
    mount({ dialogQueue: [{ type: "extension_ui_request", id: "d1", method: "confirm", title: "Proceed?", message: "Really?" }] });
    expect(screen.getByText("Proceed?")).toBeInTheDocument();
  });

});

// ---------------------------------------------------------------------------
// Conversation filters: what the list shows. Driven through the header menu the
// user actually operates, not through the state behind it.
// ---------------------------------------------------------------------------
describe("App — conversation filters", () => {
  // The menu stays open across a selection — both kinds can be set in one visit —
  // so opening it again would close it.
  const openFilters = () => {
    if (!screen.queryByRole("menu")) {
      fireEvent.click(screen.getByRole("button", { name: /^More actions/ }));
      fireEvent.click(screen.getByRole("menuitem", { name: /^Choose what is shown/ }));
    }
  };
  const toggleFilter = (name: RegExp) => {
    openFilters();
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
  };

  function mount(overrides: Record<string, unknown> = {}) {
    mockUseAgent.mockReturnValue(agentApi(agentState(overrides)));
    return render(<App />);
  }

  const anchor = (index: number) => document.querySelector(`[data-item-index="${index}"]`);

  afterEach(() => localStorage.clear());

  it("hides tool cards and leaves the messages around them alone", () => {
    mount({
      items: [
        { kind: "user", text: "read the config" },
        { kind: "tool", toolCallId: "call-1", toolName: "read", args: { path: "a.ts" }, output: "contents" },
        { kind: "assistant", blocks: [{ type: "text", text: "done" }] },
      ] as ChatItem[],
    });
    expect(screen.getByText("read")).toBeInTheDocument();

    toggleFilter(/Tool calls/);
    expect(screen.queryByText("read")).not.toBeInTheDocument();
    expect(screen.getByText("read the config")).toBeInTheDocument();
    expect(screen.getByText("done")).toBeInTheDocument();
  });

  it("gives every tool card back, including the ones that arrived while hidden", () => {
    const { rerender } = mount({
      items: [{ kind: "tool", toolCallId: "call-1", toolName: "read", args: {}, output: "a" }] as ChatItem[],
    });
    toggleFilter(/Tool calls/);
    expect(screen.queryByText("read")).not.toBeInTheDocument();

    // A second call lands while the filter is on.
    mockUseAgent.mockReturnValue(
      agentApi(
        agentState({
          items: [
            { kind: "tool", toolCallId: "call-1", toolName: "read", args: {}, output: "a" },
            { kind: "tool", toolCallId: "call-2", toolName: "grep", args: {}, output: "b" },
          ] as ChatItem[],
        }),
      ),
    );
    rerender(<App />);
    expect(screen.queryByText("grep")).not.toBeInTheDocument();

    toggleFilter(/Tool calls/);
    expect(screen.getByText("read")).toBeInTheDocument();
    expect(screen.getByText("grep")).toBeInTheDocument();
  });

  it("still shows that the agent is working while tool cards are hidden", () => {
    mount({ isStreaming: true, items: [{ kind: "user", text: "go" }] as ChatItem[] });
    toggleFilter(/Tool calls/);
    expect(screen.getByText("working…")).toBeInTheDocument();
  });

  it("says it is working for as long as the turn can be stopped", () => {
    // The pair the user reads as "something is happening": whenever the stop button
    // is offered, the indicator is there. `assistant_start` appends an empty bubble
    // before the model has written anything, which used to end the indicator while
    // the turn — and the stop button — went on.
    const stopButton = () => screen.queryByRole("button", { name: "Stop the agent" });
    const { rerender } = mount({
      isStreaming: true,
      items: [
        { kind: "user", text: "go" },
        { kind: "assistant", blocks: [], streaming: true },
      ] as ChatItem[],
    });
    expect(stopButton()).toBeInTheDocument();
    expect(screen.getByText("working…")).toBeInTheDocument();

    // And it goes when the turn does, rather than hanging over a finished answer.
    mockUseAgent.mockReturnValue(
      agentApi(
        agentState({
          isStreaming: false,
          items: [
            { kind: "user", text: "go" },
            { kind: "assistant", blocks: [{ type: "text", text: "done" }] },
          ] as ChatItem[],
        }),
      ),
    );
    rerender(<App />);
    expect(stopButton()).not.toBeInTheDocument();
    expect(screen.queryByText("working…")).not.toBeInTheDocument();
  });

  it("hides reasoning and keeps the answer that came with it", () => {
    mount({
      items: [
        {
          kind: "assistant",
          blocks: [
            { type: "thinking", text: "weighing the options" },
            { type: "text", text: "the answer" },
          ],
        },
      ] as ChatItem[],
    });
    expect(screen.getByRole("button", { name: /thinking/ })).toBeInTheDocument();

    toggleFilter(/Reasoning/);
    expect(screen.queryByRole("button", { name: /thinking/ })).not.toBeInTheDocument();
    expect(screen.getByText("the answer")).toBeInTheDocument();
  });

  it("leaves no empty card where a reasoning-only turn was, but keeps its place", () => {
    mount({
      items: [
        { kind: "user", text: "go" },
        { kind: "assistant", blocks: [{ type: "thinking", text: "hmm" }] },
        { kind: "assistant", blocks: [{ type: "text", text: "the answer" }] },
      ] as ChatItem[],
    });
    toggleFilter(/Reasoning/);

    expect(screen.queryByRole("button", { name: /thinking/ })).not.toBeInTheDocument();
    expect(screen.queryByText("hmm")).not.toBeInTheDocument();
    // The turn is still a position the analysis and the jump can point at.
    expect(anchor(1)).not.toBeNull();
    expect(anchor(1)?.className).toContain("sr-only");
  });

  it("shows a reasoning-only turn again as soon as it grows an answer", () => {
    // The streaming case: emptiness is decided per render, never latched, or a
    // turn that started with reasoning would stay invisible after its text lands.
    const { rerender } = mount({
      items: [{ kind: "assistant", blocks: [{ type: "thinking", text: "hmm" }] }] as ChatItem[],
    });
    toggleFilter(/Reasoning/);
    expect(screen.queryByText("still thinking")).not.toBeInTheDocument();

    mockUseAgent.mockReturnValue(
      agentApi(
        agentState({
          items: [
            {
              kind: "assistant",
              blocks: [
                { type: "thinking", text: "hmm" },
                { type: "text", text: "the answer" },
              ],
            },
          ] as ChatItem[],
        }),
      ),
    );
    rerender(<App />);
    expect(screen.getByText("the answer")).toBeInTheDocument();
  });

  it("remembers each filter across mounts, independently", () => {
    const first = mount();
    toggleFilter(/Reasoning/);
    first.unmount();

    mount();
    openFilters();
    expect(screen.getByRole("menuitemcheckbox", { name: /Reasoning/ })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("menuitemcheckbox", { name: /Tool calls/ })).toHaveAttribute("aria-checked", "true");
  });
});

describe("App — attachments", () => {
  function mount(overrides: Record<string, unknown> = {}) {
    const api = agentApi(agentState(overrides));
    mockUseAgent.mockReturnValue(api);
    const view = render(<App />);
    return { api, ...view };
  }

  /** Reference a tree entry from its actions menu, the way the Files panel offers it. */
  function referenceFromTree(name: string) {
    fireEvent.click(screen.getByRole("button", { name: `Actions for ${name}` }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Reference in prompt" }));
  }

  it("references a file from the tree, and drops it from its referenced marker", () => {
    mount({ fileTree: { "": [{ name: "readme.md", type: "file" }] } });
    fireEvent.click(sidebarToggle());

    referenceFromTree("readme.md");
    expect(screen.getByRole("button", { name: "Remove readme.md from the prompt" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Remove readme.md from the prompt" }));
    expect(screen.queryByRole("button", { name: "Remove readme.md from the prompt" })).not.toBeInTheDocument();
  });

  it.each(["docs/report.docx", "sheets/budget.xlsx", "deck.pptx", "archive.zip", "report.pdf", "plot.png", "readme.md"])(
    "OpenFilesWithoutAttaching: previewing %s leaves the prompt unchanged",
    async (path) => {
      const file = path.endsWith(".md")
        ? { status: "loaded", path, content: "Preview contents", size: 16, mtimeMs: 1 }
        : { status: "error", path, message: "Binary file — preview not supported" };
      const { api } = mount({ openFile: file });
      if (path.endsWith(".png")) fireEvent.load(screen.getByRole("img", { name: path }));
      if (path.endsWith(".pdf")) fireEvent.click(await screen.findByRole("button", { name: "Confirm PDF render" }));
      const footer = within(screen.getByRole("contentinfo"));
      expect(footer.queryByTitle(/sent as a reference/)).not.toBeInTheDocument();
      expect(footer.queryByText(path)).not.toBeInTheDocument();
      const box = footer.getByRole("textbox");
      fireEvent.change(box, { target: { value: "continue" } });
      fireEvent.keyDown(box, { key: "Enter" });
      expect(api.prompt).toHaveBeenCalledWith("continue", undefined);
    },
  );

  it("PreserveExplicitAttachmentsWhileBrowsing: selection, refresh and close never replace a manual reference", async () => {
    const state = { fileTree: { "": [{ name: "pinned.md", type: "file" }] } };
    const first = mount(state);
    fireEvent.click(sidebarToggle());
    referenceFromTree("pinned.md");
    for (const path of ["other.md", "plot.png", "report.pdf"]) {
      mockUseAgent.mockReturnValue(agentApi(agentState({ ...state, openFile: path.endsWith(".md") ? { status: "loaded", path, content: "other", size: 5, mtimeMs: 1 } : { status: "error", path, message: "Binary file — preview not supported" }, previewRevision: 2 })));
      first.rerender(<App />);
      expect(within(screen.getByRole("contentinfo")).getByText("pinned.md")).toBeInTheDocument();
      expect(within(screen.getByRole("contentinfo")).queryByText(path)).not.toBeInTheDocument();
    }
    const lastApi = agentApi(agentState(state));
    mockUseAgent.mockReturnValue(lastApi);
    first.rerender(<App />);
    expect(within(screen.getByRole("contentinfo")).getByText("pinned.md")).toBeInTheDocument();
    const box = within(screen.getByRole("contentinfo")).getByRole("textbox");
    fireEvent.change(box, { target: { value: "use this" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(lastApi.prompt).toHaveBeenCalledWith(expect.stringContaining("@pinned.md"), undefined);
  });

  it("sends the prompt and clears what was attached to it", () => {
    const { api } = mount({ fileTree: { "": [{ name: "readme.md", type: "file" }] } });
    fireEvent.click(sidebarToggle());
    referenceFromTree("readme.md");

    const box = screen.getByRole("textbox");
    fireEvent.change(box, { target: { value: "what is this?" } });
    fireEvent.keyDown(box, { key: "Enter" });

    expect(api.prompt).toHaveBeenCalledWith(expect.stringContaining("@readme.md"), undefined);
    expect(screen.queryByRole("button", { name: "Remove readme.md from the prompt" })).not.toBeInTheDocument();
  });

  it("PromptWhileReadingAFile: sending keeps the viewer open", () => {
    const { api } = mount({ openFile: { status: "loaded", path: "src/main.ts", content: "x", size: 1, mtimeMs: 1 } });
    // The composer: the viewer's read-only source is a (read-only) textbox too.
    const box = screen.getAllByRole("textbox").at(-1)!;
    fireEvent.change(box, { target: { value: "carry on" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(api.prompt).toHaveBeenCalledWith("carry on", undefined);
    expect(api.closeFilePreview).not.toHaveBeenCalled();
    expect(screen.getByText("main.ts", { exact: false })).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Drag and drop, and the callbacks the panes hand back. These are the parts of
// App that no single component owns.
// ---------------------------------------------------------------------------
describe("App — dropping files", () => {
  function mount(overrides: Record<string, unknown> = {}) {
    const api = agentApi(agentState(overrides));
    mockUseAgent.mockReturnValue(api);
    const view = render(<App />);
    return { api, ...view };
  }

  /** A drag carrying the given payload kinds, as the browser reports them. */
  const dataTransfer = (types: string[], files: File[] = []) => ({ types, files });
  const dropZone = () => document.querySelector(".relative.flex.h-full")!;

  it("invites a drop only once files are actually being dragged", () => {
    mount();
    fireEvent.dragEnter(dropZone(), { dataTransfer: dataTransfer(["text/plain"]) });
    expect(screen.queryByText(/Drop files to attach/)).not.toBeInTheDocument();

    fireEvent.dragEnter(dropZone(), { dataTransfer: dataTransfer(["Files"]) });
    expect(screen.getByText(/Drop files to attach/)).toBeInTheDocument();
  });

  it("keeps the invitation up while the pointer crosses child elements", () => {
    // dragenter/dragleave fire for every child crossed, so this counts rather than toggles
    mount();
    fireEvent.dragEnter(dropZone(), { dataTransfer: dataTransfer(["Files"]) });
    fireEvent.dragEnter(dropZone(), { dataTransfer: dataTransfer(["Files"]) });
    fireEvent.dragLeave(dropZone());
    expect(screen.getByText(/Drop files to attach/)).toBeInTheDocument();

    fireEvent.dragLeave(dropZone());
    expect(screen.queryByText(/Drop files to attach/)).not.toBeInTheDocument();
  });

  it("does not fall below zero when a stray dragleave arrives first", () => {
    mount();
    fireEvent.dragLeave(dropZone());
    fireEvent.dragEnter(dropZone(), { dataTransfer: dataTransfer(["Files"]) });
    expect(screen.getByText(/Drop files to attach/)).toBeInTheDocument();
  });

  it("takes the invitation down once the files land", async () => {
    mount();
    fireEvent.dragEnter(dropZone(), { dataTransfer: dataTransfer(["Files"]) });
    const dropped = new File(["hello"], "notes.txt", { type: "text/plain" });
    fireEvent.drop(dropZone(), { dataTransfer: dataTransfer(["Files"], [dropped]) });
    await waitFor(() => expect(screen.queryByText(/Drop files to attach/)).not.toBeInTheDocument());
  });

  it("attaches a dropped text file to the next prompt", async () => {
    mount();
    const dropped = new File(["hello"], "notes.txt", { type: "text/plain" });
    fireEvent.drop(dropZone(), { dataTransfer: dataTransfer(["Files"], [dropped]) });
    await waitFor(() => expect(screen.getByText("notes.txt")).toBeInTheDocument());
  });

  it("says why a file it cannot take was refused", async () => {
    mount();
    const huge = new File([new Uint8Array(600 * 1024)], "big.txt", { type: "text/plain" });
    fireEvent.drop(dropZone(), { dataTransfer: dataTransfer(["Files"], [huge]) });
    await waitFor(() => expect(screen.getByText(/big\.txt/)).toBeInTheDocument());
  });

  /** The composer's hidden file input — what the attach button clicks. */
  const attachInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;

  it("copies a dropped PDF into the workspace and references the path it wrote", async () => {
    const { api } = mount();
    const dropped = new File(["%PDF-1.7"], "report.pdf", { type: "application/pdf" });

    fireEvent.drop(dropZone(), { dataTransfer: dataTransfer(["Files"], [dropped]) });

    await waitFor(() => expect(screen.getByText("uploads/report.pdf")).toBeInTheDocument());
    expect(api.uploadFile).toHaveBeenCalledWith("report.pdf", dropped);
  });

  it("produces the same attachment from the attach button as from a drop", async () => {
    const { api, unmount } = mount();
    const file = new File(["%PDF-1.7"], "report.pdf", { type: "application/pdf" });

    fireEvent.drop(dropZone(), { dataTransfer: dataTransfer(["Files"], [file]) });
    await waitFor(() => expect(screen.getByText("uploads/report.pdf")).toBeInTheDocument());
    const droppedTitle = screen.getByText("uploads/report.pdf").closest("span")?.getAttribute("title");
    const droppedUploadArgs = api.uploadFile.mock.calls[0];
    unmount();

    const second = mount();
    fireEvent.change(attachInput(), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText("uploads/report.pdf")).toBeInTheDocument());

    expect(screen.getByText("uploads/report.pdf").closest("span")?.getAttribute("title")).toBe(droppedTitle);
    expect(second.api.uploadFile.mock.calls[0]).toEqual(droppedUploadArgs);
  });

  it("shows a pending chip and blocks sending until the upload settles", async () => {
    // The deferred is built before the mock is installed: the upload only starts
    // once the file has been read, so capturing `resolve` from inside the mock
    // would race the assertion below.
    let release: (path: string) => void = () => {};
    const held = new Promise<string>((resolve) => {
      release = resolve;
    });
    const { api } = mount();
    api.uploadFile.mockReturnValue(held);
    const dropped = new File(["%PDF-1.7"], "report.pdf", { type: "application/pdf" });

    fireEvent.drop(dropZone(), { dataTransfer: dataTransfer(["Files"], [dropped]) });

    await waitFor(() => expect(document.querySelector('[data-pending-upload="report.pdf"]')).toBeInTheDocument());
    expect(screen.getByLabelText("Send message")).toBeDisabled();

    await act(async () => {
      release("uploads/report.pdf");
    });
    await waitFor(() => expect(document.querySelector('[data-pending-upload="report.pdf"]')).not.toBeInTheDocument());
    expect(screen.getByText("uploads/report.pdf")).toBeInTheDocument();
    expect(screen.getByLabelText("Send message")).toBeEnabled();
  });

  it("keeps both refusals when two drops overlap", async () => {
    // attachFiles spans a round trip now, so two drops can be in flight at once.
    // A plain replace would let the second one's result erase the first's error
    // before anyone read it.
    let release: (path: string) => void = () => {};
    const held = new Promise<string>((resolve) => {
      release = resolve;
    });
    const { api } = mount();
    api.uploadFile.mockReturnValueOnce(held);

    // This drop stays in flight, holding the wave open across the two below
    const slow = new File(["%PDF-1.7"], "slow.pdf", { type: "application/pdf" });
    fireEvent.drop(dropZone(), { dataTransfer: dataTransfer(["Files"], [slow]) });
    await waitFor(() => expect(document.querySelector('[data-pending-upload="slow.pdf"]')).toBeInTheDocument());

    const refusedFirst = new File([new Uint8Array(900 * 1024)], "first.zip", { type: "application/zip" });
    fireEvent.drop(dropZone(), { dataTransfer: dataTransfer(["Files"], [refusedFirst]) });
    await waitFor(() => expect(screen.getByText(/first\.zip/)).toBeInTheDocument());

    const refusedSecond = new File([new Uint8Array(900 * 1024)], "second.zip", { type: "application/zip" });
    fireEvent.drop(dropZone(), { dataTransfer: dataTransfer(["Files"], [refusedSecond]) });
    await waitFor(() => expect(screen.getByText(/second\.zip/)).toBeInTheDocument());

    expect(screen.getByText(/first\.zip/)).toBeInTheDocument();
    await act(async () => {
      release("uploads/slow.pdf");
    });
  });

  it("attaches a pasted image without copying it into the workspace", async () => {
    const { api } = mount();
    const pasted = new File(["fake-png"], "shot.png", { type: "image/png" });

    fireEvent.drop(dropZone(), { dataTransfer: dataTransfer(["Files"], [pasted]) });

    await waitFor(() => expect(screen.getByAltText("shot.png")).toBeInTheDocument());
    expect(api.uploadFile).not.toHaveBeenCalled();
    expect(document.querySelector('[data-pending-upload]')).not.toBeInTheDocument();
  });

  it("leaves no attachment and clears the pending chip when an upload fails", async () => {
    const { api } = mount();
    api.uploadFile.mockRejectedValue(new UploadError("the workspace is read-only", "denied"));
    const dropped = new File(["%PDF-1.7"], "report.pdf", { type: "application/pdf" });

    fireEvent.drop(dropZone(), { dataTransfer: dataTransfer(["Files"], [dropped]) });

    await waitFor(() => expect(screen.getByText(/read-only/)).toBeInTheDocument());
    expect(document.querySelector('[data-pending-upload="report.pdf"]')).not.toBeInTheDocument();
    expect(screen.queryByText("uploads/report.pdf")).not.toBeInTheDocument();
    // Still disabled only because the draft is empty — not because a failed upload
    // is being waited on forever
    expect(screen.getByLabelText("Send message")).toHaveAttribute("title", "send");
  });
});

describe("App — model bar and tree", () => {
  function mount(overrides: Record<string, unknown> = {}) {
    const api = agentApi(agentState(overrides));
    mockUseAgent.mockReturnValue(api);
    render(<App />);
    return api;
  }

  it("changes the model from the bar", () => {
    const api = mount({ models: [{ provider: "anthropic", id: "opus", name: "Opus", reasoning: true }] });
    fireEvent.click(screen.getByRole("button", { name: /^Model: / }));
    fireEvent.click(screen.getByRole("gridcell", { name: "anthropic/opus" }));
    expect(api.setModel).toHaveBeenCalledWith("anthropic", "opus");
  });

  it("asks for the tree when the menu opens, and navigates from it", () => {
    const api = mount({ tree: [{ entryId: "e1", text: "first turn", onPath: true, children: [] }] });
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Go back to an earlier point" }));
    expect(api.listTree).toHaveBeenCalled();

    fireEvent.click(screen.getByText("first turn"));
    expect(api.navigateTree).toHaveBeenCalledWith("e1");
  });

  it("forks a session from the tree", () => {
    const api = mount({ tree: [{ entryId: "e1", text: "first turn", onPath: true, children: [] }] });
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Go back to an earlier point" }));
    fireEvent.click(screen.getByRole("button", { name: /fork/ }));
    expect(api.forkSession).toHaveBeenCalledWith("e1");
  });

  it("opens a file from the tree straight onto its diff", () => {
    const api = mount({
      fileTree: { "": [{ name: "readme.md", type: "file" }] },
      gitStatus: { repos: [{ repo: "", branch: "main", ahead: 0, behind: 0 }], files: { "readme.md": "modified" } },
      gitAvailable: true,
    });
    fireEvent.click(screen.getByRole("button", { name: "Files" }));
    fireEvent.click(screen.getByRole("button", { name: "Show diff of readme.md" }));
    expect(api.readFile).toHaveBeenCalledWith("readme.md");
  });

  // openlore: scenario=AQueuedPromptWaitsAsAPendingBubble spec=queued-prompts
  it("shows queued prompts as waiting bubbles below the turn, outside the conversation", () => {
    mount({
      isStreaming: true,
      items: [{ kind: "user", text: "start", entryId: "e1" }],
      queue: [
        { id: "q1", text: "stop that", kind: "steer", editable: true },
        { id: "q2", text: "then this", kind: "followUp", editable: true },
      ],
    });
    const bubbles = document.querySelectorAll("[data-queued-prompt]");
    expect([...bubbles].map((bubble) => bubble.getAttribute("data-queued-prompt"))).toEqual(["q1", "q2"]);
    expect(bubbles[0]).toHaveTextContent("stop that");
    expect(bubbles[1]).toHaveTextContent("then this");
    expect(screen.getAllByText("queued — not read yet")).toHaveLength(2);
  });

  // openlore: scenario=EditAQueuedPrompt spec=queued-prompts
  // openlore: scenario=RemoveAQueuedPrompt spec=queued-prompts
  it("edits and removes a queued prompt by its queue id while the agent runs", () => {
    const api = mount({ isStreaming: true, queue: [{ id: "q1", text: "stop tht", kind: "steer", editable: true }] });
    fireEvent.click(screen.getByRole("button", { name: "Edit this queued message" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Edit prompt" }), { target: { value: "stop that" } });
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    expect(api.editQueuedPrompt).toHaveBeenCalledWith("q1", "stop that");
    fireEvent.click(screen.getByRole("button", { name: "Remove this queued message" }));
    expect(api.removeQueuedPrompt).toHaveBeenCalledWith("q1");
  });

  // openlore: scenario=AnEditOfADeliveredPromptIsRefused spec=queued-prompts
  it("keeps an open edit when the agent reads the prompt under it, in the composer", () => {
    const queued = { id: "q1", text: "stop tht", kind: "steer", editable: true };
    mockUseAgent.mockReturnValue(agentApi(agentState({ isStreaming: true, queue: [queued] })));
    const { rerender } = render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Edit this queued message" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Edit prompt" }), { target: { value: "stop that" } });

    // Delivered while the editor was open: the bubble goes, the edit does not.
    const api = agentApi(agentState({ isStreaming: true, queue: [], items: [{ kind: "user", text: "stop tht" }] }));
    mockUseAgent.mockReturnValue(api);
    rerender(<App />);
    expect(screen.queryByRole("textbox", { name: "Edit prompt" })).not.toBeInTheDocument();
    expect(api.prefillComposer).toHaveBeenCalledWith("stop that", expect.stringMatching(/read that message before your edit/));
  });

  it("drops an unchanged open edit with its prompt, and never carries one to another project", () => {
    const queued = { id: "q1", text: "as typed", kind: "steer", editable: true };
    mockUseAgent.mockReturnValue(agentApi(agentState({ isStreaming: true, queue: [queued] })));
    const { rerender } = render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Edit this queued message" }));
    const unchanged = agentApi(agentState({ isStreaming: true, queue: [] }));
    mockUseAgent.mockReturnValue(unchanged);
    rerender(<App />);
    expect(unchanged.prefillComposer).not.toHaveBeenCalled();

    mockUseAgent.mockReturnValue(agentApi(agentState({ isStreaming: true, queue: [queued] })));
    rerender(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Edit this queued message" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Edit prompt" }), { target: { value: "edited here" } });
    const elsewhere = agentApi(agentState({ workspace: { root: "/srv/other", name: "other" }, queue: [] }));
    mockUseAgent.mockReturnValue(elsewhere);
    rerender(<App />);
    expect(elsewhere.prefillComposer).not.toHaveBeenCalled();
  });

  // openlore: scenario=TheQueueIsSentAfterAStop spec=queued-prompts
  it("offers to send the queue left by a stop, with no message to type", () => {
    const api = mount({ isStreaming: false, queue: [{ id: "q1", text: "pending", kind: "steer", editable: true }] });
    fireEvent.click(screen.getByRole("button", { name: "send now" }));
    expect(api.sendQueueNow).toHaveBeenCalledTimes(1);
  });

  // openlore: scenario=AQueueThatCannotBeRewrittenIsReadOnly spec=queued-prompts
  it("offers no action on a queue the server cannot rewrite", () => {
    mount({ isStreaming: true, queue: [{ id: "q1", text: "from an extension", kind: "followUp", editable: false }] });
    expect(screen.queryByRole("button", { name: /now$/ })).not.toBeInTheDocument();
    // Still said to be waiting: the "queued" line stays, only its link goes.
    expect(screen.getByText("queued", { exact: true })).toBeInTheDocument();
    expect(screen.getByText("from an extension")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit this queued message" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove this queued message" })).not.toBeInTheDocument();
  });

  // openlore: scenario=AnEditOfADeliveredPromptIsRefused spec=queued-prompts
  it("puts a refused edit in the composer, after a draft rather than over it", () => {
    const empty = agentApi(agentState({ queuedEditRefused: { text: "my edit", nonce: 1 } }));
    mockUseAgent.mockReturnValue(empty);
    render(<App />).unmount();
    expect(empty.prefillComposer).toHaveBeenCalledWith("my edit");

    mockUseAgent.mockReturnValue(agentApi(agentState()));
    const { rerender } = render(<App />);
    fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: "half a thought" } });
    const api = agentApi(agentState({ queuedEditRefused: { text: "my edit", nonce: 2 } }));
    mockUseAgent.mockReturnValue(api);
    rerender(<App />);
    expect(api.prefillComposer).toHaveBeenCalledTimes(1);
    expect(api.prefillComposer).toHaveBeenCalledWith("half a thought\n\nmy edit");
  });

  it("shows an extension's widget above the editor", () => {
    mount({ widgets: { w1: { lines: ["build: passing"], placement: "aboveEditor" } } });
    expect(screen.getByText("build: passing")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close side answer" })).not.toBeInTheDocument();
  });

  // openlore: scenario=TheCloseControlClosesThePanel spec=btw-side-question
  it("closes the side answer through /btw, which the server handles for every client", () => {
    const api = mount({ widgets: { btw: { lines: ["Side answer · not part of the conversation", "› where?", "Reading."], placement: "aboveEditor" } } });
    fireEvent.click(screen.getByRole("button", { name: "Close side answer" }));
    expect(api.prompt).toHaveBeenCalledWith("/btw");
  });
});

// openlore: scenario=OpeningADirectoryFromThePicker spec=multi-project-workspaces
describe("choosing a project directory", () => {
  const alpha = workspace("/srv/alpha");

  function openThePicker() {
    const api = agentApi(
      agentState({
        workspace: alpha,
        workspaces: [alpha],
        serverBrowse: { status: "loaded", path: "/srv/beta", parent: "/srv", entries: [], requestId: "r1" },
      }),
    );
    mockUseAgent.mockImplementation(() => api);
    render(<App />);
    // Through the selector, which names the project whether one is open or several
    // — there is no separate single-project control to click any more.
    fireEvent.click(screen.getByTitle(/^Project:/));
    fireEvent.click(screen.getByRole("menuitem", { name: /Open a project/ }));
    return api;
  }

  it("shows the picker and starts the server walk at the top", () => {
    const api = openThePicker();

    // The empty path is what asks the server where it would start.
    expect(api.browseServerDirectory).toHaveBeenCalledWith("");
    expect(screen.getByTestId("server-path-picker")).toBeInTheDocument();
  });

  it("opens the directory it was left on, and releases the browser with it", () => {
    const api = openThePicker();

    fireEvent.click(screen.getByRole("button", { name: "Use this directory" }));

    expect(api.openProject).toHaveBeenCalledWith("/srv/beta");
    // The listing is server state: leaving it behind would show a stale walk the
    // next time the picker opens.
    expect(api.closeServerBrowser).toHaveBeenCalled();
    expect(screen.queryByTestId("server-path-picker")).not.toBeInTheDocument();
  });

  it("opens nothing when the picker is cancelled", () => {
    const api = openThePicker();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(api.openProject).not.toHaveBeenCalled();
    expect(api.closeServerBrowser).toHaveBeenCalled();
    expect(screen.queryByTestId("server-path-picker")).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Embed workspace controls — which affordance a mounted widget presents, and
// which of them are refusals rather than choices.
// ---------------------------------------------------------------------------
function embedded(overrides: Record<string, unknown> = {}) {
  const alpha = workspace("/srv/alpha");
  const beta = workspace("/srv/beta");
  const api = agentApi(
    agentState({
      workspace: alpha,
      workspaces: [alpha, beta],
      // An embed paints nothing until branding has settled, so a widget never
      // flashes the default brand before the host's.
      brandingReady: true,
      sandbox: { root: "/srv/alpha", allowWrite: true, allowBash: false, writableRoot: "/srv/alpha/out" },
      serverBrowse: { status: "loaded", path: "/srv/gamma", parent: "/srv", entries: [], requestId: "r1" },
      ...overrides,
    }),
  );
  mockUseAgent.mockImplementation(() => api);
  const view = render(<App rootElement={document.createElement("div")} />);
  return { ...view, api };
}

// openlore: scenario=SettingsModeKeepsProjectControlsHidden spec=embed
describe("an embed under the default policy", () => {
  it("offers neither a project selector nor a root chooser", () => {
    embedded();

    // What every widget showed before the setting existed, and what a server
    // that says nothing still means.
    expect(screen.queryByTitle(/^Project:/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Sandbox root/ })).not.toBeInTheDocument();
    // Settings stays reachable in every mode — that is where the root lives here.
    expect(screen.getByRole("button", { name: "Settings" })).toBeInTheDocument();
  });

  it("EmbeddedWidgetDoesNotOfferIt: Settings pairs no phone from a widget, and does from the standalone app", () => {
    const { unmount } = embedded();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Connect a phone/ })).not.toBeInTheDocument();
    unmount();

    mockUseAgent.mockImplementation(() => agentApi(agentState({ sandbox: { root: "/srv/alpha" } })));
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("button", { name: /Connect a phone/ })).toBeInTheDocument();
  });

  it("TurnedOffByTheOperator: Settings offers no phone connection when the server says it is off", () => {
    mockUseAgent.mockImplementation(() => agentApi(agentState({ sandbox: { root: "/srv/alpha" }, connectPhone: false })));
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Connect a phone/ })).not.toBeInTheDocument();
  });

  it("leaves the standalone app's project selector alone", () => {
    const alpha = workspace("/srv/alpha");
    const beta = workspace("/srv/beta");
    mockUseAgent.mockImplementation(() => agentApi(agentState({ workspace: alpha, workspaces: [alpha, beta] })));
    render(<App />);

    // The policy is about mounted widgets. A standalone client on the same server
    // keeps the controls it has always had.
    expect(screen.getByTitle(/^Project:/)).toBeInTheDocument();
  });
});

// openlore: scenario=RootModeReplacesTheSingleSandboxRoot spec=embed
describe("an embed in root mode", () => {
  it("replaces the sandbox root, preserving every other sandbox setting", () => {
    const { api } = embedded({ embedWorkspaceControls: "root" });

    fireEvent.click(screen.getByRole("button", { name: /Sandbox root/ }));
    fireEvent.click(screen.getByRole("button", { name: "Use this directory" }));

    // The whole current sandbox with only the root replaced: dropping a flag here
    // would quietly widen or narrow what the agent may do.
    expect(api.updateConfig).toHaveBeenCalledWith({
      sandbox: { root: "/srv/gamma", allowWrite: true, allowBash: false, writableRoot: "/srv/alpha/out" },
    });
    // A root replacement is not an open: no second project is created.
    expect(api.openProject).not.toHaveBeenCalled();
  });

  it("offers no project selector beside the root chooser", () => {
    embedded({ embedWorkspaceControls: "root" });

    expect(screen.getByRole("button", { name: /Sandbox root/ })).toBeInTheDocument();
    expect(screen.queryByTitle(/^Project:/)).not.toBeInTheDocument();
  });
});

// openlore: scenario=ProjectsModeOffersProjectControls spec=embed
// openlore: scenario=WorkspaceLockOverridesProjectsMode spec=embed
describe("an embed in projects mode", () => {
  it("offers the project controls the standalone app has", () => {
    embedded({ embedWorkspaceControls: "projects" });

    expect(screen.getByTitle(/^Project:/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Sandbox root/ })).not.toBeInTheDocument();
  });

  it("offers nothing once the server is workspace-locked", () => {
    embedded({ embedWorkspaceControls: "projects", workspaceLocked: true });

    // The lock is the server's answer and the policy cannot argue with it: a
    // presentation choice may only narrow what the server already allows.
    expect(screen.queryByTitle(/^Project:/)).not.toBeInTheDocument();
  });
});

describe("one listing, one picker", () => {
  it("closes the project picker when the sandbox-root chooser opens", () => {
    // One project open: with several, Settings shows no root to browse for.
    const { api } = embedded({ embedWorkspaceControls: "projects", workspaces: [workspace("/srv/alpha")] });
    fireEvent.click(screen.getByTitle(/^Project:/));
    fireEvent.click(screen.getByRole("menuitem", { name: /Open a project/ }));
    expect(screen.getByTestId("server-path-picker")).toBeInTheDocument();

    // Settings owns the same server-browse listing; opening its picker has to
    // take the project one down rather than stack a second over the same walk.
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("button", { name: "Browse for sandbox root" }));

    expect(screen.getAllByTestId("server-path-picker")).toHaveLength(1);
    expect(api.closeServerBrowser).not.toHaveBeenCalled();
  });

  it("keeps the listing a control is walking when the pointer lands elsewhere", () => {
    const { api } = embedded({ embedWorkspaceControls: "root" });
    fireEvent.click(screen.getByRole("button", { name: /Sandbox root/ }));

    // Every menu in the header watches for a press outside itself. One of them
    // released the shared listing on every such press — including the first click
    // inside another control's picker, which emptied it before it was used.
    fireEvent.mouseDown(screen.getByTestId("server-path-picker"));

    expect(screen.getByTestId("server-path-picker")).toBeInTheDocument();
    expect(api.closeServerBrowser).not.toHaveBeenCalled();
  });

  it("hands the listing to Settings rather than taking it away from both", () => {
    const { api } = embedded({ embedWorkspaceControls: "root" });
    fireEvent.click(screen.getByRole("button", { name: /Sandbox root/ }));
    expect(screen.getByTestId("server-path-picker")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("button", { name: "Browse for sandbox root" }));

    // One picker, and it is a usable one: the control that yields must not
    // release the listing, or it discards the request the new owner just made
    // and leaves it showing nothing at all.
    expect(screen.getAllByTestId("server-path-picker")).toHaveLength(1);
    expect(api.closeServerBrowser).not.toHaveBeenCalled();
    expect(api.browseServerDirectory).toHaveBeenLastCalledWith("/srv/alpha");
  });
});

// ---------------------------------------------------------------------------
// conversation-scroll-navigation — the return-to-latest control
// ---------------------------------------------------------------------------
describe("ReturnToLatest", () => {
  const CONTROL = "Scroll to the latest message";

  /**
   * Gives the conversation scroller a layout jsdom will not.
   *
   * jsdom implements none, so `scrollHeight`, `clientHeight` and `scrollTop` all
   * read 0 and the near-bottom expression is `0 < 120` — always true. A test that
   * skipped this would find the control never rendered and would pass its
   * "hidden at the bottom" assertion for entirely the wrong reason. Every test
   * below therefore drives both directions.
   */
  function layout(main: HTMLElement, geometry: { scrollHeight: number; clientHeight: number; scrollTop: number }) {
    for (const [name, value] of Object.entries(geometry)) {
      Object.defineProperty(main, name, { value, writable: true, configurable: true });
    }
  }

  const scroller = () => document.querySelector("main")!;

  /** Puts the reader far above the end and lets the app notice. */
  function scrollUp(main = scroller()) {
    layout(main, { scrollHeight: 4000, clientHeight: 600, scrollTop: 0 });
    fireEvent.scroll(main);
  }

  /** Puts the reader back inside the near-bottom region and lets the app notice. */
  function scrollDown(main = scroller()) {
    layout(main, { scrollHeight: 4000, clientHeight: 600, scrollTop: 3400 });
    fireEvent.scroll(main);
  }

  const control = () => screen.queryByRole("button", { name: CONTROL });

  /** Where the transcript's bottom anchor lives: the scroller's last leaf. */
  function bottomAnchor() {
    const inner = scroller().firstElementChild!;
    return inner.lastElementChild!;
  }

  let scrolledInto: Element[];

  function mount(overrides: Record<string, unknown> = {}) {
    const api = agentApi(agentState({ items: [{ kind: "user", text: "go" }] as ChatItem[], ...overrides }));
    mockUseAgent.mockReturnValue(api);
    return { api, view: render(<App />) };
  }

  beforeEach(() => {
    scrolledInto = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolledInto.push(this);
    });
  });

  // openlore: scenario=HiddenAtBottom spec=conversation-scroll-navigation
  it("shows nothing while the reader is already at the bottom", () => {
    mount();
    scrollDown();
    expect(control()).toBeNull();
  });

  // openlore: scenario=AppearsOnScrollUp spec=conversation-scroll-navigation
  it("appears once the reader scrolls out of the near-bottom region", () => {
    mount();
    scrollDown();
    expect(control()).toBeNull();

    scrollUp();
    expect(control()).toBeInTheDocument();
  });

  // openlore: scenario=HidesOnScrollBackDown spec=conversation-scroll-navigation
  it("disappears once the reader scrolls back into it", () => {
    mount();
    scrollUp();
    expect(control()).toBeInTheDocument();

    scrollDown();
    expect(control()).toBeNull();
  });

  // openlore: scenario=NotShownWhenNothingToScroll spec=conversation-scroll-navigation
  it("stays away when the conversation is shorter than the viewport", () => {
    mount();
    const main = scroller();
    layout(main, { scrollHeight: 400, clientHeight: 400, scrollTop: 0 });
    fireEvent.scroll(main);
    expect(control()).toBeNull();
  });

  // openlore: scenario=AbsentFromTreeWhenHidden spec=conversation-scroll-navigation
  it("exposes no button at all to assistive technology while hidden", () => {
    mount();
    scrollUp();
    expect(screen.getAllByRole("button", { name: CONTROL })).toHaveLength(1);

    scrollDown();
    // Not merely invisible: gone from the tree, so it is never a focus stop.
    expect(screen.queryAllByRole("button", { name: CONTROL })).toHaveLength(0);
  });

  // openlore: scenario=NamedForAssistiveTech spec=conversation-scroll-navigation
  it("is a named button, not an unlabelled decoration", () => {
    mount();
    scrollUp();
    const button = screen.getByRole("button", { name: CONTROL });
    // A native button is what makes Enter and Space work; the browser test
    // presses them for real (e2e/app.spec.ts).
    expect(button.tagName).toBe("BUTTON");
    expect(button).toHaveAttribute("type", "button");
    expect(button).not.toBeDisabled();
  });

  // openlore: scenario=ScrollsToEnd spec=conversation-scroll-navigation
  it("scrolls to the end of the transcript when activated", () => {
    mount();
    scrollUp();
    scrolledInto = [];

    fireEvent.click(screen.getByRole("button", { name: CONTROL }));

    expect(scrolledInto).toContain(bottomAnchor());
  });

  // openlore: scenario=ReducedMotionJumps spec=conversation-scroll-navigation
  it("jumps rather than animates for a reader who asked for less motion", () => {
    // `behavior: "smooth"` is not softened by the preference the way a CSS
    // transition is: the browser animates it either way unless asked not to.
    const matchMedia = vi.fn((query: string) => ({
      matches: query.includes("reduce"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.stubGlobal("matchMedia", matchMedia);
    const behaviors: (string | undefined)[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element, options?: ScrollIntoViewOptions | boolean) {
      scrolledInto.push(this);
      behaviors.push(typeof options === "object" ? options.behavior : undefined);
    });

    mount();
    scrollUp();
    behaviors.length = 0;
    fireEvent.click(screen.getByRole("button", { name: CONTROL }));

    expect(behaviors).toContain("auto");
    expect(behaviors).not.toContain("smooth");
    vi.unstubAllGlobals();
  });

  it("animates for everyone else", () => {
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })));
    const behaviors: (string | undefined)[] = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element, options?: ScrollIntoViewOptions | boolean) {
      behaviors.push(typeof options === "object" ? options.behavior : undefined);
    });

    mount();
    scrollUp();
    behaviors.length = 0;
    fireEvent.click(screen.getByRole("button", { name: CONTROL }));

    expect(behaviors).toContain("smooth");
    vi.unstubAllGlobals();
  });

  // openlore: scenario=HidesAfterActivation spec=conversation-scroll-navigation
  it("takes itself away once it has done its job", () => {
    mount();
    scrollUp();
    fireEvent.click(screen.getByRole("button", { name: CONTROL }));

    // Not waiting for the smooth scroll to settle: a reduced-motion jump may
    // never emit the settling event that would otherwise hide it.
    expect(control()).toBeNull();
  });

  // openlore: scenario=ResumesAutoScroll spec=conversation-scroll-navigation
  it("puts the reader back in the path of streamed content", () => {
    let api = agentApi(agentState({ items: [{ kind: "user", text: "go" }] as ChatItem[] }));
    mockUseAgent.mockImplementation(() => api);
    const view = render(<App />);

    scrollUp();
    fireEvent.click(screen.getByRole("button", { name: CONTROL }));
    scrolledInto = [];

    api = agentApi(
      agentState({ items: [{ kind: "user", text: "go" }, { kind: "user", text: "and on" }] as ChatItem[] }),
    );
    view.rerender(<App />);

    expect(scrolledInto).toContain(bottomAnchor());
  });

  // openlore: scenario=SendsNothing spec=conversation-scroll-navigation
  it("changes nothing but the scroll position", () => {
    const { api } = mount();
    const box = screen.getByPlaceholderText(/message/i);
    fireEvent.change(box, { target: { value: "still writing this" } });
    const itemsBefore = document.querySelectorAll("[data-item-index]").length;

    scrollUp();
    fireEvent.click(screen.getByRole("button", { name: CONTROL }));

    expect(api.prompt).not.toHaveBeenCalled();
    expect(api.editPrompt).not.toHaveBeenCalled();
    expect(api.abort).not.toHaveBeenCalled();
    expect(document.querySelectorAll("[data-item-index]")).toHaveLength(itemsBefore);
    expect(box).toHaveValue("still writing this");
  });

  // openlore: scenario=NoYankWhileReadingScrollback spec=conversation-scroll-navigation
  it("leaves a reader in the scrollback where they are while content streams", () => {
    let api = agentApi(agentState({ items: [{ kind: "user", text: "go" }] as ChatItem[] }));
    mockUseAgent.mockImplementation(() => api);
    const view = render(<App />);

    scrollUp();
    scrolledInto = [];

    api = agentApi(
      agentState({ items: [{ kind: "user", text: "go" }, { kind: "user", text: "and on" }] as ChatItem[] }),
    );
    view.rerender(<App />);

    expect(scrolledInto).toHaveLength(0);
    expect(control()).toBeInTheDocument();
  });

  // openlore: scenario=FollowsWhenNearBottom spec=conversation-scroll-navigation
  it("follows streamed content for a reader who never left the bottom", () => {
    let api = agentApi(agentState({ items: [{ kind: "user", text: "go" }] as ChatItem[] }));
    mockUseAgent.mockImplementation(() => api);
    const view = render(<App />);

    scrollDown();
    scrolledInto = [];

    api = agentApi(
      agentState({ items: [{ kind: "user", text: "go" }, { kind: "user", text: "and on" }] as ChatItem[] }),
    );
    view.rerender(<App />);

    expect(scrolledInto).toContain(bottomAnchor());
    expect(control()).toBeNull();
  });

  it("stays away through the frames of its own animation", () => {
    // A smooth scroll emits a scroll event per frame, and all but the last report
    // a viewport still far from the end. Read naively they flicker the control
    // back on for the length of the animation — observed in the browser before
    // this guard existed — and stop streamed content being followed meanwhile.
    mount();
    scrollUp();
    fireEvent.click(screen.getByRole("button", { name: CONTROL }));

    const main = scroller();
    for (const scrollTop of [400, 1200, 2400, 3400]) {
      layout(main, { scrollHeight: 4000, clientHeight: 600, scrollTop });
      fireEvent.scroll(main);
      expect(control()).toBeNull();
    }
  });

  it("hands control straight back to a reader who scrolls during the return", () => {
    mount();
    scrollUp();
    fireEvent.click(screen.getByRole("button", { name: CONTROL }));

    const main = scroller();
    fireEvent.wheel(main);
    layout(main, { scrollHeight: 4000, clientHeight: 600, scrollTop: 200 });
    fireEvent.scroll(main);

    // Their gesture, not our animation: the button comes back and the transcript
    // stops following, which is the whole point of the scrollback protection.
    expect(control()).toBeInTheDocument();
  });

  it("hands control back to a reader who stops the return as the transcript grows", () => {
    // Logged in CI: the wheel lands mid-return, further down than the last position
    // read, in the instant a diagram finishes rendering. Height up, viewport not
    // moved up: the signature of content growing under a followed reader, and the
    // app jumped to the end over the reader's gesture.
    mount();
    scrollUp();
    fireEvent.click(screen.getByRole("button", { name: CONTROL }));
    const main = scroller();
    layout(main, { scrollHeight: 4000, clientHeight: 600, scrollTop: 800 });
    fireEvent.scroll(main);
    const jumps = vi.mocked(Element.prototype.scrollIntoView).mock.calls.length;

    fireEvent.wheel(main);
    layout(main, { scrollHeight: 4600, clientHeight: 600, scrollTop: 1400 });
    fireEvent.scroll(main);

    expect(control()).toBeInTheDocument();
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.calls.length).toBe(jumps);
  });

  it("hands control back to a drag that emits no gesture of its own", () => {
    // A scrollbar drag fires scroll events and nothing else. The only thing that
    // separates it from the animation is the direction: nothing this app starts
    // moves away from the end.
    mount();
    const main = scroller();
    layout(main, { scrollHeight: 4000, clientHeight: 600, scrollTop: 2000 });
    fireEvent.scroll(main);
    expect(control()).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: CONTROL }));
    expect(control()).toBeNull();

    layout(main, { scrollHeight: 4000, clientHeight: 600, scrollTop: 1500 });
    fireEvent.scroll(main);

    expect(control()).toBeInTheDocument();
  });

  it("lets go of the guard when a scrollbar drag settles short of the end", () => {
    // A reader who drags the scrollbar towards the end and releases early moves the
    // same way the animation was going; the press that starts the drag is what
    // tells them apart.
    mount();
    const main = scroller();
    layout(main, { scrollHeight: 4000, clientHeight: 600, scrollTop: 2000 });
    fireEvent.scroll(main);
    fireEvent.click(screen.getByRole("button", { name: CONTROL }));
    expect(control()).toBeNull();

    fireEvent.pointerDown(main);
    layout(main, { scrollHeight: 4000, clientHeight: 600, scrollTop: 2600 });
    fireEvent.scroll(main);
    fireEvent(main, new Event("scrollend"));

    // Settled, and not at the end: the reader is reading scrollback again.
    expect(control()).toBeInTheDocument();
  });

  // openlore: scenario=ScrollsToEnd spec=conversation-scroll-navigation
  it("finishes a return the browser cut short, when nobody took the scroll over", () => {
    // Recorded in CI: the smooth return stopped at 2,960 of 6,700 px with a
    // scrollend, while a diagram finished rendering; read as the reader stopping,
    // the transcript stayed stranded there and stopped following.
    mount();
    const main = scroller();
    layout(main, { scrollHeight: 4000, clientHeight: 600, scrollTop: 2000 });
    fireEvent.scroll(main);
    fireEvent.click(screen.getByRole("button", { name: CONTROL }));
    const jumps = vi.mocked(Element.prototype.scrollIntoView).mock.calls.length;

    layout(main, { scrollHeight: 4000, clientHeight: 600, scrollTop: 2600 });
    fireEvent.scroll(main);
    fireEvent(main, new Event("scrollend"));

    expect(control()).toBeNull();
    const calls = vi.mocked(Element.prototype.scrollIntoView).mock.calls;
    expect(calls.length).toBe(jumps + 1);
    expect(calls.at(-1)?.[0]).toEqual({ behavior: "auto" });
  });

  it("keeps following when the end moves away under a reader who never scrolled up", () => {
    // Seen in the browser beside a file being edited: a reply's last block lands
    // in one piece, the transcript grows by hundreds of pixels, and the browser
    // reports a scroll (anchoring, or the end of our own animation) while the
    // viewport has not moved up at all. Read as the reader leaving, it stopped
    // the conversation following mid-reply. A reader leaving always moves up.
    mount();
    const main = scroller();
    scrollDown(main);
    expect(control()).toBeNull();
    scrolledInto = [];

    // As recorded in the browser: a lone `scrollend` as the transcript grows by 600 px.
    layout(main, { scrollHeight: 4600, clientHeight: 600, scrollTop: 3400 });
    fireEvent(main, new Event("scrollend"));

    expect(control()).toBeNull();
    expect(scrolledInto).toContain(bottomAnchor());

    // The jump lands at the new end; following carries on.
    layout(main, { scrollHeight: 4600, clientHeight: 600, scrollTop: 4000 });
    fireEvent.scroll(main);
    expect(control()).toBeNull();
  });

  describe("the end moving without a scroll", () => {
    /** A ResizeObserver whose notifications this test fires by hand. */
    function stubResizeObserver() {
      const callbacks: (() => void)[] = [];
      vi.stubGlobal(
        "ResizeObserver",
        class {
          constructor(callback: () => void) {
            callbacks.push(callback);
          }
          observe() {}
          disconnect() {}
        },
      );
      return () => act(() => {
        for (const notify of callbacks) notify();
      });
    }

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("goes with content that finishes rendering under a reader it is following", () => {
      // A diagram or image that lays out after its message arrived grows the
      // transcript with no item to trigger the effect that follows it. Reading the
      // new distance back would file a reader who never touched the page as having
      // walked away from it — and strand them there, no control offered.
      const resize = stubResizeObserver();
      mount();
      scrollDown();
      scrolledInto = [];

      layout(scroller(), { scrollHeight: 4000, clientHeight: 600, scrollTop: 1000 });
      resize();

      expect(scrolledInto).toContain(bottomAnchor());
      expect(control()).toBeNull();
    });

    /** The first lines of a conversation's first reply outgrow the view by 32 px, and the app goes along. */
    function firstOverflow() {
      const resize = stubResizeObserver();
      mount();
      layout(scroller(), { scrollHeight: 632, clientHeight: 600, scrollTop: 0 });
      Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
        scrolledInto.push(this);
        scroller().scrollTop = scroller().scrollHeight - scroller().clientHeight;
      });
      resize();
      expect(scroller().scrollTop).toBe(32);
      expect(control()).toBeNull();
      scrolledInto = [];
    }

    // openlore: scenario=FollowsContentLandingBeforeTheFirstScrollIsReported spec=conversation-scroll-navigation
    it("keeps following when the rest of the first reply lands before its first scroll is reported", () => {
      // Seen in CI: the scroll event of those 32 px came with the rest of the reply
      // already laid out. Nothing was known of the height before, so it read as the
      // reader leaving, and the whole conversation went on without them.
      firstOverflow();

      layout(scroller(), { scrollHeight: 1500, clientHeight: 600, scrollTop: 32 });
      fireEvent.scroll(scroller());

      expect(control()).toBeNull();
      expect(scrolledInto).toContain(bottomAnchor());
    });

    it("lets a reader leave right after that first scroll, though the reply grows at the same time", () => {
      firstOverflow();

      layout(scroller(), { scrollHeight: 1500, clientHeight: 600, scrollTop: 10 });
      fireEvent.scroll(scroller());

      expect(control()).toBeInTheDocument();
      expect(scrolledInto).toEqual([]);
    });

    it("takes the control away when the end comes back within reach", () => {
      // The other direction, and the one no scroll event reports: a window that
      // grew, or a transcript that shrank, can put the end back inside the region
      // without the reader moving at all.
      const resize = stubResizeObserver();
      mount();
      scrollUp();
      expect(control()).toBeInTheDocument();

      layout(scroller(), { scrollHeight: 640, clientHeight: 600, scrollTop: 0 });
      resize();

      expect(control()).toBeNull();
    });
  });

  it("watches the scroller an embed mounts only once its branding has settled", () => {
    // The embed paints nothing until the branding request returns. An effect that
    // reached for the scroller on the first render found null, and nothing in its
    // dependencies changed when the real interface arrived — so the embedded
    // widget got no observer at all.
    const callbacks: (() => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          callbacks.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );

    let api = agentApi(agentState({ brandingReady: false, items: [] as ChatItem[] }));
    mockUseAgent.mockImplementation(() => api);
    const view = render(<App rootElement={document.createElement("div")} />);
    expect(document.querySelector("main")).toBeNull(); // nothing painted yet

    api = agentApi(agentState({ brandingReady: true, items: [{ kind: "user", text: "go" }] as ChatItem[] }));
    view.rerender(<App rootElement={document.createElement("div")} />);

    expect(callbacks.length).toBeGreaterThan(0);
    vi.unstubAllGlobals();
  });

  it("does not let a stream cancel a jump that has only just set off", () => {
    // The jump is a smooth scroll: for its first frames the reader is still
    // inside the near-bottom region. Waiting for one of them to prove they left
    // leaves a window in which a streamed item pulls them back to the end and
    // undoes the navigation they asked for.
    const items: ChatItem[] = [
      { kind: "user", text: "go" },
      { kind: "assistant", blocks: [{ type: "text", text: "first" }], usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2 } },
      { kind: "user", text: "more" },
      { kind: "assistant", blocks: [{ type: "text", text: "second" }], usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2 } },
    ];
    let api = agentApi(agentState({ items }));
    mockUseAgent.mockImplementation(() => api);
    const view = render(<App />);
    scrollDown();

    // The target sits above the viewport: jsdom gives every box zeros, so the
    // one fact this turns on has to be stated.
    const main = scroller();
    main.getBoundingClientRect = () => ({ top: 0, bottom: 600, left: 0, right: 800, width: 800, height: 600, x: 0, y: 0, toJSON: () => ({}) });
    const target = document.querySelector('[data-item-index="1"]')!;
    target.getBoundingClientRect = () => ({ top: -900, bottom: -700, left: 0, right: 800, width: 800, height: 200, x: 0, y: -900, toJSON: () => ({}) });

    fireEvent.click(screen.getByTitle(/turns? ·/));
    fireEvent.click(screen.getAllByRole("button", { name: /^Turn 1:/ })[0]);

    scrolledInto = [];
    api = agentApi(agentState({ items: [...items, { kind: "user", text: "and on" }] as ChatItem[] }));
    view.rerender(<App />);

    // The stream did not drag them back to the end.
    expect(scrolledInto).not.toContain(bottomAnchor());
  });

  it("keeps following a stream whose own catch-up scroll starts far from the end", () => {
    // A turn or tool card taller than the near-bottom region starts the automatic
    // scroll from outside it. Its intermediate frames report a viewport far from
    // the end, and read as a departure they would show the control and stop the
    // follow midway through the stream.
    let api = agentApi(agentState({ items: [{ kind: "user", text: "go" }] as ChatItem[] }));
    mockUseAgent.mockImplementation(() => api);
    const view = render(<App />);
    scrollDown();

    const main = scroller();
    // The tall card has landed: the end is now far below the viewport.
    layout(main, { scrollHeight: 4000, clientHeight: 600, scrollTop: 1000 });
    api = agentApi(
      agentState({ items: [{ kind: "user", text: "go" }, { kind: "user", text: "a tall one" }] as ChatItem[] }),
    );
    view.rerender(<App />);

    for (const scrollTop of [1600, 2600, 3400]) {
      layout(main, { scrollHeight: 4000, clientHeight: 600, scrollTop });
      fireEvent.scroll(main);
      expect(control()).toBeNull();
    }

    // And still following: another item arrives and the transcript goes with it.
    scrolledInto = [];
    api = agentApi(
      agentState({
        items: [
          { kind: "user", text: "go" },
          { kind: "user", text: "a tall one" },
          { kind: "user", text: "and another" },
        ] as ChatItem[],
      }),
    );
    view.rerender(<App />);
    expect(scrolledInto).toContain(bottomAnchor());
  });

  it("goes away when the transcript is replaced by one with nothing to scroll", () => {
    // The scroller survives a session switch. A reader parked at the top of a
    // long conversation who switches to a short one keeps scrollTop 0 — now the
    // bottom — and the browser emits no scroll event to say so.
    let api = agentApi(agentState({ items: [{ kind: "user", text: "go" }] as ChatItem[] }));
    mockUseAgent.mockImplementation(() => api);
    const view = render(<App />);

    scrollUp();
    expect(control()).toBeInTheDocument();

    layout(scroller(), { scrollHeight: 400, clientHeight: 400, scrollTop: 0 });
    api = agentApi(agentState({ sessionId: "sess_2", items: [] as ChatItem[] }));
    view.rerender(<App />);

    expect(control()).toBeNull();
  });

  it("keeps out from under the panels that overlay the conversation", () => {
    // Analysis and Work Plan are drawers at z-10, full width on a narrow
    // viewport. This control is rendered after them, so an equal level would
    // paint a transcript affordance on top of the panel covering the transcript.
    mockUseAgent.mockReturnValue(agentApi(agentState({ items: [{ kind: "user", text: "go" }] as ChatItem[] })));
    render(<App />);
    scrollUp();

    const strip = screen.getByRole("button", { name: CONTROL }).parentElement!;
    expect(strip.className).toContain("z-0");
    expect(strip.className).not.toContain("z-10");
  });

  describe("an analysis jump", () => {
    const items: ChatItem[] = [
      { kind: "user", text: "go" },
      { kind: "assistant", blocks: [{ type: "text", text: "first" }], usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2 } },
      { kind: "user", text: "more" },
      { kind: "assistant", blocks: [{ type: "text", text: "second" }], usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2 } },
    ];

    function jumpToFirstTurn() {
      fireEvent.click(screen.getByTitle(/turns? ·/));
      fireEvent.click(screen.getAllByRole("button", { name: /^Turn 1:/ })[0]);
    }

    beforeEach(() => {
      mockUseAgent.mockReturnValue(agentApi(agentState({ items })));
      render(<App />);
    });

    it("offers the way back once it has taken the reader out of the region", () => {
      scrollDown();
      jumpToFirstTurn();
      // What the browser does next, and jsdom does not: the jump's own scroll.
      scrollUp();

      expect(control()).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: CONTROL }));
      expect(control()).toBeNull();
    });

    it("leaves a reader at the bottom alone when it moves them nowhere", () => {
      // Jumping to something already on screen at the end scrolls nothing and
      // emits no scroll event. Treating that as a departure would strand the
      // reader: the transcript stops following, and the control that would fix
      // it is hidden precisely because they are at the bottom.
      scrollDown();
      jumpToFirstTurn();

      expect(control()).toBeNull();

      // Still followed: the point of not having called it a departure.
      scrolledInto = [];
      const main = scroller();
      layout(main, { scrollHeight: 4000, clientHeight: 600, scrollTop: 3400 });
      fireEvent.scroll(main);
      expect(control()).toBeNull();
    });
  });
});

describe("Terminal integration in App", () => {
  it("toggles terminal panel and repoints workspace root", () => {
    const updateConfig = vi.fn();
    const openProject = vi.fn();
    mockUseAgent.mockReturnValue({
      ...agentApi(
        agentState({
          terminal: { enabled: true },
          workspace: { root: "/current/workspace" },
          sandbox: { root: "/current/workspace", allowWrite: true, allowBash: true },
        }),
      ),
      openProject,
      updateConfig,
    });

    render(<App />);

    const terminalButton = screen.getByRole("button", { name: "Terminal" });
    expect(terminalButton).toBeInTheDocument();

    // Open terminal
    fireEvent.click(terminalButton);
    expect(screen.getByText("terminal 1")).toBeInTheDocument();

    // Repoint via open as project button
    const syncButton = screen.getByTitle(/as the workspace project/i);
    fireEvent.click(syncButton);
    expect(openProject).toHaveBeenCalledWith("/current/workspace");
  });

  it("updates sandbox config when embedded or openProject unset", () => {
    const updateConfig = vi.fn();
    mockUseAgent.mockReturnValue({
      ...agentApi(
        agentState({
          terminal: { enabled: true },
          workspace: { root: "/current/workspace" },
          sandbox: { root: "/current/workspace", allowWrite: true, allowBash: true, writableRoot: "/current/workspace" },
        }),
      ),
      openProject: undefined,
      updateConfig,
    });

    render(<App token="test-token" />);

    const terminalButton = screen.getByRole("button", { name: "Terminal" });
    fireEvent.click(terminalButton);

    const syncButton = screen.getByTitle(/as the workspace project/i);
    fireEvent.click(syncButton);

    expect(updateConfig).toHaveBeenCalledWith({
      sandbox: {
        root: "/current/workspace",
        allowWrite: true,
        allowBash: true,
        writableRoot: "/current/workspace",
      },
    });
  });

  it("updates sandbox config on unconstrained server", () => {
    const updateConfig = vi.fn();
    mockUseAgent.mockReturnValue({
      ...agentApi(
        agentState({
          terminal: { enabled: true },
          workspace: { root: "/current/workspace" },
          sandbox: null,
        }),
      ),
      openProject: undefined,
      updateConfig,
    });

    render(<App token="test-token" />);

    const terminalButton = screen.getByRole("button", { name: "Terminal" });
    fireEvent.click(terminalButton);

    const syncButton = screen.getByTitle(/as the workspace project/i);
    fireEvent.click(syncButton);

    expect(updateConfig).toHaveBeenCalledWith({
      sandbox: {
        root: "/current/workspace",
        allowWrite: true,
        allowBash: true,
      },
    });
  });
});

describe("the browser tab title", () => {
  const titled = (overrides: Record<string, unknown>) => {
    const api = agentApi(agentState({ branding: { title: "pi" }, ...overrides }));
    mockUseAgent.mockImplementation(() => api);
    return api;
  };

  it("names the project, then the title", () => {
    // TheTabNamesTheProject
    const alpha = workspace("/srv/pi-outpost");
    titled({ workspace: alpha, workspaces: [alpha] });
    render(<App />);
    expect(document.title).toBe("pi-outpost — pi");
  });

  it("follows the project being shown", () => {
    // TheTabFollowsTheProject
    const alpha = workspace("/srv/alpha");
    const beta = workspace("/srv/beta");
    titled({ workspace: alpha, workspaces: [alpha, beta] });
    const view = render(<App />);
    expect(document.title).toBe("alpha — pi");
    titled({ workspace: beta, workspaces: [alpha, beta] });
    view.rerender(<App />);
    expect(document.title).toBe("beta — pi");
  });

  it("names the side session too", () => {
    // TheTabNamesTheSideSession
    const project = workspace("/srv/pi-outpost");
    const side = { ...project, id: "/srv/pi-outpost#side-1", sideOf: "/srv/pi-outpost", label: "fix typo", name: "pi-outpost · fix typo" };
    titled({ workspace: side, workspaces: [project, side] });
    render(<App />);
    expect(document.title).toBe("pi-outpost · fix typo — pi");
  });

  it("keeps the project in front of an extension's title", () => {
    // AnExtensionTitleKeepsTheProjectName
    const alpha = workspace("/srv/pi-outpost");
    titled({ workspace: alpha, workspaces: [alpha], extensionTitle: "Review" });
    render(<App />);
    expect(document.title).toBe("pi-outpost — Review");
  });

  it("leaves the host page's title alone in a widget", () => {
    // TheWidgetLeavesTheHostTitleAlone
    document.title = "Docs";
    embedded();
    expect(document.title).toBe("Docs");
  });
});

describe("where a side session is offered", () => {
  it("on each project of the standalone app's project menu", () => {
    // TheProjectControlsOfferASideSession
    const alpha = workspace("/srv/alpha");
    const api = agentApi(agentState({ workspace: alpha, workspaces: [alpha] }));
    mockUseAgent.mockImplementation(() => api);
    render(<App />);
    fireEvent.click(screen.getByTitle(/^Project:/));
    fireEvent.click(screen.getByRole("menuitem", { name: "New side session on alpha" }));
    expect(api.openSideSession).toHaveBeenCalledWith("/srv/alpha");
  });

  it("nowhere in a widget bound to one project", () => {
    // AWidgetBoundToOneProjectOffersNoSideSession
    embedded();
    expect(screen.queryByRole("menuitem", { name: /New side session/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.queryByRole("menuitem", { name: /New side session/ })).not.toBeInTheDocument();
  });
});

describe("the pi-outpost update notice", () => {
  const outpostUpdate = {
    running: "0.26.0",
    latest: "0.27.0",
    instruction: 'Run "pi-outpost update" in a terminal, then restart it.',
    copy: "pi-outpost update",
    releaseNotes: "https://github.com/laurentftech/pi-outpost/releases/tag/v0.27.0",
  };
  const outpostChanges = {
    from: "0.25.0",
    to: "0.26.0",
    entries: [{ version: "0.26.0", markdown: "- new" }],
    releaseNotes: "https://github.com/laurentftech/pi-outpost/releases/tag/v0.26.0",
  };

  it("is shown in the standalone app", () => {
    window.localStorage.clear();
    const alpha = workspace("/srv/alpha");
    const api = agentApi(agentState({ workspace: alpha, workspaces: [alpha], outpostUpdate }));
    mockUseAgent.mockImplementation(() => api);
    render(<App />);
    expect(screen.getByTestId("update-notice")).toHaveTextContent("0.27.0");
  });

  it("is not shown in a widget", () => {
    // AWidgetShowsNoNotice
    window.localStorage.clear();
    embedded({ outpostUpdate });
    expect(screen.queryByTestId("update-notice")).not.toBeInTheDocument();
  });

  it("says what the update changed in the standalone app, beside the notice of the next one", () => {
    window.localStorage.clear();
    const alpha = workspace("/srv/alpha");
    const api = agentApi(agentState({ workspace: alpha, workspaces: [alpha], outpostUpdate, outpostChanges }));
    mockUseAgent.mockImplementation(() => api);
    render(<App />);
    expect(screen.getByTestId("changes-notice")).toHaveTextContent("updated to 0.26.0 (from 0.25.0)");
    expect(screen.getByTestId("update-notice")).toBeInTheDocument();
  });

  // openlore: scenario=AWidgetShowsNoUpdateNews spec=update-changelog
  it("AWidgetShowsNoUpdateNews: a widget says nothing about the update either", () => {
    window.localStorage.clear();
    embedded({ outpostChanges });
    expect(screen.queryByTestId("changes-notice")).not.toBeInTheDocument();
  });
});


describe("APromptWaitsForTheExtensions", () => {
  it("says a message is held while the extensions start, and cancel aborts it", () => {
    const api = agentApi(agentState({ extensionsBinding: true, pendingPrompt: { text: "hello" } }));
    mockUseAgent.mockReturnValue(api);
    render(<App />);

    const waiting = screen.getByTestId("prompt-waiting-for-extensions");
    expect(waiting.textContent).toContain("waiting for extensions to start");
    expect(screen.queryByText("sending…")).toBeNull();

    fireEvent.click(within(waiting).getByRole("button", { name: "cancel" }));
    expect(api.cancelPendingPrompt).toHaveBeenCalledWith(true);
  });

  it("does not ask for the held message back when the user has typed another since", () => {
    const api = agentApi(agentState({ extensionsBinding: true, pendingPrompt: { text: "hello" } }));
    mockUseAgent.mockReturnValue(api);
    render(<App />);
    fireEvent.change(screen.getByPlaceholderText(/message/i), { target: { value: "a newer draft" } });

    fireEvent.click(within(screen.getByTestId("prompt-waiting-for-extensions")).getByRole("button", { name: "cancel" }));
    expect(api.cancelPendingPrompt).toHaveBeenCalledWith(false);
  });

  it("says sending once the extensions have started", () => {
    mockUseAgent.mockReturnValue(agentApi(agentState({ extensionsBinding: false, pendingPrompt: { text: "hello" } })));
    render(<App />);

    expect(screen.queryByTestId("prompt-waiting-for-extensions")).toBeNull();
    expect(screen.getByText("sending…")).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// The file viewer over the chat or beside the conversation (split-viewer-conversation).
// jsdom lays nothing out: the work area's width and its resize notifications are stubbed.
// ---------------------------------------------------------------------------
describe("App — file viewer beside the conversation", () => {
  let workAreaWidth = 1200;
  const resizeCallbacks: ResizeObserverCallback[] = [];
  const realResizeObserver = globalThis.ResizeObserver;
  const clientWidth = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth")!;
  const realScrollIntoView = Element.prototype.scrollIntoView;

  beforeEach(() => {
    workAreaWidth = 1200;
    resizeCallbacks.length = 0;
    localStorage.clear();
    globalThis.ResizeObserver = class {
      constructor(callback: ResizeObserverCallback) {
        resizeCallbacks.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    Object.defineProperty(Element.prototype, "clientWidth", {
      configurable: true,
      get(this: Element) {
        return this.hasAttribute("data-work-area") ? workAreaWidth : clientWidth.get!.call(this);
      },
    });
  });

  afterEach(() => {
    globalThis.ResizeObserver = realResizeObserver;
    Element.prototype.scrollIntoView = realScrollIntoView;
    Object.defineProperty(Element.prototype, "clientWidth", clientWidth);
    localStorage.clear();
  });

  function resizeWorkArea(width: number) {
    workAreaWidth = width;
    act(() => resizeCallbacks.forEach((callback) => callback([], {} as ResizeObserver)));
  }

  const file = { status: "loaded", path: "notes/draft.md", content: "first line\nsecond line\n", size: 23, mtimeMs: 1 };

  function mount(overrides: Record<string, unknown> = {}) {
    const state = agentState({ openFile: file, sandbox: { root: "/w", allowWrite: true, allowBash: false }, ...overrides });
    const api = agentApi(state);
    mockUseAgent.mockReturnValue(api);
    const view = render(<App />);
    const rerenderWith = (more: Record<string, unknown>) => {
      const next = agentApi(agentState({ openFile: file, sandbox: { root: "/w", allowWrite: true, allowBash: false }, ...overrides, ...more }));
      mockUseAgent.mockReturnValue(next);
      view.rerender(<App />);
      return next;
    };
    return { api, rerenderWith, ...view };
  }

  /** Open the editor and leave an unsaved edit with the caret inside the second line. */
  function editWithCaret() {
    fireEvent.click(screen.getByRole("button", { name: "✎ edit" }));
    typeInEditor("first line\nsecond line edited\n");
    const view = editorView();
    act(() => view.dispatch({ selection: { anchor: 14 } }));
    return view;
  }

  const composer = () => screen.getAllByRole("textbox").at(-1)!;
  const besideChat = () => screen.queryByRole("button", { name: "◫ beside chat" });
  const overChat = () => screen.queryByRole("button", { name: "⊡ over chat" });

  describe("tabs", () => {
    // useAgent owns the tab list (see its tests); here the state it would hand App.
    const loaded = (path: string) => (path === file.path ? file : { status: "loaded", path, content: `content of ${path}\n`, size: 20, mtimeMs: 2 });
    const tabsState = (paths: string[], shown: string | null) => ({
      openTabs: paths,
      tabFiles: Object.fromEntries(paths.map((path) => [path, loaded(path)])),
      openFile: shown === null ? null : loaded(shown),
    });
    const tabNames = () => screen.queryAllByRole("button", { name: /^Show / }).map((tab) => tab.getAttribute("aria-label")!.replace(/^Show /, "").replace(/, unsaved changes$/, ""));
    const shownTab = () => screen.queryAllByRole("button", { name: /^Show / }).find((tab) => tab.getAttribute("aria-current") === "true")?.getAttribute("aria-label")?.replace(/^Show /, "").replace(/, unsaved changes$/, "");

    it("ASecondFileOpensTabs: one file shows no tab bar, a second shows both, the new one shown", () => {
      const { rerenderWith } = mount();
      expect(screen.queryByRole("navigation", { name: "Open files" })).toBeNull();

      rerenderWith(tabsState(["notes/draft.md", "notes/b.md"], "notes/b.md"));

      expect(tabNames()).toEqual(["draft.md", "b.md"]);
      expect(shownTab()).toBe("b.md");
    });

    it("EachTabKeepsItsDraft: back on a tab, its draft, undo, caret and focus are as they were", async () => {
      const { rerenderWith } = mount();
      const view = editWithCaret();
      const editor = editorElement();

      const api = rerenderWith(tabsState(["notes/draft.md", "notes/b.md"], "notes/b.md"));
      // Focus is wherever the user was meanwhile, not in the hidden editor.
      act(() => (document.activeElement as HTMLElement).blur());
      fireEvent.click(screen.getByRole("button", { name: /^Show draft\.md/ }));
      expect(api.readFile).toHaveBeenCalledWith("notes/draft.md");
      // The read in flight, then its answer: the tab keeps showing what it had meanwhile.
      rerenderWith({ ...tabsState(["notes/draft.md", "notes/b.md"], null), openFile: { status: "loading", path: "notes/draft.md", requestId: "r" } });
      expect(editorElement()).toBe(editor);
      rerenderWith(tabsState(["notes/draft.md", "notes/b.md"], "notes/draft.md"));

      expect(shownTab()).toBe("draft.md");
      expect(editorElement()).toBe(editor);
      await waitFor(() => expect(editor!.contains(document.activeElement)).toBe(true));
      expect(editorText()).toBe("first line\nsecond line edited\n");
      expect(editorSelection().from).toBe(14);
      act(() => {
        undo(view);
      });
      expect(editorText()).toBe("first line\nsecond line\n");
    });

    it("ClosingADirtyTabAsks: declined, the tab and its edits stay", () => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      const { rerenderWith } = mount();
      editWithCaret();
      const api = rerenderWith(tabsState(["notes/draft.md", "notes/b.md"], "notes/b.md"));
      expect(screen.getByRole("button", { name: "Show draft.md, unsaved changes" })).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Close draft.md" }));

      expect(confirm).toHaveBeenCalledWith("Discard unsaved changes?");
      expect(api.closeTab).not.toHaveBeenCalled();
      expect(editorText()).toBe("first line\nsecond line edited\n");
      confirm.mockRestore();
    });

    it("ClosingTheActiveTabShowsItsNeighbour: the tab goes, and its neighbour is read", () => {
      const { rerenderWith } = mount(tabsState(["a.md", "b.md", "c.md"], "b.md"));
      const api = rerenderWith(tabsState(["a.md", "b.md", "c.md"], "b.md"));
      fireEvent.click(screen.getByRole("button", { name: "Close b.md" }));
      expect(api.closeTab).toHaveBeenCalledWith("b.md");

      // useAgent drops the tab and the shown file with it; App shows the neighbour.
      const after = rerenderWith(tabsState(["a.md", "c.md"], null));
      expect(after.readFile).toHaveBeenCalledWith("c.md");
    });

    it("the last tab's ✕ or Escape closes it, and with it the viewer", () => {
      const { api } = mount();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(api.closeTab).toHaveBeenCalledWith("notes/draft.md");
    });

    it("AnotherProjectClosesTheTabs: no tab, no viewer once useAgent has dropped them", () => {
      const { rerenderWith } = mount(tabsState(["notes/draft.md", "notes/b.md"], "notes/b.md"));
      rerenderWith({ openTabs: [], tabFiles: {}, openFile: null, sessionId: "another-session" });
      expect(screen.queryByRole("navigation", { name: "Open files" })).toBeNull();
      expect(document.querySelector("[data-work-area] .cm-editor")).toBeNull();
    });

    it("waits for a save on its way back before showing another tab", () => {
      const pending = { ...file, pendingSave: { requestId: "w", content: "x" } };
      const { rerenderWith } = mount();
      const api = rerenderWith({ openTabs: ["notes/draft.md", "notes/b.md"], tabFiles: { "notes/draft.md": file, "notes/b.md": loaded("notes/b.md") }, openFile: pending });
      fireEvent.click(screen.getByRole("button", { name: /^Show b\.md/ }));
      expect(api.readFile).not.toHaveBeenCalled();
    });
  });

  it("SwitchBothWaysKeepsTheDraft: the same editor survives both switches, with its undo history", () => {
    mount();
    const view = editWithCaret();
    const editor = editorElement();

    fireEvent.click(besideChat()!);
    expect(overChat()).toBeInTheDocument();
    expect(editorElement()).toBe(editor);
    expect(editorText()).toBe("first line\nsecond line edited\n");

    fireEvent.click(overChat()!);
    expect(besideChat()).toBeInTheDocument();
    expect(editorElement()).toBe(editor);
    expect(editorSelection().from).toBe(14);
    act(() => {
      expect(view.state.doc.toString()).toBe("first line\nsecond line edited\n");
    });
  });

  it("TheToggleIsWhereTheEyeIs and NoBesideChatWhenNarrow", () => {
    workAreaWidth = 700;
    mount();
    expect(screen.getByRole("status")).toHaveTextContent("π is idle");
    expect(besideChat()).not.toBeInTheDocument();

    resizeWorkArea(1200);
    expect(besideChat()).toBeInTheDocument();
  });

  it("ShrinkingTheWindowKeepsTheDraft: beside collapses to the overlay below the threshold, same editor", () => {
    mount();
    editWithCaret();
    const editor = editorElement();
    fireEvent.click(besideChat()!);

    resizeWorkArea(600);
    expect(overChat()).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(editorElement()).toBe(editor);
    expect(editorText()).toBe("first line\nsecond line edited\n");
    expect(editorSelection().from).toBe(14);
  });

  it("LayoutChoiceIsRemembered: the next file opens beside the conversation", () => {
    const { unmount } = mount();
    fireEvent.click(besideChat()!);
    unmount();

    mount({ openFile: { ...file, path: "notes/other.md" } });
    expect(overChat()).toBeInTheDocument();
  });

  it("TheFilesSidebarIsLeftAlone: opening the file beside the chat does not fold the sidebar", () => {
    mount({ fileTree: { "": [{ name: "notes", type: "directory" }] } });
    fireEvent.click(sidebarToggle());
    expect(screen.getByText("notes")).toBeVisible();

    fireEvent.click(besideChat()!);
    expect(screen.getByText("notes")).toBeVisible();
  });

  it("Work Plan and Analysis open and close inside the conversation pane", () => {
    mount({
      workPlan: {
        version: 1,
        id: "plan",
        title: "Plan",
        updatedAt: "2026-11-14T00:00:00Z",
        tasks: [{ id: "task", title: "Task", status: "in_progress", dependsOn: [], resources: [], evidence: [] }],
      },
      items: [
        { kind: "user", text: "go" },
        { kind: "assistant", blocks: [{ type: "text", text: "working" }], usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2 } },
      ],
    });
    fireEvent.click(besideChat()!);
    // `main` and what is placed over the transcript alone share a box inside the pane.
    const conversation = document.querySelector("main")!.parentElement!.parentElement!;

    const workPlan = screen.getByRole("complementary", { name: "Work Plan" });
    expect(workPlan.parentElement).toBe(conversation);
    fireEvent.click(screen.getByRole("button", { name: "Close Work Plan" }));
    expect(screen.queryByRole("complementary", { name: "Work Plan" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Plan,/ }));
    expect(screen.getByRole("complementary", { name: "Work Plan" }).parentElement).toBe(conversation);

    fireEvent.click(screen.getByTitle(/turns? ·/));
    const analysis = screen.getByRole("complementary", { name: "Session analysis" });
    expect(analysis.parentElement).toBe(conversation);
    fireEvent.click(screen.getByLabelText("Close session analysis"));
    expect(screen.queryByRole("complementary", { name: "Session analysis" })).toBeNull();

    expect(overChat()).toBeInTheDocument();
  });

  it("FollowTheAgentWhileWriting and TypingIsNotInterruptedByStreaming", () => {
    const { rerenderWith } = mount();
    editWithCaret();
    fireEvent.click(besideChat()!);
    act(() => editorView().focus());

    rerenderWith({
      isStreaming: true,
      items: [
        { kind: "user", text: "tidy the tests" },
        { kind: "assistant", blocks: [{ type: "text", text: "Looking at the suite now" }], streaming: true },
      ],
    });

    expect(screen.getByText("Looking at the suite now")).toBeInTheDocument();
    expect(editorElement()!.contains(document.activeElement)).toBe(true);
    expect(editorSelection().from).toBe(14);
    expect(editorText()).toBe("first line\nsecond line edited\n");
  });

  it("PromptWithoutLeavingTheFile: sending from the composer gives the caret back to the editor", async () => {
    mount();
    editWithCaret();
    act(() => editorView().focus());

    const box = composer();
    act(() => box.focus());
    fireEvent.change(box, { target: { value: "check the build" } });
    fireEvent.keyDown(box, { key: "Enter" });

    await waitFor(() => expect(editorElement()!.contains(document.activeElement)).toBe(true));
    expect(editorSelection().from).toBe(14);
    act(() => {
      const view = editorView();
      view.dispatch(view.state.replaceSelection("Z"));
    });
    expect(editorText()).toBe("first line\nsecZond line edited\n");
  });

  it("FocusFromElsewhereIsNotRedirected: a prompt sent without coming from the editor leaves focus alone", async () => {
    mount();
    editWithCaret();
    act(() => editorView().focus());
    // Somewhere else first — the header's Files toggle — then the composer.
    act(() => sidebarToggle().focus());

    const box = composer();
    act(() => box.focus());
    fireEvent.change(box, { target: { value: "status?" } });
    fireEvent.keyDown(box, { key: "Enter" });

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(editorElement()!.contains(document.activeElement)).toBe(false);
  });

  it("QuestionArrivesWhileWritingInOverlay: the strip says so without taking focus, and shows the question", () => {
    const { rerenderWith } = mount();
    editWithCaret();
    act(() => editorView().focus());

    rerenderWith({ dialogQueue: [{ type: "extension_ui_request", id: "d1", method: "confirm", title: "Proceed?", message: "Really?" }] });

    expect(screen.getByRole("status")).toHaveTextContent("π needs you — a question is waiting");
    expect(editorElement()!.contains(document.activeElement)).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "conversation ↗" }));
    expect(screen.getByText("Proceed?")).toBeVisible();
  });

  it("PeekingKeepsTheDraft: a look at the latest of the conversation and back to the same editor, focus included", async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    mount();
    editWithCaret();
    act(() => editorView().focus());
    const editor = editorElement();

    fireEvent.click(screen.getByRole("button", { name: "conversation ↗" }));
    expect(editor).not.toBeVisible();
    expect(scrolled).toHaveBeenCalled();
    // A browser drops focus from an element it stops displaying; jsdom does not.
    act(() => (document.activeElement as HTMLElement).blur());

    fireEvent.click(screen.getByRole("button", { name: "← back to draft.md" }));

    expect(editorElement()).toBe(editor);
    expect(editor).toBeVisible();
    await waitFor(() => expect(editor!.contains(document.activeElement)).toBe(true));
    expect(editorText()).toBe("first line\nsecond line edited\n");
    expect(editorSelection().from).toBe(14);
  });

  it("opening the file already shown, from the Files tree during a look at the conversation, shows it again", () => {
    const { api } = mount({ fileTree: { "": [{ name: "notes", type: "directory" }], notes: [{ name: "draft.md", type: "file" }] } });
    // The viewer's own toolbar: shown with the file, hidden during the look.
    const toolbarButton = screen.getByRole("button", { name: "conversation ↗" });
    fireEvent.click(toolbarButton);
    expect(toolbarButton).not.toBeVisible();
    fireEvent.click(sidebarToggle());
    fireEvent.click(screen.getByText("notes").closest("button")!);

    // Same path as the shown file: nothing changes in useAgent's state, so only the
    // open itself can end the look.
    fireEvent.doubleClick(screen.getByRole("button", { name: "draft.md" }));

    expect(api.readFile).toHaveBeenCalledWith("notes/draft.md", undefined, undefined, { orOpen: true });
    expect(toolbarButton).toBeVisible();
    expect(screen.queryByRole("button", { name: "← back to draft.md" })).toBeNull();
  });

  it("DismissingTheBarForgetsTheFiles: the file is closed from a look at the conversation without going back to it", () => {
    const { api } = mount();
    fireEvent.click(screen.getByRole("button", { name: "conversation ↗" }));

    fireEvent.click(screen.getByRole("button", { name: "Close the file and stay in the conversation" }));

    expect(api.closeFilePreview).toHaveBeenCalledTimes(1);
    expect(api.readFile).not.toHaveBeenCalled();
  });

  it("DismissingOverUnsavedEditsAsks: declined, the file and its edits stay, and so does the bar", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const { api } = mount();
    editWithCaret();
    fireEvent.click(screen.getByRole("button", { name: "conversation ↗" }));

    fireEvent.click(screen.getByRole("button", { name: "Close the file and stay in the conversation" }));

    expect(confirm).toHaveBeenCalledWith("Discard unsaved changes?");
    expect(api.closeFilePreview).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "← back to draft.md" })).toBeInTheDocument();
    confirm.mockRestore();
  });

  it("DismissingTheBarForgetsTheFiles: with several tabs open, all close at once and none is shown in their place", () => {
    const loaded = (path: string) => ({ status: "loaded", path, content: `content of ${path}\n`, size: 20, mtimeMs: 2 });
    const tabsState = (paths: string[], shown: string | null) => ({
      openTabs: paths,
      tabFiles: Object.fromEntries(paths.map((path) => [path, loaded(path)])),
      openFile: shown === null ? null : loaded(shown),
    });
    const { api, rerenderWith } = mount(tabsState(["a.md", "b.md"], "b.md"));
    fireEvent.click(screen.getByRole("button", { name: "conversation ↗" }));

    fireEvent.click(screen.getByRole("button", { name: "Close the 2 open files and stay in the conversation" }));
    expect(api.closeFilePreview).toHaveBeenCalledTimes(1);
    // One close for all of them: no tab is closed alone, which would show its neighbour.
    expect(api.closeTab).not.toHaveBeenCalled();

    // useAgent drops every tab; no strip, no viewer, and nothing read back.
    const after = rerenderWith(tabsState([], null));
    expect(screen.queryByRole("button", { name: /^← back to / })).toBeNull();
    expect(after.readFile).not.toHaveBeenCalled();
  });

  it("a look at the conversation puts the next keystrokes in the composer", async () => {
    mount();
    editWithCaret();
    act(() => editorView().focus());

    fireEvent.click(screen.getByRole("button", { name: "conversation ↗" }));

    await waitFor(() => expect(document.activeElement).toBe(composer()));
  });

  it("goes from a look at the conversation straight to the file beside it, back in the editor", async () => {
    mount();
    editWithCaret();
    act(() => editorView().focus());
    const editor = editorElement();

    fireEvent.click(screen.getByRole("button", { name: "conversation ↗" }));
    act(() => (document.activeElement as HTMLElement).blur());
    fireEvent.click(screen.getByRole("button", { name: "◫ beside chat" }));

    expect(overChat()).toBeInTheDocument();
    expect(editorElement()).toBe(editor);
    await waitFor(() => expect(editor!.contains(document.activeElement)).toBe(true));
    expect(editorSelection().from).toBe(14);
  });

  it("the look's bar leaves focus where it is when pressed", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "conversation ↗" }));
    expect(fireEvent.mouseDown(screen.getByRole("button", { name: "← back to draft.md" }))).toBe(false);
    expect(fireEvent.mouseDown(besideChat()!)).toBe(false);
  });

  it("measures the work area once it mounts after an early return (token gate)", () => {
    const { rerenderWith } = mount({ authRequired: true });
    expect(document.querySelector("[data-work-area]")).toBeNull();

    rerenderWith({ authRequired: false });

    expect(besideChat()).toBeInTheDocument();
  });

  it("never lets a saved pane width squeeze the conversation below its minimum", () => {
    localStorage.setItem(VIEWER_PANE_WIDTH.storageKey, "1500");
    mount();
    fireEvent.click(besideChat()!);
    const columns = (document.querySelector("[data-work-area]") as HTMLElement).style.gridTemplateColumns;
    expect(columns).toContain(`calc(100% - ${CONVERSATION_MIN_WIDTH}px)`);
  });

  it("an Escape meant for the conversation does not close the viewer", () => {
    const { api } = mount();
    fireEvent.keyDown(composer(), { key: "Escape" });
    expect(api.closeFilePreview).not.toHaveBeenCalled();

    fireEvent.click(besideChat()!);
    fireEvent.keyDown(composer(), { key: "Escape" });
    fireEvent.keyDown(document.querySelector("main")!, { key: "Escape" });
    expect(api.closeFilePreview).not.toHaveBeenCalled();
  });

  it("Cmd/Ctrl+F from the Files tree still finds in the file on screen", () => {
    mount({ fileTree: { "": [{ name: "notes", type: "directory" }] } });
    fireEvent.click(sidebarToggle());
    const row = screen.getByText("notes").closest("button")!;
    fireEvent.keyDown(row, { key: "f", ctrlKey: true });
    expect(screen.getByRole("textbox", { name: "Find" })).toBeInTheDocument();
  });

  it("an Escape with nothing focused still closes the viewer over the chat", () => {
    const { api } = mount();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(api.closeTab).toHaveBeenCalledWith("notes/draft.md");
  });

  it("a reply sent while looking at the conversation keeps focus in the composer", async () => {
    mount();
    editWithCaret();
    act(() => editorView().focus());
    fireEvent.click(screen.getByRole("button", { name: "conversation ↗" }));
    await waitFor(() => expect(document.activeElement).toBe(composer()));

    fireEvent.change(composer(), { target: { value: "thanks" } });
    fireEvent.keyDown(composer(), { key: "Enter" });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(document.activeElement).toBe(composer());
  });

  it("offers no way beside the chat from a look at the conversation when there is no room", () => {
    workAreaWidth = 600;
    mount();
    editWithCaret();
    fireEvent.click(screen.getByRole("button", { name: "conversation ↗" }));
    expect(screen.getByRole("button", { name: "← back to draft.md" })).toBeInTheDocument();
    expect(besideChat()).not.toBeInTheDocument();
  });

  it("save leaves focus in the editor when pressed", () => {
    mount();
    editWithCaret();
    expect(fireEvent.mouseDown(screen.getByRole("button", { name: "save" }))).toBe(false);
  });

  it("in a widget below md, opening a file from the Files drawer closes the drawer", () => {
    const realMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: query.includes("max-width: 767px"), media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    try {
      embedded({ openFile: null, fileTree: { "": [{ name: "readme.md", type: "file" }] } });
      fireEvent.click(sidebarToggle());
      expect(screen.getByRole("button", { name: "readme.md" })).toBeVisible();

      fireEvent.click(screen.getByRole("button", { name: "readme.md" }));

      expect(screen.queryByRole("button", { name: "readme.md" })).toBeNull();
    } finally {
      window.matchMedia = realMatchMedia;
    }
  });

  it("layout and peek controls leave focus in the editor when pressed", () => {
    mount();
    editWithCaret();
    // fireEvent returns false when the handler prevented the default: the press moves no focus.
    expect(fireEvent.mouseDown(screen.getByRole("button", { name: "conversation ↗" }))).toBe(false);
    expect(fireEvent.mouseDown(besideChat()!)).toBe(false);
    fireEvent.click(besideChat()!);
    expect(fireEvent.mouseDown(overChat()!)).toBe(false);
  });

  it("reports a failed turn on the strip instead of a silent empty reply", () => {
    mount({ items: [{ kind: "user", text: "go" }, { kind: "assistant", blocks: [], errorMessage: "429 Rate limit exceeded" }] });
    expect(screen.getByRole("status")).toHaveTextContent("π hit an error");
    // The detail is shown beside the live region, not announced token by token.
    const strip = screen.getByRole("status").parentElement!;
    expect(within(strip).getByText("429 Rate limit exceeded")).toBeVisible();
    expect(screen.getByRole("status")).not.toHaveTextContent("429");
  });

  it("HeaderAboveTheFilesSidebar: the header is above the row holding the sidebar, not beside it", () => {
    mount({ fileTree: { "": [] } });
    fireEvent.click(sidebarToggle());
    const header = document.querySelector("header")!;
    const workArea = document.querySelector("[data-work-area]")!;
    const row = workArea.parentElement!;
    expect(row.contains(header)).toBe(false);
    expect(header.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(row.querySelector('[aria-label="Resize Files sidebar"], aside, nav') ?? row.firstElementChild).not.toBeNull();
  });
});

describe("App — attention outside the window", () => {
  let visibility: DocumentVisibilityState = "visible";
  const realVisibility = Object.getOwnPropertyDescriptor(Document.prototype, "visibilityState");

  beforeEach(() => {
    visibility = "visible";
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  });
  afterEach(() => {
    Reflect.deleteProperty(document, "visibilityState");
    if (realVisibility) Object.defineProperty(Document.prototype, "visibilityState", realVisibility);
  });

  function setVisibility(next: DocumentVisibilityState) {
    visibility = next;
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
  }

  function mount(overrides: Record<string, unknown> = {}) {
    mockUseAgent.mockReturnValue(agentApi(agentState(overrides)));
    const view = render(<App />);
    const rerenderWith = (more: Record<string, unknown>) => {
      mockUseAgent.mockReturnValue(agentApi(agentState({ ...overrides, ...more })));
      view.rerender(<App />);
    };
    return { rerenderWith };
  }

  const question = [{ type: "extension_ui_request", id: "d1", method: "confirm", title: "Proceed?", message: "Really?" }];

  it("AQuestionWhileAway and TheMarkGoesWhenTheUserIsBack", () => {
    const { rerenderWith } = mount();
    const plain = document.title;
    setVisibility("hidden");
    rerenderWith({ dialogQueue: question });
    expect(document.title).toBe(`❗ ${plain}`);

    setVisibility("visible");
    expect(document.title).toBe(plain);
  });

  it("AReplyFinishedWhileAway", () => {
    const { rerenderWith } = mount({ isStreaming: true });
    const plain = document.title;
    setVisibility("hidden");
    rerenderWith({ isStreaming: false });
    expect(document.title).toBe(`✓ ${plain}`);

    setVisibility("visible");
    expect(document.title).toBe(plain);
  });

  it("an embedded widget never touches the host page's title", () => {
    document.title = "Host page";
    mockUseAgent.mockReturnValue(agentApi(agentState({ dialogQueue: question, brandingReady: true })));
    setVisibility("hidden");
    render(<App rootElement={document.createElement("div")} />);
    expect(document.title).toBe("Host page");
  });

  it("leaves the title alone while the user is looking", () => {
    const { rerenderWith } = mount({ isStreaming: true });
    const plain = document.title;
    rerenderWith({ isStreaming: false, dialogQueue: question });
    expect(document.title).toBe(plain);
  });
});

describe("App — phone layout", () => {
  const realMatchMedia = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = ((query: string) => ({ matches: query.includes("max-width: 767px"), media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    window.matchMedia = realMatchMedia;
  });

  function phone(overrides: Record<string, unknown> = {}) {
    const api = agentApi(agentState({ workspace: workspace("/srv/alpha"), workspaces: [workspace("/srv/alpha"), workspace("/srv/beta")], ...overrides }));
    mockUseAgent.mockReturnValue(api);
    return { api, ...render(<App />) };
  }
  const actions = () => {
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    return within(screen.getByRole("dialog", { name: "Actions" }));
  };

  // openlore: scenario=APinnedProjectOffersNoSwitch spec=phone-layout
  it("APinnedProjectOffersNoSwitch: names the project, and is not a control", () => {
    phone({ workspaceLocked: true });
    const header = within(screen.getByRole("banner"));
    expect(header.getByText("alpha")).toBeInTheDocument();
    expect(header.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(["More actions"]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the changed files on screen when a phone showing them becomes a wide window, plan or not", () => {
    let narrow = true;
    const listeners = new Set<() => void>();
    window.matchMedia = ((query: string) => ({
      get matches() {
        return narrow && query.includes("max-width: 767px");
      },
      media: query,
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    })) as unknown as typeof window.matchMedia;
    phone({ workPlan: null });
    fireEvent.click(within(screen.getByRole("navigation", { name: "Primary" })).getByRole("button", { name: "Plan" }));
    expect(screen.getByRole("complementary", { name: "Work Plan" })).toBeInTheDocument();
    narrow = false;
    act(() => listeners.forEach((listener) => listener()));
    expect(screen.queryByRole("navigation", { name: "Primary" })).toBeNull();
    expect(screen.getByRole("complementary", { name: "Work Plan" })).toBeInTheDocument();
  });

  it("offers the projects from the header where the deployment allows it", () => {
    const { api } = phone();
    fireEvent.click(within(screen.getByRole("banner")).getByRole("button", { name: /alpha/ }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Projects" })).getByText("beta"));
    expect(api.switchWorkspace).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // openlore: scenario=AbsentActionsStayAbsent spec=phone-layout
  it("AbsentActionsStayAbsent: no commits without git, no theme where the deployment hides it", () => {
    const { unmount } = phone({ gitAvailable: false, branding: { title: "pi", allowThemeToggle: false } });
    let sheet = actions();
    expect(sheet.getByRole("button", { name: "Open settings" })).toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: /commits/ })).toBeNull();
    expect(sheet.queryByRole("button", { name: /theme/ })).toBeNull();
    unmount();
    phone({ gitAvailable: true, branding: { title: "pi", allowThemeToggle: true } });
    sheet = actions();
    expect(sheet.getByRole("button", { name: /Change the theme/ })).toBeInTheDocument();
    expect(sheet.getByRole("button", { name: /Browse commits/ })).toBeInTheDocument();
  });

  // openlore: scenario=TerminalOnlyWhenEnabled spec=phone-layout
  it("TerminalOnlyWhenEnabled: no entry in the bar when the server turned it off", () => {
    const { unmount } = phone({ terminal: { enabled: false } });
    const entries = () => within(screen.getByRole("navigation", { name: "Primary" })).getAllByRole("button").map((button) => button.textContent);
    expect(entries()).toEqual(["Chat", "Files", "Sessions", "Plan"]);
    unmount();
    phone({ terminal: { enabled: true } });
    expect(entries()).toEqual(["Chat", "Files", "Sessions", "Plan", "Terminal"]);
  });

  it("names a conversation after its first message, before any session list was loaded", () => {
    const first = { kind: "user" as const, id: 1, text: "Fix the parser" };
    const title = () => within(screen.getByRole("banner")).getByRole("button", { name: /alpha/ }).textContent;
    const { unmount } = phone({ items: [first], sessions: null, sessionName: undefined, olderHistory: null });
    expect(title()).toContain("Fix the parser");
    unmount();
    // The first message shown is not the conversation's first: it must not be passed for it.
    phone({ items: [first], sessions: null, sessionName: undefined, olderHistory: { remaining: 10, have: 0, loading: false, error: null } });
    expect(title()).not.toContain("Fix the parser");
    expect(title()).not.toContain("New session");
  });

  it("opens the shell's lock in a sheet, with what was checked, asking for the rules once", () => {
    const { api } = phone({
      confinement: { bash: { state: "verified", runner: "landstrip", checkedAt: "2026-11-30T10:00:00Z", refused: ["beside-root"], notChecked: [] } },
      sandboxGrants: { pending: [], active: { hosts: ["example.com"], directories: [] } },
      sandboxRules: null,
    });
    fireEvent.click(screen.getByTestId("sandbox-rules-toggle"));
    const sheet = within(screen.getByRole("dialog", { name: "The agent's shell" }));
    expect(sheet.getByTestId("confinement-details")).toHaveTextContent(/confined by landstrip.*read a file beside the root.*host example\.com/);
    expect(api.getSandboxRules).toHaveBeenCalledTimes(1);
    fireEvent.click(sheet.getByRole("button", { name: "Close The agent's shell" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("leads from the actions to each page, and back to the actions", () => {
    const { api } = phone({ gitAvailable: true, gitStatus: { repos: [{ repo: "", branch: "main", ahead: 2, behind: 0 }], files: {} }, statuses: { tests: "12 passed" } });
    const names = { "Go back to an earlier point": /earlier point/, "Choose what is shown": /Choose what is shown/, Theme: /Change the theme/, Commits: /Browse commits/ };
    const sheet = actions();
    expect(sheet.getByRole("list", { name: "Extension statuses" })).toHaveTextContent("12 passed");
    expect(sheet.getByRole("button", { name: /Browse commits/ })).toHaveTextContent("main");
    for (const [title, action] of Object.entries(names)) {
      fireEvent.click(within(screen.getByRole("dialog", { name: "Actions" })).getByRole("button", { name: action }));
      expect(screen.getByRole("dialog", { name: title })).toBeInTheDocument();
      expect(screen.queryByRole("dialog", { name: "Actions" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
    }
    expect(api.listTree).toHaveBeenCalled();
    expect(api.fetchGitLog).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Change the theme/ }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Theme" })).getByText("Dark"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(setTheme).toHaveBeenCalledWith("dark");
  });

  it("closes the actions once one is taken", () => {
    const { api } = phone();
    const sheet = actions();
    fireEvent.click(sheet.getByRole("button", { name: /Start a new session/ }));
    expect(api.newSession).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows the plan's progress and how many other projects need the user", () => {
    const task = (id: string, status: string) => ({ id, title: id, status, acceptanceCriteria: [], evidence: [], resources: [], dependencies: [] });
    phone({
      workspace: { ...workspace("/srv/alpha"), activity: "ready-for-review" },
      workspaces: [workspace("/srv/alpha"), { ...workspace("/srv/beta"), needsAttention: true }],
      workPlan: { id: "p", objective: "Ship", tasks: [task("a", "done"), task("b", "todo")] },
    });
    expect(screen.getByRole("button", { name: "Plan, 1 of 2 done, ready for review" })).toHaveTextContent("1/2");
    expect(screen.getByRole("banner")).toHaveTextContent("1 other project needs you");
  });

  it("shows a shell without grants, and asks for no rules it already holds", () => {
    const { api } = phone({
      confinement: { bash: { state: "verified", runner: "landstrip", checkedAt: "2026-11-30T10:00:00Z", refused: ["beside-root"], notChecked: [] } },
      sandboxGrants: { pending: [], active: { hosts: [], directories: [] } },
      sandboxRules: { status: "loaded", rules: [], refusals: [] },
    });
    fireEvent.click(screen.getByTestId("sandbox-rules-toggle"));
    expect(screen.getByTestId("confinement-details")).not.toHaveTextContent("host ");
    expect(api.getSandboxRules).not.toHaveBeenCalled();
  });

  it("says one state, connection first, then what waits for the user, then the turn", () => {
    const question = { type: "extension_ui_request", id: "q", method: "confirm", title: "Sure?", message: "" };
    for (const [overrides, label] of [
      [{}, "Ready"],
      [{ isStreaming: true }, "Working…"],
      [{ isStreaming: true, dialogQueue: [question] }, "Waiting for you"],
      [{ isStreaming: true, dialogQueue: [question], connected: false }, "Not connected"],
    ] as const) {
      const { unmount } = phone(overrides);
      expect(screen.getByRole("status", { name: "Agent" })).toHaveTextContent(label);
      unmount();
    }
  });
});

// ---------------------------------------------------------------------------
// Consecutive steps folded into one row (conversation-steps).
// ---------------------------------------------------------------------------
describe("App — a turn", () => {
  const show = (items: ChatItem[], overrides: Record<string, unknown> = {}) => {
    mockUseAgent.mockReturnValue(agentApi(agentState({ items, ...overrides })));
    return <App />;
  };
  const wrote = (id: string, toolName: string, args: unknown): ChatItem => ({ kind: "tool", toolCallId: id, toolName, args, output: "" });

  beforeEach(() => {
    localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
  });

  // openlore: scenario=TheTimeRuns spec=conversation-turns
  it("TheTimeRuns: each second, unannounced, and nothing under a second", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const { rerender } = render(show([{ kind: "user", text: "go" }], { isStreaming: true, turnStartedAt: 999_500 }));
      expect(screen.queryByTestId("turn-time")).not.toBeInTheDocument();
      act(() => void vi.advanceTimersByTime(1_000));
      expect(screen.getByTestId("turn-time")).toHaveTextContent(/^1s$/);
      act(() => void vi.advanceTimersByTime(65_000));
      expect(screen.getByTestId("turn-time")).toHaveTextContent(/^1m 06s$/);
      expect(screen.getByTestId("turn-time")).toHaveAttribute("aria-hidden", "true");
      rerender(show([{ kind: "user", text: "go" }], { isStreaming: false, turnStartedAt: null }));
      expect(screen.queryByTestId("turn-time")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  // openlore: scenario=ReasoningsStartUnfolded spec=conversation-turns
  it("ReasoningsStartUnfolded: chosen in the menu", () => {
    localStorage.setItem("pi-outpost:each-step", "1");
    render(show([{ kind: "assistant", blocks: [{ type: "thinking", text: "first idea\n\nsecond idea" }] }]));
    expect(screen.getByText("first idea")).toBeInTheDocument();
  });

  // openlore: scenario=CommandsAreMentioned spec=conversation-turns
  // openlore: scenario=AFileOutsideTheProject spec=conversation-turns
  it("CommandsAreMentioned, AFileOutsideTheProject: said in the list", () => {
    render(show([wrote("a", "write", { path: "a.md", content: "" }), wrote("b", "write", { path: "../b.md", content: "" }), wrote("c", "bash", { command: "x" })]));
    const files = within(screen.getByTestId("turn-files"));
    expect(files.queryByText(/Other files may have changed/)).not.toBeInTheDocument();
    fireEvent.click(files.getByRole("button", { name: /2 files written/ }));
    expect(files.getByText(/Other files may have changed/)).toBeInTheDocument();
    expect(files.getByRole("button", { name: "a.md" })).toBeInTheDocument();
    expect(files.getByText("../b.md")).toBeInTheDocument();
    expect(files.queryByRole("button", { name: /b\.md$/ })).not.toBeInTheDocument();
  });
});

describe("App — folded steps", () => {
  const PNG = { data: "iVBORw0KGgo=", mimeType: "image/png" };
  const call = (id: string, toolName: string, extra: Record<string, unknown> = {}): ChatItem =>
    ({ kind: "tool", toolCallId: id, toolName, args: { path: `${id}.ts` }, output: `output of ${id}`, ...extra }) as ChatItem;
  const say = (text: string): ChatItem => ({ kind: "assistant", blocks: [{ type: "text", text }] });
  const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2 };

  const show = (items: ChatItem[], overrides: Record<string, unknown> = {}) => {
    mockUseAgent.mockReturnValue(agentApi(agentState({ items, ...overrides })));
    return <App />;
  };
  const row = () => screen.getByTestId("steps-row");
  const card = (id: string) => screen.getByText(`${id}.ts`);
  const work = [call("one", "read"), call("two", "read"), call("three", "grep", { isError: true })];

  beforeEach(() => {
    localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
  });

  // openlore: scenario=StepsShareOneRow spec=conversation-steps
  // openlore: scenario=AFailureIsCounted spec=conversation-steps
  it("StepsShareOneRow, AFailureIsCounted: one row says how many, which and what failed", () => {
    render(show([...work, say("the answer")]));
    expect(row()).toHaveTextContent(/3 steps.*read ×2, grep.*1 failed/);
    for (const id of ["one", "two", "three"]) expect(card(id)).not.toBeVisible();
    expect(screen.getByText("the answer")).toBeVisible();
  });

  // openlore: scenario=TheRowSaysHowLong spec=conversation-steps
  it("TheRowSaysHowLong: from the first request to the last result, by the host's times", () => {
    const at = (startedAt: number, endedAt: number) => ({ startedAt: 1_800_000_000_000 + startedAt, endedAt: 1_800_000_000_000 + endedAt });
    // The second and third calls ran together: their times overlap and are not added up.
    const timed = [call("one", "read", at(0, 2_000)), call("two", "read", at(40_000, 107_900)), call("three", "grep", at(40_000, 50_000))];
    const { rerender } = render(show(timed));
    expect(row()).toHaveTextContent(/^3 steps1m 47sread ×2, grep/);

    rerender(show([...timed, call("four", "read")]));
    expect(row()).toHaveTextContent(/^4 stepsread/);
    rerender(show([call("one", "read", at(0, 200)), call("two", "read", at(300, 900))]));
    expect(row()).toHaveTextContent(/^2 stepsread/);
  });

  // openlore: scenario=UnfoldAndFold spec=conversation-steps
  it("UnfoldAndFold: the row shows the cards in place, keeps their state, and hides them again", () => {
    render(show([...work, say("the answer")]));
    expect(row()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(row());
    expect(row()).toHaveAttribute("aria-expanded", "true");
    for (const id of ["one", "two", "three"]) expect(card(id)).toBeVisible();
    fireEvent.click(card("one"));
    expect(screen.getByText("output of one")).toBeVisible();

    fireEvent.click(row());
    expect(row()).toHaveAttribute("aria-expanded", "false");
    expect(card("one")).not.toBeVisible();
    fireEvent.click(row());
    expect(screen.getByText("output of one")).toBeVisible();
  });

  // openlore: scenario=AResultIsNotFolded spec=conversation-steps
  it("AResultIsNotFolded: a picture and an edit stay in sight", () => {
    render(
      show([
        ...work,
        call("shot", "browser", { images: [PNG] }),
        call("change", "edit", { args: { path: "change.ts", edits: [{ oldText: "before", newText: "after" }] } }),
        say("the answer"),
      ]),
    );
    expect(row()).toHaveTextContent(/^3 steps/);
    expect(card("one")).not.toBeVisible();
    expect(screen.getByRole("img", { name: "browser image 1" })).toBeVisible();
    expect(screen.getByText(/after/)).toBeVisible();
  });

  // openlore: scenario=ARunningCallIsShown spec=conversation-steps
  it("ARunningCallIsShown: counted in the row, on its own card once it lasts, then back in the row", () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(show([...work, call("live", "bash", { running: true, output: "" })], { isStreaming: true }));
      expect(row()).toHaveTextContent(/^4 steps/);
      expect(card("live")).not.toBeVisible();
      act(() => void vi.advanceTimersByTime(2_000));
      expect(row()).toHaveTextContent(/^3 steps/);
      expect(card("live")).toBeVisible();

      rerender(show([...work, call("live", "bash")], { isStreaming: true }));
      expect(card("live")).toBeVisible();
      act(() => void vi.advanceTimersByTime(2_000));
      expect(row()).toHaveTextContent(/^4 steps/);
      expect(card("live")).not.toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  // openlore: scenario=AnOpenedCallIsKept spec=conversation-steps
  it("AnOpenedCallIsKept: a card opened while it ran does not fold under its reader", () => {
    vi.useFakeTimers();
    const { rerender } = render(show([...work, call("live", "bash", { running: true })], { isStreaming: true }));
    act(() => void vi.advanceTimersByTime(2_000));
    vi.useRealTimers();
    fireEvent.click(card("live"));
    expect(screen.getByText("output of live")).toBeVisible();

    rerender(show([...work, call("live", "bash")], { isStreaming: true }));
    expect(screen.getByText("output of live")).toBeVisible();
    expect(row()).toHaveTextContent(/^3 steps/);
  });

  it("AnOpenedCallIsKept: nor does one opened when it was the only step", () => {
    const { rerender } = render(show([call("first", "read")]));
    fireEvent.click(card("first"));
    rerender(show([call("first", "read"), ...work], { isStreaming: true }));
    expect(screen.getByText("output of first")).toBeVisible();
    expect(row()).toHaveTextContent(/^3 steps/);
  });

  it("keeps a row open when older messages give it another first call", () => {
    const { rerender } = render(show(work));
    fireEvent.click(row());
    rerender(show([call("older", "read"), ...work]));
    expect(row()).toHaveTextContent(/^4 steps/);
    expect(row()).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(row());
    expect(card("one")).not.toBeVisible();
  });

  // openlore: scenario=AJumpUnfoldsTheRow spec=conversation-steps
  it("AJumpUnfoldsTheRow: the analysis panel lands on a folded call", () => {
    render(show([{ kind: "user", text: "go" }, { kind: "assistant", blocks: [], usage }, ...work, { ...say("the answer"), usage } as ChatItem]));
    expect(card("three")).not.toBeVisible();
    fireEvent.click(screen.getByTitle(/turns? ·/));
    const panel = screen.getByRole("complementary", { name: "Session analysis" });
    fireEvent.click(within(panel).getAllByRole("button", { name: /grep/ })[0]!);
    expect(row()).toHaveAttribute("aria-expanded", "true");
    const target = document.querySelector('[data-item-index="4"]')!;
    expect(target).toBeVisible();
    expect(target.className).toMatch(/ring-2/);
  });

  it("AJumpUnfoldsTheRow: also when the jump is what shows the tool calls again", () => {
    localStorage.setItem("pi-outpost:hide-tools", "1");
    render(show([{ kind: "user", text: "go" }, { kind: "assistant", blocks: [], usage }, ...work, { ...say("the answer"), usage } as ChatItem]));
    expect(screen.queryByTestId("steps-row")).toBeNull();
    fireEvent.click(screen.getByTitle(/turns? ·/));
    const panel = screen.getByRole("complementary", { name: "Session analysis" });
    fireEvent.click(within(panel).getAllByRole("button", { name: /grep/ })[0]!);
    expect(row()).toHaveAttribute("aria-expanded", "true");
    expect(document.querySelector('[data-item-index="4"]')).toBeVisible();
  });

  // openlore: scenario=EveryStepUnfolded spec=conversation-steps
  it("EveryStepUnfolded: chosen in the menu, kept across a reload, and not counted as hidden", () => {
    const first = render(show([...work, say("the answer")]));
    fireEvent.click(screen.getByRole("button", { name: /^More actions/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Choose what is shown/ }));
    expect(screen.getByRole("menuitemcheckbox", { name: "Steps and reasoning unfolded" })).toHaveAttribute("aria-checked", "false");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Steps and reasoning unfolded" }));
    expect(screen.queryByTestId("steps-row")).toBeNull();
    first.unmount();

    render(show([...work, say("the answer")]));
    expect(screen.queryByTestId("steps-row")).toBeNull();
    expect(card("one")).toBeVisible();
    expect(screen.getByRole("button", { name: /^More actions/ })).not.toHaveTextContent(/hidden/);
  });
});
