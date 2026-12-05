/**
 * The zip reading a document reader needs: one entry by exact name, or — for the
 * presentation builder, which copies a template's parts into a new package — every
 * entry at once.
 *
 * Written here rather than taken from a package because the deployments this
 * serves are air-gapped, where a dependency is something a security team vendors
 * and re-reviews rather than something you install (see the docx change,
 * decision 1). The scope is deliberately tiny: no writing (that is zipWriter.ts),
 * no path handling — an entry name never becomes a filesystem path, so the
 * classic zip-slip has no reachable sink here.
 *
 * SECURITY: the bytes are attacker-controlled. Every loop below is bounded, and
 * inflation runs against a byte budget so a compression bomb is stopped while it
 * expands rather than measured once it has.
 */
import fs from "node:fs";
import zlib from "node:zlib";

export type ZipErrorReason =
  /** Not a zip at all, or damaged past reading. */
  | "unreadable"
  /** More entries than we will look at. */
  | "too-many-entries"
  /** A part expanded past the budget. */
  | "too-large";

export class ZipError extends Error {
  constructor(
    readonly reason: ZipErrorReason,
    message: string,
  ) {
    super(message);
    this.name = "ZipError";
  }
}

export interface ZipLimits {
  /** Entries in the central directory. A package with more is refused unread. */
  maxEntries: number;
  /** Ceiling on what one entry may expand to. */
  maxInflatedBytes: number;
}

/**
 * Where an archive is read from: bytes in memory, or a file read piece by piece. A reader that
 * needs a few parts of a large package — the text of a Word document beside hundreds of
 * pictures — reads those parts and the central directory, not the whole file.
 */
export interface ZipSource {
  readonly size: number;
  /** Exactly `length` bytes from `offset`; the caller has checked they are within `size`. */
  read(offset: number, length: number): Buffer;
}

/** An archive as a buffer, or as a source read on demand. */
export type ZipReadable = Buffer | ZipSource;

/**
 * A source over an open file. Reads are synchronous, like the parsing they feed: one call
 * reads the parts it needs, in order, and nothing else runs on the file meanwhile.
 */
export function fileZipSource(fd: number, size: number): ZipSource & { release(): void } {
  let released = false;
  return {
    size,
    /**
     * Called before the file is closed: a read after it would go to whatever file the
     * descriptor's number is given to next, so it is refused instead.
     */
    release() {
      released = true;
    },
    read(offset, length) {
      if (released) throw new ZipError("unreadable", "the file was closed");
      const bytes = Buffer.allocUnsafe(length);
      let done = 0;
      while (done < length) {
        const read = fs.readSync(fd, bytes, done, length - done, offset + done);
        if (read === 0) throw new ZipError("unreadable", "the file ended before the archive did");
        done += read;
      }
      return bytes;
    },
  };
}

const sizeOf = (input: ZipReadable) => (Buffer.isBuffer(input) ? input.length : input.size);

/** Offsets and sizes of one entry, as the central directory states them. */
interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
/** The end-of-central-directory record, plus the largest comment it may carry. */
const EOCD_MAX_SEARCH = 22 + 0xffff;

/**
 * Find the end-of-central-directory record, scanning back from the end.
 *
 * The record is last in the file but its length varies with a trailing comment,
 * so it has to be searched for — bounded to the largest comment a zip may hold.
 */
function findEndOfCentralDirectory(input: ZipReadable): { record: Buffer; at: number } {
  const size = sizeOf(input);
  const earliest = Math.max(0, size - EOCD_MAX_SEARCH);
  // The tail is read once, and searched in memory: on a file, one read rather than one per byte.
  const tail = slice(input, earliest, size - earliest);
  for (let at = tail.length - 22; at >= 0; at--) {
    if (tail.readUInt32LE(at) === EOCD_SIGNATURE) return { record: tail.subarray(at, at + 22), at: earliest + at };
  }
  throw new ZipError("unreadable", "not a zip archive (no end-of-central-directory record)");
}

/** Read within the archive or fail — never read past the end of attacker-supplied bytes. */
function slice(input: ZipReadable, start: number, length: number): Buffer {
  if (start < 0 || length < 0 || start + length > sizeOf(input)) {
    throw new ZipError("unreadable", "the archive ends in the middle of a record");
  }
  return Buffer.isBuffer(input) ? input.subarray(start, start + length) : input.read(start, length);
}

/**
 * A file source's directory, parsed once: a reader asking for one part after another — every
 * picture of a document — would otherwise read and parse the directory again for each.
 */
const directories = new WeakMap<object, ZipEntry[]>();

/**
 * The archive's entries, as its central directory declares them. Names are
 * decoded as UTF-8, which is what OOXML packages use.
 */
export function readCentralDirectory(input: ZipReadable, limits: ZipLimits): ZipEntry[] {
  // A buffer is parsed each time, as before: its bytes are the caller's, and may change.
  const known = Buffer.isBuffer(input) ? undefined : directories.get(input);
  if (known !== undefined) {
    if (known.length > limits.maxEntries) {
      throw new ZipError("too-many-entries", `the archive declares ${known.length} entries (limit ${limits.maxEntries})`);
    }
    return known;
  }
  if (sizeOf(input) < 22) throw new ZipError("unreadable", "too short to be a zip archive");
  const { record } = findEndOfCentralDirectory(input);
  const count = record.readUInt16LE(10);
  const directorySize = record.readUInt32LE(12);
  const directoryOffset = record.readUInt32LE(16);

  if (count > limits.maxEntries) {
    throw new ZipError("too-many-entries", `the archive declares ${count} entries (limit ${limits.maxEntries})`);
  }

  // The whole directory in one read, then parsed in memory.
  const directory = slice(input, directoryOffset, directorySize);
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    const header = slice(directory, at, 46);
    if (header.readUInt32LE(0) !== CENTRAL_SIGNATURE) {
      throw new ZipError("unreadable", "the central directory is malformed");
    }
    const nameLength = header.readUInt16LE(28);
    const extraLength = header.readUInt16LE(30);
    const commentLength = header.readUInt16LE(32);
    entries.push({
      name: slice(directory, at + 46, nameLength).toString("utf8"),
      compressionMethod: header.readUInt16LE(10),
      compressedSize: header.readUInt32LE(20),
      uncompressedSize: header.readUInt32LE(24),
      localHeaderOffset: header.readUInt32LE(42),
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  if (!Buffer.isBuffer(input)) directories.set(input, entries);
  return entries;
}

/** Inflate with a ceiling, so a bomb dies while it expands rather than after. */
function inflateBounded(compressed: Buffer, maxBytes: number, name: string): Buffer {
  try {
    return zlib.inflateRawSync(compressed, { maxOutputLength: maxBytes });
  } catch (error) {
    // zlib reports the ceiling as a buffer-size error; everything else is damage.
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ERR_BUFFER_TOO_LARGE" || /maxOutputLength/i.test(String(error))) {
      throw new ZipError("too-large", `"${name}" expands past the ${maxBytes} byte limit`);
    }
    throw new ZipError("unreadable", `"${name}" could not be decompressed`);
  }
}

/** The contents of one entry, or null when the archive does not carry it. */
export function readZipEntry(input: ZipReadable, name: string, limits: ZipLimits): Buffer | null {
  const entry = readCentralDirectory(input, limits).find((candidate) => candidate.name === name);
  if (entry === undefined) return null;
  return readEntryData(input, entry, limits.maxInflatedBytes);
}

/**
 * Every entry of the archive, by name, in directory order.
 *
 * `maxTotalBytes` bounds the sum of what the entries expand to: a package of a
 * thousand parts each just under the per-entry ceiling is a bomb too, only a
 * slower one. Directory entries (names ending in `/`) carry no data and are left out.
 */
export function readAllZipEntries(input: ZipReadable, limits: ZipLimits & { maxTotalBytes: number }): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  let total = 0;
  for (const entry of readCentralDirectory(input, limits)) {
    if (entry.name.endsWith("/")) continue;
    const remaining = limits.maxTotalBytes - total;
    if (remaining <= 0) {
      throw new ZipError("too-large", `the archive expands past the ${limits.maxTotalBytes} byte limit`);
    }
    const data = readEntryData(input, entry, Math.min(limits.maxInflatedBytes, remaining));
    total += data.length;
    entries.set(entry.name, data);
  }
  return entries;
}

/**
 * The contents of one entry, read from its local header, whose name and
 * extra-field lengths are the ones that count — the central directory and the
 * local header disagree often enough that trusting the wrong one truncates real files.
 */
function readEntryData(input: ZipReadable, entry: ZipEntry, maxBytes: number): Buffer {
  const name = entry.name;
  const local = slice(input, entry.localHeaderOffset, 30);
  if (local.readUInt32LE(0) !== LOCAL_SIGNATURE) {
    throw new ZipError("unreadable", `"${name}" does not start with a local file header`);
  }
  const dataAt = entry.localHeaderOffset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);

  if (entry.uncompressedSize > maxBytes) {
    throw new ZipError("too-large", `"${name}" declares ${entry.uncompressedSize} bytes (limit ${maxBytes})`);
  }
  const compressed = slice(input, dataAt, entry.compressedSize);

  if (entry.compressionMethod === 0) return compressed; // stored
  if (entry.compressionMethod !== 8) {
    throw new ZipError("unreadable", `"${name}" uses an unsupported compression method`);
  }
  return inflateBounded(compressed, maxBytes, name);
}

/** Whether the archive carries an entry with this exact name. */
export function hasZipEntry(input: ZipReadable, name: string, limits: ZipLimits): boolean {
  return readCentralDirectory(input, limits).some((entry) => entry.name === name);
}
