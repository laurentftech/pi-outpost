/**
 * Three frictions a real agent turn showed (codestral, `-p`, MXC on Windows): Windows PowerShell's
 * missing `&&`, an access denied on the held `.git` answered with "run a diagnosis", and uv's
 * hard-link warning on every install.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { resolveShell } from "../src/config.ts";
import { heldPathNamedIn, heldPathNote, isWindowsPowerShell51 } from "../src/confinedBash.ts";
import { confinedEnvironment } from "../src/terminalSandbox.ts";

// Windows paths and Windows' executable lookup: the files are made where this host can stat them.
describe("PowerShell by name is PowerShell 7 where it is installed", { skip: process.platform !== "win32" ? "Windows shells" : false }, () => {
  const dirs: string[] = [];
  after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
  const folder = (...files: string[]) => {
    const dir = mkdtempSync(path.join(tmpdir(), "shells-"));
    dirs.push(dir);
    for (const file of files) writeFileSync(path.join(dir, file), "");
    return dir;
  };
  const id = (p: string) => p;

  test("pwsh.exe on the search path wins over powershell.exe, for either spelling", () => {
    const dir = folder("pwsh.exe", "powershell.exe");
    const env = { PATH: dir, ProgramFiles: path.join(dir, "none") };
    assert.equal(resolveShell("powershell", id, env, "win32"), path.join(dir, "pwsh.exe"));
    assert.equal(resolveShell("powershell.exe", id, env, "win32"), path.join(dir, "pwsh.exe"));
  });

  test("PowerShell 7's default installation counts even off the search path", () => {
    const files = folder();
    const program = path.join(files, "PowerShell", "7");
    mkdirSync(program, { recursive: true });
    writeFileSync(path.join(program, "pwsh.exe"), "");
    const only = folder("powershell.exe");
    assert.equal(resolveShell("powershell.exe", id, { PATH: only, ProgramFiles: files }, "win32"), path.join(program, "pwsh.exe"));
  });

  test("without PowerShell 7, Windows PowerShell; a full path names exactly the shell meant", () => {
    const dir = folder("powershell.exe");
    const env = { PATH: dir, ProgramFiles: path.join(dir, "none") };
    assert.equal(resolveShell("powershell.exe", id, env, "win32"), path.join(dir, "powershell.exe"));
    const seven = folder("pwsh.exe");
    const pinned = path.join(dir, "powershell.exe");
    assert.equal(resolveShell(pinned, id, { PATH: seven }, "win32"), pinned, "a path is kept, PowerShell 7 or not");
  });

  test("the agent is told about && only where the shell is Windows PowerShell 5.1", () => {
    assert.equal(isWindowsPowerShell51("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"), true);
    assert.equal(isWindowsPowerShell51("C:\\Program Files\\PowerShell\\7\\pwsh.exe"), false);
    assert.equal(isWindowsPowerShell51(undefined), false);
  });
});

describe("an access denied on a path held read-only names the grant to ask for", () => {
  const git = "C:\\work\\app\\.git";
  const vscode = "C:\\work\\app\\.vscode";

  test("git's own message (forward slashes) inside the held .git is recognised; a name that only starts the same is not", () => {
    const output = "fatal: Unable to create 'C:/work/app/.git/index.lock': Permission denied";
    assert.equal(heldPathNamedIn(output, [vscode, git], "win32"), git);
    assert.equal(heldPathNamedIn("cannot open C:\\work\\app\\.gitignore: Access is denied", [git], "win32"), undefined);
    assert.equal(heldPathNamedIn("Access to the path 'C:\\Work\\App\\.vscode\\tasks.json' is denied.", [git, vscode], "win32"), vscode);
    assert.equal(heldPathNamedIn("Permission denied", [git], "win32"), undefined);
  });

  test("the note says what is held and to ask run_with_grant for it, with no diagnosis", () => {
    const note = heldPathNote(git);
    assert.match(note, /C:\\work\\app\\\.git is read-only to this shell on purpose: the repository's metadata/);
    assert.match(note, /run_with_grant, asking write access to C:\\work\\app\\\.git/);
    assert.match(note, /No diagnosis is needed/);
    assert.match(heldPathNote(vscode), /settings an editor or tool runs as the user/);
  });
});

describe("uv copies into the project instead of trying a hard link from the sandbox's cache", () => {
  test("UV_LINK_MODE=copy beside the private uv cache", () => {
    const env = confinedEnvironment({ PATH: "/usr/bin" }, { root: "/work/app", tmp: "/tmp/b", shell: "/bin/bash", platform: "linux" });
    assert.equal(env.UV_LINK_MODE, "copy");
    assert.ok(env.UV_CACHE_DIR);
  });
});
