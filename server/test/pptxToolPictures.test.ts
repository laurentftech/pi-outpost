/**
 * The pictures a deck holds, through the tool the agent calls.
 *
 * A file of its own rather than a block in `pptxTool.test.ts`, because that file opens
 * with a symlink in its `before` hook — which needs a privilege a plain Windows account
 * does not have, so the whole file is cancelled there and these cases would never run
 * on the machine most likely to be checking Office behaviour.
 *
 * The deck is built here with `pptx_create` rather than committed, so the picture in it
 * is one the writer really produced: a fixture asserting what a writer does is only
 * worth its bytes if those bytes came from the writer.
 */
import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { before, describe, test } from "node:test";
import { createPptxCreateToolDefinition } from "../src/presentationTools.ts";
import { createPptxExtractToolDefinition } from "../src/pptxTool.ts";
import { realResolve } from "../src/sandbox.ts";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

/** A 2×1 PNG, the same shape the other fixtures use. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
);

describe("pptx_extract and pictures", () => {
  let root: string;
  let tool: ReturnType<typeof createPptxExtractToolDefinition>;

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
    root = await realResolve(await mkdtemp(path.join(tmpdir(), "pi-pptxpictures-")));
    await copyFile(path.join(FIXTURES, "pptx-template.potx"), path.join(root, "template.potx"));
    await writeFile(path.join(root, "logo.png"), PNG);
    const options = { cwd: root, allowedRoots: [root], writableRoot: root, maxBytes: 25 * 1024 * 1024, render: { renderer: "auto" as const, timeoutMs: 60_000 } };
    await (
      createPptxCreateToolDefinition(options).execute as unknown as (id: string, params: unknown) => Promise<unknown>
    )("build", {
      template_path: "template.potx",
      output_path: "deck.pptx",
      slides: [
        { title: "A slide with a picture", image: { path: "logo.png", alt: "Revenue by region" } },
        { title: "A slide with a chart", chart: { type: "column", categories: ["A", "B"], series: [{ name: "2026", values: [1, 2] }] } },
      ],
    });
    tool = createPptxExtractToolDefinition({ cwd: root, allowedRoots: [root], maxBytes: 25 * 1024 * 1024, writableRoot: root });
  });

  test("the description says pictures are named and how to ask for them", () => {
    assert.match(tool.description, /\[picture 3: PNG 800×600/);
    assert.match(tool.description, /images: "all"/);
    // What it must no longer claim, now that pictures are read.
    assert.doesNotMatch(tool.description, /Images, charts, SmartArt/);
  });

  test("NoSlidePictureBytesByDefault: the picture is named and its bytes stay behind", async () => {
    const content = await call({ path: "deck.pptx" });
    assert.match(text(content), /\[picture 1: PNG 2×1 — "Revenue by region"\]/);
    assert.deepEqual(images(content), [], "an existing call must not start receiving bytes");
  });

  test("SlidePictureBytesOnRequest: asking returns it, announced by its marker", async () => {
    const content = await call({ path: "deck.pptx", images: "all" });
    const returned = images(content);
    assert.equal(returned.length, 1);
    assert.equal(returned[0].mimeType, "image/png");
    assert.ok(returned[0].data.length > 0);
    const marker = content.findIndex((one) => one.type === "text" && /\[picture 1: PNG 2×1 — "Revenue by region"\]$/.test(one.text));
    assert.ok(marker !== -1 && content[marker + 1]?.type === "image", "the marker precedes its picture");
  });

  test("a picture can be asked for by the number its marker carries", async () => {
    assert.equal(images(await call({ path: "deck.pptx", images: ["1"] })).length, 1);
    await assert.rejects(
      () => call({ path: "deck.pptx", images: ["5"] }),
      (error: unknown) => error instanceof Error && /No picture "5"\. This deck|No picture "5"\. This document holds 1/.test(error.message),
    );
  });

  test("AChartIsNotAPicture: the chart on the second slide returns no bytes and gets no marker", async () => {
    const content = await call({ path: "deck.pptx", images: "all" });
    // One picture in the whole deck, and it is the one on slide 1.
    assert.equal(images(content).length, 1);
    // The extraction itself is the first block; the markers that announce each
    // returned picture come after it, so the slide's own text is read from that one.
    const answer = (content[0] as { text: string }).text;
    const second = answer.split("## Slide 2")[1] ?? "";
    assert.notEqual(second, "", "the deck has a second slide");
    assert.match(second, /Not read: 1 chart\./);
    assert.doesNotMatch(second, /\[picture /);
  });

  test("writing to a file keeps the markers in it, and still returns what was asked for", async () => {
    const content = await call({ path: "deck.pptx", output_path: "out.md", images: "all" });
    assert.match(await readFile(path.join(root, "out.md"), "utf8"), /\[picture 1: PNG 2×1 — "Revenue by region"\]/);
    assert.equal(images(content).length, 1);
  });
});

/** What the answer says beside the text: pictures a model could not take, the limit's unit, the file option. */
describe("pptx_extract's notes beside the text", () => {
  let root: string;
  type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
  const execute = (tool: ReturnType<typeof createPptxExtractToolDefinition>, params: Record<string, unknown>, ctx?: unknown) =>
    (tool.execute as unknown as (id: string, params: unknown, signal?: AbortSignal, onUpdate?: unknown, ctx?: unknown) => Promise<{ content: Content[] }>)(
      "call-notes",
      params,
      undefined,
      undefined,
      ctx,
    ).then((result) => result.content);
  const text = (content: Content[]) => content.filter((one) => one.type === "text").map((one) => (one as { text: string }).text).join("\n");
  const extractor = () => createPptxExtractToolDefinition({ cwd: root, allowedRoots: [root], maxBytes: 25 * 1024 * 1024, writableRoot: root });
  // A model that takes one image per message: the second picture has to wait.
  const oneImageModel = { model: { inputLimits: { images: { maxPerMessage: 1 } } } };

  before(async () => {
    root = await realResolve(await mkdtemp(path.join(tmpdir(), "pi-pptxnotes-")));
    await copyFile(path.join(FIXTURES, "pptx-template.potx"), path.join(root, "template.potx"));
    await writeFile(path.join(root, "logo.png"), PNG);
    const options = { cwd: root, allowedRoots: [root], writableRoot: root, maxBytes: 25 * 1024 * 1024, render: { renderer: "auto" as const, timeoutMs: 60_000 } };
    const create = createPptxCreateToolDefinition(options).execute as unknown as (id: string, params: unknown) => Promise<unknown>;
    await create("two", {
      template_path: "template.potx",
      output_path: "two.pptx",
      slides: [
        { title: "First", image: { path: "logo.png", alt: "first" } },
        { title: "Second", image: { path: "logo.png", alt: "second" } },
      ],
    });
    await create("long", {
      template_path: "template.potx",
      output_path: "long.pptx",
      // A bullet holds at most 5000 characters: sixteen of 4500 make an answer past the threshold.
      slides: Array.from({ length: 4 }, (_, n) => ({ title: `Slide ${n + 1}`, bullets: Array.from({ length: 4 }, () => "word ".repeat(900)) })),
    });
  });

  test("a picture the model cannot take this time is said, in the answer and beside a written file", async () => {
    const inline = await execute(extractor(), { path: "two.pptx", images: "all" }, oneImageModel);
    assert.equal(inline.filter((one) => one.type === "image").length, 1);
    assert.match(text(inline), /\n\n> 1 further picture did not fit this answer \(at most 1 pictures .*the active model accepts at most 1 images per request\)\. Ask for them by number, starting at 2\./);

    const written = await execute(extractor(), { path: "two.pptx", images: "all", output_path: "two.md" }, oneImageModel);
    assert.equal(written.filter((one) => one.type === "image").length, 1);
    assert.match(text(written), /\n\n> 1 further picture did not fit this answer/);
    assert.match(await readFile(path.join(root, "two.md"), "utf8"), /\[picture 2: PNG 2×1 — "second"\]/);
  });

  test("a limit of a megabyte or more is said in MB", async () => {
    await writeFile(path.join(root, "big.pptx"), Buffer.alloc(2 * 1024 * 1024 + 1));
    const tool = createPptxExtractToolDefinition({ cwd: root, allowedRoots: [root], maxBytes: 2 * 1024 * 1024, writableRoot: root });
    await assert.rejects(() => execute(tool, { path: "big.pptx" }), /larger than the 2 MB presentation limit/);
  });

  test("a very large answer names output_path at its end; a short one does not", async () => {
    const large = text(await execute(extractor(), { path: "long.pptx", full: true }));
    assert.match(large, /> This answer is \d+ characters\. For a presentation this size, pass output_path next time to write it to a file instead\.$/);
    assert.doesNotMatch(text(await execute(extractor(), { path: "two.pptx" })), /pass output_path next time/);
  });
});
