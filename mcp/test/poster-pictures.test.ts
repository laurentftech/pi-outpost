/**
 * The picture folder of the posters extension (mcp-poster-app), through its tools and against a
 * real folder. What the card draws and scales in a browser is in e2e/mcp-poster-pictures.spec.ts;
 * here its app-only tools are called with copies made up for the test.
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { readPage } from "@pi-outpost/posters/format";
import { LocalPictureStore } from "../src/posters/pictures.ts";
import { createPosterServer } from "../src/posters/server.ts";
import { LocalPosterStore } from "../src/posters/store.ts";

const temporary: string[] = [];
after(async () => {
  for (const dir of temporary) await fs.rm(dir, { recursive: true, force: true });
});

type Block = { type: string; text?: string; data?: string; mimeType?: string };
type Result = { isError?: boolean; content: Block[]; structuredContent?: Record<string, unknown> };
type Listed = Array<{ name: string; marker: string; version: string; prepared: boolean }>;

async function connect(patience = 0) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-pictures-"));
  temporary.push(folder);
  const server = createPosterServer({ store: await LocalPosterStore.open(folder), pictures: new LocalPictureStore(folder, patience), viewHtml: "<!doctype html><title>view</title>" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test-host", version: "1" });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as Result;
    const text = result.content[0]?.text ?? "";
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // A plain sentence.
    }
    return { ...result, text, json };
  };
  const images = path.join(folder, "Images");
  const put = async (name: string, bytes: Uint8Array) => {
    await fs.mkdir(images, { recursive: true });
    await fs.writeFile(path.join(images, name), bytes);
  };
  const listed = async () => (await call("folder_pictures")).structuredContent!.pictures as Listed;
  return { client, folder, images, call, put, listed };
}

/** Bytes that begin as a PNG does, told apart by `seed`: nothing here decodes them. */
function png(seed: string, size = 400): Buffer {
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(size, seed)]);
}
const dataUrl = (bytes: Buffer) => `data:image/png;base64,${bytes.toString("base64")}`;
const poster = (html: string, css = "") => ({ title: "Garden", html, css, format: "A4-portrait" });

// openlore: scenario=APicturePutInTheFolderIsListed spec=mcp-poster-app
test("APicturePutInTheFolderIsListed: with its name, size and marker, and no picture data", async () => {
  const { call, put, images } = await connect();
  const none = await call("list_pictures");
  assert.deepEqual(none.json.pictures, []);
  assert.match(none.json.note as string, /show_pictures/);
  await assert.rejects(fs.stat(images), "nothing is made in the folder just by looking");
  await put("Rose (l'été) & co.png", png("a", 2000));
  const { json, content } = await call("list_pictures");
  assert.deepEqual(json.pictures, [{ name: "Rose (l'été) & co.png", marker: "folder-picture:Rose%20%28l%27%C3%A9t%C3%A9%29%20%26%20co.png", kB: 2 }]);
  assert.equal(content.length, 1);
  assert.doesNotMatch(content[0]!.text!, /base64/);
  // The marker as listed stands in an attribute and in url(), whatever the name holds.
  const { marker } = (json.pictures as Array<{ marker: string }>)[0]!;
  const created = await call("create_poster", poster(`<img src="${marker}">`, `.a { background: url(${marker}); }`));
  assert.ok(!created.isError, created.text);
});

// openlore: scenario=OnlyPicturesOfTheFolderAreRead spec=mcp-poster-app
test("OnlyPicturesOfTheFolderAreRead: a link, a hidden file, a text file and a path outside are neither listed nor placed", async () => {
  const { call, put, folder, images, listed } = await connect();
  await put("good.png", png("g"));
  await put(".hidden.png", png("h"));
  await put("words.png", Buffer.from("just some words, not a picture"));
  await fs.writeFile(path.join(folder, "outside.png"), png("o"));
  const refused = [".hidden.png", "words.png", "../outside.png", path.join(folder, "outside.png")];
  // Windows allows links only with a privilege; the rest is checked there all the same.
  if (await fs.symlink(path.join(folder, "outside.png"), path.join(images, "link.png")).then(() => true, () => false)) refused.push("link.png");
  assert.deepEqual((await listed()).map(({ name }) => name), ["good.png"]);
  for (const name of refused) {
    const result = await call("create_poster", poster(`<img src="folder-picture:${encodeURIComponent(name)}">`));
    assert.equal(result.isError, true, name);
    assert.ok((result.json.error as string).includes(`"${name}"`), name);
    const looked = await call("list_pictures", { see: [name] });
    assert.deepEqual(looked.content.slice(1), [{ type: "text", text: `No picture "${name}" in the folder.` }], name);
  }
  assert.deepEqual((await call("list_posters")).json.posters, []);
});

test("A picture folder that is a link is refused, for reading and for adding", async (t) => {
  const { call, folder, images } = await connect();
  const elsewhere = path.join(folder, "elsewhere");
  await fs.mkdir(elsewhere);
  await fs.writeFile(path.join(elsewhere, "a.png"), png("a"));
  if (!(await fs.symlink(elsewhere, images, "dir").then(() => true, () => false))) return t.skip("no links here");
  assert.match((await call("list_pictures")).json.error as string, /not a folder of its own/);
  assert.equal((await call("add_folder_picture", { name: "b.png", page: dataUrl(png("b")), preview: dataUrl(png("b")) })).isError, true);
  assert.deepEqual(await fs.readdir(elsewhere), ["a.png"]);
});

// openlore: scenario=AnAddedPictureReplacesNothing spec=mcp-poster-app
test("AnAddedPictureReplacesNothing: a different picture of the same name gets a name of its own", async () => {
  const { call, put, images } = await connect();
  await put("rose.png", png("a"));
  const add = async (name: string, seed: string) => (await call("add_folder_picture", { name, page: dataUrl(png(seed)), preview: dataUrl(png(seed)) })).structuredContent!.name;
  assert.equal(await add("rose.png", "b"), "rose (2).png");
  assert.deepEqual(await fs.readFile(path.join(images, "rose.png")), png("a"));
  assert.deepEqual(await fs.readFile(path.join(images, "rose (2).png")), png("b"));
  assert.equal(await add("rose.png", "b"), "rose (2).png", "the same picture again is kept once");
  assert.equal(await add("../../escape.png", "c"), "escape.png", "a name cannot lead out of the folder");
  assert.equal(await add("...", "d"), "Picture.png");
  assert.deepEqual((await fs.readdir(images)).sort(), ["Picture.png", "escape.png", "rose (2).png", "rose.png"]);
  const words = `data:image/png;base64,${Buffer.from("not a picture at all").toString("base64")}`;
  assert.equal((await call("add_folder_picture", { name: "x.png", page: words, preview: words })).isError, true);
});

// openlore: scenario=OnlyTheNamedPicturesAreShown spec=mcp-poster-app
test("OnlyTheNamedPicturesAreShown: two images after their markers, the ten names; at most eight at once, the others named", async () => {
  const { call, put } = await connect();
  const names = Array.from({ length: 10 }, (_, n) => `p${n}.png`);
  for (const name of names) await put(name, png(name));
  const two = await call("list_pictures", { see: ["p3.png", "p7.png"] });
  assert.deepEqual((two.json.pictures as Listed).map(({ name }) => name), names);
  assert.deepEqual(two.content.slice(1).map((block) => block.text ?? block.data), ["folder-picture:p3.png:", png("p3.png").toString("base64"), "folder-picture:p7.png:", png("p7.png").toString("base64")]);
  const all = await call("list_pictures", { see: names });
  assert.equal(all.content.filter(({ type }) => type === "image").length, 8);
  assert.match(all.content.at(-1)!.text!, /p8\.png, p9\.png/);
});

// openlore: scenario=APosterIsCreatedWithPictures spec=mcp-poster-app
test("APosterIsCreatedWithPictures: the poster keeps the picture once the file is deleted, and is read back as a marker", async () => {
  const { call, put, folder, images } = await connect();
  await put("Rose rouge.png", png("r"));
  const { marker } = ((await call("list_pictures")).json.pictures as Listed)[0]!;
  const created = await call("create_poster", poster(`<img src="${marker}" alt="rose">`));
  assert.ok(!created.isError, created.text);
  await fs.rm(path.join(images, "Rose rouge.png"));
  assert.ok(readPage(await fs.readFile(path.join(folder, "Garden.poster.html"), "utf8")).html.includes(dataUrl(png("r"))));
  const read = await call("get_poster", { id: created.json.id });
  assert.match(read.json.html as string, /<img src="poster-picture:1" alt="rose">/);
  assert.doesNotMatch(read.text, /base64|folder-picture/);
});

// openlore: scenario=AFinishedPosterIsDecorated spec=mcp-poster-app
test("AFinishedPosterIsDecorated: the person's saved corrections stay, and the revision before is kept", async () => {
  const { call, put } = await connect();
  const { id } = (await call("create_poster", poster("<h1>Gardn</h1>"))).json as { id: string };
  await call("save_poster", { id, base_revision: 1, html: `<h1>Garden</h1><img src="${dataUrl(png("mine"))}">`, css: "h1 { color: green; }" });
  await put("leaf.png", png("l"));
  const read = await call("get_poster", { id });
  const updated = await call("update_poster", { id, base_revision: 2, html: `${read.json.html as string}<i class="leaf"></i>`, css: `${read.json.css as string} .leaf { background-image: url("folder-picture:leaf.png"); }`, format: "A4-portrait" });
  assert.ok(!updated.isError, updated.text);
  const [now, before] = [await call("poster_pictures", { id, revision: 3 }), await call("poster_pictures", { id, revision: 2 })];
  assert.deepEqual(now.structuredContent!.pictures, [dataUrl(png("mine")), dataUrl(png("l"))]);
  assert.deepEqual(before.structuredContent!.pictures, [dataUrl(png("mine"))]);
  const after3 = await call("get_poster", { id });
  assert.match(after3.json.html as string, /<h1>Garden<\/h1>/);
  assert.match(after3.json.css as string, /color: green/);
});

// openlore: scenario=ABorderStoresEachPictureOnce spec=mcp-poster-app
test("ABorderStoresEachPictureOnce: twenty elements drawn by two rules hold two pictures", async () => {
  const { call, put, folder } = await connect();
  await put("a.png", png("a", 30_000));
  await put("b.png", png("b", 30_000));
  const spots = Array.from({ length: 20 }, (_, n) => `<i class="${n % 2 ? "a" : "b"}"></i>`).join("");
  const created = await call("create_poster", poster(spots, `.a { background-image: url("folder-picture:a.png"); } .b { background-image: url("folder-picture:b.png"); }`));
  assert.ok(!created.isError, created.text);
  const file = await fs.readFile(path.join(folder, "Garden.poster.html"), "utf8");
  for (const seed of ["a", "b"]) assert.equal(file.split(dataUrl(png(seed, 30_000))).length - 1, 1, seed);
});

test("A picture repeated as <img> until the poster is too large is refused with the way to store it once", async () => {
  const { call, put } = await connect();
  await put("big.png", png("b", 2_000_000));
  const refused = await call("create_poster", poster('<img src="folder-picture:big.png">'.repeat(4)));
  assert.match(refused.json.error as string, /one stylesheet rule.*background-image/);
  const placed = await call("create_poster", poster('<i class="b"></i>'.repeat(4), '.b { background-image: url("folder-picture:big.png"); }'));
  assert.ok(!placed.isError, placed.text);
});

// openlore: scenario=AnUnknownPictureIsRefused spec=mcp-poster-app
test("AnUnknownPictureIsRefused: named, and the poster is unchanged", async () => {
  const { call, put } = await connect();
  await put("a.png", png("a"));
  const { id } = (await call("create_poster", poster("<p>one</p>"))).json as { id: string };
  for (const marker of ["folder-picture:missing.png", "folder-picture:%E0%A4%A.png"]) {
    const result = await call("update_poster", { id, base_revision: 1, html: `<img src="folder-picture:a.png"><img src="${marker}">`, css: "", format: "A4-portrait" });
    assert.equal(result.isError, true);
    assert.ok((result.json.error as string).includes(marker.slice("folder-picture:".length)), result.text);
  }
  const read = await call("get_poster", { id });
  assert.equal(read.json.current_revision, 1);
  assert.equal(read.json.html, "<p>one</p>");
});

// openlore: scenario=AChangedPictureIsPreparedAgain spec=mcp-poster-app
test("AChangedPictureIsPreparedAgain: a copy is not used once its file changed, and a write waits for the card just shown", async () => {
  const { call, put, listed, images } = await connect(5_000);
  await put("photo.png", png("a", 3_500_000));
  const place = () => call("create_poster", poster(`<img src="folder-picture:photo.png">`));
  assert.match((await place()).json.error as string, /too large.*show_pictures/);
  const [first] = await listed();
  assert.equal(first!.prepared, false);
  assert.equal((await call("keep_picture_copies", { name: "photo.png", version: first!.version, preview: dataUrl(png("s")), page: dataUrl(png("small")) })).isError, undefined);
  assert.equal((await listed())[0]!.prepared, true);
  const placed = await place();
  assert.ok(!placed.isError, placed.text);

  await put("photo.png", png("b", 3_600_000));
  const refused = await place();
  assert.match(refused.json.error as string, /too large/, "the former picture is not used");
  assert.equal((await call("keep_picture_copies", { name: "photo.png", version: first!.version, preview: dataUrl(png("s")), page: dataUrl(png("small")) })).isError, true, "nor kept for the new file");

  await call("show_pictures");
  const waiting = place();
  const [second] = await listed();
  await call("keep_picture_copies", { name: "photo.png", version: second!.version, preview: dataUrl(png("t")), page: dataUrl(png("new")) });
  const done = await waiting;
  assert.ok(!done.isError, done.text);
  const { pictures } = (await call("poster_pictures", { id: done.json.id, revision: 1 })).structuredContent as { pictures: string[] };
  assert.deepEqual(pictures, [dataUrl(png("new"))]);
  assert.deepEqual(await fs.readFile(path.join(images, "photo.png")), png("b", 3_600_000), "the photo's file is unchanged");
});

test("A file is handed to the card in parts that make it whole", async () => {
  const { call, put, listed } = await connect();
  const photo = png("abcdefg", 4_500_000);
  await put("photo.png", photo);
  const [{ version }] = (await listed()) as [Listed[number]];
  const parts: Buffer[] = [];
  for (let offset: number | undefined = 0; offset !== undefined; ) {
    const part = (await call("read_folder_picture", { name: "photo.png", version, offset })).structuredContent as { data: string; next?: number };
    parts.push(Buffer.from(part.data, "base64"));
    offset = part.next;
  }
  assert.equal(parts.length, 3);
  assert.ok(Buffer.concat(parts).equals(photo));
});

// openlore: scenario=SeveralPicturesAreRemoved spec=mcp-poster-app
test("SeveralPicturesAreRemoved, AReplacedFileIsNotErased: files and copies go, a poster keeps its picture, a changed file stays", async () => {
  const { call, put, folder, images, listed } = await connect();
  const copies = path.join(folder, ".posters", ".pictures");
  for (const seed of ["a", "b", "c", "d", "e"]) await call("add_folder_picture", { name: `${seed}.png`, page: dataUrl(png(seed)), preview: dataUrl(png(seed)) });
  const created = await call("create_poster", poster(`<img src="folder-picture:a.png">`));
  const before = await listed();
  assert.equal((await fs.readdir(copies)).length, 5);
  const pick = (...names: string[]) => before.filter(({ name }) => names.includes(name)).map(({ name, version }) => ({ name, version }));
  assert.deepEqual((await call("remove_folder_pictures", { pictures: pick("a.png", "b.png") })).structuredContent, { removed: ["a.png", "b.png"], changed: [] });
  assert.deepEqual((await fs.readdir(images)).sort(), ["c.png", "d.png", "e.png"]);
  assert.equal((await fs.readdir(copies)).length, 3);
  assert.deepEqual((await call("poster_pictures", { id: created.json.id, revision: 1 })).structuredContent!.pictures, [dataUrl(png("a"))]);

  // openlore: scenario=AReplacedFileIsNotErased spec=mcp-poster-app
  await put("c.png", png("another", 700));
  assert.deepEqual((await call("remove_folder_pictures", { pictures: pick("c.png") })).structuredContent, { removed: [], changed: ["c.png"] });
  assert.deepEqual(await fs.readFile(path.join(images, "c.png")), png("another", 700));

  await fs.rm(path.join(images, "d.png"));
  await listed();
  assert.equal((await fs.readdir(copies)).length, 2, "the copies of a file removed by hand go too");
  await fs.writeFile(path.join(folder, "outside.png"), png("o"));
  await call("remove_folder_pictures", { pictures: [{ name: "../outside.png", version: "x" }] });
  assert.deepEqual(await fs.readFile(path.join(folder, "outside.png")), png("o"), "nothing outside the folder is erased");
});

// openlore: scenario=TheModelCannotRemove spec=mcp-poster-app
test("TheModelCannotRemove, ModelTools: the model is offered seven tools, none of which adds or removes a picture", async () => {
  const { client } = await connect();
  const { tools } = await client.listTools();
  const visibility = (tool: (typeof tools)[number]) => (tool._meta as { ui?: { visibility?: string[]; resourceUri?: string } } | undefined)?.ui;
  const forModel = tools.filter((tool) => visibility(tool)?.visibility?.includes("model") ?? true).map(({ name }) => name);
  assert.deepEqual(forModel.sort(), ["create_poster", "get_poster", "list_pictures", "list_posters", "show_pictures", "show_poster", "update_poster"]);
  for (const name of ["folder_pictures", "read_folder_picture", "add_folder_picture", "keep_picture_copies", "remove_folder_pictures"]) {
    assert.deepEqual(visibility(tools.find((tool) => tool.name === name)!), { visibility: ["app"] }, name);
  }
});

// openlore: scenario=TheToolsSayWhatToDoWithAnAttachedPicture spec=mcp-poster-app
test("TheToolsSayWhatToDoWithAnAttachedPicture, TheToolsSayHowToDecorateAFinishedPoster", async () => {
  const { client } = await connect();
  const { tools } = await client.listTools();
  for (const name of ["create_poster", "update_poster"]) {
    const description = tools.find((tool) => tool.name === name)!.description!;
    assert.match(description, /attached to the conversation does not reach this extension.*call show_pictures and tell the user/s, name);
    assert.match(description, /<img src="folder-picture:Red%20rose\.png"/, name);
    assert.match(description, /repeated as decoration.*one stylesheet rule per picture/s, name);
    assert.doesNotMatch(description, /cannot put their pictures in yourself/, name);
    // openlore: scenario=TheToolsSayHowToDecorateAFinishedPoster spec=mcp-poster-app
    assert.match(description, /poster already made, keep the user's touch-ups, make room for a border.*never lay a picture over a text/s, name);
  }
});
