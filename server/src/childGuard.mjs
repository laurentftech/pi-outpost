/**
 * The sandbox and the extension approvals, in a process an extension starts.
 *
 * `childSessions.ts` holds the sessions made in the server's own process. An extension may also run its
 * sub-agents in another one — the background runs of `pi-subagents`, or `pi` itself — which loads pi's SDK
 * afresh, with pi's own unconfined tools. This file is what such a process loads first: the server puts it
 * in its own `NODE_OPTIONS` (`childChannel.ts`), which extensions hand on with the rest of the environment.
 *
 * In a process that never loads pi's SDK it does nothing. In one that does, the sessions get the same
 * treatment as the server's children, and the tools they get are not run there: each call goes back to the
 * server, which runs the project's own confined tool. There is one sandbox, in one place.
 *
 * It fails closed: a server that is gone, a project it does not know, or a pi laid out in a way this file
 * does not know, means no built-in tool, or no pi at all — never pi's unconfined ones.
 *
 * Plain JavaScript on Node's own modules only, as one file: it is loaded by Node itself, from a copy under
 * the agent directory, whichever way pi-outpost was installed. The server imports the parts both share.
 */
import { randomUUID } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import * as nodeModule from "node:module";
import { createConnection } from "node:net";
import path from "node:path";

/** Names the file where the server says what its projects' children get. Unset, this file does nothing. */
export const GUARD_ENV = "PI_OUTPOST_CHILD_GUARD";

/** How this file is named in `NODE_OPTIONS`, from the copy the server wrote. */
const GUARD_OPTION = /(?:^|\s+)--import=file:\S*\/child-guard\/guard-[0-9a-f]+\.mjs(?=\s|$)/g;

/** `env` without the guard: for what the user runs, and for pi-outpost's own processes. */
export function withoutChildGuard(env) {
  const { [GUARD_ENV]: _guard, NODE_OPTIONS: options, ...rest } = env;
  const left = options?.replace(GUARD_OPTION, "").trim();
  return left ? { ...rest, NODE_OPTIONS: left } : rest;
}

/** pi's own tools, which a sandbox replaces or withholds. */
export const PI_BUILTIN_TOOL_NAMES = ["read", "bash", "powershell", "edit", "write", "grep", "find", "ls"];

/** One directory under one name, whichever link it was reached by. */
export function directoryOf(directory) {
  try {
    return realpathSync(directory);
  } catch {
    return path.resolve(directory);
  }
}

function contains(directory, inner) {
  const relative = path.relative(directory, inner);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/** The entry of `policies` (by project directory) that holds for a session in `cwd`: the innermost project. */
export function policyHolding(policies, cwd) {
  const real = directoryOf(cwd);
  const holding = policies.filter(([directory]) => contains(directory, real)).sort(([a], [b]) => b.length - a.length);
  return holding[0]?.[1];
}

/**
 * `tool` for a child that was started in another directory than the project's (a git worktree):
 * the sandboxed tools run in the project, so they would read and write the wrong copy. Refused, and said.
 */
function refusedElsewhere(tool, childCwd, projectCwd) {
  return {
    ...tool,
    execute: async () => {
      throw new Error(
        `This agent was started in ${childCwd}, and the sandbox confines tools to ${projectCwd}. ` +
          "Start it in the project's own directory, without worktree isolation.",
      );
    },
  };
}

/** The confined tools that stand in for `names` in a child started in `cwd`. */
export function confinedChildTools(names, cwd, policy) {
  const wanted = new Set(names);
  const elsewhere = policy !== undefined && directoryOf(cwd) !== directoryOf(policy.cwd);
  return (policy?.tools ?? [])
    .filter((tool) => wanted.has(tool.name) && PI_BUILTIN_TOOL_NAMES.includes(tool.name))
    .map((tool) => ({
      ...(elsewhere ? refusedElsewhere(tool, cwd, policy.cwd) : tool),
      // Registered, not switched on: which of them are active stays the child's own choice.
      defaultActive: false,
    }));
}

/** Gives `session` the project's confined tools under the built-in names it had; none where there is no policy. */
export function confineSession(session, policy) {
  if (session._baseToolDefinitions.size === 0) return;
  const names = [...session._baseToolDefinitions.keys()];
  session._baseToolDefinitions = new Map();
  const excluded = session._excludedTools;
  const withheld = new Set(policy === undefined ? PI_BUILTIN_TOOL_NAMES : policy.withheld);
  session._excludedTools = (name) => withheld.has(name) || excluded?.(name) === true;
  // Last among the custom tools, where the SDK lets them win over an extension's of the same name,
  // as they do in the parent.
  session._customTools = [
    ...session._customTools.filter((tool) => !PI_BUILTIN_TOOL_NAMES.includes(tool.name)),
    ...confinedChildTools(names, session._cwd, policy),
  ];
}

/** How each held settings manager reads the project's settings by itself. */
const ownReads = new WeakMap();

/** What a package entry of the settings says, as one comparable string. */
export const packageKey = (entry) =>
  typeof entry === "string" ? entry : typeof entry?.source === "string" ? JSON.stringify(entry) : undefined;

/** Has `settingsManager` read the project's settings without these files and packages, in place of any named before. */
export function withholdFromSettings(settingsManager, files, packages) {
  const without = new Set(packages);
  const read = ownReads.get(settingsManager) ?? settingsManager.getProjectSettings.bind(settingsManager);
  ownReads.set(settingsManager, read);
  settingsManager.getProjectSettings = () => {
    const settings = read();
    return {
      ...settings,
      extensions: [...(settings.extensions ?? []), ...files.map((file) => `-${file}`)],
      packages: (settings.packages ?? []).filter((entry) => {
        const key = packageKey(entry);
        return key === undefined || !without.has(key);
      }),
    };
  };
}

/** Leaves the withheld extension files out of those `loader` was handed by their paths. */
export function withholdGivenPaths(loader, paths) {
  const withheld = new Set(paths.map(directoryOf));
  loader.additionalExtensionPaths = loader.additionalExtensionPaths.filter((given) => !withheld.has(directoryOf(path.resolve(loader.cwd, given))));
}

/** What whoever started a sub-agent is told when the user stops it. */
export const STOPPED_BY_USER = "Stopped by the user before it had finished.";

/**
 * A way to stop `session` that its extension cannot take for an end: interrupted, a session's `prompt`
 * returns as it does when the work is done, and extensions report it so. Stopped here, it fails.
 */
export function stopper(session) {
  const stops = new Set();
  // The message that was cut short says why too: some extensions report its error, not the prompt's.
  session.subscribe(({ type, message }) => {
    if (stopping && type === "message_end" && message?.role === "assistant" && message.stopReason === "aborted") message.errorMessage = STOPPED_BY_USER;
  });
  let stopping = false;
  const prompt = session.prompt;
  session.prompt = async function (...args) {
    let stopped = false;
    const stop = () => (stopped = true);
    stops.add(stop);
    try {
      return await prompt.apply(this, args);
    } finally {
      stops.delete(stop);
      // eslint-disable-next-line no-unsafe-finally -- whatever it returned or threw, this is why
      if (stopped) throw new Error(STOPPED_BY_USER);
    }
  };
  return async () => {
    for (const stop of stops) stop();
    stopping = true;
    try {
      session.clearQueue();
      await session.abort();
    } finally {
      stopping = false;
    }
  };
}

/* ── The rest runs in the other process only ───────────────────────────────── */

/** What the server says, read anew each time: projects open and close. Undefined when it is gone. */
function serverState(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

const GONE = "The pi-outpost server that confines this agent's tools is not reachable: it was stopped or restarted. Nothing was run.";

/** How long the end of a run waits for the server to have been told of it. */
const TOLD_MS = 2000;

/** One connection to the server, opened when first needed and kept from holding the process open. */
function channel(file) {
  let connection;
  let next = 0;
  const pending = new Map();
  /** How to stop each session told of, by the name it was told under. */
  const stops = new Map();

  const open = () => {
    const state = serverState(file);
    if (!state?.socket) throw new Error(GONE);
    const socket = createConnection(state.socket);
    const own = { socket };
    connection = own;
    let buffered = "";
    const closed = () => {
      if (connection === own) connection = undefined;
      for (const [id, waiting] of pending) {
        if (waiting.socket !== socket) continue;
        pending.delete(id);
        waiting.reject(new Error(GONE));
      }
    };
    socket.setEncoding("utf8");
    socket.on("error", closed);
    socket.on("close", closed);
    socket.on("data", (chunk) => {
      buffered += chunk;
      const lines = buffered.split("\n");
      buffered = lines.pop();
      for (const line of lines) {
        const message = JSON.parse(line);
        if ("stop" in message) {
          stops.get(message.stop)?.().catch(() => {});
          continue;
        }
        const waiting = pending.get(message.id);
        if (waiting === undefined) continue;
        if ("update" in message) {
          waiting.onUpdate?.(message.update);
          continue;
        }
        pending.delete(message.id);
        if (pending.size === 0) socket.unref();
        if ("error" in message) waiting.reject(new Error(message.error));
        else waiting.resolve(message.result);
      }
    });
    socket.write(`${JSON.stringify({ token: state.token })}\n`);
    return own;
  };

  const ask = (request, { signal, onUpdate } = {}) =>
    new Promise((resolve, reject) => {
      signal?.throwIfAborted();
      const { socket } = connection ?? open();
      const id = ++next;
      const cancel = () => socket.write(`${JSON.stringify({ id, cancel: true })}\n`);
      const settled = (settle) => (value) => {
        signal?.removeEventListener("abort", cancel);
        settle(value);
      };
      pending.set(id, { socket, onUpdate, resolve: settled(resolve), reject: settled(reject) });
      signal?.addEventListener("abort", cancel, { once: true });
      socket.ref();
      socket.write(`${JSON.stringify({ id, ...request })}\n`);
    });
  /** Says something that has no answer, and that nothing here depends on. */
  const tell = (notice) => {
    try {
      const { socket } = connection ?? open();
      if (pending.size === 0) socket.unref();
      socket.write(`${JSON.stringify(notice)}\n`);
    } catch {
      // The server is gone, and with it those who were watching.
    }
  };
  /** Once all that was told is out of this process, or the server has had its time to take it. */
  const told = () =>
    new Promise((resolve) => {
      if (connection === undefined) return resolve();
      const timer = setTimeout(resolve, TOLD_MS);
      connection.socket.write("", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  return { ask, tell, told, stops };
}

/** What pi's own tools read of the session that calls them: its name for a command, and what its model can take. */
function describeSession(ctx) {
  const { model } = ctx;
  return {
    id: ctx.sessionManager.getSessionId(),
    file: ctx.sessionManager.getSessionFile(),
    thinkingLevel: ctx.thinkingLevel,
    model: model && { id: model.id, provider: model.provider, input: model.input, inputLimits: model.inputLimits },
  };
}

/** A project's tool as this process has it: described here, run by the server. */
function remoteTool(tool, policy, own, ask) {
  return {
    ...tool,
    // What pi does to a model's arguments before checking them is code, and stays this pi's.
    ...(own?.prepareArguments ? { prepareArguments: own.prepareArguments } : {}),
    execute: (toolCallId, params, signal, onUpdate, ctx) =>
      ask({ op: "tool", cwd: policy.cwd, name: tool.name, toolCallId, params, session: describeSession(ctx) }, { signal, onUpdate }),
  };
}

/** How often a message being written is told again, whole. */
const WRITING_MS = 250;

/** Tells the server what `session` does, so that its clients can follow it as they follow those that run there. */
function announce(session, { tell, told, stops }) {
  const id = randomUUID();
  stops.set(id, stopper(session));
  // Whoever ran it may end this process as soon as it has its answer, and on Windows what is still being
  // written to a pipe is lost with it: the last reply, and that the work was done.
  const prompt = session.prompt;
  session.prompt = async function (...args) {
    try {
      return await prompt.apply(this, args);
    } finally {
      await told();
    }
  };
  const say = (event) =>
    tell({
      child: id,
      cwd: session._cwd,
      parentSession: session.sessionManager.getHeader()?.parentSession,
      name: session.sessionManager.getSessionName(),
      file: session.sessionManager.getSessionFile(),
      model: session.model && { provider: session.model.provider, id: session.model.id },
      event,
    });
  let writing;
  let timer;
  const settled = () => {
    clearTimeout(timer);
    timer = writing = undefined;
  };
  session.subscribe((event) => {
    switch (event.type) {
      case "agent_start":
        // Everything before it, what a compaction has made of it included.
        say({ type: event.type, messages: session.messages });
        return;
      case "message_update":
        writing = event.message;
        timer ??= setTimeout(() => {
          const message = writing;
          settled();
          say({ type: "message_update", message });
        }, WRITING_MS);
        timer.unref();
        return;
      case "message_end":
        settled();
        say({ type: event.type, message: event.message });
        return;
      case "tool_execution_start":
        say({ type: event.type, toolName: event.toolName, args: event.args });
        return;
      case "agent_end":
        settled();
        say({ type: event.type });
    }
  });
  const dispose = session.dispose;
  session.dispose = function (...args) {
    settled();
    stops.delete(id);
    say({ type: "disposed" });
    return dispose.apply(this, args);
  };
}

const UNKNOWN_PI = "This version of Pi builds its sessions in a way pi-outpost does not know: its tools could not be confined. Refusing to start it.";

function guardSessions(AgentSession, file, server, mcpAllowed) {
  const prototype = AgentSession?.prototype;
  const refresh = prototype?._refreshToolRegistry;
  if (typeof refresh !== "function") throw new Error(UNKNOWN_PI);
  const heldRunners = new WeakSet();
  const announced = new WeakSet();
  prototype._refreshToolRegistry = function (options) {
    if (!(this._baseToolDefinitions instanceof Map) || !Array.isArray(this._customTools)) throw new Error(UNKNOWN_PI);
    const runner = this._extensionRunner;
    if (runner && !heldRunners.has(runner)) {
      heldRunners.add(runner);
      const trusted = runner.isProjectTrustedFn;
      runner.isProjectTrustedFn = () => trusted() && mcpAllowed.get(directoryOf(this._cwd)) === true;
    }
    const state = serverState(file);
    const policy = state && policyHolding(state.projects.map((project) => [project.directory, project]), this._cwd);
    // As in the server: no sandbox anywhere leaves pi its own tools. Not knowing is not that.
    if (state === undefined || (policy ? policy.tools !== undefined : state.sandboxed)) {
      const own = this._baseToolDefinitions;
      confineSession(this, policy && { ...policy, tools: policy.tools.map((tool) => remoteTool(tool, policy, own.get(tool.name), server.ask)) });
    }
    // Once: a session builds its tools several times.
    if (!announced.has(this)) {
      announced.add(this);
      announce(this, server);
    }
    return refresh.call(this, options);
  };
}

function guardLoaders(DefaultResourceLoader, { ask }, mcpAllowed) {
  const prototype = DefaultResourceLoader?.prototype;
  const reload = prototype?.reload;
  if (typeof reload !== "function") throw new Error(UNKNOWN_PI);
  prototype.reload = async function (options) {
    const { files, packages, paths, mcp } = await ask({ op: "extensions", cwd: this.cwd });
    mcpAllowed.set(directoryOf(this.cwd), mcp);
    withholdFromSettings(this.settingsManager, files, packages);
    withholdGivenPaths(this, paths);
    return reload.call(this, options);
  };
}

/** A file of pi's package, whatever its scope is called, or pi's own repository built. */
const PI_FILE = /\/(?:pi-)?coding-agent\/dist\/([^?#]+)/;

/** pi's command is one bundled file, whose classes are out of reach; the same command unbundled is beside it. */
const UNBUNDLED = {
  "bundle/cli.js": 'import "../cli.js";',
  "bundle/rpc-entry.js": 'import "../rpc-entry.js";',
  "bundle/index.js": 'export * from "../index.js";',
};

const KEY = "pi-outpost.child-guard";
const CALLS = {
  "core/agent-session.js": "sessions(AgentSession)",
  "core/resource-loader.js": "loaders(DefaultResourceLoader)",
  // Once the whole of pi is loaded: both classes were where they are looked for.
  "index.js": "complete()",
  "main.js": "complete()",
};

function install(file) {
  const server = channel(file);
  const mcpAllowed = new Map();
  const held = new Set();
  globalThis[Symbol.for(KEY)] = {
    sessions: (AgentSession) => {
      guardSessions(AgentSession, file, server, mcpAllowed);
      held.add("sessions");
    },
    loaders: (DefaultResourceLoader) => {
      guardLoaders(DefaultResourceLoader, server, mcpAllowed);
      held.add("loaders");
    },
    complete: () => {
      if (held.size !== 2) throw new Error(UNKNOWN_PI);
    },
  };
  nodeModule.registerHooks({
    load(url, context, nextLoad) {
      const name = PI_FILE.exec(url)?.[1];
      if (name === undefined) return nextLoad(url, context);
      if (Object.hasOwn(UNBUNDLED, name)) return { format: "module", shortCircuit: true, source: UNBUNDLED[name] };
      if (name.startsWith("bundle/")) throw new Error(UNKNOWN_PI);
      const loaded = nextLoad(url, context);
      const call = Object.hasOwn(CALLS, name) ? CALLS[name] : undefined;
      if (call === undefined) return loaded;
      const source = typeof loaded.source === "string" ? loaded.source : new TextDecoder().decode(loaded.source);
      return { ...loaded, source: `${source}\n;globalThis[Symbol.for(${JSON.stringify(KEY)})].${call};\n` };
    },
  });
}

// A Node without load hooks (before 22.15) is too old for pi, and may still run any other program.
// Once: a pi-outpost that an extension started imports this file too, after Node loaded it.
if (process.env[GUARD_ENV] && nodeModule.registerHooks && globalThis[Symbol.for(KEY)] === undefined) install(process.env[GUARD_ENV]);
