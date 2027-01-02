import { Fragment, forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { UpdateNotice } from "./components/UpdateNotice";
import { ChangesNotice } from "./components/ChangesNotice";
import { ReplyConformanceContext } from "./components/ReplyStructuredExchange";
import { StructuredAppearanceContext } from "./presentations/structuredAppearance";
import { DrawioFilesContext, type DrawioFiles } from "./components/drawioFiles";
import { workspaceKey } from "./util/workspaceKey";
import type { Theme, WireImage } from "@pi-outpost/shared";
import { AssistantMessage } from "./components/AssistantMessage";
import { CompactionBoundary } from "./components/CompactionBoundary";
import { CustomMessageCard } from "./components/CustomMessageCard";
import { BashExecutionCard } from "./components/BashExecutionCard";
import { OlderMessages } from "./components/OlderMessages";
import { SessionAnalysisPanel } from "./components/SessionAnalysis";
import { ThemeContext } from "./theme/ThemeContext";
import { useConversationJump } from "./useConversationJump";
import {
  persistConversationFilter,
  readConversationFilters,
  type ConversationFilterKind,
  type ConversationFilters,
} from "./conversationFilters";
import { analyzeSession } from "./util/sessionAnalysis";
import { sessionUsage } from "./util/sessionUsage";
import { repoForPath } from "./util/gitRepos";
import { elapsed, SubAgentPanel, SubAgentStrip, useNow } from "./components/SubAgents";
import { FileVersionsDialog } from "./components/FileVersionsDialog";
import { StepsRow } from "./components/StepsRow";
import { ToolCard } from "./components/ToolCard";
import { groupSteps, type StepGroups } from "./util/stepGroups";
import { turnFiles } from "./util/turnFiles";
import { TurnFilesRow } from "./components/TurnFilesRow";
import { useSlowSteps } from "./useSlowSteps";
import { ExtensionAppContext } from "./components/ExtensionAppContext";
import { createActionDispatch } from "./presentations/actions";
import { UserMessage } from "./components/UserMessage";
import { SendQueueNow } from "./components/SendQueueNow";
import { useTheme } from "./theme/useTheme";
import { rawFileWorkspace } from "./util/workspacePath";
import { downloadEntries, versionUrl } from "./util/download";
import {
  addPathAttachment,
  type Attachment,
  filesToAttachments,
  needsUpload,
  removeAttachment,
} from "./attachments";
import { uploadLimit } from "./uploads";
import { Composer } from "./components/Composer";
import { ConversationMap, mapMarks } from "./components/ConversationMap";
import { ExtensionDialog } from "./components/ExtensionDialog";
import { BrowserPanel, BrowserStrip } from "./components/BrowserPanel";
import { SandboxGrantDialog } from "./components/SandboxGrantDialog";
import { SandboxGrantNotices } from "./components/SandboxGrantNotices";
import { ExtensionApprovalDialog } from "./components/ExtensionApprovalDialog";
import { ShellUnavailableDialog, shellNoticeKey, shellNoticeSeen } from "./components/ShellUnavailableDialog";
import { ExtensionNotifications } from "./components/ExtensionNotifications";
import { ExtensionWidgets } from "./components/ExtensionWidgets";
import { FileViewer } from "./components/FileViewer";
import { GitCommitView } from "./components/GitCommitView";
import { GitFileHistory } from "./components/GitFileHistory";
import { Header, SessionList, type HeaderProps } from "./components/Header";
import { useWorkspaceNotifications } from "./useWorkspaceNotifications";
import { ServerPathPicker } from "./components/ServerPathPicker";
import { ModelBar } from "./components/ModelBar";
import { Onboarding } from "./components/Onboarding";
import { Sidebar } from "./components/Sidebar";
import { TokenGate } from "./components/TokenGate";
import { ConnectPhone } from "./components/ConnectPhone";
import { WorkPlanPanel } from "./components/WorkPlanPanel";
import { NotificationOffer } from "./components/NotificationOffer";
import { TerminalPanel } from "./components/TerminalPanel";
import { useAgent } from "./useAgent";
import { useViewport } from "./useViewport";
import { useKeyboardFrame } from "./useKeyboardFrame";
import { useProjectLeft } from "./useProjectLeft";
import { useFieldInView, usePageStill } from "./usePageStill";
import { usePressedControl } from "./pressedControl";
import { createLayerStack, PhoneLayersContext, useLayerOf } from "./phoneLayers";
import { phoneAgentState, PhoneHeader, PhoneNav, PhoneSheets, PhoneStateAnnouncer, type PhoneSheet, type PhoneSurface } from "./components/PhoneShell";
import { SandboxRulesSheet } from "./components/SandboxRulesSheet";
import { Sheet } from "./components/Sheet";
import { Icon } from "./components/Icon";
import { EditorView } from "@codemirror/view";
import { agentStatus } from "./agentStatus";
import { ViewerTabs } from "./components/ViewerTabs";
import { keepFocus } from "./components/AgentStatusStrip";
import { PanelResizeHandle, useResizablePanelWidth } from "./components/PanelResizeHandle";
import { canShowViewerBeside, CONVERSATION_MIN_WIDTH, readViewerLayout, VIEWER_PANE_WIDTH, writeViewerLayout, type ViewerLayout } from "./util/panelWidth";

export interface AppHandle {
  setTheme(theme: Theme): void;
}

interface AppProps {
  /** pi-outpost backend origin (e.g. "https://api.example.com"); "" (default) = same origin as this page. */
  serverUrl?: string;
  /**
   * Element `data-theme`/`--accent` are applied to. Defaults to
   * `document.documentElement` (the standalone app). Passing one also skips the
   * `document.title` mutation below — both would otherwise leak onto the host
   * page when mounted inside a Shadow DOM (see `embed/src/mount.tsx`).
   */
  rootElement?: HTMLElement;
  /** Overrides branding.defaultTheme (avoids a flash of the wrong theme before branding loads). */
  initialTheme?: Theme;
  /** Auth token for servers with `server.token` set (embed hosts supply it programmatically). */
  token?: string;
  /**
   * Project this widget binds to, by its root path. Defaults to the server's
   * default project; a root the server does not have open falls back to it too.
   * Embedding hosts choose the project — the widget never offers to change it.
   */
  workspace?: string;
}

/**
 * How close to the end counts as "at the bottom", in pixels.
 *
 * One number, two readers: the effect that follows streamed content, and the
 * return-to-latest control's visibility. A second literal would let the button
 * claim the reader is away while the transcript keeps scrolling under them.
 */
const NEAR_BOTTOM_PX = 120;

/** The sent or queued message being edited in this conversation, if the reader is in it. */
const promptEditor = (main: HTMLElement) => main.querySelector<HTMLElement>("[data-prompt-editor]:focus-within");

/**
 * The agent is working. Drawn at the end of the conversation, so it holds for the
 * whole turn rather than only until the first thing the agent produces.
 */
/**
 * Focus a CodeMirror editor with its own selection. A plain DOM focus lets it read
 * the browser's selection instead — still in the composer — and the caret jumps
 * to the start of the document.
 */
function focusEditor(content: HTMLElement) {
  if (!content.isConnected) return;
  const view = EditorView.findFromDOM(content);
  if (view) view.focus();
  else content.focus();
}

/**
 * One tab's viewer. A hidden tab is skipped by renders that change nothing it shows —
 * otherwise every hidden viewer would re-render, Markdown and all, with each streamed
 * token of the conversation.
 */
const TabPane = memo(
  function TabPane({ path, active, children }: { path: string; active: boolean; file: unknown; children: ReactNode }) {
    return (
      <div data-tab={path} className="absolute inset-0" style={{ display: active ? undefined : "none" }}>
        {children}
      </div>
    );
  },
  (previous, next) => !previous.active && !next.active && previous.file === next.file && previous.path === next.path,
);

/** The time since `since`, each second. Not announced: a reader would hear nothing else. */
function RunningTime({ since }: { since: number }) {
  const lasted = useNow(true) - since;
  return lasted < 1000 ? null : (
    <span aria-hidden data-testid="turn-time" className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
      {elapsed(lasted)}
    </span>
  );
}

function WorkingIndicator({ label, since }: { label: string; since?: number | null }) {
  return (
    <div className="flex justify-end px-4" role="status" aria-live="polite">
      <div className="flex items-center gap-2 py-1">
        <span className="inline-block h-4 w-4 animate-spin rounded-full border-[3px] border-zinc-300 border-t-blue-500 dark:border-zinc-600 dark:border-t-blue-400 motion-reduce:animate-pulse" />
        <span className="text-xs text-zinc-500 dark:text-zinc-400">{label}</span>
        {since != null && <RunningTime since={since} />}
      </div>
    </div>
  );
}

const App = forwardRef<AppHandle, AppProps>(function App({ serverUrl = "", rootElement, initialTheme, token, workspace }, ref) {
  const embedded = rootElement !== undefined;
  const accentTarget = rootElement ?? document.documentElement;
  const {
    state,
    authToken,
    submitToken,
    prompt,
    abort,
    runUserBash,
    abortUserBash,
    cancelPendingPrompt,
    setModel,
    setThinking,
    newSession,
    switchSession,
    deleteSession,
    listSessions,
    renameSession,
    searchSessions,
    clearSessionSearch,
    listTree,
    navigateTree,
    forkSession,
    editPrompt,
    editQueuedPrompt,
    removeQueuedPrompt,
    sendQueueNow,
    prefillComposer,
    extensionApps,
    compact,
    loadOlderItems,
    fetchOlderItems,
    respondToDialog,
    respondToGrant,
    browserFrames,
    browserInput,
    browserGiveBack,
    browserStop,
    answerExtensionQuestion,
    dismissExtensionAllowed,
    getExtensionDecisions,
    withdrawExtensionDecision,
    getSandboxRules,
    setSandboxRule,
    revokeSandboxRule,
    dismissNotification,
    listDirectory,
    refreshFileTree,
    readFile,
    searchContent,
    writeFile,
    createFile,
    createDirectory,
    uploadFile,
    transcribe,
    openNative,
    revealNative,
    renameFile,
    deleteFile,
    moveFile,
    copyFile,
    deleteFiles,
    moveFiles,
    restoreDeleted,
    closeTab: closeTabInAgent,
    closeFilePreview,
    searchFiles,
    completeArguments,
    clearArgumentCompletions,
    clearFileSearch,
    fetchGitDiff,
    clearGitDiff,
    fetchGitLog,
    closeGitLog,
    fetchGitShow,
    clearGitShow,
    fetchGitFileHistory,
    closeGitFileHistory,
    fetchGitFileDiff,
    clearGitFileDiff,
    setCredential,
    startLogin,
    answerLogin,
    cancelLogin,
    dismissLogin,
    logoutProvider,
    setGitHostCredential,
    removeGitHostCredential,
    declareProvider,
    updateConfig,
    suggestAgentResourceClonePath,
    cloneAgentResourceRepository,
    enrollAgentResourceRepository,
    setAgentResourceSkills,
    removeAgentResourceRepository,
    refreshAgentResourceRepositories,
    updateAgentResourceRepository,
    browseServerDirectory,
    closeServerBrowser,
    switchWorkspace,
    dismissGrantNotice,
    openProject,
    closeProject,
    openSideSession,
    checkPiPackages,
    updatePiPackage,
    lookupPiPackage,
    closePiPackageLookup,
    installPiPackage,
    removePiPackage,
    restorePiPackage,
    restartServer,
    restartSession,
    openTerminal,
    sendTerminalInput,
    getTerminalCwd,
    resizeTerminal,
    closeTerminal,
    subscribeTerminal,
    setOutcomeActive,
    refreshOutcome,
    watchSubAgent,
    stopSubAgent,
    fileIo,
    fileVersions,
  } = useAgent(serverUrl, token, embedded, workspace);
  // Paths in the tree and in replies are relative to the project this connection is
  // bound to, so its raw bytes are asked of that project — not of whichever one the
  // server booted with.
  const rawWorkspace = rawFileWorkspace(state.workspace);
  useWorkspaceNotifications(state.workspaces, state.workspace ? workspaceKey(state.workspace) : null, switchWorkspace);
  /**
   * Drop everything a switch must not carry across.
   *
   * Attachments name paths inside the project they were picked in, so following the
   * user to another one would send a file from the wrong sandbox. The scroll
   * position is reset for the same reason the open file is: coming back to a
   * project shows its conversation, not the screen it was left on. The composer
   * draft is the one thing that survives, and it lives in `drafts`.
   */
  // The workspace's key, not its root: a side session is another conversation on the
  // same directory, and switching to it is a switch like any other.
  const boundKey = state.workspace ? workspaceKey(state.workspace) : null;
  useEffect(() => {
    setAttachments([]);
    setPendingUploads([]);
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [boundKey]);
  // A shell the server chose and found it cannot confine here: said once per cause, as a dialog.
  const shellVerdict = state.confinement?.bash;
  const unavailableShell = shellVerdict?.state === "unavailable" ? shellVerdict : undefined;
  const [shellNoticeOpen, setShellNoticeOpen] = useState(false);
  const shellNotice = unavailableShell ? shellNoticeKey(unavailableShell) : undefined;
  useEffect(() => {
    if (shellNotice !== undefined && !shellNoticeSeen(shellNotice)) setShellNoticeOpen(true);
    if (shellNotice === undefined) setShellNoticeOpen(false);
  }, [shellNotice]);
  const viewport = useViewport();
  // One surface at a time, for the standalone interface only: a widget keeps the layout its host
  // page was designed around, however narrow.
  const phone = !embedded && viewport.phone;
  const enterSends = embedded || !viewport.coarse;
  const keyboard = useKeyboardFrame(phone);
  usePageStill(phone);
  usePressedControl(phone);
  useFieldInView(keyboard?.height);
  const [surface, setSurface] = useState<PhoneSurface>("chat");
  // The page of the agent's browser is shown as it opens, except on a phone, where it covers the
  // conversation: there it waits behind a line, and makes way for a question.
  const browserOpen = state.browser !== null;
  const [browserWanted, setBrowserWanted] = useState(!phone);
  useEffect(() => {
    if (browserOpen) setBrowserWanted(!phone);
  }, [browserOpen, phone, boundKey]);
  const [phoneSheet, setPhoneSheet] = useState<PhoneSheet | null>(null);
  // Whether the open file covers the screen: on a phone a file stays open, edits included, without
  // being shown.
  const [phoneFileShown, setPhoneFileShown] = useState(false);
  const [layers] = useState(() => createLayerStack());
  useEffect(() => (phone ? layers.attach() : undefined), [phone, layers]);
  const phoneLayers = phone ? layers : null;
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarMounted, setSidebarMounted] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  // Paths the composer's draft names with `@`: they reference a file as surely as a chip does
  const [draftMentions, setDraftMentions] = useState<string[]>([]);
  // The file viewer sits over the chat or beside the conversation; either way it is one
  // element in one place of the tree, so changing layout never remounts its editor.
  const [viewerLayout, setViewerLayoutState] = useState<ViewerLayout>(readViewerLayout);
  const setViewerLayout = useCallback((layout: ViewerLayout) => {
    setViewerLayoutState(layout);
    writeViewerLayout(layout);
  }, []);
  const viewerPaneWidth = useResizablePanelWidth(VIEWER_PANE_WIDTH);
  // State, not a ref: the grid is not in the first render whenever the app returns
  // early (an embedded widget waiting for its branding, the token gate, onboarding),
  // and the observer must attach when it does mount.
  const [workArea, setWorkArea] = useState<HTMLDivElement | null>(null);
  const [workAreaWidth, setWorkAreaWidth] = useState(0);
  useEffect(() => {
    if (!workArea) return;
    const measure = () => setWorkAreaWidth(workArea.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(workArea);
    return () => observer.disconnect();
  }, [workArea]);
  const viewerCanBeside = canShowViewerBeside(workAreaWidth);
  // Open files, as tabs. useAgent keeps the list and each tab's last content, and
  // carries them through moves, deletions and switches; here each tab keeps a mounted
  // viewer — hidden while inactive — so its draft, undo history, caret and scroll
  // survive a switch, as they survive a layout change.
  const tabs = state.openTabs.flatMap((path) => {
    const file = state.openFile?.path === path && state.openFile.status === "loaded" ? state.openFile : (state.tabFiles[path] ?? (state.openFile?.path === path ? state.openFile : undefined));
    return file ? [file] : [];
  });
  const activeTab = state.openFile?.path ?? null;
  // The preview revision a hidden tab last saw: bumps for the shown file must not
  // reload every hidden image, PDF or page.
  const tabRevisions = useRef<Record<string, number>>({});
  if (activeTab) tabRevisions.current[activeTab] = state.previewRevision;
  const [dirtyTabs, setDirtyTabs] = useState<Record<string, boolean>>({});
  const lastActiveIndex = useRef(0);
  if (activeTab) lastActiveIndex.current = Math.max(0, state.openTabs.indexOf(activeTab));
  // The shown file went away while other tabs remain (deleted, moved out of reach):
  // show the neighbour of where it stood.
  const openTabsKey = state.openTabs.join("\n");
  useEffect(() => {
    if (state.openFile || state.openTabs.length === 0) return;
    const neighbour = state.openTabs[Math.min(lastActiveIndex.current, state.openTabs.length - 1)];
    readFile(neighbour);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.openFile === null, openTabsKey]);
  const setTabDirty = useCallback((path: string, dirty: boolean) => {
    setDirtyTabs((current) => {
      if (current[path] === dirty || (!dirty && !(path in current))) return current;
      return { ...current, [path]: dirty };
    });
  }, []);
  /** Back on a tab being edited, the caret is where it was and keystrokes go there. */
  const focusTabEditor = (path: string) => {
    setTimeout(() => {
      const pane = viewerPaneRef.current;
      const editor = [...(pane?.querySelectorAll<HTMLElement>("[data-tab]") ?? [])]
        .find((element) => element.dataset.tab === path)
        ?.querySelector<HTMLElement>('[data-testid="file-editor"] .cm-content');
      if (editor) focusEditor(editor);
    }, 0);
  };
  /** A save on its way back must land on the tab it was made from: stay until it does. */
  const saving = state.openFile?.status === "loaded" && state.openFile.pendingSave !== undefined;
  const activateTab = (path: string) => {
    if (path === activeTab || saving) return;
    readFile(path);
    focusTabEditor(path);
  };
  /** `confirmed`: the viewer already asked about unsaved edits (its ✕ and Escape do). */
  const closeTab = (path: string, confirmed = false) => {
    if (path === activeTab && saving) return;
    if (!confirmed && dirtyTabs[path] && !window.confirm("Discard unsaved changes?")) return;
    const index = state.openTabs.indexOf(path);
    if (index < 0) return;
    setDirtyTabs((current) => {
      const next = { ...current };
      delete next[path];
      return next;
    });
    const rest = state.openTabs.filter((tab) => tab !== path);
    if (path === activeTab && rest.length > 0) focusTabEditor(rest[Math.min(index, rest.length - 1)]);
    // Closing the shown tab leaves no file shown; the effect above shows its neighbour.
    closeTabInAgent(path);
  };
  const viewerOpen = tabs.length > 0;
  const viewerBeside = !phone && viewerOpen && viewerLayout === "beside" && viewerCanBeside;
  // While the tab is in the background, its title says when the agent needs the user
  // or has finished — the one place a user working in another window still sees.
  const [tabHidden, setTabHidden] = useState(() => typeof document !== "undefined" && document.visibilityState === "hidden");
  const [repliedWhileAway, setRepliedWhileAway] = useState(false);
  useEffect(() => {
    const onVisibility = () => {
      const hidden = document.visibilityState === "hidden";
      setTabHidden(hidden);
      if (!hidden) setRepliedWhileAway(false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  const wasStreaming = useRef(state.isStreaming);
  useEffect(() => {
    if (wasStreaming.current && !state.isStreaming && tabHidden) setRepliedWhileAway(true);
    wasStreaming.current = state.isStreaming;
  }, [state.isStreaming, tabHidden]);
  const needsUserWhileAway = tabHidden && (state.dialogQueue.length > 0 || (state.sandboxGrants?.pending.length ?? 0) > 0);
  const titleMark = needsUserWhileAway ? "❗ " : tabHidden && repliedWhileAway ? "✓ " : "";
  // A look at the conversation from the overlay, without closing the viewer.
  const [conversationPeek, setConversationPeek] = useState(false);
  const viewerPaneRef = useRef<HTMLDivElement>(null);
  // The editor that had focus when the user looked away at the conversation.
  const editorBeforePeek = useRef<HTMLElement | null>(null);
  /** The viewer's editor, when it is what has focus. */
  const focusedViewerEditor = (): HTMLElement | null => {
    // The root node's, not the document's: inside an embedded widget's shadow root
    // the document only sees the host.
    const root = viewerPaneRef.current?.getRootNode() as Document | ShadowRoot | undefined;
    const active = root?.activeElement;
    if (!(active instanceof HTMLElement) || !viewerPaneRef.current?.contains(active)) return null;
    return active.closest<HTMLElement>(".cm-content");
  };
  const openFilePath = state.openFile?.path;
  useEffect(() => setConversationPeek(false), [openFilePath, viewerLayout]);
  /**
   * Open a file because the user asked for it: shown, even when it is the file already
   * open under a look at the conversation — the path does not change then, so the
   * effect above would leave the user on the conversation.
   */
  const openInViewer: typeof readFile = (...args) => {
    setConversationPeek(false);
    setPhoneFileShown(true);
    readFile(...args);
  };
  // The editor focus came from when the user went straight from it to the composer.
  const editorToReturnTo = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!workArea) return;
    let previous: HTMLElement | null = null;
    const onFocusIn = (event: FocusEvent) => {
      // The real target, through any shadow root: an embedded widget's events reach
      // the document retargeted at its host.
      const origin = event.composedPath()[0];
      const target = origin instanceof HTMLElement ? origin : null;
      // Another widget on the same page is none of this one's business.
      if (target && !workArea.contains(target)) {
        editorToReturnTo.current = null;
        previous = null;
        return;
      }
      if (target?.closest("[data-composer-area]")) {
        if (previous && viewerPaneRef.current?.contains(previous) && previous.closest(".cm-content")) {
          editorToReturnTo.current = previous.closest(".cm-content");
        }
      } else if (!(target && viewerPaneRef.current?.contains(target))) {
        editorToReturnTo.current = null;
      }
      previous = target;
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, [workArea]);
  /**
   * Unsent composer text, per workspace (`workspaceKey`): a side session keeps its own.
   *
   * A ref rather than state: it changes on every keystroke and nothing renders
   * from it — only the composer's own remount reads it, when returning to a
   * project.
   */
  /**
   * Which header picker owns the single server-browse listing, or null.
   *
   * One value rather than a flag per control: Settings, the sandbox-root chooser
   * and the project chooser all read the same listing, so two open at once would
   * leave one of them showing a walk the other started, and cancelling either
   * would close the listing the other is still reading.
   */
  const [headerPicker, setHeaderPicker] = useState<"project" | "root" | "settings" | null>(null);
  /**
   * The last path the user touched in the tree, file or directory — what the branch
   * chip names a repository from. Not `openFile`: walking into a project without
   * opening anything is still saying which project you are in, and closing the viewer
   * is not saying you have left it.
   */
  const [treeSelection, setTreeSelection] = useState<string | null>(null);
  const projectPicker = headerPicker === "project";
  const setProjectPicker = (open: boolean) => setHeaderPicker(open ? "project" : null);
  /**
   * What a mounted widget offers for its workspace, from the server's policy.
   *
   * `settings` — the default, and what a server that has never heard of the
   * setting says — keeps the interface embeds have always had: one project, its
   * sandbox root reachable through Settings alone.
   */
  const embedControl =
    state.embedWorkspaceControls === "projects" ? "projects" : state.embedWorkspaceControls === "root" ? "root" : "none";
  const drafts = useRef<Record<string, string>>({});

  // An edit of a queued prompt that cannot land goes back to the composer, after whatever
  // is being typed there rather than over it: the text exists nowhere else.
  const restoreToComposer = (text: string, notice?: string) => {
    const draft = drafts.current[boundKey ?? ""]?.trim();
    const merged = draft ? `${draft}\n\n${text}` : text;
    if (notice) prefillComposer(merged, notice);
    else prefillComposer(merged);
  };
  // An extension app's page proposes text: it joins the draft, and the reader sends it.
  const draftRef = useRef(restoreToComposer);
  draftRef.current = restoreToComposer;
  const extensionAppAccess = useMemo(() => ({ ...extensionApps, draft: (text: string) => draftRef.current(text) }), [extensionApps]);
  // The server refused it: the agent read the prompt first.
  const refusedEdit = state.queuedEditRefused;
  useEffect(() => {
    if (refusedEdit) restoreToComposer(refusedEdit.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per refusal
  }, [refusedEdit?.nonce]);
  // Or it was never sent: the prompt left the queue — read by the agent, removed elsewhere —
  // while its editor was open, and the editor went with it.
  const queuedDrafts = useRef<{ key: string | null; drafts: Map<string, { original: string; draft: string }> }>({ key: null, drafts: new Map() });
  useEffect(() => {
    const held = queuedDrafts.current;
    // Another project: its queue is not this one's, and neither are the drafts.
    if (held.key !== boundKey) {
      queuedDrafts.current = { key: boundKey, drafts: new Map() };
      return;
    }
    const queued = new Set(state.queue.map((prompt) => prompt.id));
    for (const [id, { original, draft }] of held.drafts) {
      if (queued.has(id)) continue;
      held.drafts.delete(id);
      if (draft.trim() && draft.trim() !== original) {
        restoreToComposer(draft.trim(), "The agent read that message before your edit was saved — your edit is in the composer");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the queue or the project changes
  }, [state.queue, boundKey]);
  const trackQueuedDraft = (id: string, original: string) => (draft: string | null) => {
    if (queuedDrafts.current.key !== boundKey) queuedDrafts.current = { key: boundKey, drafts: new Map() };
    if (draft === null) queuedDrafts.current.drafts.delete(id);
    else queuedDrafts.current.drafts.set(id, { original, draft });
  };
  const attachmentsRef = useRef<Attachment[]>([]);
  // Badge click in the tree opens the file straight onto its uncommitted diff
  const [diffOnOpen, setDiffOnOpen] = useState(false);
  // A diagram drawn in a reply reads, writes and opens its file through these. Through a
  // ref: the actions are new functions every render, and every drawn diagram would
  // re-render with them
  const drawioActions = useRef({ openInViewer, openNative });
  drawioActions.current = { openInViewer, openNative };
  // Bound to the project it was opened in: the same path elsewhere is another file.
  const [versionsOf, setVersionsOf] = useState<{ path: string; workspace: string | null } | null>(null);
  const showVersions = useCallback((path: string) => setVersionsOf({ path, workspace: boundKey }), [boundKey]);
  useEffect(() => setVersionsOf(null), [boundKey]);
  const drawioFiles = useMemo<DrawioFiles>(() => ({
    serverUrl,
    fileIo,
    onOpenFile: (path) => {
      setDiffOnOpen(false);
      drawioActions.current.openInViewer(path);
    },
    onOpenNative: (path) => drawioActions.current.openNative(path),
  }), [serverUrl, fileIo]);
  // Conversation noise filters: tool cards and the model's reasoning (long
  // sessions drown in both). Nothing is CSS-hidden — filtered content must not
  // cost layout — and nothing is dropped from state, so clearing a filter
  // restores everything, including what arrived while it was hidden.
  const [filters, setFilters] = useState<ConversationFilters>(readConversationFilters);
  const setFilter = useCallback((kind: ConversationFilterKind, shown: boolean) => {
    persistConversationFilter(kind, shown);
    setFilters((current) => ({ ...current, [kind]: shown }));
  }, []);
  // Session analysis drawer: closed until asked for, from the model bar's usage indicator.
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [workPlanOpen, setWorkPlanOpen] = useState(true);
  const isNarrowViewport = viewport.phone;
  const [narrowWorkPlanOpen, setNarrowWorkPlanOpen] = useState(false);
  // With no plan the panel still has the changed files to show, but only to someone who asked.
  const [openedWithoutPlan, setOpenedWithoutPlan] = useState(false);
  // A sub-agent being read, where the plan stands otherwise. One the list no longer holds — another
  // session, another project — closes by itself.
  const [openSubAgentId, setOpenSubAgentId] = useState<string | null>(null);
  const openSubAgent = state.subAgents.find((agent) => agent.id === openSubAgentId);
  const watchedSubAgentId = openSubAgent?.id ?? null;
  // Asked again after a reconnect: the server forgets what a closed connection was reading.
  useEffect(() => {
    if (watchedSubAgentId === null || !state.connected) return;
    watchSubAgent(watchedSubAgentId);
    return () => watchSubAgent(null);
  }, [watchedSubAgentId, state.connected, watchSubAgent]);
  function readSubAgent(id: string | null) {
    setOpenSubAgentId(id);
    if (id !== null) setAnalysisOpen(false);
  }
  const planShown = openSubAgent ? false : phone ? surface === "plan" : isNarrowViewport ? narrowWorkPlanOpen : state.workPlan ? workPlanOpen : openedWithoutPlan;
  const [terminalOpen, setTerminalOpen] = useState(false);
  const terminalEnabled = state.terminal?.enabled ?? false;
  const terminalShown = phone ? surface === "terminal" : terminalOpen;

  useEffect(() => {
    if (isNarrowViewport) setNarrowWorkPlanOpen(false);
  }, [isNarrowViewport]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!terminalEnabled) return;
      if ((event.ctrlKey || event.metaKey) && event.key === "`") {
        event.preventDefault();
        if (phone) selectSurface(surface === "terminal" ? "chat" : "terminal");
        else setTerminalOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- selectSurface only sets state
  }, [terminalEnabled, phone, surface]);

  function closePlan() {
    setWorkPlanOpen(false);
    setNarrowWorkPlanOpen(false);
    setOpenedWithoutPlan(false);
  }
  function toggleAnalysis() {
    const next = !analysisOpen;
    setAnalysisOpen(next);
    if (next) {
      closePlan();
      setOpenSubAgentId(null);
    }
  }
  // A file over the conversation covers the panel too: asking for the plan brings both forward.
  const planCovered = !phone && viewerOpen && !viewerBeside && !conversationPeek;
  function togglePlan() {
    if (planCovered) setConversationPeek(true);
    setOpenSubAgentId(null);
    if (planShown && !planCovered) {
      // Closed before there is a plan, it still opens by itself when the agent makes one.
      if (isNarrowViewport) setNarrowWorkPlanOpen(false);
      else if (state.workPlan) setWorkPlanOpen(false);
      setOpenedWithoutPlan(false);
      return;
    }
    setAnalysisOpen(false);
    if (isNarrowViewport) setNarrowWorkPlanOpen(true);
    else {
      setWorkPlanOpen(true);
      if (!state.workPlan) setOpenedWithoutPlan(true);
    }
  }
  useEffect(() => {
    setOutcomeActive(planShown);
    return () => setOutcomeActive(false);
  }, [planShown, setOutcomeActive, state.sessionId, boundKey]);
  useProjectLeft(boundKey, () => setOpenedWithoutPlan(false));
  /** Back to the surface itself: everything opened over it goes, unsaved edits staying in their file. */
  function closeOverlays() {
    setOpenSubAgentId(null);
    setPhoneSheet(null);
    setPhoneFileShown(false);
    setAnalysisOpen(false);
    if (state.gitShow) clearGitShow();
    if (state.gitFileHistory) closeGitFileHistory();
  }
  function selectSurface(next: PhoneSurface) {
    closeOverlays();
    if (next === "files") setSidebarMounted(true);
    setSurface(next);
  }
  /** Leaving a file on a phone: closed when there is nothing to lose, kept with its edits otherwise. */
  function leavePhoneFile() {
    setPhoneFileShown(false);
    if (activeTab && !dirtyTabs[activeTab]) closeTab(activeTab, true);
  }
  const phoneFileOpen = phone && viewerOpen && phoneFileShown;
  useLayerOf(phoneLayers, surface !== "chat", () => setSurface("chat"));
  useLayerOf(phoneLayers, openSubAgent !== undefined, () => setOpenSubAgentId(null));
  useLayerOf(phoneLayers, analysisOpen, () => setAnalysisOpen(false));
  useLayerOf(phoneLayers, phoneFileOpen, leavePhoneFile);
  useLayerOf(phoneLayers, state.gitFileHistory !== null, closeGitFileHistory);
  useLayerOf(phoneLayers, state.gitShow !== null, clearGitShow);
  // Another project, or a terminal the server no longer offers: the conversation is what is left.
  useProjectLeft(boundKey, () => {
    setSurface("chat");
    setPhoneSheet(null);
    setPhoneFileShown(false);
  });
  useEffect(() => {
    if (!terminalEnabled) setSurface((current) => (current === "terminal" ? "chat" : current));
  }, [terminalEnabled]);
  // A file just created is opened by the server's answer, not by a selection.
  useEffect(() => {
    if (state.created !== null && state.created === openFilePath) setPhoneFileShown(true);
  }, [state.created, openFilePath]);
  // Crossing the width, in either direction, keeps what is on screen on screen.
  const wasPhone = useRef(phone);
  useEffect(() => {
    if (wasPhone.current === phone) return;
    wasPhone.current = phone;
    if (phone) {
      setPhoneFileShown(viewerOpen && !conversationPeek);
      setSurface("chat");
    } else {
      setConversationPeek(viewerOpen && !phoneFileShown);
      if (surface === "terminal") setTerminalOpen(true);
      if (surface === "files") setSidebarOpen(true);
      if (surface === "plan") {
        setWorkPlanOpen(true);
        setOpenedWithoutPlan(!state.workPlan);
      }
      setPhoneSheet(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per crossing
  }, [phone]);
  useEffect(() => {
    if (!phone) return;
    // On the window: after every component's own Escape, which marks the event when it took it.
    const onEscape = (event: KeyboardEvent) => {
      const target = event.composedPath()[0];
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (target instanceof Element && target.closest(".xterm")) return;
      layers.closeTop();
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [phone, layers]);

  const [attachmentErrors, setAttachmentErrors] = useState<string[]>([]);
  // Files being copied into the workspace right now — the composer shows one chip
  // each and refuses to send while any of them is outstanding.
  const [pendingUploads, setPendingUploads] = useState<{ id: string; name: string }[]>([]);
  const uploadCounterRef = useRef(0);
  // Overlapping drops form one "wave": the first to start clears what is on
  // screen, and every batch in the wave adds to it (see attachFiles).
  const batchesInFlightRef = useRef(0);
  // Counter, not boolean: dragenter/dragleave fire for every child crossed
  const [dragDepth, setDragDepth] = useState(0);

  /**
   * Files supplied from outside the workspace. The ones that need a copy travel to
   * the server first, so this is asynchronous where it used to be immediate — and
   * the pending chips exist because the composer must not send a prompt whose
   * attachments have not resolved yet.
   *
   * Pending entries carry an id rather than being keyed by name: dropping two
   * files called the same thing is ordinary, and clearing "the one named X" would
   * clear the wrong one.
   */
  async function attachFiles(files: Iterable<File>) {
    const list = [...files];
    const pending = list
      .filter(needsUpload)
      .map((file) => ({ id: `${uploadCounterRef.current++}`, name: file.name }));
    if (pending.length > 0) setPendingUploads((current) => [...current, ...pending]);
    // A batch clears the errors on screen only if it is the first one in flight.
    // This used to be a plain replace, which was safe while attaching was
    // synchronous; now that a batch spans a round trip, two overlapping drops
    // would race and the second one's (usually empty) errors would wipe the
    // first's before anyone had read them.
    if (batchesInFlightRef.current === 0) setAttachmentErrors([]);
    batchesInFlightRef.current++;
    try {
      const { attachments: added, errors } = await filesToAttachments(list, uploadFile, uploadLimit(state.uploadMaxBytes));
      if (added.length > 0) setAttachments((current) => [...current, ...added]);
      if (errors.length > 0) setAttachmentErrors((current) => [...current, ...errors]);
    } finally {
      batchesInFlightRef.current--;
      // Cleared whatever the outcome: a failed upload contributes an error and no
      // attachment, and leaving its chip up would block submission forever.
      if (pending.length > 0) {
        const done = new Set(pending.map((entry) => entry.id));
        setPendingUploads((current) => current.filter((entry) => !done.has(entry.id)));
      }
    }
  }

  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  const attachedPaths = useMemo(
    () => [
      ...attachments.filter((attachment) => attachment.kind === "path").map((attachment) => attachment.data),
      ...draftMentions,
    ],
    [attachments, draftMentions],
  );

  /** Tree pin: reference a file in the prompt, or drop the reference it already has. */
  function toggleAttachPath(path: string) {
    const index = attachmentsRef.current.findIndex((attachment) => attachment.kind === "path" && attachment.data === path);
    if (index >= 0) handleRemoveAttachment(index);
    // A path the draft already mentions needs no chip — and the tree must not edit the user's text
    else if (!draftMentions.includes(path)) setAttachments((current) => addPathAttachment(current, path));
  }

  function handleRemoveAttachment(index: number) {
    setAttachments((current) => removeAttachment(current, index));
  }

  // pi-outpost's side answer (`/btw`): its title stays put, each new answer is shown from its question
  // with the earlier ones one scroll up, and it closes through its own command — every client, and
  // the side thread with it.
  const widgetControls = useMemo(
    () => ({
      btw: {
        region: "Side answer",
        pinnedLines: 1,
        anchor: (lines: readonly string[]) => lines.findLastIndex((line) => line.startsWith("› ")),
        close: { label: "Close side answer", run: () => prompt("/btw") },
      },
    }),
    [prompt],
  );

  function sendPrompt(text: string, images?: WireImage[]) {
    prompt(text, images);
    setAttachments([]);
    setAttachmentErrors([]);
    // The viewer stays open: the user may be writing while the agent works. Coming
    // straight from its editor, they get the caret back where they left it —
    // through CodeMirror, which restores its own selection; a DOM focus would not.
    const editor = editorToReturnTo.current;
    // Not while looking at the conversation: the editor is hidden, and the reply was typed here.
    if (editor && !conversationPeek) setTimeout(() => focusEditor(editor), 0);
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragDepth(0);
    if (e.dataTransfer.files.length > 0) void attachFiles(Array.from(e.dataTransfer.files));
  }
  const { theme, preference: themePreference, toggle: toggleTheme, setTheme } = useTheme(
    state.branding.defaultTheme ?? "system",
    state.branding.allowThemeToggle !== false,
    accentTarget,
    initialTheme,
  );
  useImperativeHandle(ref, () => ({ setTheme }), [setTheme]);
  const mainRef = useRef<HTMLElement | null>(null);
  /**
   * The scroller, as state as well as a ref.
   *
   * The embed renders nothing until its branding request settles, so an effect
   * that reached for the ref on the first render found null — and nothing in its
   * dependencies changed when the real interface finally mounted, so it never
   * looked again. A callback ref reports the mount itself.
   */
  const [scrollerElement, setScrollerElement] = useState<HTMLElement | null>(null);
  const attachScroller = useCallback((node: HTMLElement | null) => {
    mainRef.current = node;
    setScrollerElement(node);
  }, []);
  const bottomRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  /**
   * The same fact as `stickToBottom`, in a form a render can read.
   *
   * The ref stays authoritative: the effect below reads it in the tick a scroll
   * writes it, where state would still be one render behind and would follow
   * content the reader had just scrolled away from. This mirror exists only so
   * the return-to-latest control can appear and disappear, and it is written
   * everywhere the ref is — see `setStick` and `useConversationJump`.
   */
  const [atBottom, setAtBottom] = useState(true);

  /** Writes both representations of the near-bottom fact, so they cannot drift. */
  const setStick = useCallback((next: boolean) => {
    if (next !== stickToBottom.current) setAtBottom(next);
    stickToBottom.current = next;
  }, []);

  /** Reads the near-bottom fact off the scroller's current geometry. */
  const syncStick = useCallback(() => {
    const main = mainRef.current;
    if (!main) return;
    setStick(main.scrollHeight - main.scrollTop - main.clientHeight < NEAR_BOTTOM_PX);
  }, [setStick]);

  /**
   * True while a return-to-latest animation is still on its way to the end.
   *
   * A smooth scroll emits a scroll event per frame, and every one of them but the
   * last reports a viewport still far from the end. Read naively they say the
   * reader has gone back to the scrollback, which flickers the control on again
   * for the length of the animation and — worse — stops the transcript following
   * anything that streams in while it runs.
   */
  const returning = useRef<number | null>(null);
  /**
   * Set by a reader's gesture that interrupted a return, until the next position is
   * read: that position is theirs, whatever else moved in the same instant.
   */
  const tookOver = useRef(false);
  /** The scroller's geometry when last evaluated: tells the end moving from the reader moving. */
  const lastGeometry = useRef<{ scrollTop: number; scrollHeight: number } | null>(null);

  /**
   * Arms the guard for a scroll this app is about to start towards the end.
   *
   * Only when that scroll has somewhere to travel. From inside the near-bottom
   * region it covers less ground than the region itself, so none of its frames
   * can read as a departure — and arming there would leave the guard held by an
   * animation that never ran, swallowing the reader's next scroll instead.
   */
  const beginReturn = useCallback(() => {
    const main = mainRef.current;
    if (!main) return;
    if (main.scrollHeight - main.scrollTop - main.clientHeight < NEAR_BOTTOM_PX) return;
    returning.current = main.scrollTop;
  }, []);

  // Track whether the user is reading scrollback: only auto-scroll when
  // already near the bottom (avoids yanking during streaming).
  const evaluatePosition = useCallback(() => {
    const main = mainRef.current;
    if (!main) return;
    const editing = promptEditor(main) !== null;
    const near = main.scrollHeight - main.scrollTop - main.clientHeight < NEAR_BOTTOM_PX;
    const last = lastGeometry.current;
    lastGeometry.current = { scrollTop: main.scrollTop, scrollHeight: main.scrollHeight };
    // A reader who stopped a return mid-flight is somewhere the animation had not
    // reached and they chose; a diagram finishing its render in the same instant
    // makes that look like content growing under someone being followed. Logged in
    // CI: a wheel at 1,449 px, the transcript growing by 622, and a jump to the end.
    const byReader = tookOver.current;
    tookOver.current = false;
    if (!byReader && !editing && !near && stickToBottom.current && last && main.scrollHeight > last.scrollHeight && main.scrollTop >= last.scrollTop) {
      // The end moved away, the viewport did not move up: content grew under a
      // reader being followed (a reply's last block landing in one piece, with the
      // browser reporting a scroll for it). A reader leaving always moves up; a
      // reader stopping short of the end leaves the height alone.
      returning.current = null;
      beginReturn();
      bottomRef.current?.scrollIntoView({ behavior: "auto" });
      return;
    }
    const from = returning.current;
    if (from !== null) {
      if (main.scrollTop < from) {
        // Away from the end: nothing this app started moves that way, so this is
        // the reader — with the scrollbar, say, which emits no gesture of its own.
        returning.current = null;
      } else {
        returning.current = near ? null : main.scrollTop;
        // Still on its way. Reporting the position it is passing through would
        // say the reader had left the bottom, which shows the control mid-flight
        // and stops the transcript following anything that streams in meanwhile.
        if (!near) return;
      }
    }
    setStick(near);
  }, [setStick, beginReturn]);

  /** A scroll the reader started: whatever we were animating towards, they own it now. */
  function handleScrollGesture() {
    if (returning.current !== null) tookOver.current = true;
    returning.current = null;
  }

  /**
   * Two things the scroll handler alone would miss.
   *
   * `scrollend` is what finally ends a guarded return. Settled at the end, the
   * return arrived. Settled short of it with the guard still held, nobody took the
   * scroll over — a reader's wheel, touch, key or press on the scroller (where a
   * scrollbar drag begins) would have dropped the guard first — so the browser cut
   * the animation short. Chromium does that when the layout moves under it, a
   * diagram finishing its render say, and a scrollend mid-way read as the reader
   * stopping left the transcript stranded halfway with nothing following it. The
   * return is finished with a jump instead.
   *
   * The observer covers the geometry moving under a scroll position that did not:
   * a resized window, a composer that grew, tool cards revealed. None of those
   * scroll, and all of them can put the end out of reach without a word.
   */
  useEffect(() => {
    const main = scrollerElement;
    if (!main) return;
    const settle = () => {
      const interrupted =
        returning.current !== null && main.scrollHeight - main.scrollTop - main.clientHeight >= NEAR_BOTTOM_PX;
      returning.current = null;
      if (interrupted) {
        bottomRef.current?.scrollIntoView({ behavior: "auto" });
        return;
      }
      evaluatePosition();
    };
    main.addEventListener("scrollend", settle);
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver((entries) => {
        // A message opened for editing grows, and an on-screen keyboard takes the room under it:
        // the reader is there, not at the end.
        const editor = promptEditor(main);
        if (editor && (stickToBottom.current || entries.some((entry) => entry.target === main))) {
          editor.scrollIntoView({ block: "nearest" });
          evaluatePosition();
          return;
        }
        if (stickToBottom.current) {
          // A reader being followed has not gone anywhere: the end moved. Content
          // that finishes rendering after it arrived — a diagram, an image — grows
          // the transcript with no item to trigger the effect that follows it, and
          // reporting the new distance would file the reader as having walked away
          // from a page they never touched.
          beginReturn();
          bottomRef.current?.scrollIntoView({ behavior: "auto" });
          // The browser reports this jump a frame later, maybe with more content already
          // laid out. Without the height it was made at, the conversation's first scroll
          // has nothing to compare with, and that growth reads as the reader leaving.
          lastGeometry.current = { scrollTop: main.scrollTop, scrollHeight: main.scrollHeight };
          return;
        }
        evaluatePosition();
      });
      observer.observe(main);
      // The transcript's own box: its height is what tool cards and streamed
      // content change, and the scroller's own box never moves for either.
      if (main.firstElementChild) observer.observe(main.firstElementChild);
    }
    return () => {
      main.removeEventListener("scrollend", settle);
      observer?.disconnect();
    };
  }, [scrollerElement, evaluatePosition, beginReturn]);

  /**
   * Return to the newest message.
   *
   * The near-bottom state is restored here rather than left to the scroll events
   * the animation emits: a smooth scroll that a reduced-motion setting turns into
   * a jump may never emit a settling event, which would strand the button on
   * screen and leave streamed content unfollowed.
   */
  const scrollToLatest = useCallback(() => {
    setStick(true);
    beginReturn();
    // `smooth` is not softened by a reduced-motion preference the way a CSS
    // transition is — the browser animates it regardless — so the preference is
    // read here and the scroll becomes a jump when it is set.
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    bottomRef.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
  }, [setStick, beginReturn]);

  useEffect(() => {
    if (stickToBottom.current) {
      // Guarded like the explicit return, and for the same reason: a turn or a
      // tool card taller than the near-bottom region starts this animation from
      // outside it, and its own intermediate frames would otherwise read as the
      // reader walking away — ending the follow midway through a stream.
      beginReturn();
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    /**
     * The transcript changed under a reader who is not at the end.
     *
     * `<main>` survives a session switch, so a reader parked at the top of a long
     * conversation who switches to a short or empty one keeps `scrollTop = 0` —
     * a position that is now the bottom, with no scroll event to say so. Reading
     * the geometry back is the only thing that notices, and it is safe here
     * precisely because the reader is not being followed: nothing moves.
     */
    syncStick();
  }, [state.items, syncStick, beginReturn]);

  // Recomputed only when the transcript itself changes, not on every unrelated
  // render of a component this tall.
  const usage = useMemo(() => sessionUsage(state.items, state.recordedUsage), [state.items, state.recordedUsage]);
  // The breakdown behind that total. Derived only while the panel is open: the
  // walk is linear but the rankings sort, and the panel is closed most of the time.
  const analysis = useMemo(
    () => (analysisOpen ? analyzeSession(state.items) : null),
    [analysisOpen, state.items],
  );
  // What a tool presentation is allowed to ask for. The names are a closed set
  // and each one lands on an action this app already exposes: a card can open a
  // file or its history, never send a message of its own making.
  const gitReposRef = useRef(state.gitStatus?.repos ?? []);
  gitReposRef.current = state.gitStatus?.repos ?? [];
  const toolActions = useMemo(
    () =>
      createActionDispatch({
        readFile: (path, sha256, element) => {
          setDiffOnOpen(false);
          openInViewer(path, sha256, element === undefined ? undefined : { query: "", element });
        },
        fetchGitFileHistory: (path) => fetchGitFileHistory(path),
        // Same route the tree's diff badge takes: open the viewer already on the
        // uncommitted diff, which is what fetches it.
        fetchGitDiff: (path) => {
          setDiffOnOpen(true);
          openInViewer(path);
        },
        searchFiles: (query) => searchFiles(query),
        // The repository holding the workspace root is the one a command run there speaks for.
        repositoryRootPrefix: () => gitReposRef.current.find((repo) => repo.repo === "")?.rootPrefix,
      }),
    [readFile, fetchGitFileHistory, searchFiles],
  );
  const showTools = useCallback(() => setFilter("tools", true), [setFilter]);
  /**
   * Stop following the bottom, because a jump has taken the reader elsewhere.
   *
   * Unless it has not. Jumping to something already on screen at the end of the
   * conversation moves nothing and emits no scroll event, so suppressing the
   * follow there would strand a reader who is *at* the bottom with a transcript
   * that no longer follows and no control offered to fix it — the control being
   * hidden precisely because they are at the bottom.
   *
   * The target's own box is what settles it, not the scroll position alone: a
   * jump from the bottom to something far above does move the reader, and waiting
   * for its first frame to prove that leaves a window in which a streamed item
   * pulls them straight back and cancels the navigation they just asked for.
   */
  const handleJump = useCallback(
    (target: Element) => {
      const main = mainRef.current;
      if (main) {
        const view = main.getBoundingClientRect();
        const box = target.getBoundingClientRect();
        const onScreen = box.top >= view.top && box.bottom <= view.bottom;
        const near = main.scrollHeight - main.scrollTop - main.clientHeight < NEAR_BOTTOM_PX;
        if (onScreen && near) return;
      }
      setStick(false);
    },
    [setStick],
  );
  /**
   * Taking the conversation away.
   *
   * The module is imported inside the handler: it carries the markdown pipeline and
   * mermaid behind it, and a reader who never exports must not pay for either. The
   * whole history is collected by the export itself, not read off the transcript — see
   * `export/conversationExport.ts`.
   */
  const [exportProgress, setExportProgress] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const sessionLabel = useMemo(() => {
    // The snapshot's own name first: the session list is loaded only when its menu is
    // opened, and an export must not be named after a uuid because nobody opened a menu.
    const session = state.sessions?.find((candidate) => candidate.id === state.sessionId);
    return state.sessionName?.trim() || session?.name?.trim() || session?.firstMessage?.trim() || state.sessionId;
  }, [state.sessionName, state.sessions, state.sessionId]);

  const exportConversationToFile = useCallback(async () => {
    setExportError(null);
    setExportProgress("preparing…");
    try {
      const { exportConversation } = await import("./export/conversationExport");
      await exportConversation({
        items: state.items,
        olderItems: state.olderHistory?.remaining ?? 0,
        // Absent when the deployment cannot read its own branch, which is what makes the
        // export refuse rather than quietly hand over the visible tail.
        ...(state.olderHistory ? { fetchOlderItems } : {}),
        connection: { serverUrl, token: authToken, workspace: rawWorkspace },
        meta: {
          ...(state.workspace ? { project: state.workspace.name } : {}),
          // The session's own name when it has one, its opening line when it does not,
          // and its id as a last resort: the file will be read by someone who was not
          // here, and "01a0da6c-…" tells them nothing.
          session: sessionLabel,
          model: state.model,
          exportedAt: new Date(),
        },
        onProgress: (stage, done, total) =>
          setExportProgress(stage === "collecting" ? `reading ${done}/${total}…` : `writing ${done}/${total}…`),
      });
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "the conversation could not be exported");
    } finally {
      setExportProgress(null);
    }
  }, [state.items, state.olderHistory, state.workspace, state.model, sessionLabel, fetchOlderItems, serverUrl, authToken, rawWorkspace]);

  // Steps folded into one row (`util/stepGroups.ts`). A row is open when one of its calls is in
  // `openSteps`: loading older messages may give it another first call. `keptSteps` are the calls
  // the reader used before a row could take them.
  const [openSteps, setOpenSteps] = useState<ReadonlySet<string>>(new Set());
  const [keptSteps, setKeptSteps] = useState<ReadonlySet<string>>(new Set());
  const slowSteps = useSlowSteps(state.items);
  const stepGroups = useMemo<StepGroups>(
    () => (filters.steps ? new Map() : groupSteps(state.items, state.isStreaming, new Set([...keptSteps, ...slowSteps]))),
    [state.items, state.isStreaming, filters.steps, keptSteps, slowSteps],
  );
  useEffect(() => {
    setOpenSteps(new Set());
    setKeptSteps(new Set());
  }, [state.sessionId]);
  // Told apart by the turn it closes: a list left open stays with its own files.
  const filesOfTurns = useMemo(
    () => turnFiles(state.items, state.isStreaming, state.workspace?.root, state.browserRoot),
    [state.items, state.isStreaming, state.workspace?.root, state.browserRoot],
  );
  const filesWrittenBefore = (index: number) => {
    const written = filesOfTurns.get(index);
    return written && (
      <TurnFilesRow
        key={`${state.sessionId}:files:${index}`}
        {...written}
        onOpenFile={(path) => toolActions({ kind: "openFile", path })}
        onShowVersions={showVersions}
      />
    );
  };
  const revealStep = useCallback(
    (index: number) => {
      const group = stepGroups.get(index);
      if (group) setOpenSteps((current) => new Set(current).add(group.steps[0]!.toolCallId));
    },
    [stepGroups],
  );

  const { jumpToItem, highlightIndex } = useConversationJump({
    items: state.items,
    scrollerRef: mainRef,
    hideTools: !filters.tools,
    onShowTools: showTools,
    onReveal: revealStep,
    onJump: handleJump,
  });

  /**
   * Where the reader was when they asked for more, so the insert above them does not
   * move them.
   *
   * Prepending content grows the scroller upwards: with `scrollTop` untouched, every
   * pixel of new content pushes the message being read down the viewport, and the
   * reader is dropped somewhere in the middle of history they had not asked to see.
   * Taken at the click rather than in the effect, because by the time the items arrive
   * the geometry they are measured against is already gone.
   */
  const prependAnchor = useRef<{ height: number; top: number } | null>(null);
  const loadedCount = useRef(state.olderHistory?.have ?? 0);

  const loadOlder = useCallback(() => {
    const main = mainRef.current;
    if (main) prependAnchor.current = { height: main.scrollHeight, top: main.scrollTop };
    void loadOlderItems();
  }, [loadOlderItems]);

  // Before the browser paints: a corrected position applied after a paint is a visible
  // jump, which is exactly what this exists to avoid. Keyed on how many recovered items
  // are held — the one number that changes only when a prepend lands, never when the
  // agent streams something at the other end of the transcript.
  useLayoutEffect(() => {
    const have = state.olderHistory?.have ?? 0;
    const previous = loadedCount.current;
    loadedCount.current = have;
    const anchor = prependAnchor.current;
    prependAnchor.current = null;
    if (!anchor || have <= previous) return;
    const main = mainRef.current;
    if (!main) return;
    main.scrollTop = anchor.top + (main.scrollHeight - anchor.height);
  }, [state.olderHistory?.have]);

  // The same array while a reply streams: the items change with each token, the user's messages do not.
  const lastMarks = useRef<ReturnType<typeof mapMarks>>([]);
  const marks = useMemo(() => {
    const next = mapMarks(state.items);
    const same = next.length === lastMarks.current.length && next.every((mark, i) => mark.index === lastMarks.current[i]!.index && mark.title === lastMarks.current[i]!.title);
    return same ? lastMarks.current : (lastMarks.current = next);
  }, [state.items]);
  // Through a ref: `jumpToItem` changes with every token, and would redraw the map with it.
  const jumpRef = useRef(jumpToItem);
  jumpRef.current = jumpToItem;
  const jumpToMessage = useCallback((index: number) => jumpRef.current(index, "start"), []);
  useEffect(() => {
    // An extension's setTitle() (see extensions.md#custom-ui) wins until branding changes again.
    // Skipped when embedded: the host page owns its own <title>.
    // The project leads, so several tabs on one server can be told apart; a side
    // session's `name` carries its label too. Absent from a server that describes no
    // workspace, where the title is what it always was.
    if (!embedded) {
      const title = state.extensionTitle ?? state.branding.title ?? "pi";
      document.title = titleMark + (state.workspace ? `${state.workspace.name} — ${title}` : title);
    }
    if (state.branding.accentColor) {
      accentTarget.style.setProperty("--accent", state.branding.accentColor);
    }
  }, [state.branding, state.extensionTitle, state.workspace?.name, embedded, accentTarget, titleMark]);

  // The embed has no server-rendered shell to hide its defaults. Leave its
  // shadow root empty until the independent HTTP branding request settles, so
  // the first visible frame already carries the server's identity.
  if (embedded && !state.brandingReady) return null;

  if (state.authRequired) {
    return (
      <ThemeContext.Provider value={theme}>
        <div className={phone ? "phone-shell contents" : "contents"}>
          <TokenGate title={state.branding.title} message={state.authMessage} onSubmit={submitToken} />
        </div>
      </ThemeContext.Provider>
    );
  }

  // No model can answer: a chat here would only fail on the user's first message,
  // with an error pointing at a terminal command this UI does not have. Ask instead.
  if (state.credentials && !state.credentials.usableModel) {
    return (
      <ThemeContext.Provider value={theme}>
        <div className={phone ? "phone-shell contents" : "contents"}>
          <Onboarding
            title={state.branding.title}
            credentials={state.credentials}
            onSetCredential={setCredential}
            onStartLogin={startLogin}
            login={state.login}
            onAnswerLogin={answerLogin}
            onCancelLogin={cancelLogin}
            onDismissLogin={dismissLogin}
            onDeclareProvider={declareProvider}
            errors={state.errors}
          />
        </div>
      </ThemeContext.Provider>
    );
  }

  const question = state.dialogQueue[0];
  // Keep the existing question-before-grant ordering, with both beside the timeline.
  const grant = question ? undefined : state.sandboxGrants?.pending[0];
  // A project extension waiting for the user's say: after any question or grant, which hold a turn.
  const extensionQuestion = question || grant ? undefined : state.extensionQuestions?.[0];

  const browserShown = browserWanted && !(phone && (question !== undefined || grant !== undefined || surface !== "chat"));

  const viewerAgentStatus = agentStatus(state.items, state.isStreaming, question ? "question" : grant ? "grant" : null);
  /** Look at the conversation from the overlay: the latest of it, with the file kept as it was. */
  function revealConversation() {
    editorBeforePeek.current = focusedViewerEditor();
    setConversationPeek(true);
    scrollToLatest();
    // Looking at the conversation, the next thing typed is a reply: give it somewhere to go.
    setTimeout(() => {
      const composer = workArea?.querySelector<HTMLTextAreaElement>("[data-composer-area] textarea");
      // Not while a question or a grant stands in for it: the app hides it then.
      if (composer && !composer.closest("[hidden]")) composer.focus();
    }, 0);
  }

  /** Back from that look, to the editor the user was writing in when they left. */
  function backToFile() {
    setConversationPeek(false);
    const editor = editorBeforePeek.current;
    editorBeforePeek.current = null;
    if (editor) setTimeout(() => focusEditor(editor), 0);
  }

  /**
   * Dismiss the strip from that look: every open file is closed and the conversation
   * stays. Closing only the one shown would bring its neighbour tab up over the
   * conversation the reader chose to stay in.
   */
  function closeFilesFromPeek() {
    if (saving) return;
    if (Object.values(dirtyTabs).some(Boolean) && !window.confirm("Discard unsaved changes?")) return;
    editorBeforePeek.current = null;
    setDirtyTabs({});
    closeFilePreview();
  }

  /** From that look straight to the file beside the conversation, editor focus included. */
  function besideFromPeek() {
    setViewerLayout("beside");
    backToFile();
  }

  /** Below md the Files sidebar covers the content: opening something from it closes it. */
  function closeSidebarIfDrawer() {
    if (isNarrowViewport) setSidebarOpen(false);
  }

  const headerProps: HeaderProps = {
    workspace: state.workspace,
    workspaces: state.workspaces,
    // The server lock alone. An embed that offers no project affordance
    // says so through `workspaceControl` below, so the two reasons stay
    // apart: one is what the server forbids, the other is what this
    // deployment chose to present.
    workspaceLocked: state.workspaceLocked,
    // Standalone is unchanged whatever the policy says: it applies to
    // mounted widgets only. Inside one, `settings` — the default, and
    // what every server said before the setting existed — offers nothing.
    workspaceControl: !embedded ? "projects" : embedControl,
    rootControl: {
      sandbox: state.sandbox,
      browse: state.serverBrowse,
      applyState: state.settingsApply,
      blocked: headerPicker !== null && headerPicker !== "root",
      onBrowse: browseServerDirectory,
      onCloseBrowser: () => {
        setHeaderPicker(null);
        closeServerBrowser();
      },
      onOpened: () => setHeaderPicker("root"),
      // The whole current sandbox with only the root replaced: the other
      // permissions and the writable root are the user's, not this
      // control's, and the server refuses the pair rather than quietly
      // relocating a writable root that would fall outside the new one.
      onSelect: (root) =>
        updateConfig({
          sandbox: {
            root,
            allowWrite: state.sandbox?.allowWrite ?? false,
            allowBash: state.sandbox?.allowBash ?? false,
            ...(state.sandbox?.writableRoot ? { writableRoot: state.sandbox.writableRoot } : {}),
          },
        }),
    },
    onSwitchWorkspace: switchWorkspace,
    onOpenProject: () => { setProjectPicker(true); browseServerDirectory(""); },
    onCloseProject: closeProject,
    onOpenSideSession: openSideSession,
    piPackages: state.piPackages,
    builtInExtensions: state.builtInExtensions,
    piPackageUpdate: state.piPackageUpdate,
    piPackageEdits: {
      lookup: state.piPackageLookup,
      change: state.piPackageChange,
      projectName: state.workspace?.name ?? "this",
      onLookup: lookupPiPackage,
      onCloseLookup: closePiPackageLookup,
      onInstall: installPiPackage,
      onRemove: removePiPackage,
      onRestore: restorePiPackage,
    },
    canRestartServer: !embedded,
    ...(embedded || !state.connectPhone ? {} : { connectPhone: <ConnectPhone serverUrl={serverUrl} token={authToken} /> }),
    serverRestarting: state.serverRestarting,
    onCheckPiPackages: checkPiPackages,
    extensionDecisions: state.extensionDecisions,
    onGetExtensionDecisions: getExtensionDecisions,
    onWithdrawExtensionDecision: withdrawExtensionDecision,
    onUpdatePiPackage: updatePiPackage,
    onRestartServer: restartServer,
    restartNeeded: state.restartNeeded,
    title: state.branding.title,
    credentials: state.credentials,
    login: state.login,
    onStartLogin: startLogin,
    onAnswerLogin: answerLogin,
    onCancelLogin: cancelLogin,
    onDismissLogin: dismissLogin,
    onLogoutProvider: logoutProvider,
    gitHostCredential: state.gitHostCredential,
    onSetGitHostCredential: setGitHostCredential,
    onRemoveGitHostCredential: removeGitHostCredential,
    sessions: state.sessions,
    sessionSearch: state.sessionSearch,
    sessionId: state.sessionId,
    tree: state.tree,
    isStreaming: state.isStreaming,
    connected: state.connected,
    theme: theme,
    showThemeToggle: state.branding.allowThemeToggle !== false,
    statuses: state.statuses,
    sidebarOpen: sidebarOpen,
    workPlan: state.workPlan,
    planOpen: planShown && !planCovered,
    filters: filters,
    onToggleSidebar: () => {
      setSidebarMounted(true);
      setSidebarOpen((open) => !open);
    },
    onTogglePlan: togglePlan,
    onFilterChange: setFilter,
    ...(state.items.length > 0 ? { onExportConversation: () => void exportConversationToFile() } : {}),
    exportProgress: exportProgress,
    onToggleTheme: toggleTheme,
    themePreference: themePreference,
    onSetTheme: setTheme,
    onNewSession: newSession,
    onSwitchSession: switchSession,
    onDeleteSession: deleteSession,
    onListSessions: listSessions,
    onRenameSession: renameSession,
    onSearchSessions: searchSessions,
    onClearSessionSearch: clearSessionSearch,
    onListTree: listTree,
    onNavigateTree: navigateTree,
    onForkSession: forkSession,
    gitAvailable: state.gitAvailable,
    gitStatus: state.gitStatus,
    gitSelectedPath: treeSelection,
    gitLog: state.gitLog,
    extensionPaths: state.extensionPaths,
    configuredExtensionPaths: state.configuredExtensionPaths,
    userExtensionPaths: state.userExtensionPaths,
    extensionLock: state.extensionLock,
    tools: state.tools,
    commands: state.commands,
    sandbox: state.sandbox,
    gitUnavailable: state.gitUnavailable,
    userSkillPaths: state.userSkillPaths,
    serverBrowse: state.serverBrowse,
    settingsApply: state.settingsApply,
    agentResources: state.agentResources,
    agentResourceOperations: state.agentResourceOperations,
    versions: state.versions,
    onBrowseServerPath: browseServerDirectory,
    onCloseServerBrowser: closeServerBrowser,
    settingsPickerBlocked: headerPicker !== null && headerPicker !== "settings",
    onSettingsPickerOpened: () => setHeaderPicker("settings"),
    onRestartSession: restartSession,
    onUpdateConfig: updateConfig,
    onSuggestAgentResourceClonePath: suggestAgentResourceClonePath,
    onCloneAgentResourceRepository: cloneAgentResourceRepository,
    onEnrollAgentResourceRepository: enrollAgentResourceRepository,
    onSetAgentResourceSkills: setAgentResourceSkills,
    onRemoveAgentResourceRepository: removeAgentResourceRepository,
    onRefreshAgentResourceRepositories: refreshAgentResourceRepositories,
    onUpdateAgentResourceRepository: updateAgentResourceRepository,
    onFetchGitLog: fetchGitLog,
    onCloseGitLog: closeGitLog,
    onShowCommit: fetchGitShow,
    terminalOpen: terminalOpen,
    onToggleTerminal: terminalEnabled ? () => setTerminalOpen((prev) => !prev) : undefined,
  };
  // On a phone the same actions, each ending on what it shows.
  const thenChat =
    <Args extends unknown[]>(act: (...args: Args) => void) =>
    (...args: Args) => {
      selectSurface("chat");
      act(...args);
    };
  const phoneHeaderProps: HeaderProps = {
    ...headerProps,
    onNewSession: thenChat(newSession),
    onSwitchSession: thenChat(switchSession),
    onNavigateTree: thenChat(navigateTree),
    onForkSession: thenChat(forkSession),
  };
  const waiting = Boolean(question || grant || extensionQuestion);
  const agentState = phoneAgentState({ connected: state.connected, waiting, working: state.isStreaming });
  // The session list is loaded only once opened: until then its first message, when it is here.
  const firstPrompt = phone && !state.olderHistory ? state.items.find((item) => item.kind === "user") : undefined;
  const sessionTitle = sessionLabel !== state.sessionId ? sessionLabel : firstPrompt?.text.trim() || (state.olderHistory ? "Conversation" : "New session");
  // Something over the surface with a bar of its own.
  const covered = phone && (phoneFileOpen || analysisOpen || state.gitShow !== null || state.gitFileHistory !== null);
  const conversationHidden = phone && (covered || surface !== "chat");
  const planProgress = state.workPlan ? { done: state.workPlan.tasks.filter((task) => task.status === "done").length, total: state.workPlan.tasks.length, readyForReview: state.workspace?.activity === "ready-for-review" } : null;

  function closeProjectPicker() {
    setProjectPicker(false);
    closeServerBrowser();
  }
  const projectDirectoryPicker = (
    <ServerPathPicker
      label="Choose a project directory"
      browse={state.serverBrowse}
      onBrowse={browseServerDirectory}
      onSelect={(root) => {
        setProjectPicker(false);
        closeServerBrowser();
        openProject(root);
      }}
      onCancel={closeProjectPicker}
    />
  );

  const fileViewer = viewerOpen ? (
    <>
      <ViewerTabs
        tabs={tabs.map((tab) => ({ path: tab.path, dirty: dirtyTabs[tab.path] ?? false }))}
        active={activeTab}
        onActivate={activateTab}
        onClose={(path) => closeTab(path)}
      />
      <div className="relative min-h-0 flex-1">
        {tabs.map((tab) => (
          // One viewer per path, never reused for another: a draft can never be saved onto another file.
          <TabPane key={tab.path} path={tab.path} active={tab.path === activeTab} file={tab}>
          <FileViewer
            file={tab}
            writableRoot={state.writableRoot}
            docxTemplate={state.docxTemplate}
            isStreaming={state.isStreaming}
            agentStatus={viewerAgentStatus}
            layout={viewerBeside ? "beside" : "overlay"}
            canBeside={viewerCanBeside}
            onLayoutChange={setViewerLayout}
            {...(phone ? { phone, onBack: leavePhoneFile } : { onRevealConversation: revealConversation })}
            gitState={state.gitStatus?.files[tab.path]}
            initialShowGitDiff={tab.path === activeTab && diffOnOpen}
            gitDiff={state.gitDiff}
            gitBaseline={state.gitBaseline?.path === tab.path ? (state.gitBaseline?.text ?? null) : null}
            onFetchGitDiff={fetchGitDiff}
            onClearGitDiff={clearGitDiff}
            inRepository={repoForPath(state.gitStatus?.repos ?? [], tab.path) !== null}
            onOpenGitHistory={fetchGitFileHistory}
            onClose={() => closeTab(tab.path, true)}
            onDirtyChange={(dirty) => setTabDirty(tab.path, dirty)}
            onReload={readFile}
            onSave={writeFile}
            serverUrl={serverUrl}
            token={authToken}
            workspace={rawWorkspace}
            onOpenNative={openNative}
            onShowVersions={showVersions}
            active={tab.path === activeTab}
            rawRevision={tab.path === activeTab ? state.previewRevision : (tabRevisions.current[tab.path] ?? state.previewRevision)}
          />
          </TabPane>
        ))}
      </div>
    </>
  ) : null;

  return (
    <ThemeContext.Provider value={theme}>
    <ReplyConformanceContext.Provider value={state.replyConformance}>
    <StructuredAppearanceContext.Provider value={state.structuredAppearance}>
    <DrawioFilesContext.Provider value={drawioFiles}>
    <PhoneLayersContext.Provider value={phoneLayers}>
      {versionsOf && versionsOf.workspace === boundKey && (
        <FileVersionsDialog
          key={versionsOf.path}
          path={versionsOf.path}
          io={fileVersions}
          downloadUrl={(id) => versionUrl({ serverUrl, token: authToken, workspace: rawWorkspace }, versionsOf.path, id)}
          onClose={() => setVersionsOf(null)}
        />
      )}
      <div
        className={phone ? "app-shell phone-shell relative flex flex-col" : `relative flex h-full flex-col ${embedded ? "" : "app-shell"}`}
        // iOS lays the keyboard over the page: the shell takes the part that is left.
        style={keyboard ? { position: "fixed", insetInline: 0, top: keyboard.top, height: keyboard.height, paddingBottom: 0 } : undefined}
        onDragEnter={(e) => {
          if (e.dataTransfer.types.includes("Files")) setDragDepth((d) => d + 1);
        }}
        onDragLeave={() => setDragDepth((d) => Math.max(0, d - 1))}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
      >
        {dragDepth > 0 && (
          // Above the header (z-30) too: a drop target the header punches a hole in reads as broken.
          <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center border-2 border-dashed bg-white/70 backdrop-blur-sm dark:bg-zinc-950/70" style={{ borderColor: "var(--accent, #3b82f6)" }}>
            <p className="text-lg font-medium text-zinc-700 dark:text-zinc-200">
              Drop files to attach (images, documents &amp; text)
            </p>
          </div>
        )}
        {/* The header spans the window, above the Files sidebar. */}
        {/* Choosing a project root reuses the picker the sandbox root already
            uses — the same walk of the server's filesystem, for the same kind of
            answer. */}
        {projectPicker && !phone && projectDirectoryPicker}
        {/* The standalone app's reader runs the server; a widget's reader does not. */}
        {!embedded && state.outpostUpdate && <UpdateNotice notice={state.outpostUpdate} />}
        {!embedded && state.outpostChanges && <ChangesNotice changes={state.outpostChanges} />}
        {!phone ? (
          <Header {...headerProps} />
        ) : (
          // A file, a commit, the outcome: each has a bar of its own, and the height is theirs.
          !covered && <PhoneHeader header={phoneHeaderProps} session={sessionTitle} state={agentState} onOpen={setPhoneSheet} />
        )}
        {phone && <PhoneStateAnnouncer state={agentState} />}
        {/* `relative`: below md the Files sidebar is a drawer positioned against this row. On a
            phone everything that opens is, which is why what it holds is not positioned: each
            surface then covers the row, composer included, from the place it always had. */}
        <div className={`relative flex min-h-0 flex-1 ${phone ? "z-0" : ""}`}>
        {(sidebarOpen || sidebarMounted) && (
          <Sidebar
            phone={phone}
            hidden={phone ? surface !== "files" : !sidebarOpen}
            key={JSON.stringify([boundKey, state.sandbox?.projectRoot ?? state.sandbox?.root])}
            onUploadFile={uploadFile}
            onExternalDragEnter={() => setDragDepth(0)}
            tree={state.fileTree}
            openFile={state.openFile}
            writableRoot={state.writableRoot}
            browserRoot={state.browserRoot}
            gitFiles={state.gitStatus?.files}
            gitAtLeast={state.gitStatus?.atLeast}
            attachedPaths={attachedPaths}
            onExpand={listDirectory}
            onSelectDirectory={setTreeSelection}
            onRefresh={refreshFileTree}
            onSelectFile={(path) => {
              closeSidebarIfDrawer();
              setDiffOnOpen(false);
              setTreeSelection(path);
              openInViewer(path, undefined, undefined, { orOpen: true });
            }}
            onSelectDiff={(path) => {
              closeSidebarIfDrawer();
              setDiffOnOpen(true);
              setTreeSelection(path);
              openInViewer(path);
            }}
            onToggleAttachPath={toggleAttachPath}
            onCreateFile={(path) => {
              setDiffOnOpen(false);
              createFile(path);
            }}
            onCreateDirectory={createDirectory}
            onOpenNative={openNative}
            onShowVersions={showVersions}
            onRevealNative={revealNative}
            onRenameFile={renameFile}
            onDeleteFile={deleteFile}
            onMoveFile={moveFile}
            onCopyFile={copyFile}
            onDeleteFiles={deleteFiles}
            onMoveFiles={moveFiles}
            onRestoreDeleted={restoreDeleted}
            onDownload={(paths, singleFile) => downloadEntries({ serverUrl, token: authToken, workspace: rawWorkspace }, paths, { singleFile })}
            fileOperation={state.fileOperation}
            createError={state.createError}
            created={state.created}
            contentSearch={state.contentSearch}
            onSearchContent={searchContent}
            onOpenSearchHit={(hit, query) => {
              closeSidebarIfDrawer();
              setDiffOnOpen(false);
              setTreeSelection(hit.path);
              openInViewer(hit.path, undefined, hit.kind === "line" ? { query, line: hit.line } : { query, page: hit.page });
            }}
          />
        )}
        {/* Below the header: the file viewer and the conversation share one grid. Over
            the chat, the viewer takes the chat's cell; beside it, the first column. It is
            the same element in both, so its editor keeps draft, history and caret. */}
        <div
          ref={setWorkArea}
          data-work-area
          className={`${phone ? "" : "relative z-0 "}grid h-full min-h-0 min-w-0 flex-1`}
          style={{
            gridTemplateColumns: viewerBeside
              ? // A width saved on a wider screen must not squeeze the conversation below its minimum.
                `minmax(${VIEWER_PANE_WIDTH.minWidth}px, min(${viewerPaneWidth.width}px, calc(100% - ${CONVERSATION_MIN_WIDTH}px))) minmax(0, 1fr)`
              : "minmax(0, 1fr)",
            gridTemplateRows: "minmax(0, 1fr) auto auto",
          }}
        >
          {viewerOpen && (
            <div
              ref={viewerPaneRef}
              {...(phone ? { role: "region", "aria-label": "File" } : {})}
              className={
                phone
                  ? "absolute inset-0 z-20 flex flex-col"
                  : viewerBeside
                    ? "relative flex min-h-0 min-w-0 flex-col border-r border-zinc-200 dark:border-zinc-800"
                    : "relative z-20 flex min-h-0 min-w-0 flex-col"
              }
              style={{
                gridColumn: 1,
                gridRow: viewerBeside ? "1 / -1" : "1",
                display: (phone ? !phoneFileShown : conversationPeek && !viewerBeside) ? "none" : undefined,
              }}
            >
              {fileViewer}
              {viewerBeside && (
                <PanelResizeHandle
                  label="Resize the file beside the conversation"
                  width={viewerPaneWidth.width}
                  config={VIEWER_PANE_WIDTH}
                  separatorProps={viewerPaneWidth.separatorProps}
                />
              )}
            </div>
          )}

          {/* The conversation's cell. No stacking context of its own: the work area is
              one, so its panels and commit views layer with the viewer as they always
              have, and all of it stays below the header's menus. */}
          <div className={`${phone ? "" : "relative "}flex min-h-0 min-w-0 flex-col`} style={{ gridColumn: viewerBeside ? 2 : 1, gridRow: 1 }}>
          {viewerOpen && activeTab && conversationPeek && !viewerBeside && !phone && (
            // In the flow, above the transcript: a floating pill would cover what the
            // user came to read.
            <div className="flex shrink-0 items-center gap-2 border-b border-zinc-200 bg-zinc-50 px-3 py-1.5 dark:border-zinc-800 dark:bg-zinc-900">
              {/* As wide as the ✕ opposite, so the controls centre on the strip. */}
              <span aria-hidden className="w-6 shrink-0" />
              <div className="flex min-w-0 flex-1 flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onMouseDown={keepFocus}
                  onClick={backToFile}
                  className="min-h-6 shrink-0 rounded border border-zinc-300 bg-white px-2 py-0.5 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  ← back to {activeTab.split(/[\\/]/).pop()}
                </button>
                {viewerCanBeside && (
                  <button
                    type="button"
                    onMouseDown={keepFocus}
                    onClick={besideFromPeek}
                    title="Show the file beside the conversation"
                    className="min-h-6 shrink-0 rounded border border-zinc-300 bg-white px-2 py-0.5 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    ◫ beside chat
                  </button>
                )}
              </div>
              {/* On the right, where the viewer's own ✕ is. */}
              <button
                type="button"
                onMouseDown={keepFocus}
                onClick={closeFilesFromPeek}
                aria-label={tabs.length > 1 ? `Close the ${tabs.length} open files and stay in the conversation` : "Close the file and stay in the conversation"}
                title={tabs.length > 1 ? `Close the ${tabs.length} open files` : "Close the file"}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-sm text-zinc-500 hover:bg-zinc-200 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                ✕
              </button>
            </div>
          )}
          {/* Above the panels, which would cover its end. Not in a widget: the permission would be
              the host page's. */}
          {!embedded && (
            <div className="shrink-0" inert={conversationHidden}>
              <NotificationOffer />
            </div>
          )}
          {/* What lies over the conversation — the Work Plan and its folded chip, the
              drawers, the commit views — is placed against this, below the strip, so
              none of it covers the strip's controls. Positioned without a z-index: no
              stacking context of its own, as the cell has none. */}
          <div className={`${phone ? "" : "relative "}flex min-h-0 flex-1 flex-col`}>
          {phone && surface === "sessions" && (
            <section aria-label="Sessions" className="absolute inset-0 z-[5] flex flex-col bg-white dark:bg-zinc-950">
              <div className="flex min-h-[52px] shrink-0 items-center border-b border-zinc-200 pl-4 pr-1 dark:border-zinc-800">
                <h2 className="flex-1 text-base font-semibold">Sessions</h2>
                <button type="button" onClick={phoneHeaderProps.onNewSession} className="flex items-center gap-1.5 rounded-full px-3 text-sm font-medium text-emerald-700 hover:bg-zinc-100 dark:text-emerald-400 dark:hover:bg-zinc-800">
                  <Icon name="add" className="h-4 w-4" />
                  New session
                </button>
              </div>
              <SessionList {...phoneHeaderProps} onDone={() => setSurface("chat")} />
            </section>
          )}
          {planShown && (
            <WorkPlanPanel
              plan={state.workPlan}
              outcome={state.outcome}
              onClose={phone ? () => setSurface("chat") : togglePlan}
              onRefresh={refreshOutcome}
              onOpenWorkspace={(path) => {
                setDiffOnOpen(false);
                openInViewer(path);
              }}
              onOpenDiff={(path) => {
                setDiffOnOpen(true);
                openInViewer(path);
              }}
            />
          )}
          {openSubAgent && (
            <SubAgentPanel
              key={openSubAgent.id}
              agent={openSubAgent}
              conversation={state.subAgentConversation?.id === openSubAgent.id ? state.subAgentConversation : null}
              onClose={() => setOpenSubAgentId(null)}
              onStop={stopSubAgent}
              onOpenFile={(path) => {
                setDiffOnOpen(false);
                openInViewer(path);
              }}
              serverUrl={serverUrl}
              token={authToken}
              workspace={rawWorkspace}
            />
          )}
          {state.gitFileHistory && (
            <GitFileHistory
              history={state.gitFileHistory}
              diff={state.gitFileDiff}
              dirty={state.gitStatus?.files[state.gitFileHistory.path] !== undefined}
              onFetchDiff={fetchGitFileDiff}
              onClearDiff={clearGitFileDiff}
              onClose={closeGitFileHistory}
            />
          )}
          {state.gitShow && <GitCommitView show={state.gitShow} onClose={clearGitShow} />}
          {analysis && (
            <SessionAnalysisPanel
              analysis={analysis}
              onJump={jumpToItem}
              onClose={() => setAnalysisOpen(false)}
            />
          )}
          {/* The transcript and what is placed over it alone: on a phone, where nothing above is
              positioned, this is what they are placed against. */}
          <div className="relative flex min-h-0 flex-1 flex-col" inert={conversationHidden}>
          {state.sessionChange && (
            // A session change rebuilds the session on the server, every extension of the
            // project reloaded: seconds where nothing else moves. Said here, above the
            // faded conversation, so the wait reads as work and not as a click that missed.
            <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-4">
              <div
                role="status"
                data-testid="session-change"
                className="flex max-w-full items-center gap-2 rounded-full border border-zinc-200 bg-white/95 px-4 py-1.5 text-sm text-zinc-700 shadow-md dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-zinc-200"
              >
                <span aria-hidden="true" className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-600 dark:border-zinc-600 dark:border-t-zinc-200" />
                <span className="truncate">
                  {state.sessionChange.path === null
                    ? "Starting a new session…"
                    : state.sessionChange.title
                      ? `Opening “${state.sessionChange.title}”…`
                      : "Opening the session…"}
                </span>
                <span className="hidden shrink-0 text-zinc-500 sm:inline dark:text-zinc-400">extensions reload with it</span>
              </div>
            </div>
          )}
          {/* The drawer overlays the right side; padding keeps the conversation
              beside it rather than behind it, so a jump lands somewhere visible. */}
          <main
            ref={attachScroller}
            onScroll={evaluatePosition}
            // A gesture beats an animation: whichever of these the reader makes,
            // the return we were still animating stops being what they asked for.
            onWheel={handleScrollGesture}
            onTouchStart={handleScrollGesture}
            onKeyDown={handleScrollGesture}
            // A scrollbar drag starts here, and is the reader's as much as a wheel
            onPointerDown={handleScrollGesture}
            /* During a switch the outgoing conversation fades and holds rather than
               emptying: a blank pane makes a switch read as a page reload, which is
               the one thing this transition exists to avoid. No skeleton — the old
               content stays until the new arrives.
               `relative`: the containing block of what is positioned inside the transcript —
               screen-reader-only text (`sr-only` is `position: absolute`) first. Without it
               such text is placed against the page, at its spot far down the conversation,
               outside this scroller's clipping, and the page grows a second scrollbar. */
            className={`relative flex-1 overflow-y-auto transition-opacity duration-150 ${state.switching || state.sessionChange ? "opacity-40" : "opacity-100"} ${openSubAgent ? "md:pr-[34rem]" : analysisOpen || planShown ? "md:pr-[26rem]" : ""}`}
          >
            {/* In Safari, a layer of its own: opening or closing a side panel moves this column
                sideways, and Safari does not repaint the part of it that is scrolled out of sight,
                which is then found at its old place. A layer is moved whole. Not `transform`, which
                would hold `fixed` descendants; not in other browsers, where a layer without a
                background costs text its subpixel rendering. */}
            <div className="mx-auto flex max-w-3xl flex-col gap-3 px-4 py-6 supports-[font:-apple-system-body]:will-change-[opacity]">
              {state.items.length === 0 && (
                <div className="mt-24 text-center text-zinc-500 dark:text-zinc-400">
                  <div className="mb-2 text-4xl">{state.branding.title ?? "π"}</div>
                  {state.agentStarting ? (
                    // Files first: the tree and the files of this project work already;
                    // a message sent now is answered once the agent is up.
                    <p className="text-sm" role="status" data-testid="agent-starting">
                      Starting the agent… The project's files are ready.
                    </p>
                  ) : (
                    <p className="text-sm">{state.branding.welcome ?? "Send a message to start the agent."}</p>
                  )}
                </div>
              )}
              {state.olderHistory && <OlderMessages older={state.olderHistory} onLoad={loadOlder} />}
              {state.items.map((item, i) => {
                // Grouped even while tool calls are hidden: a jump shows them and opens the row at once.
                const group = filters.tools ? stepGroups.get(i) : undefined;
                const folded = group !== undefined && !group.steps.some((step) => openSteps.has(step.toolCallId));
                const row = group?.at === i && (
                  <StepsRow
                    steps={group.steps}
                    open={!folded}
                    onToggle={() =>
                      setOpenSteps((current) => {
                        const next = new Set(current);
                        if (folded) next.add(group.steps[0]!.toolCallId);
                        else for (const step of group.steps) next.delete(step.toolCallId);
                        return next;
                      })
                    }
                  />
                );
                // Scope keys to the session so component state (collapsed cards…)
                // never bleeds across session_replaced
                const key = `${state.sessionId}:${i}`;
                // `data-item-index` is what the analysis panel scrolls to; the ring
                // marks the arrival long enough to find it among its neighbours.
                const anchor = (content: React.ReactNode, anchorKey = key) => (
                  <Fragment key={anchorKey}>
                    {row}
                    <div
                      data-item-index={i}
                      hidden={folded}
                      // Used while it has its own card: it must not fold away under its reader later.
                      {...(item.kind === "tool" && !group && !filters.steps
                        ? { onClickCapture: () => setKeptSteps((current) => (current.has(item.toolCallId) ? current : new Set(current).add(item.toolCallId))) }
                        : {})}
                      className={`${folded ? "hidden" : "flex"} scroll-mt-4 flex-col gap-3 rounded-lg transition-shadow ${
                        highlightIndex === i ? "ring-2 ring-blue-400 dark:ring-blue-500" : ""
                      }`}
                    >
                      {content}
                    </div>
                  </Fragment>
                );
                if (item.kind === "user") {
                  const prompt = anchor(
                    <UserMessage
                      item={item}
                      // A prompt recovered from before the compaction point has no entry
                      // in the model's context to rewind to. Said here as well as implied
                      // by the missing entry id: the refusal is a decision, not an accident
                      // of how the item was built.
                      canEdit={!item.readOnly && !state.isStreaming && state.connected}
                      onEdit={editPrompt}
                      phone={phone}
                      enterSends={enterSends}
                    />,
                  );
                  return (
                    <Fragment key={key}>
                      {filesWrittenBefore(i)}
                      {prompt}
                    </Fragment>
                  );
                }
                if (item.kind === "compaction") {
                  return anchor(<CompactionBoundary item={item} />);
                }
                if (item.kind === "tool") {
                  if (!filters.tools) return null;
                  return anchor(
                    <ExtensionAppContext.Provider value={extensionAppAccess}>
                      <ToolCard item={item} dispatch={toolActions} />
                    </ExtensionAppContext.Provider>,
                    item.toolCallId ? `${state.sessionId}:${item.toolCallId}` : key,
                  );
                }
                if (item.kind === "custom") {
                  const about = state.subAgents.find((agent) => agent.id === item.subAgentId);
                  return anchor(<CustomMessageCard item={item} onOpenSubAgent={about && (() => readSubAgent(about.id))} />);
                }
                if (item.kind === "bash") {
                  return anchor(<BashExecutionCard item={item} onStop={abortUserBash} />, item.id ? `${state.sessionId}:bash:${item.id}` : key);
                }
                // Tool-call-only messages produce empty assistant items — and a
                // reasoning-only message is empty too while reasoning is hidden.
                // Nothing to show, but they are turns and carry usage, so the
                // analysis can point at one: a bare anchor keeps that jump from
                // landing nowhere. Decided per render from the blocks present, never
                // latched — a turn that holds only reasoning now may grow its answer
                // a token later.
                const visibleBlocks = filters.reasoning
                  ? item.blocks
                  : item.blocks.filter((block) => block.type !== "thinking");
                if (visibleBlocks.length === 0 && !item.errorMessage) {
                  return (
                    <Fragment key={key}>
                      {row}
                      <div data-item-index={i} className="sr-only" aria-hidden />
                    </Fragment>
                  );
                }
                return anchor(
                  <AssistantMessage
                    item={item}
                    hideReasoning={!filters.reasoning}
                    unfoldReasoning={filters.steps}
                    serverUrl={serverUrl}
                    token={authToken}
                    workspace={rawWorkspace}
                    onOpenFile={(path) => {
                      setDiffOnOpen(false);
                      openInViewer(path);
                    }}
                  />,
                );
              })}
              {filesWrittenBefore(state.items.length)}

              {/*
                The prompt this client just sent, until the server echoes it back.
                Dimmed and not editable: it has no persisted entry to rewind to,
                and it is a claim about what was sent, not yet a record of it.
              */}
              {state.pendingPrompt && (
                <div className="flex flex-col gap-3 opacity-60" data-pending-prompt>
                  <UserMessage
                    item={{ kind: "user", ...state.pendingPrompt }}
                    canEdit={false}
                    onEdit={() => {}}
                  />
                  {state.extensionsBinding ? (
                    // The server holds the message until the session's extensions have
                    // started, so a guard one of them loads applies to its first tool call.
                    <div className="flex items-center gap-3" data-testid="prompt-waiting-for-extensions">
                      <WorkingIndicator label="waiting for extensions to start…" />
                      <button
                        type="button"
                        // Back into the composer, unless the user has typed another message since.
                        onClick={() => cancelPendingPrompt(!drafts.current[boundKey ?? ""])}
                        className="text-xs text-zinc-500 dark:text-zinc-400 underline hover:text-zinc-700 dark:hover:text-zinc-300">
                        cancel
                      </button>
                    </div>
                  ) : (
                    <WorkingIndicator label="sending…" />
                  )}
                </div>
              )}

              {/*
                Working, on the same condition as the composer's stop button: a turn
                the user can stop is a turn that says it is running. It was drawn under
                the last user bubble before, which the first `assistant_start` ends —
                so a model that thinks before it writes left a stop button above an
                empty conversation, for as long as the thinking took.
              */}
              {state.isStreaming && !state.pendingPrompt && <WorkingIndicator label="working…" since={state.turnStartedAt} />}

              {/*
                Prompts waiting in the agent's queue. Not in the conversation yet — the
                agent has not read them — so they sit below the running turn, and the
                usual pencil rewrites one where it stands. Each joins the conversation
                above when the agent reads it.
              */}
              {state.queue.map((prompt) => (
                <UserMessage
                  key={prompt.id}
                  item={{ kind: "user", text: prompt.text, entryId: prompt.id, ...(prompt.images ? { images: prompt.images } : {}) }}
                  canEdit={prompt.editable && state.connected}
                  onEdit={(id, text) => editQueuedPrompt(id, text)}
                  phone={phone}
                  enterSends={enterSends}
                  queued={{ onRemove: () => removeQueuedPrompt(prompt.id), onDraftChange: trackQueuedDraft(prompt.id, prompt.text) }}
                />
              ))}
              {state.queue.length > 0 && (
                <SendQueueNow
                  isStreaming={state.isStreaming}
                  count={state.queue.length}
                  canSend={state.queue.every((prompt) => prompt.editable) && state.connected}
                  onSend={sendQueueNow}
                />
              )}

              {attachmentErrors.map((error, i) => (
                <div
                  key={`att${i}`}
                  className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300"
                >
                  {error}
                </div>
              ))}
              {exportError && (
                <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                  {exportError}
                </div>
              )}
              {state.errors.map((error, i) => (
                <div
                  key={i}
                  className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
                >
                  {error}
                </div>
              ))}
              <div ref={bottomRef} />
            </div>
          </main>
          {!phone && <ConversationMap marks={marks} scroller={scrollerElement} older={state.olderHistory ?? undefined} onJump={jumpToMessage} onLoadOlder={loadOlder} />}
          {/* Outside <main> on purpose: a child of the scroller travels with the
              transcript. Absolute against the `relative z-0` wrapper rather than
              `fixed`, which would resolve against the host page's viewport when
              this widget is embedded in one, not against the widget.

              `z-0` rather than `z-10`: the drawers that overlay the conversation
              sit at `z-10` and are rendered above this in the tree, so an equal
              level would let a control for the transcript paint over the panel
              covering it — full-width, on a narrow viewport. Still above the
              transcript, which is not positioned at all.

              The strip carries the same padding <main> takes beside an open
              drawer, so the button centres on the conversation the reader can
              see rather than on the region the drawer is sitting in. */}
          <div
            className={`pointer-events-none absolute inset-x-0 bottom-4 z-0 flex justify-center ${openSubAgent ? "md:pr-[34rem]" : analysisOpen || planShown ? "md:pr-[26rem]" : ""}`}
          >
          {!atBottom && (
            <button
              type="button"
              onClick={scrollToLatest}
              aria-label="Scroll to the latest message"
              className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-zinc-300 bg-white/95 px-3 py-1.5 text-xs text-zinc-600 shadow-lg backdrop-blur transition-colors hover:bg-zinc-50 motion-reduce:transition-none dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <span aria-hidden>↓</span>
              Latest
            </button>
          )}
          </div>
          </div>
          </div>
          </div>

          {terminalEnabled && (
            <div {...(phone ? { role: "region", "aria-label": "Terminal" } : {})} className={phone && terminalShown ? "absolute inset-0 z-[5] flex flex-col" : "min-w-0"} style={{ gridColumn: viewerBeside ? 2 : 1, gridRow: 2 }} inert={covered}>
            <TerminalPanel
              phone={phone}
              open={terminalShown}
              onClose={() => (phone ? setSurface("chat") : setTerminalOpen(false))}
              cwd={state.workspace?.root}
              confinedRoot={state.terminal?.confined ? (state.sandbox?.root ?? state.workspace?.root) : undefined}
              confinement={state.confinement?.terminal}
              unavailable={state.terminal?.unavailable}
              onSetWorkspaceRoot={(newRoot) => {
                if (openProject && !embedded) {
                  openProject(newRoot);
                } else if (state.sandbox) {
                  updateConfig({
                    sandbox: {
                      root: newRoot,
                      allowWrite: state.sandbox.allowWrite,
                      allowBash: state.sandbox.allowBash,
                      ...(state.sandbox.writableRoot ? { writableRoot: state.sandbox.writableRoot } : {}),
                    },
                  });
                } else {
                  // No sandbox configured on this server: keep unconstrained write and bash
                  updateConfig({
                    sandbox: {
                      root: newRoot,
                      allowWrite: true,
                      allowBash: true,
                    },
                  });
                }
              }}
              shells={state.terminal?.shells}
              openTerminal={openTerminal}
              sendTerminalInput={sendTerminalInput}
              getTerminalCwd={getTerminalCwd}
              resizeTerminal={resizeTerminal}
              closeTerminal={closeTerminal}
              subscribeTerminal={subscribeTerminal}
            />
            </div>
          )}

          <footer
            data-composer-area
            className={`min-w-0 border-t border-zinc-200 dark:border-zinc-800 ${phone ? "px-3 pb-1 pt-2" : "px-4 py-3"}`}
            inert={conversationHidden}
            style={{ gridColumn: viewerBeside ? 2 : 1, gridRow: 3 }}
          >
            <SandboxGrantNotices notices={state.sandboxGrants?.notices ?? []} onDismiss={dismissGrantNotice} connected={state.connected} />
            {(question || grant || extensionQuestion) && (
              <div className="mx-auto max-w-3xl">
                {question && <ExtensionDialog key={question.id} request={question} onRespond={respondToDialog} />}
                {grant && <SandboxGrantDialog key={grant.id} request={grant} onRespond={respondToGrant} connected={state.connected} />}
                {extensionQuestion && (
                  <ExtensionApprovalDialog
                    key={extensionQuestion.id}
                    question={extensionQuestion}
                    remaining={(state.extensionQuestions?.length ?? 1) - 1}
                    onAnswer={answerExtensionQuestion}
                    onView={(path) => openInViewer(path)}
                  />
                )}
              </div>
            )}
            {state.extensionAllowed && (
              <div
                role="status"
                data-testid="extension-allowed-notice"
                className="mx-auto mb-2 flex max-w-3xl items-center justify-between gap-2 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
              >
                <span>
                  {state.extensionAllowed.loaded
                    ? `${state.extensionAllowed.label} is allowed and loaded: the session was restarted with it.`
                    : `${state.extensionAllowed.label} is allowed: it loads with the next conversation, or when you restart the session.`}
                </span>
                <button type="button" className="text-xs underline" onClick={dismissExtensionAllowed}>
                  OK
                </button>
              </div>
            )}
            {unavailableShell && shellNoticeOpen && <ShellUnavailableDialog verdict={unavailableShell} onClose={() => setShellNoticeOpen(false)} />}
            {state.browser && !browserShown && <BrowserStrip view={state.browser} onShow={() => setBrowserWanted(true)} onStop={browserStop} />}
            <SubAgentStrip agents={state.subAgents} openId={watchedSubAgentId} onOpen={readSubAgent} onStop={stopSubAgent} />
            {/* Keep the composer mounted so an unanswered question cannot erase a draft. */}
            <div className="mx-auto max-w-3xl" hidden={!!(question || grant)}>
              <ExtensionWidgets widgets={state.widgets} placement="aboveEditor" controls={widgetControls} />
              <Composer
                // Remount on a project change so the restored draft becomes the
                // field's initial value; without the key React keeps the old text.
                key={boundKey ?? ""}
                initialDraft={drafts.current[boundKey ?? ""] ?? ""}
                onDraftChange={(text) => {
                  drafts.current[boundKey ?? ""] = text;
                }}
                isStreaming={state.isStreaming}
                connected={state.connected && state.conversationReady}
                commands={state.commands}
                fileSearch={state.fileSearch}
                argumentCompletions={state.argumentCompletions}
                onCompleteArguments={completeArguments}
                onClearArgumentCompletions={clearArgumentCompletions}
                prefill={state.editorPrefill}
                attachments={attachments}
                pendingUploads={pendingUploads}
                onAttach={(files) => void attachFiles(files)}
                onMentionPaths={setDraftMentions}
                onRemoveAttachment={handleRemoveAttachment}
                onSend={sendPrompt}
                onRunShell={runUserBash}
                shellAvailable={state.userShell}
                onAbort={abort}
                voice={state.voice}
                onTranscribe={transcribe}
                onSearchFiles={searchFiles}
                onClearFileSearch={clearFileSearch}
                phone={phone}
                enterSends={enterSends}
              />
              <ExtensionWidgets widgets={state.widgets} placement="belowEditor" />
              <ModelBar
                compact={phone}
                model={state.model}
                models={state.models}
                thinkingLevel={state.thinkingLevel}
                thinkingLevels={state.thinkingLevels}
                modelSupportsReasoning={state.modelSupportsReasoning}
                isStreaming={state.isStreaming}
                contextUsage={state.contextUsage}
                shellConfinement={state.confinement?.bash}
                {...(unavailableShell ? { onShellUnavailable: () => setShellNoticeOpen(true) } : {})}
                shellGrants={state.sandboxGrants?.active}
                {...(state.sandboxGrants
                  ? {
                      sandboxRules: state.sandboxRules,
                      sandboxRuleError: state.sandboxRuleError,
                      onGetSandboxRules: getSandboxRules,
                      onSetSandboxRule: setSandboxRule,
                      onRevokeSandboxRule: revokeSandboxRule,
                      ...(phone ? { onOpenSandboxRules: () => setPhoneSheet("sandbox") } : {}),
                    }
                  : {})}
                sessionUsage={usage}
                analysisOpen={analysisOpen}
                onToggleAnalysis={toggleAnalysis}
                isCompacting={state.isCompacting}
                onSetModel={setModel}
                onSetThinking={setThinking}
                onCompact={compact}
              />
            </div>
          </footer>
        </div>
        {state.browser && browserShown && (
          <BrowserPanel view={state.browser} frames={browserFrames} phone={phone} onInput={browserInput} onGiveBack={browserGiveBack} onStop={browserStop} onHide={() => setBrowserWanted(false)} />
        )}
        </div>
        {phone && !keyboard && (
          <PhoneNav
            surface={surface}
            onSelect={selectSurface}
            waitingElsewhere={waiting && conversationHidden}
            plan={planProgress}
            terminal={terminalEnabled}
          />
        )}
        {phone && <PhoneSheets header={phoneHeaderProps} usage={usage} onAnalyse={() => setAnalysisOpen(true)} sheet={phoneSheet} onOpen={setPhoneSheet} onClose={() => setPhoneSheet(null)} />}
        {phone && phoneSheet === "sandbox" && state.confinement?.bash && (
          <SandboxRulesSheet
            verdict={state.confinement.bash}
            grants={state.sandboxGrants?.active}
            state={state.sandboxRules ?? null}
            error={state.sandboxRuleError ?? null}
            onGetRules={getSandboxRules}
            onSet={setSandboxRule}
            onRevoke={revokeSandboxRule}
            onClose={() => setPhoneSheet(null)}
          />
        )}
        {phone && projectPicker && (
          <Sheet title="Open a project" onClose={closeProjectPicker}>
            <div className="p-3">{projectDirectoryPicker}</div>
          </Sheet>
        )}
      </div>

      <ExtensionNotifications notifications={state.notifications} onDismiss={dismissNotification} />
    </PhoneLayersContext.Provider>
    </DrawioFilesContext.Provider>
    </StructuredAppearanceContext.Provider>
    </ReplyConformanceContext.Provider>
    </ThemeContext.Provider>
  );
});

export default App;
