/**
 * On Windows, resolving a path of a share or a device contacts it, so such a path is judged as text
 * before anything opens it. A named pipe stands for the server: its connections are counted.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { FileBrowserError, resolveConfined } from "../src/fileBrowser.ts";
import { NetworkPathError, networkOrDevice, realResolve, refuseContact, refuseForeignShare, trustShareOf } from "../src/pathConfinement.ts";
import { writeEnded, writeStarted, writesSettled } from "../src/pendingWrites.ts";
import { createSandboxedTools } from "../src/sandbox.ts";
import { checkGrantRequest } from "../src/sandboxGrants.ts";

const windowsOnly = process.platform === "win32" ? false : "a path of Windows";

describe("networkOrDevice", () => {
  const on = (target: string) => networkOrDevice(target, "win32");
  it("names the share or the device, however it is written", () => {
    for (const target of ["\\\\Server\\Share\\a.txt", "//server/share/a.txt", "\\/server\\share", "\\\\?\\UNC\\server\\share\\a.txt", "//?/unc/SERVER/share"]) {
      assert.equal(on(target), "\\\\server\\share", target);
    }
    assert.equal(on("\\\\.\\pipe\\x"), "\\\\.\\pipe");
    assert.equal(on("\\\\?\\GLOBALROOT\\Device\\Mup\\server\\share"), "\\\\?\\globalroot");
    assert.equal(on("\\\\.\\UNC\\server\\share"), "\\\\.\\unc");
    assert.equal(on("\\\\server@8080\\share"), "\\\\server@8080\\share");
  });
  it("leaves the paths of a drive alone, their long form included", () => {
    for (const target of ["C:\\a\\b", "C:/a//b", "a\\b", "\\a", "\\\\?\\C:\\a", "//?/c:/a"]) assert.equal(on(target), undefined, target);
  });
  it("means nothing elsewhere than on Windows", () => assert.equal(networkOrDevice("//server/share", "linux"), undefined));
});

describe("shares", { skip: windowsOnly }, () => {
  it("only the share of a chosen folder is resolved, and never a device", () => {
    // No contact: judged as text.
    trustShareOf("\\\\nas.invalid\\projects\\one");
    assert.doesNotThrow(() => refuseForeignShare("\\\\NAS.invalid\\Projects\\two\\a.txt"));
    assert.throws(() => refuseForeignShare("\\\\nas.invalid\\other\\a.txt"), NetworkPathError);
    assert.throws(() => refuseForeignShare("\\\\nas.invalid.example\\projects\\a.txt"), NetworkPathError);
    trustShareOf("\\\\.\\pipe\\x");
    assert.throws(() => refuseForeignShare("\\\\.\\pipe\\x"), NetworkPathError);
  });
});

describe("a path that contacts something", { skip: windowsOnly }, () => {
  const pipes: Server[] = [];
  let root: string;
  let contacts: string[] = [];
  const named = (extension: string) => `\\\\.\\pipe\\pi-outpost-test-${process.pid}${extension}`;

  before(async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), "network-paths-")));
    await mkdir(path.join(root, "dir"));
    await writeFile(path.join(root, "dir", "a.txt"), "text");
    for (const extension of ["", ".pdf", ".docx", ".xlsx", ".pptx", ".eml", ".json", ".drawio", ".bpmn", ".poster.html", ".png", ".md", ".svg"]) {
      const pipe = createServer((socket) => {
        contacts.push(extension);
        socket.on("error", () => {});
        socket.end();
      });
      await new Promise<void>((ready) => pipe.listen(named(extension), ready));
      pipes.push(pipe);
    }
  });
  after(async () => {
    for (const pipe of pipes) pipe.close();
    await rm(root, { recursive: true, force: true });
  });
  /** What connected, once a connection has had the time to be seen. */
  const contacted = async () => {
    await new Promise((done) => setTimeout(done, 50));
    const seen = contacts;
    contacts = [];
    return seen;
  };

  it("the witness sees a contact", async () => {
    await realpath(named("")).catch(() => {});
    assert.notDeepEqual(await contacted(), []);
  });

  it("no confined tool contacts it, whichever of its arguments names it", async () => {
    const tools = await createSandboxedTools({ root, allowWrite: true, allowBash: false, readExceptions: [] } as never);
    const tried: string[] = [];
    for (const tool of tools) {
      const properties = (tool.parameters as { properties?: Record<string, { type?: string }> }).properties ?? {};
      for (const name of Object.keys(properties).filter((key) => /path|template|before|after|file|document/i.test(key) && properties[key]!.type === "string")) {
        for (const extension of ["", ".pdf", ".docx", ".xlsx", ".pptx", ".eml", ".json", ".drawio", ".bpmn", ".poster.html", ".png", ".md", ".svg"]) {
          const args = Object.fromEntries(Object.entries(properties).filter(([, schema]) => schema.type === "string").map(([key]) => [key, "dir/a.txt"]));
          await tool.execute("id", { ...args, content: "x", [name]: named(extension) } as never, undefined, undefined, {} as never).catch(() => {});
        }
        tried.push(`${tool.name}.${name}`);
        assert.deepEqual(await contacted(), [], `${tool.name}, by ${name}`);
      }
    }
    for (const known of ["read.path", "ls.path", "grep.path", "find.path", "write.path", "edit.path", "pdf_extract.path"]) assert.ok(tried.includes(known), `${known} was not tried: ${tried}`);
  });

  it("the file viewer answers as for any path outside the project", async () => {
    await assert.rejects(resolveConfined(root, named(".png")), (error: unknown) => error instanceof FileBrowserError && /outside the browser root/.test(error.message));
    assert.deepEqual(await contacted(), []);
  });

  it("a grant for it is refused before the user is asked", async () => {
    const answer = await checkGrantRequest({ directories: [{ path: named(""), access: "read" }] }, { root, allowWrite: true } as never);
    assert.equal(answer.ok, false);
    assert.match(JSON.stringify(answer), /network or device path/);
    assert.deepEqual(await contacted(), []);
  });

  it("a link of the project that leads there is not followed, nor through another link", async (t) => {
    try {
      await symlink(named(".md"), path.join(root, "link.md"), "file");
      await symlink(path.join(root, "link.md"), path.join(root, "link-to-link.md"), "file");
      await symlink("\\\\nas.invalid\\elsewhere", path.join(root, "share"), "dir");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EPERM") return t.skip("this account may not create symbolic links");
      throw error;
    }
    for (const link of ["link.md", "link-to-link.md", path.join("share", "a.txt")]) {
      await assert.rejects(realResolve(path.join(root, link)), NetworkPathError);
      assert.throws(() => refuseContact(path.join(root, link)), NetworkPathError);
      writeStarted("write", path.join(root, link));
      writeEnded("write");
      await writesSettled(path.join(root, link));
    }
    assert.deepEqual(await contacted(), []);
  });

  it("a write to it, or a check of it, is waited for without looking at it", async () => {
    writeStarted("write", named(".drawio"));
    const settled = writesSettled(named(".drawio"));
    writeEnded("write");
    await settled;
    assert.deepEqual(await contacted(), []);
  });

  it("the project's own links still work: a junction, and a loop is no answer", async () => {
    await symlink(path.join(root, "dir"), path.join(root, "junction"), "junction");
    assert.equal(await realResolve(path.join(root, "junction", "a.txt")), path.join(root, "dir", "a.txt"));
    assert.equal(await realResolve(path.join(root, "junction", "new", "b.txt")), path.join(root, "dir", "new", "b.txt"));
    await symlink(path.join(root, "loop"), path.join(root, "loop"), "junction");
    assert.equal(await realResolve(path.join(root, "loop", "a.txt")), path.join(root, "loop", "a.txt"));
  });

  it("a path of the project still resolves, by its long form too", async () => {
    assert.equal(await realResolve(path.join(root, "dir", "a.txt")), path.join(root, "dir", "a.txt"));
    assert.equal(path.basename(await realResolve(`\\\\?\\${path.join(root, "dir", "a.txt")}`)), "a.txt");
  });
});
