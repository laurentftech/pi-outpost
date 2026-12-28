/**
 * Speech to text in a process of its own (`server/voice/worker.mjs`): one recording at a time, the
 * others waiting their turn. The process starts with the first recording and ends when unused, on a
 * cancel — the only way to stop native code for certain — and with the server.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { withoutChildGuard } from "./childGuard.mjs";

/** Long enough to go from one dictation to the next without loading the model again (1.4 GB held meanwhile). */
const IDLE_MS = 5 * 60_000;
/** Far beyond what two minutes of speech take on an old processor: past it, the engine is stuck. */
const JOB_TIMEOUT_MS = 5 * 60_000;
/** Recordings held in memory waiting for their turn. */
const MAX_WAITING = 8;

export class VoiceBusyError extends Error {}

export interface VoiceTranscriberOptions {
  worker: string;
  engineDir: string;
  modelPath: string;
  /** Absent: the model finds the language. */
  language?: string;
  idleMs?: number;
  jobTimeoutMs?: number;
}

interface Job {
  pcm: Buffer;
  signal?: AbortSignal;
  resolve: (text: string) => void;
  reject: (error: Error) => void;
}

interface Answer {
  id: number;
  text?: string;
  error?: string;
}

export class VoiceTranscriber {
  private child: ChildProcess | undefined;
  private readonly waiting: Job[] = [];
  private running = false;
  private idle: NodeJS.Timeout | undefined;
  private nextId = 1;
  private closed = false;

  constructor(private readonly options: VoiceTranscriberOptions) {}

  /** The text of `pcm`: 16-bit little-endian mono samples at 16 kHz. */
  transcribe(pcm: Buffer, signal?: AbortSignal): Promise<string> {
    if (this.closed) return Promise.reject(new Error("the server is stopping"));
    if (this.waiting.length >= MAX_WAITING) return Promise.reject(new VoiceBusyError("Too many recordings are waiting to be transcribed. Try again in a moment."));
    return new Promise((resolve, reject) => {
      this.waiting.push({ pcm, signal, resolve, reject });
      void this.pump();
    });
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const job of this.waiting.splice(0)) job.reject(new Error("the server is stopping"));
    await this.end();
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    this.running = true;
    clearTimeout(this.idle);
    try {
      for (let job = this.waiting.shift(); job !== undefined; job = this.waiting.shift()) {
        if (job.signal?.aborted) {
          job.reject(new Error("cancelled"));
          continue;
        }
        await this.run(job).then(job.resolve, job.reject);
      }
    } finally {
      this.running = false;
    }
    if (this.child === undefined) return;
    this.idle = setTimeout(() => void this.end(), this.options.idleMs ?? IDLE_MS);
    this.idle.unref();
  }

  private async run(job: Job): Promise<string> {
    const child = (this.child ??= this.start());
    const id = this.nextId++;
    let settle: (() => void) | undefined;
    try {
      return await new Promise<string>((resolve, reject) => {
        const onMessage = (message: unknown) => {
          const answer = message as Answer;
          if (answer.id !== id) return;
          if (answer.text !== undefined) resolve(answer.text);
          else reject(new Error(answer.error ?? "no answer"));
        };
        const onGone = () => reject(new Error("the speech engine stopped unexpectedly"));
        const stop = (reason: string) => {
          reject(new Error(reason));
          void this.end();
        };
        const onAbort = () => stop("cancelled");
        const timer = setTimeout(() => stop("the speech engine did not answer"), this.options.jobTimeoutMs ?? JOB_TIMEOUT_MS);
        settle = () => {
          clearTimeout(timer);
          child.off("message", onMessage);
          child.off("exit", onGone);
          child.off("error", onGone);
          job.signal?.removeEventListener("abort", onAbort);
        };
        child.on("message", onMessage);
        child.once("exit", onGone);
        child.once("error", onGone);
        job.signal?.addEventListener("abort", onAbort, { once: true });
        child.send({ id, pcm: job.pcm.toString("base64"), language: this.options.language }, (error) => {
          if (error) onGone();
        });
      });
    } finally {
      settle?.();
      // Two models in memory at once is what one-at-a-time is there to prevent.
      if (this.child === undefined) await exited(child);
    }
  }

  private start(): ChildProcess {
    // Not `fork`: bun's asks a compiled program to be bun, which it cannot (index.ts answers this command
    // line there). The server's own options, a loader or a debugger port, have nothing to do in it either.
    const child = spawn(process.execPath, [this.options.worker, this.options.engineDir, this.options.modelPath], {
      env: withoutChildGuard(process.env),
      // As JSON, the one format bun (the native program) and the node it starts have in common.
      serialization: "json",
      stdio: ["ignore", "ignore", "inherit", "ipc"],
      windowsHide: true,
    });
    const forget = () => {
      if (this.child === child) this.child = undefined;
    };
    child.once("exit", forget);
    // Failed to start, or to be sent something: `run` reports it.
    child.on("error", forget);
    return child;
  }

  private async end(): Promise<void> {
    clearTimeout(this.idle);
    const child = this.child;
    if (child === undefined) return;
    this.child = undefined;
    child.kill("SIGKILL");
    await exited(child);
  }
}

function exited(child: ChildProcess): Promise<void> {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => child.once("exit", () => resolve()));
}
