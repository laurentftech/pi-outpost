/**
 * A scanned PDF read by the agent in the running app, through the Windows OCR engine:
 * the server's default on Windows (`pdf.ocr: "windows"`). Windows only — elsewhere
 * there is no engine, and the route is covered by server/test/pdfOcr.test.ts.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { copyFile, readFile, rm } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { connect, makeWorkspace, startServer } from "../server/test/harness.mjs";

const provider = fileURLToPath(new URL("../server/test/fixtures/scripted-tools-provider.mjs", import.meta.url));
const scan = fileURLToPath(new URL("../server/test/fixtures/pdf-scan-text.pdf", import.meta.url));

test.describe.configure({ timeout: 120_000 });

test("ScannedPageIsOcredOnWindows: the agent reads a scanned PDF's text, marked as OCR, in the running app", async ({ page }) => {
  test.skip(process.platform !== "win32", "the Windows OCR engine exists only on Windows");
  const root = await makeWorkspace();
  await copyFile(scan, path.join(root, "scan.pdf"));
  const log = path.join(root, "requests.jsonl");
  const server = await startServer(
    root,
    { extensionPaths: [provider], allowedModels: [{ provider: "scripted-tools-test", id: "scripted-tools-test" }] },
    { env: { SCRIPTED_TOOLS_LOG: log } },
  );
  const client = connect(server.wsUrl());
  try {
    await client.waitFor("hello", 30_000);
    client.send({ type: "set_model", provider: "scripted-tools-test", id: "scripted-tools-test" });
    await client.waitFor("model_changed");
    await page.goto(`${server.base}/?token=${encodeURIComponent(server.token)}`);
    await expect(page.getByTitle("connected", { exact: true })).toBeVisible();

    const composer = page.getByRole("textbox", { name: /message pi/i });
    const seen = client.received.length;
    await composer.fill(`Read it. STEPS:${JSON.stringify([{ tool: "pdf_extract", args: { path: "scan.pdf" } }])}`);
    await composer.press("Enter");
    await client.waitFor((m) => client.received.indexOf(m) >= seen && m.type === "agent_end", 60_000);
    await expect(page.getByText("working…")).toHaveCount(0);

    // What the model was sent back.
    const records = (await readFile(log, "utf8"))
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { results: string[] })
      .filter((one) => one.results.length > 0);
    expect(records).toHaveLength(1);
    const result = records[0].results[0];
    test.skip(/OCR was unavailable on this machine/.test(result), `Windows OCR is unavailable on this host: ${result.slice(0, 200)}`);
    expect(result).toContain("Recognized by Windows OCR");
    expect(result).toContain("Rapport trimestriel");
    expect(result).toContain("toutes les régions");
    expect(result).toContain("Page 1 was read with Windows OCR");
    // OcrPageKeepsItsPictures: OCR returns words only, so the scan stays named under them.
    expect(result).toMatch(/toutes les régions[\s\S]*_The page draws:_\s*\[picture 1: /);
    expect(result).toContain("OCR returns words only: the picture named on OCR-read page 1");

    // What the page shows: the tool call, opened, holds the recognized text and its marker.
    await page.getByRole("button", { name: "pdf_extract" }).click();
    const main = page.locator("main");
    await expect(main.getByText(/Recognized by Windows OCR/).first()).toBeVisible();
    await expect(main.getByText(/Les coûts restent stables/).first()).toBeVisible();
    await expect(main.getByText(/\[picture 1: /).first()).toBeVisible();
  } finally {
    client.close();
    await server.stop();
    await rm(root, { recursive: true, force: true });
  }
});
