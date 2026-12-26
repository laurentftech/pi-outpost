/**
 * Dictation: the browser records, the server transcribes (`POST /transcribe`).
 *
 * The recording is made by MediaRecorder and turned into samples by the browser's own decoder, at the
 * rate the engine takes. An AudioWorklet would give the samples directly, but loads a script of its
 * own, which the policy of a page embedding the widget may refuse.
 */

/** What the engine takes: 16-bit mono at 16 kHz. */
const SAMPLE_RATE = 16_000;
/** A window quieter than this holds no speech: about -54 dB, under a microphone's usual background. */
const SILENCE_RMS = 0.002;
const WINDOW = SAMPLE_RATE / 20;

export class DictationError extends Error {}

/** Why this page cannot record, before asking for anything; undefined when it can. */
export function whyNoRecording(): string | undefined {
  if (!window.isSecureContext) return "The microphone needs HTTPS: open this page over https://, or on the server's own machine.";
  if (typeof navigator.mediaDevices?.getUserMedia !== "function" || typeof MediaRecorder === "undefined") return "This browser cannot record from a microphone.";
  return undefined;
}

function microphoneRefusal(error: unknown): DictationError {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return new DictationError("The microphone was refused. Allow it for this page in the browser, then try again.");
  if (name === "NotFoundError") return new DictationError("No microphone was found.");
  return new DictationError("The microphone could not be started: another application may be using it.");
}

export interface Recording {
  /** Ends when stopped, or when the microphone itself ends. The microphone is released by then. */
  readonly done: Promise<Blob>;
  stop(): void;
}

/** Asks for the microphone and records. `signal` drops the recording, whatever stage it is at. */
export async function startRecording(signal: AbortSignal): Promise<Recording> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    throw microphoneRefusal(error);
  }
  const release = () => stream.getTracks().forEach((track) => track.stop());
  // Given up while the browser was still asking.
  if (signal.aborted) {
    release();
    throw new DictationError("cancelled");
  }
  try {
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.addEventListener("dataavailable", (event) => chunks.push(event.data));
    const stop = () => {
      if (recorder.state !== "inactive") recorder.stop();
      release();
    };
    const done = new Promise<Blob>((resolve) => {
      recorder.addEventListener("stop", () => {
        release();
        resolve(new Blob(chunks, { type: recorder.mimeType }));
      });
    });
    signal.addEventListener("abort", stop, { once: true });
    recorder.start();
    return { done, stop };
  } catch {
    release();
    throw new DictationError("This browser could not record from the microphone.");
  }
}

/** The samples of a recording, or undefined when nobody spoke. */
export async function samplesOf(recording: Blob, maxSeconds: number): Promise<Blob | undefined> {
  if (recording.size === 0) return undefined;
  const context = new AudioContext({ sampleRate: SAMPLE_RATE });
  let audio: AudioBuffer;
  try {
    audio = await context.decodeAudioData(await recording.arrayBuffer());
  } catch {
    throw new DictationError("The recording could not be read.");
  } finally {
    void context.close();
  }
  return toPcm(Array.from({ length: audio.numberOfChannels }, (_, channel) => audio.getChannelData(channel)), maxSeconds);
}

/** Mixes to mono 16-bit, cut at `maxSeconds`; undefined for silence. */
export function toPcm(channels: Float32Array[], maxSeconds: number): Blob | undefined {
  const length = Math.min(channels[0]?.length ?? 0, maxSeconds * SAMPLE_RATE);
  const view = new DataView(new ArrayBuffer(length * 2));
  let loudest = 0;
  let energy = 0;
  let counted = 0;
  for (let i = 0; i < length; i++) {
    let sample = 0;
    for (const channel of channels) sample += channel[i]!;
    sample = Math.max(-1, Math.min(1, sample / channels.length));
    view.setInt16(i * 2, Math.round(sample * 32767), true);
    energy += sample * sample;
    if (++counted === WINDOW || i === length - 1) {
      loudest = Math.max(loudest, Math.sqrt(energy / counted));
      energy = counted = 0;
    }
  }
  return loudest < SILENCE_RMS ? undefined : new Blob([view.buffer]);
}

/** Sends samples to the server and resolves with their text. */
export async function transcribe(serverUrl: string, token: string | null, samples: Blob, signal: AbortSignal): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${serverUrl}/transcribe`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: samples,
      signal,
    });
  } catch {
    throw new DictationError("The server could not be reached: the recording was not transcribed.");
  }
  const answer = (await response.json().catch(() => ({}))) as { text?: unknown; message?: unknown };
  if (response.ok && typeof answer.text === "string") return answer.text;
  throw new DictationError(typeof answer.message === "string" ? answer.message : `The server answered ${response.status}: the recording was not transcribed.`);
}

/** `text` with `said` at `at`, spaced from the words around it, and where the cursor goes. */
export function insertDictation(text: string, at: number, said: string): { text: string; cursor: number } {
  const before = text.slice(0, at);
  const after = text.slice(at);
  const lead = before === "" || /\s$/.test(before) ? "" : " ";
  const trail = /^[\p{L}\p{N}@/]/u.test(after) ? " " : "";
  const inserted = `${lead}${said}${trail}`;
  return { text: before + inserted + after, cursor: at + inserted.length };
}
