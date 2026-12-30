/**
 * The extensions compiled into the program, in Settings, apart from the packages below them: these have no version to
 * update to and nothing to remove, as they change with the program. One turned off, replaced or that failed says so.
 */
import type { BuiltInExtensionInfo } from "@pi-outpost/shared";

function status({ version, state, installed, reason }: BuiltInExtensionInfo): string {
  const own = version === undefined ? "" : `${version}, `;
  switch (state) {
    case "loaded":
      return version ?? "in use";
    case "off":
      return `${own}turned off`;
    case "replaced":
      return `${own}not used: the installed ${installed === undefined ? "copy" : `version, ${installed},`} runs instead`;
    case "failed":
      return `${own}did not load: ${reason ?? "see the server's log"}`;
  }
}

export function BuiltInExtensions({ extensions }: { extensions: readonly BuiltInExtensionInfo[] }) {
  if (extensions.length === 0) return null;
  return (
    <div className="mt-3 text-xs" data-testid="built-in-extensions">
      <div className="mb-1 font-medium text-zinc-600 dark:text-zinc-400">Built into this program</div>
      <ul className="space-y-1">
        {extensions.map((extension) => (
          <li key={extension.name} data-testid="built-in-extension" className="rounded bg-zinc-50 px-2 py-1 dark:bg-zinc-800">
            <div className={`truncate font-medium ${extension.state === "loaded" ? "text-zinc-700 dark:text-zinc-200" : "text-zinc-500 dark:text-zinc-400"}`}>
              {extension.name}
            </div>
            <div
              className={`break-words ${extension.state === "failed" ? "text-red-700 dark:text-red-400" : "text-zinc-500 dark:text-zinc-400"}`}
              data-testid="built-in-extension-status"
            >
              {status(extension)}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-zinc-500 dark:text-zinc-400">They change with the program: a new one brings their new versions.</p>
    </div>
  );
}
