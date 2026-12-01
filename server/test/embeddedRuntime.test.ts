import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { CreateAgentSessionRuntimeFactory } from "@earendil-works/pi-coding-agent";
import type { RuntimeEvent } from "../src/agentRuntime.ts";
import { EmbeddedRuntime, type SessionBuild } from "../src/embeddedRuntime.ts";
import { ExtensionRenderer } from "../src/extensionRender.ts";

describe("EmbeddedRuntime tool rebuilding", () => {
  it("retains the replacement factory when extension binding fails after the session switched", async () => {
    const oldFactory = (async () => undefined) as unknown as CreateAgentSessionRuntimeFactory;
    const newFactory = (async () => undefined) as unknown as CreateAgentSessionRuntimeFactory;
    let currentFactory = oldFactory;
    let attempt = 0;
    const factoriesUsed: CreateAgentSessionRuntimeFactory[] = [];

    const makeSession = (bindFails: boolean) => ({
      agent: { prepareRequest: undefined },
      subscribe: () => () => {},
      bindExtensions: async () => {
        if (bindFails) throw new Error("extension bind failed");
      },
    });
    let session = makeSession(false);
    const sdkRuntime = {
      get session() {
        return session;
      },
      async newSession() {
        factoriesUsed.push(currentFactory);
        attempt += 1;
        session = makeSession(attempt === 1);
        return { cancelled: false };
      },
    };
    const runtime = new EmbeddedRuntime(sdkRuntime as never, "/nowhere", (factory) => {
      const previous = currentFactory;
      currentFactory = factory;
      return previous;
    });

    await assert.rejects(runtime.rebuildTools(newFactory), /extension bind failed/);
    assert.equal(currentFactory, newFactory, "the installed session stays paired with its factory");

    await runtime.rebuildTools();
    assert.deepEqual(factoriesUsed, [newFactory, newFactory], "the next session still uses the replacement factory");
  });
});

describe("EmbeddedRuntime tool card renderers", () => {
  /**
   * pi 1.0.1 draws a call through what the extensions chose for that tool
   * (`registerToolRenderer`), falling back to the tool's own definition, and its
   * HTML renderer now asks for exactly that. The runtime hands over the same
   * resolution, so a card here is drawn the way pi's own export draws it.
   */
  const definitions: Record<string, unknown> = {
    read: { renderCall: () => ({ render: () => ["read, as the tool draws it"], invalidate() {} }) },
  };
  const chosen: Record<string, unknown> = {
    mcp_search: { renderCall: () => ({ render: () => ["search, as an extension draws it"], invalidate() {} }) },
  };
  const session = {
    subscribe: () => () => {},
    getToolDefinition: (name: string) => definitions[name],
    extensionRunner: {
      resolveToolRenderers: (name: string, base: () => unknown) => chosen[name] ?? base(),
      getMessageRenderer: () => undefined,
    },
  };
  const runtime = new EmbeddedRuntime({ session } as never, "/nowhere", (factory) => factory);

  it("hands over an extension's choice, else the tool's own renderers", () => {
    assert.equal(runtime.renderers.getToolRenderers("mcp_search"), chosen.mcp_search);
    assert.equal(runtime.renderers.getToolRenderers("read"), definitions.read);
    assert.equal(runtime.renderers.getToolRenderers("nothing"), undefined);
  });

  it("draws both into a card", () => {
    const renderer = new ExtensionRenderer();
    renderer.configure({
      getToolRenderers: (name) => runtime.renderers.getToolRenderers(name) as never,
      getMessageRenderer: () => undefined,
      cwd: "/nowhere",
    });
    assert.match(renderer.renderToolCallHtml("c1", "mcp_search", {}) ?? "", /search, as an extension draws it/);
    assert.match(renderer.renderToolCallHtml("c2", "read", {}) ?? "", /read, as the tool draws it/);
  });
});

/** Poll rather than count ticks: the binding settles through promise callbacks, not a fixed number of them. */
async function waitFor(condition: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + 2000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** Collects the warnings the runtime prints, so a test can read them instead of the operator. */
function captureWarnings(): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  };
  return { lines, restore: () => (console.warn = original) };
}

describe("EmbeddedRuntime startup binding", () => {
  it("stops waiting on extensions that outlive the grace, and reports them when they land", async () => {
    let release: () => void = () => {};
    const session = {
      agent: { prepareRequest: undefined },
      subscribe: () => () => {},
      bindExtensions: async () => {
        await new Promise<void>((resolve) => (release = resolve));
      },
    };
    const runtime = new EmbeddedRuntime({ get session() { return session; } } as never, "/nowhere");
    const warnings = captureWarnings();
    try {
      await runtime.bind({ graceMs: 10 });
    } finally {
      warnings.restore();
    }
    assert.match(warnings.lines.join("\n"), /extensions have not bound/, "the operator is told the interface came up without them");

    const events: RuntimeEvent[] = [];
    runtime.subscribe((event) => events.push(event));
    release();
    await waitFor(() => events.some((event) => event.type === "extensions_bound"), "the late binding to be announced");
    const bound = events.find((event) => event.type === "extensions_bound");
    assert.ok(bound && bound.type === "extensions_bound" && bound.elapsedMs >= 0, "the announcement carries how long it took");
  });

  it("replays a dialog raised before anything subscribed", async () => {
    const session = {
      agent: { prepareRequest: undefined },
      subscribe: () => () => {},
      bindExtensions: async (bindings: { uiContext: { confirm: (title: string, message: string) => Promise<boolean> } }) => {
        // What a `session_start` handler does when it wants an answer: the promise
        // stays pending until a client sends one back.
        await bindings.uiContext.confirm("Reload openlore?", "The index is stale");
      },
    };
    const runtime = new EmbeddedRuntime({ get session() { return session; } } as never, "/nowhere");
    const warnings = captureWarnings();
    try {
      await runtime.bind({ graceMs: 10 });
    } finally {
      warnings.restore();
    }

    const events: RuntimeEvent[] = [];
    runtime.subscribe((event) => events.push(event));
    const asked = events.find((event) => event.type === "extension_ui_request");
    assert.ok(asked && asked.type === "extension_ui_request", "the question survived having no audience");
    assert.equal(asked.request.method, "confirm");
    assert.equal(asked.request.title, "Reload openlore?");
  });

  it("says nothing for a binding whose session has since been replaced", async () => {
    let release: () => void = () => {};
    const first = {
      agent: { prepareRequest: undefined },
      subscribe: () => () => {},
      bindExtensions: async () => {
        await new Promise<void>((resolve) => (release = resolve));
      },
    };
    const second = { agent: { prepareRequest: undefined }, subscribe: () => () => {}, bindExtensions: async () => {} };
    let session: unknown = first;
    const runtime = new EmbeddedRuntime({ get session() { return session; } } as never, "/nowhere");
    const warnings = captureWarnings();
    try {
      await runtime.bind({ graceMs: 10 });
    } finally {
      warnings.restore();
    }

    const events: RuntimeEvent[] = [];
    runtime.subscribe((event) => events.push(event));
    // What a `/new` does while the previous session's extensions are still binding.
    session = second;
    release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(
      events.some((event) => event.type === "extensions_bound"),
      false,
      "the announcement would refresh the snapshot of a session that never waited for it",
    );
  });

  it("keeps a binding failure inside the grace fatal, and a later one merely reported", async () => {
    const immediate = {
      agent: { prepareRequest: undefined },
      subscribe: () => () => {},
      bindExtensions: async () => {
        throw new Error("extension bind failed");
      },
    };
    const fatal = new EmbeddedRuntime({ get session() { return immediate; } } as never, "/nowhere");
    await assert.rejects(fatal.bind({ graceMs: 50 }), /extension bind failed/, "a fast failure still stops startup");

    let fail: (error: Error) => void = () => {};
    const late = {
      agent: { prepareRequest: undefined },
      subscribe: () => () => {},
      bindExtensions: async () => {
        await new Promise<void>((_resolve, reject) => (fail = reject));
      },
    };
    const runtime = new EmbeddedRuntime({ get session() { return late; } } as never, "/nowhere");
    const warnings = captureWarnings();
    try {
      await runtime.bind({ graceMs: 10 });
    } finally {
      warnings.restore();
    }
    const events: RuntimeEvent[] = [];
    runtime.subscribe((event) => events.push(event));
    fail(new Error("openlore never answered"));
    await waitFor(() => events.some((event) => event.type === "error"), "the late failure to be reported");
    const reported = events.find((event) => event.type === "error");
    assert.match(reported && reported.type === "error" ? reported.message : "", /openlore never answered/);
  });
});

describe("EmbeddedRuntime session replacement timing", () => {
  /**
   * A replacement runs on a clock the test moves: leaving the previous session takes
   * `shutdownMs`, the factory `loadMs`. What it logs is read from console.warn.
   */
  async function replaceOn({ shutdownMs, loadMs, factoryRuns = true }: { shutdownMs: number; loadMs: number; factoryRuns?: boolean }) {
    let now = 1_000_000;
    let build: SessionBuild | undefined;
    const clock = mock.method(Date, "now", () => now);
    const warned: string[] = [];
    const warn = mock.method(console, "warn", (message: string) => warned.push(message));
    const session = { agent: { prepareRequest: undefined }, subscribe: () => () => {}, bindExtensions: async () => {} };
    const sdkRuntime = {
      session,
      async newSession() {
        now += shutdownMs;
        if (factoryRuns) {
          const startedAt = now;
          now += loadMs;
          build = { startedAt, endedAt: now };
        }
        return { cancelled: false };
      },
    };
    const runtime = new EmbeddedRuntime(sdkRuntime as never, "/nowhere", (factory) => factory, () => build);
    try {
      await runtime.newSession();
    } finally {
      clock.mock.restore();
      warn.mock.restore();
    }
    return warned;
  }

  it("says where a slow new session's time went: leaving the previous one, loading, binding", async () => {
    const warned = await replaceOn({ shutdownMs: 2_100, loadMs: 6_200 });
    assert.deepEqual(warned, ["[pi] new session took 8.3s — previous session shutdown 2.1s, session and extension load 6.2s, extension bind 0.0s"]);
  });

  it("says nothing of a quick one", async () => {
    assert.deepEqual(await replaceOn({ shutdownMs: 300, loadMs: 900 }), []);
  });

  it("does not credit a replacement with a build it did not make", async () => {
    const warned = await replaceOn({ shutdownMs: 3_000, loadMs: 0, factoryRuns: false });
    assert.deepEqual(warned, ["[pi] new session took 3.0s — extension bind 0.0s"]);
  });
});

describe("EmbeddedRuntime tool changes", () => {
  /** A session with the SDK's accessor: every assignment copies the tools given. */
  const makeSession = () => {
    let active: { name: string }[] = [];
    const all = ["one", "two"];
    const state = {
      get tools() {
        return active;
      },
      set tools(next: { name: string }[]) {
        active = next.slice();
      },
    };
    return {
      agent: { prepareRequest: undefined, state },
      subscribe: () => () => {},
      bindExtensions: async () => {},
      getActiveToolNames: () => active.map((tool) => tool.name),
      getAllTools: () => all.map((name) => ({ name })),
      register: (name: string) => {
        all.push(name);
        state.tools = active;
      },
      activate: (...names: string[]) => (state.tools = names.map((name) => ({ name }))),
    };
  };
  /** Longer than changes are gathered for. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

  async function bound() {
    const current = { session: makeSession() };
    const runtime = new EmbeddedRuntime({ get session() { return current.session; } } as never, "/nowhere");
    await runtime.bind();
    let told = 0;
    runtime.subscribe((event) => {
      if (event.type === "tools_changed") told += 1;
    });
    return { current, runtime, told: () => told };
  }

  // openlore: scenario=ChangesTogetherAreToldOnce spec=agent
  it("ChangesTogetherAreToldOnce: tells nothing for an unchanged assignment, and changes made together once, even when they cancel out", async () => {
    const { current, told } = await bound();
    current.session.activate();
    await settle();
    assert.equal(told(), 0, "assigned again, unchanged");

    current.session.register("three");
    current.session.register("four");
    await settle();
    assert.equal(told(), 1, "a tool registered without being active counts, and two together are told once");
    assert.deepEqual(current.session.agent.state.tools, [], "the assignment itself still happened");

    current.session.activate("one");
    current.session.activate();
    await settle();
    assert.equal(told(), 2, "a snapshot may have been sent between the two");
  });

  // openlore: scenario=AReplacedSessionTellsNothing spec=agent
  it("AReplacedSessionTellsNothing: a replaced session's changes are not told, pending or late; the new one's are", async () => {
    const { current, runtime, told } = await bound();
    const old = current.session;
    old.register("pending");
    current.session = makeSession();
    await runtime.bind();
    old.register("late");
    await settle();
    assert.equal(told(), 0);

    current.session.register("three");
    await settle();
    assert.equal(told(), 1);
  });

  it("binds a session bound before without telling its changes twice", async () => {
    const { current, runtime, told } = await bound();
    await runtime.bind();
    current.session.register("three");
    await settle();
    assert.equal(told(), 1);
  });
});
