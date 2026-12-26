"""Build deterministic, uncompressed EOT subsets for the annual PowerPoint deck.

Run from the checkout with Python 3.11+, fontTools 4.61.1 and the locked
Pretendard package installed. To rebuild the two selectable families instead,
pass --font-dir pointing to the extracted fs/ and nanum/ TTF directories.
"""
import argparse
import io
import json
import re
import struct
from pathlib import Path

from fontTools import subset
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "node_modules/pretendard/dist/public/static/alternative"


def repertoire() -> set[int]:
    text = (ROOT / "src/content/laws-newyear.ts").read_text(encoding="utf-8")
    years = set(re.findall(r"\byear:\s*(\d{4})\b", text))
    if not years:
        raise ValueError("No annual editions found")
    index = json.loads((ROOT / "public/data/laws/index.json").read_text(encoding="utf-8"))
    # The previous half-year recap is selected by event id, not effective year.
    events = [e for e in index["events"] if e["date"][:4] in years or e["id"] in text]
    text += json.dumps(events, ensure_ascii=False)
    for filename in ("content/law-prenotices.json", "lib/laws/prenotices.ts", "lib/laws/newyear.ts", "lib/laws/format.ts", "lib/office/pptx/newyear.ts",
                     "lib/office/pptx/newyear-styles.ts"):
        text += (ROOT / "src" / filename).read_text(encoding="utf-8")
    chars = set(map(ord, text + "✓"))
    for start, end in ((0x20, 0x7F), (0xA0, 0x100), (0x2000, 0x2070), (0x20A0, 0x20D0),
                       (0x2150, 0x2200), (0x2460, 0x2500), (0x25A0, 0x2600),
                       (0x3000, 0x3040), (0x3200, 0x3300)):
        chars.update(range(start, end))
    chars.update(ord(bytes([hi, lo]).decode("euc_kr"))
                 for hi in range(0xB0, 0xC9) for lo in range(0xA1, 0xFF))
    return chars


def eot(font: TTFont, data: bytes) -> bytes:
    os2 = font["OS/2"]
    panose = bytes(getattr(os2.panose, key) for key in (
        "bFamilyType", "bSerifStyle", "bWeight", "bProportion", "bContrast",
        "bStrokeVariation", "bArmStyle", "bLetterForm", "bMidline", "bXHeight"))
    # The writer fixes checkSumAdjustment in the serialized head table.
    checksum = struct.unpack_from(">I", font.getTableData("head"), 8)[0]
    header = panose + struct.pack(
        "<BBIHH7I16x", 1, 0, os2.usWeightClass, os2.fsType, 0x504C,
        os2.ulUnicodeRange1, os2.ulUnicodeRange2, os2.ulUnicodeRange3,
        os2.ulUnicodeRange4, os2.ulCodePageRange1, os2.ulCodePageRange2, checksum)
    for key in (1, 2, 5, 4):
        name = font["name"].getName(key, 3, 1, 0x409).toUnicode().encode("utf-16-le")
        header += struct.pack("<2xH", len(name)) + name
    header += bytes(4)  # Padding and empty root string.
    return struct.pack("<4I", 16 + len(header) + len(data), len(data), 0x20001, 0) + header + data


def add_checkmark(font: TTFont) -> None:
    # Square lacks U+2713. Draw the mark without introducing a fallback face.
    em = font["head"].unitsPerEm
    pen = TTGlyphPen(None)
    pen.moveTo((round(.08 * em), round(.36 * em)))
    for x, y in [(.39, .04), (.94, .72), (.84, .80), (.38, .24), (.17, .45)]:
        pen.lineTo((round(x * em), round(y * em)))
    pen.closePath()
    font["glyf"]["uni2713"] = pen.glyph()
    font["hmtx"]["uni2713"] = (em, round(.08 * em))
    if "vmtx" in font:
        font["vmtx"]["uni2713"] = (em, round(.08 * em))
    for table in font["cmap"].tables:
        if table.isUnicode() and table.format in (4, 12):
            table.cmap[0x2713] = "uni2713"


def build(output: Path, family: str, paths: tuple[Path, Path], license_path: Path) -> None:
    output.mkdir(parents=True, exist_ok=True)
    chars = repertoire()
    common = chars.copy()
    stem = family.replace(" ", "")
    license_text = license_path.read_text(encoding="utf-8")
    for weight, path in zip(("Regular", "Bold"), paths, strict=True):
        font = TTFont(path, recalcTimestamp=False)
        options = subset.Options()
        options.name_IDs = ["*"]
        options.name_languages = ["*"]
        options.layout_features = ["*"]
        options.hinting = False
        options.notdef_outline = True
        builder = subset.Subsetter(options)
        builder.populate(unicodes=chars)
        builder.subset(font)
        if 0x2713 not in font.getBestCmap():
            add_checkmark(font)
        # Rename all locales, including preferred family and PostScript names.
        # Preserve original copyright, trademark and license records.
        ps = f"{stem}-{weight}"
        version = font["name"].getDebugName(5).split()[1].split(";")[0]
        names = {1: family, 2: weight, 3: f"{version};YE;{ps}", 4: f"{family} {weight}",
                 6: ps, 13: license_text, 16: family, 17: weight, 21: family, 22: weight}
        for record in font["name"].names:
            if record.nameID in names:
                record.string = names[record.nameID].encode(record.getEncoding())
        if family != "YE Deck Sans":
            font["name"].setName(license_text, 13, 3, 1, 0x409)
            # The source weights are standalone Regular faces. Link the pair.
            if weight == "Bold":
                os2 = font["OS/2"]
                os2.fsSelection = (os2.fsSelection & ~0x40) | 0x20
                font["head"].macStyle |= 1
        buf = io.BytesIO()
        font.save(buf)
        saved = TTFont(buf, recalcTimestamp=False)
        common.intersection_update(saved.getBestCmap())
        payload = eot(saved, buf.getvalue())
        (output / f"{stem}-{weight}.fntdata").write_bytes(payload)
        print(f"{family} {weight}: {len(payload)} bytes")
    manifest = json.dumps("".join(map(chr, sorted(common))), ensure_ascii=False)
    (output / "characters.json").write_bytes(f"{manifest}\n".encode())
    print(f"{len(common)} shared characters")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "public/fonts/deck")
    parser.add_argument("--font-dir", type=Path)
    args = parser.parse_args()
    if args.font_dir:
        fs = args.font_dir / "fs"
        neo = args.font_dir / "nanum"
        licenses = ROOT / "public/fonts/deck"
        build(args.output / "present", "YE Deck Present",
              (fs / "Freesentation-4Regular.ttf", fs / "Freesentation-7Bold.ttf"),
              licenses / "Freesentation-OFL.txt")
        build(args.output / "square", "YE Deck Square",
              (neo / "NanumSquareNeo-bRg.ttf", neo / "NanumSquareNeo-cBd.ttf"),
              licenses / "NanumSquareNeo-OFL.txt")
    else:
        build(args.output, "YE Deck Sans",
              (SOURCE / "Pretendard-Regular.ttf", SOURCE / "Pretendard-Bold.ttf"),
              ROOT / "public/fonts/Pretendard-OFL.txt")
