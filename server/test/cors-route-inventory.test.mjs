import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import { HTTP_ROUTE_CASES, WEBSOCKET_ROUTE } from "./cors-route-cases.mjs";

// openlore: {"domain":"api","requirement":"CrossOriginResponses","scenario":"EveryRouteAnswersTheSameWay","specFile":"openspec/changes/add-cors-for-allowed-origins/specs/api/spec.md"}
describe("CORS route inventory", () => {
  test("every literal Fastify GET registration has a matching transport test", async () => {
    // Every file that registers routes, so one that starts to is not missed.
    const directory = new URL("../src/", import.meta.url);
    const files = (await readdir(directory)).filter((name) => name.endsWith(".ts"));
    const source = (await Promise.all(files.map((name) => readFile(new URL(name, directory), "utf8")))).join("\n");
    const registered = [...source.matchAll(/\bapp\.get\(\s*["'`]([^"'`]+)["'`]/g)].map((match) => match[1]).sort();
    const exercised = [...HTTP_ROUTE_CASES.map(({ registration }) => registration), WEBSOCKET_ROUTE].sort();

    assert.deepEqual(registered, exercised);
  });
});
