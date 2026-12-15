/**
 * The three tools that let the agent make a PowerPoint deck from a template and
 * check that it can be read:
 *
 * - `pptx_layouts` — the layouts a template offers and what each can hold;
 * - `pptx_create` — a new deck built into those layouts: titles, bullets, pictures;
 * - `pptx_render` — the deck drawn by an office application (PowerPoint on Windows,
 *   LibreOffice, or ONLYOFFICE), returned as pictures of the slides together with a
 *   list of the text that did not make it onto them.
 *
 * The loop the skill teaches is create → render → look → fix → create again; the
 * render is what turns "the markup is right" into "the slides read".
 *
 * SECURITY — every path argument is checked here, because `scopeToRoot` in
 * sandbox.ts confines only a parameter named `path`. Sources (the template, the
 * pictures, the deck to render) must resolve inside the readable zone; destinations
 * (`output_path`, `pdf_path`) inside the writable one, which is `null` when writing
 * is disabled. `pptx_create` is not registered at all in a read-only sandbox.
 */
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Type } from "typebox";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { assertWritableDestination } from "./extractionOutput.ts";
import { ImageError, readImageInfo } from "@pi-outpost/office/imageInfo.ts";
import { PptxError, parseSlideRange, readSlideParagraphs } from "./pptx.ts";
import { buildPresentation, describeTemplate, PptxBuildError, readTemplate, type SlideSpec } from "@pi-outpost/office/pptxBuild.ts";
import { updatePresentation, type DeckEdit } from "@pi-outpost/office/pptxUpdate.ts";
import { DEFAULT_TEMPLATE_NAME, defaultTemplateBytes } from "@pi-outpost/office/defaultTemplate.ts";
import { DEFAULT_WORD_TEMPLATE_NAME, defaultWordTemplateBytes } from "@pi-outpost/office/defaultWordTemplate.ts";
import { CHART_TYPES, MAX_TABLE_COLUMNS, MAX_TABLE_ROWS, type ChartType } from "@pi-outpost/office/pptxVisuals.ts";
import {
  convertPresentationToPdf,
  countPdfPages,
  defaultEnvironment,
  findUnreadableText,
  rasterizePdf,
  rasterizeSvg,
  RENDERER_NAMES,
  RenderError,
  type RenderEnvironment,
  type RendererChoice,
  type RenderSettings,
} from "./presentationRender.ts";
import { isWithinAny, realResolve } from "./pathConfinement.ts";
import { readFileSafely } from "./readFileSafely.ts";
import type { MermaidRenderer } from "@pi-outpost/office/mermaidRender.ts";
import { serverMermaidRenderer } from "./mermaid.ts";

export interface PresentationToolOptions {
  /** Paths the model gives are resolved against this. */
  cwd: string;
  /** Zones a source must land in (root plus any read exceptions). */
  allowedRoots: string[];
  /** Zone a destination must land in; `null` when writing is disabled. */
  writableRoot: string | null;
  /** Largest template or presentation these tools will open, in bytes. */
  maxBytes: number;
  render: RenderSettings;
  /** How converters are found and run; the real machine unless a test says otherwise. */
  environment?: RenderEnvironment;
  /** `pptx.template`: what `pptx_create` and `pptx_layouts` use when no template is named. */
  defaultTemplate?: ConfiguredTemplate;
  /** Draws a slide's `mermaid` source into its picture; `null` when this installation cannot draw Mermaid. Defaults to the server's shared renderer. */
  mermaid?: MermaidRenderer | null;
}

/** Largest picture a slide may carry. */
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
/** Slide pictures returned by one render call — each one costs the model context. */
export const MAX_RENDERED_SLIDES = 12;
/** Width of a returned slide picture: enough to read 12 pt text, small enough to send a dozen. */
export const RENDER_WIDTH = 1280;

function describeSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MB` : `${Math.round(bytes / 1024)} KB`;
}

/** Resolve a source path and refuse it outside the readable zone or past `maxBytes`. */
export async function readSource(target: string, options: Pick<PresentationToolOptions, "cwd" | "allowedRoots">, maxBytes: number, what: string): Promise<{ resolved: string; bytes: Buffer }> {
  const resolved = await realResolve(path.resolve(options.cwd, target));
  if (!isWithinAny(options.allowedRoots, resolved)) {
    // A template outside the sandbox is most often the installation's own default, named by a
    // model that saw its path somewhere: the way to it is to leave the argument out.
    const hint = what === "template" ? " Omit template_path to use the default template." : "";
    throw new Error(`Access denied: "${target}" is outside the sandbox (${options.allowedRoots[0]}).${hint}`);
  }
  const file = await readFileSafely(resolved, maxBytes);
  if (file.kind === "missing" || file.kind === "not-file") throw new Error(`No such file: ${target}`);
  if (file.kind === "too-large") throw new Error(`"${target}" is larger than the ${describeSize(maxBytes)} ${what} limit`);
  if (file.kind === "error") throw file.error;
  return { resolved, bytes: file.bytes };
}

/** The template an operator configured as the default for one kind of document. */
export interface ConfiguredTemplate {
  /** Absolute path, from the configuration file: never one the model gave. */
  path: string;
  /** The setting it came from, named in every error about it. */
  setting: "docx.template" | "pptx.template";
}

/** Which family a template is for: decides the built-in fallback. */
export type TemplateKind = "presentation" | "word";

const BUILT_IN: Record<TemplateKind, { name: string; bytes: () => Buffer }> = {
  presentation: { name: DEFAULT_TEMPLATE_NAME, bytes: defaultTemplateBytes },
  word: { name: DEFAULT_WORD_TEMPLATE_NAME, bytes: defaultWordTemplateBytes },
};

/** A template the tools can build on, with what the answers and the errors call it. */
export interface TemplateSource {
  bytes: Buffer;
  /** What the answer calls it, so a reader can tell the house style from the stock one. */
  label: string;
  /** What an error about its content is prefixed with. */
  errorLabel: string;
  /**
   * For a document built on the built-in template, the line its answer ends with. Models
   * reported "the default template" for the stock look, which a reader takes for their
   * organisation's own; the answer has to say which it is, since it is what they read.
   */
  builtInNote?: string;
}

/**
 * The template to build on: the one named, else the one the operator configured, else
 * the built-in one.
 *
 * Only a named template goes through `readSource`. It confines a path to the sandbox,
 * which is right for anything the model names and wrong for the other two: the built-in
 * template is not a file at all, and the configured one comes from the configuration
 * file, wherever the operator keeps it. Reading it does not make its folder readable —
 * nothing here takes a path from the model — and naming its path is still refused
 * outside the sandbox like any other.
 *
 * A configured template that cannot be read is an error naming its setting. It does not
 * fall back to the built-in one: a document in the stock style looks finished and is
 * wrong, where the operator asked for their own.
 */
export async function readTemplateSource(
  target: string | undefined,
  options: Pick<PresentationToolOptions, "cwd" | "allowedRoots"> & { defaultTemplate?: ConfiguredTemplate },
  maxBytes: number,
  kind: TemplateKind = "presentation",
): Promise<TemplateSource> {
  // An empty string is how a model says "no template" when it has decided to send the
  // key anyway, and it is at least as common as leaving the key out — watched live, a
  // model that had just listed the built-in layouts passed `template_path: ""` on every
  // one of its attempts. Read literally it resolves to the workspace directory, so the
  // build failed with "No such file: " and the model looped on the deck it never wrote.
  if (target !== undefined && target.trim() !== "") {
    const { bytes } = await readSource(target, options, maxBytes, "template");
    return { bytes, label: `\`${target}\``, errorLabel: `"${target}"` };
  }
  const configured = options.defaultTemplate;
  if (configured === undefined) {
    const builtIn = BUILT_IN[kind];
    const file = kind === "word" ? "a .dotx" : "a .potx";
    const builtInNote = `This is ${builtIn.name}, not an organisation template: tell the user so in those words, not as "the default template", and that ${file} of theirs would put it in their house style.`;
    return { bytes: builtIn.bytes(), label: builtIn.name, errorLabel: builtIn.name, builtInNote };
  }
  const name = path.basename(configured.path);
  const errorLabel = `${configured.setting} ("${name}")`;
  // The operator chose this path, and a link, a junction or a Windows short name on the way
  // to it is theirs to use: resolve it first, then read the real file with the same checks
  // as any other — which refuse a path that does not name the file it opens.
  const real = await fs.realpath(configured.path).catch(() => null);
  const file = real === null ? ({ kind: "missing" } as const) : await readFileSafely(real, maxBytes);
  if (file.kind === "missing" || file.kind === "not-file") {
    throw new Error(`${errorLabel}: the template this installation is configured with is missing. Tell the user to ask whoever runs pi-outpost to fix ${configured.setting}; meanwhile a template they give you can be used.`);
  }
  if (file.kind === "too-large") throw new Error(`${errorLabel}: larger than the ${describeSize(maxBytes)} template limit`);
  if (file.kind === "error") throw new Error(`${errorLabel}: ${(file.error as Error).message ?? String(file.error)}`);
  return { bytes: file.bytes, label: `\`${name}\` (this installation's template, ${configured.setting})`, errorLabel };
}

/**
 * The sentence a tool description gives about its template argument: the user's own
 * file first, then what omitting it means here. Only the file's name, never its folder:
 * where the operator keeps the configuration is none of the model's business.
 */
export function templateChoiceSentence(kind: TemplateKind, param: string, configured: ConfiguredTemplate | undefined): string {
  const fallback = configured === undefined ? BUILT_IN[kind].name : `\`${path.basename(configured.path)}\`, this installation's template,`;
  const example = kind === "word" ? "an example document" : "an example deck";
  return `If the user gave a template or ${example} (mentioned with @ or by name), pass it as ${param}. Only when they gave none, or ask for the default one, omit ${param}: ${fallback} is used.`;
}

/* ── pptx_layouts ───────────────────────────────────────────────────────────── */

function layoutsParameters(configured: ConfiguredTemplate | undefined) {
  return Type.Object({
    path: Type.Optional(
      Type.String({
        description: `The template: a .potx or .pptx file (relative to the workspace root, or absolute). ${templateChoiceSentence("presentation", "path", configured)} pptx_create falls back to the same one.`,
      }),
    ),
  });
}

export function createPptxLayoutsToolDefinition(options: PresentationToolOptions): ToolDefinition {
  return {
    name: "pptx_layouts",
    label: "Template layouts",
    description: [
      "List the slide layouts of a PowerPoint template (.potx or .pptx): each layout's name, its type, and the placeholders it offers (title, subtitle, content, text, picture).",
      "Call it before pptx_create to choose a layout for each slide by name.",
      templateChoiceSentence("presentation", "path", options.defaultTemplate),
    ].join(" "),
    promptSnippet: "List the slide layouts a PowerPoint template offers",
    parameters: layoutsParameters(options.defaultTemplate),
    async execute(_toolCallId, params) {
      const { path: target } = params as { path?: string };
      const template = await readTemplateSource(target, options, options.maxBytes);
      try {
        return { content: [{ type: "text", text: `Layouts of ${template.label}:\n\n${describeTemplate(readTemplate(template.bytes))}` }], details: undefined };
      } catch (error) {
        if (error instanceof PptxBuildError) throw new Error(`${template.errorLabel}: ${error.message}`);
        throw error;
      }
    },
  } as ToolDefinition;
}

/* ── pptx_create ────────────────────────────────────────────────────────────── */

const slideSchema = Type.Object({
  layout: Type.Optional(
    Type.String({ description: "Layout name as pptx_layouts lists it (e.g. \"Title and Content\"). Omit to let the tool choose from the slide's content." }),
  ),
  title: Type.Optional(Type.String({ description: "Slide title. A newline starts a new line." })),
  subtitle: Type.Optional(Type.String({ description: "Subtitle, for title and section slides." })),
  bullets: Type.Optional(
    Type.Array(Type.String(), {
      description:
        "One string per bullet. Indent with two spaces per level for sub-bullets. Do not type a bullet character — the template draws it. **text** makes text bold.",
    }),
  ),
  image: Type.Optional(
    Type.Object({
      path: Type.String({ description: "A PNG, JPEG, GIF or SVG file in the workspace." }),
      alt: Type.Optional(Type.String({ description: "Alternative text read by screen readers." })),
    }),
  ),
  mermaid: Type.Optional(
    Type.String({
      description:
        "Mermaid diagram source (the content of a ```mermaid fence), drawn as this slide's picture. Give either image or mermaid, not both; mermaid needs no file in the workspace.",
    }),
  ),
  table: Type.Optional(
    Type.Object(
      {
        rows: Type.Array(Type.Array(Type.String()), {
          description: `Rows of cells, every row the same length; the first row is the header. At most ${MAX_TABLE_ROWS} rows and ${MAX_TABLE_COLUMNS} columns.`,
        }),
        header: Type.Optional(Type.Boolean({ description: "false when the first row is data, not a header." })),
      },
      { description: "A native PowerPoint table, styled by the template." },
    ),
  ),
  chart: Type.Optional(
    Type.Object(
      {
        type: Type.Union(CHART_TYPES.map((type) => Type.Literal(type)), {
          description: "column (vertical bars), bar (horizontal bars), line, or pie (one series).",
        }),
        title: Type.Optional(Type.String()),
        categories: Type.Array(Type.String(), { description: "The labels along the category axis, or the pie's slices." }),
        series: Type.Array(
          Type.Object({ name: Type.String(), values: Type.Array(Type.Number(), { description: "One number per category." }) }),
        ),
        stacked: Type.Optional(Type.Boolean({ description: "Stack the series (column and bar only)." })),
        number_format: Type.Optional(Type.String({ description: 'Excel number format for values, e.g. "0%", "#,##0", "0.0". Percentages are fractions: 0.25 shows as 25%.' })),
        show_values: Type.Optional(Type.Boolean({ description: "Write each value on the chart." })),
      },
      { description: "A native, editable PowerPoint chart in the template's colours." },
    ),
  ),
});

function createParameters(configured: ConfiguredTemplate | undefined) {
  return Type.Object({
    template_path: Type.Optional(
      Type.String({
        description: `The template (.potx or .pptx) whose masters, layouts, theme and fonts the deck uses. ${templateChoiceSentence("presentation", "template_path", configured)} Never pass a template found by searching the codebase — a test fixture is not the user's house style.`,
      }),
    ),
    output_path: Type.String({ description: "Where to write the new deck; must end in .pptx." }),
    slides: Type.Array(slideSchema, { description: "The slides, in order." }),
    overwrite: Type.Optional(
      Type.Boolean({ description: "Replace an existing .pptx at output_path — for rebuilding a deck after pptx_render showed a problem." }),
    ),
  });
}

interface SlideParam {
  layout?: string;
  title?: string;
  subtitle?: string;
  bullets?: string[];
  image?: { path: string; alt?: string };
  mermaid?: string;
  table?: { rows: string[][]; header?: boolean };
  chart?: {
    type: ChartType;
    title?: string;
    categories: string[];
    series: Array<{ name: string; values: number[] }>;
    stacked?: boolean;
    number_format?: string;
    show_values?: boolean;
  };
}

/** A slide as the model described it, with its picture read and checked. */
async function toSlideSpec(slide: SlideParam, options: PresentationToolOptions, label: string): Promise<SlideSpec> {
  const spec: SlideSpec = {
    ...(slide.layout !== undefined ? { layout: slide.layout } : {}),
    ...(slide.title !== undefined ? { title: slide.title } : {}),
    ...(slide.subtitle !== undefined ? { subtitle: slide.subtitle } : {}),
    ...(slide.bullets !== undefined ? { bullets: slide.bullets } : {}),
    ...(slide.table !== undefined ? { table: { rows: slide.table.rows, ...(slide.table.header !== undefined ? { header: slide.table.header } : {}) } } : {}),
    ...(slide.chart !== undefined
      ? {
          chart: {
            type: slide.chart.type,
            categories: slide.chart.categories,
            series: slide.chart.series,
            ...(slide.chart.title !== undefined ? { title: slide.chart.title } : {}),
            ...(slide.chart.stacked !== undefined ? { stacked: slide.chart.stacked } : {}),
            ...(slide.chart.number_format !== undefined ? { numberFormat: slide.chart.number_format } : {}),
            ...(slide.chart.show_values !== undefined ? { showValues: slide.chart.show_values } : {}),
          },
        }
      : {}),
  };
  if (slide.image !== undefined && slide.mermaid !== undefined) throw new Error(`${label}: give either image or mermaid, not both.`);
  if (slide.mermaid !== undefined) {
    const mermaid = options.mermaid === undefined ? serverMermaidRenderer() : options.mermaid;
    if (mermaid === null) throw new Error(`${label}: this installation cannot draw Mermaid diagrams.`);
    let drawn: Awaited<ReturnType<MermaidRenderer["render"]>>;
    try {
      drawn = await mermaid.render(slide.mermaid);
    } catch (error) {
      throw new Error(`${label}: the mermaid diagram could not be drawn: ${error instanceof Error ? error.message : String(error)}`);
    }
    const bytes = Buffer.from(drawn.svg, "utf8");
    try {
      spec.image = { name: "diagram.svg", bytes, info: readImageInfo(bytes, "diagram.svg"), alt: "Mermaid diagram" };
    } catch (error) {
      if (error instanceof ImageError) throw new Error(`${label}: ${error.message}`);
      throw error;
    }
  } else if (slide.image !== undefined) {
    const image = await readSource(slide.image.path, options, MAX_IMAGE_BYTES, "picture");
    try {
      spec.image = { name: slide.image.path, bytes: image.bytes, info: readImageInfo(image.bytes, slide.image.path), ...(slide.image.alt !== undefined ? { alt: slide.image.alt } : {}) };
    } catch (error) {
      if (error instanceof ImageError) throw new Error(`${label}: ${error.message}`);
      throw error;
    }
  }
  return spec;
}

/** Write a new file, or replace one through a sibling and a rename so a reader never sees half of it. */
async function writeDeck(resolved: string, exists: boolean, bytes: Buffer, destination: string): Promise<void> {
  if (!exists) {
    try {
      await fs.writeFile(resolved, bytes, { flag: "wx" });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EEXIST") throw new Error(`"${destination}" already exists. Pass overwrite: true to replace it, or choose another path.`);
      if (code === "ENOENT") throw new Error(`The folder for "${destination}" does not exist.`);
      throw new Error(`Cannot write "${destination}": ${(error as Error).message}`);
    }
    return;
  }
  const staging = `${resolved}.${randomBytes(6).toString("hex")}.tmp`;
  await fs.writeFile(staging, bytes, { flag: "wx" });
  await fs.rename(staging, resolved).catch(async (error: unknown) => {
    await fs.rm(staging, { force: true });
    throw new Error(`Cannot replace "${destination}": ${(error as Error).message}`);
  });
}

export function createPptxCreateToolDefinition(options: PresentationToolOptions): ToolDefinition {
  return {
    name: "pptx_create",
    label: "Create presentation",
    description: [
      "Create a PowerPoint deck (.pptx) from a template (.potx or .pptx): each slide uses one of the template's layouts, and its title, subtitle, bullets and picture go into that layout's placeholders, so they take the template's fonts, colours and positions.",
      "A slide may instead carry a native table or a native, editable chart (column, bar, line, pie) in the template's colours — one picture, table or chart per slide.",
      "The template's own sample slides are left out. Pictures may be PNG, JPEG, GIF or SVG.",
      templateChoiceSentence("presentation", "template_path", options.defaultTemplate),
      "After creating a deck, call pptx_render on it and look at every slide before you say it is done.",
    ].join(" "),
    promptSnippet: "Create a PowerPoint deck from a template's layouts",
    promptGuidelines: [
      "Before pptx_create, call pptx_layouts on the template and pick each slide's layout by name.",
      "After pptx_create, call pptx_render and fix every slide it reports before calling the deck finished.",
    ],
    parameters: createParameters(options.defaultTemplate),
    async execute(_toolCallId, params) {
      const {
        template_path: templatePath,
        output_path: destination,
        slides,
        overwrite,
      } = params as { template_path?: string; output_path: string; slides: SlideParam[]; overwrite?: boolean };

      if (!/\.pptx$/i.test(destination)) {
        throw new Error(`"${destination}" must end in .pptx: the tool writes a presentation, not a template or a macro-enabled file.`);
      }
      // Destination first: a refusal is knowable before anything is read.
      const resolvedOutput = await assertWritableDestination(destination, { cwd: options.cwd, writableRoot: options.writableRoot });
      const existing = await fs.lstat(resolvedOutput).catch(() => null);
      if (existing !== null && overwrite !== true) {
        throw new Error(`"${destination}" already exists. Pass overwrite: true to replace it, or choose another path.`);
      }
      if (existing !== null && !existing.isFile()) throw new Error(`"${destination}" exists and is not a file.`);

      const template = await readTemplateSource(templatePath, options, options.maxBytes);
      const specs: SlideSpec[] = [];
      for (const [index, slide] of slides.entries()) specs.push(await toSlideSpec(slide, options, `Slide ${index + 1}`));

      let parsed: ReturnType<typeof readTemplate>;
      try {
        parsed = readTemplate(template.bytes);
      } catch (error) {
        // Only the configured default is named here: a named template keeps the answer it
        // has always had, and the built-in one is always usable.
        const named = templatePath !== undefined && templatePath.trim() !== "";
        if (error instanceof PptxBuildError) throw new Error(named ? error.message : `${template.errorLabel}: ${error.message}`);
        throw error;
      }
      let built: Awaited<ReturnType<typeof buildPresentation>>;
      try {
        built = await buildPresentation(parsed, specs, { rasterizeSvg });
      } catch (error) {
        if (error instanceof PptxBuildError) throw new Error(error.message);
        throw error;
      }

      await writeDeck(resolvedOutput, existing !== null, built.bytes, destination);

      const lines = [
        `Wrote ${built.slides.length} slide(s) to \`${destination}\` (${built.bytes.length} bytes), on ${template.label}.`,
        "",
        ...built.slides.map(
          (slide) => `- Slide ${slide.number}: ${slide.layout}${slide.warnings.length > 0 ? ` — ${slide.warnings.join("; ")}` : ""}`,
        ),
        ...(template.builtInNote ? ["", template.builtInNote] : []),
        "",
        `Next: call pptx_render with path "${destination}" and look at every slide.`,
      ];
      return { content: [{ type: "text", text: lines.join("\n") }], details: undefined };
    },
  } as ToolDefinition;
}

/* ── pptx_update ────────────────────────────────────────────────────────────── */

const slideRefSchema = Type.Union([Type.Integer({ minimum: 0 }), Type.String()], {
  description: "A slide by its number in the deck as it is now (1 is the first), or by its title.",
});

const updateEditSchema = Type.Object({
  action: Type.Union([Type.Literal("replace"), Type.Literal("insert_after"), Type.Literal("delete"), Type.Literal("move")], {
    description:
      "replace: rewrite a slide's content on its own layout (or content.layout). insert_after: a new slide after one (0 for the very start). delete: remove a slide. move: put a slide after another (0 for the start).",
  }),
  slide: slideRefSchema,
  after: Type.Optional(Type.Union([Type.Integer({ minimum: 0 }), Type.String()], { description: "For move: the slide it goes after, or 0 for the start." })),
  content: Type.Optional(slideSchema),
});

export function createPptxUpdateToolDefinition(options: PresentationToolOptions): ToolDefinition {
  return {
    name: "pptx_update",
    label: "Update presentation",
    description: [
      "Change an existing PowerPoint deck (.pptx): replace a slide's content, insert a slide after one, delete a slide, or move one — naming slides by number or title as the deck is now.",
      "A replaced or inserted slide is written into the deck's own layouts like pptx_create's slides; every other slide is left exactly as it was.",
      "Writes to output_path; replaces the original only with overwrite: true. The answer lists the changed slides: render those with pptx_render (slides=\"…\").",
    ].join(" "),
    promptSnippet: "Change slides of an existing PowerPoint deck",
    parameters: Type.Object({
      path: Type.String({ description: "The deck to update (.pptx)." }),
      edits: Type.Array(updateEditSchema, { description: "The edits, applied together to the deck as it is now." }),
      output_path: Type.Optional(Type.String({ description: "Where to write the updated deck (.pptx). Required unless overwrite is true." })),
      overwrite: Type.Optional(Type.Boolean({ description: "Write over output_path if it exists — or over the original when output_path is omitted." })),
    }),
    async execute(_toolCallId, params) {
      const p = params as {
        path: string;
        edits: Array<{ action: DeckEdit["action"]; slide: number | string; after?: number | string; content?: SlideParam }>;
        output_path?: string;
        overwrite?: boolean;
      };
      if (p.output_path === undefined && p.overwrite !== true) throw new Error("Give output_path for the updated deck, or overwrite: true to replace the original.");
      const destination = p.output_path ?? p.path;
      if (!/\.pptx$/i.test(destination)) throw new Error(`"${destination}" must end in .pptx.`);
      const resolvedOutput = await assertWritableDestination(destination, { cwd: options.cwd, writableRoot: options.writableRoot });
      const existing = await fs.lstat(resolvedOutput).catch(() => null);
      if (existing !== null && p.overwrite !== true) throw new Error(`"${destination}" already exists. Pass overwrite: true to replace it, or choose another path.`);
      if (existing !== null && !existing.isFile()) throw new Error(`"${destination}" exists and is not a file.`);

      const source = await readSource(p.path, options, options.maxBytes, "presentation");
      const edits: DeckEdit[] = [];
      for (const [index, edit] of p.edits.entries()) {
        const label = `Edit ${index + 1}`;
        if (edit.action === "replace" || edit.action === "insert_after") {
          if (edit.content === undefined) throw new Error(`${label}: ${edit.action} needs content.`);
          edits.push({ action: edit.action, slide: edit.slide, content: await toSlideSpec(edit.content, options, label) });
        } else if (edit.action === "move") {
          if (edit.after === undefined) throw new Error(`${label}: move needs after (a slide, or 0 for the start).`);
          edits.push({ action: "move", slide: edit.slide, after: edit.after });
        } else {
          edits.push({ action: "delete", slide: edit.slide });
        }
      }
      let updated: Awaited<ReturnType<typeof updatePresentation>>;
      try {
        updated = await updatePresentation(source.bytes, edits, { rasterizeSvg });
      } catch (error) {
        if (error instanceof PptxBuildError) throw new Error(`"${p.path}": ${error.message}`);
        throw error;
      }
      await writeDeck(resolvedOutput, existing !== null, updated.bytes, destination);
      const lines = [
        `Wrote \`${destination}\` (${updated.bytes.length} bytes):`,
        ...updated.report.map((line) => `- ${line}`),
        "",
        updated.changed.length === 0
          ? "No slide was written or moved."
          : `Changed slides in the result: ${updated.changed.join(", ")}. Next: call pptx_render with path "${destination}" and slides="${updated.changed.join(",")}".`,
      ];
      return { content: [{ type: "text", text: lines.join("\n") }], details: undefined };
    },
  } as ToolDefinition;
}

/* ── pptx_render ────────────────────────────────────────────────────────────── */

const renderParameters = Type.Object({
  path: Type.String({ description: "The presentation to render (.pptx)." }),
  slides: Type.Optional(
    Type.String({ description: `Slides to return as pictures, e.g. "3" or "2-5,8". Omit for the first ${MAX_RENDERED_SLIDES}.` }),
  ),
  renderer: Type.Optional(
    Type.Union([Type.Literal("auto"), ...RENDERER_NAMES.filter((name) => name !== "word").map((name) => Type.Literal(name))], {
      description: "Which application draws the slides. auto (the default) tries PowerPoint on Windows, then LibreOffice, then ONLYOFFICE.",
    }),
  ),
  pdf_path: Type.Optional(Type.String({ description: "Also save the rendered PDF at this workspace path. The file must not already exist." })),
});

const RENDERER_LABELS: Record<string, string> = { powerpoint: "PowerPoint", libreoffice: "LibreOffice", onlyoffice: "ONLYOFFICE" };

/**
 * What the last render of a deck found, so rendering it again unchanged is free.
 *
 * Watched live: a text-only model rendered one deck 94 times across 53 edits, and the
 * text check came back clean on every single one. It was not chasing a defect — the
 * answer asks the caller to look at the pictures too, and a model that cannot see them
 * can never reach "nothing is wrong", so it edited at a guess and rendered again. The
 * verdict below makes that stop condition reachable; this cache makes the loop cheap
 * rather than a full PowerPoint round trip each time, and says plainly that nothing has
 * changed — which is the signal the model actually needs.
 */
interface LastRender {
  /** Digest of the deck as it was rendered. */
  hash: string;
  /** Slides the pictures covered, so asking for others still renders. */
  pictured: number[];
  renderer: RendererChoice | undefined;
  verdict: string;
}

export function createPptxRenderToolDefinition(options: PresentationToolOptions): ToolDefinition {
  const environment = options.environment ?? defaultEnvironment();
  const lastRender = new Map<string, LastRender>();
  return {
    name: "pptx_render",
    label: "Render presentation",
    description: [
      "Render a PowerPoint deck (.pptx) with an office application — PowerPoint on Windows, otherwise LibreOffice or ONLYOFFICE — and return a picture of each slide,",
      "together with the text that is on a slide but not visible once drawn (overflow, clipping) and text drawn at the edge of the slide.",
      "Use it to check that a deck is readable: look for overflowing or clipped text, overlaps, text too small to read, poor contrast and leftover placeholder text.",
      "pdf_path also saves the rendering as a PDF.",
    ].join(" "),
    promptSnippet: "Render a PowerPoint deck to pictures of its slides, to check it is readable",
    parameters: renderParameters,
    executionMode: "sequential",
    async execute(_toolCallId, params, signal) {
      const {
        path: target,
        slides,
        renderer,
        pdf_path: pdfDestination,
      } = params as { path: string; slides?: string; renderer?: RendererChoice; pdf_path?: string };

      if (pdfDestination !== undefined && !/\.pdf$/i.test(pdfDestination)) throw new Error(`"${pdfDestination}" must end in .pdf.`);
      const resolvedPdf =
        pdfDestination === undefined ? undefined : await assertWritableDestination(pdfDestination, { cwd: options.cwd, writableRoot: options.writableRoot });

      const source = await readSource(target, options, options.maxBytes, "presentation");
      let expected: string[][];
      try {
        expected = readSlideParagraphs(source.bytes);
      } catch (error) {
        if (error instanceof PptxError) throw new Error(`"${target}": ${error.message}`);
        throw error;
      }
      const slideCount = expected.length;
      if (slideCount === 0) throw new Error(`"${target}" has no slides to render.`);
      const wanted = slides !== undefined ? parseSlideRange(slides, slideCount) : Array.from({ length: slideCount }, (_, i) => i + 1);
      const pictured = wanted.slice(0, MAX_RENDERED_SLIDES);

      // Unchanged since the last render, same slides, same renderer, and no PDF to
      // write: there is nothing a second office round trip could find that the first
      // did not. Answer from what it found, and say why there are no fresh pictures.
      const hash = createHash("sha256").update(source.bytes).digest("hex");
      const previous = lastRender.get(source.resolved);
      if (
        previous !== undefined &&
        previous.hash === hash &&
        previous.renderer === renderer &&
        resolvedPdf === undefined &&
        pictured.every((slide) => previous.pictured.includes(slide))
      ) {
        return {
          content: [
            {
              type: "text",
              text: [
                `\`${target}\` has not changed since it was last rendered, so this is that render's verdict, unchanged:`,
                "",
                previous.verdict,
                "",
                "The pictures already sent for it still apply — rendering it again without editing it will keep returning this.",
                "If the text check is clean and you cannot see anything wrong in those pictures, the deck is finished: say so and stop.",
              ].join("\n"),
            },
          ],
          details: undefined,
        };
      }

      let conversion: Awaited<ReturnType<typeof convertPresentationToPdf>>;
      try {
        conversion = await convertPresentationToPdf(
          source.resolved,
          { ...options.render, renderer: renderer ?? options.render.renderer },
          environment,
          signal,
        );
      } catch (error) {
        if (error instanceof RenderError) throw new Error(error.message);
        throw error;
      }

      if (resolvedPdf !== undefined) {
        try {
          await fs.writeFile(resolvedPdf, conversion.pdf, { flag: "wx" });
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === "EEXIST") throw new Error(`"${pdfDestination}" already exists; choose another path for the PDF.`);
          if (code === "ENOENT") throw new Error(`The folder for "${pdfDestination}" does not exist.`);
          throw error;
        }
      }

      const raster = await rasterizePdf(conversion.pdf, pictured, RENDER_WIDTH);
      const pageCount = raster?.pageCount ?? (await countPdfPages(conversion.pdf));
      // Every slide is checked, not only the pictured ones: the text check is cheap.
      const findings = await findUnreadableText(conversion.pdf, expected, wanted);

      const header: string[] = [`Rendered \`${target}\` with ${RENDERER_LABELS[conversion.renderer]}: ${pageCount} page(s) for ${slideCount} slide(s).`];
      if (conversion.skipped.length > 0) {
        header.push(`(${conversion.skipped.map((attempt) => `${RENDERER_LABELS[attempt.renderer]} unavailable: ${attempt.failure}`).join("; ")})`);
      }
      if (conversion.renderer !== "powerpoint") {
        header.push(
          `${RENDERER_LABELS[conversion.renderer]} substitutes fonts this machine lacks, so line breaks can differ a little from PowerPoint's — leave some room rather than filling a box to the edge.`,
        );
      }
      if (pageCount !== slideCount) header.push(`Warning: ${pageCount} page(s) for ${slideCount} slide(s) — the renderer dropped or split slides.`);
      if (resolvedPdf !== undefined) header.push(`Saved the PDF to \`${pdfDestination}\`.`);
      header.push("");
      if (findings.length === 0) {
        header.push(`Text check: every paragraph of ${wanted.length === 1 ? "slide" : "slides"} ${describeList(wanted)} is visible on the rendered page.`);
      } else {
        header.push("Text check — fix these before calling the deck finished:");
        for (const finding of findings) {
          if (finding.missing.length > 0) {
            header.push(
              `- Slide ${finding.slide}: ${finding.missing.length} paragraph(s) not fully visible (overflow or clipping): ${finding.missing
                .slice(0, 4)
                .map((text) => `"${text.length > 60 ? `${text.slice(0, 57)}…` : text}"`)
                .join(", ")}${finding.missing.length > 4 ? ", …" : ""}. Shorten the text, split the slide, or choose a layout with more room.`,
            );
          }
          if (finding.atEdge) header.push(`- Slide ${finding.slide}: text is drawn at the edge of the slide.`);
        }
      }
      header.push("");
      header.push(
        raster === null
          ? "No slide pictures: this installation has no canvas to draw them with (the optional @napi-rs/canvas package is missing). Rely on the text check, or open the PDF."
          : `Look at each picture for: text that overflows or is cut off, overlapping elements, text too small or too low in contrast to read, and leftover placeholder text.` +
              (wanted.length > pictured.length ? ` Pictures cover slides ${describeList(pictured)}; ask for the rest with slides="${wanted[pictured.length]}-${wanted[wanted.length - 1]}".` : ""),
      );
      if (findings.length === 0) {
        // The stop condition has to be one the caller can actually reach. A model with
        // no sight of the pictures cannot declare them clean, and left to infer what to
        // do it edits at a guess and renders again, indefinitely.
        header.push(
          "Nothing in the text check needs fixing. If you cannot see the pictures, or you can and nothing in them is wrong, the deck is finished: say which application rendered it and what you could not check, and stop. Do not render it again unless you change it.",
        );
      }

      const verdict = header.join("\n");
      lastRender.set(source.resolved, { hash, pictured, renderer, verdict });

      const content: Array<{ type: "text"; text: string } | { type: "image"; data: string; mimeType: string }> = [
        { type: "text", text: verdict },
      ];
      for (const image of raster?.images ?? []) {
        content.push({ type: "text", text: `Slide ${image.page}:` });
        content.push({ type: "image", data: image.png.toString("base64"), mimeType: "image/png" });
      }
      return { content, details: undefined };
    },
  } as ToolDefinition;
}

function describeList(numbers: number[]): string {
  if (numbers.length === 0) return "none";
  const contiguous = numbers.every((n, i) => i === 0 || n === numbers[i - 1] + 1);
  return contiguous && numbers.length > 1 ? `${numbers[0]}-${numbers[numbers.length - 1]}` : numbers.join(", ");
}
