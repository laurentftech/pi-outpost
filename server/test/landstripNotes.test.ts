/**
 * What the agent reads of landstrip's own reports, and the startup line's account of the network.
 * The real runner's lines are `confinedNetworkLandstrip.test.ts`'s.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { landstripNote, landstripStderr } from "../src/confinedBash.ts";
import { landstripRefusal, landstripTerminalText } from "../src/sandboxRefusals.ts";
import { networkSummary, posixCacheFor, toolchainsFor } from "../src/sandbox.ts";
import { posixSandboxCache } from "../src/terminalSandbox.ts";
import { bunInstallNote } from "../src/confinedBash.ts";

// As landstrip 0.20.26 prints them (abridged to the fields read).
const BIND = '{"kind":"network","code":"NETWORK_DENIED","state":"info","query_id":"0","operation":"bind","target":"[::1]:0","syscall":"bind","errno":"EACCES","mechanism":"seccomp"}';
const WRITE = '{"kind":"filesystem","code":"FILESYSTEM_DENIED","state":"info","operation":"write","path":"/tmp/x/out.txt","suggested_grant":{"allowWrite":"/tmp/x/out.txt"},"mechanism":"seccomp"}';

describe("landstripNote", () => {
  // openlore: scenario=ALandstripRefusalIsToldInWords spec=sandbox-runner-bash
  test("a refusal becomes one line naming the operation and its target, and saying the command went on", () => {
    assert.equal(landstripNote(BIND), "[sandbox] refused bind [::1]:0: listening on a port is off in this sandbox. The command went on; judge it by its exit status and output.");
    assert.match(landstripNote(WRITE) ?? "", /^\[sandbox\] refused write \/tmp\/x\/out\.txt: outside what this sandbox allows\./);
  });

  test("anything else is left alone: program output, other JSON, landstrip's non-refusals, broken JSON", () => {
    for (const line of [
      "cat: secret.txt: Permission denied",
      '{"state":"info"}',
      '{"kind":"network","code":"NETWORK_ALLOWED","state":"info"}',
      '{"kind":"network","code":"NETWORK_DENIED","state":"error","operation":"connect"}',
      '{"kind":"network","code":"NETWORK_DENIED","state":"info"',
      "",
    ]) {
      assert.equal(landstripNote(line), undefined, line);
    }
  });
});

// As landstrip 0.22.6 prints them (measured: Ubuntu 24.04, WSL2): a stanza of key=value lines, then a blank line.
const WRITE_STANZA = [
  "kind=filesystem",
  "code=FILESYSTEM_DENIED",
  "state=info",
  "operation=write",
  "path=/home/u/work/.vscode",
  "requested_path=.vscode",
  "syscall=mkdir",
  "errno=EACCES",
  "reason=deny_match",
  "mechanism=seccomp",
  "pid=11852",
  "exe=/usr/bin/mkdir",
  "cwd=/home/u/work",
].join("\n");
const CONNECT_STANZA = ["kind=network", "code=NETWORK_DENIED", "state=info", "operation=connect", "target=1.1.1.1:80", "syscall=connect", "errno=EACCES", "mechanism=seccomp"].join("\n");

describe("landstripNote, landstrip 0.22's stanzas", () => {
  // openlore: scenario=ALandstripRefusalIsToldInWords spec=sandbox-runner-bash
  test("a stanza reads as the JSON line did: one line naming the operation and its target", () => {
    assert.match(landstripNote(WRITE_STANZA) ?? "", /^\[sandbox\] refused write \/home\/u\/work\/\.vscode: outside what this sandbox allows\./);
    assert.match(landstripNote(CONNECT_STANZA) ?? "", /^\[sandbox\] refused connect 1\.1\.1\.1:80: /);
  });

  test("a stanza that is no refusal, or no stanza at all, is left alone", () => {
    for (const text of ["kind=network\ncode=NETWORK_ALLOWED\nstate=info", "kind=network\ncode=NETWORK_DENIED\nstate=error", "kind=filesystem\nnot a pair", "PATH=/usr/bin", ""]) {
      assert.equal(landstripNote(text), undefined, text);
    }
  });
});

describe("landstripStderr, landstrip 0.22's stanzas", () => {
  function collect() {
    const chunks: string[] = [];
    const lines: string[] = [];
    const sink = landstripStderr((data) => chunks.push(data.toString()), (line) => lines.push(line));
    return { sink, text: () => chunks.join(""), lines };
  }

  test("a stanza split across chunks becomes one note, its blank line with it; the program's lines around it pass", () => {
    const { sink, text, lines } = collect();
    const raw = `mkdir: cannot create directory '.vscode': Permission denied\n${WRITE_STANZA}\n\n${CONNECT_STANZA}\n\nafter\n`;
    sink.write(Buffer.from(raw.slice(0, 90)));
    sink.write(Buffer.from(raw.slice(90).replace(/\n/g, "\r\n")));
    sink.end();
    // The program's own lines pass unchanged, their \r too: only landstrip's reports are rewritten.
    assert.equal(text(), `mkdir: cannot create directory '.vscode': Permission denied\n${landstripNote(WRITE_STANZA)}\n${landstripNote(CONNECT_STANZA)}\nafter\r\n`);
    assert.doesNotMatch(text(), /FILESYSTEM_DENIED|kind=/);
    assert.ok(lines.includes(WRITE_STANZA), "the whole stanza reaches the refusal log");
  });

  test("a run of key=value lines that is no refusal is written as it came; a stanza cut short by the end is still one note", () => {
    const { sink, text } = collect();
    sink.write(Buffer.from("kind=widget\nsize=3\nplain line\n"));
    sink.write(Buffer.from(CONNECT_STANZA));
    sink.end();
    assert.equal(text(), `kind=widget\nsize=3\nplain line\n${landstripNote(CONNECT_STANZA)}\n`);
  });
});

describe("landstripStderr", () => {
  function collect() {
    const chunks: string[] = [];
    const sink = landstripStderr((data) => chunks.push(data.toString()));
    return { sink, text: () => chunks.join("") };
  }

  test("a refusal split across chunks is rewritten once whole; other lines pass unchanged, in order", () => {
    const { sink, text } = collect();
    sink.write(Buffer.from("before\n" + BIND.slice(0, 30)));
    sink.write(Buffer.from(BIND.slice(30) + "\r\nafter\n"));
    sink.end();
    assert.equal(text(), `before\n${landstripNote(BIND)}\nafter\n`);
    assert.doesNotMatch(text(), /NETWORK_DENIED/);
  });

  test("the same refusal twice in one command is told once (pip's IPv6 probe), a different one still is", () => {
    const lines: string[] = [];
    const chunks: string[] = [];
    const sink = landstripStderr((data) => chunks.push(data.toString()), (line) => lines.push(line));
    sink.write(Buffer.from(`${BIND}\nok\n${BIND}\n${WRITE}\n`));
    sink.end();
    assert.equal(chunks.join(""), `${landstripNote(BIND)}\nok\n${landstripNote(WRITE)}\n`);
    assert.equal(lines.filter((line) => line === BIND).length, 2, "every refusal still reaches the refusal log");
  });

  test("an unfinished last line is written at the end, as it came", () => {
    const { sink, text } = collect();
    sink.write(Buffer.from("no newline"));
    assert.equal(text(), "", "held until its end arrives");
    sink.end();
    assert.equal(text(), "no newline");
  });
});

describe("networkSummary", () => {
  const base = { root: "/w", allowWrite: true, allowBash: true, readExceptions: [], bashRunner: "/usr/bin/sandbox-exec" } as never as Parameters<typeof networkSummary>[0];

  // openlore: scenario=TheStartupLineSaysAnEmptyListAsks spec=sandbox-runner-bash
  test("an empty list under host questions asks about every host; without questions it is closed", () => {
    assert.equal(networkSummary({ ...base, allowedHosts: [] }, process.platform, [], {}), "network: every host asked about");
    assert.equal(networkSummary({ ...base, allowedHosts: [], grants: "never" }, process.platform, [], {}), "network closed");
  });

  test("a list names its hosts, and says the others are asked about when they are; no list says nothing", () => {
    assert.equal(networkSummary({ ...base, allowedHosts: ["pypi.org", "github.com"] }, process.platform, [], {}), "network only to pypi.org, github.com, other hosts asked about");
    assert.equal(networkSummary({ ...base, allowedHosts: ["pypi.org"], grants: "never" }, process.platform, [], {}), "network only to pypi.org");
    assert.equal(networkSummary(base, process.platform, [], {}), undefined);
  });

  const mxc = { ...base, bashRunner: "mxc", cacheDir: "D:/cache" } as never as Parameters<typeof networkSummary>[0];
  const cache = ", sandbox cache D:/cache";

  // openlore: scenario=TheLineNamesTheAsyncioLimit spec=sandbox-runner-bash
  test("TheLineNamesTheAsyncioLimit: under MXC on Windows a closed loopback says asyncio cannot start", () => {
    assert.equal(networkSummary({ ...mxc, allowedHosts: ["pypi.org"], grants: "never" }, "win32", [], {}), `network only to pypi.org, loopback closed: Python's asyncio cannot start in the shell${cache}`);
    assert.equal(networkSummary({ ...mxc, hostLoopback: false }, "win32", [], {}), `loopback closed: Python's asyncio cannot start in the shell${cache}`);
  });

  test("under MXC on Windows a private network the user opened is named; closed, the default, it is not", () => {
    assert.equal(
      networkSummary({ ...mxc, privateNetwork: true }, "win32", [], {}),
      `loopback open: services listening on this machine are reachable, private network open: the intranet is reachable, and can reach a command${cache}`,
    );
    assert.doesNotMatch(networkSummary(mxc, "win32", [], {})!, /private network/);
    assert.doesNotMatch(networkSummary({ ...mxc, privateNetwork: true, allowedHosts: ["pypi.org"], grants: "never" }, "win32", [], {})!, /private network/, "under a proxy the list decides");
  });

  test("under MXC on Windows the line names the MSYS2 folders left out of PATH, and nothing when there are none", () => {
    const gitUsr = String.raw`C:\Program Files\Git\usr\bin`;
    assert.ok(networkSummary(mxc, "win32", [gitUsr])!.endsWith(`, MSYS2 folders left out of PATH, native programs first: ${gitUsr}`));
    assert.doesNotMatch(networkSummary(mxc, "win32", [])!, /MSYS2/);
  });

  test("under MXC on Windows an open loopback says what it reaches; elsewhere nothing is added", () => {
    assert.equal(networkSummary(mxc, "win32", [], {}), `loopback open: services listening on this machine are reachable${cache}`);
    assert.equal(networkSummary({ ...mxc, hostLoopback: true }, "win32", [], {}), `loopback open: services listening on this machine are reachable${cache}`);
    assert.equal(networkSummary(mxc, "linux", [], {}), undefined, "MXC on Linux: a process reaches its own loopback");
    assert.equal(networkSummary({ ...mxc, bashImage: "buildpack-deps:bookworm-scm" }, "win32", [], {}), undefined, "WSLC has its own network");
  });

  test("under MXC on Windows the line says commits sign through the relay when gpg is on the host, and are off when it is not", async () => {
    const home = await mkdtemp(path.join(tmpdir(), "git-home-"));
    const bin = await mkdtemp(path.join(tmpdir(), "bin-"));
    try {
      await writeFile(path.join(home, ".gitconfig"), "[commit]\n\tgpgsign = true\n");
      // No gpg on the host's search path: the shell's env turns the key off, and the line says so.
      const off = networkSummary(mxc, "win32", [], { USERPROFILE: home });
      assert.ok(off!.includes("commit.gpgsign off in the sandbox: GnuPG cannot run there — re-sign outside it"), off);
      // gpg reachable (a gpg.exe on PATH, as on Windows): commits sign through the server's relay.
      await writeFile(path.join(bin, "gpg.exe"), "");
      const on = networkSummary(mxc, "win32", [], { USERPROFILE: home, PATH: bin, PATHEXT: ".exe" });
      assert.ok(on!.includes("commit.gpgsign on: commits signed through pi-outpost's relay"), on);
      // The loopback closed, the relay is unreachable: off again.
      assert.ok(
        networkSummary({ ...mxc, hostLoopback: false }, "win32", [], { USERPROFILE: home, PATH: bin, PATHEXT: ".exe" })!.includes("off in the sandbox"),
        "hostLoopback false: the shim cannot reach the relay",
      );
      // gpg.format=ssh names another signer the relay does not take: off.
      await writeFile(path.join(home, ".gitconfig"), "[gpg]\n\tformat = ssh\n[commit]\n\tgpgsign = true\n");
      assert.ok(
        networkSummary(mxc, "win32", [], { USERPROFILE: home, PATH: bin, PATHEXT: ".exe" })!.includes("off in the sandbox"),
        "ssh format: the relay runs gpg's arguments only",
      );
      await rm(path.join(home, ".gitconfig"));
      assert.doesNotMatch(networkSummary(mxc, "win32", [], { USERPROFILE: home, PATH: bin, PATHEXT: ".exe" })!, /gpgsign/);
      assert.doesNotMatch(networkSummary(mxc, "win32", [], {})!, /gpgsign/, "no home named: nothing is read");
    } finally {
      await rm(home, { recursive: true, force: true });
      await rm(bin, { recursive: true, force: true });
    }
  });
});

describe("toolchainsFor", () => {
  const base = { root: "C:/w", allowWrite: true, allowBash: true, readExceptions: [] } as never as Parameters<typeof toolchainsFor>[0];

  test("on Windows only MXC's process container gets the sandbox cache; WSLC and other runners are unchanged", () => {
    const windows = toolchainsFor({ ...base, bashRunner: "mxc", cacheDir: "D:/cache" } as never, {}, "win32");
    assert.equal(windows?.toolchains.cacheDir, "D:/cache");
    assert.equal(toolchainsFor({ ...base, bashRunner: "mxc", bashImage: "buildpack-deps:bookworm-scm" } as never, {}, "win32"), undefined);
    assert.equal(toolchainsFor({ ...base, bashRunner: "C:/tools/landstrip.exe" } as never, {}, "win32"), undefined);
    assert.ok(toolchainsFor({ ...base, bashRunner: "mxc" } as never, {}, "win32")?.toolchains.cacheDir.endsWith("pi-outpost\\sandbox-cache"));
  });

  test("on macOS and Linux every runner gets the sandbox cache: Go, cargo, npm, uv and pip keep their downloads there, never in the project", () => {
    const linux = toolchainsFor({ ...base, root: "/w", bashRunner: "/opt/landstrip/bin/landstrip", cacheDir: "/c" } as never, {}, "linux")!;
    assert.equal(linux.toolchains.cacheDir, "/c");
    assert.deepEqual(linux.toolchains.env, {
      GOPATH: "/c/go", GOMODCACHE: "/c/go/pkg/mod", GOCACHE: "/c/go/build", CARGO_HOME: "/c/cargo",
      npm_config_cache: "/c/npm", UV_CACHE_DIR: "/c/uv", PIP_CACHE_DIR: "/c/pip", CLANG_MODULE_CACHE_PATH: "/c/clang-module-cache",
    });
    for (const runner of ["/usr/bin/sandbox-exec", "mxc"]) {
      assert.ok(toolchainsFor({ ...base, root: "/w", bashRunner: runner } as never, {}, "darwin")?.toolchains.cacheDir.endsWith("Library/Caches/pi-outpost/sandbox-cache"), runner);
    }
    assert.equal(toolchainsFor({ ...base, root: "/w", bashRunner: "mxc", bashImage: "img" } as never, {}, "linux"), undefined, "a WSLC container's mounts are its own");
    assert.equal(toolchainsFor({ ...base, root: "/w", allowBash: true } as never, {}, "linux"), undefined, "no runner, no confined shell");
  });

  test("the default cache is left out when it would hold the root, or sit in it; Linux takes an absolute XDG_CACHE_HOME", { skip: process.platform === "win32" ? "POSIX paths, compared as the server compares them there" : false }, () => {
    const cache = posixSandboxCache(process.env, "darwin");
    assert.equal(posixCacheFor({ root: `${cache}/project` } as never, {}, "darwin"), undefined, "a project inside the cache folder");
    assert.equal(posixCacheFor({ root: "/w" } as never, { agentDir: path.posix.dirname(cache) }, "darwin"), undefined, "the cache inside the agent directory");
    assert.equal(posixCacheFor({ root: "/w" } as never, {}, "darwin"), cache);
    assert.equal(posixSandboxCache({ XDG_CACHE_HOME: "/data/cache" }, "linux", "/home/node"), "/data/cache/pi-outpost/sandbox-cache");
    assert.equal(posixSandboxCache({ XDG_CACHE_HOME: "rel" }, "linux", "/home/node"), "/home/node/.cache/pi-outpost/sandbox-cache");
  });
});

describe("bunInstallNote", () => {
  // openlore: scenario=BunInstallsFailureIsExplained spec=sandbox-runner-bash
  test("says what fails, what still works, and to run the install outside without retrying", () => {
    const note = bunInstallNote();
    assert.match(note, /bun cannot install packages in this sandbox/);
    assert.match(note, /bun run, bun test and bun <file> work/);
    assert.match(note, /outside the sandbox; do not retry/);
  });
});

// As landstrip 0.27.12 prints them (abridged to the fields read): a NUL ends each, no line end.
const call = (method: string, parameters: object) => `${JSON.stringify({ method: `io.github.landstrip.Monitor.${method}`, parameters, oneway: true })}\0`;
const utf8 = (value: string) => ({ encoding: "utf8", value });
const WRITE_27 = call("ReportFilesystem", { operation: "write", path: utf8("/tmp/x/out.txt"), reason: "allow_miss" });
const BIND_27 = call("ReportNetwork", { operation: "bind", target: utf8("[::1]:0") });

describe("landstrip 0.27's messages", () => {
  function run(chunks: string[]) {
    const out: string[] = [];
    const refusals: unknown[] = [];
    const sink = landstripStderr((data) => out.push(data.toString()), (line) => refusals.push(landstripRefusal(line, "cmd", "linux")));
    for (const chunk of chunks) sink.write(Buffer.from(chunk));
    sink.end();
    return { out: out.join(""), refusals: refusals.filter((refusal) => refusal !== undefined) };
  }

  // openlore: scenario=ALandstripRefusalIsToldInWords spec=sandbox-runner-bash
  test("messages one after the other, after an unfinished line and before more output, are each a line, and recorded", () => {
    const { out, refusals } = run([`half a line${WRITE_27}${BIND_27}${WRITE_27}after\n`]);
    const lines = out.split("\n");
    assert.equal(lines.length, 5, out);
    assert.equal(lines[0], "half a line");
    assert.match(lines[1]!, /^\[sandbox\] refused write \/tmp\/x\/out\.txt: outside what this sandbox allows/);
    assert.match(lines[2]!, /^\[sandbox\] refused bind \[::1\]:0: listening on a port is off/);
    assert.equal(lines[3], "after");
    assert.deepEqual(refusals[0], { kind: "directory", target: "/tmp/x", access: "write", command: "cmd" });
    assert.equal((refusals[1] as { kind: string }).kind, "info");
  });

  test("cut anywhere, the output is the same", () => {
    const whole = `a${WRITE_27}b\n`;
    const expected = run([whole]).out;
    for (let at = 1; at < whole.length; at++) assert.equal(run([whole.slice(0, at), whole.slice(at)]).out, expected, `cut at ${at}`);
  });

  test("a program's own NULs and JSON pass unchanged", () => {
    for (const text of ["a\0b\0c\n", "a\0b", '{"method":"other"}\0\n', '{"method":"io.github.landstrip.Monitor.Report broken\n']) assert.equal(run([text]).out, text);
  });

  test("a path that is not text is told, never offered as a directory", () => {
    const { out, refusals } = run([call("ReportFilesystem", { operation: "write", path: { encoding: "hex", value: "2f746d702fff2f61" } })]);
    assert.match(out, /refused write \/tmp\//);
    assert.equal((refusals[0] as { kind: string }).kind, "info");
  });

  test("a launch landstrip could not make says why, without its JSON", () => {
    const { out } = run([call("Fail", { error: "io.github.landstrip.Sandbox.SandboxSetupFailed", parameters: { diagnostic: { message: "mount procfs: EPERM" } } })]);
    assert.equal(out, "[sandbox] landstrip could not run the command: mount procfs: EPERM (SandboxSetupFailed)\n");
  });
});

describe("landstripTerminalText", () => {
  // openlore: scenario=ATerminalShowsRefusalsInWords spec=terminal
  test("a message is one line in the terminal, whether it comes whole or cut", () => {
    const whole = `$ x\r\n${WRITE_27}$ `;
    const expected = "$ x\r\n[sandbox] refused write /tmp/x/out.txt\r\n$ ";
    // Cut within its first characters it is shown as it came: they are what a user may be typing.
    const start = whole.indexOf("{");
    for (let at = 0; at < whole.length; at++) {
      if (at > start && at < start + '{"method":"io.'.length) continue;
      const tell = landstripTerminalText();
      assert.equal(tell(whole.slice(0, at)) + tell(whole.slice(at)), expected, `cut at ${at}`);
    }
  });

  test("what is typed or shown is not held back: a brace, the start of JSON, a log holding a message", () => {
    const tell = landstripTerminalText();
    for (const typed of ["{", '{"', '{"method":', "a\0b"]) assert.equal(tell(typed), typed);
    const log = `${WRITE_27.slice(0, -1)}\r\nnext`;
    assert.equal(tell(log), log);
  });
});
