/**
 * attached_pictures: the pictures of the person's messages listed, looked at again and saved as
 * project files (attached-pictures). Read from a real session of pi, so that what a compaction
 * and an abandoned branch leave on the branch is what pi leaves there, not what a fake would.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { createAttachedPicturesToolDefinition } from "../src/attachedPicturesTool.ts";

const png = (width: number, height: number) => {
  const bytes = Buffer.alloc(40, 7);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
};
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 90, 0, 120, 1, 1, 0x11, 0, 0xff, 0xd9]);
const webp = (form: "VP8X" | "VP8L" | "VP8 ") => {
  const bytes = Buffer.alloc(40);
  bytes.write("RIFF", 0, "latin1");
  bytes.write("WEBP", 8, "latin1");
  bytes.write(form, 12, "latin1");
  if (form === "VP8X") {
    bytes.writeUIntLE(639, 24, 3);
    bytes.writeUIntLE(479, 27, 3);
  } else if (form === "VP8L") {
    bytes[20] = 0x2f;
    bytes.writeUInt32LE((639 | (479 << 14)) >>> 0, 21);
  } else {
    bytes.writeUInt16LE(640, 26);
    bytes.writeUInt16LE(480, 28);
  }
  return bytes;
};
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"/>');

type Result = { content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>; isError?: boolean };

let root: string;
let outside: string;
let session: SessionManager;
beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), "attached-pictures-")));
  outside = await realpath(await mkdtemp(path.join(tmpdir(), "attached-pictures-outside-")));
  session = SessionManager.inMemory(root);
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

const image = (bytes: Buffer, mimeType = "image/png") => ({ type: "image" as const, data: bytes.toString("base64"), mimeType });
const send = (text: string, ...images: ReturnType<typeof image>[]) =>
  session.appendMessage({ role: "user", content: [...(text ? [{ type: "text" as const, text }] : []), ...images], timestamp: Date.now() });

const seeing = { id: "vision-model", input: ["text", "image"] };
async function call(params: Record<string, unknown> = {}, { writableRoot = root as string | null, ctx = { sessionManager: session, model: seeing } as unknown } = {}): Promise<Result> {
  const tool = createAttachedPicturesToolDefinition({ cwd: root, writableRoot });
  return (await tool.execute("call", params as never, undefined, undefined, ctx as never)) as unknown as Result;
}
const text = (result: Result) => result.content.map((block) => block.text ?? "").join("\n");

describe("Listing", () => {
  // openlore: scenario=PicturesAreListedByMessage spec=attached-pictures
  test("PicturesAreListedByMessage: numbered from the oldest under each message's words, a tool result's picture left out", async () => {
    send("Here are my two cats", image(png(800, 600)), image(JPEG, "image/jpeg"));
    session.appendMessage({ role: "toolResult", toolCallId: "t", toolName: "read", content: [image(png(11, 12))], isError: false, timestamp: Date.now() } as never);
    send("no picture here");
    send("", image(SVG, "image/svg+xml"));
    const lines = text(await call()).split("\n");
    assert.deepEqual(lines.slice(0, 6), [
      "The user attached 3 pictures to this conversation, oldest first:",
      'With the message "Here are my two cats":',
      "- 1: PNG, 800 x 600",
      "- 2: JPEG, 120 x 90",
      "With a message without text:",
      "- 3: SVG, 30 x 20",
    ]);
    assert.deepEqual(await readdir(root), [], "listing writes nothing");
  });

  // openlore: scenario=PicturesSurviveACompaction spec=attached-pictures
  test("PicturesSurviveACompaction: a picture out of the model's context keeps its number", async () => {
    send("the first", image(png(1, 1)));
    const kept = send("the second", image(png(2, 2)));
    session.appendCompaction("what was said", kept, 1000);
    send("the third", image(png(3, 3)));
    const inContext = JSON.stringify(session.buildSessionContext().messages);
    assert.ok(!inContext.includes(png(1, 1).toString("base64")), "the first picture left the context");
    assert.match(text(await call()), /- 1: PNG, 1 x 1\n[^\n]*\n- 2: PNG, 2 x 2\n[^\n]*\n- 3: PNG, 3 x 3/);
  });

  // openlore: scenario=AnAbandonedBranchIsNotListed spec=attached-pictures
  test("AnAbandonedBranchIsNotListed: a message gone back on takes its picture with it", async () => {
    const first = send("hello");
    send("with a picture", image(png(5, 5)));
    session.branch(first);
    send("another way", image(png(6, 6)));
    const listed = text(await call());
    assert.match(listed, /attached 1 picture to/);
    assert.match(listed, /- 1: PNG, 6 x 6/);
    assert.doesNotMatch(listed, /5 x 5/);
  });

  // openlore: scenario=NoPictureIsSaidPlainly spec=attached-pictures
  test("NoPictureIsSaidPlainly: none attached, or a sub-agent that cannot read the conversation", async () => {
    send("hello");
    assert.match(text(await call()), /attached no picture/);
    const save = [{ picture: 1, path: "a.png" }];
    const none = await call({ save });
    assert.equal(none.isError, true);
    const child = await call({ save }, { ctx: { sessionManager: { getSessionId: () => "s", getSessionFile: () => undefined } } });
    assert.equal(child.isError, true);
    assert.match(text(child), /belong to the main conversation/);
    assert.deepEqual(await readdir(root), []);
  });

  test("the three forms of WebP give their size, and a long message is cut", async () => {
    send("x".repeat(200), image(webp("VP8X"), "image/webp"), image(webp("VP8L"), "image/webp"), image(webp("VP8 "), "image/webp"));
    const listed = text(await call());
    assert.equal(listed.match(/WebP, 640 x 480/g)?.length, 3);
    assert.ok(listed.includes(`"${"x".repeat(80)}…"`));
  });
});

describe("Looking again", () => {
  // openlore: scenario=AForgottenPictureIsShownAgain spec=attached-pictures
  test("AForgottenPictureIsShownAgain: the picture after its number, once compacted away", async () => {
    send("the first", image(png(1, 1)));
    const kept = send("go on");
    session.appendCompaction("what was said", kept, 1000);
    const result = await call({ show: [1, 4] });
    assert.deepEqual(result.content.map((block) => block.type), ["text", "image", "text"]);
    assert.equal(result.content[0]!.text, "Picture 1:");
    assert.equal(result.content[1]!.data, png(1, 1).toString("base64"));
    assert.match(result.content[2]!.text!, /no picture 4 \(they go from 1 to 1\)/);
  });

  test("eight at most, the rest counted, and none for a model that takes no images", async () => {
    send("many", ...Array.from({ length: 10 }, (_, index) => image(png(index + 1, 1))));
    const show = Array.from({ length: 10 }, (_, index) => index + 1);
    const seen = await call({ show });
    assert.equal(seen.content.filter((block) => block.type === "image").length, 8);
    assert.match(text(seen), /2 more not shown/);
    const blind = await call({ show }, { ctx: { sessionManager: session, model: { id: "text-model", input: ["text"] } } });
    assert.equal(blind.isError, true);
    assert.deepEqual(blind.content.map((block) => block.type), ["text"]);
    assert.match(text(blind), /text-model\) does not take images/);
  });
});

describe("Saving", () => {
  const images = path.join("posters", "images");

  // openlore: scenario=PicturesBecomeProjectFiles spec=attached-pictures
  test("PicturesBecomeProjectFiles: the folder is made, the bytes are those attached, the answer names each file", async () => {
    send("my cats", image(png(800, 600)), image(JPEG, "image/jpeg"));
    const result = await call({ save: [{ picture: 1, path: "posters/images/cat.png" }, { picture: 2, path: "posters/images/kitten.jpeg" }] });
    assert.equal(result.isError, undefined);
    assert.equal(text(result), "Picture 1: written to posters/images/cat.png (PNG, 800 x 600).\nPicture 2: written to posters/images/kitten.jpeg (JPEG, 120 x 90).");
    assert.deepEqual(await readFile(path.join(root, images, "cat.png")), png(800, 600));
    assert.deepEqual(await readFile(path.join(root, images, "kitten.jpeg")), JPEG);
  });

  // openlore: scenario=AnExistingFileIsKept spec=attached-pictures
  test("AnExistingFileIsKept: its picture is refused and the other written; the same name twice keeps the first", async () => {
    send("my cats", image(png(1, 1)), image(png(2, 2)));
    await mkdir(path.join(root, images), { recursive: true });
    await writeFile(path.join(root, images, "cat.png"), "mine");
    const result = await call({ save: [{ picture: 1, path: "posters/images/cat.png" }, { picture: 2, path: "posters/images/b.png" }, { picture: 1, path: "posters/images/b.png" }, { picture: 9, path: "posters/images/c.png" }] });
    assert.equal(result.isError, undefined, "something was written");
    const lines = text(result).split("\n");
    assert.match(lines[0]!, /^Picture 1: not written: .*already exists and is kept/);
    assert.match(lines[1]!, /^Picture 2: written/);
    assert.match(lines[2]!, /^Picture 1: not written: .*already exists/);
    assert.match(lines[3]!, /no picture 9/);
    assert.equal(await readFile(path.join(root, images, "cat.png"), "utf8"), "mine");
    assert.deepEqual(await readFile(path.join(root, images, "b.png")), png(2, 2));
  });

  // openlore: scenario=AWrongExtensionIsCorrected spec=attached-pictures
  test("AWrongExtensionIsCorrected: a JPEG is not written as cat.png, whatever it was declared", async () => {
    send("my cat", image(JPEG, "image/png"));
    const result = await call({ save: [{ picture: 1, path: "posters/cat.png" }] });
    assert.equal(result.isError, true);
    assert.match(text(result), /it is a JPEG: give "posters\/cat\.png" the extension \.jpg/);
    assert.deepEqual(await readdir(root), []);
  });

  // openlore: scenario=AnUnsupportedPictureIsNamed spec=attached-pictures
  test("AnUnsupportedPictureIsNamed: bytes that are no picture a poster takes, though declared a PNG", async () => {
    send("my photo", image(Buffer.from("....ftypheic and the rest"), "image/png"));
    assert.match(text(await call()), /- 1: cannot be saved: only PNG, JPEG, GIF, WebP and SVG/);
    const result = await call({ save: [{ picture: 1, path: "posters/photo.png" }] });
    assert.equal(result.isError, true);
    assert.match(text(result), /only PNG, JPEG, GIF, WebP and SVG pictures can be saved/);
    assert.deepEqual(await readdir(root), []);
  });

  // openlore: scenario=NothingIsWrittenOutsideTheZone spec=attached-pictures
  test("NothingIsWrittenOutsideTheZone: outside, or in a read-only project, no file and no folder", async () => {
    send("my cat", image(png(1, 1)));
    for (const target of ["../new/cat.png", path.join(outside, "new", "cat.png")]) {
      const result = await call({ save: [{ picture: 1, path: target }] });
      assert.equal(result.isError, true);
      assert.match(text(result), /outside the writable zone .*Choose a path inside that zone/);
    }
    const readOnly = await call({ save: [{ picture: 1, path: "new/cat.png" }] }, { writableRoot: null });
    assert.equal(readOnly.isError, true);
    assert.match(text(readOnly), /read-only/);
    assert.deepEqual([await readdir(root), await readdir(outside)], [[], []]);
  });

  test("NothingIsWrittenOutsideTheZone: nor through a link leaving it", async (t) => {
    try {
      await symlink(outside, path.join(root, "escape"), "junction");
    } catch {
      return t.skip("links unavailable on this platform");
    }
    send("my cat", image(png(1, 1)));
    const result = await call({ save: [{ picture: 1, path: "escape/new/cat.png" }] });
    assert.equal(result.isError, true);
    assert.match(text(result), /outside the writable zone/);
    assert.deepEqual(await readdir(outside), []);
  });
});
