/**
 * Large Word and PowerPoint files: a document heavy with pictures is read in place — its
 * directory once, its text, each picture once for its marker — never loaded whole. These
 * tests build such files and count what is read.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { before, describe, test } from "node:test";
import { DEFAULT_DOCX_MAX_BYTES, DEFAULT_PPTX_MAX_BYTES } from "../src/config.ts";
import { DocxError, extractDocx } from "../src/docx.ts";
import { createDocxExtractToolDefinition } from "../src/docxTool.ts";
import { createPptxExtractToolDefinition } from "../src/pptxTool.ts";
import { openFileSafely } from "../src/readFileSafely.ts";
import { realResolve } from "../src/sandbox.ts";
import { fileZipSource, readAllZipEntries, readZipEntry, type ZipSource } from "@pi-outpost/office/zip.ts";
import { writeZip } from "@pi-outpost/office/zipWriter.ts";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
const PICTURES = 600;
/** Incompressible, so the file really is this large on disk. */
const BULK_BYTES = 30 * 1024 * 1024;

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

const unzip = (bytes: Buffer) => readAllZipEntries(bytes, { maxEntries: 4096, maxInflatedBytes: 1e8, maxTotalBytes: 1e9 });
const zipOf = (parts: Map<string, Buffer>) => writeZip([...parts].map(([name, data]) => ({ name, data })));

/** A source over bytes in memory that counts what it is asked for. */
function countingSource(bytes: Buffer): ZipSource & { readBytes: number } {
  const source = {
    size: bytes.length,
    readBytes: 0,
    read(offset: number, length: number) {
      source.readBytes += length;
      return Buffer.from(bytes.subarray(offset, offset + length));
    },
  };
  return source;
}

/**
 * The report fixture with `PICTURES` more pictures, each its own part, and one large part
 * nothing refers to: over the old 512-entry and 25 MB ceilings at once.
 */
async function heavyDocument(): Promise<Buffer> {
  const parts = unzip(await readFile(path.join(FIXTURES, "docx-report.docx")));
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
  parts.set("word/media/archive.bin", randomBytes(BULK_BYTES));
  return zipOf(parts);
}

/** A deck of thousands of parts with one large part nothing refers to. */
async function heavyDeck(): Promise<Buffer> {
  const parts = unzip(await readFile(path.join(FIXTURES, "pptx-many-entries.pptx")));
  parts.set("ppt/media/archive.bin", randomBytes(BULK_BYTES));
  return zipOf(parts);
}

describe("a Word document heavy with pictures", () => {
  let bytes: Buffer;
  let root: string;

  before(async () => {
    bytes = await heavyDocument();
    root = await realResolve(await mkdtemp(path.join(tmpdir(), "pi-largeoffice-")));
    await writeFile(path.join(root, "heavy.docx"), bytes);
    await writeFile(path.join(root, "heavy.pptx"), await heavyDeck());
  });

  test("PictureHeavyDocumentIsRead: is read in place, every picture gets its marker, and the large part is never read", async () => {
    assert.ok(bytes.length > 25 * 1024 * 1024, "the document is over the old 25 MB ceiling");
    assert.ok(unzip(bytes).size > 512, "and over the old 512-entry ceiling");
    const source = countingSource(bytes);

    const extraction = await extractDocx(source, { full: true });

    assert.equal(extraction.pictures.length, PICTURES + 1);
    assert.match(extraction.markdown, new RegExp(`\\[picture ${PICTURES + 1}: PNG 2×1\\]`));
    // The directory is read once, not once per picture: re-reading it for each of the 600
    // would alone come to megabytes. The large part is not read at all.
    assert.ok(source.readBytes < 2 * 1024 * 1024, `read ${source.readBytes} bytes of ${bytes.length}`);
  });

  test("PictureBytesReadWhenAsked: a picture's bytes are read from the file only when asked for, then kept", async () => {
    const source = countingSource(bytes);
    const extraction = await extractDocx(source, { full: true });
    const before = source.readBytes;

    const picture = extraction.pictures[PICTURES];
    assert.equal(source.readBytes, before, "listing the pictures reads none of them again");
    const first = picture.bytes!;
    assert.ok(first.subarray(1, 4).equals(Buffer.from("PNG")));
    const afterFirst = source.readBytes;
    assert.ok(afterFirst > before, "the bytes are read when asked for");
    assert.equal(picture.bytes, first, "and kept");
    assert.equal(source.readBytes, afterFirst);
  });

  test("LargeDocumentUnderDefaultCeiling: docx_extract reads it under the default ceiling and returns a picture asked for by number", async () => {
    const tool = createDocxExtractToolDefinition({ cwd: root, allowedRoots: [root], maxBytes: DEFAULT_DOCX_MAX_BYTES, writableRoot: root });
    const content = await (
      tool.execute as unknown as (id: string, params: unknown) => Promise<{ content: Content[] }>
    )("call-heavy", { path: "heavy.docx", images: [String(PICTURES + 1)] }).then((result) => result.content);

    const text = content.filter((one) => one.type === "text").map((one) => (one as { text: string }).text).join("\n");
    assert.match(text, /\[picture 2: PNG 2×1\]/);
    const images = content.filter((one) => one.type === "image");
    assert.equal(images.length, 1);
    assert.ok(Buffer.from((images[0] as { data: string }).data, "base64").subarray(1, 4).equals(Buffer.from("PNG")));
  });

  test("ThousandsOfPartsRead: pptx_extract reads a deck of thousands of parts over the old ceiling", async () => {
    const tool = createPptxExtractToolDefinition({ cwd: root, allowedRoots: [root], maxBytes: DEFAULT_PPTX_MAX_BYTES, writableRoot: root });
    const content = await (
      tool.execute as unknown as (id: string, params: unknown) => Promise<{ content: Content[] }>
    )("call-deck", { path: "heavy.pptx" }).then((result) => result.content);

    assert.match((content[0] as { text: string }).text, /Buried/);
  });

  test("AbsurdDirectoryRefused: a package declaring more than 20 000 parts is refused before its directory is read", async () => {
    // An end record declaring 20 001 entries and a directory of 1 MB that is never there.
    const record = Buffer.alloc(22);
    record.writeUInt32LE(0x06054b50, 0);
    record.writeUInt16LE(20_001, 10);
    record.writeUInt32LE(1024 * 1024, 12);
    const source = countingSource(Buffer.concat([Buffer.alloc(1024 * 1024), record]));

    await assert.rejects(
      () => extractDocx(source),
      (error: unknown) => error instanceof DocxError && error.reason === "too-large" && /entries \(limit 20000\)/.test(error.message),
    );
    assert.ok(source.readBytes < 128 * 1024, `read ${source.readBytes} bytes`);
  });

  test("the ceiling still refuses a file over it, before reading", async () => {
    const tool = createDocxExtractToolDefinition({ cwd: root, allowedRoots: [root], maxBytes: 25 * 1024 * 1024, writableRoot: root });
    await assert.rejects(
      () => (tool.execute as unknown as (id: string, params: unknown) => Promise<unknown>)("call-over", { path: "heavy.docx" }),
      /larger than the 25 MB Word limit/,
    );
  });
});

describe("openFileSafely", () => {
  let root: string;

  before(async () => {
    root = await realResolve(await mkdtemp(path.join(tmpdir(), "pi-openfile-")));
    await writeFile(path.join(root, "a.bin"), Buffer.from("0123456789"));
  });

  test("leaves a file within the ceiling open, for reading in place", async () => {
    const opened = await openFileSafely(path.join(root, "a.bin"), 10);
    assert.equal(opened.kind, "ok");
    if (opened.kind !== "ok") return;
    try {
      assert.equal(opened.size, 10);
      const chunk = Buffer.alloc(3);
      await opened.handle.read(chunk, 0, 3, 4);
      assert.equal(chunk.toString(), "456");
    } finally {
      await opened.handle.close();
    }
  });

  test("refuses what is too large, missing or not a file", async () => {
    assert.deepEqual(await openFileSafely(path.join(root, "a.bin"), 9), { kind: "too-large", size: 10 });
    assert.deepEqual(await openFileSafely(path.join(root, "absent.bin"), 10), { kind: "missing" });
    const directory = await openFileSafely(root, 10);
    // Windows cannot open a directory as a file at all; elsewhere it opens and is refused.
    assert.ok(directory.kind === "not-file" || directory.kind === "missing", directory.kind);
  });

  test("refuses a file reached through a symbolic link", async (t) => {
    const link = path.join(root, "link.bin");
    try {
      await symlink(path.join(root, "a.bin"), link);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EPERM") return t.skip("creating a symbolic link needs a privilege here");
      throw error;
    }
    const opened = await openFileSafely(link, 10);
    assert.ok(opened.kind === "missing" || opened.kind === "error", opened.kind);
  });

  test("a buffer and a file source read a part the same", async () => {
    const parts = new Map([["one.txt", Buffer.from("one")], ["two.txt", Buffer.from("two")]]);
    const bytes = zipOf(parts);
    const limits = { maxEntries: 10, maxInflatedBytes: 100 };
    const source = countingSource(bytes);
    assert.equal(readZipEntry(bytes, "two.txt", limits)?.toString(), "two");
    assert.equal(readZipEntry(source, "two.txt", limits)?.toString(), "two");
    const afterFirst = source.readBytes;
    assert.equal(readZipEntry(source, "one.txt", limits)?.toString(), "one");
    // The second part costs its own bytes, not the end record and the directory again.
    assert.ok(source.readBytes - afterFirst < afterFirst, `${source.readBytes - afterFirst} vs ${afterFirst}`);
  });

  test("a file source reads the open file, and nothing once released", async () => {
    const target = path.join(root, "two.zip");
    await writeFile(target, zipOf(new Map([["one.txt", Buffer.from("one")]])));
    const opened = await openFileSafely(target, 1024);
    assert.equal(opened.kind, "ok");
    if (opened.kind !== "ok") return;
    const source = fileZipSource(opened.handle.fd, opened.size);
    const limits = { maxEntries: 10, maxInflatedBytes: 100 };
    try {
      assert.equal(readZipEntry(source, "one.txt", limits)?.toString(), "one");
      source.release();
      assert.throws(() => source.read(0, 4), /the file was closed/);
    } finally {
      await opened.handle.close();
    }
  });
});
