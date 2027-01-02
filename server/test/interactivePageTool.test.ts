import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { INTERACTIVE_PAGE_TOOL, MAX_INTERACTIVE_PAGE_CHARS } from "@pi-outpost/shared/interactive-page";
import { deferOnDemandTools } from "../src/documentTools.ts";
import { createInteractivePageToolDefinition, interactivePageProblems } from "../src/interactivePageTool.ts";

const run = (html: string) => createInteractivePageToolDefinition().execute("c", { title: "Curve", html }, undefined, undefined, {} as never);

describe("present_page", () => {
  // openlore: scenario=TheAgentDrawsAPage spec=interactive-pages
  test("accepts a page that holds what it needs, and says it is shown", async () => {
    const result = await run(`<h3>Curve</h3><svg viewBox="0 0 10 10"></svg><script>const x = d3.scaleLinear(); document.title = "a < b";</script>`);
    assert.match((result.content[0] as { text: string }).text, /"Curve" is shown in the conversation/);
  });

  // openlore: scenario=ThePageToolNeedsNoSearch spec=interactive-pages
  test("is offered from the start, not behind tool_search", () => {
    const [tool] = deferOnDemandTools([createInteractivePageToolDefinition()]);
    assert.equal(tool!.name, INTERACTIVE_PAGE_TOOL);
    assert.equal((tool as { exposure?: string }).exposure, undefined);
  });

  test("tells the model where a formula is drawn, and to name its series", () => {
    const { description } = createInteractivePageToolDefinition();
    assert.match(description, /LaTeX between \$…\$ or \$\$…\$\$ in the page's own text is drawn; in an SVG, or in text a script writes, use plain characters/);
    assert.match(description, /name each series/);
  });

  // openlore: scenario=APageThatCannotWorkIsRefused spec=interactive-pages
  test("refuses a page that loads from the network, naming what and how to do without", async () => {
    await assert.rejects(run(`<script src="https://cdn.jsdelivr.net/npm/chart.js"></script>`), /was not shown[\s\S]*<script> loads https:\/\/cdn\.jsdelivr\.net\/npm\/chart\.js: the page has no network/);
    await assert.rejects(run(`<img alt="" src='//example.com/a.png'>`), /<img> loads \/\/example\.com/);
    for (const url of ["https://d3js.org/d3.v7.min.js", "https://cdn.jsdelivr.net/npm/d3@7", "https://cdnjs.cloudflare.com/ajax/libs/d3/7.9.0/d3.min.js"]) {
      await assert.rejects(run(`<script src="${url}"></script>`), /D3 7 is already there/, url);
    }
  });

  test("refuses a script that does not parse, with its line, and runs none", async () => {
    await assert.rejects(run(`<script>let a = 1;</script><script>\nconst b = ;\n</script>`), /Script 2 does not parse, line 2: Unexpected token/);
    assert.deepEqual(interactivePageProblems("<script>throw new Error('ran')</script>"), []);
  });

  test("leaves modules, data blocks, links and an address in a text alone", () => {
    assert.deepEqual(interactivePageProblems(`<script type="module">import x from "y"; await x;</script><script type="application/json">{"a":1}</script><a href="https://example.com">x</a><p>see https://example.com</p>`), []);
  });

  test("refuses an empty page and one too long for the conversation", () => {
    assert.deepEqual(interactivePageProblems("  \n"), ["The page is empty."]);
    assert.match(interactivePageProblems("x".repeat(MAX_INTERACTIVE_PAGE_CHARS + 1))[0]!, /aggregate or sample/);
    assert.deepEqual(interactivePageProblems("x".repeat(MAX_INTERACTIVE_PAGE_CHARS)), []);
  });

  test("reads a hostile page in a moment", () => {
    const started = performance.now();
    for (const piece of ["<script", "<script ", "<img src=", "<img src = ", "<"]) interactivePageProblems(piece.repeat(Math.floor(MAX_INTERACTIVE_PAGE_CHARS / piece.length)));
    assert.ok(performance.now() - started < 5_000);
  });
});
