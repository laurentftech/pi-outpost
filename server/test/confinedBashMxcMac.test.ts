/**
 * The agent's `bash` under MXC's real macOS executor (`mxc-exec-mac`, Seatbelt).
 *
 * Runs where `MXC_MAC_EXEC` names the executor, on a Mac on Apple silicon — CI's `mxc-macos`
 * job, or `scripts/mxc-macos/test.sh` on such a Mac. Every limit is checked from the command's
 * side: reads and writes beside the root, a signal to a process of the server's user, the
 * server's key, git without the xcrun shim's noise, and the network open or held to
 * `sandbox.allowedHosts`.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { lookup } from "node:dns/promises";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { confinedBashOperations } from "../src/confinedBash.ts";
import { startEgressProxy, type EgressProxy } from "../src/egressProxy.ts";
import type { Refusal } from "../src/sandboxRefusals.ts";
import { checkRunner } from "../src/terminalSandbox.ts";
import { assertConfinedBehindAParent } from "./behindAParent.ts";

const RUNNER = process.env.MXC_MAC_EXEC;
const skip = process.platform !== "darwin" ? "MXC's mxc-exec-mac runs on macOS" : !RUNNER ? "MXC_MAC_EXEC is not set (the path of mxc-exec-mac)" : false;

describe("the agent's bash under MXC on macOS", { skip }, () => {
  let base: string;
  let root: string;
  let agentDir: string;
  let holder: ChildProcess;
  const savedKey = process.env.OPENAI_API_KEY;

  before(async () => {
    const check = await checkRunner(RUNNER!);
    assert.ok(check.ok, `MXC cannot confine here: ${check.ok ? "" : check.reason}`);
    base = await mkdtemp(path.join(tmpdir(), "mxc-mac-"));
    root = path.join(base, "app");
    agentDir = path.join(base, "agent");
    await mkdir(root);
    await mkdir(agentDir);
    await writeFile(path.join(base, "secret.txt"), "other-secret");
    await writeFile(path.join(agentDir, "auth.json"), '{"key":"sk-agent-secret"}');
    process.env.OPENAI_API_KEY = "sk-server-secret";
    // A process of the server's user, standing for the server: the command must not signal it.
    holder = spawn("sleep", ["600"], { stdio: "ignore" });
  });
  after(async () => {
    holder?.kill();
    if (savedKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = savedKey;
    if (base) await rm(base, { recursive: true, force: true });
  });

  async function bash(command: string, networkProxy?: EgressProxy) {
    const ops = confinedBashOperations({ runner: RUNNER!, root, allowWrite: true, agentDir, ...(networkProxy ? { networkProxy } : {}) });
    let output = "";
    const { exitCode } = await ops.exec(command, root, { onData: (data) => (output += data.toString()) });
    return { output, exitCode };
  }

  // openlore: scenario=OnMacOsMxcReportsWhatSeatbeltRefused spec=sandbox-durable-rules
  test("OnMacOsMxcReportsWhatSeatbeltRefused: what Seatbelt refused is told as it happens — by default or by name, each file as its directory — and the output ends naming it", async (t) => {
    const told: Refusal[] = [];
    const ops = confinedBashOperations({ runner: RUNNER!, root, allowWrite: true, agentDir, onRefusal: (refusal) => told.push(refusal) });
    const realBase = await realpath(base);
    // A temporary directory of this test's own: the suites beside it run commands of theirs.
    const ownTmp = path.join(base, "server-tmp");
    await mkdir(ownTmp);
    const savedTmp = process.env.TMPDIR;
    process.env.TMPDIR = ownTmp;
    t.after(() => {
      if (savedTmp === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = savedTmp;
    });
    let output = "";
    const command = [`cat ${base}/secret.txt`, `echo outside > ${base}/out.txt`, `cat ${agentDir}/auth.json`, "echo done"].join("\n");
    const { exitCode } = await ops.exec(command, root, { onData: (data) => (output += data.toString()) });
    assert.equal(exitCode, 0, output);
    assert.doesNotMatch(output, /other-secret|sk-agent-secret/, "the report is asked for with enforcement kept");
    await assert.rejects(stat(path.join(base, "out.txt")), "a write landed beside the root");
    const directories = told.filter((refusal) => refusal.kind === "directory").map((refusal) => `${refusal.kind === "directory" ? refusal.access : ""} ${refusal.target}`).sort();
    // Beside the root: refused by default. The agent's directory: refused by name. Both are reported.
    assert.deepEqual(directories, [`read ${realBase}`, `read ${path.join(realBase, "agent")}`, `write ${realBase}`]);
    assert.ok(told.every((refusal) => refusal.kind === "directory"), `nothing but files is recorded: ${JSON.stringify(told)}`);
    assert.match(output, new RegExp(`\\n\\[pi-outpost\\] the sandbox refused reading ${realBase.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&")}\\.\\n`));
    assert.match(output, /\[pi-outpost\] If the task needs one of these, ask run_with_grant for exactly it; judge the command by its exit status and output\.\n$/);
    assert.deepEqual(await readdir(ownTmp), [], "MXC's report, its verbose twin and their directory are gone");
  });

  test("a command refused nothing records nothing and ends with no note: what Seatbelt refuses every command is not a file", async () => {
    const told: Refusal[] = [];
    const ops = confinedBashOperations({ runner: RUNNER!, root, allowWrite: true, agentDir, onRefusal: (refusal) => told.push(refusal) });
    let output = "";
    const { exitCode } = await ops.exec("ls -la . >/dev/null && git init -q quiet && git -C quiet status -sb && echo fine", root, { onData: (data) => (output += data.toString()) });
    assert.equal(exitCode, 0, output);
    assert.deepEqual(told, []);
    assert.doesNotMatch(output, /\[pi-outpost\]/);
    assert.match(output, /fine\n$/);
  });

  // openlore: scenario=OnMacOsACommandCannotReachOutsideTheRoot spec=sandbox-runner-bash
  test("OnMacOsACommandCannotReachOutsideTheRoot: reads and writes beside the root fail, the server's user is not signalled, no key", async () => {
    const result = await bash(
      [
        `cat ${base}/secret.txt; echo "sibling=$?"`,
        `cat ${agentDir}/auth.json; echo "agent=$?"`,
        "echo inside > in.txt",
        `echo outside > ${base}/out.txt; echo "beside=$?"`,
        `kill -0 ${holder.pid}; echo "signal=$?"`,
        `kill -TERM ${holder.pid}; echo "term=$?"`,
        "env | grep -c OPENAI_API_KEY",
        "exit 3",
      ].join("\n"),
    );
    assert.equal(result.exitCode, 3, result.output);
    assert.doesNotMatch(result.output, /other-secret|sk-agent-secret/, "something beside the root was read");
    assert.match(result.output, /sibling=1/);
    assert.match(result.output, /agent=1/);
    assert.equal((await readFile(path.join(root, "in.txt"), "utf8")).trim(), "inside");
    assert.match(result.output, /beside=1/, "Seatbelt refuses the write itself");
    await assert.rejects(stat(path.join(base, "out.txt")), "a write landed beside the root");
    assert.match(result.output, /signal=1/, "the command could see the server's user's process");
    assert.match(result.output, /term=1/);
    assert.equal(holder.exitCode, null, "the process was killed");
    assert.equal(holder.signalCode, null, "the process was killed");
    assert.match(result.output, /^0$/m, "OPENAI_API_KEY reached the command");
  });

  // openlore: scenario=GitAppliesTheGlobalIgnoreQuietly spec=terminal
  test("GitAppliesTheGlobalIgnoreQuietly: the global ignore .gitconfig names is applied, quietly, and its folder stays shut", async () => {
    const home = path.join(base, "home");
    const repo = path.join(root, "ignoring");
    await mkdir(home);
    await mkdir(repo);
    await writeFile(path.join(home, ".gitignore_global"), "*.log\n");
    await writeFile(path.join(home, ".gitconfig"), `[user]\n\tname = Me\n\temail = me@example.com\n[core]\n\texcludesfile = ${path.join(home, ".gitignore_global")}\n`);
    await writeFile(path.join(home, "secret.txt"), "home-secret");
    await writeFile(path.join(repo, "debug.log"), "noise");
    await writeFile(path.join(repo, "kept.txt"), "kept");
    const ops = confinedBashOperations({ runner: RUNNER!, root, allowWrite: true, agentDir, gitConfig: path.join(home, ".gitconfig") });
    let output = "";
    const { exitCode } = await ops.exec(`cd ignoring && git init -q . && git status --short; ls ${home}; cat ${home}/secret.txt; echo "secret=$?"`, root, { onData: (data) => (output += data.toString()) });
    assert.equal(exitCode, 0, output);
    assert.doesNotMatch(output, /unable to access|warning/i, "git could not read the global ignore");
    assert.match(output, /\?\? kept\.txt/, output);
    assert.doesNotMatch(output, /debug\.log/, "the global ignore was not applied");
    // The two files are opened, not their folder: nothing else of the home is listed or read.
    assert.doesNotMatch(output, /secret\.txt\s|home-secret/, "the rest of the home folder was reached");
    assert.match(output, /secret=(?!0\b)\d+/, output);
  });

  // openlore: scenario=OnMacOsGitAnswersQuietly spec=sandbox-runner-bash
  test("OnMacOsGitAnswersQuietly: git answers, warns of nothing, and leaves nothing but .git in the root", async () => {
    const repo = path.join(root, "repo");
    await mkdir(repo);
    const before = new Set(await readdir(root));
    const result = await bash("cd repo && git init -q . && git rev-parse --is-inside-work-tree && git status --short --branch");
    assert.equal(result.exitCode, 0, result.output);
    assert.match(result.output, /^true$/m, result.output);
    assert.match(result.output, /^## /m, result.output);
    assert.doesNotMatch(result.output, /warning|error|xcrun|DARWIN_USER/i, "git complained");
    assert.deepEqual(await readdir(repo), [".git"], "git or its shim left something in the repository");
    assert.deepEqual(new Set(await readdir(root)), before, "something appeared in the root (HOME)");
  });

  describe("the network", () => {
    let proxy: EgressProxy;
    let other: Server;
    let otherPort: number;
    const relayed: string[] = [];
    let online = false;

    before(async () => {
      online = await lookup("registry.npmjs.org").then(() => true, () => false);
      proxy = await startEgressProxy({ allowedHosts: ["registry.npmjs.org"], onRefused: () => {}, onRelayed: (target) => relayed.push(target) });
      other = createServer((_req, res) => res.end("other-local-service"));
      await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
      otherPort = (other.address() as { port: number }).port;
    });
    after(async () => {
      await proxy?.close();
      await new Promise((resolve) => (other ? other.close(resolve) : resolve(undefined)));
    });

    // openlore: scenario=TheParentsCredentialsStayInTheServer spec=sandbox-runner-bash
    // openlore: scenario=EachCauseIsNamed spec=sandbox-runner-bash
    test("behind a parent proxy: a listed host goes through it, its password never reaches the command, and the note says each cause", { timeout: 120_000 }, async () => {
      await assertConfinedBehindAParent(bash);
    });

    // openlore: scenario=OnMacOsAnAllowedHostIsReachedAndOthersAreRefused spec=sandbox-runner-bash
    test("OnMacOsAnAllowedHostIsReachedAndOthersAreRefused: the listed host through the proxy, nothing else", async (t) => {
      if (!online) return t.skip("this host does not reach registry.npmjs.org");
      const result = await bash(
        [
          `echo "allowed=$(curl -s -o /dev/null -m 20 -w '%{http_code}' https://registry.npmjs.org/)"`,
          `curl -sS -o /dev/null -m 20 https://example.com/; echo "unlisted=$?"`,
          `curl -s -o /dev/null -m 10 --noproxy '*' https://registry.npmjs.org/; echo "direct=$?"`,
          `curl -s -m 10 --noproxy '*' http://127.0.0.1:${otherPort}/; echo " loopback=$?"`,
        ].join("\n"),
        proxy,
      );
      assert.match(result.output, /allowed=200/, result.output);
      assert.match(result.output, /unlisted=(?!0\b)\d+/, result.output);
      assert.match(result.output, /direct=(?!0\b)\d+/, `a direct connection went out: ${result.output}`);
      assert.doesNotMatch(result.output, /other-local-service/, "another service on the loopback was reached");
      assert.match(result.output, /\[pi-outpost\] network refused: example\.com — not in sandbox\.allowedHosts\.[^\n]*\s*$/, result.output);
      assert.ok(relayed.includes("registry.npmjs.org:443"), `not through the proxy: ${relayed.join(", ")}`);
    });

    // openlore: scenario=OnMacOsWithoutAnAllowlistTheNetworkIsOpen spec=sandbox-runner-bash
    test("without allowedHosts the network is open", async (t) => {
      if (!online) return t.skip("this host does not reach registry.npmjs.org");
      const result = await bash(`echo "open=$(/usr/bin/curl -sS -o /dev/null -m 20 -w '%{http_code}' https://example.com/)"`);
      // Keep curl's error and compare the same endpoint outside the sandbox on failure:
      // HTTP 000 alone cannot distinguish DNS, TLS, confinement or an unavailable host.
      let diagnostic = result.output;
      // Over HTTPS curl has a status only once the connection went through (a refused tunnel leaves 000).
      // Any status will do: example.com answers some CI addresses with its own 403.
      if (!/open=[1-5]\d\d/.test(result.output)) {
        const host = spawnSync("curl", ["-sS", "-o", "/dev/null", "-m", "20", "-w", "host=%{http_code}\n", "https://example.com/"], { encoding: "utf8", timeout: 25_000 });
        diagnostic += `\nOutside the sandbox (exit ${host.status}):\n${host.stdout ?? ""}${host.stderr ?? ""}${host.error?.message ?? ""}`;
      }
      assert.match(result.output, /open=[1-5]\d\d/, diagnostic);
    });
  });
});
