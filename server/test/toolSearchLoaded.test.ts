import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createToolSearchLoadedExtension, loadedMatches, withLoadedMatches } from "../src/toolSearchLoaded.ts";

const tool = (name: string, description: string, exposure: "direct" | "deferred" | "codemode" = "deferred") => ({ name, description, exposure });
const zebra = tool("mcp__probe__zebra_lookup", "Look up a zebra");
const heron = tool("mcp__probe__heron_count", "Count the herons", "codemode");
const pdf = tool("pdf_extract", "Read a PDF document");
const read = tool("read", "Read a file, such as a zebra's", "direct");
const direct = tool("mcp__other__giraffe", "Find a giraffe", "direct");
const all = [zebra, heron, pdf, read, direct];
const names = (query: string, active = all.map((each) => each.name)) => loadedMatches(query, all, active).map((each) => each.name);

describe("the loaded tools a search could have meant", () => {
  it("finds an active tool by its name or its description, in either form of the word", () => {
    assert.deepEqual(names("zebra lookup"), [zebra.name]);
    assert.deepEqual(names("zebras"), [zebra.name]);
    assert.deepEqual(names("heron"), [heron.name]);
    assert.deepEqual(names("PDF"), [pdf.name]);
  });

  it("finds a direct MCP tool, which a search never covers, but no other direct tool", () => {
    assert.deepEqual(names("giraffe"), [direct.name]);
    assert.ok(!names("read a zebra file").includes(read.name));
  });

  it("leaves out a tool that is not active: pi's search is what loads it", () => {
    assert.deepEqual(names("zebra", [heron.name]), []);
  });

  it("wants half of the words, so one common word does not name everything", () => {
    assert.deepEqual(names("count invoices unpaid"), []);
    assert.deepEqual(names("send an invoice"), []);
  });

  it("takes a query for MCP tools in general as all of them, and one that says nothing as none", () => {
    assert.deepEqual(names("mcp tools"), [zebra.name, heron.name, direct.name]);
    assert.deepEqual(names("tools"), []);
    assert.deepEqual(names(""), []);
  });
});

describe("the result's text", () => {
  it("replaces 'not found', and follows what was loaded", () => {
    const missed = withLoadedMatches("No matching tools found.", 0, [zebra]);
    assert.ok(missed?.includes("- mcp__probe__zebra_lookup: Look up a zebra"));
    assert.ok(!missed?.includes("No matching tools found"));
    const loaded = withLoadedMatches("Loaded 1 tool.", 1, [zebra]);
    assert.ok(loaded?.startsWith("Loaded 1 tool.\nAlready loaded"));
  });

  it("is left alone when nothing loaded matches, and bounded when much does", () => {
    assert.equal(withLoadedMatches("No matching tools found.", 0, []), undefined);
    const many = Array.from({ length: 11 }, (_, i) => tool(`mcp__probe__t${i}`, "A tool\nwith a second line"));
    const text = withLoadedMatches("", 0, many) ?? "";
    assert.equal(text.split("\n").filter((line) => line.startsWith("- mcp__")).length, 8);
    assert.ok(text.endsWith("- … 3 more"));
    assert.ok(!text.includes("second line"));
  });
});

describe("the extension", () => {
  const handlerWith = (active: string[]) => {
    let handler: ((event: unknown) => unknown) | undefined;
    createToolSearchLoadedExtension()({
      on: (_event: string, given: (event: unknown) => unknown) => (handler = given),
      getAllTools: () => all,
      getActiveTools: () => active,
    } as never);
    return (event: object) =>
      handler!({ toolName: "tool_search", isError: false, input: { query: "zebra" }, content: [{ type: "text", text: "found" }], details: { loaded: [] }, ...event });
  };

  it("does not call what this very search loaded 'already loaded'", () => {
    assert.equal(handlerWith([zebra.name])({ details: { loaded: [zebra.name] } }), undefined);
  });

  it("leaves alone other tools, failures, and a tool_search that is not pi's", () => {
    const handle = handlerWith([zebra.name]);
    assert.ok(handle({}), "the case it is for");
    assert.equal(handle({ toolName: "read" }), undefined);
    assert.equal(handle({ isError: true }), undefined);
    assert.equal(handle({ details: undefined }), undefined);
    assert.equal(handle({ input: {} }), undefined);
  });
});
