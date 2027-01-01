// The shape of .github/workflows/ci.yml that keeps CI off the scarce runners
// (openspec ci-runner-budget): one macOS job, whose checks all report; the Chromium e2e suite
// split into shards that together run every test once; `CI ok` waiting on every test job.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workflow = readFileSync(path.join(REPO, ".github/workflows/ci.yml"), "utf8").replace(/\r\n/g, "\n");

/** The workflow's jobs, by name: each one's lines as written, at two spaces under `jobs:`. */
function jobs(text) {
  const body = text.slice(text.indexOf("\njobs:\n") + "\njobs:\n".length);
  const result = new Map();
  let current;
  for (const line of body.split("\n")) {
    const named = /^ {2}([\w-]+):\s*$/.exec(line);
    if (named) {
      current = named[1];
      result.set(current, []);
    } else if (current && line.startsWith("    ")) {
      result.get(current).push(line);
    }
  }
  return new Map([...result].map(([name, lines]) => [name, lines.join("\n")]));
}

/** A job's steps: each `- ` item at six spaces, with its lines. */
function steps(job) {
  return job.split(/\n(?= {6}- )/).filter((step) => /^ {6}- /.test(step));
}

const ALL = jobs(workflow);
const MAC = /\bmacos-[\w.-]+/;

test("OnlyOneJobRunsOnMacos", () => {
  const onMac = [...ALL].filter(([, job]) => MAC.test(job));
  assert.deepEqual(
    onMac.map(([name]) => name),
    ["macos"],
    "a macOS label, in runs-on or a matrix, belongs to the macos job only",
  );
  assert.match(ALL.get("macos"), /^ {4}runs-on: macos-latest$/m);
});

test("MacChecksAllReport", () => {
  const macSteps = steps(ALL.get("macos"));
  const named = (name) => {
    const step = macSteps.find((s) => s.includes(`name: ${name}\n`));
    assert.ok(step, `the macos job has a step named "${name}"`);
    return step;
  };
  assert.match(named("Install"), /id: install/);
  const checks = {
    "Native terminal binding loads": /require\('node-pty'\)/,
    "macOS sandbox runners": /scripts\/mxc-macos\/test\.sh/,
    "npm install check": /npm run test:npm-install/,
    "Apple-silicon e2e specs": /test:e2e -- e2e\/sandbox-refusals-mxc-mac\.spec\.ts/,
    "Cross-browser and accessibility bench": /npm run test:webbench/,
  };
  for (const [name, runs] of Object.entries(checks)) {
    const step = named(name);
    assert.match(step, runs, `${name} runs what it says`);
    // Runs after an earlier check failed: guarded by !cancelled(), not the default success().
    assert.match(step, /if: \$\{\{ !cancelled\(\) && steps\.(install|build)\.outcome == 'success'/, `${name} reports even after an earlier failure`);
  }
  assert.match(named("Build"), /if: \$\{\{ !cancelled\(\) && steps\.install\.outcome == 'success'/);
});

/** The e2e job's shard numbers and the count its command divides by. */
function shards() {
  const job = ALL.get("e2e");
  assert.ok(job, "an e2e job");
  assert.match(job, /^ {4}runs-on: ubuntu-latest$/m);
  const list = /^ {8}shard: \[([\d, ]+)\]$/m.exec(job);
  assert.ok(list, "a shard matrix");
  const numbers = list[1].split(",").map((n) => Number(n.trim()));
  const command = /npm run test:e2e -- --shard=\$\{\{ matrix\.shard \}\}\/(\d+)$/m.exec(job);
  assert.ok(command, "the e2e command shards by matrix.shard");
  return { numbers, count: Number(command[1]) };
}

test("ShardsCoverTheSuite", async () => {
  const { numbers, count } = shards();
  assert.deepEqual(numbers, Array.from({ length: count }, (_, i) => i + 1), "one job per shard, 1..count");

  const cli = createRequire(import.meta.url).resolve("@playwright/test/cli");
  const list = async (...extra) => {
    const { stdout } = await promisify(execFile)(process.execPath, [cli, "test", "--config", path.join("e2e", "playwright.config.ts"), "--list", ...extra], {
      cwd: REPO,
      maxBuffer: 16 * 1024 * 1024,
    });
    return stdout
      .split(/\r?\n/)
      .filter((line) => line.includes(" › "))
      // A test is its file and its title. Its line is not part of it: on CI one listing of an
      // unchanged spec once reported other lines than the three that ran beside it (#676).
      .map((line) => line.trim().replace(/^(\S+?\.spec\.ts):\d+:\d+ › /, "$1 › "));
  };
  const [whole, ...parts] = await Promise.all([list(), ...numbers.map((n) => list(`--shard=${n}/${count}`))]);
  assert.ok(whole.length > 0, "the suite lists tests");
  const sharded = parts.flat();
  assert.equal(sharded.length, whole.length, "no test runs in two shards, none is left out");
  assert.deepEqual([...sharded].sort(), [...whole].sort());
  for (const part of parts) assert.ok(part.length > 0, "every shard has tests");
});

// A release runs the same suites on the tagged commit, and v0.94.0 stopped there: ci.yml let the
// agent's browser make its sandbox, release.yml did not.
test("every Ubuntu job that runs the server or e2e suites lets the agent's browser make its sandbox first, in CI and in a release", () => {
  const release = readFileSync(path.join(REPO, ".github/workflows/release.yml"), "utf8").replace(/\r\n/g, "\n");
  const suite = /npm test --workspace (server|\$\{\{ matrix\.suite \}\})|npm run test:e2e/;
  const ran = { ci: [], release: [] };
  for (const [file, all] of Object.entries({ ci: ALL, release: jobs(release) })) {
    for (const [name, job] of all) {
      const list = steps(job);
      const runs = list.findIndex((step) => suite.test(step));
      if (runs < 0 || !/ubuntu-/.test(job)) continue;
      ran[file].push(name);
      const allows = list.findIndex((step) => /^[^#\n]*sudo sysctl -w kernel\.apparmor_restrict_unprivileged_userns=0$/m.test(step));
      assert.ok(allows >= 0 && allows < runs, `${file}.yml, job ${name}: user namespaces are allowed before the suite`);
    }
  }
  assert.deepEqual(ran, { ci: ["check", "node-24", "e2e"], release: ["tests", "e2e"] });
});

test("every job runs Node 26, and node-24 the oldest Node the packages accept", () => {
  const engines = ["package.json", "server/package.json", "cli/package.json"].map((file) => JSON.parse(readFileSync(path.join(REPO, file), "utf8")).engines.node);
  const floor = /^\^(24\.\d+\.\d+) /.exec(engines[0])?.[1];
  assert.ok(floor, `engines accepts a Node 24: ${engines[0]}`);
  assert.deepEqual(new Set(engines), new Set([engines[0]]), "the packages accept the same versions");
  for (const [name, job] of ALL) {
    for (const [, version] of job.matchAll(/node-version: (\S+)/g)) assert.equal(version, name === "node-24" ? floor : "26", name);
  }
  assert.match(ALL.get("node-24"), /npm test --workspace server/);
});

test("CiOkWaitsForEveryShard", () => {
  const ciOk = ALL.get("ci-ok");
  const needs = /^ {4}needs: \[([^\]]+)\]$/m.exec(ciOk)[1].split(",").map((n) => n.trim());
  // Every job that tests the change, which `changes` gates. mxc-windows is a probe, not a
  // check: its runner image lacks what some of its suites need (see its comment).
  const gated = [...ALL].filter(([, job]) => /needs: changes$/m.test(job)).map(([name]) => name);
  for (const name of gated.filter((n) => n !== "mxc-windows")) assert.ok(needs.includes(name), `CI ok needs ${name}`);

  // A matrix job's result is "failure" when any of its jobs failed: one red shard is a red e2e.
  const script = /jq -e '([\s\S]*?)' > \/dev\/null/.exec(ciOk)[1];
  const results = (e2e) => JSON.stringify(Object.fromEntries(needs.map((name) => [name, { result: name === "e2e" ? e2e : "success" }])));
  const passes = (json) => {
    try {
      execFileSync("jq", ["-e", script], { input: json, stdio: ["pipe", "ignore", "ignore"] });
      return true;
    } catch {
      return false;
    }
  };
  assert.equal(passes(results("success")), true, "all green: CI ok passes");
  assert.equal(passes(results("failure")), false, "one shard failed: CI ok fails");
});
