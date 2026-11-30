/**
 * What the confined shell says beside a command's own output: the user's answer about a host,
 * a path that appeared past the hold, a socket the sandbox refused, and why a runner cannot
 * confine. Each is a sentence the agent acts on, so each is checked as the agent reads it.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import {
  appearedNote,
  diagnosisNote,
  heldPathNamedIn,
  heldPathNote,
  refusedDirectoriesNote,
  landstripNote,
  networkNote,
  refusalNote,
  confinedBashOperations,
  HELD_QUARANTINE,
  hostAnswerText,
  quarantineAppeared,
  reasonOf,
  remedyOf,
  reportsSocketRefused,
  RunnerCannotConfine,
  sqliteReadOnlyNote,
  swiftSandboxNote,
  windowsSocketMessages,
} from "../src/confinedBash.ts";

const base = mkdtempSync(path.join(tmpdir(), "confined-notes-"));
after(() => rmSync(base, { recursive: true, force: true }));

describe("the user's answer about a host, in words", () => {
  test("every answer the broker can give reads as what happened", () => {
    const said = (answer: Parameters<typeof hostAnswerText>[1]) => hostAnswerText("pypi.org", answer);
    assert.equal(said("approved-once"), "the user allowed pypi.org for this command");
    assert.equal(said("approved-session"), "the user allowed pypi.org for the rest of the session");
    assert.equal(said("approved-always"), "the user always allows pypi.org, from now on");
    assert.equal(said("refused"), "the user refused pypi.org");
    assert.equal(said("refused-always"), "the user always refuses pypi.org: it will be refused without asking");
    assert.equal(said("expired"), "nobody answered about pypi.org in time");
    assert.equal(said("aborted"), "the question about pypi.org was cancelled with the turn or the session");
    assert.equal(said("unattended"), "no one was connected to approve pypi.org");
    assert.match(said({ rule: "r1" } as never), /^a rule of the user's always refuses pypi\.org/);
    assert.equal(said({ forbidden: "it is a loopback address" } as never), "pypi.org is never granted: it is a loopback address");
  });
});

describe("a held path that appeared during a command", () => {
  test("it is moved out into the agent directory's quarantine and said; without one, or when it cannot be moved, it is named where it is", async () => {
    const project = path.join(base, "project");
    const agentDir = path.join(base, "agent");
    mkdirSync(path.join(project, ".vscode"), { recursive: true });
    writeFileSync(path.join(project, ".vscode", "tasks.json"), "{}");
    writeFileSync(path.join(project, ".envrc"), "export X=1");
    const gone = path.join(project, ".mcp.json");
    const moved = await quarantineAppeared([path.join(project, ".vscode"), gone], agentDir);
    assert.equal(moved.length, 1, "one that does not exist did not appear");
    assert.equal(existsSync(path.join(project, ".vscode")), false);
    assert.ok(moved[0].movedTo?.startsWith(path.join(agentDir, HELD_QUARANTINE)));
    assert.deepEqual(readdirSync(moved[0].movedTo!), ["tasks.json"], "kept whole, for the user to look at");

    const named = await quarantineAppeared([path.join(project, ".envrc")], undefined);
    assert.deepEqual(named, [{ path: path.join(project, ".envrc") }]);
    // The agent directory is a file: the quarantine cannot be made, and the path is named in place.
    const notADirectory = path.join(base, "agent-file");
    writeFileSync(notADirectory, "");
    assert.deepEqual(await quarantineAppeared([path.join(project, ".envrc")], notADirectory), [{ path: path.join(project, ".envrc") }]);

    const note = appearedNote([...moved, ...named]);
    assert.match(note.split("\n")[0], /appeared during this command and was moved out of the project \(to .*\): .* run the command with run_with_grant, asking write access to/);
    assert.match(note.split("\n")[1], /appeared during this command, past the sandbox's hold on it, and could not be moved out: .* Tell the user it is there\.$/);
  });
});

describe("a socket the sandbox refused", () => {
  test("Windows' own sentences count only when they are given, the second only under a proxy", async () => {
    // German Windows, which no pattern of the shell's own knows: only the sentences asked of Windows find it.
    const messages = [
      "es wurde versucht, auf einen socket in einer weise zuzugreifen, die durch die zugriffsrechte verboten ist",
      "ein socketvorgang bezog sich auf ein nicht erreichbares netzwerk",
    ];
    const forbidden = "Es wurde versucht, auf einen Socket in einer Weise zuzugreifen, die durch die Zugriffsrechte verboten ist.";
    const unreachable = "Ein Socketvorgang bezog sich auf ein nicht erreichbares Netzwerk.";
    assert.equal(reportsSocketRefused(forbidden), false, "unknown without Windows' own words");
    assert.equal(reportsSocketRefused(forbidden, false, messages), true);
    assert.equal(reportsSocketRefused(unreachable, false, messages), false, "with the network open it is the network's");
    assert.equal(reportsSocketRefused(unreachable, true, messages), true);
    assert.equal(reportsSocketRefused(unreachable, true, messages.slice(0, 1)), false, "no second sentence, nothing to match it with");
    assert.equal(reportsSocketRefused("everything went fine"), false);
    if (process.platform !== "win32") assert.deepEqual(await windowsSocketMessages(), [], "off Windows there is nothing to ask");
  });
});

describe("why a runner cannot confine", () => {
  test("its own reason and remedy are told; another error is its message, with no remedy", () => {
    const remedy = { kind: "windows-update" as const, build: "22631", needed: "26100", update: "the 24H2 feature update" };
    const refusal = new RunnerCannotConfine("mxc: the process container needs Windows 24H2", remedy, "this Windows lacks the 24H2 update");
    assert.equal(refusal.name, "RunnerCannotConfine");
    assert.equal(reasonOf(refusal), "this Windows lacks the 24H2 update");
    assert.deepEqual(remedyOf(refusal), remedy);
    assert.equal(reasonOf(new RunnerCannotConfine("bare")), "bare", "without a reason of its own, the message is the reason");
    assert.equal(reasonOf(new Error("spawn ENOENT")), "spawn ENOENT");
    assert.equal(remedyOf(new Error("spawn ENOENT")), undefined);
  });

  test("the notes for SwiftPM's own sandbox and a read-only SQLite name the way through", () => {
    assert.match(swiftSandboxNote(), /pass --disable-sandbox to swift build, swift run, swift test and swift package/);
    assert.match(sqliteReadOnlyNote(), /open it with \?immutable=1 .* or ask run_with_grant for write access to its folder/);
  });
});

describe("what stops a command before it starts", () => {
  const root = path.join(base, "root");
  mkdirSync(root, { recursive: true });
  const ops = (extra: Partial<Parameters<typeof confinedBashOperations>[0]> = {}) =>
    confinedBashOperations({ runner: "/opt/landstrip/landstrip", root, allowWrite: true, check: async () => ({ ok: true }), ...extra } as never);
  const quiet = { onData: () => {} };

  test("a timeout that is not a number of seconds, or over a day, is refused", async () => {
    for (const timeout of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await assert.rejects(ops().exec("true", root, { ...quiet, timeout }), /Invalid timeout: must be a finite number of seconds/, String(timeout));
    }
    await assert.rejects(ops().exec("true", root, { ...quiet, timeout: 24 * 60 * 60 + 1 }), /Invalid timeout: maximum is 86400 seconds/);
  });

  test("an aborted turn, before or while the gate decides, runs nothing; a closed gate says why", async () => {
    const aborted = AbortSignal.abort();
    await assert.rejects(ops().exec("true", root, { ...quiet, signal: aborted }), /^Error: aborted$/);
    const controller = new AbortController();
    const gated = ops({ gate: async () => void controller.abort() });
    await assert.rejects(gated.exec("true", root, { ...quiet, signal: controller.signal }), /^Error: aborted$/);
    await assert.rejects(ops({ gate: async () => "the shell is still being checked" }).exec("true", root, quiet), /^Error: the shell is still being checked$/);
  });

  test("a runner that fails its self-check refuses the command, with its reason and remedy", async () => {
    const remedy = { kind: "windows-update" as const, build: "22631", needed: "26100", update: "the 24H2 feature update" };
    const refused = ops({ check: async () => ({ ok: false, reason: "no user namespaces", remedy }) });
    await assert.rejects(refused.exec("true", root, quiet), (error: unknown) => {
      assert.ok(error instanceof RunnerCannotConfine);
      assert.equal(reasonOf(error), "no user namespaces");
      assert.deepEqual(remedyOf(error), remedy);
      return /which cannot run it: no user namespaces/.test(error.message);
    });
  });
});

const LANDSTRIP = process.platform === "linux" ? process.env.LANDSTRIP_BIN : undefined;

describe("notes a command's output earns under landstrip", { skip: !LANDSTRIP && "LANDSTRIP_BIN is not set (CI's Linux job sets it)" }, () => {
  test("SQLite failing in a folder granted read-only, and SwiftPM's own sandbox refused, are each followed by the way through", async () => {
    const root = path.join(base, "landstrip-root");
    const granted = path.join(base, "granted");
    mkdirSync(root, { recursive: true });
    mkdirSync(granted, { recursive: true });
    const ops = confinedBashOperations({ runner: LANDSTRIP!, root, allowWrite: true });
    let output = "";
    await ops.execWithGrant("echo 'Error: unable to open database file'; echo 'sandbox_apply: Operation not permitted'", root, { onData: (data) => (output += data.toString()) }, {
      directories: [{ path: granted, access: "read" }],
      hosts: [],
    });
    assert.ok(output.includes(sqliteReadOnlyNote()), output);
    assert.ok(output.includes(swiftSandboxNote()), output);
  });
});

describe("the lines that end a refused command", () => {
  test("a held path is found in the output as each platform prints it, never as the start of a longer name", () => {
    assert.equal(heldPathNamedIn("fatal: Unable to create 'C:\\Work\\App\\.GIT\\index.lock'", ["C:\\work\\app\\.git"], "win32"), "C:\\work\\app\\.git");
    assert.equal(heldPathNamedIn("cannot write /work/app/.gitignore", ["/work/app/.git"], "linux"), undefined);
    assert.equal(heldPathNamedIn("cannot write /work/app/.git/config", ["/work/app/.git/"], "linux"), "/work/app/.git/");
  });

  test("hosts refused without asking are named, one or several", () => {
    const unlisted = (host: string) => ({ host, cause: "unlisted" as const, reason: `${host} is not in sandbox.allowedHosts` });
    assert.match(refusalNote([unlisted("pypi.org")]), /pypi\.org — not in sandbox\.allowedHosts\. Ask the user to add it there if the command needs it\.$/);
    assert.match(refusalNote([unlisted("pypi.org"), unlisted("files.pythonhosted.org")]), /Ask the user to add them there if the command needs them\.$/);
  });

  test("the user's answers end the output, and a refusal among them says not to retry", () => {
    const approved = networkNote(new Map([["pypi.org", "approved-once"]]));
    assert.equal(approved, "[pi-outpost] network: the user allowed pypi.org for this command.");
    const mixed = networkNote(new Map([["pypi.org", "approved-session"], ["evil.example", "refused"]]));
    assert.match(mixed, /network: the user refused evil\.example\.\n\[pi-outpost\] Do not retry a refused host for this request/);
  });

  test("landstrip's own refusal reads as the sandbox's; a refused bind says listening is off; anything else passes", () => {
    const bind = landstripNote(JSON.stringify({ kind: "network", code: "NETWORK_DENIED", state: "info", operation: "bind", target: "[::1]:0" }));
    const write = landstripNote(JSON.stringify({ kind: "filesystem", code: "FILESYSTEM_DENIED", state: "info", path: "/etc/passwd" }));
    assert.equal(bind, "[sandbox] refused bind [::1]:0: listening on a port is off in this sandbox. The command went on; judge it by its exit status and output.");
    assert.equal(write, "[sandbox] refused an operation /etc/passwd: outside what this sandbox allows. The command went on; judge it by its exit status and output.");
    assert.equal(landstripNote("an ordinary line of output"), undefined);
  });
});

describe("the path held on purpose, and the directories refused", () => {
  test("a held .git names git's metadata, a held settings folder names what runs as the user, both naming the grant", () => {
    assert.match(heldPathNote("C:\\work\\app\\.git"), /is read-only to this shell on purpose: the repository's metadata, which git writes for add, commit and the like\. Run the same command with run_with_grant, asking write access to C:\\work\\app\\\.git/);
    assert.match(heldPathNote("/work/app/.vscode"), /on purpose: settings an editor or tool runs as the user\./);
  });

  test("refused directories are listed by their access; none, nothing is said, and a diagnosis says it found none", () => {
    const refusals = [
      { kind: "directory", access: "write", target: "/work/out" },
      { kind: "directory", access: "read", target: "/home/me/.cache" },
      { kind: "host", target: "pypi.org" },
    ] as never[];
    assert.equal(
      refusedDirectoriesNote(refusals),
      "[pi-outpost] the sandbox refused writing to /work/out.\n[pi-outpost] the sandbox refused reading /home/me/.cache.\n[pi-outpost] If the task needs one of these, ask run_with_grant for exactly it; judge the command by its exit status and output.",
    );
    assert.equal(refusedDirectoriesNote([]), undefined);
    assert.match(diagnosisNote(refusals), /^\[pi-outpost\] diagnosis: the sandbox refused writing to \/work\/out\.\n.*reading \/home\/me\/\.cache\.\n\[pi-outpost\] The command's output is not shown\./);
    assert.match(diagnosisNote([]), /reported no refused directory/);
  });
});
