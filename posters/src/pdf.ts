/**
 * A poster as a PDF of one page: the paper of its format, the picture of the page
 * (picture.ts) filling it edge to edge. No margin is added, unlike in Word: the page is
 * the poster, as its web page prints it, and a print dialog fits it to the printer.
 *
 * Written by hand like the Office packages (office.ts): one page holding one picture is
 * six objects. The pixels are stored without loss, under PNG's row filters, so texts keep
 * the edges they have in the other exports.
 *
 * Isomorphic: no DOM. `CompressionStream` is in every current browser and in Node.
 */
import { FORMATS, type PosterFormat } from "./format.ts";

export const PDF_MEDIA_TYPE = "application/pdf";

/** The page drawn, four bytes a pixel; it is opaque, so the fourth is dropped. */
export interface PosterPixels {
  rgba: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}

/** The paper of a format in points, 72 per inch. */
export function paperPoints(format: PosterFormat): { width: number; height: number } {
  const [width, height] = FORMATS[format].paper.split(" ").map((side) => (parseFloat(side) * 72) / 25.4);
  return { width: width!, height: height! };
}

/**
 * The rows as PNG filters them, each after its filter's number: the difference with the pixel
 * on the left (1) or above (2), whichever is smaller. Flat areas and photos both shrink well.
 */
export function filteredRows({ rgba, width, height }: PosterPixels): Uint8Array<ArrayBuffer> {
  const stride = width * 3;
  const out = new Uint8Array((stride + 1) * height);
  let above = new Uint8Array(stride);
  let row = new Uint8Array(stride);
  const left = new Uint8Array(stride);
  const up = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    for (let x = 0, from = y * width * 4, to = 0; x < width; x++, from += 4) {
      row[to++] = rgba[from]!;
      row[to++] = rgba[from + 1]!;
      row[to++] = rgba[from + 2]!;
    }
    let leftCost = 0;
    let upCost = 0;
    for (let i = 0; i < stride; i++) {
      const byLeft = (row[i]! - (i < 3 ? 0 : row[i - 3]!)) & 255;
      const byUp = (row[i]! - above[i]!) & 255;
      left[i] = byLeft;
      up[i] = byUp;
      leftCost += byLeft < 128 ? byLeft : 256 - byLeft;
      upCost += byUp < 128 ? byUp : 256 - byUp;
    }
    const at = y * (stride + 1);
    out[at] = upCost <= leftCost ? 2 : 1;
    out.set(upCost <= leftCost ? up : left, at + 1);
    [above, row] = [row, above];
  }
  return out;
}

async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  if (typeof CompressionStream === "undefined") throw new Error("this browser is too old to make a PDF: export to Word, or as a web page to print");
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
}

/** Any text as a PDF string: UTF-16 with its mark, in hexadecimal, so nothing needs escaping. */
function pdfText(text: string): string {
  let hex = "FEFF";
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, "0").toUpperCase();
  return `<${hex}>`;
}

export async function posterPdf(title: string, format: PosterFormat, pixels: PosterPixels): Promise<Uint8Array> {
  const picture = await deflate(filteredRows(pixels));
  const page = paperPoints(format);
  const width = page.width.toFixed(3);
  const height = page.height.toFixed(3);
  const drawing = `q ${width} 0 0 ${height} 0 0 cm /Poster Do Q`;
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const put = (part: string | Uint8Array) => {
    const bytes = typeof part === "string" ? encoder.encode(part) : part;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (...content: Array<string | Uint8Array>) => {
    offsets.push(length);
    put(`${offsets.length} 0 obj\n`);
    content.forEach(put);
    put("\nendobj\n");
  };
  put("%PDF-1.4\n");
  // Four bytes above 127 on a comment line tell a transfer program that the file is binary.
  put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  object("<< /Type /Catalog /Pages 2 0 R >>");
  object("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Poster 5 0 R >> >> /Contents 4 0 R >>`);
  object(`<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`);
  object(
    `<< /Type /XObject /Subtype /Image /Width ${pixels.width} /Height ${pixels.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 ` +
      `/Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${pixels.width} >> /Length ${picture.length} >>\nstream\n`,
    picture,
    "\nendstream",
  );
  object(`<< /Title ${pdfText(title)} /Producer (pi-outpost) >>`);
  const table = length;
  put(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}`);
  put(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${table}\n%%EOF\n`);
  const file = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    file.set(part, at);
    at += part.length;
  }
  return file;
}
