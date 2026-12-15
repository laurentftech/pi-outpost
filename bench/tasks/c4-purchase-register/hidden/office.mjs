// Just enough to look inside a Word or PowerPoint file.
import fs from "node:fs";
import zlib from "node:zlib";

/** The parts of an Office file, by name. */
export function parts(file) {
  const bytes = fs.readFileSync(file);
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  const out = new Map();
  for (let at = bytes.readUInt32LE(end + 16), left = bytes.readUInt16LE(end + 10); left > 0; left--) {
    const [method, size, name, extra, comment, local] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 20), bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32), bytes.readUInt32LE(at + 42)];
    const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
    const body = bytes.subarray(start, start + size);
    out.set(bytes.toString("utf8", at + 46, at + 46 + name), method === 8 ? zlib.inflateRawSync(body) : body);
    at += 46 + name + extra + comment;
  }
  return out;
}

const decode = (text) => text.replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** The text of some markup, a line per paragraph. */
export function textOf(xml) {
  return xml
    .split(/<\/[aw]:p>/)
    .map((paragraph) => [...paragraph.matchAll(/<[aw]:t(?:\s[^>]*)?>([^<]*)<\/[aw]:t>|<[aw]:(?:br|tab)\b/g)].map((m) => (m[1] === undefined ? " " : decode(m[1]))).join(""))
    .filter((line) => line.trim() !== "")
    .join("\n")
    .replace(/[\u00a0\u202f\u2009]/g, " ")
    .normalize("NFC");
}

/** The same with nothing between the digits of a number: "1 340" and "1.340" read 1340. */
export const joined = (text) => text.replace(/(\d)[ .'\u2019](?=\d{3}(?!\d))/g, "$1");
