/**
 * The egress proxy on a network that goes out through a proxy of its own: the server's
 * `HTTPS_PROXY` as the parent, `NO_PROXY` dialed directly, the parent's credentials kept in the
 * server, and the parent's refusals said as the parent's. A fake parent on the loopback stands in
 * for the corporate proxy; it sends every tunnel to one upstream, whatever host was asked.
 */
import assert from "node:assert/strict";
import { createServer, request, type IncomingMessage, type Server } from "node:http";
import { connect, createServer as createNetServer, type Socket } from "node:net";
import { after, before, describe, test } from "node:test";
import {
  noProxyMatches,
  parentProxiesFrom,
  startEgressProxy,
  type EgressProxyOptions,
  type NetworkRefusal,
  type ParentProxies,
} from "../src/egressProxy.ts";

/** Sends a CONNECT for `target` and returns the proxy's status line and what came back through the tunnel. */
function tunnel(proxyPort: number, target: string, payload: string): Promise<{ status: string; body: string }> {
  return new Promise((resolve, reject) => {
    const socket = connect(proxyPort, "127.0.0.1", () => socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
    let data = "";
    let sent = false;
    socket.on("data", (chunk) => {
      data += chunk.toString();
      if (!sent && data.startsWith("HTTP/1.1 200")) {
        sent = true;
        socket.write(payload);
      }
    });
    socket.on("error", reject);
    socket.on("close", () => {
      const [head, ...rest] = data.split("\r\n\r\n");
      resolve({ status: head.split("\r\n")[0], body: rest.join("\r\n\r\n") });
    });
  });
}

/** A plain HTTP request through the proxy, in absolute form, as curl sends one with HTTP_PROXY. */
function viaProxy(proxyPort: number, target: string): Promise<{ code?: number; message?: string; text: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: proxyPort, path: target, method: "GET", headers: { host: new URL(target).host } }, (res) => {
      let text = "";
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => resolve({ code: res.statusCode, message: res.statusMessage, text }));
    });
    req.on("error", reject);
    req.end();
  });
}

const get = "GET /through HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n";

interface FakeParent {
  port: number;
  /** What it was asked: `CONNECT host:port`, or `GET <absolute url>`. */
  asked: string[];
  /** The `Proxy-Authorization` of each request, as received. */
  authorizations: Array<string | undefined>;
  close(): Promise<void>;
}

/**
 * A parent proxy. `answer` decides each request: `undefined` relays it to the upstream, a number
 * answers that status (407 with a Basic challenge).
 */
async function fakeParent(upstreamPort: number, answer: (req: IncomingMessage) => number | undefined = () => undefined): Promise<FakeParent> {
  const asked: string[] = [];
  const authorizations: Array<string | undefined> = [];
  const sockets = new Set<Socket>();
  const statusLine = (code: number) => `HTTP/1.1 ${code} ${code === 407 ? "Proxy Authentication Required" : "Forbidden"}\r\n${code === 407 ? 'Proxy-Authenticate: Basic realm="corp"\r\n' : ""}Content-Length: 0\r\nConnection: close\r\n\r\n`;
  const server: Server = createServer((req, res) => {
    asked.push(`${req.method} ${req.url}`);
    authorizations.push(req.headers["proxy-authorization"]);
    const code = answer(req);
    if (code !== undefined) {
      res.writeHead(code, code === 407 ? { "proxy-authenticate": 'Basic realm="corp"' } : {}).end();
      return;
    }
    res.writeHead(200, { "content-type": "text/plain" }).end(`via-parent ${req.url}`);
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  server.on("connect", (req: IncomingMessage, client: Socket, head: Buffer) => {
    asked.push(`CONNECT ${req.url}`);
    authorizations.push(req.headers["proxy-authorization"]);
    const code = answer(req);
    if (code !== undefined) {
      client.end(statusLine(code));
      return;
    }
    const upstream = connect(upstreamPort, "127.0.0.1", () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length > 0) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    sockets.add(upstream);
    upstream.on("error", () => client.destroy());
    client.on("error", () => upstream.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as { port: number }).port,
    asked,
    authorizations,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}

describe("the server's proxy variables", () => {
  test("HTTPS_PROXY for tunnels and HTTP_PROXY for plain requests, lowercase first, each standing in for the other", () => {
    const both = parentProxiesFrom({ HTTPS_PROXY: "http://upper:1", https_proxy: "http://lower:2", HTTP_PROXY: "http://plain:3" });
    assert.equal(both.https?.label, "lower:2");
    assert.equal(both.http?.label, "plain:3");
    const one = parentProxiesFrom({ HTTP_PROXY: "proxy.corp:3128" });
    assert.equal(one.https?.label, "proxy.corp:3128", "an address without a scheme is http://, and the one variable serves both");
    assert.equal(one.http?.label, "proxy.corp:3128");
    assert.equal(parentProxiesFrom({ HTTPS_PROXY: "http://proxy.corp" }).https?.port, 80, "http's port, as the registry relay reads it");
    assert.equal(parentProxiesFrom({ HTTPS_PROXY: "http://proxy.corp:80" }).https?.label, "proxy.corp:80", "a port URL drops as the default is still the one written");
    const all = parentProxiesFrom({ ALL_PROXY: "http://all.corp:3128" });
    assert.deepEqual([all.https?.label, all.http?.label], ["all.corp:3128", "all.corp:3128"], "ALL_PROXY stands in for both");
    assert.equal(parentProxiesFrom({ HTTP_PROXY: "http://plain:3", ALL_PROXY: "http://all:4" }).https?.label, "plain:3", "and only when neither is set");
    assert.deepEqual(parentProxiesFrom({}), { noProxy: [], ignored: [] });
  });

  test("a proxy that is not http:// is not used, and named without its credentials", () => {
    const parents = parentProxiesFrom({ HTTPS_PROXY: "socks5://user:secret@socks.corp:1080", HTTP_PROXY: "https://tls.corp:8443" });
    assert.equal(parents.https, undefined);
    assert.equal(parents.http, undefined);
    assert.deepEqual(parents.ignored, ["socks5://socks.corp:1080", "https://tls.corp:8443"]);
    assert.ok(!JSON.stringify(parents).includes("secret"));
  });

  test("credentials become a Basic authorization, decoded, and never part of the label", () => {
    const parent = parentProxiesFrom({ HTTPS_PROXY: "http://do%40main%5Cme:p%40ss@proxy.corp:3128" }).https!;
    assert.equal(parent.label, "proxy.corp:3128");
    assert.equal(parent.authorization, `Basic ${Buffer.from("do@main\\me:p@ss").toString("base64")}`);
    const percent = parentProxiesFrom({ HTTPS_PROXY: "http://me:100%sure%40@proxy.corp:3128" }).https!;
    assert.equal(percent.authorization, `Basic ${Buffer.from("me:100%sure@").toString("base64")}`, "a % that encodes nothing is itself");
    // A password cut by an unencoded # would name part of itself as the proxy's address.
    const cut = parentProxiesFrom({ HTTPS_PROXY: "http://me:12#34@proxy.corp:3128" });
    assert.deepEqual([cut.https, cut.ignored], [undefined, ["an address that does not parse"]]);
  });

  test("NO_PROXY as curl reads it: a name and the names under it, a leading dot or *. alike, * for all, ports ignored", () => {
    const entries = parentProxiesFrom({ NO_PROXY: " .Corp.example, *.intra, localhost:8080, 10.1.2.3,[::1]:80 " }).noProxy;
    assert.deepEqual(entries, [".corp.example", "*.intra", "localhost:8080", "10.1.2.3", "[::1]:80"]);
    for (const host of ["corp.example", "git.corp.example", "a.intra", "localhost", "10.1.2.3", "::1", "[::1]"]) assert.ok(noProxyMatches(host, entries), host);
    for (const host of ["evilcorp.example", "intra.evil", "10.1.2.30", "github.com"]) assert.ok(!noProxyMatches(host, entries), host);
    assert.ok(noProxyMatches("anything.example", ["*"]));
  });
});

describe("a parent proxy", () => {
  let upstream: Server;
  let upstreamPort: number;
  /** What the target host received: the request line and its proxy headers. */
  const received: Array<{ line: string; proxyAuthorization?: string }> = [];
  before(async () => {
    upstream = createServer((req, res) => {
      received.push({ line: `${req.method} ${req.url}`, ...(req.headers["proxy-authorization"] ? { proxyAuthorization: String(req.headers["proxy-authorization"]) } : {}) });
      res.end("from-upstream");
    });
    await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    upstreamPort = (upstream.address() as { port: number }).port;
  });
  after(async () => {
    await new Promise((resolve) => upstream.close(resolve));
  });

  async function withProxy(options: EgressProxyOptions, run: (port: number, refusals: NetworkRefusal[], lines: string[]) => Promise<void>) {
    const lines: string[] = [];
    const refusals: NetworkRefusal[] = [];
    const proxy = await startEgressProxy({ onRefused: (line) => lines.push(line), ...options });
    proxy.watchRefusals((refusal) => refusals.push(refusal));
    try {
      await run(Number(new URL(proxy.url).port), refusals, lines);
    } finally {
      await proxy.close();
    }
  }

  const parentAt = (port: number, extra: Record<string, string> = {}): ParentProxies => parentProxiesFrom({ HTTPS_PROXY: `http://127.0.0.1:${port}`, ...extra });

  // openlore: scenario=AListedHostIsReachedThroughTheParent spec=sandbox-runner-bash
  test("a listed host is reached through the parent: a CONNECT for a tunnel, the absolute form for plain HTTP", async () => {
    const parent = await fakeParent(upstreamPort);
    try {
      await withProxy({ allowedHosts: ["registry.example"], parent: parentAt(parent.port) }, async (port) => {
        const { status, body } = await tunnel(port, "registry.example:443", get);
        assert.equal(status, "HTTP/1.1 200 Connection Established");
        assert.match(body, /from-upstream/, "the tunnel the parent opened carries the command's bytes");
        const plain = await viaProxy(port, "http://registry.example/index.json?x=1");
        assert.equal(plain.code, 200);
        assert.equal(plain.text, "via-parent http://registry.example/index.json?x=1");
      });
      assert.deepEqual(parent.asked, ["CONNECT registry.example:443", "GET http://registry.example/index.json?x=1"]);
    } finally {
      await parent.close();
    }
  });

  // openlore: scenario=TheParentsCredentialsStayInTheServer spec=sandbox-runner-bash
  test("the parent's credentials go to the parent alone: never to the target, a refusal, or the log", async () => {
    const parent = await fakeParent(upstreamPort);
    received.length = 0;
    try {
      const parents = parentProxiesFrom({ HTTPS_PROXY: `http://corp%5Cuser:s3cr%40t@127.0.0.1:${parent.port}` });
      await withProxy({ allowedHosts: ["registry.example"], parent: parents }, async (port, refusals, lines) => {
        assert.equal((await tunnel(port, "registry.example:443", get)).status, "HTTP/1.1 200 Connection Established");
        await viaProxy(port, "http://registry.example/plain");
        await tunnel(port, "unlisted.example:443", "");
        const expected = `Basic ${Buffer.from("corp\\user:s3cr@t").toString("base64")}`;
        assert.deepEqual(parent.authorizations, [expected, expected]);
        assert.deepEqual(received, [{ line: "GET /through" }], "the target saw the command's request, without Proxy-Authorization");
        const said = JSON.stringify({ refusals, lines });
        for (const secret of ["s3cr", "s3cr%40t", Buffer.from("corp\\user:s3cr@t").toString("base64")]) assert.ok(!said.includes(secret), said);
      });
    } finally {
      await parent.close();
    }
  });

  // openlore: scenario=AnUnlistedHostNeverReachesTheParent spec=sandbox-runner-bash
  test("an unlisted host is refused as before, and the parent never hears of it", async () => {
    const parent = await fakeParent(upstreamPort);
    try {
      await withProxy({ allowedHosts: ["registry.example"], parent: parentAt(parent.port) }, async (port, refusals) => {
        assert.equal((await tunnel(port, "elsewhere.example:443", "")).status, "HTTP/1.1 403 elsewhere.example is not in sandbox.allowedHosts");
        assert.equal((await viaProxy(port, "http://elsewhere.example/")).code, 403);
        assert.deepEqual(refusals.map((refusal) => refusal.cause), ["unlisted", "unlisted"]);
      });
      assert.deepEqual(parent.asked, []);
    } finally {
      await parent.close();
    }
  });

  // openlore: scenario=NoProxyHostsAreDialedDirectly spec=sandbox-runner-bash
  test("a host NO_PROXY names is dialed directly, and the parent receives nothing", async () => {
    const parent = await fakeParent(upstreamPort);
    received.length = 0;
    try {
      // By name: an address of this machine is dialed directly whatever NO_PROXY says.
      const lookup = async () => [{ address: "127.0.0.1" }];
      await withProxy({ allowedHosts: ["git.intra.example", "127.0.0.1"], lookup, parent: parentAt(parent.port, { NO_PROXY: ".intra.example" }) }, async (port) => {
        assert.match((await tunnel(port, `git.intra.example:${upstreamPort}`, get)).body, /from-upstream/);
        assert.equal((await viaProxy(port, `http://git.intra.example:${upstreamPort}/direct`)).text, "from-upstream");
      });
      assert.deepEqual(parent.asked, []);
      assert.deepEqual(received.map((entry) => entry.line), ["GET /through", "GET /direct"]);
    } finally {
      await parent.close();
    }
  });

  // openlore: scenario=AnAddressOfThisMachineIsNeverChained spec=sandbox-runner-bash
  test("an address that means something only from this machine never goes to the parent: dialed when listed, refused otherwise", async () => {
    const parent = await fakeParent(upstreamPort);
    received.length = 0;
    try {
      await withProxy({ allowedHosts: ["127.0.0.1"], parent: parentAt(parent.port) }, async (port) => {
        assert.match((await tunnel(port, `127.0.0.1:${upstreamPort}`, get)).body, /from-upstream/);
        assert.equal((await viaProxy(port, `http://127.0.0.1:${upstreamPort}/direct`)).text, "from-upstream");
      });
      await withProxy({ allowedHosts: ["localhost"], ask: async () => ({ allowed: true }), parent: parentAt(parent.port) }, async (port, refusals) => {
        for (const target of ["169.254.169.254:80", "[::1]:80", "localhost:80", "2130706433:80", "127.1:80", "0x7f.0.0.1:80", "127.0.0.1.:80"]) assert.match((await tunnel(port, target, "")).status, /^HTTP\/1\.1 403 .*never reaches by name$/, target);
        assert.equal((await viaProxy(port, "http://169.254.169.254/latest/meta-data")).code, 403);
        assert.deepEqual(refusals.map((refusal) => refusal.cause), Array(8).fill("address"));
      });
      assert.deepEqual(parent.asked, []);
    } finally {
      await parent.close();
    }
  });

  test("the parent is told one host: a command's own Host header never goes with another", async () => {
    const hosts: Array<string | undefined> = [];
    const parent = createServer((req, res) => (hosts.push(req.headers.host), res.end("ok")));
    await new Promise<void>((resolve) => parent.listen(0, "127.0.0.1", resolve));
    try {
      await withProxy({ allowedHosts: ["registry.example"], parent: parentAt((parent.address() as { port: number }).port) }, async (port) => {
        await new Promise<void>((resolve, reject) => {
          request({ host: "127.0.0.1", port, path: "http://registry.example:8080/x", headers: { host: "unlisted.example" } }, (res) => res.resume().on("end", resolve)).on("error", reject).end();
        });
      });
      assert.deepEqual(hosts, ["registry.example:8080"]);
    } finally {
      await new Promise((resolve) => parent.close(resolve));
    }
  });

  for (const [through, how] of [["directly", "reset"], ["directly", "closed"], ["through the parent", "reset"], ["through the parent", "closed"]] as const) {
    // openlore: scenario=ACutAnswerEndsTheCommands spec=sandbox-runner-bash
    test(`an answer cut in its middle, ${through}, its connection ${how}, ends the client's at once and nothing else`, async () => {
      const cutting = createNetServer((socket) => {
        socket.on("error", () => {});
        socket.once("data", () => socket.write("HTTP/1.1 200 OK\r\nContent-Length: 1000\r\n\r\npart", () => setTimeout(() => (how === "reset" ? socket.resetAndDestroy() : socket.destroy()), 50)));
      });
      await new Promise<void>((resolve) => cutting.listen(0, "127.0.0.1", resolve));
      const at = (cutting.address() as { port: number }).port;
      const direct = through === "directly";
      try {
        await withProxy({ allowedHosts: ["127.0.0.1", "registry.example"], ...(direct ? {} : { parent: parentAt(at) }) }, async (port, refusals) => {
          const outcome = await new Promise<string>((resolve) => {
            setTimeout(() => resolve("nothing after 5 s"), 5000).unref();
            const req = request({ host: "127.0.0.1", port, path: direct ? `http://127.0.0.1:${at}/` : "http://registry.example/", headers: { host: "x" } }, (res) => {
              res.on("error", () => resolve("cut"));
              res.on("end", () => resolve("complete"));
              res.resume();
            });
            req.on("error", () => resolve("request failed"));
            req.end();
          });
          assert.equal(outcome, "cut");
          assert.deepEqual(refusals, []);
        });
      } finally {
        await new Promise((resolve) => cutting.close(resolve));
      }
    });
  }

  test("a parent that closes without answering is said as unreachable, at once", async () => {
    const silent = createNetServer((socket) => socket.once("data", () => socket.end()));
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
    try {
      await withProxy({ allowedHosts: ["registry.example"], parent: parentAt((silent.address() as { port: number }).port) }, async (port, refusals) => {
        const answer = await Promise.race([
          tunnel(port, "registry.example:443", ""),
          new Promise<{ status: string }>((resolve) => setTimeout(() => resolve({ status: "nothing after 5 s" }), 5000).unref()),
        ]);
        assert.match(answer.status, /^HTTP\/1\.1 502 the parent proxy .* could not be reached for registry\.example: closed the connection without answering$/);
        assert.deepEqual(refusals.map((refusal) => refusal.cause), ["parent-unreachable"]);
      });
    } finally {
      await new Promise((resolve) => silent.close(resolve));
    }
  });

  // openlore: scenario=ACommandGoneIsNoRefusal spec=sandbox-runner-bash
  test("a command gone while the parent is asked is no refusal, and closes its connection to the parent", async () => {
    const held = new Set<Socket>();
    let asked!: () => void;
    const reached = new Promise<void>((resolve) => (asked = resolve));
    const mute = createNetServer((socket) => {
      held.add(socket);
      socket.on("error", () => {});
      socket.on("close", () => held.delete(socket));
      socket.once("data", () => asked());
    });
    await new Promise<void>((resolve) => mute.listen(0, "127.0.0.1", resolve));
    try {
      await withProxy({ allowedHosts: ["registry.example"], parent: parentAt((mute.address() as { port: number }).port) }, async (port, refusals) => {
        const req = request({ host: "127.0.0.1", port, path: "http://registry.example/slow", headers: { host: "registry.example" } });
        req.on("error", () => {});
        req.end();
        await reached;
        req.destroy();
        for (let i = 0; i < 40 && held.size > 0; i++) await new Promise((resolve) => setTimeout(resolve, 50));
        assert.equal(held.size, 0, "the connection to the parent is closed");
        assert.deepEqual(refusals, []);
      });
    } finally {
      for (const socket of held) socket.destroy();
      await new Promise((resolve) => mute.close(resolve));
    }
  });

  // openlore: scenario=AChainedConnectionIsLeftToTheParent spec=sandbox-runner-bash
  test("a chained connection is not resolved here: the parent is asked by name, even for a name that would lead to the loopback", async () => {
    const parent = await fakeParent(upstreamPort);
    const looked: string[] = [];
    try {
      const lookup = async (host: string) => (looked.push(host), [{ address: "127.0.0.1" }]);
      await withProxy({ allowedHosts: ["loopy.example"], parent: parentAt(parent.port), lookup }, async (port) => {
        assert.equal((await tunnel(port, "loopy.example:443", get)).status, "HTTP/1.1 200 Connection Established");
      });
      assert.deepEqual(looked, []);
      assert.deepEqual(parent.asked, ["CONNECT loopy.example:443"]);
    } finally {
      await parent.close();
    }
  });

  // openlore: scenario=TheParentsRefusalIsNotCalledAMissingEntry spec=sandbox-runner-bash
  test("a parent asking for credentials, refusing, or not there is said as the parent's, never as a missing list entry", async () => {
    const demanding = await fakeParent(upstreamPort, () => 407);
    const refusing = await fakeParent(upstreamPort, () => 403);
    const gone = await fakeParent(upstreamPort);
    const gonePort = gone.port;
    await gone.close();
    try {
      const credentials = parentProxiesFrom({ HTTPS_PROXY: `http://me:wrongpass@127.0.0.1:${demanding.port}` });
      await withProxy({ allowedHosts: ["registry.example"], parent: credentials }, async (port, refusals) => {
        const { status } = await tunnel(port, "registry.example:443", "");
        assert.equal(status, `HTTP/1.1 403 the parent proxy 127.0.0.1:${demanding.port} asked for credentials (407, Basic) for registry.example`);
        const plain = await viaProxy(port, "http://registry.example/");
        assert.equal(plain.code, 403);
        assert.deepEqual(refusals.map((refusal) => refusal.cause), ["parent-auth", "parent-auth"]);
        assert.ok(!JSON.stringify(refusals).includes("wrongpass"));
      });
      await withProxy({ allowedHosts: ["registry.example"], parent: parentAt(refusing.port) }, async (port, refusals) => {
        assert.equal((await tunnel(port, "registry.example:443", "")).status, `HTTP/1.1 403 the parent proxy 127.0.0.1:${refusing.port} refused registry.example (403 Forbidden)`);
        assert.deepEqual(refusals.map((refusal) => refusal.cause), ["parent-refused"]);
      });
      await withProxy({ allowedHosts: ["registry.example"], parent: parentAt(gonePort) }, async (port, refusals) => {
        assert.equal((await tunnel(port, "registry.example:443", "")).status, `HTTP/1.1 502 the parent proxy 127.0.0.1:${gonePort} could not be reached for registry.example: ECONNREFUSED`);
        assert.equal((await viaProxy(port, "http://registry.example/")).code, 502);
        assert.deepEqual(refusals.map((refusal) => refusal.cause), ["parent-unreachable", "parent-unreachable"]);
        for (const refusal of refusals) assert.doesNotMatch(refusal.reason, /allowedHosts/);
      });
    } finally {
      await Promise.all([demanding.close(), refusing.close()]);
    }
  });
});
