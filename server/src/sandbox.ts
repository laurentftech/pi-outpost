/**
 * File-scoped tool sandbox.
 *
 * SECURITY: wraps the built-in file tools so every `path` argument must
 * resolve — symlinks included — inside the relevant zone. Read tools
 * (read/ls/grep/find) are confined to the whole sandbox root (the read-only
 * zone); edit/write, if enabled, are further confined to `writableRoot` (the
 * read-write zone, defaulting to the whole root). Bash is excluded unless
 * explicitly allowed in the config, because a shell cannot be path-scoped.
 */
import { PI_BUILTIN_TOOL_NAMES, withoutChildGuard } from "./childGuard.mjs";
import fs from "node:fs/promises";
import { realpathSync } from "node:fs";
import { PROJECT_AUTOMATION_PATHS } from "@pi-outpost/shared";
import os from "node:os";
import path from "node:path";
import { Type, type TSchema } from "typebox";
import {
  type AgentSession,
  type BashOperations,
  type BashSpawnContext,
  createBashToolDefinition,
  createPowerShellToolDefinition,
  createEditToolDefinition,
  createFindToolDefinition,
  createGrepToolDefinition,
  createLsToolDefinition,
  createReadToolDefinition,
  createWriteToolDefinition,
  type ExtensionContext,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import {
  DEFAULT_DOCX_MAX_BYTES,
  DEFAULT_PDF_MAX_BYTES,
  DEFAULT_MAIL_MAX_BYTES,
  DEFAULT_PPTX_MAX_BYTES,
  DEFAULT_RENDER_TIMEOUT_MS,
  DEFAULT_STRUCTURED_EXCHANGE_MAX_BYTES,
  DEFAULT_XLSX_MAX_BYTES,
  defaultPdfOcr,
  type PdfOcrMode,
  type SandboxConfig,
} from "./config.ts";
import { createDocxExtractToolDefinition } from "./docxTool.ts";
import { createXlsxExtractToolDefinition } from "./xlsxTool.ts";
import { createPptxExtractToolDefinition } from "./pptxTool.ts";
import { createMailExtractToolDefinition } from "./mailTool.ts";
import { createPdfExtractToolDefinition, createPdfRenderToolDefinition } from "./pdfTool.ts";
import {
  createPptxCreateToolDefinition,
  createPptxLayoutsToolDefinition,
  createPptxRenderToolDefinition,
  createPptxUpdateToolDefinition,
} from "./presentationTools.ts";
import {
  createDocxCreateToolDefinition,
  createDocxRenderToolDefinition,
  createDocxStylesToolDefinition,
  createDocxRestyleToolDefinition,
  createDocxUpdateToolDefinition,
} from "./wordTools.ts";
import { createDocxCompareToolDefinition } from "./docxCompare.ts";
import type { RenderSettings } from "./presentationRender.ts";
import { createStructuredExchangeFigureToolDefinition } from "./structuredExchangeFigureTool.ts";
import { createTimelineComparisonToolDefinition } from "./timelineComparisonTool.ts";
import { createDrawioCheckToolDefinition } from "./drawioTool.ts";
import { createPosterCheckToolDefinition } from "./posterCheckTool.ts";
import { createPosterPicturesToolDefinition } from "./posterPicturesTool.ts";
import { createStructuredExchangeTableToolDefinition } from "./structuredExchangeTableTool.ts";
import { localOperations, pinnedOperations, withUserShell } from "./userShell.ts";
import { confinedBashOperations, DIAGNOSE_OPTION, isPowerShell, isWindowsPowerShell51, type ConfinedBashOperations, type ConfinedBashOptions } from "./confinedBash.ts";
import { autoShellRefusal, autoUnavailableRefusal, sharedShellVerdict } from "./confinementStatus.ts";
import { parentProxiesFrom, sharedEgressProxy } from "./egressProxy.ts";
import { grantLogLine, type SandboxGrantBroker } from "./sandboxGrantBroker.ts";
import { createRunWithGrantToolDefinition } from "./sandboxGrantTool.ts";
import { createRunOutsideSandboxToolDefinition } from "./sandboxOutsideTool.ts";
import { createSandboxDoctorToolDefinition } from "./sandboxDoctor.ts";
import { checkGrantRequest, describeGrant, EMPTY_GRANT, hostGrantsRefusal, isApproved, mergeGrants, type Grant, type GrantContext } from "./sandboxGrants.ts";
import { gitCredentialsPath, gitHostAuthorizations } from "./gitHostCredentials.ts";
import type { Refusal } from "./sandboxRefusals.ts";
import { hostDecision, type SandboxRulesStore } from "./sandboxRules.ts";
import { carriedSummary, defaultSandboxCache, gitSigningKeysEnabled, isPosixMxc, posixSandboxCache, posixToolchains, proxyCredentialsLeftOut, runnerKind, signingRelayRunnable, signingShimFor, userGitConfig, windowsToolchains, type WindowsToolchains } from "./terminalSandbox.ts";
import type { RelayRoute } from "./registryRelay.ts";

/**
 * Resolve `target` following symlinks in its deepest existing ancestor, so a
 * link pointing outside the root cannot smuggle paths in (or out) of the
 * sandbox. Non-existent tails (e.g. a file about to be written) are kept as-is.
 */
export async function realResolve(target: string): Promise<string> {
  let existing = target;
  let tail = "";
  for (;;) {
    try {
      const real = await fs.realpath(existing);
      return tail ? path.join(real, tail) : real;
    } catch {
      const parent = path.dirname(existing);
      if (parent === existing) return target; // reached fs root, nothing exists
      tail = tail ? path.join(path.basename(existing), tail) : path.basename(existing);
      existing = parent;
    }
  }
}

export function isWithin(root: string, target: string): boolean {
  return target === root || target.startsWith(root + path.sep);
}

/**
 * Check whether `target` lies inside at least one of the given `roots`.
 * Returns true if any root contains the target.
 */
export function isWithinAny(roots: string[], target: string): boolean {
  return roots.some((root) => isWithin(root, target));
}

/**
 * SECURITY: present `cwd` as the context's working directory for the duration
 * of one tool call.
 *
 * The built-in tools resolve a relative path against `ctx.cwd` in preference to
 * the `cwd` they were built with (`ctx?.cwd || cwd`, since pi-coding-agent
 * 0.85.0 — earendil-works/pi#8627). The session's `cwd` is the project root,
 * which is above the sandbox root, so without this the guard below would check
 * a path against one base while the tool acted on another: `outside/secret.txt`
 * resolves to `<root>/outside/secret.txt` — inside the sandbox, so admitted —
 * and is then read as `<project>/outside/secret.txt`, which is not.
 *
 * A Proxy rather than a spread: the context carries accessors and live session
 * state, and copying it would freeze what it reports.
 */
function withCwd<Context extends ExtensionContext>(ctx: Context, cwd: string): Context {
  if (!ctx) return ctx;
  return new Proxy(ctx, {
    get: (target, prop, receiver) => (prop === "cwd" ? cwd : Reflect.get(target, prop, receiver)),
  });
}

/**
 * Wrap `def` so every `path` argument — resolved relative to `cwd`, symlinks
 * included — must land inside `allowedRoot`. `cwd` is always the sandbox root
 * (paths the model sees are relative to it), and the call executes against that
 * same root, so the path checked is the path acted on; `allowedRoot` is the zone
 * this particular tool is confined to (the full root for read tools,
 * `writableRoot` for edit/write).
 *
 * When `readExceptions` is provided, read tools additionally allow paths
 * inside any of those directories — useful for skill/prompt directories
 * that live outside the sandbox root.
 */
function scopeToRoot(
  def: ToolDefinition,
  cwd: string,
  allowedRoot: string,
  readExceptions?: string[],
  /** A tool that writes: it may not write Pi configuration (see piConfigWriteRefusal). */
  writes = false,
  /** More read-only exceptions, asked on every call (see createSandboxedTools). */
  extraReadRoots?: () => readonly string[],
  /** `sandbox.automationWritable`: a writing tool may write the project's automation. */
  automationWritable = false,
): ToolDefinition {
  return {
    ...def,
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const target = (params as { path?: unknown }).path;
      if (typeof target === "string" && target !== "") {
        const resolved = await realResolve(path.resolve(cwd, target));
        const inAllowed = isWithin(allowedRoot, resolved);
        const inException =
          (readExceptions && isWithinAny(readExceptions, resolved)) ||
          (!writes && extraReadRoots !== undefined && isWithinAny([...extraReadRoots()], resolved));
        if (!inAllowed && !inException) {
          throw new Error(`Access denied: "${target}" is outside the sandbox (${allowedRoot})`);
        }
        const refusal = writes ? piConfigWriteRefusal(allowedRoot, resolved, target, { automationWritable }) : undefined;
        if (refusal !== undefined) throw new Error(refusal);
      }
      return def.execute(toolCallId, params, signal, onUpdate, withCwd(ctx, cwd));
    },
  };
}

/**
 * Files none of pi-outpost's tools may write, wherever the writable zone is: the server's own
 * configuration. The default sandbox makes the project writable, and a project often holds its
 * `pi-outpost.config.json` — which names the shell's runner, so a write there could turn
 * `"auto"` into `"none"` for the next start. Real paths; compared without case on Windows.
 */
const protectedFiles = new Set<string>();

const comparable = (file: string) => (process.platform === "win32" ? file.toLowerCase() : file);

/** Protect `file` from every write of the agent's tools, for the life of the server. */
export function protectFromWrites(file: string): void {
  let real: string;
  try {
    real = realpathSync(file);
  } catch {
    real = path.resolve(file);
  }
  protectedFiles.add(comparable(real));
}

export function isProtectedFromWrites(resolved: string): boolean {
  return protectedFiles.has(comparable(resolved));
}

/**
 * Why a write to `resolved` is refused for being Pi configuration, or undefined when it is not.
 *
 * A `.pi` directory under the writable zone holds the configuration that confines the
 * agent: Pi's project settings and extensions, and a sandboxing extension's policy —
 * pi-landstrip reads `.pi/sandbox.json` of the project before every command it runs, and
 * merges it over the global policy, so one written there widens what the next command may
 * do. The agent may read it; none of pi-outpost's tools may write it. The file browser,
 * which is the user's own hand, is not held to this.
 *
 * At the writable root, the project's automation (`PROJECT_AUTOMATION_PATHS`: `.vscode`, `.claude`, …)
 * is held too, as the confined shell holds it: an editor or tool runs what it names, as the user.
 * Unlike `.pi`, it has a way through — a command the user approves with `run_with_grant` — and the
 * reason says so. `sandbox.automationWritable` leaves it writable.
 */
export function piConfigWriteRefusal(writableRoot: string, resolved: string, target: string, options: { automationWritable?: boolean } = {}): string | undefined {
  if (isProtectedFromWrites(resolved)) {
    return (
      `Cannot write "${target}": it is pi-outpost's configuration, which sets the sandbox the agent runs in. ` +
      "Edit it yourself if it needs to change."
    );
  }
  const relative = path.relative(writableRoot, resolved);
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) return undefined;
  if (relative.split(path.sep).includes(".pi")) {
    return (
      `Cannot write "${target}": it is in a .pi directory, which holds the configuration that confines ` +
      "the agent (Pi settings and extensions, sandbox policies). Edit it yourself if it needs to change."
    );
  }
  const first = relative.split(path.sep)[0]!;
  const automation = options.automationWritable ? undefined : PROJECT_AUTOMATION_PATHS.find((name) => (process.platform === "win32" ? name === first.toLowerCase() : name === first));
  if (automation === undefined) return undefined;
  return (
    `Cannot write "${target}": ${automation} is something an editor or tool runs as the user, outside the sandbox, ` +
    `so it is read-only to the agent. If the user wants it changed, write it with a shell command through run_with_grant, ` +
    `asking for write access to ${path.join(writableRoot, automation)}: the user is asked, and the command runs once they approve.`
  );
}

/**
 * Build the sandboxed replacement toolset. Use with `noTools: "builtin"` so
 * these are the only file tools the model sees.
 */
/** The configured default Office templates, as absolute paths; each one optional. */
export interface OfficeTemplates {
  docx?: string;
  pptx?: string;
}

export async function createSandboxedTools(
  sandbox: SandboxConfig,
  pdfMaxBytes: number = DEFAULT_PDF_MAX_BYTES,
  docxMaxBytes: number = DEFAULT_DOCX_MAX_BYTES,
  xlsxMaxBytes: number = DEFAULT_XLSX_MAX_BYTES,
  pptxMaxBytes: number = DEFAULT_PPTX_MAX_BYTES,
  structuredExchangeMaxBytes: number = DEFAULT_STRUCTURED_EXCHANGE_MAX_BYTES,
  /**
   * The project whose structured-exchange profiles apply. The workspace always passes
   * its project directory; the default serves a sandbox rooted at the project, which
   * is what every caller that omits it builds.
   */
  projectRoot: string = sandbox.root,
  /** How `pptx_render` finds and runs an office application. */
  officeRender: RenderSettings = { renderer: "auto", timeoutMs: DEFAULT_RENDER_TIMEOUT_MS },
  mailMaxBytes: number = DEFAULT_MAIL_MAX_BYTES,
  /**
   * Called with the workspace paths of the documents `mail_extract` has just written.
   *
   * The session publishes the reader for each kind written, inside the turn that
   * wrote it (see documentToolsForWrittenPaths). It arrives here because a sandboxed
   * toolset is what a real deployment runs — leaving it to the unsandboxed branch
   * alone would mean an unpacked attachment the agent cannot open on every server
   * that configures a sandbox, which is the default in this project's own tests.
   */
  onDocumentsWritten?: (paths: string[]) => void,
  /**
   * Directories read tools may also read, asked on every call: the loaded skills', which
   * are only known once the session that loads them exists. Real paths. Read only.
   */
  skillReadRoots?: () => readonly string[],
  /** What a `bash` confined by `sandbox.bashRunner` may never read. */
  neverReadable: { agentDir?: string; configFile?: string } = {},
  /**
   * The project's grant requests and session grants. With it, a confined shell gets
   * `run_with_grant` beside it, unless `sandbox.grants` is `"never"`.
   */
  grants?: SandboxGrantBroker,
  /**
   * The project's durable rules and recorded refusals (`sandboxRules.ts`). Refusals are recorded
   * whenever it is given; rules apply only beside the broker — never under `sandbox.grants: "never"`.
   */
  rules?: SandboxRulesStore,
  /** `pdf.ocr`: OCR of textless PDF pages with the Windows engine. */
  pdfOcr: PdfOcrMode = defaultPdfOcr(),
  /**
   * `docx.template` and `pptx.template`: what the Office tools use when the agent names no
   * template. Read by the tools themselves, wherever the operator keeps them — not added
   * to any readable zone, so naming their path is refused like any path outside.
   */
  officeTemplates: OfficeTemplates = {},
): Promise<ToolDefinition[]> {
  const realRoot = await fs.realpath(sandbox.root);
  const readFactories: Array<(cwd: string) => ToolDefinition> = [
    (cwd) => createReadToolDefinition(cwd) as ToolDefinition,
    (cwd) => createLsToolDefinition(cwd) as ToolDefinition,
    (cwd) => createGrepToolDefinition(cwd) as ToolDefinition,
    (cwd) => createFindToolDefinition(cwd) as ToolDefinition,
  ];
  const readExceptions: string[] | undefined =
    sandbox.readExceptions.length > 0
      ? await Promise.all(sandbox.readExceptions.map((p) => fs.realpath(p).catch(() => p)))
      : undefined;
  // The zone a document extraction may write into. Computed before the read tools
  // are built because they take it too — `null` when writes are disabled, which
  // makes every output_path a refusal rather than an unchecked write.
  let realWritableRoot: string | null = null;
  if (sandbox.allowWrite) {
    realWritableRoot = sandbox.writableRoot ? await fs.realpath(sandbox.writableRoot) : realRoot;
    if (!isWithin(realRoot, realWritableRoot)) {
      throw new Error(`sandbox.writableRoot (${realWritableRoot}) must be inside sandbox.root (${realRoot})`);
    }
  }

  // Reading a document is reading: same zone, same exceptions, never behind allowBash.
  // The read exceptions are NOT passed as a writable zone — they widen reading only,
  // so a skill directory outside the root stays unwritable, as it does for edit.
  const documentRoots = [realRoot, ...(readExceptions ?? [])];
  readFactories.push((cwd) =>
    createPdfExtractToolDefinition({ cwd, allowedRoots: documentRoots, maxBytes: pdfMaxBytes, writableRoot: realWritableRoot, ocr: pdfOcr }),
  );
  // Drawing a page is reading it too: it opens the file and returns pictures of it,
  // writing nothing. It belongs beside the extractor, not behind a wider permission.
  readFactories.push((cwd) =>
    createPdfRenderToolDefinition({ cwd, allowedRoots: documentRoots, maxBytes: pdfMaxBytes, writableRoot: realWritableRoot }),
  );
  readFactories.push((cwd) =>
    createDocxExtractToolDefinition({ cwd, allowedRoots: documentRoots, maxBytes: docxMaxBytes, writableRoot: realWritableRoot }),
  );
  readFactories.push((cwd) =>
    createXlsxExtractToolDefinition({ cwd, allowedRoots: documentRoots, maxBytes: xlsxMaxBytes, writableRoot: realWritableRoot }),
  );
  readFactories.push((cwd) =>
    createPptxExtractToolDefinition({ cwd, allowedRoots: documentRoots, maxBytes: pptxMaxBytes, writableRoot: realWritableRoot }),
  );
  // Reading a message is reading, so it sits with the extractors — and unpacking an
  // attachment is a write, measured against the writable zone exactly as an
  // `output_path` is.
  readFactories.push((cwd) =>
    createMailExtractToolDefinition({
      cwd,
      allowedRoots: documentRoots,
      maxBytes: mailMaxBytes,
      writableRoot: realWritableRoot,
      ...(onDocumentsWritten === undefined ? {} : { onDocumentsWritten }),
    }),
  );
  // Reading a document and drawing it is reading, so it sits with the extractors:
  // same zone, same exceptions, and its `output_path` measured against the writable
  // one exactly as theirs is.
  readFactories.push((cwd) =>
    createStructuredExchangeFigureToolDefinition({
      cwd,
      allowedRoots: documentRoots,
      maxBytes: structuredExchangeMaxBytes,
      writableRoot: realWritableRoot,
      projectRoot,
    }),
  );
  // Comparing two plans reads two documents and may write one: confined like the figure tool.
  readFactories.push((cwd) =>
    createTimelineComparisonToolDefinition({
      cwd,
      allowedRoots: documentRoots,
      maxBytes: structuredExchangeMaxBytes,
      writableRoot: realWritableRoot,
    }),
  );
  // Checking a draw.io diagram only reads it: the read zone and its exceptions, no destination.
  readFactories.push((cwd) => createDrawioCheckToolDefinition({ cwd, allowedRoots: documentRoots }));
  // Checking a poster reads it and the files its frames name, like the draw.io check.
  readFactories.push((cwd) => createPosterCheckToolDefinition({ cwd, allowedRoots: documentRoots }));
  // Looking at a poster's pictures only reads it, like the draw.io check.
  readFactories.push((cwd) => createPosterPicturesToolDefinition({ cwd, allowedRoots: documentRoots }));
  // Writing a table as Markdown reads a document and writes one file: the figure tool's twin.
  readFactories.push((cwd) =>
    createStructuredExchangeTableToolDefinition({
      cwd,
      allowedRoots: documentRoots,
      maxBytes: structuredExchangeMaxBytes,
      writableRoot: realWritableRoot,
      projectRoot,
    }),
  );
  // Reading a template and drawing a deck are reading too; the rendering's pdf_path is
  // measured against the writable zone like every other destination.
  const presentation = {
    allowedRoots: documentRoots,
    maxBytes: pptxMaxBytes,
    writableRoot: realWritableRoot,
    render: officeRender,
    ...(officeTemplates.pptx !== undefined ? { defaultTemplate: { path: officeTemplates.pptx, setting: "pptx.template" as const } } : {}),
  };
  readFactories.push((cwd) => createPptxLayoutsToolDefinition({ cwd, ...presentation }));
  readFactories.push((cwd) => createPptxRenderToolDefinition({ cwd, ...presentation }));
  // The same for Word documents: describing a template and drawing a document read.
  const word = {
    allowedRoots: documentRoots,
    maxBytes: docxMaxBytes,
    writableRoot: realWritableRoot,
    render: officeRender,
    ...(officeTemplates.docx !== undefined ? { defaultTemplate: { path: officeTemplates.docx, setting: "docx.template" as const } } : {}),
  };
  readFactories.push((cwd) => createDocxStylesToolDefinition({ cwd, ...word }));
  readFactories.push((cwd) => createDocxRenderToolDefinition({ cwd, ...word }));
  // Comparing two versions reads both, and drives Word itself: Windows only. Its
  // output_path is measured against the writable zone, like the rendering's pdf_path.
  if (process.platform === "win32") readFactories.push((cwd) => createDocxCompareToolDefinition({ cwd, ...word }));
  const tools = readFactories.map((create) =>
    scopeToRoot(create(realRoot), realRoot, realRoot, readExceptions, false, skillReadRoots),
  );
  // Building a deck writes one: offered only where writing is.
  if (realWritableRoot !== null) {
    tools.push(scopeToRoot(createPptxCreateToolDefinition({ cwd: realRoot, ...presentation }), realRoot, realRoot, readExceptions));
    tools.push(scopeToRoot(createPptxUpdateToolDefinition({ cwd: realRoot, ...presentation }), realRoot, realRoot, readExceptions));
    // Writing, updating and restyling a Word document write one.
    tools.push(scopeToRoot(createDocxCreateToolDefinition({ cwd: realRoot, ...word }), realRoot, realRoot, readExceptions));
    tools.push(scopeToRoot(createDocxUpdateToolDefinition({ cwd: realRoot, ...word }), realRoot, realRoot, readExceptions));
    tools.push(scopeToRoot(createDocxRestyleToolDefinition({ cwd: realRoot, ...word }), realRoot, realRoot, readExceptions));
  }

  if (realWritableRoot !== null) {
    const writeFactories: Array<(cwd: string) => ToolDefinition> = [
      (cwd) => createEditToolDefinition(cwd) as ToolDefinition,
      (cwd) => createWriteToolDefinition(cwd) as ToolDefinition,
    ];
    tools.push(...writeFactories.map((create) => scopeToRoot(create(realRoot), realRoot, realWritableRoot, undefined, true, undefined, sandbox.automationWritable === true)));
  }

  if (sandbox.allowBash && sandbox.bashFrom === undefined) {
    // Explicit opt-in: bash runs in the root but is NOT path-confined — unless a
    // runner is named, which runs every command inside an OS sandbox with the policy
    // of a confined terminal. The root still has to be pinned onto the context, or
    // the shell starts in the project root instead — see `withCwd`.
    // `"auto"` with no runner on this platform: the shell is registered, and refuses every command
    // with the reason — never a fallback to running unconfined.
    const unavailable = sandbox.autoRunner?.unavailable;
    /** What the sandbox already gives a command, and what can never be granted: for grants and rules alike. */
    const grantContextFor = (options: ConfinedBashOptions) => ({
      root: realRoot,
      allowWrite: options.allowWrite,
      ...(options.writableRoot ? { writableRoot: options.writableRoot } : {}),
      ...(sandbox.allowedHosts ? { allowedHosts: sandbox.allowedHosts } : {}),
      ...neverReadable,
      wslc: sandbox.bashImage !== undefined,
      ...(sandbox.gitWritable ? { gitWritable: true } : {}),
    ...(sandbox.automationWritable ? { automationWritable: true } : {}),
    });
    const broker = sandbox.bashRunner && unavailable === undefined && sandbox.grants !== "never" ? grants : undefined;
    const bashOptions = sandbox.bashRunner && unavailable === undefined ? await agentBashOptions(sandbox, neverReadable) : undefined;
    // `"auto"` with a runner: its canary starts now, with the session, and a command waits for it.
    if (bashOptions && sandbox.autoRunner) void sharedShellVerdict(sandbox, neverReadable);
    const operations: ConfinedBashOperations | undefined = unavailable !== undefined
      ? refusingOperations(autoUnavailableRefusal(unavailable))
      : bashOptions
      ? confinedBashOperations({
          ...bashOptions,
          ...(sandbox.autoRunner ? { gate: () => autoShellRefusal(sandbox, neverReadable) } : {}),
          // The user's tool directories: part of the sandbox the file describes, grants or not.
          ...(sandbox.readOnlyPaths?.length ? { readOnlyGrant: () => readOnlyPathsGrant(sandbox.readOnlyPaths!, grantContextFor(bashOptions)) } : {}),
          ...(broker ? { grants: () => broker.sessionGrants() } : {}),
          // The user's saved git hosts, reached through the relay with their credential (#616). A
          // push is put to the user; with no one to ask questions (grants off), it is refused.
          ...(neverReadable.agentDir
            ? {
                gitRelay: {
                  key: realRoot,
                  hosts: () => gitHostAuthorizations(gitCredentialsPath(neverReadable.agentDir!)),
                  askPush: async (target: string, command: string, signal: AbortSignal) =>
                    broker
                      ? isApproved(
                          await broker.ask({
                            kind: "command",
                            command,
                            grant: { hosts: [new URL(target).host], directories: [] },
                            reason: `Push to ${target}, with the credential saved in pi-outpost for that host.`,
                            overridesReadOnly: false,
                            signal,
                          }),
                        )
                      : false,
                },
              }
            : {}),
          ...(rules ? { onRefusal: (refusal: Refusal) => void rules.record(refusal).catch(() => console.log("[sandbox] could not record a refusal")) } : {}),
          // A rule is a grant that lasts: where grants are, and only there.
          ...(broker && rules
            ? {
                ruleGrant: () => allowRuleGrant(rules, grantContextFor(bashOptions)),
                ...(asksAboutHosts(sandbox) ? { hostRule: async (host: string) => hostDecision(await rules.rules(), host) } : {}),
              }
            : {}),
          // A host the list does not name is asked about when a command connects to it — only
          // where a command is shown to reach no other command's proxy (`hostGrantsRefusal`).
          ...(broker && asksAboutHosts(sandbox)
            ? {
                // No return type written here: `askHost`'s own type checks it, and an arrow
                // with one inside a ternary's branch is a parse Babel refuses ("Did not expect
                // a type annotation here"), which stopped the statement-coverage experiment.
                askHost: async ({ command, host, signal }: { command: string; host: string; signal?: AbortSignal }) => {
                  const grant = { hosts: [host], directories: [] };
                  if (broker.isQuiet(host)) {
                    broker.log(grantLogLine("quiet", describeGrant(grant), command, "nobody answered about it a few minutes ago"));
                    return { unanswered: "quiet" };
                  }
                  return broker.ask({
                    kind: "connection",
                    command,
                    grant,
                    reason: `The running command is connecting to ${host}, which sandbox.allowedHosts does not list.`,
                    overridesReadOnly: false,
                    ...(signal ? { signal } : {}),
                  });
                },
              }
            : {}),
        })
      : undefined;
    // PowerShell, confined or not (`"none"` with a PowerShell `bashShell`), gets pi's `powershell`
    // tool — its description tells the model which language to write — in place of `bash`, which
    // is then never registered. Unconfined, pi's own PowerShell operations run it.
    const powerShell = isPowerShell(sandbox.bashShell);
    const shellToolFor = (ops: BashOperations | undefined) => {
      // Unconfined on purpose, so without the guard that confines the agents extensions start.
      const options = ops ? { operations: ops } : { spawnHook: (context: BashSpawnContext) => ({ ...context, env: withoutChildGuard(context.env) }) };
      return (powerShell ? createPowerShellToolDefinition(realRoot, options) : createBashToolDefinition(realRoot, options)) as ToolDefinition;
    };
    const shellTool = shellToolFor(operations);
    // Where the sandbox says what it refused only on demand (MXC on Windows), the shell tool takes
    // `diagnose`: the command once more under a narrower sandbox, returning only what was refused.
    // The agent asks for it after a failure; nothing calls it on its own.
    const diagnose = operations?.diagnose?.bind(operations);
    const diagnosing = diagnose ? shellToolFor({ exec: diagnose }) : undefined;
    // What a confined command cannot do that a model expects it can, said where it writes the
    // command (issue #547): background processes end with their command — each command runs in a
    // sandbox of its own, ended with it — and, under MXC on Windows, no WMI.
    const confinedGuidelines = operations
      ? [
          "Each command runs in a sandbox of its own, ended when the command ends: a process it starts in the background (Start-Process, Start-Job, &, nohup) ends with it. Keep a server or a long job inside one command, with a timeout, or ask the user to run it in the terminal.",
          // Windows PowerShell 5.1 has no pipeline chain operators; a model writes them anyway (seen
          // live: `git add . && git commit` failed twice, once under a grant the user had just given).
          ...(isWindowsPowerShell51(sandbox.bashShell)
            ? ["This shell is Windows PowerShell 5.1: `&&` and `||` do not exist there (a ParserError, and nothing runs). Separate commands with `;`, and run one only when the one before succeeded with `cmd1; if ($?) { cmd2 }`."]
            : []),
          ...(onWindowsMxcProcessContainer(sandbox, process.platform)
            ? [
                "In this sandbox WMI is unavailable (Get-CimInstance fails) and Get-Process lists only this command's processes. For the machine's free memory: Add-Type -AssemblyName Microsoft.VisualBasic; (New-Object Microsoft.VisualBasic.Devices.ComputerInfo).AvailablePhysicalMemory.",
              ]
            : []),
          // `~` is the project (issue #549): a `~/projet.log` a document names was looked for there.
          // Not in WSLC's container, which holds no folder of the user's.
          ...(sandbox.bashImage === undefined
            ? [
                `In this shell HOME (~) is the project folder${process.platform === "win32" ? "; USERPROFILE, TEMP and LOCALAPPDATA are this command's own throwaway folders, and APPDATA is the sandbox's cache" : ""}: none is the user's. ` +
                  `The user's own home is ${os.homedir()} (also in PI_OUTPOST_USER_HOME): a path under ~ that the user or a document names is there, outside the sandbox` +
                  `${broker ? " — ask run_with_grant for read access to that file or folder" : ""}.`,
              ]
            : []),
        ]
      : [];
    tools.push(withUserShell({
      ...shellTool,
      ...(confinedGuidelines.length > 0 ? { promptGuidelines: [...(shellTool.promptGuidelines ?? []), ...confinedGuidelines] } : {}),
      ...(diagnosing ? { parameters: withDiagnoseParameter(shellTool.parameters) } : {}),
      // A model often batches dependent steps (create, then rename) in one message, and pi
      // runs a message's calls together; a runner's second-long start makes the later step
      // land first. Confined commands therefore run one at a time, in order.
      ...(operations ? { executionMode: "sequential" as const } : {}),
      execute: (toolCallId, params, signal, onUpdate, ctx) => {
        const { [DIAGNOSE_OPTION]: asked, ...rest } = (params ?? {}) as Record<string, unknown>;
        const tool = asked === true && diagnosing ? diagnosing : shellTool;
        return tool.execute(toolCallId, diagnosing ? rest : params, signal, onUpdate, withCwd(ctx, realRoot));
      },
      // A command the user types with `!` runs where this tool's own commands run (userShell.ts).
    }, pinnedOperations(operations ?? localOperations(shellTool.name), realRoot)));
    if (operations && bashOptions && broker) {
      const grantContext = grantContextFor(bashOptions);
      tools.push({
        ...createRunWithGrantToolDefinition({
          broker,
          context: () => grantContext,
          ...(rules ? { rules: () => rules.rules() } : {}),
          shellTool: shellTool.name,
          // pi's own shell tool, its launches carrying the grant the user approved for this command.
          run: (grant, params, toolCallId, signal, onUpdate, ctx) =>
            shellToolFor({ exec: (command, cwd, options) => operations.execWithGrant(command, cwd, options, grant) }).execute(
              toolCallId,
              params,
              signal,
              onUpdate,
              withCwd(ctx, realRoot),
            ),
        }),
        executionMode: "sequential" as const,
      });
      // The way out, for what no sandbox gives (the user's credential manager behind git push):
      // the user's own shell, unconfined, for one command the user approves — or a rule of theirs
      // on its prefix answers (`run-outside-the-sandbox`).
      if (sandbox.outsideCommands !== "never") {
        tools.push({
          ...createRunOutsideSandboxToolDefinition({
            broker,
            shellTool: shellTool.name,
            ...(rules ? { rules: () => rules.rules() } : {}),
            run: (params, toolCallId, signal, onUpdate, ctx) => shellToolFor(undefined).execute(toolCallId, params, signal, onUpdate, withCwd(ctx, realRoot)),
          }),
          executionMode: "sequential" as const,
        });
      }
    }
  }
  // The diagnostic surface (issue #573): the agent can read the sandbox's own state, bounded and
  // paste-safe, instead of inferring policy decisions from side effects.
  tools.push(createSandboxDoctorToolDefinition(sandbox, realRoot, neverReadable));
  return tools;
}

/**
 * Pi's built-in tools, as `allToolNames` in its `core/tools` lists them.
 *
 * Not exported by the package, so named in childGuard.mjs, which other processes load too; `assertNoUnconfinedBuiltIns` is what
 * notices when a Pi upgrade adds one.
 */
export { PI_BUILTIN_TOOL_NAMES };

/**
 * The built-ins a sandboxed session must not register: every one the sandbox does not
 * replace with its own confined tool of the same name.
 *
 * `noTools: "builtin"` alone only starts them inactive. They stay registered, and an
 * inactive tool is one `setActiveTools` away — a call every extension is handed — so
 * a sandbox without `allowBash` still carried Pi's unconfined `bash` and `powershell`,
 * and a read-only one its unconfined `write` and `edit`. Excluding a name drops it
 * from the registry altogether, whoever registered it.
 */
/**
 * The user's always-allow directories as a grant for one launch: each checked again as a grant
 * request would be — a target that can never be granted takes no rule, even one made before it
 * became so — and each still an existing directory: a rule on one deleted since is left out
 * rather than handed to the runner, which would refuse to start.
 */
export async function allowRuleGrant(rules: SandboxRulesStore, context: GrantContext): Promise<Grant> {
  const grants: Grant[] = [];
  for (const rule of await rules.rules().catch(() => [])) {
    if (rule.kind !== "directory" || rule.decision !== "allow") continue;
    const exists = await fs.stat(rule.target).then((stat) => stat.isDirectory(), () => false);
    if (!exists) continue;
    const check = await checkGrantRequest({ directories: [{ path: rule.target, access: rule.access }] }, context);
    if (check.ok) grants.push(check.grant);
  }
  return mergeGrants(EMPTY_GRANT, ...grants);
}

/** Each `sandbox.readOnlyPaths` entry already said to be skipped, so the log says it once. */
const skippedReadOnlyPaths = new Set<string>();

/**
 * `sandbox.readOnlyPaths` as a grant for one launch: read only, each checked as a grant request
 * is, so a directory that can never be granted is never given — skipped, and said once in the
 * log — and each still an existing directory, or the runner would refuse to start.
 */
export async function readOnlyPathsGrant(paths: readonly string[], context: GrantContext, log: (line: string) => void = console.log): Promise<Grant> {
  const grants: Grant[] = [];
  for (const directory of paths) {
    const exists = await fs.stat(directory).then((stat) => stat.isDirectory(), () => false);
    const check = exists ? await checkGrantRequest({ directories: [{ path: directory, access: "read" }] }, context) : undefined;
    if (check?.ok) {
      grants.push(check.grant);
      continue;
    }
    const why = check === undefined ? "it is not an existing directory" : check.refusals.map((refusal) => refusal.why).join("; ");
    const key = `${directory}\n${why}`;
    if (!skippedReadOnlyPaths.has(key)) {
      skippedReadOnlyPaths.add(key);
      log(`[sandbox] sandbox.readOnlyPaths: ${directory} is skipped — ${why}`);
    }
  }
  return mergeGrants(EMPTY_GRANT, ...grants);
}

/** The shell tool's parameters with `diagnose` beside them, described for the model. */
export function withDiagnoseParameter(parameters: ToolDefinition["parameters"]): ToolDefinition["parameters"] {
  // What the tool required, kept as it was: Type.Object would derive it again from TypeBox's own
  // markers, which a schema from elsewhere need not carry.
  const { properties, required } = parameters as unknown as { properties: Record<string, TSchema>; required?: string[] };
  const schema = Type.Object(
    {
      ...properties,
      [DIAGNOSE_OPTION]: Type.Optional(
        Type.Boolean({
          description:
            "Only after this command failed and its output reported an access denied: true runs it once more, " +
            "under a narrower sandbox without network, and returns only the paths the sandbox refused instead of its output. " +
            "Its effects happen again — never for a command that must not run twice (install, commit, append, send).",
        }),
      ),
    },
  ) as unknown as { required?: string[] };
  if (required) schema.required = [...required];
  else delete schema.required;
  return schema as unknown as ToolDefinition["parameters"];
}

/** A shell that runs nothing: every command, granted or not, fails with `reason`. */
function refusingOperations(reason: string): ConfinedBashOperations {
  const refuse = async (): Promise<never> => {
    throw new Error(reason);
  };
  return { exec: refuse, execWithGrant: refuse };
}

/**
 * How the agent's shell is confined, from the sandbox: the options every command of it runs
 * with, and the ones the confinement canary runs with, so that what is checked is what runs.
 */
export async function agentBashOptions(
  sandbox: SandboxConfig,
  neverReadable: { agentDir?: string; configFile?: string } = {},
): Promise<ConfinedBashOptions> {
  if (!sandbox.bashRunner) throw new Error("the agent's shell has no sandbox runner");
  const realRoot = await fs.realpath(sandbox.root);
  const realWritableRoot = !sandbox.allowWrite ? null : sandbox.writableRoot ? await fs.realpath(sandbox.writableRoot) : realRoot;
  // Under MXC's process container on Windows, signed commits go through the server's signing relay
  // (the key stays out of the sandbox): start it once and point the shell's gpg.program at its shim.
  const signingShim = onWindowsMxcProcessContainer(sandbox, process.platform)
    ? await signingShimFor({ cacheDir: sandbox.cacheDir ?? defaultSandboxCache(), gitConfig: userGitConfig(), serverEnv: process.env, loopbackOpen: sandbox.hostLoopback !== false })
    : undefined;
  return {
    runner: sandbox.bashRunner,
    shell: sandbox.bashShell,
    ...(sandbox.bashImage === undefined ? {} : { image: sandbox.bashImage }),
    root: realRoot,
    ...(realWritableRoot !== null && realWritableRoot !== realRoot ? { writableRoot: realWritableRoot } : {}),
    allowWrite: realWritableRoot !== null,
    ...neverReadable,
    // git's identity: the user's ~/.gitconfig, readable on its own.
    gitConfig: userGitConfig(),
    ...(signingShim === undefined ? {} : { signingShim }),
    ...(sandbox.allowedHosts === undefined ? {} : { networkProxy: await sharedEgressProxy(sandbox.allowedHosts), allowedHosts: sandbox.allowedHosts }),
    ...(sandbox.hostLoopback === undefined ? {} : { hostLoopback: sandbox.hostLoopback }),
    ...(sandbox.privateNetwork === undefined ? {} : { privateNetwork: sandbox.privateNetwork }),
    ...(sandbox.gitWritable ? { gitWritable: true } : {}),
    ...(sandbox.automationWritable ? { automationWritable: true } : {}),
    ...(toolchainsFor(sandbox, neverReadable) ?? {}),
  };
}

/**
 * What the agent's shell gets for toolchains: under MXC's process container on Windows, the sandbox
 * cache and the homes rustup and uv keep (`windowsToolchains`); on macOS and Linux, the sandbox cache
 * (`posixToolchains`). Nothing in a WSLC container, whose mounts are its own.
 */
export function toolchainsFor(
  sandbox: SandboxConfig,
  neverReadable: { agentDir?: string; configFile?: string } = {},
  platform: NodeJS.Platform = process.platform,
): { toolchains: WindowsToolchains } | undefined {
  if (onPosixRunner(sandbox, platform)) {
    const cacheDir = posixCacheFor(sandbox, neverReadable, platform);
    return cacheDir === undefined ? undefined : { toolchains: posixToolchains(cacheDir) };
  }
  if (!onWindowsMxcProcessContainer(sandbox, platform)) return undefined;
  return {
    toolchains: windowsToolchains({
      cacheDir: sandbox.cacheDir ?? defaultSandboxCache(),
      serverEnv: process.env,
      home: os.homedir(),
      ...neverReadable,
      ...(sandbox.toolEnvironment === undefined ? {} : { toolEnvironment: sandbox.toolEnvironment }),
      ...(relayRouteFor(sandbox) ? { relayRoute: relayRouteFor(sandbox) } : {}),
    }),
  };
}

/**
 * How a command of the agent's shell reaches the registry relay (`registryRelay.ts`): through its
 * proxy under `sandbox.allowedHosts`, else on the host's loopback while that is open. Closed, none:
 * the credentials of the user's configuration are left out, unrelayed.
 */
export function relayRouteFor(sandbox: Pick<SandboxConfig, "allowedHosts" | "hostLoopback">): RelayRoute | undefined {
  return sandbox.allowedHosts !== undefined ? "proxy" : sandbox.hostLoopback === false ? undefined : "loopback";
}

/**
 * Whether a command of the agent's shell has the user asked about a host its list does not name:
 * grants on, a list to start from, and a runner shown to keep a command off other commands' proxies.
 * Otherwise such a host is refused, as the list says.
 */
export function asksAboutHosts(sandbox: SandboxConfig): boolean {
  return Boolean(sandbox.bashRunner) && sandbox.grants !== "never" && sandbox.allowedHosts !== undefined && hostGrantsRefusal(sandbox.bashRunner!) === undefined;
}

/**
 * The agent's network in words, for the startup line an operator reads: undefined when open with
 * nothing to add. An empty list under host questions asks about every host, which "only to
 * nothing" said wrongly. Under MXC's process container on Windows it also says what the host's
 * loopback is: open, services on it are reachable; closed, Python's asyncio cannot start
 * (microsoft/mxc#1261).
 */
export function networkSummary(
  sandbox: SandboxConfig,
  platform: NodeJS.Platform = process.platform,
  msys: readonly string[] = [],
  serverEnv: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const parts: string[] = [];
  // The user's proxy goes with each command when the network is open — but not one carrying a password.
  const withCredentials = sandbox.allowedHosts === undefined && sandbox.bashImage === undefined ? proxyCredentialsLeftOut(serverEnv) : [];
  if (withCredentials.length > 0) parts.push(`${withCredentials.join(", ")} left out: a proxy with credentials is not handed to commands`);
  const parents = parentProxiesFrom(serverEnv);
  if (sandbox.allowedHosts !== undefined) {
    const asks = asksAboutHosts(sandbox);
    if (sandbox.allowedHosts.length === 0) parts.push(asks ? "network: every host asked about" : "network closed");
    else parts.push(`network only to ${sandbox.allowedHosts.join(", ")}${asks ? ", other hosts asked about" : ""}`);
    // The server's own proxy: where the agent's allowed connections go out.
    if (parents.https !== undefined) parts.push(`through the parent proxy ${parents.https.label}`);
    for (const ignored of parents.ignored) parts.push(`parent proxy ${ignored} not used: only http:// proxies are supported`);
  }
  if (onWindowsMxcProcessContainer(sandbox, platform)) {
    parts.push(
      sandbox.allowedHosts === undefined && sandbox.hostLoopback !== false
        ? "loopback open: services listening on this machine are reachable"
        : "loopback closed: Python's asyncio cannot start in the shell",
    );
    if (sandbox.allowedHosts === undefined && sandbox.privateNetwork === true) parts.push("private network open: the intranet is reachable, and can reach a command");
    // Where confined commands' tools keep their downloads, so the operator knows what grows, and where.
    parts.push(`sandbox cache ${sandbox.cacheDir ?? defaultSandboxCache()}`);
    // The user's uv.toml, pip.ini and .npmrc as commands see them: carried in, without credentials.
    const carried = carriedSummary(windowsToolchains({ cacheDir: sandbox.cacheDir ?? defaultSandboxCache(), serverEnv, home: serverEnv.USERPROFILE }).carried ?? [], undefined, relayRouteFor(sandbox));
    if (carried) parts.push(carried);
    // Signing cannot run in the container (GnuPG for Windows lacks ASLR, which it enforces): where
    // the user's gitconfig asks for it, the shell signs through the server's relay when that can run
    // (gpg on the host, loopback open, OpenPGP) — say so; otherwise its env turns the keys off, and
    // the line says to re-sign outside.
    const gitHome = serverEnv.USERPROFILE ?? serverEnv.HOME;
    const gitConfig = gitHome ? userGitConfig(gitHome) : undefined;
    const signing = gitConfig ? gitSigningKeysEnabled(gitConfig) : [];
    if (signing.length > 0) {
      const relayed = sandbox.hostLoopback !== false && gitConfig !== undefined && signingRelayRunnable(gitConfig, serverEnv, platform);
      parts.push(
        relayed
          ? `${signing.join(", ")} on: commits signed through pi-outpost's relay — GnuPG cannot run in the sandbox, the key stays in the server`
          : `${signing.join(", ")} off in the sandbox: GnuPG cannot run there — re-sign outside it`,
      );
    }
    // MSYS2 programs cannot start in the container: their folders are left out of the shell's PATH.
    if (msys.length > 0) parts.push(`MSYS2 folders left out of PATH: ${msys.join(", ")}`);
  }
  return parts.length === 0 ? undefined : parts.join(", ");
}

/** The agent's shell under MXC's process container on Windows: not WSLC, not MXC on Linux or macOS. */
/** landstrip, Seatbelt or MXC on macOS or Linux: a shell whose sandbox cache is `posixToolchains`'. */
function onPosixRunner(sandbox: Pick<SandboxConfig, "bashRunner" | "bashImage">, platform: NodeJS.Platform): boolean {
  return platform !== "win32" && sandbox.bashRunner !== undefined && sandbox.bashImage === undefined;
}

/**
 * The sandbox cache on macOS and Linux: `sandbox.cacheDir` (checked at load), else the default — left
 * out when it would hold, or sit in, the root, the agent directory or the configuration (a project
 * kept in the cache folder itself): a commands' writable zone there would reach what must stay out.
 */
export function posixCacheFor(
  sandbox: Pick<SandboxConfig, "cacheDir" | "root">,
  neverReadable: { agentDir?: string; configFile?: string } = {},
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  if (sandbox.cacheDir !== undefined) return sandbox.cacheDir;
  const cacheDir = posixSandboxCache(process.env, platform);
  const overlaps = (a: string, b: string) => isWithin(a, b) || isWithin(b, a);
  return [sandbox.root, neverReadable.agentDir, neverReadable.configFile].some((p) => p !== undefined && overlaps(cacheDir, p)) ? undefined : cacheDir;
}

function onWindowsMxcProcessContainer(sandbox: SandboxConfig, platform: NodeJS.Platform): boolean {
  const runner = sandbox.bashRunner;
  return platform === "win32" && runner !== undefined && sandbox.bashImage === undefined && runnerKind(runner) === "mxc" && !isPosixMxc(runner, platform);
}

export function unsuppliedBuiltIns(sandboxedTools: ToolDefinition[], delegated: readonly string[] = []): string[] {
  const supplied = new Set([...sandboxedTools.map((tool) => tool.name), ...delegated]);
  return PI_BUILTIN_TOOL_NAMES.filter((name) => !supplied.has(name));
}

/**
 * The built-ins an extension supplies instead of the sandbox: `bash`, when the sandbox
 * allows it and names the extension that provides it. Not excluded, so that extension's
 * tool can register; checked by `assertDelegatedBash` once the session exists.
 */
export function delegatedBuiltIns(sandbox: Pick<SandboxConfig, "allowBash" | "bashFrom"> | undefined): string[] {
  return sandbox?.allowBash && sandbox.bashFrom !== undefined ? ["bash"] : [];
}

/** Whether a tool's source is the extension `bashFrom` names: its package source, or a path at or under it. */
export function isFromExtension(source: { source: string; path: string }, bashFrom: string): boolean {
  if (source.source === bashFrom) return true;
  if (source.source === "builtin" || source.source === "sdk") return false;
  const named = path.resolve(bashFrom);
  return path.isAbsolute(source.path) && isWithin(named, path.resolve(source.path));
}

/** How a registration is named in `bashFrom`: its package source, or its path for one loaded by path. */
function extensionNameOf(source: { source: string; path: string }): string {
  return ["cli", "local", "auto", "temporary"].includes(source.source) ? source.path : source.source;
}

/**
 * Why an extension's `bash` is silently not the one the agent runs, or undefined.
 *
 * With `allowBash` and no `bashFrom`, pi-outpost supplies its own `bash`, and the SDK keeps
 * it over an extension's of the same name. A sandboxing extension then loads, reports its
 * sandbox as on, and confines nothing the agent runs — the trap this names, and the line
 * that gets out of it.
 */
export function shadowedBashWarning(
  registered: ReadonlyArray<{ definition: { name: string }; sourceInfo: { source: string; path: string } }>,
  sandbox: Pick<SandboxConfig, "allowBash" | "bashFrom"> | undefined,
): string | undefined {
  if (!sandbox?.allowBash || sandbox.bashFrom !== undefined) return undefined;
  const names = [...new Set(registered.filter((tool) => tool.definition.name === "bash").map((tool) => extensionNameOf(tool.sourceInfo)))];
  if (names.length === 0) return undefined;
  return (
    `${names.join(", ")} registers its own bash, but the agent runs pi-outpost's, which is not confined: ` +
    `"sandbox.allowBash" is on without "sandbox.bashFrom". To run the extension's, set ` +
    `"sandbox.bashFrom": ${JSON.stringify(names[0])}. See docs/sandboxing.md.`
  );
}

/** A session refused because `sandbox.bashFrom` names an extension that did not supply bash. */
export class SandboxDelegationError extends Error {
  override readonly name = "SandboxDelegationError";
}

/**
 * Fail closed when bash was handed to an extension that did not supply it.
 *
 * Without this, a misspelt name or an extension that failed to load would leave Pi's
 * own `bash` registered — unconfined, which `assertNoUnconfinedBuiltIns` refuses too,
 * but without saying why — or another extension's `bash` in its place, which nothing
 * else would notice. The sandbox's word is that bash runs where the user said it does.
 */
export function assertDelegatedBash(
  session: Pick<AgentSession, "getAllTools">,
  sandbox: Pick<SandboxConfig, "allowBash" | "bashFrom"> | undefined,
): void {
  if (!sandbox?.allowBash || sandbox.bashFrom === undefined) return;
  const bash = session.getAllTools().find((tool) => tool.name === "bash");
  if (bash === undefined || !isFromExtension(bash.sourceInfo, sandbox.bashFrom)) {
    const found =
      bash === undefined
        ? "no extension registered one"
        : bash.sourceInfo.source === "builtin"
          ? "the only one is Pi's own, which is unconfined"
          : `the one registered comes from ${bash.sourceInfo.source === "sdk" ? "pi-outpost" : bash.sourceInfo.source} (${bash.sourceInfo.path})`;
    throw new SandboxDelegationError(
      `"sandbox.bashFrom" hands bash to "${sandbox.bashFrom}", but ${found}. ` +
        "Install and enable that extension, or remove sandbox.bashFrom; refusing to start the session.",
    );
  }
}

/**
 * Fail closed when a sandboxed session still registers one of Pi's own built-ins.
 *
 * Every tool of that name was either replaced by the sandbox (registered from the SDK)
 * or excluded, so one that remains is a built-in this list does not know about yet —
 * an unconfined tool an extension could switch on. Refusing the session is the only
 * answer that keeps the sandbox meaning what it says.
 */
export function assertNoUnconfinedBuiltIns(session: Pick<AgentSession, "getAllTools">): void {
  const leaked = session
    .getAllTools()
    .filter((tool) => tool.sourceInfo.source === "builtin")
    .map((tool) => tool.name);
  if (leaked.length > 0) {
    throw new Error(
      `Sandboxed session still registers Pi's unconfined built-in tools: ${leaked.join(", ")}. ` +
        "pi-outpost does not know how to withhold them; refusing to start the session.",
    );
  }
}
