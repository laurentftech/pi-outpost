/**
 * Answers from the other side of the server's two relays — the egress proxy and the registry relay —
 * that Node reads and then refuses to write, or never reports as an answer. Relayed unchecked, the
 * first kind threw outside any caller and stopped the server; the second left the command waiting.
 */
import assert from "node:assert/strict";
import { request } from "node:http";
import { connect, createServer, type Server, type Socket } from "node:net";
import { after, before, describe, test } from "node:test";
import { parentProxiesFrom, startEgressProxy } from "../src/egressProxy.ts";
import { RELAY_HOST, registryRelay, startRegistryRelay } from "../src/registryRelay.ts";

const ANSWERS: Record<string, { bytes: string; status: number | "cut" }> = {
  "status 000": { bytes: "HTTP/1.1 000 Zero\r\nContent-Length: 0\r\n\r\n", status: 502 },
  "status 099": { bytes: "HTTP/1.1 099 Low\r\nContent-Length: 0\r\n\r\n", status: 502 },
  "a control character in the status text": { bytes: "HTTP/1.1 200 a\u0001b\r\nContent-Length: 0\r\n\r\n", status: 502 },
  "a protocol switch nobody asked for": { bytes: "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n", status: 502 },
  "a package cut in its middle": { bytes: "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: 1000\r\n\r\npart", status: "cut" },
  "an index cut in its middle": { bytes: "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 1000\r\n\r\npart", status: "cut" },
};

/** One request: the status of a whole answer, or that it was cut, or never came. */
function outcome(port: number, path: string, method = "GET"): Promise<number | string> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve("nothing after 5 s"), 5000);
    const done = (value: number | string) => {
      clearTimeout(timer);
      resolve(value);
      sent.destroy();
    };
    const sent = request({ host: "127.0.0.1", port, path, method, agent: false }, (res) => {
      res.on("end", () => done(res.statusCode ?? 0));
      res.on("error", () => done("cut"));
      res.resume();
    });
    sent.on("error", () => done("cut"));
    sent.end();
  });
}

describe("an answer the server cannot relay as it came", () => {
  let far: Server;
  let port: number;
  let bytes = "";
  const sockets = new Set<Socket>();
  before(async () => {
    far = createServer((socket) => {
      sockets.add(socket);
      socket.on("error", () => {});
      socket.on("close", () => sockets.delete(socket));
      socket.once("data", () => socket.write(Buffer.from(bytes, "latin1"), () => setTimeout(() => socket.destroy(), 50)));
    });
    await new Promise<void>((resolve) => far.listen(0, "127.0.0.1", resolve));
    port = (far.address() as { port: number }).port;
  });
  after(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => far.close(resolve));
  });

  // openlore: scenario=AnAnswerThatCannotBeRelayedStopsNothing spec=sandbox-runner-bash
  for (const [name, answer] of Object.entries(ANSWERS)) {
    test(`${name}: answered for the command alone, by the egress proxy and by the registry relay`, async () => {
      bytes = answer.bytes;
      // An exception thrown in a relay's callback reaches no test: node:test fails the file on it.
      const direct = await startEgressProxy({ allowedHosts: ["127.0.0.1"], onRefused: () => {} });
      const chained = await startEgressProxy({ allowedHosts: ["far.example"], onRefused: () => {}, parent: parentProxiesFrom({ HTTP_PROXY: `http://127.0.0.1:${port}` }) });
      const relay = await startRegistryRelay();
      try {
        const proxyPort = (proxy: { url: string }) => Number(new URL(proxy.url).port);
        const registry = new URL(relay.register(`http://127.0.0.1:${port}`, "Basic eA==", "loopback"));
        const git = new URL(relay.registerGit(`http://127.0.0.1:${port}`, "Basic eA==", "loopback", { key: "k", askPush: async () => false }));
        const seen = {
          direct: await outcome(proxyPort(direct), `http://127.0.0.1:${port}/`),
          chained: await outcome(proxyPort(chained), "http://far.example/"),
          registry: await outcome(Number(registry.port), `${registry.pathname}simple/`),
          git: await outcome(Number(git.port), `${git.pathname}a/b.git/info/refs?service=git-upload-pack`),
        };
        assert.deepEqual(seen, { direct: answer.status, chained: answer.status, registry: answer.status, git: answer.status });
        if (answer.status !== "cut") assert.equal(await outcome(Number(registry.port), `${registry.pathname}simple/`, "HEAD"), answer.status, "HEAD");
      } finally {
        await Promise.all([direct.close(), chained.close(), relay.close()]);
      }
    });
  }
});

describe("a request the relays cannot read", () => {
  /** The status of a request sent byte for byte: a client library would refuse to send these. */
  function rawStatus(port: number, target: string): Promise<string> {
    return new Promise((resolve) => {
      const socket = connect(port, "127.0.0.1", () => socket.write(`GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
      const timer = setTimeout(() => (socket.destroy(), resolve("nothing after 5 s")), 5000);
      let data = "";
      socket.on("data", (chunk) => (data += chunk.toString("latin1")));
      socket.on("error", () => {});
      socket.on("close", () => (clearTimeout(timer), resolve(/^HTTP\/1\.1 (\d{3})/.exec(data)?.[1] ?? "closed")));
    });
  }

  // openlore: scenario=ARequestThatCannotBeReadStopsNothing spec=sandbox-runner-bash
  for (const kind of ["registry", "git"] as const) {
    test(`a path that is no URL, sent to the ${kind} relay by the command itself, directly or through the egress proxy: 400`, async () => {
      const relay = await startRegistryRelay();
      try {
        const base = new URL(kind === "git" ? relay.registerGit("http://127.0.0.1:9", "Basic eA==", "loopback", { key: "k", askPush: async () => false }) : relay.register("http://127.0.0.1:9", "Basic eA==", "loopback"));
        for (const path of ["http://[", "http://a:99999/", "http://%zz/", "\\\\["]) assert.equal(await rawStatus(Number(base.port), `${base.pathname}${path}`), "400", path);
      } finally {
        await relay.close();
      }
      const shared = await registryRelay();
      const proxy = await startEgressProxy({ allowedHosts: [], onRefused: () => {} });
      try {
        const through = kind === "git" ? shared.registerGit("http://127.0.0.1:9", "Basic eA==", "proxy", { key: "k", askPush: async () => false }) : shared.register("http://127.0.0.1:9", "Basic eA==", "proxy");
        assert.equal(new URL(through).hostname, RELAY_HOST);
        assert.equal(await rawStatus(Number(new URL(proxy.url).port), `${through}http://a:99999/`), "400");
      } finally {
        await proxy.close();
      }
    });
  }

  test("a failure nobody foresaw ends that request alone", async () => {
    // Stands for any: the parent's lookup table throws while the proxy decides the route.
    const parent = { noProxy: [], ignored: [], get http(): never { throw new Error("unforeseen"); }, get https(): never { throw new Error("unforeseen"); } };
    const proxy = await startEgressProxy({ allowedHosts: ["far.example"], onRefused: () => {}, parent });
    const port = Number(new URL(proxy.url).port);
    try {
      assert.equal(await rawStatus(port, "http://far.example/"), "closed");
      assert.equal(
        await new Promise((resolve) => {
          const socket = connect(port, "127.0.0.1", () => socket.write("CONNECT far.example:443 HTTP/1.1\r\nHost: x\r\n\r\n"));
          socket.on("error", () => {});
          socket.on("data", () => resolve("answered"));
          socket.on("close", () => resolve("closed"));
          setTimeout(() => resolve("nothing after 5 s"), 5000).unref();
        }),
        "closed",
      );
      assert.equal(await rawStatus(port, "http://unlisted.example/"), "403", "and the proxy still serves");
    } finally {
      await proxy.close();
    }
  });
});
