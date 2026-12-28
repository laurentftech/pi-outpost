/**
 * Speech to text on a server of the network (`voice.server`): the OpenAI transcription route, as
 * vLLM and others serve it. Nothing here is particular to a model.
 *
 * What is thrown is shown to the person dictating and logged, so no message may hold the key, not
 * even one the speech server wrote.
 */
import { tlsHint } from "./credentials.ts";
import { VoiceBusyError } from "./voiceTranscriber.ts";

/** Two minutes: a stuck server is given up, a busy one has had time for ten minutes of speech. */
const TIME_LIMIT_MS = 2 * 60_000;
/** Sent at once. The speech server has a queue of its own; this bounds the recordings held here. */
const MAX_AT_ONCE = 8;
/** Ten minutes of speech are about 15 kB of text. */
const MAX_ANSWER_BYTES = 256 * 1024;
const SAMPLE_RATE = 16_000;

export interface SpeechServerOptions {
  /** The base ending in `/v1`, without a slash after it. */
  url: string;
  model: string;
  key?: string;
  language?: string;
  timeLimitMs?: number;
}

export class SpeechServer {
  private sending = 0;

  constructor(private readonly options: SpeechServerOptions) {}

  /** The text of `pcm`: 16-bit little-endian mono samples at 16 kHz. */
  async transcribe(pcm: Buffer, signal?: AbortSignal): Promise<string> {
    if (this.sending >= MAX_AT_ONCE) throw new VoiceBusyError("Too many recordings are being transcribed. Try again in a moment.");
    this.sending++;
    try {
      return await this.send(pcm, signal);
    } finally {
      this.sending--;
    }
  }

  private async send(pcm: Buffer, signal: AbortSignal | undefined): Promise<string> {
    const { url, model, key, language, timeLimitMs = TIME_LIMIT_MS } = this.options;
    const host = new URL(url).host;
    const form = new FormData();
    form.set("file", new Blob([wavHeader(pcm.length), new Uint8Array(pcm)], { type: "audio/wav" }), "dictation.wav");
    form.set("model", model);
    form.set("response_format", "json");
    if (language !== undefined) form.set("language", language);

    const limit = AbortSignal.timeout(timeLimitMs);
    let status: number;
    let body: string | undefined;
    try {
      const response = await fetch(`${url}/audio/transcriptions`, {
        method: "POST",
        ...(key !== undefined ? { headers: { Authorization: `Bearer ${key}` } } : {}),
        body: form,
        // Followed, a redirect would carry the recording to a host nobody configured.
        redirect: "manual",
        signal: signal === undefined ? limit : AbortSignal.any([signal, limit]),
      });
      status = response.status;
      body = await readBounded(response);
    } catch (error) {
      if (signal?.aborted) throw new Error("cancelled");
      if (limit.aborted) throw new Error(`${host} did not answer in ${Math.round(timeLimitMs / 1000)} seconds`);
      throw new Error(unreachable(host, error));
    }

    const answer = parsed(body);
    if (status === 200) {
      if (typeof answer?.text === "string") return answer.text.trim();
      throw new Error(`the answer of ${host} is not a transcript. Check "voice.server.url"`);
    }
    if (status >= 300 && status < 400) throw new Error(`${host} redirects to another address, which is not followed. Put the final one in "voice.server.url"`);
    if (status === 401 || status === 403) {
      throw new Error(`${host} refused ${key === undefined ? "a request without a key: set PI_OUTPOST_VOICE_API_KEY" : "the key in PI_OUTPOST_VOICE_API_KEY"} (${status})`);
    }
    const said = this.reasonGiven(answer);
    if (status === 404) throw new Error(`${host} has no model "${model}", or no transcription at this address (404)${said}`);
    throw new Error(`${host} answered ${status}${said}`);
  }

  /** The speech server's own explanation, in either shape servers give it, without the key. */
  private reasonGiven(answer: Record<string, unknown> | undefined): string {
    const error = answer?.error;
    const message = typeof error === "object" && error !== null ? (error as { message?: unknown }).message : (answer?.message ?? error);
    if (typeof message !== "string" || message.trim() === "") return "";
    const { key } = this.options;
    // Before it is cut, which could leave a part of the key.
    const safe = key === undefined ? message : message.replaceAll(key, "…");
    return `: ${safe.replace(/\s+/g, " ").trim().slice(0, 300)}`;
  }
}

const LIST_TIME_LIMIT_MS = 10_000;

/** The names at `<url>/models`, or why they could not be had. The key is in neither. */
export async function listSpeechModels(url: string, key?: string, timeLimitMs = LIST_TIME_LIMIT_MS): Promise<{ models: string[] } | { models?: undefined; problem: string }> {
  const host = new URL(url).host;
  let response: Response;
  let body: string | undefined;
  try {
    response = await fetch(`${url}/models`, { ...(key !== undefined ? { headers: { Authorization: `Bearer ${key}` } } : {}), redirect: "manual", signal: AbortSignal.timeout(timeLimitMs) });
    body = await readBounded(response);
  } catch (error) {
    if ((error as Error).name === "TimeoutError") return { problem: `${host} did not answer.` };
    return { problem: unreachable(host, error) };
  }
  if (response.status === 401 || response.status === 403) {
    return { problem: `${host} refused ${key === undefined ? "a request without a key: set PI_OUTPOST_VOICE_API_KEY" : "the key in PI_OUTPOST_VOICE_API_KEY"} (${response.status}).` };
  }
  const data = parsed(body)?.data;
  if (response.status !== 200 || !Array.isArray(data)) return { problem: `${url}/models gave no list of models (${response.status}). The address usually ends in /v1.` };
  const names = data.map((entry: unknown) => (typeof entry === "object" && entry !== null ? (entry as { id?: unknown }).id : undefined));
  // Printed on a terminal, which obeys control characters.
  return { models: names.filter((name): name is string => typeof name === "string" && !/\p{C}/u.test(name)) };
}

function unreachable(host: string, error: unknown): string {
  const tls = tlsHint(error);
  if (tls !== undefined) return `${host}: ${tls}`;
  // Node's fetch names the reason on the cause; Bun's, in the native executable, on the error, in words of its own.
  const { cause, code: own } = error as { cause?: { code?: unknown }; code?: unknown };
  const code = cause?.code ?? own;
  return `${host} could not be reached${typeof code === "string" ? ` (${code === "ConnectionRefused" ? "ECONNREFUSED" : code})` : ""}`;
}

/** Undefined when the answer is larger than any transcript. */
async function readBounded(response: Response): Promise<string | undefined> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (response.body ?? []) as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_ANSWER_BYTES) return undefined;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parsed(body: string | undefined): Record<string, unknown> | undefined {
  try {
    const value: unknown = JSON.parse(body ?? "");
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** The 44 bytes that make a WAV file of `bytes` of samples. */
function wavHeader(bytes: number): Uint8Array<ArrayBuffer> {
  const header = Buffer.from(new ArrayBuffer(44));
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + bytes, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(bytes, 40);
  return header;
}
