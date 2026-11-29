/**
 * An automation path a command created past the runner's hold — a rename onto a denied name gets
 * through MXC on Windows — is moved out of the project when the command ends (`quarantineAppeared`).
 * The real runners: `projectAutomationHeldRunners.test.ts`.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { appearedNote, HELD_QUARANTINE, quarantineAppeared } from "../src/confinedBash.ts";

describe("quarantineAppeared", () => {
  const made: string[] = [];
  after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
  const project = () => {
    const base = mkdtempSync(path.join(tmpdir(), "held-quarantine-"));
    made.push(base);
    const root = path.join(base, "app");
    const agentDir = path.join(base, "agent");
    mkdirSync(root, { recursive: true });
    mkdirSync(agentDir);
    return { root, agentDir };
  };

  test("what appeared is moved, with its content, out of the project into the agent directory's quarantine; what did not is left", async () => {
    const { root, agentDir } = project();
    writeFileSync(path.join(root, ".envrc"), "evil\n");
    mkdirSync(path.join(root, ".vscode"));
    writeFileSync(path.join(root, ".vscode", "tasks.json"), "{}");
    const absent = [".envrc", ".vscode", ".claude"].map((name) => path.join(root, name));
    const appeared = await quarantineAppeared(absent, agentDir);
    assert.deepEqual(appeared.map((a) => path.basename(a.path)), [".envrc", ".vscode"]);
    assert.equal(existsSync(path.join(root, ".envrc")), false);
    assert.equal(existsSync(path.join(root, ".vscode")), false);
    const kept = readdirSync(path.join(agentDir, HELD_QUARANTINE));
    const envrc = kept.find((name) => name.endsWith("-.envrc"));
    assert.ok(envrc, kept.join(", "));
    assert.equal(readFileSync(path.join(agentDir, HELD_QUARANTINE, envrc), "utf8"), "evil\n");
    assert.ok(kept.some((name) => name.endsWith("-.vscode")));
  });

  test("nothing appeared: nothing moved, no quarantine made", async () => {
    const { root, agentDir } = project();
    assert.deepEqual(await quarantineAppeared([path.join(root, ".envrc")], agentDir), []);
    assert.equal(existsSync(path.join(agentDir, HELD_QUARANTINE)), false);
  });

  test("with no agent directory to move it to, it is named, left where it is", async () => {
    const { root } = project();
    writeFileSync(path.join(root, ".envrc"), "x");
    assert.deepEqual(await quarantineAppeared([path.join(root, ".envrc")], undefined), [{ path: path.join(root, ".envrc") }]);
    assert.equal(existsSync(path.join(root, ".envrc")), true);
  });

  test("the note names the path, where it went, and the grant to ask for; or that it stayed", () => {
    const moved = appearedNote([{ path: "C:\\w\\.envrc", movedTo: "C:\\a\\outpost-held-quarantine\\t-.envrc" }]);
    assert.match(moved, /C:\\w\\\.envrc appeared during this command and was moved out of the project \(to C:\\a\\outpost-held-quarantine\\t-\.envrc\)/);
    assert.match(moved, /run_with_grant, asking write access to C:\\w\\\.envrc/);
    assert.match(appearedNote([{ path: "C:\\w\\.envrc" }]), /could not be moved out[^\n]*Tell the user/);
  });
});
