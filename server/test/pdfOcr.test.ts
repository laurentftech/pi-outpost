/**
 * Windows OCR of textless PDF pages: the fixed-script runner (pdfOcr.ts) and the
 * extraction route that calls it (pdf.ts). The engine itself is stubbed — these
 * tests run on every platform; scripts/probes/windows-ocr-pdf.mts covers the real
 * engine on Windows.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, test } from "node:test";

import { extractPdf, PER_PAGE_TIMEOUT_MS } from "../src/pdf.ts";
import { ocrPngWithWindowsEngine, OcrError, OCR_SCRIPT, windowsOcrRunner, type OcrRunner } from "../src/pdfOcr.ts";
import { rasterizePdf, type RenderEnvironment, type ProcessResult } from "../src/presentationRender.ts";

describe("the real Windows engine", () => {
  // Run where the engine exists: on Windows, with an OCR language pack. Elsewhere, and on
  // a Windows without a pack, the test says why it did not run instead of passing quietly.
  test("ScannedPageIsOcredOnWindows: a scan of French text comes back line by line, with its accents", async (t) => {
    const runner = windowsOcrRunner();
    if (runner === null) return t.skip("the Windows OCR engine exists only on Windows");
    const bytes = await readFile(path.join(FIXTURES, "pdf-scan-text.pdf"));
    let unavailable: string | undefined;
    const result = await extractPdf(new Uint8Array(bytes), {
      ocr: {
        run: async (png, timeoutMs) => {
          try {
            return await runner(png, timeoutMs);
          } catch (error) {
            if (error instanceof OcrError && error.reason === "unavailable") unavailable = error.message;
            throw error;
          }
        },
        perPageTimeoutMs: PER_PAGE_TIMEOUT_MS * 4,
        rasterizePage: async (page) => (await rasterizePdf(bytes, [page], 1600))?.images[0]?.png ?? null,
      },
    });
    if (unavailable !== undefined) return t.skip(`Windows OCR is unavailable on this host: ${unavailable}`);
    assert.deepEqual(result.ocrPages, [1]);
    assert.match(result.markdown, /Recognized by Windows OCR/);
    assert.match(result.markdown, /Rapport trimestriel\n/, "the title keeps its own line");
    assert.match(result.markdown, /toutes les régions/);
    // The engine reads in the profile's OCR language: an English one (CI's runner) reads
    // "coûts" as "coüts". The line itself must still come back, on its own.
    assert.match(result.markdown, /\nLes co.ts restent stables sur un an\./);
    assert.match(result.markdown, /Page 1 was read with Windows OCR/);
  });
});

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

async function fixture(name: string): Promise<Uint8Array> {
  return new Uint8Array(await readFile(path.join(FIXTURES, `${name}.pdf`)));
}

/** A 1×1 PNG, enough as a rasterize stub. */
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function ocrError(reason: "unavailable" | "failed", message: string): OcrError {
  return new OcrError(reason, message);
}

describe("extractPdf with a stubbed OCR runner", () => {
  test("a textless page is OCR-ized, and its section is marked as OCR output", async () => {
    const result = await extractPdf(await fixture("pdf-scan"), {
      ocr: {
        run: async () => "Texte reconnu par OCR",
        rasterizePage: async () => TINY_PNG,
      },
    });
    assert.match(result.markdown, /Recognized by Windows OCR/);
    assert.match(result.markdown, /Texte reconnu par OCR/);
    assert.deepEqual(result.ocrPages, [1]);
    assert.match(result.markdown, /read with Windows OCR/);
    assert.doesNotMatch(result.markdown, /no text layer/i);
  });

  test("a mixed document OCR-izes only its textless pages", async () => {
    const seen: number[] = [];
    const result = await extractPdf(await fixture("pdf-text-then-image"), {
      ocr: {
        run: async () => "texte du scan",
        rasterizePage: async (page) => {
          seen.push(page);
          return TINY_PNG;
        },
      },
    });
    assert.match(result.markdown, /Cover page with real text/);
    assert.deepEqual(result.ocrPages, [2]);
    assert.deepEqual(seen, [2], "the text-bearing page is never sent to OCR");
  });

  test("an unavailable engine falls back to the no-text-layer route with a one-line notice", async () => {
    const result = await extractPdf(await fixture("pdf-scan"), {
      ocr: {
        run: async () => {
          throw ocrError("unavailable", "No OCR language pack is installed for this Windows profile.");
        },
        rasterizePage: async () => TINY_PNG,
      },
    });
    assert.match(result.markdown, /OCR was unavailable on this machine \(No OCR language pack/);
    assert.match(result.markdown, /no text layer/i);
    assert.match(result.markdown, /pdf_render/);
    assert.equal(result.ocrPages, undefined);
  });

  test("a failed page (budget, engine error) falls back without failing the document", async () => {
    const result = await extractPdf(await fixture("pdf-text-then-image"), {
      ocr: {
        run: async () => {
          throw ocrError("failed", "Windows OCR did not finish within 5 s.");
        },
        rasterizePage: async () => TINY_PNG,
      },
    });
    assert.match(result.markdown, /Cover page with real text/, "the text page is unaffected");
    assert.match(result.markdown, /No text layer on page 2/);
    assert.equal(result.ocrPages, undefined);
  });

  test("empty OCR output is not presented as content", async () => {
    const result = await extractPdf(await fixture("pdf-scan"), {
      ocr: {
        run: async () => "   ",
        rasterizePage: async () => TINY_PNG,
      },
    });
    assert.equal(result.ocrPages, undefined);
    assert.match(result.markdown, /no text layer/i);
  });

  test("OCR without a rasterizer does nothing, and does not claim it ran", async () => {
    const result = await extractPdf(await fixture("pdf-scan"), {
      ocr: { run: async () => "never called" },
    });
    assert.match(result.markdown, /no text layer/i);
    assert.match(result.markdown, /OCR did not run here/);
    assert.equal(result.ocrPages, undefined);
  });

  test("no ocr option keeps the text-layer-only behavior", async () => {
    const result = await extractPdf(await fixture("pdf-scan"));
    assert.match(result.markdown, /OCR is off or not available on this host/);
    assert.equal(result.ocrPages, undefined);
  });

  test("UnavailableStopsRetrying: once the engine is unavailable, no later page is sent to it", async () => {
    let calls = 0;
    const result = await extractPdf(await fixture("pdf-scan-three"), {
      ocr: {
        run: async () => {
          calls++;
          throw ocrError("unavailable", "No OCR language pack is installed for this Windows profile.");
        },
        rasterizePage: async () => TINY_PNG,
      },
    });
    assert.equal(calls, 1, "three textless pages, one attempt");
    assert.match(result.markdown, /no extractable text layer \(pages 1-3\)/);
    assert.match(result.markdown, /OCR was unavailable on this machine/);
  });

  test("a failed engine says it read nothing, not that it ran on the pages", async () => {
    const result = await extractPdf(await fixture("pdf-scan-three"), {
      ocr: {
        run: async () => {
          throw ocrError("failed", "Windows OCR did not finish within 5 s.");
        },
        rasterizePage: async () => TINY_PNG,
      },
    });
    assert.match(result.markdown, /Windows OCR read no text here/);
    assert.doesNotMatch(result.markdown, /OCR ran on/);
  });

  test("OcrPageCapIsReported: pages past the per-call cap are named as not OCR-ized", async () => {
    const seen: number[] = [];
    const result = await extractPdf(await fixture("pdf-scan-three"), {
      ocr: {
        run: async () => "texte reconnu",
        rasterizePage: async (page) => {
          seen.push(page);
          return TINY_PNG;
        },
        maxPages: 2,
      },
    });
    assert.deepEqual(seen, [1, 2], "the third page is never drawn nor sent");
    assert.deepEqual(result.ocrPages, [1, 2]);
    assert.match(result.markdown, /OCR stops after 2 pages in one call: page 3 was not OCR-ized/);
  });
});

describe("an OCR-read page keeps the pictures it draws", () => {
  /** One page's section of the markdown, up to the next page or the notes. */
  function pageSection(markdown: string, page: number): string {
    const start = markdown.indexOf(`## Page ${page}\n`);
    assert.notEqual(start, -1, `page ${page} has a section`);
    const rest = markdown.slice(start + 1);
    const end = rest.search(/\n## Page |\n> /);
    return end === -1 ? rest : rest.slice(0, end);
  }

  test("OcrPageKeepsItsPictures: the OCR text comes first, then the page's picture marker, and the picture can be returned", async () => {
    const result = await extractPdf(await fixture("pdf-text-then-image"), {
      pictures: "all",
      ocr: { run: async () => "texte du scan", rasterizePage: async () => TINY_PNG },
    });
    assert.deepEqual(result.ocrPages, [2]);
    const page2 = pageSection(result.markdown, 2);
    assert.match(page2, /Recognized by Windows OCR[\s\S]*texte du scan[\s\S]*_The page draws:_\n\n\[picture 1: JPEG 8×8\]/);
    assert.doesNotMatch(pageSection(result.markdown, 1), /\[picture/, "the text page draws nothing");
    assert.match(
      result.markdown,
      /> OCR returns words only: the picture named on OCR-read page 2 may hold what it does not render .*Ask for it with images/,
    );
    assert.equal(result.pictures.length, 1);
    assert.equal(result.pictures[0].number, 1);
    assert.ok((result.pictures[0].bytes?.length ?? 0) > 0, "the named picture is the one returned");
  });

  test("OcrPageKeepsItsPictures: several OCR-read pages with pictures get a plural note naming those pages", async () => {
    const result = await extractPdf(await fixture("pdf-scan-pictures"), {
      ocr: { run: async () => "texte du scan", rasterizePage: async () => TINY_PNG },
    });
    assert.deepEqual(result.ocrPages, [1, 3]);
    // Page 1 draws two pictures: both named, the upper one first.
    assert.match(pageSection(result.markdown, 1), /texte du scan\n\n_The page draws:_\n\n\[picture 1: JPEG 8×8\]\n\n\[picture 2: PNG 16×8\]/);
    assert.doesNotMatch(pageSection(result.markdown, 2), /\[picture|The page draws/, "the text page is not OCR-read and draws nothing");
    assert.match(pageSection(result.markdown, 3), /texte du scan\n\n_The page draws:_\n\n\[picture 3: JPEG 8×8\]/);
    assert.match(
      result.markdown,
      /> OCR returns words only: the pictures named on OCR-read pages 1, 3 may hold what it does not render .*Ask for them with images/,
    );
    assert.equal(result.markdown.match(/OCR returns words only/g)?.length, 1, "one note for the document, not one per page");
  });

  test("OcrPageKeepsItsPictures: one OCR-read page with two pictures says page, singular, and pictures, plural", async () => {
    const result = await extractPdf(await fixture("pdf-scan-pictures"), {
      pages: "1",
      ocr: { run: async () => "texte du scan", rasterizePage: async () => TINY_PNG },
    });
    assert.deepEqual(result.ocrPages, [1]);
    assert.match(result.markdown, /> OCR returns words only: the pictures named on OCR-read page 1 may hold .*Ask for them with images/);
  });

  test("OcrPageKeepsItsPictures: a JBIG2 scan read by OCR is still named, decoded, under the text", async () => {
    const result = await extractPdf(await fixture("pdf-scan-jbig2"), {
      ocr: { run: async () => "Texte du scan lisible", rasterizePage: async () => TINY_PNG },
    });
    const page1 = pageSection(result.markdown, 1);
    assert.match(page1, /Texte du scan lisible[\s\S]*\[picture 1: /);
    assert.doesNotMatch(page1, /not in the page's object store/);
  });

  test("OcrPageKeepsItsPictures: a drawn page with no picture gets no picture line and no note", async () => {
    const result = await extractPdf(await fixture("pdf-scan"), {
      ocr: { run: async () => "texte", rasterizePage: async () => TINY_PNG },
    });
    assert.deepEqual(result.ocrPages, [1]);
    assert.doesNotMatch(result.markdown, /The page draws|OCR returns words only|\[picture/);
  });

  test("OcrPageKeepsItsPictures: tables mode names no picture, as on any other page", async () => {
    const result = await extractPdf(await fixture("pdf-text-then-image"), {
      mode: "tables",
      ocr: { run: async () => "texte du scan", rasterizePage: async () => TINY_PNG },
    });
    assert.deepEqual(result.ocrPages, [2]);
    assert.doesNotMatch(result.markdown, /The page draws|OCR returns words only|\[picture/);
  });
});

describe("ocrPngWithWindowsEngine (fake host)", () => {
  function fakeEnvironment(platform: NodeJS.Platform, run: RenderEnvironment["run"]): RenderEnvironment {
    return { platform, env: { SystemRoot: "C:\\Windows" }, run, isFile: async () => true };
  }

  function okRun(captured: { argv?: string[]; env?: NodeJS.ProcessEnv }): RenderEnvironment["run"] {
    return async (file, args, options) => {
      captured.argv = [file, ...args];
      captured.env = options.env;
      return { code: 0, stdout: "texte reconnu", stderr: "OCR languages available: fr-FR", timedOut: false } satisfies ProcessResult;
    };
  }

  test("runs the fixed script with the image path only in the environment, and returns stdout", async () => {
    const captured: { argv?: string[]; env?: NodeJS.ProcessEnv } = {};
    const text = await ocrPngWithWindowsEngine(TINY_PNG, {
      timeoutMs: 5_000,
      environment: fakeEnvironment("win32", okRun(captured)),
    });
    assert.equal(text, "texte reconnu");
    const [file, ...args] = captured.argv ?? [];
    assert.match(file, /WindowsPowerShell\\v1\.0\\powershell\.exe$/);
    assert.deepEqual(args.slice(0, 4), ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass"]);
    assert.ok(args.includes(OCR_SCRIPT), "the script is the constant, not model input");
    assert.match(String(captured.env?.PI_OUTPOST_OCR_IMAGE), /pi-outpost-ocr-.*page\.png$/);
  });

  test("removes its temporary directory afterwards", async () => {
    const before = new Set(await readdir(os.tmpdir()));
    await ocrPngWithWindowsEngine(TINY_PNG, { timeoutMs: 5_000, environment: fakeEnvironment("win32", okRun({})) });
    const after = await readdir(os.tmpdir());
    const leftovers = after.filter((name) => name.startsWith("pi-outpost-ocr-") && !before.has(name));
    assert.deepEqual(leftovers, []);
  });

  test("refuses off Windows", async () => {
    await assert.rejects(
      ocrPngWithWindowsEngine(TINY_PNG, { timeoutMs: 5_000, environment: fakeEnvironment("linux", okRun({})) }),
      (error: unknown) => error instanceof OcrError && error.reason === "unavailable",
    );
  });

  test("RestrictedPowerShellIsUnavailable: a ConstrainedLanguage PowerShell is an unavailable naming the policy", async () => {
    assert.match(OCR_SCRIPT, /LanguageMode -ne 'FullLanguage'/, "the script checks before it loads WinRT");
    assert.ok(OCR_SCRIPT.indexOf("LanguageMode") < OCR_SCRIPT.indexOf("Add-Type"));
    const run: RenderEnvironment["run"] = async () => ({
      code: 1,
      stdout: "",
      stderr: "PowerShell language mode: ConstrainedLanguage",
      timedOut: false,
    });
    await assert.rejects(
      ocrPngWithWindowsEngine(TINY_PNG, { timeoutMs: 5_000, environment: fakeEnvironment("win32", run) }),
      (error: unknown) =>
        error instanceof OcrError && error.reason === "unavailable" && /ConstrainedLanguage/.test(error.message) && /AppLocker or WDAC/.test(error.message),
    );
  });

  test("the call's signal reaches the process that runs the engine", async () => {
    const controller = new AbortController();
    let seen: AbortSignal | undefined;
    const run: RenderEnvironment["run"] = async (_file, _args, options) => {
      seen = options.signal;
      return { code: 0, stdout: "texte", stderr: "", timedOut: false };
    };
    await ocrPngWithWindowsEngine(TINY_PNG, { timeoutMs: 5_000, environment: fakeEnvironment("win32", run), signal: controller.signal });
    assert.equal(seen, controller.signal);
  });

  test("a missing language pack is an unavailable, not a failure", async () => {
    const run: RenderEnvironment["run"] = async () => ({
      code: 1,
      stdout: "",
      stderr: "No OCR language is installed for this Windows profile",
      timedOut: false,
    });
    await assert.rejects(
      ocrPngWithWindowsEngine(TINY_PNG, { timeoutMs: 5_000, environment: fakeEnvironment("win32", run) }),
      (error: unknown) => error instanceof OcrError && error.reason === "unavailable" && /language pack/i.test(error.message),
    );
  });

  test("a timeout is a failure naming the budget", async () => {
    const run: RenderEnvironment["run"] = async () => ({ code: null, stdout: "", stderr: "", timedOut: true });
    await assert.rejects(
      ocrPngWithWindowsEngine(TINY_PNG, { timeoutMs: 5_000, environment: fakeEnvironment("win32", run) }),
      (error: unknown) => error instanceof OcrError && error.reason === "failed" && /5 s/.test(error.message),
    );
  });

  test("windowsOcrRunner is null off Windows and a runner on Windows", () => {
    assert.equal(windowsOcrRunner(fakeEnvironment("darwin", okRun({}))), null);
    const runner: OcrRunner | null = windowsOcrRunner(fakeEnvironment("win32", okRun({})));
    assert.equal(typeof runner, "function");
  });
});
