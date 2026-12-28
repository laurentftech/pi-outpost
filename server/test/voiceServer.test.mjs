/** Dictation through `voice.server`: a real pi-outpost in front of the speech server of speechServerFixture.mjs. */
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, before, describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import { loadConfig } from "../src/config.ts";
import { voiceStatus } from "../src/voiceInstall.ts";
import { SpeechServer } from "../src/voiceServer.ts";
import { VoiceBusyError } from "../src/voiceTranscriber.ts";
import { connect, makeWorkspace, startServer } from "./harness.mjs";
import { startSpeechServer } from "./speechServerFixture.mjs";
import { installFakeVoice, samples } from "./voiceFixture.mjs";

const KEY = "sk-the-key-nobody-may-see";
const TLS = path.join(import.meta.dirname, "fixtures", "tls");

async function until(check, what) {
  const deadline = Date.now() + 15_000;
  while (!(await check())) {
    if (Date.now() > deadline) assert.fail(`never happened: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
const post = (target, body, { headers = {}, signal } = {}) =>
  fetch(`${target.base}/transcribe`, { method: "POST", headers: { "Content-Type": "application/octet-stream", ...target.authHeaders, ...headers }, body, signal });
const answer = (status, body, headers = { "content-type": "application/json" }) => (_req, res) => void res.writeHead(status, headers).end(typeof body === "string" ? body : JSON.stringify(body));

describe("dictation through a speech server", () => {
  let configHome;
  let speech;
  let server;
  let client;

  before(async () => {
    // Nothing installed there: no engine, no model.
    configHome = await mkdtemp(path.join(tmpdir(), "pi-voice-server-"));
    speech = await startSpeechServer();
    server = await startServer(
      await makeWorkspace(),
      { voice: { enabled: true, language: "fr", maxSeconds: 2, server: { url: `${speech.url}/`, model: "voxtral-small-24B" } } },
      { env: { XDG_CONFIG_HOME: configHome, PI_OUTPOST_VOICE_API_KEY: `${KEY}\n` } },
    );
    client = connect(server.wsUrl());
  });
  afterEach(() => speech.behave(undefined));
  after(async () => {
    client?.close();
    await server?.stop();
    await speech?.stop();
    await rm(configHome, { recursive: true, force: true, maxRetries: 5 });
  });

  /** What the user reads when the speech server answers so. */
  async function refusal(behaviour) {
    speech.behave(behaviour);
    const res = await post(server, samples(5));
    assert.equal(res.status, 500);
    return (await res.json()).message;
  }

  // openlore: scenario=TheHostIsNamed spec=voice-dictation
  test("TheHostIsNamed: the interface is told the host, without the path or the key", async () => {
    assert.deepEqual((await client.waitFor("hello")).voice, { available: true, maxSeconds: 2, server: speech.host });
  });

  // openlore: scenario=TheSpeechServerTranscribes spec=voice-dictation
  test("TheSpeechServerTranscribes: it receives a WAV, the model and the language, and its text comes back", async () => {
    const pcm = samples(7);
    const res = await post(server, pcm);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { text: "heard 7 in 1600 samples, fr, by voxtral-small-24B" });
    const seen = speech.requests.at(-1);
    assert.deepEqual([seen.method, seen.url, seen.name], ["POST", "/v1/audio/transcriptions", "dictation.wav"]);
    const { wav } = seen;
    assert.equal(wav.toString("latin1", 0, 4) + wav.toString("latin1", 8, 16), "RIFFWAVEfmt ");
    // PCM, mono, 16 kHz, 32 kB a second, 2 bytes a sample, 16 bits; and both sizes.
    assert.deepEqual([wav.readUInt16LE(20), wav.readUInt16LE(22), wav.readUInt32LE(24), wav.readUInt32LE(28), wav.readUInt16LE(32), wav.readUInt16LE(34)], [1, 1, 16_000, 32_000, 2, 16]);
    assert.deepEqual([wav.readUInt32LE(4), wav.readUInt32LE(40)], [wav.length - 8, pcm.length]);
    assert.deepEqual(wav.subarray(44), pcm);
  });

  // openlore: scenario=ARequestWithoutTheToken spec=voice-dictation
  // openlore: scenario=AForeignOrigin spec=voice-dictation
  // openlore: scenario=ARecordingTooLong spec=voice-dictation
  test("ARequestWithoutTheToken, AForeignOrigin, ARecordingTooLong: refused, and the speech server is sent nothing", async () => {
    const before = speech.requests.length;
    assert.equal((await post(server, samples(8), { headers: { Authorization: "Bearer wrong" } })).status, 401);
    assert.equal((await post(server, samples(8), { headers: { Origin: "https://elsewhere.example" } })).status, 403);
    assert.equal((await post(server, samples(8, 2.1))).status, 413);
    assert.equal(speech.requests.length, before);
  });

  // openlore: scenario=TheRecordingLeavesNoFile spec=voice-dictation
  test("TheRecordingLeavesNoFile: nothing on disk while the speech server works or after, nor the text in the log", async () => {
    const pcm = Buffer.alloc(32_000, Buffer.from([0x5a, 0x21, 0x7e, 0x33]));
    const holding = async () => {
      const found = [];
      for (const dir of [server.root, configHome]) {
        for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
          const file = path.join(entry.parentPath, entry.name);
          if (entry.isFile() && (await readFile(file).catch(() => Buffer.alloc(0))).includes(pcm.subarray(0, 64))) found.push(file);
        }
      }
      return found;
    };
    let finish;
    speech.behave((_req, res) => (finish = () => res.end(JSON.stringify({ text: "words nobody may log" }))));
    const sent = post(server, pcm);
    await until(() => finish, "the recording to arrive");
    assert.deepEqual(await holding(), []);
    finish();
    assert.deepEqual(await (await sent).json(), { text: "words nobody may log" });
    assert.deepEqual(await holding(), []);
    assert.ok(!server.log().includes("words nobody may log"));
  });

  // openlore: scenario=TheKeyGoesToTheSpeechServerOnly spec=voice-dictation
  test("TheKeyGoesToTheSpeechServerOnly: sent, and repeated neither to the browser nor in the log", async () => {
    for (const status of [400, 401, 403, 404, 500]) {
      const said = await refusal((req, res) => answer(status, { error: { message: `cannot do it with ${req.headers.authorization}` } })(req, res));
      assert.equal(speech.requests.at(-1).headers.authorization, `Bearer ${KEY}`);
      assert.ok(!said.includes(KEY), said);
    }
    await until(() => server.log().includes("answered 500"), "the failure to be logged");
    assert.ok(!server.log().includes(KEY), "the log holds the key");
    assert.ok(!JSON.stringify(client.messages ?? (await client.waitFor("hello"))).includes(KEY));
  });

  // openlore: scenario=TheKeyOrTheModelIsRefused spec=voice-dictation
  test("TheKeyOrTheModelIsRefused: each has its own message", async () => {
    for (const status of [401, 403]) assert.match(await refusal(answer(status, "no")), /refused the key in PI_OUTPOST_VOICE_API_KEY/);
    const unknown = await refusal(answer(404, { error: { message: "The model `voxtral-small-24B` does not exist." } }));
    assert.match(unknown, /no model "voxtral-small-24B".*404.*does not exist/);
    assert.doesNotMatch(unknown, /API_KEY/);
    assert.match(await refusal(answer(415, { message: "Unsupported\n audio" })), /answered 415: Unsupported audio$/);
  });

  // openlore: scenario=AnAnswerThatIsNoTranscript spec=voice-dictation
  test("AnAnswerThatIsNoTranscript: a page, another JSON or an endless text is refused", async () => {
    const wrong = [answer(200, "<html>Sign in</html>", { "content-type": "text/html" }), answer(200, { text: 3 }), answer(200, "null"), answer(200, { text: "a".repeat(300_000) })];
    for (const behaviour of wrong) assert.match(await refusal(behaviour), /is not a transcript/);
    // Never ended: given up at the limit, not at the end.
    let left = false;
    const endless = (_req, res) => {
      res.on("close", () => (left = true));
      const more = () => res.writableEnded || res.destroyed || (res.write("a".repeat(64 * 1024)), setTimeout(more, 1));
      more();
    };
    assert.match(await refusal(endless), /is not a transcript/);
    await until(() => left, "the endless answer to be dropped");
  });

  // openlore: scenario=ARedirectIsNotFollowed spec=voice-dictation
  test("ARedirectIsNotFollowed: the other host receives nothing", async () => {
    const other = await startSpeechServer();
    try {
      for (const status of [302, 307, 308]) assert.match(await refusal(answer(status, "", { location: `${other.url}/audio/transcriptions` })), /redirects to another address/);
      assert.deepEqual(other.requests, []);
    } finally {
      await other.stop();
    }
  });

  // openlore: scenario=ACancelReachesTheSpeechServer spec=voice-dictation
  test("ACancelReachesTheSpeechServer: its request is closed, and the next recording is answered", async () => {
    speech.behave(() => {});
    const controller = new AbortController();
    const before = speech.requests.length;
    const cancelled = assert.rejects(post(server, samples(9), { signal: controller.signal }), { name: "AbortError" });
    await until(() => speech.requests[before]?.wav, "the recording to arrive");
    controller.abort();
    await cancelled;
    await until(() => speech.requests[before].closed, "the speech server to be let go");
    speech.behave(undefined);
    assert.equal((await post(server, samples(10))).status, 200);
  });

  // openlore: scenario=TheSpeechServerIsUnreachable spec=voice-dictation
  test("TheSpeechServerIsUnreachable: the host is named, sessions go on, and it is tried again next time", async () => {
    const { port, host } = speech;
    await speech.stop();
    const res = await post(server, samples(11));
    assert.equal(res.status, 500);
    const { message } = await res.json();
    assert.ok(message.includes(`${host} could not be reached (ECONNREFUSED)`), message);
    assert.equal(client.closed(), null);
    speech = await startSpeechServer({ port });
    assert.equal((await (await post(server, samples(12))).json()).text, "heard 12 in 1600 samples, fr, by voxtral-small-24B");
  });
});

describe("settings of the speech server", () => {
  const servers = [];
  let configHome;
  before(async () => (configHome = await mkdtemp(path.join(tmpdir(), "pi-voice-settings-"))));
  after(async () => {
    for (const server of servers) await server.stop();
    await rm(configHome, { recursive: true, force: true, maxRetries: 5 });
  });
  const start = async (voice, env = {}) => {
    const server = await startServer(await makeWorkspace(), { voice }, { env: { XDG_CONFIG_HOME: configHome, PI_OUTPOST_VOICE_API_KEY: undefined, ...env } });
    servers.push(server);
    return server;
  };

  // openlore: scenario=AnotherModelIsServed spec=voice-dictation
  // openlore: scenario=AServerWithoutAKey spec=voice-dictation
  test("AnotherModelIsServed, AServerWithoutAKey: the new name is sent, and no Authorization header", async () => {
    const speech = await startSpeechServer();
    servers.push(speech);
    // As Compose passes a variable nobody set.
    const server = await start({ enabled: true, server: { url: speech.url, model: "whisper-next" } }, { PI_OUTPOST_VOICE_API_KEY: "" });
    assert.equal((await (await post(server, samples(3))).json()).text, "heard 3 in 1600 samples, any language, by whisper-next");
    assert.equal(speech.requests[0].headers.authorization, undefined);
    speech.behave(answer(401, ""));
    assert.match((await (await post(server, samples(3))).json()).message, /without a key: set PI_OUTPOST_VOICE_API_KEY/);
  });

  // openlore: scenario=AnInternalCertificate spec=voice-dictation
  test("AnInternalCertificate: the variable is named, nothing is sent; once trusted, it works", async () => {
    const cert = path.join(TLS, "test-cert.pem");
    const speech = await startSpeechServer({ tls: { key: await readFile(path.join(TLS, "test-key.pem")), cert: await readFile(cert) } });
    servers.push(speech);
    const voice = { enabled: true, server: { url: speech.url, model: "m" } };
    const refused = await post(await start(voice, { NODE_EXTRA_CA_CERTS: undefined }), samples(4));
    assert.match((await refused.json()).message, new RegExp(`${speech.host}.*NODE_EXTRA_CA_CERTS`));
    assert.deepEqual(speech.requests, []);
    assert.equal((await post(await start(voice, { NODE_EXTRA_CA_CERTS: cert }), samples(4))).status, 200);
  });

  // openlore: scenario=WithoutASpeechServerNothingLeaves spec=voice-dictation
  // The watch enters through NODE_OPTIONS, which an executable does not read.
  test("WithoutASpeechServerNothingLeaves: the server opens no connection for a recording, key or not", { skip: process.env.PI_OUTPOST_TEST_EXE !== undefined && "needs Node" }, async () => {
    await installFakeVoice(configHome);
    const log = path.join(configHome, "connections.log");
    const guard = path.join(configHome, "watch.mjs");
    await writeFile(
      guard,
      `import { appendFileSync } from "node:fs"; import net from "node:net";
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) { const to = [args[0]].flat()[0]; if (!to?.path) appendFileSync(${JSON.stringify(log)}, JSON.stringify([to?.host, to?.port]) + "\\n"); return connect.apply(this, args); };
appendFileSync(${JSON.stringify(log)}, "watching " + process.pid + "\\n");`,
    );
    const server = await start({ enabled: true }, { PI_OUTPOST_VOICE_API_KEY: KEY, NODE_OPTIONS: `--import=${pathToFileURL(guard).href}` });
    const connections = async () => (await readFile(log, "utf8")).split("\n").filter((line) => line.startsWith("["));
    assert.match(await readFile(log, "utf8"), /watching/);
    const before = await connections();
    assert.equal((await (await post(server, samples(6))).json()).text, "heard 6 in 1600 samples, any language");
    assert.deepEqual(await connections(), before);
    await server.stop();

    // The same watch does see a recording leave.
    const speech = await startSpeechServer();
    servers.push(speech);
    const sending = await start({ enabled: true, server: { url: speech.url, model: "m" } }, { NODE_OPTIONS: `--import=${pathToFileURL(guard).href}` });
    assert.equal((await post(sending, samples(6))).status, 200);
    assert.ok((await connections()).some((line) => line.includes(String(speech.port))));
  });

  // openlore: scenario=SettingsThatContradictEachOther spec=voice-dictation
  test("SettingsThatContradictEachOther: refused, naming the key at fault", async () => {
    const url = "https://ai.example.com/v1";
    const file = path.join(configHome, "config.json");
    const load = async (voice, env = {}) => {
      await writeFile(file, JSON.stringify({ voice }));
      const kept = process.env.PI_OUTPOST_VOICE_API_KEY;
      Object.assign(process.env, env);
      try {
        return (await loadConfig(configHome, { config: file })).voice;
      } finally {
        if (kept === undefined) delete process.env.PI_OUTPOST_VOICE_API_KEY;
        else process.env.PI_OUTPOST_VOICE_API_KEY = kept;
      }
    };
    assert.deepEqual((await load({ server: { url: `${url}//`, model: " m " } })).server, { url, model: "m" });
    for (const [voice, named] of [
      [{ model: "a.gguf", server: { url, model: "m" } }, /"voice\.model" and "voice\.server"/],
      [{ server: { model: "m" } }, /voice\.server\.url/],
      [{ server: { url } }, /voice\.server\.model/],
      [{ server: { url, model: " " } }, /voice\.server\.model/],
      [{ server: "https://ai.example.com" }, /voice\.server/],
      [{ server: { url: "ftp://ai.example.com", model: "m" } }, /voice\.server\.url/],
      [{ server: { url: "ai.example.com/v1", model: "m" } }, /voice\.server\.url/],
      [{ server: { url, model: "m", apiKey: KEY } }, /voice\.server\.apiKey.*PI_OUTPOST_VOICE_API_KEY/],
    ])
      await assert.rejects(load(voice), (error) => named.test(error.message) && !error.message.includes(KEY), JSON.stringify(voice));
    await assert.rejects(load({ server: { url: `https://me:${KEY}@ai.example.com/v1`, model: "m" } }), (error) => /voice\.server\.url/.test(error.message) && !error.message.includes(KEY));
    await assert.rejects(load({ server: { url, model: "m" } }, { PI_OUTPOST_VOICE_API_KEY: `${KEY} é` }), (error) => /PI_OUTPOST_VOICE_API_KEY/.test(error.message) && !error.message.includes(KEY));
    // And the program itself does not start.
    await assert.rejects(start({ enabled: true, model: "a.gguf", server: { url, model: "m" } }), /server exited[^]*"voice\.model" and "voice\.server"/);
  });

  // openlore: scenario=TheExecutableDictatesThroughTheServer spec=voice-dictation
  test("TheExecutableDictatesThroughTheServer: the engine on this machine is not looked for", () => {
    const never = () => assert.fail("the engine is not looked for");
    const voice = { enabled: true, maxSeconds: 5 };
    assert.deepEqual(voiceStatus({ ...voice, server: { url: "https://ai.example.com:8443/v1", model: "m" } }, never), { available: true, maxSeconds: 5, server: "ai.example.com:8443" });
    assert.equal(voiceStatus({ ...voice, enabled: false, server: { url: "https://ai.example.com/v1", model: "m" } }, never), undefined);
  });
});

describe("the request itself", () => {
  let speech;
  before(async () => (speech = await startSpeechServer()));
  after(() => speech.stop());

  // openlore: scenario=TheSpeechServerNeverAnswers spec=voice-dictation
  test("TheSpeechServerNeverAnswers: given up at the limit, before or in the middle of an answer", async () => {
    const client = new SpeechServer({ url: speech.url, model: "m", timeLimitMs: 300 });
    for (const behaviour of [() => {}, (_req, res) => void res.writeHead(200).write('{"text":')]) {
      speech.behave(behaviour);
      await assert.rejects(client.transcribe(samples(1)), /did not answer in 0 seconds/);
      await until(() => speech.requests.at(-1).closed, "the request to be closed");
    }
  });

  test("eight at a time; one more is told to wait, and a place is given back whatever the outcome", async () => {
    const waiting = [];
    speech.behave((_req, res) => waiting.push(res));
    const client = new SpeechServer({ url: speech.url, model: "m" });
    const sent = Array.from({ length: 8 }, () => client.transcribe(samples(1)));
    await until(() => waiting.length === 8, "eight at once");
    await assert.rejects(client.transcribe(samples(1)), VoiceBusyError);
    const outcomes = Promise.allSettled(sent);
    waiting.forEach((res, index) => (index % 2 ? res.writeHead(500).end() : res.end('{"text":"ok"}')));
    assert.equal((await outcomes).filter((outcome) => outcome.status === "fulfilled").length, 4);
    speech.behave(undefined);
    assert.match(await client.transcribe(samples(2)), /^heard 2 /);
  });
});
