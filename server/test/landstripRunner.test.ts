/** Which landstrip can be called, and how: `landstripRunner.ts`. The real binaries' launches are in the `…Real` and `…Landstrip` files. */
import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { askLandstrip, landstripCommandLine, landstripLaunch } from "../src/landstripRunner.ts";
import { checkRunner } from "../src/terminalSandbox.ts";

const POSIX = process.platform !== "win32";
const reply = (parameters: object) => `${JSON.stringify({ parameters })}\0`;

describe("landstripCommandLine", () => {
  // openlore: scenario=ALandstripIsCalledTheWayItsVersionConfines spec=sandbox-runner-bash
  test("0.27 names the container shield, 0.22 and older name none, and so does a runner that tells no version", () => {
    assert.deepEqual(landstripCommandLine("landstrip 0.27.14\n", "linux"), { shields: ["container"] });
    for (const said of ["landstrip 0.22.11\n", "landstrip 0.20.26\n", "v24.1.0\n", ""]) assert.deepEqual(landstripCommandLine(said, "linux"), { shields: [] }, said);
  });

  // openlore: scenario=AnUncheckedLandstripIsRefused spec=sandbox-runner-bash
  test("the versions between, later ones, and 0.27 outside Linux are refused, naming the version", () => {
    for (const version of ["0.23.0", "0.24.12", "0.25.11", "0.26.4", "0.28.0", "1.9.9"]) {
      const line = landstripCommandLine(`landstrip ${version}\n`, "linux");
      assert.ok("unsupported" in line && line.unsupported.includes(version) && line.unsupported.includes("0.27.14"), version);
    }
    for (const platform of ["win32", "darwin"] as const) assert.ok("unsupported" in landstripCommandLine("landstrip 0.27.14\n", platform), platform);
  });

  test("outside Linux the refusal names the runner the documentation gives there, not another landstrip", () => {
    for (const [platform, runners] of [["win32", ['"mxc"']], ["darwin", ['"seatbelt"', '"mxc"']]] as const) {
      for (const version of ["0.24.12", "0.27.14"]) {
        const line = landstripCommandLine(`landstrip ${version}\n`, platform);
        assert.ok("unsupported" in line, platform);
        for (const said of [version, ...runners]) assert.ok(line.unsupported.includes(said), `${platform}: ${line.unsupported}`);
        assert.doesNotMatch(line.unsupported, /0\.22|use landstrip/, platform);
      }
    }
  });
});

describe("checkRunner, by landstrip's version", () => {
  const check = (version: string, doctor: string, calls: string[][] = []) =>
    checkRunner(process.execPath, async (_file, args) => {
      calls.push(args);
      return { stdout: args[0] === "--version" ? `landstrip ${version}\n` : doctor, stderr: "" };
    }, "linux");

  test("0.27's doctor is asked about the shield and its reply read", async () => {
    const calls: string[][] = [];
    assert.deepEqual(await check("0.27.14", reply({ ok: true, shields: ["container"] }), calls), { ok: true });
    assert.deepEqual(calls, [["--version"], ["doctor", "-s", "container"]]);
    const refused = await check("0.27.14", reply({ ok: false, shields: ["container"], error: "no landlock" }));
    assert.ok(!refused.ok && refused.reason.endsWith(": no landlock"), refused.ok ? "" : refused.reason);
  });

  test("an ok about no shield is not a confined host, whoever says it", async () => {
    assert.equal((await check("0.27.14", reply({ ok: true, shields: [] }))).ok, false);
    assert.equal((await check("0.22.11", reply({ ok: true, shields: [] }))).ok, false);
  });

  test("a refused version is not even asked for its self-check", async () => {
    const calls: string[][] = [];
    const result = await check("0.26.0", reply({ ok: true, shields: ["container"] }), calls);
    assert.ok(!result.ok && /0\.26\.0/.test(result.reason));
    assert.deepEqual(calls, [["--version"]]);
  });
});

describe("landstripLaunch", { skip: !POSIX && "the fake runner needs a shebang" }, () => {
  async function runner(t: { after(fn: () => Promise<void>): void }) {
    const dir = await mkdtemp(path.join(tmpdir(), "landstrip-version-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const file = path.join(dir, "landstrip");
    let at = 1_700_000_000;
    const say = async (version: string) => {
      await writeFile(file, `#!/bin/sh\necho "landstrip ${version}"\n`);
      await chmod(file, 0o755);
      await utimes(file, at, at++);
    };
    return { file, say };
  }

  // openlore: scenario=AReplacedLandstripIsAskedAgain spec=sandbox-runner-bash
  test("a binary replaced under a running server is asked again, and refused when it cannot confine", async (t) => {
    const { file, say } = await runner(t);
    await say("0.22.11");
    const env = { HOME: "/project" };
    assert.deepEqual(await landstripLaunch(file, "/p.json", ["/bin/sh"], env), { args: ["run", "-p", "/p.json", "--", "/bin/sh"], env });
    await say("0.26.0");
    await assert.rejects(landstripLaunch(file, "/p.json", ["/bin/sh"], env), /0\.26\.0/);
  });

  // openlore: scenario=LandstripsRecordsStayOutOfTheProject spec=sandbox-runner-bash
  test("0.27 keeps its records in a directory of the server's, and the command gets its own variable back", { skip: process.platform !== "linux" && "0.27 is Linux only" }, async (t) => {
    const { file, say } = await runner(t);
    await say("0.27.14");
    assert.deepEqual(await askLandstrip(file), { shields: ["container"] });
    const plain = await landstripLaunch(file, "/p.json", ["/bin/sh", "a"], { HOME: "/project" });
    assert.deepEqual(plain.args, ["run", "-s", "container", "-p", "/p.json", "--", "/usr/bin/env", "-u", "XDG_CACHE_HOME", "/bin/sh", "a"]);
    assert.equal(path.dirname(plain.env.XDG_CACHE_HOME!), tmpdir());
    const own = await landstripLaunch(file, "/p.json", ["/bin/sh"], { XDG_CACHE_HOME: "/data/cache" });
    assert.ok(own.args.includes("XDG_CACHE_HOME=/data/cache"));
    assert.equal(own.env.XDG_CACHE_HOME, plain.env.XDG_CACHE_HOME);
  });
});
