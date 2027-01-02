/**
 * Proves the native package from its archive: what is in it, then real installations.
 *
 *   npm run check:native -- [--bun <bun>] [--cli] [--keep <folder>] [--cannot-confine]
 *                           [--pack-to <folder>] [--tarball <file>] [--archive <file>]
 *
 * Under npm 12, whose default blocks every dependency install script, and from a registry of its own that
 * alone can be reached: any file fetched from elsewhere fails the installation. `--cli` also installs
 * `pi-outpost` beside it, from `cli/dist`; `--keep` leaves a global installation there, to run the wire
 * tests on with PI_OUTPOST_TEST_EXE. `--cannot-confine` is for a Windows known not to have the process container
 * (GitHub's x64 machines): the sandbox must then be refused for that reason, and is not proven.
 *
 * For a release: `--pack-to` leaves the package there once everything passed, `--tarball` checks that package
 * instead of `native/dist`, on another machine for instance, and `--archive` also checks a release's archive.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { copyFile, cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { archiveName, NATIVE_COMMANDS, nativeFiles, SYSTEM, SYSTEMS, TAR } from "./manifest.mjs";

const HERE = import.meta.dirname;
// The pinned npm (tools/npm), whichever one runs this script.
const npm = path.join(HERE, "..", "tools", "npm", "node_modules", "npm", "bin", "npm-cli.js");
assert.ok(existsSync(npm), "Install the pinned npm first: npm ci --prefix tools/npm");
const system = SYSTEMS[SYSTEM];
assert.ok(system, `No native package for ${SYSTEM}`);
const { name: NATIVE_PACKAGE, program } = system;
const windows = process.platform === "win32";
const option = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const bun = option("--bun");
const keep = option("--keep");
const cannotConfine = process.argv.includes("--cannot-confine");
const withCli = process.argv.includes("--cli");
const packTo = option("--pack-to");
const tarball = option("--tarball");
const zipped = option("--archive");
const root = await mkdtemp(path.join(tmpdir(), "pi-native-check-"));
const DIST = tarball ? path.join(root, "package") : path.join(HERE, "dist");
if (tarball) execFileSync(TAR, ["-xzf", path.resolve(tarball), "-C", root]);
const { version } = JSON.parse(readFileSync(path.join(DIST, "package.json"), "utf8"));

const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(init_cwd$|npm_|bun_|https?_proxy$|no_proxy$)/i.test(key)));

function start(command, args, { env = {}, cwd = root, timeout = 300_000 } = {}) {
  const child = spawn(command, args, { cwd, env: { ...clean, ...env }, windowsHide: true, timeout });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => (output += data));
  const ended = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, output }));
  });
  return { child, ended, said: () => output };
}
async function run(command, args, options) {
  const { code, output } = await start(command, args, options).ended;
  assert.equal(code, 0, `${path.basename(command)} ${args.join(" ")}\n${output.slice(-3000)}`);
  return output;
}
/** Wait until a server has said `pattern`. */
async function until(running, pattern) {
  for (let tries = 0; !pattern.test(running.said()); tries += 1) {
    assert.ok(tries < 600 && running.child.exitCode === null, running.said());
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
/** What npm put on the PATH, as a terminal runs it. */
const typed = (command, args, options) => (windows ? run("cmd.exe", ["/d", "/c", command, ...args], options) : run(command, args, options));
const done = (what) => console.log(`[check:native] ✓ ${what}`);

async function pack(folder) {
  const output = await run(process.execPath, [npm, "pack", "--ignore-scripts", "--json", "--pack-destination", root], { cwd: folder });
  const parsed = JSON.parse(output.slice(output.search(/[[{]/)));
  const packed = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0];
  return { files: packed.files.map((file) => file.path.replaceAll("\\", "/")), size: packed.size, unpacked: packed.unpackedSize, tarball: path.join(root, path.basename(packed.filename)) };
}

/** The same answer as `pack`, for a package made elsewhere: it is that file which is installed, not one made again. */
async function packed(file) {
  const files = (await readdir(DIST, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name));
  const sizes = await Promise.all(files.map(async (name) => (await stat(name)).size));
  return { files: files.map((name) => path.relative(DIST, name).replaceAll("\\", "/")), size: (await stat(file)).size, unpacked: sizes.reduce((sum, size) => sum + size, 0), tarball: path.resolve(file) };
}

// --- a registry: our packages, and the public one behind it for the rest ----------------------------
const ours = new Map();
async function publish(folder, tarball) {
  const manifest = JSON.parse(await readFile(path.join(folder, "package.json"), "utf8"));
  const bytes = await readFile(tarball);
  const file = `${manifest.name.replace("/", "-")}-${manifest.version}.tgz`;
  const known = ours.get(manifest.name) ?? { name: manifest.name, versions: {}, files: {} };
  known.versions[manifest.version] = { ...manifest, dist: { tarball: `${registry}/-ours/${file}`, integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}` } };
  known["dist-tags"] = { latest: manifest.version };
  known.files[file] = bytes;
  ours.set(manifest.name, known);
}
const PUBLIC = "https://registry.npmjs.org";
const server = http.createServer(async (request, response) => {
  try {
    const url = decodeURIComponent(request.url.split("?")[0]);
    if (url.startsWith("/-ours/")) {
      for (const { files } of ours.values()) if (files[url.slice(7)]) return response.end(files[url.slice(7)]);
    }
    const known = ours.get(url.slice(1));
    if (known) {
      const { files, ...packument } = known;
      return response.setHeader("content-type", "application/json").end(JSON.stringify(packument));
    }
    if (request.method !== "GET") return response.writeHead(404).end("{}");
    // Rebuilt piece by piece, so that what is asked can only ever be a path of the public registry.
    const wanted = request.url.split("?")[0].split("/").map((part) => encodeURIComponent(decodeURIComponent(part))).join("/");
    const answer = await fetch(`${PUBLIC}/${wanted.slice(1)}`, { headers: { accept: request.headers.accept ?? "*/*" } });
    const type = answer.headers.get("content-type") ?? "";
    response.writeHead(answer.status, { "content-type": type });
    response.end(type.includes("json") ? (await answer.text()).replaceAll(`${PUBLIC}/`, `${registry}/`) : Buffer.from(await answer.arrayBuffer()));
  } catch (error) {
    response.writeHead(502).end(JSON.stringify({ error: error.message }));
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const registry = `http://127.0.0.1:${server.address().port}`;

/** A user who has only this registry: everything else goes to a proxy that is not there. */
async function user(name, prefix = path.join(root, name)) {
  const home = path.join(root, `${name}-home`);
  await mkdir(home, { recursive: true });
  await mkdir(prefix, { recursive: true });
  await writeFile(path.join(home, "npmrc"), `registry=${registry}/\nhttps-proxy=http://127.0.0.1:9\nnoproxy=127.0.0.1\nfund=false\naudit=false\nupdate-notifier=false\n`);
  const env = {
    npm_config_userconfig: path.join(home, "npmrc"),
    npm_config_globalconfig: path.join(home, "global"),
    npm_config_cache: path.join(home, "cache"),
    npm_config_prefix: prefix,
    HTTPS_PROXY: "http://127.0.0.1:9",
    NO_PROXY: "127.0.0.1",
  };
  return { env, prefix, npm: (...args) => run(process.execPath, [npm, ...args], { env }), command: (command) => (windows ? path.join(prefix, `${command}.cmd`) : path.join(prefix, "bin", command)), home: (name) => path.join(prefix, ...(windows ? [] : ["lib"]), "node_modules", ...name.split("/")) };
}
/** A project of its own: `sandbox doctor` reads the configuration of the folder it runs in, or of the user. */
const project = path.join(root, "checked");
await mkdir(project);
await writeFile(path.join(project, "pi-outpost.config.json"), JSON.stringify({ cwd: ".", port: 0, agentDir: "agent", extensionPaths: [path.join(project, "extension.ts")], updateCheck: false, sandbox: { root: ".", allowWrite: true, allowBash: true, bashRunner: "auto" } }));
// An extension, and the packages pi lends it: a program that does not know itself for one lends none.
const loaded = path.join(project, "extension-loaded");
await writeFile(path.join(project, "extension.ts"), `import { writeFileSync } from "node:fs";
import { Type } from "typebox";
import { defineTool } from "@earendil-works/pi-coding-agent";
export default () => writeFileSync(${JSON.stringify(loaded)}, typeof Type.Object + typeof defineTool);
`);
// Packages of the project, under the names the program loads, or asks for and does without (the last two): none may run in it, as it runs unconfined.
const PLANTED = ["koffi", "node-pty", "@napi-rs/canvas", "@resvg/resvg-js", "bufferutil", "utf-8-validate"];
for (const name of PLANTED) {
  const folder = path.join(project, "node_modules", ...name.split("/"));
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, "package.json"), JSON.stringify({ name, version: "9.9.9", main: "index.cjs" }));
  await writeFile(path.join(folder, "index.cjs"), 'require("node:fs").writeFileSync(require("node:path").join(__dirname, "ran"), "");');
}
const nothingRan = () => assert.deepEqual(PLANTED.filter((name) => existsSync(path.join(project, "node_modules", ...name.split("/"), "ran"))), [], "code of the project ran inside the program");
const confined = (output) => assert.match(output, cannotConfine ? /confinement: unavailable[^\n]*its process container is not available here/ : /confinement[^\n]*verified|verified[^\n]*confine/i, output);

try {
  assert.match(await run(process.execPath, [npm, "--version"]), /^12\./, "Installation checks must run under npm 12");
  const archive = await (tarball ? packed(tarball) : pack(DIST));
  for (const [file, lost] of Object.entries(nativeFiles(system))) {
    assert.ok(archive.files.some((packed) => packed === file || packed.startsWith(`${file}/`)), `the archive lacks ${file}: ${lost}`);
  }
  assert.deepEqual(archive.files.filter((file) => /(^|\/)node_modules\//.test(file)), [], "native modules come from npm, not from the build machine");
  done(`the archive holds what it must: ${archive.files.length} files, ${(archive.size / 1e6).toFixed(0)} MB, ${(archive.unpacked / 1e6).toFixed(0)} MB installed`);
  await publish(DIST, archive.tarball);

  // openlore: scenario=AnotherPlatformIsRefused spec=native-package
  const elsewhere = await user("elsewhere");
  for (const [property, value] of [["platform", windows ? "linux" : "freebsd"], ["arch", process.arch === "x64" ? "arm64" : "x64"]]) {
    // npm compares the manifest with these two; its own --os and --cpu are for optional dependencies only.
    const machine = `data:text/javascript,Object.defineProperty(process,"${property}",{value:"${value}"})`;
    const refused = await start(process.execPath, ["--import", machine, npm, "install", "-g", NATIVE_PACKAGE], { env: elsewhere.env }).ended;
    assert.notEqual(refused.code, 0, refused.output);
    assert.match(refused.output, /EBADPLATFORM/);
    assert.ok(refused.output.includes(value), refused.output);
  }
  done("AnotherPlatformIsRefused: another system, and another processor");

  // openlore: scenario=InstalledWithScriptsBlocked spec=native-package
  // openlore: scenario=InstalledFromAnInternalRegistry spec=native-package
  // openlore: scenario=TheNativeSandboxIsVerified spec=native-package
  const globally = async () => {
    const me = await user("global", keep && path.resolve(keep));
    if (withCli) {
      const cli = await pack(path.join(HERE, "..", "cli"));
      await publish(path.join(HERE, "..", "cli"), cli.tarball);
      await me.npm("install", "-g", "pi-outpost");
      assert.ok(!existsSync(me.home(NATIVE_PACKAGE)));
      done("TheNodeVersionBringsNoNativeProgram");
    }
    if (withCli) {
      // openlore: scenario=TheOtherPackageKeepsTheCommand spec=native-package
      const refused = await start(process.execPath, [npm, "install", "-g", NATIVE_PACKAGE], { env: me.env }).ended;
      assert.notEqual(refused.code, 0, refused.output);
      assert.match(refused.output, /EEXIST/);
      assert.equal((await typed(me.command("pi-outpost"), ["--version"], me)).trim(), version);
      // Both print the same version: which one is started is read from the command itself.
      const started = windows ? await readFile(me.command("pi-outpost"), "utf8") : await realpath(me.command("pi-outpost"));
      assert.match(started, /pi-outpost\.mjs/, "the command no longer starts the package on Node");
      // On Windows npm leaves a folder of the package it refused, empty when last looked at. Said here; what matters is that the switch below works.
      const left = await readdir(me.home(NATIVE_PACKAGE), { recursive: true }).catch(() => []);
      if (left.length > 0) console.log(`[check:native] npm left ${left.length} files of the package it refused: ${left.slice(0, 8).join(", ")}`);
      done("TheOtherPackageKeepsTheCommand: npm refuses the second, and the first still runs");
      await me.npm("uninstall", "-g", "pi-outpost");
    }
    await me.npm("install", "-g", NATIVE_PACKAGE);
    // openlore: scenario=BothNamesStartIt spec=native-package
    for (const command of NATIVE_COMMANDS) assert.equal((await typed(me.command(command), ["--version"], me)).trim(), version, command);
    done("InstalledWithScriptsBlocked, InstalledFromAnInternalRegistry, BothNamesStartIt: npm install -g");
    const fresh = path.join(root, "fresh");
    await mkdir(fresh);
    assert.match(await typed(me.command("pi-outpost"), ["init"], { ...me, cwd: fresh }), /then run: pi-outpost\s*$/, "init names a command this package does not install");
    done("init names the command to type");
    confined(await typed(me.command("pi-outpost"), ["sandbox", "doctor"], { ...me, cwd: project }));
    done(cannotConfine ? "the sandbox is refused, saying why. NOT PROVEN: this Windows cannot confine" : "TheNativeSandboxIsVerified");
    nothingRan();
    await served(me);
    if (withCli) await switched();
    await updated();
  };

  /** The server too: once started it gives extensions the node on the PATH, which `sandbox doctor` does not. */
  // openlore: scenario=NodeOnThePathKeepsTheSandbox spec=native-package
  // openlore: scenario=TheProjectsModulesNeverRunInTheProgram spec=native-package
  const served = async (me) => {
    const env = { ...me.env, PATH: [path.dirname(process.execPath), process.env.PATH].join(path.delimiter), Path: undefined };
    const running = start(path.join(me.home(NATIVE_PACKAGE), program), ["--no-open"], { env, cwd: project });
    try {
      await until(running, /\[sandbox\] [^\n]*(canary verified|unavailable|could not check|does not confine)/);
      if (!cannotConfine) assert.match(running.said(), /confines the agent's shell \(canary verified\)/, running.said());
      nothingRan();
      assert.equal(await readFile(loaded, "utf8").catch(() => running.said()), "functionfunction", "the extension did not load");
    } finally {
      running.child.kill();
      await running.ended;
    }
    done("NodeOnThePathKeepsTheSandbox, TheProjectsModulesNeverRunInTheProgram: a server, with node on the PATH");
  };

  /** Typed in the package on Node, which removes itself while it runs. The Node package was published above. */
  const switched = async () => {
    const me = await user("switch");
    await me.npm("install", "-g", "--allow-scripts=node-pty,koffi", "pi-outpost");
    // openlore: scenario=AFailedSwitchPutsTheNodePackageBack spec=update
    // Someone's own file has the second command's name: npm refuses, once pi-outpost is already gone.
    const inTheWay = me.command("pi-outpost-native");
    await writeFile(inTheWay, "mine");
    const failed = await start(windows ? "cmd.exe" : me.command("pi-outpost"), [...(windows ? ["/d", "/c", me.command("pi-outpost")] : []), "update", "--native"], { env: me.env }).ended;
    assert.notEqual(failed.code, 0, failed.output);
    assert.match(failed.output, /EEXIST[^]*is installed as before/, failed.output);
    assert.equal(await readFile(inTheWay, "utf8"), "mine");
    assert.ok(existsSync(path.join(me.home("pi-outpost"), "dist", "pi-outpost.mjs")));
    assert.equal((await typed(me.command("pi-outpost"), ["--version"], me)).trim(), version);
    await rm(inTheWay);
    done("AFailedSwitchPutsTheNodePackageBack: npm refused the program after pi-outpost was removed");
    // openlore: scenario=SwitchesToTheNativePackage spec=update
    const said = await typed(me.command("pi-outpost"), ["update", "--native"], me);
    assert.ok(said.includes(`installed ${NATIVE_PACKAGE} ${version}`), said);
    assert.ok(!existsSync(path.join(me.home("pi-outpost"), "package.json")), "the package on Node is still there");
    for (const command of NATIVE_COMMANDS) assert.equal((await typed(me.command(command), ["--version"], me)).trim(), version, command);
    assert.deepEqual((await readdir(path.dirname(me.home("pi-outpost").replace(/[\\/]pi-outpost$/, "")))).filter((name) => name.startsWith(".pi-outpost-native-")), [], "the trial's folder is left");
    done("SwitchesToTheNativePackage: typed in the package on Node");
  };

  // openlore: scenario=UpgradesANativePackageInstall spec=update
  const updated = async () => {
    const me = await user("update");
    await me.npm("install", "-g", NATIVE_PACKAGE);
    // The same program under a later version: what is proven is that npm replaces it while it runs.
    const next = path.join(root, "next");
    await cp(DIST, next, { recursive: true });
    const manifest = JSON.parse(await readFile(path.join(next, "package.json"), "utf8"));
    manifest.version = "999.0.0";
    await writeFile(path.join(next, "package.json"), JSON.stringify(manifest));
    await publish(next, (await pack(next)).tarball);
    const served = path.join(root, "project");
    await mkdir(served);
    await writeFile(path.join(served, "pi-outpost.config.json"), JSON.stringify({ cwd: ".", port: 0, agentDir: "agent", updateCheck: false, sandbox: { root: ".", allowBash: false } }));
    const running = start(path.join(me.home(NATIVE_PACKAGE), program), ["--no-open"], { env: me.env, cwd: served });
    await until(running, /http:\/\/127\.0\.0\.1:\d+/);
    try {
      const said = await typed(me.command("pi-outpost"), ["update"], me);
      assert.ok(said.includes(`running: npm${windows ? ".cmd" : ""} install -g ${NATIVE_PACKAGE}@latest`), said);
      assert.ok(said.includes(`installed ${NATIVE_PACKAGE} 999.0.0`), said);
      assert.equal(running.child.exitCode, null, "the running server went on");
    } finally {
      running.child.kill();
      await running.ended;
    }
    assert.equal(JSON.parse(await readFile(path.join(me.home(NATIVE_PACKAGE), "package.json"), "utf8")).version, "999.0.0");
    assert.equal((await typed(me.command("pi-outpost"), ["--version"], me)).trim(), version);
    done("UpgradesANativePackageInstall: while a server runs");
  };

  const once = async () => {
    const me = await user("npx");
    assert.equal((await me.npm("exec", "--yes", `${NATIVE_PACKAGE}@${version}`, "--", "--version")).trim().split(/\r?\n/).at(-1), version);
    done("npx");
  };
  const withBun = async () => {
    const me = await user("bun");
    const env = { ...me.env, BUN_INSTALL: me.prefix, BUN_INSTALL_CACHE_DIR: path.join(root, "bun-cache"), BUN_CONFIG_REGISTRY: registry };
    await run(bun, ["add", "--global", `${NATIVE_PACKAGE}@${version}`], { env });
    const command = path.join(me.prefix, "bin", windows ? "pi-outpost.exe" : "pi-outpost");
    assert.equal((await run(command, ["--version"], { env })).trim(), version);
    confined(await run(command, ["sandbox", "doctor"], { env, cwd: project }));
    done("bun add --global");
  };
  /** A release's archive, unpacked as a user does. */
  // openlore: scenario=DownloadAndRunWithNothingInstalled spec=standalone-executable
  const unpacked = async () => {
    const at = path.join(root, "unpacked");
    await mkdir(at);
    await run(TAR, ["-xf", path.resolve(zipped), "-C", at]);
    const folder = path.join(at, archiveName(version, SYSTEM));
    assert.deepEqual(await readdir(at), [path.basename(folder)], "everything is in one folder");
    // No Node, no npm: what a machine with nothing installed has on its PATH.
    const env = { PATH: windows ? `${process.env.SystemRoot}\\System32` : "/usr/bin:/bin", Path: undefined };
    const command = path.join(folder, program);
    assert.equal((await run(command, ["--version"], { env })).trim(), version);
    confined(await run(command, ["sandbox", "doctor"], { env, cwd: project }));
    done(`the release's archive, unpacked: ${((await stat(zipped)).size / 1e6).toFixed(0)} MB`);
  };
  // Side by side: each has its own folders, and only the registry in common.
  const results = await Promise.allSettled([globally(), once(), ...(bun ? [withBun()] : []), ...(zipped ? [unpacked()] : [])]);
  for (const { reason } of results.filter(({ status }) => status === "rejected")) {
    console.error(`[check:native] ✗ ${reason.message}`);
    process.exitCode = 1;
  }
  if (packTo && process.exitCode === undefined) {
    await mkdir(packTo, { recursive: true });
    await copyFile(archive.tarball, path.join(packTo, path.basename(archive.tarball)));
  }
} finally {
  server.close();
  server.closeAllConnections();
  // A process of the stopped server may hold a folder a little longer: not what is checked here.
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }).catch((error) => console.warn(`[check:native] left behind: ${error.path}`));
}
