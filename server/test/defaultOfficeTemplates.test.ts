/**
 * The Office tools with no template named: the operator's configured template, read
 * wherever it lies, else the built-in one — and never a way for the model to read the
 * configured template's folder by naming it.
 *
 * Each sandboxed scenario runs through `createSandboxedTools`, the toolset a deployment
 * runs, with the configured template outside the workspace and outside every read
 * exception: the situation a real `docx.template` next to the configuration file is in.
 */
import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, test } from "node:test";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { readAllZipEntries } from "@pi-outpost/office/zip.ts";
import { writeZip } from "@pi-outpost/office/zipWriter.ts";
import { DEFAULT_TEMPLATE_NAME } from "@pi-outpost/office/defaultTemplate.ts";
import { DEFAULT_WORD_TEMPLATE_NAME } from "@pi-outpost/office/defaultWordTemplate.ts";
import { createSandboxedTools } from "../src/sandbox.ts";
import { realResolve } from "../src/sandbox.ts";
import { createPptxCreateToolDefinition, createPptxLayoutsToolDefinition, type PresentationToolOptions } from "../src/presentationTools.ts";
import { createDocxCreateToolDefinition, createDocxStylesToolDefinition, type WordToolOptions } from "../src/wordTools.ts";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
/** The folder the configured templates sit in: it must never reach the model. */
const PRIVATE_DIR = "operator-config-dir";

type Content = { type: "text"; text: string };
async function call(tool: ToolDefinition, params: Record<string, unknown>): Promise<string> {
  const result = await (tool.execute as unknown as (id: string, params: unknown) => Promise<{ content: Content[] }>)("call-1", params);
  return result.content[0].text;
}
const unzip = (bytes: Buffer) => readAllZipEntries(bytes, { maxEntries: 1000, maxInflatedBytes: 64 * 1024 * 1024, maxTotalBytes: 256 * 1024 * 1024 });
const documentXml = async (file: string) => unzip(await readFile(file)).get("word/document.xml")!.toString("utf8");
/** Everything the model reads about a tool: its description and its parameters'. */
const whatTheModelReads = (tool: ToolDefinition) => `${tool.description}\n${JSON.stringify(tool.parameters)}`;
const byName = (tools: ToolDefinition[], name: string) => {
  const tool = tools.find((candidate) => candidate.name === name);
  assert.ok(tool, `${name} is registered`);
  return tool;
};

/** A copy of the PowerPoint fixture whose section-header layout is called "Agenda": a name the built-in theme lacks. */
async function presentationTemplateWithAgenda(): Promise<Buffer> {
  const parts = unzip(await readFile(path.join(FIXTURES, "pptx-template.potx")));
  let renamed = 0;
  for (const [name, data] of parts) {
    if (!/^ppt\/slideLayouts\/[^/]+\.xml$/.test(name)) continue;
    const xml = data.toString("utf8");
    if (xml.includes('<p:cSld name="Section Header">')) {
      parts.set(name, Buffer.from(xml.replace('<p:cSld name="Section Header">', '<p:cSld name="Agenda">')));
      renamed++;
    }
  }
  assert.equal(renamed, 1, "the fixture has one section-header layout to rename");
  return writeZip([...parts].map(([name, data]) => ({ name, data })));
}

/** The Word fixture declared macro-enabled: a file no Office tool will open. */
async function macroEnabledWordTemplate(): Promise<Buffer> {
  const parts = unzip(await readFile(path.join(FIXTURES, "docx-template.dotx")));
  const types = parts.get("[Content_Types].xml")!.toString("utf8");
  parts.set(
    "[Content_Types].xml",
    Buffer.from(types.replace(/(<Override PartName="\/word\/document\.xml" ContentType=")[^"]*"/, '$1application/vnd.ms-word.template.macroEnabledTemplate.main+xml"')),
  );
  return writeZip([...parts].map(([name, data]) => ({ name, data })));
}

describe("default Office templates", () => {
  let base: string;
  let root: string;
  let privateDir: string;
  let houseDotx: string;
  let housePotx: string;
  let word: WordToolOptions;
  let presentation: PresentationToolOptions;

  before(async () => {
    base = await realResolve(await mkdtemp(path.join(tmpdir(), "pi-default-templates-")));
    root = path.join(base, "workspace");
    privateDir = path.join(base, PRIVATE_DIR);
    await mkdir(root, { recursive: true });
    await mkdir(privateDir, { recursive: true });
    houseDotx = path.join(privateDir, "house.dotx");
    housePotx = path.join(privateDir, "house.potx");
    // The Word fixture: headings with French ids (`Titre1`), a cover page, a table of contents.
    await copyFile(path.join(FIXTURES, "docx-template.dotx"), houseDotx);
    await writeFile(housePotx, await presentationTemplateWithAgenda());
    const render = { renderer: "auto" as const, timeoutMs: 1000 };
    word = { cwd: root, allowedRoots: [root], writableRoot: root, maxBytes: 25 * 1024 * 1024, render };
    presentation = { cwd: root, allowedRoots: [root], writableRoot: root, maxBytes: 25 * 1024 * 1024, render };
  });
  after(async () => {
    await rm(base, { recursive: true, force: true });
  });

  describe("Word", () => {
    // openlore: scenario=NoTemplateAndNoneConfiguredUsesTheBuiltInStyle spec=docx-templates
    test("NoTemplateAndNoneConfiguredUsesTheBuiltInStyle: absent and blank template_path both write in the built-in style, and say so", async () => {
      const create = createDocxCreateToolDefinition(word);
      for (const [file, extra] of [["builtin-absent.docx", {}], ["builtin-blank.docx", { template_path: "" }]] as const) {
        const answer = await call(create, { output_path: file, markdown: "# Introduction\n\nBody.", ...extra });
        assert.match(answer, new RegExp(`from ${DEFAULT_WORD_TEMPLATE_NAME}\\.`));
        // A reader takes "the default template" for their organisation's: the answer says which it is.
        assert.match(answer, /This is the built-in Word style, not an organisation template: tell the user so in those words, not as "the default template", and that a \.dotx of theirs/);
        // The built-in style's heading id, which the configured fixture does not have.
        assert.match(await documentXml(path.join(root, file)), /<w:pStyle w:val="Heading1"\/>/);
      }
    });

    // openlore: scenario=NoTemplateUsesTheConfiguredOne spec=docx-templates
    test("NoTemplateUsesTheConfiguredOne: the heading takes the configured template's Titre1, and the answer names it by file name", async () => {
      const create = createDocxCreateToolDefinition({ ...word, defaultTemplate: { path: houseDotx, setting: "docx.template" } });
      const answer = await call(create, { output_path: "configured.docx", markdown: "# Introduction\n\nBody." });
      assert.match(answer, /from `house\.dotx` \(this installation's template, docx\.template\)\./);
      assert.doesNotMatch(answer, /not an organisation template/, "the configured template is one");
      assert.ok(!answer.includes(PRIVATE_DIR), answer);
      const xml = await documentXml(path.join(root, "configured.docx"));
      assert.match(xml, /<w:pStyle w:val="Titre1"\/>/);
      assert.doesNotMatch(xml, /w:val="Heading1"/);
    });

    // openlore: scenario=StylesOfTheDefaultTemplate spec=docx-templates
    test("StylesOfTheDefaultTemplate: docx_styles with no path describes the configured template, cover page included", async () => {
      const styles = createDocxStylesToolDefinition({ ...word, defaultTemplate: { path: houseDotx, setting: "docx.template" } });
      const answer = await call(styles, {});
      assert.match(answer, /^Styles of `house\.dotx` \(this installation's template, docx\.template\):/);
      assert.match(answer, /Cover page: yes\./);
      assert.match(answer, /"Titre1"|Titre1/);
    });

    test("a configured template reached through a link is read: the path is the operator's, links and short names included", async () => {
      // On Windows CI the temporary folder is reached through an 8.3 short name, on macOS
      // through /var -> /private/var: a check made for the model's paths refused both.
      const linked = path.join(base, "linked-config");
      await symlink(privateDir, linked, process.platform === "win32" ? "junction" : "dir");
      const create = createDocxCreateToolDefinition({ ...word, defaultTemplate: { path: path.join(linked, "house.dotx"), setting: "docx.template" } });
      const answer = await call(create, { output_path: "through-link.docx", markdown: "# Introduction" });
      assert.match(answer, /from `house\.dotx` \(this installation's template, docx\.template\)\./);
      assert.match(await documentXml(path.join(root, "through-link.docx")), /<w:pStyle w:val="Titre1"\/>/);
    });

    // openlore: scenario=AMissingConfiguredTemplateIsNotReplacedSilently spec=docx-templates
    test("AMissingConfiguredTemplateIsNotReplacedSilently: the call fails naming docx.template, and nothing is written", async () => {
      const create = createDocxCreateToolDefinition({ ...word, defaultTemplate: { path: path.join(privateDir, "gone.dotx"), setting: "docx.template" } });
      await assert.rejects(
        () => call(create, { output_path: "missing-default.docx", markdown: "# Title" }),
        (error: Error) => /^docx\.template \("gone\.dotx"\): /.test(error.message) && !error.message.includes(PRIVATE_DIR),
      );
      assert.equal(existsSync(path.join(root, "missing-default.docx")), false);
    });

    // openlore: scenario=AnUnusableConfiguredTemplateGivesItsReason spec=docx-templates
    test("AnUnusableConfiguredTemplateGivesItsReason: a macro-enabled configured template is refused with its reason and its setting", async () => {
      const macro = path.join(privateDir, "macro.dotx");
      await writeFile(macro, await macroEnabledWordTemplate());
      const options = { ...word, defaultTemplate: { path: macro, setting: "docx.template" as const } };
      await assert.rejects(() => call(createDocxStylesToolDefinition(options), {}), /^Error: docx\.template \("macro\.dotx"\): .*macro-enabled/);
      await assert.rejects(() => call(createDocxCreateToolDefinition(options), { output_path: "macro-default.docx", markdown: "# T" }), /docx\.template \("macro\.dotx"\): .*macro-enabled/);
      assert.equal(existsSync(path.join(root, "macro-default.docx")), false);
    });

    // openlore: scenario=TheDescriptionNamesTheConfiguredTemplate spec=docx-templates
    test("TheDescriptionNamesTheConfiguredTemplate: house.dotx is named, its folder is not", () => {
      for (const tool of [createDocxCreateToolDefinition, createDocxStylesToolDefinition].map((make) => make({ ...word, defaultTemplate: { path: houseDotx, setting: "docx.template" } }))) {
        const text = whatTheModelReads(tool);
        assert.match(text, /`house\.dotx`, this installation's template, is used/);
        assert.ok(!text.includes(PRIVATE_DIR), `${tool.name} does not disclose the folder`);
      }
    });

    // openlore: scenario=TheDescriptionNamesTheBuiltInStyle spec=docx-templates
    test("TheDescriptionNamesTheBuiltInStyle: with nothing configured, omitting template_path means the built-in Word style", () => {
      assert.match(createDocxCreateToolDefinition(word).description, new RegExp(`omit template_path: ${DEFAULT_WORD_TEMPLATE_NAME} is used`));
    });

    // openlore: scenario=TheDescriptionPutsTheUsersFileFirst spec=docx-templates
    test("TheDescriptionPutsTheUsersFileFirst: the user's template or example comes before the default", () => {
      const description = createDocxCreateToolDefinition({ ...word, defaultTemplate: { path: houseDotx, setting: "docx.template" } }).description;
      const usersFile = description.indexOf("If the user gave a template or an example document (mentioned with @ or by name), pass it as template_path.");
      const fallback = description.indexOf("Only when they gave none, or ask for the default one, omit template_path");
      assert.ok(usersFile >= 0 && fallback > usersFile, description);
    });
  });

  describe("PowerPoint", () => {
    // openlore: scenario=NoTemplateAndNoneConfiguredUsesTheBuiltInTheme spec=pptx-presentations
    test("NoTemplateAndNoneConfiguredUsesTheBuiltInTheme: absent and blank template_path both build on the built-in theme, and say so", async () => {
      const create = createPptxCreateToolDefinition(presentation);
      for (const [file, extra] of [["builtin-absent.pptx", {}], ["builtin-blank.pptx", { template_path: "" }]] as const) {
        const answer = await call(create, { output_path: file, slides: [{ title: "Hello" }], ...extra });
        assert.match(answer, new RegExp(`on ${DEFAULT_TEMPLATE_NAME}\\.`));
        assert.match(answer, /This is the built-in Office theme, not an organisation template: .* a \.potx of theirs/);
        assert.ok(existsSync(path.join(root, file)));
      }
      // The built-in theme has no "Agenda" layout: the configured test below is not passing by accident.
      await assert.rejects(() => call(create, { output_path: "no-agenda.pptx", slides: [{ layout: "Agenda", title: "x" }] }), /no layout named "Agenda"/);
    });

    // openlore: scenario=NoTemplateUsesTheConfiguredOne spec=pptx-presentations
    test("NoTemplateUsesTheConfiguredOne: the configured template's Agenda layout is listed and used, and both answers name it", async () => {
      const options = { ...presentation, defaultTemplate: { path: housePotx, setting: "pptx.template" as const } };
      const layouts = await call(createPptxLayoutsToolDefinition(options), {});
      assert.match(layouts, /^Layouts of `house\.potx` \(this installation's template, pptx\.template\):/);
      assert.match(layouts, /\| Agenda \|/);
      const answer = await call(createPptxCreateToolDefinition(options), { output_path: "agenda.pptx", slides: [{ layout: "Agenda", title: "Today" }] });
      assert.match(answer, /on `house\.potx` \(this installation's template, pptx\.template\)\./);
      assert.match(answer, /- Slide 1: Agenda/);
      assert.ok(!`${layouts}${answer}`.includes(PRIVATE_DIR));
    });

    // openlore: scenario=AMissingConfiguredPresentationTemplateIsNotReplacedSilently spec=pptx-presentations
    test("AMissingConfiguredPresentationTemplateIsNotReplacedSilently: the call fails naming pptx.template, and nothing is written", async () => {
      const create = createPptxCreateToolDefinition({ ...presentation, defaultTemplate: { path: path.join(privateDir, "gone.potx"), setting: "pptx.template" } });
      await assert.rejects(() => call(create, { output_path: "missing-default.pptx", slides: [{ title: "x" }] }), /^Error: pptx\.template \("gone\.potx"\): /);
      assert.equal(existsSync(path.join(root, "missing-default.pptx")), false);
    });

    // openlore: scenario=TheDescriptionNamesTheConfiguredPresentationTemplate spec=pptx-presentations
    test("TheDescriptionNamesTheConfiguredPresentationTemplate: house.potx is named, its folder is not", () => {
      for (const tool of [createPptxCreateToolDefinition, createPptxLayoutsToolDefinition].map((make) => make({ ...presentation, defaultTemplate: { path: housePotx, setting: "pptx.template" } }))) {
        const text = whatTheModelReads(tool);
        assert.match(text, /`house\.potx`, this installation's template, is used/);
        assert.ok(!text.includes(PRIVATE_DIR), `${tool.name} does not disclose the folder`);
      }
    });

    // openlore: scenario=ThePresentationDescriptionPutsTheUsersFileFirst spec=pptx-presentations
    test("ThePresentationDescriptionPutsTheUsersFileFirst: the user's template or example deck comes before the default", () => {
      const description = createPptxCreateToolDefinition({ ...presentation, defaultTemplate: { path: housePotx, setting: "pptx.template" } }).description;
      const usersFile = description.indexOf("If the user gave a template or an example deck (mentioned with @ or by name), pass it as template_path.");
      const fallback = description.indexOf("Only when they gave none, or ask for the default one, omit template_path");
      assert.ok(usersFile >= 0 && fallback > usersFile, description);
    });
  });

  describe("in the sandbox a deployment runs", () => {
    let tools: ToolDefinition[];
    before(async () => {
      tools = await createSandboxedTools(
        { root, allowWrite: true, allowBash: false, readExceptions: [] },
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { docx: houseDotx, pptx: housePotx },
      );
    });

    // openlore: scenario=AConfiguredTemplateOutsideTheWorkspaceIsUsed spec=docx-templates
    test("AConfiguredTemplateOutsideTheWorkspaceIsUsed: docx_create without template_path writes from the configured template", async () => {
      const answer = await call(byName(tools, "docx_create"), { output_path: "sandboxed.docx", markdown: "# Introduction" });
      assert.match(answer, /`house\.dotx`/);
      assert.match(await documentXml(path.join(root, "sandboxed.docx")), /<w:pStyle w:val="Titre1"\/>/);
    });

    // openlore: scenario=NamingTheConfiguredPathIsStillRefused spec=docx-templates
    test("NamingTheConfiguredPathIsStillRefused: its absolute path is outside the sandbox for docx_create and docx_styles", async () => {
      await assert.rejects(
        () => call(byName(tools, "docx_create"), { template_path: houseDotx, output_path: "named.docx", markdown: "# T" }),
        /Access denied: .* is outside the sandbox.*Omit template_path to use the default template\./,
      );
      await assert.rejects(() => call(byName(tools, "docx_styles"), { path: houseDotx }), /Access denied: .* is outside the sandbox/);
      assert.equal(existsSync(path.join(root, "named.docx")), false);
    });

    // openlore: scenario=AConfiguredPresentationTemplateOutsideTheWorkspaceIsUsed spec=pptx-presentations
    test("AConfiguredPresentationTemplateOutsideTheWorkspaceIsUsed: pptx_create without template_path builds on the configured template", async () => {
      const answer = await call(byName(tools, "pptx_create"), { output_path: "sandboxed.pptx", slides: [{ layout: "Agenda", title: "Today" }] });
      assert.match(answer, /`house\.potx`/);
      assert.match(answer, /- Slide 1: Agenda/);
    });

    test("the configured template is read on every call: removed or replaced under a running toolset, the next call says so", async () => {
      const moving = path.join(privateDir, "moving.dotx");
      await copyFile(path.join(FIXTURES, "docx-template.dotx"), moving);
      const sandboxed = await createSandboxedTools(
        { root, allowWrite: true, allowBash: false, readExceptions: [] },
        undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined,
        { docx: moving },
      );
      const create = byName(sandboxed, "docx_create");
      await call(create, { output_path: "before.docx", markdown: "# A" });
      await rm(moving);
      await assert.rejects(() => call(create, { output_path: "after-removal.docx", markdown: "# A" }), /docx\.template \("moving\.dotx"\): the template this installation is configured with is missing/);
      assert.equal(existsSync(path.join(root, "after-removal.docx")), false, "no document in the built-in style instead");
      await writeFile(moving, await macroEnabledWordTemplate());
      await assert.rejects(() => call(create, { output_path: "after-swap.docx", markdown: "# A" }), /docx\.template \("moving\.dotx"\): .*macro-enabled/);
      assert.equal(existsSync(path.join(root, "after-swap.docx")), false);
    });

    // openlore: scenario=NamingTheConfiguredPresentationPathIsStillRefused spec=pptx-presentations
    test("NamingTheConfiguredPresentationPathIsStillRefused: its absolute path is outside the sandbox for pptx_create and pptx_layouts", async () => {
      await assert.rejects(
        () => call(byName(tools, "pptx_create"), { template_path: housePotx, output_path: "named.pptx", slides: [{ title: "x" }] }),
        /Access denied: .* is outside the sandbox.*Omit template_path to use the default template\./,
      );
      await assert.rejects(() => call(byName(tools, "pptx_layouts"), { path: housePotx }), /Access denied: .* is outside the sandbox/);
      assert.equal(existsSync(path.join(root, "named.pptx")), false);
    });
  });
});
