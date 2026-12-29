/**
 * Git remotes through the relay (issue #616): a confined command's git reaches an HTTPS host whose
 * credential the user saved, without the credential ever entering the sandbox and without git ever
 * asking a credential helper — which in MXC's container is an MSYS2 shell that cannot start.
 *
 * The remote is real: `git http-backend` behind a server that demands HTTP Basic, as a company's
 * Bitbucket does. The client is real git, configured as a confined command's git is.
 */
import assert from "node:assert/strict";
import { COMMAND_ENDED } from "../src/commandEnded.ts";
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { promisify } from "node:util";
import { startRegistryRelay, type RegistryRelay } from "../src/registryRelay.ts";
import { appendGitConfig, gitRelayConfig, MSYS_OBJECT_DIRECTORY_REFUSED, msysObjectNote } from "../src/terminalSandbox.ts";
import { confinedBashOperations } from "../src/confinedBash.ts";

const run = promisify(execFile);
const AUTH = `Basic ${Buffer.from("alice:s3cret").toString("base64")}`;
const WRONG = `Basic ${Buffer.from("alice:old").toString("base64")}`;

/** A git host behind HTTP Basic: `git http-backend` serves `root`, and every request is recorded. */
async function gitHost(root: string): Promise<{ origin: string; seen: Array<{ method: string; url: string; authorization?: string }>; close(): Promise<void> }> {
  const seen: Array<{ method: string; url: string; authorization?: string }> = [];
  const { stdout } = await run("git", ["--exec-path"]);
  const backend = path.join(stdout.trim(), process.platform === "win32" ? "git-http-backend.exe" : "git-http-backend");
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    seen.push({ method: req.method ?? "", url: req.url ?? "", ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}) });
    if (req.headers.authorization !== AUTH) return void res.writeHead(401, { "www-authenticate": 'Basic realm="host"' }).end("who are you");
    const url = new URL(req.url ?? "/", "http://host");
    const child = spawn(backend, [], {
      env: {
        ...process.env,
        GIT_PROJECT_ROOT: root,
        GIT_HTTP_EXPORT_ALL: "1",
        REMOTE_USER: "alice",
        REQUEST_METHOD: req.method ?? "GET",
        PATH_INFO: decodeURIComponent(url.pathname),
        QUERY_STRING: url.search.replace(/^\?/, ""),
        CONTENT_TYPE: req.headers["content-type"] ?? "",
        ...(req.headers["content-length"] ? { CONTENT_LENGTH: req.headers["content-length"] } : {}),
        ...(req.headers["content-encoding"] ? { HTTP_CONTENT_ENCODING: req.headers["content-encoding"] } : {}),
        ...(req.headers["git-protocol"] ? { GIT_PROTOCOL: String(req.headers["git-protocol"]) } : {}),
      },
    });
    req.pipe(child.stdin);
    const chunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.on("close", () => {
      const out = Buffer.concat(chunks);
      const split = out.indexOf("\r\n\r\n");
      const head = out.subarray(0, split).toString("latin1").split("\r\n");
      const headers: Record<string, string> = {};
      let status = 200;
      for (const line of head) {
        const at = line.indexOf(":");
        const name = line.slice(0, at).trim();
        const value = line.slice(at + 1).trim();
        if (name.toLowerCase() === "status") status = Number.parseInt(value, 10);
        else headers[name] = value;
      }
      res.writeHead(status, headers).end(out.subarray(split + 4));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { origin: `http://127.0.0.1:${(server.address() as { port: number }).port}`, seen, close: () => new Promise((resolve) => server.close(() => resolve())) };
}

/** A git command with only the configuration the confined shell gives it, and no way to prompt. */
function gitWith(entries: readonly (readonly [string, string])[], cwd: string, marker: string) {
  const env: Record<string, string> = { PATH: process.env.PATH ?? "", HOME: cwd, GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: path.join(cwd, "no-global") };
  if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  appendGitConfig(env, [
    // A helper that leaves a mark if git ever asks it: under MXC it would be an MSYS2 shell that cannot start.
    ["credential.helper", `!f() { echo asked >> '${marker.replaceAll("\\", "/")}'; cat >/dev/null; }; f`],
    ["user.name", "Agent"],
    ["user.email", "agent@example.invalid"],
    ...entries,
  ]);
  return (args: string[], at = cwd) => run("git", args, { cwd: at, env });
}

describe("git remotes through the relay", () => {
  let base: string;
  let repos: string;
  let host: Awaited<ReturnType<typeof gitHost>>;
  let relay: RegistryRelay;
  const asked: string[] = [];
  let approve = false;

  before(async () => {
    base = realpathSync(mkdtempSync(path.join(tmpdir(), "git-relay-")));
    repos = path.join(base, "remote");
    mkdirSync(path.join(repos, "team"), { recursive: true });
    await run("git", ["init", "--bare", "--initial-branch=main", path.join(repos, "team", "app.git")]);
    await run("git", ["--git-dir", path.join(repos, "team", "app.git"), "config", "http.receivepack", "true"]);
    // One commit on the remote to begin with.
    const seed = path.join(base, "seed");
    await run("git", ["init", "--initial-branch=main", seed]);
    writeFileSync(path.join(seed, "README.md"), "hello\n");
    await run("git", ["-C", seed, "-c", "user.name=Seed", "-c", "user.email=seed@example.invalid", "commit", "-qam", "seed", "--allow-empty"]);
    await run("git", ["-C", seed, "add", "README.md"]);
    await run("git", ["-C", seed, "-c", "user.name=Seed", "-c", "user.email=seed@example.invalid", "commit", "-qm", "readme"]);
    await run("git", ["-C", seed, "push", "-q", path.join(repos, "team", "app.git"), "main"]);
    host = await gitHost(repos);
    relay = await startRegistryRelay();
  });
  after(async () => {
    await relay?.close();
    await host?.close();
    rmSync(base, { recursive: true, force: true });
  });

  const configFor = (authorization: string, key = "project") =>
    gitRelayConfig([{ host: host.origin, authorization }], relay, "loopback", {
      key,
      askPush: async (target) => {
        asked.push(target);
        return approve;
      },
    });

  // openlore: scenario=GitRemotesAreRelayed spec=sandbox-runner-bash
  test("GitRemotesAreRelayed: clone and fetch reach the host with the credential added, which the command never holds", async () => {
    const work = path.join(base, "clone-a");
    mkdirSync(work);
    const marker = path.join(base, "helper-a");
    const entries = configFor(AUTH);
    assert.equal(entries[0][0], `url.${relay.url}/${entries[0][0].split("/")[3]}/${entries[0][0].split("/")[4]}/.insteadOf`);
    assert.equal(entries[0][1], `${host.origin}/`);
    assert.deepEqual(entries[1], [`http.${entries[0][0].slice(4, -".insteadOf".length)}.proxy`, ""], "the loopback route bypasses the user's proxy");
    const git = gitWith(entries, work, marker);
    await git(["clone", "-q", `${host.origin}/team/app.git`, "app"]);
    assert.equal(readFileSync(path.join(work, "app", "README.md"), "utf8"), "hello\n");
    await git(["fetch", "-q", "origin"], path.join(work, "app"));
    assert.equal(existsSync(marker), false, "no credential helper was asked");
    assert.ok(host.seen.every((request) => request.authorization === AUTH), "every request reached the host with the credential");
    assert.ok(!JSON.stringify(entries).includes("s3cret") && !JSON.stringify(entries).includes(AUTH.slice(6)), "the configuration a command gets holds no credential");
    assert.deepEqual(asked, [], "fetching is not asked about");
  });

  test("anything but git's smart HTTP is refused without reaching the host", async () => {
    const [[key]] = configFor(AUTH);
    const prefix = key.slice(4, -".insteadOf".length);
    const before = host.seen.length;
    for (const [method, url] of [["GET", `${prefix}team/app.git/HEAD`], ["GET", `${prefix}team/app.git/info/refs`], ["POST", `${prefix}team/app.git/info/refs`], ["PUT", `${prefix}team/app.git/git-receive-pack`]]) {
      const answer = await fetch(url, { method });
      assert.equal(answer.status, 405, `${method} ${url}`);
      assert.match(await answer.text(), /forwards git's smart HTTP only/);
    }
    assert.equal(host.seen.length, before);
  });

  // openlore: scenario=ARefusedCredentialStartsNoHelper spec=sandbox-runner-bash
  test("ARefusedCredentialStartsNoHelper: a credential the host refuses is a 403 that says where to update it, and no helper is asked", async () => {
    const work = path.join(base, "clone-b");
    mkdirSync(work);
    const marker = path.join(base, "helper-b");
    const git = gitWith(configFor(WRONG, "other-project"), work, marker);
    await assert.rejects(git(["clone", "-q", `${host.origin}/team/app.git`, "app"]), (error: { stderr: string }) => /403/.test(error.stderr));
    assert.equal(existsSync(marker), false, "git was never told to ask for a credential");
    const [[key]] = configFor(WRONG, "other-project");
    const answer = await fetch(`${key.slice(4, -".insteadOf".length)}team/app.git/info/refs?service=git-upload-pack`);
    assert.equal(answer.status, 403);
    assert.match(await answer.text(), new RegExp(`${host.origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} refused the credential pi-outpost keeps for it: update it in Settings, Accounts, Git hosts`));
  });

  // openlore: scenario=APushWaitsForTheUser spec=sandbox-runner-bash
  test("APushWaitsForTheUser: refused, nothing reaches the remote; approved, the push lands; the user is asked about pushes only", async () => {
    const work = path.join(base, "clone-c");
    mkdirSync(work);
    const marker = path.join(base, "helper-c");
    const git = gitWith(configFor(AUTH), work, marker);
    await git(["clone", "-q", `${host.origin}/team/app.git`, "app"]);
    const app = path.join(work, "app");
    writeFileSync(path.join(app, "change.txt"), "a change\n");
    await git(["add", "change.txt"], app);
    await git(["commit", "-qm", "change"], app);
    const remoteHead = async () => (await run("git", ["--git-dir", path.join(repos, "team", "app.git"), "rev-parse", "main"])).stdout.trim();
    const before = await remoteHead();
    asked.length = 0;

    approve = false;
    const posts = () => host.seen.filter((request) => request.method === "POST" && request.url.endsWith("/git-receive-pack")).length;
    await assert.rejects(git(["push", "-q", "origin", "main"], app), (error: { stderr: string }) => /403/.test(error.stderr));
    assert.equal(await remoteHead(), before, "the remote keeps its branch");
    assert.equal(posts(), 0, "nothing was sent");

    approve = true;
    await git(["push", "-q", "origin", "main"], app);
    assert.equal(await remoteHead(), (await git(["rev-parse", "HEAD"], app)).stdout.trim(), "the push landed");
    assert.deepEqual(asked, [`${host.origin}/team/app.git`, `${host.origin}/team/app.git`]);
    assert.equal(existsSync(marker), false);
  });

  // openlore: scenario=APushQuestionEndsWithItsGit spec=sandbox-approved-grants
  test("APushQuestionEndsWithItsGit: git gone, its question is over and approves nothing; another git's stays", async () => {
    const signals: AbortSignal[] = [];
    let answer!: (approved: boolean) => void;
    const [[key]] = gitRelayConfig([{ host: host.origin, authorization: AUTH }], relay, "loopback", {
      key: "gone",
      askPush: (_target, signal) => {
        signals.push(signal);
        return new Promise((resolve) => {
          if (signals.length === 1) answer = resolve;
          else resolve(false);
        });
      },
    });
    const url = `${key.slice(4, -".insteadOf".length)}team/app.git`;
    const git = new AbortController();
    const pushing = fetch(`${url}/info/refs?service=git-receive-pack`, { signal: git.signal }).catch(() => "gone");
    while (signals.length === 0) await new Promise((resolve) => setTimeout(resolve, 10));
    // The registration is shared: another command's git, ending, is not this one's end.
    const other = await fetch(`${url}/info/refs?service=git-receive-pack`);
    assert.equal(other.status, 403);
    await other.text();
    assert.equal(signals[0].aborted, false);
    git.abort();
    assert.equal(await pushing, "gone");
    while (!signals[0].aborted) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(signals[0].reason, COMMAND_ENDED);
    assert.equal(signals[1].aborted, false, "one answered is not aborted by its own end");
    // Too late: a yes to a git that is gone lets nothing through.
    answer(true);
    const late = await fetch(`${url}/git-receive-pack`, { method: "POST", body: "0000" });
    assert.equal(late.status, 403);
    await late.text();
  });

  test("a POST to git-receive-pack with no approved info/refs before it is refused", async () => {
    const [[key]] = configFor(AUTH, "a-third-project");
    const answer = await fetch(`${key.slice(4, -".insteadOf".length)}team/app.git/git-receive-pack`, { method: "POST", body: "0000" });
    assert.equal(answer.status, 403);
    assert.match(await answer.text(), /a push to .* that the user has not approved: nothing was sent/);
  });

  const LANDSTRIP = process.platform === "linux" ? process.env.LANDSTRIP_BIN : undefined;
  test("a confined command's git clones through the relay its shell is given, the credential never in its environment", { skip: !LANDSTRIP && "LANDSTRIP_BIN is not set (CI's Linux job sets it)" }, async () => {
    const root = path.join(base, "confined");
    mkdirSync(root);
    const ops = confinedBashOperations({
      runner: LANDSTRIP!,
      root,
      allowWrite: true,
      toolchains: { cacheDir: path.join(base, "cache"), env: {}, readable: [], carried: [], relayRoute: "loopback" },
      gitRelay: { key: "confined", hosts: async () => [{ host: host.origin, authorization: AUTH }], askPush: async () => false, relay: async () => relay },
    });
    let output = "";
    const result = await ops.exec(
      `export GIT_TERMINAL_PROMPT=0; git clone -q ${host.origin}/team/app.git app && cat app/README.md && env | grep -c '${AUTH.slice(6)}' || true`,
      root,
      { onData: (data) => (output += data.toString()) },
    );
    assert.equal(result.exitCode, 0, output);
    assert.match(output, /^hello\n0\n/, output);
  });

  test("under sandbox.allowedHosts the relay is reached through the command's proxy, which it keeps", () => {
    const entries = gitRelayConfig([{ host: "https://bitbucket.corp.example:8447", authorization: AUTH }], relay, "proxy", { key: "p", askPush: async () => false });
    assert.equal(entries.length, 1);
    assert.match(entries[0][0], /^url\.http:\/\/registry-relay\.pi-outpost\.invalid\/[0-9a-f]+\/[0-9a-f]{16}\/\.insteadOf$/);
    assert.equal(entries[0][1], "https://bitbucket.corp.example:8447/");
  });
});

describe("MSYS2's runtime failing in a command's output", () => {
  // openlore: scenario=AnMsysRuntimeFailureIsExplained spec=sandbox-runner-bash
  test("AnMsysRuntimeFailureIsExplained: the line git's dead helper leaves is recognised, and the note says what reaches the remote", () => {
    const line = "0 [main] sh (30960) D:\\WRK\\Scoop\\apps\\git\\2.55.0.5\\usr\\bin\\sh.exe: *** fatal error - NtCreateDirectoryObject(\\BaseNamedObjects\\msys-2.0S5-4346a4f7c2756ef3): 0xC0000022";
    assert.match(line, MSYS_OBJECT_DIRECTORY_REFUSED);
    assert.doesNotMatch("fatal: could not read Username", MSYS_OBJECT_DIRECTORY_REFUSED);
    assert.match(msysObjectNote(), /^\[pi-outpost\] git started an MSYS2 program \(its credential helper, or its shell\) that cannot run in this sandbox with this version of Git: .*Git for Windows 2\.98 or later.*Settings, Accounts, Git hosts.*run_outside_sandbox.*push or pull from outside the sandbox\.$/);
  });

  const LANDSTRIP = process.platform === "linux" ? process.env.LANDSTRIP_BIN : undefined;
  test("a confined command whose output carries it ends with the note, once", { skip: !LANDSTRIP && "LANDSTRIP_BIN is not set (CI's Linux job sets it)" }, async () => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), "git-relay-msys-")));
    try {
      const ops = confinedBashOperations({ runner: LANDSTRIP!, root, allowWrite: true });
      let output = "";
      const line = "*** fatal error - NtCreateDirectoryObject(\\BaseNamedObjects\\msys-2.0S5-1): 0xC0000022";
      await ops.exec(`printf '%s\\n' '${line}' '${line}'`, root, { onData: (data) => (output += data.toString()) });
      assert.equal(output.split(msysObjectNote()).length - 1, 1, output);
      assert.ok(output.trimEnd().endsWith(msysObjectNote()), output);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
