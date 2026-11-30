/**
 * The docx_extract tool: what the model gets back, and what it is refused.
 *
 * The confinement itself is exercised in sandbox-tools.test.ts, where the tool
 * is wrapped the way the running server wraps it. Here it stands alone, which is
 * how it runs when no sandbox is configured.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { before, describe, test } from "node:test";
import { createDocxExtractToolDefinition } from "../src/docxTool.ts";
import { realResolve } from "../src/sandbox.ts";
import { readAllZipEntries } from "@pi-outpost/office/zip.ts";
import { writeZip } from "@pi-outpost/office/zipWriter.ts";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

describe("docx_extract", () => {
  let root: string;
  let tool: ReturnType<typeof createDocxExtractToolDefinition>;

  /** Call the tool the way the agent does, with only the arguments it names. */
  async function run(params: Record<string, unknown>): Promise<string> {
    const result = await (
      tool.execute as unknown as (id: string, params: unknown, signal?: AbortSignal) => Promise<{ content: { text: string }[] }>
    )("call-1", params, undefined);
    return result.content[0].text;
  }

  before(async () => {
    root = await realResolve(await mkdtemp(path.join(tmpdir(), "pi-docxtool-")));
    await copyFile(path.join(FIXTURES, "docx-mixed.docx"), path.join(root, "report.docx"));
    await copyFile(path.join(FIXTURES, "docx-encrypted.docx"), path.join(root, "locked.docx"));
    await copyFile(path.join(FIXTURES, "docx-review-office-web.docx"), path.join(root, "reviewed.docx"));
    await writeFile(path.join(root, "notes.txt"), "not a docx\n");
    tool = createDocxExtractToolDefinition({ cwd: root, allowedRoots: [root], maxBytes: 25 * 1024 * 1024, writableRoot: root });
  });

  test("is named and described for the model", () => {
    assert.equal(tool.name, "docx_extract");
    assert.match(tool.description, /markdown/i);
    // The two things a caller has to know before trusting the output
    assert.match(tool.description, /tracked changes/i);
    assert.match(tool.description, /Headers, footers/i);
  });

  test("returns headings and tables as markdown", async () => {
    const text = await run({ path: "report.docx" });

    assert.match(text, /# Sales by region/);
    assert.match(text, /\| Region \| Units \| Revenue \|/);
  });

  test("honours mode and block range", async () => {
    const tables = await run({ path: "report.docx", mode: "tables" });
    assert.match(tables, /\| Region \|/);
    assert.doesNotMatch(tables, /Sales by region/);

    const first = await run({ path: "report.docx", blocks: "1" });
    assert.match(first, /# Sales by region/);
    assert.doesNotMatch(first, /\| --- \|/);
  });

  test("refuses a path outside its zone", async () => {
    await assert.rejects(() => run({ path: "../elsewhere/secret.docx" }), /Access denied/);
  });

  test("says so when the file is not there", async () => {
    await assert.rejects(() => run({ path: "missing.docx" }), /No such file/);
  });

  test("passes the reason through for a password-protected document", async () => {
    await assert.rejects(() => run({ path: "locked.docx" }), /password-protected/);
  });

  test("passes the reason through for a file that is not a Word document", async () => {
    await assert.rejects(() => run({ path: "notes.txt" }), /could not be read as a Word document/);
  });

  test("refuses a document above the ceiling before parsing it", async () => {
    const tight = createDocxExtractToolDefinition({ cwd: root, allowedRoots: [root], maxBytes: 100, writableRoot: root });
    await assert.rejects(
      () =>
        (tight.execute as unknown as (id: string, params: unknown, signal?: AbortSignal) => Promise<unknown>)(
          "call-2",
          { path: "report.docx" },
          undefined,
        ),
      /larger than the 0 KB Word limit/,
    );
  });
  test("review is opt-in, and the default answer names it when the document has a review layer", async () => {
    const accepted = await run({ path: "reviewed.docx" });
    assert.match(accepted, /^> This document holds 6 tracked changes and 1 comment/);
    assert.match(accepted, /Pass review: true/);
    assert.doesNotMatch(accepted, /\{--|\[r1\]/);

    const reviewed = await run({ path: "reviewed.docx", review: true });
    assert.match(reviewed, /\{--a PowerPoint deck from slides;--\}\[r2\]/);
    assert.match(reviewed, /^- \[c1\] comment, open — /m);
  });

  test("review composes with blocks and full", async () => {
    const ranged = await run({ path: "reviewed.docx", review: true, blocks: "2" });
    assert.match(ranged, /\{\+\+and for Claude Desktop\+\+\}\[r1\]/);
    assert.match(ranged, /^- \[r1\] insertion/m);
    assert.doesNotMatch(ranged, /\[r2\]|\[c1\]/);

    const whole = await run({ path: "reviewed.docx", review: true, full: true });
    assert.match(whole, /^- \[c1\] comment/m);
    assert.doesNotMatch(whole, /Truncated/);
  });

  test("SourceUnchangedAfterReview: reading to the answer and to a file leaves the document's bytes alone", async () => {
    const source = path.join(root, "reviewed.docx");
    const before = await readFile(source);

    await run({ path: "reviewed.docx", review: true });
    const summary = await run({ path: "reviewed.docx", review: true, output_path: "reviewed-review.md" });

    assert.ok((await readFile(source)).equals(before), "the source is byte-identical");
    assert.match(summary, /reviewed-review\.md/);
    const written = await readFile(path.join(root, "reviewed-review.md"), "utf8");
    assert.match(written, /^- \[r6\] table row deletion/m);
  });
});

describe("docx_extract writing to a file", () => {
  let root: string;
  let outside: string;

  /** A tool with the writable zone this test needs. */
  function toolWith(writableRoot: string | null) {
    return createDocxExtractToolDefinition({ cwd: root, allowedRoots: [root], maxBytes: 25 * 1024 * 1024, writableRoot });
  }

  async function run(tool: ReturnType<typeof createDocxExtractToolDefinition>, params: Record<string, unknown>): Promise<string> {
    const result = await (
      tool.execute as unknown as (id: string, params: unknown, signal?: AbortSignal) => Promise<{ content: { text: string }[] }>
    )("call-w", params, undefined);
    return result.content[0].text;
  }

  before(async () => {
    const base = await mkdtemp(path.join(tmpdir(), "pi-docxout-"));
    root = await realResolve(path.join(base, "root"));
    outside = await realResolve(path.join(base, "outside"));
    await mkdir(root, { recursive: true });
    await mkdir(outside, { recursive: true });
    await mkdir(path.join(root, "sub"), { recursive: true });
    await copyFile(path.join(FIXTURES, "docx-mixed.docx"), path.join(root, "report.docx"));
    await writeFile(path.join(root, "taken.md"), "keep me\n");
  });

  test("writes the whole extraction and returns a summary, not the content", async () => {
    const answer = await run(toolWith(root), { path: "report.docx", output_path: "out.md" });

    assert.match(answer, /Wrote 4 of 4 blocks to `out\.md`/);
    assert.match(answer, /Opening lines:/);
    // The point of writing to a file is that the document does not travel back
    assert.ok(answer.length < 900, `summary should stay a summary, got ${answer.length} chars`);

    const written = await readFile(path.join(root, "out.md"), "utf8");
    assert.match(written, /# Sales by region/);
    assert.match(written, /\| Region \| Units \| Revenue \|/);
    assert.match(written, /Figures are provisional/);
  });

  test("refuses a destination outside the writable zone", async () => {
    await assert.rejects(
      () => run(toolWith(root), { path: "report.docx", output_path: path.join(outside, "escape.md") }),
      /outside the writable zone/,
    );
    assert.equal(existsSync(path.join(outside, "escape.md")), false);
  });

  test("refuses a destination that climbs out with ..", async () => {
    await assert.rejects(
      () => run(toolWith(root), { path: "report.docx", output_path: "../outside/climb.md" }),
      /outside the writable zone/,
    );
    assert.equal(existsSync(path.join(outside, "climb.md")), false);
  });

  test("refuses a destination in the read-only part of the root", async () => {
    // Writable zone narrowed to root/sub: the rest of the root is readable, not writable
    await assert.rejects(
      () => run(toolWith(path.join(root, "sub")), { path: "report.docx", output_path: "elsewhere.md" }),
      /outside the writable zone/,
    );
    assert.equal(existsSync(path.join(root, "elsewhere.md")), false);
  });

  test("refuses every destination when writing is disabled", async () => {
    await assert.rejects(
      () => run(toolWith(null), { path: "report.docx", output_path: "nope.md" }),
      /read-only/,
    );
    assert.equal(existsSync(path.join(root, "nope.md")), false);
  });

  test("never overwrites a file that is already there", async () => {
    await assert.rejects(
      () => run(toolWith(root), { path: "report.docx", output_path: "taken.md" }),
      /already exists/,
    );
    assert.equal(await readFile(path.join(root, "taken.md"), "utf8"), "keep me\n");
  });

  test("a refused destination leaves ordinary extraction working", async () => {
    const readOnly = toolWith(null);
    await assert.rejects(() => run(readOnly, { path: "report.docx", output_path: "nope.md" }), /read-only/);

    const answer = await run(readOnly, { path: "report.docx" });
    assert.match(answer, /# Sales by region/);
  });
});

/**
 * The pictures a document holds, through the tool the agent calls.
 *
 * `docx.test.ts` covers the reading; what matters here is the contract at the
 * surface: an existing call must not start receiving bytes it never asked for, and
 * asking for a picture that is not there must be refused rather than answered with
 * something that looks complete.
 */
describe("docx_extract and pictures", () => {
  let root: string;
  let tool: ReturnType<typeof createDocxExtractToolDefinition>;

  type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
  async function call(params: Record<string, unknown>): Promise<Content[]> {
    const result = await (
      tool.execute as unknown as (id: string, params: unknown, signal?: AbortSignal) => Promise<{ content: Content[] }>
    )("call-1", params, undefined);
    return result.content;
  }
  const images = (content: Content[]) => content.filter((one): one is Extract<Content, { type: "image" }> => one.type === "image");
  const text = (content: Content[]) => content.filter((one) => one.type === "text").map((one) => (one as { text: string }).text).join("\n");

  before(async () => {
    root = await realResolve(await mkdtemp(path.join(tmpdir(), "pi-docxpictures-")));
    await copyFile(path.join(FIXTURES, "docx-report.docx"), path.join(root, "report.docx"));
    tool = createDocxExtractToolDefinition({ cwd: root, allowedRoots: [root], maxBytes: 25 * 1024 * 1024, writableRoot: root });
  });

  test("the description says pictures are named and how to ask for them", () => {
    assert.match(tool.description, /\[picture 3: PNG 800×600/);
    assert.match(tool.description, /images: "all"/);
    // What it must no longer claim.
    assert.doesNotMatch(tool.description, /text boxes and images are not read/);
  });

  test("by default a picture is named and its bytes stay behind", async () => {
    const content = await call({ path: "report.docx" });
    assert.match(text(content), /\[picture 1: PNG 2×1\]/);
    assert.deepEqual(images(content), []);
  });

  test('"all" returns the picture, announced by its own marker', async () => {
    const content = await call({ path: "report.docx", images: "all" });
    const returned = images(content);
    assert.equal(returned.length, 1);
    assert.equal(returned[0].mimeType, "image/png");
    assert.ok(returned[0].data.length > 0);
    // Announced before the bytes, so a transcript with several is still readable.
    const marker = content.findIndex((one) => one.type === "text" && /\[picture 1: PNG 2×1\]$/.test(one.text));
    assert.ok(marker !== -1 && content[marker + 1]?.type === "image", "the marker precedes its picture");
  });

  test("a picture can be asked for by the number its marker carries", async () => {
    assert.equal(images(await call({ path: "report.docx", images: ["1"] })).length, 1);
    assert.equal(images(await call({ path: "report.docx", images: ["picture 1"] })).length, 1);
  });

  test("an identifier naming no picture is refused, and says what is there", async () => {
    await assert.rejects(
      () => call({ path: "report.docx", images: ["4"] }),
      (error: unknown) => error instanceof Error && /No picture "4"\. This document holds 1, numbered 1–1\./.test(error.message),
    );
  });

  test("writing to a file keeps the markers in it, and still returns the pictures asked for", async () => {
    const content = await call({ path: "report.docx", output_path: "out.md", images: "all" });
    assert.match(await readFile(path.join(root, "out.md"), "utf8"), /\[picture 1: PNG 2×1\]/);
    assert.equal(images(content).length, 1, "the caller asked for the bytes, whichever way the text went");
  });
});

/**
 * What the answer says beside the text: the pictures a model could not take this time, the
 * size limit in the unit a reader can act on, and the file option once an answer is large.
 */
describe("docx_extract's notes beside the text", () => {
  let root: string;
  type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
  const unzip = (bytes: Uint8Array) => readAllZipEntries(Buffer.from(bytes), { maxEntries: 4096, maxInflatedBytes: 1e8, maxTotalBytes: 1e9 });
  const zipOf = (parts: Map<string, Buffer>) => Buffer.from(writeZip([...parts].map(([name, data]) => ({ name, data }))));
  const execute = (tool: ReturnType<typeof createDocxExtractToolDefinition>, params: Record<string, unknown>, ctx?: unknown) =>
    (tool.execute as unknown as (id: string, params: unknown, signal?: AbortSignal, onUpdate?: unknown, ctx?: unknown) => Promise<{ content: Content[] }>)(
      "call-notes",
      params,
      undefined,
      undefined,
      ctx,
    ).then((result) => result.content);
  const text = (content: Content[]) => content.filter((one) => one.type === "text").map((one) => (one as { text: string }).text).join("\n");
  // A model that takes one image per message: the second picture has to wait.
  const oneImageModel = { model: { inputLimits: { images: { maxPerMessage: 1 } } } };

  before(async () => {
    root = await realResolve(await mkdtemp(path.join(tmpdir(), "pi-docxnotes-")));
    const parts = unzip(await readFile(path.join(FIXTURES, "docx-report.docx")));
    const document = parts.get("word/document.xml")!.toString("utf8");
    const drawing = /<w:p\b[^>]*>(?:(?!<\/w:p>)[\s\S])*?<w:drawing>[\s\S]*?<\/w:p>/.exec(document)![0];
    parts.set("word/document.xml", Buffer.from(document.replace(drawing, drawing + drawing), "utf8"));
    await writeFile(path.join(root, "two.docx"), zipOf(parts));
    // One paragraph of text long enough that the answer passes the size that names output_path.
    const long = unzip(await readFile(path.join(FIXTURES, "docx-report.docx")));
    const body = long.get("word/document.xml")!.toString("utf8");
    const paragraph = `<w:p><w:r><w:t>${"word ".repeat(13_000)}</w:t></w:r></w:p>`;
    long.set("word/document.xml", Buffer.from(body.replace("<w:body>", `<w:body>${paragraph}`), "utf8"));
    await writeFile(path.join(root, "long.docx"), zipOf(long));
  });

  test("a picture the model cannot take this time is said, in the answer and beside a written file", async () => {
    const tool = createDocxExtractToolDefinition({ cwd: root, allowedRoots: [root], maxBytes: 25 * 1024 * 1024, writableRoot: root });
    const inline = await execute(tool, { path: "two.docx", images: "all" }, oneImageModel);
    assert.equal(inline.filter((one) => one.type === "image").length, 1);
    assert.match(text(inline), /\n\n> 1 further picture did not fit this answer \(at most 1 pictures .*the active model accepts at most 1 images per request\)\. Ask for them by number, starting at 2\./);

    const written = await execute(tool, { path: "two.docx", images: "all", output_path: "two.md" }, oneImageModel);
    assert.equal(written.filter((one) => one.type === "image").length, 1);
    assert.match(text(written), /\n\n> 1 further picture did not fit this answer/);
    assert.match(await readFile(path.join(root, "two.md"), "utf8"), /\[picture 2: PNG 2×1\]/);
  });

  test("a limit of a megabyte or more is said in MB", async () => {
    await writeFile(path.join(root, "big.docx"), Buffer.alloc(2 * 1024 * 1024 + 1));
    const tool = createDocxExtractToolDefinition({ cwd: root, allowedRoots: [root], maxBytes: 2 * 1024 * 1024, writableRoot: root });
    await assert.rejects(() => execute(tool, { path: "big.docx" }), /larger than the 2 MB Word limit/);
  });

  test("a very large answer names output_path at its end; a short one does not", async () => {
    const tool = createDocxExtractToolDefinition({ cwd: root, allowedRoots: [root], maxBytes: 25 * 1024 * 1024, writableRoot: root });
    const large = text(await execute(tool, { path: "long.docx", full: true }));
    assert.match(large, /> This answer is \d+ characters\. For a document this size, pass output_path next time to write it to a file instead\.$/);
    assert.doesNotMatch(text(await execute(tool, { path: "two.docx" })), /pass output_path next time/);
  });
});
