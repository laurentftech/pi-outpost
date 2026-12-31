import { controlCharacter, keySequence, type PhoneKey } from "../util/terminalKeys";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { ThemeContext } from "../theme/ThemeContext";
import type { ConfinementVerdict } from "@pi-outpost/shared";
import { ConfinementLock } from "./ConfinementLock";
import { terminalKeyboardHandler } from "./terminalKeyboard";
import { PanelResizeHandle, useResizablePanelWidth } from "./PanelResizeHandle";
import { TERMINAL_PANEL_HEIGHT } from "../util/panelWidth";
import type {
  TerminalCwdListener,
  TerminalDataListener,
  TerminalErrorListener,
  TerminalExitListener,
} from "../useAgent";

export interface TerminalPanelProps {
  /** The phone layout: the whole page, with the keys an on-screen keyboard lacks. */
  phone?: boolean;
  open: boolean;
  onClose(): void;
  cwd?: string;
  /** Set when every terminal runs inside a sandbox runner: the root it is confined to. */
  confinedRoot?: string;
  /** Whether that confinement was seen holding: the badge is drawn from it. */
  confinement?: ConfinementVerdict;
  /** Why no terminal can be opened (the configured sandbox runner is unusable). */
  unavailable?: string;
  onSetWorkspaceRoot?(root: string): void;
  shells?: Array<{ id: string; label: string }>;
  openTerminal?(terminalId: string, cwd?: string, cols?: number, rows?: number, shellId?: string): void;
  sendTerminalInput?(terminalId: string, data: string): void;
  getTerminalCwd?(terminalId: string): void;
  resizeTerminal?(terminalId: string, cols: number, rows: number): void;
  closeTerminal?(terminalId: string): void;
  subscribeTerminal?(
    terminalId: string,
    callbacks: {
      onData?: TerminalDataListener;
      onCwd?: TerminalCwdListener;
      onExit?: TerminalExitListener;
      onError?: TerminalErrorListener;
    },
  ): () => void;
}

interface TabItem {
  shellId?: string;
  id: string;
  title: string;
}

interface SingleTerminalViewProps {
  shellId?: string;
  id: string;
  cwd?: string;
  isActive: boolean;
  isPanelOpen: boolean;
  /**
   * True while a tab is being renamed anywhere in the panel.
   *
   * The terminal takes focus back when it becomes the active tab, 50 ms after the fact.
   * Double-clicking a tab to rename it also activates it, so that timer lands in the
   * middle of typing: the rename input blurs, `onBlur` commits, and the field is
   * unmounted from under the user — with whatever they had typed so far. Focus is worth
   * having, and not at the price of a name.
   */
  renaming: boolean;
  openTerminal?: TerminalPanelProps["openTerminal"];
  sendTerminalInput?: TerminalPanelProps["sendTerminalInput"];
  getTerminalCwd?: TerminalPanelProps["getTerminalCwd"];
  resizeTerminal?: TerminalPanelProps["resizeTerminal"];
  closeTerminal?: TerminalPanelProps["closeTerminal"];
  subscribeTerminal?: TerminalPanelProps["subscribeTerminal"];
  onCwdUpdate(id: string, cwd: string): void;
  registerClear(id: string, fn: () => void): void;
  /** Hands out this terminal's keys, for those typed outside it. */
  registerKeys(id: string, press: (key: PhoneKey) => void): void;
  /** Whether Control is held for the next character, and letting go of it. */
  takeControl(): boolean;
}

const DARK_THEME = {
  background: "#09090b",
  foreground: "#f4f4f5",
  cursor: "#38bdf8",
  cursorAccent: "#09090b",
  selectionBackground: "rgba(56, 189, 248, 0.3)",
  black: "#27272a",
  red: "#f87171",
  green: "#4ade80",
  yellow: "#facc15",
  blue: "#60a5fa",
  magenta: "#c084fc",
  cyan: "#38bdf8",
  white: "#f4f4f5",
  brightBlack: "#52525b",
  brightRed: "#ef4444",
  brightGreen: "#22c55e",
  brightYellow: "#eab308",
  brightBlue: "#3b82f6",
  brightMagenta: "#a855f7",
  brightCyan: "#06b6d4",
  brightWhite: "#ffffff",
};

const LIGHT_THEME = {
  background: "#ffffff",
  foreground: "#18181b",
  cursor: "#0284c7",
  cursorAccent: "#ffffff",
  selectionBackground: "rgba(2, 132, 199, 0.2)",
  black: "#18181b",
  red: "#dc2626",
  green: "#16a34a",
  yellow: "#ca8a04",
  blue: "#2563eb",
  magenta: "#9333ea",
  cyan: "#0891b2",
  white: "#e4e4e7",
  brightBlack: "#71717a",
  brightRed: "#b91c1c",
  brightGreen: "#15803d",
  brightYellow: "#a16207",
  brightBlue: "#1d4ed8",
  brightMagenta: "#7e22ce",
  brightCyan: "#0e7490",
  brightWhite: "#27272a",
};

function shortenPath(p: string): string {
  if (!p) return "";
  const parts = p.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 3) return p;
  return "…/" + parts.slice(-3).join("/");
}

const PHONE_KEY = "min-w-0 flex-1 rounded-lg font-mono text-sm text-zinc-700 active:bg-zinc-200 dark:text-zinc-200 dark:active:bg-zinc-700";
const PHONE_KEYS: { key: PhoneKey; name: string; face: string }[] = [
  { key: "escape", name: "Esc", face: "Esc" },
  { key: "tab", name: "Tab", face: "Tab" },
  { key: "up", name: "Up", face: "↑" },
  { key: "down", name: "Down", face: "↓" },
  { key: "left", name: "Left", face: "←" },
  { key: "right", name: "Right", face: "→" },
];

function SingleTerminalView({
  id,
  shellId,
  cwd,
  isActive,
  isPanelOpen,
  renaming,
  openTerminal,
  sendTerminalInput,
  getTerminalCwd,
  resizeTerminal,
  closeTerminal,
  subscribeTerminal,
  onCwdUpdate,
  registerClear,
  registerKeys,
  takeControl,
}: SingleTerminalViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const theme = useContext(ThemeContext);
  const isDark = theme === "dark";

  const callbacksRef = useRef({
    cwd,
    openTerminal,
    sendTerminalInput,
    getTerminalCwd,
    resizeTerminal,
    closeTerminal,
    subscribeTerminal,
    onCwdUpdate,
    registerClear,
    registerKeys,
    takeControl,
  });

  callbacksRef.current = {
    cwd,
    openTerminal,
    sendTerminalInput,
    getTerminalCwd,
    resizeTerminal,
    closeTerminal,
    subscribeTerminal,
    onCwdUpdate,
    registerClear,
    registerKeys,
    takeControl,
  };

  // Dynamic theme update without unmounting / restarting the shell
  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.options.theme = isDark ? DARK_THEME : LIGHT_THEME;
    }
  }, [isDark]);

  useEffect(() => {
    if (!containerRef.current) return;

    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: "block",
      fontSize: 13,
      fontFamily: "'JetBrains Mono', 'Fira Code', ui-monospace, Menlo, Monaco, 'Courier New', monospace",
      lineHeight: 1.2,
      theme: isDark ? DARK_THEME : LIGHT_THEME,
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(new WebLinksAddon());

    term.open(containerRef.current);
    fitAddon.fit();

    term.attachCustomKeyEventHandler(terminalKeyboardHandler(
      term,
      text => navigator.clipboard.writeText(text),
      () => term.writeln("\r\n[Clipboard copy was refused by the browser.]"),
    ));

    terminalRef.current = term;
    fitAddonRef.current = fitAddon;

    // Register clear handler
    callbacksRef.current.registerClear(id, () => {
      term.clear();
    });

    callbacksRef.current.registerKeys(id, (key) => {
      term.input(keySequence(key, { control: callbacksRef.current.takeControl(), applicationCursor: term.modes.applicationCursorKeysMode }));
    });

    // Notify server to spawn shell
    callbacksRef.current.openTerminal?.(id, callbacksRef.current.cwd, term.cols, term.rows, ...(shellId ? [shellId] as const : []));

    let cwdDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    let lastCwdQueryTime = 0;

    const requestCwdThrottled = () => {
      const now = Date.now();
      if (now - lastCwdQueryTime < 1000) {
        if (!cwdDebounceTimer) {
          cwdDebounceTimer = setTimeout(() => {
            cwdDebounceTimer = null;
            lastCwdQueryTime = Date.now();
            callbacksRef.current.getTerminalCwd?.(id);
          }, 1000 - (now - lastCwdQueryTime));
        }
        return;
      }
      lastCwdQueryTime = now;
      callbacksRef.current.getTerminalCwd?.(id);
    };

    // Keystrokes to server
    const dataDispose = term.onData((typed) => {
      // One character is something typed; the terminal's own replies to the shell are longer.
      const data = typed.length === 1 && callbacksRef.current.takeControl() ? controlCharacter(typed) : typed;
      callbacksRef.current.sendTerminalInput?.(id, data);
      // When enter is pressed, query cwd with throttling
      if (data.includes("\r") || data.includes("\n")) {
        requestCwdThrottled();
      }
    });

    // Output from server
    const unsubscribe = callbacksRef.current.subscribeTerminal?.(id, {
      onData: (data) => {
        term.write(data);
        // Extract OSC 7 (current directory notification) if emitted by shell
        const osc7Match = data.match(/\x1b\]7;file:\/\/[^/]*([^\x07\x1b]+)(?:\x07|\x1b\\)/);
        if (osc7Match && osc7Match[1]) {
          try {
            const decodedPath = decodeURIComponent(osc7Match[1]);
            callbacksRef.current.onCwdUpdate(id, decodedPath);
          } catch {
            // Ignore
          }
        }
      },
      onCwd: (newCwd) => {
        callbacksRef.current.onCwdUpdate(id, newCwd);
      },
      onExit: (exitCode) => {
        term.writeln(`\r\n\x1b[90m[Process completed (exit code ${exitCode ?? 0})]\x1b[0m`);
      },
      onError: (message) => {
        term.writeln(`\r\n\x1b[31m[Terminal error: ${message}]\x1b[0m`);
      },
    }) ?? (() => {});

    // Resize observer
    const resizeObserver = new ResizeObserver(() => {
      if (containerRef.current && containerRef.current.clientWidth > 0 && containerRef.current.clientHeight > 0) {
        try {
          fitAddon.fit();
          if (term.cols > 0 && term.rows > 0) {
            callbacksRef.current.resizeTerminal?.(id, term.cols, term.rows);
          }
        } catch {
          // Ignore transient resize errors
        }
      }
    });

    resizeObserver.observe(containerRef.current);

    return () => {
      dataDispose.dispose();
      unsubscribe();
      resizeObserver.disconnect();
      term.dispose();
      callbacksRef.current.closeTerminal?.(id);
    };
  }, [id]);

  // When active tab changes or panel becomes visible, refit, focus, and refresh cwd
  useEffect(() => {
    if (renaming) return;
    if (isPanelOpen && isActive && fitAddonRef.current && terminalRef.current && containerRef.current) {
      callbacksRef.current.getTerminalCwd?.(id);
      const timer = setTimeout(() => {
        try {
          fitAddonRef.current?.fit();
          terminalRef.current?.focus();
        } catch {
          // Ignore
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isPanelOpen, isActive, id, renaming]);

  return (
    <div
      ref={containerRef}
      className={`h-full w-full p-2 bg-white dark:bg-zinc-950 overflow-hidden ${isActive ? "block" : "hidden"}`}
    />
  );
}

export function TerminalPanel({
  phone = false,
  shells,
  open,
  onClose,
  cwd,
  confinedRoot,
  confinement,
  unavailable,
  onSetWorkspaceRoot,
  openTerminal,
  sendTerminalInput,
  getTerminalCwd,
  resizeTerminal,
  closeTerminal,
  subscribeTerminal,
}: TerminalPanelProps) {
  const [selectedShellId, setSelectedShellId] = useState("");
  const shellId = shells?.some(shell => shell.id === selectedShellId) ? selectedShellId : "";
  const [hasBeenOpened, setHasBeenOpened] = useState(open);

  useEffect(() => {
    if (open) setHasBeenOpened(true);
  }, [open]);

  const [tabs, setTabs] = useState<TabItem[]>([{ id: "term-1", title: "terminal 1" }]);
  const [activeTabId, setActiveTabId] = useState<string>("term-1");
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [cwdMap, setCwdMap] = useState<Record<string, string>>({});
  const [isMaximized, setIsMaximized] = useState(false);
  const heightResize = useResizablePanelWidth(TERMINAL_PANEL_HEIGHT, "y");
  const [syncedConfirm, setSyncedConfirm] = useState(false);
  const syncedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(syncedTimer.current), []);
  const clearHandlersRef = useRef<Map<string, () => void>>(new Map());

  const keysRef = useRef<Map<string, (key: PhoneKey) => void>>(new Map());
  const registerKeys = useCallback((id: string, press: (key: PhoneKey) => void) => {
    keysRef.current.set(id, press);
  }, []);
  // In a ref for the terminal's listener, which lives as long as its shell, and in state for the key.
  const controlRef = useRef(false);
  const [control, setControl] = useState(false);
  const holdControl = (held: boolean) => {
    controlRef.current = held;
    setControl(held);
  };
  const takeControl = useCallback(() => {
    const held = controlRef.current;
    if (held) holdControl(false);
    return held;
  }, []);

  const registerClear = useCallback((id: string, fn: () => void) => {
    clearHandlersRef.current.set(id, fn);
  }, []);

  const handleCwdUpdate = useCallback((id: string, newCwd: string) => {
    setCwdMap((prev) => ({ ...prev, [id]: newCwd }));
  }, []);

  const addTab = useCallback(() => {
    const nextNum = tabs.length + 1;
    const newId = `term-${crypto.randomUUID()}`;
    const newTab: TabItem = { id: newId, title: `terminal ${nextNum}`, ...(shellId ? { shellId } : {}) };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newId);
  }, [tabs.length, shellId]);

  const removeTab = useCallback(
    (idToRemove: string, e: React.MouseEvent) => {
      e.stopPropagation();
      if (tabs.length <= 1) {
        onClose();
        return;
      }
      setTabs((prev) => {
        const nextTabs = prev.filter((t) => t.id !== idToRemove);
        if (activeTabId === idToRemove) {
          const idx = prev.findIndex((t) => t.id === idToRemove);
          const nextActive = nextTabs[Math.max(0, idx - 1)]?.id ?? nextTabs[0]?.id;
          setActiveTabId(nextActive);
        }
        return nextTabs;
      });
      clearHandlersRef.current.delete(idToRemove);
      keysRef.current.delete(idToRemove);
      setCwdMap((prev) => {
        const copy = { ...prev };
        delete copy[idToRemove];
        return copy;
      });
    },
    [tabs.length, activeTabId, onClose],
  );

  const startRenameTab = (tab: TabItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingTabId(tab.id);
    setEditingTitle(tab.title);
  };

  const commitRenameTab = () => {
    if (editingTabId) {
      const trimmed = editingTitle.trim();
      if (trimmed) {
        setTabs((prev) =>
          prev.map((t) => (t.id === editingTabId ? { ...t, title: trimmed } : t)),
        );
      }
      setEditingTabId(null);
    }
  };

  const handleKeyDownRename = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      commitRenameTab();
    } else if (e.key === "Escape") {
      setEditingTabId(null);
    }
  };

    const handleClearCurrent = useCallback(() => {
    const fn = clearHandlersRef.current.get(activeTabId);
    if (fn) fn();
  }, [activeTabId]);

  const activeCwd = cwdMap[activeTabId] || cwd || "";

  const handleSyncToWorkspace = () => {
    if (activeCwd && onSetWorkspaceRoot) {
      if (activeCwd === "/" || activeCwd === "\\" || /^[A-Za-z]:[\\/]?$/.test(activeCwd)) {
        if (!window.confirm(`Open root filesystem "${activeCwd}" as the workspace project?`)) {
          return;
        }
      }
      onSetWorkspaceRoot(activeCwd);
      setSyncedConfirm(true);
      clearTimeout(syncedTimer.current);
      syncedTimer.current = setTimeout(() => setSyncedConfirm(false), 2000);
    }
  };

  if (!hasBeenOpened) return null;

  return (
    <div
      style={phone ? undefined : { height: isMaximized ? "85vh" : heightResize.width, maxHeight: isMaximized ? "85vh" : "65vh" }}
      className={`flex-col bg-zinc-100 dark:bg-zinc-900 ${open ? "flex" : "hidden"} ${
        phone ? "min-h-0 flex-1" : "relative z-20 shrink-0 border-t border-zinc-200 dark:border-zinc-800"
      }`}
    >
      {!phone && !isMaximized && <PanelResizeHandle axis="y" label="Resize Terminal panel" width={heightResize.width} config={TERMINAL_PANEL_HEIGHT} separatorProps={heightResize.separatorProps} />}
      {/* Terminal Toolbar */}
      <div className="flex items-center justify-between px-2 py-1 border-b border-zinc-200 dark:border-zinc-800 select-none bg-zinc-50 dark:bg-zinc-950 text-xs">
        {/* Left: Tab list */}
        <div className="flex items-center space-x-1 overflow-x-auto min-w-0">
          <div className="flex items-center space-x-1">
            {tabs.map((tab) => {
              const isActive = tab.id === activeTabId;
              const isEditing = tab.id === editingTabId;
              return (
                <div
                  key={tab.id}
                  onClick={() => setActiveTabId(tab.id)}
                  onDoubleClick={(e) => startRenameTab(tab, e)}
                  title="Double-click to rename tab"
                  className={`flex items-center space-x-1 px-2.5 py-1 rounded text-xs cursor-pointer transition-colors ${
                    isActive
                      ? "bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-medium shadow-sm"
                      : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200 hover:bg-zinc-200/50 dark:hover:bg-zinc-800/50"
                  }`}
                >
                  {isEditing ? (
                    <input
                      type="text"
                      data-testid="terminal-tab-rename-input"
                      value={editingTitle}
                      autoFocus
                      onChange={(e) => setEditingTitle(e.target.value)}
                      onBlur={commitRenameTab}
                      onKeyDown={handleKeyDownRename}
                      className="bg-transparent border border-sky-500 rounded px-1 py-0 text-xs font-mono outline-none text-zinc-900 dark:text-zinc-100 w-24"
                    />
                  ) : (
                    <span>{tab.title}</span>
                  )}
                  {tabs.length > 1 && (
                    <span
                      onClick={(e) => removeTab(tab.id, e)}
                      role="button"
                      tabIndex={0}
                      aria-label="Close terminal tab"
                      className="ml-1 hover:text-red-500 rounded p-0.5 hover:bg-zinc-200 dark:hover:bg-zinc-700"
                    >
                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          {shells && shells.length > 0 && (
            <select aria-label="Shell for new terminal" value={shellId} onChange={event => setSelectedShellId(event.target.value)} disabled={!!unavailable}
              className="min-w-0 max-w-40 rounded border border-zinc-300 bg-zinc-50 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200">
              <option value="">Default shell</option>
              {shells.map(shell => <option key={shell.id} value={shell.id}>{shell.label}</option>)}
            </select>
          )}
          <button
            onClick={addTab}
            type="button"
            title="New Terminal Tab"
            className="p-1 rounded text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
          </button>
        </div>

        {confinedRoot && !unavailable && (
          // Closed only once the canary saw the limits hold; until it answers, "checking".
          <ConfinementLock verdict={confinement ?? { state: "checking", runner: "" }} surface="terminal" root={shortenPath(confinedRoot)} />
        )}

        {/* Center: Current PWD & Open as Project button */}
        {activeCwd && (
          <div className="hidden md:flex items-center space-x-1.5 px-2 text-xs font-mono text-zinc-500 dark:text-zinc-400">
            {onSetWorkspaceRoot && (
              <button
                onClick={handleSyncToWorkspace}
                type="button"
                title={`Open "${activeCwd}" as the workspace project and reposition the LLM agent`}
                className={`flex items-center space-x-1 px-1.5 py-0.5 rounded text-[11px] font-sans transition-colors ${
                  syncedConfirm
                    ? "bg-emerald-500 text-white font-medium"
                    : "bg-zinc-200/80 hover:bg-sky-500 hover:text-white dark:bg-zinc-800 dark:hover:bg-sky-600 dark:hover:text-white text-zinc-700 dark:text-zinc-300"
                }`}
              >
                <span>
                  {syncedConfirm
                    ? "✓ Project opened"
                    : `📁 ${shortenPath(activeCwd)} → open as project`}
                </span>
              </button>
            )}
          </div>
        )}

        {/* Right: Actions */}
        <div className="flex items-center space-x-1 text-zinc-500 dark:text-zinc-400">
          <button
            onClick={handleClearCurrent}
            type="button"
            title="Clear Terminal Output"
            className="p-1 rounded hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
              />
            </svg>
          </button>
          {!phone && (
            <button
              onClick={() => setIsMaximized((prev) => !prev)}
              type="button"
              title={isMaximized ? "Restore Terminal Panel" : "Maximize Terminal Panel"}
              className="p-1 rounded hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60"
            >
              {isMaximized ? (
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              ) : (
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                </svg>
              )}
            </button>
          )}
          <button
            onClick={onClose}
            type="button"
            title={phone ? "Back to the conversation" : "Minimize Terminal Panel (Ctrl+`)"}
            className="p-1 rounded hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/60"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {/* Terminal active view */}
      <div className="flex-1 min-h-0 relative">
        {/* An unusable sandbox runner means no shell at all — not one that is asked for
            and refused, and never one that runs outside it. */}
        {unavailable ? (
          <div role="status" data-testid="terminal-unavailable" className="p-3 text-xs text-amber-700 dark:text-amber-300">
            <p className="font-medium">The terminal is unavailable.</p>
            <p className="mt-1 break-words font-mono">{unavailable}</p>
          </div>
        ) : tabs.map((tab) => (
          <SingleTerminalView
            key={tab.id}
            id={tab.id}
            shellId={tab.shellId}
            cwd={cwd}
            isActive={tab.id === activeTabId}
            isPanelOpen={open}
            renaming={editingTabId !== null}
            openTerminal={openTerminal}
            sendTerminalInput={sendTerminalInput}
            getTerminalCwd={getTerminalCwd}
            resizeTerminal={resizeTerminal}
            closeTerminal={closeTerminal}
            subscribeTerminal={subscribeTerminal}
            onCwdUpdate={handleCwdUpdate}
            registerClear={registerClear}
            registerKeys={registerKeys}
            takeControl={takeControl}
          />
        ))}
      </div>
      {phone && !unavailable && (
        <div
          role="toolbar"
          aria-label="Terminal keys"
          // The terminal keeps the focus, so the on-screen keyboard stays up.
          onMouseDown={(event) => event.preventDefault()}
          className="flex shrink-0 border-t border-zinc-200 bg-zinc-50 px-1 py-1 dark:border-zinc-800 dark:bg-zinc-900"
        >
          {PHONE_KEYS.map(({ key, name, face }) => (
            <button key={key} type="button" aria-label={name} onClick={() => keysRef.current.get(activeTabId)?.(key)} className={PHONE_KEY}>
              {face}
            </button>
          ))}
          <button
            type="button"
            aria-label="Ctrl, for the next key"
            aria-pressed={control}
            onClick={() => holdControl(!control)}
            className={`${PHONE_KEY} ${control ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : ""}`}
          >
            Ctrl
          </button>
        </div>
      )}
    </div>
  );
}
