/** The QR code `pi-outpost pair` draws — see pairCommand.ts. */
import assert from "node:assert/strict";
import { test } from "node:test";
import jsQR from "jsqr";
import { helpText } from "../src/cli.ts";
import { pairingUrl, terminalQr } from "../src/pairCommand.ts";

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
