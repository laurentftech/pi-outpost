/** What may start a program from the file tree, and for whom (nativeOpening.ts). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { onServersOwnScreen, opensAsAProgram } from "../src/nativeOpening.ts";

const data = Buffer.from([0x50, 0x4b, 3, 4, 0]);

test("AProgramIsNeverStarted: programs, scripts and shortcuts, by name or by content", () => {
  for (const name of ["a.exe", "A.EXE", "a.exe.", "a.exe ", "a.lnk", "a.ps1", "a.scr", "a.hta", "a.jar", "a.desktop", "a.command", "noextension", "a.docx:evil.exe"]) {
    assert.equal(opensAsAProgram(name, data), true, name);
  }
  for (const [what, head] of [["Windows", "MZ\0"], ["Linux", "\x7fELF"], ["a script", "#!/bin/sh"]]) {
    assert.equal(opensAsAProgram("report.docx", Buffer.from(head, "latin1")), true, `${what} program called a document`);
  }
});

test("AProgramIsNeverStarted: documents, pictures, archives and drawings are not programs", () => {
  for (const name of ["a.docx", "a.xlsx", "a.xlsm", "a.pptx", "a.zip", "a.dwg", "a.SLDPRT", "a.mp4", "a.sqlite", "a.v2.vsdx", "a.msg"]) {
    assert.equal(opensAsAProgram(name, data), false, name);
  }
});

const request = (remoteAddress: string, headers: Record<string, string>) => ({ headers, socket: { remoteAddress } }) as unknown as Parameters<typeof onServersOwnScreen>[0];

test("OnlyOnTheServersOwnMachine: a loopback browser, and nobody behind a proxy, a tailnet or SSH", () => {
  for (const [from, host] of [["127.0.0.1", "127.0.0.1:3141"], ["::ffff:127.0.0.1", "localhost:3141"], ["::1", "[::1]:3141"]]) {
    assert.equal(onServersOwnScreen(request(from, { host }), {}), true, host);
  }
  const local = { host: "127.0.0.1:3141" };
  assert.equal(onServersOwnScreen(request("192.168.1.20", local), {}), false, "another machine");
  assert.equal(onServersOwnScreen(request("127.0.0.1", { host: "pc.tail1234.ts.net" }), {}), false, "tailnet name");
  assert.equal(onServersOwnScreen(request("127.0.0.1", { ...local, "x-forwarded-for": "10.0.0.2" }), {}), false, "reverse proxy");
  assert.equal(onServersOwnScreen(request("127.0.0.1", { ...local, "tailscale-user-login": "a" }), {}), false, "tailscale serve");
  assert.equal(onServersOwnScreen(request("127.0.0.1", local), { SSH_CONNECTION: "x" }), false, "over SSH");
  assert.equal(onServersOwnScreen(request("127.0.0.1", {}), {}), false, "no address");
});
