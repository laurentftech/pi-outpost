/**
 * Under `npm run dev` the page comes from Vite, which passes to the server only the addresses
 * its proxy names. A route missing there works everywhere but in development, where it is a 404:
 * dictation was, its tests all using the page the server serves itself.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import viteConfig from "../web/vite.config.ts";

const SERVER = fileURLToPath(new URL("../server/src/", import.meta.url));

/** The addresses the server's sources register, but the page itself (`/*`), which Vite serves. */
function serverRoutes() {
  const files = readdirSync(SERVER, { recursive: true }).filter((file) => file.endsWith(".ts"));
  const routes = files.flatMap((file) =>
    [...readFileSync(path.join(SERVER, file), "utf8").matchAll(/\bapp\.(?:get|post|put|patch|delete|all)\(\s*["'`]([^"'`]+)["'`]/g)].map((match) => match[1]),
  );
  return [...new Set(routes)].filter((route) => route !== "/*");
}

test("the development server passes every route of the server on", () => {
  const routes = serverRoutes();
  // The search itself works: a route of each file that registers some.
  for (const known of ["/transcribe", "/files/upload", "/devices/code"]) assert.ok(routes.includes(known), `${known} was not found in the sources`);

  const proxied = Object.keys(viteConfig.server.proxy);
  const missing = routes.filter((route) => !proxied.some((prefix) => route.startsWith(prefix)));
  assert.deepEqual(missing, [], "add these to server.proxy in web/vite.config.ts");
});
