/** Under a finished turn: the files the agent wrote, each opening its content or its earlier versions. */
import { useState } from "react";
import type { TurnFile, TurnFiles } from "../util/turnFiles";

function Lines({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="shrink-0 font-mono">
      <span className="text-emerald-700 dark:text-emerald-400">+{added}</span>{" "}
      <span className="text-red-700 dark:text-red-400">−{removed}</span>
    </span>
  );
}

/** The sum of the edits. Nothing as soon as one file was written whole: a part would pass for the whole. */
function total(files: readonly TurnFile[]): { added: number; removed: number } | undefined {
  const sum = { added: 0, removed: 0 };
  for (const { lines } of files) {
    if (!lines) return undefined;
    sum.added += lines.added;
    sum.removed += lines.removed;
  }
  return sum;
}

export function TurnFilesRow({ files, commands, onOpenFile, onShowVersions }: TurnFiles & { onOpenFile: (path: string) => void; onShowVersions: (path: string) => void }) {
  const [open, setOpen] = useState(false);
  const sum = total(files);
  return (
    <div data-testid="turn-files" className="rounded-lg border border-zinc-200 text-xs text-zinc-600 dark:border-zinc-800/80 dark:text-zinc-400">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-1.5 text-left">
        <span className="shrink-0 font-medium">
          {files.length} {files.length === 1 ? "file" : "files"} written
        </span>
        {sum && <Lines {...sum} />}
        {!open && <span className="min-w-0 truncate font-mono">{files.map(({ path }) => path.split(/[\\/]/).pop()).join(", ")}</span>}
        <span aria-hidden className="ml-auto">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <div className="border-t border-zinc-200 px-3 py-1.5 dark:border-zinc-800/80">
          <ul>
            {files.map(({ path, outside, lines }) => (
              <li key={path} className="flex items-center gap-2 py-0.5">
                {outside ? (
                  <span className="min-w-0 break-all font-mono" title="Outside this project's files">{path}</span>
                ) : (
                  <button type="button" onClick={() => onOpenFile(path)} className="min-w-0 break-all text-left font-mono underline hover:text-zinc-900 dark:hover:text-zinc-100">
                    {path}
                  </button>
                )}
                {lines && <Lines {...lines} />}
                {!outside && (
                  <button type="button" onClick={() => onShowVersions(path)} aria-label={`Versions of ${path}`} className="ml-auto shrink-0 underline hover:text-zinc-900 dark:hover:text-zinc-100">
                    versions
                  </button>
                )}
              </li>
            ))}
          </ul>
          {commands && <p className="pt-1">Other files may have changed: commands, or tools that do not say what they write, ran too.</p>}
        </div>
      )}
    </div>
  );
}
