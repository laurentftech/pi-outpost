/**
 * The process that turns speech into text (`server/src/voiceTranscriber.ts` starts it).
 *
 * Apart from the server because the engine is native code: what crashes it, or never returns, ends
 * this process and no session. Plain JavaScript, not bundled: it is started as a file, and loads the
 * engine from where `pi-outpost voice install` put it.
 *
 * argv: the engine's folder, the model's file. Messages in: `{ id, pcm, language? }`, 16-bit mono
 * samples at 16 kHz. Messages out: `{ id, text }` or `{ id, error }`.
 */
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const [engineDir, modelPath] = process.argv.slice(2);
let loading;

function load() {
  loading ??= (async () => {
    const entry = path.join(engineDir, "node_modules", "transcribe-cpp", "dist", "index.js");
    const { TranscribeModel, setLogHandler } = await import(pathToFileURL(entry).href);
    // A screenful of hardware details on every load.
    setLogHandler(() => {});
    // The processor: measured more faithful than the graphics card (openspec: voice-dictation, design).
    return TranscribeModel.load(modelPath, { backend: "cpu" });
  })();
  return loading;
}

function samples(pcm) {
  const bytes = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const out = new Float32Array(bytes.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = bytes.readInt16LE(i * 2) / 32768;
  return out;
}

process.on("message", async ({ id, pcm, language }) => {
  try {
    const model = await load();
    // No samples: a check that the engine and the model load, made at installation.
    const text = pcm.byteLength === 0 ? "" : (await model.transcribe(samples(pcm), { timestamps: "none", ...(language ? { language } : {}) })).text;
    process.send({ id, text: text.trim() });
  } catch (error) {
    process.send({ id, error: error instanceof Error ? error.message : String(error) });
  }
});
// The server is gone: nobody is left to answer.
process.on("disconnect", () => process.exit(0));
