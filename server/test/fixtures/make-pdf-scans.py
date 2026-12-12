"""
Builds pdf-scan-fax.pdf and pdf-scan-jpx.pdf: a page whose only content is a picture of two black
bars, encoded as office scanners do, in CCITT Group 4 (fax) and in JPEG 2000. Undecoded, the page
is white. (JBIG2 is make-pdf-jbig2.py's.)

Needs ImageMagick (`magick`) and OpenJPEG (`opj_compress`) on the PATH:

    python server/test/fixtures/make-pdf-scans.py
"""
import pathlib
import struct
import subprocess
import tempfile

HERE = pathlib.Path(__file__).parent
WIDTH, HEIGHT = 850, 1100
BARS = ["-size", f"{WIDTH}x{HEIGHT}", "xc:white", "-fill", "black",
        "-draw", "rectangle 100,100 750,180", "-draw", "rectangle 100,300 600,340"]


def group4(tiff: bytes) -> bytes:
    """The one strip of a little-endian Group 4 TIFF."""
    assert tiff[:4] == b"II*\0"
    (at,) = struct.unpack_from("<I", tiff, 4)
    (count,) = struct.unpack_from("<H", tiff, at)
    tags = {}
    for i in range(count):
        tag, kind, number, value = struct.unpack_from("<HHII", tiff, at + 2 + 12 * i)
        tags[tag] = (value & 0xFFFF if kind == 3 else value, number)
    assert tags[259][0] == 4, "not Group 4"
    assert tags[262][0] == 0, "not white-is-zero"
    assert tags[273][1] == 1, "more than one strip"
    start, length = tags[273][0], tags[279][0]
    return tiff[start:start + length]


def pdf(image: bytes, entries: str) -> bytes:
    content = b"q 612 0 0 792 0 0 cm /Im0 Do Q"
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>",
        b"<< /Length %d >>\nstream\n%s\nendstream" % (len(content), content),
        f"<< /Type /XObject /Subtype /Image /Width {WIDTH} /Height {HEIGHT} {entries} /Length {len(image)} >>\nstream\n".encode()
        + image + b"\nendstream",
    ]
    out, offsets = b"%PDF-1.5\n%\xe2\xe3\xcf\xd3\n", []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (number, body)
    table = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
    return out + b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, table)


with tempfile.TemporaryDirectory() as folder:
    work = pathlib.Path(folder)
    run = lambda *command: subprocess.run(command, check=True, capture_output=True)
    run("magick", *BARS, "-monochrome", "-compress", "Group4", "-define", "tiff:endian=lsb", "-define", "quantum:polarity=min-is-white",
        "-define", f"tiff:rows-per-strip={HEIGHT}", str(work / "g4.tif"))
    run("magick", *BARS, "-colorspace", "Gray", "-depth", "8", str(work / "bars.pgm"))
    run("opj_compress", "-i", str(work / "bars.pgm"), "-o", str(work / "bars.jp2"), "-r", "20")
    fax = group4((work / "g4.tif").read_bytes())
    (HERE / "pdf-scan-fax.pdf").write_bytes(pdf(fax, "/ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /CCITTFaxDecode "
                                                f"/DecodeParms << /K -1 /Columns {WIDTH} /Rows {HEIGHT} >>"))
    (HERE / "pdf-scan-jpx.pdf").write_bytes(pdf((work / "bars.jp2").read_bytes(), "/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /JPXDecode"))
