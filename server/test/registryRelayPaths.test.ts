/**
 * The registry relay's other paths: compressed indexes, a HEAD, a path that tries to leave the
 * registry, a registry that cannot be reached, and a registry behind the company's proxy.
 */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createServer, request, type IncomingHttpHeaders, type Server } from "node:http";
import type { Duplex } from "node:stream";
import { after, before, describe, test } from "node:test";
import { brotliCompressSync, deflateSync, gzipSync } from "node:zlib";
import { registryOrigin, startRegistryRelay, type RegistryRelay } from "../src/registryRelay.ts";

function get(url: string, method = "GET"): Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer }> {
  const target = new URL(url);
  return new Promise((resolve, reject) => {
    const sent = request({ host: target.hostname, port: target.port, method, path: `${target.pathname}${target.search}` }, (reply) => {
      const chunks: Buffer[] = [];
      reply.on("data", (chunk: Buffer) => chunks.push(chunk));
      reply.on("end", () => resolve({ status: reply.statusCode ?? 0, headers: reply.headers, body: Buffer.concat(chunks) }));
    });
    sent.on("error", reject);
    sent.end();
  });
}

test("a registry's origin is normalised, and what is no http(s) URL has none", () => {
  assert.equal(registryOrigin("HTTPS://Nexus.Corp.Example:443/repository/pypi/"), "https://nexus.corp.example");
  assert.equal(registryOrigin("http://nexus.corp.example:8081/x"), "http://nexus.corp.example:8081");
  assert.equal(registryOrigin("ftp://nexus.corp.example/"), undefined);
  assert.equal(registryOrigin("not a url"), undefined);
});

describe("what the relay passes on", () => {
  let registry: Server;
  let origin: string;
  let relay: RegistryRelay;
  let base: string;

  before(async () => {
    registry = createServer((req, res) => {
      const index = Buffer.from(`<a href="${origin}/packages/six.whl">six</a>`);
      if (req.url === "/gzip/") return void res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }).end(gzipSync(index));
      if (req.url === "/br/") return void res.writeHead(200, { "content-type": "text/html", "content-encoding": "br" }).end(brotliCompressSync(index));
      if (req.url === "/deflate/") return void res.writeHead(200, { "content-type": "text/html", "content-encoding": "deflate" }).end(deflateSync(index));
      if (req.url === "/broken/") return void res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" }).end(Buffer.from("not gzip at all"));
      if (req.url === "/packed.tgz") return void res.writeHead(200, { "content-type": "application/octet-stream", "content-encoding": "gzip" }).end(gzipSync(Buffer.from("tar")));
      if (req.url === "/six.whl") return void res.writeHead(200, { "content-type": "application/octet-stream", "content-length": "4" }).end(Buffer.from([0, 1, 2, 3]));
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => registry.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(registry.address() as { port: number }).port}`;
    relay = await startRegistryRelay();
    base = relay.register(origin, "Bearer token", "loopback");
  });
  after(async () => {
    await relay?.close();
    await new Promise((resolve) => registry.close(resolve));
  });

  test("an index sent compressed, in any of the three encodings, comes back decompressed with its links rewritten", async () => {
    for (const encoding of ["gzip", "br", "deflate"]) {
      const answer = await get(`${base}${encoding}/`);
      assert.equal(answer.status, 200, encoding);
      assert.equal(answer.body.toString(), `<a href="${base}packages/six.whl">six</a>`, encoding);
      assert.equal(answer.headers["content-encoding"], undefined, `${encoding}: sent as plain text`);
    }
  });

  test("an index that cannot be decompressed is a 502 that says so", async () => {
    const answer = await get(`${base}broken/`);
    assert.equal(answer.status, 502);
    assert.match(answer.body.toString(), /sent an answer that could not be read/);
  });

  test("a package passes as it came: its encoding kept, its length kept when it has one; a HEAD gets the headers alone", async () => {
    const packed = await get(`${base}packed.tgz`);
    assert.equal(packed.headers["content-encoding"], "gzip");
    const plain = await get(`${base}six.whl`);
    assert.equal(plain.headers["content-length"], "4");
    assert.deepEqual([...plain.body], [0, 1, 2, 3]);
    const head = await get(`${base}six.whl`, "HEAD");
    assert.equal(head.status, 200);
    assert.equal(head.body.length, 0);
  });

  test("a path naming another host is refused; a registry that cannot be reached is a 502 naming it", async () => {
    const outside = await get(`${base}https://evil.example/steal`);
    assert.equal(outside.status, 400);
    assert.match(outside.body.toString(), /a path outside the registry/);
    const gone = relay.register("http://127.0.0.1:1", "Bearer token", "loopback");
    const unreachable = await get(`${gone}simple/`);
    assert.equal(unreachable.status, 502);
    assert.match(unreachable.body.toString(), /^\[pi-outpost\] the registry http:\/\/127\.0\.0\.1:1 could not be reached: connect ECONNREFUSED/);
  });
});

describe("a registry behind the company's proxy", () => {
  /** An upstream that records what it is asked and fails, as an unreachable registry would. */
  function recordingUpstream() {
    const asked: Array<Record<string, unknown>> = [];
    const upstream = ((options: Record<string, unknown>) => {
      asked.push(options);
      const sent = new EventEmitter() as EventEmitter & { end(): void };
      sent.end = () => queueMicrotask(() => sent.emit("error", new Error("stub upstream")));
      return sent;
    }) as never;
    return { asked, upstream };
  }

  test("HTTPS goes through the proxy the server's environment names, unless NO_PROXY spares the host", async () => {
    const cases: Array<[NodeJS.ProcessEnv, boolean]> = [
      [{ HTTPS_PROXY: "http://proxy.corp.example:3128" }, true],
      [{ https_proxy: "proxy.corp.example:3128" }, true],
      [{ ALL_PROXY: "http://proxy.corp.example:3128", NO_PROXY: ".corp.example" }, false],
      [{ all_proxy: "http://proxy.corp.example:3128", no_proxy: "nexus.corp.example" }, false],
      [{ HTTPS_PROXY: "http://proxy.corp.example:3128", NO_PROXY: "*" }, false],
      [{}, false],
    ];
    for (const [serverEnv, proxied] of cases) {
      const { asked, upstream } = recordingUpstream();
      const relay = await startRegistryRelay({ serverEnv, upstream });
      try {
        const base = relay.register("https://nexus.corp.example", "Bearer token", "loopback");
        const answer = await get(`${base}simple/`);
        assert.equal(answer.status, 502);
        assert.equal(asked[0].hostname, "nexus.corp.example");
        assert.equal(asked[0].port, 443);
        assert.ok(Array.isArray(asked[0].ca) && (asked[0].ca as unknown[]).length > 0, "the machine's authorities are trusted too");
        assert.equal(typeof asked[0].createConnection === "function", proxied, JSON.stringify(serverEnv));
      } finally {
        await relay.close();
      }
    }
  });

  test("the tunnel sends the proxy its account and reports a refused CONNECT with the proxy's answer", async () => {
    const connects: IncomingHttpHeaders[] = [];
    const proxy = createServer();
    proxy.on("connect", (req, socket: Duplex) => {
      connects.push(req.headers);
      socket.end("HTTP/1.1 407 Proxy Authentication Required\r\n\r\n");
    });
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    const port = (proxy.address() as { port: number }).port;
    const { asked, upstream } = recordingUpstream();
    const relay = await startRegistryRelay({ serverEnv: { HTTPS_PROXY: `http://alice:s%3Acret@127.0.0.1:${port}` }, upstream });
    try {
      await get(`${relay.register("https://nexus.corp.example:8443", "Bearer token", "loopback")}simple/`);
      const connect = asked[0].createConnection as (options: unknown, ready: (error: Error | null) => void) => undefined;
      const error = await new Promise<Error | null>((resolve) => connect({}, resolve));
      assert.match(String(error?.message), new RegExp(`the company proxy 127\\.0\\.0\\.1:${port} answered 407 to CONNECT nexus\\.corp\\.example:8443`));
      assert.equal(connects[0].host, "nexus.corp.example:8443");
      assert.equal(connects[0]["proxy-authorization"], `Basic ${Buffer.from("alice:s:cret").toString("base64")}`);
    } finally {
      await relay.close();
      await new Promise((resolve) => proxy.close(resolve));
    }
  });

  test("a proxy that cannot be reached is the tunnel's error", async () => {
    const { asked, upstream } = recordingUpstream();
    const relay = await startRegistryRelay({ serverEnv: { HTTPS_PROXY: "http://127.0.0.1:1" }, upstream });
    try {
      await get(`${relay.register("https://nexus.corp.example", "Bearer token", "loopback")}simple/`);
      const connect = asked[0].createConnection as (options: unknown, ready: (error: Error | null) => void) => undefined;
      const error = await new Promise<Error | null>((resolve) => connect({}, resolve));
      assert.match(String(error?.message), /ECONNREFUSED/);
    } finally {
      await relay.close();
    }
  });
});
