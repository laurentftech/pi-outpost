/** The QR code `pi-outpost pair` draws — see pairCommand.ts. */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import jsQR from "jsqr";
import { helpText } from "../src/cli.ts";
import { pairingUrl, runPair, terminalQr } from "../src/pairCommand.ts";

// jsqr is a CommonJS bundle: under Node's ESM its function is the default's default.
const read = ((jsQR as unknown as { default?: typeof jsQR }).default ?? jsQR) as unknown as (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null;

test("the terminal's QR code reads back as the address and the code", () => {
  const url = pairingUrl("https://machine.example-tailnet.ts.net:8443", "ABCDE-12345");
  assert.equal(url, "https://machine.example-tailnet.ts.net:8443/#pair=ABCDE-12345");
  const lines = terminalQr(url).split("\n").map((line) => line.replace(/\u001b\[[\d;]*m/g, ""));
  const scale = 4;
  const margin = 2;
  const width = (lines[0]!.length + margin * 2) * scale;
  const height = (lines.length * 2 + margin * 2) * scale;
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  const paint = (row: number, column: number) => {
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < scale; dx++) {
        const at = (((row + margin) * scale + dy) * width + (column + margin) * scale + dx) * 4;
        pixels[at] = pixels[at + 1] = pixels[at + 2] = 0;
      }
    }
  };
  lines.forEach((line, index) =>
    [...line].forEach((character, column) => {
      if (character === "█" || character === "▀") paint(index * 2, column);
      if (character === "█" || character === "▄") paint(index * 2 + 1, column);
    }),
  );
  assert.equal(read(pixels, width, height)?.data, url);
});

test("HelpDocumentsPair", () => {
  assert.match(helpText(), /^ {2}pi-outpost pair /m);
});

/** Runs the command against a server that gives one fixed answer, and reports what it was asked. */
async function pairAgainst(status: number, body: string) {
  const asked: { method?: string; url?: string; authorization?: string }[] = [];
  const server = createServer((request, response) => {
    asked.push({ method: request.method, url: request.url, authorization: request.headers.authorization });
    response.writeHead(status, { "content-type": "application/json" }).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  let out = "";
  let err = "";
  try {
    const exit = await runPair({ url, token: "the-token", out: (text) => (out += text), err: (text) => (err += text) });
    return { asked, url, exit, out, err };
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test("pair presents the server's token and prints the code with the address to open", async () => {
  const address = "https://machine.example-tailnet.ts.net";
  const { asked, exit, out, err } = await pairAgainst(200, JSON.stringify({ code: "ABCDE-12345", address, expiresInMs: 120_000 }));
  assert.equal(exit, 0);
  assert.equal(err, "");
  assert.deepEqual(asked, [{ method: "POST", url: "/devices/code", authorization: "Bearer the-token" }]);
  assert.ok(out.startsWith(terminalQr(pairingUrl(address, "ABCDE-12345"))));
  assert.ok(out.includes(`open ${address} there and type ABCDE-12345`));
  assert.ok(out.includes("Works once, for 2 minutes."));
});

test("pair says where to share the server when it has no address for a phone", async () => {
  const { exit, out, err } = await pairAgainst(200, JSON.stringify({ code: "ABCDE-12345", expiresInMs: 120_000 }));
  assert.equal(exit, 1);
  assert.equal(out, "");
  assert.match(err, /no address a phone can reach yet[^]*Settings > Connect a phone/);
});

test("pair tells a refused token from a server that gives no code", async () => {
  const refused = await pairAgainst(401, "{}");
  assert.equal(refused.exit, 1);
  assert.match(refused.err, /does not accept this configuration's access token/);

  const explained = await pairAgainst(503, JSON.stringify({ message: "the device file cannot be read" }));
  assert.equal(explained.exit, 1);
  assert.match(explained.err, /gave no pairing code: the device file cannot be read\n/);

  const older = await pairAgainst(404, "<html>not found</html>");
  assert.equal(older.exit, 1);
  assert.match(older.err, /\(HTTP 404\)\. It may be an older version/);
});

test("pair says that no server answers, and how to name another one", async () => {
  const { url } = await pairAgainst(200, "{}");
  let err = "";
  assert.equal(await runPair({ url, token: "the-token", out: () => assert.fail("nothing to print"), err: (text) => (err += text) }), 1);
  assert.ok(err.includes(`No pi-outpost server answers at ${url}`));
  assert.match(err, /--config, --profile or --port/);
});
