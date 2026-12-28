/**
 * Integration-test harness: boots a real server against a throwaway workspace and
 * talks to it over HTTP/WebSocket, the way a browser would. No mocks — the point
 * of these tests is the wiring (confinement, auth, session bookkeeping) that unit
 * tests of the pure functions cannot see.
 */
import { spawn, execSync } from "node:child_process";
import { mkdtemp, rm, writeFile, mkdir, readFile } from "node:fs/promises";
import net from "node:net";
import https from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import WebSocket from "ws";
import { serverCoverageSink } from "./childEnv.mjs";
import { filterCoverageDir } from "./coverageFilter.mjs";

const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENTRY = path.join(SERVER_DIR, "src", "index.ts");
// The binary itself, not `npx tsx`: one less process between us and the server, and
// one less wrapper that swallows the signal meant for it.
// Use node directly with a loader flag instead of the tsx binary; the .cmd
// wrapper on Windows combined with `detached: true` produces spawn EINVAL.
const TSX_LOADER = "--import=tsx/esm";
// Before the loader, as in the package scripts: compiling what it has not cached uses the pool this sizes.
const THREAD_POOL = `--import=${pathToFileURL(path.join(SERVER_DIR, "src", "threadPool.mjs")).href}`;

// A test process that is killed, or fails during its setup, never calls stop().
const EXIT_WITH_PARENT = `--import=${new URL("./exitWithParent.mjs", import.meta.url).href}?pid=${process.pid}`;

/**
 * A port nothing else is on, from the OS.
 *
 * This used to be `3400 + random(200)` per process, incrementing. node --test runs
 * test files in parallel, so two of them regularly drew the same base — and the
 * loser's client then talked to the *other* file's server. When that server was
 * auth.test.mjs's, which requires a token, the connection came back as
 * `socket closed (4401)` in a test that never configured a token: the release run
 * for v0.6.6 died that way. Binding port 0 and reading back what the kernel picked
 * removes the guess.
 */
/**
 * How long stop() lets a server exit on SIGTERM before killing it. A server in a coverage
 * run writes its V8 coverage on that clean exit, which takes longer than the usual
 * shutdown; killed instead, it would leave nothing to measure.
 */
export const STOP_GRACE_MS = 300;
export const COVERAGE_STOP_GRACE_MS = 15_000;

export function stopGraceMs() {
  return serverCoverageSink() ? COVERAGE_STOP_GRACE_MS : STOP_GRACE_MS;
}

export async function freePort() {
  const probe = net.createServer();
  try {
    await new Promise((resolve, reject) => {
      probe.once("error", reject);
      probe.listen(0, "127.0.0.1", resolve);
    });
    return probe.address().port;
  } finally {
    await new Promise((resolve) => probe.close(resolve));
  }
}

/**
 * Workspace the server is confined to. `files` maps relative paths to string or
 * Buffer content; parent directories are created as needed.
 */
export async function makeWorkspace(files = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "pi-outpost-test-"));
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(root, rel);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return root;
}

/**
 * The text of a JSON file another process writes, once it is there whole.
 *
 * The fixtures write theirs with writeFileSync, which creates the file before filling it: a read
 * in between finds it empty (seen on CI's Linux, then on its Windows). Existing is not enough;
 * only a whole JSON document is the result.
 */
export async function waitForJsonFile(file, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const text = await readFile(file, "utf8").catch(() => undefined);
    if (text !== undefined && isJson(text)) return text;
    if (Date.now() > deadline) throw new Error(`${path.basename(file)} never written whole: ${JSON.stringify(text)}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

function isJson(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** What the server under test tells its user to type: npm's native packages have a command of their own. */
export const COMMAND = /[\\/]node_modules[\\/]@pi-outpost[\\/]native-[^\\/]+[\\/][^\\/]+$/.test(process.env.PI_OUTPOST_TEST_EXE ?? "") ? "pi-outpost-native" : "pi-outpost";

/**
 * Start a server on `config.server.port` with the given config (paths already
 * absolute). Resolves once /health answers. Always `await server.stop()`.
 */
export async function startServer(root, config = {}, options = {}) {
  // freePort() releases the port it found before the server binds it, and the test
  // files run in parallel processes: another server can take it in between. The
  // server then dies at bind, so a port this harness chose is retried on a new one.
  // A port the test named is the test's to keep, and is never changed.
  const chosenPort = config.server?.port === undefined;
  for (let attempt = 1; ; attempt += 1) {
    const port = chosenPort ? await freePort() : config.server.port;
    try {
      return await startServerOn(root, config, options, port);
    } catch (error) {
      if (!chosenPort || attempt >= 3 || !(error instanceof PortTakenError)) throw error;
    }
  }
}

/**
 * Signal a server's whole *group* (negative pid): tsx does not forward signals to the node
 * process it spawns, so killing the child alone would orphan the server.
 */
function killTree(pid, signal) {
  try {
    if (process.platform === "win32") execSync(`taskkill /pid ${pid} /T /F`, { stdio: "ignore", windowsHide: true });
    else process.kill(-pid, signal);
  } catch {
    // already gone
  }
}

/** The server died because its port was taken before it could bind it. */
class PortTakenError extends Error {}

async function startServerOn(root, config, options, port) {
  const full = {
    cwd: root,
    // Sessions, settings and extensions live inside the throwaway workspace: without
    // this the agent would load the *developer's* ~/.pi/agent — their extensions can
    // pop dialogs and stall session creation, and tests would write to real sessions.
    agentDir: path.join(root, ".pi-agent"),
    sandbox: { root, allowWrite: true, writableRoot: root, allowBash: false },
    noSkills: true,
    noPromptTemplates: true,
    webContext: false,
    // A test starts a real server, and a real server opens a browser. Sixty of them
    // opened sixty tabs on the developer's desktop the first time this shipped — the
    // suite is a deployment that must never open one, and says so.
    openBrowser: false,
    ...config,
    server: { host: "127.0.0.1", ...config.server, port },
  };
  const configPath = path.join(root, "pi-outpost.test.json");
  await writeFile(configPath, JSON.stringify(full, null, 2));

  // `detached` gives the server its own process group, so stop() can take the whole
  // thing down. Without it, killing the child leaves the real node process alive,
  // still holding this file's stdout pipe — the test file then never exits, and the
  // CI job hangs until it is cancelled. (macOS happened to reap it; Linux does not.)
  // `options.env` patches the child's environment; a key set to undefined is *removed*.
  // Credential tests need that: the developer's own ANTHROPIC_API_KEY (or CI's) would
  // otherwise configure the very server the test needs to find unconfigured.
  // PI_OFFLINE keeps the SDK's model runtime off the network. Without it,
  // ModelRuntime.refresh() fetches remote model catalogs — on a CI runner that
  // request hangs, and set_credential went from ~200 ms to 20 s (its ceiling) in
  // roughly a quarter of runs, which is the whole of #27. These tests assert local
  // onboarding behaviour; a remote catalog has nothing to do with what they check.
  // NODE_V8_COVERAGE is always named, never inherited: node's child_process copies the
  // parent's value into any child environment that does not name it, and a server killed
  // mid-write left a half-written file that failed the reporter ("Unterminated string in
  // JSON"). Outside a coverage run it is blanked. In `npm run test:coverage` it is that
  // run's directory: the server is the code being measured, stop() gives it time to exit
  // cleanly and write it, and the run cuts each file down to server/src.
  // testChildEnvironment.test.ts holds every launch to this.
  const env = { ...process.env, PI_OUTPOST_CONFIG: configPath, PI_OFFLINE: "1", NODE_V8_COVERAGE: serverCoverageSink() };
  for (const [key, value] of Object.entries(options.env ?? {})) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }

  // `options.entry` runs an already-bundled server instead of the TypeScript source —
  // the only way to observe a build-time define (`__PI_SDK_VERSION__`) at the wire,
  // since a source run is precisely the shape those defines are absent from.
  // In a coverage run, dependencies' source maps are kept out of the server's coverage file
  // from the start (stripDependencySourceMaps.mjs); the filter in stop() does the rest.
  const coverageImports = serverCoverageSink() ? [`--import=${pathToFileURL(path.join(SERVER_DIR, "test", "stripDependencySourceMaps.mjs")).href}`] : [];
  const argv = options.entry ? [options.entry] : [EXIT_WITH_PARENT, THREAD_POOL, TSX_LOADER, ...coverageImports, ENTRY];
  // `options.executable` runs a standalone executable instead, with the same configuration and
  // environment: what a user who downloaded it runs. `PI_OUTPOST_TEST_EXE` does so for every server that names no entry.
  const executable = options.executable ?? (options.entry ? undefined : process.env.PI_OUTPOST_TEST_EXE);
  const child = spawn(executable ?? process.execPath, executable ? [] : argv, {
    cwd: SERVER_DIR,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
    // No console window per server. A test run starts several, and each one that
    // flashes is a black rectangle thrown across whatever is on screen.
    windowsHide: true,
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));

  const secure = Boolean(config.server?.tls);
  const base = `${secure ? "https" : "http"}://127.0.0.1:${port}`;
  const deadline = Date.now() + 60_000;
  // The exit code can be known before the pipes are drained: wait for them, or the
  // reason the server gave for dying is lost and the failure reads "exited (1):".
  let closed = false;
  const drained = new Promise((resolve) => child.once("close", () => {
    closed = true;
    resolve();
  }));
  for (;;) {
    if (child.exitCode !== null) {
      await Promise.race([drained, new Promise((r) => setTimeout(r, 2_000))]);
      const Failure = /EADDRINUSE|is already in use/.test(log) ? PortTakenError : Error;
      throw new Failure(`server exited (${child.exitCode}):\n${log}`);
    }
    try {
      const health = new URL("/health", base);
      if (health.hostname !== "127.0.0.1" || health.port !== String(port)) throw new Error("test health check escaped its local server");
      const res = secure ? await new Promise((resolve, reject) => {
        const request = https.get(health, { ca: options.ca, timeout: 1000 }, (response) => {
          response.resume();
          resolve({ ok: response.statusCode === 200 });
        });
        request.on("timeout", () => request.destroy(new Error("TLS health timed out")));
        request.on("error", reject);
      }) : await fetch(health);
      // Ready, and *ours*. freePort() let the port go before the child bound it, so
      // another test file's server may hold it and answer here while the child is still
      // on its way to dying at bind — harnessOwnServer.test.mjs. The child logs its
      // session only after it has bound the port, so that line means the port is ours.
      if (res.ok && log.includes("[pi] session ")) break;
    } catch {
      // not listening yet
    }
    if (Date.now() > deadline) {
      killTree(child.pid, "SIGKILL");
      throw new Error(`server did not start:\n${log}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  // Every server has a token (serverToken.ts): the one configured, or the one it
  // generated in its throwaway agent directory — read back, as an operator would.
  // The environment wins over the file, as it does in the server (applyRuntime).
  const token = env.PI_OUTPOST_TOKEN ?? config.server?.token ?? (full.agentDir ? (await readFile(path.join(full.agentDir, "outpost-token"), "utf8")).trim() : undefined);

  return {
    port,
    base,
    root,
    /** The token this server requires. */
    token,
    /** `Authorization` for an HTTP request to this server. */
    authHeaders: token ? { Authorization: `Bearer ${token}` } : {},
    /** The config the server loaded — for tests that make it unwritable. */
    configFile: configPath,
    /** The WebSocket URL with this server's token; another token to try that, `null` for none. */
    wsUrl: (supplied) => {
      const sent = supplied === undefined ? token : supplied;
      return `${secure ? "wss" : "ws"}://127.0.0.1:${port}/ws${sent ? `?token=${encodeURIComponent(sent)}` : ""}`;
    },
    log: () => log,
    async stop() {
      killTree(child.pid, "SIGTERM");
      const waitForExit = async (timeoutMs) => {
        if (closed) return true;
        let timer;
        const timedOut = new Promise((resolve) => {
          timer = setTimeout(() => resolve(false), timeoutMs);
        });
        const exited = await Promise.race([drained.then(() => true), timedOut]);
        clearTimeout(timer);
        return exited;
      };
      const stopped = await waitForExit(stopGraceMs());
      if (!stopped) killTree(child.pid, "SIGKILL");
      const exited = await waitForExit(5_000);
      if (!exited) throw new Error(`test server ${child.pid} did not exit after termination`);
      // In a coverage run, cut what this server just wrote down to server/src now, so
      // its ~20 MB of dependency entries and source maps never pile up on disk.
      const coverageDir = env.NODE_V8_COVERAGE;
      if (coverageDir) await filterCoverageDir(coverageDir, { match: (name) => name.startsWith(`coverage-${child.pid}-`) });
      // Windows may briefly keep descendant handles open after taskkill returns.
      // Wait for the parent process above, then allow transient EBUSY about nine seconds to clear.
      await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    },
  };
}

/** Connect and collect server messages; `waitFor` resolves on the first matching one. */
export function connect(url, options) {
  const ws = new WebSocket(url, options);
  const received = [];
  const waiters = [];
  let closeInfo = null;

  ws.on("message", (data) => {
    const message = JSON.parse(data.toString());
    received.push(message);
    for (const waiter of [...waiters]) {
      if (waiter.matches(message)) {
        waiters.splice(waiters.indexOf(waiter), 1);
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      }
    }
  });
  ws.on("close", (code) => {
    closeInfo = { code };
    for (const waiter of waiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error(`socket closed (${code})`));
    }
  });

  return {
    ws,
    received,
    closed: () => closeInfo,
    send: (message) => ws.send(JSON.stringify(message)),
    /**
     * First message matching `match` (a type string or predicate), or reject on timeout.
     *
     * The timer is cleared the moment the wait settles. Left running, it holds the event
     * loop open for its full duration *after the test has passed*: a file whose longest
     * wait is 180 s exits 180 s late, and node --test counts that idle process against
     * its concurrency limit — starving the remaining files on a CI runner.
     */
    waitFor(match, timeoutMs = 60_000) {
      const predicate = typeof match === "string" ? (m) => m.type === match : match;
      const existing = received.find(predicate);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const waiter = { matches: predicate, resolve, reject };
        waiter.timer = setTimeout(() => {
          const i = waiters.indexOf(waiter);
          if (i >= 0) {
            waiters.splice(i, 1);
            reject(new Error(`timed out waiting for ${typeof match === "string" ? match : "predicate"}`));
          }
        }, timeoutMs);
        waiters.push(waiter);
      });
    },
    /** Resolves with the close code (never rejects) — for auth rejection tests. */
    waitForClose(timeoutMs = 10_000) {
      if (closeInfo) return Promise.resolve(closeInfo.code);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("socket did not close")), timeoutMs);
        ws.on("close", (code) => {
          clearTimeout(timer);
          resolve(code);
        });
      });
    },
    open() {
      if (ws.readyState === WebSocket.OPEN) return Promise.resolve();
      return new Promise((resolve, reject) => {
        ws.on("open", resolve);
        ws.on("error", reject);
      });
    },
    close: () => ws.close(),
  };
}

/** A 4×4 PNG — enough to exercise the image content-type path. */
export const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAB9BqOAAAAF0lEQVR4nGP8z8DAwMDAxMDAwMDAwAAABgwBAdN7CzsAAAAASUVORK5CYII=",
  "base64",
);
