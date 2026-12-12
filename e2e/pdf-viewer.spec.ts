import { copyFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { makeWorkspace, startServer } from "../server/test/harness.mjs";

const FIXTURES = fileURLToPath(new URL("../server/test/fixtures/", import.meta.url));
// Without a model the application opens on its provider setup, not on the files.
const MODEL = {
  extensionPaths: [path.join(FIXTURES, "scripted-tools-provider.mjs")],
  allowedModels: [{ provider: "scripted-tools-test", id: "scripted-tools-test" }],
};

// Each page is one picture and nothing else (make-pdf-jbig2.py, make-pdf-scans.py): undecoded, it is white.
const SCANS = { JBIG2: "pdf-scan-jbig2.pdf", "CCITT fax": "pdf-scan-fax.pdf", "JPEG 2000": "pdf-scan-jpx.pdf" };

/** Dark pixels on the canvases inside the viewer, all pages together. */
function ink(page: Page): Promise<number> {
  return page.evaluate(() => {
    let dark = 0;
    const view = document.querySelector("#widget")?.shadowRoot ?? document;
    for (const canvas of view.querySelectorAll("canvas")) {
      if (canvas.width === 0 || canvas.height === 0) continue;
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200 && data[i] < 100) dark++;
    }
    return dark;
  });
}

for (const [encoding, file] of Object.entries(SCANS)) {
  test(`AScanIsDrawn: a ${encoding} scan shows its picture, not a white page`, async ({ page }) => {
    const root = await makeWorkspace();
    await copyFile(path.join(FIXTURES, file), path.join(root, file));
    const server = await startServer(root, MODEL);
    try {
      await page.goto(`${server.base}/?token=${encodeURIComponent(server.token)}`);
      await page.getByRole("button", { name: /files/ }).first().click();
      await page.getByText(file, { exact: true }).first().dblclick();
      await expect(page.getByText("Page 1 / 1")).toBeVisible();
      await expect.poll(() => ink(page)).toBeGreaterThan(500);
    } finally {
      await server.stop();
      await rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  });
}

test("AScanIsDrawn: the widget, on a page of another origin, draws scans too", async ({ page }) => {
  const root = await makeWorkspace();
  for (const file of Object.values(SCANS)) await copyFile(path.join(FIXTURES, file), path.join(root, file));
  const host = new URL(process.env.PI_E2E_HOST_URL!);
  const server = await startServer(root, { ...MODEL, server: { allowedOrigins: [host.origin] } });
  try {
    for (const file of Object.values(SCANS)) {
      host.searchParams.set("server", server.base);
      await page.goto(host.toString());
      await page.getByRole("button", { name: /files/ }).first().click();
      await page.getByText(file, { exact: true }).first().dblclick();
      await expect(page.getByText("Page 1 / 1")).toBeVisible();
      await expect.poll(() => ink(page), { message: file }).toBeGreaterThan(500);
    }
  } finally {
    await server.stop();
    await rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
});
