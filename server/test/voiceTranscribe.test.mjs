/** `POST /transcribe` on a real server, with the engine of voiceFixture.mjs. */
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { COMMAND, connect, makeWorkspace, startServer } from "./harness.mjs";
import { CRASH, FAIL, HANG, installFakeVoice, samples } from "./voiceFixture.mjs";

const MAX_SECONDS = 2;

/** Resolves once `check` holds; what it waits for happens in another process. */
async function until(check, what) {
  const deadline = Date.now() + 15_000;
  while (!(await check())) {
    if (Date.now() > deadline) assert.fail(`never happened: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

async function filesUnder(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name));
}

describe("POST /transcribe", () => {
  let configHome;
  let voice;
  let server;
  let client;

  const post = (body, { headers = {}, signal, target = server } = {}) =>
    fetch(`${target.base}/transcribe`, { method: "POST", headers: { "Content-Type": "application/octet-stream", ...target.authHeaders, ...headers }, body, signal });
  const starts = async () => (await voice.log()).filter((line) => line.startsWith("start")).length;

  before(async () => {
    configHome = await mkdtemp(path.join(tmpdir(), "pi-voice-"));
    voice = await installFakeVoice(configHome);
    server = await startServer(await makeWorkspace(), { voice: { enabled: true, language: "fr", maxSeconds: MAX_SECONDS } }, { env: { XDG_CONFIG_HOME: configHome } });
    client = connect(server.wsUrl());
  });
  after(async () => {
    client?.close();
    await server?.stop();
    await rm(configHome, { recursive: true, force: true, maxRetries: 5 });
  });

  test("the interface is told dictation is available, and how long a recording may be", async () => {
    assert.deepEqual((await client.waitFor("hello")).voice, { available: true, maxSeconds: MAX_SECONDS });
  });

  test("a recording is answered with its text, in the configured language, on the processor", async () => {
    const res = await post(samples(7));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.deepEqual(await res.json(), { text: "heard 7 in 1600 samples, fr" });
    assert.match((await voice.log())[0], /^load \d+ cpu$/);
  });

  // openlore: scenario=ARequestWithoutTheToken spec=voice-dictation
  test("ARequestWithoutTheToken: 401, and nothing is transcribed", async () => {
    const before = await starts();
    assert.equal((await post(samples(8), { headers: { Authorization: "" } })).status, 401);
    assert.equal((await post(samples(8), { headers: { Authorization: "Bearer wrong" } })).status, 401);
    assert.equal(await starts(), before);
  });

  // openlore: scenario=AForeignOrigin spec=voice-dictation
  test("AForeignOrigin: 403, and nothing is transcribed", async () => {
    const before = await starts();
    assert.equal((await post(samples(9), { headers: { Origin: "https://elsewhere.example" } })).status, 403);
    assert.equal(await starts(), before);
  });

  // openlore: scenario=ARecordingTooLong spec=voice-dictation
  test("ARecordingTooLong: 413 on the declared length, before the body is sent", async () => {
    const socket = net.connect(server.port, "127.0.0.1");
    let answer = "";
    socket.on("data", (chunk) => (answer += chunk));
    socket.on("error", () => {});
    socket.write(
      `POST /transcribe HTTP/1.1\r\nHost: 127.0.0.1:${server.port}\r\nAuthorization: ${server.authHeaders.Authorization}\r\nContent-Type: application/octet-stream\r\nContent-Length: ${MAX_SECONDS * 32_000 + 2}\r\n\r\n`,
    );
    await until(() => answer.includes("\r\n\r\n"), "an answer to the headers alone");
    socket.destroy();
    assert.match(answer, /^HTTP\/1\.1 413 /);
  });

  // openlore: scenario=ARecordingTooLong spec=voice-dictation
  test("ARecordingTooLong: 413 for an undeclared length, as soon as it passes the limit", async () => {
    const before = await starts();
    const socket = net.connect(server.port, "127.0.0.1");
    let answer = "";
    socket.on("data", (chunk) => (answer += chunk));
    socket.on("error", () => {});
    socket.write(
      `POST /transcribe HTTP/1.1\r\nHost: 127.0.0.1:${server.port}\r\nAuthorization: ${server.authHeaders.Authorization}\r\nContent-Type: application/octet-stream\r\nTransfer-Encoding: chunked\r\n\r\n`,
    );
    // Past the limit, and the last chunk never sent: an answer proves the rest is not waited for.
    const chunk = samples(10, 0.5);
    for (let sent = 0; sent <= MAX_SECONDS * 32_000; sent += chunk.length) {
      socket.write(`${chunk.length.toString(16)}\r\n`);
      socket.write(chunk);
      socket.write("\r\n");
    }
    await until(() => answer.includes("\r\n\r\n"), "an answer before the end of the body");
    socket.destroy();
    assert.match(answer, /^HTTP\/1\.1 413 /);
    assert.equal(await starts(), before);
  });

  test("a recording of exactly the limit is taken; an empty or odd one is refused", async () => {
    assert.equal((await post(samples(11, MAX_SECONDS))).status, 200);
    assert.equal((await post(Buffer.alloc(0))).status, 400);
    assert.equal((await post(Buffer.alloc(3))).status, 400);
    assert.equal((await post(samples(11), { headers: { "Content-Type": "text/plain" } })).status, 415);
  });

  // openlore: scenario=TheRecordingLeavesNoFile spec=voice-dictation
  test("TheRecordingLeavesNoFile: no file on the server holds it, during or after, nor does the log", async () => {
    // Four bytes that repeat through the whole recording and nowhere else.
    const pcm = Buffer.alloc(32_000, Buffer.from([0x5a, 0x21, 0x7e, 0x33]));
    const needle = pcm.subarray(0, 64);
    const holding = async () => {
      const found = [];
      for (const dir of [server.root, configHome]) {
        for (const file of await filesUnder(dir)) if ((await readFile(file).catch(() => Buffer.alloc(0))).includes(needle)) found.push(file);
      }
      return found;
    };
    const before = await starts();
    const answer = post(pcm);
    await until(async () => (await starts()) > before, "the transcription to start");
    assert.deepEqual(await holding(), []);
    const { text } = await (await answer).json();
    assert.deepEqual(await holding(), []);
    assert.ok(!server.log().includes(text), "the transcript is not logged");
  });

  // openlore: scenario=TwoPeopleDictateAtOnce spec=voice-dictation
  test("TwoPeopleDictateAtOnce: each gets their own text, one computed after the other", async () => {
    const answers = await Promise.all([21, 22, 23].map(async (value) => (await (await post(samples(value))).json()).text));
    assert.deepEqual(answers.map((text) => text.split(" ")[1]), ["21", "22", "23"]);
    const order = (await voice.log()).filter((line) => / 2[123]$/.test(line)).map((line) => line.split(" ")[0]);
    assert.deepEqual(order, ["start", "end", "start", "end", "start", "end"]);
  });

  test("an error of the engine is said, and the next recording works in the same process", async () => {
    const loads = async () => (await voice.log()).filter((line) => line.startsWith("load")).length;
    const before = await loads();
    const res = await post(samples(FAIL));
    assert.equal(res.status, 500);
    assert.match((await res.json()).message, /the engine refused/);
    assert.equal((await post(samples(31))).status, 200);
    assert.equal(await loads(), before);
  });

  // openlore: scenario=TheEngineCrashes spec=voice-dictation
  test("TheEngineCrashes: said to the user, the session goes on, and the next recording is transcribed", async () => {
    const res = await post(samples(CRASH));
    assert.equal(res.status, 500);
    assert.match((await res.json()).message, /stopped unexpectedly/);
    assert.equal(client.closed(), null);
    assert.equal((await fetch(`${server.base}/health`)).status, 200);
    assert.equal((await (await post(samples(32))).json()).text, "heard 32 in 1600 samples, fr");
  });

  // openlore: scenario=ACancelledTranscriptionStops spec=voice-dictation
  test("ACancelledTranscriptionStops: the computation ends and the next in the queue starts", async () => {
    const controller = new AbortController();
    const before = await starts();
    // Never returns by itself: only ending the process lets the next one start.
    const cancelled = assert.rejects(post(samples(HANG), { signal: controller.signal }), { name: "AbortError" });
    await until(async () => (await starts()) > before, "the first to start");
    const pid = (await voice.log()).filter((line) => line.startsWith("load")).at(-1).split(" ")[1];
    const next = post(samples(33));
    controller.abort();
    await cancelled;
    assert.equal((await (await next).json()).text, "heard 33 in 1600 samples, fr");
    assert.throws(() => process.kill(Number(pid), 0), { code: "ESRCH" }, "the first process is gone");
  });
});

describe("dictation that cannot work", () => {
  let configHome;
  before(async () => {
    configHome = await mkdtemp(path.join(tmpdir(), "pi-voice-"));
  });
  after(async () => {
    await rm(configHome, { recursive: true, force: true, maxRetries: 5 });
  });

  async function helloAndPost(config) {
    const server = await startServer(await makeWorkspace(), config, { env: { XDG_CONFIG_HOME: configHome } });
    const client = connect(server.wsUrl());
    try {
      const hello = await client.waitFor("hello");
      const res = await fetch(`${server.base}/transcribe`, { method: "POST", headers: { "Content-Type": "application/octet-stream", ...server.authHeaders }, body: samples(1) });
      return { hello, status: res.status, message: (await res.json()).message, log: server.log() };
    } finally {
      client.close();
      await server.stop();
    }
  }

  // openlore: scenario=VoiceIsOffByDefault spec=voice-dictation
  test("VoiceIsOffByDefault: the interface is told nothing and the route refuses, even with everything installed", async () => {
    await installFakeVoice(configHome);
    const { hello, status } = await helloAndPost({});
    assert.equal(hello.voice, undefined);
    assert.equal(status, 404);
  });

  // openlore: scenario=AnotherEngineVersionIsNeeded spec=voice-dictation
  test("AnotherEngineVersionIsNeeded: the button is told to run the installation again", async () => {
    await installFakeVoice(configHome, { version: "0.0.1" });
    const { hello, status } = await helloAndPost({ voice: { enabled: true } });
    assert.equal(hello.voice.available, false);
    assert.match(hello.voice.reason, /needs another speech engine.*0\.0\.1/);
    assert.ok(hello.voice.reason.includes(`Run "${COMMAND} voice install" on the server again`), hello.voice.reason);
    assert.equal(status, 503);
  });

  // openlore: scenario=TheModelIsMissing spec=voice-dictation
  test("TheModelIsMissing: the server starts, names the file and how to install it, and so does the button", async () => {
    const { modelFile } = await installFakeVoice(configHome, { model: false });
    await rm(modelFile, { force: true });
    const { hello, status, log } = await helloAndPost({ voice: { enabled: true } });
    assert.equal(hello.voice.available, false);
    for (const text of [hello.voice.reason, log]) {
      assert.ok(text.includes(modelFile), text);
      assert.ok(text.includes(`"${COMMAND} voice install"`), text);
    }
    assert.equal(status, 503);
  });
});
