import { Credits } from "./Credits";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PiPackageInfo, ProjectExtensionDecision } from "@pi-outpost/shared";
import type { AgentState } from "../useAgent";
import { PiPackages, type PiPackageEdits } from "./PiPackages";
import { ProjectExtensionDecisions } from "./ProjectExtensionDecisions";
import { RestartNeeded } from "./RestartNeeded";
import { useClickOutside } from "../util/clickOutside";
import { ServerPathPicker } from "./ServerPathPicker";
import { AgentResourceManager } from "./AgentResourceManager";
import type { AgentResourceOperationState, GitHostCredentialState, ServerBrowseState, SettingsApplyState } from "../useAgent";
import { GitHostList } from "./GitHostCredentialPrompt";
import type { AgentResourceInventory, GitUnavailable } from "@pi-outpost/shared";
import type { CredentialStatus } from "@pi-outpost/shared";
import { LoginFlow } from "./LoginFlow";
import type { LoginFlowState } from "../useAgent";
import { HEADER_CONTROL } from "./headerControl";
import { keepInViewport } from "../util/keepInViewport";

interface SandboxConfig {
  root: string;
  allowWrite: boolean;
  allowBash: boolean;
  writableRoot?: string;
  locks?: { root?: boolean; allowWrite?: boolean; allowBash?: boolean; writableRoot?: boolean };
  /** The directory this project is actually confined to. */
  projectRoot?: string;
  /** False with several projects open, or from any project but the server's own: permissions only. */
  rootEditable?: boolean;
}

/**
 * A copy in a stable order.
 *
 * The server sorts what it sends today, but the menu is what the reader looks at:
 * a list that reorders between two openings because a runtime changed its mind is
 * a list nobody can scan. Sorting here makes that independent of the wire.
 */
function sorted(values: string[]): string[] {
  return [...values].sort((a, b) => a.localeCompare(b));
}

function credentialSourceHint(source: string | undefined, label: string | undefined): string {
  if (source === "models_json_key") return "This key is managed in models.json. Remove it from that provider configuration.";
  if (source === "environment") return `This key comes from ${label ?? "the server environment"}. Remove it from there.`;
  return `This key is managed by ${label ?? source ?? "the provider runtime"}. Remove it from that source.`;
}

function credentialSourceLabel(source: string | undefined, label: string | undefined): string | undefined {
  if (source === "models_json_key") return "models.json";
  return label ?? source;
}

/** Which path field the directory picker is currently open for. */
type PickerField = "root" | "writableRoot";

interface SettingsMenuProps {
  credentials?: CredentialStatus | null;
  login?: LoginFlowState | null;
  onStartLogin?: (provider: string, method: "oauth" | "api_key") => void;
  onAnswerLogin?: (value: string) => void;
  onCancelLogin?: () => void;
  onDismissLogin?: () => void;
  onLogoutProvider?: (provider: string) => void;
  /** The Git host credential last asked to be stored or removed (git-host-credentials). */
  gitHostCredential?: GitHostCredentialState | null;
  onSetGitHostCredential?: (host: string, username: string, secret: string) => string;
  onRemoveGitHostCredential?: (host: string) => string;
  /**
   * Extension files the runtime reported loading, or null when it cannot report an
   * inventory. Null is not the empty list — see the extensions section below.
   */
  extensionPaths: string[] | null;
  /**
   * Extension paths from the configuration file. Shown so an operator can see what
   * is loaded and why, never editable here: they are the deployment's.
   */
  configuredExtensionPaths: string[];
  /** Extension paths added through Settings — the editable list. */
  userExtensionPaths: string[];
  /** When true the deployment forbids editing them, and no control is drawn. */
  extensionLock: boolean;
  /** The npm pi packages the agent loads, and the update and restart they offer. */
  piPackages?: PiPackageInfo[] | null;
  piPackageUpdate?: AgentState["piPackageUpdate"];
  /** Adding and removing packages; absent, the list offers updates only. */
  piPackageEdits?: PiPackageEdits;
  /** The standalone interface may restart the server; a widget may not. */
  canRestartServer?: boolean;
  /** "Connect a phone", where the interface offers it. */
  connectPhone?: ReactNode;
  serverRestarting?: boolean;
  onCheckPiPackages?: () => void;
  onUpdatePiPackage?: (source: string) => void;
  /** This project's decisions on its extensions (`project-extension-approval`). */
  extensionDecisions?: ProjectExtensionDecision[] | null;
  onGetExtensionDecisions?: () => void;
  onWithdrawExtensionDecision?: (kind: "file" | "package" | "mcp", key: string) => void;
  onRestartServer?: () => void;
  /** What waits on a restart to run. */
  restartNeeded?: string[];
  tools: { name: string; active: boolean }[];
  commands: { name: string; source: string }[];
  sandbox: SandboxConfig | null;
  /**
   * Whether this interface shows the roots at all. The standalone app with several
   * projects open says no: a root there reads as every project's, and is not.
   */
  showRoots?: boolean;
  /**
   * Why git is unavailable, or null when it is available.
   *
   * Shown here because this is where a user goes when a feature is missing, and
   * because the alternative — hiding every git affordance and saying nothing — makes
   * an unrunnable executable indistinguishable from a directory that was never a
   * repository. One of those is a five-second fix; the other is not a fault at all.
   */
  gitUnavailable: GitUnavailable | null;
  /**
   * Skill paths added through Settings — the only ones this menu shows. The
   * configuration file's own `skillPaths` are the deployment's business: they
   * load either way, their skills appear in the inventory above, and they are
   * neither listed nor removable here.
   */
  userSkillPaths: string[];
  /** The open server-directory listing, or null when no picker is open. */
  serverBrowse: ServerBrowseState | null;
  /** Another picker in the header opened: close this one rather than stack it. */
  pickerBlocked?: boolean;
  /** Opening this picker, so whoever coordinates the header can close the others. */
  onPickerOpened?: () => void;
  /** In-flight apply, so the menu can stay open and say why one was refused. */
  applyState: SettingsApplyState | null;
  agentResources?: AgentResourceInventory | null;
  agentResourceOperations?: AgentResourceOperationState;
  versions?: { piOutpost: string; piSdk?: string; agent?: string } | null;
  onBrowseServerPath: (path: string) => void;
  onCloseServerBrowser: () => void;
  onRestartSession?: () => void;
  onUpdateConfig: (update: {
    sandbox?: SandboxConfig;
    userSkillPaths?: string[];
    userExtensionPaths?: string[];
  }) => void;
  onSuggestAgentResourceClonePath?: (repositoryUrl: string) => void;
  onCloneAgentResourceRepository?: (repositoryUrl: string, destinationPath: string) => void;
  onEnrollAgentResourceRepository?: (previewToken: string, skillRoots: string[], extensionRoots: string[], enabledSkills?: string[]) => void;
  onSetAgentResourceSkills?: (repositoryId: string, enabledSkills: string[]) => void;
  onRemoveAgentResourceRepository?: (repositoryId: string) => void;
  onRefreshAgentResourceRepositories?: (repositoryId?: string) => void;
  onUpdateAgentResourceRepository?: (
    repositoryId: string,
    assessmentToken: string,
    localRevision: string,
    upstreamRevision: string,
    allowExecutableChanges?: boolean,
  ) => void;
}

export function SettingsMenu({
  credentials, login, onStartLogin, onAnswerLogin, onCancelLogin, onDismissLogin, onLogoutProvider,
  gitHostCredential, onSetGitHostCredential, onRemoveGitHostCredential,
  extensionPaths,
  configuredExtensionPaths,
  userExtensionPaths,
  extensionLock,
  piPackages = null,
  piPackageUpdate = null,
  piPackageEdits,
  canRestartServer = false,
  connectPhone,
  serverRestarting = false,
  onCheckPiPackages,
  onUpdatePiPackage,
  extensionDecisions = null,
  onGetExtensionDecisions,
  onWithdrawExtensionDecision,
  onRestartServer,
  onRestartSession,
  restartNeeded = [],
  tools,
  commands,
  sandbox,
  showRoots = true,
  gitUnavailable,
  userSkillPaths,
  serverBrowse,
  pickerBlocked = false,
  onPickerOpened,
  applyState,
  agentResources = null,
  agentResourceOperations = { clonePath: null, preview: null, enrollment: null, refresh: null, updates: {}, skills: {}, removals: {} },
  versions,
  onBrowseServerPath,
  onCloseServerBrowser,
  onUpdateConfig,
  onSuggestAgentResourceClonePath = () => {},
  onCloneAgentResourceRepository = () => {},
  onEnrollAgentResourceRepository = () => {},
  onSetAgentResourceSkills = () => {},
  onRemoveAgentResourceRepository = () => {},
  onRefreshAgentResourceRepositories = () => {},
  onUpdateAgentResourceRepository = () => {},
}: SettingsMenuProps) {
  const [open, setOpen] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const providerPanelRefs = useRef(new Map<string, HTMLDetailsElement>());
  const [resourcesOpen, setResourcesOpen] = useState(false);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const [sandboxRoot, setSandboxRoot] = useState("");
  const [sandboxWritableRoot, setSandboxWritableRoot] = useState("");
  const [sandboxAllowWrite, setSandboxAllowWrite] = useState(false);
  const [sandboxAllowBash, setSandboxAllowBash] = useState(false);
  const [picking, setPicking] = useState<PickerField | null>(null);

  const handleProviderLogin = (provider: string, method: "oauth" | "api_key") => {
    if (login && !login.done) {
      onCancelLogin?.();
      onDismissLogin?.();
      const activeProviderPanel = providerPanelRefs.current.get(login.provider);
      if (activeProviderPanel) activeProviderPanel.open = false;
      return;
    }
    onStartLogin?.(provider, method);
  };

  useEffect(() => {
    // Yield to whichever picker opened after this one: two open at once would
    // compete for the single server-browse listing behind them.
    //
    // This picker only. The control that just opened has already asked for its
    // own listing, and releasing the shared one here would discard the request it
    // is waiting on — leaving the new picker up with nothing in it.
    if (pickerBlocked && picking !== null) setPicking(null);
  }, [pickerBlocked, picking]);
  // Only when this menu is actually open. The handler runs on every mousedown
  // anywhere else in the app, and `close()` releases the shared server-browse
  // listing — so an unconditional call took the listing out from under whichever
  // other control was walking it, on the first click inside that control.
  const ref = useClickOutside(() => {
    if (open || picking !== null) close();
  });
  const activeTools = tools.filter((tool) => tool.active);
  const inactiveTools = tools.filter((tool) => !tool.active);
  const skills = commands.filter((command) => command.source === "skill");
  const sortedTools = [...tools].sort(
    (a, b) => a.name.localeCompare(b.name) || Number(b.active) - Number(a.active),
  );
  const applying = applyState?.status === "applying";
  const applyError = applyState?.status === "error" ? applyState.message : null;

  // Sync local state when sandbox config changes (e.g. after apply ack)
  useEffect(() => {
    if (sandbox) {
      setSandboxRoot(sandbox.root);
      setSandboxWritableRoot(sandbox.writableRoot ?? "");
      setSandboxAllowWrite(sandbox.allowWrite);
      setSandboxAllowBash(sandbox.allowBash);
    }
  }, [sandbox]);

  // Same for the skill paths this menu owns: the server's list is the truth, and a
  // refused apply leaves it exactly as it was — which is what the draft resets to.
  // Close on a *successful* apply only. A refusal keeps the menu up with the
  // server's reason on it — the previous version closed on send, so the one
  // message explaining why nothing happened landed behind a closed menu.
  const wasApplying = useRef(false);
  useEffect(() => {
    if (wasApplying.current && applyState === null) close();
    wasApplying.current = applying;
  }, [applyState, applying]);

  function close() {
    setCreditsOpen(false);
    setOpen(false);
    setPicking(null);
    onCloseServerBrowser();
  }

  /** Open the picker for one field, starting from whatever that field points at. */
  function startPicking(field: PickerField, from: string) {
    onPickerOpened?.();
    setPicking(field);
    onBrowseServerPath(from.trim() || "/");
  }

  function handlePicked(path: string) {
    if (picking === "root") setSandboxRoot(path);
    else if (picking === "writableRoot") setSandboxWritableRoot(path);
    setPicking(null);
    onCloseServerBrowser();
  }

  // Only what the reader changed is a change: an Apply over an untouched section used to
  // rewrite the sandbox, root included, into the server's configuration file.
  const sandboxChanged =
    sandbox !== null &&
    (sandboxRoot !== sandbox.root ||
      (sandboxWritableRoot.trim() || undefined) !== (sandbox.writableRoot || undefined) ||
      sandboxAllowWrite !== sandbox.allowWrite ||
      sandboxAllowBash !== sandbox.allowBash);

  function handleApply() {
    if (!sandbox || !sandboxChanged) return;
    // Always send all sandbox fields; the server enforces locks, so skipping locked
    // fields here would fail server-side validation (typeof check on missing bools).
    onUpdateConfig({
      sandbox: {
        root: sandboxRoot,
        allowWrite: sandboxAllowWrite,
        allowBash: sandboxAllowBash,
        writableRoot: sandboxWritableRoot.trim() || undefined,
      },
    });
  }

  /** Whether the roots are this project's to edit; an older server that does not say keeps them editable. */
  const rootEditable = showRoots && sandbox?.rootEditable !== false;

  /*
   * Blocked is answered here, in the render, and not only by the effect below.
   *
   * An effect runs *after* the render that scheduled it, so a picker being closed
   * because another one opened is still on the page for one frame — two pickers,
   * two "Go" buttons, two of everything a test or a reader can address. The effect
   * still runs, because the state has to converge: without it this picker would
   * reappear the moment the other one closed and `pickerBlocked` went false again.
   * What changes is that the overlap is no longer observable.
   */
  const picker = picking !== null && !pickerBlocked && (
    <ServerPathPicker
      label={picking === "root" ? "Choose the sandbox root" : "Choose the writable root"}
      browse={serverBrowse}
      onBrowse={onBrowseServerPath}
      onSelect={handlePicked}
      onCancel={() => {
        setPicking(null);
        onCloseServerBrowser();
      }}
    />
  );

  return (
    <div className="relative" ref={ref}>
      <button
        ref={settingsButtonRef}
        type="button"
        onClick={() => { setCreditsOpen(false); if (open) close(); else setOpen(true); }}
        title="Settings"
        aria-label="Settings"
        className={`${HEADER_CONTROL} border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-700 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-600 dark:hover:text-zinc-200`}
      >
        ⚙
      </button>
      {open && (
        <div ref={keepInViewport} className="absolute right-0 top-full z-20 mt-1 flex max-h-[80vh] w-[380px] max-w-[calc(100vw-1rem)] flex-col rounded-lg border border-zinc-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
          <div className="border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
            {creditsOpen && <button type="button" onClick={() => setCreditsOpen(false)} className="mb-2 text-xs text-zinc-600 hover:underline dark:text-zinc-400">← Back to settings</button>}
            <h2 className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">{creditsOpen ? "Credits" : "Settings"}</h2>
          </div>

          <div className="min-h-0 overflow-y-auto p-4">
            {creditsOpen ? <Credits /> : <>
            {connectPhone}
            {/* Truthy, not `!== null`: a prop that never arrives must not take the whole
                panel down with it — every other section here is unrelated to git. */}
            {gitUnavailable && (
              <section className="mb-4" data-testid="git-unavailable">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Version control</h3>
                {gitUnavailable.reason === "no-repository" ? (
                  // The ordinary state of a directory. Stated, not raised: there is
                  // nothing here for the user to fix, and dressing it as a fault would
                  // send them looking for one.
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">This project is not in a git repository.</p>
                ) : (
                  <div className="rounded border border-amber-300 bg-amber-50 px-2 py-1.5 dark:border-amber-900 dark:bg-amber-950/40">
                    <p className="text-xs text-amber-800 dark:text-amber-300">
                      {gitUnavailable.reason === "no-executable"
                        ? "Git is unavailable: its executable could not be run."
                        : "Git is unavailable: it refused this repository."}
                    </p>
                    <p className="mt-1 break-all font-mono text-[11px] text-amber-700 dark:text-amber-400">{gitUnavailable.message}</p>
                    {gitUnavailable.reason === "no-executable" && (
                      <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                        Install git, add it to PATH, or name it with <span className="font-mono">gitPath</span> in the configuration.
                      </p>
                    )}
                  </div>
                )}
              </section>
            )}
            {credentials && <details className="mb-4" data-testid="accounts-panel">
              <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Accounts · <span className="text-emerald-700 dark:text-emerald-400">{credentials.providers.filter((provider) => provider.configured).length} providers configured</span></summary>
              <div className="mt-2">
              <ul className="space-y-2">
                {credentials.providers.map((provider) => (
                  <li key={provider.id} className="rounded border border-zinc-200 p-2 dark:border-zinc-700">
                    <details
                      ref={(element) => {
                        if (element) providerPanelRefs.current.set(provider.id, element);
                        else providerPanelRefs.current.delete(provider.id);
                      }}
                      data-testid={`account-${provider.id}`}
                    >
                      <summary className="cursor-pointer">
                        <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">{provider.name}</span>
                        <span className={`ml-2 text-[11px] ${provider.configured ? "text-emerald-700 dark:text-emerald-400" : "text-zinc-500 dark:text-zinc-400"}`}>
                          {provider.configured ? `${provider.auth ?? "Authenticated"}${provider.source ? ` · ${credentialSourceLabel(provider.source, provider.label)}` : ""}` : "Not signed in"}
                        </span>
                      </summary>
                      <div className="mt-2">
                        {provider.configured && provider.auth === "api_key" && provider.source !== "stored" && (
                          <p className="mb-2 text-[11px] text-zinc-500 dark:text-zinc-400">{credentialSourceHint(provider.source, provider.label)}</p>
                        )}
                        {!credentials.locked && (
                          <div className="flex flex-wrap gap-1">
                            {provider.methods?.includes("oauth") && <button type="button" className="rounded border px-2 py-1 text-[11px]" onClick={() => handleProviderLogin(provider.id, "oauth")}>Sign in</button>}
                            {provider.methods?.includes("api_key") && <button type="button" className="rounded border px-2 py-1 text-[11px]" onClick={() => handleProviderLogin(provider.id, "api_key")}>API key</button>}
                            {provider.configured && provider.source === "stored" && <button type="button" className="rounded border px-2 py-1 text-[11px]" onClick={() => onLogoutProvider?.(provider.id)}>{provider.auth === "api_key" ? "Remove API key" : "Sign out"}</button>}
                          </div>
                        )}
                        {login?.provider === provider.id && <div className="mt-2"><LoginFlow login={login} providerName={provider.name} onAnswer={(value) => onAnswerLogin?.(value)} onCancel={() => onCancelLogin?.()} onDismiss={() => onDismissLogin?.()} /></div>}
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
              <GitHostList
                hosts={credentials.gitHosts ?? []}
                locked={credentials.locked === true}
                removing={gitHostCredential ?? null}
                {...(onRemoveGitHostCredential ? { onRemove: onRemoveGitHostCredential } : {})}
              />
              {credentials.locked && <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">Credentials are locked by this server.</p>}
              </div>
            </details>}
            <section className="mb-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Agent resources</h3>
              {tools.length === 0 ? <p className="text-xs text-zinc-600 dark:text-zinc-400">Tool inventory unavailable for this runtime</p> : <details data-testid="tools-loaded">
                <summary className="cursor-pointer text-xs text-zinc-600 dark:text-zinc-400">{activeTools.length} tools active{inactiveTools.length ? ` · ${inactiveTools.length} inactive` : ""}</summary>
                <ul className="mt-2 space-y-1">
                  {sortedTools.map((tool) => <li key={tool.name} className="flex justify-between rounded bg-zinc-50 px-2 py-1 font-mono text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"><span>{tool.name}</span><span>{tool.active ? "active" : "inactive"}</span></li>)}
                </ul>
              </details>}
              {skills.length === 0 ? <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">No skills loaded</p> : <details className="mt-2" data-testid="skills-loaded">
                <summary className="cursor-pointer text-xs text-zinc-600 dark:text-zinc-400">{skills.length} skills loaded</summary>
                {/* Inventory, not settings: this lists what the session actually has,
                    built-in skills included, and offers no way to remove any of them.
                    What can be added and removed is the path list below. */}
                <ul className="mt-2 space-y-1">{sorted(skills.map((skill) => skill.name)).map((name) => <li key={name} className="rounded bg-zinc-50 px-2 py-1 font-mono text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">{name}</li>)}</ul>
              </details>}

              <button
                type="button"
                aria-label="Manage agent resources"
                onClick={() => {
                  setOpen(false);
                  setResourcesOpen(true);
                }}
                className="mt-3 w-full rounded-md border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                Manage agent resources
              </button>
            </section>
            {/* Extensions section */}
            <section className="mb-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Extensions
              </h3>
              {/* Three states, not two. `null` is a runtime that cannot report an
                  inventory — an RPC child loads its own — and saying "none" there
                  states a fact this server was never given. */}
              {extensionPaths === null ? (
                <p className="text-xs text-zinc-400 dark:text-zinc-500" data-testid="extensions-unknown">
                  Not reported by this runtime
                </p>
              ) : extensionPaths.length === 0 ? (
                <p className="text-xs text-zinc-400 dark:text-zinc-500">No extensions loaded</p>
              ) : (
                <details data-testid="extensions-loaded">
                  <summary className="cursor-pointer text-xs text-zinc-600 dark:text-zinc-400">
                    {extensionPaths.length} {extensionPaths.length === 1 ? "extension" : "extensions"} loaded
                  </summary>
                  {/* Inventory, not settings: what the session actually loaded, the
                      deployment's and the user's together. What can be added and
                      removed is the path list below. */}
                  <ul className="mt-2 space-y-1">
                    {sorted(extensionPaths).map((p) => (
                      <li key={p} className="truncate rounded bg-zinc-50 px-2 py-1 font-mono text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400" title={p}>
                        {p}
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {configuredExtensionPaths.length > 0 && (
                <details className="mt-2" data-testid="extensions-configured">
                  <summary className="cursor-pointer text-xs text-zinc-600 dark:text-zinc-400">
                    {configuredExtensionPaths.length} configured by this deployment
                  </summary>
                  <p className="mt-1 text-xs text-zinc-400 dark:text-zinc-500">
                    Declared in the configuration file. They load either way, and nothing here can remove them.
                  </p>
                  <ul className="mt-1 space-y-1">
                    {sorted(configuredExtensionPaths).map((p) => (
                      <li key={p} className="truncate rounded bg-zinc-50 px-2 py-1 font-mono text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400" title={p}>
                        {p}
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {extensionLock ? (
                <p className="mt-2 text-xs text-zinc-400 dark:text-zinc-500" data-testid="extensions-locked">
                  Extension paths and repository updates that contain extensions are locked by this deployment.
                </p>
              ) : null}

              <PiPackages
                packages={piPackages}
                update={piPackageUpdate}
                locked={extensionLock}
                onCheck={() => onCheckPiPackages?.()}
                onUpdate={(source) => onUpdatePiPackage?.(source)}
                {...(piPackageEdits ? { edits: piPackageEdits } : {})}
              />
              {onGetExtensionDecisions && onWithdrawExtensionDecision ? (
                <ProjectExtensionDecisions decisions={extensionDecisions} onLoad={onGetExtensionDecisions} onWithdraw={onWithdrawExtensionDecision} />
              ) : null}
              <RestartNeeded reasons={restartNeeded} canRestart={canRestartServer} restarting={serverRestarting} onRestart={() => onRestartServer?.()} />
            </section>

            {/* Sandbox section */}
            {sandbox && (
              <section>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  {rootEditable ? "Sandbox" : "Agent permissions"}
                </h3>
                  <div className="space-y-3">
                    {!rootEditable && (
                      <p data-testid="sandbox-project-root" className="text-xs text-zinc-600 dark:text-zinc-400">
                        This project is confined to its own folder,{" "}
                        <span className="break-all font-mono text-zinc-800 dark:text-zinc-200">{sandbox.projectRoot ?? sandbox.root}</span>
                        . Each open project is confined to its own. A change here applies to this project now, and to
                        projects opened after.
                      </p>
                    )}
                    {rootEditable && <>
                    <label className="block">
                      <span className="text-xs text-zinc-600 dark:text-zinc-400">
                        Root {sandbox.locks?.root ? <span className="text-zinc-400">(locked)</span> : null}
                      </span>
                      <div className="mt-1 flex gap-2">
                        <input
                          type="text"
                          value={sandboxRoot}
                          onChange={(e) => setSandboxRoot(e.target.value)}
                          disabled={sandbox.locks?.root}
                          className="w-full rounded-md border border-zinc-300 bg-transparent px-2 py-1 text-sm outline-none focus:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:focus:border-zinc-500"
                        />
                        <button
                          type="button"
                          aria-label="Browse for sandbox root"
                          disabled={sandbox.locks?.root}
                          onClick={() => startPicking("root", sandboxRoot)}
                          className="shrink-0 rounded-md border border-zinc-300 px-2 py-1 text-xs text-zinc-600 hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
                        >
                          Browse…
                        </button>
                      </div>
                    </label>
                    {picking === "root" && picker}
                    <label className="block">
                      <span className="text-xs text-zinc-600 dark:text-zinc-400">
                        Writable root (optional) {sandbox.locks?.writableRoot ? <span className="text-zinc-400">(locked)</span> : null}
                      </span>
                      <div className="mt-1 flex gap-2">
                        <input
                          type="text"
                          value={sandboxWritableRoot}
                          onChange={(e) => setSandboxWritableRoot(e.target.value)}
                          disabled={sandbox.locks?.writableRoot}
                          placeholder="Same as root"
                          className="w-full rounded-md border border-zinc-300 bg-transparent px-2 py-1 text-sm outline-none placeholder:text-zinc-400 focus:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:placeholder:text-zinc-600 dark:focus:border-zinc-500"
                        />
                        <button
                          type="button"
                          aria-label="Browse for writable root"
                          disabled={sandbox.locks?.writableRoot}
                          onClick={() => startPicking("writableRoot", sandboxWritableRoot || sandboxRoot)}
                          className="shrink-0 rounded-md border border-zinc-300 px-2 py-1 text-xs text-zinc-600 hover:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300"
                        >
                          Browse…
                        </button>
                      </div>
                    </label>
                    {picking === "writableRoot" && picker}
                    </>}
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={sandboxAllowWrite}
                        onChange={(e) => setSandboxAllowWrite(e.target.checked)}
                        disabled={sandbox.locks?.allowWrite}
                        className="rounded border-zinc-300 text-zinc-700 focus:ring-zinc-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                      />
                      <span className="text-xs text-zinc-600 dark:text-zinc-400">
                        Allow write {sandbox.locks?.allowWrite ? <span className="text-zinc-400">(locked)</span> : null}
                      </span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={sandboxAllowBash}
                        onChange={(e) => setSandboxAllowBash(e.target.checked)}
                        disabled={sandbox.locks?.allowBash}
                        className="rounded border-zinc-300 text-zinc-700 focus:ring-zinc-500 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                      />
                      <span className="text-xs text-zinc-600 dark:text-zinc-400">
                        Allow bash {sandbox.locks?.allowBash ? <span className="text-zinc-400">(locked)</span> : null}
                      </span>
                    </label>
                </div>
              </section>
            )}
            {!sandbox && (
              <p className="text-xs text-zinc-400 dark:text-zinc-500">No sandbox configured</p>
            )}

            <div className="mt-4 space-y-2">
              {applyError && (
                <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-2 py-1 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                  {applyError}
                </p>
              )}
              <button
                type="button"
                disabled={applying || (sandboxChanged && !sandboxRoot.trim())}
                onClick={sandboxChanged ? handleApply : onRestartSession}
                className="w-full rounded-md bg-zinc-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-200 dark:text-zinc-900 dark:hover:bg-zinc-300"
              >
                {applying ? "Restarting…" : sandboxChanged ? "Apply & restart session" : "Restart session"}
              </button>
              <p className="text-[11px] text-zinc-400 dark:text-zinc-500">
                {sandboxChanged ? "Saved to the server's configuration file, then the session is rebuilt — the change survives a restart." : "Start a fresh session to reload extensions and MCP connections. Settings are kept."}
              </p>
            </div>

            {/* Versions section */}
            {versions && (
              <section className="mt-4">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  Versions
                </h3>
                <div className="space-y-1 text-xs text-zinc-600 dark:text-zinc-400">
                  <p>
                    pi-outpost: <span className="font-mono text-zinc-800 dark:text-zinc-200">{versions.piOutpost}</span>
                  </p>
                  {/* Whichever of the two is answering prompts — never both, or the
                      one that is not doing the work reads as the one that is. */}
                  {versions.piSdk && (
                    <p>
                      pi SDK: <span className="font-mono text-zinc-800 dark:text-zinc-200">{versions.piSdk}</span>
                    </p>
                  )}
                  {versions.agent && (
                    <p>
                      agent: <span className="font-mono text-zinc-800 dark:text-zinc-200">{versions.agent}</span>
                    </p>
                  )}
                </div>
              </section>
            )}
            <button type="button" onClick={() => setCreditsOpen(true)} className="mt-4 w-full border-t border-zinc-200 pt-3 text-left text-sm text-zinc-600 hover:text-zinc-900 dark:border-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-100">Credits →</button>
            </>}
          </div>
        </div>
      )}
      <AgentResourceManager
        open={resourcesOpen}
        inventory={agentResources}
        operations={agentResourceOperations}
        extensionLock={extensionLock}
        userSkillPaths={userSkillPaths}
        userExtensionPaths={userExtensionPaths}
        serverBrowse={serverBrowse}
        applyState={applyState}
        onClose={() => {
          setResourcesOpen(false);
          onCloseServerBrowser();
          settingsButtonRef.current?.focus();
        }}
        onBrowseServerPath={(path) => {
          onPickerOpened?.();
          onBrowseServerPath(path);
        }}
        onCloseServerBrowser={onCloseServerBrowser}
        onUpdateConfig={onUpdateConfig}
        onSuggestClonePath={onSuggestAgentResourceClonePath}
        onCloneRepository={onCloneAgentResourceRepository}
        onEnrollRepository={onEnrollAgentResourceRepository}
        onSetSkills={onSetAgentResourceSkills}
        onRemoveRepository={onRemoveAgentResourceRepository}
        onRefresh={onRefreshAgentResourceRepositories}
        onUpdate={onUpdateAgentResourceRepository}
        credentialsLocked={credentials?.locked === true}
        gitHostCredential={gitHostCredential ?? null}
        {...(onSetGitHostCredential ? { onSetGitHostCredential } : {})}
      />
    </div>
  );
}
