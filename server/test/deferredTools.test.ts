/**
 * The on-demand tools are registered deferred, and the agent finds them with Pi's own
 * `tool_search`. These run the real search — its BM25 ranker over the real definitions,
 * name, description and schema — because a description that stops saying "Excel" is a
 * tool the agent can no longer find, and nothing else would notice.
 */
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { createToolSearchExtension } from "@earendil-works/pi-coding-agent";
import { DEFERRED_TOOLS, deferOnDemandTools, DOCUMENT_TOOLS, TOOL_SEARCH_TOOL } from "../src/documentTools.ts";
import { createDocxCompareToolDefinition } from "../src/docxCompare.ts";
import { createPiOutpostTools } from "../src/piOutpostTools.ts";
import { PROJECT_MODEL_TOOL } from "../src/projectModelTool.ts";

type Registered = { name: string; description: string; parameters: unknown; exposure?: string };
type SearchTool = { execute: (id: string, input: { query: string; limit?: number }) => Promise<{ details: { loaded: string[] } }> };

/** Every tool the RPC child registers, deferred as it registers them, behind a real `tool_search`. */
async function search(platform: "linux" | "win32"): Promise<(query: string) => Promise<string[]>> {
  const cwd = await mkdtemp(path.join(os.tmpdir(), "deferred-tools-"));
  const maxBytes = { pdf: 1e6, docx: 1e6, xlsx: 1e6, pptx: 1e6, mail: 1e6, structuredExchange: 1e6 };
  // Search both real inventories on every runner: the Windows-only comparison tool
  // changes BM25 scores even when the query asks for an extractor.
  const definitions = (await createPiOutpostTools({ cwd, maxBytes } as never)).filter((tool) => tool.name !== "docx_compare");
  if (platform === "win32") definitions.push(createDocxCompareToolDefinition({
    cwd, allowedRoots: [cwd], writableRoot: cwd, maxBytes: maxBytes.docx, render: { timeoutMs: 30_000 },
  }));
  const tools = deferOnDemandTools(definitions) as unknown as Registered[];
  return async (query) => {
    let active: string[] = [];
    let searchTool: SearchTool | undefined;
    const pi = {
      registerTool: (tool: SearchTool) => {
        searchTool = tool;
      },
      getActiveTools: () => active,
      setActiveTools: (names: string[]) => {
        active = names;
      },
      getAllTools: () => tools.map((tool) => ({ ...tool, exposure: tool.exposure ?? "direct" })),
    };
    createToolSearchExtension()(pi as never);
    // The default limit: what the agent gets when it does not set one.
    const result = await searchTool!.execute("search", { query });
    return result.details.loaded;
  };
}

describe("deferOnDemandTools", () => {
  test("defers exactly the on-demand tools, and leaves every other definition as it was", async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), "deferred-tools-"));
    const maxBytes = { pdf: 1e6, docx: 1e6, xlsx: 1e6, pptx: 1e6, mail: 1e6, structuredExchange: 1e6 };
    const tools = await createPiOutpostTools({ cwd, maxBytes } as never);
    const deferred = deferOnDemandTools(tools) as unknown as Registered[];
    for (const tool of deferred) {
      if (DEFERRED_TOOLS.includes(tool.name)) assert.equal(tool.exposure, "deferred", `${tool.name} is deferred`);
      else assert.equal(tool.exposure, undefined, `${tool.name} keeps its own exposure`);
    }
    assert.ok(DEFERRED_TOOLS.includes(PROJECT_MODEL_TOOL));
    for (const tool of DOCUMENT_TOOLS) assert.ok(DEFERRED_TOOLS.includes(tool));
    for (const name of [
      "drawio_check",
      "bpmn_check",
      "diagram_arrange",
      "poster_check",
      "poster_pictures",
      "attached_pictures",
      "compare_timelines",
      "write_structure_figure",
      "write_structure_table",
      "work_plan_extended",
    ]) {
      assert.ok(DEFERRED_TOOLS.includes(name), `${name} is in the deferred inventory`);
      assert.equal(deferred.find((tool) => tool.name === name)?.exposure, "deferred", `${name} is registered deferred`);
    }
    assert.equal(TOOL_SEARCH_TOOL, "tool_search");
  });
});

describe("A user's words find each kind", () => {
  for (const [query, expected] of [
    ["Excel", "xlsx_extract"],
    ["Word document", "docx_extract"],
    ["PowerPoint", "pptx_extract"],
    ["PDF", "pdf_extract"],
    ["Outlook email", "mail_extract"],
    ["read an Excel spreadsheet", "xlsx_extract"],
    ["project model", "present_project_model"],
    ["check a draw.io diagram for errors", "drawio_check"],
    ["check a BPMN diagram for errors", "bpmn_check"],
    ["arrange a diagram: repair its connectors, place its shapes", "diagram_arrange"],
    ["check a poster for errors", "poster_check"],
    ["look at the pictures inside a poster", "poster_pictures"],
    ["save an attached picture", "attached_pictures"],
    ["images the user attached to the message", "attached_pictures"],
    ["compare two planning timelines", "compare_timelines"],
    ["draw a structured exchange graph as an SVG figure", "write_structure_figure"],
    ["write a structured exchange table as Markdown", "write_structure_table"],
    // What a model looks for once the extended half has been withdrawn.
    ["work plan dependencies evidence", "work_plan_extended"],
    ["set a task's dependencies", "work_plan_extended"],
  ] as const) {
    for (const platform of ["linux", "win32"] as const) {
      test(`"${query}" loads ${expected} (${platform} inventory)`, async () => {
        const loaded = await (await search(platform))(query);
        assert.ok(loaded.includes(expected), `"${query}" loaded ${JSON.stringify(loaded)}`);
      });
    }
  }
});
