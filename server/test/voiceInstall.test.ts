/**
 * `pi-outpost voice install` and `voice remove`: the user's own npm against a registry of ours, a
 * model served here, and the server's real worker process to check the result.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import { parseCli } from "../src/cli.ts";
import { loadConfig } from "../src/config.ts";
import { engineInstallInvocation, installVoice, manualSteps, RECOMMENDED_MODEL, removeVoice, VoiceInstallError, type VoiceModel, voiceAssetsDir, voiceReadiness } from "../src/voiceInstall.ts";
import { VoiceTranscriber } from "../src/voiceTranscriber.ts";
import { installFakeVoice, samples } from "./voiceFixture.mjs";

const MODEL_BYTES = Buffer.from("the bytes of a speech model");
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const listen = async (server: Server) => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

describe("installing and removing dictation", () => {
  let root: string;
  let assets: string;
  let dir: string;
  let model: VoiceModel;
  let served: Buffer;
  const requests: string[] = [];
  const servers: Server[] = [];
  const environment = { ...process.env };
  let lines: string[];
  let asked: string[];

  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), "pi-voice-install-"));
    // The engine of voiceFixture.mjs, packed as npm packs one.
    await installFakeVoice(path.join(root, "source"));
    const engine = path.join(root, "source", "pi-outpost", "voice", "engine", "node_modules", "transcribe-cpp");
    const { command, args } =
      process.platform === "win32" ? { command: "cmd.exe", args: ["/d", "/s", "/c", "npm.cmd pack --silent --ignore-scripts"] } : { command: "npm", args: ["pack", "--silent", "--ignore-scripts"] };
    execFileSync(command, args, { cwd: engine, stdio: "ignore" });
    const tarball = await readFile(path.join(engine, readdirSync(engine).find((name) => name.endsWith(".tgz"))!));

    // What pi-outpost ships, with a lockfile naming the public registry as the real one does.
    assets = path.join(root, "assets");
    await cp(voiceAssetsDir(), assets, { recursive: true });
    const manifest = JSON.parse(await readFile(path.join(assets, "package.json"), "utf8"));
    const version = manifest.dependencies["transcribe-cpp"];
    await writeFile(
      path.join(assets, "package-lock.json"),
      JSON.stringify({
        name: manifest.name,
        lockfileVersion: 3,
        requires: true,
        packages: {
          "": { name: manifest.name, dependencies: manifest.dependencies },
          "node_modules/transcribe-cpp": {
            version,
            resolved: `https://registry.npmjs.org/transcribe-cpp/-/transcribe-cpp-${version}.tgz`,
            integrity: `sha512-${createHash("sha512").update(tarball).digest("base64")}`,
          },
        },
      }),
    );

    const registry = createServer((req, res) => {
      requests.push(`registry ${req.url}`);
      if (req.url?.endsWith(".tgz")) res.end(tarball);
      else res.writeHead(404).end();
    });
    const models = createServer((req, res) => {
      requests.push(`model ${req.url}`);
      res.end(served);
    });
    servers.push(registry, models);
    model = { file: "model.gguf", url: `${await listen(models)}/model.gguf`, bytes: MODEL_BYTES.length, sha256: sha256(MODEL_BYTES) };

    // The user's npm configuration, and nothing the npm running these tests exported.
    for (const key of Object.keys(process.env)) if (/^npm_config_/i.test(key)) delete process.env[key];
    const npmrc = path.join(root, "npmrc");
    await writeFile(npmrc, `registry=${await listen(registry)}/\nupdate-notifier=false\n`);
    process.env.npm_config_userconfig = npmrc;
  });
  after(async () => {
    process.env = environment;
    for (const server of servers) server.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  });
  beforeEach(async () => {
    dir = path.join(await mkdtemp(path.join(root, "home-")), "voice");
    // Its own cache: a package kept from an earlier test is a request never made.
    process.env.npm_config_cache = path.join(dir, "..", "cache");
    served = MODEL_BYTES;
    requests.length = 0;
    lines = [];
    asked = [];
  });

  const install = (options: { modelFile?: string; inPlace?: boolean; answer?: boolean; turnOn?: (model: string | undefined) => Promise<boolean>; model?: VoiceModel } = {}) =>
    installVoice({
      ...(options.modelFile ? { modelFile: options.modelFile } : {}),
      ...(options.inPlace ? { inPlace: true } : {}),
      ...(options.turnOn ? { turnOn: options.turnOn } : {}),
      confirm: async (question) => {
        asked.push(question);
        assert.deepEqual(requests, [], "asked before anything is downloaded");
        return options.answer ?? true;
      },
      out: (line) => lines.push(line),
      dir,
      assets,
      model: options.model ?? model,
    });
  const modelFile = () => path.join(dir, "models", "model.gguf");

  test("the engine comes from the registry npm is configured with, the model from its host, and the size is said first", async () => {
    assert.equal(await install(), true);
    assert.equal(asked.length, 1);
    assert.match(asked[0]!, /^Install \d+ MB\?$/);
    assert.deepEqual(requests, ["model /model.gguf", "registry /transcribe-cpp/-/transcribe-cpp-0.4.0.tgz"]);
    assert.deepEqual(readFileSync(modelFile()), MODEL_BYTES);
    assert.match(lines.at(-1)!, /"voice": \{ "enabled": true \}/);
    const ready = voiceReadiness({ enabled: true, maxSeconds: 5, model: modelFile() }, dir, assets);
    assert.equal(ready.ready, true);

    // Again: nothing to download, nothing to ask.
    requests.length = 0;
    assert.equal(await install(), true);
    assert.deepEqual(requests, []);
    assert.equal(asked.length, 1);
  });

  test("declined: nothing is downloaded or left", async () => {
    assert.equal(await install({ answer: false }), false);
    assert.deepEqual(requests, []);
    assert.deepEqual(readdirSync(dir), []);
  });

  // openlore: scenario=ADamagedDownload spec=voice-dictation
  test("ADamagedDownload: refused, and no model file is left", async () => {
    served = Buffer.from("half a model");
    await assert.rejects(install(), (error: Error) => error instanceof VoiceInstallError && error.message.includes(sha256(served)));
    assert.deepEqual(readdirSync(path.join(dir, "models")), []);
    assert.ok(!requests.some((request) => request.startsWith("registry")), "npm is not run for nothing");
  });

  // openlore: scenario=AModelFileIsBrought spec=voice-dictation
  test("AModelFileIsBrought: installed without a request to the model's host, the original left in place", async () => {
    const brought = path.join(root, "brought.gguf");
    await writeFile(brought, MODEL_BYTES);
    assert.equal(await install({ modelFile: brought }), true);
    assert.deepEqual(requests, ["registry /transcribe-cpp/-/transcribe-cpp-0.4.0.tgz"]);
    assert.deepEqual(readFileSync(modelFile()), MODEL_BYTES);
    assert.deepEqual(readFileSync(brought), MODEL_BYTES);
  });

  // openlore: scenario=TheModelStaysWhereItIs spec=voice-dictation
  test("TheModelStaysWhereItIs: checked and used there, no copy made, and the setting to add printed", async () => {
    const elsewhere = path.join(root, "other disk", "mine.gguf");
    await mkdir(path.dirname(elsewhere), { recursive: true });
    await writeFile(elsewhere, "something else");
    await assert.rejects(install({ modelFile: elsewhere, inPlace: true }), (error: Error) => error.message.includes(model.sha256));
    assert.equal(existsSync(dir), false, "a wrong file installs nothing");

    await writeFile(elsewhere, MODEL_BYTES);
    assert.equal(await install({ modelFile: elsewhere, inPlace: true }), true);
    assert.deepEqual(requests, ["registry /transcribe-cpp/-/transcribe-cpp-0.4.0.tgz"]);
    assert.deepEqual(readdirSync(dir), ["engine"]);
    assert.deepEqual(readFileSync(elsewhere), MODEL_BYTES);
    // The engine of the fixture logs beside the model it reads.
    assert.equal(existsSync(`${elsewhere}.log`), true, "the check at the end read this file");

    // What is printed is what the configuration takes.
    const setting = JSON.parse(/"voice": (\{.*\}) in the/.exec(lines.at(-1)!)![1]!);
    const file = path.join(root, "in-place.json");
    await writeFile(file, JSON.stringify({ voice: setting }));
    const { voice } = await loadConfig(root, { config: file });
    assert.equal(voice.model, elsewhere);
    assert.equal(voiceReadiness(voice, dir, assets).ready, true);

    // Again, the engine being there: nothing to ask or fetch. A copy left by an earlier installation is named.
    requests.length = 0;
    await mkdir(path.dirname(modelFile()), { recursive: true });
    await writeFile(modelFile(), MODEL_BYTES);
    assert.equal(await install({ modelFile: elsewhere, inPlace: true }), true);
    assert.deepEqual([requests, asked.length], [[], 1]);
    assert.ok(lines.some((line) => line.includes(modelFile()) && line.includes("can be deleted")));
    await removeVoice(() => {}, dir, model);
    assert.deepEqual(readFileSync(elsewhere), MODEL_BYTES);
  });

  test("another engine needed: whoever keeps the model elsewhere is not told to copy it", async () => {
    const elsewhere = path.join(root, "sized.gguf");
    await writeFile(elsewhere, "");
    await truncate(elsewhere, RECOMMENDED_MODEL.bytes);
    try {
      const reason = (voiceModel?: string) => {
        const state = voiceReadiness({ enabled: true, maxSeconds: 5, ...(voiceModel ? { model: voiceModel } : {}) }, dir, assets);
        return state.ready ? "" : state.reason;
      };
      assert.ok(reason(elsewhere).includes(`--model-file "${elsewhere}" --in-place`), reason(elsewhere));
      assert.doesNotMatch(reason(), /in-place/);
      // Another model than ours: the command would refuse it.
      assert.doesNotMatch(reason(path.join(root, "npmrc")), /in-place/);
    } finally {
      await rm(elsewhere);
    }
  });

  // openlore: scenario=TheWrongFileIsBrought spec=voice-dictation
  test("TheWrongFileIsBrought: refused with both hashes, and nothing is installed", async () => {
    const wrong = path.join(root, "wrong.gguf");
    await writeFile(wrong, "something else");
    await assert.rejects(install({ modelFile: wrong }), (error: Error) => {
      assert.ok(error.message.includes(model.sha256), error.message);
      assert.ok(error.message.includes(sha256(Buffer.from("something else"))), error.message);
      return true;
    });
    assert.deepEqual(requests, []);
    assert.deepEqual(readdirSync(path.join(dir, "models")), []);
    assert.equal(existsSync(path.join(dir, "engine")), false);
    await assert.rejects(install({ modelFile: path.join(root, "absent.gguf") }), /no file at/);
  });

  // openlore: scenario=TheInstallerOffersToTurnItOn spec=voice-dictation
  test("TheInstallerOffersToTurnItOn: once it works, with the model only when it is elsewhere; agreed to, nothing is left to write", async () => {
    const offered: (string | undefined)[] = [];
    const turnOn = async (file: string | undefined) => offered.push(file) > 0;
    await assert.rejects(install({ modelFile: path.join(root, "absent.gguf"), turnOn }));
    assert.equal(await install({ answer: false, turnOn }), false);
    assert.deepEqual(offered, [], "not offered when nothing was installed");
    await install({ turnOn });
    await install({ turnOn });
    const elsewhere = path.join(root, "offered.gguf");
    await writeFile(elsewhere, MODEL_BYTES);
    await install({ modelFile: elsewhere, inPlace: true, turnOn });
    assert.deepEqual(offered, [undefined, undefined, elsewhere]);
    assert.ok(!lines.some((line) => line.startsWith("Turn dictation on")), lines.join("\n"));
  });

  // openlore: scenario=TheDownloadFails spec=voice-dictation
  test("TheDownloadFails: the link, the hash, the command and the setting are printed", async () => {
    const closed = createServer();
    const url = `${await listen(closed)}/model.gguf`;
    await new Promise((resolve) => closed.close(resolve));
    await assert.rejects(install({ model: { ...model, url } }), (error: Error) => {
      for (const expected of [url, model.sha256, 'pi-outpost voice install --model-file "model.gguf"', '"voice": { "enabled": true }']) assert.ok(error.message.includes(expected), `${expected} in ${error.message}`);
      return true;
    });
    for (const [platform, command] of [["win32", "Get-FileHash"], ["linux", "sha256sum"], ["darwin", "shasum -a 256"]] as const) assert.ok(manualSteps(model, platform).includes(command));
  });

  // openlore: scenario=RemovingVoice spec=voice-dictation
  test("RemovingVoice: what was installed goes, a model elsewhere and a stranger's file stay", async () => {
    await install();
    const elsewhere = path.join(root, "elsewhere.gguf");
    await writeFile(elsewhere, "mine");
    const beside = path.join(dir, "models", "beside.gguf");
    await writeFile(beside, "mine too");
    await removeVoice((line) => lines.push(line), dir, model);
    assert.equal(existsSync(path.join(dir, "engine")), false);
    assert.equal(existsSync(modelFile()), false);
    assert.equal(readFileSync(elsewhere, "utf8"), "mine");
    assert.equal(readFileSync(beside, "utf8"), "mine too");
    await rm(beside);
    requests.length = 0;
    await install();
    // Written by the engine of the fixture, not by the installation.
    await rm(`${modelFile()}.log`);
    await removeVoice(() => {}, dir, model);
    assert.equal(existsSync(dir), false, "an empty folder goes too");
    await removeVoice((line) => lines.push(line), dir, model);
    assert.match(lines.at(-1)!, /Nothing to remove/);
  });
});

describe("the transcription process", () => {
  let root: string;
  let voice: Awaited<ReturnType<typeof installFakeVoice>>;
  const engines: VoiceTranscriber[] = [];
  const open = (options: { idleMs?: number } = {}) => {
    const engine = new VoiceTranscriber({ worker: path.join(voiceAssetsDir(), "worker.mjs"), engineDir: path.join(voice.dir, "engine"), modelPath: voice.modelFile, ...options });
    engines.push(engine);
    return engine;
  };
  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), "pi-voice-process-"));
    voice = await installFakeVoice(root);
  });
  after(async () => {
    await Promise.all(engines.map((engine) => engine.close()));
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  });

  test("ends after a period without use, and starts again when needed", async () => {
    const engine = open({ idleMs: 50 });
    await engine.transcribe(samples(1));
    const pid = Number((await voice.log()).at(0)!.split(" ")[1]);
    const alive = () => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };
    const deadline = Date.now() + 10_000;
    while (alive() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(alive(), false);
    assert.match(await engine.transcribe(samples(2)), /^heard 2 /);
  });

  // openlore: scenario=AMachineWithoutInternet spec=voice-dictation
  test("AMachineWithoutInternet: a recording is transcribed without one connection attempted", async () => {
    const guard = path.join(root, "no-network.mjs");
    const attempts = path.join(root, "attempts.log");
    await writeFile(
      guard,
      `import { appendFileSync, writeFileSync } from "node:fs"; import net from "node:net"; import dns from "node:dns";
if (process.argv[1]?.endsWith("worker.mjs")) writeFileSync(${JSON.stringify(attempts)}, "");
const refuse = (what) => () => { appendFileSync(${JSON.stringify(attempts)}, what); throw new Error("no network"); };
net.Socket.prototype.connect = refuse("connect "); dns.lookup = refuse("lookup "); globalThis.fetch = refuse("fetch ");`,
    );
    const options = process.env.NODE_OPTIONS;
    process.env.NODE_OPTIONS = `--import=${pathToFileURL(guard).href}`;
    try {
      assert.match(await open().transcribe(samples(3)), /^heard 3 /);
    } finally {
      if (options === undefined) delete process.env.NODE_OPTIONS;
      else process.env.NODE_OPTIONS = options;
    }
    // Written empty by the guard itself: it was there, and refused nothing.
    assert.equal(readFileSync(attempts, "utf8"), "");
  });
});

describe("what pi-outpost ships and accepts", () => {
  const REPO = path.resolve(import.meta.dirname, "..", "..");

  // openlore: scenario=InstallingPiOutpostBringsNoEngine spec=voice-dictation
  test("InstallingPiOutpostBringsNoEngine: no package of pi-outpost depends on the engine", async () => {
    const lock = JSON.parse(await readFile(path.join(REPO, "package-lock.json"), "utf8")) as { packages: Record<string, unknown> };
    assert.deepEqual(Object.keys(lock.packages).filter((name) => /transcribe-cpp/.test(name)), []);
    for (const manifest of ["cli/package.json", "server/package.json"]) assert.doesNotMatch(await readFile(path.join(REPO, manifest), "utf8"), /transcribe-cpp/);
  });

  test("the engine's lockfile carries every platform, each package with its hash", async () => {
    const lock = JSON.parse(await readFile(path.join(voiceAssetsDir(), "package-lock.json"), "utf8")) as { packages: Record<string, { integrity?: string; resolved?: string }> };
    for (const platform of ["win32-x64-cpu-vulkan", "linux-x64-cpu-vulkan", "linux-arm64-cpu-vulkan", "darwin-arm64-metal", "darwin-x64-cpu"]) assert.ok(lock.packages[`node_modules/@transcribe-cpp/${platform}`], platform);
    for (const [name, entry] of Object.entries(lock.packages)) {
      if (name === "") continue;
      assert.match(entry.integrity ?? "", /^sha512-/, name);
      // The only host npm replaces by the registry it is configured with.
      assert.match(entry.resolved ?? "", /^https:\/\/registry\.npmjs\.org\//, name);
    }
    assert.match(RECOMMENDED_MODEL.url, /\/resolve\/[0-9a-f]{40}\//);
  });

  test("npm is run through cmd.exe on Windows, and never runs a package's scripts", () => {
    assert.deepEqual(engineInstallInvocation("win32"), { command: "cmd.exe", args: ["/d", "/s", "/c", "npm.cmd ci --ignore-scripts --no-audit --no-fund"] });
    assert.deepEqual(engineInstallInvocation("linux"), { command: "npm", args: ["ci", "--ignore-scripts", "--no-audit", "--no-fund"] });
  });

  test("the command line takes install and remove, and their options nowhere else", () => {
    const parsed = parseCli(["voice", "install", "--model-file", "m.gguf", "--yes"]);
    assert.deepEqual([parsed.command, parsed.subcommand, parsed.voice], ["voice", "install", { modelFile: "m.gguf", inPlace: false, yes: true }]);
    assert.equal(parseCli(["voice", "install", "--model-file", "m.gguf", "--in-place"]).voice.inPlace, true);
    assert.equal(parseCli(["voice", "remove"]).subcommand, "remove");
    for (const wrong of [["voice"], ["voice", "start"], ["voice", "install", "now"], ["voice", "remove", "--yes"], ["--model-file", "x"], ["update", "--yes"], ["voice", "install", "--in-place"], ["voice", "remove", "--in-place"]]) assert.throws(() => parseCli(wrong), /pi-outpost --help/, wrong.join(" "));
  });

  test("the configuration refuses what dictation cannot use, naming the key", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "pi-voice-config-"));
    try {
      const load = async (voice: unknown) => {
        const file = path.join(dir, "config.json");
        await writeFile(file, JSON.stringify(voice === undefined ? {} : { voice }));
        return loadConfig(dir, { config: file }).voice;
      };
      assert.deepEqual(await load(undefined), { enabled: false, maxSeconds: 120 });
      await mkdir(path.join(dir, "models"));
      assert.deepEqual(await load({ enabled: true, model: "models/mine.gguf", language: "fr", maxSeconds: 60 }), { enabled: true, model: path.join(dir, "models", "mine.gguf"), language: "fr", maxSeconds: 60 });
      for (const [key, value] of [["enabled", "yes"], ["model", " "], ["language", "French"], ["maxSeconds", 0], ["maxSeconds", 601], ["maxSeconds", 1.5]] as const) await assert.rejects(load({ [key]: value }), new RegExp(`voice\\.${key}`));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
