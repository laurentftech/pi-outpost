/**
 * The terminal of the native program on Linux and macOS: Bun's own pseudo-terminal, in node-pty's shape.
 *
 * node-pty reads its terminal through a `tty.ReadStream`, which Bun ends as soon as it is opened: the shell
 * was gone before its first prompt. Bun's own needs no native module, so nothing to compile on Linux.
 * On Windows node-pty works under Bun, and stays.
 */
import path from "node:path";
import type { PtyLike } from "./mxcSdk.ts";

interface BunTerminal {
  write(data: string): number;
  resize(cols: number, rows: number): void;
  close(): void;
}
interface BunProcess {
  pid: number;
  terminal: BunTerminal;
  kill(signal?: string): void;
}
export interface BunSpawner {
  spawn(
    command: string[],
    options: {
      cwd: string;
      env: Record<string, string>;
      terminal: { name: string; cols: number; rows: number; data(terminal: BunTerminal, bytes: Uint8Array): void; exit(): void };
      onExit(process: BunProcess, exitCode: number | null, signal: string | number | null): void;
    },
  ): BunProcess;
}

/** As in node-pty: a background job may keep the terminal open once the shell is gone, and is not waited for. */
const LAST_OUTPUT_MS = 200;

/** Bun, where its pseudo-terminal is the one to use: undefined under Node, and on Windows. */
export function bunTerminal(runtime: object = globalThis, platform: NodeJS.Platform = process.platform): BunSpawner | undefined {
  const bun = (runtime as { Bun?: BunSpawner & { Terminal?: unknown } }).Bun;
  return platform !== "win32" && bun?.Terminal !== undefined ? bun : undefined;
}

export interface PtySpawnOptions {
  name: string;
  cols: number;
  rows: number;
  cwd: string;
  env: Record<string, string | undefined>;
}

export function bunPtySpawn(bun: BunSpawner, file: string, args: string[], options: PtySpawnOptions): PtyLike {
  const dataListeners = new Set<(data: string) => void>();
  const exitListeners = new Set<(event: { exitCode: number }) => void>();
  const env = Object.fromEntries(Object.entries({ ...options.env, PWD: options.cwd, TERM: options.name }).filter((entry): entry is [string, string] => entry[1] !== undefined));
  const decoder = new TextDecoder();
  let outputEnded = false;
  let ended: { exitCode: number } | undefined;
  let told = false;
  // The exit is told after the last output, whichever Bun reports first.
  const tell = () => {
    if (told || ended === undefined) return;
    told = true;
    child.terminal.close();
    for (const listener of exitListeners) listener(ended);
  };
  const child = bun.spawn([file, ...args], {
    cwd: options.cwd,
    env,
    terminal: {
      name: options.name,
      cols: options.cols,
      rows: options.rows,
      data(_terminal, bytes) {
        const text = decoder.decode(bytes, { stream: true });
        if (text) for (const listener of dataListeners) listener(text);
      },
      exit() {
        outputEnded = true;
        tell();
      },
    },
    onExit(_process, exitCode) {
      ended = { exitCode: exitCode ?? 0 }; // by a signal: 0, as node-pty says
      if (outputEnded) queueMicrotask(tell);
      else setTimeout(tell, LAST_OUTPUT_MS);
    },
  });
  return {
    pid: child.pid,
    process: path.basename(file),
    onData(listener) {
      dataListeners.add(listener);
      return { dispose: () => dataListeners.delete(listener) };
    },
    onExit(listener) {
      exitListeners.add(listener);
      if (told) queueMicrotask(() => listener(ended!));
      return { dispose: () => exitListeners.delete(listener) };
    },
    write(data) {
      if (!ended) child.terminal.write(data);
    },
    resize(cols, rows) {
      if (!ended) child.terminal.resize(cols, rows);
    },
    kill(signal = "SIGHUP") {
      if (!ended) child.kill(signal);
    },
  };
}
