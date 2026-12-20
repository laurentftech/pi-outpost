/**
 * The confined tools, for the sub-agents an extension runs in a process of their own.
 *
 * `openChildChannel` puts `childGuard.mjs` in this process's `NODE_OPTIONS`, so that every Node an
 * extension starts with this environment loads it first, and listens for those that load pi: they ask what
 * the project withholds, have each tool call run here, by the project's own confined tools, and tell what
 * their sessions do, for the clients that follow them.
 *
 * Who may ask is who can read the file named by `GUARD_ENV`, which holds the address and a token: it is
 * under the agent directory, which no confined command can read. What they can have is a project's confined
 * tools, and nothing more.
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { GUARD_ENV, PI_BUILTIN_TOOL_NAMES, policyHolding, withoutChildGuard, type ChildTools } from "./childGuard.mjs";
import { childPolicies, onChildPolicies, withheldIn } from "./childSessions.ts";
import { RemoteChild, type ChildNotice } from "./remoteChild.ts";

/** childGuard.mjs, inlined at bundle time: an installed pi-outpost has no such file beside it. */
declare const __PI_OUTPOST_CHILD_GUARD__: string;
const guardSource = (): string =>
  typeof __PI_OUTPOST_CHILD_GUARD__ === "string" ? __PI_OUTPOST_CHILD_GUARD__ : readFileSync(new URL("./childGuard.mjs", import.meta.url), "utf8");

/** The calling session, as far as pi's own tools read it (`describeSession` in childGuard.mjs). */
interface ChildSession {
  id: string;
  file?: string;
  thinkingLevel?: string;
  model?: object;
}

type ToolContext = Parameters<ToolDefinition["execute"]>[4];

/** A context for a tool that runs here and is called from there. */
function contextFor(cwd: string, { id, file, thinkingLevel, model }: ChildSession): ToolContext {
  return { cwd, hasUI: false, model, thinkingLevel, sessionManager: { getSessionId: () => id, getSessionFile: () => file } } as unknown as ToolContext;
}

type Request =
  | { id: number; op: "extensions"; cwd: string }
  | { id: number; op: "tool"; cwd: string; name: string; toolCallId: string; params: never; session: ChildSession }
  | { id: number; cancel: true };

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The guard's own copy: named by its content, and left there, as a process that outlives this server may start another. */
function writeGuard(directory: string): string {
  const source = guardSource();
  const file = path.join(directory, `guard-${createHash("sha256").update(source).digest("hex").slice(0, 16)}.mjs`);
  if (!existsSync(file)) {
    const partial = `${file}.${process.pid}`;
    writeFileSync(partial, source);
    renameSync(partial, file);
  }
  return file;
}

/** Puts `content` in `file` at once. Windows refuses while another process is reading it: again, a little later. */
function replaceFile(file: string, content: string): void {
  const partial = `${file}.part`;
  writeFileSync(partial, content, { mode: 0o600 });
  for (let attempt = 1; ; attempt += 1) {
    try {
      renameSync(partial, file);
      return;
    } catch (error) {
      if (attempt === 10) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

/** A local pipe or socket nobody else is on. */
export function localAddress(): string {
  // Not under the agent directory: a Unix socket's path has room for about a hundred characters.
  return process.platform === "win32" ? `\\\\.\\pipe\\pi-outpost-${randomUUID()}` : path.join(mkdtempSync(path.join(tmpdir(), "pi-outpost-")), "s");
}

/**
 * The tools a child of this project may have: pi's own names, confined. The project's others — those that ask
 * the user to widen the sandbox among them — are the project's own session's.
 */
const childTools = ({ tools }: ChildTools) => tools?.filter(({ name }) => PI_BUILTIN_TOOL_NAMES.includes(name));

/** Answers one process. */
function serve(socket: Socket, token: string, agentDir: string): void {
  const running = new Map<number, AbortController>();
  const children = new Map<string, RemoteChild>();
  const follow = (notice: ChildNotice) => {
    let child = children.get(notice.child);
    if (child === undefined) {
      child = new RemoteChild(notice, async () => answer({ stop: notice.child }));
      children.set(notice.child, child);
      policyHolding([...childPolicies()], notice.cwd)?.onChild?.(child, true);
    }
    child.hear(notice);
    if (notice.event.type === "disposed") children.delete(notice.child);
  };
  const answer = (message: object) => {
    if (!socket.destroyed) socket.write(`${JSON.stringify(message)}\n`);
  };
  const handle = async (request: Request): Promise<unknown> => {
    if ("cancel" in request) return undefined;
    if (request.op === "extensions") return withheldIn(request.cwd, agentDir);
    const policy = [...childPolicies().values()].find(({ cwd }) => cwd === request.cwd);
    const tool = policy && childTools(policy)?.find(({ name }) => name === request.name);
    if (tool === undefined) throw new Error(`The sandbox of ${request.cwd} has no tool named ${request.name}.`);
    const abort = new AbortController();
    running.set(request.id, abort);
    const onUpdate = (update: unknown) => answer({ id: request.id, update });
    return tool.execute(request.toolCallId, request.params, abort.signal, onUpdate, contextFor(request.cwd, request.session));
  };
  let buffered = "";
  let admitted = false;
  socket.setEncoding("utf8");
  socket.on("error", () => socket.destroy());
  // Nobody is left to read what its commands print.
  socket.on("close", () => {
    running.forEach((abort) => abort.abort());
    children.forEach((child) => child.gone());
  });
  socket.on("data", (chunk) => {
    buffered += String(chunk);
    const lines = buffered.split("\n");
    buffered = lines.pop()!;
    for (const line of lines) {
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        message = undefined;
      }
      if (typeof message !== "object" || message === null) {
        socket.destroy();
        return;
      }
      if (!admitted) {
        const given = Buffer.from(String((message as { token?: unknown }).token));
        admitted = given.length === token.length && timingSafeEqual(given, Buffer.from(token));
        if (admitted) continue;
        socket.destroy();
        return;
      }
      if ("child" in message) {
        follow(message as ChildNotice);
        continue;
      }
      const request = message as Request;
      if ("cancel" in request) {
        running.get(request.id)?.abort();
        continue;
      }
      handle(request)
        .then(
          (result) => answer({ id: request.id, result }),
          (error: unknown) => answer({ id: request.id, error: error instanceof Error ? error.message : String(error) }),
        )
        .finally(() => running.delete(request.id));
    }
    // Whoever has not said who they are does not get to fill the memory either.
    if (!admitted && buffered.length > 1024) socket.destroy();
  });
}

/** Where the guard and the server's word are kept: no confined command reads the agent directory. */
function guardDirectory(agentDir: string): string {
  const directory = path.join(agentDir, "pi-outpost", "child-guard");
  try {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    accessSync(directory, constants.W_OK);
    return directory;
  } catch {
    // An agent directory mounted read-only: one of this server's own. Who reads it there gets confined tools, no more.
    const own = path.join(mkdtempSync(path.join(tmpdir(), "pi-outpost-")), "child-guard");
    mkdirSync(own);
    return own;
  }
}

async function open(agentDir: string): Promise<void> {
  const directory = guardDirectory(agentDir);
  for (const name of readdirSync(directory)) {
    const pid = /^server-(\d+)\.json$/.exec(name)?.[1];
    if (pid !== undefined && !isAlive(Number(pid))) rmSync(path.join(directory, name), { force: true });
  }
  const file = path.join(directory, `server-${process.pid}.json`);
  rmSync(file, { force: true });

  // First, so that nothing is started without it: until the file is there, such a process gets no tools.
  const options = withoutChildGuard(process.env).NODE_OPTIONS;
  process.env[GUARD_ENV] = file;
  process.env.NODE_OPTIONS = [options, `--import=${pathToFileURL(writeGuard(directory)).href}`].filter(Boolean).join(" ");

  const token = randomBytes(32).toString("hex");
  let socket: string | undefined = localAddress();
  const server = createServer((connection) => serve(connection, token, agentDir));
  await new Promise<void>((resolve) => {
    // Not worth refusing to start for: such a sub-agent is told the server is not reachable, and runs nothing.
    server.on("error", (error) => {
      console.error(`[sandbox] no tools for sub-agents that run in a process of their own: ${error.message}`);
      socket = undefined;
      resolve();
    });
    server.listen(socket, resolve);
  });
  // Neither it nor a sub-agent still connected keeps a server that is done from ending.
  server.unref();
  server.on("connection", (connection) => connection.unref());

  const publish = () => {
    const projects = [...childPolicies()].map(([directory, policy]) => ({
      directory,
      cwd: policy.cwd,
      tools: childTools(policy),
      withheld: policy.withheld ?? [],
    }));
    replaceFile(file, JSON.stringify({ socket, token, sandboxed: projects.some(({ tools }) => tools !== undefined), projects }));
  };
  publish();
  onChildPolicies(publish);
  process.on("exit", () => {
    rmSync(file, { force: true });
    if (socket !== undefined && process.platform !== "win32") rmSync(path.dirname(socket), { recursive: true, force: true });
  });
}

let opened: Promise<void> | undefined;

/** Once for the process, before its first session. Throws when the guard cannot be put in place. */
export function openChildChannel(agentDir: string): Promise<void> {
  return (opened ??= open(agentDir));
}
