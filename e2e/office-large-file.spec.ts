/**
 * A Word document heavy with pictures, in the project folder, read by the agent in the
 * running app: over the old 25 MB and 512-part ceilings, under the defaults.
 */
import path from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { readFile, rm, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { connect, makeWorkspace, startServer } from "../server/test/harness.mjs";
import { readAllZipEntries } from "../office/src/zip.ts";
import { writeZip } from "../office/src/zipWriter.ts";

const provider = fileURLToPath(new URL("../server/test/fixtures/scripted-tools-provider.mjs", import.meta.url));
const report = fileURLToPath(new URL("../server/test/fixtures/docx-report.docx", import.meta.url));
const PICTURES = 600;

test.describe.configure({ timeout: 120_000 });

/** The report with 600 more pictures and a 30 MB part nothing refers to. */
async function heavyDocument(): Promise<Buffer> {
  const parts = readAllZipEntries(await readFile(report), { maxEntries: 4096, maxInflatedBytes: 1e8, maxTotalBytes: 1e9 });
  const document = parts.get("word/document.xml")!.toString("utf8");
  const drawing = /<w:p\b[^>]*>(?:(?!<\/w:p>)[\s\S])*?<w:drawing>[\s\S]*?<\/w:p>/.exec(document)![0];
  const png = parts.get("word/media/risque.png")!;
  const relations: string[] = [];
  const paragraphs: string[] = [];
  for (let i = 1; i <= PICTURES; i++) {
    parts.set(`word/media/p${i}.png`, png);
    relations.push(`<Relationship Id="rIdP${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/p${i}.png"/>`);
    paragraphs.push(drawing.replace(`r:embed="rIdRisk"`, `r:embed="rIdP${i}"`));
  }
  parts.set("word/document.xml", Buffer.from(document.replace("</w:body>", `${paragraphs.join("")}</w:body>`), "utf8"));
  const rels = parts.get("word/_rels/document.xml.rels")!.toString("utf8");
  parts.set("word/_rels/document.xml.rels", Buffer.from(rels.replace("</Relationships>", `${relations.join("")}</Relationships>`), "utf8"));
  parts.set("word/media/archive.bin", randomBytes(30 * 1024 * 1024));
  return writeZip([...parts].map(([name, data]) => ({ name, data })));
}

test("LargeDocumentUnderDefaultCeiling: the agent reads a 30 MB document of 601 pictures from the project", async ({ page }) => {
  const root = await makeWorkspace();
  const bytes = await heavyDocument();
  expect(bytes.length).toBeGreaterThan(25 * 1024 * 1024);
  await writeFile(path.join(root, "heavy.docx"), bytes);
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
    await composer.fill(`Read it. STEPS:${JSON.stringify([{ tool: "docx_extract", args: { path: "heavy.docx", full: true, images: ["601"] } }])}`);
    await composer.press("Enter");
    await client.waitFor((m) => client.received.indexOf(m) >= seen && m.type === "agent_end", 60_000);
    await expect(page.getByText("working…")).toHaveCount(0);

    // What the model was sent back: the request that follows the tool call carries its result.
    const records = (await readFile(log, "utf8"))
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { results: string[] })
      .filter((one) => one.results.length > 0);
    expect(records).toHaveLength(1);
    const result = records[0].results[0];
    expect(result).not.toMatch(/larger than|entries \(limit/);
    expect(result).toContain("[picture 601: PNG 2×1]");

    // What the page shows: the tool call, opened, holds the document's text. (A tool card shows a
    // result's text only; the picture's bytes travelling to the model are checked in
    // server/test/officeLargeFiles.test.ts.)
    await page.getByRole("button", { name: "docx_extract" }).click();
    const card = page.locator("main");
    await expect(card.getByText("[picture 601: PNG 2×1]", { exact: false }).first()).toBeVisible();
    await expect(card.getByText(/larger than the .* Word limit/)).toHaveCount(0);
  } finally {
    client.close();
    await server.stop();
    await rm(root, { recursive: true, force: true });
  }
});
