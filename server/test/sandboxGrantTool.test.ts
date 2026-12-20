import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRunWithGrantToolDefinition } from "../src/sandboxGrantTool.ts";

const askOutcomes = [
  ["refused", "The user refused the grant. The command did not run."],
  ["expired", "Nobody answered the grant request in time. The command did not run."],
  ["aborted", "The grant request was cancelled with the turn or the session. The command did not run."],
  ["unattended", "No one was connected to approve the grant. The command did not run."],
] as const;

async function fixture(ask: (request: unknown) => Promise<string> = async () => "approved-once") {
  const root = await mkdtemp(path.join(os.tmpdir(), "sandbox-grant-tool-"));
  const outside = path.join(root, "..", "outside");
  const resolvedOutside = path.join(await realpath(path.dirname(root)), "outside");
  const requests: unknown[] = [];
  const logs: string[] = [];
  const runs: unknown[][] = [];
  const options = {
    broker: {
      ask: async (request: unknown) => {
        requests.push(request);
        return ask(request);
      },
      log: (line: string) => logs.push(line),
    },
    // Beside the root, as a user's home is to a project it does not hold.
    context: () => ({ root, allowWrite: false, home: `${root}-home` }),
    shellTool: "bash",
    run: async (...args: unknown[]) => {
      runs.push(args);
      return { content: [{ type: "text", text: "result" }], details: { code: 0 } };
    },
  };
  const definition = createRunWithGrantToolDefinition(options as never);
  const execute = definition.execute as unknown as (...args: unknown[]) => Promise<{ content: Array<{ text?: string }>; details?: unknown }>;
  return { root, outside, resolvedOutside, requests, logs, runs, execute, cleanup: () => Promise.all([root, `${root}-home`].map((dir) => rm(dir, { recursive: true, force: true }))) };
}

describe("createRunWithGrantToolDefinition", () => {
  // openlore: scenario=AProgramsFolderIsAskedFor spec=sandbox-runner-bash
  it("says a program installed outside the sandbox runs once its folder is granted, and that nothing opens the desktop", () => {
    const definition = createRunWithGrantToolDefinition({ broker: {}, context: () => ({}), shellTool: "bash", run: async () => ({ content: [] }) } as never);
    assert.match(definition.description, /A program installed outside the sandbox .* runs once its folder is granted: when starting one fails with "access denied", ask for that folder, read only\./);
    assert.match(definition.description, /What no grant allows is leaving the sandbox: opening the user's browser or another desktop application .* is refused whatever is granted/);
    assert.doesNotMatch(definition.description, /start a program outside the sandbox/, "the sentence a model read as forbidding every program outside the project");
  });

  it("runs without asking when the sandbox already gives every requested path", async () => {
    const f = await fixture();
    try {
      const signal = new AbortController().signal;
      const update = () => {};
      const context = { cwd: f.root };
      const result = await f.execute("call-1", { command: "pwd", directories: [{ path: f.root, access: "read" }] }, signal, update, context);
      assert.equal(f.requests.length, 0);
      assert.equal(f.runs.length, 1);
      assert.equal(f.runs[0]?.[0] && (f.runs[0][0] as { directories: unknown[] }).directories.length, 0);
      assert.deepEqual(f.runs[0]?.slice(1), [{ command: "pwd", timeout: undefined }, "call-1", signal, update, context]);
      assert.deepEqual(result.content.map((part) => part.text), ["The sandbox already gives what was asked: ran without a grant.", "result"]);
      assert.deepEqual(result.details, { code: 0 });
    } finally {
      await f.cleanup();
    }
  });

  // openlore: scenario=AFileInTheHomeDirectoryIsGrantedToRead spec=sandbox-approved-grants
  it("puts a file directly in the home directory to the user, alone, and tells the model how to ask for one", async () => {
    const f = await fixture(async () => "approved-once");
    try {
      const home = `${f.root}-home`;
      await mkdir(home);
      await writeFile(path.join(home, "app.log"), "log");
      const log = path.join(await realpath(home), "app.log");
      const result = await f.execute("call-file", { command: "tail ~/app.log", reason: "read the app's log", directories: [{ path: path.join(home, "app.log"), access: "read" }] }, undefined, undefined, {});
      assert.equal(f.requests.length, 1);
      assert.deepEqual((f.requests[0] as { grant: unknown }).grant, { hosts: [], directories: [{ path: log, access: "read" }] });
      assert.equal(f.runs.length, 1);
      assert.match(result.content[0]?.text ?? "", new RegExp(`for this command: read ${log.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}\\.`));
      // Asking for the home directory itself is refused, and the refusal says to name the file.
      await assert.rejects(f.execute("call-home", { command: "tail ~/app.log", reason: "r", directories: [{ path: home, access: "read" }] }, undefined, undefined, {}), /home directory itself would undo the sandbox: name the directory, or the one file to read, inside it/);
      assert.equal(f.requests.length, 1, "the refused request was not put to the user");
      const definition = createRunWithGrantToolDefinition({ broker: {}, context: () => ({}), shellTool: "bash", run: async () => ({ content: [] }) } as never);
      assert.match(definition.description, /A file directly in the home directory \(a log, a document\) is granted by naming that file, read only\./);
    } finally {
      await f.cleanup();
    }
  });

  it("asks once, passes the exact approved grant to the runner and describes the result", async () => {
    const f = await fixture(async () => "approved-once");
    try {
      const signal = new AbortController().signal;
      const result = await f.execute("call-2", { command: "make output", reason: "write the build output", directories: [{ path: f.outside, access: "write" }], timeout: 12 }, signal, undefined, {});
      assert.equal(f.requests.length, 1);
      assert.deepEqual(f.requests[0], {
        kind: "command",
        command: "make output",
        grant: { hosts: [], directories: [{ path: f.resolvedOutside, access: "write" }] },
        reason: "write the build output",
        overridesReadOnly: true,
        signal,
      });
      assert.equal(f.runs.length, 1);
      assert.deepEqual(f.runs[0]?.[1], { command: "make output", timeout: 12 });
      assert.match(result.content[0]?.text ?? "", /for this command: read-write/);
    } finally {
      await f.cleanup();
    }
  });

  it("records a forbidden target and refuses it before asking or running", async () => {
    const f = await fixture();
    try {
      await assert.rejects(
        f.execute("call-3", { command: "cat secrets", reason: "read policy", directories: [{ path: path.join(f.root, ".pi"), access: "read" }] }),
        /Not asked: .*\.pi directory may hold an extension's policy.*The command did not run\./,
      );
      assert.equal(f.requests.length, 0);
      assert.equal(f.runs.length, 0);
      assert.match(f.logs[0] ?? "", /grant forbidden/);
      assert.match(f.logs[0] ?? "", /cat secrets/);
    } finally {
      await f.cleanup();
    }
  });

  for (const [outcome, message] of askOutcomes) {
    it(`does not run when the broker returns ${outcome}`, async () => {
      const f = await fixture(async () => outcome);
      try {
        await assert.rejects(
          f.execute("call-4", { command: "write file", reason: "save output", directories: [{ path: f.outside, access: "write" }] }),
          new RegExp(message.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
        );
        assert.equal(f.requests.length, 1);
        assert.equal(f.runs.length, 0);
      } finally {
        await f.cleanup();
      }
    });
  }

  it("uses the session wording after session approval", async () => {
    const f = await fixture(async () => "approved-session");
    try {
      const result = await f.execute("call-5", { command: "read file", reason: "inspect output", directories: [{ path: f.outside, access: "read" }] });
      assert.match(result.content[0]?.text ?? "", /for the rest of the session: read/);
      assert.equal(f.runs.length, 1);
    } finally {
      await f.cleanup();
    }
  });
});

describe("a refusal within one request", () => {
  /** A context whose session's latest user message is `request`. */
  const inRequest = (request: string) => ({
    sessionManager: {
      getBranch: () => [
        { id: "u0", type: "message", message: { role: "user" } },
        { id: "a0", type: "message", message: { role: "assistant" } },
        { id: request, type: "message", message: { role: "user" } },
        { id: "a1", type: "message", message: { role: "assistant" } },
      ],
    },
  });

  it("is not put to the user again for the same place, in the same request; a new request asks again", async () => {
    const f = await fixture(async () => "refused");
    try {
      const read = { command: "cat it", reason: "read the config", directories: [{ path: f.outside, access: "read" }] };
      const write = { ...read, command: "write it", directories: [{ path: path.join(f.outside, "inner"), access: "write" }] };
      await assert.rejects(f.execute("call-1", read, undefined, undefined, inRequest("u1")), /The user refused the grant/);
      // Refusing to read a folder refuses writing inside it too.
      await assert.rejects(f.execute("call-2", write, undefined, undefined, inRequest("u1")), /Not asked again: the user already refused .*inner in this request/);
      assert.equal(f.requests.length, 1, "the user was asked once");
      assert.match(f.logs.at(-1)!, /refused earlier in this request/);
      await assert.rejects(f.execute("call-3", read, undefined, undefined, inRequest("u2")), /The user refused the grant/);
      assert.equal(f.requests.length, 2, "a new message is a new question");
    } finally {
      await f.cleanup();
    }
  });

  it("a refusal to write leaves reading to be asked", async () => {
    const f = await fixture(async () => "refused-always");
    try {
      await assert.rejects(f.execute("call-1", { command: "w", reason: "r", directories: [{ path: f.outside, access: "write" }] }, undefined, undefined, inRequest("u1")));
      await assert.rejects(f.execute("call-2", { command: "r", reason: "r", directories: [{ path: f.outside, access: "read" }] }, undefined, undefined, inRequest("u1")), /The user refused the grant/);
      assert.equal(f.requests.length, 2);
    } finally {
      await f.cleanup();
    }
  });

  it("a context with no session, or one that throws, remembers nothing: every call is asked", async () => {
    const f = await fixture(async () => "refused");
    try {
      const params = { command: "c", reason: "r", directories: [{ path: f.outside, access: "read" }] };
      const throwing = { sessionManager: { getBranch: () => { throw new Error("no session here"); } } };
      for (const ctx of [throwing, { sessionManager: { getBranch: () => "not a branch" } }, { sessionManager: { getBranch: () => [] } }]) {
        await assert.rejects(f.execute("call", params, undefined, undefined, ctx), /The user refused the grant/);
      }
      assert.equal(f.requests.length, 3);
    } finally {
      await f.cleanup();
    }
  });

  it("an approval for always says so", async () => {
    const f = await fixture(async () => "approved-always");
    try {
      const result = await f.execute("call", { command: "c", reason: "r", directories: [{ path: f.outside, access: "read" }] }, undefined, undefined, inRequest("u1"));
      assert.match(result.content[0]?.text ?? "", /^Ran with the user's grant always, from now on: read/);
    } finally {
      await f.cleanup();
    }
  });
});
