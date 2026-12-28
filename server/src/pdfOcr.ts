/**
 * OCR of a page image with the Windows built-in engine (WinRT `OcrEngine`) — the
 * same engine Edge's PDF reader and PowerToys Text Extractor use, on-device, in
 * the user profile's OCR languages.
 *
 * SECURITY: exactly like `docxCompare.ts`, nothing here takes a command line from
 * the model. One constant script, spawned through the host's Windows PowerShell;
 * the image path travels in an environment variable; the image is a private copy
 * in a temporary directory that is removed afterwards. This is the server's own
 * render/automation channel, not the agent's "outside the sandbox" grant — the
 * sandbox confines the agent's shell, not the server.
 *
 * Host note (probed on a real Windows machine, scripts/probes/windows-ocr-page.ps1):
 * Windows PowerShell 5.1 loads the WinRT projections but exposes neither `.AsTask()`
 * nor `GetResults()` on a raw async op, so each `IAsyncOperation<T>` is bridged to
 * a Task via the generic `System.WindowsRuntimeSystemExtensions.AsTask<T>` invoked
 * by reflection. pwsh 7 may refuse to load WinRT projections at all, which is why
 * `powershellPath` (Windows PowerShell 5.1) is the host here.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  defaultEnvironment,
  describeFailure,
  powershellArgs,
  powershellPath,
  type RenderEnvironment,
} from "./presentationRender.ts";
import { removeTree } from "./removeTree.ts";

/** Why an OCR attempt did not produce text. */
export type OcrFailure = "unavailable" | "failed";

export class OcrError extends Error {
  readonly reason: OcrFailure;
  constructor(reason: OcrFailure, message: string) {
    super(message);
    this.name = "OcrError";
    this.reason = reason;
  }
}

/** OCR one PNG page image and return the recognized text. */
export type OcrRunner = (png: Buffer, timeoutMs: number, signal?: AbortSignal) => Promise<string>;

/**
 * The fixed PowerShell script, as `docxCompare.ts` keeps its Word script. Diagnostics
 * (available languages) go to stderr; stdout carries only the recognized text, so a
 * caller can return it verbatim. A missing OCR language pack exits 1 with a named
 * message on stderr, and so does a PowerShell an application-control policy
 * (AppLocker, WDAC) holds in ConstrainedLanguage mode: there `Add-Type` and the
 * WinRT reflection below are refused, which would otherwise surface as an opaque
 * script error on every page.
 */
export const OCR_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
  "if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') {",
  "  [Console]::Error.WriteLine('PowerShell language mode: ' + $ExecutionContext.SessionState.LanguageMode)",
  "  exit 1",
  "}",
  "Add-Type -AssemblyName System.Runtime.WindowsRuntime",
  "[Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime] | Out-Null",
  "[Windows.Media.Ocr.OcrEngine, Windows.Media, ContentType=WindowsRuntime] | Out-Null",
  "[Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType=WindowsRuntime] | Out-Null",
  "[Windows.Storage.Streams.IRandomAccessStream, Windows.Storage, ContentType=WindowsRuntime] | Out-Null",
  "[Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics, ContentType=WindowsRuntime] | Out-Null",
  "$asTaskOp = [System.WindowsRuntimeSystemExtensions].GetMethods() |",
  "  Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Length -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } |",
  "  Select-Object -First 1",
  "function Wait-WinRt($operation, [type]$resultType) {",
  "  $task = $asTaskOp.MakeGenericMethod($resultType).Invoke($null, @(, $operation))",
  "  if (-not $task.Wait(120000)) { throw 'WinRT operation did not complete in 120 s' }",
  "  return $task.Result",
  "}",
  "$image = $env:PI_OUTPOST_OCR_IMAGE",
  "if (-not $image) { [Console]::Error.WriteLine('PI_OUTPOST_OCR_IMAGE is not set'); exit 1 }",
  "$image = $image -replace '/', '\\'   # WinRT rejects forward slashes",
  "$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()",
  "if ($null -eq $engine) {",
  "  [Console]::Error.WriteLine('No OCR language is installed for this Windows profile')",
  "  exit 1",
  "}",
  "$langs = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag })",
  "[Console]::Error.WriteLine('OCR languages available: ' + ($langs -join ', '))",
  "$file = Wait-WinRt ([Windows.Storage.StorageFile]::GetFileFromPathAsync($image)) ([Windows.Storage.StorageFile])",
  "$stream = Wait-WinRt ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])",
  "try {",
  "  $decoder = Wait-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])",
  "  $bitmap = Wait-WinRt ($decoder.GetSoftwareBitmapAsync(",
  "    [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,",
  "    [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied",
  "  )) ([Windows.Graphics.Imaging.SoftwareBitmap])",
  "  $result = Wait-WinRt ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])",
  // One line per recognized line: `OcrResult.Text` joins them with spaces, which runs
  // a title into the paragraph under it.
  "  [Console]::Out.Write((@($result.Lines | ForEach-Object { $_.Text }) -join \"`n\"))",
  "} finally {",
  "  $stream.Dispose()",
  "}",
].join("\n");

/** The runner when the host can OCR, `null` when it cannot (not Windows). */
export function windowsOcrRunner(environment: RenderEnvironment = defaultEnvironment()): OcrRunner | null {
  if (environment.platform !== "win32") return null;
  return (png, timeoutMs, signal) => ocrPngWithWindowsEngine(png, { timeoutMs, environment, signal });
}

/**
 * OCR one PNG page image. The image is copied into a private temporary directory,
 * OCR-ized there, and the directory is removed afterwards — nothing is written
 * beside the user's files.
 */
export async function ocrPngWithWindowsEngine(
  png: Buffer,
  settings: { timeoutMs: number; environment: RenderEnvironment; signal?: AbortSignal },
): Promise<string> {
  const { environment } = settings;
  if (environment.platform !== "win32") {
    throw new OcrError("unavailable", "The Windows OCR engine is only available on Windows.");
  }
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-outpost-ocr-"));
  try {
    const image = path.join(workDir, "page.png");
    await fs.writeFile(image, png);
    if (settings.signal?.aborted) throw new OcrError("failed", "The OCR was stopped.");
    const result = await environment.run(powershellPath(environment), powershellArgs(OCR_SCRIPT), {
      env: { ...environment.env, PI_OUTPOST_OCR_IMAGE: image },
      timeoutMs: settings.timeoutMs,
      signal: settings.signal,
    });
    if (settings.signal?.aborted) throw new OcrError("failed", "The OCR was stopped.");
    if (result.timedOut) {
      throw new OcrError("failed", `Windows OCR did not finish within ${Math.round(settings.timeoutMs / 1000)} s.`);
    }
    if (result.code !== 0) {
      const stderr = result.stderr.trim();
      if (/No OCR language/i.test(stderr)) {
        throw new OcrError("unavailable", "No OCR language pack is installed for this Windows profile.");
      }
      const languageMode = /PowerShell language mode: (\w+)/.exec(stderr);
      if (languageMode !== null) {
        throw new OcrError(
          "unavailable",
          `PowerShell runs in ${languageMode[1]} mode here, set by an application-control policy (AppLocker or WDAC); the Windows OCR engine cannot be reached from it.`,
        );
      }
      throw new OcrError("failed", stderr.split(/\r?\n/)[0] || describeFailure(result, settings.timeoutMs));
    }
    return result.stdout;
  } finally {
    // Retried: a just-ended engine may still hold the copy for a moment.
    await removeTree(workDir, { maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}
