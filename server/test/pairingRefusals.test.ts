/** The answers of POST /pair compared, with the clock in hand — see phoneAccess.ts. */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import Fastify from "fastify";
import { PhoneAccess } from "../src/phoneAccess.ts";

test("RefusalsAreAlike: an expired, a used and an unknown code get one and the same answer", async (t) => {
  const agentDir = await mkdtemp(path.join(os.tmpdir(), "pi-outpost-pairing-"));
  t.after(() => rm(agentDir, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1) });
  const app = Fastify();
  t.after(() => app.close());
  const access = new PhoneAccess({ enabled: true, agentDir, port: () => 1, canShare: false, closeCode: 4401 });
  access.register(app, { authenticate: () => ({ kind: "shared" }), hostAllowed: () => true, originAllowed: () => true, fromOwnInterface: () => true });
  const issue = async () => (await app.inject({ method: "POST", url: "/devices/code", payload: {} })).json<{ code: string }>().code;
  const present = async (code: string) => {
    const { statusCode, body, headers } = await app.inject({ method: "POST", url: "/pair", payload: { code } });
    return { statusCode, body, type: headers["content-type"] };
  };

  const used = await issue();
  assert.equal((await present(used)).statusCode, 200);
  const usedAnswer = await present(used);
  const expired = await issue();
  t.mock.timers.tick(2 * 60_000 + 1);
  const expiredAnswer = await present(expired);
  assert.equal(expiredAnswer.statusCode, 401);
  assert.deepEqual(usedAnswer, expiredAnswer);
  assert.deepEqual(await present("AAAAA-AAAAA"), expiredAnswer);
});
