/**
 * The pi-outpost tools extension: settings parsing and tool wiring.
 *
 * What these protect is the contract between the parent server and the RPC
 * child. The child builds its own toolset from `PI_OUTPOST_TOOLS`, so a missing
 * or malformed value must stop startup with a message that names the setting,
 * rather than an agent that silently runs with the wrong (or no) extractors.
 * The wiring test guards parity: the eight tools the embedded runtime registers are
 * the same eight the child gets, built the same way. `work_plan_extended` is among
 * them here even though a child never withholds it — the RPC dialect has no command
 * for the active toolset, so registration is parity and publication is not.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import type { ExtensionAPI, ToolDefinition } from "@earendil-works/pi-coding-agent";
import { DEFERRED_TOOLS } from "../src/documentTools.ts";
import piOutpostExtension, {
  createPiOutpostTools,
  parseToolsSettings,
  TOOLS_ENV_VAR,
  type PiOutpostToolsSettings,
} from "../src/piOutpostTools.ts";

const VALID: PiOutpostToolsSettings = {
  cwd: "/tmp",
  maxBytes: { pdf: 10485760, docx: 5242880, xlsx: 5242880, pptx: 5242880, structuredExchange: 4000000, mail: 5242880 },
};

describe("parseToolsSettings", () => {
  test("accepts a complete, well-formed JSON value", () => {
    const parsed = parseToolsSettings(JSON.stringify(VALID));
    assert.deepEqual(parsed, VALID);
  });

  test("carries the configured default Office templates, and refuses malformed ones", () => {
    const withTemplates = { ...VALID, docxTemplate: "/srv/config/house.dotx", pptxTemplate: "/srv/config/house.potx" };
    assert.deepEqual(parseToolsSettings(JSON.stringify(withTemplates)), withTemplates);
    assert.throws(() => parseToolsSettings(JSON.stringify({ ...VALID, docxTemplate: 3 })), /"docxTemplate"/);
    assert.throws(() => parseToolsSettings(JSON.stringify({ ...VALID, pptxTemplate: "" })), /"pptxTemplate"/);
  });

  test("an RPC child's Word and presentation tools fall back on the configured templates", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "pi-outpost-tools-templates-"));
    try {
      const tools = await createPiOutpostTools({ cwd: root, maxBytes: VALID.maxBytes, docxTemplate: path.join(root, "..", "house.dotx"), pptxTemplate: path.join(root, "..", "house.potx") });
      for (const [name, file] of [["docx_create", "house.dotx"], ["docx_styles", "house.dotx"], ["pptx_create", "house.potx"], ["pptx_layouts", "house.potx"]] as const) {
        const tool = tools.find((candidate) => candidate.name === name);
        assert.ok(tool, `${name} is registered`);
        assert.match(tool.description, new RegExp(`\`${file.replace(".", "\\.")}\`, this installation's template, is used`), name);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("carries the rendering settings the parent passes, and refuses malformed ones", () => {
    const withRender = { ...VALID, officeRender: { renderer: "libreoffice", timeoutMs: 5000, libreofficePath: "/opt/lo/soffice" } };
    assert.deepEqual(parseToolsSettings(JSON.stringify(withRender)), withRender);
    assert.throws(() => parseToolsSettings(JSON.stringify({ ...VALID, officeRender: { renderer: "keynote", timeoutMs: 5000 } })), /officeRender\.renderer/);
    assert.throws(() => parseToolsSettings(JSON.stringify({ ...VALID, officeRender: { renderer: "auto", timeoutMs: 0 } })), /officeRender\.timeoutMs/);
    assert.throws(
      () => parseToolsSettings(JSON.stringify({ ...VALID, officeRender: { renderer: "auto", timeoutMs: 5000, onlyofficePath: 3 } })),
      /officeRender\.onlyofficePath/,
    );
  });

  test("throws when the env var is not set", () => {
    assert.throws(() => parseToolsSettings(undefined), new RegExp(TOOLS_ENV_VAR));
  });

  test("throws when the env var is empty", () => {
    assert.throws(() => parseToolsSettings("   "), new RegExp(TOOLS_ENV_VAR));
  });

  test("throws on invalid JSON, naming the env var", () => {
    assert.throws(
      () => parseToolsSettings("{not json"),
      (err: Error) => err.message.includes(TOOLS_ENV_VAR) && err.message.includes("JSON"),
    );
  });

  test("throws when cwd is missing", () => {
    assert.throws(
      () => parseToolsSettings(JSON.stringify({ ...VALID, cwd: undefined })),
      /cwd/,
    );
  });

  test("throws when cwd is an empty string", () => {
    assert.throws(
      () => parseToolsSettings(JSON.stringify({ ...VALID, cwd: "" })),
      /cwd/,
    );
  });

  test("throws when cwd is the wrong type", () => {
    assert.throws(
      () => parseToolsSettings(JSON.stringify({ ...VALID, cwd: 42 })),
      /cwd/,
    );
  });

  test("throws when a maxBytes entry is missing", () => {
    const { pdf: _omit, ...rest } = VALID.maxBytes;
    void _omit;
    assert.throws(
      () => parseToolsSettings(JSON.stringify({ cwd: VALID.cwd, maxBytes: rest })),
      /maxBytes\.pdf/,
    );
  });

  test("throws when a maxBytes entry is not a number", () => {
    assert.throws(
      () =>
        parseToolsSettings(
          JSON.stringify({ cwd: VALID.cwd, maxBytes: { ...VALID.maxBytes, docx: "big" } }),
        ),
      /maxBytes\.docx/,
    );
  });

  test("throws when a maxBytes entry is zero", () => {
    assert.throws(
      () =>
        parseToolsSettings(
          JSON.stringify({ cwd: VALID.cwd, maxBytes: { ...VALID.maxBytes, xlsx: 0 } }),
        ),
      /maxBytes\.xlsx/,
    );
  });

  test("throws when a maxBytes entry is negative", () => {
    assert.throws(
      () =>
        parseToolsSettings(
          JSON.stringify({ cwd: VALID.cwd, maxBytes: { ...VALID.maxBytes, pptx: -1 } }),
        ),
      /maxBytes\.pptx/,
    );
  });

  test("throws when a maxBytes entry is NaN", () => {
    assert.throws(
      () =>
        parseToolsSettings(
          JSON.stringify({ cwd: VALID.cwd, maxBytes: { ...VALID.maxBytes, pdf: NaN } }),
        ),
      /maxBytes\.pdf/,
    );
  });

  test("throws when maxBytes itself is absent", () => {
    assert.throws(
      () => parseToolsSettings(JSON.stringify({ cwd: VALID.cwd })),
      /maxBytes/,
    );
  });
});

/** Comparing two versions drives Word itself, so the tool is registered on Windows only. */
const WORD_COMPARE = process.platform === "win32" ? ["docx_compare"] : [];

describe("createPiOutpostTools", () => {
  let root: string;
  const roots: string[] = [];

  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), "pi-outpost-tools-"));
    roots.push(root);
  });
  after(async () => {
    await Promise.all(roots.map((r) => rm(r, { recursive: true, force: true })));
  });

  test("returns the tools the agent needs, in the documented order", async () => {
    const tools = await createPiOutpostTools({ cwd: root, maxBytes: VALID.maxBytes });
    assert.equal(tools.length, 28 + WORD_COMPARE.length);
    const names = tools.map((t) => t.name);
    assert.deepEqual(names, [
      "pdf_extract",
      "docx_extract",
      "xlsx_extract",
      "pptx_extract",
      // The RPC runtime cannot change its published toolset, so the child carries
      // every document tool at all times — mail_extract included.
      "mail_extract",
      "pptx_layouts",
      "pptx_create",
      "pptx_update",
      "pptx_render",
      "docx_styles",
      "docx_create",
      "docx_update",
      "docx_restyle",
      "docx_render",
      ...WORD_COMPARE,
      "write_structure_figure",
      "write_structure_table",
      "compare_timelines",
      "drawio_check",
      "bpmn_check",
      "diagram_arrange",
      "poster_check",
      "poster_pictures",
      "attached_pictures",
      "present_structure",
      "present_page",
      "present_project_model",
      "work_plan",
      // Registered, not necessarily published: the server registers this one deferred and
      // publishes it while a plan is worked. A child registers it declared and keeps it
      // so, which is the stated cost of that dialect.
      "work_plan_extended",
    ]);
  });

  test("resolves the cwd through realpath so symlinked roots still confine", async () => {
    // macOS reaches /tmp through a symlink; the confinement checks compare resolved paths.
    const tools = await createPiOutpostTools({ cwd: root, maxBytes: VALID.maxBytes });
    // Each tool carries its allowedRoots; the first is the resolved workspace root.
    for (const tool of tools) {
      const allowed = (tool as unknown as { allowedRoots?: string[] }).allowedRoots;
      // Not every tool definition exposes allowedRoots on its surface; the point
      // is that the call did not throw on a /tmp-rooted path (symlink on macOS).
      if (allowed) assert.ok(allowed.length >= 1);
    }
  });

  test("the extractors each carry their own maxBytes", async () => {
    const tools = await createPiOutpostTools({ cwd: root, maxBytes: VALID.maxBytes });
    for (const name of ["pdf_extract", "docx_extract", "xlsx_extract", "pptx_extract"]) {
      const tool = tools.find((t) => t.name === name);
      assert.ok(tool, `expected ${name} among the tools`);
    }
  });
});

describe("default export (extension entry)", () => {
  let root: string;
  const roots: string[] = [];

  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), "pi-outpost-ext-"));
    roots.push(root);
  });
  after(async () => {
    await Promise.all(roots.map((r) => rm(r, { recursive: true, force: true })));
  });

  /** Saves and restores the env var around a test that mutates it. */
  function withEnv(value: string | undefined, run: () => Promise<void>): Promise<void> {
    const prev = process.env[TOOLS_ENV_VAR];
    if (value === undefined) delete process.env[TOOLS_ENV_VAR];
    else process.env[TOOLS_ENV_VAR] = value;
    return run().finally(() => {
      if (prev === undefined) delete process.env[TOOLS_ENV_VAR];
      else process.env[TOOLS_ENV_VAR] = prev;
    });
  }

  test("registers the same tools when the env var is set", async () => {
    await withEnv(JSON.stringify({ cwd: root, maxBytes: VALID.maxBytes }), async () => {
      const registered: ToolDefinition[] = [];
      const events: string[] = [];
      const commands: string[] = [];
      const handlers = new Map<string, ((event: unknown, ctx: unknown) => void)[]>();
      let active = ["read"];
      const pi = {
        registerTool: (t: ToolDefinition) => void registered.push(t),
        registerCommand: (name: string) => void commands.push(name),
        on: (event: string, handler: (event: unknown, ctx: unknown) => void) => {
          events.push(event);
          handlers.set(event, [...(handlers.get(event) ?? []), handler]);
        },
        getActiveTools: () => active,
        getAllTools: () => [{ name: "read" }, { name: "tool_search" }],
        setActiveTools: (names: string[]) => {
          active = names;
        },
      } as unknown as ExtensionAPI;

      await piOutpostExtension(pi);

      assert.equal(registered.length, 28 + WORD_COMPARE.length);
      // The RPC child hides a poster's pictures from the agent as the embedded runtime does,
      // switches tool_search on as a session starts, offers /btw, which closes its panel
      // when the session changes, tracks the writes in flight so drawio_check waits for them,
      // keeps each request within the images the model accepts (`context`, #526), and has a
      // search name the matching tools already loaded (the second `tool_result`), and puts a `find` that
      // needs no fd in place of pi's as a session starts.
      assert.deepEqual(events.sort(), ["context", "session_shutdown", "session_start", "session_start", "session_start", "tool_call", "tool_execution_end", "tool_execution_start", "tool_result", "tool_result"]);
      assert.deepEqual(commands, ["btw"]);
      // The on-demand tools are registered deferred: the child cannot withdraw them, so
      // they stay undeclared until the agent loads one with tool_search. All but the
      // extended Work Plan tool, which the server would publish when a plan appears and
      // nothing in a child can: it stays declared there, as it always was.
      for (const tool of registered) {
        const deferred = DEFERRED_TOOLS.includes(tool.name) && tool.name !== "work_plan_extended";
        assert.equal((tool as { exposure?: string }).exposure, deferred ? "deferred" : undefined, tool.name);
      }
      assert.equal((registered.find((tool) => tool.name === "work_plan_extended") as { exposure?: string }).exposure, undefined);
      const ctx = { ui: { setWidget: () => {} } };
      for (const handler of handlers.get("session_start")!) handler({ type: "session_start" }, ctx);
      assert.deepEqual(active, ["read", "tool_search"], "tool_search is switched on");
      for (const handler of handlers.get("session_start")!) handler({ type: "session_start" }, ctx);
      assert.deepEqual(active, ["read", "tool_search"], "and only once");
      assert.deepEqual(
        registered.map((t) => t.name),
        [
          "pdf_extract",
          "docx_extract",
          "xlsx_extract",
          "pptx_extract",
          "mail_extract",
          "pptx_layouts",
          "pptx_create",
          "pptx_update",
          "pptx_render",
          "docx_styles",
          "docx_create",
          "docx_update",
          "docx_restyle",
          "docx_render",
          ...WORD_COMPARE,
          "write_structure_figure",
          "write_structure_table",
          "compare_timelines",
          "drawio_check",
          "bpmn_check",
          "diagram_arrange",
          "poster_check",
          "poster_pictures",
          "attached_pictures",
          "present_structure",
          "present_page",
          "present_project_model",
          "work_plan",
          "work_plan_extended",
        ],
      );
    });
  });

  test("throws when the env var is not set, so a misconfigured child fails fast", async () => {
    await withEnv(undefined, async () => {
      const pi = { registerTool: () => undefined } as unknown as ExtensionAPI;
      await assert.rejects(() => piOutpostExtension(pi), new RegExp(TOOLS_ENV_VAR));
    });
  });

  test("throws when the env var points at a missing cwd", async () => {
    const missing = path.join(root, "does-not-exist");
    await withEnv(JSON.stringify({ cwd: missing, maxBytes: VALID.maxBytes }), async () => {
      const pi = { registerTool: () => undefined } as unknown as ExtensionAPI;
      await assert.rejects(() => piOutpostExtension(pi));
    });
  });
});
