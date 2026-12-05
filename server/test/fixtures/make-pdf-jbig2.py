"""
Builds pdf-scan-jbig2.pdf: a page whose only content is text drawn as a JBIG2 image,
the encoding office scanners use for a page's text layer.

No JBIG2 encoder is needed. A JBIG2 generic region may be coded with MMR, which is
CCITT Group 4; libtiff (through Pillow) writes Group 4, and this script wraps that
data in the three JBIG2 segments a PDF's JBIG2Decode stream holds: page information,
an immediate lossless generic region, end of page.

    python server/test/fixtures/make-pdf-jbig2.py

Needs Pillow with libtiff (pip install pillow).
"""

import io
import os
import struct

from PIL import Image, ImageDraw, ImageFont, TiffImagePlugin

HERE = os.path.dirname(os.path.abspath(__file__))
WIDTH, HEIGHT = 1200, 360


def bitmap() -> Image.Image:
    """Black text on white, one bit per pixel."""
    image = Image.new("1", (WIDTH, HEIGHT), 1)
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=64)
    draw.text((40, 60), "Compression JBIG2", font=font, fill=0)
    draw.text((40, 200), "Texte du scan lisible", font=font, fill=0)
    return image


def group4(image: Image.Image) -> bytes:
    """The bitmap as one strip of CCITT Group 4 data, as libtiff writes it."""
    buffer = io.BytesIO()
    image.save(buffer, format="TIFF", compression="group4", strip_size=WIDTH * HEIGHT)
    buffer.seek(0)
    tiff = Image.open(buffer)
    offsets = tiff.tag_v2[TiffImagePlugin.STRIPOFFSETS]
    counts = tiff.tag_v2[TiffImagePlugin.STRIPBYTECOUNTS]
    if len(offsets) != 1:
        raise SystemExit(f"expected one strip, got {len(offsets)}")
    data = buffer.getvalue()
    return data[offsets[0] : offsets[0] + counts[0]]


def segment(number: int, kind: int, data: bytes) -> bytes:
    """A JBIG2 segment header (no referred segments, page 1) followed by its data."""
    return struct.pack(">IBBBI", number, kind, 0, 1, len(data)) + data


def jbig2(mmr: bytes) -> bytes:
    # Page information: width, height, no resolution, flags 0 (default pixel 0), no striping.
    page = struct.pack(">IIIIBH", WIDTH, HEIGHT, 0, 0, 0, 0)
    # Region information (width, height, x, y, combination OR), then the generic
    # region flags: MMR on. MMR data carries no adaptive-template pixels.
    region = struct.pack(">IIIIB", WIDTH, HEIGHT, 0, 0, 0) + bytes([0x01]) + mmr
    return segment(0, 48, page) + segment(1, 38, region) + segment(2, 49, b"")


def pdf(stream: bytes) -> bytes:
    image = (
        f"<< /Type /XObject /Subtype /Image /Width {WIDTH} /Height {HEIGHT} "
        f"/ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /JBIG2Decode /Length {len(stream)} >>\n"
    ).encode("latin-1") + b"stream\n" + stream + b"\nendstream"
    content = b"q 500 0 0 150 56 560 cm /Im0 Do Q"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>",
        b"<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream",
        image,
    ]
    out = bytearray(b"%PDF-1.5\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    for offset in offsets:
        out += f"{offset:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)


if __name__ == "__main__":
    data = pdf(jbig2(group4(bitmap())))
    target = os.path.join(HERE, "pdf-scan-jbig2.pdf")
    with open(target, "wb") as file:
        file.write(data)
    print(f"pdf-scan-jbig2.pdf: {len(data)} bytes")
