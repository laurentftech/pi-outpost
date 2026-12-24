/**
 * Pictures kept out of what the model reads, and put back in what it writes (poster-elements:
 * TheModelSeesMarkersNotPictureData, MarkersAreRestoredOnWrite).
 *
 * A picture the person adds is embedded in the poster as a data URL of a few hundred kB. Handed
 * to the model as it is, it would fill its context with base64; and a model rewriting the poster
 * from what it read would have to copy it back, which it cannot do. So every host shows each
 * embedded picture as a short marker, `poster-picture:N`, numbered in document order, and turns
 * markers back into the pictures they stand for before checking and writing what the model sent.
 *
 * Isomorphic: no Node and no DOM.
 */
import { PosterRefusal } from "./format.ts";

/** Every embedded picture: a data URL of an image, up to the quote, parenthesis or space ending it. */
const PICTURE = /data:image\/[^"'()\s]+/g;
const MARKER = /poster-picture:(\d+)/g;
/** The inventory written at the top of the markup, for the model to know which picture is which. */
const INVENTORY_OPEN = "<!-- poster pictures:";

/**
 * A picture in a draw.io file: in a style, where `;` ends it and draw.io leaves out `;base64`
 * (`image=data:image/png,iVBOR…;`), or in an HTML label, escaped (`&quot;` ends it).
 */
const DIAGRAM_PICTURE = /data:image\/[\w.+-]+(?:;base64)?,[^;"'&()<>\s]+/g;
const DIAGRAM_MARKER = /diagram-picture:(\d+)/g;
const DIAGRAM_INVENTORY_OPEN = "<!-- diagram pictures:";
/** Shorter than this is an icon drawn in a line of SVG, which costs the model less than a marker explains. */
const DIAGRAM_PICTURE_MIN = 500;

/**
 * The text without any inventory comment. Searched, not matched with a pattern: a pattern
 * between the comment's opening and `-->` is polynomial on a text repeating the opening
 * (CodeQL js/polynomial-redos), and this is text a model sends.
 */
function withoutInventory(text: string, opening = INVENTORY_OPEN): string {
  let out = "";
  let from = 0;
  for (;;) {
    const start = text.indexOf(opening, from);
    if (start === -1) return out + text.slice(from);
    const end = text.indexOf("-->", start + opening.length);
    if (end === -1) return out + text.slice(from);
    out += text.slice(from, start);
    from = end + 3;
    if (text[from] === "\n") from += 1;
  }
}

export interface HiddenPictures {
  html: string;
  css: string;
  /** The pictures the markers stand for: `poster-picture:1` is the first. */
  pictures: string[];
}

/** What a marker is called for the model: the slot it fills, else the picture's alternative text. */
function nameAt(html: string, index: number): string | undefined {
  const start = html.lastIndexOf("<", index);
  const end = html.indexOf(">", index);
  if (start === -1 || end === -1) return undefined;
  const tag = html.slice(start, end);
  return /data-poster-picture="([^"]*)"/.exec(tag)?.[1] || /\balt="([^"]+)"/.exec(tag)?.[1] || undefined;
}

function sizeOf(picture: string): string {
  const comma = picture.indexOf(",");
  const bytes = picture.slice(0, comma).endsWith(";base64") ? Math.floor(((picture.length - comma - 1) * 3) / 4) : picture.length - comma - 1;
  return `${Math.max(1, Math.round(bytes / 1000))} kB`;
}

/**
 * The poster with each embedded picture replaced by `poster-picture:N`, in the markup's
 * attributes and the stylesheet's `url()` alike, and a one-line inventory at the top of the
 * markup naming each. A poster without pictures comes back exactly as it was.
 */
export function hidePictures(html: string, css: string): HiddenPictures {
  const pictures: string[] = [];
  const names: Array<string | undefined> = [];
  const hide = (text: string, named: boolean) =>
    text.replace(PICTURE, (picture, index: number) => {
      pictures.push(picture);
      names.push(named ? nameAt(text, index) : "in the stylesheet");
      return `poster-picture:${pictures.length}`;
    });
  const hiddenHtml = hide(withoutInventory(html), true);
  const hiddenCss = hide(css, false);
  if (pictures.length === 0) return { html, css, pictures };
  const entries = pictures.map((picture, index) => `poster-picture:${index + 1}${names[index] ? ` (${names[index]})` : ""} ${sizeOf(picture)}`);
  const inventory = `<!-- poster pictures: ${entries.join("; ")}. Each marker stands for a picture the person added; keep it exactly as it is to keep the picture, remove it to remove the picture. -->\n`;
  return { html: inventory + hiddenHtml, css: hiddenCss, pictures };
}

/**
 * The poster with each `poster-picture:N` replaced by the picture it stands for, and the
 * inventory removed. A marker naming no picture is refused with its name; a picture whose
 * marker is gone is simply not in the result.
 */
export function restorePictures(html: string, css: string, pictures: readonly string[]): { html: string; css: string } {
  const restore = (text: string) =>
    text.replace(MARKER, (marker, number: string) => {
      const picture = pictures[Number(number) - 1];
      if (picture === undefined) {
        throw new PosterRefusal(
          `${marker} names no picture of this poster${pictures.length ? ` (it has poster-picture:1 to poster-picture:${pictures.length})` : " (it has none)"}: keep the markers exactly as you read them`,
          { marker, pictures: pictures.length },
        );
      }
      return picture;
    });
  return { html: restore(withoutInventory(html)), css: restore(css) };
}

/** A picture of the person's folder, by its file name, percent-encoded to stand in an attribute and in `url()`. */
const FOLDER_MARKER = /folder-picture:([^"'()\s<>;,&]+)/g;

/** What the model writes to place the picture named `name` of a host's picture folder (mcp-poster-app). */
export function folderPictureMarker(name: string): string {
  const encoded = encodeURIComponent(name.normalize("NFC")).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return `folder-picture:${encoded}`;
}

/** The poster with each folder marker replaced by the picture `read` gives for its name, asked once per name. */
export async function placeFolderPictures(html: string, css: string, read: (name: string) => Promise<string>): Promise<{ html: string; css: string }> {
  const pictures = new Map<string, string>();
  for (const [marker, encoded] of `${html}\n${css}`.matchAll(FOLDER_MARKER)) {
    if (pictures.has(marker)) continue;
    let name = encoded!;
    try {
      name = decodeURIComponent(encoded!);
    } catch {
      // Not an encoding: looked for as it is written, and refused by that name.
    }
    pictures.set(marker, await read(name));
  }
  const place = (text: string) => text.replace(FOLDER_MARKER, (marker) => pictures.get(marker)!);
  return { html: place(html), css: place(css) };
}

/** What a marker of a diagram is called for the model: the cell that shows the picture. */
function cellAt(xml: string, index: number): string | undefined {
  const start = xml.lastIndexOf("<", index);
  const end = xml.indexOf(">", index);
  if (start === -1 || end === -1) return undefined;
  const own = /\bid="([^"]+)"/.exec(xml.slice(start, end))?.[1];
  if (own !== undefined) return own;
  // A cell with properties of its own is wrapped: the <object> just before it carries the id
  const wrapper = xml.lastIndexOf("<", start - 1);
  return wrapper === -1 ? undefined : /^<(?:object|UserObject)\b[^>]*?\bid="([^"]+)"/.exec(xml.slice(wrapper, start))?.[1];
}

/**
 * A draw.io file with each embedded picture replaced by `diagram-picture:N`, and an inventory at
 * its top naming the cell that shows each (drawio-diagrams, TheAgentReadsADiagramWithPictures).
 * A file without pictures comes back exactly as it was.
 */
export function hideDiagramPictures(xml: string): { xml: string; pictures: string[] } {
  const pictures: string[] = [];
  const entries: string[] = [];
  const text = withoutInventory(xml, DIAGRAM_INVENTORY_OPEN);
  const hidden = text.replace(DIAGRAM_PICTURE, (picture, index: number) => {
    if (picture.length < DIAGRAM_PICTURE_MIN) return picture;
    pictures.push(picture);
    const cell = cellAt(text, index);
    entries.push(`diagram-picture:${pictures.length}${cell ? ` (cell ${cell})` : ""} ${sizeOf(picture)}`);
    return `diagram-picture:${pictures.length}`;
  });
  if (pictures.length === 0) return { xml, pictures };
  const inventory = `${DIAGRAM_INVENTORY_OPEN} ${entries.join("; ")}. Each marker stands for a picture in the file; keep it exactly as it is to keep the picture, remove its cell to remove the picture. -->\n`;
  return { xml: inventory + hidden, pictures };
}

/** The draw.io file with each marker replaced by its picture, and the inventory removed; a marker naming no picture is refused. */
export function restoreDiagramPictures(xml: string, pictures: readonly string[]): string {
  return withoutInventory(xml, DIAGRAM_INVENTORY_OPEN).replace(DIAGRAM_MARKER, (marker, number: string) => {
    const picture = pictures[Number(number) - 1];
    if (picture === undefined) {
      throw new PosterRefusal(
        `${marker} names no picture of this diagram${pictures.length ? ` (it has diagram-picture:1 to diagram-picture:${pictures.length})` : " (it has none)"}: keep the markers exactly as you read them`,
        { marker, pictures: pictures.length },
      );
    }
    return picture;
  });
}

/** How many pictures one look shows a model: each costs it about a thousand tokens. */
export const MAX_SEEN_PICTURES = 8;

const SEEABLE = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=\s]+)$/;

/**
 * A picture as a model takes it, its type and its base64 data, or undefined for one it does not
 * (an SVG pattern, a picture not in base64): the editor embeds PNG and JPEG, GIF and WebP may
 * come from elsewhere (poster-elements, TheModelCanLookAtThePictures).
 */
export function seeablePicture(picture: string): { mimeType: string; data: string } | undefined {
  const seeable = SEEABLE.exec(picture);
  return seeable ? { mimeType: seeable[1]!, data: seeable[2]!.replace(/\s/g, "") } : undefined;
}

/** What a picture a model cannot take is, for saying so: its media type. */
export function pictureKind(picture: string): string {
  return picture.slice(5, Math.max(5, picture.search(/[;,]/)));
}
