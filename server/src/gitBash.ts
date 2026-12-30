/**
 * Git Bash as the agent's shell under MXC on Windows: which installation a path names, whether its
 * MSYS2 runtime supports the container, and what a command needs that Git Bash alone lacks there.
 *
 * Git Bash could not start in MXC's container until Git for Windows 2.98 (microsoft/mxc#1061). Whether
 * one runs is decided by the confinement canary, never here: this module chooses paths and words.
 */
import { closeSync, fstatSync, openSync, readFileSync } from "node:fs";
import path from "node:path";
import type { ToolInstallationReader } from "./terminalSandbox.ts";

/** The MSYS2 runtime: every program beside it needs it to start. */
export const MSYS_RUNTIME = "msys-2.0.dll";

/** The first Git for Windows whose runtime supports MXC's container: what a refusal tells the user to install. */
export const CONFINABLE_GIT_VERSION = "2.98";

/**
 * The first release candidate that can run there. It has one of the two fixes: 6 starts in 600 failed with
 * `0xC0000142`, measured on Windows 11 26300.10253, and none with the second fix.
 */
const USABLE_GIT_CANDIDATE = "2.98.0-rc1";

/**
 * A message of the fix that lets the runtime start in a container every time
 * (git-for-windows/msys2-runtime#155). The version cannot tell: 3.6.12 is reported with and without it.
 */
const CONTAINER_SUPPORT_MARKER = "cannot reserve the cygheap";

const examined = new Map<string, { size: number; modified: number; supported: boolean }>();

/**
 * Whether the MSYS2 runtime in a folder supports MXC's container, read from the file itself — once
 * per file, and again when an update replaces it. Undefined when there is none, or it cannot be read.
 */
export function runtimeSupportsContainer(folder: string): boolean | undefined {
  const file = path.join(folder, MSYS_RUNTIME);
  let open: number | undefined;
  try {
    // One open file, so that what is dated is what is read, even while an update replaces it.
    open = openSync(file, "r");
    const { size, mtimeMs: modified } = fstatSync(open);
    const known = examined.get(file);
    if (known && known.size === size && known.modified === modified) return known.supported;
    const supported = readFileSync(open).includes(CONTAINER_SUPPORT_MARKER);
    examined.set(file, { size, modified, supported });
    return supported;
  } catch {
    return undefined;
  } finally {
    if (open !== undefined) closeSync(open);
  }
}

/** A Git Bash installation: its folder, the shell itself, and the folders its programs are found in. */
export interface GitBash {
  root: string;
  /** `usr\bin\bash.exe`: `bin\bash.exe` only starts it. */
  bash: string;
  /** First on a command's search path, as in Git Bash itself: `usr\bin`, then `cmd` for this Git's own `git`. */
  searchPath: string[];
}

/**
 * The Git Bash a shell's path names, by its `bin\bash.exe` or its `usr\bin\bash.exe`; undefined for
 * any other shell — busybox, PowerShell, WSL's `System32\bash.exe`.
 */
export function gitBashInstallation(shell: string | undefined, reader: Pick<ToolInstallationReader, "isFile">): GitBash | undefined {
  if (shell === undefined || !path.win32.isAbsolute(shell)) return undefined;
  const win = path.win32;
  const named = win.normalize(shell);
  if (win.basename(named).toLowerCase() !== "bash.exe") return undefined;
  const bin = win.dirname(named);
  if (win.basename(bin).toLowerCase() !== "bin") return undefined;
  const above = win.dirname(bin);
  const root = win.basename(above).toLowerCase() === "usr" ? win.dirname(above) : above;
  const usrBin = win.join(root, "usr", "bin");
  const bash = win.join(usrBin, "bash.exe");
  if (!reader.isFile(bash) || !reader.isFile(win.join(usrBin, MSYS_RUNTIME))) return undefined;
  const cmd = win.join(root, "cmd");
  return { root, bash, searchPath: [usrBin, ...(reader.isFile(win.join(cmd, "git.exe")) ? [cmd] : [])] };
}

/** Why a Git Bash whose runtime lacks the fix gives the agent no shell, and what to do. */
export function oldGitBashReason(bash: string): string {
  return (
    `${bash} is too old for this sandbox: its MSYS2 runtime cannot start in MXC's container, or not every time. ` +
    `Install Git for Windows ${CONFINABLE_GIT_VERSION} or later (its release candidate ${USABLE_GIT_CANDIDATE} runs, but about 1 start in 100 fails: try again), or name powershell.exe as "sandbox.bashShell"`
  );
}

/** The file `BASH_ENV` names, in the command's private directory. */
export const GIT_BASH_PREPARE_FILE = "prepare.sh";

/**
 * Run by bash before the command, as `BASH_ENV`: makes the folder the runtime maps `/tmp` to. MXC
 * names it (`<LOCALAPPDATA>\Packages\sandbox.{…}\AC\Temp`) only once the container exists, and makes
 * none. Reached from the private directory by a relative path, so that no folder above is entered.
 * Outside the command's own file: the line numbers in its errors stay its own.
 */
export const GIT_BASH_PREPARE = [
  "unset BASH_ENV",
  "if [ ! -d /tmp ]; then",
  "  __po=${LOCALAPPDATA//\\\\//}",
  '  (cd "$TMPDIR" && mkdir -p "Packages/${__po##*/Packages/}/Temp") 2>/dev/null',
  "  unset __po",
  "fi",
  "",
].join("\n");

/** A Windows path as the value of `BASH_ENV`, which bash expands before it opens the file. */
export function bashEnvValue(file: string): string {
  return file.replace(/[\\$`]/g, (character) => (character === "\\" ? "/" : `\\${character}`));
}

/**
 * Standard error without the runtime's warning that `/tmp` is missing, written before bash reads
 * anything: that one line, at the very start. The same words later, or on standard output, are the command's.
 */
export function withoutMissingTmpWarning(write: (data: Buffer) => void): { write(data: Buffer): void; flush(): void } {
  const warning = "bash.exe: warning: could not find /tmp, please create!";
  let held: Buffer | undefined = Buffer.alloc(0);
  const release = (data: Buffer) => {
    held = undefined;
    if (data.length > 0) write(data);
  };
  return {
    write(data) {
      if (held === undefined) return write(data);
      held = Buffer.concat([held, data]);
      const text = held.toString("latin1").toLowerCase();
      if (!text.startsWith(warning)) {
        if (!warning.startsWith(text)) release(held);
        return;
      }
      const rest = held.subarray(warning.length);
      const end = /^\r?\n/.exec(rest.subarray(0, 2).toString("latin1"));
      if (end) release(rest.subarray(end[0].length));
      else if (rest.length > 0 && rest.toString("latin1") !== "\r") release(held);
    },
    flush() {
      if (held === undefined) return;
      release(held.toString("latin1").toLowerCase().trimEnd() === warning ? Buffer.alloc(0) : held);
    },
  };
}

const MKDIR_MARK = "PI_OUTPOST_MKDIR";

/**
 * Whether `mkdir -p` takes an absolute path inside the project: tried on the project itself, which
 * exists, so nothing is written. GNU mkdir enters the folders above it all the same.
 */
export const MKDIR_PROBE = `if mkdir -p "$PWD" 2>/dev/null; then echo "${MKDIR_MARK} works"; else echo "${MKDIR_MARK} refused"; fi`;

const mkdirAnswers = new Map<string, Promise<boolean>>();

/**
 * Whether `mkdir -p` with an absolute path is refused in this shell: GNU mkdir enters each folder
 * above, and Windows before November 2026 refuses to enter a read-only one (microsoft/mxc#1467).
 * Tried once per shell for the life of the server; a shell that gives no answer is asked again.
 */
export function mkdirRefusesAbsolutePaths(bash: string, run: (command: string) => Promise<string>): Promise<boolean> {
  const key = bash.toLowerCase();
  const known = mkdirAnswers.get(key);
  if (known) return known;
  const answer = run(MKDIR_PROBE)
    .catch(() => "")
    .then((output) => {
      const said = new RegExp(`^${MKDIR_MARK} (works|refused)\\s*$`, "m").exec(output)?.[1];
      if (said === undefined) mkdirAnswers.delete(key);
      return said === "refused";
    });
  mkdirAnswers.set(key, answer);
  return answer;
}

/** Said to the agent with its shell, where `mkdirRefusesAbsolutePaths`. */
export const MKDIR_ADVICE =
  "In this shell `mkdir -p` fails with an absolute path (`cannot create directory '/c': Permission denied`), even inside the project: give it a path relative to the working directory. Plain `mkdir`, `touch`, `cp` and `rm` take absolute paths.";
