/**
 * The posters MCP server: posters the model composes in HTML and CSS, shown in the
 * conversation in an editor where the person retouches them — corrects a text, moves a
 * pictogram, changes a colour — saves, so the model's next change starts from her version,
 * and exports to PDF, Word or PowerPoint.
 *
 * The model never writes editor code: the editor is this extension's view, from
 * @pi-outpost/posters. It writes the poster once (create_poster), reads it back with the
 * person's touch-ups (get_poster), and changes it from the revision it read (update_poster).
 * The guide in the descriptions is the one every host gives.
 *
 * The view saves through `save_poster` with the revision it loaded — a save over a newer
 * revision is refused rather than overwriting it — and keeps the PDF, Word and PowerPoint files
 * it builds through `save_export`. Both are tools only the view can call. They declare no
 * resourceUri: an app-only tool that also named the view left Claude Desktop drawing no
 * view at all for the tool that shows it.
 */
import { createHash } from "node:crypto";
import { getUiCapability, registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { McpServer, type CallToolResult, type ReadResourceResult } from "@modelcontextprotocol/server";
import { z } from "zod";
import { FORMAT_NAMES, MAX_POSTER_BYTES, type PosterFormat } from "@pi-outpost/posters/format";
import { POSTER_GUIDE } from "@pi-outpost/posters/guide";
import { MAX_SEEN_PICTURES, hidePictures, pictureKind, placeFolderPictures, restorePictures, seeablePicture } from "@pi-outpost/posters/markers";
import { LocalPictureStore, type FolderPicture } from "./pictures.ts";
import { PosterRefusal, authorName, type LocalPosterStore, type PosterRevision } from "./store.ts";

export const SERVER_NAME = "pi-outpost-posters";

/** The view's URI, named after its content: Claude Desktop keeps a view by its URI. */
export function viewUriFor(html: string): string {
  return `ui://pi-outpost/poster-${createHash("sha256").update(html).digest("hex").slice(0, 12)}.html`;
}

/** What the view receives from show_poster, as structured content. */
export interface ShownPoster {
  id: string;
  title: string;
  revision: number;
  html: string;
  css: string;
  format: PosterFormat;
  file: string;
  folder: string;
  /** The text the model reads, repeated: Claude Code gives the model the structured content instead. */
  summary: string;
  /**
   * How many pictures `html` and `css` show as markers. Claude Code hands the model the
   * structured content, so it carries no picture data; the view asks for the pictures with
   * the app-only `poster_pictures` and puts them back before opening the editor.
   */
  pictures: number;
}

/** What the view receives from show_pictures: the card of the picture folder, not a poster. */
export interface ShownPictures {
  card: "pictures";
  folder: string;
  pictures: FolderPicture[];
  summary: string;
}

/**
 * What only this host can say, after the shared guide: the person's pictures reach a poster
 * through the folder (AttachedPicturesAreAnswered, AFinishedPosterCanBeDecorated).
 */
export const PICTURE_FOLDER_GUIDE = `The user's own pictures, in this extension:
- A picture attached to the conversation does not reach this extension. When the user wants their pictures in a poster, call list_pictures; if they are not there, call show_pictures and tell the user in one sentence that attached pictures cannot be passed on, and to drop them on the card. Then wait for them. Do this rather than laying out empty frames, unless they ask for frames.
- Place a picture yourself by its marker from list_pictures, copied exactly: <img src="folder-picture:Red%20rose.png" alt="red rose">, or url("folder-picture:Red%20rose.png") in the stylesheet.
- A picture repeated as decoration (a border, a pattern): one stylesheet rule per picture with it as background-image, background-size: contain and no-repeat, and as many empty elements of that class as needed. The picture is then stored once. Repeating <img> stores it each time: only for a picture of a few kB, since a poster may hold 8 MB in all.
- On a poster already made, keep the user's touch-ups, make room for a border by making the content slightly smaller, and never lay a picture over a text.`;

/** Above this, a file the view hands over is not an export of one poster. */
const MAX_EXPORT_BYTES = 40_000_000;

/**
 * The poster's pictures as image blocks the model looks at, each announced by its marker
 * (poster-elements, TheModelCanLookAtThePictures). A picture in another form (an SVG pattern
 * in the stylesheet) is named, not shown.
 */
function seenPictures(pictures: readonly string[]): CallToolResult["content"] {
  const blocks: CallToolResult["content"] = [];
  pictures.slice(0, MAX_SEEN_PICTURES).forEach((picture, index) => {
    const seeable = seeablePicture(picture);
    if (!seeable) {
      blocks.push({ type: "text", text: `poster-picture:${index + 1} is not a photo or drawing to look at (${pictureKind(picture)}).` });
      return;
    }
    blocks.push({ type: "text", text: `poster-picture:${index + 1}:` }, { type: "image", ...seeable });
  });
  if (pictures.length > MAX_SEEN_PICTURES) blocks.push({ type: "text", text: `${pictures.length - MAX_SEEN_PICTURES} more pictures are not shown here.` });
  return blocks;
}

function text(value: unknown): CallToolResult {
  return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 1) }] };
}

function refusal(error: unknown): CallToolResult {
  if (error instanceof PosterRefusal) return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: error.message, ...error.details }, null, 1) }] };
  throw error;
}

function answer(revision: PosterRevision) {
  return {
    id: revision.id,
    title: revision.title,
    revision: revision.revision,
    current_revision: revision.current,
    format: revision.format,
    file: revision.file,
    last_changed_by: authorName(revision.by),
  };
}

export interface ServerOptions {
  store: LocalPosterStore;
  viewHtml: string;
  /** The picture folder; the one inside the posters folder when omitted. */
  pictures?: LocalPictureStore;
  version?: string;
  /** Diagnostics: the tools the host calls and the view fetches, which Claude Desktop's logs do not show. */
  log?: (line: string) => void;
}

export function createPosterServer(options: ServerOptions): McpServer {
  const { store } = options;
  const pictures = options.pictures ?? new LocalPictureStore(store.root);
  const log = options.log;
  const server = new McpServer({ name: SERVER_NAME, version: options.version ?? "0.0.0" });
  const VIEW_URI = viewUriFor(options.viewHtml);
  if (log) {
    server.server.oninitialized = () => {
      const client = server.server.getClientVersion();
      const ui = getUiCapability(server.server.getClientCapabilities());
      log(`initialized by ${client?.name ?? "?"} ${client?.version ?? ""}; MCP Apps: ${ui ? JSON.stringify(ui) : "NOT declared"}`);
    };
  }
  const called = (name: string) => log?.(`tools/call ${name}`);
  const id = z.string().describe("The poster's id, from create_poster or list_posters.");
  const content = {
    html: z.string().describe("The poster's markup: the content of one page, without <html>, <head> or <body>."),
    css: z.string().describe("The poster's stylesheet."),
    format: z.enum(FORMAT_NAMES).describe("The paper format, or slide-16:9 for a poster to project."),
  };

  /** The markup and stylesheet with the folder's pictures in place; repeated until too large, the refusal says the way round. */
  const placed = async (html: string, css: string) => {
    const content = await placeFolderPictures(html, css, (name) => pictures.embedded(name));
    const markers = html.match(/folder-picture:[^"'()\s]+/g) ?? [];
    if (Buffer.byteLength(content.html) + Buffer.byteLength(content.css) > MAX_POSTER_BYTES && new Set(markers).size < markers.length) {
      throw new PosterRefusal(
        "this poster is too large: each repeated <img> stores its picture again. Draw a repeated picture by one stylesheet rule instead, with its marker in background-image, on as many empty elements of that class as needed: it is then stored once.",
        { limit: MAX_POSTER_BYTES },
      );
    }
    return content;
  };

  server.registerTool(
    "list_posters",
    { title: "List the user's posters", description: "Lists the posters in the user's folder: id, title, revision, file. A .poster.html file the user put in the folder is listed too: open it by its id, never copy it through create_poster.", annotations: { readOnlyHint: true } },
    async () => {
      called("list_posters");
      return text({ folder: store.root, posters: await store.list() });
    },
  );

  server.registerTool(
    "create_poster",
    {
      title: "Create a poster",
      description: `Creates a poster, a worksheet, a slide or any one-page visual, as a printable page in the user's folder. Then call show_poster so the user sees it and can retouch it.\n\n${POSTER_GUIDE}\n\n${PICTURE_FOLDER_GUIDE}`,
      inputSchema: z.object({ title: z.string().describe("The poster's title; it names the file."), ...content }),
    },
    async ({ title, html, css, format }) => {
      called("create_poster");
      try {
        // A new poster has no pictures of its own: a poster-picture marker in it names none, and is refused.
        const own = restorePictures(html, css, []);
        return text(answer(await store.create(title, { ...(await placed(own.html, own.css)), format })));
      } catch (error) {
        return refusal(error);
      }
    },
  );

  server.registerTool(
    "get_poster",
    {
      title: "Read a poster",
      description:
        "Reads a poster's markup and stylesheet as they are now, with the user's touch-ups made in the editor. Always read it before changing it: the user may have edited it since you wrote it, and your change must keep their edits. Each picture the user put in shows as a marker, poster-picture:N, listed at the top of the markup: keep each marker as it is to keep its picture. The marker and its frame's name do not tell you what a picture shows: set see_pictures to look at them before describing, captioning or moving a picture.",
      inputSchema: z.object({
        id,
        revision: z.number().int().optional().describe("An earlier revision; the latest when omitted."),
        see_pictures: z.boolean().optional().describe(`Also return the pictures the user put in, as images to look at, each after its marker (at most ${MAX_SEEN_PICTURES}).`),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ id: posterId, revision, see_pictures: see }) => {
      called("get_poster");
      try {
        const found = await store.get(posterId, revision);
        const hidden = hidePictures(found.html, found.css);
        const result = text({ ...answer(found), html: hidden.html, css: hidden.css });
        if (see) result.content.push(...seenPictures(hidden.pictures));
        return result;
      } catch (error) {
        return refusal(error);
      }
    },
  );

  server.registerTool(
    "update_poster",
    {
      title: "Change a poster",
      description: `Replaces a poster's markup and stylesheet with a new version made from the revision you read. Start from get_poster's html and css and keep everything the user changed there (texts, colours, positions, and every poster-picture marker, which stands for a picture the user put in) unless they asked otherwise. Then call show_poster.\n\n${POSTER_GUIDE}\n\n${PICTURE_FOLDER_GUIDE}`,
      inputSchema: z.object({
        id,
        base_revision: z.number().int().describe("The revision you read with get_poster."),
        title: z.string().optional().describe("A new title for the poster, when the user wants it renamed: its file is renamed after it. Omit to keep the title."),
        ...content,
      }),
    },
    async ({ id: posterId, base_revision: base, title, html, css, format }) => {
      called("update_poster");
      try {
        // The markers the model read stand for the pictures of the revision it read.
        const read = await store.get(posterId, base);
        const restored = restorePictures(html, css, hidePictures(read.html, read.css).pictures);
        return text(answer(await store.revise(posterId, base, { ...(await placed(restored.html, restored.css)), format }, "model", title)));
      } catch (error) {
        return refusal(error);
      }
    },
  );

  registerAppTool(
    server,
    "show_poster",
    {
      title: "Show a poster to the user",
      description: "Shows a poster in the conversation, in an editor where the user can correct texts, move pictograms, change colours, save, and export it to PDF or Word (to print) or PowerPoint (to show).",
      inputSchema: z.object({ id }),
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    async ({ id: posterId }): Promise<CallToolResult> => {
      called("show_poster");
      try {
        const current = await store.get(posterId);
        const summary = `Shown to the user in the poster editor: "${current.title}" (${posterId}), revision ${current.revision}, ${current.format}. You do not see it. If the user retouches it and saves, get_poster returns their version.`;
        const hidden = hidePictures(current.html, current.css);
        const shown: ShownPoster = { id: posterId, title: current.title, revision: current.revision, html: hidden.html, css: hidden.css, format: current.format, file: current.file, folder: store.root, summary, pictures: hidden.pictures.length };
        return { content: [{ type: "text", text: summary }], structuredContent: shown as unknown as Record<string, unknown> };
      } catch (error) {
        return refusal(error);
      }
    },
  );

  server.registerTool(
    "list_pictures",
    {
      title: "List the user's pictures",
      description:
        "Lists the pictures in the user's picture folder, shared by all their posters, each with the marker that places it in a poster. A name does not tell you what a picture shows: name in see those to look at, before choosing or placing them. When a picture the user speaks of is not there, call show_pictures so they can add it.",
      inputSchema: z.object({ see: z.array(z.string()).optional().describe(`Names of pictures to return as images to look at (at most ${MAX_SEEN_PICTURES} per call).`) }),
      annotations: { readOnlyHint: true },
    },
    async ({ see = [] }) => {
      called("list_pictures");
      try {
        const listed = await pictures.list();
        const result = text({ folder: pictures.folder, pictures: listed.map(({ name, marker, bytes }) => ({ name, marker, kB: Math.max(1, Math.round(bytes / 1000)) })), ...(listed.length ? {} : { note: "The folder is empty: call show_pictures so the user can add pictures." }) });
        const asked = [...new Set(see)];
        const looked = asked.slice(0, MAX_SEEN_PICTURES);
        const previews = await pictures.previews(looked, true);
        for (const name of looked) {
          const seeable = previews[name] === undefined ? undefined : seeablePicture(previews[name]);
          const marker = listed.find((picture) => picture.name.normalize("NFC") === name.normalize("NFC"))?.marker;
          // A name guessed: said beside the list, which holds the right ones.
          if (marker === undefined) {
            result.content.push({ type: "text", text: `No picture "${name}" in the folder.` });
            continue;
          }
          if (seeable) result.content.push({ type: "text", text: `${marker}:` }, { type: "image", ...seeable });
          else result.content.push({ type: "text", text: `${marker} is too large to look at until show_pictures has prepared it.` });
        }
        if (asked.length > looked.length) result.content.push({ type: "text", text: `Not shown, ask again for them: ${asked.slice(MAX_SEEN_PICTURES).join(", ")}.` });
        return result;
      } catch (error) {
        return refusal(error);
      }
    },
  );

  registerAppTool(
    server,
    "show_pictures",
    {
      title: "Show the user their pictures",
      description:
        "Shows a card in the conversation with the pictures of the user's picture folder, where they can drop pictures to add them, several at once, and remove some. It needs no poster. Call it when the user wants pictures of their own in a poster and they are not in list_pictures, when they want to add or remove pictures, or when a picture is too large to place: the card prepares a smaller copy by itself. Only the user can add or remove pictures.",
      inputSchema: z.object({}),
      _meta: { ui: { resourceUri: VIEW_URI } },
    },
    async (): Promise<CallToolResult> => {
      called("show_pictures");
      try {
        const listed = await pictures.list();
        pictures.cardShown();
        const summary = `The picture card is shown to the user, with ${listed.length === 0 ? "no picture yet" : `${listed.length} picture${listed.length === 1 ? "" : "s"}`}. They add pictures by dropping them on it: tell them so, and wait. Then list_pictures names what they added.`;
        const shown: ShownPictures = { card: "pictures", folder: pictures.folder, pictures: listed, summary };
        return { content: [{ type: "text", text: summary }], structuredContent: shown as unknown as Record<string, unknown> };
      } catch (error) {
        return refusal(error);
      }
    },
  );

  const appOnly = { _meta: { ui: { visibility: ["app" as const] } } };
  /** A tool of the picture card: its answer goes to the view, as structured content. */
  const cardTool = async (name: string, work: () => Promise<Record<string, unknown>>): Promise<CallToolResult> => {
    called(name);
    try {
      return { ...text("Done."), structuredContent: await work() };
    } catch (error) {
      return refusal(error);
    }
  };
  const name = z.string();
  const version = z.string();

  server.registerTool(
    "folder_pictures",
    { title: "List the pictures for the card", description: "Called by the picture card. Not for the model.", inputSchema: z.object({ previews_of: z.array(name).optional() }), ...appOnly },
    async ({ previews_of: names }) => cardTool("folder_pictures", async () => (names ? { previews: await pictures.previews(names, true) } : { folder: pictures.folder, pictures: await pictures.list() })),
  );
  server.registerTool(
    "read_folder_picture",
    { title: "Hand the card part of a picture", description: "Called by the picture card. Not for the model.", inputSchema: z.object({ name, version, offset: z.number().int().min(0) }), ...appOnly },
    async ({ name: file, version: seen, offset }) => cardTool("read_folder_picture", () => pictures.part(file, seen, offset)),
  );
  server.registerTool(
    "add_folder_picture",
    { title: "Keep a picture the user added", description: "Called by the picture card when the user adds a picture. Not for the model.", inputSchema: z.object({ name, page: z.string(), preview: z.string() }), ...appOnly },
    async ({ name: file, page, preview }) => cardTool("add_folder_picture", async () => ({ name: await pictures.add(file, page, preview) })),
  );
  server.registerTool(
    "keep_picture_copies",
    { title: "Keep the smaller copies of a picture", description: "Called by the picture card with the copies it prepared. Not for the model.", inputSchema: z.object({ name, version, preview: z.string(), page: z.string().optional() }), ...appOnly },
    async ({ name: file, version: seen, preview, page }) =>
      cardTool("keep_picture_copies", async () => {
        await pictures.keepCopies(file, seen, preview, page);
        return {};
      }),
  );
  server.registerTool(
    "remove_folder_pictures",
    { title: "Remove pictures the user chose", description: "Called by the picture card when the user has confirmed. Not for the model.", inputSchema: z.object({ pictures: z.array(z.object({ name, version })) }), ...appOnly },
    async ({ pictures: chosen }) => cardTool("remove_folder_pictures", async () => ({ ...(await pictures.remove(chosen)) })),
  );

  server.registerTool(
    "save_poster",
    {
      title: "Save the user's touch-ups",
      description: "Called by the poster editor when the user saves. Not for the model.",
      inputSchema: z.object({ id, base_revision: z.number().int(), html: z.string(), css: z.string() }),
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ id: posterId, base_revision: base, html, css }): Promise<CallToolResult> => {
      called("save_poster");
      try {
        const current = await store.get(posterId);
        const saved = await store.revise(posterId, base, { html, css, format: current.format }, "user");
        return { ...text(`Saved as revision ${saved.revision}.`), structuredContent: { revision: saved.revision, file: saved.file } };
      } catch (error) {
        return refusal(error);
      }
    },
  );

  server.registerTool(
    "poster_pictures",
    {
      title: "Hand the editor a poster's pictures",
      description: "Called by the poster editor to put back the pictures show_poster sent as markers. Not for the model.",
      inputSchema: z.object({ id, revision: z.number().int() }),
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ id: posterId, revision }): Promise<CallToolResult> => {
      called("poster_pictures");
      try {
        const found = await store.get(posterId, revision);
        const { pictures } = hidePictures(found.html, found.css);
        return { ...text(`${pictures.length} pictures.`), structuredContent: { pictures } };
      } catch (error) {
        return refusal(error);
      }
    },
  );

  server.registerTool(
    "save_export",
    {
      title: "Keep an exported PDF, Word or PowerPoint file",
      description: "Called by the poster editor with the PDF, Word or PowerPoint file it built, to keep it beside the poster. Not for the model.",
      inputSchema: z.object({ id, kind: z.enum(["pdf", "docx", "pptx"]), bytes: z.string().describe("The file, base64.") }),
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ id: posterId, kind, bytes }): Promise<CallToolResult> => {
      called("save_export");
      try {
        const file = Buffer.from(bytes, "base64");
        // A PDF says so in its first bytes, the two others are zip packages: anything else is not an export.
        if (file.length < 4 || file.length > MAX_EXPORT_BYTES || file.readUInt32LE(0) !== (kind === "pdf" ? 0x46445025 : 0x04034b50)) throw new PosterRefusal(`this is not a ${kind === "pdf" ? "PDF" : "Word or PowerPoint"} file of a usable size`);
        const saved = await store.saveExport(posterId, kind, file);
        return { ...text(`Saved as "${saved}" in ${store.root}.`), structuredContent: { file: saved, folder: store.root } };
      } catch (error) {
        return refusal(error);
      }
    },
  );

  registerAppResource(server, "Poster editor", VIEW_URI, { mimeType: RESOURCE_MIME_TYPE, description: "The editor a shown poster is retouched in." }, async (): Promise<ReadResourceResult> => {
    log?.(`resources/read ${VIEW_URI} (${options.viewHtml.length} characters)`);
    // No CSP domains: the page is one self-contained file and fetches nothing.
    return { contents: [{ uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: options.viewHtml }] };
  });

  return server;
}
