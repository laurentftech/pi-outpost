/**
 * Rendering a presentation the way an office suite draws it, so the agent can look
 * at what it built.
 *
 * Writing a slide is not seeing it: a title that wraps to three lines, bullets that
 * run off the bottom, a picture drawn over the text — none of it is visible in the
 * markup. The deck is converted to PDF by a real office application and the pages are
 * rasterised here, so the model receives pictures of its slides and can fix what it
 * sees before handing the file over.
 *
 * Three converters, tried in this order when the choice is `auto`:
 *
 * - **PowerPoint**, on Windows, through COM automation from PowerShell. The reference
 *   rendering: it is what the audience will open the file with.
 * - **LibreOffice** (`soffice --headless --convert-to pdf`), on every platform.
 * - **ONLYOFFICE Document Builder** (`docbuilder`), running a three-line script.
 *
 * SECURITY: nothing here takes a command line from the model. The executables are
 * found in configured or conventional places, the paths travel as separate argv
 * entries or environment variables (never spliced into a shell or a PowerShell
 * string), and the input is a copy under a private temporary directory, so the
 * converter never writes next to the user's files.
 */
import { execFile } from "node:child_process";
import { constants as fsConstants } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { canvasFactory, loadCanvas } from "./canvas.ts";
import { loadPdfjs, pdfjsAssetDirs } from "./pdf.ts";

import type { RendererChoice } from "./officeDefaults.ts";
import { removeTree } from "./removeTree.ts";

export type { RendererChoice } from "./officeDefaults.ts";
export { DEFAULT_RENDER_TIMEOUT_MS } from "./officeDefaults.ts";
export type RendererName = Exclude<RendererChoice, "auto">;
export const RENDERER_NAMES: RendererName[] = ["word", "powerpoint", "libreoffice", "onlyoffice"];

/** What is being drawn: a deck or a Word document. */
export type OfficeKind = "presentation" | "document";

export interface RenderSettings {
  renderer: RendererChoice;
  /** An explicit `soffice` executable; conventional locations are searched otherwise. */
  libreofficePath?: string;
  /** An explicit `docbuilder` executable; conventional locations are searched otherwise. */
  onlyofficePath?: string;
  timeoutMs: number;
}


export interface ProcessResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/** Runs one executable with an argv array — never through a shell. Injectable for tests. */
export type ProcessRunner = (
  file: string,
  args: string[],
  options: {
    env: NodeJS.ProcessEnv;
    timeoutMs: number;
    signal?: AbortSignal;
    /**
     * Out of time or stopped, the process is ended only once its stdout matches this,
     * or `holdKillMs` later. A script starting Word is ended after it has said which
     * Word it started, never in the middle of starting it (see `startWordLines`).
     */
    holdKillUntil?: RegExp;
    holdKillMs?: number;
  },
) => Promise<ProcessResult>;

/** How long a held end waits for the line it is held for. Word's cold start is seconds. */
export const HOLD_KILL_MS = 30_000;

export interface RenderEnvironment {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  run: ProcessRunner;
  /** Whether an executable exists at this path. */
  isFile: (file: string) => Promise<boolean>;
  /** Ends a process by id; see `stopStartedWord`. Left out, nothing is ended. */
  kill?: (pid: number) => void;
}

export class RenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RenderError";
  }
}

export const defaultRunner: ProcessRunner = (file, args, options) =>
  new Promise((resolve) => {
    const { signal, holdKillUntil } = options;
    let timedOut = false;
    let seen = "";
    let held = false;
    let grace: NodeJS.Timeout | undefined;
    const child = execFile(file, args, { env: options.env, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      clearTimeout(timer);
      clearTimeout(grace);
      signal?.removeEventListener("abort", stop);
      const failure = error as (NodeJS.ErrnoException & { code?: number | string }) | null;
      resolve({
        code: failure === null ? 0 : typeof failure.code === "number" ? failure.code : null,
        stdout: String(stdout ?? ""),
        stderr: String(stderr ?? "") || (failure !== null && typeof failure.code === "string" ? `${failure.code}: ${failure.message}` : ""),
        timedOut,
      });
    });
    child.stdout?.on("data", (chunk) => {
      seen += String(chunk);
      if (held && holdKillUntil?.test(seen)) child.kill();
    });
    const end = () => {
      if (held) return;
      if (holdKillUntil === undefined || holdKillUntil.test(seen)) {
        child.kill();
        return;
      }
      held = true;
      grace = setTimeout(() => child.kill(), options.holdKillMs ?? HOLD_KILL_MS);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      end();
    }, options.timeoutMs);
    // The signal is the turn's: a user who stops the agent must not leave an office
    // application converting in the background for minutes.
    const stop = () => end();
    if (signal?.aborted) stop();
    else signal?.addEventListener("abort", stop, { once: true });
  });

export function defaultEnvironment(): RenderEnvironment {
  return {
    platform: process.platform,
    env: process.env,
    run: defaultRunner,
    kill: (pid) => {
      try {
        process.kill(pid);
      } catch {
        // Already gone: what was wanted.
      }
    },
    isFile: async (file) => {
      try {
        const stat = await fs.stat(file);
        if (!stat.isFile()) return false;
        if (process.platform !== "win32") await fs.access(file, fsConstants.X_OK);
        return true;
      } catch {
        return false;
      }
    },
  };
}

/* ── Finding the converters ─────────────────────────────────────────────────── */

/** Path helpers for the platform being described, so Windows rules apply on Windows. */
function pathFor(platform: NodeJS.Platform): path.PlatformPath {
  return platform === "win32" ? path.win32 : path.posix;
}

/** `name` along PATH, with the Windows executable extensions tried. */
async function onPath(names: string[], environment: RenderEnvironment): Promise<string | undefined> {
  const p = pathFor(environment.platform);
  const pathValue = environment.env.PATH ?? environment.env.Path ?? "";
  const directories = pathValue.split(environment.platform === "win32" ? ";" : ":").filter(Boolean);
  const suffixes = environment.platform === "win32" ? [".exe", ".com"] : [""];
  for (const directory of directories) {
    for (const name of names) {
      for (const suffix of suffixes) {
        const candidate = p.join(directory, name + suffix);
        if (await environment.isFile(candidate)) return candidate;
      }
    }
  }
  return undefined;
}

async function firstExisting(candidates: string[], environment: RenderEnvironment): Promise<string | undefined> {
  for (const candidate of candidates) if (await environment.isFile(candidate)) return candidate;
  return undefined;
}

function programFilesDirs(environment: RenderEnvironment): string[] {
  const dirs = [environment.env.ProgramFiles, environment.env["ProgramFiles(x86)"], environment.env.ProgramW6432];
  return [...new Set(dirs.filter((dir): dir is string => typeof dir === "string" && dir !== ""))];
}

/**
 * Where LibreOffice lives. On Windows `soffice.com` comes first: it is the console
 * front end that waits for the conversion, where `soffice.exe` may return before
 * the PDF is written.
 */
export async function findLibreOffice(settings: RenderSettings, environment: RenderEnvironment): Promise<string | undefined> {
  if (settings.libreofficePath) return (await environment.isFile(settings.libreofficePath)) ? settings.libreofficePath : undefined;
  const p = pathFor(environment.platform);
  if (environment.platform === "win32") {
    const installed = programFilesDirs(environment).flatMap((dir) => [
      p.join(dir, "LibreOffice", "program", "soffice.com"),
      p.join(dir, "LibreOffice", "program", "soffice.exe"),
    ]);
    return (await firstExisting(installed, environment)) ?? (await onPath(["soffice"], environment));
  }
  if (environment.platform === "darwin") {
    const bundled = await firstExisting(["/Applications/LibreOffice.app/Contents/MacOS/soffice"], environment);
    if (bundled) return bundled;
  }
  return onPath(["soffice", "libreoffice"], environment);
}

export async function findOnlyOffice(settings: RenderSettings, environment: RenderEnvironment): Promise<string | undefined> {
  if (settings.onlyofficePath) return (await environment.isFile(settings.onlyofficePath)) ? settings.onlyofficePath : undefined;
  const p = pathFor(environment.platform);
  if (environment.platform === "win32") {
    const installed = programFilesDirs(environment).map((dir) => p.join(dir, "ONLYOFFICE", "DocumentBuilder", "docbuilder.exe"));
    return (await firstExisting(installed, environment)) ?? (await onPath(["docbuilder"], environment));
  }
  const installed = await firstExisting(["/opt/onlyoffice/documentbuilder/docbuilder"], environment);
  return installed ?? (await onPath(["documentbuilder", "docbuilder"], environment));
}

/* ── Converting to PDF ──────────────────────────────────────────────────────── */

/**
 * The PowerPoint conversion, as PowerShell. Paths arrive in environment variables, so
 * no file name is ever parsed as script.
 *
 * - `Presentations.Open(file, ReadOnly, Untitled, WithWindow)` takes MsoTriState
 *   values: -1 is msoTrue, 0 is msoFalse. `WithWindow` false keeps the deck out of
 *   sight; setting `Application.Visible` to false is refused by PowerPoint itself.
 * - `SaveAs(path, 32)`: 32 is ppSaveAsPDF.
 * - PowerPoint is a single instance shared with the user. It is only told to quit if
 *   nothing else is open in it — otherwise the user's own presentations would close.
 */
export const POWERPOINT_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$app = $null; $deck = $null",
  "try {",
  "  $app = New-Object -ComObject PowerPoint.Application",
  "  $deck = $app.Presentations.Open($env:PI_OUTPOST_RENDER_INPUT, -1, 0, 0)",
  "  $deck.SaveAs($env:PI_OUTPOST_RENDER_OUTPUT, 32)",
  "} finally {",
  "  if ($deck -ne $null) { $deck.Close() }",
  "  if ($app -ne $null -and $app.Presentations.Count -eq 0) { $app.Quit() }",
  "}",
].join("\n");

/**
 * Word through COM, read-only on a private copy and out of sight.
 *
 * From Microsoft's Word VBA reference (MicrosoftDocs/VBA-Docs):
 *
 * - `Documents.Open(FileName, ConfirmConversions, ReadOnly, AddToRecentFiles,
 *   PasswordDocument, PasswordTemplate, Revert, WritePasswordDocument,
 *   WritePasswordTemplate, Format, Encoding, Visible)`: no conversion dialog,
 *   read-only, not added to the recent files, `wdOpenFormatAuto` (0), invisible.
 * - `ExportAsFixedFormat(OutputFileName, ExportFormat, OpenAfterExport, OptimizeFor,
 *   Range, From, To, Item, IncludeDocProps, KeepIRM, CreateBookmarks)`:
 *   `wdExportFormatPDF` (17), not opened afterwards, `wdExportOptimizeForPrint` (0),
 *   `wdExportAllDocument` (0), `wdExportDocumentWithMarkup` (7) so tracked changes are
 *   drawn as LibreOffice draws them, and `wdExportCreateHeadingBookmarks` (1) — the
 *   headings become the PDF's outline, which is how the agent sees its chapters.
 * - Each table of contents is refreshed before the export. `ExportAsFixedFormat` draws
 *   a field's cached result, and a document written from a template carries the
 *   template's entries pointing at bookmarks that no longer exist — so the pages came
 *   out reading "Error! Bookmark not defined." where the contents belong. Word refreshes
 *   the table when a person opens the file; nothing refreshes it on this path. Failures
 *   are swallowed: a table that cannot refresh is not a reason to return no pages.
 * - `Close(wdDoNotSaveChanges)` (0). Word is told to quit only when no other document
 *   is open in it, so a user's own documents are never closed. The copy is opened
 *   read-only and never saved, so refreshing the table changes no file.
 * - `Quit([ref]0)`: Word declares `Quit`'s arguments ByRef, and PowerShell refuses a
 *   plain value for one ("argument 1 must be of type PSReference"). That throw lands in
 *   the `finally`, so the PDF is written and the script still exits non-zero — the
 *   conversion is discarded and the Word process is left running. `Close` takes its 0
 *   by value, which is why only this call needs the cast.
 * - The Word it starts is named on stdout (`startWordLines`), so that a script killed on
 *   a timeout does not leave it running (`stopStartedWord`).
 */
export const WORD_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$app = $null; $doc = $null",
  "try {",
  ...startWordLines(),
  "  $missing = [Type]::Missing",
  "  $doc = $app.Documents.Open($env:PI_OUTPOST_RENDER_INPUT, $false, $true, $false, $missing, $missing, $missing, $missing, $missing, 0, $missing, $false)",
  "  for ($i = 1; $i -le $doc.TablesOfContents.Count; $i++) { try { $doc.TablesOfContents.Item($i).Update() } catch { } }",
  "  $doc.ExportAsFixedFormat($env:PI_OUTPOST_RENDER_OUTPUT, 17, $false, 0, 0, 1, 1, 7, $true, $true, 1)",
  "} finally {",
  "  if ($doc -ne $null) { $doc.Close(0) }",
  "  if ($app -ne $null -and $app.Documents.Count -eq 0) { $app.Quit([ref]0) }",
  "}",
].join("\n");

/**
 * Starting Word, in a script, and saying which process it is.
 *
 * A script that runs out of time is killed, and its `finally` never runs: the Word it
 * started stays behind, invisible, holding the private copies open, until someone ends
 * it by hand — seen on every timeout, not only after a crash. COM gives no process id,
 * so the script lists the `WINWORD.EXE` processes before and after `New-Object` and
 * prints the new one. `New-Object` always starts a Word of its own, so that process is
 * never the user's; when more than one appeared (the user opened Word in that instant),
 * it prints `word-pid=unknown` rather than a guess.
 *
 * A script killed while `New-Object` is still starting Word prints nothing, and the Word
 * it asked for starts anyway — seen with a 1 s timeout. So the runner is told to hold
 * the end until the line is out (`WORD_STARTED_LINE`), which is why it is printed on
 * every path.
 */
export function startWordLines(): string[] {
  return [
    "  $running = @(Get-Process WINWORD -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })",
    "  $app = New-Object -ComObject Word.Application",
    "  $started = @(Get-Process WINWORD -ErrorAction SilentlyContinue | Where-Object { $running -notcontains $_.Id })",
    "  [Console]::Out.WriteLine('word-pid=' + $(if ($started.Count -eq 1) { $started[0].Id } else { 'unknown' }))",
  ];
}

/** The line `startWordLines` prints once Word is started: what a held end waits for. */
export const WORD_STARTED_LINE = /^word-pid=/m;
const STARTED_WORD = /^word-pid=(\d+)\s*$/m;

/**
 * Ends the Word a script started, when the script itself was ended — on a timeout, or
 * because the turn was stopped. A script that finished on its own closed its Word in
 * its `finally`, and is left alone.
 */
export function stopStartedWord(result: ProcessResult, environment: RenderEnvironment, signal?: AbortSignal): void {
  if (!result.timedOut && signal?.aborted !== true) return;
  const pid = STARTED_WORD.exec(result.stdout)?.[1];
  if (pid !== undefined) environment.kill?.(Number(pid));
}

/** The Document Builder script: open, save as PDF, close. Paths are JSON string literals. */
export function onlyOfficeScript(input: string, output: string): string {
  return [`builder.OpenFile(${JSON.stringify(input)}, "");`, `builder.SaveFile("pdf", ${JSON.stringify(output)});`, "builder.CloseFile();", ""].join("\n");
}

interface Attempt {
  renderer: RendererName;
  failure: string;
}

export function describeFailure(result: ProcessResult, timeoutMs: number): string {
  if (result.timedOut) return `did not finish within ${Math.round(timeoutMs / 1000)} s`;
  const detail = (result.stderr || result.stdout.replace(/^word-pid=\S*\s*$/gm, ""))
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-3)
    .join(" ");
  return detail !== "" ? detail : `exited with code ${result.code ?? "unknown"}`;
}

async function hasOutput(file: string): Promise<boolean> {
  try {
    return (await fs.stat(file)).size > 0;
  } catch {
    return false;
  }
}

/** Windows PowerShell, from `SystemRoot` rather than whatever PATH offers. */
export function powershellPath(environment: RenderEnvironment): string {
  return environment.env.SystemRoot
    ? path.win32.join(environment.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
    : "powershell.exe";
}

/** The arguments that run a fixed script: no profile, no prompt, no execution policy in the way. */
export function powershellArgs(script: string): string[] {
  return ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script];
}

async function convertWith(
  renderer: RendererName,
  input: string,
  workDir: string,
  settings: RenderSettings,
  environment: RenderEnvironment,
  signal: AbortSignal | undefined,
): Promise<{ pdf: string } | { failure: string }> {
  // LibreOffice names its output after the input; the others are told this name.
  const output = path.join(workDir, `${path.basename(input, path.extname(input))}.pdf`);
  if (renderer === "powerpoint" || renderer === "word") {
    const application = renderer === "word" ? "Word" : "PowerPoint";
    if (environment.platform !== "win32") return { failure: `${application} automation is only available on Windows` };
    const result = await environment.run(
      powershellPath(environment),
      powershellArgs(renderer === "word" ? WORD_SCRIPT : POWERPOINT_SCRIPT),
      {
        env: { ...environment.env, PI_OUTPOST_RENDER_INPUT: input, PI_OUTPOST_RENDER_OUTPUT: output },
        timeoutMs: settings.timeoutMs,
        signal,
        ...(renderer === "word" ? { holdKillUntil: WORD_STARTED_LINE } : {}),
      },
    );
    // PowerPoint is one instance shared with the user: only a Word of the script's own is ended.
    if (renderer === "word") stopStartedWord(result, environment, signal);
    if (result.code === 0 && (await hasOutput(output))) return { pdf: output };
    return { failure: describeFailure(result, settings.timeoutMs) };
  }

  if (renderer === "libreoffice") {
    const soffice = await findLibreOffice(settings, environment);
    if (soffice === undefined) {
      return { failure: settings.libreofficePath ? `no executable at ${settings.libreofficePath}` : "LibreOffice is not installed (no soffice found)" };
    }
    // A private profile: a user's running LibreOffice otherwise swallows the request,
    // and a profile that cannot be created aborts the conversion outright.
    const profile = pathToFileURL(path.join(workDir, "profile")).href;
    const result = await environment.run(
      soffice,
      [`-env:UserInstallation=${profile}`, "--headless", "--norestore", "--nolockcheck", "--convert-to", "pdf", "--outdir", workDir, input],
      {
        env: environment.platform === "win32" ? environment.env : { ...environment.env, SAL_USE_VCLPLUGIN: "svp" },
        timeoutMs: settings.timeoutMs,
        signal,
      },
    );
    if (await hasOutput(output)) return { pdf: output };
    return { failure: describeFailure(result, settings.timeoutMs) };
  }

  const docbuilder = await findOnlyOffice(settings, environment);
  if (docbuilder === undefined) {
    return { failure: settings.onlyofficePath ? `no executable at ${settings.onlyofficePath}` : "ONLYOFFICE Document Builder is not installed (no docbuilder found)" };
  }
  const script = path.join(workDir, "render.docbuilder");
  await fs.writeFile(script, onlyOfficeScript(input, output), "utf8");
  const result = await environment.run(docbuilder, [script], { env: environment.env, timeoutMs: settings.timeoutMs, signal });
  if (await hasOutput(output)) return { pdf: output };
  return { failure: describeFailure(result, settings.timeoutMs) };
}

/**
 * The converters worth trying for a choice, in order.
 *
 * `word` and `powerpoint` name the application for their own kind of file; asked of the
 * other kind, they fall back to what `auto` would try.
 */
export function renderersFor(choice: RendererChoice, platform: NodeJS.Platform, kind: OfficeKind = "presentation"): RendererName[] {
  const own: RendererName = kind === "document" ? "word" : "powerpoint";
  const other: RendererName = kind === "document" ? "powerpoint" : "word";
  if (choice !== "auto" && choice !== other) return [choice];
  return platform === "win32" ? [own, "libreoffice", "onlyoffice"] : ["libreoffice", "onlyoffice"];
}

export interface PdfConversion {
  pdf: Buffer;
  renderer: RendererName;
  /** Converters tried before this one, and why each failed. */
  skipped: Attempt[];
}

/**
 * A deck or a document as a PDF drawn by an office application.
 *
 * The file is copied into a private temporary directory first (`deck.pptx`,
 * `document.docx`): the converters name their output after their input and write it
 * beside them, and neither belongs in the user's folder.
 */
async function convertToPdf(
  kind: OfficeKind,
  source: string,
  settings: RenderSettings,
  environment: RenderEnvironment,
  signal: AbortSignal | undefined,
): Promise<PdfConversion> {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-outpost-render-"));
  try {
    const input = path.join(workDir, kind === "document" ? "document.docx" : "deck.pptx");
    await fs.copyFile(source, input);
    const attempts: Attempt[] = [];
    for (const renderer of renderersFor(settings.renderer, environment.platform, kind)) {
      // Stopped: neither this converter nor the next one is started.
      if (signal?.aborted) throw new RenderError("The rendering was stopped.");
      const outcome = await convertWith(renderer, input, workDir, settings, environment, signal);
      if ("pdf" in outcome) return { pdf: await fs.readFile(outcome.pdf), renderer, skipped: attempts };
      attempts.push({ renderer, failure: outcome.failure });
    }
    const own = kind === "document" ? "Word" : "PowerPoint";
    throw new RenderError(
      [
        `No office application could render the ${kind}:`,
        ...attempts.map((attempt) => `- ${attempt.renderer}: ${attempt.failure}`),
        `Install LibreOffice (or, on Windows, ${own}; or ONLYOFFICE Document Builder), ` +
          'or point "office.libreofficePath" / "office.onlyofficePath" in the configuration at one.',
      ].join("\n"),
    );
  } finally {
    // Retried: a Word just ended may still hold the copy for a moment.
    await removeTree(workDir, { maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}

/** The presentation as a PDF drawn by an office application. */
export async function convertPresentationToPdf(
  source: string,
  settings: RenderSettings,
  environment: RenderEnvironment = defaultEnvironment(),
  signal?: AbortSignal,
): Promise<PdfConversion> {
  return convertToPdf("presentation", source, settings, environment, signal);
}

/** The Word document as a PDF drawn by an office application. */
export async function convertDocumentToPdf(
  source: string,
  settings: RenderSettings,
  environment: RenderEnvironment = defaultEnvironment(),
  signal?: AbortSignal,
): Promise<PdfConversion> {
  return convertToPdf("document", source, settings, environment, signal);
}

/* ── Rasterising ────────────────────────────────────────────────────────────── */

// Re-exported so the callers and tests that reach for it here still find it; the
// module-level comment in canvas.ts says why the implementation moved.
export { loadCanvas };

/**
 * An SVG drawn to a PNG of the given size, or `null` without a canvas.
 *
 * SECURITY: the SVG is handed over as bytes. `loadImage` also accepts a string —
 * which it treats as a file path or a URL — so a string must never reach it.
 */
export async function rasterizeSvg(svg: Buffer, width: number, height: number): Promise<Buffer | null> {
  const canvasModule = loadCanvas();
  if (canvasModule === null) return null;
  try {
    const image = await canvasModule.loadImage(Buffer.from(svg));
    const canvas = canvasModule.createCanvas(width, height);
    canvas.getContext("2d").drawImage(image, 0, 0, width, height);
    return await canvas.encode("png");
  } catch {
    return null;
  }
}

export interface RenderedPage {
  page: number;
  png: Buffer;
  width: number;
  height: number;
}

interface RenderablePage {
  getViewport(options: { scale: number }): { width: number; height: number };
  render(options: { canvas: unknown; viewport: unknown }): { promise: Promise<void> };
}

/**
 * Pages of a PDF as PNGs `width` pixels wide, or `null` when this install has no
 * canvas to draw on. Pages outside the document are skipped.
 */
export async function rasterizePdf(pdf: Buffer, pages: number[], width: number): Promise<{ pageCount: number; images: RenderedPage[] } | null> {
  const canvasModule = loadCanvas();
  if (canvasModule === null) return null;
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({
    data: new Uint8Array(pdf),
    useWorkerFetch: false,
    useSystemFonts: false,
    disableAutoFetch: true,
    ...pdfjsAssetDirs(),
    cMapPacked: true,
    CanvasFactory: canvasFactory(canvasModule),
  });
  try {
    const doc = await task.promise;
    const images: RenderedPage[] = [];
    for (const number of pages) {
      if (number < 1 || number > doc.numPages) continue;
      const page = (await doc.getPage(number)) as unknown as RenderablePage;
      const natural = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / natural.width });
      const canvas = canvasModule.createCanvas(Math.round(viewport.width), Math.round(viewport.height));
      const context = canvas.getContext("2d");
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, Math.round(viewport.width), Math.round(viewport.height));
      await page.render({ canvas, viewport }).promise;
      images.push({ page: number, png: await canvas.encode("png"), width: Math.round(viewport.width), height: Math.round(viewport.height) });
    }
    return { pageCount: doc.numPages, images };
  } finally {
    await task.destroy().catch(() => {});
  }
}

/** How many pages the PDF has, without drawing any — for when there is no canvas. */
export async function countPdfPages(pdf: Buffer): Promise<number> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: new Uint8Array(pdf), useWorkerFetch: false, useSystemFonts: false, disableAutoFetch: true, ...pdfjsAssetDirs() });
  try {
    return (await task.promise).numPages;
  } finally {
    await task.destroy().catch(() => {});
  }
}

/* ── Checking what was drawn ────────────────────────────────────────────────── */

export interface SlideFinding {
  slide: number;
  /** Paragraphs the slide holds that the rendered page does not show in full. */
  missing: string[];
  /** Text drawn within a hair of the page's edge — usually a box that overflowed. */
  atEdge: boolean;
}

interface TextItem {
  str?: string;
  width?: number;
  transform?: number[];
}

/** Letters and digits only: line wrapping, hyphen-free spacing and bullet glyphs do not count. */
export function comparable(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[\s •▪◦‣∙·–—-]+/g, "");
}

/**
 * Compare each slide's paragraphs with the text an office application drew on the
 * matching page.
 *
 * Text that runs past the bottom of a slide is clipped out of the PDF entirely, so a
 * paragraph the slide holds but the page does not is text the audience will not see.
 * The comparison ignores whitespace and bullet glyphs, because the renderer wraps
 * lines and draws bullets in its own way; what is left has to match.
 */
export async function findUnreadableText(pdf: Buffer, expected: string[][], slides: number[]): Promise<SlideFinding[]> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: new Uint8Array(pdf), useWorkerFetch: false, useSystemFonts: false, disableAutoFetch: true, ...pdfjsAssetDirs() });
  try {
    const doc = await task.promise;
    const findings: SlideFinding[] = [];
    for (const slide of slides) {
      if (slide < 1 || slide > doc.numPages) continue;
      const page = await doc.getPage(slide);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      let drawn = "";
      let atEdge = false;
      for (const raw of content.items as TextItem[]) {
        if (typeof raw.str !== "string" || raw.str.trim() === "" || !Array.isArray(raw.transform)) continue;
        drawn += raw.str;
        const x = raw.transform[4];
        const y = raw.transform[5];
        const right = x + (typeof raw.width === "number" ? raw.width : 0);
        // PDF space: y grows upwards from the bottom of the page.
        if (y < viewport.height * 0.015 || right > viewport.width * 0.99 || x < 0) atEdge = true;
      }
      const shown = comparable(drawn);
      const missing = (expected[slide - 1] ?? []).filter((paragraph) => {
        const wanted = comparable(paragraph);
        return wanted !== "" && !shown.includes(wanted);
      });
      if (missing.length > 0 || atEdge) findings.push({ slide, missing, atEdge });
    }
    return findings;
  } finally {
    await task.destroy().catch(() => {});
  }
}

/* ── Checking a document ────────────────────────────────────────────────────── */

export interface DocumentCheck {
  pageCount: number;
  /** Body paragraphs no page shows. */
  missing: string[];
  /** The PDF's outline — the headings, when the renderer turns them into bookmarks. */
  outline: Array<{ title: string; depth: number }>;
}

/**
 * Compare a document's paragraphs with the text of the whole rendering, and read the
 * PDF's outline.
 *
 * A document flows: text that does not fit moves to the next page rather than off the
 * edge, so the check is against every page at once. What it catches is text that is
 * not drawn at all — hidden by a style, lost in a field, dropped by a converter.
 */
export async function checkDocumentPdf(pdf: Buffer, paragraphs: string[]): Promise<DocumentCheck> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: new Uint8Array(pdf), useWorkerFetch: false, useSystemFonts: false, disableAutoFetch: true, ...pdfjsAssetDirs() });
  try {
    const doc = await task.promise;
    let drawn = "";
    for (let page = 1; page <= doc.numPages; page++) {
      const content = await (await doc.getPage(page)).getTextContent();
      for (const raw of content.items as TextItem[]) if (typeof raw.str === "string") drawn += raw.str;
    }
    const shown = comparable(drawn);
    const missing = paragraphs.filter((paragraph) => {
      const wanted = comparable(paragraph);
      return wanted !== "" && !shown.includes(wanted);
    });
    const outline: Array<{ title: string; depth: number }> = [];
    const walk = (items: Array<{ title: string; items?: unknown[] }> | null | undefined, depth: number) => {
      for (const item of items ?? []) {
        outline.push({ title: item.title, depth });
        walk(item.items as Array<{ title: string; items?: unknown[] }> | undefined, depth + 1);
      }
    };
    walk((await doc.getOutline()) as Array<{ title: string; items?: unknown[] }> | null, 0);
    return { pageCount: doc.numPages, missing, outline };
  } finally {
    await task.destroy().catch(() => {});
  }
}
