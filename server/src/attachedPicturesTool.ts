/**
 * The tool that turns pictures the person attached to the conversation into files of the
 * project (attached-pictures).
 *
 * An image within the attachment limit reaches the model as bytes, with no copy in the project
 * and no name: the agent sees it and has nothing to point a poster's frame at. The bytes are in
 * the session, in the person's own messages, so they are read back from there when, and only
 * when, a request needs a file — a pasted screenshot goes on leaving the project as it was.
 *
 * Pictures are numbered along the active branch, oldest first: a later message never changes a
 * number already given, and a compaction, which only takes messages out of the model's context,
 * changes nothing.
 *
 * SECURITY: `scopeToRoot` confines an argument named `path` at the top level and nothing else, so
 * each destination in `save` is checked here with `assertWritableDestination`, and written with
 * "wx": no file is ever replaced.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { Type } from "typebox";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { readImageInfo } from "@pi-outpost/office/imageInfo.ts";
import { assertWritableDestination } from "./extractionOutput.ts";

export const ATTACHED_PICTURES_TOOL = "attached_pictures";

/** As many as `poster_pictures` shows in one answer. */
const MAX_SHOWN = 8;
/** Enough of a message to tell it from another. */
const EXCERPT_CHARS = 80;

export interface AttachedPicturesToolOptions {
  /** Destinations are resolved against this. */
  cwd: string;
  /** Zone a destination must land in; `null` in a read-only sandbox. */
  writableRoot: string | null;
}

type PictureType = "PNG" | "JPEG" | "GIF" | "WebP" | "SVG";
const EXTENSIONS: Record<PictureType, readonly string[]> = {
  PNG: [".png"],
  JPEG: [".jpg", ".jpeg"],
  GIF: [".gif"],
  WebP: [".webp"],
  SVG: [".svg"],
};

interface AttachedPicture {
  number: number;
  data: string;
  mimeType: string;
  /** The message it came with: its place among those holding pictures, and its first words. */
  message: number;
  words: string;
}

const parameters = Type.Object({
  save: Type.Optional(
    Type.Array(
      Type.Object({
        picture: Type.Integer({ minimum: 1, description: "The picture's number in the list." }),
        path: Type.String({ description: "New file to write, relative to the workspace root or absolute, with the picture's own extension. Missing folders are created; an existing file is never replaced." }),
      }),
      { minItems: 1, description: "The pictures to write as files of the project." },
    ),
  ),
  show: Type.Optional(Type.Array(Type.Integer({ minimum: 1 }), { minItems: 1, description: `Numbers of pictures to look at again, up to ${MAX_SHOWN} at a time.` })),
});

const DESCRIPTION = [
  "List the pictures (images, photos, screenshots) the user attached to this conversation, and save the ones you choose as files of the project.",
  "A picture the user attaches is shown to you but is no file: to put it in a poster or a document, save it here first, then name the file.",
  "With no argument it lists them, numbered from the oldest; save writes the pictures named, exactly as attached; show returns them again when you no longer see them.",
].join(" ");

type Block = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
const answer = (content: Block[], isError = false) => ({ content, details: undefined, ...(isError ? { isError: true } : {}) });
const say = (text: string, isError = false) => answer([{ type: "text", text }], isError);

/** The branch of the calling session; undefined from a sub-agent, whose context has none. */
function branchOf(ctx: unknown): unknown[] | undefined {
  const manager = (ctx as { sessionManager?: { getBranch?: () => unknown[] } } | undefined)?.sessionManager;
  return typeof manager?.getBranch === "function" ? manager.getBranch() : undefined;
}

/** Every picture in the person's messages along `branch`, in the order attached. */
function attachedPictures(branch: unknown[]): AttachedPicture[] {
  const pictures: AttachedPicture[] = [];
  let message = 0;
  for (const entry of branch as Array<{ type?: string; message?: { role?: string; content?: unknown } }>) {
    if (entry.type !== "message" || entry.message?.role !== "user" || !Array.isArray(entry.message.content)) continue;
    const blocks = entry.message.content as Array<{ type?: string; text?: string; data?: string; mimeType?: string }>;
    const images = blocks.filter((block) => block.type === "image" && typeof block.data === "string");
    if (images.length === 0) continue;
    message += 1;
    const text = blocks.flatMap((block) => (block.type === "text" && block.text ? [block.text] : [])).join(" ").replace(/\s+/g, " ").trim();
    const letters = [...text];
    const words = letters.length > EXCERPT_CHARS ? `${letters.slice(0, EXCERPT_CHARS).join("")}…` : text;
    for (const image of images) pictures.push({ number: pictures.length + 1, data: image.data!, mimeType: image.mimeType ?? "", message, words });
  }
  return pictures;
}

/** The size a WebP file declares, from the first chunk of each of its three forms. */
function webpSize(bytes: Buffer): { width: number; height: number } | undefined {
  if (bytes.length < 30) return undefined;
  switch (bytes.toString("latin1", 12, 16)) {
    case "VP8X":
      return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
    case "VP8L": {
      const bits = bytes.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case "VP8 ":
      return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    default:
      return undefined;
  }
}

const TYPES = { png: "PNG", jpeg: "JPEG", gif: "GIF", svg: "SVG" } as const;

/** What the bytes are, whatever type they were declared as; or why they cannot be saved. */
function describe(picture: AttachedPicture, bytes: Buffer): { type: PictureType; size: string } | { refusal: string } {
  if (bytes.length >= 16 && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") {
    const size = webpSize(bytes);
    return size ? { type: "WebP", size: `${size.width} x ${size.height}` } : { refusal: "it is a damaged WebP" };
  }
  try {
    const { kind, width, height } = readImageInfo(bytes, `picture ${picture.number}`);
    return { type: TYPES[kind], size: `${Math.round(width)} x ${Math.round(height)}` };
  } catch (error) {
    const known = /^(?:\x89PNG|GIF8|\xff\xd8)/.test(bytes.toString("latin1", 0, 4)) || /<svg[\s>/]/i.test(bytes.toString("utf8", 0, 4096));
    return { refusal: known ? (error as Error).message : `only PNG, JPEG, GIF, WebP and SVG pictures can be saved, and it is none of them (attached as ${picture.mimeType || "an unknown type"})` };
  }
}

function list(pictures: AttachedPicture[]): string {
  const lines = [`The user attached ${pictures.length} picture${pictures.length === 1 ? "" : "s"} to this conversation, oldest first:`];
  let message = 0;
  for (const picture of pictures) {
    if (picture.message !== message) {
      message = picture.message;
      lines.push(picture.words ? `With the message "${picture.words}":` : "With a message without text:");
    }
    const what = describe(picture, Buffer.from(picture.data, "base64"));
    lines.push(`- ${picture.number}: ${"refusal" in what ? `cannot be saved: ${what.refusal}` : `${what.type}, ${what.size}`}`);
  }
  lines.push("Within a message they are in the order you see them. To use one as a file, call attached_pictures with save.");
  return lines.join("\n");
}

async function savePicture(picture: AttachedPicture, target: string, options: AttachedPicturesToolOptions): Promise<string> {
  const bytes = Buffer.from(picture.data, "base64");
  const what = describe(picture, bytes);
  if ("refusal" in what) throw new Error(what.refusal);
  const extensions = EXTENSIONS[what.type];
  if (!extensions.includes(path.extname(target).toLowerCase())) throw new Error(`it is a ${what.type}: give "${target}" the extension ${extensions[0]}`);
  const zone = { ...options, instead: "Choose a path inside that zone." };
  await fs.mkdir(path.dirname(await assertWritableDestination(target, zone)), { recursive: true });
  // Resolved again now that its folder exists.
  const resolved = await assertWritableDestination(target, zone);
  try {
    await fs.writeFile(resolved, bytes, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error(`"${target}" already exists and is kept as it is: choose another name`);
    throw error;
  }
  return `written to ${target} (${what.type}, ${what.size})`;
}

export function createAttachedPicturesToolDefinition(options: AttachedPicturesToolOptions): ToolDefinition {
  return {
    name: ATTACHED_PICTURES_TOOL,
    label: "Attached pictures",
    description: DESCRIPTION,
    promptSnippet: "Save pictures the user attached to the conversation as project files",
    promptGuidelines: [
      "When a request needs a picture the user attached as a file (to place it in a poster or a document), save it with attached_pictures. Never save attached pictures otherwise: a picture sent to be looked at or asked about needs no file.",
    ],
    parameters,
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const { save, show } = params as { save?: { picture: number; path: string }[]; show?: number[] };
      const branch = branchOf(ctx);
      if (branch === undefined) return say("The attached pictures belong to the main conversation, which a sub-agent cannot read: have the main agent save them, and work from the files. Nothing was written.", true);
      const pictures = attachedPictures(branch);
      if (pictures.length === 0) {
        return say("The user attached no picture to this conversation. A larger one, or a file of the project, is given as a path in their message.", save !== undefined || show !== undefined);
      }
      if (save === undefined && show === undefined) return say(list(pictures));
      const unknown = (number: number) => `there is no picture ${number} (they go from 1 to ${pictures.length})`;
      const content: Block[] = [];
      let written = 0;
      if (save !== undefined) {
        const lines: string[] = [];
        if (options.writableRoot === null) lines.push("This project is read-only: no picture can be saved in it. Nothing was written.");
        else {
          for (const wanted of save) {
            const picture = pictures[wanted.picture - 1];
            try {
              if (picture === undefined) throw new Error(unknown(wanted.picture));
              lines.push(`Picture ${wanted.picture}: ${await savePicture(picture, wanted.path, options)}.`);
              written += 1;
            } catch (error) {
              lines.push(`Picture ${wanted.picture}: not written: ${(error as Error).message.replace(/\.$/, "")}.`);
            }
          }
        }
        content.push({ type: "text", text: lines.join("\n") });
      }
      let shown = 0;
      if (show !== undefined) {
        const model = (ctx as { model?: { id: string; input: string[] } } | undefined)?.model;
        if (model && !model.input.includes("image")) {
          content.push({ type: "text", text: `The model in use (${model.id}) does not take images, so none is shown. Do not guess what they show; ask the user.` });
        } else {
          for (const number of show.slice(0, MAX_SHOWN)) {
            const picture = pictures[number - 1];
            if (picture === undefined) {
              content.push({ type: "text", text: `Picture ${number}: ${unknown(number)}.` });
              continue;
            }
            content.push({ type: "text", text: `Picture ${number}:` }, { type: "image", data: picture.data, mimeType: picture.mimeType });
            shown += 1;
          }
          if (show.length > MAX_SHOWN) content.push({ type: "text", text: `${show.length - MAX_SHOWN} more not shown: ask for them in another call.` });
        }
      }
      return answer(content, written === 0 && shown === 0);
    },
  };
}
