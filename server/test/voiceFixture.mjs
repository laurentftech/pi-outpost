/**
 * A speech engine that is not one, where `pi-outpost voice install` would put the real one: the
 * server's own worker process loads it, so everything but the speech is real.
 *
 * Its answer depends on the first sample: `CRASH`, `HANG` and `FAIL` misbehave, anything else is
 * said back with the number of samples and the language asked for.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const CRASH = 1111;
export const HANG = 2222;
export const FAIL = 3333;

const ENGINE = `
import { appendFileSync } from "node:fs";
export function setLogHandler() {}
export class TranscribeModel {
  static async load(file, options) {
    const log = file + ".log";
    appendFileSync(log, "load " + process.pid + " " + options.backend + "\\n");
    return new TranscribeModel(log);
  }
  constructor(log) { this.log = log; }
  async transcribe(pcm, options) {
    const first = Math.round(pcm[0] * 32768);
    appendFileSync(this.log, "start " + first + "\\n");
    if (first === ${CRASH}) process.kill(process.pid, "SIGKILL");
    // Native code gives no turn to anything else.
    if (first === ${HANG}) for (;;) {}
    if (first === ${FAIL}) throw new Error("the engine refused");
    await new Promise((resolve) => setTimeout(resolve, 150));
    appendFileSync(this.log, "end " + first + "\\n");
    return { text: " heard " + first + " in " + pcm.length + " samples, " + (options.language ?? "any language") + " " };
  }
}
`;

/** Installs it under `configHome` (an XDG_CONFIG_HOME); `model: false` leaves the model out. */
export async function installFakeVoice(configHome, { version, model = true } = {}) {
  const dir = path.join(configHome, "pi-outpost", "voice");
  const engine = path.join(dir, "engine", "node_modules", "transcribe-cpp");
  await mkdir(path.join(engine, "dist"), { recursive: true });
  await mkdir(path.join(dir, "models"), { recursive: true });
  const wanted = JSON.parse(await readFile(new URL("../voice/package.json", import.meta.url), "utf8")).dependencies["transcribe-cpp"];
  await writeFile(path.join(engine, "package.json"), JSON.stringify({ name: "transcribe-cpp", type: "module", version: version ?? wanted }));
  await writeFile(path.join(engine, "dist", "index.js"), ENGINE);
  const modelFile = path.join(dir, "models", "parakeet-ultra-Q8_0.gguf");
  if (model) await writeFile(modelFile, "not a model");
  return { dir, modelFile, log: async () => (await readFile(`${modelFile}.log`, "utf8").catch(() => "")).split("\n").filter(Boolean) };
}

/** `seconds` of samples all worth `value`. */
export function samples(value, seconds = 0.1) {
  const pcm = Buffer.alloc(Math.round(seconds * 16_000) * 2);
  for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(value, i);
  return pcm;
}
