/**
 * Pi-outpost server: bridges a pi AgentSession to WebSocket clients.
 *
 * SECURITY: binds to 127.0.0.1 only (protects against the network) and
 * validates the Origin header on WebSocket upgrades (protects against
 * malicious webpages in the user's own browser — WS is exempt from CORS).
 * The agent has bash/edit/write tools: never weaken either check.
 */
// First: it must run before anything uses the thread pool it sizes.
import "./threadPool.mjs";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import fs from "node:fs/promises";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import type { WebSocket } from "ws";
import {
  type AgentSession,
  type CreateAgentSessionRuntimeFactory,
  createAgentSessionFromServices,
  createAgentSessionServices,
  createEventBus,
  createCodemodeExtension,
  createMcpExtension,
  createToolSearchExtension,
  getAgentDir,
  type SessionInfo,
  SessionManager,
  type SettingsManager,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import {
  type AgentResourceInventory,
  type GitHostEntry,
  type AgentResourceReloadResult,
  AgentResourceRemovalResult,
  type AgentResourceUpdateResult,
  type ClientMessage,
  type ContextUsage,
  type CredentialStatus,
  type ExtensionUIResponse,
  type ModelChoice,
  type ServerMessage,
  type ChatItem,
  type RecordedUsage,
  type OutpostChanges,
  type OutpostUpdateNotice,
  type BuiltInExtensionInfo,
  type PiPackageInfo,
  type QueuedPrompt,
  type SessionSnapshot,
  type ConfinementVerdict,
  type WorkspaceActivity,
  type WorkspaceInfo,
  type SessionSummary,
  THINKING_LEVELS,
  clampThinkingLevel,
  type ThinkingLevel,
  type TreeNode,
  type WireImage,
  type WorkPlan,
  type ProjectExtensionDecision,
  type ArgumentCompletion,
  type ExtensionDisplay,
} from "@pi-outpost/shared";
import { rewriteMentionedPaths } from "@pi-outpost/shared/mentions";
import { isWorkPlanReadyForReview, validateWorkPlan } from "@pi-outpost/shared/work-plan";
import { describeProviderError } from "@pi-outpost/shared/provider-error";
import { composeWorkspaceOutcome, evidenceContributor, repositoryContributor, workPlanContributor } from "./outcome.ts";
import {
  type AgentRuntime,
  type CredentialCapability,
  type RuntimeEvent,
  type RuntimeTreeNode,
  RuntimeUnsupportedError,
  UserShellRefusedError,
} from "./agentRuntime.ts";
import { createEmbeddedRuntime } from "./embeddedRuntime.ts";
import { createRpcRuntime } from "./rpcRuntime.ts";
import { rpcResourceArgs, resolveAppRelayExtension, resolveToolsExtension } from "./rpcResourceArgs.ts";
import { TOOLS_ENV_VAR, type PiOutpostToolsSettings } from "./piOutpostTools.ts";
import { readInstalledPiSdkVersion } from "./piSdkVersion.ts";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { runCliProviderLogin, runCliProviderLogout, type CliAccountRuntime } from "./cliAccounts.ts";
import { CliError, helpText, parseCli, readSecret, runInit } from "./cli.ts";
import { readFileSafely } from "./readFileSafely.ts";
import { createBtwExtension } from "./btwExtension.ts";
import { createImageLimitExtension } from "./modelImageLimit.ts";
import { COMMAND_NOT_AVAILABLE, commandOffered, offeredCommands, refusesPrompt, type CommandPolicy } from "./commandPolicy.ts";
import { bindFailureMessage, holdConsoleIfOwned } from "./startupFailure.ts";
import { BuildExeError, buildExecutable } from "./buildExe.ts";
import { buildNativeExecutable } from "./nativeBuild.ts";
import { probePty, TerminalManager, type TerminalConfinement } from "./terminalManager.ts";
import { terminalCommandOperations } from "./terminalCommand.ts";
import { localShellOperations, terminalShellFor, type UserShellChoice } from "./userShell.ts";
import { LoginRelay } from "./loginRelay.ts";
import { confineConfiguration, unconfineConfiguration } from "./confineCommand.ts";
import { approvalStoreFor, extensionGate, packageCandidate, type ExtensionCandidate } from "./extensionApproval.ts";
import { confinedMcpTransport } from "./mcpServerEnvironment.ts";
import {
  autoShown,
  autoUnavailableRefusal,
  autoVerdictRefusal,
  buildTerminalConfinement,
  confineSuggestion,
  sharedShellVerdict,
  shellIsConfined,
  shellIsUnconfined,
  onShellVerdictSettled,
  settledShellVerdict,
  shellVerdict,
  terminalVerdict,
  unconfinedShellVerdict,
} from "./confinementStatus.ts";
import { readPrompt, runPrintTurn } from "./printMode.ts";
import { checkRunner, msysFoldersLeftOut, type RunnerCheck } from "./terminalSandbox.ts";
import { isPowerShell } from "./confinedBash.ts";
import { onServersOwnScreen } from "./nativeOpening.ts";
import { browsableUrl, interfaceAddress, withToken, openBrowser, shouldOpenBrowser } from "./openBrowser.ts";
import { listenerTls } from "./serverTransport.ts";
import {
  currentEvidence,
  detectChannel,
  fetchLatestVersion,
  fetchPublishedVersion,
  runStartupUpdateNotice,
  defaultAgentDir,
  runUpdateCommand,
  updateCheckEnabled,
  whyCheckingDisabled,
} from "./update.ts";
import { runNativeSwitch } from "./updateNative.ts";
import { resumeAfterLostDrain } from "./lostDrain.ts";
import { installVoice, removeVoice, voiceAssetsDir, VoiceInstallError, voiceReadiness, voiceStatus } from "./voiceInstall.ts";
import { offerDictation, setDictation, setSpeechServer } from "./voiceCommand.ts";
import { SpeechServer } from "./voiceServer.ts";
import { VoiceBusyError, VoiceTranscriber } from "./voiceTranscriber.ts";
import {
  allExtensionPaths,
  allSkillPaths,
  applyDirectories,
  type AppConfig,
  ConfigWriteError,
  declaredThinkingLevels,
  type EditableSettings,
  findConfigFile,
  loadConfig,
  NoConfigError,
  persistEditableSettings,
  collectionSkillDir,
  type SandboxConfig,
  type SkillCollection,
  findOnPath,
  VOICE_KEY_VARIABLE,
} from "./config.ts";
import {
  carriesIndexHtml,
  diagnose,
  exitCodeFor,
  probeAddress,
  renderReport,
  terminalUnavailableNotice,
  webDistCandidatesFor,
} from "./doctor.ts";
import { setDoctorVersion } from "./sandboxDoctor.ts";
import { listServerDirectories, ServerDirectoryError } from "./serverDirectories.ts";
import {
  CredentialError,
  CredentialSyncError,
  knownProviders,
  type ProviderDeclaration,
  storeApiKey,
  tlsHint,
  validBaseUrl,
  validProviderId,
} from "./credentials.ts";
import { ExtensionAppRelay } from "./extensionAppRelay.ts";
import { ExtensionApps, extensionAppField, setExtensionApps } from "./extensionApps.ts";
import { assistantToItem, bashExecutionToItem, contentText, customMessageToItem, historyToItems, messageTime, messageUsage, structuredExchangeField, toProgressFraction, toolResultImages, toolTimes, truncate, userMessageText } from "./convert.ts";

import { HistoryUnavailableError, type HistoryContext, historyWindow, olderItemCount } from "./history.ts";
import { isStackExhaustion, noteCompaction, noteToolOutcome, noteTurnOutcome, recordTurnFailure } from "./turnFailureLog.ts";
import {
  FileBrowserError,
  MAX_UPLOAD_BASE64_LENGTH,
  rawFileLimit,
  readFileRaw,
  resolveConfined,
  uploadStreamFromBrowser,
} from "./fileBrowser.ts";
import { attachmentDisposition, prepareDownload } from "./download.ts";
import { Trash } from "./trash.ts";
import { generatedToken } from "./serverToken.ts";
import { PhoneAccess, type Credential } from "./phoneAccess.ts";
import { writeZipStream } from "@pi-outpost/office/zipStream.ts";
import { PassThrough } from "node:stream";
import { resolveGitExecutable, useGitExecutable } from "./git.ts";
import { createGitMessageHandlers } from "./gitMessageHandlers.ts";
import { createFileBrowserMessageHandlers } from "./fileBrowserMessageHandlers.ts";
import { createDocxExtractToolDefinition } from "./docxTool.ts";
import { createXlsxExtractToolDefinition } from "./xlsxTool.ts";
import { createPptxExtractToolDefinition } from "./pptxTool.ts";
import {
  createPptxCreateToolDefinition,
  createPptxLayoutsToolDefinition,
  createPptxRenderToolDefinition,
  createPptxUpdateToolDefinition,
} from "./presentationTools.ts";
import { createFromContent } from "@pi-outpost/office/docxBuild.ts";
import { contentFromDocx } from "@pi-outpost/office/docxGraft.ts";
import { readWordPackage, WordTemplateError } from "@pi-outpost/office/docxTemplate.ts";
import {
  createDocxCreateToolDefinition,
  createDocxRenderToolDefinition,
  createDocxStylesToolDefinition,
  createDocxUpdateToolDefinition,
} from "./wordTools.ts";
import { createDocxCompareToolDefinition } from "./docxCompare.ts";
import type { RenderSettings } from "./presentationRender.ts";
import { createInteractivePageToolDefinition } from "./interactivePageTool.ts";
import { createStructuredExchangeToolDefinition } from "./structuredExchangeTool.ts";
import { createStructuredExchangeProjectModelToolDefinition } from "./structuredExchangeProjectModelTool.ts";
import { createStructuredExchangeTableToolDefinition } from "./structuredExchangeTableTool.ts";
import { structuredConformanceFor } from "./structuredExchangeProfiles.ts";
import { readProjectAppearance } from "@pi-outpost/shared/structured-exchange/project-registry";
import { replyBlockKey, structuredExchangeBlocks } from "@pi-outpost/shared/structured-exchange/reply-blocks";
import { checkPiPackages, hintPiPackagesBehind, installNewerPiPackage, installPiPackage, listPiPackages, lookupPiPackage, removePiPackage, restorePiPackage, runPiPackagesUpdate, unlistedPiPackageSources } from "./piPackages.ts";
import { createStructuredExchangeFigureToolDefinition } from "./structuredExchangeFigureTool.ts";
import { createTimelineComparisonToolDefinition } from "./timelineComparisonTool.ts";
import { createDrawioCheckToolDefinition } from "./drawioTool.ts";
import { createBpmnCheckToolDefinition } from "./bpmnTool.ts";
import { createDiagramArrangeToolDefinition } from "./diagramArrangeTool.ts";
import { registerPendingWriteHooks } from "./pendingWrites.ts";
import { FileVersions } from "./fileVersions.ts";
import { createFileVersionHooks } from "./fileVersionHooks.ts";
import { createPosterCheckToolDefinition } from "./posterCheckTool.ts";
import { createPosterPicturesToolDefinition } from "./posterPicturesTool.ts";
import { createAttachedPicturesToolDefinition } from "./attachedPicturesTool.ts";
import { createWorkPlanExtendedToolDefinition, createWorkPlanToolDefinition, WORK_PLAN_EXTENDED_TOOL, WORK_PLAN_TOOL } from "./workPlanTool.ts";
import { DOCUMENT_TOOL_IDLE_LIMIT, restoredDocumentTools } from "./documentToolState.ts";
import { createToolSearchLoadedExtension } from "./toolSearchLoaded.ts";
import { DEFERRED_TOOLS, deferOnDemandTools, documentToolsFor, documentToolsForToolCall, documentToolsForWrittenPaths, TOOL_SEARCH_TOOL } from "./documentTools.ts";
import {
  PROJECT_MODEL_TOOL,
  projectModelFiles,
  promptNamesProjectModel,
  resultReportsUnusableRegistry,
  toolCallTouchesProjectModel,
} from "./projectModelTool.ts";
import { copyWorkPlan, deleteWorkPlan, loadWorkPlan, sameSessionFile } from "./workPlanStore.ts";
import { composeAppendSystemPrompt } from "./systemPrompt.ts";
import { createMailExtractToolDefinition } from "./mailTool.ts";
import { createPdfExtractToolDefinition, createPdfRenderToolDefinition } from "./pdfTool.ts";
import { Workspace, shouldRetireWorkspace, type WorkspaceOptions, type WorkspaceSettings } from "./workspace.ts";
import type { QueuedEntry, QueuedPromptSource } from "./queuedPrompts.ts";
import { WorkspaceRegistry } from "./workspaceRegistry.ts";
import { discoverSkillCatalogue, ResourceRepositoryError, ResourceRepositoryService, useGitCredentialStore } from "./resourceRepositories.ts";
import { GitCredentialError, gitCredentialsPath, listGitHosts, removeGitHostCredential, storeGitHostCredential } from "./gitHostCredentials.ts";
import { deriveWorkspaceActivity, workspaceActivityNeedsAttention } from "./workspaceActivity.ts";
import {
  assertDelegatedBash,
  assertNoUnconfinedBuiltIns,
  delegatedBuiltIns,
  isWithin,
  networkSummary,
  protectFromWrites,
  realResolve,
  SandboxDelegationError,
  shadowedBashWarning,
  unsuppliedBuiltIns,
  type OfficeTemplates,
} from "./sandbox.ts";
import { realRoot, trustShareOf } from "./pathConfinement.ts";
import {
  firstExchange,
  hasBeenNamed,
  MAX_NAME_LENGTH,
  MAX_QUERY_LENGTH,
  sanitizeName,
  searchSessions,
  toSummary,
} from "./sessions.ts";
import { registerPosterPictureHooks } from "./posterPictureHooks.ts";
import { builtInExtensions, builtInFactory, builtInPaths, CHECK_EXTENSIONS, checkBuiltInExtensions, chooseBuiltIn } from "./builtInExtensions.ts";
// Generated at build time (cli/scripts/build.mjs, server/scripts/build-sea.mjs).
// Empty map in dev — see the comment at the static-serving block below.
import { EMBEDDED_WEB } from "./embedded-web.ts";
import { listSessions as readSessionList } from "./sessionList.ts";
import { cacheControlFor } from "./webAssetCache.ts";
import { recordRunningVersion } from "./changelog.ts";
import { neverBrowse } from "./agentBrowser.ts";
import { installedBrowsers, removeAbandonedProfiles } from "./agentBrowserProcess.ts";
import { createBrowserHandExtension, createBrowserToolDefinitions } from "./agentBrowserTools.ts";
import { openChildChannel } from "./childChannel.ts";
import { withoutChildGuard } from "./childGuard.mjs";
import { governChildSessions, ownToolset } from "./childSessions.ts";
import type { ChildSession } from "./subAgents.ts";
import type { BrowserInput, SubAgentInfo } from "@pi-outpost/shared";
import { createRequire } from "node:module";
import { besideDir } from "@pi-outpost/office/beside.ts";
import { isStandaloneExecutable, ownExecutable, presentNodeToExtensions } from "./standalone.ts";

// Replaced at bundle time; `typeof` on an undeclared name is safe, so a source run says "dev".
declare const __PI_OUTPOST_VERSION__: string;
const VERSION = typeof __PI_OUTPOST_VERSION__ === "string" ? __PI_OUTPOST_VERSION__ : "dev";
// The sandbox doctor's snapshot names the version; the bundle's substitution happens here.
setDoctorVersion(VERSION);
// CHANGELOG.md, inlined the same way so the npm package and the executables both carry it.
declare const __PI_OUTPOST_CHANGELOG__: string;
const CHANGELOG = typeof __PI_OUTPOST_CHANGELOG__ === "string" ? __PI_OUTPOST_CHANGELOG__ : "";

// Resolved at bundle time (not from the SDK's runtime VERSION, which walks up
// from __dirname for package.json and resolves the wrong file inside a SEA
// bundle). Outside a bundle the define is absent and the version is read from the
// installed package: a source run used to report "dev", which is the one situation
// where knowing the SDK version matters most.
declare const __PI_SDK_VERSION__: string;
const PI_SDK_VERSION =
  typeof __PI_SDK_VERSION__ === "string" ? __PI_SDK_VERSION__ : readInstalledPiSdkVersion();

// npm workspace scripts run with cwd=server/ — INIT_CWD is where `npm run` was invoked
const LAUNCH_DIR = process.env.INIT_CWD ?? process.cwd();

/** `[config] …` messages already carry their own tag — don't stack a second one. */
function complain(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message.startsWith("[") ? message : `[pi] ${message}`);
}

// An executable that found no node runs the speech engine's process itself (`voiceTranscriber.ts`).
if (isStandaloneExecutable() && process.send !== undefined && process.argv[2] === path.join(voiceAssetsDir(), "worker.mjs")) {
  process.argv.splice(1, 1);
  createRequire(ownExecutable())(process.argv[1]!);
  await new Promise(() => {}); // It ends with its parent.
}

/** Where the bundled skills may be: beside the bundle, beside the executable, at the root of a checkout. */
function skillFolders(): string[] {
  const beside = besideDir();
  return [path.resolve(import.meta.dirname, "./skills"), beside === undefined ? path.resolve(import.meta.dirname, "../../skills") : path.join(beside, "skills")];
}

// `pi-outpost bench …`: the local-model benchmark. It starts no server of its own — each trial
// is a `pi-outpost -p` child — so it is handled before anything the server needs.
if (process.argv[2] === "bench") {
  const { runBenchCommand } = await import("./bench/command.ts");
  const code = await runBenchCommand(process.argv.slice(3), {
    version: VERSION,
    launchDir: LAUNCH_DIR,
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
  });
  process.stdout.write("", () => process.exit(code));
  await new Promise(() => {});
}

// `pi-outpost mcp office`: the Word and PowerPoint tools as an MCP server over stdio, for another
// agent. Like bench it needs no configuration and no server; stdout carries MCP messages only.
if (process.argv[2] === "mcp") {
  const { runOfficeMcpCommand } = await import("./officeMcp.ts");
  const skillsDir = await (async () => {
    // The first that has them.
    const roots = skillFolders();
    for (const root of roots) {
      if (await fs.stat(path.join(root, "pptx-from-template", "SKILL.md")).then((file) => file.isFile(), () => false)) return root;
    }
    return roots[0];
  })();
  const code = await runOfficeMcpCommand(process.argv.slice(3), {
    version: VERSION,
    cwd: process.cwd(),
    skillsDir,
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
  });
  process.stdout.write("", () => process.exit(code));
  await new Promise(() => {});
}

const cli = await (async () => {
  try {
    return parseCli(process.argv.slice(2));
  } catch (error) {
    complain(error);
    // A shortcut with a mistyped flag is still a double-click: hold the window.
    await holdConsoleIfOwned();
    process.exit(2);
  }
})();

// Print mode keeps stdout for the answer alone, and `sandbox doctor` for its snapshot alone
// (parseable with --json): every line the server writes goes to stderr.
if (cli.command === "print" || cli.command === "sandbox" || cli.command === "pair") {
  const toStderr = (...args: unknown[]) => console.error(...args);
  console.log = toStderr;
  console.info = toStderr;
  console.debug = toStderr;
}

if (cli.command === "help") {
  console.log(helpText());
  process.exit(0);
}
if (cli.command === "version") {
  if (process.env[CHECK_EXTENSIONS]) {
    const problems = await checkBuiltInExtensions();
    for (const problem of problems) console.error(problem);
    if (problems.length > 0) process.exit(1);
  }
  console.log(VERSION);
  process.exit(0);
}
if (cli.command === "init") {
  try {
    // The same directory discovery will search — writing where a later start won't
    // look would be a cruel joke under any `npm run` wrapper.
    const written = runInit(LAUNCH_DIR, cli.init);
    console.log(`[pi] wrote ${written}\n[pi] edit it, then run: pi-outpost`);
    process.exit(0);
  } catch (error) {
    complain(error);
    process.exit(1);
  }
}

// Before the configuration is loaded, deliberately: building an executable has
// nothing to do with how a server would be configured, and refusing to build one
// because no config file exists would be an obstacle invented for its own sake.
if (cli.command === "build-exe") {
  try {
    const { native, bun, out, force, extensions } = cli.buildExe;
    const built = native ? buildNativeExecutable({ out, force, bun, extensions, cwd: LAUNCH_DIR }) : buildExecutable({ out, force, cwd: LAUNCH_DIR });
    console.log(`[pi] wrote ${built.path} (${built.method})\n[pi] run it: ${built.path}`);
    process.exit(0);
  } catch (error) {
    if (error instanceof BuildExeError) {
      console.error(`[pi] ${error.message}`);
      process.exit(1);
    }
    complain(error);
    process.exit(1);
  }
}

// Before the configuration too: what is installed does not depend on it.
if (cli.command === "voice") {
  try {
    const out = (line: string) => console.log(line);
    const settings = { launchDir: LAUNCH_DIR, flags: cli.flags, out };
    if (cli.subcommand === "enable" || cli.subcommand === "disable") {
      setDictation(cli.subcommand === "enable", settings);
      process.exit(0);
    }
    if (cli.subcommand === "server") {
      await setSpeechServer(cli.voice.server!, cli.voice.model, settings);
      process.exit(0);
    }
    if (cli.subcommand === "remove") {
      await removeVoice(out);
      process.exit(0);
    }
    const ask = async (question: string) => {
      if (cli.voice.yes) return true;
      const terminal = createInterface({ input: process.stdin, output: process.stdout });
      try {
        return /^y(es)?$/i.test((await terminal.question(`${question} [y/N] `)).trim());
      } finally {
        terminal.close();
      }
    };
    const someoneToAsk = cli.voice.yes || process.stdin.isTTY;
    const asked = cli.voice.modelFile;
    const installed = await installVoice({
      // As typed: relative to where the command was run, which `npm run` changes.
      ...(asked !== undefined ? { modelFile: path.resolve(LAUNCH_DIR, asked) } : {}),
      inPlace: cli.voice.inPlace,
      out,
      ...(process.stdout.isTTY ? { progress: (text: string) => void process.stdout.write(`\r\u001b[K${text}`) } : {}),
      confirm: (question) => {
        if (!someoneToAsk) throw new VoiceInstallError("nobody to ask here: add --yes to install without asking");
        return ask(question);
      },
      turnOn: (model) => offerDictation(model, someoneToAsk ? ask : undefined, settings),
    });
    if (!installed) console.log("Nothing was installed.");
    process.exit(installed ? 0 : 1);
  } catch (error) {
    if (error instanceof VoiceInstallError) console.error(`[pi] ${error.message}`);
    else complain(error);
    process.exit(1);
  }
}

// Like build-exe, before the configuration is loaded — but not *without* it. The
// settings that can turn checking off live in that file, so a refusal has to be able
// to name them; equally, refusing to look for a newer version because the operator
// has not written a config yet would be an obstacle invented for its own sake. So the
// file is read when there is one, and its absence is simply no settings.
if (cli.command === "update") {
  const settings: {
    updateCheck?: boolean;
    offline?: boolean;
    registry?: string;
    agentDir?: string;
    cwd?: string;
    extensionLock?: boolean;
  } = (() => {
    try {
      const loaded = loadConfig(LAUNCH_DIR, cli.flags);
      return {
        updateCheck: loaded.updateCheck,
        offline: loaded.offline,
        registry: loaded.updateRegistry,
        agentDir: loaded.agentDir,
        cwd: loaded.cwd,
        extensionLock: loaded.extensionLock,
      };
    } catch (error) {
      // Only *absence* is tolerated, and only because refusing to say what the newest
      // version is until the operator has written a config would be an obstacle
      // invented for its own sake. Everything else is reported and stops here: a
      // `--config` path that does not exist, or an invalid `updateCheck`, means the
      // operator asked for settings this command would then have ignored — and
      // ignoring them could mean making a request they had switched off.
      if (error instanceof NoConfigError) {
        // No file, but the directories still come from the command line and the
        // environment: the pi packages updated are the ones the server would load.
        const directories = { cwd: LAUNCH_DIR } as AppConfig;
        applyDirectories(directories, cli.flags, process.env);
        return { cwd: directories.cwd, agentDir: directories.agentDir };
      }
      complain(error);
      process.exit(1);
    }
  })();

  const enabled = updateCheckEnabled(settings);
  const disabled = enabled ? {} : { checkingDisabled: true, disabledReason: whyCheckingDisabled(settings) };
  const registry = settings.registry !== undefined ? { registry: settings.registry } : {};
  // The agent directory the server uses, and the project of the directory the command runs in.
  const agentDir = settings.agentDir ?? getAgentDir();
  const cwd = settings.cwd ?? LAUNCH_DIR;
  const packages = {
    list: () => listPiPackages(cwd, agentDir),
    lookup: (packageName: string, installed: string) => fetchLatestVersion(installed, { packageName, ...registry }),
  };
  // pi's own flags: --extensions for the packages alone, --all for pi-outpost and then them.
  const updatesSelf = cli.update.all || !cli.update.extensions;
  const updatesPackages = cli.update.all || cli.update.extensions;

  let code = 0;
  if (cli.update.native) {
    code = await runNativeSwitch({ version: VERSION, checkOnly: cli.update.check, ...disabled, ...registry });
  } else if (updatesSelf) {
    code = await runUpdateCommand({ version: VERSION, checkOnly: cli.update.check, ...disabled, ...registry });
    if (!updatesPackages && enabled) await hintPiPackagesBehind(packages);
  }
  if (updatesPackages) {
    // Whatever installed pi-outpost: the packages live in the agent directory either way.
    const packagesCode = await runPiPackagesUpdate({
      checkOnly: cli.update.check,
      ...disabled,
      locked: settings.extensionLock === true,
      ...packages,
      unlisted: () => unlistedPiPackageSources(cwd, agentDir),
      install: (entry) => installNewerPiPackage(cwd, agentDir, entry),
    });
    code = code || packagesCode;
  }
  process.exit(code);
}

// Before the configuration is loaded: it reads and rewrites the file itself, and with no file it
// says what the default would do rather than the server's "no configuration" refusal.
if (cli.command === "config" && cli.config.unconfine) {
  try {
    const result = await unconfineConfiguration({ launchDir: LAUNCH_DIR, flags: cli.flags });
    for (const line of result.lines) (result.exitCode === 0 ? console.log : console.error)(line);
    process.exit(result.exitCode);
  } catch (error) {
    complain(error);
    process.exit(1);
  }
}

if (cli.command === "config" && cli.config.confine) {
  try {
    const agentDir = (() => {
      try {
        return loadConfig(LAUNCH_DIR, cli.flags, process.env, { quiet: true }).agentDir ?? getAgentDir();
      } catch {
        return getAgentDir();
      }
    })();
    const result = await confineConfiguration({ launchDir: LAUNCH_DIR, flags: cli.flags, agentDir });
    for (const line of result.lines) (result.exitCode === 0 ? console.log : console.error)(line);
    process.exit(result.exitCode);
  } catch (error) {
    complain(error);
    process.exit(1);
  }
}

// Before the configuration is loaded, and that is the entire point: the failure this
// command exists to explain is a configuration that cannot be found or cannot be
// read, and a diagnostic that loads one first would die of the disease it diagnoses.
// `config` sits below for exactly the opposite reason — it reports a configuration,
// so it must have one.
if (cli.command === "doctor") {
  const checks = await diagnose({
    version: VERSION,
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    channel: detectChannel(currentEvidence(VERSION)),
    launchDir: LAUNCH_DIR,
    env: process.env,
    findConfig: () => findConfigFile(LAUNCH_DIR, cli.flags),
    // Quiet: the report below says what was loaded and from where, in more detail
    // than the banner, and a banner above it would only disagree in formatting.
    loadConfig: () => loadConfig(LAUNCH_DIR, cli.flags, process.env, { quiet: true }),
    probeAddress,
    embeddedWebAssets: EMBEDDED_WEB ? Object.keys(EMBEDDED_WEB).length : 0,
    webDistCandidates: webDistCandidatesFor(import.meta.dirname),
    hasIndexHtml: carriesIndexHtml,
    git: async () => {
      // The configured path when there is a configuration to read it from, so a
      // wrong `gitPath` is reported as the wrong path rather than as "no git".
      const configured = (() => {
        try {
          return loadConfig(LAUNCH_DIR, cli.flags, process.env, { quiet: true }).gitPath;
        } catch {
          return undefined;
        }
      })();
      try {
        return { executable: await resolveGitExecutable(configured) };
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
    },
    loadPty: probePty,
    ripgrep: (agentDir) => {
      const folder = path.join(agentDir ?? getAgentDir(), "bin");
      const own = path.join(folder, process.platform === "win32" ? "rg.exe" : "rg");
      if (existsSync(own)) return { executable: own };
      const onPath = findOnPath("rg");
      return onPath === undefined ? { folder } : { executable: onPath };
    },
    confinement: async (loaded) => {
      const agentDir = loaded.agentDir ?? getAgentDir();
      const neverReadable = { agentDir, ...(loaded.configFile ? { configFile: loaded.configFile } : {}) };
      const results: Array<{ surface: "shell" | "terminal"; verdict: ConfinementVerdict }> = [];
      const sandbox = loaded.sandbox;
      const shell = await shellVerdict(sandbox, neverReadable);
      if (shell) results.push({ surface: "shell", verdict: shell });
      if (loaded.terminal.enabled && loaded.terminal.sandbox) {
        const confine = buildTerminalConfinement({
          runner: loaded.terminal.sandbox,
          root: path.resolve(sandbox?.root ?? loaded.cwd),
          ...(sandbox?.writableRoot ? { writableRoot: path.resolve(sandbox.writableRoot) } : {}),
          allowWrite: sandbox ? sandbox.allowWrite : true,
          ...neverReadable,
        });
        const shell = new TerminalManager().getDefaultShell({ ...loaded.terminal, confined: true }).shell;
        results.push({ surface: "terminal", verdict: await terminalVerdict(confine, shell, agentDir, sandbox?.writableRoot) });
      }
      return results;
    },
  });
  console.log(renderReport(checks));
  // A double-clicked executable owns its console: the report would close with the
  // process, which is the failure mode this command was written against.
  await holdConsoleIfOwned();
  process.exit(exitCodeFor(checks));
}

const config = await (async () => {
  try {
    return loadConfig(LAUNCH_DIR, cli.flags);
  } catch (error) {
    if (error instanceof NoConfigError) {
      console.error(
        [
          "[pi] no configuration file found. Looked in:",
          ...error.searched.map((candidate) => `      ${candidate}`),
          "",
          "      Create one with:  pi-outpost init          (here)",
          "                        pi-outpost init --global (for every directory)",
          "      Or point at one:  pi-outpost --config <path>",
        ].join("\n"),
      );
      // The likeliest failure of a first double-click, and the one whose window
      // vanished before this: hold it so the instructions above can be read.
      await holdConsoleIfOwned();
      process.exit(1);
    }
    complain(error);
    await holdConsoleIfOwned();
    process.exit(1);
  }
})();
// The configuration names the sandbox, so none of the agent's tools may write it — the default
// sandbox makes the project writable, and the project often holds this very file.
protectFromWrites(config.configFile);
// Find git once, before anything asks for it. `PATH` alone is not enough: git is
// installed on every machine that has a working VS Code, and is routinely absent from
// the PATH a server process inherits — which used to remove the entire git surface
// with no message at all.
/** A newer pi-outpost, once the startup check has found one — for the interface to say. */
let outpostUpdate: OutpostUpdateNotice | undefined;
/** What the update this run is changed, read from the bundled changelog — for the interface to say. */
let outpostChanges: OutpostChanges | undefined;
/**
 * Whether the module has finished starting. Until it has, nothing may be broadcast: the
 * startup check answers while startup is still awaiting the first agent, and the client
 * set it would broadcast to is not initialised yet — in the bundle, an undefined that
 * crashed the whole server the day a newer version was published. A client that connects
 * meanwhile gets the notice in its snapshot.
 */
let startupComplete = false;
/** Each project's npm pi packages, as last listed and checked — the snapshot's copy. */
const piPackageLists = new Map<string, PiPackageInfo[]>();
/** Packages being changed right now (updated, installed, removed, restored), by name, so a second click does not start a second npm. */
const changingPiPackages = new Set<string>();
/**
 * The version of each package the running server loaded, by scope — the agent
 * directory's once, each project's when it first lists. Anything installed since, or
 * added since, is not what is running.
 */
const loadedPiPackages = new Map<string, { version: string | null; source: string }>();
const loadedPiPackageScopes = new Set<string>();
/**
 * Connections that may restart the server: the standalone interface — same address as
 * the server, or a local development origin — and not an embedded widget, whose page
 * belongs to someone else and must not be able to stop it.
 */
const mayRestart = new WeakSet<WebSocket>();
/** The connections whose browser runs on this machine: what they open appears on their own screen. */
const onOwnScreen = new WeakSet<WebSocket>();
/**
 * Extension repositories updated since startup, by name: installed and not running. A
 * new process starts with none.
 */
const restartReasons = new Set<string>();
/**
 * Pi packages whose state on disk is not what this server loaded, by scope and name —
 * recomputed on every listing, so a change undone before a restart drops out again.
 */
const packageRestartReasons = new Map<string, string>();
let announcedRestartReasons: string[] = [];

/** Everything that waits on a restart, one entry per package or repository. */
function currentRestartReasons(): string[] {
  return [...restartReasons, ...packageRestartReasons.values()];
}

/** Tell every client what waits on a restart, when it changed. */
function announceRestartReasons(): void {
  const reasons = currentRestartReasons();
  if (reasons.length === announcedRestartReasons.length && reasons.every((reason, i) => reason === announcedRestartReasons[i])) return;
  announcedRestartReasons = reasons;
  if (startupComplete) broadcastServerWide({ type: "restart_needed", reasons });
}

try {
  useGitExecutable(await resolveGitExecutable(config.gitPath));
} catch (error) {
  // A CONFIGURED path that cannot run is an operator mistake, and startup is where
  // they should hear about it. No git anywhere is not a reason to refuse to start:
  // the server runs, and the git surface now says why it is missing.
  if (config.gitPath !== undefined) {
    complain(error);
    await holdConsoleIfOwned();
    process.exit(1);
  }
}

// Answers "which of the four files am I actually running, and who won each setting"
// without starting anything. The token is the one thing never echoed back.
if (cli.command === "config") {
  const { token, ...rest } = config;
  console.log(JSON.stringify({ ...rest, token: token ? "<set>" : undefined }, null, 2));
  process.exit(0);
}

// Print mode: the configured server, for this process alone — the loopback, a port of the
// system's choosing so it never collides with a running one, no browser, no terminal.
if (cli.command === "print") {
  config.port = 0;
  config.host = "127.0.0.1";
  // This process's private loopback-only client/server pair never serves remote clients.
  config.tls = undefined;
  config.openBrowser = false;
  if (config.terminal) config.terminal.enabled = false;
}

const PORT = config.port;
const HOST = config.host;
const AGENT_DIR = config.agentDir ?? getAgentDir();

// `pi-outpost sandbox doctor`: the sandbox's own state as a paste-safe snapshot, and out. Runs after
// the configuration is loaded — like `config`, it reports the configuration, so it needs one — and
// before the server starts: it is a diagnostic, not a service.
if (cli.command === "sandbox") {
  const { collectSandboxSnapshot, renderSnapshot, runDoctorProbes } = await import("./sandboxDoctor.ts");
  const probes = await runDoctorProbes({ sandbox: config.sandbox, cwd: LAUNCH_DIR, agentDir: AGENT_DIR, configFile: config.configFile });
  // The same verdict `pi-outpost doctor` reports — this process is one-shot, so the verdict is computed
  // here on demand (the canary is bounded by CANARY_TIMEOUT_MS), not read from a server's memory.
  const confinement =
    (await shellVerdict(config.sandbox, { agentDir: AGENT_DIR, configFile: config.configFile })) ??
    ({ state: "unavailable", runner: "", reason: "no shell of pi-outpost's own is configured (bash off, or handed to an extension)" } as const);
  const snapshot = await collectSandboxSnapshot({
    version: VERSION,
    cwd: LAUNCH_DIR,
    sandbox: config.sandbox,
    agentDir: AGENT_DIR,
    configFile: config.configFile,
    probes,
    confinement,
  });
  process.stdout.write(renderSnapshot(snapshot, { json: cli.print.json }));
  process.exit(0);
}

// Every connection presents a token, on the loopback too (see serverToken.ts). Generated
// after loadConfig, so a generated one never satisfies requireTokenOffLoopback.
/** The operator chose the token: a deployment that may sit behind a reverse proxy (see hostAllowed). */
const TOKEN_CONFIGURED = config.token !== undefined;
if (config.token === undefined) {
  try {
    config.token = generatedToken(AGENT_DIR);
  } catch (error) {
    console.error(`[server] could not set up the access token: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

// `pi-outpost pair`: ask the running server for a code, show it, and out. Before anything below
// touches what a running server keeps in the agent directory.
if (cli.command === "pair") {
  const { runPair } = await import("./pairCommand.ts");
  process.exit(await runPair({ url: browsableUrl({ address: HOST, port: PORT }, config.tls ? "https" : "http"), token: config.token, out: (text) => process.stdout.write(text), err: (text) => process.stderr.write(text) }));
}

/**
 * Where deletions from the Files tree wait to be undone — see trash.ts. Emptied now:
 * what an earlier run deleted is not this run's to restore.
 */
const TRASH = new Trash(path.join(AGENT_DIR, "outpost-trash"));
await TRASH.reset().catch((error: unknown) => console.warn(`[server] could not empty the trash: ${error instanceof Error ? error.message : String(error)}`));
setInterval(() => void TRASH.sweep().catch(() => {}), 60 * 60 * 1000).unref();
/** Unlike the trash, kept from one start to the next, within the configured limits. */
const VERSIONS = new FileVersions(path.join(AGENT_DIR, "outpost-versions"), config.versions);
const sweepVersions = () => void VERSIONS.sweep().catch((error: unknown) => console.warn(`[versions] could not be swept: ${error instanceof Error ? error.message : String(error)}`));
sweepVersions();
setInterval(sweepVersions, 60 * 60 * 1000).unref();
/**
 * What the server was started with, for the terminal panel: the user's shell keeps it.
 *
 * An embedded session gets `agentDir` handed over, but an extension that looks Pi's agent
 * directory up for itself reads `PI_CODING_AGENT_DIR` — pi-landstrip does, for its global
 * `sandbox.json` — and without it `~/.pi/agent`. So a policy written beside the packages
 * pi-outpost loads was never the one enforced. Exported here, before any session, so the
 * extensions see the directory the server uses. The RPC runtime passes it to its child.
 */
const LAUNCH_PI_CODING_AGENT_DIR = process.env.PI_CODING_AGENT_DIR;

/**
 * Per project root: the warning that an extension's bash is shadowed by pi-outpost's (see
 * shadowedBashWarning). Kept, because the session that found it usually starts before any
 * browser is there to be told, and told again to each that binds to the project.
 */
const shadowedBashWarnings = new Map<string, string>();

/**
 * Per workspace, the problems pi reported for it, each once: an extension that failed to load, an
 * invalid `models.json`. Told to the project's clients as they arrive — the first, at startup, is
 * usually found before any browser is there to be told.
 */
const piDiagnostics = new Map<string, { id: string; message: string; notifyType: "info" | "warning" | "error" }[]>();
let piDiagnosticCount = 0;
if (config.agentDir !== undefined && config.agentRuntime.mode !== "rpc" && process.env.PI_CODING_AGENT_DIR !== config.agentDir) {
  if (LAUNCH_PI_CODING_AGENT_DIR !== undefined) {
    console.log(`[pi] PI_CODING_AGENT_DIR ${LAUNCH_PI_CODING_AGENT_DIR} replaced by agentDir ${config.agentDir} for this server's extensions`);
  }
  process.env.PI_CODING_AGENT_DIR = config.agentDir;
}
// Git host credentials live beside the provider credentials, under the same lock.
const GIT_CREDENTIALS = gitCredentialsPath(AGENT_DIR);
useGitCredentialStore({ file: GIT_CREDENTIALS, locked: config.credentialsLock === true });
/** What every client is told about the store: hosts and user names. Re-read after each change. */
let gitHosts: GitHostEntry[] = await listGitHosts(GIT_CREDENTIALS);
// Own agentDir ⇒ own session store, fully separate from ~/.pi/agent
const SESSION_DIR = config.agentDir ? path.join(config.agentDir, "sessions") : undefined;

/** Says what of the project was left out: it would run outside the sandbox, and the user has not allowed it. */
function warnNotAllowed(candidates: readonly ExtensionCandidate[]): void {
  for (const candidate of candidates) {
    console.warn(
      `[pi-outpost] not loaded: ${candidate.kind === "package" ? "package" : candidate.kind === "mcp" ? "the" : "extension"} ${candidate.label} of this project has not been allowed — ` +
        "it would run outside the sandbox. Allow it in the interface.",
    );
  }
}

/**
 * What `login` and `logout` ask for a provider's account flow. An extension may bring a provider, so they
 * are loaded here as for a session, and no more: of the project's, only those the user allowed.
 */
async function accountServices() {
  const extensionPaths = [...allExtensionPaths(config), ...config.extensionScripts];
  // As the server opens a project: an answer is kept under the files' real paths.
  const cwd = await fs.realpath(config.cwd);
  const gate = await extensionGate(cwd, AGENT_DIR, approvalStoreFor(AGENT_DIR, cwd));
  // Its MCP servers are not started by these commands, allowed or not.
  if (!config.noExtensions) warnNotAllowed(gate.undecided.filter((candidate) => candidate.kind !== "mcp"));
  return createAgentSessionServices({
    cwd,
    agentDir: AGENT_DIR,
    settingsManager: gate.settingsManager,
    resourceLoaderOptions: {
      ...(config.noExtensions ? { noExtensions: true } : {}),
      ...(extensionPaths.length > 0 ? { additionalExtensionPaths: extensionPaths } : {}),
    },
  });
}

// Store a key where *this* configuration will look for it, then leave: an isolated
// agentDir starts with no auth.json, and copying one in by hand was the only way.
if (cli.command === "login") {
  try {
    if (!validProviderId(cli.login.provider)) {
      throw new CliError("login needs a provider: pi-outpost login --provider anthropic");
    }
    // A typo would otherwise store a key nothing reads, and say "stored" — leaving a
    // server that still reports no credentials, for no visible reason.
    // A piped key keeps the established scripted path. On a terminal, prefer the
    // provider's own account flow when it offers one, using the same ModelRuntime as
    // the web server so OAuth storage and provider state remain consistent.
    if (process.stdin.isTTY) {
      const services = await accountServices();
      const modelRuntime = services.modelRuntime;
      if (!modelRuntime.getProviders().some((provider) => provider.id === cli.login.provider)) {
        throw new CliError(`unknown provider "${cli.login.provider}"`);
      }
      const controller = new AbortController();
      try {
        const cliRuntime = modelRuntime as unknown as CliAccountRuntime;
        const signedIn = await runCliProviderLogin(cliRuntime, cli.login.provider, {
          signal: controller.signal,
          notify: (event) => {
            if (event.type === "auth_url") process.stdout.write(`${String(event.instructions ?? "Open this page to sign in:")}\n${String(event.url)}\n`);
            else if (event.type === "device_code") process.stdout.write(`Open ${String(event.verificationUri)} and enter ${String(event.userCode)}\n`);
            else if (event.type === "info" || event.type === "progress") process.stdout.write(`${String(event.message)}\n`);
          },
          prompt: async (prompt) => {
            if (prompt.signal?.aborted) throw new CliError("cancelled");
            if (prompt.type === "secret") return readSecret(`${prompt.message}: `);
            if (prompt.type === "select") {
              process.stdout.write(`${prompt.message}\n${(prompt.options ?? []).map((option, index) => `${index + 1}. ${option.label}${option.description ? ` — ${option.description}` : ""}`).join("\n")}\n`);
              const terminal = createInterface({ input: process.stdin, output: process.stdout });
              let selected: string;
              try { selected = await terminal.question("Choice: "); } finally { terminal.close(); }
              const choice = Number(selected);
              if (!Number.isInteger(choice) || choice < 1 || choice > (prompt.options?.length ?? 0)) throw new CliError("invalid choice");
              return prompt.options![choice - 1]!.id;
            }
            const terminal = createInterface({ input: process.stdin, output: process.stdout });
            try { return await terminal.question(`${prompt.message}: `); } finally { terminal.close(); }
          },
          getDeviceId: () => services.settingsManager.getOrCreateDeviceId(),
        });
        if (signedIn) {
          console.log(`[pi] signed in to ${cli.login.provider}`);
          process.exit(0);
        }
      } finally { controller.abort(); }
    }
    const known = await knownProviders(AGENT_DIR);
    if (!known.includes(cli.login.provider)) {
      throw new CliError(`unknown provider "${cli.login.provider}" — known: ${known.join(", ")}`);
    }
    const key = await readSecret(`API key for ${cli.login.provider} (not echoed): `);
    const written = await storeApiKey(AGENT_DIR, cli.login.provider, key);
    console.log(`[pi] stored ${cli.login.provider} credentials in ${written}\n[pi] run: pi-outpost`);
    process.exit(0);
  } catch (error) {
    complain(error);
    process.exit(1);
  }
}

if (cli.command === "logout") {
  try {
    if (!validProviderId(cli.logout.provider)) throw new CliError("logout needs a provider: pi-outpost logout --provider anthropic");
    const services = await accountServices();
    await runCliProviderLogout(services.modelRuntime as unknown as CliAccountRuntime, cli.logout.provider);
    console.log(`[pi] signed out of ${cli.logout.provider}; environment credentials were left untouched`);
    process.exit(0);
  } catch (error) {
    complain(error);
    process.exit(1);
  }
}

const workPlanTool = createWorkPlanToolDefinition();
/**
 * Registered beside it and active only where its actions are possible — see the
 * runtime's `setToolPublished`. Registration is not publication: the SDK builds its
 * tool registry once per session, so a definition that might become active has to be
 * there from the start.
 */
const workPlanExtendedTool = createWorkPlanExtendedToolDefinition();

/** How the render tools find and run an office application, from the `office` settings. */
/** `docx.template` and `pptx.template`, for the Office tools that fall back on them. */
function officeTemplates(): OfficeTemplates {
  return {
    ...(config.docx.template !== undefined ? { docx: config.docx.template } : {}),
    ...(config.pptx.template !== undefined ? { pptx: config.pptx.template } : {}),
  };
}

function officeRenderSettings(): RenderSettings {
  return {
    renderer: config.office.renderer,
    timeoutMs: config.office.renderTimeoutMs,
    ...(config.office.libreofficePath ? { libreofficePath: config.office.libreofficePath } : {}),
    ...(config.office.onlyofficePath ? { onlyofficePath: config.office.onlyofficePath } : {}),
  };
}

/**
 * Everything a workspace needs that is the server's rather than the project's:
 * limits, whether to watch, the unconfined tools, and where its file changes go.
 *
 * One factory so a project opened at runtime is built exactly like the one the
 * server booted with — a second construction site is where the two would drift.
 *
 * A sandbox is inherited when the project declares none: a sandboxed server must
 * not open an unsandboxed project, and the inherited settings are rooted at the
 * new project, never at the one the server started in.
 */
function workspaceOptions(settings: WorkspaceSettings): Omit<WorkspaceOptions, "createRuntime"> {
  const sandbox = settings.sandbox ?? (config.sandbox ? { ...config.sandbox, root: settings.cwd, writableRoot: undefined } : undefined);
  return {
    settings: { cwd: settings.cwd, ...(sandbox ? { sandbox } : {}) },
    limits: {
      pdfMaxBytes: config.pdf.maxBytes,
      pdfOcr: config.pdf.ocr,
      docxMaxBytes: config.docx.maxBytes,
      xlsxMaxBytes: config.xlsx.maxBytes,
      pptxMaxBytes: config.pptx.maxBytes,
      structuredExchangeMaxBytes: config.structuredExchange.maxBytes,
      mailMaxBytes: config.mail.maxBytes,
      officeRender: officeRenderSettings(),
      officeTemplates: officeTemplates(),
      neverReadable: { agentDir: AGENT_DIR, configFile: config.configFile },
    },
    watchFiles: config.files.watch,
    // `present_structure` has no path argument to confine, so it is unconfined on both
    // sides of the sandbox — but it is built per project, because the project's own
    // profile registry is what it holds a document to.
    unconfinedTools: [
      createStructuredExchangeToolDefinition({ projectRoot: settings.cwd }),
      createInteractivePageToolDefinition(),
      // Likewise: no path argument, and only the project's registry and the files it lists are read.
      // Published on demand, so it is ordered last with the extractors (see documentToolsLast).
      createStructuredExchangeProjectModelToolDefinition({ projectRoot: settings.cwd }),
      workPlanTool,
      workPlanExtendedTool,
    ],
    // Bound to the workspace being built, so a tree change reaches the clients
    // watching THAT project and no others.
    onDirectoryChanged: () => {},
    // A grant request goes to the clients of its own project, and is only asked of them.
    agentBrowser: {
      ...(config.browser.executable ? { executable: config.browser.executable } : {}),
      frame: (target, data) => sendBrowserFrame(target, data),
    },
    grantEvents: {
      announce: (target, message) => broadcast(target, message),
      hasClients: (target) => [...clients.values()].includes(target),
      onPendingChanged: () => announceWorkspaceActivity(),
    },
  };
}

/**
 * Publishing the reader for a document this system has just written for a workspace.
 *
 * The workspace is reached through a function because these callbacks are built while
 * it is still being constructed — the same shape `onDirectoryChanged` uses at every
 * one of these sites — and they only ever run later, from inside a turn.
 */
function publishWrittenDocuments(target: () => Workspace): (paths: string[]) => void {
  return (paths) => {
    const workspace = target();
    const tools = documentToolsForWrittenPaths(paths);
    DEBUG("[pi-outpost] documents written", paths, "publishing", tools);
    for (const tool of tools) publishToolDuringTurn(workspace, tool);
  };
}

/**
 * Every connected client, and the workspace it is bound to.
 *
 * A set before this: one workspace meant one audience, so "connected" and
 * "interested in this project" were the same fact. They stop being the same fact
 * as soon as the server holds a second project, and a message that reaches a
 * client bound elsewhere is the failure this map exists to make unstatable.
 *
 * Initialize broadcast state before creating workspaces: their watchers can
 * announce changes while startup is awaiting the agent's resources or extensions.
 */
const clients = new Map<WebSocket, Workspace>();
const WS_LOG_PATH = process.env.WS_LOG_PATH ? path.resolve(process.env.WS_LOG_PATH) : undefined;

/**
 * The project this server booted with, and everything rooted at it.
 *
 * Its runtime is attached below rather than built here: the HTTP server
 * deliberately starts before the agent, so a workspace whose resources are ready
 * and whose session is not yet built is a real state. A project opened later takes
 * the shorter path — Workspace.open builds both at once.
 */
const workspace = await Workspace.create({
  ...workspaceOptions({ cwd: config.cwd, ...(config.sandbox ? { sandbox: config.sandbox } : {}) }),
  onDocumentsWritten: publishWrittenDocuments(() => workspace),
  onDirectoryChanged: (relPath) => {
    workspace.noteDirectoryChange();
    broadcast(workspace, { type: "directory_changed", path: relPath });
  },
  onGitChanged: (repo) => broadcast(workspace, { type: "git_changed", repo }),
  onRepositoriesChanged: () =>
        broadcast(workspace, {
          type: "git_repositories_changed",
          available: workspace.repos.length > 0 && workspace.gitUnavailable === undefined,
          ...(workspace.gitUnavailable ? { unavailable: workspace.gitUnavailable } : {}),
        }),
  createRuntime: () => {
    throw new Error("the boot workspace's runtime is built in index.ts and attached");
  },
});

/**
 * The open projects. One today — the registry is what the second one arrives into,
 * and what makes "already open" a lookup rather than a duplicate.
 *
 * Declared before the HTTP server starts, and filled once the boot project's runtime
 * is attached (below): `/files/raw` looks a project up here, and a request arriving in
 * between must find an empty registry, not a binding still in its temporal dead zone.
 */
const workspaces = new WorkspaceRegistry();

// --- HTTP server ---------------------------------------------------------------
//
// Started now, before the AgentSessionRuntime below (which loads models, extensions,
// and skills, and can take a few seconds) — branding is pure config with no session
// dependency, so it must not wait behind that setup (that wait was showing up as a
// flash of default branding on every page load). /ws and /health stay stubbed out
// (WS connections are closed immediately, so the client's reconnect loop just
// retries) until the runtime is ready and wires up the real handlers below.

/** WS close code for a bad/missing token (app-reserved range): tells the client to show the token screen instead of retrying. */
const WS_CLOSE_UNAUTHORIZED = 4401;

/** Paired devices and sharing on the tailnet. */
const phoneAccess = new PhoneAccess({
  agentDir: AGENT_DIR,
  port: listeningPort,
  // Tailscale reaches the server over plain HTTP on the loopback: not one that speaks TLS itself,
  // nor one bound to another address alone.
  canShare: config.tls === undefined && ["127.0.0.1", "localhost", "0.0.0.0", "::"].includes(HOST),
  closeCode: WS_CLOSE_UNAUTHORIZED,
  enabled: config.connectPhone !== false,
});

/**
 * WebSocket connections are exempt from the same-origin policy: any webpage
 * could otherwise connect to this localhost server and drive an agent that
 * has bash/write tools. Only accept browser connections from local dev
 * origins. Requests without an Origin header (non-browser clients: curl,
 * native tools) pass this check but not the token's: a local process is not
 * trusted for being local, since a sandboxed command may reach the loopback.
 */
const ORIGIN_ALLOWLIST = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

/**
 * Local dev origins always pass; config.allowedOrigins adds exact origins for embedding, and
 * "Connect a phone" the address this server is shared at on the tailnet (see phoneAccess.ts).
 */
function originAllowed(origin: string): boolean {
  return ORIGIN_ALLOWLIST.test(origin) || config.allowedOrigins.includes(origin) || phoneAccess.sharesOrigin(origin);
}

/** The port the server answers on: the one bound, once it is. */
function listeningPort(): number {
  const bound = app.server.address();
  return typeof bound === "object" && bound !== null ? bound.port : PORT;
}

/**
 * Timing-safe shared-token check. Hashing both sides first sidesteps
 * timingSafeEqual's equal-length requirement without an early return that
 * would leak the token's length.
 */
const expectedTokenDigest = createHash("sha256").update(config.token).digest();

/**
 * Who a token speaks for: the holder of the shared one, a paired device, or nobody. The one
 * check every authenticated surface goes through.
 */
function authenticate(candidate: unknown): Credential | undefined {
  if (typeof candidate !== "string" || candidate === "") return undefined;
  if (timingSafeEqual(expectedTokenDigest, createHash("sha256").update(candidate).digest())) return { kind: "shared" };
  const device = phoneAccess.deviceOf(candidate);
  return device && { kind: "device", device };
}

/** The token of an `Authorization: Bearer` header. */
function bearerOf(req: FastifyRequest): string | undefined {
  const authorization = req.headers.authorization;
  return authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : undefined;
}

/**
 * Whether a request comes from the standalone interface - the server's own address, or a
 * development origin - rather than from a page embedding the widget. A declared embedding page
 * is a widget even on localhost, as the bench's is.
 */
function fromOwnInterface(req: FastifyRequest): boolean {
  const origin = req.headers.origin;
  if (origin === undefined || (ORIGIN_ALLOWLIST.test(origin) && !config.allowedOrigins.includes(origin))) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

let handleWsConnection: (socket: WebSocket, workspaceRoot?: string, resume?: string) => void = (socket) => {
  socket.close(1013, "starting up");
};
let getHealth: () => { ok: boolean; sessionId?: string } = () => ({ ok: false });

/**
 * How long a browser may reuse a preflight answer.
 *
 * Short on purpose. The round trip it saves is a localhost one in the common
 * case, and a long cache means a corrected `allowedOrigins` keeps being ignored
 * by every browser that already asked.
 */
const PREFLIGHT_MAX_AGE_SECONDS = 60;

/**
 * Let a browser on an allowed origin read the response we already decided to send.
 *
 * `allowedOrigins` has always gated the WebSocket — which drives an agent that
 * reads the workspace and, when configured, writes files and runs bash — while
 * every HTTP route answered without a CORS header, so a cross-origin widget got
 * a 200 the browser then discarded. The same predicate decides both here.
 *
 * SECURITY: this grants no authority. Every route keeps its token check, its
 * path confinement and its Host check; CORS only decides whether the browser
 * hands the page a response the server had already produced. The origin is
 * echoed exactly and never `*`, which would extend to origins the configuration
 * never named. An origin we do not allow gets no allow-origin header and no
 * status/body difference: withholding the header already stops the browser,
 * and changing the status as well would tell any page which origins a server
 * is configured for. Every response still declares the Origin cache dimension,
 * including requests that omit Origin entirely.
 */
function appendVary(reply: FastifyReply, field: string): void {
  const current = reply.getHeader("Vary");
  const fields: string[] = [];
  for (const value of current === undefined ? [] : Array.isArray(current) ? current : [current]) {
    fields.push(
      ...String(value)
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean),
    );
  }
  if (fields.includes("*") || fields.some((part) => part.toLowerCase() === field.toLowerCase())) return;
  reply.header("Vary", [...fields, field].join(", "));
}

function applyCors(req: FastifyRequest, reply: FastifyReply): boolean {
  // Absence, refusal and acceptance are three Origin-dependent variants. If a
  // cache stored the no-Origin response without Vary, it could later reuse it
  // for an allowed origin and hide the header that makes the response readable.
  appendVary(reply, "Origin");
  const origin = req.headers.origin;
  if (origin === undefined) return false;
  if (!originAllowed(origin)) return false;
  reply.header("Access-Control-Allow-Origin", origin);
  return true;
}

const MAX_IMAGES = 6;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // of base64 text

let httpsOptions: Awaited<ReturnType<typeof listenerTls>>;
try {
  httpsOptions = await listenerTls(config);
} catch (error) {
  complain(error);
  await holdConsoleIfOwned();
  process.exit(1);
}
const app = Fastify({ logger: false, ...(httpsOptions ? { https: httpsOptions } : {}) });
resumeAfterLostDrain(app.server);
// An exceeded frame limit *closes the socket* rather than answering, and a torn-down
// connection reports nothing the client can show the user — so the limit is stated
// here next to every cap it has to clear, rather than inherited from ws's 100 MB
// default and left to quietly fall under one of them.
//
// Two messages set the floor and they are not the same size: an upload is one
// base64 body, while a prompt may carry MAX_IMAGES of MAX_IMAGE_BYTES each — six
// images is the larger number by a wide margin. Taking the max of both (rather
// than the upload alone) is what keeps a multi-image prompt the *server's own
// validator accepts* from being dropped by the transport underneath it.
await app.register(websocket, {
  options: { maxPayload: Math.max(MAX_UPLOAD_BASE64_LENGTH, MAX_IMAGES * MAX_IMAGE_BYTES) + 65_536 },
});
// Rate limits are opt-in per route (`config.rateLimit`), for the handlers whose work a
// client decides: the rest of the API is driven by the page at the page's own pace.
await app.register(rateLimit, { global: false });

// A hook rather than a call in each handler: a per-route list is one a future
// route joins by being remembered, and this one cannot be half-applied.
//
// The other side of that: every route added below inherits cross-origin
// exposure without anyone deciding it. A new route that returns something an
// allowed origin should not read has to say so itself — uniformity is what makes
// the rule statable, and this is what it costs.
app.addHook("onRequest", async (req, reply) => {
  const allowed = applyCors(req, reply);
  if (req.method !== "OPTIONS") return;

  // A preflight is a question about permission, not the request it describes:
  // it carries no token by design, so requiring one would refuse every
  // authenticated cross-origin call before it was ever made. Answered here,
  // before routing, so it never reaches a handler and never touches state.
  if (allowed) {
    reply.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    // Echo what was asked for rather than a fixed list: the client sends
    // `Authorization` when the server is token-protected, and that header is
    // what makes the browser preflight in the first place.
    const asked = req.headers["access-control-request-headers"];
    reply.header("Access-Control-Allow-Headers", asked ?? "Authorization, Content-Type");
    // The value above is derived from the request. Keep distinct preflight
    // variants apart in shared caches just as we do for Origin.
    appendVary(reply, "Access-Control-Request-Headers");
    reply.header("Access-Control-Max-Age", String(PREFLIGHT_MAX_AGE_SECONDS));
  }
  await reply.code(allowed ? 204 : 403).send();
});
phoneAccess.register(app, { authenticate: (req) => authenticate(bearerOf(req)), hostAllowed, originAllowed, fromOwnInterface });
app.get("/branding", (req, reply) => {
  if (!authenticate(bearerOf(req))) {
    console.warn(`[server] rejected /branding request with bad or missing token from ${String(req.ip).replace(/[\r\n]/g, " ")}`);
    return reply.code(401).send({ error: "unauthorized" });
  }
  return config.branding;
});
app.get("/ws", { websocket: true }, (socket, req) => {
  const origin = req.headers.origin;
  if (origin !== undefined && !originAllowed(origin)) {
    console.warn(`[server] rejected ws connection from origin ${String(origin).replace(/[\r\n]/g, " ")}`);
    socket.close(1008, "forbidden origin");
    return;
  }
  // Browsers cannot set headers on WebSockets, so they send the token as a query
  // parameter. Native clients may use the usual Bearer header. Close AFTER the
  // handshake with an app code — a pre-handshake rejection reads as an opaque 1006.
  const url = new URL(req.url ?? "/ws", "http://localhost");
  const credential = authenticate(bearerOf(req) ?? url.searchParams.get("token"));
  if (!credential) {
    console.warn(`[server] rejected ws connection with bad or missing token from ${String(req.ip).replace(/[\r\n]/g, " ")}`);
    socket.close(WS_CLOSE_UNAUTHORIZED, "unauthorized");
    return;
  }
  // The standalone interface may restart the server; a page embedding the widget may not.
  if (fromOwnInterface(req)) mayRestart.add(socket);
  userAgents.set(socket, req.headers["user-agent"]);
  if (credential.kind === "shared" && onServersOwnScreen(req.raw)) onOwnScreen.add(socket);
  phoneAccess.track(socket, credential, origin);
  // Which project this connection watches. An unknown or absent name lands on the
  // default rather than failing: a client from before this existed names nothing,
  // and an embed host pinned to a project that has since closed should still get a
  // working widget instead of a dead socket.
  // `resume` is the workspace a client was shown before its connection dropped, by the id the
  // server gave it: a side session has no path to name it by.
  handleWsConnection(socket, url.searchParams.get("workspace") ?? undefined, url.searchParams.get("resume") ?? undefined);
});
app.get("/health", (req, reply) => {
  const health = getHealth();
  // During startup (getHealth stub returns { ok: false }), return 503 so
  // callers don't mistake the HTTP 200 for readiness — the real handler
  // (wired after createAgentSessionRuntime resolves) returns { ok: true }.
  if (!health.ok) return reply.code(503).send({ ok: false });
  // The public health probe never leaks the session id: every server has a token.
  return { ok: health.ok };
});

/** Only these render inline; SVG additionally gets a scripts-off CSP below. */
const IMAGE_CONTENT_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
};

/**
 * DNS-rebinding guard: a malicious page can rebind its hostname to 127.0.0.1
 * and reach /files/raw — the browser then sends the attacker's Host header,
 * which this rejects. The token already stops that attacker; the guard stays
 * as a second wall where it costs nothing, on a server whose token was
 * generated (a local one). An operator-configured token may mean a reverse
 * proxy, where strict Host matching would break, so the guard stands down.
 */
function hostAllowed(hostHeader: string | undefined): boolean {
  if (TOKEN_CONFIGURED) return true;
  if (hostHeader === undefined) return false;
  let hostname: string;
  try {
    hostname = new URL(`http://${hostHeader}`).hostname;
  } catch {
    return false;
  }
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]") return true;
  if (hostname === HOST || phoneAccess.sharesHost(hostname)) return true;
  return config.allowedOrigins.some((origin) => {
    try {
      return new URL(origin).hostname === hostname;
    } catch {
      return false;
    }
  });
}

// The viewer's Word export, written into the configured template. The browser builds
// the document — its diagrams and pictures are the browser's to draw and fetch — and
// sends it here; the server carries its body into `docx.template`, whose path comes
// from the configuration only, never from the request. Authenticated like the API it
// sits beside. Bounded by a ceiling of its own, not `docx.maxBytes`: the body and the
// template are both held in memory and rewritten whole, while the Word ceiling is sized
// for documents the extractor reads in place.
const DOCX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const DOCX_TEMPLATE_EXPORT_MAX_BYTES = 26_214_400;
app.addContentTypeParser(DOCX_CONTENT_TYPE, { parseAs: "buffer", bodyLimit: DOCX_TEMPLATE_EXPORT_MAX_BYTES }, (_req, body, done) => done(null, body));
// Each request unzips a template and a document and rewrites their XML: a person
// exports a few documents a minute, a loop would keep the server busy.
const DOCX_TEMPLATE_EXPORTS_PER_MINUTE = 30;
app.post("/files/docx-template", { config: { rateLimit: { max: DOCX_TEMPLATE_EXPORTS_PER_MINUTE, timeWindow: "1 minute" } } }, async (req, reply) => {
  if (!hostAllowed(req.headers.host)) {
    console.warn("[server] rejected /files/docx-template request with foreign host");
    return reply.code(403).send({ error: "forbidden" });
  }
  if (!authenticate(bearerOf(req))) {
    console.warn("[server] rejected /files/docx-template request with bad or missing token");
    return reply.code(401).send({ error: "unauthorized" });
  }
  const templatePath = config.docx.template;
  if (templatePath === undefined) return reply.code(404).send({ error: "no-template", message: "No Word template is configured (docx.template)." });
  if (!Buffer.isBuffer(req.body)) return reply.code(415).send({ error: "unsupported", message: "Send the document as a .docx body." });
  trustShareOf(path.resolve(templatePath)); // the operator's
  const resolvedTemplatePath = await realResolve(path.resolve(templatePath));
  const template = await readFileSafely(resolvedTemplatePath, DOCX_TEMPLATE_EXPORT_MAX_BYTES);
  if (template.kind === "too-large") {
    return reply.code(422).send({ error: "template", message: `The Word template ${path.basename(templatePath)} is larger than ${DOCX_TEMPLATE_EXPORT_MAX_BYTES / (1024 * 1024)} MB.` });
  }
  if (template.kind !== "ok") {
    return reply.code(422).send({ error: "template", message: `The Word template ${path.basename(templatePath)} cannot be read.` });
  }
  const templateBytes = template.bytes;
  try {
    const created = createFromContent(readWordPackage(templateBytes), contentFromDocx(req.body), []);
    return reply
      .header("Content-Type", DOCX_CONTENT_TYPE)
      .header("Content-Disposition", "attachment")
      .header("Cache-Control", "no-store")
      .send(created.bytes);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const isTemplate = error instanceof WordTemplateError;
    console.warn(`[server] Word template export failed: ${message}`);
    return reply.code(422).send({ error: isTemplate ? "template" : "document", message: isTemplate ? `The Word template ${path.basename(templatePath)}: ${message}` : `The document could not be written into the template: ${message}` });
  }
});

/**
 * The project a `/files/raw` request reads from.
 *
 * The client names the project its connection is bound to — the `id` of the
 * snapshot's `workspace`, exactly as this server sent it. Without that, every
 * image and PDF was read from the boot project: the tree listed a file of the
 * project being looked at, and its bytes were then looked for in another directory,
 * which answered 404 and drew a broken image. Only a project already open is
 * reachable; a name nothing here holds is refused, never opened. An unnamed request
 * (a client that predates the parameter) keeps reading from the boot project.
 */
function rawFileWorkspace(named: string | undefined): Workspace | undefined {
  return named === undefined ? workspace : workspaces.get(named);
}

// Raw bytes for workspace files referenced in assistant messages (inline
// images). `<img>` cannot send headers, so the token rides the query string —
// same trade-off as the WebSocket.
app.get("/files/raw", async (req, reply) => {
  const query = req.query as Record<string, unknown>;
  if (!hostAllowed(req.headers.host)) {
    console.warn("[server] rejected /files/raw request with foreign host");
    return reply.code(403).send({ error: "forbidden" });
  }
  if (!authenticate(bearerOf(req)) && !authenticate(query.token)) {
    console.warn("[server] rejected /files/raw request with bad or missing token");
    return reply.code(401).send({ error: "unauthorized" });
  }
  const relPath = typeof query.path === "string" ? query.path : undefined;
  if (!relPath) return reply.code(400).send({ error: "missing path" });
  const target = rawFileWorkspace(typeof query.workspace === "string" ? query.workspace : undefined);
  if (!target) return reply.code(404).send({ error: "not-found" });
  try {
    // PDFs and images are measured against the PDF ceiling; everything else keeps 1 MB.
    const bytes = await readFileRaw(target.browserRoot, relPath, config.pdf.maxBytes);
    // Shown to the user: kept before a command of the agent, as a text opened in the viewer is.
    await resolveConfined(target.browserRoot, relPath).then((file) => VERSIONS.follow(target.browserRoot, file)).catch(() => {});
    reply.header("X-Content-Type-Options", "nosniff");
    // Workspace content may be stale seconds later (agent regenerates a plot)
    reply.header("Cache-Control", "no-store");
    const contentType = IMAGE_CONTENT_TYPES[path.extname(relPath).toLowerCase()];
    if (contentType !== undefined) {
      if (contentType === "image/svg+xml") {
        // <img> rasterizes SVG without scripts, but a direct navigation to this
        // URL would run them on our origin — the CSP closes that hole
        reply.header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'");
      }
      return reply.header("Content-Type", contentType).send(bytes);
    }
    // Anything else (HTML above all) must never execute or render on this origin
    return reply
      .header("Content-Type", "application/octet-stream")
      .header("Content-Disposition", "attachment")
      .send(bytes);
  } catch (error) {
    if (error instanceof FileBrowserError) {
      if (error.reason === "too-large") {
        // The viewer names the limit it hit, and the limit depends on the type
        const limit = rawFileLimit(relPath, config.pdf.maxBytes);
        return reply.code(413).send({ error: error.reason, limit });
      }
      return reply.code(404).send({ error: error.reason });
    }
    throw error;
  }
});

// A workspace entry, to save on the machine the browser runs on — the one way to get
// a file off a remote server. Not /files/raw: that route's ceilings and inline image
// types are what make it safe for <img>, and this one has neither. The token rides
// the query string for the same reason as there: an <a download> sends no header.
app.get("/files/download", async (req, reply) => {
  const query = req.query as Record<string, unknown>;
  if (!hostAllowed(req.headers.host)) {
    console.warn("[server] rejected /files/download request with foreign host");
    return reply.code(403).send({ error: "forbidden" });
  }
  if (!authenticate(bearerOf(req)) && !authenticate(query.token)) {
    console.warn("[server] rejected /files/download request with bad or missing token");
    return reply.code(401).send({ error: "unauthorized" });
  }
  const paths = (Array.isArray(query.path) ? query.path : [query.path]).filter((value): value is string => typeof value === "string");
  if (paths.length === 0) return reply.code(400).send({ error: "missing path" });
  const target = rawFileWorkspace(typeof query.workspace === "string" ? query.workspace : undefined);
  if (!target) return reply.code(404).send({ error: "not-found" });
  let download;
  try {
    download = await prepareDownload(target.browserRoot, paths);
  } catch (error) {
    if (error instanceof FileBrowserError) {
      const status = error.reason === "too-large" ? 413 : error.reason === "outside-root" ? 403 : 404;
      return reply.code(status).send({ error: error.reason, message: error.message });
    }
    throw error;
  }
  reply
    .header("X-Content-Type-Options", "nosniff")
    .header("Cache-Control", "no-store")
    .header("Content-Disposition", attachmentDisposition(download.name))
    // An embedded tree on another origin reads the name and the left-out count.
    .header("Access-Control-Expose-Headers", "Content-Disposition, X-Pi-Outpost-Skipped");
  if (download.kind === "file") {
    return reply.header("Content-Type", "application/octet-stream").header("Content-Length", String(download.size)).send(download.open());
  }
  const body = new PassThrough();
  writeZipStream(download.entries, body, download.comment).then(
    () => body.end(),
    (error: unknown) => {
      // Past the headers nothing can be said to the client but a cut connection,
      // which a browser reports as a failed download rather than a whole file.
      console.warn(`[server] /files/download archive failed: ${error instanceof Error ? error.message : String(error)}`);
      body.destroy(error instanceof Error ? error : new Error(String(error)));
    },
  );
  return reply.header("Content-Type", "application/zip").header("X-Pi-Outpost-Skipped", String(download.skipped)).send(body);
});

// An earlier content of a file, to save on the browser's machine: the way to look at one that is not text.
app.get("/files/version", async (req, reply) => {
  const query = req.query as Record<string, unknown>;
  if (!hostAllowed(req.headers.host)) {
    console.warn("[server] rejected /files/version request with foreign host");
    return reply.code(403).send({ error: "forbidden" });
  }
  if (!authenticate(bearerOf(req)) && !authenticate(query.token)) {
    console.warn("[server] rejected /files/version request with bad or missing token");
    return reply.code(401).send({ error: "unauthorized" });
  }
  if (typeof query.path !== "string" || typeof query.id !== "string") return reply.code(400).send({ error: "missing path or id" });
  const target = rawFileWorkspace(typeof query.workspace === "string" ? query.workspace : undefined);
  if (!target) return reply.code(404).send({ error: "not-found" });
  let found;
  try {
    found = await VERSIONS.content(await resolveConfined(target.browserRoot, query.path), query.id);
  } catch (error) {
    if (error instanceof FileBrowserError) return reply.code(error.reason === "outside-root" ? 403 : 404).send({ error: error.reason, message: error.message });
    throw error;
  }
  if (!found) return reply.code(404).send({ error: "not-found", message: "This version is no longer kept" });
  const { ext, name } = path.parse(query.path);
  const when = new Date(found.version.keptAt).toISOString().slice(0, 16).replace("T", " ").replace(":", "h");
  return reply
    .header("X-Content-Type-Options", "nosniff")
    .header("Cache-Control", "no-store")
    .header("Content-Disposition", attachmentDisposition(`${name} (${when} UTC)${ext}`))
    .header("Content-Type", "application/octet-stream")
    .header("Content-Length", String(found.version.size))
    .send(createReadStream(found.path));
});

// A file copied into the project from the browser — dropped in the composer or onto the
// tree — sent as its own bytes and streamed to disk. The websocket's `upload_file` carries
// a file as one base64 message, held whole on both sides and blocking the connection while
// it travels, which is why it stops at 25 MB; this route stops at `uploads.maxBytes`.
//
// The body is handed over as the stream it is, not buffered: `uploadStreamFromBrowser`
// counts what it writes and enforces the ceiling itself.
app.addContentTypeParser("application/octet-stream", (_req, payload, done) => done(null, payload));
const UPLOAD_STATUS: Partial<Record<string, number>> = { "too-large": 413, denied: 403, "outside-root": 403, "not-found": 404, conflict: 409, invalid: 400 };
app.post("/files/upload", async (req, reply) => {
  if (!hostAllowed(req.headers.host)) {
    console.warn("[server] rejected /files/upload request with foreign host");
    return reply.code(403).send({ error: "forbidden" });
  }
  // A write, so a page from elsewhere is refused outright, as on the websocket — not
  // merely left unable to read the answer.
  const origin = req.headers.origin;
  if (origin !== undefined && !originAllowed(origin)) {
    console.warn("[server] rejected /files/upload request from a foreign origin");
    return reply.code(403).send({ error: "forbidden" });
  }
  // The header only: a token in the URL ends up in logs and history, and `fetch` can
  // send headers where `<img>` cannot.
  if (!authenticate(bearerOf(req))) {
    console.warn("[server] rejected /files/upload request with bad or missing token");
    return reply.code(401).send({ error: "unauthorized" });
  }
  // Only this type: it is not one a form can send, so a cross-site page cannot post here
  // without a preflight, which an origin not allowed fails.
  const type = (req.headers["content-type"] ?? "").split(";", 1)[0].trim().toLowerCase();
  if (type !== "application/octet-stream") return reply.code(415).send({ error: "unsupported", message: "Send the file as application/octet-stream." });
  const query = req.query as Record<string, unknown>;
  if (typeof query.name !== "string" || typeof query.directory !== "string") return reply.code(400).send({ error: "invalid", message: "name and directory are required" });
  const target = rawFileWorkspace(typeof query.workspace === "string" ? query.workspace : undefined);
  if (!target) return reply.code(404).send({ error: "not-found", message: "That project is not open" });
  const declared = Number(req.headers["content-length"]);
  try {
    const written = await uploadStreamFromBrowser(
      target.browserRoot,
      target.writableRoot,
      query.directory,
      query.name,
      req.body as AsyncIterable<Uint8Array>,
      { maxBytes: config.uploads.maxBytes, ...(Number.isSafeInteger(declared) && declared >= 0 ? { declaredBytes: declared } : {}) },
      query.existing === "1",
    );
    broadcast(target, { type: "file_changed", path: written });
    return reply.header("Cache-Control", "no-store").send({ path: written });
  } catch (error) {
    if (error instanceof FileBrowserError) {
      return reply.code(UPLOAD_STATUS[error.reason] ?? 500).send({ error: error.reason, message: error.message });
    }
    throw error;
  }
});

// Dictation: the browser's recording, answered with its text. The samples stay in memory: a
// recording is nobody's file, and is not written or logged, nor sent anywhere but to `voice.server`.
const VOICE_BYTES_PER_SECOND = 32_000; // 16-bit mono at 16 kHz
const TRANSCRIPTIONS_PER_MINUTE = 60;
let transcriber: { key: string; engine: VoiceTranscriber } | undefined;
/** Anew each time: `voice install` may have run since, and the button must follow. */
const readVoice = () => voiceReadiness(config.voice);
const currentVoice = () => voiceStatus(config.voice, readVoice);
const speechKey = process.env[VOICE_KEY_VARIABLE]?.trim();
const speechServer = config.voice.server && new SpeechServer({ ...config.voice.server, ...(speechKey ? { key: speechKey } : {}), ...(config.voice.language ? { language: config.voice.language } : {}) });
app.addHook("onClose", async () => transcriber?.engine.close());
{
  const status = currentVoice();
  if (status?.available === false) console.warn(`[voice] dictation is on but cannot work: ${status.reason}`);
}
app.post("/transcribe", { config: { rateLimit: { max: TRANSCRIPTIONS_PER_MINUTE, timeWindow: "1 minute" } } }, async (req, reply) => {
  // The checks of /files/upload, for the same reasons.
  if (!hostAllowed(req.headers.host)) return reply.code(403).send({ error: "forbidden" });
  const origin = req.headers.origin;
  if (origin !== undefined && !originAllowed(origin)) {
    console.warn("[server] rejected /transcribe request from a foreign origin");
    return reply.code(403).send({ error: "forbidden" });
  }
  if (!authenticate(bearerOf(req))) {
    console.warn("[server] rejected /transcribe request with bad or missing token");
    return reply.code(401).send({ error: "unauthorized" });
  }
  const status = currentVoice();
  if (status === undefined) return reply.code(404).send({ error: "disabled", message: "Dictation is off on this server." });
  const type = (req.headers["content-type"] ?? "").split(";", 1)[0].trim().toLowerCase();
  if (type !== "application/octet-stream") return reply.code(415).send({ error: "unsupported", message: "Send 16-bit mono samples at 16 kHz as application/octet-stream." });
  const maxBytes = config.voice.maxSeconds * VOICE_BYTES_PER_SECOND;
  const tooLong = () => reply.code(413).header("Connection", "close").send({ error: "too-long", message: `Recordings are limited to ${config.voice.maxSeconds} seconds.` });
  if (Number(req.headers["content-length"]) > maxBytes) return tooLong();
  // Before the recording is taken in: nothing could be done with it.
  if (!status.available) return reply.code(503).send({ error: "unavailable", message: status.reason });
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.body as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > maxBytes) return tooLong();
    chunks.push(Buffer.from(chunk));
  }
  if (size === 0 || size % 2 !== 0) return reply.code(400).send({ error: "invalid", message: "The recording is empty or cut short." });

  let engine: SpeechServer | VoiceTranscriber;
  if (speechServer !== undefined) engine = speechServer;
  else {
    const ready = readVoice();
    if (!ready.ready) return reply.code(503).send({ error: "unavailable", message: ready.reason });
    // Reinstalled, or another version: the process in place holds the old one.
    const key = `${ready.engineDir}\n${ready.modelPath}`;
    if (transcriber?.key !== key) {
      await transcriber?.engine.close();
      const { ready: _, ...where } = ready;
      transcriber = { key, engine: new VoiceTranscriber({ ...where, ...(config.voice.language ? { language: config.voice.language } : {}) }) };
    }
    engine = transcriber.engine;
  }
  const gone = new AbortController();
  const onClose = () => {
    if (!reply.raw.writableFinished) gone.abort();
  };
  reply.raw.once("close", onClose);
  try {
    const text = await engine.transcribe(Buffer.concat(chunks, size), gone.signal);
    return await reply.header("Cache-Control", "no-store").send({ text });
  } catch (error) {
    if (gone.signal.aborted) return reply;
    if (error instanceof VoiceBusyError) return reply.code(503).send({ error: "busy", message: error.message });
    // The engine's own words, never the recording's.
    console.warn(`[voice] a transcription failed: ${(error as Error).message}`);
    return reply.code(500).send({ error: "failed", message: `The transcription failed: ${(error as Error).message}` });
  } finally {
    reply.raw.off("close", onClose);
  }
});

// Serve the built web UI as a single deployable unit when present (`npm run build
// --workspace web` first) — /branding, /ws, /health above take priority over it
// regardless of registration order, since Fastify's router favors exact routes over
// this plugin's wildcard. Skipped silently in dev, where `npm run dev:web` (Vite,
// with HMR) serves the UI instead.
// Three layouts must resolve: the published npm package (the UI ships beside the
// bundle as dist/web/), the clone, and the SEA bundle — which mirrors the clone's
// depth on purpose (see docs/sea-packaging.md).
//
// The packaged layout goes first, and not for elegance: from
// node_modules/pi-outpost/dist/, `../../web/dist` is `node_modules/web/dist` — and
// `web` is a real name on npm (this repo's own UI workspace is called that). A
// consumer who happens to depend on some `web` package would otherwise have us
// serve *its* dist as the chat UI. Each candidate must carry an index.html, so an
// empty or half-built directory doesn't shadow a good one either.
const hasIndexHtml = (candidate: string) =>
  fs
    .stat(path.join(candidate, "index.html"))
    .then((s) => s.isFile())
    .catch(() => false);
/**
 * Skills that ship with the product, found the same way the web UI is.
 *
 * A tool without the skill that explains it is a mechanism with no instructions:
 * the agent can call `present_structure` and has nothing telling it what a valid
 * document looks like. The user's own skill paths come after, so anything they
 * configure can still override what we bundle.
 */
const skillRoots = skillFolders();
/**
 * One entry per skill rather than the directory holding them.
 *
 * The loader accepts either — it recurses into a directory that has no SKILL.md of
 * its own — so this is a preference, not a requirement, and an earlier comment here
 * claiming the parent "silently finds nothing" was simply wrong. Naming each skill
 * keeps the non-skill files that live beside them (a README) from being read as
 * candidates and reported as skills missing a description.
 *
 * Proven to load, and to stay off under noSkills, by server/test/bundledSkill.test.ts.
 *
 * A skill does surface as a slash command — `skill:<name>`. An earlier note here said
 * the opposite, and was wrong: the skill was absent from the palette because the
 * palette showed only the first dozen matches alphabetically, not because it had
 * failed to load. Two wrong conclusions from one symptom, and the second one nearly
 * became a documented limitation.
 */
const BUNDLED_SKILLS: string[] = [];
for (const root of skillRoots) {
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const skill = path.join(root, entry.name);
    if (await fs.stat(path.join(skill, "SKILL.md")).then((file) => file.isFile()).catch(() => false)) {
      BUNDLED_SKILLS.push(skill);
    }
  }
  if (BUNDLED_SKILLS.length > 0) break;
}

const webDistCandidates = process.env.PI_OUTPOST_WEB_DIST
  ? [path.resolve(process.env.PI_OUTPOST_WEB_DIST)]
  : [
      // Prefer the production build (Vite output) over the source web/ directory,
      // which contains a Vite-dev index.html referencing /src/main.tsx — that file
      // would be served as application/octet-stream and fail ESM module loading.
      path.resolve(import.meta.dirname, "./web/dist"),
      path.resolve(import.meta.dirname, "./web"),
      path.resolve(import.meta.dirname, "../../web/dist"),
    ];
let WEB_DIST: string | undefined;
for (const candidate of webDistCandidates) {
  if (await hasIndexHtml(candidate)) {
    WEB_DIST = candidate;
    break;
  }
}

// Prefer the inlined UI (self-contained SEA/npm bundle) — no web/ folder needed
// next to the executable. Falls back to fastifyStatic from disk for dev/npm
// builds that don't embed it.
if (EMBEDDED_WEB && Object.keys(EMBEDDED_WEB).length > 0) {
  const serveAsset = (reply: any, url: string) => {
    const asset = EMBEDDED_WEB[url];
    if (!asset) {
      reply.code(404);
      return reply.send("Not found");
    }
    reply.header("Content-Type", asset.type);
    reply.header("Cache-Control", cacheControlFor(url));
    reply.send(Buffer.from(asset.b64, "base64"));
  };
  app.get("/*", async (req: any, reply: any) => {
    const url = (req.params["*"] as string) || "";
    if (url === "" || url.endsWith("/")) {
      return serveAsset(reply, "/index.html");
    }
    return serveAsset(reply, "/" + url);
  });
  console.log(`[server] serving web UI from embedded bundle (${Object.keys(EMBEDDED_WEB).length} assets)`);
} else if (WEB_DIST !== undefined) {
  await app.register(fastifyStatic, { root: WEB_DIST });
  console.log(`[server] serving web UI from ${WEB_DIST}`);
}

/**
 * The one startup step that used to fail without a sentence.
 *
 * Everything else in this file reports through `complain()` and an exit code; this
 * threw into an unhandled rejection, and the operator got a stack trace. Held open
 * afterwards where the console belongs to this process — a double-clicked executable
 * has no terminal behind it, so exiting would close the window and take the only
 * copy of the message with it. `holdConsoleIfOwned()` is the same hold the config
 * and flag failures above now do, for the same reason.
 */
try {
  await app.listen({ port: PORT, host: HOST });
} catch (error) {
  complain(bindFailureMessage(error, HOST, PORT));
  await holdConsoleIfOwned();
  process.exit(1);
}


/**
 * Land the operator in the interface they just started.
 *
 * The address comes from what was bound, not from what was asked for: `port: 0`
 * means the operating system chose, and the configured value is then a number
 * nobody is listening on. Opening here rather than earlier is the whole point —
 * a browser sent before `listen` resolves shows a connection error, and the
 * operator concludes the thing is broken.
 */
{
  const bound = app.server.address();
  // The page of the agent's browser would hold the interface that grants the agent its rights.
  if (typeof bound === "object" && bound !== null) neverBrowse(bound.port);
  if (process.env.PI_OUTPOST_DEV_UI && URL.canParse(process.env.PI_OUTPOST_DEV_UI)) neverBrowse(Number(new URL(process.env.PI_OUTPOST_DEV_UI).port || 80));
  void removeAbandonedProfiles({ starting: true });
  // Printed from what was bound, not from what was asked for: with `port: 0` the
  // configured value is a number nobody is listening on, and this line was saying
  // `http://127.0.0.1:0/` — which is the whole of what an operator gets when no
  // browser opens.
  const scheme = httpsOptions ? "https" : "http";
  const address = typeof bound === "object" && bound !== null ? browsableUrl(bound, scheme) : `${scheme}://${HOST}:${PORT}/`;
  // With a generated token, as Jupyter does: the browser stores it and strips it from the
  // address bar (ui/src/authToken.ts), so the operator never types it. A token the operator
  // configured is never written to the log: they have it, and a container's log is not theirs alone.
  const url = TOKEN_CONFIGURED ? address : withToken(address, config.token);
  console.log(`[server] ${url}`);
  // A terminal switched on in the configuration that cannot run here is said now, in
  // the console the operator is reading, not first discovered as a button that fails.
  // Not awaited: loading a native module is no reason to hold the server back.
  if (config.terminal?.enabled) {
    void probePty().then((pty) => {
      if (!pty.ok) console.warn(terminalUnavailableNotice(pty.error, process.platform, detectChannel(currentEvidence(VERSION))));
    });
  }
  // A server with no interface of its own has nothing to open: a tab on it shows a 404 —
  // what a backend for an embedded widget looks like. Under `npm run dev` the interface
  // is Vite's, on another port: that one is said and opened (see interfaceAddress).
  const servesTheInterface = Boolean(EMBEDDED_WEB && Object.keys(EMBEDDED_WEB).length > 0) || WEB_DIST !== undefined;
  const devUi = process.env.PI_OUTPOST_DEV_UI;
  const shown = interfaceAddress({ own: address, servesTheInterface, ...(devUi ? { devUi } : {}), restarted: process.env.PI_OUTPOST_DEV_RESTARTED === "1", ...(TOKEN_CONFIGURED ? {} : { token: config.token }) });
  if (devUi && shown) console.log(`[server] interface (Vite): ${shown.url}`);
  if (shown?.open && shouldOpenBrowser({ explicit: cli.open, configured: config.openBrowser })) {
    // Not awaited for its outcome beyond a line of output: a browser that will not
    // start is not a reason for a server to stop.
    void openBrowser(shown.url, process.platform, config.openIn).then((opened) => {
      if (!opened) console.log(`[server] could not open a browser — open ${shown.url} yourself`);
    });
  }

  // Scheduled rather than fired inline, and the timer is unref'd. Three separate
  // things are being kept true: the check starts only after the server is answering,
  // nothing on this path is awaited, and a request still in flight must not be the
  // reason Ctrl-C leaves a process behind. The third is the one that only shows up in
  // production, which is why it is a timer and not a bare call.
  const noticeTimer = setTimeout(() => {
    // The version is recorded first: the update check writes its cache in the same
    // directory, and that cache is how an installation older than the marker is told
    // from a first run - a check that answered first would make every run look like a
    // second one.
    void recordRunningVersion({ version: VERSION, changelog: CHANGELOG, agentDir: config.agentDir ?? defaultAgentDir() })
      .then((changes) => {
        // Recorded either way: switched back on later, it must not announce an old update
        if (changes === undefined || config.changelogNotice === false) return;
        outpostChanges = changes;
        if (startupComplete) broadcastServerWide({ type: "outpost_changes", changes });
      })
      .finally(() =>
        runStartupUpdateNotice({
          version: VERSION,
          ...(config.agentDir !== undefined ? { agentDir: config.agentDir } : {}),
          settings: { updateCheck: config.updateCheck, offline: config.offline },
          ...(config.updateRegistry !== undefined ? { registry: config.updateRegistry } : {}),
          log: (line) => console.log(line),
          onNewer: (notice) => {
            outpostUpdate = notice;
            if (startupComplete) broadcastServerWide({ type: "outpost_update", notice });
          },
        }),
      );
  }, 0);
  noticeTimer.unref?.();
}

// --- Agent session runtime ---------------------------------------------------

const DEBUG = process.env.PI_OUTPOST_DEBUG ? console.log : () => {};

/** What became of the program's own extensions in each project folder, at its last session: what Settings shows. */
const builtInStates = new Map<string, BuiltInExtensionInfo[]>();

function chooseBuiltInFor(cwd: string, settingsManager: SettingsManager) {
  const { load, described } = chooseBuiltIn({
    cwd,
    agentDir: AGENT_DIR,
    settingsManager,
    extensionPaths: [...allExtensionPaths(config), ...config.extensionScripts],
    noExtensions: config.noExtensions,
  });
  builtInStates.set(cwd, described);
  return load;
}

function noteBuiltInFailures(cwd: string, errors: ReadonlyArray<{ path: string; error: string }>): void {
  const described = builtInStates.get(cwd);
  if (described === undefined || errors.length === 0) return;
  builtInStates.set(
    cwd,
    described.map((entry) => {
      const error = errors.find((candidate) => candidate.path === `<inline:${entry.name}>`)?.error;
      return error === undefined ? entry : { ...entry, state: "failed", reason: error };
    }),
  );
}

/** Whether the project's agent has a browser: not turned off, and one is named or installed. */
function agentBrowserOf(workspace: Workspace | undefined): boolean {
  return workspace !== undefined && config.browser.enabled && (config.browser.executable !== undefined || installedBrowsers().length > 0);
}

/**
 * The SDK's session factory, bound to ONE project's toolset.
 *
 * A factory per project rather than one reading a module binding: the sandboxed
 * tools are the confinement, so a factory that fetched them from elsewhere would
 * hand project B tools rooted at project A — an agent able to read and write
 * outside its own sandbox. The toolset arrives as an argument so that cannot be
 * spelled.
 */
const makeCreateRuntime =
  (
    sandboxedTools: ToolDefinition[] | undefined,
    /**
     * The workspace whose session a tool may publish another tool into.
     *
     * Only `mail_extract` uses it, and only for a document it has just written: see
     * `documentToolsForWrittenPaths`. Passed as the workspace rather than as a
     * callback built here because the agent does not exist yet when this factory is
     * made — it is the factory's own result — so the lookup has to be late.
     */
    publishInto?: Workspace,
    reloadResources = false,
  ): CreateAgentSessionRuntimeFactory =>
  async ({ cwd, sessionManager, sessionStartEvent }) => {
  const appendSystemPrompt = composeAppendSystemPrompt({ ...config, agentBrowser: agentBrowserOf(publishInto) });
  // What the toolset hands to an extension (bashFrom). Server-wide, like allowBash:
  // a project's own sandbox differs only in its roots (see sandboxFor), and the server's
  // project is still being created when its first session is.
  const projectSandbox = config.sandbox;

  // Pictures in a poster stay out of what the agent reads and survive what it writes.
  // What the agent replaces is kept first. All also load in an RPC child, through piOutpostTools.ts
  const extraFactories = [registerPosterPictureHooks, registerPendingWriteHooks, createFileVersionHooks(VERSIONS, () => publishInto?.browserRoot)];
  // extensionScripts are loaded via the SDK's jiti-based loader (same as
  // extensionPaths), which uses createRequire under the hood — this works
  // inside SEA blobs where native import() can only resolve built-in modules.
  const allExtPaths = [
    ...allExtensionPaths(config),
    ...config.extensionScripts,
  ];
  // What the project brings — `.pi/extensions`, the extensions and packages its settings name —
  // runs in this process, outside the sandbox: only what the user allowed for its content is given
  // to pi (`extensionApproval.ts`). The rest waits for an answer, and is said.
  const gate = await extensionGate(cwd, AGENT_DIR, approvalStoreFor(AGENT_DIR, cwd));
  warnNotAllowed(gate.undecided);
  const builtIn = chooseBuiltInFor(cwd, gate.settingsManager);
  const builtInFiles = builtInPaths(builtIn);
  // Listening before the extensions load: they register their apps as they do.
  const eventBus = createEventBus();
  const extensionApps = new ExtensionApps(eventBus);
  const services = await createAgentSessionServices({
    cwd,
    agentDir: config.agentDir,
    settingsManager: gate.settingsManager,
    resourceLoaderOptions: {
      eventBus,
      ...(config.noExtensions ? { noExtensions: true } : {}),
      ...(allExtPaths.length > 0
        ? { additionalExtensionPaths: allExtPaths }
        : {}),
      ...(config.noSkills ? { noSkills: true } : {}),
      /**
       * The user's paths first: the loader keeps the first skill it meets under a
       * given name, so anything they configure has to come before what we bundle for
       * "override" to mean anything.
       *
       * Under noSkills, theirs still go and ours do not. The SDK merges
       * additionalSkillPaths even in that mode — see server/test/bundledSkill.test.ts
       * — so passing the bundled ones regardless would quietly defeat a switch that
       * exists to get real isolation. But dropping *everything* was the opposite
       * mistake, made while fixing the first: noSkills turns off discovery of what we
       * supply, and a path the user named explicitly is not discovery. Naming a skill
       * and being given nothing is a worse surprise than either.
       */
      ...(() => {
        const paths = [...allSkillPaths(config), ...(config.noSkills ? [] : [...builtInFiles.skills, ...BUNDLED_SKILLS])];
        return paths.length > 0 ? { additionalSkillPaths: paths } : {};
      })(),
      ...(config.noPromptTemplates ? { noPromptTemplates: true } : {}),
      ...(() => {
        const paths = [...config.promptPaths, ...(config.noPromptTemplates ? [] : builtInFiles.prompts)];
        return paths.length > 0 ? { additionalPromptTemplatePaths: paths } : {};
      })(),
      ...(config.systemPrompt !== undefined ? { systemPrompt: config.systemPrompt } : {}),
      ...(appendSystemPrompt.length > 0 ? { appendSystemPrompt } : {}),
      extensionFactories: [
        ...extraFactories,
        // Those compiled into this program. Not replaceable: one of them may stand in for pi's own below.
        ...builtIn.map((extension) => builtInFactory(extension, cwd)),
        // pi-outpost's own, like its tools, so not dropped under noExtensions (which keeps
        // out extension code found on disk). Replaceable: a `btw` the user installs wins.
        { name: "btw", factory: createBtwExtension(), replaceable: true },
        // The images a request may carry, as the active model declares them: pi reads the
        // limit but does not apply it, and a gateway that does refuses the whole turn (#526).
        { name: "image-limit", factory: createImageLimitExtension() },
        // A search names the matching tools already loaded, which pi's answers as not found.
        { name: "tool-search-loaded", factory: createToolSearchLoadedExtension() },
        ...(agentBrowserOf(publishInto) ? [{ name: "browser-hand", factory: createBrowserHandExtension(publishInto!.browser) }] : []),
        // The Pi CLI loads these built-ins itself; SDK sessions do not. Keep the
        // embedded runtime's extension set in step with the CLI, including MCP's
        // codemode/tool_search activation when configured servers need them.
        ...(!config.noExtensions
          ? [
              { name: "codemode", factory: createCodemodeExtension(), replaceable: true },
              { name: "tool-search", factory: createToolSearchExtension(), replaceable: true },
              // The project's own MCP servers start only once allowed (`extensionApproval.ts`).
              {
                name: "mcp",
                factory: createMcpExtension({
                  loadConfig: (ctx) => gate.loadMcpConfig({ agentDir: AGENT_DIR, cwd: ctx.cwd, projectTrusted: ctx.isProjectTrusted() }),
                  // A stdio server gets what a program needs, and the secrets its entry names.
                  createTransport: confinedMcpTransport,
                }),
                replaceable: true,
              },
            ]
          : []),
      ],
    },
  });
  setExtensionApps(services, extensionApps);
  if (reloadResources) await services.resourceLoader.reload();
  publishInto?.setExtensionQuestions(gate.undecided);
  const extResult = services.resourceLoader.getExtensions();
  noteBuiltInFailures(cwd, extResult.errors);
  if (extResult.errors.length > 0) {
    for (const err of extResult.errors) {
      console.error("[pi-outpost] Extension error:", err.path, err.error);
    }
  } else {
    DEBUG("[pi-outpost] No extension errors. Loaded:", extResult.extensions.length, "extensions");
  }
  // Before the session exists, so no child an extension creates from it is ever ungoverned.
  await openChildChannel(AGENT_DIR);
  governChildSessions(
    services.modelRuntime,
    {
      cwd,
      tools: sandboxedTools,
      ...(sandboxedTools ? { withheld: unsuppliedBuiltIns(sandboxedTools, delegatedBuiltIns(projectSandbox)) } : {}),
      ...(publishInto ? { onChild: (child, ofProject) => adoptSubAgent(publishInto, child, ofProject) } : {}),
    },
    AGENT_DIR,
  );
  // The session's own, last like every tool published late, and never a sub-agent's: two hands on one page.
  const browserTools = agentBrowserOf(publishInto) ? createBrowserToolDefinitions(publishInto!.browser) : [];
  const created = await createAgentSessionFromServices({
      services,
      sessionManager,
      sessionStartEvent,
      // Sandbox replaces the built-in toolset with path-scoped equivalents,
      // and Pi's own built-ins it does not supply are not registered at all: see
      // unsuppliedBuiltIns.
      ...(sandboxedTools
        ? {
            noTools: "builtin" as const,
            customTools: ownToolset(deferOnDemandTools([...sandboxedTools, ...browserTools])),
            excludeTools: unsuppliedBuiltIns(sandboxedTools, delegatedBuiltIns(projectSandbox)),
          }
        : {}),
      ...(!sandboxedTools && config.tools ? { tools: config.tools } : {}),
      // No sandbox: the built-in toolset stands, and pdf_extract joins it — it is
      // not one of pi's built-ins, so nothing else would supply it. It stays
      // confined to the workspace, which is the only root there is to name here.
      ...(sandboxedTools
        ? {}
        : {
            customTools: ownToolset(deferOnDemandTools([
              createStructuredExchangeFigureToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.structuredExchange.maxBytes,
                // No sandbox: anything under the workspace is writable, the same
                // rule writeFileFromBrowser applies to the browser's own writes.
                writableRoot: await fs.realpath(cwd),
                projectRoot: cwd,
              }),
              createStructuredExchangeTableToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.structuredExchange.maxBytes,
                writableRoot: await fs.realpath(cwd),
                projectRoot: cwd,
              }),
              createTimelineComparisonToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.structuredExchange.maxBytes,
                writableRoot: await fs.realpath(cwd),
              }),
              createDrawioCheckToolDefinition({ cwd, allowedRoots: [await fs.realpath(cwd)] }),
              createBpmnCheckToolDefinition({ cwd, allowedRoots: [await fs.realpath(cwd)] }),
              createDiagramArrangeToolDefinition({ cwd, writableRoot: await fs.realpath(cwd) }),
              createPosterCheckToolDefinition({ cwd, allowedRoots: [await fs.realpath(cwd)] }),
              createPosterPicturesToolDefinition({ cwd, allowedRoots: [await fs.realpath(cwd)] }),
              createAttachedPicturesToolDefinition({ cwd, writableRoot: await fs.realpath(cwd) }),
              createStructuredExchangeToolDefinition({ projectRoot: cwd }),
              createInteractivePageToolDefinition(),
              workPlanTool,
              workPlanExtendedTool,
              // The extractors go last, and the order is not cosmetic. A tool published
              // mid-conversation invalidates a caching provider's prefix from its own
              // position onward; these four are the ones that appear late in a session,
              // so everything registered before them survives their arrival. Measured:
              // `pdf_extract` fifth of fourteen kept 9.2% of the prefix.
              createPdfExtractToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.pdf.maxBytes,
                writableRoot: await fs.realpath(cwd),
                ocr: config.pdf.ocr,
              }),
              createPdfRenderToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.pdf.maxBytes,
                writableRoot: await fs.realpath(cwd),
              }),
              createDocxExtractToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.docx.maxBytes,
                writableRoot: await fs.realpath(cwd),
              }),
              createXlsxExtractToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.xlsx.maxBytes,
                writableRoot: await fs.realpath(cwd),
              }),
              createPptxExtractToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.pptx.maxBytes,
                writableRoot: await fs.realpath(cwd),
              }),
              createMailExtractToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.mail.maxBytes,
                writableRoot: await fs.realpath(cwd),
                // An unpacked attachment is a document arriving by a route the user
                // never had a chance to name, so its extractor is published here,
                // inside the turn that wrote it. The trigger is the write: nothing
                // the agent merely says reaches this.
                ...(publishInto === undefined
                  ? {}
                  : {
                      onDocumentsWritten: (paths: string[]) => {
                        const tools = documentToolsForWrittenPaths(paths);
                        DEBUG("[pi-outpost] mail unpacked", paths, "publishing", tools);
                        for (const tool of tools) publishToolDuringTurn(publishInto, tool);
                      },
                    }),
              }),
              // Making a deck from a template, and drawing it to check it reads — published
              // with the extractors, when a presentation or a template enters the conversation.
              createPptxLayoutsToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.pptx.maxBytes,
                writableRoot: await fs.realpath(cwd),
                render: officeRenderSettings(),
              }),
              createPptxCreateToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.pptx.maxBytes,
                writableRoot: await fs.realpath(cwd),
                render: officeRenderSettings(),
              }),
              createPptxUpdateToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.pptx.maxBytes,
                writableRoot: await fs.realpath(cwd),
                render: officeRenderSettings(),
              }),
              createPptxRenderToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.pptx.maxBytes,
                writableRoot: await fs.realpath(cwd),
                render: officeRenderSettings(),
              }),
              // Writing Word documents in a template's styles, updating them, and drawing
              // them — published when a Word document or template enters the conversation.
              createDocxStylesToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.docx.maxBytes,
                writableRoot: await fs.realpath(cwd),
                render: officeRenderSettings(),
              }),
              createDocxCreateToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.docx.maxBytes,
                writableRoot: await fs.realpath(cwd),
                render: officeRenderSettings(),
              }),
              createDocxUpdateToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.docx.maxBytes,
                writableRoot: await fs.realpath(cwd),
                render: officeRenderSettings(),
              }),
              createDocxRenderToolDefinition({
                cwd,
                allowedRoots: [await fs.realpath(cwd)],
                maxBytes: config.docx.maxBytes,
                writableRoot: await fs.realpath(cwd),
                render: officeRenderSettings(),
              }),
              // Comparing two versions drives Word itself: Windows only.
              ...(process.platform === "win32"
                ? [
                    createDocxCompareToolDefinition({
                      cwd,
                      allowedRoots: [await fs.realpath(cwd)],
                      maxBytes: config.docx.maxBytes,
                      writableRoot: await fs.realpath(cwd),
                      render: officeRenderSettings(),
                    }),
                  ]
                : []),
              // Published on demand too, when the conversation touches the project's model.
              createStructuredExchangeProjectModelToolDefinition({ projectRoot: cwd }),
              ...browserTools,
            ])),
          }),
    });
  if (sandboxedTools) {
    // The delegation first: it names the cause when Pi's own bash is what remains.
    assertDelegatedBash(created.session, projectSandbox);
    assertNoUnconfinedBuiltIns(created.session);
    // The skills the agent is told about, made readable: they live outside the project.
    if (publishInto) {
      const skillDirs = services.resourceLoader.getSkills().skills.map((skill) => skill.baseDir || path.dirname(skill.filePath));
      const real = await Promise.all([...new Set(skillDirs)].map((dir) => realRoot(dir).catch(() => path.resolve(dir))));
      const agentDir = await realRoot(AGENT_DIR).catch(() => path.resolve(AGENT_DIR));
      // Never a directory that would open more than skills: the disk's root, the home
      // directory, or one holding the agent directory — where auth.json keeps the keys.
      publishInto.setSkillReadRoots(
        real.filter((dir) => dir !== path.parse(dir).root && dir !== os.homedir() && !isWithin(dir, agentDir)),
      );
    }
    const shadowed = shadowedBashWarning(created.session.extensionRunner.getAllRegisteredTools(), projectSandbox);
    if (shadowed !== undefined) console.warn(`[pi] WARNING ${shadowed}`);
    if (publishInto) {
      if (shadowed === undefined) shadowedBashWarnings.delete(publishInto.root);
      else shadowedBashWarnings.set(publishInto.root, shadowed);
    }
    activateDefaultTools(created.session, services.settingsManager.getDefaultTools());
  }
  return {
    ...created,
    services,
    diagnostics: services.diagnostics,
  };
};

/**
 * Honour Pi's `defaultTools` setting in a sandboxed session.
 *
 * The sandbox needs `noTools: "builtin"`, and the SDK reads that as "start with
 * nothing active", skipping `defaultTools` altogether. Tools Pi registers inactive —
 * `codemode`, `tool_search` — have no other way on, so a user who enabled them for
 * `pi` found them missing here.
 *
 * Only adds, and never one of Pi's own built-ins. Those the sandbox does not replace
 * are not registered at all (see unsuppliedBuiltIns), so this filter is a second
 * line: a setting naming `bash` must never be what brings the unconfined one back.
 * A sandboxed tool of the same name is registered from the SDK, not as a built-in,
 * and is the confined one.
 */
function activateDefaultTools(
  session: Pick<AgentSession, "getActiveToolNames" | "getAllTools" | "setActiveToolsByName">,
  defaultTools: string[] | undefined,
): void {
  if (!defaultTools) return;
  const active = new Set(session.getActiveToolNames());
  const activatable = new Set(
    session
      .getAllTools()
      .filter((tool) => tool.sourceInfo.source !== "builtin")
      .map((tool) => tool.name),
  );
  const added = defaultTools.filter((name) => !active.has(name) && activatable.has(name));
  if (added.length === 0) return;
  DEBUG("[pi-outpost] activating defaultTools under sandbox:", added);
  session.setActiveToolsByName([...active, ...added]);
}

// The SDK decides this once, when it constructs its ModelRuntime — it reads
// `process.env.PI_OFFLINE` there and keeps the answer — so the variable has to be
// set before the runtime exists, not merely present in our config object.
if (config.offline) process.env.PI_OFFLINE = "1";
// Before any extension is loaded: some read the path as they load.
presentNodeToExtensions(findOnPath(process.platform === "win32" ? "node.exe" : "node"));

/**
 * The one agent-runtime boundary (see agentRuntime.ts). `embedded` keeps the SDK
 * session in this process; `rpc` supervises a `pi --mode rpc` child. Both answer
 * the same WebSocket protocol, and a startup failure here is fatal on purpose —
 * falling back to the other runtime would silently run something the operator did
 * not configure.
 */
/**
 * Build an agent runtime rooted at one project.
 *
 * Takes its cwd rather than reading the server's: this is what a second project
 * calls to get a session of its own. Everything else it needs — extensions,
 * skills, prompt templates, the tool allowlist — is server-wide configuration and
 * is the same for every project.
 */
async function buildRuntimeFor(target: Workspace): Promise<AgentRuntime> {
  const cwd = target.settings.cwd;
  if (config.agentRuntime.mode === "rpc") {
    // Where a standalone executable, which has no file beside it, writes the extensions it carries.
    const RPC_EXTENSIONS_DIR = path.join(AGENT_DIR, "pi-outpost", "rpc-extensions");
    // The child builds its own toolset, so everything the embedded runtime hands
    // to the SDK has to be said on the command line instead: the same skills,
    // extensions, prompt templates, tool allowlist and system prompt — plus
    // pi-outpost's own tools, which exist nowhere else and travel as an extension.
    const toolsExtension = await resolveToolsExtension(RPC_EXTENSIONS_DIR);
    const appRelayExtension = await resolveAppRelayExtension(RPC_EXTENSIONS_DIR);
    // Not worth refusing to start for: without it, a card shows its tool's text.
    const appRelay = await ExtensionAppRelay.open().catch((error: Error) => {
      console.warn(`[pi] extension apps are not available: ${error.message}`);
      return undefined;
    });
    const builtIn = builtInPaths(
      builtInExtensions().length === 0 ? [] : chooseBuiltInFor(cwd, (await extensionGate(cwd, AGENT_DIR, approvalStoreFor(AGENT_DIR, cwd))).settingsManager),
    );
    return await createRpcRuntime({
      settings: config.agentRuntime,
      cwd,
      agentDir: AGENT_DIR,
      sessionDir: SESSION_DIR,
      ...(appRelay ? { appRelay } : {}),
      resourceArgs: [
        // First: pi loads them in this order, before those it discovers, and an extension
        // registers its app as it loads.
        ...(appRelay ? ["--extension", appRelayExtension] : []),
        ...rpcResourceArgs(config, {
          bundledSkills: config.noSkills ? [] : BUNDLED_SKILLS,
          builtIn,
          appendSystemPrompt: composeAppendSystemPrompt(config),
        }),
        "--extension",
        toolsExtension,
      ],
      env: {
        [TOOLS_ENV_VAR]: JSON.stringify({
          cwd,
          maxBytes: {
            pdf: config.pdf.maxBytes,
            docx: config.docx.maxBytes,
            xlsx: config.xlsx.maxBytes,
            pptx: config.pptx.maxBytes,
            structuredExchange: config.structuredExchange.maxBytes,
            mail: config.mail.maxBytes,
          },
          versions: { root: VERSIONS.root, ...config.versions },
          officeRender: officeRenderSettings(),
          ocr: config.pdf.ocr,
          ...(config.docx.template !== undefined ? { docxTemplate: config.docx.template } : {}),
          ...(config.pptx.template !== undefined ? { pptxTemplate: config.pptx.template } : {}),
        } satisfies PiOutpostToolsSettings),
      },
    });
  }
  return await createEmbeddedRuntime({
    factory: makeCreateRuntime(target.sandboxedTools, target),
    cwd,
    agentDir: AGENT_DIR,
    sessionManager: SessionManager.create(cwd, SESSION_DIR),
    onModelFallback: (message) => console.warn(`[pi] ${message}`),
  });
}

/**
 * The server's own project. A failure here is fatal on purpose — falling back to
 * the other runtime would silently run something the operator did not configure —
 * whereas a failure opening a *second* project is reported to the client that
 * asked and leaves the server running.
 */
const builtRuntime: AgentRuntime = await (async () => {
  try {
    return await buildRuntimeFor(workspace);
  } catch (error) {
    complain(error);
    await app.close();
    process.exit(1);
  }
})();

// The session exists now, so the workspace is whole. Everything below reaches the
// agent through it: there is no second name for the runtime, which is what stops a
// handler from driving the wrong project once the server holds more than one.
workspace.attachRuntime(builtRuntime);
reportPiDiagnostics(workspace);
await keepToAllowedModel(workspace);

// Nothing to race with at boot: this is the first, so it is its own winner — and
// the default, which is what an unnamed connection and a pinned embed both get.
workspaces.add(workspace);

/**
 * The project the server's sandbox root belongs to: the one it booted with. Every
 * other project is confined to its own directory and takes only the permissions from
 * the server's sandbox (see workspaceOptions).
 */
const serverProject = workspace;

/**
 * The sandbox a project's tools are rebuilt with. The server's own project uses the
 * server's sandbox as configured; any other keeps its own root and writable root and
 * takes the server's permissions. Applying Settings from a second project used to
 * rebuild it with the first project's root, confining its agent to the wrong
 * directory — and the sandbox the panel sends back is the server's, whatever changed.
 */
function sandboxFor(target: Workspace): SandboxConfig | undefined {
  if (!config.sandbox) return undefined;
  // By root, not identity: a side session of the server's project is confined like it.
  if (target.root === serverProject.root) return config.sandbox;
  const own = target.settings.sandbox;
  return {
    ...config.sandbox,
    root: own?.root ?? target.settings.cwd,
    writableRoot: own?.writableRoot,
  };
}

/**
 * Whether Settings may move the sandbox root from this project: only from the server's
 * own. Other open projects are unaffected when it moves — each has its own directory —
 * and an embedded widget in `settings` mode, bound to this project, keeps its root
 * control even while the server holds others (see the embed spec).
 */
function rootEditableFrom(target: Workspace): boolean {
  return target === serverProject;
}

/** Resource repository state is per workspace; repository mutexes are shared by the service implementation. */
const resourceServices = new Map<string, ResourceRepositoryService>();
const resourceInventories = new Map<string, AgentResourceInventory>();
const resourceWorkspaceRoots = new Map<string, Set<string>>();
/** The skills last named in the log, per project: the same list is not printed twice. */
const loggedSkills = new Map<string, string>();

function logSkills(target: Workspace): void {
  const skills = target.agent.snapshot().commands.filter((command) => command.source === "skill").map((command) => command.name).join(", ") || "(none)";
  if (loggedSkills.get(target.root) === skills) return;
  loggedSkills.set(target.root, skills);
  console.log(`[pi] skills: ${skills}`);
}

const resourceRefreshHints = new Map<string, string>();
const resourceReloadSyncs = new Map<string, Promise<AgentResourceInventory>>();

function rebuildResourceWorkspaceIndex(): void {
  resourceWorkspaceRoots.clear();
  const repositoryPaths = new Set(
    [...resourceInventories.values()].flatMap((inventory) => inventory.repositories.map((repository) => repository.path)),
  );
  const configuredRoots = [...allSkillPaths(config), ...allExtensionPaths(config)].map((root) => path.resolve(root));
  for (const repositoryPath of repositoryPaths) {
    const members = new Set<string>();
    for (const target of workspaces.all()) {
      const loaded = resourceInventories.get(target.root)?.repositories.some((repo) => repo.path === repositoryPath) === true;
      const configured = configuredRoots.some((root) => isWithin(repositoryPath, root));
      const projectLocal = isWithin(repositoryPath, target.root);
      if (loaded || configured || projectLocal) members.add(target.root);
    }
    resourceWorkspaceRoots.set(repositoryPath, members);
  }
}

function resourceService(target: Workspace): ResourceRepositoryService {
  let service = resourceServices.get(target.root);
  if (!service) {
    service = new ResourceRepositoryService();
    resourceServices.set(target.root, service);
  }
  return service;
}

function resourceInventoryInput(target: Workspace) {
  const state = target.agent.snapshot();
  return {
    resources: state.resources ?? [],
    capabilities: state.resourceCapabilities ?? { skills: "unavailable" as const, extensions: "unavailable" as const },
    configuredSkillPaths: config.skillPaths,
    userSkillPaths: config.userSkillPaths,
    configuredExtensionPaths: config.extensionPaths,
    userExtensionPaths: config.userExtensionPaths,
    userSkillCollections: config.userSkillCollections,
    extensionLock: config.extensionLock === true,
  };
}

/**
 * How long starting a project waits for its resource inventory.
 *
 * The inventory feeds the Agent resources panel and nothing on the way to a usable
 * session, and it asks git about every repository a skill or extension comes from. A
 * start does not wait for that past this grace: the inventory carries on and is sent
 * to the project's clients when it lands. Inside the grace — the usual case — the
 * snapshot carries it as before.
 */
const INVENTORY_START_GRACE_MS = 1_000;

/** The inventory a start waits for, briefly; the rest of it arrives as a message. */
async function startResourceInventory(target: Workspace): Promise<void> {
  // Before startup completes no client is bound yet — and this module is still being
  // evaluated, its client table not yet declared. The snapshot every client is sent
  // on binding carries the inventory once it has landed.
  await inventoryWithinGrace(target, refreshResourceInventory(target), () => startupComplete);
}

/**
 * Wait for an inventory being built, for `INVENTORY_START_GRACE_MS` at most. Landed
 * inside it, the snapshot that follows carries it; landed later, it is sent on its own
 * to the project's clients, when `announce` allows. Failures are reported here.
 *
 * A session replacement waits through this too. It used to wait for the whole inventory:
 * a git question per repository a skill or extension comes from, which on a machine
 * where every git start is slow held "+ new" and every switch on a blank page for minutes.
 */
async function inventoryWithinGrace(
  target: Workspace,
  building: Promise<AgentResourceInventory>,
  announce: () => boolean = () => true,
): Promise<void> {
  let landed = false;
  const inventory = building.then(
    (value) => {
      landed = true;
      return value;
    },
    (error: unknown) => {
      landed = true;
      reportError(error);
      return undefined;
    },
  );
  await Promise.race([inventory, new Promise((resolve) => setTimeout(resolve, INVENTORY_START_GRACE_MS).unref())]);
  if (landed) return;
  void inventory.then((value) => {
    if (value && announce()) broadcast(target, { type: "agent_resource_inventory", inventory: value });
  });
}

/** An inventory slower than this says so in the log, with what it went through. */
const SLOW_INVENTORY_MS = 2_000;

async function refreshResourceInventory(target: Workspace, updatedRepositoryPath?: string): Promise<AgentResourceInventory> {
  const startedAt = Date.now();
  // For the tests of a slow inventory: git cannot be made slow on every platform alike.
  const delay = Number(process.env.PI_OUTPOST_TEST_INVENTORY_DELAY_MS);
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
  const service = resourceService(target);
  let slowest = "";
  let inventory = await service.buildInventory(resourceInventoryInput(target), ({ cwd, args, ms }) => {
    slowest = ` — slowest git command ${(ms / 1000).toFixed(1)}s: git ${args.join(" ")}, in ${cwd}`;
  });
  const took = Date.now() - startedAt;
  if (took >= SLOW_INVENTORY_MS) {
    // Usually git, but not always: a slow disk or a busy process shows as a fast slowest command.
    console.warn(`[pi] resource inventory took ${(took / 1000).toFixed(1)}s for ${inventory.repositories.length} repositories${slowest}`);
  }
  if (updatedRepositoryPath) {
    const repository = inventory.repositories.find((candidate) => candidate.path === updatedRepositoryPath);
    if (repository) {
      await service.refresh(repository.id, config.extensionLock === true);
      inventory = service.inventory(inventory.capabilities);
    }
  }
  resourceInventories.set(target.root, inventory);
  rebuildResourceWorkspaceIndex();
  return inventory;
}

await startResourceInventory(workspace);

/**
 * Projects opened in an earlier run. Their resources are built, their sessions are
 * not: startup time must not grow with the number of open projects, and a project
 * nobody opens in this run should never cost a model, extension and skill load.
 *
 * A project that has gone missing is dropped with a warning rather than being
 * fatal: a server must still start when a directory was moved or unmounted, and
 * the one it booted with is always there.
 */
for (const root of config.openProjects) {
  if (workspaces.get(root)) continue;
  try {
    const restored = await Workspace.create({
      ...workspaceOptions({ cwd: root }),
      onDocumentsWritten: publishWrittenDocuments(() => restored),
      onDirectoryChanged: (relPath) => {
        restored.noteDirectoryChange();
        broadcast(restored, { type: "directory_changed", path: relPath });
      },
      onGitChanged: (repo) => broadcast(restored, { type: "git_changed", repo }),
      onRepositoriesChanged: () =>
        broadcast(restored, {
          type: "git_repositories_changed",
          available: restored.repos.length > 0 && restored.gitUnavailable === undefined,
          ...(restored.gitUnavailable ? { unavailable: restored.gitUnavailable } : {}),
        }),
      createRuntime: () => { throw new Error("unused: runtimes are built through ensureStarted"); },
    });
    workspaces.add(restored);
    rebuildResourceWorkspaceIndex();
  } catch (error) {
    console.warn(`[pi] could not reopen ${root}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

workspace.workPlan = await loadWorkPlan(workspace.agent.snapshot().sessionFile);
workspace.workPlanSessionFile = workspace.agent.snapshot().sessionFile;
// Withheld first: it clears the idle counts, and the work plan tools enrol in them.
restoreDocumentTools(workspace);
// The bound session may already have a plan — resumed, or the server restarted under
// one. An agent that inherits work should inherit the tools for it, not discover them.
publishWorkPlanTools(workspace, workspace.workPlan);

/**
 * Session replacement events are synchronous, while their sidecar reads are not.
 * Keep those reads ordered so a fork can wait for the replacement snapshot before
 * copying and announcing its inherited plan. Without the queue, a late ENOENT read
 * could overwrite the copied plan with null.
 */
/**
 * Restore recently used tools from this branch; withhold unrelated and expired schemas.
 *
 * Their four schemas come to some 8 000 characters — around a quarter of a session's
 * prompt floor — telling a conversation how to read Word, Excel, PowerPoint and PDF.
 * Most conversations never open one, and the ones that do say so first.
 */
function restoreDocumentTools(workspace: Workspace): void {
  // And the project model tool, withheld for the same reason: see projectModelTool.ts.
  for (const tool of DEFERRED_TOOLS) workspace.agent.setToolPublished(tool, false);
  workspace.documentToolIdleTurns.clear();
  workspace.documentToolsEverUsed.clear();
  workspace.documentToolsUsedThisTurn.clear();
  const restored = restoredDocumentTools(workspace.agent.branchEntries?.() ?? workspace.agent.contextEntries());
  for (const name of restored.everUsed) workspace.documentToolsEverUsed.add(name);
  for (const [name, count] of restored.idle) {
    if (workspace.agent.setToolPublished(name, true)) workspace.documentToolIdleTurns.set(name, count);
  }
  // Withheld, not out of reach: they are registered deferred, and this is how the agent
  // loads one by itself. Pi registers it inactive and only switches it on for MCP servers.
  // Not registered under noExtensions, and then this does nothing.
  workspace.agent.setToolPublished(TOOL_SEARCH_TOOL, true);
}

/**
 * Put the on-demand tools back as the idle counts say: a tool they track stays, the rest go.
 *
 * Every path in this file that publishes one enrols it in the counts, so a published tool
 * they do not track was published behind the server's back. The SDK does exactly that:
 * `navigateTree` restores the loadout the transcript recorded and activates every tool the
 * transcript never mentioned, as if it had just been registered — and withheld tools are
 * the ones it never mentioned. Untracked, they were never aged out, and stayed published
 * for the rest of the session. So this runs after a rewind, and also before every prompt
 * and at the end of every turn, to catch the next path nobody has thought of yet.
 */
function reassertOnDemandTools(workspace: Workspace): void {
  for (const tool of DEFERRED_TOOLS) {
    workspace.agent.setToolPublished(tool, workspace.documentToolIdleTurns.has(tool));
  }
}

/**
 * Publish the extractors a prompt calls for, before the turn carrying it goes out.
 *
 * Sticky: nothing is withdrawn here. A conversation that has handled one PDF usually
 * handles another, and withdrawing would invalidate a caching provider's prefix a
 * second time to save what it had already stopped paying for.
 */
function publishDocumentTools(workspace: Workspace, text: string): string[] {
  const published: string[] = [];
  const called = [...documentToolsFor(text), ...(promptNamesProjectModel(text, workspace.projectModelFiles) ? [PROJECT_MODEL_TOOL] : [])];
  for (const tool of called) {
    // Naming the document is what resets the clock, whether or not the tool was already
    // there: the conversation has just turned back to a document of that kind.
    if (workspace.agent.setToolPublished(tool, true)) {
      if (!workspace.documentToolIdleTurns.has(tool)) published.push(tool);
      workspace.documentToolIdleTurns.set(tool, 0);
    }
  }
  return published;
}

/**
 * Publish an on-demand tool from inside a turn — the agent has just touched what it serves.
 *
 * The embedded session re-reads its tool set before every request of a turn, so the tool
 * reaches the very next call to the model. Aged like a tool published from the prompt.
 */
function publishToolDuringTurn(workspace: Workspace, tool: string): void {
  if (workspace.documentToolIdleTurns.has(tool)) return;
  if (workspace.agent.setToolPublished(tool, true)) workspace.documentToolIdleTurns.set(tool, 0);
}

/** The tool names a `tool_search` result says it loaded: `details.loaded`, or none. */
function toolSearchLoaded(details: unknown): string[] {
  const loaded = (details as { loaded?: unknown } | null)?.loaded;
  return Array.isArray(loaded) ? loaded.filter((name): name is string => typeof name === "string") : [];
}

/**
 * Undo a publication whose turn never happened.
 *
 * Publishing has to precede the dispatch, so it precedes the runtime's answer about
 * whether the prompt was taken at all — and a refused prompt raises no `agent_end`, so
 * nothing would age the tool out. Without this, a prompt rejected for want of a model
 * leaves an extractor in the next, unrelated request.
 */
function unpublishDocumentTools(workspace: Workspace, tools: string[]): void {
  for (const tool of tools) {
    workspace.agent.setToolPublished(tool, false);
    workspace.documentToolIdleTurns.delete(tool);
  }
}

/**
 * How long the extended Work Plan tool may go unused before it is withdrawn.
 *
 * Five, like an extractor that has been called, and for the same reason: a plan is worked
 * in bursts, and the quiet turns between them are not evidence that the plan is over.
 * Never one — the `unused` threshold pays back a *guess*, a document named in passing that
 * turned out not to matter, and there is no guess here: the tool is published because a
 * plan exists, which is a fact the sidecar states.
 *
 * What makes ageing it safe at all is that the way back is the agent's, not only the
 * user's. `work_plan` is never withheld, its description names the extended half, and any
 * successful call to either republishes the pair from inside the turn — see the
 * `tool_result` handler. Extractors can likewise return through a remembered call or search.
 */
const WORK_PLAN_EXTENDED_IDLE_LIMIT = 5;

/**
 * Age every published on-demand tool by one turn, and forget the ones that have gone quiet.
 *
 * Called when a turn ends. A tool used during it was reset to zero as it was called, so
 * what is counted here is silence.
 */
function ageDocumentTools(workspace: Workspace): void {
  const used = workspace.documentToolsUsedThisTurn;
  for (const [tool, idle] of workspace.documentToolIdleTurns) {
    // A turn that called it is not a turn it sat idle through.
    if (used.has(tool)) continue;
    const limit =
      tool === WORK_PLAN_EXTENDED_TOOL
        ? WORK_PLAN_EXTENDED_IDLE_LIMIT
        : workspace.documentToolsEverUsed.has(tool)
          ? DOCUMENT_TOOL_IDLE_LIMIT.used
          : DOCUMENT_TOOL_IDLE_LIMIT.unused;
    if (idle + 1 < limit) {
      workspace.documentToolIdleTurns.set(tool, idle + 1);
      continue;
    }
    workspace.agent.setToolPublished(tool, false);
    workspace.documentToolIdleTurns.delete(tool);
  }
  used.clear();
  reassertOnDemandTools(workspace);
}

/**
 * The extended Work Plan tool is published while there is a plan to act on, and withdrawn
 * again once the conversation has stopped touching it.
 *
 * Derived from the plan itself at every point where the plan can change — a mutation, a
 * session replacement, the initial bind — rather than from a flag someone has to remember
 * to keep in step. The runtime says whether it took: an RPC child publishes both tools
 * always, which is the documented cost of that dialect, and there is nothing to age there.
 *
 * Existing is necessary and no longer sufficient. Its schema is 3.6 KB and it sat in every
 * request for the life of a plan, most of them nowhere near dependencies or evidence, so it
 * is enrolled in the same idle count as the extractors — which is also what resets the
 * count, since every call that reaches this function is the plan being worked.
 */
function publishWorkPlanTools(workspace: Workspace, plan: WorkPlan | null): void {
  const published = plan !== null;
  if (!workspace.agent.setToolPublished(WORK_PLAN_EXTENDED_TOOL, published)) return;
  if (published) workspace.documentToolIdleTurns.set(WORK_PLAN_EXTENDED_TOOL, 0);
  else workspace.documentToolIdleTurns.delete(WORK_PLAN_EXTENDED_TOOL);
}

/**
 * `after` is work the snapshot must reflect — the resource inventory — and is
 * awaited inside the chain rather than before calling this: `workPlanSync` has to
 * cover the whole replacement from the moment the event arrives. Chained only
 * after the inventory, a replacement awaiting `workPlanSync` in the meantime saw
 * the previous, settled promise and went on before the inherited plan loaded.
 */
function queueWorkPlanSessionSync(workspace: Workspace, after?: Promise<unknown>): Promise<void> {
  const sessionFile = workspace.agent.snapshot().sessionFile;
  workspace.workPlanSync = workspace.workPlanSync.catch(() => {}).then(async () => {
    if (after) await after.catch(() => {});
    const inheritanceSource = workspace.workPlanInheritanceSource;
    const inherited =
      inheritanceSource !== undefined && !sameSessionFile(inheritanceSource, sessionFile);
    let plan: WorkPlan | null = null;
    try {
      if (inherited) await copyWorkPlan(inheritanceSource, sessionFile);
      plan = await loadWorkPlan(sessionFile);
    } catch (error) {
      reportError(error);
    }
    if (!sameSessionFile(workspace.agent.snapshot().sessionFile, sessionFile)) return;
    workspace.workPlan = plan;
    workspace.workPlanSessionFile = sessionFile;
    // Rebuild from the selected branch: a resumed conversation keeps its recent tools,
    // while a new conversation starts empty. Restore the work plan tools afterwards.
    restoreDocumentTools(workspace);
    publishWorkPlanTools(workspace, plan);
    // A new session starts from the default model again; a resumed one from its own.
    await keepToAllowedModel(workspace);
    broadcast(workspace, { type: "session_replaced", ...snapshot(workspace) });
    // The new session binds before this snapshot goes out, and its extensions may already
    // have asked something in `session_start` — a question the snapshot just wiped from
    // every client while the binding, and any prompt held for it, waits on the answer.
    for (const request of workspace.pendingDialogs.values()) broadcast(workspace, request);
    if (inherited) broadcast(workspace, { type: "work_plan_changed", workPlan: plan });
    announceWorkspaceActivity();
    console.log(`[pi] session ${workspace.agent.snapshot().sessionId}`);
  });
  // Stored settled, never rejected. This promise is a sequencer — `get_outcome`
  // and the prompt path await it to mean "the plan for this session has landed" —
  // and a rejection left in it is not a one-off failure: every later awaiter
  // inherits the same rejection, so one throw in this body (a snapshot that an
  // extension renderer made throw, say) silently broke Outcome for the life of
  // the workspace. Report it once here instead.
  workspace.workPlanSync = workspace.workPlanSync.catch(reportError);
  return workspace.workPlanSync;
}

function queueWorkPlanToolSync(workspace: Workspace, sessionFile: string, changed: boolean): void {
  workspace.workPlanSync = workspace.workPlanSync.catch(() => {}).then(async () => {
    let plan: WorkPlan | null;
    try {
      plan = await loadWorkPlan(sessionFile);
    } catch (error) {
      reportError(error);
      return;
    }
    if (!sameSessionFile(workspace.agent.snapshot().sessionFile, sessionFile)) return;
    workspace.workPlan = plan;
    workspace.workPlanSessionFile = sessionFile;
    publishWorkPlanTools(workspace, plan);
    if (changed) {
      broadcast(workspace, { type: "work_plan_changed", workPlan: plan });
      announceWorkspaceActivity();
    }
  });
  // Settled, for the reason given in queueWorkPlanSessionSync.
  workspace.workPlanSync = workspace.workPlanSync.catch(reportError);
}

function modelName(workspace: Workspace): string {
  const model = workspace.agent.snapshot().model;
  return model ? `${model.provider}/${model.id}` : "unknown";
}

/**
 * The thinking levels to report for a workspace's current model.
 *
 * A deployment's declaration wins over the runtime's: this setting exists because the
 * runtime is guessing, and for a model it does not recognise its guess is the full set
 * — a slider offering levels the model cannot honour, snapping back with no reason
 * given. Undefined when neither has anything to say, which a client reads as "offer
 * everything", exactly as before.
 */
function acceptedThinkingLevels(workspace: Workspace): ThinkingLevel[] | undefined {
  const state = workspace.agent.snapshot();
  return declaredThinkingLevels(config.thinkingLevels, state.model) ?? state.thinkingLevels;
}

/**
 * Settle the thinking level on the model that is now current, and say what it
 * settled at.
 *
 * A model change moves the scale under the level the session is carrying: the new
 * model may not accept it. The runtime clamps only what it knows — never a
 * deployment's declaration, which it has never been told about, and over RPC not
 * observably at all, since that dialect pushes no thinking-level record. Left
 * alone, a client keeps showing `high` for a model that takes only `off`, on a
 * slider with one stop it cannot move.
 */
async function settleThinkingLevel(workspace: Workspace): Promise<void> {
  const levels = acceptedThinkingLevels(workspace);
  const current = workspace.agent.snapshot().thinkingLevel;
  if (levels && !levels.includes(current)) {
    await workspace.agent.setThinkingLevel(clampThinkingLevel(current, levels));
  }
  // Broadcast either way: the runtime may have clamped on its own during the model
  // change, and the level the client holds is then already wrong.
  broadcast(workspace, { type: "thinking_changed", level: workspace.agent.snapshot().thinkingLevel });
}

function contextUsage(workspace: Workspace): ContextUsage | undefined {
  return workspace.agent.snapshot().contextUsage;
}

/** The deployment's rule for the slash commands its users may see and run. */
function commandPolicy(): CommandPolicy {
  return {
    ...(config.blockedCommands ? { blocked: config.blockedCommands } : {}),
    ...(config.allowedCommands ? { allowed: config.allowedCommands } : {}),
  };
}

/**
 * Whether a prompt invokes a command this deployment keeps from its users. Checked where
 * the user's text enters, before anything else runs; the extension that registered the
 * command keeps doing everything else it does.
 */
/**
 * The completions of an extension command's arguments, answered to the socket that asked and naming
 * what they answer, so a composer that has typed on drops a late answer. A command the policy keeps
 * from users, or one the runtime does not list as completing, is never asked.
 */
async function answerExtensionApp(workspace: Workspace, socket: WebSocket, message: Record<string, unknown>): Promise<void> {
  const { requestId, id, toolCallId, name, args } = message;
  if (typeof requestId !== "string" || typeof id !== "string") return;
  const opens = message.type === "extension_app_open";
  const type = opens ? "extension_app_page" as const : "extension_app_result" as const;
  try {
    const apps = workspace.agent.extensionApps;
    if (!apps) throw new Error("This agent runtime does not run extension apps");
    if (opens) return send(socket, { type: "extension_app_page", requestId, html: await apps.page(id) });
    if (typeof toolCallId !== "string" || typeof name !== "string" || typeof args !== "object" || args === null || Array.isArray(args)) {
      throw new Error("The call is malformed");
    }
    send(socket, { type: "extension_app_result", requestId, result: await apps.call(id, { name, args: args as Record<string, unknown>, toolCallId }) });
  } catch (error) {
    send(socket, { type, requestId, error: error instanceof Error ? error.message : String(error) });
  }
}

async function answerArgumentCompletions(
  workspace: Workspace,
  socket: WebSocket,
  message: { requestId: string; name: string; argumentPrefix: string },
): Promise<void> {
  const { requestId, name, argumentPrefix } = message;
  let items: ArgumentCompletion[] = [];
  try {
    const listed = workspace.agent.snapshot().commands.find((command) => command.name === name);
    if (listed?.completesArguments && commandOffered(name, commandPolicy()) && workspace.agent.completeCommandArguments) {
      items = await workspace.agent.completeCommandArguments(name, argumentPrefix);
    }
  } catch {
    items = [];
  }
  send(socket, { type: "command_argument_completions", requestId, name, argumentPrefix, items });
}

function refusesCommand(workspace: Workspace, text: string): boolean {
  return refusesPrompt(text, commandPolicy(), workspace.agent.snapshot().commands);
}

/** Whether `allowedModels` lets a session run on this model. No list: every model. */
function isAllowedModel(model: { provider: string; id: string } | undefined): boolean {
  const allowed = config.allowedModels;
  if (!allowed) return true;
  return model !== undefined && allowed.some((a) => a.provider === model.provider && a.id === model.id);
}

/**
 * Put the session on a model `allowedModels` permits, when it is on another one.
 *
 * A session starts on the agent directory's default model, and a new one starts from it
 * again — a choice the user made for pi, not the deployment's. The list filtered what the
 * switcher offered and nothing else, so a deployment restricted to one model answered with
 * the user's default until someone opened the switcher. Moved to the first allowed model,
 * for this session only (the agent directory's default is left alone). Never throws: a
 * start must not fail on it, and having no allowed model is `credentialStatus`'s to report.
 * Whether the session is on an allowed model afterwards.
 */
async function keepToAllowedModel(workspace: Workspace): Promise<boolean> {
  if (isAllowedModel(workspace.agent.snapshot().model)) return true;
  const choice = availableModels(workspace)[0];
  if (!choice) return false;
  try {
    await workspace.agent.setModel(choice.provider, choice.id);
  } catch (error) {
    reportError(error);
  }
  return isAllowedModel(workspace.agent.snapshot().model);
}

function availableModels(workspace: Workspace): ModelChoice[] {
  const models = workspace.agent.snapshot().models;
  if (!config.allowedModels) return models;
  const allowed = config.allowedModels;
  return models.filter((m) => allowed.some((a) => a.provider === m.provider && a.id === m.id));
}

/**
 * Which providers can actually answer, and where their credentials live.
 *
 * The client needs "no provider is configured" (onboard the user) apart from
 * "providers are configured but no model survives `allowedModels`" (a config
 * problem) — hence `providers` *and* `usableModel`, rather than an empty model
 * list, which conflates the two.
 */
function credentialStatus(workspace: Workspace, ): CredentialStatus {
  const usableModel = availableModels(workspace).length > 0;
  return {
    providers: workspace.agent.snapshot().providers,
    usableModel,
    // Only while onboarding needs it: an absolute path names the server's OS account,
    // and there is no reason for a working server to tell every client where it lives.
    ...(usableModel ? {} : { agentDir: AGENT_DIR }),
    ...(config.credentialsLock ? { locked: true } : {}),
    ...(workspace.agent.credentials ? { signIn: true } : {}),
    gitHosts,
  };
}

/**
 * Re-read the Git host list and, when it changed, tell every client of every project:
 * the store is server-wide, like the provider credentials.
 */
async function gitHostsChanged(): Promise<void> {
  const next = await listGitHosts(GIT_CREDENTIALS);
  if (JSON.stringify(next) === JSON.stringify(gitHosts)) return;
  gitHosts = next;
  for (const open of workspaces.all()) {
    // No agent to ask yet, and no page on it: the snapshot that follows its start carries the list.
    if (!open.started) continue;
    broadcast(open, { type: "credentials_changed", models: availableModels(open), model: modelName(open), credentials: credentialStatus(open) });
  }
}

async function handleSetGitHostCredential(socket: WebSocket, host: string, username: string, secret: string, requestId: string): Promise<void> {
  if (config.credentialsLock) {
    send(socket, { type: "git_host_credential_result", requestId, ok: false, message: CREDENTIALS_LOCKED });
    return;
  }
  try {
    const key = await storeGitHostCredential(GIT_CREDENTIALS, host, username, secret);
    send(socket, { type: "git_host_credential_result", requestId, ok: true, host: key });
  } catch (error) {
    // Never the secret: a store error names the host or the rule broken, nothing typed.
    const message = error instanceof GitCredentialError ? error.message : "Could not store the credential on this server";
    if (!(error instanceof GitCredentialError)) console.warn(`[pi] storing a Git host credential failed: ${error instanceof Error ? error.message : String(error)}`);
    send(socket, { type: "git_host_credential_result", requestId, ok: false, message });
    return;
  }
  await gitHostsChanged();
}

async function handleRemoveGitHostCredential(socket: WebSocket, host: string, requestId: string): Promise<void> {
  if (config.credentialsLock) {
    send(socket, { type: "git_host_credential_result", requestId, ok: false, message: CREDENTIALS_LOCKED });
    return;
  }
  try {
    await removeGitHostCredential(GIT_CREDENTIALS, host);
    send(socket, { type: "git_host_credential_result", requestId, ok: true, host });
  } catch (error) {
    console.warn(`[pi] removing a Git host credential failed: ${error instanceof Error ? error.message : String(error)}`);
    send(socket, { type: "git_host_credential_result", requestId, ok: false, message: "Could not remove the credential on this server" });
    return;
  }
  await gitHostsChanged();
}

/**
 * Snapshot for `hello` / `session_replaced`. Mid-stream connects are covered:
 * the runtime keeps the partial assistant message in its message list from
 * message_start, and historyToItems adds running tool cards for toolCalls
 * without a result yet.
 */
/**
 * User messages persisted on the current branch, oldest first — lets the UI edit a past prompt.
 *
 * The text is the bubble's own spelling (`userMessageText`), not `contentText`:
 * the client pairs these onto its bubbles by text, so a message whose `@` mention
 * was absolutized — or that carried an image — would not match the bubble it
 * belongs to, and the mismatch drops the id of every bubble above it too.
 */
function branchUserEntries(workspace: Workspace): { entryId: string; text: string }[] {
  return workspace.agent
    .contextEntries()
    .filter((e) => e.type === "message" && e.message?.role === "user")
    .map((e) => ({ entryId: e.id, text: userMessageText(e.message!.content as never, workspace.browserRoot) }));
}

/**
 * How a project appears in the selector.
 *
 * `activity` is derived, never stored: a stored copy is a second source of truth
 * that drifts the first time a turn ends without anyone updating it.
 */
function workspaceInfo(target: Workspace): WorkspaceInfo {
  const activity = workspaceActivity(target);
  const project = path.basename(target.root);
  return {
    root: target.root,
    id: target.id,
    // A side session's `name` carries its label too: it is what a client that
    // predates side sessions shows, and what tells two entries on one root apart.
    ...(target.isSide ? { sideOf: target.root, label: sideLabel(target), name: `${project} · ${sideLabel(target)}` } : { name: project }),
    activity,
    ...(workspaceActivityNeedsAttention(activity) ? { needsAttention: true } : {}),
  };
}

/** How a side session is called: its conversation's name, or its rank until it has one. */
function sideLabel(target: Workspace): string {
  return target.sideLabel ?? `side session ${target.sideIndex ?? ""}`.trim();
}

/** How a workspace is named in a message: the project, and the side session when it is one. */
function workspaceTitle(target: Workspace): string {
  return target.isSide ? `${sideLabel(target)} (${path.basename(target.root)})` : path.basename(target.root);
}

function workspaceWorkPlanReadyForReview(target: Workspace): boolean {
  return target.started
    && target.workPlanSessionFile !== undefined
    && sameSessionFile(target.agent.snapshot().sessionFile, target.workPlanSessionFile)
    && isWorkPlanReadyForReview(target.workPlan);
}

/** The four extension UI methods that block a turn until the user answers. */
const BLOCKING_UI_METHODS = new Set(["select", "confirm", "input", "editor"]);

function workspaceActivity(target: Workspace): WorkspaceActivity {
  const started = target.started;
  return deriveWorkspaceActivity({
    // Building right now is checked before `started`, which remains false for the
    // build: otherwise starting would be announced and immediately read stopped.
    starting: starting.has(target.id),
    started,
    // A question nobody saw is for the user to read, but holds nothing up: said once the work is
    // done, and no reason to keep an idle project from being retired (`needsAttention` is).
    waiting: target.needsAttention || (target.grants.hasUnseenNotice && !target.isBusy()),
    busy: target.isBusy(),
    workPlanReadyForReview: workspaceWorkPlanReadyForReview(target),
  });
}

/**
 * Bind a connection to a workspace and tell it everything about where it now is.
 *
 * One function rather than four call sites, because the second half is the part
 * that gets forgotten: a dialog is sent once, to whoever was watching when it was
 * raised. A client that arrives afterwards — switching back, reconnecting, or
 * moved here because the project it was on closed — would otherwise see a project
 * reported as waiting and have no way to answer it, and the turn would stay
 * blocked forever.
 */
/**
 * Per browser, the latest project it asked to be bound to.
 *
 * Binding waits for the target to start, and a cold project — never watched, or retired
 * after its idle period — starts far slower than a warm one. Asked for one after the
 * other, the warm one answered first and the cold one, finishing later, took the browser
 * back: the user was left on a project they had already left, its file tree with it.
 * Each ask takes a ticket; an answer whose ticket is no longer the latest binds nothing.
 */
const bindingAsks = new WeakMap<WebSocket, number>();

/** Take a ticket for binding `socket`; the function says whether it is still the latest ask. */
function askToBind(socket: WebSocket): () => boolean {
  const ticket = (bindingAsks.get(socket) ?? 0) + 1;
  bindingAsks.set(socket, ticket);
  return () => bindingAsks.get(socket) === ticket;
}

function bindClient(socket: WebSocket, target: Workspace, kind: "hello" | "workspace_switched" | "workspace_starting"): void {
  // Binding happens after `ensureStarted`, and a client can close while a cold
  // workspace is still building. Its close handler has already forgotten it by
  // then, and no second close will come — so binding it here would leave a dead
  // socket in `clients`, and a workspace nobody is watching would count as
  // watched forever and never be retired.
  if (socket.readyState !== socket.OPEN) {
    clients.delete(socket);
    return;
  }
  // A content search started under the project being left has no one to answer any more.
  if (clients.get(socket) !== target) {
    fileMessages.abortContentSearch(socket);
    watchedSubAgents.delete(socket);
  }
  clients.set(socket, target);
  // Its questions wait for an answer from here on: they are in the snapshot.
  target.grants.clientArrived();
  send(socket, { type: kind, ...snapshot(target) });
  // While its agent starts there are no dialogs and no warnings yet: they come with workspace_switched.
  if (target.started) sendBindingExtras(socket, target);
}

/**
 * Take what pi found building or replacing the session and tell the project's clients. pi returns
 * each problem once per runtime; a project retired and started again reports it anew, and is not
 * told twice.
 */
function reportPiDiagnostics(workspace: Workspace): void {
  const found = workspace.agent.takeDiagnostics?.() ?? [];
  if (found.length === 0) return;
  const kept = piDiagnostics.get(workspace.id) ?? [];
  for (const diagnostic of found) {
    const message = `pi: ${diagnostic.message}`;
    if (kept.some((notice) => notice.message === message && notice.notifyType === diagnostic.type)) continue;
    console.warn(`[pi] ${diagnostic.type}: ${diagnostic.message}`);
    const notice = { id: `pi-diagnostic-${++piDiagnosticCount}`, message, notifyType: diagnostic.type };
    kept.push(notice);
    broadcast(workspace, { type: "extension_ui_request", method: "notify", ...notice });
  }
  piDiagnostics.set(workspace.id, kept);
}

/** Usage an extension recorded outside the conversation (`pi.appendUsage()`), on the displayed branch. */
function recordedUsage(workspace: Workspace): RecordedUsage[] {
  const entries = (workspace.agent.branchEntries?.() ?? []) as { type: string; kind?: unknown; usage?: unknown }[];
  return entries.flatMap((entry) => {
    if (entry.type !== "usage" || typeof entry.kind !== "string") return [];
    const usage = messageUsage({ usage: entry.usage } as Parameters<typeof messageUsage>[0]);
    return usage ? [{ kind: entry.kind, usage }] : [];
  });
}

/** What a client bound to a project with a running agent gets after its snapshot. */
function sendBindingExtras(socket: WebSocket, target: Workspace): void {
  for (const request of target.pendingDialogs.values()) send(socket, request);
  for (const notice of piDiagnostics.get(target.id) ?? []) send(socket, { type: "extension_ui_request", method: "notify", ...notice });
  const shadowed = shadowedBashWarnings.get(target.root);
  if (shadowed !== undefined) {
    send(socket, { type: "extension_ui_request", id: "sandbox-shadowed-bash", method: "notify", message: shadowed, notifyType: "warning" });
  }
}

function workspaceInfos(): WorkspaceInfo[] {
  return [...workspaces.all()].map(workspaceInfo);
}

/**
 * Tell every client what each project is doing — including the clients bound
 * elsewhere, which is the whole point: an agent working in a project nobody is
 * watching is invisible otherwise.
 *
 * Sent whatever the number open. It used to be silent below two, on the grounds that
 * there was no selector to feed — and there was not, until the interface started
 * naming the single project too. A control that shows an activity and never hears it
 * change is worse than one that shows none: it reports "idle" through a whole turn.
 */
function announceWorkspaceActivity(): void {
  broadcastServerWide({ type: "workspace_activity", workspaces: workspaceInfos() });
}

/** Sandbox paths to announce after updating. */

/**
 * Describe one project's state for a client bound to it.
 *
 * Takes its workspace rather than reading the module binding: a snapshot is the
 * answer to "what is THIS connection looking at", and the two come apart as soon
 * as the server holds a second project.
 */
/**
 * Tell a workspace's readers whether the documents they were just sent conform to the
 * project's profile.
 *
 * After, never inside, the message that carried them: that message is built without
 * I/O and forwarded in order, and a registry read is I/O. The first `await` hands the
 * caller back its turn, so the snapshot or `tool_end` goes out before any statement
 * about it; a client merges a statement into the card it names and drops one naming a
 * card it does not hold.
 */
async function announceStructuredConformance(
  workspace: Workspace,
  documents: readonly { toolCallId: string; structured?: string }[],
): Promise<void> {
  await Promise.resolve();
  const carried = documents.filter(
    (document): document is { toolCallId: string; structured: string } => typeof document.structured === "string",
  );
  if (carried.length === 0) return;
  try {
    for (const { toolCallId, conformance } of await structuredConformanceFor(workspace.root, carried)) {
      broadcast(workspace, { type: "structured_conformance", toolCallId, conformance });
    }
  } catch (error) {
    // A statement that cannot be made is not a reason to disturb the session it is about.
    console.error("[pi-outpost] structured-exchange conformance could not be established:", error);
  }
}

/**
 * Tell a workspace's readers whether the structured-exchange documents written
 * straight into replies conform to the project's profile.
 *
 * The same statement a presented document gets, established the same way and after
 * the message for the same reason. A reply carries no id, so each statement names its
 * block by content (`replyBlockKey`), which the browser computes from what it draws.
 */
/**
 * Tell a workspace's readers the project's kind colours, as the registry says now.
 *
 * After the message it accompanies, for the reason conformance is: a registry read is
 * I/O. Sent whole each time rather than as a change, so a reader that missed one is
 * corrected by the next, and an edited registry recolours what is drawn next.
 */
async function announceStructuredAppearance(workspace: Workspace): Promise<void> {
  await Promise.resolve();
  try {
    broadcast(workspace, { type: "structured_appearance", appearance: await readProjectAppearance(workspace.root) });
  } catch (error) {
    // Colours that cannot be read leave the automatic ones; the session is not disturbed.
    console.error("[pi-outpost] structured-exchange appearance could not be read:", error);
  }
}

async function announceReplyConformance(workspace: Workspace, items: readonly ChatItem[]): Promise<void> {
  await Promise.resolve();
  const blocks = items.flatMap((item) =>
    item.kind === "assistant"
      ? item.blocks.flatMap((block) => (block.type === "text" ? structuredExchangeBlocks(block.text) : []))
      : [],
  );
  if (blocks.length === 0) return;
  const unique = [...new Map(blocks.map((text) => [replyBlockKey(text), text])).entries()];
  try {
    const statements = await structuredConformanceFor(
      workspace.root,
      unique.map(([key, structured]) => ({ toolCallId: key, structured })),
    );
    for (const { toolCallId: key, conformance } of statements) {
      broadcast(workspace, { type: "reply_structured_conformance", key, conformance });
    }
  } catch (error) {
    console.error("[pi-outpost] structured-exchange conformance of a reply could not be established:", error);
  }
}

/**
 * What a client is told about a project that does not come from its agent: where it is,
 * its files and git, the server's settings. Shared by the full snapshot and the one sent
 * while the agent is still starting, so the two cannot disagree about the project.
 */
function projectFields(workspace: Workspace) {
  return {
    branding: config.branding,
    // Always, whatever the number open. A selector's first job is to say where the
    // user is; choosing is its second.
    workspace: workspaceInfo(workspace),
    workspaces: workspaceInfos(),
    ...(outpostUpdate ? { outpostUpdate } : {}),
    ...(outpostChanges ? { outpostChanges } : {}),
    ...(piPackageLists.has(workspace.root) ? { piPackages: piPackageLists.get(workspace.root) } : {}),
    ...((builtInStates.get(workspace.settings.cwd)?.length ?? 0) > 0 ? { builtInExtensions: builtInStates.get(workspace.settings.cwd) } : {}),
    ...(currentRestartReasons().length > 0 ? { restartNeeded: currentRestartReasons() } : {}),
    ...(config.workspaceLock ? { workspaceLocked: true } : {}),
    // Absent means "settings", so a client that predates the setting sees what it saw before.
    ...(config.embed.workspaceControls !== "settings" ? { embedWorkspaceControls: config.embed.workspaceControls } : {}),
    writableRoot: workspace.writableRoot,
    browserRoot: workspace.browserRoot,
    // Not merely "a repository was found on disk": one git will actually read.
    gitAvailable: workspace.repos.length > 0 && workspace.gitUnavailable === undefined,
    ...(config.docx.template !== undefined ? { docxTemplate: path.basename(config.docx.template) } : {}),
    uploadMaxBytes: config.uploads.maxBytes,
    ...(() => {
      const voice = currentVoice();
      return voice ? { voice } : {};
    })(),
    ...(workspace.gitUnavailable ? { gitUnavailable: workspace.gitUnavailable } : {}),
    // What is configured, not what got loaded; only these are the user's to edit.
    skillPaths: config.skillPaths,
    userSkillPaths: config.userSkillPaths,
    configuredExtensionPaths: config.extensionPaths,
    userExtensionPaths: config.userExtensionPaths,
    ...(config.extensionLock ? { extensionLock: true } : {}),
    sandbox: config.sandbox
      ? {
          root: config.sandbox.root,
          allowWrite: config.sandbox.allowWrite ?? false,
          allowBash: config.sandbox.allowBash ?? false,
          writableRoot: config.sandbox.writableRoot,
          locks: config.sandboxLocks,
          projectRoot: workspace.browserRoot,
          rootEditable: rootEditableFrom(workspace),
        }
      : undefined,
    connectPhone: config.connectPhone !== false,
    terminal: {
      enabled: config.terminal?.enabled ?? false,
      ...(config.terminal?.enabled ? { shells: terminalManager.getShells({ ...config.terminal, gitPath: config.gitPath, confined: !!config.terminal.sandbox }).map(({ id, label }) => ({ id, label })) } : {}),
      ...(config.sandboxLocks?.terminal ? { locked: true } : {}),
      ...(config.terminal?.sandbox ? { confined: true } : {}),
      // Only a settled failure: "still checking" is seconds long, and a snapshot carrying it
      // would leave the panel saying so until the next reconnect.
      ...(typeof terminalRunner === "object" && !terminalRunner.ok ? { unavailable: terminalRunner.reason } : {}),
    },
    ...(() => {
      const confinement = confinementOf(workspace);
      return confinement ? { confinement } : {};
    })(),
    // What a client connecting or reloading has to show: the requests still waiting, and the
    // session's grants. Only where the agent's shell can ask for one, or a page waits for its answer.
    ...(grantsEnabled(workspace.settings.sandbox) || workspace.grants.hasPending || workspace.grants.hasUnseenNotice ? { sandboxGrants: workspace.grants.state() } : {}),
    ...(() => {
      const browser = workspace.browser.state();
      return browser ? { browser } : {};
    })(),
    ...(workspace.extensionQuestions().length > 0 ? { extensionQuestions: workspace.extensionQuestions() } : {}),
  };
}

/** Whether the agent's shell may ask the user for grants: confined by a runner, and not turned off. */
function grantsEnabled(sandbox: SandboxConfig | undefined): boolean {
  return shellIsConfined(sandbox) && sandbox.grants !== "never";
}

/**
 * A project whose agent is still starting: its files, git and terminal, and an empty
 * conversation. Built from the project alone — the agent does not exist yet, and asking
 * it anything throws. `workspace_switched` follows with the rest.
 */
function startingSnapshot(workspace: Workspace): SessionSnapshot {
  return {
    ...projectFields(workspace),
    agentStarting: true,
    sessionId: "",
    model: "",
    thinkingLevel: "off",
    isStreaming: false,
    items: [],
    models: [],
    commands: [],
    workPlan: null,
    tools: [],
    versions: { piOutpost: VERSION },
  };
}

function snapshot(workspace: Workspace): SessionSnapshot {
  if (!workspace.started) return startingSnapshot(workspace);
  const state = workspace.agent.snapshot();
  const items = historyToItems(
    state.messages as never,
    state.isStreaming,
    branchUserEntries(workspace).map((entry) => entry.entryId),
    workspace.browserRoot,
    workspace.renderer,
  );
  void announceStructuredConformance(
    workspace,
    items.flatMap((item) => (item.kind === "tool" && item.structured !== undefined ? [{ toolCallId: item.toolCallId, structured: item.structured }] : [])),
  );
  void announceReplyConformance(workspace, items);
  void announceStructuredAppearance(workspace);
  return {
    ...projectFields(workspace),
    sessionId: state.sessionId,
    ...(state.sessionName ? { sessionName: state.sessionName } : {}),
    model: modelName(workspace),
    thinkingLevel: state.thinkingLevel,
    ...((): { thinkingLevels?: ThinkingLevel[] } => {
      const levels = acceptedThinkingLevels(workspace);
      return levels ? { thinkingLevels: levels } : {};
    })(),
    isStreaming: state.isStreaming,
    ...(state.isStreaming && workspace.turnStartedAt !== undefined ? { turnElapsedMs: Date.now() - workspace.turnStartedAt } : {}),
    items: [
      ...historyToItems(
        state.messages as never,
        state.isStreaming,
        branchUserEntries(workspace).map((entry) => entry.entryId),
        workspace.browserRoot,
        workspace.renderer,
      ),
      // A command typed with `!` still running: a page that connects now shows it, with its stop.
      // Without it, a reload left a command nobody could see blocking every other one — for good,
      // since a typed command has no timeout.
      ...((): ChatItem[] => {
        const running = runningUserBash.get(workspace);
        return running ? [{ kind: "bash", ...running, running: true }] : [];
      })(),
    ],
    // What compaction took out of the context and a reader can still ask for. Absent
    // when there is nothing older, which is also what a runtime that cannot read the
    // branch reports — either way no client offers to load what is not there.
    ...((): { olderItems?: number } => {
      const older = olderItemCount(workspace.agent, historyContext(workspace));
      return older === undefined ? {} : { olderItems: older };
    })(),
    models: availableModels(workspace),
    commands: offeredCommands(state.commands, commandPolicy()),
    ...(state.extensionsBinding ? { extensionsBinding: true } : {}),
    ...(userShellAvailable(workspace) ? { userShell: true } : {}),
    ...(resourceInventories.get(workspace.root) ? { agentResources: resourceInventories.get(workspace.root) } : {}),
    ...(workspace.queuedPrompts.size > 0 ? { queuedPrompts: queueView(workspace) } : {}),
    contextUsage: state.contextUsage,
    // A runtime replacement is synchronous but its sidecar read is not. Never
    // combine the new transcript/session id with the previous session's plan.
    workPlan: sameSessionFile(state.sessionFile, workspace.workPlanSessionFile) ? workspace.workPlan : null,
    ...((): { subAgents?: SubAgentInfo[] } => {
      const subAgents = workspace.subAgents.list();
      return subAgents.length > 0 ? { subAgents } : {};
    })(),
    credentials: credentialStatus(workspace),
    // Omitted, not emptied, when the runtime cannot report an inventory: "none
    // loaded" and "this runtime never sees them" are different facts, and only one
    // of them is ours to state.
    ...(state.extensionPaths ? { extensionPaths: state.extensionPaths } : {}),
    tools: state.tools,
    recordedUsage: recordedUsage(workspace),
    ...((): { extensionDisplay?: ExtensionDisplay } => {
      const extensionDisplay = workspace.extensionDisplay.view();
      return extensionDisplay ? { extensionDisplay } : {};
    })(),
    // One line for what answers prompts: the SDK in this process, or the child.
    versions: {
      piOutpost: VERSION,
      ...(workspace.agent.agentLabel ? { agent: workspace.agent.agentLabel } : { piSdk: PI_SDK_VERSION }),
    },
  };
}

// --- WebSocket broadcast -------------------------------------------------------

const terminalManager = new TerminalManager({ PI_CODING_AGENT_DIR: LAUNCH_PI_CODING_AGENT_DIR });

/**
 * Whether terminals can be confined, when `terminal.sandbox` asks for it.
 *
 * Asked once, at start, and not awaited: a slow runner is no reason to hold the server
 * back. Until it has answered — and whenever it answers no — no terminal opens: the
 * whole point of naming a runner is that a shell never runs outside it.
 */
let terminalRunner: RunnerCheck | "checking" | undefined = config.terminal?.sandbox ? "checking" : undefined;
if (config.terminal?.sandbox) {
  const runner = config.terminal.sandbox;
  void checkRunner(runner).then((result) => {
    terminalRunner = result;
    // A typed command runs through this runner: pages told "no shell" while it was checked hear the answer.
    if (startupComplete && config.terminal?.enabled) {
      for (const open of workspaces.all()) {
        // A restored project has no agent until it is opened; its first snapshot carries the answer.
        if (open.started) broadcast(open, { type: "user_shell", available: userShellAvailable(open) });
      }
    }
    if (!result.ok && config.terminal?.enabled) {
      const fix = result.remedy?.kind === "windows-update" ? ` It needs ${result.remedy.update} (build ${result.remedy.needed}): update Windows, then restart pi-outpost.` : "";
      console.warn(`[terminal] No terminal opens: ${result.reason}.${fix}`);
    }
  }).catch((error: unknown) => {
    // Nobody awaits this: a rejection left alone would take the whole server down.
    const reason = `The terminal sandbox runner could not be checked: ${error instanceof Error ? error.message : String(error)}`;
    // No verdict came: a refusal that says why, rather than "checking" for ever.
    if (terminalRunner === "checking") terminalRunner = { ok: false, reason };
    console.error(`[terminal] ${reason}`);
  });
}

/**
 * Whether confinement was seen holding, per surface: the canary's verdicts, keyed by what they
 * were checked against, so a sandbox settings change asks again and nothing else does.
 */
const confinementVerdicts = new Map<string, ConfinementVerdict>();

/**
 * The sandbox is off and the agent has a shell of its own: an embedded runtime (an RPC child's
 * shell is its own business — it may well be confined by means this server cannot see) with a
 * `bash` tool active. Decided from the tools the agent has, since a `tools` allowlist may leave
 * the shell out whatever the sandbox says.
 */
function runsUnsandboxedShell(workspace: Workspace): boolean {
  // A project whose agent is still starting has no runtime to ask yet (reading it throws); its
  // lock comes with the snapshot that follows the start.
  if (!workspace.started || workspace.agent.kind !== "embedded") return false;
  return (workspace.agent.snapshot().tools ?? []).some((tool) => tool.active && (tool.name === "bash" || tool.name === "powershell"));
}

/** The project's verdicts for its snapshot, starting a canary for any surface not yet checked. */
function confinementOf(workspace: Workspace): SessionSnapshot["confinement"] {
  const result: NonNullable<SessionSnapshot["confinement"]> = {};
  const sandbox = workspace.settings.sandbox;
  if (sandbox?.autoRunner?.unavailable !== undefined && sandbox.allowBash && sandbox.bashFrom === undefined) {
    result.bash = { state: "unavailable", runner: "", reason: autoUnavailableRefusal(sandbox.autoRunner.unavailable) };
  } else if (shellIsConfined(sandbox)) {
    const neverReadable = { agentDir: AGENT_DIR, configFile: config.configFile };
    // The very verdict the shell's commands wait at, so the lock cannot disagree with them: a retry
    // after a failed check updates both (see onShellVerdictSettled below).
    let verdict = settledShellVerdict(sandbox, neverReadable);
    if (verdict === undefined) {
      void sharedShellVerdict(sandbox, neverReadable);
      verdict = { state: "checking", runner: sandbox.bashRunner };
    }
    // A runner the server chose runs nothing it has not shown it confines: anything short of that is a refused shell.
    result.bash = sandbox.autoRunner ? autoShown(verdict) : verdict;
  } else if (shellIsUnconfined(sandbox)) {
    result.bash = unconfinedVerdictFor(workspace);
  } else if (sandbox === undefined && runsUnsandboxedShell(workspace)) {
    // `"sandbox": false`: a shell pi-outpost does not confine, shown as such rather than as no shell —
    // with the same check of this machine's runner, since `config --confine` restores the sandbox.
    const machine = unconfinedVerdictFor(workspace);
    result.bash = machine.state === "unconfined" ? { ...machine, sandboxOff: true } : { state: "unconfined", sandboxOff: true };
  }
  const confine = config.terminal?.enabled ? terminalConfinement(workspace) : undefined;
  if (confine && typeof terminalRunner === "object" && terminalRunner.ok) {
    const shell = terminalManager.getDefaultShell({ ...config.terminal, confined: true }).shell;
    const writableRoot = sandbox?.writableRoot ? path.resolve(sandbox.writableRoot) : undefined;
    const key = `terminal\0${confine.runner}\0${confine.root}\0${writableRoot ?? ""}\0${sandbox ? sandbox.allowWrite : true}\0${shell}`;
    result.terminal = verdictFor(workspace, key, confine.runner, () => terminalVerdict(confine, shell, AGENT_DIR, writableRoot));
  }
  return result.bash || result.terminal ? result : undefined;
}

/**
 * Every shared shell verdict that settles — the first check, or a command's retry after a failed one —
 * reaches every open project's lock: a project shows only its own sandbox's verdict, so the rest
 * see nothing change.
 */
onShellVerdictSettled((verdict) => {
  // Said too: a silent success read as a server stuck at its last startup line.
  if (verdict.state === "verified") console.log(`[sandbox] ${verdict.runner} confines the agent's shell (canary verified)`);
  if (verdict.state === "leaking") console.warn(`[sandbox] ${verdict.runner} does not confine: ${verdict.reached.join(", ")} reached by the canary`);
  if (verdict.state === "failed") {
    // For a runner the server chose, a failed check is the verdict: every command is refused. Say that,
    // with what to do, rather than "could not check", which reads as a hiccup.
    const refusal = config.sandbox?.autoRunner ? autoVerdictRefusal(verdict) : undefined;
    console.warn(refusal ? `[sandbox] ${refusal}` : `[sandbox] could not check ${verdict.runner}'s confinement: ${verdict.reason}`);
  }
  for (const open of workspaces.all()) {
    const confinement = confinementOf(open);
    if (confinement) broadcast(open, { type: "confinement", confinement });
  }
});

/** Whether this machine could confine an unconfined shell: asked once per server, the lock's nudge. */
let unconfinedVerdict: ConfinementVerdict | undefined;
let unconfinedPending: Promise<ConfinementVerdict> | undefined;

/** Ask once, and say the suggestion in the log when there is one: at startup, or on the first snapshot. */
function askUnconfined(): Promise<ConfinementVerdict> {
  unconfinedPending ??= unconfinedShellVerdict().then((verdict) => {
    unconfinedVerdict = verdict;
    const suggestion = confineSuggestion(verdict);
    if (suggestion) console.log(`[sandbox] ${suggestion}`);
    return verdict;
  });
  return unconfinedPending;
}

function unconfinedVerdictFor(workspace: Workspace): ConfinementVerdict {
  if (unconfinedVerdict) return unconfinedVerdict;
  void askUnconfined().then(() => {
    const confinement = confinementOf(workspace);
    if (confinement) broadcast(workspace, { type: "confinement", confinement });
  });
  return { state: "unconfined" };
}

function verdictFor(workspace: Workspace, key: string, runner: string, check: () => Promise<ConfinementVerdict>): ConfinementVerdict {
  const known = confinementVerdicts.get(key);
  if (known) return known;
  const checking: ConfinementVerdict = { state: "checking", runner };
  confinementVerdicts.set(key, checking);
  void check().then((verdict) => {
    confinementVerdicts.set(key, verdict);
    if (verdict.state === "verified") console.log(`[sandbox] ${runner} confines the terminal (canary verified)`);
    if (verdict.state === "leaking") console.warn(`[sandbox] ${runner} does not confine: ${verdict.reached.join(", ")} reached by the canary`);
    if (verdict.state === "failed") console.warn(`[sandbox] could not check ${runner}'s confinement: ${verdict.reason}`);
    const confinement = confinementOf(workspace);
    if (confinement) broadcast(workspace, { type: "confinement", confinement });
  });
  return checking;
}

/**
 * How a terminal in `workspace` is confined, when `terminal.sandbox` is set: the same
 * root and writable zone as the agent's sandbox (the project root without one), and
 * never the agent directory — the provider keys — nor the configuration.
 */
function terminalConfinement(workspace: Workspace): TerminalConfinement | undefined {
  const runner = config.terminal?.sandbox;
  if (!runner) return undefined;
  const sandbox = workspace.settings.sandbox;
  return buildTerminalConfinement({
    runner,
    root: path.resolve(sandbox?.root ?? workspace.browserRoot),
    ...(sandbox?.writableRoot ? { writableRoot: path.resolve(sandbox.writableRoot) } : {}),
    allowWrite: sandbox ? sandbox.allowWrite : true,
    agentDir: AGENT_DIR,
    ...(config.configFile ? { configFile: config.configFile } : {}),
    ...(config.sandbox?.hostLoopback === undefined ? {} : { hostLoopback: config.sandbox.hostLoopback }),
    ...(config.sandbox?.privateNetwork === undefined ? {} : { privateNetwork: config.sandbox.privateNetwork }),
    ...(config.sandbox?.cacheDir === undefined ? {} : { cacheDir: config.sandbox.cacheDir }),
    ...(config.sandbox?.toolEnvironment === undefined ? {} : { toolEnvironment: config.sandbox.toolEnvironment }),
  });
}

/** Why a terminal cannot open right now, when a sandbox runner is configured and not usable. */
function terminalUnavailableReason(): string | undefined {
  if (terminalRunner === undefined) return undefined;
  if (terminalRunner === "checking") return "The terminal sandbox runner is still being checked. Try again in a moment.";
  return terminalRunner.ok ? undefined : terminalRunner.reason;
}


function sendToSockets(sockets: Iterable<WebSocket>, message: ServerMessage): void {
  const data = JSON.stringify(message);
  // Optional file logging for debugging WebSocket payloads
  if (WS_LOG_PATH) {
    // Best-effort write; don't block the event loop on failures
    fs.appendFile(WS_LOG_PATH, data + "\n").catch(() => {});
  }
  for (const socket of sockets) {
    if (socket.readyState === socket.OPEN) socket.send(data);
  }
}

/** What each client's browser calls itself: the agent's is of the kind that accepted the page. */
const userAgents = new WeakMap<WebSocket, string | undefined>();
/** Past this much still to be sent, a client is given no further picture: the next one will be newer. */
const FRAME_BACKLOG = 1024 * 1024;

/** The picture of the agent's browser, to the clients watching this workspace that keep up. */
function sendBrowserFrame(workspace: Workspace, data: string): void {
  let message: string | undefined;
  for (const [socket, bound] of clients) {
    if (bound !== workspace || socket.readyState !== socket.OPEN || socket.bufferedAmount > FRAME_BACKLOG) continue;
    socket.send((message ??= JSON.stringify({ type: "browser_frame", data } satisfies ServerMessage)));
  }
}

/** An event of the browser's panel, or undefined for one that is not. */
function browserInput(raw: unknown): BrowserInput | undefined {
  const event = raw as BrowserInput | null | undefined;
  if (typeof event !== "object" || event === null) return undefined;
  const numbers = (...values: unknown[]) => values.every((value) => typeof value === "number" && Number.isFinite(value));
  switch (event.kind) {
    case "mouse":
      return numbers(event.x, event.y) && ["mousePressed", "mouseReleased", "mouseMoved"].includes(event.type) && ["left", "right"].includes(event.button) ? event : undefined;
    case "wheel":
      return numbers(event.x, event.y, event.dx, event.dy) ? event : undefined;
    case "key":
      return typeof event.key === "string" && event.key.length > 0 && event.key.length <= 32 && numbers(event.modifiers) ? event : undefined;
    case "text":
      return typeof event.text === "string" && event.text.length <= 100_000 ? event : undefined;
    default:
      return undefined;
  }
}

/**
 * Tell the clients watching THIS workspace. The default shape, and the one that
 * takes its audience as an argument: a message carrying one project's content has
 * no business reaching a client looking at another.
 */
function broadcast(workspace: Workspace, message: ServerMessage): void {
  const sockets: WebSocket[] = [];
  for (const [socket, bound] of clients) if (bound === workspace) sockets.push(socket);
  sendToSockets(sockets, message);
}

/**
 * Tell every client on the server, whatever it is bound to.
 *
 * Deliberately the longer name. A server-wide send is the exception — it is for
 * facts about the server rather than about a project — and naming it plainly is
 * what makes a wrong choice visible at the call site instead of in a bug report.
 *
 * No call site yet, and that is the finding rather than an oversight: every message
 * broadcast today carries one project's content. The one that looked server-wide,
 * `credentials_changed`, mixes a server-wide fact (which providers are configured)
 * with a project-scoped one (`modelName(workspace)`, this session's model) — sending it to
 * every client would tell one project's viewer that another project changed model.
 * Splitting that payload is a protocol change, not a routing choice.
 *
 * What this is waiting for is workspace activity and attention: the spec requires
 * those to reach clients bound elsewhere, which is exactly a fact about the server.
 */
function broadcastServerWide(message: ServerMessage): void {
  sendToSockets(clients.keys(), message);
}

function send(socket: WebSocket, message: ServerMessage): void {
  const data = JSON.stringify(message);
  if (WS_LOG_PATH) {
    fs.appendFile(WS_LOG_PATH, data + "\n").catch(() => {});
  }
  if (socket.readyState === socket.OPEN) socket.send(data);
}

// --- Sub-agents ----------------------------------------------------------------

/** The sub-agent each client is looking at. */
const watchedSubAgents = new Map<WebSocket, string>();

/** How long changes are gathered: a reply being written is one change per token. */
const SUB_AGENTS_MS = 250;
/** The messages of a sub-agent's conversation a client is shown, from its end. */
const SUB_AGENT_MESSAGES = 60;

/**
 * Lists a session an extension made in `project`. Two conversations of one project share its
 * directory, so the parent the child names in its own header decides between them when it names one —
 * by its file, as pi does, or by its id, as `@gotgenes/pi-subagents` does. One that names none and is only
 * known to be of the project (`ofProject`) goes to its main conversation, not to the last one opened.
 */
function adoptSubAgent(conversation: Workspace, child: ChildSession, ofProject: boolean): void {
  const parent = child.sessionManager.getHeader()?.parentSession;
  const open = workspaces.sessionsOf(conversation.root);
  const owner =
    (parent === undefined
      ? undefined
      : open.find((candidate) => {
          if (!candidate.started) return false;
          const { sessionFile, sessionId } = candidate.agent.snapshot();
          return sessionId === parent || sameSessionFile(sessionFile, parent);
        })) ?? (ofProject ? (open[0] ?? conversation) : conversation);
  owner.onSubAgentChange ??= subAgentAnnouncer(owner);
  owner.subAgents.add(child);
}

/** Tells a workspace's clients what changed in its sub-agents, at most once per `SUB_AGENTS_MS`. */
function subAgentAnnouncer(workspace: Workspace): (id: string) => void {
  const changed = new Set<string>();
  let told = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tell = () => {
    timer = undefined;
    const agents = workspace.subAgents.list();
    const list = JSON.stringify(agents);
    if (list !== told) {
      told = list;
      broadcast(workspace, { type: "sub_agents", agents });
    }
    for (const id of changed) {
      const watching = [...watchedSubAgents].filter(([socket, watched]) => watched === id && clients.get(socket) === workspace).map(([socket]) => socket);
      if (watching.length > 0) sendSubAgentConversation(workspace, id, watching);
    }
    changed.clear();
  };
  return (id) => {
    changed.add(id);
    timer ??= setTimeout(tell, SUB_AGENTS_MS);
  };
}

/** Sends the end of a sub-agent's conversation. Nothing for one that is gone: the list has already said so. */
function sendSubAgentConversation(workspace: Workspace, id: string, sockets: WebSocket[]): void {
  const conversation = workspace.subAgents.conversation(id);
  if (conversation === undefined) return;
  const messages = conversation.messages as Parameters<typeof historyToItems>[0];
  let start = Math.max(0, messages.length - SUB_AGENT_MESSAGES);
  // A result is shown with its call, which is in the message before.
  while (start > 0 && messages[start]?.role === "toolResult") start -= 1;
  const omitted = messages.slice(0, start).filter((message) => (message as { role?: string }).role !== "system").length;
  sendToSockets(sockets, {
    type: "sub_agent_conversation",
    id,
    items: historyToItems(messages.slice(start), conversation.running, [], workspace.browserRoot),
    omitted,
  });
}

// --- Extension "Custom UI" bridge -----------------------------------------------
//
// Requests reach the browser the same way whichever runtime produced them: the
// embedded session drives them through ExtensionUiBridge, an RPC child emits them
// on stdout, and both surface as an `extension_ui_request` runtime event that this
// file broadcasts. Answers travel back through workspace.agent.answerExtensionUI.

/** Wire extension TUI renderers into the HTML bridge used by the web UI. */
function refreshExtensionRender(workspace: Workspace): void {
  const renderers = workspace.agent.renderers;
  // This project's renderers, on this project's object: two open projects each
  // dress their own cards, with their own extensions and their own cwd.
  workspace.renderer.configure({
    // An RPC child cannot hand its renderer objects across the pipe, so tool cards
    // fall back to the built-in rendering rather than an extension-supplied one.
    getToolRenderers: (name) => renderers?.getToolRenderers(name) as never,
    getMessageRenderer: (customType) => renderers?.getMessageRenderer(customType) as never,
    subAgentNamedIn: (details) => workspace.subAgents.namedIn(details),
    cwd: workspace.settings.cwd,
    themeName: "dark",
  });
}

/** args of an in-flight edit/write call, captured at tool_execution_start and consumed at tool_execution_end. */
const pendingFileMutations = new Map<string, unknown>();

/**
 * Best-effort file-browser invalidation: if an edit/write tool touched a path inside
 * the browser root, tell clients so an expanded directory or open preview can refresh.
 * Not a security boundary — resolution failures or out-of-root paths are just skipped.
 */
async function announceFileChange(workspace: Workspace, args: unknown): Promise<void> {
  const targetPath = (args as { path?: unknown } | null)?.path;
  console.log("[announceFileChange] args type=", typeof args, "targetPath=", targetPath);
  if (typeof targetPath !== "string") return;
  try {
    const resolved = await realResolve(path.resolve(workspace.browserRoot, targetPath));
    if (!isWithin(workspace.browserRoot, resolved)) {
      console.log("[announceFileChange] not within the browser root, skipping");
      return;
    }
    const relPath = path.relative(workspace.browserRoot, resolved).split(path.sep).join("/");
    console.log("[announceFileChange] broadcasting file_changed path=", relPath);
    broadcast(workspace, { type: "file_changed", path: relPath });
  } catch (e) {
    console.log("[announceFileChange] error:", e);
    // Resolution failure (e.g. race with the tool call) — nothing to invalidate
  }
}

// --- Runtime events -> wire events ---------------------------------------------

/**
 * The one place a runtime event becomes a browser message. Both runtimes emit the
 * same normalized union (agentRuntime.ts), so nothing below may branch on which
 * one is running — a divergence here is what "the frontend is unaware of the
 * runtime" would cost.
 */
/**
 * Route one project's runtime events to the clients watching it.
 *
 * Takes its workspace rather than closing over the server's: a second project's
 * session emits through this too, and a closure over the boot workspace would send
 * its stream to the wrong audience — or to nobody.
 */
function onRuntimeEvent(workspace: Workspace, event: RuntimeEvent): void {
  switch (event.type) {
    case "agent_start":
      workspace.turnStartedAt ??= Date.now();
      broadcast(workspace, { type: "agent_start" });
      // The selector shows a project working while the client is looking elsewhere;
      // without this it would only learn at the next sweep, or never.
      announceWorkspaceActivity();
      break;
    case "agent_end": {
      // Nothing is blocked once the turn is over: a cancelled or failed turn leaves
      // no question to answer, and a badge that cannot be cleared is worse than
      // no badge at all.
      for (const id of workspace.pendingDialogs.keys()) settleDialog(workspace, id);
      ageDocumentTools(workspace);
      workspace.turnStartedAt = undefined;
      broadcast(workspace, { type: "agent_end" });
      // Unconditional: the project just went from working to idle, which the
      // selector must show whether or not anything was blocked.
      announceWorkspaceActivity();
      const usage = contextUsage(workspace);
      if (usage) broadcast(workspace, { type: "context_usage", usage });
      // The turn is persisted now: hand the client the entries so the bubbles it
      // echoed optimistically become editable (edit_prompt targets an entry id).
      broadcast(workspace, { type: "user_entries", entries: branchUserEntries(workspace) });
      broadcast(workspace, { type: "tree", roots: buildTree(workspace) });
      // Off the prompt path on purpose: a slow title must never delay a reply
      void maybeNameSession(workspace);
      break;
    }
    case "agent_settled":
      // The embedded session still says it is streaming at `agent_end`: announced there alone,
      // the project stayed "working" in the selector after its turn.
      announceWorkspaceActivity();
      break;
    case "assistant_start":
      broadcast(workspace, { type: "assistant_start" });
      break;
    case "block_delta":
      broadcast(workspace, { type: "block_delta", block: event.block, contentIndex: event.contentIndex, delta: event.delta });
      break;
    case "assistant_end": {
      // Full sync of the finished message (covers retries/partial rebuilds)
      const finished = assistantToItem(event.message as never);
      workspace.requestStartedAt = messageTime(event.message);
      broadcast(workspace, { type: "assistant_end", item: finished });
      void announceReplyConformance(workspace, [finished]);
      void announceStructuredAppearance(workspace);
      // A turn that died of stack exhaustion arrives here as a message and no
      // stack: every provider's catch keeps `error.message` and drops the Error.
      // Record the input instead, while the branch that produced it is still
      // the branch on screen — see turnFailureLog.ts.
      const failure = (event.message as { errorMessage?: unknown } | null)?.errorMessage;
      if (typeof failure === "string" && isStackExhaustion(failure)) {
        recordTurnFailure(AGENT_DIR, {
          source: "assistant",
          message: failure,
          assistantMessage: event.message,
          entries: workspace.agent.contextEntries(),
          contextUsage: contextUsage(workspace),
        });
      }
      // After the census, so a turn does not appear in its own run-up: every
      // reported occurrence followed a cut request, and the cut is the context
      // the overflow is missing.
      noteTurnOutcome(event.message);
      break;
    }
    case "custom_message":
      broadcast(workspace, { type: "custom_message", item: customMessageToItem(event.message as never, workspace.renderer) });
      break;
    case "tool_start": {
      // A known deferred tool may be called by name even when its schema was aged out.
      if (DEFERRED_TOOLS.includes(event.toolName)) publishToolDuringTurn(workspace, event.toolName);
      // Called, so the clock goes back to zero — and it is no longer a tool nobody has
      // ever wanted, which is what decides how long it may sit idle from here. Noted as
      // used *this turn* too: the turn that called it is not one of its idle ones, and
      // ageing it at the end would spend the first of five on the work itself.
      if (workspace.documentToolIdleTurns.has(event.toolName)) {
        workspace.documentToolIdleTurns.set(event.toolName, 0);
        workspace.documentToolsEverUsed.add(event.toolName);
        workspace.documentToolsUsedThisTurn.add(event.toolName);
      }
      const callHtml = workspace.renderer.renderToolCallHtml(event.toolCallId, event.toolName, event.args);
      broadcast(workspace, {
        type: "tool_start",
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        args: event.args,
        ...(callHtml ? { callHtml } : {}),
      });
      if (event.toolName === "edit" || event.toolName === "write") {
        pendingFileMutations.set(event.toolCallId, event.args);
      }
      if (toolCallTouchesProjectModel(event.args, [workspace.root], workspace.projectModelFiles)) {
        publishToolDuringTurn(workspace, PROJECT_MODEL_TOOL);
      }
      // Loading the presentation skill, or reaching a deck or template on its own.
      for (const tool of documentToolsForToolCall(event.toolName, event.args)) publishToolDuringTurn(workspace, tool);
      break;
    }
    case "tool_update": {
      const text = contentText(event.content as never);
      const progress = toProgressFraction(event.progress);
      const rendered = event.toolName ? workspace.renderer.renderToolResultHtml(
        event.toolCallId, event.toolName, event.content as never, event.details, false, true,
      ) : undefined;
      // A progress-only update carries no text; still send it so the bar can move.
      if (text || progress !== undefined || rendered) {
        broadcast(workspace, {
          type: "tool_update",
          toolCallId: event.toolCallId,
          text: truncate(text),
          ...(rendered ? { outputHtml: rendered.expanded, outputHtmlCollapsed: rendered.collapsed } : {}),
          ...(progress !== undefined ? { progress } : {}),
        });
      }
      break;
    }
    case "tool_end": {
      // The reported run-up opens with a red tool card; its name and the weight
      // of what it returned are the two facts that survive into the census.
      noteToolOutcome(event.toolName, event.isError, event.content);
      const rendered = workspace.renderer.renderToolResultHtml(
        event.toolCallId,
        event.toolName,
        event.content as never,
        event.details,
        event.isError,
      );
      const structured = structuredExchangeField(event.details);
      broadcast(workspace, {
        type: "tool_end",
        toolCallId: event.toolCallId,
        isError: event.isError,
        text: truncate(contentText(event.content as never)),
        ...toolTimes(workspace.requestStartedAt, Date.now()),
        ...toolResultImages(event.content as never),
        ...(rendered ? { outputHtml: rendered.expanded, outputHtmlCollapsed: rendered.collapsed } : {}),
        ...structured,
        ...(event.isError ? {} : extensionAppField(event.details)),
      });
      void announceStructuredConformance(workspace, [{ toolCallId: event.toolCallId, ...structured }]);
      void announceStructuredAppearance(workspace);
      // A search that loaded on-demand tools published them: enrolled now, they are aged like
      // any tool published on demand, and the reassertion does not take them back.
      if (event.toolName === TOOL_SEARCH_TOOL && !event.isError) {
        for (const tool of toolSearchLoaded(event.details)) {
          if (DEFERRED_TOOLS.includes(tool)) publishToolDuringTurn(workspace, tool);
        }
      }
      // The agent was refused for the project's files, and needs the check that names them.
      if (resultReportsUnusableRegistry(event.toolName, contentText(event.content as never))) {
        publishToolDuringTurn(workspace, PROJECT_MODEL_TOOL);
      }
      const args = pendingFileMutations.get(event.toolCallId);
      pendingFileMutations.delete(event.toolCallId);
      // Only announce once the write has actually landed on disk — the client
      // may otherwise refetch a directory/file before the change is visible.
      if (args !== undefined && !event.isError) void announceFileChange(workspace, args);
      // A write to the registry may list new files; the next trigger should know them.
      if (args !== undefined && !event.isError) {
        void projectModelFiles(workspace.root).then((files) => {
          workspace.projectModelFiles = files;
        });
      }
      const workPlanDetails = event.details as
        | { type?: unknown; sessionFile?: unknown; plan?: WorkPlan | null; changed?: unknown }
        | undefined;
      if (
        (event.toolName === WORK_PLAN_TOOL || event.toolName === WORK_PLAN_EXTENDED_TOOL) &&
        !event.isError &&
        workPlanDetails?.type === "work_plan" &&
        typeof workPlanDetails.sessionFile === "string" &&
        sameSessionFile(workPlanDetails.sessionFile, workspace.agent.snapshot().sessionFile)
      ) {
        try {
          // Reject malformed tool details at the runtime boundary, then reload
          // the sidecar: persistence, not an extension-supplied event payload,
          // is the authoritative state that must survive resume/compaction.
          if (workPlanDetails.plan !== null) validateWorkPlan(workPlanDetails.plan);
          // Publish here, from the result in hand, rather than waiting for the queued
          // reload: the agent's next request goes out before that read finishes, so a
          // plan created mid-turn would leave the extended tool unpublished for the
          // very call that needed it — which is the whole promise of "within the turn".
          publishWorkPlanTools(workspace, workPlanDetails.plan ?? null);
          queueWorkPlanToolSync(workspace, workPlanDetails.sessionFile as string, workPlanDetails.changed === true);
        } catch (error) {
          reportError(new Error(`Ignoring invalid Work Plan tool result: ${error instanceof Error ? error.message : String(error)}`));
        }
      }
      break;
    }
    case "queue": {
      const { delivered, changed } = workspace.queuedPrompts.update(event);
      // A queued prompt joins the conversation when the agent reads it, not when it was
      // queued: here, before the reply that follows it.
      for (const entry of delivered) if (entry.source) broadcastUser(workspace, entry.source);
      if (changed) broadcastQueue(workspace);
      break;
    }
    case "thinking_changed":
      broadcast(workspace, { type: "thinking_changed", level: event.level });
      break;
    case "compaction_start":
      broadcast(workspace, { type: "compaction_start" });
      noteCompaction("start");
      break;
    case "compaction_end": {
      broadcast(workspace, { type: "compaction_end", ...(event.errorMessage ? { errorMessage: describeProviderError(event.errorMessage) } : {}) });
      // Compaction summarizes the branch with a model call of its own, so it
      // fails the same ways a turn does — and reaches the same red list.
      if (event.errorMessage && isStackExhaustion(event.errorMessage)) {
        recordTurnFailure(AGENT_DIR, {
          source: "compaction",
          message: event.errorMessage,
          entries: workspace.agent.contextEntries(),
          contextUsage: contextUsage(workspace),
        });
      }
      noteCompaction("end", event.errorMessage);
      const usage = contextUsage(workspace);
      if (usage) broadcast(workspace, { type: "context_usage", usage });
      break;
    }
    case "session_replacing":
      workspace.extensionDisplay.replacementStarted();
      break;
    case "session_replaced":
      workspace.extensionDisplay.replacementDone();
      // A new session has a new, empty queue: nothing sent to the old one is coming.
      workspace.queuedPrompts.reset();
      // What pi found building it: an extension that no longer loads, a models.json gone wrong.
      reportPiDiagnostics(workspace);
      // The runtime has already rebound itself; renderers may belong to a new
      // extension runner, so refresh the HTML bridge before the snapshot goes out.
      refreshExtensionRender(workspace);
      const updatedRepositoryPath = resourceRefreshHints.get(workspace.id);
      resourceRefreshHints.delete(workspace.id);
      if (updatedRepositoryPath) {
        // The updater awaits this exact refresh. Running a second inventory scan
        // here and in the request handler doubled every fetch and made the second
        // workspace race the first session replacement on slower CI hosts.
        const refreshed = refreshResourceInventory(workspace, updatedRepositoryPath);
        const sync = queueWorkPlanSessionSync(workspace, refreshed).then(() => refreshed);
        resourceReloadSyncs.set(workspace.id, sync);
        void sync.catch(reportError);
      } else {
        // The snapshot carries the inventory when it lands quickly; a slow one follows it.
        void queueWorkPlanSessionSync(workspace, inventoryWithinGrace(workspace, refreshResourceInventory(workspace)));
      }
      break;
    case "dialogs_cancelled":
      // The session is being replaced: its sub-agents belong to the one being left.
      workspace.subAgents.clear();
      // The replaced session's questions were cancelled; only the new session's remain.
      workspace.pendingDialogs.clear();
      // What its extensions showed goes with it; the new session's say theirs as they bind.
      workspace.extensionDisplay.clear();
      // Its grants were the user's answer to that session: the new one starts without any.
      workspace.grants.endSession();
      void workspace.browser.endSession();
      announceWorkspaceActivity();
      break;
    case "usage_recorded":
      broadcast(workspace, { type: "recorded_usage", recordedUsage: recordedUsage(workspace) });
      break;
    case "tools_changed": {
      const { tools } = workspace.agent.snapshot();
      if (tools) broadcast(workspace, { type: "tools_changed", tools });
      break;
    }
    case "extensions_bound": {
      const state = workspace.agent.snapshot();
      // The startup banner named the skills that existed when it printed: name them again
      // only when the binding changed them. The runtime has logged what the wait cost.
      logSkills(workspace);
      // Renderers can come from an extension that only registered them now.
      refreshExtensionRender(workspace);
      // Commands and tools only. A snapshot would be the easy way to say "things
      // changed" and the wrong one: clients treat it as a session change and close
      // the file the user opened while waiting.
      // An extension may have brought the shell, or the `user_bash` handler its shell runs through.
      broadcast(workspace, {
        type: "extensions_bound",
        commands: offeredCommands(state.commands, commandPolicy()),
        ...(state.tools ? { tools: state.tools } : {}),
        userShell: userShellAvailable(workspace),
      });
      // Skills an extension contributed are inventory too, and the panel showing
      // them has its own message. Nothing else here waits on it.
      void refreshResourceInventory(workspace)
        .then((inventory) => broadcast(workspace, { type: "agent_resource_inventory", inventory }))
        .catch(reportError);
      break;
    }
    case "extension_app_data":
      broadcast(workspace, { type: "extension_app_data", ...event.push });
      break;
    case "extension_ui_request":
      // Only the four dialog methods block a turn. notify, setStatus, setWidget,
      // setTitle and set_editor_text are one-way — badging those would report a
      // project as waiting for an answer nobody can give.
      if (BLOCKING_UI_METHODS.has(event.request.method)) {
        workspace.pendingDialogs.set(event.request.id, event.request);
        announceWorkspaceActivity();
      }
      workspace.extensionDisplay.record(event.request);
      broadcast(workspace, event.request);
      break;
    case "extension_ui_settled":
      settleDialog(workspace, event.id);
      break;
    case "error":
      // Same treatment as an assistant turn's own failure: a provider reached
      // through a proxy answers with an HTML page, and the reader gets markup.
      broadcast(workspace, { type: "error", message: describeProviderError(event.message) });
      if (isStackExhaustion(event.message)) {
        recordTurnFailure(AGENT_DIR, {
          source: "runtime",
          message: event.message,
          entries: workspace.agent.contextEntries(),
          contextUsage: contextUsage(workspace),
        });
      }
      break;
    case "runtime_failed":
      // Fail closed: /health already reports unready, and this is the one visible
      // notice. No restart, no replay — a prompt or tool may have had side effects.
      console.error(`[pi] agent runtime failed: ${event.message}`);
      broadcast(workspace, { type: "error", message: `Agent runtime failed: ${event.message}` });
      // Fail-closed means nothing runs after this, so the census is written
      // synchronously or not at all.
      if (isStackExhaustion(event.message)) {
        recordTurnFailure(AGENT_DIR, { source: "runtime_failed", message: event.message });
      }
      break;
  }
}

refreshExtensionRender(workspace);

// --- Client message handling -----------------------------------------------------

/**
 * Session replacement (new/switch) disposes the current AgentSession — never
 * run two concurrently, and never leave a disposed session wired on failure.
 */

/**
 * For the tests that send a message into a session change still in flight: held open by
 * `PI_OUTPOST_TEST_SESSION_SETTLE_MS`, so they hit the window every time. Nothing otherwise.
 */
async function settleForTests(): Promise<void> {
  const settle = Number(process.env.PI_OUTPOST_TEST_SESSION_SETTLE_MS);
  if (settle > 0) await new Promise((resolve) => setTimeout(resolve, settle));
}

/** A question waits no more: no badge for it, and no page keeps showing it. */
function settleDialog(workspace: Workspace, id: string): void {
  if (!workspace.pendingDialogs.delete(id)) return;
  broadcast(workspace, { type: "extension_ui_settled", id });
  announceWorkspaceActivity();
}

async function replaceSession(workspace: Workspace, socket: WebSocket, action: () => Promise<{ cancelled: boolean }>): Promise<void> {
  if (workspace.replacingSession) {
    send(socket, { type: "error", message: "Session change already in progress" });
    return;
  }
  workspace.replacingSession = true;
  try {
    // Session replacement is deliberate abandonment. Release a blocked extension
    // command here so the RPC child can process the replacement, rather than
    // treating a disconnected browser as a refusal.
    if (workspace.pendingDialogs.size > 0) {
      workspace.agent.cancelPendingExtensionRequests();
      workspace.pendingDialogs.clear();
      announceWorkspaceActivity();
    }
    // The runtime rebinds and emits `session_replaced` itself; this only has to
    // decide whether a replacement happened at all.
    const result = await action();
    if (!result.cancelled) await workspace.workPlanSync;
    // The runtime has said `session_replaced` already, and the switch is not over until here.
    await settleForTests();
  } catch (error) {
    reportError(error);
    // The old session may be disposed — land on a fresh one instead. A runtime that
    // has failed closed cannot supply one, so don't ask it to; the page that asked is
    // told, since no snapshot will answer it.
    if (!workspace.agent.ok) {
      send(socket, { type: "error", message: `The session could not be changed: ${error instanceof Error ? error.message : String(error)}` });
      return;
    }
    try {
      await workspace.agent.newSession();
    } catch (recoveryError) {
      reportError(recoveryError);
    }
  } finally {
    workspace.replacingSession = false;
    // The project's other sessions list this conversation, and the one just left,
    // differently now; a side session's label follows its conversation.
    if (workspaces.sessionsOf(workspace.root).length > 1) {
      invalidateSessionScan(workspace);
      void broadcastSessions(workspace).catch(reportError);
    }
  }
}

/**
 * A dialog answer is only one of three shapes — validate it before it becomes a
 * record on the agent's stdin.
 *
 * The ceiling matters as much as the shape. Writes to the child are serialized, so
 * one oversized record holds up every command behind it until the command timeout
 * fires and fails the runtime permanently. An editor dialog can legitimately carry
 * a long answer, so the limit is generous rather than tight.
 */
const MAX_DIALOG_ANSWER_CHARS = 1_000_000;

function extensionUiAnswer(message: { id: string } & Record<string, unknown>): ExtensionUIResponse | undefined {
  const { id } = message;
  if (message.cancelled === true) return { type: "extension_ui_response", id, cancelled: true };
  if (typeof message.confirmed === "boolean") return { type: "extension_ui_response", id, confirmed: message.confirmed };
  if (typeof message.value === "string" && message.value.length <= MAX_DIALOG_ANSWER_CHARS) {
    return { type: "extension_ui_response", id, value: message.value };
  }
  return undefined;
}

/** Refuse a browser command the selected runtime cannot serve, saying which one refused. */
function refuseUnsupported(socket: WebSocket, error: unknown): boolean {
  if (!(error instanceof RuntimeUnsupportedError)) return false;
  send(socket, { type: "error", message: error.message });
  return true;
}

/**
 * Store an API key, then make the agent usable *now*: the live session was built
 * against a model with no auth, so a refreshed registry alone would not help it.
 * Rebuilding through replaceSession is what turns the onboarding screen into a
 * working chat without a restart or even a reload.
 */
/** How long onboarding waits on the SDK before it reports what it has. */
const CREDENTIAL_SYNC_TIMEOUT_MS = 20_000;

async function handleSetCredential(workspace: Workspace, socket: WebSocket, provider: string, apiKey: string): Promise<void> {
  const credentials = workspace.agent.credentials;
  if (!credentials) {
    send(socket, { type: "error", message: new RuntimeUnsupportedError("Storing credentials", workspace.agent.kind).message });
    return;
  }
  // Neither of the two SDK calls below carries a deadline of its own. Onboarding is a
  // user pressing Save and watching a spinner, so give each one a ceiling: past it,
  // announce what we have rather than leaving the UI waiting forever.
  //
  // A ceiling *each*, not one shared between them: with a single signal, a first step
  // that burns the whole budget leaves the second none, and the second would abort
  // instantly for a reason that has nothing to do with it.
  const stalled = (step: string, detail: unknown) =>
    console.warn(
      `[pi] ${provider} key stored, but ${step} did not finish within ${CREDENTIAL_SYNC_TIMEOUT_MS / 1000}s: ${
        detail instanceof Error ? detail.message : String(detail)
      }`,
    );

  try {
    await credentials.storeApiKey(provider, apiKey, AbortSignal.timeout(CREDENTIAL_SYNC_TIMEOUT_MS));
  } catch (error) {
    // A key that never reached disk is a failed login. One that reached disk but not
    // the live runtime is not: it works on the next start, and the snapshot below
    // still tells the client where things stand.
    if (!(error instanceof CredentialSyncError)) {
      send(socket, { type: "error", message: error instanceof CredentialError ? error.message : String(error) });
      return;
    }
    stalled("the live model runtime", error);
  }

  try {
    // refresh() reaches the network unless PI_OFFLINE is set: it re-fetches remote
    // model catalogs, and that request is what hangs on a constrained host.
    //
    // It also *swallows* an abort — it resolves with `{ aborted: true }` instead of
    // throwing — so the catch below never sees one. Read the flag, or a refresh cut
    // short at the ceiling passes for a clean one and the warning never fires.
    const result = await credentials.refreshModels(AbortSignal.timeout(CREDENTIAL_SYNC_TIMEOUT_MS));
    if (result?.aborted) stalled("the model refresh", "aborted at the ceiling");
  } catch (error) {
    stalled("the model refresh", error);
  }
  await adoptUsableModel(workspace, socket);
}

/**
 * Apply the editable runtime settings: persist them, then rebuild the session so
 * the new toolset and skills take effect.
 *
 * Persist *first*, and give up on the whole thing if the write fails. The old
 * order — mutate the live config, rebuild, and never write anything — meant a
 * change the user watched take effect vanished at the next restart, and there was
 * no moment at which the two disagreed visibly enough to notice. Writing first
 * also makes the failure honest: a configuration that cannot be saved leaves the
 * running server exactly as it was, and says so.
 *
 * The running turn (if any) continues under the old sandbox.
 */
/**
 * Rebuild another session of the project after Settings applied elsewhere in it.
 *
 * The session Settings are applied from restarts, as it always has: the user asked for
 * it. The others did not, so each is put back on the conversation it was showing once
 * its tools are rebuilt — a side action should not lose its thread because the
 * project's permissions changed.
 */
async function rebuildSibling(sibling: Workspace): Promise<void> {
  const sandbox = sandboxFor(sibling);
  await sibling.rebuildResources({ cwd: sibling.settings.cwd, ...(sandbox ? { sandbox } : {}) });
  if (!sibling.started) return;
  const rebuild = sibling.agent.rebuildTools;
  if (!rebuild) return;
  const conversation = sibling.agent.snapshot().sessionFile;
  sibling.replacingSession = true;
  try {
    const result = await rebuild.call(sibling.agent, makeCreateRuntime(sibling.sandboxedTools, sibling));
    if (result.cancelled || conversation === undefined) return;
    // A conversation with nothing in it yet has no file to go back to.
    if (!(await fs.stat(conversation).then(() => true, () => false))) return;
    await sibling.agent.switchSession(conversation);
    await sibling.workPlanSync;
  } catch (error) {
    reportError(error);
  } finally {
    sibling.replacingSession = false;
  }
}

/**
 * The session rebuilt with its resources read again: undefined when done, or why not. Changes no
 * settings and affects only the current session.
 */
async function restartSession(workspace: Workspace): Promise<string | undefined> {
  if (workspace.replacingSession || workspace.isBusy()) {
    return "The session is working or changing — wait for it to finish before restarting";
  }
  const rebuild = workspace.agent.rebuildTools;
  if (!rebuild) return new RuntimeUnsupportedError("Restarting the session", workspace.agent.kind).message;
  workspace.replacingSession = true;
  try {
    const result = await rebuild.call(workspace.agent, makeCreateRuntime(workspace.sandboxedTools, workspace, true));
    if (result.cancelled) return "Session restart cancelled by an extension; the previous session remains active";
    await refreshResourceInventory(workspace);
    await workspace.workPlanSync;
    return undefined;
  } catch (error) {
    return `Could not restart the session: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    workspace.replacingSession = false;
  }
}

/** Manual reload changes no settings and affects only the current session. */
async function handleRestartSession(workspace: Workspace, socket: WebSocket): Promise<void> {
  const refused = await restartSession(workspace);
  if (refused) send(socket, { type: "error", message: refused });
  else send(socket, { type: "update_config_ack", ...snapshot(workspace) });
}

/** The project's decisions on its extensions, as Settings lists them. */
async function extensionDecisions(workspace: Workspace): Promise<ProjectExtensionDecision[]> {
  const decisions = await approvalStoreFor(AGENT_DIR, workspace.root).decisions();
  return decisions.map(({ kind, key, label, decision, decidedAt }) => ({ kind, key, label, decision, decidedAt }));
}

/**
 * The user's answer about one of the project's extensions. Allowed, the session is rebuilt with it
 * when the agent is idle; while it works, the extension loads with the next session, and the
 * client is told so. Every client sees the question close and the decisions change.
 */
async function answerExtensionQuestion(workspace: Workspace, socket: WebSocket, id: string, decision: "allow" | "refuse"): Promise<void> {
  const candidate = workspace.takeExtensionQuestion(id);
  if (!candidate) return; // answered from another tab, or gone with its file
  await approvalStoreFor(AGENT_DIR, workspace.root).decide(candidate, decision);
  console.log(`[pi-outpost] ${candidate.label}: ${decision === "allow" ? "allowed" : "refused"} by the user`);
  broadcast(workspace, { type: "extension_decisions", decisions: await extensionDecisions(workspace) });
  if (decision !== "allow") return;
  if (workspace.replacingSession || workspace.isBusy()) {
    send(socket, { type: "extension_allowed", label: candidate.label, loaded: false });
    return;
  }
  const refused = await restartSession(workspace);
  if (refused) {
    send(socket, { type: "error", message: refused });
    return;
  }
  broadcast(workspace, { type: "update_config_ack", ...snapshot(workspace) });
  send(socket, { type: "extension_allowed", label: candidate.label, loaded: true });
}

async function handleUpdateConfig(
  workspace: Workspace,
  socket: WebSocket,
  update: {
    sandbox?: { root: string; allowWrite: boolean; allowBash: boolean; writableRoot?: string };
    userSkillPaths?: string[];
    userSkillCollections?: SkillCollection[];
    userExtensionPaths?: string[];
  },
  resourceRequestId?: string,
): Promise<AgentResourceInventory | undefined> {
  const refuse = (message: string) => {
    if (resourceRequestId) send(socket, { type: "agent_resource_error", requestId: resourceRequestId, message });
    else send(socket, { type: "error", message });
  };
  if (workspace.replacingSession) {
    refuse("Session change already in progress");
    return undefined;
  }
  const rebuildTools = workspace.agent.rebuildTools;
  if (!rebuildTools) {
    // These settings describe resources this server builds. An RPC child builds its
    // own, so accepting the change would leave the UI showing a boundary nothing
    // enforces and skills the child never loaded.
    refuse(new RuntimeUnsupportedError("Changing runtime settings", workspace.agent.kind).message);
    return undefined;
  }
  if (update.sandbox && config.sandbox === undefined) {
    refuse("No sandbox configured — cannot update");
    return undefined;
  }
  // Refused here rather than merged away like a locked sandbox field: the interface
  // draws no control for this, so a request carrying one did not come from the
  // interface, and silently applying the rest of it would tell that client its
  // extension change succeeded. Nothing is persisted and no session is replaced.
  if (update.userExtensionPaths !== undefined && config.extensionLock) {
    refuse("Extension paths are locked by this deployment's configuration");
    return undefined;
  }

  // Paths typed into Settings resolve like paths written in the config file —
  // against the file's own directory — since that file is where they are going.
  const configDir = path.dirname(config.configFile);
  const resolve = (p: string) => path.resolve(configDir, p);

  // Enforce locks from config: locked fields keep their current value
  const locks = config.sandboxLocks ?? {};
  const current = config.sandbox;
  // The roots are the server's own project's: from any other project, or with several
  // open, they are kept as they are and only the permissions are taken.
  const rootsEditable = rootEditableFrom(workspace);
  const requestedSandbox =
    update.sandbox && current
      ? {
          root: locks.root || !rootsEditable ? current.root : resolve(update.sandbox.root),
          allowWrite: locks.allowWrite ? current.allowWrite : update.sandbox.allowWrite,
          allowBash: locks.allowBash ? current.allowBash : update.sandbox.allowBash,
          writableRoot: locks.writableRoot || !rootsEditable
            ? current.writableRoot
            : update.sandbox.writableRoot === undefined
              ? undefined
              : resolve(update.sandbox.writableRoot),
        }
      : undefined;
  // A sandbox sent back unchanged is not a change: it is neither written to the file —
  // where it would pin a root nobody chose — nor reapplied.
  const mergedSandbox =
    requestedSandbox &&
    current &&
    requestedSandbox.root === current.root &&
    requestedSandbox.writableRoot === current.writableRoot &&
    requestedSandbox.allowWrite === current.allowWrite &&
    requestedSandbox.allowBash === current.allowBash
      ? undefined
      : requestedSandbox;
  if (
    !mergedSandbox &&
    update.userSkillPaths === undefined &&
    update.userSkillCollections === undefined &&
    update.userExtensionPaths === undefined
  ) {
    // Nothing changed: no file write, no replaced session, nothing to roll back.
    if (!resourceRequestId) send(socket, { type: "update_config_ack", ...snapshot(workspace) });
    return undefined;
  }
  // The project's other sessions are rebuilt with these settings too, and rebuilding
  // one mid-turn would throw its output away: wait for them, and say which.
  const siblings = workspaces.sessionsOf(workspace.root).filter((open) => open !== workspace);
  const busySibling = siblings.find((open) => starting.has(open.id) || open.replacingSession || (open.started && open.isBusy()));
  if (busySibling) {
    refuse(`${workspaceTitle(busySibling)} is working — wait for its turn to finish before applying settings`);
    return undefined;
  }
  const validatedResourcePaths = async (
    values: string[] | undefined,
    { preserveSymlinks = false } = {},
  ): Promise<string[] | undefined> => {
    if (!values) return undefined;
    const validated = await Promise.all(values.map(async (value) => {
      const requested = resolve(value);
      const resolved = await fs.realpath(requested);
      if (!(await fs.stat(resolved)).isDirectory()) throw new Error(`${value} is not a directory`);
      // Operators use stable aliases across versioned extension installs. Validate
      // the target without pinning settings to today's target directory.
      return preserveSymlinks ? requested : resolved;
    }));
    return [...new Set(validated)];
  };
  let mergedSkillPaths: string[] | undefined;
  let mergedExtensionPaths: string[] | undefined;
  try {
    [mergedSkillPaths, mergedExtensionPaths] = await Promise.all([
      validatedResourcePaths(update.userSkillPaths),
      validatedResourcePaths(update.userExtensionPaths, { preserveSymlinks: true }),
    ]);
  } catch (error) {
    refuse(`Could not use resource folder: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
  // A collection whose clone vanished outside the app is kept as written: refusing
  // it would make every later collection change — its own removal included —
  // impossible. The loader already skips skills that no longer exist.
  let mergedCollections: SkillCollection[] | undefined;
  if (update.userSkillCollections) {
    try {
      mergedCollections = await Promise.all(update.userSkillCollections.map(async (collection) => {
        const resolved = resolve(collection.path);
        const root = await fs.realpath(resolved).catch(() => resolved);
        const stats = await fs.stat(root).catch(() => undefined);
        if (stats && !stats.isDirectory()) throw new Error(`${collection.path} is not a directory`);
        const enabled = [...new Set(collection.enabledSkills)];
        const outside = enabled.find((relative) => !collectionSkillDir(root, relative));
        if (outside !== undefined) throw new Error(`${outside} is not a skill path inside ${collection.path}`);
        return { path: root, managed: collection.managed === true, enabledSkills: enabled };
      }));
    } catch (error) {
      refuse(`Could not use skill collection: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  }

  const persisted: EditableSettings = {
    ...(mergedSandbox ? { sandbox: mergedSandbox } : {}),
    ...(mergedSkillPaths ? { userSkillPaths: mergedSkillPaths } : {}),
    ...(mergedExtensionPaths ? { userExtensionPaths: mergedExtensionPaths } : {}),
    ...(mergedCollections ? { userSkillCollections: mergedCollections } : {}),
  };
  // Keep an exact rollback projection. Extensions can veto the mandatory fresh
  // session; accepting the disk/browser half while retaining the old agent would
  // make the interface claim a sandbox boundary that the live tools do not obey.
  const previousPersisted: EditableSettings = {
    ...(mergedSandbox && current
      ? {
          sandbox: {
            root: current.root,
            allowWrite: current.allowWrite,
            allowBash: current.allowBash,
            writableRoot: current.writableRoot,
          },
        }
      : {}),
    ...(mergedSkillPaths ? { userSkillPaths: [...config.userSkillPaths] } : {}),
    ...(mergedExtensionPaths ? { userExtensionPaths: [...config.userExtensionPaths] } : {}),
    ...(mergedCollections ? { userSkillCollections: cloneCollections(config.userSkillCollections) } : {}),
  };
  const previousSandbox = current
    ? { ...current, readExceptions: [...current.readExceptions] }
    : undefined;
  const previousSkillPaths = [...config.userSkillPaths];
  const previousExtensionPaths = [...config.userExtensionPaths];
  const previousCollections = cloneCollections(config.userSkillCollections);
  try {
    persistEditableSettings(config, persisted);
  } catch (error) {
    // Nothing has been touched: the live configuration, the browser roots and the
    // session are all still the ones the user is looking at.
    if (!resourceRequestId) reportError(error);
    refuse(error instanceof ConfigWriteError ? error.message : `Could not save settings: ${String(error)}`);
    return undefined;
  }

  workspace.replacingSession = true;
  try {
    if (mergedSkillPaths) config.userSkillPaths = mergedSkillPaths;
    if (mergedExtensionPaths) config.userExtensionPaths = mergedExtensionPaths;
    if (mergedCollections) config.userSkillCollections = mergedCollections;
    if (mergedSandbox) {
      config.sandbox = {
        root: mergedSandbox.root,
        allowWrite: mergedSandbox.allowWrite,
        allowBash: mergedSandbox.allowBash,
        writableRoot: mergedSandbox.writableRoot,
        // Not edited from Settings: carried over, or an apply would hand bash back to
        // pi-outpost's unconfined one until the next start.
        ...(config.sandbox?.bashFrom === undefined ? {} : { bashFrom: config.sandbox.bashFrom }),
        // Likewise, or an apply would hand bash back unconfined.
        ...(config.sandbox?.bashRunner === undefined ? {} : { bashRunner: config.sandbox.bashRunner }),
        // Or an apply would turn a runner the server chose into an unconfined shell.
        ...(config.sandbox?.autoRunner === undefined ? {} : { autoRunner: config.sandbox.autoRunner }),
        ...(config.sandbox?.bashShell === undefined ? {} : { bashShell: config.sandbox.bashShell }),
        ...(config.sandbox?.bashImage === undefined ? {} : { bashImage: config.sandbox.bashImage }),
        // Or an apply would open the network the file closed.
        ...(config.sandbox?.allowedHosts === undefined ? {} : { allowedHosts: config.sandbox.allowedHosts }),
        // Or an apply would let the agent ask for grants the file turned off.
        ...(config.sandbox?.grants === undefined ? {} : { grants: config.sandbox.grants }),
        // Or an apply would let the agent run commands outside the sandbox the file turned off.
        ...(config.sandbox?.outsideCommands === undefined ? {} : { outsideCommands: config.sandbox.outsideCommands }),
        // Or an apply would take the user's tool directories away until the next start.
        ...(config.sandbox?.readOnlyPaths === undefined ? {} : { readOnlyPaths: config.sandbox.readOnlyPaths }),
        // Or an apply would reopen the loopback the file closed.
        ...(config.sandbox?.hostLoopback === undefined ? {} : { hostLoopback: config.sandbox.hostLoopback }),
        // Or an apply would reopen the private network the file closed.
        ...(config.sandbox?.privateNetwork === undefined ? {} : { privateNetwork: config.sandbox.privateNetwork }),
        // Or an apply would move the sandbox cache back to its default.
        ...(config.sandbox?.cacheDir === undefined ? {} : { cacheDir: config.sandbox.cacheDir }),
        ...(config.sandbox?.toolEnvironment === undefined ? {} : { toolEnvironment: config.sandbox.toolEnvironment }),
        readExceptions: [],
      };
    }
    if (config.sandbox) {
      // Recomputed rather than carried over: skill and extension paths are read-only
      // exceptions to the sandbox (see loadConfig), so a directory added outside the
      // root would otherwise hold a skill — or an extension — the agent is forbidden
      // to read.
      config.sandbox.readExceptions = [
        ...allSkillPaths(config),
        ...config.promptPaths,
        ...allExtensionPaths(config),
        ...config.extensionScripts,
      ];
    }
    // Roots, git, watcher and toolset in one call: every watched path was relative
    // to the root that just moved, and the workspace rebuilds them together or not
    // at all — a half-applied boundary is the failure this used to risk.
    // This workspace's own cwd, not the server's: Settings edits the project the
    // connection is looking at. `config.sandbox` stays the server's default, which
    // is what a project opened later inherits.
    const rebuiltSandbox = sandboxFor(workspace);
    await workspace.rebuildResources({ cwd: workspace.settings.cwd, ...(rebuiltSandbox ? { sandbox: rebuiltSandbox } : {}) });
    // Replace the current session so the new runtime picks up the updated tools
    // and re-runs skill discovery over the new paths.
    // newSession did not invalidate the old agent, so restore every other view of the
    // boundary before reporting the refusal. Runtime first, disk second: even if the
    // second atomic write unexpectedly fails, this process remains fail-safe and a
    // restart will build both sides from the on-disk settings.
    const rollBack = async (reason: string) => {
      config.userSkillPaths = previousSkillPaths;
      config.userExtensionPaths = previousExtensionPaths;
      config.userSkillCollections = previousCollections;
      config.sandbox = previousSandbox;
      const restoredSandbox = sandboxFor(workspace);
      await workspace.rebuildResources({
        cwd: workspace.settings.cwd,
        ...(restoredSandbox ? { sandbox: restoredSandbox } : {}),
      });
      persistEditableSettings(config, previousPersisted);
      refuse(reason);
    };
    let replacement: Awaited<ReturnType<NonNullable<typeof rebuildTools>>>;
    try {
      replacement = await rebuildTools.call(workspace.agent, makeCreateRuntime(workspace.sandboxedTools, workspace));
    } catch (error) {
      // Bash handed to an extension that does not supply it: a sandbox that cannot
      // start, and — kept on disk — a server that would not start again either.
      if (!(error instanceof SandboxDelegationError)) throw error;
      await rollBack(`${error.message.replace(/; refusing to start the session\.$/, ".")} The previous settings remain active.`);
      return undefined;
    }
    if (replacement.cancelled) {
      await rollBack("Settings change cancelled by an extension; the previous settings remain active");
      return undefined;
    }
    for (const sibling of siblings) await rebuildSibling(sibling);
    const inventory = await refreshResourceInventory(workspace);
    await workspace.workPlanSync;
    // Only now: the settings are on disk and the session in front of the user was
    // built from them.
    if (!resourceRequestId) send(socket, { type: "update_config_ack", ...snapshot(workspace) });
    return inventory;
  } catch (error) {
    if (!resourceRequestId) reportError(error);
    refuse(`Settings saved, but the session could not be rebuilt: ${error instanceof Error ? error.message : String(error)}`);
    try {
      await rebuildTools.call(workspace.agent, makeCreateRuntime(workspace.sandboxedTools, workspace));
    } catch (recoveryError) {
      if (!resourceRequestId) reportError(recoveryError);
    }
  } finally {
    workspace.replacingSession = false;
  }
  return undefined;
}


/**
 * Open a directory as a project.
 *
 * Persist before building, and give up on the whole thing if the write fails: a
 * project the user watched appear must still be there at the next start, and a set
 * that cannot be saved leaves the server exactly as it was. Same order, and the
 * same reason, as handleUpdateConfig.
 */
async function handleOpenProject(socket: WebSocket, rawRoot: string): Promise<void> {
  // An open binds the browser like a switch, and may take as long: the latest ask wins.
  const stillWanted = askToBind(socket);
  if (config.workspaceLock) {
    send(socket, { type: "workspace_error", message: "This server is pinned to one project" });
    return;
  }
  let root: string;
  try {
    root = await fs.realpath(path.resolve(rawRoot));
    const stats = await fs.stat(root);
    if (!stats.isDirectory()) throw new Error("not a directory");
  } catch (error) {
    send(socket, { type: "workspace_error", message: `Cannot open ${rawRoot}: ${error instanceof Error ? error.message : String(error)}` });
    return;
  }

  // Already open is a lookup, not a duplicate: two workspaces sharing a root would
  // share a session store while believing they did not.
  const already = workspaces.get(root);
  if (already) {
    const started = ensureStarted(already);
    // As a switch does: its files at once, its agent's state with workspace_switched.
    await whenResourcesReady(already);
    const boundEarly = stillWanted() && !already.started;
    if (boundEarly) bindClient(socket, already, "workspace_starting");
    await started;
    if (stillWanted() && !boundEarly) bindClient(socket, already, "workspace_switched");
    return;
  }

  try {
    persistEditableSettings(config, { openProjects: [...config.openProjects, root] });
  } catch (error) {
    reportError(error);
    send(socket, {
      type: "workspace_error",
      message: error instanceof ConfigWriteError ? error.message : `Could not save the open projects: ${String(error)}`,
    });
    return;
  }
  config.openProjects = [...config.openProjects, root];

  let opened: Workspace;
  try {
    // Resources only. The session comes from ensureStarted below, which is the one
    // place that builds one — so a project opened here and a project restored from
    // the persisted set start the same way, and share the same in-flight guard.
    opened = await Workspace.create({
      ...workspaceOptions({ cwd: root }),
      onDocumentsWritten: publishWrittenDocuments(() => opened),
      onDirectoryChanged: (relPath) => {
        opened.noteDirectoryChange();
        broadcast(opened, { type: "directory_changed", path: relPath });
      },
      onGitChanged: (repo) => broadcast(opened, { type: "git_changed", repo }),
      onRepositoriesChanged: () =>
        broadcast(opened, {
          type: "git_repositories_changed",
          available: opened.repos.length > 0 && opened.gitUnavailable === undefined,
          ...(opened.gitUnavailable ? { unavailable: opened.gitUnavailable } : {}),
        }),
      createRuntime: () => { throw new Error("unused: runtimes are built through ensureStarted"); },
    });
  } catch (error) {
    // The set on disk now names a project that would not build. Put it back rather
    // than leaving a server that fails the same way at every start.
    config.openProjects = config.openProjects.filter((p) => p !== root);
    try {
      persistEditableSettings(config, { openProjects: config.openProjects });
    } catch (writeError) {
      reportError(writeError);
    }
    reportError(error);
    send(socket, { type: "workspace_error", message: `Could not open ${root}: ${error instanceof Error ? error.message : String(error)}` });
    return;
  }

  // A concurrent open of the same directory may have won while this one built.
  const registered = workspaces.add(opened);
  if (registered !== opened) await opened.stop();
  const started = ensureStarted(registered);
  // Its files at once: they are built already, and only the agent is still to come. A
  // client bound before the agent exists is safe — what needs it waits (startQueues).
  await whenResourcesReady(registered);
  const boundEarly = stillWanted() && !registered.started;
  if (boundEarly) bindClient(socket, registered, "workspace_starting");
  try {
    await started;
  } catch (error) {
    reportError(error);
    // Bound early, the client was told and taken back already (abandonStart).
    if (!boundEarly) {
      send(socket, { type: "workspace_error", message: `Opened ${path.basename(root)}, but its session could not start: ${error instanceof Error ? error.message : String(error)}` });
    }
    return;
  }
  if (stillWanted() && !boundEarly) bindClient(socket, registered, "workspace_switched");
  announceWorkspaceActivity();
}

/**
 * Close an open project, or one of its side sessions. Its sessions on disk are left
 * alone, so reopening the same directory finds them again.
 *
 * A project closes with its side sessions: they run on its directory, its sandbox and
 * its resources, and would otherwise be left serving a project the user closed.
 */
async function handleCloseProject(socket: WebSocket, rawRoot: string, id?: string): Promise<void> {
  if (config.workspaceLock) {
    send(socket, { type: "workspace_error", message: "This server is pinned to one project" });
    return;
  }
  const target = workspaces.get(id ?? path.resolve(rawRoot));
  if (!target) {
    send(socket, { type: "workspace_error", message: `No open project at ${id ?? rawRoot}` });
    return;
  }
  if (target.isSide) {
    const refusal = await closeSideSession(target);
    if (refusal) send(socket, { type: "workspace_error", message: refusal });
    return;
  }
  if (workspaces.size < 2) {
    send(socket, { type: "workspace_error", message: "The last open project cannot be closed" });
    return;
  }
  // Refused rather than queued behind the turn: cancelling someone's work to
  // satisfy a close is worse than asking them to stop it first. Any of the project's
  // sessions counts — closing the project would stop all of them.
  const sessions = workspaces.sessionsOf(target.root);
  const working = sessions.find((open) => open.isBusy() || open.replacingSession);
  if (working) {
    send(socket, {
      type: "workspace_error",
      message:
        working === target
          ? `${path.basename(target.root)} is working — stop the turn before closing it`
          : `${workspaceTitle(working)} is working — stop its turn before closing the project`,
    });
    return;
  }

  const remaining = config.openProjects.filter((p) => p !== target.root);
  try {
    persistEditableSettings(config, { openProjects: remaining });
  } catch (error) {
    reportError(error);
    send(socket, {
      type: "workspace_error",
      message: error instanceof ConfigWriteError ? error.message : `Could not save the open projects: ${String(error)}`,
    });
    return;
  }
  config.openProjects = remaining;
  for (const open of sessions) workspaces.remove(open.id);
  resourceInventories.delete(target.root);
  resourceServices.delete(target.root);
  rebuildResourceWorkspaceIndex();

  // Move anyone watching it before the session goes: a client left bound to a
  // stopped workspace would reach `agent` and throw on its next message.
  const fallback = workspaces.default;
  if (fallback) {
    await ensureStarted(fallback);
    for (const [socketOnIt, bound] of clients) {
      if (!sessions.includes(bound)) continue;
      bindClient(socketOnIt, fallback, "workspace_switched");
    }
  }
  await Promise.all(sessions.map((open) => open.stop()));
  announceWorkspaceActivity();
}

/**
 * Start a side session on an open project: a second agent on the same directory, with
 * the project's settings and a fresh conversation. Nothing else is touched — the
 * project's other sessions keep running whatever they are running.
 */
async function handleOpenSideSession(socket: WebSocket, rawRoot: string): Promise<void> {
  if (config.workspaceLock) {
    send(socket, { type: "workspace_error", message: "This server is pinned to one project" });
    return;
  }
  const project = workspaces.get(path.resolve(rawRoot));
  if (!project || project.isSide) {
    send(socket, { type: "workspace_error", message: `No open project at ${rawRoot}` });
    return;
  }
  // Where the client was when it asked. Building takes a moment, and a client that
  // switched elsewhere meanwhile chose where to be after asking: it is not pulled
  // back when the side session is ready — the selector lists it.
  const boundWhenAsked = clients.get(socket);
  const stillWanted = askToBind(socket);

  let side: Workspace;
  try {
    // The project's own settings, so the side session is confined exactly as the
    // project is — including the server's sandbox when this is the server's project.
    side = await Workspace.create(
      {
        ...workspaceOptions(project.settings),
        onDocumentsWritten: publishWrittenDocuments(() => side),
        onDirectoryChanged: (relPath) => {
          side.noteDirectoryChange();
          broadcast(side, { type: "directory_changed", path: relPath });
        },
        onGitChanged: (repo) => broadcast(side, { type: "git_changed", repo }),
        onRepositoriesChanged: () =>
          broadcast(side, {
            type: "git_repositories_changed",
            available: side.repos.length > 0 && side.gitUnavailable === undefined,
            ...(side.gitUnavailable ? { unavailable: side.gitUnavailable } : {}),
          }),
        createRuntime: () => { throw new Error("unused: runtimes are built through ensureStarted"); },
      },
      workspaces.nextSideIndex(project.root),
    );
  } catch (error) {
    reportError(error);
    send(socket, { type: "workspace_error", message: `Could not start a side session on ${path.basename(project.root)}: ${error instanceof Error ? error.message : String(error)}` });
    return;
  }

  workspaces.add(side);
  try {
    await ensureStarted(side);
  } catch (error) {
    workspaces.remove(side.id);
    await side.stop();
    reportError(error);
    send(socket, { type: "workspace_error", message: `Could not start a side session on ${path.basename(project.root)}: ${error instanceof Error ? error.message : String(error)}` });
    announceWorkspaceActivity();
    return;
  }
  await adoptProjectModel(side, project);
  if (stillWanted() && clients.get(socket) === boundWhenAsked) bindClient(socket, side, "workspace_switched");
  announceWorkspaceActivity();
}

/**
 * Put a new side session on the model and thinking level the project's main session is
 * using. A side action is a continuation of the user's work on the project, and a
 * session that came up on the configured default instead had to be set by hand every
 * time. Best effort: a model the side session cannot take leaves it on the default.
 */
async function adoptProjectModel(side: Workspace, project: Workspace): Promise<void> {
  if (!project.started || !project.agent.ok) return;
  const { model, thinkingLevel } = project.agent.snapshot();
  try {
    if (model) await side.agent.setModel(model.provider, model.id);
    await side.agent.setThinkingLevel(thinkingLevel);
  } catch (error) {
    console.warn(`[pi] ${workspaceTitle(side)} kept its default model: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Close a side session: its agent stops, its conversation stays in the project's
 * history, and whoever was watching it is moved to the project's main session.
 * Returns why it cannot be closed, when it cannot.
 */
async function closeSideSession(target: Workspace): Promise<string | undefined> {
  if (target.isBusy() || target.replacingSession) {
    return `${workspaceTitle(target)} is working — stop the turn before closing it`;
  }
  workspaces.remove(target.id);
  const project = workspaces.get(target.root) ?? workspaces.default;
  const watching = [...clients].filter(([, bound]) => bound === target).map(([socketOnIt]) => socketOnIt);
  if (project && watching.length > 0) {
    await ensureStarted(project);
    for (const socketOnIt of watching) bindClient(socketOnIt, project, "workspace_switched");
  }
  await target.stop();
  announceWorkspaceActivity();
  // Its conversation is now an ordinary saved one: the project's lists stop marking it.
  if (project) void broadcastSessions(project).catch(reportError);
  return undefined;
}

/**
 * Make sure a project has a session, building it on first use.
 *
 * This is the lazy start: a project restored from the persisted set has its
 * resources but no runtime, so startup cost does not grow with the number of open
 * projects. Whoever is about to show that project pays for the session instead —
 * and only once.
 *
 * Concurrent callers share one build rather than racing two sessions onto the same
 * directory, which would mean two writers on one session store.
 */
const starting = new Map<string, Promise<void>>();

async function ensureStarted(target: Workspace): Promise<void> {
  if (!target.started && target.replacingSession) {
    throw new Error(`${path.basename(target.root)} has a resource update in progress`);
  }
  if (target.started) return;
  const inFlight = starting.get(target.id);
  if (inFlight) return inFlight;
  let resourcesBuilt!: () => void;
  resourcesReady.set(target.id, new Promise<void>((resolve) => (resourcesBuilt = resolve)));
  const build = (async () => {
    // A retired project released its watcher along with its session; rebuild both,
    // so reopening one is indistinguishable from never having retired it.
    try {
      if (target.retired) await target.rebuildResources(target.settings);
    } finally {
      // Its files can be served from here on; the agent is the slow part.
      resourcesBuilt();
    }
    const runtime = await buildRuntimeFor(target);
    target.attachRuntime(runtime);
    reportPiDiagnostics(target);
    await keepToAllowedModel(target);
    await startResourceInventory(target);
    runtime.subscribe((event) => onRuntimeEvent(target, event));
    // A project opened or restored after startup gets its renderers here. Only the
    // boot workspace is refreshed at module level, so without this every other
    // project rendered plain cards until something happened to replace its session.
    refreshExtensionRender(target);
    target.workPlan = await loadWorkPlan(runtime.snapshot().sessionFile);
    target.workPlanSessionFile = runtime.snapshot().sessionFile;
    // Same as the boot workspace: withheld first, because it clears the idle counts the
    // work plan tools enrol in; then a project reopened onto an existing plan publishes
    // the tools that plan needs, rather than making its agent find them again.
    restoreDocumentTools(target);
    publishWorkPlanTools(target, target.workPlan);
    target.lastUsedAt = Date.now();
    // Listed, and looked up past startup's delay; a recent answer is reused.
    void refreshPiPackages(target);
  })();
  starting.set(target.id, build);
  // Tell everyone it is starting, and again when it is ready or failed.
  announceWorkspaceActivity();
  try {
    await build;
  } catch (error) {
    abandonStart(target, error);
    throw error;
  } finally {
    starting.delete(target.id);
    resourcesReady.delete(target.id);
    announceWorkspaceActivity();
  }
  announceAgentStarted(target);
}

/** Per project starting: settles once its files can be served, before its agent is ready. */
const resourcesReady = new Map<string, Promise<void>>();

/**
 * Settles once `target`'s files, git and terminal can be served: at once for a started or
 * never-retired project, after the rebuild for a retired one. Call after `ensureStarted`.
 */
function whenResourcesReady(target: Workspace): Promise<void> {
  if (target.started) return Promise.resolve();
  return resourcesReady.get(target.id) ?? Promise.resolve();
}

/**
 * The agent is ready: every client bound while it started gets the usual
 * `workspace_switched`, then what they sent meanwhile is handled, in order — as if it had
 * arrived just now.
 */
function announceAgentStarted(target: Workspace): void {
  for (const [socket, bound] of clients) {
    if (bound !== target || socket.readyState !== socket.OPEN) continue;
    bindClient(socket, target, "workspace_switched");
  }
  const queued = startQueues.get(target) ?? [];
  startQueues.delete(target);
  for (const { socket, raw } of queued) {
    // Sent to this project; a client that has moved on meant it for this one, not the next.
    if (clients.get(socket) === target) handleClientMessage(socket, raw);
  }
}

/**
 * The agent could not start. A client bound while it started would otherwise sit before a
 * project with no agent, its messages queued for ever: it is told why, and taken back to
 * the server's own project. What it sent meanwhile is dropped.
 */
function abandonStart(target: Workspace, error: unknown): void {
  startQueues.delete(target);
  const message = `Could not start ${path.basename(target.root)}: ${error instanceof Error ? error.message : String(error)}`;
  for (const [socket, bound] of clients) {
    if (bound !== target) continue;
    send(socket, { type: "workspace_error", message });
    if (serverProject.started && serverProject !== target) bindClient(socket, serverProject, "workspace_switched");
  }
}

/** Directory listing for a Settings path picker — directories only, from `/`. */
async function handleBrowseServerDirectory(socket: WebSocket, requestedPath: string, requestId: string): Promise<void> {
  try {
    const listing = await listServerDirectories(requestedPath);
    send(socket, { type: "server_directory", requestId, ...listing });
  } catch (error) {
    send(socket, {
      type: "server_directory_error",
      requestId,
      path: error instanceof ServerDirectoryError ? error.path : requestedPath,
      message: error instanceof ServerDirectoryError ? error.message : `Cannot list "${requestedPath}": ${String(error)}`,
    });
  }
}

/** Declare an OpenAI-compatible endpoint: live for this session, and persisted for the next. */
async function handleDeclareProvider(workspace: Workspace, socket: WebSocket, declaration: ProviderDeclaration): Promise<void> {
  const credentials = workspace.agent.credentials;
  if (!credentials) {
    send(socket, { type: "error", message: new RuntimeUnsupportedError("Declaring a provider", workspace.agent.kind).message });
    return;
  }
  try {
    await credentials.declareProvider(declaration);
  } catch (error) {
    send(socket, { type: "error", message: error instanceof CredentialError ? error.message : String(error) });
    return;
  }
  await adoptUsableModel(workspace, socket);
}

/**
 * Move the live session onto a model that can actually answer, and tell every client.
 *
 * The session itself is fine — it was only pointed at a model with no auth — so this
 * re-points it rather than rebuilding it, and the conversation (empty on a first run,
 * but not necessarily: credentials can also expire mid-session) survives untouched.
 *
 * Which is also why clients get `credentials_changed` and not a snapshot: a snapshot
 * means "this is a different session", and clients answer it by dropping every live
 * extension dialog, notification, status and widget — state this server still holds,
 * and a pending dialog the agent is still waiting on.
 */
async function adoptUsableModel(workspace: Workspace, socket: WebSocket): Promise<void> {
  const announce = () =>
    broadcast(workspace, { type: "credentials_changed", models: availableModels(workspace), model: modelName(workspace), credentials: credentialStatus(workspace) });

  const choices = availableModels(workspace);
  if (choices.length === 0) {
    send(socket, {
      type: "error",
      message: `Credentials stored in ${AGENT_DIR}, but no model is available — check "allowedModels" in your configuration.`,
    });
    announce();
    return;
  }
  const current = workspace.agent.snapshot().model;
  const usable = choices.some((choice) => choice.provider === current?.provider && choice.id === current?.id);
  if (!usable) await workspace.agent.credentials?.adoptModel(choices[0]);
  announce();
}

/** One sign-in per socket, driven by the browser that started it (see loginRelay.ts). */
const loginRelay = new LoginRelay<WebSocket>();

const CREDENTIALS_LOCKED =
  `Credentials are locked on this server ("credentialsLock"): ask whoever runs it, or use "pi-outpost login" there.`;

/** Under `credentialsLock`, refuse a change to the server's credentials, saying why. */
function credentialsRefused(socket: WebSocket): boolean {
  if (!config.credentialsLock) return false;
  send(socket, { type: "error", message: CREDENTIALS_LOCKED });
  return true;
}

/**
 * Sign in to a provider with an account (or run its API-key flow), from the browser.
 *
 * The SDK runs the flow and stores the credential in the agent directory, through the live model
 * runtime — so the agent sees it at once. Every step it shows or asks goes to this socket only.
 */
async function handleStartLogin(workspace: Workspace, socket: WebSocket, flowId: string, provider: string, method: "oauth" | "api_key"): Promise<void> {
  const fail = (message: string) => send(socket, { type: "login_done", flowId, ok: false, message });
  if (config.credentialsLock) return fail(CREDENTIALS_LOCKED);
  const credentials = workspace.agent.credentials;
  if (!credentials) return fail(new RuntimeUnsupportedError("Signing in", workspace.agent.kind).message);
  const outcome = await loginRelay.run(socket, flowId, (message) => send(socket, message), (interaction) =>
    credentials.login(provider, method, interaction),
  );
  if (outcome.ok) await afterCredentialsChanged(workspace, socket, credentials);
}

/** Remove the credential this server stored for a provider. A key from the environment stays. */
async function handleLogoutProvider(workspace: Workspace, socket: WebSocket, provider: string): Promise<void> {
  if (credentialsRefused(socket)) return;
  const credentials = workspace.agent.credentials;
  if (!credentials) {
    send(socket, { type: "error", message: new RuntimeUnsupportedError("Signing out", workspace.agent.kind).message });
    return;
  }
  try {
    await credentials.logout(provider, AbortSignal.timeout(CREDENTIAL_SYNC_TIMEOUT_MS));
  } catch (error) {
    send(socket, { type: "error", message: `Could not sign out of ${provider}: ${error instanceof Error ? error.message : String(error)}` });
    return;
  }
  await afterCredentialsChanged(workspace, socket, credentials);
}

/**
 * After a sign-in or a sign-out: re-read the model catalogs, keep the session on a model that can
 * still answer, and tell every client. With no model left the onboarding screen comes back — that
 * is what the snapshot says, and no error is due: the user removed it.
 */
async function afterCredentialsChanged(workspace: Workspace, socket: WebSocket, credentials: CredentialCapability): Promise<void> {
  try {
    const result = await credentials.refreshModels(AbortSignal.timeout(CREDENTIAL_SYNC_TIMEOUT_MS));
    if (result?.aborted) console.warn(`[pi] the model refresh did not finish within ${CREDENTIAL_SYNC_TIMEOUT_MS / 1000}s`);
  } catch (error) {
    console.warn(`[pi] the model refresh failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (availableModels(workspace).length > 0) {
    await adoptUsableModel(workspace, socket);
    return;
  }
  broadcast(workspace, { type: "credentials_changed", models: availableModels(workspace), model: modelName(workspace), credentials: credentialStatus(workspace) });
}

/** Validate client-supplied attachments; reject anything that isn't a small image. */
function validImages(images: unknown): WireImage[] | undefined {
  if (images === undefined) return undefined;
  if (!Array.isArray(images) || images.length > MAX_IMAGES) return undefined;
  const valid: WireImage[] = [];
  for (const image of images) {
    const { data, mimeType } = (image ?? {}) as Partial<WireImage>;
    if (typeof data !== "string" || data.length === 0 || data.length > MAX_IMAGE_BYTES) return undefined;
    if (typeof mimeType !== "string" || !mimeType.startsWith("image/")) return undefined;
    valid.push({ data, mimeType });
  }
  return valid;
}

/**
 * Makes an `@`-mentioned path unambiguous before the model ever reads it.
 *
 * The composer sends `@ui/src/App.tsx` — a path relative to the browser root,
 * which is also the agent's own sandbox root. That should be enough, but the
 * model resolves it itself (there is no structured wire field for a mention,
 * just text it reads and acts on), and a bash tool call earlier in the turn
 * can leave it assuming a different current directory. An absolute path has
 * no "relative to what" left to get wrong.
 *
 * Left untouched, not failed, when a mention doesn't resolve — a name that
 * isn't a real path (an email-shaped "@work.md" typo, `@someone` in prose) is
 * exactly as informative to the model as it always was; this only removes
 * ambiguity from a mention that already named something real.
 *
 * `resolveConfined` alone is not enough to decide that: it resolves the
 * existing prefix of a path and is deliberately fine with a nonexistent tail
 * (a save destination isn't there yet either), so on its own it would turn
 * "@someone" into a confident-looking absolute path under the root for a file
 * that was never there — worse than leaving it alone, since it now reads as
 * resolved. `fs.stat` is the one extra check that keeps this to mentions of
 * something that actually exists.
 */
async function absolutizeMentions(workspace: Workspace, text: string): Promise<string> {
  return rewriteMentionedPaths(text, async (relPath) => {
    try {
      const absolute = await resolveConfined(workspace.browserRoot, relPath);
      await fs.stat(absolute);
      return absolute;
    } catch {
      return undefined;
    }
  });
}

/**
 * Which shell a command typed with `!` runs in: the terminal's settings decide, since a typed command
 * is the user's own hand, as the terminal is. The terminal off: the agent's shell only. On and
 * unconfined: the local shell the terminal opens here — PowerShell on Windows (terminalShellFor). Confined by `terminal.sandbox`: through that
 * runner — and while the runner is being checked, or when it cannot confine, nothing (a string: why).
 */
function userShellChoice(workspace: Workspace): UserShellChoice | string {
  if (!config.terminal?.enabled) return { kind: "agent" };
  if (!config.terminal.sandbox) {
    const operations = localShellOperations(terminalShellFor(process.platform, config.terminal.shell));
    return { kind: "local", ...(operations ? { operations } : {}) };
  }
  const unavailable = terminalUnavailableReason();
  if (unavailable) return unavailable;
  const confine = terminalConfinement(workspace);
  // Never a looser shell than the runner: no confinement to run through means no command.
  return confine ? { kind: "operations", operations: terminalCommandOperations(confine) } : "the terminal's sandbox runner cannot confine this project";
}

/**
 * Whether a command typed with `!` can run in this session, as the page is told (`userShell`): the
 * runtime runs typed commands, and the shell they would run in exists. The RPC runtime runs only the
 * unconfined terminal's, through the child's own `bash`.
 */
function userShellAvailable(workspace: Workspace): boolean {
  const agent = workspace.agent;
  if (!agent.runUserBash) return false;
  const choice = userShellChoice(workspace);
  if (typeof choice === "string") return false;
  if (choice.kind === "agent") return agent.snapshot().userShell === true;
  return agent.kind !== "rpc" || choice.kind === "local";
}

/** The command typed with `!` each workspace is running, as far as it has written: for a page that connects mid-run. */
const runningUserBash = new WeakMap<Workspace, { id: string; command: string; output: string; excludeFromContext?: boolean }>();

/** The longest command a page may send to be typed with `!`: a command, not a script pasted whole. */
const MAX_USER_BASH_LENGTH = 64 * 1024;

/**
 * Run a command the user typed with `!` (or `!!`) in the session's shell, telling every page of
 * the workspace as it starts, as it writes and as it ends. A command that cannot run here is
 * answered to the page that sent it alone, as an error and as the card it would have been.
 */
async function runUserBash(workspace: Workspace, socket: WebSocket, command: string, excludeFromContext: boolean): Promise<void> {
  const id = randomUUID();
  const agent = workspace.agent;
  // Shown as the card the command would have been, so the command and why it did not run stay together.
  const refused = (message: string) => {
    send(socket, { type: "user_bash_end", id, item: { kind: "bash", command, output: "", error: message, ...(excludeFromContext ? { excludeFromContext } : {}) } });
  };
  if (!agent.runUserBash) {
    refused(new RuntimeUnsupportedError("Running a command typed with !", agent.kind).message);
    return;
  }
  const shell = userShellChoice(workspace);
  if (typeof shell === "string") {
    refused(`A command typed with ! runs as the terminal does, and the terminal cannot open: ${shell}`);
    return;
  }
  // Refused before the start is told to anyone, so only the page that asked hears about it.
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    runningUserBash.set(workspace, { id, command, output: "", ...(excludeFromContext ? { excludeFromContext } : {}) });
    broadcast(workspace, { type: "user_bash_start", id, command, excludeFromContext });
  };
  try {
    const result = await agent.runUserBash(command, {
      excludeFromContext,
      shell,
      onStart: start,
      onOutput: (delta) => {
        start();
        const running = runningUserBash.get(workspace);
        // The tail only, as a page keeps it: a page connecting late needs to see it is running, not all of it.
        if (running?.id === id) running.output = (running.output + delta).slice(-64 * 1024);
        broadcast(workspace, { type: "user_bash_output", id, delta });
      },
    });
    start();
    broadcast(workspace, { type: "user_bash_end", id, item: bashExecutionToItem({ ...result, command, excludeFromContext }) });
    // Its output may be the first thing there is to compact.
    const usage = contextUsage(workspace);
    if (usage) broadcast(workspace, { type: "context_usage", usage });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof UserShellRefusedError) {
      refused(message);
      return;
    }
    // It started and failed (the shell could not be launched, the sandbox refused it): every page
    // that saw it start sees how it ended. pi records nothing for it.
    start();
    broadcast(workspace, { type: "user_bash_end", id, item: { kind: "bash", command, output: "", error: message, ...(excludeFromContext ? { excludeFromContext } : {}) } });
  } finally {
    if (runningUserBash.get(workspace)?.id === id) runningUserBash.delete(workspace);
  }
}

async function handlePrompt(workspace: Workspace, text: string, images?: WireImage[]): Promise<void> {
  // Claimed before the first await, so prompts reach the agent in the order they arrived:
  // claimed after the preparation below, a prompt naming a file — whose mentions take a
  // stat each — was overtaken by a plain one sent right behind it. Held until the runtime
  // has answered, not until the turn ends, so that a prompt sent during a turn does not
  // land in the middle of an edit's take-back and re-queue either.
  const locked = lockQueue(workspace);
  let attempt: PromptAttempt;
  const release = await locked;
  try {
    // The last word before a turn: whatever path put the session on a model, none runs on
    // one the deployment excluded.
    if (!(await keepToAllowedModel(workspace))) {
      broadcast(workspace, { type: "error", message: `No model allowed by "allowedModels" can answer — check its credentials` });
      return;
    }
    const source = await promptSource(workspace, text, images);
    attempt = promptOnce(workspace, source);
    await attempt.accepted;
  } finally {
    release();
  }
  // The entries and tree are announced when the turn settles, not here: an RPC
  // prompt resolves at *acceptance* (that is Pi's contract — a failure after
  // acceptance reports through the event stream, never as a second result), so
  // reading the conversation at this point would read it before the turn ran.
  await attempt.done;
}

/**
 * What a prompt is, before it is sent: the text the user typed (and sees), the text the
 * agent gets — mentions made absolute — and the document tools that text publishes.
 */
async function promptSource(workspace: Workspace, text: string, images?: WireImage[]): Promise<QueuedPromptSource & { published: string[] }> {
  const promptText = await absolutizeMentions(workspace, text);
  // Read now: a registry edited by hand since the last turn lists different files.
  workspace.projectModelFiles = await projectModelFiles(workspace.root);
  reassertOnDemandTools(workspace);
  // Before the turn, not after: a tool published once the request is on its way is a
  // tool the model could not call. The composer references an attached document by
  // path, so the text naming a document is the same event as one arriving.
  const published = publishDocumentTools(workspace, promptText);
  return { text, promptText, ...(images?.length ? { images } : {}), published };
}

interface PromptAttempt {
  /** Settles once the runtime has accepted or refused the prompt — never rejects. */
  accepted: Promise<void>;
  /** The runtime's own promise: for the embedded runtime, the whole turn. */
  done: Promise<void>;
}

/**
 * Send one prompt. Its user bubble is echoed once accepted — and only if it was not
 * queued: a queued prompt joins the conversation when the agent receives it, and waits
 * in the queue until then (see `queuedPrompts.ts`).
 */
function promptOnce(workspace: Workspace, source: QueuedPromptSource & { published?: string[] }): PromptAttempt {
  const expectation = workspace.queuedPrompts.expect(source);
  let answered!: () => void;
  const accepted = new Promise<void>((resolve) => {
    answered = resolve;
  });
  const done = workspace.agent.prompt(source.promptText, {
    ...(source.images?.length ? { images: source.images } : {}),
    onAccepted: (ok, disposition) => {
      const queued = ok && disposition === "queued";
      workspace.queuedPrompts.settle(expectation, queued);
      // The *original* text, not promptText: the absolute path is for the model, never
      // for what the user sees — see historyToItems for the reload side of the same rule.
      // A prompt an extension command handled is neither saved nor run: echoing it would
      // show a bubble that is gone on reload, and for `/btw` the question as if the agent
      // had been asked it.
      if (ok && disposition !== "handled" && !queued) broadcastUser(workspace, source);
      // A refused or handled prompt runs no turn, so nothing would ever age these out.
      if ((!ok || disposition === "handled") && source.published) unpublishDocumentTools(workspace, source.published);
      answered();
    },
  });
  done.then(answered, () => {
    workspace.queuedPrompts.settle(expectation, false);
    answered();
  });
  return { accepted, done };
}

function broadcastUser(workspace: Workspace, source: QueuedPromptSource): void {
  broadcast(workspace, { type: "user", text: source.text, ...(source.images?.length ? { images: source.images } : {}) });
}

/** Whether this workspace's runtime can take its queue back, which editing needs. */
function canRewriteQueue(workspace: Workspace): boolean {
  const agent = workspace.agent;
  return typeof agent.clearQueue === "function" && typeof agent.queueMessage === "function" && agent.canClearQueue === true;
}

function queueView(workspace: Workspace): QueuedPrompt[] {
  return workspace.queuedPrompts.view(canRewriteQueue(workspace));
}

function broadcastQueue(workspace: Workspace): void {
  broadcast(workspace, { type: "queue", prompts: queueView(workspace) });
}

/** Wait for the workspace's queue to be free; the result releases it. */
async function lockQueue(workspace: Workspace): Promise<() => void> {
  const previous = workspace.queueLock;
  let release!: () => void;
  workspace.queueLock = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  return release;
}

const QUEUED_PROMPT_DELIVERED = "The agent has already received that message — it can no longer be changed";

/** Resolve once the runtime reports no turn running, or after `timeoutMs`; says which. */
async function waitUntilIdle(workspace: Workspace, timeoutMs = 15_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (workspace.agent.snapshot().isStreaming) {
    if (Date.now() > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return true;
}

/**
 * Take pi's whole queue back, reporting what it had already delivered. The tracker reads no
 * queue report meanwhile, so the take-back's empty queue is not a delivery. The caller holds the
 * queue lock and queues `kept` again, or sends it.
 */
async function takeQueueBack(workspace: Workspace): Promise<QueuedEntry[]> {
  const tracker = workspace.queuedPrompts;
  tracker.suspend();
  let returned: { steering: string[]; followUp: string[] };
  try {
    returned = await workspace.agent.clearQueue!.call(workspace.agent);
  } catch (error) {
    tracker.resume();
    throw error;
  }
  const { delivered, kept } = tracker.takeBack(returned);
  for (const entry of delivered) if (entry.source) broadcastUser(workspace, entry.source);
  return kept;
}

/** Queue entries again, in order, under their ids — after a take-back that sends none of them. */
async function requeue(workspace: Workspace, socket: WebSocket | undefined, entries: QueuedEntry[]): Promise<void> {
  const tracker = workspace.queuedPrompts;
  for (const entry of entries) {
    const source = entry.source ?? { text: entry.piText, promptText: entry.piText };
    const expectation = tracker.expect(source, { kind: entry.kind, id: entry.id });
    try {
      tracker.settle(expectation, (await workspace.agent.queueMessage!.call(workspace.agent, source.promptText, source.images, entry.kind)) === "queued");
    } catch (error) {
      tracker.settle(expectation, false);
      const message = `A queued message could not be queued again: ${error instanceof Error ? error.message : String(error)}`;
      if (socket) send(socket, { type: "error", message });
      else broadcast(workspace, { type: "error", message });
    }
  }
  broadcastQueue(workspace);
}

/** Stop the running turn and wait for its end: the runtime's `agent_end`, then no turn running. */
async function stopTurn(workspace: Workspace, timeoutMs = 15_000): Promise<boolean> {
  const ended = new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      unsubscribe();
      resolve(false);
    }, timeoutMs);
    const unsubscribe = workspace.agent.subscribe((event) => {
      if (event.type !== "agent_end") return;
      clearTimeout(timer);
      unsubscribe();
      resolve(true);
    });
  });
  await workspace.agent.abort();
  return (await ended) && (await waitUntilIdle(workspace, timeoutMs));
}

/**
 * The Stop button. With prompts waiting that the server can rewrite, they are taken back first
 * and queued again once the turn has ended, so they stay pending — a turn stopped during a tool
 * would otherwise read them as its step ends and swallow them into the request it aborts.
 *
 * The queue lock is waited for briefly only: a prompt waiting for the extensions to bind holds
 * it, and only this abort releases that prompt. Past the wait, a plain stop.
 */
async function abortTurn(workspace: Workspace): Promise<void> {
  const keepQueue = workspace.agent.snapshot().isStreaming && workspace.queuedPrompts.size > 0 && canRewriteQueue(workspace) && !workspace.queuedPrompts.hasForeign;
  if (!keepQueue) {
    await workspace.agent.abort();
    return;
  }
  const locking = lockQueue(workspace);
  const release = await Promise.race([locking, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 1_000))]);
  if (!release) {
    void locking.then((late) => late());
    await workspace.agent.abort();
    return;
  }
  try {
    if (workspace.queuedPrompts.size === 0 || !workspace.agent.snapshot().isStreaming) {
      await workspace.agent.abort();
      return;
    }
    let taken: QueuedEntry[];
    try {
      taken = await takeQueueBack(workspace);
    } catch (error) {
      // The queue could not be kept aside, and it is still where it was. Stop is still
      // Stop: a turn left running because the queue could not be saved is the worse loss.
      broadcast(workspace, { type: "error", message: `The queued messages could not be kept pending: ${error instanceof Error ? error.message : String(error)}` });
      await workspace.agent.abort();
      return;
    }
    await stopTurn(workspace);
    await requeue(workspace, undefined, taken);
  } finally {
    release();
  }
}

/**
 * Send every queued prompt now, as the first request of a new turn — what the user would
 * otherwise get by stopping and typing something, without the typing.
 *
 * A running turn is stopped first: pi then keeps its queue, and the step in progress is
 * dropped (its partial reply is never replayed to the model; a running tool is killed),
 * while completed steps stay. The queue is then taken back; all but the first prompt are
 * queued again as steers and the first is sent as a prompt — pi polls the steering queue as
 * a run starts, so they all go out together, in order, in its first request.
 */
async function sendQueueNow(workspace: Workspace, socket: WebSocket): Promise<void> {
  const refuse = (message: string): void => send(socket, { type: "queued_prompt_refused", message });
  const release = await lockQueue(workspace);
  try {
    const tracker = workspace.queuedPrompts;
    const { clearQueue, queueMessage } = workspace.agent;
    if (!clearQueue || !queueMessage || !canRewriteQueue(workspace)) {
      refuse(new RuntimeUnsupportedError("Sending queued messages now", workspace.agent.kind).message);
      return;
    }
    if (tracker.size === 0) return;
    if (tracker.hasForeign) {
      refuse("The queue also holds a message an extension queued; it cannot be rewritten");
      return;
    }
    if (workspace.replacingSession) {
      refuse("Session change already in progress");
      return;
    }
    // Taken back before the turn is stopped, not after: a turn stopped during a tool reads
    // the steering queue as its step ends, and would swallow the queue into a request it
    // then aborts — shown as sent, never seen by the model.
    let taken: QueuedEntry[];
    try {
      taken = await takeQueueBack(workspace);
    } catch (error) {
      refuse(`The queue could not be sent: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    if (workspace.agent.snapshot().isStreaming && !(await stopTurn(workspace))) {
      await requeue(workspace, socket, taken);
      refuse("The running turn did not stop; the queued messages were left as they were");
      return;
    }
    const kept = taken;
    const [first, ...rest] = kept;
    if (!first) {
      broadcastQueue(workspace);
      return;
    }
    for (const entry of rest) {
      const source = entry.source ?? { text: entry.piText, promptText: entry.piText };
      const expectation = tracker.expect(source, { kind: entry.kind, id: entry.id });
      try {
        tracker.settle(expectation, (await queueMessage.call(workspace.agent, source.promptText, source.images, entry.kind)) === "queued");
      } catch (error) {
        tracker.settle(expectation, false);
        send(socket, { type: "error", message: `A queued message could not be sent: ${error instanceof Error ? error.message : String(error)}` });
      }
    }
    // The first starts the turn, and takes the rest along in the same request.
    const attempt = promptOnce(workspace, first.source ?? { text: first.piText, promptText: first.piText });
    attempt.done.catch(reportError);
    await attempt.accepted;
    broadcastQueue(workspace);
  } finally {
    release();
  }
}

/**
 * Edit (`text`) or remove (`text` undefined) a prompt waiting in the agent's queue.
 *
 * pi can only give its whole queue back, so this takes everything back and queues it
 * again in order, the edited prompt in its place or the removed one left out. What pi
 * did not give back, it had delivered just before: that goes into the conversation, and
 * if it was the prompt being changed, the change is refused and the edit offered back.
 */
async function changeQueuedPrompt(workspace: Workspace, socket: WebSocket, id: string, text: string | undefined): Promise<void> {
  const refuse = (message: string): void => {
    send(socket, { type: "queued_prompt_refused", message, ...(text !== undefined ? { text } : {}) });
  };
  const release = await lockQueue(workspace);
  try {
    const tracker = workspace.queuedPrompts;
    const target = tracker.find(id);
    const { clearQueue, queueMessage } = workspace.agent;
    if (!clearQueue || !queueMessage || !canRewriteQueue(workspace)) {
      refuse(new RuntimeUnsupportedError("Changing a queued message", workspace.agent.kind).message);
      return;
    }
    if (!target?.source) {
      // Not "received": it may as well have been removed, here or by another client.
      refuse(target ? "That message was queued by an extension and cannot be changed" : "That message is no longer in the queue");
      return;
    }
    if (tracker.hasForeign) {
      refuse("The queue also holds a message an extension queued; it cannot be rewritten");
      return;
    }
    if (workspace.replacingSession) {
      refuse("Session change already in progress");
      return;
    }
    // Prepared before the take-back, to keep the window in which the queue is empty short.
    let edited: (QueuedPromptSource & { published: string[] }) | undefined;
    if (text !== undefined) {
      const trimmed = text.trim();
      if (!trimmed) {
        refuse("A queued message cannot be empty — remove it instead");
        return;
      }
      edited = await promptSource(workspace, trimmed, target.source.images);
    }

    tracker.suspend();
    let returned: { steering: string[]; followUp: string[] };
    try {
      returned = await clearQueue.call(workspace.agent);
    } catch (error) {
      tracker.resume();
      if (edited) unpublishDocumentTools(workspace, edited.published);
      refuse(`The queue could not be changed: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    const { delivered, kept } = tracker.takeBack(returned);
    for (const entry of delivered) if (entry.source) broadcastUser(workspace, entry.source);
    if (!kept.some((entry) => entry.id === id)) {
      if (edited) unpublishDocumentTools(workspace, edited.published);
      refuse(QUEUED_PROMPT_DELIVERED);
    }
    // Queued, not prompted: `steer`/`follow_up` queue whether or not a turn runs, so an
    // edit made after an abort, or as the turn ended, never starts one. What waits in the
    // queue then goes with the next prompt, as pi does with anything left queued.
    for (const entry of kept) {
      const isTarget = entry.id === id;
      const source = isTarget ? edited : (entry.source ?? { text: entry.piText, promptText: entry.piText });
      if (!source) continue; // the one being removed
      // Same id: a client with another queued prompt open in its editor still names it.
      const expectation = tracker.expect(source, { kind: entry.kind, id: entry.id });
      try {
        const disposition = await queueMessage.call(workspace.agent, source.promptText, source.images, entry.kind);
        tracker.settle(expectation, disposition === "queued");
      } catch (error) {
        tracker.settle(expectation, false);
        const reason = error instanceof Error ? error.message : String(error);
        if (isTarget) {
          if (edited) unpublishDocumentTools(workspace, edited.published);
          refuse(`The edited message could not be queued: ${reason}`);
        } else {
          send(socket, { type: "error", message: `A queued message could not be queued again: ${reason}` });
        }
      }
    }
    // The take-back's empty queue was not read; whatever the re-queue left is the list.
    broadcastQueue(workspace);
  } finally {
    release();
  }
}

/**
 * Re-send a past user message with edited text: rewind to just before it, then
 * prompt again. The new answer becomes a sibling branch — the original exchange
 * stays reachable in the tree (that's the whole point of editing here).
 */
async function editPrompt(workspace: Workspace, socket: WebSocket, entryId: string, text: string, images?: WireImage[]): Promise<void> {
  const navigate = workspace.agent.navigateTree;
  if (!navigate) {
    // Editing rewinds the leaf to just before a past message. Pi RPC forks and
    // clones but does not move the leaf, so there is no equivalent to offer.
    send(socket, { type: "error", message: new RuntimeUnsupportedError("Editing a past message", workspace.agent.kind).message });
    return;
  }
  if (workspace.agent.snapshot().isStreaming) {
    send(socket, { type: "error", message: "Cannot edit a message while the agent is running" });
    return;
  }
  if (!isUserMessageEntry(workspace, entryId)) {
    send(socket, { type: "error", message: "Unknown message" });
    return;
  }
  if (workspace.replacingSession) {
    send(socket, { type: "error", message: "Session change already in progress" });
    return;
  }
  workspace.replacingSession = true;
  try {
    const { cancelled } = await navigate.call(workspace.agent, entryId);
    // The rewind is in flight until the prompt is sent: held open for the tests that race it.
    await settleForTests();
    if (cancelled) {
      // An extension vetoed the rewind — say so: the client already dropped the draft
      send(socket, { type: "error", message: "Edit cancelled — the conversation was not rewound" });
      return;
    }
    reassertOnDemandTools(workspace);
    broadcast(workspace, { type: "session_replaced", ...snapshot(workspace) });
  } finally {
    workspace.replacingSession = false;
  }
  await handlePrompt(workspace, text, images);
}

/**
 * Session paths come from clients: only accept ones SessionManager.list
 * returns for this cwd (authoritative allowlist — no path traversal, and no
 * reading/persisting to attacker-chosen files via switch_session).
 *
 * `readSessionList` answers what SessionManager.list answers, reading again only the files
 * that changed — and the directory every time, so a file deleted since is not accepted.
 */
async function isKnownSessionPath(workspace: Workspace, path: string): Promise<boolean> {
  const sessions = await readSessionList(workspace.settings.cwd, SESSION_DIR);
  return sessions.some((info) => info.path === path);
}

/** Delete a saved session file (allowlisted path, never the live one). */
async function deleteSession(workspace: Workspace, socket: WebSocket, path: string): Promise<void> {
  const live = liveSessionMatch(workspace, path);
  if (live === "live") {
    send(socket, { type: "error", message: "Cannot delete the active session" });
    return;
  }
  if (live === "unknown") {
    send(socket, { type: "error", message: `${UNKNOWN_LIVE_SESSION} — deleting it could remove the running conversation` });
    return;
  }
  const holder = liveElsewhere(workspace, path);
  if (holder) {
    send(socket, { type: "error", message: `Cannot delete a conversation open in ${workspaceTitle(holder)}` });
    return;
  }
  if (!(await isKnownSessionPath(workspace, path))) {
    send(socket, { type: "error", message: "Unknown session" });
    return;
  }
  await fs.unlink(path);
  await deleteWorkPlan(path);
  invalidateSessionScan(workspace);
  await listSessions(workspace, socket);
}

async function switchSession(workspace: Workspace, socket: WebSocket, path: string): Promise<void> {
  if (!(await isKnownSessionPath(workspace, path))) {
    send(socket, { type: "error", message: "Unknown session" });
    return;
  }
  // Two runtimes appending to one file would interleave two conversations in it.
  const holder = liveElsewhere(workspace, path);
  if (holder) {
    send(socket, { type: "error", message: `This conversation is open in ${workspaceTitle(holder)} — switch there to continue it` });
    return;
  }
  await replaceSessionSaying(workspace, socket, "the switch", () => workspace.agent.switchSession(path));
}

/**
 * A replacement the page asked for and is waiting on. One that an extension vetoes
 * changes nothing and so sends no snapshot: say so, or the page waits forever.
 */
async function replaceSessionSaying(
  workspace: Workspace,
  socket: WebSocket,
  what: string,
  action: () => Promise<{ cancelled: boolean }>,
): Promise<void> {
  let cancelled = false;
  await replaceSession(workspace, socket, async () => {
    const result = await action();
    cancelled = result.cancelled;
    return result;
  });
  if (cancelled) send(socket, { type: "error", message: `An extension kept the current session: ${what} was cancelled` });
}

const SESSION_LIST_LIMIT = 50;
/**
 * Listing stats every session file even when none changed (`readSessionList` rereads
 * only those that did), and the session search fires one per (debounced) keystroke.
 * Reuse the scan for a moment: a session the user is typing about does not change
 * between two keystrokes.
 */
const SESSION_SCAN_TTL_MS = 1000;
/**
 * Keyed by project root, not one cache for the server: a shared entry would answer
 * project B's listing with project A's sessions — their paths, their names and
 * their search snippets — for as long as the entry stays warm.
 */
const sessionScans = new Map<string, { at: number; sessions: SessionInfo[] }>();

async function scanSessions(workspace: Workspace, ): Promise<SessionInfo[]> {
  const cached = sessionScans.get(workspace.root);
  if (cached && Date.now() - cached.at < SESSION_SCAN_TTL_MS) return cached.sessions;
  const sessions = await readSessionList(workspace.settings.cwd, SESSION_DIR);
  sessionScans.set(workspace.root, { at: Date.now(), sessions });
  return sessions;
}

/** Anything that writes to a session file (rename, title, delete) must drop the scan. */
function invalidateSessionScan(workspace: Workspace): void {
  sessionScans.delete(workspace.root);
}

async function sessionList(workspace: Workspace, ): Promise<SessionSummary[]> {
  const sessions = await scanSessions(workspace);
  return [...sessions]
    .sort((a, b) => b.modified.getTime() - a.modified.getTime())
    .slice(0, SESSION_LIST_LIMIT)
    .map((info) => {
      const holder = liveElsewhere(workspace, info.path);
      return holder ? { ...toSummary(info), liveIn: workspaceTitle(holder) } : toSummary(info);
    });
}

/**
 * The other session of this project in which a conversation is live, if any.
 *
 * Side sessions share their project's session store, so a conversation can be opened
 * from several of them; only one runtime may append to its file at a time. A runtime
 * that does not report its file cannot be matched, and is not claimed to hold one.
 */
function liveElsewhere(workspace: Workspace, candidate: string): Workspace | undefined {
  const wanted = path.resolve(candidate);
  return workspaces.sessionsOf(workspace.root).find((other) => {
    if (other === workspace || !other.started) return false;
    const live = other.agent.snapshot().sessionFile;
    return live !== undefined && path.resolve(live) === wanted;
  });
}

/**
 * Bring each side session's label in line with its conversation's name.
 *
 * The selector is built synchronously and the name lives in the session file, so the
 * label is refreshed here — after a conversation is named, renamed or replaced —
 * rather than read at announcement time. Announces only when a label changed.
 */
async function refreshSideLabels(root: string): Promise<void> {
  const sides = workspaces.sessionsOf(root).filter((open) => open.isSide && open.started);
  if (sides.length === 0) return;
  const saved = await scanSessions(sides[0]);
  let changed = false;
  for (const side of sides) {
    const live = side.agent.snapshot().sessionFile;
    const name = live === undefined ? undefined : saved.find((info) => path.resolve(info.path) === path.resolve(live))?.name;
    const label = name?.trim() || undefined;
    if (label === side.sideLabel) continue;
    side.sideLabel = label;
    changed = true;
  }
  if (changed) announceWorkspaceActivity();
}

async function listSessions(workspace: Workspace, socket: WebSocket): Promise<void> {
  send(socket, { type: "sessions", sessions: await sessionList(workspace) });
}

/**
 * A name change is visible to everyone watching the project: all its sessions share
 * one history. Each gets its own list, since what is live elsewhere depends on where
 * one stands.
 */
async function broadcastSessions(workspace: Workspace): Promise<void> {
  await refreshSideLabels(workspace.root);
  for (const open of workspaces.sessionsOf(workspace.root)) {
    broadcast(open, { type: "sessions", sessions: await sessionList(open) });
  }
}

/**
 * Set (or clear, with an empty name) a session's display name. Any saved session
 * can be renamed, not just the live one — but the path comes from a client, so it
 * goes through the same allowlist as switch/delete: no writing to arbitrary files.
 */
async function renameSession(workspace: Workspace, socket: WebSocket, path: string, rawName: string): Promise<void> {
  if (!(await isKnownSessionPath(workspace, path))) {
    send(socket, { type: "error", message: "Unknown session" });
    return;
  }
  const name = sanitizeName(rawName);
  const live = liveSessionMatch(workspace, path);
  if (live === "unknown") {
    send(socket, { type: "error", message: `${UNKNOWN_LIVE_SESSION} — renaming could corrupt the running conversation` });
    return;
  }
  // Live in another session of the project: that session's runtime is the one
  // writing the file, so the name goes through it, for the same reason as below.
  const holder = live === "live" ? undefined : liveElsewhere(workspace, path);
  if (live === "live") {
    // Through the live runtime, so the running session and its file agree. A second
    // SessionManager over the live file would be a disaster: opening one can rewrite
    // the file wholesale (version migration), racing the live appends.
    await workspace.agent.setSessionName(name);
  } else if (holder) {
    await holder.agent.setSessionName(name);
  } else {
    SessionManager.open(path, SESSION_DIR, workspace.settings.cwd).appendSessionInfo(name);
  }
  invalidateSessionScan(workspace);
  await broadcastSessions(workspace);
}

/**
 * Is this path the session the agent is running right now?
 *
 * Three answers, not two. Standard Pi reports `sessionFile` in its state, but a
 * fork may not, and `--no-session` means there is no file at all — and the old
 * two-valued version read "we don't know" as "not the live one". That is the wrong
 * way to be wrong: `deleteSession` would unlink the file the agent is appending to,
 * and `renameSession` would take the `SessionManager.open()` branch over it, which
 * can rewrite the file wholesale while the agent writes to it.
 *
 * Both sides are resolved: they come from different normalizers.
 */
function liveSessionMatch(workspace: Workspace, candidate: string): "live" | "not-live" | "unknown" {
  const live = workspace.agent.snapshot().sessionFile;
  if (live === undefined) return "unknown";
  return path.resolve(candidate) === path.resolve(live) ? "live" : "not-live";
}

/** The refusal for a runtime that will not say which file it is writing to. */
const UNKNOWN_LIVE_SESSION = "The agent runtime does not report which session file it is using, so this cannot be done safely";

/** Match against the name, the first message and the whole transcript (server-side — see sessions.ts). */
/** What the history conversion needs from the project whose conversation it is. */
function historyContext(workspace: Workspace): HistoryContext {
  return { browserRoot: workspace.browserRoot, renderer: workspace.renderer };
}

/**
 * Hand one reader the conversation before what they hold.
 *
 * Answered to the asking socket alone: how far back somebody has read is not session
 * state, and a second client watching the same project has not asked for anything.
 */
function handleHistoryBefore(
  workspace: Workspace,
  socket: WebSocket,
  sessionId: string,
  have: number,
  count: number,
  requestId: string,
): void {
  const live = workspace.agent.snapshot().sessionId;
  if (sessionId !== live) {
    // The session moved while the request was in flight. Refusing is the whole point:
    // the items this workspace could serve now belong to a different conversation, and
    // the client has already been sent the snapshot that replaced its transcript.
    send(socket, {
      type: "history_unavailable",
      requestId,
      kind: "stale",
      reason: "the session changed while the request was in flight",
    });
    return;
  }
  try {
    const { items, remaining } = historyWindow(workspace.agent, historyContext(workspace), have, count);
    send(socket, { type: "history_items", requestId, items, remaining });
  } catch (error) {
    if (error instanceof HistoryUnavailableError) {
      send(socket, { type: "history_unavailable", requestId, kind: "unsupported", reason: error.message });
      return;
    }
    throw error;
  }
}

async function handleSearchSessions(workspace: Workspace, socket: WebSocket, query: string, requestId: string): Promise<void> {
  send(socket, {
    type: "session_search_results",
    requestId,
    query,
    sessions: searchSessions(await scanSessions(workspace), query, SESSION_LIST_LIMIT),
  });
}

// --- Automatic session naming ------------------------------------------------------

const TITLE_TIMEOUT_MS = 30_000;

/** Session files with a title request in flight — keyed, not global: two sessions can be named in parallel. */
const namingSessions = new Set<string>();

/**
 * Title a session from its first exchange, once, after the turn has landed — the
 * session menu should list topics, not opening lines. Best-effort on purpose: a
 * failing model (or no credentials) leaves the session unnamed, the UI falls back
 * to the first message, and no error ever reaches the client.
 *
 * "Once" means once *ever*, and the signal is the `session_info` entry rather than
 * the name: a user who clears a name reads back as unnamed, and re-titling what
 * they just erased on their next turn would be the opposite of helpful.
 */
async function maybeNameSession(workspace: Workspace, ): Promise<void> {
  // Titling needs one direct model call with the session's own credentials. Only the
  // embedded runtime can make it; under RPC the session keeps the UI's fallback (its
  // first message) unless the user renames it by hand.
  const titles = workspace.agent.titles;
  if (!titles) return;
  const file = workspace.agent.snapshot().sessionFile;
  if (file === undefined || namingSessions.has(file)) return;
  if (hasBeenNamed(workspace.agent.entries() as never)) return;
  const exchange = firstExchange(workspace.agent.contextEntries() as never);
  if (!exchange) return;
  namingSessions.add(file);
  try {
    const title = await titles.generateTitle(exchange, AbortSignal.timeout(TITLE_TIMEOUT_MS));
    if (!title) return;
    // While the model answered, the session may have been named by hand — or replaced.
    // `workspace.replacingSession` covers the window where the old session is already disposed
    // but the runtime still reports it: writing there would emit into a torn-down
    // extension runner.
    if (workspace.replacingSession || workspace.agent.snapshot().sessionFile !== file) return;
    if (hasBeenNamed(workspace.agent.entries() as never)) return;
    await workspace.agent.setSessionName(title);
    invalidateSessionScan(workspace);
    await broadcastSessions(workspace);
  } catch (error) {
    console.warn(`[pi] session title failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    namingSessions.delete(file);
  }
}

function reportError(error: unknown): void {
  // A TLS-inspecting proxy surfaces as a bare "fetch failed", with the real cause
  // nested in `cause` — say what broke and how to fix it, rather than leaving the
  // user to guess that their employer's proxy is in the way.
  const message = tlsHint(error) ?? (error instanceof Error ? error.message : String(error));
  // Server-wide: this reports failures that have no project of their own (a config
  // write, a shutdown), and announcing one into a single project's conversation
  // would put it in front of whoever happens to be looking at that project.
  broadcastServerWide({ type: "error", message });
}

// --- Fork / tree navigation -------------------------------------------------------

/**
 * Collapse the raw session tree (every entry is a node: assistant messages,
 * tool results, model changes…) down to user-message nodes only, so the UI
 * shows "the points you can return to". A node is `onPath` when the current
 * leaf lives in its subtree, i.e. it is on the active branch.
 */
function buildTree(workspace: Workspace, ): TreeNode[] {
  const { roots, leafId } = workspace.agent.tree();

  function subtreeHasLeaf(node: RuntimeTreeNode): boolean {
    return node.entry.id === leafId || node.children.some(subtreeHasLeaf);
  }

  function isUserNode(node: RuntimeTreeNode): boolean {
    return node.entry.type === "message" && node.entry.message?.role === "user";
  }

  /**
   * End of this turn's reply: descend through the entries answering the message
   * (assistant text, tool results…) and stop at the next user turn. Navigating
   * there restores the exchange in full — navigating to the user message itself
   * rewinds to *before* it (the SDK hands the text back as editor prefill and
   * the reply disappears from the transcript).
   *
   * Only a non-user `message` entry is a valid tip: the SDK treats custom_message
   * targets exactly like user messages (leaf = parent, content → editor prefill),
   * so stopping on one would rewind a step short and paste an extension's internal
   * message into the composer. Undefined when the turn has no reply yet, or when
   * the replies fork (ambiguous — the user node stays the safe fallback).
   */
  function replyTip(node: RuntimeTreeNode): string | undefined {
    let current = node;
    let tip: RuntimeTreeNode | undefined;
    for (;;) {
      const replies = current.children.filter((child) => !isUserNode(child));
      if (replies.length !== 1) break;
      current = replies[0];
      if (current.entry.type === "message") tip = current;
    }
    return tip?.entry.id;
  }

  function collapse(node: RuntimeTreeNode): TreeNode[] {
    const childNodes = node.children.flatMap(collapse);
    if (isUserNode(node)) {
      const text = contentText(node.entry.message!.content as never).split("\n")[0].slice(0, 100);
      const tipId = replyTip(node);
      return [
        {
          entryId: node.entry.id,
          ...(tipId ? { tipId } : {}),
          text,
          onPath: subtreeHasLeaf(node),
          ...(node.label ? { label: node.label } : {}),
          children: childNodes,
        },
      ];
    }
    return childNodes;
  }

  return roots.flatMap(collapse);
}

/** Every entry id the tree exposes as a navigation target (user turns + their reply tips). */
function treeNavigationTargets(roots: TreeNode[]): Set<string> {
  const ids = new Set<string>();
  function walk(nodes: TreeNode[]): void {
    for (const node of nodes) {
      ids.add(node.entryId);
      if (node.tipId) ids.add(node.tipId);
      walk(node.children);
    }
  }
  walk(roots);
  return ids;
}

function sendTree(workspace: Workspace, socket: WebSocket): void {
  send(socket, { type: "tree", roots: buildTree(workspace) });
}

/** Fork targets must be user-message entries (both runtimes reject anything else). */
function isUserMessageEntry(workspace: Workspace, entryId: string): boolean {
  const entry = workspace.agent.entries().find((candidate) => candidate.id === entryId);
  return entry?.type === "message" && entry.message?.role === "user";
}

/**
 * Move the current leaf to another node of the same session file (checkout of an
 * earlier/parallel branch). The transcript changes without a session replacement,
 * so clients get a fresh snapshot. Two kinds of target: a user message (rewind to
 * before it — the SDK hands its text back as composer prefill, same UX as pi's
 * TUI) or a reply tip (restore that exchange in full, reply included).
 */
async function navigateTree(workspace: Workspace, socket: WebSocket, entryId: string): Promise<void> {
  const navigate = workspace.agent.navigateTree;
  if (!navigate) {
    send(socket, { type: "error", message: new RuntimeUnsupportedError("Tree navigation", workspace.agent.kind).message });
    return;
  }
  if (workspace.agent.snapshot().isStreaming) {
    send(socket, { type: "error", message: "Cannot navigate the tree while the agent is running" });
    return;
  }
  const roots = buildTree(workspace);
  if (!treeNavigationTargets(roots).has(entryId)) {
    send(socket, { type: "error", message: "Unknown tree node" });
    return;
  }
  // Serialize against session replacement AND against a prompt sneaking in
  // during the SDK's async pre-navigation hooks (session_before_tree): the
  // flag closes the check-then-act window at the server boundary.
  if (workspace.replacingSession) {
    send(socket, { type: "error", message: "Session change already in progress" });
    return;
  }
  workspace.replacingSession = true;
  try {
    const { cancelled, editorText } = await navigate.call(workspace.agent, entryId);
    if (cancelled) return;
    reassertOnDemandTools(workspace);
    broadcast(workspace, { type: "session_replaced", ...snapshot(workspace) });
    if (editorText) send(socket, { type: "editor_prefill", text: editorText });
    broadcast(workspace, { type: "tree", roots: buildTree(workspace) });
  } finally {
    workspace.replacingSession = false;
  }
}

/** Fork a new session file starting just before the given user message. */
async function forkSession(workspace: Workspace, socket: WebSocket, entryId: string): Promise<void> {
  if (!isUserMessageEntry(workspace, entryId)) {
    // Also protects replaceSession's recovery path: workspace.agent.fork throws on
    // non-user entries BEFORE teardown, and recovery would needlessly swap
    // the healthy live session for a fresh one.
    send(socket, { type: "error", message: "Unknown tree node" });
    return;
  }
  let selectedText: string | undefined;
  const sourceSessionFile = workspace.agent.snapshot().sessionFile;
  let ownsInheritance = false;
  try {
    await replaceSession(workspace, socket, async () => {
      // `replaceSession` calls this action only after acquiring the global
      // replacement lock. A concurrent rejected fork must never clear the
      // inheritance marker owned by this invocation.
      workspace.workPlanInheritanceSource = sourceSessionFile;
      ownsInheritance = true;
      try {
        const result = await workspace.agent.fork(entryId);
        selectedText = result.selectedText;
        return result;
      } catch (error) {
        workspace.workPlanInheritanceSource = undefined;
        ownsInheritance = false;
        throw error;
      }
    });
  } finally {
    if (ownsInheritance) workspace.workPlanInheritanceSource = undefined;
  }
  if (selectedText) send(socket, { type: "editor_prefill", text: selectedText });
  broadcast(workspace, { type: "tree", roots: buildTree(workspace) });
}

// --- Files: see fileBrowserMessageHandlers.ts ----------------------------------------------

const fileMessages = createFileBrowserMessageHandlers({
  send,
  broadcast,
  reportError,
  trash: TRASH,
  versions: VERSIONS,
  announceStructuredAppearance,
  structuredExchangeMaxBytes: () => config.structuredExchange.maxBytes,
  onOwnScreen: (socket) => onOwnScreen.has(socket),
});

// --- Git: see gitMessageHandlers.ts -------------------------------------------------------

const gitMessages = createGitMessageHandlers({
  send,
  boundWorkspace: (socket) => clients.get(socket) ?? workspaces.default,
  reportError,
});

/**
 * Compose only from the workspace bound to this socket; never broadcast Outcome content.
 *
 * Answers whatever happens. `composeWorkspaceOutcome` already turns a failing
 * contributor into an unavailable section, but everything around it — the work
 * plan sync this awaits, the runtime snapshot — can throw, and a throw here used
 * to reach `reportError` and stop. The client has no timeout and starts no second
 * request while one is outstanding, so that silence wedged the drawer on
 * "Loading Outcome…" until the connection was replaced.
 */
async function handleGetOutcome(workspace: Workspace, socket: WebSocket, requestId: string): Promise<void> {
  try {
    await workspace.workPlanSync;
    const snapshot = workspace.agent.snapshot();
    const plan = sameSessionFile(snapshot.sessionFile, workspace.workPlanSessionFile) ? workspace.workPlan : null;
    const outcome = await composeWorkspaceOutcome(
      { workspaceRoot: workspace.root, sessionId: snapshot.sessionId },
      [workPlanContributor(plan), evidenceContributor(plan), repositoryContributor({ repos: workspace.repos, gitUnavailable: workspace.gitUnavailable })],
    );
    send(socket, { type: "workspace_outcome", requestId, outcome });
  } catch (error) {
    reportError(error);
    send(socket, {
      type: "workspace_outcome_error",
      requestId,
      message: error instanceof Error && error.message ? error.message : "The Outcome could not be composed.",
    });
  }
}

function sendAgentResourceError(socket: WebSocket, requestId: string, error: unknown): void {
  const raw = error instanceof Error ? error.message : String(error);
  // Resource operations accept repository addresses. Never echo URL userinfo back
  // to the browser (or into its shared error surface), even when Git included the
  // original address in its diagnostic.
  const message = raw.replace(/([a-z][a-z0-9+.-]*:\/\/)([^\s/@]+)@/gi, "$1");
  console.warn(`[pi] agent resource request failed: ${message}`);
  const auth = error instanceof ResourceRepositoryError ? error.auth : undefined;
  send(socket, {
    type: "agent_resource_error",
    requestId,
    message,
    ...(auth ? { auth } : {}),
  });
}

async function handleSuggestAgentResourceClonePath(
  workspace: Workspace,
  socket: WebSocket,
  repositoryUrl: string,
  requestId: string,
): Promise<void> {
  try {
    send(socket, { type: "agent_resource_clone_path", requestId, path: resourceService(workspace).suggestedClonePath(repositoryUrl) });
  } catch (error) {
    sendAgentResourceError(socket, requestId, error);
  }
}

async function handleCloneAgentResourceRepository(
  workspace: Workspace,
  socket: WebSocket,
  repositoryUrl: string,
  destinationPath: string,
  requestId: string,
): Promise<void> {
  try {
    const preview = await resourceService(workspace).cloneAndPreview(
      repositoryUrl,
      destinationPath,
      config.extensionLock === true,
      config.userSkillPaths,
    );
    send(socket, { type: "agent_resource_preview", requestId, preview });
  } catch (error) {
    sendAgentResourceError(socket, requestId, error);
  } finally {
    // Credentials embedded in the address were stored before the clone ran, whatever came of it.
    await gitHostsChanged().catch(() => {});
  }
}

async function handleEnrollAgentResourceRepository(
  workspace: Workspace,
  socket: WebSocket,
  previewToken: string,
  skillRoots: string[],
  extensionRoots: string[],
  enabledSkills: string[],
  requestId: string,
): Promise<void> {
  try {
    const confirmed = await resourceService(workspace).confirmPreview(
      previewToken,
      skillRoots,
      extensionRoots,
      config.extensionLock === true,
      enabledSkills,
    );
    const unique = (values: string[]) => [...new Set(values)];
    const extensionUpdate = confirmed.extensionRoots.length > 0
      ? { userExtensionPaths: unique([...config.userExtensionPaths, ...confirmed.extensionRoots]) }
      : {};
    const inventory = await handleUpdateConfig(
      workspace,
      socket,
      confirmed.mode === "collection"
        ? {
            userSkillCollections: withCollection(config.userSkillCollections, {
              path: confirmed.repositoryPath,
              managed: confirmed.managed,
              enabledSkills: confirmed.enabledSkills,
            }),
            ...extensionUpdate,
          }
        : { userSkillPaths: unique([...config.userSkillPaths, ...confirmed.skillRoots]), ...extensionUpdate },
      requestId,
    );
    if (inventory) send(socket, { type: "agent_resource_enrolled", requestId, inventory });
  } catch (error) {
    sendAgentResourceError(socket, requestId, error);
  }
}

function cloneCollections(collections: readonly SkillCollection[]): SkillCollection[] {
  return collections.map((collection) => ({ ...collection, enabledSkills: [...collection.enabledSkills] }));
}

/**
 * Merge an enrollment into the collections: re-enrolling a repository adds the
 * newly chosen skills to those already on — it never turns one off — and a
 * repository once known to be pi-outpost's clone stays so.
 */
function withCollection(collections: readonly SkillCollection[], entry: SkillCollection): SkillCollection[] {
  const existing = collections.find((candidate) => path.resolve(candidate.path) === path.resolve(entry.path));
  if (!existing) return [...collections, entry];
  return collections.map((candidate) =>
    candidate === existing
      ? {
          path: existing.path,
          managed: existing.managed || entry.managed,
          enabledSkills: [...new Set([...existing.enabledSkills, ...entry.enabledSkills])],
        }
      : candidate,
  );
}

async function handleRefreshAgentResourceRepositories(
  workspace: Workspace,
  socket: WebSocket,
  repositoryId: string | undefined,
  requestId: string,
): Promise<void> {
  try {
    const service = resourceService(workspace);
    const assessments = await service.refresh(repositoryId, config.extensionLock === true);
    const current = resourceInventories.get(workspace.root);
    if (current) resourceInventories.set(workspace.root, service.inventory(current.capabilities));
    send(socket, { type: "agent_resource_assessments", requestId, assessments });
  } catch (error) {
    sendAgentResourceError(socket, requestId, error);
  }
}

function affectedResourceWorkspaces(repositoryPath: string): Workspace[] {
  const roots = resourceWorkspaceRoots.get(repositoryPath) ?? new Set<string>();
  // Every session open on each directory: a side session loads the same resources as its project.
  return [...roots].flatMap((root) => workspaces.sessionsOf(root));
}

// --- pi packages -------------------------------------------------------------


/**
 * Compare what is configured and installed with what this server loaded. The first
 * listing of a scope records it; later ones mark a package installed at another
 * version, or configured since, as needing a restart, and list a package removed since
 * — still loaded — as removed. The restart notice follows: one entry per package, by
 * its latest change, and none once what is on disk is again what runs.
 */
function markRestartNeeded(target: Workspace, listed: PiPackageInfo[]): PiPackageInfo[] {
  const scopeKey = (scope: PiPackageInfo["scope"]) => (scope === "user" ? "user" : `project:${target.root}`);
  for (const scope of ["user", "project"] as const) {
    if (loadedPiPackageScopes.has(scopeKey(scope))) continue;
    loadedPiPackageScopes.add(scopeKey(scope));
    for (const entry of listed) {
      if (entry.scope === scope) loadedPiPackages.set(`${scopeKey(scope)}:${entry.name}`, { version: entry.installed ?? null, source: entry.source });
    }
  }
  const marked = listed.map((entry): PiPackageInfo => {
    const loaded = loadedPiPackages.get(`${scopeKey(entry.scope)}:${entry.name}`)?.version ?? null;
    return entry.installed !== undefined && entry.installed !== loaded ? { ...entry, restartNeeded: true } : entry;
  });
  const removed: PiPackageInfo[] = [];
  for (const scope of ["user", "project"] as const) {
    const prefix = `${scopeKey(scope)}:`;
    for (const [key, loaded] of loadedPiPackages) {
      if (!key.startsWith(prefix) || loaded.version === null) continue;
      const name = key.slice(prefix.length);
      if (listed.some((entry) => entry.scope === scope && entry.name === name)) continue;
      removed.push({ source: loaded.source, name, scope, removed: true, loaded: loaded.version });
    }
  }
  for (const scope of ["user", "project"] as const) {
    const prefix = `${scopeKey(scope)}:`;
    for (const key of [...packageRestartReasons.keys()]) if (key.startsWith(prefix)) packageRestartReasons.delete(key);
  }
  for (const entry of marked) if (entry.restartNeeded) packageRestartReasons.set(`${scopeKey(entry.scope)}:${entry.name}`, `${entry.name} ${entry.installed}`);
  for (const entry of removed) packageRestartReasons.set(`${scopeKey(entry.scope)}:${entry.name}`, `${entry.name} removed`);
  announceRestartReasons();
  return [...marked, ...removed];
}

/** An extension repository waits on a restart: say so to every client, once. */
function noteRestartReason(name: string): void {
  if (restartReasons.has(name)) return;
  restartReasons.add(name);
  announceRestartReasons();
}

/** Every started session on a project, told its project's packages. */
function broadcastPiPackages(root: string): void {
  const packages = piPackageLists.get(root) ?? [];
  for (const open of workspaces.sessionsOf(root)) broadcast(open, { type: "pi_packages", packages });
}

/**
 * List a project's npm pi packages and look up newer versions.
 *
 * The listing goes out first, with the packages being looked up marked as such, so a
 * slow registry shows as "checking" rather than as nothing. Never throws: a listing
 * that cannot be read leaves the last one in place.
 */
async function refreshPiPackages(target: Workspace, force = false): Promise<void> {
  try {
    const listed = markRestartNeeded(target, await listPiPackages(target.settings.cwd, AGENT_DIR));
    const settings = { updateCheck: config.updateCheck, offline: config.offline };
    const enabled = updateCheckEnabled(settings);
    const lookable = (entry: PiPackageInfo) => enabled && entry.pinned === undefined && entry.installed !== undefined;
    piPackageLists.set(
      target.root,
      listed.map((entry) => (lookable(entry) ? { ...entry, check: { state: "checking" } } : entry)),
    );
    broadcastPiPackages(target.root);
    const checked = await checkPiPackages(listed, {
      enabled,
      disabledReason: whyCheckingDisabled(settings),
      force,
      lookup: (packageName, installed) =>
        fetchLatestVersion(installed, {
          packageName,
          background: !force,
          ...(config.updateRegistry !== undefined ? { registry: config.updateRegistry } : {}),
        }),
    });
    piPackageLists.set(target.root, checked);
    broadcastPiPackages(target.root);
  } catch (error) {
    console.warn(`[pi] could not list pi packages for ${path.basename(target.root)}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Install the newest version of one pi package. It takes effect when pi-outpost
 * restarts: a running server cannot load an extension's new code in place (see the
 * change's design), so nothing here claims it is running.
 *
 * The same rules as updating an extension repository: locked by `extensionLock`, and
 * refused while a session that loads the package is working.
 */
/**
 * Whether a package in `scope` may change now: not under `extensionLock`, not while the
 * same package is already changing, and not while a session that loads that scope is
 * working — every session for the agent's settings, the project's for the project's.
 * The reason it may not, or the sessions to refresh afterwards.
 */
function piPackageChangeRefusal(workspace: Workspace, scope: PiPackageInfo["scope"], name: string): string | { affected: Workspace[] } {
  if (config.extensionLock) return "Extensions are locked by this deployment's configuration";
  if (changingPiPackages.has(name)) return `${name} is already being changed`;
  const affected = (scope === "user" ? [...workspaces.all()] : workspaces.sessionsOf(workspace.root)).filter((open) => open.started);
  return busyResourceConsumer(affected) ?? { affected };
}

/** Run one package change under its guard, then list again everywhere it shows. */
async function changePiPackage<T>(workspace: Workspace, name: string, affected: Workspace[], change: () => Promise<T>): Promise<T> {
  changingPiPackages.add(name);
  try {
    return await change();
  } finally {
    changingPiPackages.delete(name);
    const roots = new Set(affected.map((open) => open.root).concat(workspace.root));
    for (const root of roots) {
      const target = workspaces.get(root);
      if (target) await refreshPiPackages(target);
    }
  }
}

async function handleUpdatePiPackage(workspace: Workspace, socket: WebSocket, source: string, requestId: string): Promise<void> {
  const answer = (outcome: "installed" | "failed" | "refused", message: string) =>
    send(socket, { type: "pi_package_update_result", requestId, outcome, message });
  if (config.extensionLock) {
    answer("refused", "Extensions are locked by this deployment's configuration");
    return;
  }
  const entry = (await listPiPackages(workspace.settings.cwd, AGENT_DIR)).find((candidate) => candidate.source === source);
  if (!entry) {
    answer("refused", `${source} is not a pi package configured here`);
    return;
  }
  if (entry.pinned !== undefined) {
    answer("refused", `${entry.name} is pinned at ${entry.pinned}`);
    return;
  }
  const guard = piPackageChangeRefusal(workspace, entry.scope, entry.name);
  if (typeof guard === "string") {
    answer("refused", guard);
    return;
  }
  const result = await changePiPackage(workspace, entry.name, guard.affected, () => installNewerPiPackage(workspace.settings.cwd, AGENT_DIR, entry));
  answer(result.outcome, result.outcome === "installed" ? `${result.message} — restart pi-outpost to use it` : result.message);
}

/** The registry pi-outpost's own lookups use, as `fetchPublishedVersion` options. */
const publishedVersion = (name: string, version: string | undefined) =>
  fetchPublishedVersion(name, version, config.updateRegistry !== undefined ? { registry: config.updateRegistry } : {});

/** This project's packages as Settings shows them, removed ones included. */
async function listedPiPackages(workspace: Workspace): Promise<PiPackageInfo[]> {
  return markRestartNeeded(workspace, await listPiPackages(workspace.settings.cwd, AGENT_DIR));
}

async function handleLookupPiPackage(workspace: Workspace, socket: WebSocket, request: { name: string; version?: string; scope: PiPackageInfo["scope"] }, requestId: string): Promise<void> {
  const answer = (result: { outcome: "found" | "refused"; message: string; version?: string }) =>
    send(socket, { type: "pi_package_lookup_result", requestId, ...result });
  if (config.extensionLock) {
    answer({ outcome: "refused", message: "Extensions are locked by this deployment's configuration" });
    return;
  }
  answer(await lookupPiPackage(request, await listedPiPackages(workspace), publishedVersion));
}

async function handleInstallPiPackage(
  workspace: Workspace,
  socket: WebSocket,
  request: { name: string; version?: string; scope: PiPackageInfo["scope"]; confirmed: string },
  requestId: string,
): Promise<void> {
  const answer = (outcome: "installed" | "failed" | "refused", message: string) =>
    send(socket, { type: "pi_package_change_result", requestId, outcome, message });
  const name = request.name.trim().replace(/^npm:/, "");
  const guard = piPackageChangeRefusal(workspace, request.scope, name);
  if (typeof guard === "string") {
    answer("refused", guard);
    return;
  }
  // Looked up again: the confirmation may have waited, and this is the server's own check.
  const found = await lookupPiPackage({ ...request, name }, await listedPiPackages(workspace), publishedVersion);
  if (found.outcome === "refused") {
    answer("refused", found.message);
    return;
  }
  // The user confirmed one version: a newer one published meanwhile is not what they agreed to.
  if (found.version !== request.confirmed) {
    answer("refused", `${name} is now ${found.version} on the registry, not the ${request.confirmed} you confirmed — look it up again`);
    return;
  }
  // Every guard again after the lookup's await: a turn may have started, or a second
  // confirmation begun, while the registry answered.
  const settled = piPackageChangeRefusal(workspace, request.scope, name);
  if (typeof settled === "string") {
    answer("refused", settled);
    return;
  }
  const result = await changePiPackage(workspace, name, settled.affected, async () => {
    // Installed into the project from Settings: the user's own hand, so allowed before the session
    // that loads it is built, never asked about. Inside the change, under its guard: a second
    // confirmation is still refused. A failed install leaves an approval of nothing.
    if (request.scope === "project") {
      const source = request.version === undefined ? `npm:${name}` : `npm:${name}@${request.version}`;
      await approvalStoreFor(AGENT_DIR, workspace.root).decide(packageCandidate(source), "allow");
    }
    return await installPiPackage(workspace.settings.cwd, AGENT_DIR, {
      name,
      scope: request.scope,
      exact: found.version,
      ...(request.version !== undefined ? { version: request.version } : {}),
    });
  });
  answer(result.outcome === "installed" ? "installed" : "failed", result.message);
}

async function handleRemovePiPackage(workspace: Workspace, socket: WebSocket, source: string, scope: PiPackageInfo["scope"], requestId: string): Promise<void> {
  const answer = (outcome: "removed" | "failed" | "refused", message: string) =>
    send(socket, { type: "pi_package_change_result", requestId, outcome, message });
  if (config.extensionLock) {
    answer("refused", "Extensions are locked by this deployment's configuration");
    return;
  }
  const entry = (await listPiPackages(workspace.settings.cwd, AGENT_DIR)).find((candidate) => candidate.source === source && candidate.scope === scope);
  if (!entry) {
    answer("refused", `${source} is not a pi package configured in ${scope === "user" ? "the agent's settings" : "this project's settings"}`);
    return;
  }
  const guard = piPackageChangeRefusal(workspace, entry.scope, entry.name);
  if (typeof guard === "string") {
    answer("refused", guard);
    return;
  }
  const result = await changePiPackage(workspace, entry.name, guard.affected, () => removePiPackage(workspace.settings.cwd, AGENT_DIR, entry));
  answer(result.outcome === "removed" ? "removed" : "failed", result.message);
}

async function handleRestorePiPackage(workspace: Workspace, socket: WebSocket, name: string, scope: PiPackageInfo["scope"], requestId: string): Promise<void> {
  const answer = (outcome: "restored" | "failed" | "refused", message: string) =>
    send(socket, { type: "pi_package_change_result", requestId, outcome, message });
  if (config.extensionLock) {
    answer("refused", "Extensions are locked by this deployment's configuration");
    return;
  }
  const removed = (await listedPiPackages(workspace)).find((entry) => entry.removed && entry.name === name && entry.scope === scope);
  if (!removed?.loaded) {
    answer("refused", `${name} was not removed since pi-outpost started, so there is nothing to undo`);
    return;
  }
  const guard = piPackageChangeRefusal(workspace, scope, name);
  if (typeof guard === "string") {
    answer("refused", guard);
    return;
  }
  const result = await changePiPackage(workspace, name, guard.affected, () =>
    restorePiPackage(workspace.settings.cwd, AGENT_DIR, { name, scope, source: removed.source, version: removed.loaded! }),
  );
  answer(result.outcome === "restored" ? "restored" : "failed", result.message);
}

/**
 * Why a change to a repository's resources must wait: the first of its consumers
 * that is starting, replacing its session, or streaming a turn. Workspaces already
 * reserved by the caller are its own and do not count.
 */
function busyResourceConsumer(targets: readonly Workspace[], reserved: ReadonlySet<Workspace> = new Set()): string | undefined {
  const busy = targets.find(
    (target) => !reserved.has(target) && (starting.has(target.id) || target.replacingSession || (target.started && target.isBusy())),
  );
  return busy ? `${path.basename(busy.root)} is busy; wait for its current turn to finish` : undefined;
}

async function canonicalOrResolved(value: string): Promise<string> {
  return fs.realpath(value).catch(() => path.resolve(value));
}

/**
 * Turn a collection's skills on or off: `enabledSkills` is the complete set that
 * should be on. Checked against a catalogue built now — not the one the dialog
 * was shown — and applied through the settings path, so persistence, the session
 * replacement and its rollback are the same as for any skill path.
 */
async function handleSetAgentResourceSkills(
  workspace: Workspace,
  socket: WebSocket,
  repositoryId: string,
  enabledSkills: string[],
  requestId: string,
): Promise<void> {
  try {
    const repositoryPath = resourceService(workspace).repositoryPath(repositoryId);
    if (!repositoryPath) throw new Error("Unknown resource repository");
    let collection: SkillCollection | undefined;
    for (const candidate of config.userSkillCollections) {
      if ((await canonicalOrResolved(candidate.path)) === repositoryPath) collection = candidate;
    }
    if (!collection) throw new Error("This repository is not a skill collection");
    const catalogued = new Set((await discoverSkillCatalogue(repositoryPath)).skills.map((entry) => entry.relativePath));
    const chosen = [...new Set(enabledSkills)];
    const stranger = chosen.find((relative) => !catalogued.has(relative));
    if (stranger !== undefined) throw new Error(`The selected skill ${stranger} is not in this repository`);
    const busy = busyResourceConsumer([...new Set([workspace, ...affectedResourceWorkspaces(repositoryPath)])]);
    if (busy) throw new Error(busy);
    const inventory = await handleUpdateConfig(
      workspace,
      socket,
      {
        userSkillCollections: config.userSkillCollections.map((candidate) =>
          candidate === collection ? { ...candidate, enabledSkills: chosen } : candidate,
        ),
      },
      requestId,
    );
    if (inventory) send(socket, { type: "agent_resource_skills_applied", requestId, repositoryId, inventory });
  } catch (error) {
    sendAgentResourceError(socket, requestId, error);
  }
}

/**
 * Remove a repository as a whole: unregister every path and selection inside it,
 * then — only once no session loads from it any more — delete a clone pi-outpost
 * manages. Unregistering goes through the settings path and its rollback; if that
 * is refused nothing is deleted. Other projects loading the repository are held
 * and rebuilt first, because the requester's replacement alone would leave them
 * reading files that are about to disappear.
 */
async function handleRemoveAgentResourceRepository(
  workspace: Workspace,
  socket: WebSocket,
  repositoryId: string,
  requestId: string,
): Promise<void> {
  const service = resourceService(workspace);
  const known = service.repositoryRemoval(repositoryId);
  if (!known) {
    sendAgentResourceError(socket, requestId, new Error("Unknown resource repository"));
    return;
  }
  const { path: root, removal } = known;
  if (!removal.allowed) {
    sendAgentResourceError(socket, requestId, new Error(removal.reason ?? "This repository cannot be removed here"));
    return;
  }
  const others = affectedResourceWorkspaces(root).filter((target) => target !== workspace);
  const busy = busyResourceConsumer([workspace, ...others]);
  if (busy) {
    sendAgentResourceError(socket, requestId, new Error(busy));
    return;
  }
  const reserved = new Set<Workspace>();
  for (const target of others) {
    target.replacingSession = true;
    reserved.add(target);
  }
  try {
    const inside = async (value: string) => {
      const canonical = await canonicalOrResolved(value);
      return canonical === root || isWithin(root, canonical);
    };
    const keep = async (values: readonly string[]) => {
      const kept: string[] = [];
      for (const value of values) if (!(await inside(value))) kept.push(value);
      return kept;
    };
    const collections: SkillCollection[] = [];
    for (const collection of config.userSkillCollections) {
      if ((await canonicalOrResolved(collection.path)) !== root) collections.push(collection);
    }
    const skillPaths = await keep(config.userSkillPaths);
    const extensionPaths = await keep(config.userExtensionPaths);
    const inventory = await handleUpdateConfig(
      workspace,
      socket,
      {
        userSkillCollections: collections,
        userSkillPaths: skillPaths,
        ...(extensionPaths.length !== config.userExtensionPaths.length ? { userExtensionPaths: extensionPaths } : {}),
      },
      requestId,
    );
    // Refused or failed: handleUpdateConfig has reported it and restored the
    // previous settings, so the repository is still registered and untouched.
    if (!inventory) return;

    let stillLoading: string | undefined;
    for (const target of others) {
      if (!target.started) continue;
      const rebuild = target.agent.rebuildTools;
      try {
        const reload = rebuild ? await rebuild.call(target.agent) : { cancelled: true };
        if (reload.cancelled) stillLoading ??= target.root;
        else broadcast(target, { type: "agent_resource_inventory", inventory: await refreshResourceInventory(target) });
      } catch {
        stillLoading ??= target.root;
      }
    }

    let result: AgentResourceRemovalResult;
    if (!removal.deletesFiles) {
      result = { status: "removed-files-kept", path: root, reason: "pi-outpost does not manage this folder, so its files were kept" };
    } else if (stillLoading) {
      result = { status: "removed-files-kept", path: root, reason: `${path.basename(stillLoading)} still loads resources from it, so its files were kept` };
    } else {
      const deletion = await service.deleteManagedClone(root, removal.deletesFiles);
      result = deletion.deleted
        ? { status: "removed", path: root }
        : { status: deletion.failed ? "removed-delete-failed" : "removed-files-kept", path: root, reason: deletion.reason };
    }
    const fresh = await refreshResourceInventory(workspace);
    send(socket, { type: "agent_resource_removed", requestId, repositoryId, result, inventory: fresh });
  } catch (error) {
    sendAgentResourceError(socket, requestId, error);
  } finally {
    for (const target of reserved) target.replacingSession = false;
  }
}

async function handleUpdateAgentResourceRepository(
  workspace: Workspace,
  socket: WebSocket,
  repositoryId: string,
  assessmentToken: string,
  localRevision: string,
  upstreamRevision: string,
  allowExecutableChanges: boolean,
  requestId: string,
): Promise<void> {
  const service = resourceService(workspace);
  const repositoryPath = service.repositoryPath(repositoryId);
  if (!repositoryPath) {
    sendAgentResourceError(socket, requestId, new Error("Unknown resource repository"));
    return;
  }
  let affected = affectedResourceWorkspaces(repositoryPath);
  const reserved = new Set<Workspace>();
  const reserveAffected = (): string | undefined => {
    affected = affectedResourceWorkspaces(repositoryPath);
    const busy = busyResourceConsumer(affected, reserved);
    if (busy) return busy;
    for (const target of affected) {
      target.replacingSession = true;
      reserved.add(target);
    }
    return undefined;
  };
  // Reserve every known consumer before fetch/revalidation begins. Prompts, lazy
  // starts, session changes, and project removal then observe one lifecycle guard
  // until Git integration and all required reloads have settled.
  const initialBlock = reserveAffected();
  try {
    const gitResult = await service.update(repositoryId, assessmentToken, {
      extensionLock: config.extensionLock === true,
      allowExecutableChanges,
      localRevision,
      upstreamRevision,
      guard: async () => initialBlock ?? reserveAffected(),
    });
    if (gitResult.status === "refused") {
      const current = resourceInventories.get(workspace.root)!;
      resourceInventories.set(workspace.root, service.inventory(current.capabilities));
      const result: AgentResourceUpdateResult = {
        status: "refused",
        repositoryId,
        reason: gitResult.reason ?? "The repository could not be updated",
        ...(gitResult.assessment ? { assessment: gitResult.assessment } : {}),
      };
      send(socket, { type: "agent_resource_update_result", requestId, result, inventory: resourceInventories.get(workspace.root)! });
      return;
    }

    const reloads: AgentResourceReloadResult[] = [];
    let requesterInventoryRefreshed = false;
    // Skills are text, read again by a rebuilt session. Extension code is not: a module
    // this server already imported is what a second import returns, so the rebuilt
    // session keeps the old extension until pi-outpost restarts. Say that, rather than
    // "reloaded" — verified by server/test/extensionRepositoryReload.test.mjs.
    const carriesExtensions = service.repositoryResources(repositoryId).some((resource) => resource.kind === "extension");
    const repositoryName = path.basename(repositoryPath);
    for (const target of affected) {
      if (!target.started) {
        reloads.push({ workspaceRoot: target.root, status: "not-started" });
        continue;
      }
      const rebuild = target.agent.rebuildTools;
      if (!rebuild) {
        reloads.push({ workspaceRoot: target.root, status: "failed", message: `Reload is unavailable with the ${target.agent.kind} runtime` });
        continue;
      }
      try {
        resourceRefreshHints.set(target.id, repositoryPath);
        // A vetoed replacement is a failed reload, not a silent one: the worktree
        // has already advanced, and the retained session still holds the resources
        // of the revision the user just left. Reporting "reloaded" here would make
        // the interface claim every runtime uses the new ones.
        const reload = await rebuild.call(target.agent);
        if (reload.cancelled) {
          reloads.push({
            workspaceRoot: target.root,
            status: "failed",
            message: "An extension cancelled the session replacement, so this runtime still uses the previous resources",
          });
          continue;
        }
        const inventory = await (resourceReloadSyncs.get(target.id) ?? refreshResourceInventory(target, repositoryPath));
        broadcast(target, { type: "agent_resource_inventory", inventory });
        if (target === workspace) requesterInventoryRefreshed = true;
        reloads.push(
          carriesExtensions
            ? { workspaceRoot: target.root, status: "restart-required", message: `Skills are reloaded; ${repositoryName}'s extension code runs after pi-outpost restarts` }
            : { workspaceRoot: target.root, status: "reloaded" },
        );
      } catch (error) {
        reloads.push({ workspaceRoot: target.root, status: "failed", message: error instanceof Error ? error.message : String(error) });
      } finally {
        resourceRefreshHints.delete(target.id);
        resourceReloadSyncs.delete(target.id);
      }
    }
    if (!requesterInventoryRefreshed) await refreshResourceInventory(workspace, repositoryPath);
    // Updated on disk: whatever else happened, what runs is the old code until a restart.
    if (carriesExtensions) noteRestartReason(repositoryName);
    const failed = reloads.some((reload) => reload.status === "failed");
    const result: AgentResourceUpdateResult = {
      status: failed ? "updated-reload-failed" : "updated",
      repositoryId,
      beforeRevision: gitResult.beforeRevision!,
      afterRevision: gitResult.afterRevision!,
      submodulesUpdated: false,
      reloads,
    };
    send(socket, { type: "agent_resource_update_result", requestId, result, inventory: resourceInventories.get(workspace.root)! });
  } catch (error) {
    sendAgentResourceError(socket, requestId, error);
  } finally {
    for (const target of reserved) target.replacingSession = false;
  }
}

/**
 * Browser messages served for a project whose agent is still starting: none of them goes
 * through the agent, and they are what makes a switched-to project usable at once — its
 * file tree, its files, git, the terminal — and the way out of it. Everything else waits.
 */
const SERVED_WHILE_STARTING = new Set<ClientMessage["type"]>([
  "list_directory",
  "read_file",
  "write_file",
  "list_file_versions",
  "compare_file_version",
  "restore_file_version",
  "erase_file_versions",
  "create_file",
  "create_directory",
  "delete_file",
  "rename_file",
  "move_file",
  "copy_file",
  "delete_files",
  "restore_deleted",
  "move_files",
  "upload_file",
  "search_files",
  "search_content",
  "open_native",
  "reveal_native",
  "git_status",
  "git_diff",
  "git_file_diff",
  "git_file_log",
  "git_log",
  "git_show",
  "terminal_open",
  "terminal_input",
  "terminal_resize",
  "terminal_close",
  "terminal_get_cwd",
  "browse_server_directory",
  "switch_workspace",
  "open_project",
]);

/** Per project starting its agent: what its clients sent that needs the agent, in order. */
const startQueues = new Map<Workspace, Array<{ socket: WebSocket; raw: string }>>();

/**
 * Browser messages that need a working agent workspace.agent. Everything absent from this
 * set — the file browser, git, session listing and search — keeps working after a
 * runtime failure, because none of it goes through the agent.
 */
const AGENT_COMMANDS = new Set<ClientMessage["type"]>([
  "prompt",
  "abort",
  "set_model",
  "set_thinking",
  "new_session",
  "restart_session",
  "switch_session",
  "compact",
  "rename_session",
  "navigate_tree",
  "fork_session",
  "edit_prompt",
  "list_tree",
  "extension_ui_response",
  "extension_app_open",
  "extension_app_call",
  "set_credential",
  "declare_provider",
  "update_config",
  "enroll_agent_resource_repository",
  "update_agent_resource_repository",
  "set_agent_resource_skills",
  "remove_agent_resource_repository",
]);

function handleClientMessage(socket: WebSocket, raw: string): void {
  let message: ClientMessage;
  try {
    message = JSON.parse(raw) as ClientMessage;
  } catch {
    return;
  }
  // JSON.parse can yield null/primitives — never crash on a malformed frame
  if (typeof message !== "object" || message === null) return;
  /**
   * The project THIS connection is bound to, shadowing the module-level binding for
   * the whole handler. Every case below therefore drives the sender's project
   * rather than the server's first one — the shadowing is the mechanism, so a case
   * added later cannot forget to ask.
   */
  const workspace = clients.get(socket) ?? workspaces.default;
  // A frame from a socket that is no longer registered: it closed mid-flight.
  if (!workspace) return;
  // Bound while its agent starts: the project's files, git and terminal are served now;
  // anything else waits for the agent, in order (see flushStartQueue).
  if (!workspace.started && !SERVED_WHILE_STARTING.has(message.type)) {
    const queue = startQueues.get(workspace) ?? [];
    queue.push({ socket, raw });
    startQueues.set(workspace, queue);
    return;
  }
  // Fail closed. A prompt sent to a dead runtime must be refused where the user can
  // see it, not queued for a process that is never coming back.
  if (workspace.started && !workspace.agent.ok && AGENT_COMMANDS.has(message.type)) {
    send(socket, { type: "error", message: `Agent runtime unavailable: ${workspace.agent.failure ?? "the runtime stopped"}` });
    return;
  }
  switch (message.type) {
    case "switch_workspace": {
      if (typeof message.root !== "string") return;
      if (config.workspaceLock) {
        send(socket, { type: "workspace_error", message: "This server is pinned to one project" });
        return;
      }
      if (message.id !== undefined && typeof message.id !== "string") return;
      // By id when there is one — a side session shares its project's root — else the
      // root, which names the project's main session.
      const target = workspaces.get(message.id ?? message.root);
      // Only a project already open. A path named here must never open one: that is
      // open_project's job, and it persists the open set before anything is built.
      if (!target) {
        send(socket, { type: "workspace_error", message: `No open project at ${message.id ?? message.root}` });
        return;
      }
      // Rebinding is the whole switch. Nothing else is touched: the project being
      // left keeps its session, its watcher and any turn in flight — which is what
      // lets an agent keep working while the user looks somewhere else.
      const leaving = clients.get(socket);
      const stillWanted = askToBind(socket);
      const bind = () => {
        // The project just left starts its idle clock now, not at the next sweep:
        // one that had been watched for longer than the timeout would otherwise be
        // retired on the very next pass, before its idle delay had elapsed at all.
        if (leaving && leaving !== target && ![...clients.values()].includes(leaving)) {
          leaving.lastUsedAt = Date.now();
        }
        bindClient(socket, target, "workspace_switched");
      };
      const started = ensureStarted(target);
      // The files first: they need the project, not its agent, whose start is the slow
      // part — seconds, more on Windows. workspace_switched follows when the agent is ready.
      let boundEarly = false;
      void whenResourcesReady(target).then(() => {
        if (stillWanted() && !target.started) {
          boundEarly = true;
          bindClient(socket, target, "workspace_starting");
        }
      });
      started
        .then(() => {
          // Asked for another project since: that answer is the one to show. This one
          // started all the same, and is ready when the user comes back to it.
          if (!stillWanted()) return;
          // Bound early, it has had workspace_switched from announceAgentStarted already.
          if (!boundEarly) bind();
        })
        .catch((error: unknown) => {
          reportError(error);
          if (!stillWanted()) return;
          send(socket, { type: "workspace_error", message: `Could not start ${path.basename(target.root)}: ${error instanceof Error ? error.message : String(error)}` });
        });
      return;
    }
    case "open_project":
      if (typeof message.root !== "string") return;
      handleOpenProject(socket, message.root).catch(reportError);
      return;
    case "close_project":
      if (typeof message.root !== "string") return;
      if (message.id !== undefined && typeof message.id !== "string") return;
      handleCloseProject(socket, message.root, message.id).catch(reportError);
      return;
    case "open_side_session":
      if (typeof message.root !== "string") return;
      handleOpenSideSession(socket, message.root).catch(reportError);
      return;
    case "check_pi_packages":
      void refreshPiPackages(workspace, true);
      return;
    case "restart_server":
      handleRestartServer(socket).catch(reportError);
      return;
    case "update_pi_package":
      if (typeof message.source !== "string" || typeof message.requestId !== "string") return;
      handleUpdatePiPackage(workspace, socket, message.source, message.requestId).catch(reportError);
      return;
    case "lookup_pi_package":
    case "install_pi_package": {
      if (typeof message.name !== "string" || typeof message.requestId !== "string") return;
      if (message.scope !== "user" && message.scope !== "project") return;
      if (message.version !== undefined && typeof message.version !== "string") return;
      const request = { name: message.name, scope: message.scope, ...(message.version !== undefined ? { version: message.version } : {}) };
      if (message.type === "lookup_pi_package") {
        handleLookupPiPackage(workspace, socket, request, message.requestId).catch(reportError);
        return;
      }
      if (typeof message.confirmed !== "string") return;
      handleInstallPiPackage(workspace, socket, { ...request, confirmed: message.confirmed }, message.requestId).catch(reportError);
      return;
    }
    case "remove_pi_package":
      if (typeof message.source !== "string" || typeof message.requestId !== "string") return;
      if (message.scope !== "user" && message.scope !== "project") return;
      handleRemovePiPackage(workspace, socket, message.source, message.scope, message.requestId).catch(reportError);
      return;
    case "restore_pi_package":
      if (typeof message.name !== "string" || typeof message.requestId !== "string") return;
      if (message.scope !== "user" && message.scope !== "project") return;
      handleRestorePiPackage(workspace, socket, message.name, message.scope, message.requestId).catch(reportError);
      return;
    case "prompt": {
      if (typeof message.text !== "string") return;
      // A prompt landing mid-navigation would append under the OLD leaf, and the
      // navigation would then overwrite the running turn's message state. It waits for
      // the navigation instead, then is handled as if it had just arrived: refused, it
      // was lost — the client had cleared its composer — and the runtime says
      // `session_replaced` before the switch has finished, so a client acting on that
      // event sent one into the switch (seen as an intermittent e2e timeout).
      if (workspace.replacingSession) {
        void workspace.afterReplacement().then(() => handleClientMessage(socket, raw));
        return;
      }
      const text = message.text.trim();
      const images = validImages(message.images);
      if (message.images !== undefined && images === undefined) {
        // Never drop a message silently: the client already cleared its composer
        send(socket, { type: "error", message: "Attachments rejected (too large or invalid)" });
        return;
      }
      if (!text && !images?.length) return;
      if (refusesCommand(workspace, text)) {
        send(socket, { type: "error", message: COMMAND_NOT_AVAILABLE });
        return;
      }
      // "Look, when I click there…" is an invitation to go on: the page is the agent's again.
      workspace.browser.userSpoke();
      handlePrompt(workspace, text || "(see attached images)", images).catch(reportError);
      break;
    }
    case "user_bash": {
      if (typeof message.command !== "string" || typeof message.excludeFromContext !== "boolean") return;
      // As a prompt does: a command landing mid-navigation would be recorded under the old leaf.
      if (workspace.replacingSession) {
        void workspace.afterReplacement().then(() => handleClientMessage(socket, raw));
        return;
      }
      const command = message.command.trim();
      if (!command || command.length > MAX_USER_BASH_LENGTH) return;
      runUserBash(workspace, socket, command, message.excludeFromContext).catch(reportError);
      return;
    }
    case "abort_user_bash":
      workspace.agent.abortUserBash?.();
      return;
    case "edit_queued_prompt":
      if (typeof message.id !== "string" || typeof message.text !== "string") return;
      changeQueuedPrompt(workspace, socket, message.id, message.text).catch(reportError);
      return;
    case "remove_queued_prompt":
      if (typeof message.id !== "string") return;
      changeQueuedPrompt(workspace, socket, message.id, undefined).catch(reportError);
      return;
    case "send_queue_now":
      sendQueueNow(workspace, socket).catch(reportError);
      return;
    case "abort":
      abortTurn(workspace).catch(reportError);
      break;
    case "set_model": {
      if (typeof message.provider !== "string" || typeof message.id !== "string") return;
      const { provider, id } = message;
      if (!isAllowedModel({ provider, id })) {
        send(socket, { type: "error", message: `Model ${provider}/${id} is not available on this server` });
        return;
      }
      workspace.agent
        .setModel(provider, id)
        .then(async (model) => {
          const levels = acceptedThinkingLevels(workspace);
          broadcast(workspace, {
            type: "model_changed",
            model: modelName(workspace),
            reasoning: model.reasoning ?? false,
            ...(levels ? { thinkingLevels: levels } : {}),
          });
          // Another window, and possibly another amount kept by a compaction.
          const usage = contextUsage(workspace);
          if (usage) broadcast(workspace, { type: "context_usage", usage });
          await settleThinkingLevel(workspace);
        })
        .catch((error) => {
          if (!refuseUnsupported(socket, error)) {
            send(socket, { type: "error", message: error instanceof Error ? error.message : String(error) });
          }
        });
      break;
    }
    case "set_thinking": {
      if (!THINKING_LEVELS.includes(message.level)) return;
      // A deployment that has stated what its model accepts is stating a fact about
      // that model. The control already offers only those levels; this is for every
      // other way the message arrives — an embedded widget, a client reconnecting with
      // a level since narrowed away, a script.
      const declared = declaredThinkingLevels(config.thinkingLevels, workspace.agent.snapshot().model);
      if (declared && !declared.includes(message.level)) return;
      const level = message.level;
      workspace.agent
        .setThinkingLevel(level)
        // The runtime is the authority on what it settled at — a model without the
        // requested level lands elsewhere, and the UI must show what it landed on.
        .then(() => broadcast(workspace, { type: "thinking_changed", level: workspace.agent.snapshot().thinkingLevel }))
        .catch(reportError);
      break;
    }
    case "restart_session":
      void handleRestartSession(workspace, socket);
      break;
    case "new_session":
      void replaceSessionSaying(workspace, socket, "the new session", () => workspace.agent.newSession());
      break;
    case "switch_session":
      if (typeof message.path !== "string") return;
      switchSession(workspace, socket, message.path).catch(reportError);
      break;
    case "delete_session":
      if (typeof message.path !== "string") return;
      deleteSession(workspace, socket, message.path).catch(reportError);
      break;
    case "list_sessions":
      listSessions(workspace, socket).catch(reportError);
      break;
    case "rename_session":
      if (typeof message.path !== "string" || typeof message.name !== "string") return;
      if (message.name.length > MAX_NAME_LENGTH * 4) return;
      renameSession(workspace, socket, message.path, message.name).catch(reportError);
      break;
    case "search_sessions":
      if (typeof message.query !== "string" || typeof message.requestId !== "string") return;
      // A search scans every transcript: don't let a client do it with a novel
      if (message.query.length > MAX_QUERY_LENGTH) return;
      handleSearchSessions(workspace, socket, message.query, message.requestId).catch(reportError);
      break;
    case "history_before":
      if (typeof message.sessionId !== "string" || typeof message.requestId !== "string") return;
      if (typeof message.have !== "number" || typeof message.count !== "number") return;
      handleHistoryBefore(workspace, socket, message.sessionId, message.have, message.count, message.requestId);
      break;
    case "compact":
      // Failures surface via the compaction_end event (errorMessage) — avoid double-reporting.
      workspace.agent.compact().catch(() => {});
      break;
    case "browser_input": {
      const event = browserInput(message.event);
      if (event) workspace.browser.input(event);
      break;
    }
    case "browser_give_back":
      workspace.browser.giveBack();
      break;
    case "browser_stop":
      workspace.browser.stop().catch(reportError);
      break;
    case "sandbox_grant_response": {
      // Only this message answers a grant, and only with one of three decisions: anything
      // else — an extension's answer, a malformed frame — leaves the request waiting.
      if (typeof message.id !== "string" || !["once", "session", "refuse", "always-allow", "always-refuse"].includes(message.decision)) return;
      // An "always" answer makes a rule: the workspace announces it to every client once kept.
      workspace.grants.answer(message.id, message.decision, { unattended: message.unattended === true, userAgent: userAgents.get(socket) });
      break;
    }
    case "sandbox_grant_notice_dismiss": {
      if (typeof message.id !== "string") return;
      workspace.grants.dismissNotice(message.id);
      break;
    }
    // The user's rules, from the interface alone: no tool reaches these.
    case "sandbox_rules_get": {
      void workspace.sandboxRules().then(
        (state) => state && send(socket, { type: "sandbox_rules", state }),
        (error: unknown) => send(socket, { type: "sandbox_rule_refused", message: `The rules could not be read: ${(error as Error).message}` }),
      );
      break;
    }
    case "sandbox_rule_set": {
      if (typeof message.refusalKey !== "string" || (message.decision !== "allow" && message.decision !== "refuse")) return;
      // Kept, it is announced to every client by the workspace; refused, this client is told why.
      void workspace.makeSandboxRule(message.refusalKey, message.decision).then((result) => {
        if (!result.ok) send(socket, { type: "sandbox_rule_refused", message: result.message });
      }, (error: unknown) => send(socket, { type: "sandbox_rule_refused", message: `The rule could not be kept: ${(error as Error).message}` }));
      break;
    }
    case "sandbox_rule_revoke": {
      if (typeof message.id !== "string") return;
      void workspace.revokeSandboxRule(message.id).then(async (found) => {
        // Already gone from another tab: nothing changed, so this client is told what is.
        if (found) return;
        const state = await workspace.sandboxRules();
        if (state) send(socket, { type: "sandbox_rules", state });
      }, (error: unknown) => send(socket, { type: "sandbox_rule_refused", message: `The rule could not be revoked: ${(error as Error).message}` }));
      break;
    }
    // The user's say on the project's extensions, from the interface alone: no tool reaches these.
    case "extension_question_response": {
      if (typeof message.id !== "string" || (message.decision !== "allow" && message.decision !== "refuse")) return;
      void answerExtensionQuestion(workspace, socket, message.id, message.decision).catch((error: unknown) =>
        send(socket, { type: "error", message: `The answer could not be kept: ${(error as Error).message}` }),
      );
      break;
    }
    case "extension_decisions_get": {
      void extensionDecisions(workspace).then(
        (decisions) => send(socket, { type: "extension_decisions", decisions }),
        (error: unknown) => send(socket, { type: "error", message: `The extension decisions could not be read: ${(error as Error).message}` }),
      );
      break;
    }
    case "extension_decision_withdraw": {
      if ((message.kind !== "file" && message.kind !== "package" && message.kind !== "mcp") || typeof message.key !== "string") return;
      void approvalStoreFor(AGENT_DIR, workspace.root)
        .withdraw(message.kind, message.key)
        .then(async () => broadcast(workspace, { type: "extension_decisions", decisions: await extensionDecisions(workspace) }))
        .catch((error: unknown) => send(socket, { type: "error", message: `The decision could not be withdrawn: ${(error as Error).message}` }));
      break;
    }
    case "extension_ui_response": {
      // Every other case here checks its fields; this one used to pass the parsed
      // frame straight through to the child's stdin. The type is pinned by the
      // switch, but the rest is a client's to invent: an unbounded `value` stalls
      // every later command behind the write chain until the command timeout fires
      // and kills the runtime for good.
      if (typeof message.id !== "string") return;
      const answer = extensionUiAnswer(message);
      if (answer === undefined) return;
      workspace.agent.answerExtensionUI(answer);
      // Only the dialog that was actually answered. A stale or unknown id is
      // ignored by the runtime, and one answer out of several pending questions
      // leaves the turn still blocked — clearing the badge on either would stop
      // showing a project that genuinely still needs the user.
      settleDialog(workspace, answer.id);
      break;
    }
    case "list_directory":
    case "read_file":
    case "write_file":
    case "list_file_versions":
    case "compare_file_version":
    case "restore_file_version":
    case "erase_file_versions":
    case "save_arrangement":
    case "create_file":
    case "create_directory":
    case "upload_file":
    case "open_native":
    case "reveal_native":
    case "rename_file":
    case "delete_file":
    case "move_file":
    case "copy_file":
    case "restore_deleted":
    case "delete_files":
    case "move_files":
    case "search_files":
    case "search_content":
      fileMessages.handle(workspace, socket, message);
      break;
    case "extension_app_open":
    case "extension_app_call":
      void answerExtensionApp(workspace, socket, message);
      break;
    case "complete_command_arguments":
      if (typeof message.requestId !== "string" || typeof message.name !== "string" || typeof message.argumentPrefix !== "string") return;
      void answerArgumentCompletions(workspace, socket, message);
      break;
    case "list_tree":
      try {
        sendTree(workspace, socket);
      } catch (error) {
        reportError(error);
      }
      break;
    case "navigate_tree":
      if (typeof message.entryId !== "string") return;
      navigateTree(workspace, socket, message.entryId).catch(reportError);
      break;
    case "fork_session":
      if (typeof message.entryId !== "string") return;
      forkSession(workspace, socket, message.entryId).catch(reportError);
      break;
    case "edit_prompt": {
      if (typeof message.entryId !== "string" || typeof message.text !== "string") return;
      const editText = message.text.trim();
      const editImages = validImages(message.images);
      if (message.images !== undefined && editImages === undefined) {
        send(socket, { type: "error", message: "Attachments rejected (too large or invalid)" });
        return;
      }
      if (!editText && !editImages?.length) return;
      // Before the rewind: a refused edit leaves the conversation where it was.
      if (refusesCommand(workspace, editText)) {
        send(socket, { type: "error", message: COMMAND_NOT_AVAILABLE });
        return;
      }
      editPrompt(workspace, socket, message.entryId, editText || "(see attached images)", editImages).catch(reportError);
      break;
    }
    case "watch_sub_agent":
      if (message.id !== null && typeof message.id !== "string") return;
      watchedSubAgents.delete(socket);
      if (message.id === null) break;
      watchedSubAgents.set(socket, message.id);
      sendSubAgentConversation(workspace, message.id, [socket]);
      break;
    case "stop_sub_agent":
      // One that has just ended is no error: the list says so.
      if (typeof message.id === "string") workspace.subAgents.stop(message.id);
      break;
    case "get_outcome":
      if (typeof message.requestId !== "string") return;
      handleGetOutcome(workspace, socket, message.requestId).catch(reportError);
      break;
    case "git_status":
    case "git_diff":
    case "git_log":
    case "git_show":
    case "git_file_log":
    case "git_file_diff":
      gitMessages.handle(workspace, socket, message);
      break;
    case "start_login":
      if (typeof message.flowId !== "string" || !validProviderId(message.provider)) return;
      if (message.method !== "oauth" && message.method !== "api_key") return;
      handleStartLogin(workspace, socket, message.flowId, message.provider, message.method).catch(reportError);
      break;
    case "login_answer":
      if (typeof message.flowId !== "string" || typeof message.promptId !== "string" || typeof message.value !== "string") return;
      loginRelay.answer(socket, message.flowId, message.promptId, message.value);
      break;
    case "cancel_login":
      if (typeof message.flowId !== "string") return;
      loginRelay.cancel(socket, message.flowId);
      break;
    case "logout_provider":
      if (!validProviderId(message.provider)) return;
      handleLogoutProvider(workspace, socket, message.provider).catch(reportError);
      break;
    case "set_git_host_credential":
      if (
        typeof message.host !== "string" ||
        typeof message.username !== "string" ||
        typeof message.secret !== "string" ||
        typeof message.requestId !== "string"
      ) return;
      handleSetGitHostCredential(socket, message.host, message.username, message.secret, message.requestId).catch(reportError);
      break;
    case "remove_git_host_credential":
      if (typeof message.host !== "string" || typeof message.requestId !== "string") return;
      handleRemoveGitHostCredential(socket, message.host, message.requestId).catch(reportError);
      break;
    case "set_credential":
      if (credentialsRefused(socket)) return;
      if (!validProviderId(message.provider) || typeof message.apiKey !== "string" || message.apiKey.trim() === "") return;
      handleSetCredential(workspace, socket, message.provider, message.apiKey).catch(reportError);
      break;
    case "declare_provider":
      if (credentialsRefused(socket)) return;
      if (!validProviderId(message.provider) || !validBaseUrl(message.baseUrl)) return;
      if (typeof message.apiKey !== "string" || message.apiKey.trim() === "") return;
      if (!Array.isArray(message.models) || message.models.length === 0) return;
      handleDeclareProvider(workspace, socket, {
        provider: message.provider,
        baseUrl: message.baseUrl,
        apiKey: message.apiKey,
        models: message.models,
        ...(message.compat ? { compat: message.compat } : {}),
      }).catch(reportError);
      break;
    case "browse_server_directory":
      if (typeof message.path !== "string" || typeof message.requestId !== "string") return;
      handleBrowseServerDirectory(socket, message.path, message.requestId).catch(reportError);
      break;
    case "suggest_agent_resource_clone_path":
      if (typeof message.repositoryUrl !== "string" || typeof message.requestId !== "string") return;
      handleSuggestAgentResourceClonePath(workspace, socket, message.repositoryUrl, message.requestId)
        .catch((error) => sendAgentResourceError(socket, message.requestId, error));
      break;
    case "clone_agent_resource_repository":
      if (
        typeof message.repositoryUrl !== "string" ||
        typeof message.destinationPath !== "string" ||
        typeof message.requestId !== "string"
      ) return;
      handleCloneAgentResourceRepository(
        workspace,
        socket,
        message.repositoryUrl,
        message.destinationPath,
        message.requestId,
      ).catch((error) => sendAgentResourceError(socket, message.requestId, error));
      break;
    case "enroll_agent_resource_repository":
      if (
        typeof message.previewToken !== "string" ||
        !Array.isArray(message.skillRoots) ||
        !Array.isArray(message.extensionRoots) ||
        message.skillRoots.some((value) => typeof value !== "string") ||
        message.extensionRoots.some((value) => typeof value !== "string") ||
        (message.enabledSkills !== undefined &&
          (!Array.isArray(message.enabledSkills) || message.enabledSkills.some((value) => typeof value !== "string"))) ||
        typeof message.requestId !== "string"
      ) return;
      handleEnrollAgentResourceRepository(
        workspace,
        socket,
        message.previewToken,
        message.skillRoots,
        message.extensionRoots,
        message.enabledSkills ?? [],
        message.requestId,
      ).catch((error) => sendAgentResourceError(socket, message.requestId, error));
      break;
    case "set_agent_resource_skills":
      if (
        typeof message.repositoryId !== "string" ||
        !Array.isArray(message.enabledSkills) ||
        message.enabledSkills.some((value) => typeof value !== "string") ||
        typeof message.requestId !== "string"
      ) return;
      handleSetAgentResourceSkills(workspace, socket, message.repositoryId, message.enabledSkills, message.requestId)
        .catch((error) => sendAgentResourceError(socket, message.requestId, error));
      break;
    case "remove_agent_resource_repository":
      if (typeof message.repositoryId !== "string" || typeof message.requestId !== "string") return;
      handleRemoveAgentResourceRepository(workspace, socket, message.repositoryId, message.requestId)
        .catch((error) => sendAgentResourceError(socket, message.requestId, error));
      break;
    case "refresh_agent_resource_repositories":
      if (
        (message.repositoryId !== undefined && typeof message.repositoryId !== "string") ||
        typeof message.requestId !== "string"
      ) return;
      handleRefreshAgentResourceRepositories(workspace, socket, message.repositoryId, message.requestId)
        .catch((error) => sendAgentResourceError(socket, message.requestId, error));
      break;
    case "update_agent_resource_repository":
      if (
        typeof message.repositoryId !== "string" ||
        typeof message.assessmentToken !== "string" ||
        typeof message.localRevision !== "string" ||
        typeof message.upstreamRevision !== "string" ||
        typeof message.requestId !== "string"
      ) return;
      handleUpdateAgentResourceRepository(
        workspace,
        socket,
        message.repositoryId,
        message.assessmentToken,
        message.localRevision,
        message.upstreamRevision,
        message.allowExecutableChanges === true,
        message.requestId,
      ).catch((error) => sendAgentResourceError(socket, message.requestId, error));
      break;
    case "update_config": {
      if (message.sandbox !== undefined) {
        if (
          typeof message.sandbox.root !== "string" ||
          typeof message.sandbox.allowWrite !== "boolean" ||
          typeof message.sandbox.allowBash !== "boolean" ||
          (message.sandbox.writableRoot !== undefined && typeof message.sandbox.writableRoot !== "string")
        ) {
          send(socket, { type: "error", message: "Invalid sandbox config" });
          return;
        }
      }
      if (message.userSkillPaths !== undefined) {
        if (!Array.isArray(message.userSkillPaths) || message.userSkillPaths.some((p) => typeof p !== "string" || p.trim() === "")) {
          send(socket, { type: "error", message: "Invalid skill paths" });
          return;
        }
      }
      if (message.userExtensionPaths !== undefined) {
        if (!Array.isArray(message.userExtensionPaths) || message.userExtensionPaths.some((p) => typeof p !== "string" || p.trim() === "")) {
          send(socket, { type: "error", message: "Invalid extension paths" });
          return;
        }
      }
      // The runner is the configuration file's alone: an interface that could pick `"none"`
      // would let what is confined loosen its own confinement.
      if (message.sandbox && typeof message.sandbox === "object" && ["bashRunner", "bashShell", "bashFrom", "bashImage"].some((key) => key in message.sandbox!)) {
        send(socket, { type: "error", message: "The sandbox runner is set in the configuration file only, not from Settings" });
        return;
      }
      if (
        message.sandbox === undefined &&
        message.userSkillPaths === undefined &&
        message.userExtensionPaths === undefined
      ) {
        send(socket, { type: "error", message: "Nothing to update" });
        return;
      }
      handleUpdateConfig(workspace, socket, {
        ...(message.sandbox ? { sandbox: message.sandbox } : {}),
        ...(message.userSkillPaths ? { userSkillPaths: message.userSkillPaths } : {}),
        ...(message.userExtensionPaths ? { userExtensionPaths: message.userExtensionPaths } : {}),
      }).catch(reportError);
      break;
    }
    case "terminal_open": {
      if (typeof message.terminalId !== "string") return;
      if (!config.terminal?.enabled) {
        send(socket, {
          type: "terminal_error",
          terminalId: message.terminalId,
          message: "Terminal access is disabled by server configuration.",
        });
        return;
      }
      const unavailable = terminalUnavailableReason();
      if (unavailable) {
        send(socket, { type: "terminal_error", terminalId: message.terminalId, message: unavailable });
        return;
      }
      const allowBash = workspace.settings.sandbox ? workspace.settings.sandbox.allowBash : true;
      if (!allowBash) {
        send(socket, {
          type: "terminal_error",
          terminalId: message.terminalId,
          message: "Terminal access is disabled in the current sandbox. Set sandbox.allowBash: true to enable terminal.",
        });
        return;
      }
      const selectedShell = message.shellId === undefined ? undefined : terminalManager.getShells({ ...config.terminal, gitPath: config.gitPath, confined: !!config.terminal.sandbox }).find(shell => shell.id === message.shellId);
      if (message.shellId !== undefined && !selectedShell) {
        send(socket, { type: "terminal_error", terminalId: message.terminalId, message: "The selected shell is no longer available. Choose an installed shell." });
        return;
      }
      const termCwd = message.cwd && typeof message.cwd === "string" ? message.cwd : workspace.settings.cwd;
      terminalManager.open(
        socket,
        message.terminalId,
        termCwd,
        message.cols ?? 80,
        message.rows ?? 24,
        (termId, data) => send(socket, { type: "terminal_data", terminalId: termId, data }),
        (termId, exitCode) => send(socket, { type: "terminal_exit", terminalId: termId, exitCode }),
        { ...config.terminal, gitPath: config.gitPath, ...(selectedShell ? { shell: selectedShell.shell, shellArgs: selectedShell.args } : {}) },
        terminalConfinement(workspace),
      ).catch((error) => {
        send(socket, {
          type: "terminal_error",
          terminalId: message.terminalId,
          message: error instanceof Error ? error.message : String(error),
        });
      });
      break;
    }
    case "terminal_input": {
      if (typeof message.terminalId !== "string" || typeof message.data !== "string") return;
      terminalManager.write(socket, message.terminalId, message.data);
      break;
    }
    case "terminal_resize": {
      if (typeof message.terminalId !== "string" || typeof message.cols !== "number" || typeof message.rows !== "number") return;
      terminalManager.resize(socket, message.terminalId, message.cols, message.rows);
      break;
    }
    case "terminal_get_cwd": {
      if (typeof message.terminalId !== "string") return;
      terminalManager.getCwd(socket, message.terminalId).then((cwd) => {
        if (cwd) {
          send(socket, { type: "terminal_cwd", terminalId: message.terminalId, cwd });
        }
      }).catch(() => {});
      break;
    }
    case "terminal_close": {
      if (typeof message.terminalId !== "string") return;
      terminalManager.close(socket, message.terminalId);
      break;
    }
  }
}

// --- Wire up the real /ws and /health handlers, now that the runtime is ready ------

handleWsConnection = (socket, workspaceRoot, resume) => {
  // `workspaceRoot` is whatever the embed host typed into `mount({ workspace })`
  // (ui/src/useAgent.ts sends it on the wire completely unmodified), while
  // `workspaces` is keyed by `fs.realpath()`'d roots (see Workspace.create and
  // WorkspaceRegistry). Those two only ever match by character-for-character luck:
  // a lowercase drive letter, "/" instead of "\", or a trailing separator — all
  // trivial to produce on Windows — miss the lookup and silently fall back to the
  // default project, with no error the host or the person using the widget can see.
  // Canonicalize the same way a workspace's own root is computed before comparing.
  const resolveBound = async (): Promise<Workspace> => {
    // An open workspace only, as `switch_workspace`, and by exact id. Closed meanwhile: as a new connection.
    const resumed = resume === undefined || config.workspaceLock ? undefined : workspaces.get(resume);
    if (resumed) return resumed;
    if (!workspaceRoot) return workspaces.default ?? workspace;
    try {
      const canonical = await fs.realpath(path.resolve(workspaceRoot));
      return workspaces.get(canonical) ?? workspaces.default ?? workspace;
    } catch {
      // Doesn't exist, or isn't reachable right now — same fallback as a name that
      // was never opened; there is nothing more specific to canonicalize it against.
      return workspaces.default ?? workspace;
    }
  };
  resolveBound().then((bound) => {
    clients.set(socket, bound);
    // A named project restored from the persisted set has no session yet. Build it
    // before the snapshot, which is what asks the runtime for its state.
    ensureStarted(bound)
      .then(() => bindClient(socket, bound, "hello"))
      .catch((error: unknown) => {
        reportError(error);
        send(socket, { type: "workspace_error", message: `Could not start ${path.basename(bound.root)}: ${error instanceof Error ? error.message : String(error)}` });
      });
  });
  socket.on("message", (data: Buffer) => {
    // Being closed by the server - a device just removed - is final: nothing it sends after counts.
    if (socket.readyState === socket.OPEN) handleClientMessage(socket, data.toString());
  });
  socket.on("close", () => {
    terminalManager.closeAllForSocket(socket);
    fileMessages.abortContentSearch(socket);
    // A sign-in nobody can answer any more would hold the provider's credential lock.
    loginRelay.cancel(socket);
    const bound = clients.get(socket);
    clients.delete(socket);
    watchedSubAgents.delete(socket);
    // The idle clock starts when the last watcher leaves, not at the next sweep.
    if (bound && ![...clients.values()].includes(bound)) bound.lastUsedAt = Date.now();
    // A sleeping/offline browser can return. Keep unanswered extension requests
    // for sendBindingExtras to replay; losing the transport is not a user refusal.
  });
};
// A failed runtime reports unready: /health answers 503 and the operator's probe
// sees the process is no longer serving an agent, even though HTTP still answers.
getHealth = () => (workspace.agent.ok ? { ok: true, sessionId: workspace.agent.snapshot().sessionId } : { ok: false });

// The server's own project lists its pi packages here, at the end of startup, because
// the listing is broadcast to connected clients and nothing above this line may be
// assumed initialised while the module is still evaluating. Other projects list theirs
// as they start (ensureStarted). Not awaited: a registry lookup never delays startup.
void refreshPiPackages(workspace);
startupComplete = true;

// Print mode's turn, now that the server takes clients: a client of the address it bound.
if (cli.command === "print") {
  const bound = app.server.address();
  const port = typeof bound === "object" && bound !== null ? bound.port : PORT;
  const token = config.token === undefined ? "" : `?token=${encodeURIComponent(config.token)}`;
  void readPrompt(cli.print.prompt ?? "")
    .then((prompt) =>
      runPrintTurn({
        url: `ws://127.0.0.1:${port}/ws${token}`,
        port,
        prompt,
        json: cli.print.json,
        grants: cli.print.grants,
        ...(cli.print.model ? { model: cli.print.model } : {}),
        out: (text) => process.stdout.write(text),
        err: (text) => process.stderr.write(text),
      }),
    )
    .then(
      (code) => process.stdout.write("", () => process.exit(code)),
      (error) => {
        complain(error);
        process.exit(1);
      },
    );
}

if (outpostUpdate) broadcastServerWide({ type: "outpost_update", notice: outpostUpdate });
if (outpostChanges) broadcastServerWide({ type: "outpost_changes", changes: outpostChanges });

console.log(`[pi] session ${workspace.agent.snapshot().sessionId}`);
console.log(`[pi] agent runtime ${workspace.agent.kind}`);
console.log(`[pi] model ${modelName(workspace)} · cwd ${workspace.settings.cwd} · agentDir ${AGENT_DIR}`);
const runtimeTools = workspace.agent.snapshot().tools;
if (runtimeTools) {
  console.log(`[pi] tools active: ${runtimeTools.filter((tool) => tool.active).map((tool) => tool.name).join(", ") || "(none)"}`);
  console.log(`[pi] tools inactive: ${runtimeTools.filter((tool) => !tool.active).map((tool) => tool.name).join(", ") || "(none)"}`);
}
logSkills(workspace);
if (config.sandbox) {
  const extras = [
    config.sandbox.allowWrite ? "write" : "read-only",
    // Who confines bash, if anyone: the line an operator reads to know what the agent can do.
    ...(config.sandbox.allowBash
      ? [
          config.sandbox.autoRunner?.unavailable !== undefined
            ? `${isPowerShell(config.sandbox.bashShell) ? "powershell" : "bash"} (REFUSED: "auto" found no runner — ${config.sandbox.autoRunner.unavailable})`
            : config.sandbox.bashRunner
            ? `${isPowerShell(config.sandbox.bashShell) ? "powershell" : "bash"} (${config.sandbox.autoRunner ? `checking ${config.sandbox.bashRunner}, chosen automatically: no command runs until it shows it confines` : `confined by ${config.sandbox.bashRunner}`}, ${config.sandbox.bashImage ? `WSLC image ${config.sandbox.bashImage}` : `shell ${config.sandbox.bashShell ?? "/bin/bash"}`}${networkSummary(config.sandbox, process.platform, msysFoldersLeftOut(process.env.PATH, config.sandbox.bashShell)) ? `, ${networkSummary(config.sandbox, process.platform, msysFoldersLeftOut(process.env.PATH, config.sandbox.bashShell))}` : ""})`
            : config.sandbox.bashFrom
              ? `bash (from ${config.sandbox.bashFrom})`
              : "bash (UNCONFINED)",
        ]
      : []),
  ].join(", ");
  console.log(`[pi] sandbox ${config.sandbox.root} · ${extras}`);
  // An unconfined shell this machine could confine: say so now, not only in the interface.
  if (shellIsUnconfined(config.sandbox)) void askUnconfined();
}
console.log(`[pi] file browser root ${workspace.browserRoot}`);
// Worth a line: it changes where models come from, and its absence is what makes
// credential changes hang for 20 s on a host that cannot reach the catalogs.
if (config.offline) console.log("[pi] offline — model catalogs are not fetched");
// The old warning ("No models available") named neither the cause nor a way out, and
// the failure only surfaced on the user's first message. Say it at startup, name the
// directory the credentials are missing from, and point at both ways to supply them.
if (!credentialStatus(workspace).usableModel) {
  const configured = credentialStatus(workspace).providers.some((provider) => provider.configured);
  console.warn(
    configured
      ? `[pi] no model available — providers are configured, but "allowedModels" leaves nothing to choose from`
      : `[pi] no credentials in ${AGENT_DIR} — open the UI to set one up, or run "pi-outpost login --provider <name>" (provider environment variables work too)`,
  );
}

/**
 * Start listening to the boot project's runtime — last, and deliberately.
 *
 * Extensions bind before this file finishes evaluating, and one of them may have
 * asked a question or contributed a skill on the way. The runtime holds those
 * events until something subscribes and then replays them, which runs
 * `onRuntimeEvent` for real — and that handler reaches module state declared
 * further down this file. Subscribing where the events *start* rather than where
 * the module is *whole* is how a startup dialog crashed the server on
 * `Cannot access 'starting' before initialization`. Everything above is defined by
 * here, so a replayed event and a live one take exactly the same path.
 */
workspace.agent.subscribe((event) => onRuntimeEvent(workspace, event));


/**
 * Release projects nobody is using.
 *
 * Two conditions, and both are required: no client subscribed, and no running
 * turn or pending question. Age alone is never enough — under multi-project a workspace nobody is
 * watching is the *normal* state, because an agent is meant to keep working there,
 * so retiring on age would kill the one thing this whole feature exists to allow.
 *
 * The default project is never retired: it is what an unnamed connection gets, and
 * rebuilding it on every fresh connection would trade a warm session for nothing.
 */
function sweepIdleWorkspaces(): void {
  const timeout = config.workspaceIdleTimeoutMs;
  const now = Date.now();
  const watched = new Set(clients.values());
  for (const open of workspaces.all()) {
    if (open === workspaces.default) continue;
    if (!open.started) continue;
    const isWatched = watched.has(open);
    const isBusy = open.isBusy() || open.needsAttention;
    if (isWatched) {
      open.lastUsedAt = now;
      continue;
    }
    if (isBusy) {
      // A long turn or pending question keeps its project alive. Extension
      // commands can be waiting for a human without the model streaming.
      open.lastUsedAt = now;
      continue;
    }
    // Retention follows the authoritative plan fact, not the projected activity:
    // `waiting` deliberately masks review readiness in the selector but must not
    // make that review-ready workspace eligible for retirement.
    const readyForReview = workspaceWorkPlanReadyForReview(open);
    if (!shouldRetireWorkspace({ timeoutMs: timeout, now, lastUsedAt: open.lastUsedAt, watched: isWatched, busy: isBusy, readyForReview })) continue;
    if (open.isSide) {
      // Retiring rebuilds onto a fresh conversation, which would leave an empty side
      // session in the selector. Its conversation is on disk: close it instead.
      console.log(`[pi] closing ${workspaceTitle(open)} after ${Math.round((now - open.lastUsedAt) / 1000)}s idle`);
      void closeSideSession(open).catch(reportError);
      continue;
    }
    console.log(`[pi] retiring ${path.basename(open.root)} after ${Math.round((now - open.lastUsedAt) / 1000)}s idle`);
    void open
      .retire()
      .then(() => announceWorkspaceActivity())
      .catch(reportError);
  }
}

// A minute is fine granularity for a timeout measured in tens of minutes, and it
// costs one pass over a handful of projects. A timeout SHORTER than the sweep is
// sampled at the sweep's rate, not its own — a configured 30s would then mean
// anything up to 90s — so the sweep follows it down when it is set that low.
const SWEEP_INTERVAL_MS = Math.max(
  1_000,
  Math.min(60_000, config.workspaceIdleTimeoutMs > 0 ? config.workspaceIdleTimeoutMs : 60_000),
);
const idleSweep = setInterval(sweepIdleWorkspaces, SWEEP_INTERVAL_MS);
idleSweep.unref?.();

// --- Shutdown -------------------------------------------------------------------------

/** Why this server cannot restart itself, when it cannot. */
function whyNoRestart(): string | undefined {
  if (process.execArgv.some((arg) => arg === "--watch" || arg.startsWith("--watch="))) {
    return "pi-outpost runs under node --watch, which restarts it on every change";
  }
  return undefined;
}

let restarting = false;

/**
 * Stop, and start again with the same command in the same terminal.
 *
 * A process cannot replace its own image, so the new server is a child with the same
 * executable, arguments, environment and inherited stdio, and this process stays as its
 * parent: it forwards Ctrl-C and exits with the child's code, so the terminal keeps one
 * foreground job. Nothing on disk is replaced — this loads what was updated, it does not
 * update anything.
 */
async function restartServer(): Promise<void> {
  if (restarting) return;
  restarting = true;
  console.log("[pi] restarting to load updated packages…");
  await Promise.allSettled([...workspaces.all()].map((open) => open.stop()));
  await app.close();
  const { spawn } = process.getBuiltinModule("node:child_process");
  const sea = isStandaloneExecutable();
  const args = sea ? process.argv.slice(2) : [...process.execArgv, ...process.argv.slice(1)];
  const child = spawn(ownExecutable(), args, { stdio: "inherit", env: withoutChildGuard(process.env) });
  process.removeAllListeners("SIGINT");
  process.removeAllListeners("SIGTERM");
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => child.kill(signal));
  child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
}

async function handleRestartServer(socket: WebSocket): Promise<void> {
  if (!mayRestart.has(socket)) {
    send(socket, { type: "error", message: "An embedded widget cannot restart the server" });
    return;
  }
  const blocked = whyNoRestart();
  if (blocked) {
    send(socket, { type: "error", message: `Cannot restart: ${blocked}` });
    return;
  }
  const working = [...workspaces.all()].find((open) => open.started && (open.isBusy() || open.replacingSession));
  if (working) {
    send(socket, { type: "error", message: `${workspaceTitle(working)} is working — stop its turn before restarting` });
    return;
  }
  broadcastServerWide({ type: "server_restarting" });
  await restartServer();
}

async function shutdown(): Promise<void> {
  // Every open project, not just the one the server booted with: a second project's
  // session, watcher and child process would otherwise outlive the signal that was
  // meant to end them.
  await Promise.allSettled([...workspaces.all()].map((open) => open.stop()));
  await app.close();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
