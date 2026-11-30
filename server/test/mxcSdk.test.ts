/**
 * MXC through its SDK (`mxcSdk.ts`): pi-outpost's request documents in the SDK's model, proved
 * faithful by the SDK's own `prepareContainerRequest`, which turns them back into the document the
 * executor used to read; and the run, ended as the executor's was. What MXC then confines is the
 * real suites' (`…Mxc.test.ts`).
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { PassThrough } from "node:stream";
import { pathToFileURL } from "node:url";
import { describe, test } from "node:test";
import { isSecurityEnvironmentRefusal, mxcPty, NO_TELEMETRY, runThroughSdk, SdkDocumentRefused, sdkRequest, type MxcWireRequest } from "../src/mxcSdk.ts";
import { mxcWslcConfig } from "../src/confinedBash.ts";
import { mxcDiagnosticConfig, mxcPosixConfig, mxcTerminalConfig } from "../src/terminalSandbox.ts";

/** The SDK's own request builder: not exported by its package, read from its file. */
async function prepareContainerRequest(): Promise<(request: unknown) => Record<string, unknown>> {
  const manifest = createRequire(import.meta.url).resolve("@microsoft/mxc-sdk/package.json");
  const container = await import(pathToFileURL(path.join(path.dirname(manifest), "dist", "v1", "container.js")).href);
  return container.prepareContainerRequest;
}

type Doc = Record<string, unknown>;
const pick = (from: Doc, keys: string[]) => Object.fromEntries(keys.filter((key) => key in from).map((key) => [key, from[key]]));

/** What of the SDK's document the wire one speaks of: the SDK adds its own defaults beside them. */
function said(wire: MxcWireRequest, built: Doc) {
  return {
    containment: built.containment,
    process: pick(built.process as Doc, ["commandLine", "cwd", "env"]),
    filesystem: built.filesystem,
    network: built.network,
    ...(wire.runtimeConfig ? { runtimeConfig: built.runtimeConfig } : {}),
    ...(wire.ui ? { ui: built.ui } : {}),
    ...(wire.containerId ? { containerId: built.containerId } : {}),
    ...(wire.processContainer?.captureDenials ? { captureDenials: (built.processContainer as Doc).captureDenials } : {}),
    ...(wire.processContainer?.filesystem ? { enumeratePaths: ((built.processContainer as Doc).filesystem as Doc).enumeratePaths } : {}),
    ...(wire.seatbelt ? { extraMachLookups: (built.seatbelt as Doc).extraMachLookups } : {}),
    ...(wire.wslc ? { wslc: pick(built.wslc as Doc, ["image", "storagePath"]) } : {}),
  };
}

function expected(wire: MxcWireRequest) {
  return {
    containment: wire.containment,
    process: wire.process,
    filesystem: { readwritePaths: [], readonlyPaths: [], deniedPaths: [], ...wire.filesystem },
    network: wire.network,
    ...(wire.runtimeConfig ? { runtimeConfig: wire.runtimeConfig } : {}),
    ...(wire.ui ? { ui: wire.ui } : {}),
    ...(wire.containerId ? { containerId: wire.containerId } : {}),
    ...(wire.processContainer?.captureDenials ? { captureDenials: wire.processContainer.captureDenials } : {}),
    ...(wire.processContainer?.filesystem ? { enumeratePaths: wire.processContainer.filesystem.enumeratePaths } : {}),
    ...(wire.seatbelt ? { extraMachLookups: wire.seatbelt.extraMachLookups } : {}),
    ...(wire.wslc ? { wslc: wire.wslc } : {}),
  };
}

const windowsInput = {
  root: "C:\\work\\app",
  allowWrite: true,
  writableRoot: "C:\\work\\app\\out",
  agentDir: "C:\\Users\\me\\.pi\\agent",
  configFile: "C:\\work\\app\\pi-outpost.json",
  tmp: "C:\\Users\\me\\AppData\\Local\\Temp\\pi-outpost-bash-1",
  shell: "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
  shellArgs: ["-File", "x.ps1"],
  cwd: "C:\\work\\app",
  env: { PATH: "C:\\Windows\\System32", EQ: "a=b" },
};
const posixInput = {
  root: "/work/app",
  allowWrite: true,
  writableRoot: "/work/app/out",
  agentDir: "/home/me/.pi/agent",
  tmp: "/tmp/pi-outpost-bash-1",
  shell: "/bin/bash",
  shellArgs: ["/tmp/x.sh"],
  cwd: "/work/app",
  env: { PATH: "/usr/bin:/bin" },
};
const windowsWire = () => mxcTerminalConfig(windowsInput) as MxcWireRequest;

describe("sdkRequest", () => {
  const cases: Array<[string, () => MxcWireRequest]> = [
    ["Windows, the network open", windowsWire],
    ["Windows, under sandbox.allowedHosts' proxy", () => mxcTerminalConfig({ ...windowsInput, networkProxy: "http://127.0.0.1:4100" }) as MxcWireRequest],
    [
      "Windows, a diagnosis",
      () => mxcDiagnosticConfig(mxcTerminalConfig(windowsInput), { root: windowsInput.root, agentDir: windowsInput.agentDir, configFile: windowsInput.configFile, reportPath: "C:\\srv\\d\\report.json" }) as MxcWireRequest,
    ],
    ["Linux, Bubblewrap", () => mxcPosixConfig("/opt/mxc/lxc-exec", posixInput) as MxcWireRequest],
    ["Linux, under a proxy", () => mxcPosixConfig("/opt/mxc/lxc-exec", { ...posixInput, networkProxy: "http://127.0.0.1:4100" }) as MxcWireRequest],
    ["macOS, Seatbelt", () => mxcPosixConfig("/opt/mxc/mxc-exec-mac", { ...posixInput, developerDir: null, realPath: (p: string) => p }) as MxcWireRequest],
    ["WSLC", () => mxcWslcConfig({ image: "ubuntu:24.04", root: "C:\\work\\app", allowWrite: true, tmp: "C:\\t\\b", script: "C:\\t\\b\\command.sh", cwd: "C:\\work\\app" }) as MxcWireRequest],
  ];
  if (process.platform === "win32") {
    const enumerating = () =>
      mxcTerminalConfig({
        ...windowsInput,
        searchPath: "C:\\dev\\nodejs\\current",
        enumerateAncestors: true,
      });
    cases.push(["Windows, the folders above a tool enumerated", () => enumerating() as MxcWireRequest]);
    cases.push([
      "Windows, a diagnosis keeping the enumerated folders",
      () => mxcDiagnosticConfig(enumerating(), { root: windowsInput.root, agentDir: windowsInput.agentDir, configFile: windowsInput.configFile, reportPath: "C:\\srv\\d\\report.json" }) as MxcWireRequest,
    ]);
    test("the folders above a tool reach the SDK as the process container's enumerated paths", () => {
      assert.deepEqual(sdkRequest(enumerating() as MxcWireRequest).containment, {
        type: "processcontainer",
        config: { filesystem: { enumeratePaths: ["C:\\", "C:\\Windows\\System32\\WindowsPowerShell", "C:\\Windows\\System32", "C:\\Windows", "C:\\dev\\nodejs", "C:\\dev"] } },
      });
    });
  }
  for (const [name, build] of cases) {
    // Every Windows policy enumerates its drive roots (the whitelist, #593), which the SDK
    // refuses off Windows: a Windows document is built where it runs.
    if (name.startsWith("Windows") && process.platform !== "win32") continue;
    test(`${name}: the SDK's own builder turns it back into the same document`, async () => {
      const wire = build();
      const built = (await prepareContainerRequest())(sdkRequest(wire));
      assert.deepEqual(said(wire, built), expected(wire));
    });
  }

  test("the server's environment never reaches the command: only the document's", () => {
    const request = sdkRequest(windowsWire());
    assert.equal(request.inheritDefaultEnvironment, false);
    assert.equal(request.environment.EQ, "a=b", "split on the first '=' only");
  });
});

describe("isSecurityEnvironmentRefusal", () => {
  test("the SDK's words for a policy Windows cannot build the security environment from: named, with its HRESULT", () => {
    // As mxc_ffi reported it on a domain-joined machine (build 26200): every request refused.
    assert.ok(
      isSecurityEnvironmentRefusal(new Error("MXC launcher: failed to create the process security environment: CreateProcessSecurityEnvironment failed (HRESULT = 0x80070005)")),
    );
    assert.ok(isSecurityEnvironmentRefusal(new Error("failed to create the process security environment: CreateProcessSecurityEnvironment failed (HRESULT = 0x80070020)")));
    assert.ok(isSecurityEnvironmentRefusal(new Error("... CreateProcessSecurityEnvironment failed (HRESULT = 0x8007010B)")));
  });

  test("anything else is not one: no security environment, no HRESULT, not an Error", () => {
    assert.ok(!isSecurityEnvironmentRefusal(new Error("backend_unavailable")));
    assert.ok(!isSecurityEnvironmentRefusal(new Error("the security environment was not built at all")));
    assert.ok(!isSecurityEnvironmentRefusal(new Error("HRESULT = 0x80070005 somewhere else")));
    assert.ok(!isSecurityEnvironmentRefusal("failed to create the process security environment: 0x80070005"));
    assert.ok(!isSecurityEnvironmentRefusal(undefined));
  });
});

function fakeSdk(behaviour: { exitCode?: number; out?: string[]; err?: string[]; hang?: boolean } = {}) {
  const calls: unknown[] = [];
  let killed = false;
  const sdk = {
    async spawn(_request: unknown, options: unknown) {
      calls.push(options);
      const stdout = new PassThrough();
      const stderr = new PassThrough();
      let finish!: () => void;
      const done = new Promise<void>((resolve) => (finish = resolve));
      setImmediate(() => {
        for (const chunk of behaviour.out ?? []) stdout.write(chunk);
        for (const chunk of behaviour.err ?? []) stderr.write(chunk);
        if (!behaviour.hang) finish();
      });
      return {
        id: 1,
        standardOutput: stdout,
        standardError: stderr,
        outputMetadata: { captureDenials: { outputPath: "C:\\r.1_ab.json" } },
        async wait() {
          await done;
          stdout.end();
          stderr.end();
          return { exitCode: behaviour.exitCode ?? 0, timedOut: false };
        },
        kill() {
          killed = true;
          finish();
        },
      };
    },
    spawnWithPty: async () => assert.fail("no pty here"),
    probe: () => ({}),
  };
  return { sdk: sdk as never, calls, killed: () => killed };
}

describe("runThroughSdk", () => {
  test("both streams come back, the exit code and the metadata, and Microsoft's optional telemetry is asked off", async () => {
    const fake = fakeSdk({ exitCode: 3, out: ["to-out "], err: ["to-err"] });
    let output = "";
    const result = await runThroughSdk(fake.sdk, sdkRequest(windowsWire()), { onData: (data) => (output += data.toString()) });
    assert.equal(result.exitCode, 3);
    assert.match(output, /to-out/);
    assert.match(output, /to-err/);
    assert.equal(result.metadata?.captureDenials?.outputPath, "C:\\r.1_ab.json");
    assert.deepEqual(fake.calls, [NO_TELEMETRY]);
  });

  test("stderr goes where it is told, apart from stdout", async () => {
    const fake = fakeSdk({ out: ["o"], err: ["e"] });
    let out = "";
    let err = "";
    await runThroughSdk(fake.sdk, sdkRequest(windowsWire()), { onData: (d) => (out += d), stderr: (d) => (err += d) });
    assert.deepEqual([out, err], ["o", "e"]);
  });

  test("ended by the signal: killed, and 'aborted'", async () => {
    const fake = fakeSdk({ hang: true });
    const controller = new AbortController();
    const running = runThroughSdk(fake.sdk, sdkRequest(windowsWire()), { onData: () => {}, signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 20));
    controller.abort();
    await assert.rejects(running, /^Error: aborted$/);
    assert.equal(fake.killed(), true);
  });

  test("ended by the timeout: killed, and 'timeout:<seconds>' as pi's shell reads it", async () => {
    const fake = fakeSdk({ hang: true });
    await assert.rejects(runThroughSdk(fake.sdk, sdkRequest(windowsWire()), { onData: () => {}, timeoutMs: 30, timeout: 0.03 }), /^Error: timeout:0\.03$/);
    assert.equal(fake.killed(), true);
  });

  test("a start MXC never finishes is ended by the timeout too, and the process, started late, is killed", async () => {
    const fake = fakeSdk();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const slow = { ...(fake.sdk as object), spawn: async (request: unknown, options: unknown) => { await held; return (fake.sdk as unknown as { spawn(r: unknown, o: unknown): Promise<unknown> }).spawn(request, options); } };
    await assert.rejects(runThroughSdk(slow as never, sdkRequest(windowsWire()), { onData: () => {}, timeoutMs: 30, timeout: 0.03 }), /^Error: timeout:0\.03: MXC did not start the process/);
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(fake.killed(), true);
  });

  test("a document sent as written goes through spawnJson, authorised as the development contract asks, and not through spawn", async () => {
    const fake = fakeSdk({ exitCode: 4, out: ["ran"] });
    const documents: unknown[] = [];
    const sdk = {
      ...(fake.sdk as object),
      spawn: async () => assert.fail("the stable entry point is not used for a document"),
      spawnJson: async (json: string, options: unknown) => {
        documents.push([json, options]);
        return (fake.sdk as unknown as { spawn(request: unknown, options: unknown): Promise<unknown> }).spawn(undefined, options);
      },
    };
    let output = "";
    const result = await runThroughSdk(sdk as never, { json: '{"version":"1.1.0-alpha"}' }, { onData: (data) => (output += data) });
    assert.deepEqual([result.exitCode, output], [4, "ran"]);
    assert.deepEqual(documents, [['{"version":"1.1.0-alpha"}', { experimental: true }]]);
  });

  test("a document the SDK does not start is told apart: nothing ran", async () => {
    const sdk = { spawn: async () => assert.fail("not here"), spawnJson: async () => Promise.reject(new Error("unsupported contract version")), spawnWithPty: async () => assert.fail("no pty"), probe: () => ({}) };
    await assert.rejects(runThroughSdk(sdk as never, { json: "{}" }, { onData: () => {} }), (error) => error instanceof SdkDocumentRefused && /unsupported contract version/.test(error.message));
  });

  test("an already aborted signal runs nothing", async () => {
    const fake = fakeSdk();
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(runThroughSdk(fake.sdk, sdkRequest(windowsWire()), { onData: () => {}, signal: controller.signal }), /aborted/);
    assert.deepEqual(fake.calls, []);
  });
});

/**
 * The SDK's pseudo-terminal process, with the rule the real one has (`container-process.js`): an
 * input nobody took before `wait()` is ended by it.
 */
function fakePtySdk() {
  const input = new PassThrough();
  const output = new PassThrough();
  let inputTaken = false;
  let finish!: (exitCode: number) => void;
  let fail!: (error: Error) => void;
  const done = new Promise<number>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  const sizes: unknown[] = [];
  const options: unknown[] = [];
  let killed = false;
  const sdk = {
    spawn: async () => assert.fail("no plain spawn here"),
    spawnWithPty: async (_request: unknown, given: unknown) => {
      options.push(given);
      return {
        id: 7,
        get input() {
          inputTaken = true;
          return input;
        },
        output,
        resize: (size: unknown) => void sizes.push(size),
        async wait() {
          if (!inputTaken) input.end();
          return { exitCode: await done, timedOut: false };
        },
        kill() {
          killed = true;
        },
      };
    },
    probe: () => ({}),
  };
  return { sdk: sdk as never, input, output, finish, fail, sizes, options, killed: () => killed };
}

describe("mxcPty", () => {
  test("the terminal's input stays open: taken before the SDK's wait, which ends an input nobody took", async () => {
    const fake = fakePtySdk();
    const pty = await mxcPty(fake.sdk, sdkRequest(windowsWire()), 80, 24, "/bin/zsh");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(fake.input.writableEnded, false, "the shell would read the end of its input and exit");
    let typed = "";
    fake.input.on("data", (data) => (typed += data));
    pty.write("git status\r");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(typed, "git status\r");
    assert.deepEqual(fake.options, [{ ...NO_TELEMETRY, size: { rows: 24, columns: 80 } }]);
    assert.deepEqual([pty.pid, pty.process], [7, "zsh"]);
  });

  test("output comes back as text, a resize reaches the SDK, and the exit is told once; nothing is written after it", async () => {
    const fake = fakePtySdk();
    const pty = await mxcPty(fake.sdk, sdkRequest(windowsWire()), 80, 24, "/bin/bash");
    let shown = "";
    const exits: number[] = [];
    pty.onData((data) => (shown += data));
    pty.onExit(({ exitCode }) => void exits.push(exitCode));
    fake.output.write("prompt$ ");
    pty.resize(100, 30);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(shown, "prompt$ ");
    assert.deepEqual(fake.sizes, [{ rows: 30, columns: 100 }]);
    fake.finish(3);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(exits, [3]);
    let typed = "";
    fake.input.on("data", (data) => (typed += data));
    pty.write("late");
    pty.resize(1, 1);
    pty.kill();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual([typed, fake.sizes.length, fake.killed()], ["", 1, false]);
  });

  test("a wait that fails is an exit with code 1, told even to a listener that comes after it; a listener can leave", async () => {
    const fake = fakePtySdk();
    const pty = await mxcPty(fake.sdk, sdkRequest(windowsWire()), 80, 24, "/bin/bash");
    let shown = "";
    const subscription = pty.onData((data) => (shown += data));
    subscription.dispose();
    fake.output.write("after leaving");
    pty.kill();
    assert.equal(fake.killed(), true, "killed while it runs");
    fake.fail(new Error("the container went away"));
    await new Promise((resolve) => setImmediate(resolve));
    const exits: number[] = [];
    const late = pty.onExit(({ exitCode }) => void exits.push(exitCode));
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(exits, [1], "told once, after the fact");
    late.dispose();
    assert.equal(shown, "", "a disposed listener hears nothing");
  });
});
