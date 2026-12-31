/**
 * File-browser backend for the sidebar: lists directories, previews file
 * contents, and saves editor buffers back, confined to the same root the
 * agent's own tools can see — writes further confined to the writable zone
 * (SECURITY: reuses sandbox.ts's realResolve/isWithin — never reinvent path
 * confinement here).
 */
import { constants, type Dirent } from "node:fs";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import type { DirEntry, FileBrowserErrorReason, FileSearchEntry } from "@pi-outpost/shared";
import { MAX_POSTER_BYTES, POSTER_SUFFIX } from "@pi-outpost/posters/format";
import { DRAWIO_MAX_BYTES, isDrawioPath } from "./drawio.ts";
import { declaredStructuredExchangeSchema } from "@pi-outpost/shared/structured-exchange/document";
import type { AppConfig } from "./config.ts";

/** What root resolution actually reads out of a configuration. */
type RootSettings = Pick<AppConfig, "cwd" | "sandbox">;
import { isWithin, realResolve } from "./sandbox.ts";
import { NetworkPathError, realRoot } from "./pathConfinement.ts";

/** Hard cap for file previews — refused outright above this, never silently truncated. */
export const MAX_PREVIEW_BYTES = 1_048_576; // 1 MiB

/**
 * Hard cap for an upload, in decoded bytes. Matched to the path-based extraction
 * tools' own limits (`DEFAULT_PDF_MAX_BYTES` and its docx/xlsx/pptx siblings in
 * config.ts): a document those tools can read must be one the upload accepts, or
 * the feature has a hole in the middle.
 */
export const MAX_UPLOAD_BYTES = 26_214_400; // 25 MiB

/**
 * The same cap measured on the wire. Base64 is 4 characters per 3 bytes, rounded
 * up to a whole quantum — checked *before* decoding so the Buffer allocation is
 * bounded by a number we already agreed to.
 */
export const MAX_UPLOAD_BASE64_LENGTH = Math.ceil(MAX_UPLOAD_BYTES / 3) * 4;

/**
 * The default directory for attachment uploads, relative to the writable root. Must match
 * `UPLOADS_DIRECTORY` in `ui/src/uploads.ts`.
 *
 * Attachment uploads remain pinned here and can create missing parents. Tree imports
 * explicitly choose an existing directory instead; they use the same confinement and
 * atomic no-overwrite writer but never create a missing destination.
 */
export const UPLOADS_DIRECTORY = "uploads";

/** A PDF is never previewed as text, so the preview cap says nothing useful about it. */
export function isPdfPath(relPath: string): boolean {
  return path.extname(relPath).toLowerCase() === ".pdf";
}

/**
 * An image `/files/raw` serves inline — the same extensions as the route's content
 * types. A photo or a screenshot is routinely several megabytes, so the 1 MiB
 * preview cap would draw a PNG or a JPEG as a broken image where an SVG of the same
 * figure, being a few kilobytes of text, draws fine.
 */
export function isRawImagePath(relPath: string): boolean {
  return /^\.(png|jpe?g|gif|webp|svg|avif)$/.test(path.extname(relPath).toLowerCase());
}

/**
 * The size `/files/raw` accepts for this path: PDFs and images are measured
 * against the PDF ceiling (`pdf.maxBytes`), everything else against the preview cap.
 */
export function rawFileLimit(relPath: string, pdfMaxBytes: number): number {
  return isPdfPath(relPath) || isRawImagePath(relPath) ? pdfMaxBytes : MAX_PREVIEW_BYTES;
}

export class FileBrowserError extends Error {
  constructor(
    public readonly reason: FileBrowserErrorReason,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Root the browser is confined to: the file sandbox root if configured, else the
 * agent's cwd.
 *
 * Takes the narrow slice rather than the whole AppConfig so a workspace can resolve
 * its own root from its own settings (see workspace.ts); a full AppConfig still
 * satisfies it.
 */
export async function resolveBrowserRoot(config: RootSettings): Promise<string> {
  return realRoot(config.sandbox?.root ?? config.cwd);
}

/**
 * Writable zone the browser should highlight, relative to `browserRoot` (posix
 * separators): undefined when no sandbox is configured, null when the sandbox
 * is entirely read-only, or the writable subtree's path ("" = the whole root).
 */
export async function resolveWritableRoot(config: RootSettings, browserRoot: string): Promise<string | null | undefined> {
  if (!config.sandbox) return undefined;
  if (!config.sandbox.allowWrite) return null;
  const target = config.sandbox.writableRoot ? await realRoot(config.sandbox.writableRoot) : browserRoot;
  return path.relative(browserRoot, target).split(path.sep).join("/");
}

/** Resolve a client-supplied relative path against root, rejecting anything that escapes it. */
export async function resolveConfined(root: string, relPath: string): Promise<string> {
  const target = path.resolve(root, relPath);
  const resolved = await realResolve(target).catch((error: unknown) => {
    if (error instanceof NetworkPathError) return undefined;
    throw error;
  });
  if (resolved === undefined || !isWithin(root, resolved)) {
    throw new FileBrowserError("outside-root", `"${relPath}" is outside the browser root`);
  }
  return resolved;
}

/**
 * Confinement on its own, for paths that need not exist on disk — a file's path
 * at an old commit, or one that has since been deleted. `realResolve` keeps a
 * non-existent tail, so the check still follows symlinks in the part that does
 * exist and cannot be walked out of the root by a link.
 */
export async function assertWithinRoot(root: string, relPath: string): Promise<void> {
  await resolveConfined(root, relPath);
}

function classify(dirent: { name: string; isDirectory(): boolean; isSymbolicLink(): boolean }, realType: "file" | "directory" | "other"): DirEntry["type"] {
  if (!dirent.isSymbolicLink()) return realType === "other" ? "other" : realType;
  return realType === "directory" ? "symlink-directory" : realType === "file" ? "symlink-file" : "other";
}

export async function listDirectory(root: string, relPath: string): Promise<DirEntry[]> {
  const resolved = await resolveConfined(root, relPath);
  let dirents: Dirent[];
  try {
    dirents = await fs.readdir(resolved, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new FileBrowserError("not-found", `"${relPath}" does not exist`);
    }
    throw new FileBrowserError("denied", `Cannot read "${relPath}": ${(error as Error).message}`);
  }
  const entries = await Promise.all(
    dirents.map(async (dirent): Promise<DirEntry> => {
      if (!dirent.isSymbolicLink()) {
        return { name: dirent.name, type: dirent.isDirectory() ? "directory" : dirent.isFile() ? "file" : "other" };
      }
      // Classify the symlink's target, but never resolve it further for listing —
      // an out-of-root target is still shown (so it isn't silently hidden), just
      // not followed; entering it later goes through resolveConfined again.
      try {
        const stat = await fs.stat(path.join(resolved, dirent.name));
        return { name: dirent.name, type: classify(dirent, stat.isDirectory() ? "directory" : stat.isFile() ? "file" : "other") };
      } catch {
        return { name: dirent.name, type: "other" };
      }
    }),
  );
  entries.sort((a, b) => {
    const aDir = a.type === "directory" || a.type === "symlink-directory";
    const bDir = b.type === "directory" || b.type === "symlink-directory";
    if (aDir !== bDir) return aDir ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });
  return entries;
}

/**
 * Read a file that was measured a moment ago.
 *
 * The workspace is written by an agent while someone reads it, so the file can be
 * renamed or deleted between the `stat` and the read. That is the same answer as a
 * file that was never there — not an unknown error the HTTP route turns into a 500.
 */
async function readMeasuredFile(resolved: string, relPath: string): Promise<Buffer> {
  try {
    return await fs.readFile(resolved);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") {
      throw new FileBrowserError("not-found", `"${relPath}" does not exist`);
    }
    throw error;
  }
}

/** Cheap binary heuristic: presence of a NUL byte (same check git/grep -I use). */
export function looksBinary(buffer: Buffer): boolean {
  return buffer.includes(0);
}

export async function readFileForPreview(
  root: string,
  relPath: string,
  structuredExchangeMaxBytes = MAX_PREVIEW_BYTES,
  /**
   * The digest an artifact link bound its approval to, when the path came from one.
   *
   * Verified here rather than by a caller reading the file a second time: hashing
   * one buffer and serving another means the bytes shown are never the bytes
   * checked, and in an application whose premise is an agent writing this workspace
   * while someone reads it, a file replaced between the two reads would be
   * displayed as verified.
   */
  expectedDigest?: string,
): Promise<{ content: string; size: number; mtimeMs: number }> {
  const resolved = await resolveConfined(root, relPath);
  let stat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stat = await fs.stat(resolved);
  } catch {
    throw new FileBrowserError("not-found", `"${relPath}" does not exist`);
  }
  if (!stat.isFile()) {
    throw new FileBrowserError("not-found", `"${relPath}" is not a file`);
  }
  // A structured-exchange document is measured against its own ceiling, the way a
  // PDF is. Which ceiling applies cannot be known from the name — recognition is
  // by what the document declares — so the wider one gates the read and the
  // narrower one is applied afterwards, to a file that turned out not to be one.
  // The cost is reading a file that is then refused; the alternative is deciding
  // by extension, which is the thing this feature exists not to do.
  // A poster is known by its name, as the viewer knows it, and holds the pictures the person
  // put in: it opens up to the poster ceiling (poster-elements, PicturesAreScaledAndEmbedded).
  // A draw.io diagram likewise, up to what the diagram tools open.
  const pictured = picturedFile(relPath);
  const outer = Math.max(MAX_PREVIEW_BYTES, structuredExchangeMaxBytes, pictured?.maxBytes ?? 0);
  if (stat.size > outer) {
    throw new FileBrowserError("too-large", pictured ? describePicturedOversize(stat.size, pictured) : describeUnmeasured(stat.size, structuredExchangeMaxBytes));
  }
  const buffer = await readMeasuredFile(resolved, relPath);
  if (expectedDigest !== undefined) {
    const observed = `sha256:${createHash("sha256").update(buffer).digest("hex")}`;
    if (observed !== expectedDigest) {
      throw new FileBrowserError(
        "digest-mismatch",
        `This artifact is not the one the document was approved against — it declares ${expectedDigest}, ` +
          `and the file here is ${observed}.`,
      );
    }
  }
  if (looksBinary(buffer)) {
    throw new FileBrowserError("binary", "Binary file — preview not supported");
  }
  const content = buffer.toString("utf8");
  // Which of the two ceilings applies is settled here and nowhere earlier, because
  // it depends on what the file declares. Both directions matter: a tightened
  // document limit must actually refuse a document above it, and a document below
  // the wider ceiling must not be refused for exceeding the preview one.
  const isDocument = declaredStructuredExchangeSchema(content) !== undefined;
  const limit = isDocument ? structuredExchangeMaxBytes : (pictured?.maxBytes ?? MAX_PREVIEW_BYTES);
  if (stat.size > limit) {
    throw new FileBrowserError("too-large", describeOversize(stat.size, limit, isDocument));
  }
  return { content, size: stat.size, mtimeMs: stat.mtimeMs };
}

/**
 * A poster file's ceiling: the poster's own, for its markup and stylesheet, and room for the page
 * around them (the format meta, the page rules, the title).
 */
export const POSTER_FILE_MAX_BYTES = MAX_POSTER_BYTES + 64 * 1024;

/** The files that hold the pictures a person put in, by name, and what each may weigh for it. */
interface PicturedFile { what: string; maxBytes: number }

function picturedFile(relPath: string): PicturedFile | undefined {
  if (relPath.toLowerCase().endsWith(POSTER_SUFFIX)) return { what: "a poster", maxBytes: POSTER_FILE_MAX_BYTES };
  if (isDrawioPath(relPath)) return { what: "a diagram", maxBytes: DRAWIO_MAX_BYTES };
  return undefined;
}

function describePicturedOversize(size: number, { what, maxBytes }: PicturedFile): string {
  return `File is ${asMb(size)} MB, larger than the ${asMb(maxBytes)} MB ${what} may hold: shrink or remove some of its pictures`;
}

/** Megabytes, to one decimal, the way every other size refusal here says it. */
const asMb = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(1);

/**
 * The size refusal, naming the limit that was applied.
 *
 * It is a size problem, and never a claim about the document being wrong — which
 * is why the sentence says what was measured and against what, and stops there.
 */
function describeOversize(size: number, limit: number, isDocument: boolean): string {
  return isDocument
    ? `File is ${asMb(size)} MB, larger than the ${asMb(limit)} MB structured-exchange document limit`
    : `File is ${asMb(size)} MB, larger than the 1 MB preview limit`;
}

/**
 * The refusal for a file too large to open at all, which is therefore too large to
 * ask what it declares.
 *
 * Both limits are named because at this point neither has been chosen, and a
 * reader told only "larger than the 1 MB preview limit" about a 6 MB diagram would
 * conclude that diagrams are capped at 1 MB.
 */
function describeUnmeasured(size: number, structuredExchangeMaxBytes: number): string {
  const preview = `File is ${asMb(size)} MB, larger than the 1 MB preview limit`;
  if (structuredExchangeMaxBytes <= MAX_PREVIEW_BYTES) return preview;
  return `${preview} (${asMb(structuredExchangeMaxBytes)} MB for structured-exchange documents)`;
}

/**
 * Raw bytes for the HTTP `/files/raw` endpoint — inline images in the chat, and
 * the bytes the PDF viewer renders. Same confinement as previews; binary is fine
 * here — deciding what's safe to *serve* (content type, disposition) is the
 * route's job.
 *
 * The size cap depends on the file's type: a PDF or an image is measured against
 * `pdfMaxBytes`, which is the whole point — most real PDFs, photos and screenshots
 * exceed the 1 MB preview limit that governs everything else.
 */
export async function readFileRaw(
  root: string,
  relPath: string,
  pdfMaxBytes = MAX_PREVIEW_BYTES,
): Promise<Buffer> {
  const resolved = await resolveConfined(root, relPath);
  let stat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stat = await fs.stat(resolved);
  } catch {
    throw new FileBrowserError("not-found", `"${relPath}" does not exist`);
  }
  if (!stat.isFile()) {
    throw new FileBrowserError("not-found", `"${relPath}" is not a file`);
  }
  const limit = rawFileLimit(relPath, pdfMaxBytes);
  if (stat.size > limit) {
    const mb = (limit / (1024 * 1024)).toFixed(0);
    throw new FileBrowserError("too-large", `File is larger than the ${mb} MB limit`);
  }
  return readMeasuredFile(resolved, relPath);
}

/**
 * The last segment of a path the user typed is a *name*, not a route.
 *
 * `resolveConfined` already refuses an escape, so this is belt and braces — but a
 * separator in a name is a specific mistake and deserves to be named as one
 * rather than reported as a confinement refusal.
 */
export function assertCreatableName(relPath: string): void {
  const name = relPath.split("/").pop() ?? "";
  if (name.trim() === "") {
    throw new FileBrowserError("denied", "A name is required");
  }
  if (name !== name.trim()) {
    // Leading/trailing spaces in a filename are almost always a typo, and they
    // make the file miserable to reference from a shell or a prompt.
    throw new FileBrowserError("denied", `"${name}" starts or ends with a space`);
  }
  if (name === "." || name === "..") {
    throw new FileBrowserError("denied", `"${name}" is not a name`);
  }
  if (name.includes("\\") || name.includes("\0")) {
    throw new FileBrowserError("denied", `"${name}" is a path, not a name`);
  }
}

/** The two creation paths share every check; only their last syscall differs. */
async function resolveForCreation(
  root: string,
  writableRel: string | null | undefined,
  relPath: string,
): Promise<string> {
  if (writableRel === null) {
    throw new FileBrowserError("denied", "The sandbox is read-only");
  }
  assertCreatableName(relPath);
  const writableRoot = writableRel === undefined ? root : path.resolve(root, writableRel);
  const resolved = await resolveConfined(root, relPath);
  if (!isWithin(writableRoot, resolved)) {
    throw new FileBrowserError("denied", `"${relPath}" is outside the writable zone`);
  }
  return resolved;
}

/** Turn a filesystem refusal into the reason the client can act on. */
function creationError(error: unknown, relPath: string): FileBrowserError {
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "EEXIST") return new FileBrowserError("conflict", `"${relPath}" already exists`);
  if (code === "ENOENT") return new FileBrowserError("not-found", `The folder for "${relPath}" does not exist`);
  if (code === "ENOTDIR") return new FileBrowserError("not-found", `The folder for "${relPath}" is not a folder`);
  if (code === "EACCES" || code === "EPERM") return new FileBrowserError("denied", `Cannot create "${relPath}"`);
  return error instanceof FileBrowserError ? error : new FileBrowserError("denied", `Cannot create "${relPath}"`);
}

/**
 * Create an empty file from the browser, under exactly the permission rules that
 * govern a write.
 *
 * The `wx` flag does the existence check and the creation in one syscall: a
 * `stat` first would leave a window in which the path could appear, and this
 * operation must never truncate something that is already there.
 */
export async function createFileFromBrowser(
  root: string,
  writableRel: string | null | undefined,
  relPath: string,
): Promise<{ size: number; mtimeMs: number }> {
  const resolved = await resolveForCreation(root, writableRel, relPath);
  try {
    await fs.writeFile(resolved, "", { flag: "wx" });
  } catch (error) {
    throw creationError(error, relPath);
  }
  const stat = await fs.stat(resolved);
  return { size: stat.size, mtimeMs: stat.mtimeMs };
}

/**
 * Create one directory from the browser. Not `recursive`: a control that creates
 * a chain of directories from a typo is a control that surprises.
 */
export async function createDirectoryFromBrowser(
  root: string,
  writableRel: string | null | undefined,
  relPath: string,
): Promise<void> {
  const resolved = await resolveForCreation(root, writableRel, relPath);
  try {
    await fs.mkdir(resolved);
  } catch (error) {
    throw creationError(error, relPath);
  }
}

/**
 * An uploaded file's name is a name, not a route — and unlike a name the user
 * typed, it comes from a `File` the browser handed over, so a separator in it is
 * an attempt at a path rather than a typo. Refused as "invalid": the client needs
 * to tell a malformed request apart from a permission refusal.
 *
 * Deliberately *not* `assertCreatableName`: that one also refuses leading and
 * trailing spaces, which is right for a name being typed and wrong for a file
 * already sitting on someone's desktop under that name.
 */
export function assertUploadName(name: string): void {
  if (name.trim() === "") {
    throw new FileBrowserError("invalid", "A file name is required");
  }
  if (name === "." || name === "..") {
    throw new FileBrowserError("invalid", `"${name}" is not a name`);
  }
  if (name.includes("/") || name.includes("\\")) {
    throw new FileBrowserError("invalid", `"${name}" is a path, not a name`);
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name)) {
    throw new FileBrowserError("invalid", "The file name contains control characters");
  }
  // ENAMETOOLONG otherwise, which surfaces as a bare "cannot create" the user
  // cannot act on. 255 bytes is the common single-component limit.
  if (Buffer.byteLength(name, "utf8") > MAX_UPLOAD_NAME_BYTES) {
    throw new FileBrowserError("invalid", "The file name is too long");
  }
  // The rest are refused on every platform, not only Windows: a workspace is
  // shared and synced, so a name that is fine here and unrepresentable on a
  // colleague's machine breaks their checkout rather than ours.
  //
  // Trailing dots and spaces are the dangerous half — Win32 strips them, so
  // "report.pdf." and "report.pdf" address the same file. The EEXIST collision
  // check would be looking at one name while the filesystem resolved another, and
  // the no-overwrite guarantee would quietly stop holding.
  if (/[. ]$/.test(name)) {
    throw new FileBrowserError("invalid", `"${name}" ends with a dot or a space`);
  }
  // ":" opens an NTFS alternate data stream — "report.pdf:hidden" writes a stream
  // on a file that still lists as report.pdf.
  if (name.includes(":")) {
    throw new FileBrowserError("invalid", `"${name}" is a path, not a name`);
  }
  if (WINDOWS_RESERVED_NAMES.test(name)) {
    throw new FileBrowserError("invalid", `"${name}" is a reserved device name`);
  }
}

/** Common single-path-component limit; anything longer fails as ENAMETOOLONG. */
const MAX_UPLOAD_NAME_BYTES = 255;

/**
 * DOS device names, which Win32 still resolves ahead of the filesystem — with or
 * without an extension, so `CON`, `con.txt` and `LPT1.pdf` are all the device.
 */
const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

/**
 * `Buffer.from(s, "base64")` ignores anything it does not recognise, so a corrupt
 * body would silently become a shorter file rather than an error. Check the
 * alphabet first. Linear: the character class has no alternation, and `={0,2}` can
 * only back up two positions.
 */
function assertBase64(content: string): void {
  if (content.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(content)) {
    throw new FileBrowserError("invalid", "The uploaded content is not valid base64");
  }
}

/** `report.pdf` at attempt 2 → `report-2.pdf`; the extension has to survive. */
function suffixed(name: string, attempt: number): string {
  if (attempt === 0) return name;
  const ext = path.extname(name);
  return `${name.slice(0, name.length - ext.length)}-${attempt}${ext}`;
}

/** Enough room to disambiguate a name without spinning on a hostile directory. */
const MAX_UPLOAD_NAME_ATTEMPTS = 1000;

/**
 * What an upload brings: a check of its size, made before anything touches the
 * filesystem, and the writing of its bytes into a temporary file opened `wx`.
 */
interface UploadContent {
  checkSize(): void;
  write(tmp: string): Promise<void>;
}

/** "25 MB" for a ceiling of whole megabytes, the bytes otherwise. */
function describeUploadLimit(maxBytes: number): string {
  const megabytes = maxBytes / (1024 * 1024);
  return Number.isInteger(megabytes) ? `${megabytes} MB` : `${maxBytes} bytes`;
}

/**
 * Store a file supplied by the browser, under exactly the permission rules that
 * govern a write — but for content that is *meant* to be binary.
 *
 * Deliberately not a flag on `writeFileFromBrowser`: that one refuses NUL bytes,
 * caps at the 1 MB preview limit, requires the file to already exist and checks an
 * mtime. Every one of those guards is wrong here, and a boolean suspending four
 * guards at once is not a guard.
 *
 * `destinationDirectory` is browser-root-relative and need not exist yet; missing
 * directories are created inside the writable zone. The returned path is the one
 * actually written, which is not always the one asked for — see below. An explicit
 * existingDirectory import requires an existing directory and never creates parents.
 */
export async function uploadFileFromBrowser(
  root: string,
  writableRel: string | null | undefined,
  destinationDirectory: string,
  name: string,
  contentBase64: string,
  existingDirectory = false,
): Promise<string> {
  let buffer: Buffer | undefined;
  return storeUpload(root, writableRel, destinationDirectory, name, existingDirectory, {
    checkSize() {
      if (contentBase64.length > MAX_UPLOAD_BASE64_LENGTH) {
        throw new FileBrowserError("too-large", `Uploads are limited to ${describeUploadLimit(MAX_UPLOAD_BYTES)}`);
      }
      assertBase64(contentBase64);
      buffer = Buffer.from(contentBase64, "base64");
      if (buffer.byteLength > MAX_UPLOAD_BYTES) {
        throw new FileBrowserError("too-large", `Uploads are limited to ${describeUploadLimit(MAX_UPLOAD_BYTES)}`);
      }
    },
    write: (tmp) => fs.writeFile(tmp, buffer!, { flag: "wx" }),
  });
}

/**
 * The same store, for a body that arrives as a stream: written to disk as it comes,
 * never held whole, and abandoned — its temporary file removed — the moment it passes
 * `maxBytes`. `declaredBytes`, the request's Content-Length when it has one, lets an
 * upload known to be too large be refused before a byte is written.
 */
export async function uploadStreamFromBrowser(
  root: string,
  writableRel: string | null | undefined,
  destinationDirectory: string,
  name: string,
  body: AsyncIterable<Uint8Array>,
  limits: { maxBytes: number; declaredBytes?: number },
  existingDirectory = false,
): Promise<string> {
  const tooLarge = () => new FileBrowserError("too-large", `Uploads are limited to ${describeUploadLimit(limits.maxBytes)}`);
  return storeUpload(root, writableRel, destinationDirectory, name, existingDirectory, {
    checkSize() {
      if (limits.declaredBytes !== undefined && limits.declaredBytes > limits.maxBytes) throw tooLarge();
    },
    async write(tmp) {
      const output = await fs.open(tmp, "wx");
      try {
        let written = 0;
        for await (const chunk of body) {
          written += chunk.byteLength;
          if (written > limits.maxBytes) throw tooLarge();
          await output.write(chunk);
        }
      } finally {
        await output.close();
      }
    },
  });
}

async function storeUpload(
  root: string,
  writableRel: string | null | undefined,
  destinationDirectory: string,
  name: string,
  existingDirectory: boolean,
  content: UploadContent,
): Promise<string> {
  if (writableRel === null) {
    throw new FileBrowserError("denied", "The sandbox is read-only");
  }
  assertUploadName(name);
  const writableRoot = writableRel === undefined ? root : path.resolve(root, writableRel);
  const destination = existingDirectory
    ? await resolveWritableDirectory(root, writableRel, destinationDirectory)
    : await resolveConfined(root, destinationDirectory);
  if (!isWithin(writableRoot, destination)) {
    throw new FileBrowserError("denied", `"${destinationDirectory}" is outside the writable zone`);
  }
  // Composer attachments remain pinned to uploads. Explicit tree imports instead
  // passed the existing-directory and writable-zone checks above; neither mode
  // can create arbitrary parents outside the composer's uploads directory.
  if (!existingDirectory && path.resolve(root, destinationDirectory) !== path.resolve(writableRoot, UPLOADS_DIRECTORY)) {
    throw new FileBrowserError("denied", `Uploads may only be written to "${UPLOADS_DIRECTORY}"`);
  }

  // The size check runs before anything touches the filesystem: a refused upload
  // must not leave a directory behind that the user never asked for.
  content.checkSize();

  try {
    if (!existingDirectory) await fs.mkdir(destination, { recursive: true });
  } catch (error) {
    throw creationError(error, destinationDirectory);
  }

  // SECURITY: re-confine after creating the directory, not only before.
  //
  // `resolveConfined` resolves symlinks in the part of the path that exists and
  // keeps the missing tail as written — so for a destination that does not exist
  // yet, the tail was never checked against a real inode. The writable zone is
  // exactly where the agent's own write tools operate, so between that check and
  // this mkdir the tail can be replaced by a symlink pointing anywhere, and
  // recursive mkdir accepts an existing directory (through the link) rather than
  // failing. Resolving again closes that window, and everything below uses the
  // path that survived the second check.
  const confirmed = await realResolve(destination);
  if (!isWithin(root, confirmed) || !isWithin(writableRoot, confirmed)) {
    throw new FileBrowserError("outside-root", `"${destinationDirectory}" is outside the browser root`);
  }

  // Written whole under a temporary name, then linked into place: `link` fails
  // with EEXIST rather than overwriting, which is both the atomicity guarantee and
  // the collision check, without a stat/write window in between. `rename` would
  // give us the first and silently lose the second.
  //
  // SECURITY: `wx` and a random name, both deliberately. Plain `writeFile` opens
  // with O_TRUNC and *follows a symlink at the final component*, so a temporary
  // name the agent can guess is a temporary name the agent can pre-create as a
  // link to a file outside the sandbox — and the next upload would write bytes of
  // its choosing there. O_EXCL refuses to follow a link, dangling or not, and a
  // crypto-random suffix is not guessable in the first place.
  const tmp = path.join(confirmed, `.pi-outpost-upload-${randomBytes(12).toString("hex")}.tmp`);
  try {
    try {
      await content.write(tmp);
    } catch (error) {
      if (error instanceof FileBrowserError) throw error;
      throw creationError(error, name);
    }
    for (let attempt = 0; attempt < MAX_UPLOAD_NAME_ATTEMPTS; attempt++) {
      const candidate = suffixed(name, attempt);
      const target = path.join(confirmed, candidate);
      try {
        await fs.link(tmp, target);
        return path.relative(root, target).split(path.sep).join("/");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw creationError(error, candidate);
      }
    }
    throw new FileBrowserError("conflict", `Too many files named "${name}" already`);
  } finally {
    // Never let tidying up turn a completed upload into a failure: the file is
    // already linked into place by then, and `force` only forgives ENOENT. The same
    // removal drops the part of a stream abandoned midway.
    await fs.rm(tmp, { force: true }).catch(() => {});
  }
}

/**
 * How the platform launchers are started: no shell, and never `windowsHide`.
 *
 * `windowsHide` is for console programs. libuv turns it into `wShowWindow = SW_HIDE`
 * for every process it starts, and Explorer — a GUI program — passes that show state on:
 * the document it was asked to open, or the folder it was asked to show, stays hidden.
 */
export const NATIVE_SPAWN_OPTIONS = { shell: false, stdio: "ignore" } as const;

type NativeLauncher = (command: string, args: string[], options?: { anyExitCode?: boolean }) => Promise<void>;

/**
 * Spawn an OS launcher without a shell and wait until it reports success/failure.
 * `anyExitCode`: the process starting is the success — Explorer exits non-zero even
 * when it has opened its window.
 */
export async function launchNative(command: string, args: string[], options: { anyExitCode?: boolean } = {}): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, NATIVE_SPAWN_OPTIONS);
    let settled = false;
    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
    child.once("close", (code) => {
      if (settled) return;
      settled = true;
      if (code === 0 || options.anyExitCode === true) resolve();
      else reject(new Error(`${command} exited with code ${code ?? "unknown"}`));
    });
  });
}

/** Open one confined regular file with the host platform's associated application. */
export async function openFileNative(
  root: string,
  relPath: string,
  launcher: NativeLauncher = launchNative,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  const resolved = await resolveConfined(root, relPath);
  let stat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stat = await fs.stat(resolved);
  } catch {
    throw new FileBrowserError("not-found", `"${relPath}" does not exist`);
  }
  if (!stat.isFile()) throw new FileBrowserError("not-found", `"${relPath}" is not a file`);

  const invocation =
    platform === "darwin"
      ? { command: "open", args: [resolved] }
      : platform === "win32"
        ? { command: "explorer.exe", args: [resolved] }
        : { command: "xdg-open", args: [resolved] };
  try {
    // Explorer exits non-zero even when it has opened the document.
    await launcher(invocation.command, invocation.args, platform === "win32" ? { anyExitCode: true } : undefined);
  } catch (error) {
    throw new FileBrowserError("launcher-failed", `Cannot open "${relPath}": ${(error as Error).message}`);
  }
}

/**
 * Show one confined file or folder in the host's file manager, selected in its folder.
 *
 * macOS: `open -R` (Finder). Windows: `explorer.exe /select,` — its exit code means
 * nothing, so only failing to start it is an error. Elsewhere: the freedesktop
 * `org.freedesktop.FileManager1.ShowItems` D-Bus method, which Nautilus, Dolphin, Nemo
 * and Thunar implement; when no file manager answers it, the containing folder is
 * opened with `xdg-open` instead.
 */
export async function revealPathNative(
  root: string,
  relPath: string,
  launcher: NativeLauncher = launchNative,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  const resolved = await resolveConfined(root, relPath);
  try {
    const stat = await fs.stat(resolved);
    if (!stat.isFile() && !stat.isDirectory()) throw new Error("not a file or a folder");
  } catch {
    throw new FileBrowserError("not-found", `"${relPath}" does not exist`);
  }
  const failed = (error: unknown) => new FileBrowserError("launcher-failed", `Cannot show "${relPath}" in the file manager: ${(error as Error).message}`);

  if (platform === "darwin") {
    await launcher("open", ["-R", resolved]).catch((error: unknown) => {
      throw failed(error);
    });
    return;
  }
  if (platform === "win32") {
    await launcher("explorer.exe", ["/select,", resolved], { anyExitCode: true }).catch((error: unknown) => {
      throw failed(error);
    });
    return;
  }
  // dbus-send splits an array value on commas: a comma in the path must not reach it raw.
  const uri = pathToFileURL(resolved).href.replace(/,/g, "%2C");
  try {
    await launcher("dbus-send", [
      "--session",
      "--print-reply",
      "--dest=org.freedesktop.FileManager1",
      "--type=method_call",
      "/org/freedesktop/FileManager1",
      "org.freedesktop.FileManager1.ShowItems",
      `array:string:${uri}`,
      "string:",
    ]);
  } catch {
    await launcher("xdg-open", [path.dirname(resolved)]).catch((error: unknown) => {
      throw failed(error);
    });
  }
}

/** A tree entry the lifecycle operations act on: a regular file or a real (non-link) directory. */
interface LifecycleEntry {
  resolved: string;
  kind: "file" | "directory";
}

/**
 * Resolve an existing non-symlink regular file or directory inside the browser root.
 * A link in the final segment is refused: mutating or copying its target would
 * surprise whoever looks at the tree entry.
 */
async function resolveLifecycleEntry(root: string, relPath: string): Promise<LifecycleEntry> {
  const resolved = await resolveConfined(root, relPath);
  let stat;
  try {
    stat = await fs.lstat(path.resolve(root, relPath));
  } catch {
    throw new FileBrowserError("not-found", `"${relPath}" does not exist`);
  }
  if (stat.isFile()) return { resolved, kind: "file" };
  if (stat.isDirectory()) return { resolved, kind: "directory" };
  throw new FileBrowserError("not-found", `"${relPath}" is not a regular file or folder`);
}

/**
 * Resolve an existing file or folder that may be renamed, moved or deleted: inside
 * the writable zone, and neither the browser root nor the writable root itself —
 * `isWithin` alone would accept the writable root, which is within itself.
 */
async function resolveWritableEntry(
  root: string,
  writableRel: string | null | undefined,
  relPath: string,
): Promise<LifecycleEntry> {
  if (writableRel === null) throw new FileBrowserError("denied", "The sandbox is read-only");
  const entry = await resolveLifecycleEntry(root, relPath);
  const writableRoot = writableRel === undefined ? root : path.resolve(root, writableRel);
  if (entry.resolved === root || entry.resolved === writableRoot) {
    throw new FileBrowserError("denied", `"${relPath === "" ? "/" : relPath}" is a root and cannot be renamed, moved or deleted`);
  }
  if (!isWithin(writableRoot, entry.resolved)) {
    throw new FileBrowserError("denied", `"${relPath}" is outside the writable zone`);
  }
  return entry;
}

/**
 * Move a directory without replacing anything that holds data. A directory cannot
 * be hard-linked, so `linkThenUnlink` does not apply: `rename` runs after an
 * `lstat` that found no destination. Between the two, a directory created by
 * someone else could only be replaced if it is empty — `rename` refuses a non-empty
 * destination on POSIX and any existing one on Windows.
 */
async function renameDirectoryNoReplace(source: string, destination: string, destinationRel: string, verb: "rename" | "move"): Promise<void> {
  if (destination === source || isWithin(source, destination)) {
    throw new FileBrowserError("denied", `Cannot ${verb} a folder into itself`);
  }
  const existing = await fs.lstat(destination).then(() => true, () => false);
  if (existing) throw new FileBrowserError("conflict", `"${destinationRel}" already exists`);
  try {
    await fs.rename(source, destination);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOTEMPTY" || code === "EEXIST" || (code === "EPERM" && (await fs.lstat(destination).then(() => true, () => false)))) {
      throw new FileBrowserError("conflict", `"${destinationRel}" already exists`);
    }
    throw lifecycleError(error, destinationRel, verb);
  }
}

/** Resolve an existing destination directory and prove it is writable. */
async function resolveWritableDirectory(
  root: string,
  writableRel: string | null | undefined,
  relPath: string,
): Promise<string> {
  if (writableRel === null) throw new FileBrowserError("denied", "The sandbox is read-only");
  const resolved = await resolveConfined(root, relPath);
  const writableRoot = writableRel === undefined ? root : path.resolve(root, writableRel);
  if (!isWithin(writableRoot, resolved)) {
    throw new FileBrowserError("denied", `"${relPath}" is outside the writable zone`);
  }
  try {
    if (!(await fs.stat(resolved)).isDirectory()) {
      throw new FileBrowserError("not-found", `"${relPath}" is not a directory`);
    }
  } catch (error) {
    if (error instanceof FileBrowserError) throw error;
    throw new FileBrowserError("not-found", `"${relPath}" does not exist`);
  }
  return resolved;
}

/** Translate lifecycle syscalls into stable browser errors. */
function lifecycleError(error: unknown, relPath: string, verb: "rename" | "delete" | "move" | "copy"): FileBrowserError {
  if (error instanceof FileBrowserError) return error;
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "EEXIST") return new FileBrowserError("conflict", `"${relPath}" already exists`);
  if (code === "ENOENT" || code === "ENOTDIR") return new FileBrowserError("not-found", `"${relPath}" does not exist`);
  if (code === "EXDEV") return new FileBrowserError("denied", "Cannot move a file across filesystems");
  if (code === "EACCES" || code === "EPERM") return new FileBrowserError("denied", `Cannot ${verb} "${relPath}"`);
  return new FileBrowserError("denied", `Cannot ${verb} "${relPath}": ${(error as Error).message}`);
}

/**
 * Move a regular file without an overwrite race. A hard link is created with
 * EEXIST semantics before the source is removed; if removal fails, the new link
 * is rolled back. This deliberately refuses cross-filesystem moves.
 */
async function linkThenUnlink(source: string, destination: string, destinationRel: string, verb: "rename" | "move"): Promise<void> {
  try {
    await fs.link(source, destination);
  } catch (error) {
    throw lifecycleError(error, destinationRel, verb);
  }
  try {
    await fs.unlink(source);
  } catch (error) {
    await fs.unlink(destination).catch(() => {});
    throw lifecycleError(error, destinationRel, verb);
  }
}

/** Rename one regular file or folder within its current directory, never overwriting. */
export async function renameFileFromBrowser(
  root: string,
  writableRel: string | null | undefined,
  relPath: string,
  name: string,
): Promise<string> {
  assertCreatableName(name);
  if (name.includes("/")) throw new FileBrowserError("denied", `"${name}" is a path, not a name`);
  const source = await resolveWritableEntry(root, writableRel, relPath);
  const parentRel = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";
  await resolveWritableDirectory(root, writableRel, parentRel);
  const destinationRel = parentRel ? `${parentRel}/${name}` : name;
  const destination = await resolveConfined(root, destinationRel);
  if (source.kind === "directory") await renameDirectoryNoReplace(source.resolved, destination, destinationRel, "rename");
  else await linkThenUnlink(source.resolved, destination, destinationRel, "rename");
  return destinationRel;
}

/**
 * Permanently delete one writable regular file, or one writable folder with
 * everything inside it. `fs.rm` removes a symbolic link as a link: nothing a link
 * inside the folder points to is touched.
 */
export async function deleteFileFromBrowser(
  root: string,
  writableRel: string | null | undefined,
  relPath: string,
  /**
   * Where the entry goes instead of being erased, answering a token that restores it
   * (the server's trash). Without it the deletion is for good.
   */
  trash?: (resolved: string) => Promise<string>,
): Promise<string | undefined> {
  const source = await resolveWritableEntry(root, writableRel, relPath);
  try {
    if (trash) return await trash(source.resolved);
    if (source.kind === "directory") await fs.rm(source.resolved, { recursive: true });
    else await fs.unlink(source.resolved);
    return undefined;
  } catch (error) {
    throw lifecycleError(error, relPath, "delete");
  }
}

/**
 * Put a deleted entry back at `relPath`, from where the trash keeps it. The rules are a
 * move's, checked against the tree as it is now rather than as it was: the folder it
 * returns to must still exist inside the writable zone, and nothing that has since
 * taken its place is overwritten. A file is linked in before its trashed copy goes —
 * the same no-overwrite claim as a move — or copied with an exclusive create when the
 * trash is on another disk.
 */
export async function restoreFromBrowser(
  root: string,
  writableRel: string | null | undefined,
  relPath: string,
  trashed: string,
): Promise<string> {
  const parentRel = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";
  await resolveWritableDirectory(root, writableRel, parentRel);
  const destination = await resolveConfined(root, relPath);
  const writableRoot = writableRel === undefined || writableRel === null ? root : path.resolve(root, writableRel);
  if (destination === root || !isWithin(writableRoot, destination)) {
    throw new FileBrowserError("denied", `"${relPath}" is outside the writable zone`);
  }
  const stat = await fs.lstat(trashed).catch(() => null);
  if (stat === null) throw new FileBrowserError("not-found", `"${relPath}" is no longer in the trash`);
  if (stat.isDirectory()) {
    // As for a folder move: nothing at the destination, then rename — which can only
    // ever replace an empty folder created in between — or a copy that refuses any.
    if (await fs.lstat(destination).then(() => true, () => false)) {
      throw new FileBrowserError("conflict", `"${relPath}" already exists`);
    }
    try {
      await fs.rename(trashed, destination);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOTEMPTY" || code === "EEXIST") throw new FileBrowserError("conflict", `"${relPath}" already exists`);
      if (code !== "EXDEV") throw lifecycleError(error, relPath, "move");
      await fs.cp(trashed, destination, { recursive: true, verbatimSymlinks: true, errorOnExist: true, force: false });
      await fs.rm(trashed, { recursive: true, force: true });
    }
    return relPath;
  }
  try {
    await fs.link(trashed, destination);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EEXIST") throw new FileBrowserError("conflict", `"${relPath}" already exists`);
    if (code !== "EXDEV" && code !== "EPERM" && code !== "ENOTSUP") throw lifecycleError(error, relPath, "move");
    try {
      await fs.copyFile(trashed, destination, constants.COPYFILE_EXCL);
    } catch (copyError) {
      throw lifecycleError(copyError, relPath, "move");
    }
  }
  await fs.unlink(trashed).catch(() => {});
  return relPath;
}

/** Move one regular file or folder into an existing writable directory, never overwriting. */
export async function moveFileFromBrowser(
  root: string,
  writableRel: string | null | undefined,
  relPath: string,
  destinationDirectory: string,
): Promise<string> {
  const source = await resolveWritableEntry(root, writableRel, relPath);
  const destinationDir = await resolveWritableDirectory(root, writableRel, destinationDirectory);
  const name = relPath.split("/").pop() ?? "";
  const destinationRel = destinationDirectory ? `${destinationDirectory}/${name}` : name;
  const destination = path.join(destinationDir, name);
  await resolveConfined(root, destinationRel);
  if (source.kind === "directory") await renameDirectoryNoReplace(source.resolved, destination, destinationRel, "move");
  else await linkThenUnlink(source.resolved, destination, destinationRel, "move");
  return destinationRel;
}

/** Copy one confined regular file into an existing writable directory, never overwriting. */
export async function copyFileFromBrowser(
  root: string,
  writableRel: string | null | undefined,
  relPath: string,
  destinationDirectory: string,
): Promise<string> {
  return (await copyEntryFromBrowser(root, writableRel, relPath, destinationDirectory)).path;
}

/**
 * Copy one confined regular file, or one folder with everything inside it, into an
 * existing writable directory under its own name, never overwriting. A folder's
 * content comes from `walkConfined`, so what resolves outside the browser root is
 * left out — and counted in `skipped` — exactly as an archive would leave it out.
 * Creating the top folder is the no-overwrite claim; a failure after it leaves the
 * partial copy and says so, and the source is never touched.
 */
export async function copyEntryFromBrowser(
  root: string,
  writableRel: string | null | undefined,
  relPath: string,
  destinationDirectory: string,
): Promise<{ path: string; skipped: number }> {
  const source = await resolveLifecycleEntry(root, relPath);
  const destinationDir = await resolveWritableDirectory(root, writableRel, destinationDirectory);
  const name = relPath.split("/").pop() ?? "";
  const destinationRel = destinationDirectory ? `${destinationDirectory}/${name}` : name;
  const destination = path.join(destinationDir, name);
  await resolveConfined(root, destinationRel);
  if (source.kind === "file") {
    try {
      await fs.copyFile(source.resolved, destination, constants.COPYFILE_EXCL);
    } catch (error) {
      throw lifecycleError(error, destinationRel, "copy");
    }
    return { path: destinationRel, skipped: 0 };
  }
  if (destination === source.resolved || isWithin(source.resolved, destination)) {
    throw new FileBrowserError("denied", "Cannot copy a folder into itself");
  }
  const walk = await walkConfined(root, [relPath]);
  try {
    await fs.mkdir(destination);
  } catch (error) {
    throw lifecycleError(error, destinationRel, "copy");
  }
  let copied = 0;
  try {
    for (const entry of walk.entries.slice(1)) {
      // Entry names start with the folder's own name, which `destination` already is.
      const target = path.join(destinationDir, ...entry.name.split("/"));
      if (entry.kind === "directory") await fs.mkdir(target);
      else await fs.copyFile(entry.absolute, target, constants.COPYFILE_EXCL);
      copied++;
    }
  } catch (error) {
    const reason = lifecycleError(error, destinationRel, "copy");
    throw new FileBrowserError(reason.reason, `${reason.message} — a partial copy of ${copied} of ${walk.entries.length - 1} entries is left in "${destinationRel}"`);
  }
  return { path: destinationRel, skipped: walk.skipped };
}

/** One file or folder found by `walkConfined`. */
export interface WalkedEntry {
  /** `/`-separated name, starting with the walked entry's own name: what an archive calls it. */
  name: string;
  /** The resolved path to read from — always inside the browser root. */
  absolute: string;
  kind: "file" | "directory";
  size: number;
}

export interface WalkLimits {
  maxEntries: number;
  maxBytes: number;
}

/**
 * Every file and folder under the given entries, in a stable order (each folder
 * before its content, names sorted), each entry named from its own top name.
 *
 * Confined like everything else here: a symbolic link is followed only when what it
 * resolves to stays inside the browser root, and a folder already on the way down is
 * not entered twice (a link cycle). What is left out is counted in `skipped`, never
 * silently dropped. With limits, the walk stops as soon as one is passed, so asking
 * for an archive of a huge tree costs no more than reaching the limit.
 */
export async function walkConfined(root: string, relPaths: string[], limits?: WalkLimits): Promise<{ entries: WalkedEntry[]; skipped: number }> {
  const entries: WalkedEntry[] = [];
  let skipped = 0;
  let bytes = 0;
  const push = (entry: WalkedEntry) => {
    entries.push(entry);
    bytes += entry.size;
    if (limits && entries.length > limits.maxEntries) {
      throw new FileBrowserError("too-large", `More than ${limits.maxEntries} entries: too many for one archive — download a subfolder instead`);
    }
    if (limits && bytes > limits.maxBytes) {
      const gib = (limits.maxBytes / 1024 ** 3).toFixed(0);
      throw new FileBrowserError("too-large", `More than ${gib} GiB: too large for one archive — download a subfolder instead`);
    }
  };

  async function descend(absolute: string, name: string, ancestors: Set<string>): Promise<void> {
    let dirents: Dirent[];
    try {
      dirents = await fs.readdir(absolute, { withFileTypes: true });
    } catch (error) {
      throw lifecycleError(error, name, "copy");
    }
    dirents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const dirent of dirents) {
      const childName = `${name}/${dirent.name}`;
      let childAbsolute = path.join(absolute, dirent.name);
      if (dirent.isSymbolicLink()) {
        const target = await realResolve(childAbsolute).catch(() => null);
        if (target === null || !isWithin(root, target)) {
          skipped++;
          continue;
        }
        childAbsolute = target;
      }
      const stat = await fs.stat(childAbsolute).catch(() => null);
      if (stat?.isFile()) {
        push({ name: childName, absolute: childAbsolute, kind: "file", size: stat.size });
      } else if (stat?.isDirectory()) {
        if (ancestors.has(childAbsolute)) {
          skipped++;
          continue;
        }
        push({ name: childName, absolute: childAbsolute, kind: "directory", size: 0 });
        await descend(childAbsolute, childName, new Set([...ancestors, childAbsolute]));
      } else {
        // A socket, a device, a link that went away: nothing an archive can hold.
        skipped++;
      }
    }
  }

  for (const relPath of relPaths) {
    const resolved = await resolveConfined(root, relPath);
    const stat = await fs.stat(resolved).catch(() => null);
    if (stat === null) throw new FileBrowserError("not-found", `"${relPath}" does not exist`);
    const name = relPath === "" ? path.basename(root) : (relPath.split("/").pop() ?? relPath);
    if (stat.isFile()) {
      push({ name, absolute: resolved, kind: "file", size: stat.size });
    } else if (stat.isDirectory()) {
      push({ name, absolute: resolved, kind: "directory", size: 0 });
      await descend(resolved, name, new Set([resolved]));
    } else {
      throw new FileBrowserError("not-found", `"${relPath}" is not a regular file or folder`);
    }
  }
  return { entries, skipped };
}

/** How long to wait before each new attempt at replacing a file another program holds: 0.75 s in all. */
const REPLACE_RETRY_MS = [50, 100, 200, 400];

/**
 * Rename `from` over `to`. On Windows this is refused while another program has the file open —
 * an antivirus, an indexer, a synchronised folder — which most often lasts a moment: it is tried
 * again, after `recheck` has said the file may still be replaced.
 */
async function replaceFile(from: string, to: string, recheck: () => Promise<void>): Promise<void> {
  for (const delay of REPLACE_RETRY_MS) {
    try {
      return await fs.rename(from, to);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "";
      if (!["EPERM", "EACCES", "EBUSY"].includes(code)) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
    await recheck();
  }
  await fs.rename(from, to);
}

/**
 * Write a file back from the browser's editor. Permission mirrors the agent's own
 * write tool: without a sandbox anything under the browser root is writable; with
 * one, writes need `allowWrite` and must land inside the writable zone.
 *
 * `writableRel` is resolveWritableRoot's output (undefined = no sandbox, null =
 * read-only sandbox, "" or subpath = writable zone relative to root).
 *
 * `expectedMtimeMs` must match the file's current mtime (from the file_content
 * that populated the editor) — a mismatch or a missing file is a "conflict",
 * refusing to clobber concurrent changes. `force` skips the mtime comparison
 * (the user explicitly chose to overwrite); permission and size checks still
 * apply, and only existing files can be saved either way.
 */
export async function writeFileFromBrowser(
  root: string,
  writableRel: string | null | undefined,
  relPath: string,
  content: string,
  expectedMtimeMs: number,
  force = false,
): Promise<{ size: number; mtimeMs: number }> {
  if (writableRel === null) {
    throw new FileBrowserError("denied", "The sandbox is read-only");
  }
  const writableRoot = writableRel === undefined ? root : path.resolve(root, writableRel);
  const resolved = await resolveConfined(root, relPath);
  if (!isWithin(writableRoot, resolved)) {
    throw new FileBrowserError("denied", `"${relPath}" is outside the writable zone`);
  }
  // A poster or a diagram saved from its editor holds the pictures the person put in: it is
  // written up to the size it opens at.
  const pictured = picturedFile(relPath);
  const limit = pictured?.maxBytes ?? MAX_PREVIEW_BYTES;
  // UTF-8 byteLength >= UTF-16 length, so this rejects grossly oversized payloads
  // before allocating a Buffer for them
  if (content.length > limit) {
    throw new FileBrowserError("too-large", pictured ? describePicturedOversize(content.length, pictured) : "Content is larger than the 1 MB limit");
  }
  const buffer = Buffer.from(content, "utf8");
  if (buffer.byteLength > limit) {
    const mb = (buffer.byteLength / (1024 * 1024)).toFixed(1);
    throw new FileBrowserError("too-large", pictured ? describePicturedOversize(buffer.byteLength, pictured) : `Content is ${mb} MB, larger than the 1 MB limit`);
  }
  // A NUL byte would make the saved file unreadable in the viewer (looksBinary refuses it on read)
  if (looksBinary(buffer)) {
    throw new FileBrowserError("binary", "Content contains binary data");
  }
  let stat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stat = await fs.stat(resolved);
  } catch {
    throw new FileBrowserError("conflict", `"${relPath}" no longer exists`);
  }
  if (!stat.isFile()) {
    throw new FileBrowserError("not-found", `"${relPath}" is not a file`);
  }
  if (!force && stat.mtimeMs !== expectedMtimeMs) {
    throw new FileBrowserError("conflict", `"${relPath}" changed on disk since it was opened`);
  }
  // Atomic replace: a crash mid-write must never leave a truncated file behind.
  //
  // SECURITY: `wx` and a crypto-random suffix, for the same reason the upload path
  // uses them. Plain `writeFile` opens with O_TRUNC and follows a symlink at the
  // final component, so a predictable temporary name inside the writable zone —
  // which is exactly where the agent's own tools operate — is a name the agent can
  // pre-create as a link pointing out of the sandbox, and this write would land
  // there. The `rename` below does not save us: by then the bytes are already
  // through the link.
  const tmp = `${resolved}.pi-outpost-${randomBytes(12).toString("hex")}.tmp`;
  try {
    await fs.writeFile(tmp, buffer, { mode: stat.mode, flag: "wx" });
    await replaceFile(tmp, resolved, async () => {
      // Whatever held the file may have written it
      const now = await fs.stat(resolved).catch(() => null);
      if (now === null) throw new FileBrowserError("conflict", `"${relPath}" no longer exists`);
      if (!force && now.mtimeMs !== expectedMtimeMs) throw new FileBrowserError("conflict", `"${relPath}" changed on disk since it was opened`);
    });
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
  const written = await fs.stat(resolved);
  return { size: written.size, mtimeMs: written.mtimeMs };
}

/**
 * Put back the bytes of `source`, a copy the server kept, at `relPath`. The rules are a save's:
 * inside the writable zone, whole or not at all, and refused when the file is no longer the one
 * the user saw (`expectedMtimeMs`, null for a file that did not exist) unless `force`.
 */
export async function replaceContentFromBrowser(
  root: string,
  writableRel: string | null | undefined,
  relPath: string,
  source: string,
  expectedMtimeMs: number | null,
  force = false,
): Promise<void> {
  if (writableRel === null) throw new FileBrowserError("denied", "The sandbox is read-only");
  const resolved = await resolveConfined(root, relPath);
  if (!isWithin(writableRel === undefined ? root : path.resolve(root, writableRel), resolved)) {
    throw new FileBrowserError("denied", `"${relPath}" is outside the writable zone`);
  }
  const check = async () => {
    const stat = await fs.stat(resolved).catch(() => null);
    if (stat !== null && !stat.isFile()) throw new FileBrowserError("not-found", `"${relPath}" is not a file`);
    if (!force && (stat?.mtimeMs ?? null) !== expectedMtimeMs) throw new FileBrowserError("conflict", `"${relPath}" changed on disk since its versions were listed`);
    return stat;
  };
  const stat = await check();
  // Beside the file and renamed over it, under a name the agent cannot foresee: see writeFileFromBrowser.
  const tmp = `${resolved}.pi-outpost-${randomBytes(12).toString("hex")}.tmp`;
  try {
    await fs.copyFile(source, tmp, constants.COPYFILE_EXCL);
    // The copy was private to the server: the file gets its own mode back, or an ordinary one.
    await fs.chmod(tmp, stat?.mode ?? 0o666 & ~process.umask());
    await replaceFile(tmp, resolved, async () => void (await check()));
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new FileBrowserError("not-found", `The folder of "${relPath}" no longer exists`);
    throw error;
  }
}

const SEARCH_IGNORED_NAMES = new Set(["node_modules", "dist", "build", ".git", ".next", ".turbo", "__pycache__"]);
/** Guard against pathologically large trees — this is a UI convenience, not a full index. */
export const SEARCH_MAX_VISITED = 20_000;

/**
 * Whether a search walk passes over this entry: symlinks (cycles, and a way out of the
 * root), dot entries, and dependency/build directories. Shared by the name search and
 * the content search so both agree on what the workspace holds.
 */
export function skippedBySearch(dirent: Dirent): boolean {
  return dirent.isSymbolicLink() || dirent.name.startsWith(".") || SEARCH_IGNORED_NAMES.has(dirent.name);
}

/**
 * Recursively search file/directory names under `root` for `query` (case-insensitive
 * substring match against the relative path). Powers the composer's `@` mention
 * autocomplete — best-effort and capped, not a full-text or fuzzy search. Skips
 * dotfiles, common build/dependency directories, and symlinks (avoids cycles).
 */
export async function searchFiles(root: string, query: string, limit = 20): Promise<FileSearchEntry[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const results: FileSearchEntry[] = [];
  let visited = 0;

  async function walk(dir: string, relDir: string): Promise<void> {
    if (results.length >= limit || visited >= SEARCH_MAX_VISITED) return;
    let dirents: Dirent[];
    try {
      dirents = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const dirent of dirents) {
      if (results.length >= limit || visited >= SEARCH_MAX_VISITED) return;
      visited++;
      if (skippedBySearch(dirent)) continue;
      const relPath = relDir ? `${relDir}/${dirent.name}` : dirent.name;
      const isDirectory = dirent.isDirectory();
      if (relPath.toLowerCase().includes(q)) {
        results.push({ path: relPath, type: isDirectory ? "directory" : dirent.isFile() ? "file" : "other" });
      }
      if (isDirectory) {
        await walk(path.join(dir, dirent.name), relPath);
      }
    }
  }

  await walk(root, "");
  results.sort((a, b) => a.path.length - b.path.length || a.path.localeCompare(b.path));
  return results.slice(0, limit);
}
