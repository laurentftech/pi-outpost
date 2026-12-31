import { useEffect, useId, useState } from "react";
import { projectAutomationIn, type SandboxGrantDecision, type SandboxGrantRequest } from "@pi-outpost/shared";
import { DANGER_SURFACE, REQUEST_ANSWERS, REQUEST_HEIGHT, REQUEST_SURFACE, REQUEST_WHOLE_LINE, requestButton, requestPrimaryButton } from "./requestStyles";

interface SandboxGrantDialogProps {
  request: SandboxGrantRequest;
  onRespond: (id: string, decision: SandboxGrantDecision) => void;
  /** Whether the server can hear an answer. Without it, one would be lost and look given. */
  connected?: boolean;
}


/** When it is refused; or, the connection lost, why it cannot be answered now. */
function Deadline({ request, connected }: { request: SandboxGrantRequest; connected: boolean }) {
  return (
    <span data-testid="sandbox-grant-deadline" className={`mr-auto text-xs text-zinc-600 dark:text-zinc-400 ${REQUEST_WHOLE_LINE}`}>
      {connected ? `Refused if unanswered by ${until(request.expiresAt)}` : "Reconnecting: you can answer once the connection is back"}
    </span>
  );
}

const until = (epoch: number) => new Date(epoch).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/**
 * The user is asked about something beyond the sandbox: the agent asking to run a command with
 * directories outside it (nothing runs before the answer), or a running command connecting to a
 * host the sandbox does not list (that connection waits for the answer; the agent did not ask).
 *
 * Raised by the server alone, for its own shell — never by an extension, whose dialogs are
 * `ExtensionDialog`. What it shows is what will run: the command as given, every target with its
 * access, then the agent's reason, set apart as its words. "For this session" is a second,
 * deliberate choice and never the default. The dialog closes when the server says the request is
 * resolved — answered here, in another tab, expired or aborted — not when a button is pressed.
 */
export function SandboxGrantDialog({ request, onRespond, connected = true }: SandboxGrantDialogProps) {
  const headingId = useId();
  const [answered, setAnswered] = useState<SandboxGrantDecision | null>(null);

  // A new request in the same place starts unanswered. So does one still shown once the connection
  // is back: the server has no answer to it, the last one was lost with the connection.
  useEffect(() => setAnswered(null), [request.id, connected]);

  function answer(decision: SandboxGrantDecision) {
    if (answered || !connected) return;
    setAnswered(decision);
    onRespond(request.id, decision);
  }

  const locked = answered !== null || !connected;
  const { hosts, directories } = request.grant;
  const connection = request.kind === "connection";
  if (request.kind === "browser") return <BrowserDialog request={request} headingId={headingId} locked={locked} connected={connected} answer={answer} />;
  if (request.kind === "outside") return <OutsideDialog request={request} headingId={headingId} locked={locked} connected={connected} answer={answer} />;
  // The project automation a write grant reaches (`.vscode`, `.claude`, …), named in the warning.
  const automation = directories.map((directory) => (directory.access === "write" ? projectAutomationIn(directory.path) : undefined)).find(Boolean);
  return (
    <section
      role="region"
      aria-labelledby={headingId}
      data-testid="sandbox-grant-dialog"
      data-request-id={request.id}
      className={`flex ${REQUEST_HEIGHT} flex-col overflow-hidden rounded-xl border ${REQUEST_SURFACE}`}
    >
      <div data-testid="sandbox-grant-details" className="min-h-0 overflow-y-auto overscroll-contain break-words p-4">
        <h2 id={headingId} className="mb-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          {connection ? `A running command is connecting to ${hosts.join(", ")}` : "The agent asks to run a command beyond its sandbox"}
        </h2>

        <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">{connection ? "The running command" : "Command"}</div>
        <pre
          data-testid="sandbox-grant-command"
          className="mb-3 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-md bg-white p-2 font-mono text-xs text-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
        >
          {request.command}
        </pre>

        <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">{connection ? "It is waiting to reach" : "It would also reach"}</div>
        <ul data-testid="sandbox-grant-targets" className="mb-3 list-disc pl-5 text-sm text-zinc-800 dark:text-zinc-200">
          {hosts.map((host) => (
            <li key={`host:${host}`}>
              host <code className="break-all font-mono">{host}</code>
            </li>
          ))}
          {directories.map((directory) => (
            <li key={`dir:${directory.path}`}>
              {directory.access === "write" ? "read and write" : "read"} <code className="break-all font-mono">{directory.path}</code>
            </li>
          ))}
        </ul>

        {directories.some((directory) => directory.access === "write" && /[\\/]\.git([\\/]|$)/.test(directory.path)) && (
          <p data-testid="sandbox-grant-git" className="mb-3 rounded-md bg-amber-100 p-2 text-xs text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
            This is the repository's <code className="font-mono">.git</code>: a command allowed to write it can change what git runs — its
            hooks and configuration — for you too, later, outside the sandbox. A commit needs it; for this session is enough.
          </p>
        )}

        {automation && (
          <p data-testid="sandbox-grant-automation" className="mb-3 rounded-md bg-amber-100 p-2 text-xs text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
            <code className="font-mono">{automation}</code> is what an editor or tool runs: a command allowed to write it can change what an
            editor or tool runs — tasks, hooks, settings — for you too, later, outside the sandbox. Allow it when you asked for this setup.
          </p>
        )}

        {request.overridesReadOnly && (
          <p data-testid="sandbox-grant-overrides" className="mb-3 rounded-md bg-amber-100 p-2 text-xs text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
            Writing is off in this project's sandbox: allowing this lets the command write there anyway.
          </p>
        )}

        {connection ? (
          <p data-testid="sandbox-grant-reason" className="mb-4 text-sm text-zinc-600 dark:text-zinc-400">
            Not in this sandbox's allowed hosts. The agent did not ask for it: the command connected, and waits for your answer.
          </p>
        ) : (
          <>
            <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">The agent says</div>
            <blockquote data-testid="sandbox-grant-reason" className="mb-4 border-l-2 border-zinc-300 pl-2 text-sm italic text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
              {request.reason}
            </blockquote>
          </>
        )}
      </div>
      <div className={REQUEST_ANSWERS}>
        <Deadline request={request} connected={connected} />
        {request.offersRules && (
          // A rule outlasts the session and the server: set apart, never the default, and saying so.
          <button
            type="button"
            className={requestButton}
            disabled={locked}
            title="Refuse, and refuse it from now on in this project without asking. Revoke it from the shell's lock."
            onClick={() => answer("always-refuse")}
          >
            Always refuse
          </button>
        )}
        <button type="button" className={requestButton} disabled={locked} onClick={() => answer("refuse")}>
          Refuse
        </button>
        {request.offersRules && (
          <button
            type="button"
            className={requestButton}
            disabled={locked}
            title="Allow, and allow it from now on in this project without asking, across sessions and restarts. Revoke it from the shell's lock."
            onClick={() => answer("always-allow")}
          >
            Always allow
          </button>
        )}
        <button type="button" className={requestButton} disabled={locked} onClick={() => answer("session")}>
          Allow for this session
        </button>
        <button type="button" className={`${requestPrimaryButton} ${REQUEST_WHOLE_LINE}`} disabled={locked} onClick={() => answer("once")}>
          {connection ? "Allow for this command" : "Allow once"}
        </button>
      </div>
    </section>
  );
}

/**
 * The agent asks to run a command outside the sandbox altogether (`run-outside-the-sandbox`): by the
 * user's own shell, with every right and credential they have. Said so first, in the heading and in
 * a warning, since the answer is not about a folder or a host but about the command itself. "Run once"
 * is the default; "always" is offered only on the prefix the server checked a rule may take, and
 * names it. No session-wide answer.
 */
function OutsideDialog({
  request,
  headingId,
  locked,
  connected,
  answer,
}: {
  request: SandboxGrantRequest;
  headingId: string;
  locked: boolean;
  connected: boolean;
  answer: (decision: SandboxGrantDecision) => void;
}) {
  return (
    <section
      role="region"
      aria-labelledby={headingId}
      data-testid="sandbox-grant-dialog"
      data-request-id={request.id}
      data-kind="outside"
      className={`flex ${REQUEST_HEIGHT} flex-col overflow-hidden rounded-xl border ${DANGER_SURFACE}`}
    >
      <div data-testid="sandbox-grant-details" className="min-h-0 overflow-y-auto overscroll-contain break-words p-4">
        <h2 id={headingId} className="mb-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          The agent asks to run a command outside the sandbox
        </h2>
        <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">Command</div>
        <pre
          data-testid="sandbox-grant-command"
          className="mb-3 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-md bg-white p-2 font-mono text-xs text-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
        >
          {request.command}
        </pre>
        <p data-testid="sandbox-grant-outside" className="mb-3 rounded-md bg-red-100 p-2 text-xs text-red-900 dark:bg-red-900/50 dark:text-red-200">
          It runs with no sandbox: as you, with everything you can read, write and sign in to — your files, your credentials, your network.
          Allow it only if you would run this command yourself.
        </p>
        <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">The agent says</div>
        <blockquote data-testid="sandbox-grant-reason" className="mb-4 border-l-2 border-zinc-300 pl-2 text-sm italic text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
          {request.reason}
        </blockquote>
      </div>
      <div className={REQUEST_ANSWERS}>
        <Deadline request={request} connected={connected} />
        <button type="button" className={requestButton} disabled={locked} onClick={() => answer("refuse")}>
          Refuse
        </button>
        {request.offersRules && request.prefix && (
          <button
            type="button"
            className={requestButton}
            disabled={locked}
            title="Run it, and from now on run every simple command starting with these words outside the sandbox without asking, in this project. Revoke it from the shell's lock."
            onClick={() => answer("always-allow")}
          >
            Always for <code className="font-mono">{request.prefix}</code>
          </button>
        )}
        <button type="button" className={`${requestPrimaryButton} ${request.offersRules && request.prefix ? REQUEST_WHOLE_LINE : ""}`} disabled={locked} onClick={() => answer("once")}>
          Run once
        </button>
      </div>
    </section>
  );
}

/** The agent asks to open a page: a file of the project, or a server of this machine. */
function BrowserDialog({ request, headingId, locked, connected, answer }: { request: SandboxGrantRequest; headingId: string; locked: boolean; connected: boolean; answer: (decision: SandboxGrantDecision) => void }) {
  const server = /^http:/.test(request.command);
  return (
    <section
      role="region"
      aria-labelledby={headingId}
      data-testid="sandbox-grant-dialog"
      data-kind="browser"
      data-request-id={request.id}
      className={`flex ${REQUEST_HEIGHT} flex-col overflow-hidden rounded-xl border ${REQUEST_SURFACE}`}
    >
      <div data-testid="sandbox-grant-details" className="min-h-0 overflow-y-auto overscroll-contain break-words p-4">
        <h2 id={headingId} className="mb-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          The agent asks to open a page in a browser it controls
        </h2>
        <pre data-testid="sandbox-grant-command" className="mb-3 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-md bg-white p-2 font-mono text-xs text-zinc-800 dark:bg-zinc-950 dark:text-zinc-200">
          {request.command}
        </pre>
        <p className="mb-3 text-sm text-zinc-700 dark:text-zinc-300">
          {server ? "The page will be able to use this server, and whatever the server itself reaches. " : "The page will be able to read the project's files. "}
          It reaches nothing else, and has none of your cookies or passwords. You will see it here, and can take it over or stop it.
        </p>
        <div className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">The agent says</div>
        <blockquote data-testid="sandbox-grant-reason" className="border-l-2 border-zinc-300 pl-2 text-sm italic text-zinc-600 dark:border-zinc-700 dark:text-zinc-400">
          {request.reason}
        </blockquote>
      </div>
      <div className={REQUEST_ANSWERS}>
        <Deadline request={request} connected={connected} />
        <button type="button" className={requestButton} disabled={locked} onClick={() => answer("refuse")}>
          Refuse
        </button>
        <button type="button" className={requestButton} disabled={locked} onClick={() => answer("session")}>
          Allow for this session
        </button>
        <button type="button" className={`${requestPrimaryButton} ${REQUEST_WHOLE_LINE}`} disabled={locked} onClick={() => answer("once")}>
          Allow once
        </button>
      </div>
    </section>
  );
}
