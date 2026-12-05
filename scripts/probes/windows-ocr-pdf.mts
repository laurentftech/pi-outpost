/**
 * windows-pdf-ocr's end-to-end probe: rasterize a PDF page to a temp PNG with the
 * server's own rasterizer, then OCR that PNG with the fixed PowerShell script the
 * change will drive (scripts/probes/windows-ocr-page.ps1).
 *
 *   npx tsx scripts/probes/windows-ocr-pdf.mts <file.pdf> [page] [width]
 *
 * Windows only — the PowerShell step needs the WinRT OcrEngine. The recognized text
 * is printed to stdout, after the engine's language line on stderr/stdout of the script.
 */
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { rasterizePdf } from "../../server/src/presentationRender.ts";

const run = promisify(execFile);

const pdf = process.argv[2];
if (!pdf) {
  console.error("usage: npx tsx scripts/probes/windows-ocr-pdf.mts <file.pdf> [page] [width]");
  process.exit(2);
}
const page = Number(process.argv[3] ?? 1);
const width = Number(process.argv[4] ?? 1600);

if (process.platform !== "win32") {
  console.error("This probe is Windows only: the OCR engine is the WinRT OcrEngine.");
  process.exit(2);
}

const bytes = await fs.readFile(pdf);
const raster = await rasterizePdf(Buffer.from(bytes), [page], width);
if (raster === null || raster.images.length === 0) {
  console.error(`Could not rasterize page ${page} of ${pdf} (no canvas installed?).`);
  process.exit(1);
}

const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "pi-outpost-ocr-probe-"));
try {
  const image = path.join(workDir, `page-${page}.png`);
  await fs.writeFile(image, raster.images[0].png);
  console.log(`rasterized page ${page} of ${raster.pageCount} to ${image} (${raster.images[0].png.length} bytes)`);

  const script = path.join(import.meta.dirname, "windows-ocr-page.ps1");
  const { stdout } = await run(
    "powershell",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script],
    { env: { ...process.env, PI_OUTPOST_OCR_IMAGE: image }, timeout: 120_000 },
  );
  console.log("--- OCR text ---");
  console.log(stdout);
} finally {
  await fs.rm(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
