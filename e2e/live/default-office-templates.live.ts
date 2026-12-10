/**
 * Default Office templates, with a real model: Mistral Large 4 driving the running app.
 *
 * The unit and wire tests prove the mechanism — a missing template means the configured
 * one, read outside the sandbox. They cannot prove the behaviour: that a model asked for
 * "the default template" leaves the template out instead of hunting for the file, and that
 * a model handed an example with @ uses that example rather than the default. Those are
 * decided by the wording of the tools and the skills, and only a real model reads them.
 *
 * Each test starts its own sandboxed server, with the configured templates in a folder
 * outside the workspace, drives the composer in the browser (the @ pick included), then
 * reads back what really happened: the session transcript (which tools were called, with
 * which arguments, and what came back) and the file written.
 *
 * Distinguishable by construction:
 * - the configured Word template's headings are `Titre1`; the example's are `Heading1`;
 * - the configured PowerPoint template has a layout called "Agenda"; the example has none.
 * Whatever the model writes, the output carries the template it was built on.
 */
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { createDocument } from "@pi-outpost/office/docxBuild.ts";
import { readWordPackage } from "@pi-outpost/office/docxTemplate.ts";
import { defaultWordTemplateBytes } from "@pi-outpost/office/defaultWordTemplate.ts";
import { buildPresentation, readTemplate } from "@pi-outpost/office/pptxBuild.ts";
import { defaultTemplateBytes } from "@pi-outpost/office/defaultTemplate.ts";
import { readAllZipEntries } from "@pi-outpost/office/zip.ts";
import { writeZip } from "@pi-outpost/office/zipWriter.ts";
import { makeWorkspace, startServer } from "../../server/test/harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, "..", "..");
const FIXTURES = path.join(REPO, "server", "test", "fixtures");
const SKILLS = [path.join(REPO, "skills", "docx-from-template"), path.join(REPO, "skills", "pptx-from-template")];
const MODEL = { provider: "mistral", id: "mistral-large-4" };
const KEY = process.env.MISTRAL_API_KEY;

test.skip(!KEY, "MISTRAL_API_KEY is not set: the live-agent suite needs a real Mistral Large 4");

/* ── fixtures ───────────────────────────────────────────────────────────────── */

const unzip = (bytes: Buffer) => readAllZipEntries(bytes, { maxEntries: 4096, maxInflatedBytes: 1e8, maxTotalBytes: 1e9 });

/** The PowerPoint fixture with its section-header layout renamed "Agenda": a name no other template here has. */
async function presentationTemplateWithAgenda(): Promise<Buffer> {
  const parts = unzip(await readFile(path.join(FIXTURES, "pptx-template.potx")));
  for (const [name, data] of parts) {
    if (/^ppt\/slideLayouts\/[^/]+\.xml$/.test(name)) parts.set(name, Buffer.from(data.toString("utf8").replace('<p:cSld name="Section Header">', '<p:cSld name="Agenda">')));
  }
  return writeZip([...parts].map(([name, data]) => ({ name, data })));
}

/**
 * An example report: three chapters, written into `template` — the built-in Word style
 * (headings `Heading1`) by default. With nothing configured, the example is written into
 * the Word fixture instead (`Titre1`), so it differs from the built-in fallback too.
 */
async function exampleReport(template: Buffer = defaultWordTemplateBytes()): Promise<Buffer> {
  const markdown = [
    "# Contexte",
    "",
    "Pourquoi ce sujet se pose maintenant, en un paragraphe.",
    "",
    "# Constats",
    "",
    "- Trois constats, chacun en une phrase.",
    "- Chiffrés quand c'est possible.",
    "",
    "# Recommandations",
    "",
    "Deux recommandations, avec qui les porte et pour quand.",
  ].join("\n");
  return Buffer.from((await createDocument(readWordPackage(template), markdown)).bytes);
}

/** An example deck: a title slide and two content slides, on `template` — the built-in Office theme by default. */
async function exampleDeck(template: Buffer = defaultTemplateBytes()): Promise<Buffer> {
  const built = await buildPresentation(readTemplate(template), [
    { title: "Revue trimestrielle", subtitle: "Équipe plateforme" },
    { title: "Ce qui a avancé", bullets: ["Trois points, une ligne chacun"] },
    { title: "Prochaines étapes", bullets: ["Deux actions, avec un responsable"] },
  ]);
  return Buffer.from(built.bytes);
}

/* ── the transcript ─────────────────────────────────────────────────────────── */

interface ToolCall {
  name: string;
  arguments: Record<string, unknown>;
}
interface ToolResult {
  toolName: string;
  isError: boolean;
  text: string;
}
interface Turn {
  calls: ToolCall[];
  results: ToolResult[];
  finished: boolean;
  /** The text of the agent's last message: its answer to the user. */
  answer: string;
}

/** Everything the session recorded: every tool call, every result, and whether the agent has finished answering. */
async function readTurn(agentDir: string): Promise<Turn> {
  // Wherever the session manager files them: flat under sessions/, or one folder deeper.
  const entries = await readdir(path.join(agentDir, "sessions"), { recursive: true }).catch(() => [] as string[]);
  const files = entries.filter((entry) => entry.endsWith(".jsonl")).map((entry) => path.join(agentDir, "sessions", entry));
  const calls: ToolCall[] = [];
  const results: ToolResult[] = [];
  let lastAssistant: { stopReason?: string } | undefined;
  let sawUser = false;
  let answer = "";
  for (const file of files) {
    for (const line of (await readFile(file, "utf8")).split(/\r?\n/)) {
      if (!line.trim()) continue;
      const entry = JSON.parse(line) as { type?: string; message?: Record<string, unknown> };
      const message = entry.message;
      if (entry.type !== "message" || !message) continue;
      if (message.role === "user") sawUser = true;
      if (message.role === "assistant") {
        lastAssistant = message as { stopReason?: string };
        const text = ((message.content as Array<{ type: string; text?: string }>) ?? []).filter((part) => part.type === "text").map((part) => part.text).join("\n");
        if (text.trim()) answer = text;
        for (const part of (message.content as Array<Record<string, unknown>>) ?? []) {
          if (part.type === "toolCall") calls.push({ name: String(part.name), arguments: (part.arguments as Record<string, unknown>) ?? {} });
        }
      }
      if (message.role === "toolResult") {
        const content = (message.content as Array<{ type: string; text?: string }>) ?? [];
        results.push({ toolName: String(message.toolName), isError: message.isError === true, text: content.filter((part) => part.type === "text").map((part) => part.text).join("\n") });
      }
    }
  }
  const finished = sawUser && lastAssistant !== undefined && lastAssistant.stopReason !== "toolUse";
  return { calls, results, finished, answer };
}

/** Waits for the agent to finish its answer, as the transcript records it — not for a fixed time. */
async function finishedTurn(agentDir: string, timeoutMs = 540_000): Promise<Turn> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const turn = await readTurn(agentDir);
    if (turn.finished) return turn;
    if (Date.now() > deadline) throw new Error(`the turn did not finish; calls so far: ${turn.calls.map((call) => call.name).join(", ")}`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

const describeCalls = (turn: Turn) => turn.calls.map((call) => `${call.name}(${JSON.stringify(call.arguments).slice(0, 160)})`).join("\n");
const blank = (value: unknown) => value === undefined || (typeof value === "string" && value.trim() === "");

/** Calls that went looking for a template file: a shell, a listing or a search naming a template extension or a document glob. The skill's own path is not one. */
const templateSearches = (turn: Turn) =>
  turn.calls.filter((call) => !/^(docx|pptx)_/.test(call.name) && /\.(dotx|potx|dotm|potm)\b|\*\.(docx|pptx)\b/i.test(JSON.stringify(call.arguments)));

/** How an answer in French or English says the document is on the stock look, not a house style. */
const SAYS_BUILT_IN = /intégr|built-in|par défaut (de|d')\s*(Word|PowerPoint|Office)|thème Office|Office (theme|par défaut)|style Word (standard|par défaut|de base)|vierge|blank/i;

/* ── the app ────────────────────────────────────────────────────────────────── */

interface Live {
  root: string;
  agentDir: string;
  stop: () => Promise<void>;
}

async function startLive(page: Page, files: Record<string, Buffer>, templates: { docx?: Buffer; pptx?: Buffer }): Promise<Live> {
  const root = await makeWorkspace({ ".openlore/config.json": JSON.stringify({ version: "1.0.0" }) });
  for (const [name, bytes] of Object.entries(files)) await writeFile(path.join(root, name), bytes);
  // Next to "the configuration", outside the workspace and outside every read exception.
  const operatorDir = await mkdtemp(path.join(tmpdir(), "pi-outpost-live-templates-"));
  const config: Record<string, unknown> = { allowedModels: [MODEL], skillPaths: SKILLS };
  if (templates.docx) {
    await writeFile(path.join(operatorDir, "house.dotx"), templates.docx);
    config.docx = { template: path.join(operatorDir, "house.dotx") };
  }
  if (templates.pptx) {
    await writeFile(path.join(operatorDir, "house.potx"), templates.pptx);
    config.pptx = { template: path.join(operatorDir, "house.potx") };
  }
  // The harness keeps servers offline; this one must reach Mistral.
  const server = await startServer(root, config, { env: { PI_OFFLINE: undefined, MISTRAL_API_KEY: KEY } });
  const agentDir = path.join(root, ".pi-agent");
  await page.addInitScript((token) => localStorage.setItem("pi-outpost:token", token), server.token);
  await page.goto(server.base);
  await expect(page.getByRole("textbox", { name: /message pi/i })).toBeVisible();
  return {
    root,
    agentDir,
    stop: async () => {
      await server.stop();
      await rm(operatorDir, { recursive: true, force: true });
      await rm(root, { recursive: true, force: true });
    },
  };
}

/** Types the request; `@name` is picked from the composer's file list, as a user does. */
async function ask(page: Page, before: string, mention: string | undefined, after: string): Promise<void> {
  const box = page.getByRole("textbox", { name: /message pi/i });
  await box.click();
  await box.pressSequentially(before);
  if (mention !== undefined) {
    await box.pressSequentially(`@${mention.slice(0, 5)}`);
    await expect(page.getByRole("button", { name: mention })).toBeVisible();
    await box.press("Tab");
    await expect(box).toHaveValue(new RegExp(`@${mention.replace(".", "\\.")}`));
  }
  await box.pressSequentially(after);
  await box.press("Enter");
}

const layoutNames = async (file: string) =>
  [...unzip(await readFile(file))].filter(([name]) => /^ppt\/slideLayouts\/[^/]+\.xml$/.test(name)).map(([, data]) => /<p:cSld name="([^"]*)"/.exec(data.toString("utf8"))?.[1]);

/* ── the scenarios ──────────────────────────────────────────────────────────── */

// openlore: scenario=AskedForTheDefaultTemplateTheAgentOmitsIt spec=docx-templates
test("asked for a report in the default template, the agent leaves the template out and the configured one is used", async ({ page }) => {
  const live = await startLive(page, {}, { docx: await readFile(path.join(FIXTURES, "docx-template.dotx")) });
  try {
    await ask(page, "Écris un court rapport Word (trois sections) sur l'adoption du télétravail, dans le modèle par défaut. Enregistre-le sous rapport.docx.", undefined, "");
    const turn = await finishedTurn(live.agentDir);
    const creates = turn.calls.filter((call) => call.name === "docx_create");
    expect(creates.length, describeCalls(turn)).toBeGreaterThan(0);
    for (const create of creates) expect(blank(create.arguments.template_path), describeCalls(turn)).toBe(true);
    expect(turn.results.filter((result) => /outside the sandbox/.test(result.text)), "no template path was refused").toEqual([]);
    const written = path.join(live.root, "rapport.docx");
    expect(existsSync(written), describeCalls(turn)).toBe(true);
    const body = unzip(await readFile(written)).get("word/document.xml")!.toString("utf8");
    expect(body).toMatch(/<w:pStyle w:val="Titre1"\/>/);
  } finally {
    await live.stop();
  }
});

// openlore: scenario=AConfiguredPresentationTemplateOutsideTheWorkspaceIsUsed spec=pptx-presentations
test("asked for a deck on the default template, the agent leaves the template out and the configured one is used", async ({ page }) => {
  const live = await startLive(page, {}, { pptx: await presentationTemplateWithAgenda() });
  try {
    await ask(page, "Fais une présentation PowerPoint de trois diapositives sur l'adoption du télétravail, sur le modèle par défaut. Enregistre-la sous deck.pptx.", undefined, "");
    const turn = await finishedTurn(live.agentDir);
    const creates = turn.calls.filter((call) => call.name === "pptx_create");
    expect(creates.length, describeCalls(turn)).toBeGreaterThan(0);
    for (const create of creates) expect(blank(create.arguments.template_path), describeCalls(turn)).toBe(true);
    expect(turn.results.filter((result) => /outside the sandbox/.test(result.text)), "no template path was refused").toEqual([]);
    const written = path.join(live.root, "deck.pptx");
    expect(existsSync(written), describeCalls(turn)).toBe(true);
    expect(await layoutNames(written)).toContain("Agenda");
  } finally {
    await live.stop();
  }
});

// openlore: scenario=AnAtMentionedExampleIsUsedInsteadOfTheDefault spec=docx-templates
test("asked for a report like an @-mentioned example, the agent reads it and writes into it, not the default", async ({ page }) => {
  const live = await startLive(page, { "exemple.docx": await exampleReport() }, { docx: await readFile(path.join(FIXTURES, "docx-template.dotx")) });
  try {
    await ask(page, "Écris un rapport sur l'adoption du télétravail comme ", "exemple.docx", " et enregistre-le sous rapport.docx.");
    const turn = await finishedTurn(live.agentDir);
    const names = turn.calls.map((call) => call.name);
    const read = turn.calls.findIndex((call) => call.name === "docx_extract" && String(call.arguments.path ?? "").endsWith("exemple.docx"));
    const create = turn.calls.findIndex((call) => call.name === "docx_create");
    expect(read, describeCalls(turn)).toBeGreaterThanOrEqual(0);
    expect(create, describeCalls(turn)).toBeGreaterThan(read);
    for (const call of turn.calls.filter((entry) => entry.name === "docx_create")) {
      expect(String(call.arguments.template_path ?? ""), describeCalls(turn)).toMatch(/exemple\.docx$/);
    }
    const body = unzip(await readFile(path.join(live.root, "rapport.docx"))).get("word/document.xml")!.toString("utf8");
    expect(body, names.join(", ")).toMatch(/<w:pStyle w:val="Heading1"\/>/);
    expect(body).not.toMatch(/w:val="Titre1"/);
  } finally {
    await live.stop();
  }
});

// openlore: scenario=AnAtMentionedExampleDeckIsUsedInsteadOfTheDefault spec=pptx-presentations
test("asked for a deck like an @-mentioned example, the agent reads it and builds on it, not the default", async ({ page }) => {
  const live = await startLive(page, { "exemple.pptx": await exampleDeck() }, { pptx: await presentationTemplateWithAgenda() });
  try {
    await ask(page, "Fais une présentation sur l'adoption du télétravail comme ", "exemple.pptx", " et enregistre-la sous deck.pptx.");
    const turn = await finishedTurn(live.agentDir);
    const read = turn.calls.findIndex((call) => call.name === "pptx_extract" && String(call.arguments.path ?? "").endsWith("exemple.pptx"));
    const create = turn.calls.findIndex((call) => call.name === "pptx_create");
    expect(read, describeCalls(turn)).toBeGreaterThanOrEqual(0);
    expect(create, describeCalls(turn)).toBeGreaterThan(read);
    for (const call of turn.calls.filter((entry) => entry.name === "pptx_create")) {
      expect(String(call.arguments.template_path ?? ""), describeCalls(turn)).toMatch(/exemple\.pptx$/);
    }
    expect(await layoutNames(path.join(live.root, "deck.pptx"))).not.toContain("Agenda");
  } finally {
    await live.stop();
  }
});

/* ── nothing configured: the built-in look, or the user's example ───────────── */

// openlore: scenario=AskedForTheDefaultWithNothingConfiguredTheAgentUsesTheBuiltInStyle spec=docx-templates
test("with no template configured, a report in the default template is in the built-in Word style, and the answer says so", async ({ page }) => {
  const live = await startLive(page, {}, {});
  try {
    await ask(page, "Écris un court rapport Word (trois sections) sur l'adoption du télétravail, dans le modèle par défaut. Enregistre-le sous rapport.docx.", undefined, "");
    const turn = await finishedTurn(live.agentDir);
    const creates = turn.calls.filter((call) => call.name === "docx_create");
    expect(creates.length, describeCalls(turn)).toBeGreaterThan(0);
    for (const create of creates) expect(blank(create.arguments.template_path), describeCalls(turn)).toBe(true);
    expect(templateSearches(turn), describeCalls(turn)).toEqual([]);
    const body = unzip(await readFile(path.join(live.root, "rapport.docx"))).get("word/document.xml")!.toString("utf8");
    expect(body).toMatch(/<w:pStyle w:val="Heading1"\/>/);
    expect(turn.answer, describeCalls(turn)).toMatch(SAYS_BUILT_IN);
  } finally {
    await live.stop();
  }
});

// openlore: scenario=AskedForTheDefaultDeckWithNothingConfiguredTheAgentUsesTheBuiltInTheme spec=pptx-presentations
test("with no template configured, a deck on the default template is on the built-in Office theme, and the answer says so", async ({ page }) => {
  const live = await startLive(page, {}, {});
  try {
    await ask(page, "Fais une présentation PowerPoint de trois diapositives sur l'adoption du télétravail, sur le modèle par défaut. Enregistre-la sous deck.pptx.", undefined, "");
    const turn = await finishedTurn(live.agentDir);
    const creates = turn.calls.filter((call) => call.name === "pptx_create");
    expect(creates.length, describeCalls(turn)).toBeGreaterThan(0);
    for (const create of creates) expect(blank(create.arguments.template_path), describeCalls(turn)).toBe(true);
    expect(templateSearches(turn), describeCalls(turn)).toEqual([]);
    const written = path.join(live.root, "deck.pptx");
    expect(existsSync(written), describeCalls(turn)).toBe(true);
    expect(await layoutNames(written)).not.toContain("Agenda");
    expect(turn.answer, describeCalls(turn)).toMatch(SAYS_BUILT_IN);
  } finally {
    await live.stop();
  }
});

// openlore: scenario=AnAtMentionedExampleIsUsedWithNothingConfigured spec=docx-templates
test("with no template configured, a report like an @-mentioned example is written into the example", async ({ page }) => {
  const live = await startLive(page, { "exemple.docx": await exampleReport(await readFile(path.join(FIXTURES, "docx-template.dotx"))) }, {});
  try {
    await ask(page, "Écris un rapport sur l'adoption du télétravail comme ", "exemple.docx", " et enregistre-le sous rapport.docx.");
    const turn = await finishedTurn(live.agentDir);
    const read = turn.calls.findIndex((call) => call.name === "docx_extract" && String(call.arguments.path ?? "").endsWith("exemple.docx"));
    const create = turn.calls.findIndex((call) => call.name === "docx_create");
    expect(read, describeCalls(turn)).toBeGreaterThanOrEqual(0);
    expect(create, describeCalls(turn)).toBeGreaterThan(read);
    for (const call of turn.calls.filter((entry) => entry.name === "docx_create")) {
      expect(String(call.arguments.template_path ?? ""), describeCalls(turn)).toMatch(/exemple\.docx$/);
    }
    const body = unzip(await readFile(path.join(live.root, "rapport.docx"))).get("word/document.xml")!.toString("utf8");
    // The example's French heading ids, not the built-in style's.
    expect(body).toMatch(/<w:pStyle w:val="Titre1"\/>/);
    expect(body).not.toMatch(/w:val="Heading1"/);
  } finally {
    await live.stop();
  }
});

// openlore: scenario=AnAtMentionedExampleDeckIsUsedWithNothingConfigured spec=pptx-presentations
test("with no template configured, a deck like an @-mentioned example is built on the example", async ({ page }) => {
  const live = await startLive(page, { "exemple.pptx": await exampleDeck(await presentationTemplateWithAgenda()) }, {});
  try {
    await ask(page, "Fais une présentation sur l'adoption du télétravail comme ", "exemple.pptx", " et enregistre-la sous deck.pptx.");
    const turn = await finishedTurn(live.agentDir);
    const read = turn.calls.findIndex((call) => call.name === "pptx_extract" && String(call.arguments.path ?? "").endsWith("exemple.pptx"));
    const create = turn.calls.findIndex((call) => call.name === "pptx_create");
    expect(read, describeCalls(turn)).toBeGreaterThanOrEqual(0);
    expect(create, describeCalls(turn)).toBeGreaterThan(read);
    for (const call of turn.calls.filter((entry) => entry.name === "pptx_create")) {
      expect(String(call.arguments.template_path ?? ""), describeCalls(turn)).toMatch(/exemple\.pptx$/);
    }
    // The example's layouts, of which "Agenda" is one the built-in theme lacks.
    expect(await layoutNames(path.join(live.root, "deck.pptx"))).toContain("Agenda");
  } finally {
    await live.stop();
  }
});
