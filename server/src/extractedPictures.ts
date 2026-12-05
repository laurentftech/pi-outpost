/**
 * The pictures an extraction found: how they are named in the text, and what it
 * costs to hand their bytes to the model.
 *
 * Every extractor here used to drop pictures without a trace. The description said
 * so, but a caller summarising a report could not know it had missed the chart the
 * report was written around — a silence the reader has no way to detect. So a
 * picture is always *named* where it sits, and that is free; its bytes travel only
 * when asked for, and that is not.
 *
 * BUDGET — the reason this module exists rather than a few lines in each tool.
 * Extraction is predictable today: its cost follows a document's text, and callers
 * rely on that. Image bytes do not follow anything — one 300 dpi scan is megabytes.
 * Three ceilings keep an innocuous call from exploding, and every one of them is
 * *stated* when it bites. Silent truncation is the failure the extraction tools
 * already work to avoid for text; pictures get the same treatment.
 */

import { Type } from "typebox";
import type { CanvasModule } from "./canvas.ts";

/** A picture an extractor found, before any decision about returning its bytes. */
/**
 * A picture whose bytes are read again from the package when, and only if, they are asked
 * for — then kept. Extraction looks at every picture for its marker, and a document with
 * hundreds of them would otherwise hold them all in memory for an answer that returns none.
 * The package must still be readable when the bytes are first asked for.
 */
export function withLazyBytes<T extends Omit<FoundPicture, "bytes">>(picture: T, load: () => Buffer | null): T & { bytes?: Buffer } {
  let loaded: Buffer | null | undefined;
  return Object.defineProperty(picture, "bytes", {
    enumerable: true,
    get: () => (loaded === undefined ? (loaded = load()) : loaded) ?? undefined,
  }) as T & { bytes?: Buffer };
}

export interface FoundPicture {
  /** 1-based position in document order. This is the identifier a caller names. */
  number: number;
  /** As the reader should see it: "PNG", "JPEG", "SVG", "EMF". */
  format: string;
  /** Pixel dimensions, when the format states them. */
  width?: number;
  height?: number;
  /** The document's own alternative text, when it declares one. */
  alt?: string;
  /** The bytes to return, already in a form the model can be shown. */
  bytes?: Buffer;
  /** Media type of `bytes`, e.g. "image/png". */
  mimeType?: string;
  /**
   * Why the bytes cannot travel. Set for a format nothing here can turn into an
   * image, a part that is missing, or a stream that would not decode. A picture
   * with this set is still marked — the whole point is that nothing is passed over
   * in silence, whatever the reason.
   */
  unavailable?: string;
}

/**
 * Called when a reader meets a picture, to get the marker that stands in its place.
 *
 * The marker names the picture's format and pixel dimensions, which only its bytes
 * can say — so the caller resolves the relationship and reads the part, and the
 * parser stays a parser. Returning `""` leaves the picture unmarked, for a reference
 * that turns out not to be a picture at all.
 */
export type PictureMarker = (reference: { relationshipId: string; alt?: string; name?: string }) => string;

/** At most this many pictures in one answer, matching the page cap on rendering. */
export const MAX_PICTURES_PER_CALL = 8;
/** At most this many bytes of pictures in one answer. */
export const MAX_PICTURE_BYTES_PER_CALL = 4 * 1024 * 1024;
/**
 * A single picture above this is not returned by `"all"`, only when named.
 *
 * Measured on the encoded bytes, not a decoded bitmap: a photograph that would be
 * 18 MB as raw RGB passes comfortably once encoded, while a full-page scan of text
 * stays a lossless PNG and may genuinely exceed this — correctly, and it remains
 * reachable on its own. Without this ceiling one such scan eats the call budget and
 * starves every picture after it.
 */
export const MAX_ONE_PICTURE_BYTES = 2 * 1024 * 1024;
/** Past this many pictures the markers give way to a count, so text stays readable. */
export const MAX_MARKERS = 24;

/** What the caller asked for: nothing, everything within budget, or these pictures. */
export type PictureRequest = "none" | "all" | string[];

/**
 * The marker written where a picture sits.
 *
 * Deliberately not markdown image syntax. `![alt](picture-3)` would put a token
 * where a path belongs, and `docx_create` resolves a markdown image's source as a
 * real file: a round trip through it would look for a file named `picture-3`, fail
 * to find it, and — by that tool's own rule — leave the picture out and write the
 * alt text instead. The picture would vanish silently, which is the defect this
 * module exists to remove. A bracketed line fails loudly: it stays as text.
 */
export function pictureMarker(picture: FoundPicture): string {
  const parts = [picture.format];
  if (picture.width !== undefined && picture.height !== undefined) {
    parts.push(`${picture.width}×${picture.height}`);
  }
  let marker = `[picture ${picture.number}: ${parts.join(" ")}`;
  if (picture.alt !== undefined && picture.alt.trim() !== "") marker += ` — "${cleanAlt(picture.alt)}"`;
  if (picture.unavailable !== undefined) marker += `; ${picture.unavailable}`;
  return `${marker}]`;
}

/**
 * Alt text reduced to one line that cannot break the marker.
 *
 * A `]` inside would end the marker early and leave the rest as loose prose, and a
 * newline would split it across blocks. Capped too: alt text is occasionally a
 * paragraph, and a marker is a label.
 */
function cleanAlt(alt: string): string {
  const flat = alt.replace(/[\r\n\t]+/g, " ").replace(/[[\]]/g, "").replace(/"/g, "'").replace(/\s+/g, " ").trim();
  return flat.length > 120 ? `${flat.slice(0, 119).trimEnd()}…` : flat;
}

/**
 * The markers for a set of pictures, collapsing to a count past `MAX_MARKERS`.
 *
 * A deck of two hundred screenshots would otherwise turn the text into a wall of
 * labels, and the default path — markers and no bytes — is the one every existing
 * caller is already on.
 */
export function pictureMarkers(pictures: FoundPicture[]): string[] {
  if (pictures.length <= MAX_MARKERS) return pictures.map(pictureMarker);
  const shown = pictures.slice(0, MAX_MARKERS).map(pictureMarker);
  const rest = pictures.length - MAX_MARKERS;
  shown.push(`[and ${rest} further picture${rest === 1 ? "" : "s"}, numbered ${MAX_MARKERS + 1}–${pictures.length}]`);
  return shown;
}

/**
 * A caller's identifier, as a picture number.
 *
 * Lenient on purpose: the marker reads `picture 3`, and a caller may pass that,
 * `picture-3`, or `3`. Refusing a reasonable spelling of a number it just read back
 * would be a puzzle, not a safeguard.
 */
export function pictureNumberOf(identifier: string): number | undefined {
  const match = /^\s*(?:picture[\s-]*)?(\d+)\s*$/i.exec(identifier);
  if (match === null) return undefined;
  const number = Number(match[1]);
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

export interface PictureSelection {
  /** Pictures whose bytes the answer carries, in document order. */
  returned: FoundPicture[];
  /** Sentences naming what did not travel and how to ask for it. */
  notes: string[];
}

/**
 * Which pictures travel, and what to say about the rest.
 *
 * Refuses an identifier that names no picture rather than quietly returning less
 * than was asked for: a caller that mistyped a number should learn it, not read an
 * answer that looks complete.
 */
export function selectPictures(
  pictures: FoundPicture[],
  request: PictureRequest,
  maxPictures: number = MAX_PICTURES_PER_CALL,
): PictureSelection {
  if (request === "none") return { returned: [], notes: [] };

  let wanted: FoundPicture[];
  if (request === "all") {
    wanted = pictures;
  } else {
    const byNumber = new Map(pictures.map((picture) => [picture.number, picture]));
    const unknown: string[] = [];
    wanted = [];
    for (const identifier of request) {
      const number = pictureNumberOf(identifier);
      const picture = number === undefined ? undefined : byNumber.get(number);
      if (picture === undefined) unknown.push(identifier);
      else wanted.push(picture);
    }
    if (unknown.length > 0) {
      const named = unknown.map((one) => `"${one}"`).join(", ");
      throw new Error(
        pictures.length === 0
          ? `No picture ${named} — this document holds no pictures.`
          : `No picture ${named}. This document holds ${pictures.length}, numbered 1–${pictures.length}.`,
      );
    }
  }

  const named = request !== "all";
  const returned: FoundPicture[] = [];
  const notes: string[] = [];
  const tooBig: number[] = [];
  let bytesSoFar = 0;
  let cappedAt: number | undefined;
  // Whether the count stopped one, as opposed to the bytes: only then is the model's limit the reason.
  let cappedByCount = false;

  for (const picture of wanted) {
    if (picture.bytes === undefined) continue; // Its marker already says why.
    // A picture named outright is returned however large it is: that is the way back
    // for one the budget withheld, and refusing it would leave no way at all. That
    // has to hold for *every* ceiling, not just the per-picture one — a named picture
    // over the per-call budget used to come back with a note advising the caller to
    // ask for it by number, which is what it had just done. The first named picture
    // therefore always travels; the ceilings resume from the second, so naming fifty
    // of them is still bounded.
    const first = named && returned.length === 0;
    if (!first) {
      if (!named && picture.bytes.length > MAX_ONE_PICTURE_BYTES) {
        tooBig.push(picture.number);
        continue;
      }
      if (returned.length >= maxPictures || bytesSoFar + picture.bytes.length > MAX_PICTURE_BYTES_PER_CALL) {
        cappedAt ??= picture.number;
        if (returned.length >= maxPictures) cappedByCount = true;
        continue;
      }
    }
    returned.push(picture);
    bytesSoFar += picture.bytes.length;
  }

  if (tooBig.length > 0) {
    notes.push(
      `Picture${tooBig.length === 1 ? "" : "s"} ${tooBig.join(", ")} ${tooBig.length === 1 ? "is" : "are"} over ` +
        `${Math.round(MAX_ONE_PICTURE_BYTES / (1024 * 1024))} MB and did not travel with the rest. ` +
        `Ask for ${tooBig.length === 1 ? "it" : "them"} by number to get ${tooBig.length === 1 ? "it" : "them"}.`,
    );
  }
  if (cappedAt !== undefined) {
    const left = wanted.filter((picture) => picture.bytes !== undefined && !returned.includes(picture) && !tooBig.includes(picture.number));
    notes.push(
      `${left.length} further picture${left.length === 1 ? "" : "s"} did not fit this answer ` +
        `(at most ${maxPictures} pictures and ${Math.round(MAX_PICTURE_BYTES_PER_CALL / (1024 * 1024))} MB per call` +
        (cappedByCount && maxPictures < MAX_PICTURES_PER_CALL ? `: the active model accepts at most ${maxPictures} images per request). ` : `). `) +
        // The advice has to differ by case. Telling a caller that already named its
        // pictures to "ask by number" sends it round the loop it is standing in.
        (named
          ? `Ask for fewer at a time, starting at ${cappedAt}.`
          : `Ask for them by number, starting at ${cappedAt}.`),
    );
  }
  return { returned, notes };
}

/* ── The tool surface ───────────────────────────────────────────────────────── */

/**
 * The `images` parameter, shared so the three readers cannot drift apart on it.
 *
 * One parameter rather than a flag beside a list: two knobs can disagree, and a
 * caller acting on a marker it just read wants to name that picture, not set a mode
 * and a filter. `"none"` is the default because an existing call must not start
 * receiving bytes it never asked for.
 */
export const imagesParameter = Type.Optional(
  Type.Union([Type.Literal("none"), Type.Literal("all"), Type.Array(Type.String())], {
    description:
      'Pictures to return as images: "none" (the default) marks them in the text only, "all" returns every one within the per-call budget, ' +
      'or a list of the numbers the markers carry (["3", "7"]) to return just those — which is also how to get one the budget held back.',
  }),
);

/** What a tool returns: its text, then the pictures that travelled, each announced. */
export type PictureContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

/** Turns SVG bytes into a raster, or `null` where it cannot. Injected, as elsewhere. */
export type SvgRasteriser = (svg: Buffer, width: number, height: number) => Promise<Buffer | null>;

/** Widest a rasterised vector picture is drawn: enough to read, bounded whatever it declares. */
const RASTER_WIDTH = 1200;

/**
 * The content blocks for a call's pictures, and the lines to add to its answer.
 *
 * Each picture is introduced by its own marker before the bytes arrive, so a reader
 * of the transcript can tell which image is which — an unannounced run of pictures
 * is unreadable the moment there is more than one.
 *
 * A vector picture is rasterised *here* rather than when the document was read: the
 * default asks for no bytes at all, and rasterising every SVG in a document nobody
 * wanted pictures from is work for nothing. It also keeps the marker honest without
 * rewriting it — the marker names the format and the size the file declares, which
 * stays true whether the raster succeeds or not, and a failure is reported in a note
 * beside the answer instead.
 */
export async function pictureContentFor(
  pictures: FoundPicture[],
  request: PictureRequest,
  rasterizeSvg?: SvgRasteriser,
  maxPictures: number = MAX_PICTURES_PER_CALL,
): Promise<{ blocks: PictureContent[]; notes: string[] }> {
  const { returned, notes } = selectPictures(pictures, request, maxPictures);
  const blocks: PictureContent[] = [];
  const failed: number[] = [];
  for (const picture of returned) {
    let bytes = picture.bytes!;
    let mimeType = picture.mimeType ?? "image/png";
    if (mimeType === "image/svg+xml") {
      const ratio = picture.width !== undefined && picture.height !== undefined && picture.width > 0 ? picture.height / picture.width : 1;
      const raster = rasterizeSvg === undefined ? null : await rasterizeSvg(bytes, RASTER_WIDTH, Math.max(1, Math.round(RASTER_WIDTH * ratio)));
      if (raster === null) {
        failed.push(picture.number);
        continue;
      }
      bytes = raster;
      mimeType = "image/png";
    }
    blocks.push({ type: "text", text: pictureMarker(picture) });
    blocks.push({ type: "image", data: bytes.toString("base64"), mimeType });
  }
  if (failed.length > 0) {
    notes.push(
      `Picture${failed.length === 1 ? "" : "s"} ${failed.join(", ")} ${failed.length === 1 ? "is" : "are"} a vector drawing ` +
        `that could not be turned into an image here, so ${failed.length === 1 ? "its" : "their"} bytes did not travel. ` +
        `The text still names ${failed.length === 1 ? "it" : "them"}.`,
    );
  }
  return { blocks, notes };
}

/* ── Bitmaps out of a PDF ───────────────────────────────────────────────────── */

/** A decoded bitmap, in the shape pdf.js hands one over. */
export interface Bitmap {
  width: number;
  height: number;
  /** pdf.js `ImageKind`: 1 grayscale 1bpp, 2 RGB 24bpp, 3 RGBA 32bpp. */
  kind: number;
  data: Uint8Array;
}

const GRAYSCALE_1BPP = 1;
const RGB_24BPP = 2;
const RGBA_32BPP = 3;

/**
 * A bitmap encoded for the model, and the media type it came out as.
 *
 * Nothing can be passed through: pdf.js decodes every image before the operator walk
 * can see it, so a page's JPEG arrives as raw RGB — 240×160 of it is 115,200 bytes
 * where the file held 15,003. The encoding therefore has to be chosen here, and it
 * follows the bitmap's kind:
 *
 * - **RGBA** → PNG, because the alpha channel needs it.
 * - **RGB** → JPEG at 85. This is the photograph case and the one that decides the
 *   budget: a 3000×2000 photograph is 18 MB of raw RGB, roughly 8–15 MB as PNG, and
 *   under a megabyte as JPEG. PNG here would put nearly every photograph over the
 *   per-picture ceiling. A second generation of loss at 85 is not visible at the job
 *   in hand, which is a model reading the picture.
 * - **Grayscale 1 bpp** → PNG. Small and lossless, which is what a scan of text wants:
 *   JPEG's ringing around glyphs is the one artefact that would hurt reading it.
 *
 * `null` when there is no canvas, or the bitmap is not one of those three kinds — the
 * caller marks the picture and says so rather than returning something wrong.
 */
/**
 * The format `encodeBitmap` would give this bitmap, without encoding it, or `null` where
 * it would give none.
 *
 * For a picture only named, not returned: the marker says "JPEG 2480×3508" either way,
 * and encoding a full-page scan only to throw the bytes away is what put a scanned
 * document's extraction past its budget (#527). Keep the two in step.
 */
export function encodedFormatOf(bitmap: Bitmap, canvas: CanvasModule | null): "JPEG" | "PNG" | null {
  if (canvas === null) return null;
  const { width, height, kind, data } = bitmap;
  if (width <= 0 || height <= 0) return null;
  const pixels = width * height;
  if (kind === RGBA_32BPP) return data.length < pixels * 4 ? null : "PNG";
  if (kind === RGB_24BPP) return data.length < pixels * 3 ? null : "JPEG";
  if (kind === GRAYSCALE_1BPP) return data.length < ((width + 7) >> 3) * height ? null : "PNG";
  return null;
}

export async function encodeBitmap(bitmap: Bitmap, canvas: CanvasModule | null): Promise<{ bytes: Buffer; mimeType: string } | null> {
  if (canvas === null) return null;
  const { width, height, kind, data } = bitmap;
  if (width <= 0 || height <= 0) return null;
  const pixels = width * height;

  const rgba = new Uint8ClampedArray(pixels * 4);
  if (kind === RGBA_32BPP) {
    if (data.length < pixels * 4) return null;
    rgba.set(data.subarray(0, pixels * 4));
  } else if (kind === RGB_24BPP) {
    if (data.length < pixels * 3) return null;
    for (let at = 0; at < pixels; at++) {
      rgba[at * 4] = data[at * 3];
      rgba[at * 4 + 1] = data[at * 3 + 1];
      rgba[at * 4 + 2] = data[at * 3 + 2];
      rgba[at * 4 + 3] = 255;
    }
  } else if (kind === GRAYSCALE_1BPP) {
    // One bit per pixel, rows padded to whole bytes, and 0 is black.
    const stride = (width + 7) >> 3;
    if (data.length < stride * height) return null;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bit = (data[y * stride + (x >> 3)] >> (7 - (x & 7))) & 1;
        const value = bit === 1 ? 255 : 0;
        const at = (y * width + x) * 4;
        rgba[at] = value;
        rgba[at + 1] = value;
        rgba[at + 2] = value;
        rgba[at + 3] = 255;
      }
    }
  } else {
    return null;
  }

  try {
    const surface = canvas.createCanvas(width, height);
    const context = surface.getContext("2d");
    const image = context.createImageData(width, height);
    image.data.set(rgba);
    context.putImageData(image, 0, 0);
    if (kind === RGB_24BPP) return { bytes: await surface.encode("jpeg", 85), mimeType: "image/jpeg" };
    return { bytes: await surface.encode("png"), mimeType: "image/png" };
  } catch {
    return null;
  }
}
