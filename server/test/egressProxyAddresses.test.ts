/**
 * The egress proxy never trusts a name with an address: a listed name leading to this machine, its
 * loopback or a cloud's metadata service is refused, the address checked is the one dialed, and
 * every refusal says its cause, cleaned of what a command could hide in it.
 */
import assert from "node:assert/strict";
import { createServer, request, type Server } from "node:http";
import { connect } from "node:net";
import { networkInterfaces } from "node:os";
import { after, before, describe, test } from "node:test";
import { refusalNote } from "../src/confinedBash.ts";
import { cleanReason, normalAddress, refusedAddressClass, startEgressProxy, statusText, type EgressProxyOptions, type NetworkRefusal } from "../src/egressProxy.ts";

/** Sends a CONNECT for `target`; the proxy's status line and what came back through the tunnel. */
function tunnel(proxyPort: number, target: string, payload = ""): Promise<{ status: string; body: string }> {
  return new Promise((resolve, reject) => {
    const socket = connect(proxyPort, "127.0.0.1", () => socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
    let data = "";
    let sent = false;
    socket.on("data", (chunk) => {
      data += chunk.toString("latin1");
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

function viaProxy(proxyPort: number, target: string): Promise<{ code?: number; message?: string; text: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: proxyPort, path: target, headers: { host: new URL(target).host } }, (res) => {
      let text = "";
      res.on("data", (chunk) => (text += chunk));
      res.on("end", () => resolve({ code: res.statusCode, message: res.statusMessage, text }));
    });
    req.on("error", reject);
    req.end();
  });
}

/** Sends `bytes` as they are and returns all that comes back. */
function raw(proxyPort: number, bytes: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(proxyPort, "127.0.0.1", () => socket.write(bytes));
    let data = "";
    socket.on("data", (chunk) => (data += chunk.toString("latin1")));
    socket.on("error", reject);
    socket.on("close", () => resolve(data));
  });
}

const get = "GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n";

/** A server counting the connections it receives, on `host`. */
async function counted(host: string, port = 0): Promise<{ server: Server; port: number; connections: () => number }> {
  let connections = 0;
  const server = createServer((_req, res) => res.end(`from ${host}`));
  server.on("connection", () => connections++);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen({ port, host, ipv6Only: host.includes(":") }, () => resolve());
  });
  return { server, port: (server.address() as { port: number }).port, connections: () => connections };
}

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

/** A resolver answering from a table, counting what it is asked. */
function table(entries: Record<string, string[]>) {
  const asked: string[] = [];
  return { asked, lookup: async (host: string) => (asked.push(host), (entries[host] ?? []).map((address) => ({ address }))) };
}

describe("the classes of address a name may not lead to", () => {
  test("every refused class, IPv4-mapped IPv6 in all its spellings, and what stays reachable", () => {
    const none = new Set<string>();
    const cases: Record<string, string | undefined> = {
      "169.254.169.254": "cloud metadata",
      "100.100.100.200": "cloud metadata",
      "fd00:ec2::254": "cloud metadata",
      "0.0.0.0": "unspecified",
      "::": "unspecified",
      "127.0.0.1": "loopback",
      "127.8.9.10": "loopback",
      "::1": "loopback",
      "::ffff:127.0.0.1": "loopback",
      "0:0:0:0:0:ffff:7f00:1": "loopback",
      "[::ffff:7f00:1]": "loopback",
      "::ffff:169.254.169.254": "cloud metadata",
      // As the system's resolver reads them, though `isIP` does not.
      "2130706433": "loopback",
      "127.1": "loopback",
      "0x7f.0.0.1": "loopback",
      "0177.0.0.1": "loopback",
      "127.0.0.1.": "loopback",
      "0xa9fea9fe": "cloud metadata",
      // NAT64 leads to the IPv4 address it embeds.
      "64:ff9b::7f00:1": "loopback",
      "64:ff9b::a9fe:a9fe": "cloud metadata",
      "64:ff9b:1::7f00:1": "loopback",
      "64:ff9b::5db8:d70e": undefined,
      "169.254.1.1": "link-local",
      "fe80::1%en0": "link-local",
      "224.0.0.251": "multicast",
      "ff02::1": "multicast",
      "255.255.255.255": "broadcast",
      // openlore: scenario=APrivateAddressIsNotRefused spec=sandbox-runner-bash
      "10.1.2.3": undefined,
      "192.168.1.10": undefined,
      "172.16.0.1": undefined,
      "93.184.215.14": undefined,
      "2606:2800:21f:cb07:6820:80da:af6b:8b2c": undefined,
    };
    for (const [address, expected] of Object.entries(cases)) assert.equal(refusedAddressClass(address, none), expected, address);
    assert.equal(normalAddress("::FFFF:7F00:1"), "127.0.0.1");
    assert.equal(normalAddress("64:ff9b::5db8:d70e"), "64:ff9b::5db8:d70e", "dialed as it is: only its class is the embedded address's");
    for (const name of ["example.com", "abc.de", "1.example", "1.2.3.4.5", "x@127.0.0.1", ""]) assert.equal(normalAddress(name), undefined, name);
  });

  test("this machine's own addresses are refused, read from its interfaces", (t) => {
    const own = Object.values(networkInterfaces())
      .flat()
      .map((entry) => entry?.address)
      .find((address) => address !== undefined && refusedAddressClass(address, new Set()) === undefined);
    if (own === undefined) return t.skip("no interface address outside the refused classes here");
    assert.equal(refusedAddressClass(own), "this machine's own", own);
    assert.equal(refusedAddressClass(own, new Set()), undefined, "and only because it is this machine's");
  });
});

describe("a listed name leading to a refused address", () => {
  let v4: Awaited<ReturnType<typeof counted>>;
  before(async () => {
    v4 = await counted("127.0.0.1");
  });
  after(async () => {
    await new Promise((resolve) => v4.server.close(resolve));
  });

  // openlore: scenario=ANameResolvingToLoopbackIsRefused spec=sandbox-runner-bash
  test("localhost, listed by name, is refused over a tunnel and plain HTTP; the service on the loopback receives nothing", async () => {
    const before = v4.connections();
    await withProxy({ allowedHosts: ["localhost"] }, async (port, refusals) => {
      const { status } = await tunnel(port, `localhost:${v4.port}`, get);
      assert.equal(status, "HTTP/1.1 403 localhost leads only to a loopback address, which the sandbox never reaches by name");
      const plain = await viaProxy(port, `http://localhost:${v4.port}/`);
      assert.equal(plain.code, 403);
      assert.equal(plain.message, "localhost leads only to a loopback address, which the sandbox never reaches by name");
      assert.deepEqual(refusals.map((refusal) => [refusal.host, refusal.cause]), [["localhost", "address"], ["localhost", "address"]]);
      for (const refusal of refusals) assert.doesNotMatch(refusal.reason, /127\.0\.0\.1|::1/, "the class, not the address");
    });
    assert.equal(v4.connections(), before);
  });

  // openlore: scenario=AMetadataAddressIsRefused spec=sandbox-runner-bash
  test("a name resolving to the metadata service, or to an IPv4-mapped loopback, is refused with its class", async () => {
    const { lookup } = table({ "meta.example": ["169.254.169.254"], "mapped.example": ["::ffff:127.0.0.1"] });
    await withProxy({ allowedHosts: ["*.example"], lookup }, async (port, refusals) => {
      assert.equal((await tunnel(port, "meta.example:80")).status, "HTTP/1.1 403 meta.example leads only to a cloud metadata address, which the sandbox never reaches by name");
      assert.equal((await tunnel(port, "mapped.example:443")).status, "HTTP/1.1 403 mapped.example leads only to a loopback address, which the sandbox never reaches by name");
      assert.deepEqual(refusals.map((refusal) => refusal.cause), ["address", "address"]);
    });
  });

  test("an address literal the list does not name is refused for its class too, once a user allowed it", async () => {
    // A user's answer allows a name, never this machine: the check still applies.
    const { lookup } = table({ "granted.example": ["127.0.0.1"] });
    await withProxy({ allowedHosts: [], lookup, ask: async () => ({ allowed: true }) }, async (port, refusals) => {
      assert.equal((await tunnel(port, `granted.example:${v4.port}`, get)).status, "HTTP/1.1 403 granted.example leads only to a loopback address, which the sandbox never reaches by name");
      assert.deepEqual(refusals.map((refusal) => refusal.cause), ["address"]);
    });
  });

  // openlore: scenario=TheAddressThatPassedIsTheOneDialed spec=sandbox-runner-bash
  test("of a name's addresses the refused ones are dropped: the one that passed is dialed, and the name resolved once", async (t) => {
    let v6: Awaited<ReturnType<typeof counted>>;
    try {
      v6 = await counted("::1", v4.port);
    } catch (error) {
      return t.skip(`[::1] cannot listen on the same port here: ${(error as Error).message}`);
    }
    try {
      // Both listen on the same number so that dialing the wrong one would be seen, not refused.
      const resolver = table({ "both.example": ["::1", "127.0.0.1"] });
      // 127.0.0.1 is listed itself, so it passes; ::1 is loopback, and comes first.
      await withProxy({ allowedHosts: ["both.example", "127.0.0.1"], lookup: resolver.lookup }, async (port) => {
        const v4Before = v4.connections();
        const { body } = await tunnel(port, `both.example:${v4.port}`, get);
        assert.match(body, /from 127\.0\.0\.1/);
        assert.equal(v4.connections(), v4Before + 1);
      });
      assert.equal(v6.connections(), 0, "the refused address was never dialed");
      assert.deepEqual(resolver.asked, ["both.example"], "one lookup");
    } finally {
      await new Promise((resolve) => v6.server.close(resolve));
    }
  });

  // openlore: scenario=AListedAddressStaysReachable spec=sandbox-runner-bash
  test("an address the list names stays reachable, as itself and by a name leading to it", async () => {
    const { lookup } = table({ "alias.example": ["127.0.0.1"] });
    await withProxy({ allowedHosts: ["127.0.0.1", "alias.example"], lookup }, async (port) => {
      assert.match((await tunnel(port, `127.0.0.1:${v4.port}`, get)).body, /from 127\.0\.0\.1/);
      assert.match((await tunnel(port, `alias.example:${v4.port}`, get)).body, /from 127\.0\.0\.1/);
      assert.equal((await viaProxy(port, `http://alias.example:${v4.port}/`)).text, "from 127.0.0.1");
    });
  });

  // openlore: scenario=APrivateAddressIsNotRefused spec=sandbox-runner-bash
  // openlore: scenario=AnOpeningConnectionEndsWithTheProxy spec=sandbox-runner-bash
  test("a name leading to a private address is dialed, not refused", async () => {
    // 10.255.255.1 answers nothing here: the proxy is caught dialing it, which a refusal never does.
    const { lookup } = table({ "intranet.example": ["10.255.255.1"] });
    await withProxy({ allowedHosts: ["intranet.example"], lookup }, async (port, refusals) => {
      const socket = connect(port, "127.0.0.1", () => socket.write("CONNECT intranet.example:443 HTTP/1.1\r\nHost: x\r\n\r\n"));
      let data = "";
      socket.on("data", (chunk) => (data += chunk));
      socket.on("error", () => {});
      await new Promise((resolve) => setTimeout(resolve, 400));
      // Being dialed, or already found unreachable: a host that was never dialed is neither.
      assert.ok(process.getActiveResourcesInfo().includes("ConnectWrap") || data.startsWith("HTTP/1.1 502"), `never dialed: ${data}`);
      socket.destroy();
      assert.doesNotMatch(data, /^HTTP\/1\.1 403/, data);
      assert.deepEqual(refusals, []);
    });
    // Closing the proxy gives up a connection still being opened: left alone, it outlived the
    // command by the system's timeout, and kept this very process alive.
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.ok(!process.getActiveResourcesInfo().includes("ConnectWrap"), "no connection is left opening");
  });

  // openlore: scenario=ASilentAddressDoesNotHoldBackTheNext spec=sandbox-runner-bash
  test("an address that does not answer does not hold back the next one", async () => {
    const { lookup } = table({ "both.example": ["10.255.255.1", "127.0.0.1"] });
    await withProxy({ allowedHosts: ["both.example", "127.0.0.1"], lookup }, async (port) => {
      const answer = await Promise.race([
        tunnel(port, `both.example:${v4.port}`, get),
        new Promise<{ body: string }>((resolve) => setTimeout(() => resolve({ body: "nothing after 5 s" }), 5000).unref()),
      ]);
      assert.match(answer.body, /from 127\.0\.0\.1/);
    });
  });
});

// openlore: scenario=AHostileHostNameIsCleaned spec=sandbox-runner-bash
describe("a reason a command could write", () => {
  test("controls, invisible and bidi characters become a space, < and > go, 500 characters at most; ASCII in a status line", () => {
    const hostile = `evil\u202e\u200dmoc.<script>\u0007x${"a".repeat(600)}`;
    const cleaned = cleanReason(hostile);
    assert.ok(!/[\u202e\u200d\u0007<>]/.test(cleaned), JSON.stringify(cleaned));
    assert.equal(cleaned.length, 500);
    assert.ok(cleaned.startsWith("evil moc.script x"), cleaned.slice(0, 30));
    assert.equal(statusText("caf\u00e9\u00a0ok"), "caf??ok");
    // A surrogate pair is never cut in half.
    assert.ok(!/[\ud800-\udbff]$/.test(cleanReason(`${"a".repeat(499)}😀`)));
  });

  test("a host with < > and longer than 500 characters, and a user's answer hiding bidi controls: cleaned everywhere, and the proxy goes on serving", async () => {
    const long = `${Array.from({ length: 9 }, (_, i) => String.fromCharCode(97 + i).repeat(60)).join(".")}.com`;
    await withProxy({ allowedHosts: [] }, async (port, refusals, lines) => {
      const { status } = await tunnel(port, `${long}:443`);
      assert.match(status, /^HTTP\/1\.1 403 [\x20-\x7e]+$/);
      assert.ok(status.length <= "HTTP/1.1 403 ".length + 500);
      // Node's parser refuses `<` in a CONNECT target; the path of a plain request carries it.
      const plain = await raw(port, `GET /<script>${"z".repeat(600)} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
      assert.match(plain.split("\r\n")[0], /^HTTP\/1\.1 403 \/scriptz+$/);
      assert.ok(!/[<>]/.test(plain), plain.slice(0, 80));
      assert.equal(refusals.length, 2);
      for (const text of [...refusals.map((refusal) => refusal.reason), ...lines]) {
        assert.ok(!/[<>]/.test(text), text);
        assert.ok(text.length <= 500, String(text.length));
      }
      // A request the parser itself refuses (non-ASCII in the target) never reaches a reason, and breaks nothing.
      await new Promise<void>((resolve) => {
        const socket = connect(port, "127.0.0.1", () => socket.write(Buffer.from("CONNECT ev\u202eil.com:443 HTTP/1.1\r\nHost: x\r\n\r\n", "utf8")));
        socket.on("error", () => resolve());
        socket.on("close", () => resolve());
        socket.resume();
      });
      assert.equal((await tunnel(port, "next.example:443")).status, "HTTP/1.1 403 next.example is not in sandbox.allowedHosts");
    });
    await withProxy({ allowedHosts: [], ask: async () => ({ allowed: false, why: "refused\u202e by \u200dthe <b>user</b>\r\n[fake]" }) }, async (port, refusals, lines) => {
      assert.equal((await tunnel(port, "a.example:443")).status, "HTTP/1.1 403 refused  by  the buser/b [fake]");
      assert.deepEqual(refusals, [{ host: "a.example", cause: "denied", reason: "refused  by  the buser/b [fake]" }]);
      assert.ok(!lines.some((line) => /[\u202e\u200d\r\n<>]/.test(line)), lines.join("|"));
    });
  });
});

// openlore: scenario=EachCauseIsNamed spec=sandbox-runner-bash
describe("the note ending a command", () => {
  test("one line for the unlisted hosts, one per other cause, each saying the way through", async () => {
    const refusals: NetworkRefusal[] = [];
    await withProxy({ allowedHosts: ["localhost"] }, async (port, seen) => {
      await tunnel(port, "unlisted.example:443");
      await tunnel(port, "other.example:443");
      await tunnel(port, "localhost:443");
      await tunnel(port, "localhost:8080");
      refusals.push(...seen);
    });
    const note = refusalNote(refusals);
    assert.equal(
      note,
      [
        "[pi-outpost] network refused: unlisted.example, other.example — not in sandbox.allowedHosts. Ask the user to add them there if the command needs them.",
        "[pi-outpost] network refused: localhost leads only to a loopback address, which the sandbox never reaches by name. If the user means this machine's or a metadata address, they can list the address itself in sandbox.allowedHosts; a name is never enough.",
      ].join("\n"),
    );
  });

  test("the parent's refusals say the parent, and what to do", () => {
    const note = refusalNote([
      { host: "a.example", cause: "parent-auth", reason: "the parent proxy proxy.corp:3128 asked for credentials (407, NTLM) for a.example" },
      { host: "b.example", cause: "parent-unreachable", reason: "the parent proxy proxy.corp:3128 could not be reached for b.example: ECONNREFUSED" },
      { host: "c.example", cause: "parent-refused", reason: "the parent proxy proxy.corp:3128 refused c.example (403 Forbidden)" },
    ]);
    const lines = note.split("\n");
    assert.equal(lines.length, 3);
    assert.match(lines[0], /asked for credentials.*HTTPS_PROXY needs the proxy's user and password.*ask the user, do not retry\.$/);
    assert.match(lines[1], /could not be reached.*go out only through that proxy: tell the user, do not retry\.$/);
    assert.match(lines[2], /refused c\.example.*not pi-outpost's sandbox: tell the user\.$/);
    for (const line of lines) assert.doesNotMatch(line, /not in sandbox\.allowedHosts/);
  });
});
