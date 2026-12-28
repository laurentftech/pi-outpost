/**
 * The speech engine and its model, installed only by `pi-outpost voice install`.
 *
 * Neither comes with pi-outpost: together they weigh 800 MB, for a feature that is off by default.
 * They live in the user's configuration folder, which updating pi-outpost leaves alone. The engine is
 * an npm package installed from a lockfile shipped with pi-outpost, through the user's own npm and so
 * their registry; the model is one file from Hugging Face, or one the user brings.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, readFileSync, statSync } from "node:fs";
import { copyFile, mkdir, readdir, rename, rm, rmdir, stat, statfs } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { besideDir } from "@pi-outpost/office/beside.ts";
import type { VoiceStatus } from "@pi-outpost/shared";
import { userConfigDir, type VoiceConfig } from "./config.ts";
import { npmExecutable, runningPackage } from "./update.ts";
import { VoiceTranscriber } from "./voiceTranscriber.ts";

export interface VoiceModel {
  file: string;
  url: string;
  bytes: number;
  sha256: string;
}

/** Why this one: openspec, voice-dictation, design.md. */
export const RECOMMENDED_MODEL: VoiceModel = {
  file: "parakeet-ultra-Q8_0.gguf",
  url: "https://huggingface.co/handy-computer/parakeet-ultra-gguf/resolve/39eeb55181f0d354fd934f06e92fd8d5037fed8e/parakeet-ultra-Q8_0.gguf",
  bytes: 740_363_168,
  sha256: "007a59761e9258779f189df396b50d12b83bb5b79e66df4b955c230d2f2a0a59",
};

/** The engine once unpacked, on the largest platform. */
const ENGINE_BYTES = 70_000_000;
const INSTALL = `${runningPackage().command} voice install`;

export class VoiceInstallError extends Error {}

/** The worker and the engine's lockfile: beside the bundle once built or the executable, in `server/voice` in a checkout. */
export function voiceAssetsDir(): string {
  const beside = besideDir();
  if (beside !== undefined) return path.join(beside, "voice");
  const here = path.dirname(fileURLToPath(import.meta.url));
  const built = path.join(here, "voice");
  return existsSync(built) ? built : path.join(here, "..", "voice");
}

export const voiceDir = (env: NodeJS.ProcessEnv = process.env): string => path.join(userConfigDir(env), "voice");
const engineDirOf = (dir: string): string => path.join(dir, "engine");
const modelFileOf = (dir: string, model: VoiceModel): string => path.join(dir, "models", model.file);

function readJson(file: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/** The engine version this pi-outpost asks for. */
function wantedEngine(assets: string): string {
  const manifest = readJson(path.join(assets, "package.json")) as { dependencies?: Record<string, string> } | undefined;
  const version = manifest?.dependencies?.["transcribe-cpp"];
  if (version === undefined) throw new VoiceInstallError(`this copy of pi-outpost carries no description of the speech engine (${assets})`);
  return version;
}

function installedEngine(dir: string): string | undefined {
  const version = readJson(path.join(engineDirOf(dir), "node_modules", "transcribe-cpp", "package.json"))?.version;
  return typeof version === "string" ? version : undefined;
}

/** For someone whose model is elsewhere, the plain command would put 740 MB more where they did not want them. */
function installCommand(voice: VoiceConfig): string {
  const recommended = voice.model !== undefined && statSync(voice.model, { throwIfNoEntry: false })?.size === RECOMMENDED_MODEL.bytes;
  return recommended ? `\`${INSTALL} --model-file "${voice.model}" --in-place\`` : `"${INSTALL}"`;
}

/** Where dictation stands, and what runs it when it can. */
export type VoiceReadiness = { ready: true; engineDir: string; modelPath: string; worker: string } | { ready: false; reason: string };

export function voiceReadiness(voice: VoiceConfig, dir = voiceDir(), assets = voiceAssetsDir()): VoiceReadiness {
  const installed = installedEngine(dir);
  if (installed === undefined) return { ready: false, reason: `The speech engine is not installed on the server. Run ${installCommand(voice)} there.` };
  if (installed !== wantedEngine(assets)) {
    return { ready: false, reason: `This version of pi-outpost needs another speech engine (${wantedEngine(assets)}, not ${installed}). Run ${installCommand(voice)} on the server again.` };
  }
  const modelPath = voice.model ?? modelFileOf(dir, RECOMMENDED_MODEL);
  if (!existsSync(modelPath)) {
    return {
      ready: false,
      reason: voice.model === undefined ? `The speech model is missing on the server: ${modelPath}. Run "${INSTALL}" there.` : `The speech model named by "voice.model" is missing on the server: ${modelPath}.`,
    };
  }
  return { ready: true, engineDir: engineDirOf(dir), modelPath, worker: path.join(assets, "worker.mjs") };
}

/** What the interface is told: nothing at all where voice is off. */
export function voiceStatus(voice: VoiceConfig, readiness: () => VoiceReadiness): VoiceStatus | undefined {
  if (!voice.enabled) return undefined;
  // Not asked whether it answers: it may be restarting, and a button refused for that would stay so.
  if (voice.server !== undefined) return { available: true, maxSeconds: voice.maxSeconds, server: new URL(voice.server.url).host };
  const state = readiness();
  return state.ready ? { available: true, maxSeconds: voice.maxSeconds } : { available: false, reason: state.reason };
}

const hashCommand = (file: string, platform: NodeJS.Platform): string =>
  platform === "win32" ? `Get-FileHash "${file}"` : platform === "darwin" ? `shasum -a 256 "${file}"` : `sha256sum "${file}"`;

/** For a machine that cannot reach Hugging Face: what to do with a model downloaded elsewhere. */
export function manualSteps(model: VoiceModel = RECOMMENDED_MODEL, platform: NodeJS.Platform = process.platform): string {
  return [
    "To install a model downloaded by hand, get this file on any machine and bring it here:",
    `  ${model.url}`,
    "Then:",
    `  1. Check it: ${hashCommand(model.file, platform)}`,
    `     must give ${model.sha256}`,
    `  2. Install it: ${INSTALL} --model-file "${model.file}"`,
    "     (add --in-place to use the file where it is, on another disk for example, instead of copying it)",
    `  3. ${ENABLE}`,
  ].join("\n");
}

const enableWith = (setting: string) => `Turn dictation on: "voice": ${setting} in the configuration file, then restart pi-outpost.`;
const ENABLE = `Turn dictation on: run "${runningPackage().command} voice enable", or set "voice": { "enabled": true } in the configuration file, then restart pi-outpost.`;

const refuseUnlessGenuine = (actual: string, model: VoiceModel): void => {
  if (actual !== model.sha256) {
    throw new VoiceInstallError(`this is not the expected model, or it is damaged: nothing was installed\n  expected SHA-256 ${model.sha256}\n  actual SHA-256   ${actual}`);
  }
};

/** Writes `source` to `target` only if it is the model, leaving no part of it behind otherwise. */
async function keepIfGenuine(source: Readable, target: string, model: VoiceModel, progress?: (bytes: number) => void): Promise<void> {
  const partial = `${target}.partial`;
  await mkdir(path.dirname(target), { recursive: true });
  const hash = createHash("sha256");
  let received = 0;
  const watch = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk);
      received += chunk.length;
      progress?.(received);
      done(null, chunk);
    },
  });
  try {
    await pipeline(source, watch, createWriteStream(partial));
    refuseUnlessGenuine(hash.digest("hex"), model);
    await rename(partial, target);
  } finally {
    await rm(partial, { force: true });
  }
}

async function sha256Of(file: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

/**
 * `npm ci` of the engine: the versions and hashes of the lockfile, from the registry the user's own
 * npm reads (npm puts it in place of the public one the lockfile names). No install script runs.
 */
export function engineInstallInvocation(platform: NodeJS.Platform = process.platform): { command: string; args: string[] } {
  const args = ["ci", "--ignore-scripts", "--no-audit", "--no-fund"];
  // npm is a batch file on Windows, which only cmd.exe runs. The line is fixed text.
  return platform === "win32" ? { command: "cmd.exe", args: ["/d", "/s", "/c", `npm.cmd ${args.join(" ")}`] } : { command: npmExecutable(platform), args };
}

async function installEngine(dir: string, assets: string): Promise<void> {
  const partial = path.join(dir, "engine.partial");
  await rm(partial, { recursive: true, force: true });
  await mkdir(partial, { recursive: true });
  try {
    for (const file of ["package.json", "package-lock.json"]) await copyFile(path.join(assets, file), path.join(partial, file));
    const { command, args } = engineInstallInvocation();
    const code = await new Promise<number | null>((resolve, reject) => {
      const child = spawn(command, args, { cwd: partial, stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, NODE_V8_COVERAGE: "" }, windowsHide: true });
      child.once("error", reject);
      child.once("exit", resolve);
    });
    if (code !== 0) throw new VoiceInstallError(`npm could not install the speech engine (exit ${code}). It uses the registry npm is configured with.`);
    try {
      await rm(engineDirOf(dir), { recursive: true, force: true });
      await rename(partial, engineDirOf(dir));
    } catch (error) {
      throw new VoiceInstallError(`the speech engine in place could not be replaced (${(error as Error).message}). Stop pi-outpost, then run this again.`);
    }
  } finally {
    await rm(partial, { recursive: true, force: true });
  }
}

export interface VoiceInstallOptions {
  modelFile?: string;
  /** Leave `modelFile` where it is, for `voice.model` to name, instead of copying it. */
  inPlace?: boolean;
  confirm: (question: string) => Promise<boolean>;
  /** Offers to turn dictation on, with this model file when it is not the installed one. False: tell the user how. */
  turnOn?: (model: string | undefined) => Promise<boolean>;
  out: (line: string) => void;
  /** Rewrites the current line of a terminal; absent when the output is not one. */
  progress?: (text: string) => void;
  dir?: string;
  assets?: string;
  model?: VoiceModel;
}

/** False when the user declined. */
export async function installVoice(options: VoiceInstallOptions): Promise<boolean> {
  const { out, dir = voiceDir(), assets = voiceAssetsDir(), model = RECOMMENDED_MODEL } = options;
  const installedModel = modelFileOf(dir, model);
  const engineInPlace = installedEngine(dir) === wantedEngine(assets);
  const brought = options.modelFile === undefined ? undefined : path.resolve(options.modelFile);
  if (brought !== undefined && !(await stat(brought).catch(() => undefined))?.isFile()) throw new VoiceInstallError(`no file at ${brought}`);
  const kept = options.inPlace ? brought : undefined;
  if (options.inPlace && kept === undefined) throw new VoiceInstallError("--in-place needs --model-file: the model to use where it is");
  const target = kept ?? installedModel;
  if (kept !== undefined) refuseUnlessGenuine(await sha256Of(kept), model);
  const modelInPlace = kept !== undefined || (existsSync(target) && (await sha256Of(target)) === model.sha256);
  const finish = async () => {
    const elsewhere = kept === installedModel ? undefined : kept;
    if (elsewhere !== undefined && existsSync(installedModel)) out(`A copy of the model is also in ${installedModel}. Once dictation uses ${elsewhere}, it can be deleted.`);
    if (await options.turnOn?.(elsewhere)) return;
    if (elsewhere === undefined) return out(ENABLE);
    // As JSON: a Windows path has its backslashes doubled there.
    out(enableWith(`{ "enabled": true, "model": ${JSON.stringify(elsewhere)} }`));
  };

  if (engineInPlace && modelInPlace && kept === undefined) {
    out(`Dictation is already installed in ${dir}`);
    await finish();
    return true;
  }
  const needed = (engineInPlace ? 0 : ENGINE_BYTES) + (modelInPlace ? 0 : model.bytes);
  if (kept !== undefined) out(`The model is the expected one, and stays where it is: ${kept}`);
  if (needed > 0) out(`This installs in ${dir}:`);
  if (!engineInPlace) out(`  the speech engine, transcribe-cpp ${wantedEngine(assets)}: about ${megabytes(ENGINE_BYTES)}, from your npm registry`);
  if (!modelInPlace) out(`  the speech model, ${model.file}: ${megabytes(model.bytes)}, from ${brought ?? new URL(model.url).host}`);
  await mkdir(dir, { recursive: true });
  const { bavail, bsize } = await statfs(dir);
  if (bavail * bsize < needed) throw new VoiceInstallError(`${megabytes(needed)} are needed there, and ${megabytes(bavail * bsize)} are free`);
  if (needed > 0 && !(await options.confirm(`Install ${megabytes(needed)}?`))) return false;

  // The model first: a wrong file is known before npm is run for nothing.
  if (!modelInPlace) {
    if (brought !== undefined) await keepIfGenuine(createReadStream(brought), target, model);
    else await downloadModel(model, target, options.progress);
    out(`Installed the model: ${target}`);
  }
  if (!engineInPlace) {
    await installEngine(dir, assets);
    out("Installed the speech engine");
  }

  const probe = new VoiceTranscriber({ worker: path.join(assets, "worker.mjs"), engineDir: engineDirOf(dir), modelPath: target });
  try {
    await probe.transcribe(Buffer.alloc(0));
  } catch (error) {
    throw new VoiceInstallError(`installed, but the speech engine does not start on this machine: ${(error as Error).message}`);
  } finally {
    await probe.close();
  }
  out("Checked: the engine starts and reads the model");
  await finish();
  return true;
}

async function downloadModel(model: VoiceModel, target: string, progress?: (text: string) => void): Promise<void> {
  // fetch reads HTTPS_PROXY only when told to; a Node without this function goes direct.
  (http as { setGlobalProxyFromEnv?: () => void }).setGlobalProxyFromEnv?.();
  let shown = -1;
  try {
    const response = await fetch(model.url);
    if (!response.ok || response.body === null) throw new Error(`HTTP ${response.status}`);
    await keepIfGenuine(Readable.fromWeb(response.body as import("node:stream/web").ReadableStream), target, model, (bytes) => {
      const percent = Math.floor((bytes / model.bytes) * 100);
      if (percent !== shown) progress?.(`Downloading the model: ${(shown = percent)} %`);
    });
  } catch (error) {
    if (error instanceof VoiceInstallError) throw error;
    const cause = (error as { cause?: { code?: string; message?: string } }).cause;
    throw new VoiceInstallError(`the model could not be downloaded from ${new URL(model.url).host}: ${cause?.code ?? cause?.message ?? (error as Error).message}\n\n${manualSteps(model)}`);
  } finally {
    if (shown >= 0) progress?.("");
  }
}

/** Deletes what `installVoice` puts in place, and nothing else that would be in the folder. */
export async function removeVoice(out: (line: string) => void, dir = voiceDir(), model = RECOMMENDED_MODEL): Promise<void> {
  const target = modelFileOf(dir, model);
  const mine = [engineDirOf(dir), path.join(dir, "engine.partial"), target, `${target}.partial`].filter((entry) => existsSync(entry));
  if (mine.length === 0) {
    out(`Nothing to remove: dictation is not installed in ${dir}`);
    return;
  }
  for (const entry of mine) {
    try {
      await rm(entry, { recursive: true, force: true });
    } catch (error) {
      throw new VoiceInstallError(`${entry} could not be removed (${(error as Error).message}). Stop pi-outpost, then run this again.`);
    }
    out(`Removed ${entry}`);
  }
  for (const folder of [path.join(dir, "models"), dir]) {
    if ((await readdir(folder).catch(() => ["unreadable"])).length === 0) await rmdir(folder);
  }
}

const megabytes = (bytes: number): string => `${Math.round(bytes / 1_000_000)} MB`;
