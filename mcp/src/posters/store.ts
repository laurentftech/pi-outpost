/**
 * Posters in the folder the person chose: one printable page per poster, its history
 * hidden beside it.
 *
 *     <folder>/Class rules.poster.html            the poster, as @pi-outpost/posters writes it
 *     <folder>/Class rules.docx, … .pptx          exports, never written over one already there
 *     <folder>/.posters/class-rules/1.json …      every revision: { html, css, format, by, at }
 *     <folder>/.posters/class-rules/meta.json     id, title, revision, file name, dates
 *
 * A revision keeps the poster's markup and stylesheet apart, which is what the editor
 * loads and saves; the page in the folder is written from the latest one. A revision
 * says who made it — the model through a tool, or the person in the editor — so the
 * model can tell her touch-ups from its own work.
 *
 * The history is `.posters`, not `.history`: the plannings extension owns that name, and
 * both may be pointed at one folder. A page put in the folder by hand has no history: it is
 * listed, and taken in as revision 1 when first opened. From then on the page is written,
 * never read back, so a hand edit of it is replaced by the next revision. Work on the
 * folder is serialised in-process: the host runs one server per folder.
 */
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { POSTER_SUFFIX, PosterRefusal, MAX_POSTER_BYTES, checkPoster, pageOf, readPage, slugOf, type PosterContent } from "@pi-outpost/posters/format";
import { fileStemOf } from "../store.ts";

export { PosterRefusal } from "@pi-outpost/posters/format";

export const HISTORY_DIR = ".posters";

/** "file": a page put in the folder by hand; nobody knows who made it. */
export type Author = "model" | "user" | "file";

/** `by`, as the model reads it. */
export function authorName(by: Author): string {
  if (by === "user") return "the user, in the editor";
  return by === "file" ? "whoever put the file in the folder" : "the model";
}

export interface PosterRevision extends PosterContent {
  id: string;
  title: string;
  file: string;
  revision: number;
  current: number;
  by: Author;
  at: string;
}

interface PosterMeta {
  id: string;
  title: string;
  revision: number;
  file: string;
  created: string;
  updated: string;
}

/** The one lock creating, revising, taking in and listing share: a rename writes its file before meta.json. */
const FOLDER_LOCK = "folder";

/** Above this a file cannot be a poster: its content's ceiling, and room for the page around it. */
const MAX_PAGE_BYTES = MAX_POSTER_BYTES + 100_000;

const POSTER_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function notFound(id: string): PosterRefusal {
  return new PosterRefusal(`no poster "${id}". Poster ids come from the answers of create_poster or list_posters.`);
}

async function exists(file: string): Promise<boolean> {
  return fs.stat(file).then(
    () => true,
    () => false,
  );
}

export class LocalPosterStore {
  private readonly locks = new Map<string, Promise<unknown>>();
  /** The id given to each file not taken in yet: a file arriving later must not take it over. */
  private readonly given = new Map<string, string>();

  private constructor(readonly root: string) {}

  static async open(root: string): Promise<LocalPosterStore> {
    const resolved = path.resolve(root);
    await fs.mkdir(resolved, { recursive: true });
    return new LocalPosterStore(resolved);
  }

  private async locked<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(key) ?? Promise.resolve();
    const run = previous.then(work, work);
    const tail = run.catch(() => undefined);
    this.locks.set(key, tail);
    try {
      return await run;
    } finally {
      if (this.locks.get(key) === tail) this.locks.delete(key);
    }
  }

  /** `target`, resolved, if it lies inside the folder; never anything else. */
  private inside(target: string): string {
    const resolved = path.resolve(target);
    if (resolved === this.root || !resolved.startsWith(this.root + path.sep)) {
      throw new Error(`refusing a path outside the posters folder: ${resolved}`);
    }
    return resolved;
  }

  private historyDir(id: string): string {
    if (id.length > 64 || !POSTER_ID.test(id)) throw notFound(id);
    return this.inside(path.join(this.root, HISTORY_DIR, id));
  }

  private async readMeta(id: string): Promise<PosterMeta> {
    try {
      return JSON.parse(await fs.readFile(path.join(this.historyDir(id), "meta.json"), "utf8")) as PosterMeta;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") throw notFound(id);
      throw error;
    }
  }

  private posterFile(meta: PosterMeta): string {
    // meta.json is ours, but it sits in a folder the person can edit: check it anyway.
    if (path.basename(meta.file) !== meta.file || !meta.file.endsWith(POSTER_SUFFIX)) {
      throw new PosterRefusal(`poster "${meta.id}" names an unusable file, "${meta.file}"`);
    }
    return this.inside(path.join(this.root, meta.file));
  }

  private async keep(dir: string, meta: PosterMeta, content: PosterContent, by: Author): Promise<void> {
    await fs.writeFile(path.join(dir, `${meta.revision}.json`), `${JSON.stringify({ ...content, by, at: meta.updated }, null, 1)}\n`, { flag: "wx" });
  }

  private async write(meta: PosterMeta, content: PosterContent, by: Author): Promise<PosterRevision> {
    const dir = this.historyDir(meta.id);
    const at = meta.updated;
    await this.keep(dir, meta, content, by);
    await fs.writeFile(this.posterFile(meta), pageOf(meta.title, content));
    await fs.writeFile(path.join(dir, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
    return { id: meta.id, title: meta.title, file: meta.file, revision: meta.revision, current: meta.revision, by, at, ...content };
  }

  async create(title: string, content: PosterContent): Promise<PosterRevision> {
    checkPoster(content);
    const base = slugOf(title);
    return this.locked(FOLDER_LOCK, async () => {
      await fs.mkdir(this.inside(path.join(this.root, HISTORY_DIR)), { recursive: true });
      // The ids of files not taken in yet were given out by list(): they are not free.
      const waiting = await this.waitingFiles();
      let id = base;
      for (let n = 2; ; n++) {
        if (waiting.has(id)) {
          id = `${base}-${n}`;
          continue;
        }
        try {
          await fs.mkdir(this.historyDir(id));
          break;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
          id = `${base}-${n}`;
        }
      }
      const stem = fileStemOf(title);
      let file = `${stem}${POSTER_SUFFIX}`;
      for (let n = 2; await exists(path.join(this.root, file)); n++) file = `${stem} (${n})${POSTER_SUFFIX}`;
      const now = new Date().toISOString();
      return this.write({ id, title: title.trim() || "Poster", revision: 1, file, created: now, updated: now }, content, "model");
    });
  }

  private async histories(): Promise<string[]> {
    try {
      return await fs.readdir(path.join(this.root, HISTORY_DIR));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  /**
   * The poster files that have no history, by the id each will have. Ids are given in name
   * order past those taken, and kept while the server runs, so neither taking a file in nor
   * adding one changes the others'. Links are not followed: they could lead out of the folder.
   */
  private async waitingFiles(): Promise<Map<string, string>> {
    const taken = new Set(await this.histories());
    const known = new Set<string>();
    for (const id of taken) {
      if (!POSTER_ID.test(id)) continue;
      const meta = await this.readMeta(id).catch(() => undefined);
      if (typeof meta?.file === "string") known.add(meta.file.normalize("NFC"));
    }
    const files = (await fs.readdir(this.root, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && !entry.name.startsWith(".") && entry.name.endsWith(POSTER_SUFFIX) && !known.has(entry.name.normalize("NFC")))
      .map((entry) => entry.name)
      .sort();
    const ids = new Set([...taken, ...this.given.values()]);
    const waiting = new Map<string, string>();
    for (const file of files) {
      let id = this.given.get(file);
      if (id === undefined || taken.has(id)) {
        const base = slugOf(file.slice(0, -POSTER_SUFFIX.length));
        id = base;
        for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
        ids.add(id);
        this.given.set(file, id);
      }
      waiting.set(id, file);
    }
    return waiting;
  }

  /** Takes in the file listed as `id`: revision 1 is the page as it stands, which is left untouched. */
  private async adopt(id: string): Promise<PosterMeta> {
    return this.locked(FOLDER_LOCK, async () => {
      const file = (await this.waitingFiles()).get(id);
      // Unknown, or taken in by another call while this one waited.
      if (file === undefined) return this.readMeta(id);
      const source = this.inside(path.join(this.root, file));
      // One handle for the size and the text: the file measured is the file read. Never a link put there since.
      const handle = await fs.open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      let page;
      let mtime: Date;
      try {
        const stat = await handle.stat();
        if (stat.size > MAX_PAGE_BYTES) throw new PosterRefusal("it is larger than a poster may be", { bytes: stat.size, limit: MAX_POSTER_BYTES });
        mtime = stat.mtime;
        page = readPage(await handle.readFile("utf8"));
      } catch (error) {
        if (error instanceof PosterRefusal) throw new PosterRefusal(`"${file}" cannot be opened: ${error.message}`, error.details);
        throw error;
      } finally {
        await handle.close();
      }
      const { title, ...content } = page;
      const at = mtime.toISOString();
      const meta: PosterMeta = { id, title: title || file.slice(0, -POSTER_SUFFIX.length), revision: 1, file, created: at, updated: at };
      const dir = this.historyDir(id);
      await fs.mkdir(dir, { recursive: true });
      try {
        await this.keep(dir, meta, content, "file");
        await fs.writeFile(path.join(dir, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
      } catch (error) {
        // Half a history would hold the id without being a poster.
        await fs.rm(dir, { recursive: true, force: true });
        throw error;
      }
      return meta;
    });
  }

  async get(id: string, revision?: number): Promise<PosterRevision> {
    const meta = await this.readMeta(id).catch((error: unknown) => {
      if (error instanceof PosterRefusal) return this.adopt(id);
      throw error;
    });
    const wanted = revision ?? meta.revision;
    if (!Number.isInteger(wanted) || wanted < 1 || wanted > meta.revision) {
      throw new PosterRefusal(`poster "${id}" has revisions 1 to ${meta.revision}, not ${wanted}`);
    }
    const stored = JSON.parse(await fs.readFile(path.join(this.historyDir(id), `${wanted}.json`), "utf8")) as PosterContent & { by: Author; at: string };
    return { id, title: meta.title, file: meta.file, revision: wanted, current: meta.revision, ...stored };
  }

  /**
   * A new revision from `base`, refused when someone else saved since: nothing is overwritten unseen.
   * With a `title`, the poster is retitled and its file renamed after it, never over another file:
   * the id, the history and earlier exports keep their names.
   */
  async revise(id: string, base: number, content: PosterContent, by: Author, title?: string): Promise<PosterRevision> {
    checkPoster(content);
    return this.locked(FOLDER_LOCK, async () => {
      const meta = await this.readMeta(id);
      if (base !== meta.revision) {
        const latest = await this.get(id);
        throw new PosterRefusal(
          `nothing was changed: poster "${id}" is at revision ${meta.revision}, not ${base}; revision ${meta.revision} was made by ${authorName(latest.by).replace(",", "")}. Read it with get_poster and start from it.`,
          { current_revision: meta.revision, by: latest.by },
        );
      }
      const retitled = title?.trim();
      if (!retitled || retitled === meta.title) return this.write({ ...meta, revision: meta.revision + 1, updated: new Date().toISOString() }, content, by);
      const stem = fileStemOf(retitled);
      let file = `${stem}${POSTER_SUFFIX}`;
      for (let n = 2; file !== meta.file && (await exists(path.join(this.root, file))); n++) file = `${stem} (${n})${POSTER_SUFFIX}`;
      const previous = this.posterFile(meta);
      const written = await this.write({ ...meta, title: retitled, file, revision: meta.revision + 1, updated: new Date().toISOString() }, content, by);
      if (file !== meta.file) await fs.rm(previous, { force: true });
      return written;
    });
  }

  /**
   * Writes an exported file beside the poster, named after it, never over a file already
   * there — the person may have added to an earlier export in Word or PowerPoint.
   */
  async saveExport(id: string, extension: "docx" | "pptx", bytes: Uint8Array): Promise<string> {
    const meta = await this.readMeta(id);
    const stem = meta.file.slice(0, -POSTER_SUFFIX.length);
    return this.locked(`export:${stem}`, async () => {
      for (let n = 1; ; n++) {
        const name = n === 1 ? `${stem}.${extension}` : `${stem} (${n}).${extension}`;
        try {
          await fs.writeFile(this.inside(path.join(this.root, name)), bytes, { flag: "wx" });
          return name;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
      }
    });
  }

  /** Every poster, and the files not taken in yet, titled by their names until they are opened. */
  async list(): Promise<Array<{ id: string; title: string; revision: number; file: string; updated: string }>> {
    return this.locked(FOLDER_LOCK, async () => {
      const posters = [];
      for (const id of await this.histories()) {
        if (!POSTER_ID.test(id)) continue;
        try {
          const meta = await this.readMeta(id);
          posters.push({ id, title: meta.title, revision: meta.revision, file: meta.file, updated: meta.updated });
        } catch {
          // A folder without a readable meta.json is not a poster.
        }
      }
      for (const [id, file] of await this.waitingFiles()) {
        const mtime = await fs.stat(path.join(this.root, file)).then((stat) => stat.mtime, () => undefined);
        // Removed since the folder was read.
        if (!mtime) continue;
        posters.push({ id, title: file.slice(0, -POSTER_SUFFIX.length), revision: 1, file, updated: mtime.toISOString() });
      }
      return posters.sort((a, b) => b.updated.localeCompare(a.updated));
    });
  }
}
