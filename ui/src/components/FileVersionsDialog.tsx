/**
 * The earlier contents kept of a file: see what each held, take it back, or erase them.
 *
 * A restore replaces the file, so it goes through what a save does: refused when the file is no
 * longer the one listed, and then only on the user's word. What it replaces joins the list.
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { FileVersion } from "@pi-outpost/shared";
import { FileIoError, type FileVersionList, type FileVersionsIo } from "../fileIo";
import { usePhoneLayer } from "../phoneLayers";
import { diffLines } from "../util/diff";
import { SplitDiffBlock } from "./DiffBlocks";

const plainButton = "rounded-md border border-zinc-200 px-2 py-1 text-xs hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800";

const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);

/** What the version was kept from: the change that came next. */
function before({ cause, tool }: FileVersion): string {
  if (cause === "user") return "before you saved it";
  if (cause === "restore") return "before a version was restored";
  if (cause === "other") return "before it was changed outside pi-outpost";
  return cause === "command" ? `before the agent ran a command (${tool ?? "shell"})` : `before the agent changed it (${tool ?? "tool"})`;
}

type Compared = { id: string; version: string; current: string | null };

export function FileVersionsDialog({ path, io, downloadUrl, onClose }: { path: string; io: FileVersionsIo; downloadUrl: (id: string) => string; onClose: () => void }) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [list, setList] = useState<FileVersionList | null>(null);
  const [compared, setCompared] = useState<Compared | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The restore refused because the file changed: offered again, knowingly. */
  const [conflict, setConflict] = useState<string | null>(null);
  const alive = useRef(true);

  /** One request at a time; its failure is said where the list is. */
  const run = useCallback(async <T,>(work: Promise<T>, then: (value: T) => void, refused?: (error: unknown) => boolean) => {
    setBusy(true);
    setProblem(null);
    setDone(null);
    try {
      const value = await work;
      if (alive.current) then(value);
    } catch (error) {
      if (alive.current && !refused?.(error)) setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      if (alive.current) setBusy(false);
    }
  }, []);

  usePhoneLayer(true, onClose);
  useEffect(() => {
    alive.current = true;
    closeRef.current?.focus();
    void run(io.list(path), setList);
    return () => {
      alive.current = false;
    };
  }, [io, path, run]);
  // Before the viewer behind, wherever the focus is: its own Escape would close the open file too.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  // A button disabled while it works loses the focus to the page: it comes back here.
  useEffect(() => {
    if (!busy && (document.activeElement === null || document.activeElement === document.body)) closeRef.current?.focus();
  }, [busy]);

  const compare = (id: string) => {
    if (compared?.id === id) return setCompared(null);
    void run(io.compare(path, id), (texts) => setCompared({ id, version: texts.version, current: texts.current }));
  };
  const restore = (id: string, force: boolean) => {
    if (list === null) return;
    void run(
      io.restore(path, id, list.mtimeMs, force),
      (next) => {
        setList(next);
        setCompared(null);
        setConflict(null);
        setDone("Restored. What the file held is now the first version of the list.");
      },
      (error) => {
        const changed = error instanceof FileIoError && error.reason === "conflict";
        if (changed) setConflict(id);
        return changed;
      },
    );
  };
  const erase = () => {
    if (!window.confirm(`Erase every version kept of "${path}"? The file itself is not changed. This cannot be undone.`)) return;
    void run(io.erase(path), (next) => {
      setList(next);
      setCompared(null);
      setConflict(null);
    });
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="file-versions"
        className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl bg-white p-5 text-sm text-zinc-700 shadow-2xl dark:bg-zinc-900 dark:text-zinc-300"
      >
        <h2 id={titleId} className="break-words text-base font-semibold text-zinc-900 dark:text-zinc-100">
          Versions of {path}
        </h2>
        <div className="mt-3 min-h-0 flex-1 overflow-auto">
          {list === null && problem === null && <p>Loading…</p>}
          {list?.versions.length === 0 && (
            <p>
              {list.enabled
                ? "No earlier content is kept. One is kept each time the agent changes this file, or you save it here."
                : "The configuration of this server keeps no versions (versions.enabled)."}
            </p>
          )}
          <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {list?.versions.map((version) => (
              <li key={version.id} className="py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <time dateTime={new Date(version.keptAt).toISOString()} className="font-medium text-zinc-900 dark:text-zinc-100">
                      {new Date(version.keptAt).toLocaleString()}
                    </time>{" "}
                    {before(version)} · {size(version.size)}
                    {version.missing && <span className="block text-xs">Too large to be kept.</span>}
                  </span>
                  {!version.missing && (
                    <>
                      <button type="button" className={plainButton} disabled={busy} aria-expanded={compared?.id === version.id} onClick={() => compare(version.id)}>
                        Compare
                      </button>
                      <a className={plainButton} href={downloadUrl(version.id)} download rel="noopener">
                        Download
                      </a>
                      {list.writable && (
                        <button type="button" className={plainButton} disabled={busy} onClick={() => restore(version.id, false)}>
                          Restore
                        </button>
                      )}
                    </>
                  )}
                </div>
                {conflict === version.id && (
                  <p role="alert" className="mt-2 text-red-700 dark:text-red-400">
                    The file changed since this list was shown.{" "}
                    <button type="button" className={plainButton} disabled={busy} onClick={() => restore(version.id, true)}>
                      Restore anyway
                    </button>
                  </p>
                )}
                {compared?.id === version.id && (
                  <div className="mt-2" data-testid="version-comparison">
                    <p className="mb-1 grid grid-cols-2 text-xs">
                      <span>This version</span>
                      <span>{compared.current === null ? "The file no longer exists" : "Now"}</span>
                    </p>
                    <SplitDiffBlock lines={diffLines(compared.version, compared.current ?? "")} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
        {problem && <p role="alert" className="mt-2 text-red-700 dark:text-red-400">{problem}</p>}
        {done && <p role="status" className="mt-2">{done}</p>}
        <div className="mt-4 flex justify-between gap-2">
          {list !== null && list.versions.length > 0 ? (
            <button type="button" className={`${plainButton} text-red-700 dark:text-red-400`} disabled={busy} onClick={erase}>
              Erase all…
            </button>
          ) : (
            <span />
          )}
          <button ref={closeRef} type="button" className={plainButton} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
