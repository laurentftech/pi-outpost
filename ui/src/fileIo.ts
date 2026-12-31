import type { FileBrowserErrorReason, FileSearchEntry, ServerMessage } from "@pi-outpost/shared";

/**
 * Reading and writing one workspace file for a caller that is not the file viewer.
 *
 * The viewer's own read and save go through the reducer, because the viewer *is* that
 * state. A diagram drawn in a reply is not the open file, and its touch-up needs an
 * answer — the text and its modification time, then whether the save landed — rather
 * than a state update about some other file. Same messages, same guards on the server:
 * `write_file` refuses a file whose modification time moved (`reason: "conflict"`).
 */
export interface FileIo {
  read(path: string): Promise<{ content: string; mtimeMs: number }>;
  write(path: string, content: string, expectedMtimeMs: number): Promise<{ mtimeMs: number }>;
  /** Called when the watcher reports `path` changed, or its directory did. Returns an unsubscribe. */
  onChanged(path: string, listener: () => void): () => void;
  /**
   * Paths under the browser root whose path holds `query`, case-insensitively, shortest first
   * and capped (the server's `search_files`). Absent where nothing can search the project.
   */
  find?(query: string): Promise<FileSearchEntry[]>;
  /**
   * Keep a structured-exchange graph's arrangement beside its document
   * (`<document>.arrangement.json`, created when missing). Resolves with the arrangement's path.
   * Absent where nothing can write to the project.
   */
  keepArrangement?(documentPath: string, content: string): Promise<string>;
}

export type FileVersionList = Omit<Extract<ServerMessage, { type: "file_versions" }>, "type" | "requestId">;

/** The earlier contents the server keeps of a file. */
export interface FileVersionsIo {
  list(path: string): Promise<FileVersionList>;
  /** Both texts; `current` is null when the file no longer exists. Rejects for a file that is not text. */
  compare(path: string, id: string): Promise<{ version: string; current: string | null }>;
  /** `expectedMtimeMs` is the list's: a file changed since rejects with `reason: "conflict"`, unless forced. */
  restore(path: string, id: string, expectedMtimeMs: number | null, force: boolean): Promise<FileVersionList>;
  erase(path: string): Promise<FileVersionList>;
}

/** A refused or failed read or write, carrying the server's machine-readable reason. */
export class FileIoError extends Error {
  readonly reason?: FileBrowserErrorReason;

  constructor(message: string, reason?: FileBrowserErrorReason) {
    super(message);
    this.name = "FileIoError";
    this.reason = reason;
  }
}
