import type { SandboxGrantNotice } from "@pi-outpost/shared";

interface SandboxGrantNoticesProps {
  notices: SandboxGrantNotice[];
  onDismiss: (id: string) => void;
  /** Whether the server can hear it. */
  connected?: boolean;
}

/** What the question was about: the hosts, the directories, or leaving the sandbox. */
function subject({ kind, grant, command }: SandboxGrantNotice): string {
  if (kind === "outside") return "running a command outside the sandbox";
  if (kind === "browser") return `opening ${command}`;
  return [...grant.hosts, ...grant.directories.map((directory) => directory.path)].join(", ");
}

function explanation(notice: SandboxGrantNotice): string {
  if (notice.cause === "unattended") return "was not shown: no browser was connected to this project. It was refused.";
  const until = notice.quietUntil === undefined ? undefined : new Date(notice.quietUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return `was not answered, so it was refused.${until ? ` Until ${until}, new connections to it are refused without asking, unless you choose to be asked again.` : ""}`;
}

/**
 * The questions nobody answered. A refused question otherwise leaves its only trace in the output
 * of a command, where "refused" and "never asked" read alike. Each stays until the server says it
 * is dismissed, here or in another tab; dismissing one about a host has it asked about again.
 */
export function SandboxGrantNotices({ notices, onDismiss, connected = true }: SandboxGrantNoticesProps) {
  if (notices.length === 0) return null;
  return (
    <ul role="status" aria-label="Unanswered sandbox questions" data-testid="sandbox-grant-notices" className="mx-auto mb-2 flex max-h-[20dvh] max-w-3xl flex-col gap-2 overflow-y-auto">
      {notices.map((notice) => (
        <li
          key={notice.id}
          data-cause={notice.cause}
          className="flex items-center justify-between gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
        >
          <span className="min-w-0 break-words" title={notice.command}>
            A question about <code className="break-all font-mono">{subject(notice)}</code> {explanation(notice)}
          </span>
          <button type="button" className="shrink-0 text-xs underline disabled:opacity-50" disabled={!connected} onClick={() => onDismiss(notice.id)}>
            {notice.cause === "unanswered" ? "Ask me again" : "Dismiss"}
          </button>
        </li>
      ))}
    </ul>
  );
}
