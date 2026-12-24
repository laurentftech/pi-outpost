/**
 * The posters extension's tools as a host sees them: the SDK's client over an in-memory
 * transport, against a real store in a temporary folder. The scenarios are mcp-poster-app's.
 */
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { CREATION_EXAMPLE } from "@pi-outpost/apps-core/descriptions";
import { MAX_POSTER_BYTES, pageOf, readPage } from "@pi-outpost/posters/format";
import { POSTER_EXAMPLE, POSTER_GUIDE } from "@pi-outpost/posters/guide";
import { posterDocx } from "@pi-outpost/posters/office";
import { createPosterServer, viewUriFor } from "../src/posters/server.ts";
import { LocalPosterStore } from "../src/posters/store.ts";
import { createServer } from "../src/server.ts";
import { LocalPlanningStore } from "../src/store.ts";

const VIEW_HTML = "<!doctype html><title>poster editor</title>";
const temporary: string[] = [];
after(async () => {
  for (const dir of temporary) await fs.rm(dir, { recursive: true, force: true });
});

type Result = { isError?: boolean; content: Array<{ type: string; text?: string }>; structuredContent?: Record<string, unknown> };

async function connect(folder?: string) {
  const root = folder ?? (await fs.mkdtemp(path.join(os.tmpdir(), "outpost-posters-")));
  if (!folder) temporary.push(root);
  const server = createPosterServer({ store: await LocalPosterStore.open(root), viewHtml: VIEW_HTML });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test-host", version: "1" });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as Result;
    const text = result.content.map((block) => block.text ?? "").join("");
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // A plain sentence.
    }
    return { ...result, text, json };
  };
  return { client, folder: root, call };
}

const poster = (title = "Class rules") => ({ title, html: POSTER_EXAMPLE.html, css: POSTER_EXAMPLE.css, format: POSTER_EXAMPLE.format });

// openlore: scenario=EveryRevisionIsKept spec=mcp-poster-app
test("EveryRevisionIsKept: the file holds the latest version, and revisions 1 to 3 can each be read", async () => {
  const { call, folder } = await connect();
  const created = await call("create_poster", poster());
  assert.equal(created.isError, undefined);
  const id = created.json.id as string;
  await call("update_poster", { id, base_revision: 1, html: POSTER_EXAMPLE.html.replace("Our class rules", "Version two"), css: POSTER_EXAMPLE.css, format: "A4-portrait" });
  await call("update_poster", { id, base_revision: 2, html: POSTER_EXAMPLE.html.replace("Our class rules", "Version three"), css: POSTER_EXAMPLE.css, format: "A4-portrait" });
  const file = await fs.readFile(path.join(folder, "Class rules.poster.html"), "utf8");
  assert.match(readPage(file).html, /Version three/);
  for (const [revision, title] of [[1, "Our class rules"], [2, "Version two"], [3, "Version three"]] as const) {
    const read = await call("get_poster", { id, revision });
    assert.equal(read.json.revision, revision);
    assert.equal(read.json.current_revision, 3);
    assert.match(read.json.html as string, new RegExp(title));
  }
});

// openlore: scenario=AnUpdateFromAnOldRevisionIsRefused spec=mcp-poster-app
test("AnUpdateFromAnOldRevisionIsRefused: the refusal says revision 2 was made by the user, and nothing changes", async () => {
  const { call } = await connect();
  const id = (await call("create_poster", poster())).json.id as string;
  const saved = await call("save_poster", { id, base_revision: 1, html: POSTER_EXAMPLE.html.replace("I listen", "I listen carefully"), css: POSTER_EXAMPLE.css });
  assert.equal(saved.structuredContent?.revision, 2);
  const stale = await call("update_poster", { id, base_revision: 1, html: "<p>model</p>", css: "", format: "A4-portrait" });
  assert.equal(stale.isError, true);
  assert.match(stale.json.error as string, /revision 2 was made by the user in the editor\. Read it with get_poster/);
  const read = await call("get_poster", { id });
  assert.equal(read.json.revision, 2);
  assert.equal(read.json.last_changed_by, "the user, in the editor");
  assert.match(read.json.html as string, /I listen carefully/);
});

test("A save from the editor over a newer revision is refused, and the newer one is kept", async () => {
  const { call } = await connect();
  const id = (await call("create_poster", poster())).json.id as string;
  await call("update_poster", { id, base_revision: 1, html: "<p>the model's revision 2</p>", css: "", format: "A4-portrait" });
  const stale = await call("save_poster", { id, base_revision: 1, html: "<p>the user's edit of revision 1</p>", css: "" });
  assert.equal(stale.isError, true);
  assert.match(stale.json.error as string, /is at revision 2, not 1; revision 2 was made by the model/);
  assert.match((await call("get_poster", { id })).json.html as string, /the model's revision 2/);
});

test("ModelTools: the descriptions carry the shared guide, and create/update refuse what the format refuses", async () => {
  const { client, call } = await connect();
  const { tools } = await client.listTools();
  for (const name of ["create_poster", "update_poster"]) assert.ok(tools.find((tool) => tool.name === name)!.description!.includes(POSTER_GUIDE), name);
  const script = await call("create_poster", { ...poster(), html: "<p>x</p><script>alert(1)</script>" });
  assert.equal(script.isError, true);
  assert.match(script.json.error as string, /holds no script/);
  const format = await call("create_poster", { ...poster(), format: "Letter" });
  assert.equal(format.isError, true);
});

// openlore: scenario=ThePosterIsShownInTheConversation spec=mcp-poster-app
test("ThePosterIsShownInTheConversation: show_poster declares the editor and hands it the poster", async () => {
  const { client, call } = await connect();
  const id = (await call("create_poster", poster())).json.id as string;
  const { tools } = await client.listTools();
  const show = tools.find((tool) => tool.name === "show_poster")!;
  assert.equal((show._meta as { ui?: { resourceUri?: string } }).ui?.resourceUri, viewUriFor(VIEW_HTML));
  const { contents } = await client.readResource({ uri: viewUriFor(VIEW_HTML) });
  assert.equal(contents[0]!.mimeType, RESOURCE_MIME_TYPE);
  assert.equal((contents[0] as { text: string }).text, VIEW_HTML);
  const shown = await call("show_poster", { id });
  assert.equal(shown.structuredContent?.id, id);
  assert.equal(shown.structuredContent?.html, POSTER_EXAMPLE.html);
  assert.equal(shown.structuredContent?.format, "A4-portrait");
  assert.match(shown.text, /You do not see it\. If the user retouches it and saves, get_poster returns their version\./);
});

// openlore: scenario=TheModelIsNotOfferedSaving spec=mcp-poster-app
test("TheModelIsNotOfferedSaving: saving and exporting are tools only the view can call, and name no view", async () => {
  const { client } = await connect();
  const { tools } = await client.listTools();
  for (const name of ["save_poster", "save_export", "poster_pictures"]) {
    const ui = (tools.find((tool) => tool.name === name)!._meta as { ui?: { visibility?: string[]; resourceUri?: string } }).ui;
    assert.deepEqual(ui?.visibility, ["app"], name);
    assert.equal(ui?.resourceUri, undefined, name);
  }
  const forModel = tools.filter((tool) => !(tool._meta as { ui?: { visibility?: string[] } } | undefined)?.ui?.visibility?.every((who) => who === "app")).map((tool) => tool.name);
  assert.deepEqual(forModel.sort(), ["create_poster", "get_poster", "list_pictures", "list_posters", "show_pictures", "show_poster", "update_poster"]);
});

// openlore: scenario=AWordExportIsDownloaded spec=mcp-poster-app
// openlore: scenario=ASecondExportIsNumbered spec=poster-documents
test("Exports are kept beside the poster under its name, spaces kept, never over an earlier one", async () => {
  const { call, folder } = await connect();
  const id = (await call("create_poster", poster("Prepositions of Place"))).json.id as string;
  const docx = posterDocx("Prepositions of Place", "A4-portrait", { png: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), width: 10, height: 14 });
  const bytes = Buffer.from(docx).toString("base64");
  const first = await call("save_export", { id, kind: "docx", bytes });
  assert.equal(first.structuredContent?.file, "Prepositions of Place.docx");
  const second = await call("save_export", { id, kind: "docx", bytes });
  assert.equal(second.structuredContent?.file, "Prepositions of Place (2).docx");
  assert.deepEqual(new Uint8Array(await fs.readFile(path.join(folder, "Prepositions of Place.docx"))), docx);
  const pdf = Buffer.from("%PDF-1.4 a page");
  assert.equal((await call("save_export", { id, kind: "pdf", bytes: pdf.toString("base64") })).structuredContent?.file, "Prepositions of Place.pdf");
  assert.equal((await call("save_export", { id, kind: "pdf", bytes: pdf.toString("base64") })).structuredContent?.file, "Prepositions of Place (2).pdf");
  assert.deepEqual(await fs.readFile(path.join(folder, "Prepositions of Place.pdf")), pdf);
  // Each kind takes its own bytes only.
  assert.equal((await call("save_export", { id, kind: "pdf", bytes })).isError, true);
  assert.equal((await call("save_export", { id, kind: "docx", bytes: pdf.toString("base64") })).isError, true);
  assert.equal((await fs.readdir(folder)).filter((name) => /\.(pdf|docx)$/.test(name)).length, 4);
  const notZip = await call("save_export", { id, kind: "pptx", bytes: Buffer.from("not a zip").toString("base64") });
  assert.equal(notZip.isError, true);
  assert.equal((await fs.readdir(folder)).filter((name) => name.endsWith(".pptx")).length, 0);
});

// openlore: scenario=PlanningsAndPostersShareAFolder spec=mcp-poster-app
test("PlanningsAndPostersShareAFolder: neither lists the other's files nor reports them broken", async () => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-shared-"));
  temporary.push(folder);
  const posters = await connect(folder);
  await posters.call("create_poster", poster());
  const planningServer = createServer({ store: await LocalPlanningStore.open(folder), viewHtml: "<!doctype html>" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await planningServer.connect(serverSide);
  const plannings = new Client({ name: "test-host", version: "1" });
  await plannings.connect(clientSide);
  const planning = { ...structuredClone(CREATION_EXAMPLE), data: { ...structuredClone(CREATION_EXAMPLE.data), title: "Works" } };
  await plannings.callTool({ name: "create_planning", arguments: { planning } });
  const listedPlannings = JSON.parse(((await plannings.callTool({ name: "list_plannings", arguments: {} })) as Result).content[0]!.text!) as { plannings: Array<{ title: string; unreadable?: unknown }> };
  assert.deepEqual(listedPlannings.plannings.map((entry) => [entry.title, entry.unreadable]), [["Works", undefined]]);
  const listedPosters = (await posters.call("list_posters")).json as { posters: Array<{ title: string }> };
  assert.deepEqual(listedPosters.posters.map((entry) => entry.title), ["Class rules"]);
});

// openlore: scenario=AReinstalledEditorIsANewView spec=mcp-poster-app
test("AReinstalledEditorIsANewView: a changed editor page is a new resource name", () => {
  assert.notEqual(viewUriFor("<p>editor 1</p>"), viewUriFor("<p>editor 2</p>"));
  assert.equal(viewUriFor("<p>same</p>"), viewUriFor("<p>same</p>"));
});

/** The example poster as the user leaves it after putting two pictures in through the editor. */
const BREAD = `data:image/png;base64,${"iVBOR".repeat(20_000)}`;
const PHOTO = `data:image/jpeg;base64,${"/9j/4".repeat(30_000)}`;
const withPictures = (html: string) =>
  html.replace('<img class="photo" data-poster-picture="class photo" alt="Our class">', `<img class="photo" data-poster-picture="class photo" alt="Our class" src="${PHOTO}">`).replace("</main>", `<img alt="bread" src="${BREAD}"></main>`);

async function posterWithPictures() {
  const host = await connect();
  const id = (await host.call("create_poster", poster())).json.id as string;
  const saved = await host.call("save_poster", { id, base_revision: 1, html: withPictures(POSTER_EXAMPLE.html), css: POSTER_EXAMPLE.css });
  assert.equal(saved.isError, undefined, saved.text);
  return { ...host, id };
}

// openlore: scenario=GetPosterReturnsMarkers spec=poster-elements
test("GetPosterReturnsMarkers: the model reads markers and an inventory, no picture data, and the rest as saved", async () => {
  const { call, id } = await posterWithPictures();
  const read = await call("get_poster", { id });
  const html = read.json.html as string;
  assert.ok(!read.text.includes("base64"), "no picture data reaches the model");
  assert.match(html, /^<!-- poster pictures: poster-picture:1 \(bread\) \d+ kB; poster-picture:2 \(class photo\) \d+ kB\./);
  assert.ok(html.includes('<img alt="bread" src="poster-picture:1">') && html.includes('alt="Our class" src="poster-picture:2"'));
  assert.ok(html.includes("I raise my hand") && html.includes("Together, we learn better!"));
  // Shown, the structured content carries markers too: Claude Code hands it to the model.
  const shown = await call("show_poster", { id });
  assert.ok(!JSON.stringify(shown.structuredContent).includes("base64"));
  assert.equal(shown.structuredContent?.pictures, 2);
  // The view gets the pictures from its own tool, in marker order.
  const pictures = await call("poster_pictures", { id, revision: 2 });
  assert.deepEqual(pictures.structuredContent?.pictures, [BREAD, PHOTO]);
});

// openlore: scenario=TheModelRewritesAPosterAndKeepsItsPictures spec=poster-elements
test("TheModelRewritesAPosterAndKeepsItsPictures: a title changed from the markers read, both pictures kept unchanged", async () => {
  const { call, id, folder } = await posterWithPictures();
  const read = await call("get_poster", { id });
  const updated = await call("update_poster", { id, base_revision: 2, html: (read.json.html as string).replace("Our class rules", "Our rules"), css: read.json.css, format: "A4-portrait" });
  assert.equal(updated.isError, undefined, updated.text);
  const file = readPage(await fs.readFile(path.join(folder, "Class rules.poster.html"), "utf8"));
  assert.equal(file.html, withPictures(POSTER_EXAMPLE.html).replace("Our class rules", "Our rules"));
});

// openlore: scenario=AnUnknownMarkerIsRefused spec=poster-elements
test("AnUnknownMarkerIsRefused: a marker naming no picture of the revision read is refused, and nothing is written", async () => {
  const { call, id } = await posterWithPictures();
  const read = await call("get_poster", { id });
  const refused = await call("update_poster", { id, base_revision: 2, html: `${read.json.html as string}<img src="poster-picture:5">`, css: read.json.css, format: "A4-portrait" });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /poster-picture:5 names no picture of this poster \(it has poster-picture:1 to poster-picture:2\)/);
  assert.equal((await call("get_poster", { id })).json.revision, 2);
  // A new poster has no pictures to name.
  const fresh = await call("create_poster", { ...poster("Fresh"), html: '<img src="poster-picture:1">' });
  assert.equal(fresh.isError, true);
  assert.match(fresh.text, /\(it has none\)/);
});

// openlore: scenario=ThePosterFileFollowsItsNewTitle spec=mcp-poster-app
test("ThePosterFileFollowsItsNewTitle: retitled, the file is renamed, the id and history stay, the old file is gone", async () => {
  const { call, folder } = await connect();
  const id = (await call("create_poster", poster("How many - How much"))).json.id as string;
  const updated = await call("update_poster", { id, base_revision: 1, title: "Menu du jour", html: POSTER_EXAMPLE.html, css: POSTER_EXAMPLE.css, format: "A4-portrait" });
  assert.equal(updated.isError, undefined, updated.text);
  const files = (await fs.readdir(folder)).filter((name) => name.endsWith(".poster.html"));
  assert.deepEqual(files, ["Menu du jour.poster.html"]);
  assert.equal(readPage(await fs.readFile(path.join(folder, "Menu du jour.poster.html"), "utf8")).title, "Menu du jour");
  const read = await call("get_poster", { id });
  assert.equal(read.json.title, "Menu du jour");
  assert.equal(read.json.revision, 2);
  assert.equal((await call("get_poster", { id, revision: 1 })).json.revision, 1);
  // The same title again is no rename.
  await call("update_poster", { id, base_revision: 2, title: "Menu du jour", html: POSTER_EXAMPLE.html, css: POSTER_EXAMPLE.css, format: "A4-portrait" });
  assert.deepEqual((await fs.readdir(folder)).filter((name) => name.endsWith(".poster.html")), ["Menu du jour.poster.html"]);
});

// openlore: scenario=ARenameNeverOverwrites spec=mcp-poster-app
test("ARenameNeverOverwrites: a poster retitled after another one's file is numbered, the other untouched", async () => {
  const { call, folder } = await connect();
  await call("create_poster", poster("Menu du jour"));
  const first = await fs.readFile(path.join(folder, "Menu du jour.poster.html"), "utf8");
  const id = (await call("create_poster", poster("Draft"))).json.id as string;
  const updated = await call("update_poster", { id, base_revision: 1, title: "Menu du jour", html: POSTER_EXAMPLE.html.replace("Our class rules", "Second"), css: POSTER_EXAMPLE.css, format: "A4-portrait" });
  assert.equal(updated.json.file, "Menu du jour (2).poster.html");
  assert.equal(await fs.readFile(path.join(folder, "Menu du jour.poster.html"), "utf8"), first);
  assert.ok(!(await fs.readdir(folder)).includes("Draft.poster.html"));
});

// openlore: scenario=TheModelSeesWhatAFrameHolds spec=mcp-poster-app
// openlore: scenario=PicturesAreNotSentUnasked spec=mcp-poster-app
test("TheModelSeesWhatAFrameHolds and PicturesAreNotSentUnasked: asked, the pictures come back as images after their markers; unasked, none", async () => {
  const { call, id } = await posterWithPictures();
  const plain = await call("get_poster", { id });
  assert.deepEqual(plain.content.map((block) => block.type), ["text"]);
  const seen = (await call("get_poster", { id, see_pictures: true })) as unknown as { content: Array<{ type: string; text?: string; mimeType?: string; data?: string }> };
  assert.deepEqual(seen.content.map((block) => block.type), ["text", "text", "image", "text", "image"]);
  assert.equal(seen.content[1]!.text, "poster-picture:1:");
  assert.deepEqual({ mimeType: seen.content[2]!.mimeType, data: seen.content[2]!.data }, { mimeType: "image/png", data: BREAD.slice("data:image/png;base64,".length) });
  assert.equal(seen.content[3]!.text, "poster-picture:2:");
  assert.equal(seen.content[4]!.mimeType, "image/jpeg");
  // The JSON part is still markers only.
  assert.ok(!seen.content[0]!.text!.includes("base64"));
});

type Listed = { posters: Array<{ id: string; title: string; revision: number; file: string }> };

/** Poster files put in a folder by hand, before any server knows them. */
async function folderWith(files: Record<string, string>): Promise<string> {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-dropped-"));
  temporary.push(folder);
  for (const [name, content] of Object.entries(files)) await fs.writeFile(path.join(folder, name), content);
  return folder;
}

const pageSaying = (text: string) => pageOf(text, { html: `<h1>${text}</h1>`, css: "h1 { color: red; }", format: "A4-portrait" });

// openlore: scenario=ADroppedPosterIsListedAndOpened spec=mcp-poster-app
test("ADroppedPosterIsListedAndOpened: a file without history is listed, then opens as revision 1 with its pictures, unchanged", async () => {
  const name = "New Orleans - 10 things.poster.html";
  const page = pageOf("New Orleans: 10 things?", { ...poster(), html: withPictures(POSTER_EXAMPLE.html) });
  const { call, folder } = await connect(await folderWith({ [name]: page }));
  const listed = (await call("list_posters")).json as unknown as Listed;
  assert.deepEqual(listed.posters.map(({ id, title, revision, file }) => ({ id, title, revision, file })), [{ id: "new-orleans-10-things", title: "New Orleans - 10 things", revision: 1, file: name }]);
  assert.deepEqual(await fs.readdir(folder), [name], "listing writes nothing");
  const id = listed.posters[0]!.id;
  // Shown twice at once: taken in once.
  const [shown, again] = await Promise.all([call("show_poster", { id }), call("show_poster", { id })]);
  assert.equal(shown.isError, undefined, shown.text);
  assert.deepEqual(again.structuredContent, shown.structuredContent);
  assert.equal(shown.structuredContent?.title, "New Orleans: 10 things?");
  assert.equal(shown.structuredContent?.revision, 1);
  assert.equal(shown.structuredContent?.css, POSTER_EXAMPLE.css);
  assert.deepEqual((await call("poster_pictures", { id, revision: 1 })).structuredContent?.pictures, [BREAD, PHOTO]);
  assert.equal((await call("get_poster", { id })).json.last_changed_by, "whoever put the file in the folder");
  assert.equal(await fs.readFile(path.join(folder, name), "utf8"), page);
  assert.deepEqual((await fs.readdir(folder)).sort(), [".posters", name]);
  assert.equal(((await call("list_posters")).json as unknown as Listed).posters.length, 1);
});

// openlore: scenario=AnUnusableFileIsRefused spec=mcp-poster-app
test("AnUnusableFileIsRefused: opened, it is refused with the reason and left alone; the other posters still open", async () => {
  const files = {
    "Good.poster.html": pageSaying("Good"),
    "Plain.poster.html": "<!doctype html><p>a web page</p>",
    "Scripted.poster.html": pageSaying("Scripted").replace("<h1>", "<script>alert(1)</script><h1>"),
  };
  const { call, folder } = await connect(await folderWith(files));
  assert.equal(((await call("list_posters")).json as unknown as Listed).posters.length, 3);
  for (const [id, reason] of [["plain", /"Plain\.poster\.html" cannot be opened: this is not a poster/], ["scripted", /"Scripted\.poster\.html" cannot be opened: a poster holds no script/]] as const) {
    const refused = await call("show_poster", { id });
    assert.equal(refused.isError, true);
    assert.match(refused.json.error as string, reason);
  }
  assert.match((await call("get_poster", { id: "good" })).json.html as string, /<h1>Good<\/h1>/);
  assert.deepEqual(await fs.readdir(path.join(folder, ".posters")), ["good"], "a refused file gets no history");
  for (const [name, content] of Object.entries(files)) assert.equal(await fs.readFile(path.join(folder, name), "utf8"), content);
});

// openlore: scenario=DroppedFilesWithOneNameEachOpen spec=mcp-poster-app
test("DroppedFilesWithOneNameEachOpen: files competing for one id, and a new poster after them, each open under the id given", async () => {
  const { call } = await connect(await folderWith({ "Menu!.poster.html": pageSaying("First"), "Menu.poster.html": pageSaying("Second") }));
  const listed = (await call("list_posters")).json as unknown as Listed;
  const ids = Object.fromEntries(listed.posters.map(({ file, id }) => [file, id]));
  assert.deepEqual(Object.values(ids).sort(), ["menu", "menu-2"]);
  const created = await call("create_poster", { ...poster("Menu"), html: "<h1>Third</h1>" });
  assert.deepEqual([created.json.id, created.json.file], ["menu-3", "Menu (2).poster.html"]);
  // The last one first: taking a file in must not move the ids of the others.
  assert.match((await call("get_poster", { id: ids["Menu.poster.html"] })).json.html as string, /Second/);
  assert.match((await call("get_poster", { id: ids["Menu!.poster.html"] })).json.html as string, /First/);
  assert.match((await call("get_poster", { id: "menu-3" })).json.html as string, /Third/);
});

// openlore: scenario=AListedIdKeepsItsFile spec=mcp-poster-app
test("AListedIdKeepsItsFile: a file arriving after the listing does not take the id given, even once the first is gone", async () => {
  const { call, folder } = await connect(await folderWith({ "Menu.poster.html": pageSaying("First"), "Lunch.poster.html": pageSaying("Lunch") }));
  await call("list_posters");
  // "!" sorts before ".": listed afresh, these two would come first and take the ids.
  await fs.writeFile(path.join(folder, "Menu!.poster.html"), pageSaying("Second"));
  await fs.writeFile(path.join(folder, "Lunch!.poster.html"), pageSaying("Other lunch"));
  await fs.rm(path.join(folder, "Lunch.poster.html"));
  assert.match((await call("get_poster", { id: "menu" })).json.html as string, /First/);
  assert.match((await call("get_poster", { id: "menu-2" })).json.html as string, /Second/);
  const gone = await call("get_poster", { id: "lunch" });
  assert.equal(gone.isError, true);
  assert.match(gone.json.error as string, /no poster "lunch"/);
  assert.match((await call("get_poster", { id: "lunch-2" })).json.html as string, /Other lunch/);
});

test("a listed file is revised without being opened first: what was received stays as revision 1", async () => {
  const { call, folder } = await connect(await folderWith({ "Menu.poster.html": pageSaying("Received") }));
  await call("list_posters");
  const revised = await call("update_poster", { ...poster("Menu"), id: "menu", base_revision: 1, html: "<h1>Rewritten</h1>" });
  assert.equal(revised.isError, undefined, revised.text);
  assert.equal(revised.json.revision, 2);
  assert.match(await fs.readFile(path.join(folder, "Menu.poster.html"), "utf8"), /Rewritten/);
  assert.match((await call("get_poster", { id: "menu", revision: 1 })).json.html as string, /Received/);
});

test("a file too large to be a poster is refused with the reason and gets no history", async () => {
  const { call, folder } = await connect(await folderWith({ "Big.poster.html": "x".repeat(MAX_POSTER_BYTES + 100_001) }));
  const refused = await call("get_poster", { id: "big" });
  assert.equal(refused.isError, true);
  assert.match(refused.json.error as string, /"Big\.poster\.html" cannot be opened: it is larger than a poster may be/);
  assert.deepEqual(await fs.readdir(folder), ["Big.poster.html"]);
});

// openlore: scenario=ALinkIsNotFollowed spec=mcp-poster-app
test("ALinkIsNotFollowed: a link to a poster outside the folder is neither listed nor opened", { skip: process.platform === "win32" && "creating a link needs elevation" }, async () => {
  const outside = await folderWith({ "Secret.poster.html": pageSaying("Secret") });
  const { call, folder } = await connect(await folderWith({}));
  await fs.symlink(path.join(outside, "Secret.poster.html"), path.join(folder, "Secret.poster.html"));
  assert.deepEqual(((await call("list_posters")).json as unknown as Listed).posters, []);
  const refused = await call("get_poster", { id: "secret" });
  assert.equal(refused.isError, true);
  assert.match(refused.json.error as string, /no poster "secret"/);
});
