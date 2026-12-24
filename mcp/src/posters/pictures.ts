/**
 * The person's own pictures, shared by every poster (mcp-poster-app: APictureFolderForEveryPoster):
 *
 *     <folder>/Images/Rose rouge.png              added from the card, or put there by hand
 *     <folder>/.posters/.pictures/<hash>.json     what the card prepared from it
 *
 * An attached picture never reaches this server, which receives only the text the model writes:
 * the person puts it here, and the model places it by its name. This server cannot resize a
 * picture. The card can, being a browser, and hands back two copies: a small one to look at,
 * and one to embed when the file is too large as it is. They are kept with the file's version,
 * and are nothing once it changes. `.pictures` cannot be a poster's id, so no history is there.
 *
 * Names only, never paths: a name is looked up among the regular files directly in the folder,
 * so a link, a hidden file or anything outside it is never read or removed.
 */
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import fs, { type FileHandle } from "node:fs/promises";
import path from "node:path";
import { MAX_PICTURE_FILE_BYTES } from "@pi-outpost/posters/diagrams";
import { PosterRefusal } from "@pi-outpost/posters/format";
import { folderPictureMarker, seeablePicture } from "@pi-outpost/posters/markers";
import { fileStemOf } from "../store.ts";
import { HISTORY_DIR } from "./store.ts";

export const PICTURES_DIR = "Images";
const COPIES_DIR = ".pictures";

/** A file above this is embedded only through the copy the card prepares. */
export const MAX_UNPREPARED_BYTES = 3_000_000;
/** One answer's worth of a file handed to the card, which asks for the next. */
const PART_BYTES = 2_000_000;
/** What the card may hand over: it scales a picture down first. */
const MAX_PREPARED_BYTES = 8_000_000;
const MAX_PREVIEW_BYTES = 500_000;

export interface FolderPicture {
  name: string;
  /** What to write in a poster to place it. */
  marker: string;
  bytes: number;
  /** Changes when the file does: a copy or a removal asked for another version is refused. */
  version: string;
  /** Whether the card prepared its copies from this version. */
  prepared: boolean;
}

interface Copies {
  version: string;
  /** Data URLs. Without `page`, the file itself is what a poster embeds. */
  preview: string;
  page?: string;
}

interface OpenedPicture {
  name: string;
  handle: FileHandle;
  bytes: number;
  version: string;
  type: string;
}

/** The picture's media type from its first bytes: an extension proves nothing. */
export function pictureTypeOf(start: Uint8Array): string | undefined {
  const ascii = (from: number, to: number) => String.fromCharCode(...start.subarray(from, to));
  if (start[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (start[0] === 0xff && start[1] === 0xd8 && start[2] === 0xff) return "image/jpeg";
  if (ascii(0, 4) === "GIF8") return "image/gif";
  return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP" ? "image/webp" : undefined;
}

const sameName = (a: string, b: string) => a.normalize("NFC") === b.normalize("NFC");
const megabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;
const gone = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

/** The bytes of a data URL the card hands over, refused unless it is a picture of a usable size. */
function picturePassed(dataUrl: string, limit: number): { type: string; bytes: Buffer } {
  const passed = dataUrl.length <= limit * 1.4 ? seeablePicture(dataUrl) : undefined;
  const bytes = passed && Buffer.from(passed.data, "base64");
  if (!passed || !bytes || bytes.length > limit || pictureTypeOf(bytes) !== passed.mimeType) throw new PosterRefusal("this is not a picture of a usable size");
  return { type: passed.mimeType, bytes };
}

export class LocalPictureStore {
  private tail: Promise<unknown> = Promise.resolve();
  /** While the card has just been shown, a write waits this long for it to prepare a large picture. */
  private preparingUntil = 0;

  constructor(
    private readonly root: string,
    private readonly patience = 20_000,
  ) {}

  get folder(): string {
    return path.join(this.root, PICTURES_DIR);
  }

  private get copies(): string {
    return path.join(this.root, HISTORY_DIR, COPIES_DIR);
  }

  /** One thing at a time, so what is listed is what is there. */
  private locked<T>(work: () => Promise<T>): Promise<T> {
    const run = this.tail.then(work, work);
    this.tail = run.catch(() => undefined);
    return run;
  }

  /** The files that may be pictures; none when the folder is not there yet. */
  private async names(): Promise<string[]> {
    const stat = await fs.lstat(this.folder).catch((error: unknown) => {
      if (gone(error)) return undefined;
      throw error;
    });
    if (!stat) return [];
    if (!stat.isDirectory()) throw new PosterRefusal(`"${PICTURES_DIR}" in the posters folder is not a folder of its own (a link, or a file): pictures are read only from a real folder there`);
    return (await fs.readdir(this.folder, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
  }

  /** `name`, one of `names()`, opened once for all that is asked of it; undefined when it is no picture. */
  private async openPicture(name: string): Promise<OpenedPicture | undefined> {
    let handle: FileHandle;
    try {
      handle = await fs.open(path.join(this.folder, name), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    } catch {
      // Removed since the folder was read, become a link, or not ours to read.
      return undefined;
    }
    const stat = await handle.stat();
    const start = new Uint8Array(12);
    await handle.read(start, 0, start.length, 0);
    const type = stat.isFile() ? pictureTypeOf(start) : undefined;
    if (type) return { name, handle, bytes: stat.size, version: `${stat.size}-${Math.round(stat.mtimeMs)}`, type };
    await handle.close();
    return undefined;
  }

  private async withPicture<T>(name: string, work: (picture: OpenedPicture) => Promise<T>): Promise<T> {
    const found = (await this.names()).find((candidate) => sameName(candidate, name));
    const picture = found === undefined ? undefined : await this.openPicture(found);
    if (!picture) throw new PosterRefusal(`no picture "${name}" in the picture folder. Markers come from list_pictures: copy them exactly.`, { picture: name });
    try {
      return await work(picture);
    } finally {
      await picture.handle.close();
    }
  }

  private copiesFile(name: string): string {
    return path.join(this.copies, `${createHash("sha256").update(name.normalize("NFC")).digest("hex")}.json`);
  }

  private async copiesOf(name: string, version: string): Promise<Copies | undefined> {
    try {
      const copies = JSON.parse(await fs.readFile(this.copiesFile(name), "utf8")) as Copies;
      return copies.version === version ? copies : undefined;
    } catch {
      return undefined;
    }
  }

  private async writeCopies(name: string, copies: Copies): Promise<void> {
    await fs.mkdir(this.copies, { recursive: true });
    await fs.writeFile(this.copiesFile(name), JSON.stringify(copies));
  }

  private async listed(): Promise<FolderPicture[]> {
    const pictures: FolderPicture[] = [];
    for (const name of await this.names()) {
      const picture = await this.openPicture(name);
      if (!picture) continue;
      await picture.handle.close();
      const { bytes, version } = picture;
      pictures.push({ name, marker: folderPictureMarker(name), bytes, version, prepared: (await this.copiesOf(name, version)) !== undefined });
    }
    // Copies of files removed or renamed by hand would stay for ever, unseen.
    const wanted = new Set(pictures.map(({ name }) => path.basename(this.copiesFile(name))));
    for (const file of await fs.readdir(this.copies).catch(() => [])) {
      if (!wanted.has(file)) await fs.rm(path.join(this.copies, file), { force: true });
    }
    return pictures;
  }

  list(): Promise<FolderPicture[]> {
    return this.locked(() => this.listed());
  }

  /**
   * The small copies to look at, as data URLs, by name; a picture not prepared yet has none,
   * unless its file is small. With `lenient`, a name no longer there is left out, not refused.
   */
  previews(names: readonly string[], lenient = false): Promise<Record<string, string>> {
    return this.locked(async () => {
      const previews: Record<string, string> = {};
      for (const name of names) {
        await this.withPicture(name, async (picture) => {
          const copies = await this.copiesOf(picture.name, picture.version);
          if (copies) previews[name] = copies.preview;
          else if (picture.bytes <= MAX_PREVIEW_BYTES) previews[name] = await dataUrlOf(picture);
        }).catch((error: unknown) => {
          if (!lenient || !(error instanceof PosterRefusal)) throw error;
        });
      }
      return previews;
    });
  }

  /** Part of a file, for the card to prepare it or put it on the page; `next` is where the following part starts. */
  part(name: string, version: string, offset: number): Promise<{ type: string; data: string; next?: number }> {
    return this.locked(() =>
      this.withPicture(name, async (picture) => {
        if (picture.version !== version) throw new PosterRefusal(`"${name}" has just changed in the folder`);
        if (picture.bytes > MAX_PICTURE_FILE_BYTES) throw new PosterRefusal(`"${name}" is ${megabytes(picture.bytes)}, above the ${megabytes(MAX_PICTURE_FILE_BYTES)} a picture may be`);
        const { buffer, bytesRead } = await picture.handle.read(Buffer.alloc(Math.min(PART_BYTES, Math.max(0, picture.bytes - offset))), { position: offset });
        const next = offset + bytesRead;
        return { type: picture.type, data: buffer.subarray(0, bytesRead).toString("base64"), ...(bytesRead > 0 && next < picture.bytes ? { next } : {}) };
      }),
    );
  }

  /** Keeps what the card prepared from `version` of a file, which is left as it is. */
  keepCopies(name: string, version: string, preview: string, page?: string): Promise<void> {
    picturePassed(preview, MAX_PREVIEW_BYTES);
    if (page !== undefined) picturePassed(page, MAX_PREPARED_BYTES);
    return this.locked(() =>
      this.withPicture(name, async (picture) => {
        if (picture.version !== version) throw new PosterRefusal(`"${name}" has just changed in the folder`);
        await this.writeCopies(picture.name, { version, preview, page });
      }),
    );
  }

  /**
   * Adds a picture the card scaled down, under `wanted`'s name or the next free one: never over
   * a file already there. The same picture added twice under one name is kept once.
   */
  add(wanted: string, page: string, preview: string): Promise<string> {
    const { type, bytes } = picturePassed(page, MAX_PREPARED_BYTES);
    picturePassed(preview, MAX_PREVIEW_BYTES);
    const extension = type === "image/jpeg" ? "jpg" : type.slice("image/".length);
    const stem = /[^\s.]/.test(wanted.replace(/\.[^.]*$/, "")) ? fileStemOf(wanted.replace(/\.[^.]*$/, "")) : "Picture";
    return this.locked(async () => {
      await fs.mkdir(this.folder, { recursive: true });
      // Refuses a folder that is a link before anything is written through it.
      await this.names();
      for (let n = 1; ; n++) {
        const name = `${stem}${n === 1 ? "" : ` (${n})`}.${extension}`;
        const file = path.join(this.folder, name);
        try {
          await fs.writeFile(file, bytes, { flag: "wx" });
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
          const same = await this.withPicture(name, async (picture) => picture.bytes === bytes.length && (await picture.handle.readFile()).equals(bytes)).catch(() => false);
          if (!same) continue;
        }
        await this.withPicture(name, (picture) => this.writeCopies(picture.name, { version: picture.version, preview }));
        return name;
      }
    });
  }

  /** Erases the files the person chose in the card; one changed since it was shown is kept, and named. */
  remove(chosen: ReadonlyArray<{ name: string; version: string }>): Promise<{ removed: string[]; changed: string[] }> {
    return this.locked(async () => {
      const removed: string[] = [];
      const changed: string[] = [];
      const names = await this.names();
      for (const { name, version } of chosen) {
        const found = names.find((candidate) => sameName(candidate, name));
        const picture = found === undefined ? undefined : await this.openPicture(found);
        await picture?.handle.close();
        if (found !== undefined && picture?.version !== version) {
          changed.push(name);
          continue;
        }
        // Already gone from the folder is what was asked.
        if (found !== undefined) await fs.rm(path.join(this.folder, found), { force: true });
        await fs.rm(this.copiesFile(name), { force: true });
        removed.push(name);
      }
      return { removed, changed };
    });
  }

  /** The card is being shown: it prepares what is too large, and writes made meanwhile wait for it. */
  cardShown(): void {
    this.preparingUntil = Date.now() + this.patience;
  }

  /** The picture as a poster embeds it, a data URL; refused, with the way out, when it is too large and not prepared. */
  async embedded(name: string): Promise<string> {
    for (;;) {
      const found = await this.locked(() =>
        this.withPicture(name, async (picture) => {
          const copies = await this.copiesOf(picture.name, picture.version);
          if (copies?.page) return copies.page;
          if (copies || picture.bytes <= MAX_UNPREPARED_BYTES) return dataUrlOf(picture);
          if (picture.bytes > MAX_PICTURE_FILE_BYTES) throw new PosterRefusal(`"${name}" is ${megabytes(picture.bytes)}, above the ${megabytes(MAX_PICTURE_FILE_BYTES)} a picture may be: ask the user for a smaller one`, { picture: name });
          return undefined;
        }),
      );
      if (found !== undefined) return found;
      if (Date.now() >= this.preparingUntil) {
        throw new PosterRefusal(`"${name}" is too large to place as it is. Call show_pictures, which prepares a smaller copy by itself, then make the same call again; if this comes back, the card could not read the file: ask the user for another picture.`, { picture: name });
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

async function dataUrlOf(picture: OpenedPicture): Promise<string> {
  const bytes = Buffer.alloc(picture.bytes);
  await picture.handle.read(bytes, 0, bytes.length, 0);
  return `data:${picture.type};base64,${bytes.toString("base64")}`;
}
