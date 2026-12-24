/**
 * The PDF reread from its bytes: its object table, the page's paper for every format, and the
 * picture's pixels undone from their filters. A reader that is not ours opens it in the e2e.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import zlib from "node:zlib";
import { FORMAT_NAMES } from "../src/format.ts";
import { exportFileName } from "../src/office.ts";
import { posterPdf } from "../src/pdf.ts";

const PAPER: Record<string, [number, number]> = {
  "A4-portrait": [210, 297],
  "A4-landscape": [297, 210],
  "A3-portrait": [297, 420],
  "A3-landscape": [420, 297],
  "slide-16:9": [338.667, 190.5],
};

/** Noise beside flat areas, so that both row filters are used. */
function pixels(width: number, height: number) {
  const rgba = new Uint8Array(width * height * 4);
  let seed = 7;
  for (let i = 0; i < rgba.length; i += 4) {
    const flat = i < rgba.length / 2;
    for (let channel = 0; channel < 3; channel++) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      rgba[i + channel] = flat ? ((i / 4) % width) * 3 + channel : seed >> 16;
    }
    rgba[i + 3] = 255;
  }
  return { rgba, width, height };
}

/** Undoes PNG's Sub and Up filters, as a reader does. */
function unfiltered(rows: Buffer, width: number, height: number): Uint8Array {
  const stride = width * 3;
  assert.equal(rows.length, (stride + 1) * height);
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = rows[y * (stride + 1)]!;
    assert.ok(filter === 1 || filter === 2, `filter ${filter}`);
    for (let i = 0; i < stride; i++) {
      const before = filter === 1 ? (i < 3 ? 0 : out[y * stride + i - 3]!) : y === 0 ? 0 : out[(y - 1) * stride + i]!;
      out[y * stride + i] = rows[y * (stride + 1) + 1 + i]! + before;
    }
  }
  return out;
}

// openlore: scenario=APdfPageIsThePaper spec=poster-documents
test("APdfPageIsThePaper: for every format, one page of its paper, the picture over all of it", async () => {
  for (const format of FORMAT_NAMES) {
    const text = Buffer.from(await posterPdf("Rules", format, pixels(8, 4))).toString("latin1");
    const [, width, height] = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(text)!;
    const [w, h] = PAPER[format]!;
    assert.ok(Math.abs((Number(width) * 25.4) / 72 - w) < 0.01 && Math.abs((Number(height) * 25.4) / 72 - h) < 0.01, `${format}: ${width} x ${height}`);
    assert.ok(text.includes(`q ${width} 0 0 ${height} 0 0 cm /Poster Do Q`), format);
    assert.equal(text.match(/\/Type \/Page /g)?.length, 1);
  }
});

test("the object table points at each object, and the picture comes back pixel for pixel", async () => {
  const source = pixels(37, 41);
  const file = Buffer.from(await posterPdf("Règles (1) \\ 🎉", "A4-portrait", source));
  const text = file.toString("latin1");
  assert.ok(text.startsWith("%PDF-1.4\n") && text.endsWith("%%EOF\n"));
  const table = Number(/startxref\n(\d+)\n/.exec(text)![1]);
  assert.equal(text.slice(table, table + 9), "xref\n0 7\n");
  const entries = [...text.slice(table).matchAll(/^(\d{10}) 00000 n $/gm)].map((entry) => Number(entry[1]));
  assert.equal(entries.length, 6);
  entries.forEach((at, index) => assert.ok(text.startsWith(`${index + 1} 0 obj\n`, at), `object ${index + 1}`));

  const picture = text.indexOf("/Subtype /Image");
  const length = Number(/\/Length (\d+)/.exec(text.slice(picture))![1]);
  const start = text.indexOf("stream\n", picture) + 7;
  assert.equal(text.slice(start + length, start + length + 10), "\nendstream");
  const got = unfiltered(zlib.inflateSync(file.subarray(start, start + length)), source.width, source.height);
  assert.deepEqual(got, source.rgba.filter((_, index) => index % 4 !== 3));

  const title = Buffer.from(/\/Title <FEFF([0-9A-F]+)>/.exec(text)![1]!, "hex").swap16().toString("utf16le");
  assert.equal(title, "Règles (1) \\ 🎉");
});

test("exportFileName names every kind after the poster", () => {
  assert.equal(exportFileName("Class: rules", "pdf"), "Class rules.pdf");
  assert.equal(exportFileName("Class: rules", "html"), "Class rules.html");
});
