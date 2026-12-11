/**
 * The environment a stdio MCP server starts with, through the real server and pi's built-in MCP
 * (openspec mcp-server-environment): not the secrets the server process holds, but what a
 * program needs, the network settings, and what the server's entry names.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { connect, makeWorkspace, startServer } from "./harness.mjs";

const SERVER = fileURLToPath(new URL("./fixtures/environment-mcp-server.cjs", import.meta.url));
const remove = (dir) => rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });

async function until(read, what, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** A variable regardless of case, as Windows names `Path`. */
const named = (environment, name) => Object.entries(environment).find(([key]) => key.toUpperCase() === name)?.[1];

// openlore: scenario=AKeyOfTheServerProcessIsNotPassedOn spec=mcp-server-environment
// openlore: scenario=AKeyTheEntryNamesIsPassedOn spec=mcp-server-environment
// openlore: scenario=WhatAProgramNeedsIsPassedOn spec=mcp-server-environment
test("a stdio MCP server starts without the server's keys, with what it needs and what its entry names", { timeout: 120_000 }, async (t) => {
  const root = await realpath(await makeWorkspace());
  const outside = await mkdtemp(path.join(tmpdir(), "mcp-environment-"));
  const written = path.join(outside, "environment.json");
  await mkdir(path.join(root, ".pi-agent"), { recursive: true });
  const probe = { command: process.execPath, args: [SERVER, written], env: { GRANTED_TOKEN: "$GRANTED_TOKEN", PLAIN_SETTING: "literal" } };
  await writeFile(path.join(root, ".pi-agent", "mcp.json"), JSON.stringify({ mcpServers: { probe } }));
  const server = await startServer(root, {}, {
    env: {
      OUTPOST_TEST_PROVIDER_API_KEY: "the-servers-own-key",
      GRANTED_TOKEN: "granted-to-the-entry",
      HTTPS_PROXY: "http://proxy.invalid:3128",
      NO_PROXY: "intranet.invalid",
      LC_TIME: "fr_FR.UTF-8",
    },
  });
  const client = connect(server.wsUrl());
  t.after(async () => {
    client.close();
    await server.stop();
    await remove(outside);
  });
  await client.waitFor("hello");

  const environment = await until(async () => {
    const text = await readFile(written, "utf8").catch(() => "");
    return text ? JSON.parse(text) : undefined;
  }, "the MCP server to start");

  assert.equal(named(environment, "OUTPOST_TEST_PROVIDER_API_KEY"), undefined, "the server process's key is not passed on");
  assert.equal(environment.GRANTED_TOKEN, "granted-to-the-entry", "a key the entry names is passed on");
  assert.equal(environment.PLAIN_SETTING, "literal");
  assert.equal(named(environment, "PATH"), named(process.env, "PATH"), "the PATH, to find its own programs");
  assert.equal(environment.HTTPS_PROXY, "http://proxy.invalid:3128", "the proxy, to fetch over a corporate network");
  assert.equal(environment.NO_PROXY, "intranet.invalid");
  assert.equal(environment.LC_TIME, "fr_FR.UTF-8");
  assert.ok(named(environment, process.platform === "win32" ? "USERPROFILE" : "HOME"), "the home directory");
});
