"""Build deterministic, uncompressed EOT subsets for the annual PowerPoint deck.

Run from the checkout with Python 3.11+, fontTools 4.61.1 and the locked
Pretendard package installed. See public/fonts/Pretendard-OFL.txt.
"""
import argparse
import io
import json
import re
import struct
from pathlib import Path

from fontTools import subset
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
    for filename in ("lib/laws/newyear.ts", "lib/laws/format.ts", "lib/office/pptx/newyear.ts",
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


def build(output: Path) -> None:
    output.mkdir(parents=True, exist_ok=True)
    chars = repertoire()
    common = chars.copy()
    for weight in ("Regular", "Bold"):
        font = TTFont(SOURCE / f"Pretendard-{weight}.ttf", recalcTimestamp=False)
        options = subset.Options()
        options.name_IDs = ["*"]
        options.name_languages = ["*"]
        options.layout_features = ["*"]
        options.hinting = False
        options.notdef_outline = True
        builder = subset.Subsetter(options)
        builder.populate(unicodes=chars)
        builder.subset(font)
        # Rename all locales, including preferred family and PostScript names.
        # Preserve original copyright, trademark and license records.
        family = "YE Deck Sans"
        ps = f"YEDeckSans-{weight}"
        license_text = (ROOT / "public/fonts/Pretendard-OFL.txt").read_text(encoding="utf-8")
        names = {1: family, 2: weight, 3: f"1.309;YE;{ps}", 4: f"{family} {weight}",
                 6: ps, 13: license_text, 16: family, 17: weight, 21: family, 22: weight}
        for record in font["name"].names:
            if record.nameID in names:
                record.string = names[record.nameID].encode(record.getEncoding())
        buf = io.BytesIO()
        font.save(buf)
        saved = TTFont(buf, recalcTimestamp=False)
        common.intersection_update(saved.getBestCmap())
        payload = eot(saved, buf.getvalue())
        (output / f"YEDeckSans-{weight}.fntdata").write_bytes(payload)
        print(f"{weight}: {len(payload)} bytes")
    manifest = json.dumps("".join(map(chr, sorted(common))), ensure_ascii=False)
    (output / "characters.json").write_bytes(f"{manifest}\n".encode())
    print(f"{len(common)} shared characters")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "public/fonts/deck")
    build(parser.parse_args().output)
