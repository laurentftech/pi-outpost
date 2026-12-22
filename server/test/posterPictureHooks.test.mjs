/**
 * The agent reads a poster's pictures as markers and writes them back as pictures
 * (poster-elements: TheAgentReadsAPosterFileWithPictures, TheAgentEditsAPosterFileWithPictures).
 *
 * The real server and agent, the agent driven by a scripted provider that makes the tool calls a
 * test lists and records each result the model receives: what crosses into the model's context
 * is what these check, and the file on disk after the agent's writes.
 */
import assert from "node:assert/strict";
import { readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const PROVIDER = fileURLToPath(new URL("./fixtures/scripted-calls-provider.mjs", import.meta.url));
const MODEL = { provider: "scripted-calls-test", id: "scripted-calls-test" };

const BREAD = `data:image/png;base64,${"iVBOR".repeat(60_000)}`;
const SUN = `data:image/jpeg;base64,${"/9j/4".repeat(40_000)}`;
const POSTER = [
  "<!doctype html>",
  '<html><head><meta charset="utf-8"><meta name="poster-format" content="A4-portrait"><title>Menu</title>',
  '<style data-poster>.slot { width: 260px; }</style></head>',
  `<body><div class="poster-page"><div class="poster"><h1>Our menu</h1><img class="slot" data-poster-picture="bread" alt="bread" src="${BREAD}"><img alt="sun" src="${SUN}"></div></div></body></html>`,
  "",
].join("\n");

/** Runs the agent through `calls` on a project holding `files`; returns what the model read, and the project. */
async function agentRuns(t, files, calls) {
  // server.stop() removes the project once the server is gone: removing it first, while the
  // server still holds files in it, fails on Windows and leaves the server running.
  const project = await realpath(await makeWorkspace());
  for (const [name, content] of Object.entries(files)) await writeFile(path.join(project, name), content);
  const log = path.join(project, ".calls.jsonl");
  const script = path.join(project, ".calls.json");
  await writeFile(script, JSON.stringify(calls));
  const server = await startServer(project, { extensionPaths: [PROVIDER], allowedModels: [MODEL] }, { env: { SCRIPTED_LOG: log, SCRIPTED_CALLS_FILE: script } });
  t.after(() => server.stop());
  const client = connect(server.wsUrl());
  t.after(() => client.close());
  await client.waitFor("hello", 30_000);
  client.send({ type: "set_model", ...MODEL });
  await client.waitFor("model_changed");
  client.send({ type: "prompt", text: "go" });
  await client.waitFor((message) => message.type === "agent_end", 60_000);
  const results = (await readFile(log, "utf8")).trim().split(/\r?\n/).map((line) => JSON.parse(line));
  return { project, results };
}

// openlore: scenario=TheAgentReadsAPosterFileWithPictures spec=poster-elements
test("TheAgentReadsAPosterFileWithPictures: markers and their inventory in place of the data, the rest of the file as it is", async (t) => {
  const { results } = await agentRuns(t, { "menu.poster.html": POSTER }, [
    { name: "read", arguments: { path: "menu.poster.html" } },
    { name: "read", arguments: { path: "menu.poster.html", offset: 2, limit: 1 } },
  ]);
  const [whole, slice] = results;
  assert.equal(whole.isError, false);
  assert.ok(!whole.text.includes("base64"), "no picture data reaches the model");
  assert.match(whole.text, /<!-- poster pictures: poster-picture:1 \(bread\) 225 kB; poster-picture:2 \(sun\) 150 kB\./);
  assert.ok(whole.text.includes('data-poster-picture="bread" alt="bread" src="poster-picture:1"'));
  assert.ok(whole.text.includes('<img alt="sun" src="poster-picture:2">'));
  assert.ok(whole.text.includes('<meta name="poster-format" content="A4-portrait"><title>Menu</title>'));
  // Offset and limit cut the file as read cuts it, counted on the marked file the agent read
  // whole: the inventory is its line 1.
  assert.match(slice.text, /^<!doctype html>\n/);
  assert.match(slice.text, /\[\d+ more lines in file\. Use offset=3 to continue\.\]$/);
});

test("A poster whose name starts with @ is read and written as itself, not as the file named without it", async (t) => {
  const other = POSTER.replace(BREAD, SUN);
  const { project, results } = await agentRuns(t, { "@menu.poster.html": POSTER, "menu.poster.html": other }, [
    { name: "read", arguments: { path: "@menu.poster.html" } },
    { name: "edit", arguments: { path: "@menu.poster.html", edits: [{ oldText: 'alt="bread" src="poster-picture:1"', newText: 'alt="loaf" src="poster-picture:1"' }] } },
  ]);
  assert.match(results[0].text, /poster-picture:1 \(bread\) 225 kB/);
  assert.equal(results[1].isError, false, results[1].text);
  assert.equal(await readFile(path.join(project, "@menu.poster.html"), "utf8"), POSTER.replace('alt="bread"', 'alt="loaf"'));
  assert.equal(await readFile(path.join(project, "menu.poster.html"), "utf8"), other);
});

test("A poster without pictures, and a file that is not a poster, read exactly as read reads them", async (t) => {
  const plain = POSTER.replace(` src="${BREAD}"`, "").replace(`<img alt="sun" src="${SUN}">`, "");
  const page = `<p>A page</p><img src="${SUN.slice(0, 200)}">\n`;
  const { results } = await agentRuns(t, { "plain.poster.html": plain, "page.html": page }, [
    { name: "read", arguments: { path: "plain.poster.html" } },
    { name: "read", arguments: { path: "page.html" } },
  ]);
  assert.equal(results[0].text, plain);
  assert.equal(results[1].text, page);
});

// openlore: scenario=TheAgentEditsAPosterFileWithPictures spec=poster-elements
test("TheAgentEditsAPosterFileWithPictures: an edit and a whole write with markers keep both pictures on disk", async (t) => {
  const marked = POSTER.replace(BREAD, "poster-picture:1").replace(SUN, "poster-picture:2");
  const { project, results } = await agentRuns(t, { "menu.poster.html": POSTER }, [
    { name: "edit", arguments: { path: "menu.poster.html", edits: [{ oldText: 'alt="bread" src="poster-picture:1"', newText: 'alt="fresh bread" src="poster-picture:1"' }] } },
    { name: "write", arguments: { path: "menu.poster.html", content: marked.replace("Our menu", "Today's menu").replace('alt="bread"', 'alt="fresh bread"') } },
  ]);
  assert.deepEqual(results.map((result) => result.isError), [false, false], JSON.stringify(results));
  const file = await readFile(path.join(project, "menu.poster.html"), "utf8");
  assert.equal(file, POSTER.replace("Our menu", "Today's menu").replace('alt="bread"', 'alt="fresh bread"'));
});

// openlore: scenario=AnUnknownMarkerIsRefused spec=poster-elements
test("A marker naming no picture of the file blocks the write, and the file is unchanged", async (t) => {
  const { project, results } = await agentRuns(t, { "menu.poster.html": POSTER }, [
    { name: "write", arguments: { path: "menu.poster.html", content: '<img src="poster-picture:9">' } },
  ]);
  assert.equal(results[0].isError, true);
  assert.match(results[0].text, /poster-picture:9 names no picture of this poster \(it has poster-picture:1 to poster-picture:2\)/);
  assert.equal(await readFile(path.join(project, "menu.poster.html"), "utf8"), POSTER);
});

const TREE = `data:image/png,${"iVBOR".repeat(60_000)}`;
const DIAGRAM = [
  '<mxfile>',
  '  <diagram id="p" name="Farm">',
  '    <mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>',
  `      <mxCell id="tree" value="" style="shape=image;aspect=fixed;image=${TREE};opacity=50;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="160" height="80" as="geometry"/></mxCell>`,
  '      <mxCell id="barn" value="Barn" style="rounded=1;html=1;" vertex="1" parent="1"><mxGeometry x="200" y="0" width="120" height="60" as="geometry"/></mxCell>',
  "    </root></mxGraphModel>",
  "  </diagram>",
  "</mxfile>",
  "",
].join("\n");

// openlore: scenario=TheAgentReadsADiagramWithPictures spec=drawio-diagrams
test("TheAgentReadsADiagramWithPictures: a marker in place of the data, the rest of the style and the file as it is", async (t) => {
  const { results } = await agentRuns(t, { "farm.drawio": DIAGRAM }, [{ name: "read", arguments: { path: "farm.drawio" } }]);
  assert.equal(results[0].isError, false);
  assert.ok(!results[0].text.includes("iVBOR"), "no picture data reaches the model");
  assert.match(results[0].text, /^<!-- diagram pictures: diagram-picture:1 \(cell tree\) \d+ kB\./);
  assert.ok(results[0].text.includes('style="shape=image;aspect=fixed;image=diagram-picture:1;opacity=50;"'));
  assert.ok(results[0].text.includes('<mxCell id="barn" value="Barn"'));
});

// openlore: scenario=TheAgentEditsADiagramWithPictures spec=drawio-diagrams
test("TheAgentEditsADiagramWithPictures: an edit and a rewrite keep the picture; a marker naming none is refused and nothing is written", async (t) => {
  const marked = (label) => DIAGRAM.replace(TREE, "diagram-picture:1").replace('value="Barn"', `value="${label}"`);
  const { project, results } = await agentRuns(t, { "farm.drawio": DIAGRAM, "copy.drawio": DIAGRAM, "bad.drawio": DIAGRAM }, [
    { name: "edit", arguments: { path: "farm.drawio", edits: [{ oldText: "image=diagram-picture:1;opacity=50;", newText: "image=diagram-picture:1;opacity=80;" }] } },
    { name: "write", arguments: { path: "copy.drawio", content: `<!-- diagram pictures: diagram-picture:1 (cell tree) 300 kB. -->\n${marked("Stable")}` } },
    { name: "write", arguments: { path: "bad.drawio", content: marked("Lost").replace("diagram-picture:1", "diagram-picture:4") } },
  ]);
  assert.equal(await readFile(path.join(project, "farm.drawio"), "utf8"), DIAGRAM.replace("opacity=50", "opacity=80"));
  assert.equal(await readFile(path.join(project, "copy.drawio"), "utf8"), DIAGRAM.replace("Barn", "Stable"));
  assert.equal(results[2].isError, true);
  assert.match(results[2].text, /diagram-picture:4 names no picture of this diagram \(it has diagram-picture:1 to diagram-picture:1\)/);
  assert.equal(await readFile(path.join(project, "bad.drawio"), "utf8"), DIAGRAM);
});
