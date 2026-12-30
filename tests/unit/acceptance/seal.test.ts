// @vitest-environment node

import { describe, expect, it } from "vitest";
import {
  inkBounds,
  isInkPixel,
  sealLayout,
  sealProblem,
} from "@/lib/seal/seal";

// Numerical fixtures were obtained by executing the supplied koreaSeal.js.
// Expected geometry is stored as constants, without reimplementing its
// radius, angular spacing, pitch or font-size calculations.

type SealInput = Parameters<typeof sealProblem>[0];
type LayoutInput = Parameters<typeof sealLayout>[0];

type GlyphFixture = readonly [
  text: string,
  x: number,
  y: number,
  size: number,
  rotation: number,
];

type RingFixture = readonly [
  shape: "circle" | "square",
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  line: number,
];

function person(
  name: string,
  shape: "circle" | "square" = "circle",
) {
  return {
    kind: "person" as const,
    shape,
    name,
  };
}

function company(name: string, title?: string) {
  return {
    kind: "company" as const,
    shape: "circle" as const,
    company: name,
    ...(title === undefined ? {} : { title }),
  };
}

const OUTER_CIRCLE: RingFixture = [
  "circle",
  240,
  240,
  392.4,
  392.4,
  196.2,
  6,
];

const OUTER_SQUARE: RingFixture = [
  "square",
  240,
  240,
  392.4,
  392.4,
  16.8,
  6,
];

const SHORT_COMPANY_RING: RingFixture = [
  "circle",
  240,
  240,
  206.41488,
  206.41488,
  103.20744,
  3,
];

const MID_COMPANY_RING: RingFixture = [
  "circle",
  240,
  240,
  227.5896,
  227.5896,
  113.7948,
  3,
];

const LONG_COMPANY_RING: RingFixture = [
  "circle",
  240,
  240,
  291.276849678,
  291.276849678,
  145.638424839,
  3,
];

const DEFAULT_TITLE: readonly GlyphFixture[] = [
  ["대", 240, 174.205257, 41.23137228, 0],
  ["표", 240, 218.068419, 41.23137228, 0],
  ["이", 240, 261.931581, 41.23137228, 0],
  ["사", 240, 305.794743, 41.23137228, 0],
];

const PERSON_SHORT = "이름을 한글이나 영문으로 2~4자 입력해 주세요.";
const PERSON_LONG = "이름이 5자 이상이면 손글씨 서명을 이용해 주세요.";
const COMPANY_LENGTH = "상호를 2~20자로 입력해 주세요.";
const TITLE_LENGTH = "직함은 5자까지 입력할 수 있습니다.";
const COMPANY_SHAPE = "회사 도장은 원형으로만 만들 수 있습니다.";
const INVALID_SHAPE = "원형이나 사각을 선택해 주세요.";
const INVALID_KIND = "개인 도장이나 회사 도장을 선택해 주세요.";

const TWENTY = "가나다라마바사아자차카타파하가나다라마바";

function expectProblem(input: unknown, message: string): void {
  // Invalid discriminator values also exercise runtime validation even when
  // the public TypeScript interface has a narrower discriminated union.
  expect(sealProblem(input as SealInput)).toBe(message);

  if (message) {
    expect(() => sealLayout(input as LayoutInput)).toThrowError(
      new Error(message),
    );
  }
}

function assertLayout(
  input: LayoutInput,
  rings: readonly RingFixture[],
  glyphs: readonly GlyphFixture[],
): void {
  expect(sealProblem(input as SealInput)).toBe("");

  const result = sealLayout(input);

  expect(result.width).toBe(480);
  expect(result.height).toBe(480);
  expect(result.rings).toHaveLength(rings.length);
  expect(result.glyphs).toHaveLength(glyphs.length);

  rings.forEach(([shape, x, y, width, height, radius, line], i) => {
    const ring = result.rings[i]!;

    expect(ring.shape, `ring ${i} shape`).toBe(shape);
    expect(ring.x, `ring ${i} x`).toBeCloseTo(x, 6);
    expect(ring.y, `ring ${i} y`).toBeCloseTo(y, 6);
    expect(ring.width, `ring ${i} width`).toBeCloseTo(width, 6);
    expect(ring.height, `ring ${i} height`).toBeCloseTo(height, 6);
    expect(ring.radius, `ring ${i} radius`).toBeCloseTo(radius, 6);
    expect(ring.line, `ring ${i} line`).toBeCloseTo(line, 6);
  });

  glyphs.forEach(([text, x, y, size, rotation], i) => {
    const glyph = result.glyphs[i]!;

    expect(glyph.text, `glyph ${i} text`).toBe(text);
    expect(glyph.x, `glyph ${i} x`).toBeCloseTo(x, 6);
    expect(glyph.y, `glyph ${i} y`).toBeCloseTo(y, 6);
    expect(glyph.size, `glyph ${i} size`).toBeCloseTo(size, 6);
    expect(glyph.rotation, `glyph ${i} rotation`).toBeCloseTo(rotation, 7);
  });
}

describe("sealProblem — personal seals", () => {
  it.each([
    ["", PERSON_SHORT],
    [" ", PERSON_SHORT],
    ["가", PERSON_SHORT],
    ["가람", ""],
    ["가나솔", ""],
    ["가나마루", ""],
    ["가나다라마", PERSON_LONG],
    ["가나다라마바사", PERSON_LONG],
    ["AB", ""],
    ["AbCd", ""],
    ["ABCDE", PERSON_LONG],
    ["가B", ""],
    [" 가 람 ", ""],
    ["가　람", ""],
    ["가\u00a0람", ""],
    ["가 나 마 루", ""],
    ["가 나 다 라 마", PERSON_LONG],
  ])("validates the normalized name %j", (name, expected) => {
    expectProblem(person(name), expected);
    expectProblem(person(name, "square"), expected);
  });

  it("normalizes decomposed Hangul to NFC", () => {
    const decomposed = "가람".normalize("NFD");

    expectProblem(person(decomposed), "");
    expect(sealLayout(person(decomposed))).toEqual(
      sealLayout(person("가람")),
    );
  });

  it.each([
    ["김2", "도장에 쓸 수 없는 글자입니다. 「2」을 빼 주세요."],
    ["한字", "도장에 쓸 수 없는 글자입니다. 「字」을 빼 주세요."],
    ["가😃", "도장에 쓸 수 없는 글자입니다. 「😃」을 빼 주세요."],
    ["가-람", "도장에 쓸 수 없는 글자입니다. 「-」을 빼 주세요."],
    ["가.람", "도장에 쓸 수 없는 글자입니다. 「.」을 빼 주세요."],
    ["㈜가람", "도장에 쓸 수 없는 글자입니다. 「㈜」을 빼 주세요."],
    ["가람\n", "도장에 쓸 수 없는 글자입니다. 「U+000A」을 빼 주세요."],
    ["\t가람", "도장에 쓸 수 없는 글자입니다. 「U+0009」을 빼 주세요."],
    ["가\u0000람", "도장에 쓸 수 없는 글자입니다. 「U+0000」을 빼 주세요."],
    ["가\u200b람", "도장에 쓸 수 없는 글자입니다. 「U+200B」을 빼 주세요."],
    ["가\u007f람", "도장에 쓸 수 없는 글자입니다. 「U+007F」을 빼 주세요."],
    ["가\uFEFF람", "도장에 쓸 수 없는 글자입니다. 「U+FEFF」을 빼 주세요."],
  ])("reports the first unsupported character in %j", (name, expected) => {
    expectProblem(person(name), expected);
  });

  it("checks unsupported characters before the length limit", () => {
    expectProblem(
      person("가나다라마!"),
      "도장에 쓸 수 없는 글자입니다. 「!」을 빼 주세요.",
    );
  });

  it("handles missing and non-string names consistently", () => {
    expectProblem({ kind: "person", shape: "circle" }, PERSON_SHORT);
    expectProblem(
      { kind: "person", shape: "circle", name: 123 },
      PERSON_SHORT,
    );
  });
});

describe("sealProblem — company seals", () => {
  it("accepts exactly 2 through 20 normalized company characters", () => {
    expect(TWENTY).toHaveLength(20);

    expectProblem(company(""), COMPANY_LENGTH);
    expectProblem(company("가"), COMPANY_LENGTH);
    expectProblem(company("가람"), "");
    expectProblem(company(TWENTY), "");
    expectProblem(company(`${TWENTY}사`), COMPANY_LENGTH);
  });

  it("allows a five-character title and rejects a sixth character", () => {
    expectProblem(company("가람", "가나다라마"), "");
    expectProblem(company("가람", "가나다라마바"), TITLE_LENGTH);
  });

  it("uses the default title when omitted, empty or space-only", () => {
    const expected = sealLayout(company("가람", "대표이사"));

    for (const title of [undefined, "", "   ", "　", "\u00a0"]) {
      const input = company("가람", title);
      expectProblem(input, "");
      expect(sealLayout(input)).toEqual(expected);
    }

    expect(
      expected.glyphs.map((glyph) => glyph.text).join(""),
    ).toBe("가람대표이사");
  });

  it("expands ㈜ before validating the company and title lengths", () => {
    expectProblem(company("㈜"), "");
    expectProblem(company("㈜가람"), "");

    expect(sealLayout(company("㈜가람"))).toEqual(
      sealLayout(company("(주)가람")),
    );

    expect(sealLayout(company("가람㈜"))).toEqual(
      sealLayout(company("가람(주)")),
    );

    expect(sealLayout(company("㈜가람㈜"))).toEqual(
      sealLayout(company("(주)가람(주)")),
    );

    expectProblem(company(`㈜${"가".repeat(17)}`), "");
    expectProblem(company(`㈜${"가".repeat(18)}`), COMPANY_LENGTH);

    expectProblem(company("가람", "㈜대표"), "");
    expectProblem(company("가람", "㈜대표자"), TITLE_LENGTH);

    expect(sealLayout(company("가람", "㈜대표"))).toEqual(
      sealLayout(company("가람", "(주)대표")),
    );
  });

  it("allows the original company character set", () => {
    for (const name of [
      "가람123",
      "ABcd",
      "(주)가람",
      "가람 & 누리",
      "A.B,C-D",
      "가람 1호",
      "AB (1)&.,-",
    ]) {
      expectProblem(company(name), "");
    }
  });

  it("collapses repeated Unicode spaces while retaining internal gaps", () => {
    const expected = sealLayout(company("가나 다라상상마루", "회장"));

    expect(
      sealLayout(company("  가나　 \u00a0다라상상마루  ", " 회장 ")),
    ).toEqual(expected);

    expect(
      expected.glyphs.map((glyph) => glyph.text).join(""),
    ).toBe("가나다라상상마루회장");

    // A retained space occupies angular width without creating a glyph.
    expect(expected.glyphs[2]!.rotation).toBeCloseTo(-0.578140315, 7);
  });

  it.each([
    ["가람/", "도장에 쓸 수 없는 글자입니다. 「/」을 빼 주세요."],
    ["가람_", "도장에 쓸 수 없는 글자입니다. 「_」을 빼 주세요."],
    ["가람+", "도장에 쓸 수 없는 글자입니다. 「+」을 빼 주세요."],
    ["가람漢", "도장에 쓸 수 없는 글자입니다. 「漢」을 빼 주세요."],
    ["가람😀", "도장에 쓸 수 없는 글자입니다. 「😀」을 빼 주세요."],
    ["가람\n", "도장에 쓸 수 없는 글자입니다. 「U+000A」을 빼 주세요."],
    ["\t가람", "도장에 쓸 수 없는 글자입니다. 「U+0009」을 빼 주세요."],
    ["가\u200b람", "도장에 쓸 수 없는 글자입니다. 「U+200B」을 빼 주세요."],
  ])("rejects unsupported company character in %j", (name, message) => {
    expectProblem(company(name), message);
  });

  it("checks unsupported title characters and preserves controls at the ends", () => {
    expectProblem(
      company("가람", "회\r장"),
      "도장에 쓸 수 없는 글자입니다. 「U+000D」을 빼 주세요.",
    );

    expectProblem(
      company("가람", "대표\n"),
      "도장에 쓸 수 없는 글자입니다. 「U+000A」을 빼 주세요.",
    );

    expectProblem(
      company("가람", "대표!"),
      "도장에 쓸 수 없는 글자입니다. 「!」을 빼 주세요.",
    );

    expectProblem(
      company("가람/", "대표!"),
      "도장에 쓸 수 없는 글자입니다. 「/」을 빼 주세요.",
    );
  });

  it("checks company length before title length", () => {
    expectProblem(company("가", "가나다라마바"), COMPANY_LENGTH);
  });

  it("rejects a square company seal even with otherwise valid fields", () => {
    expectProblem(
      { kind: "company", shape: "square", company: "가람" },
      COMPANY_SHAPE,
    );
  });
});

describe("sealProblem — discriminator and validation precedence", () => {
  it("reports an invalid shape first", () => {
    expectProblem(undefined, INVALID_SHAPE);
    expectProblem(null, INVALID_SHAPE);
    expectProblem({}, INVALID_SHAPE);
    expectProblem(
      { kind: "person", shape: "triangle", name: "가람" },
      INVALID_SHAPE,
    );
    expectProblem(
      { kind: "unknown", shape: "triangle" },
      INVALID_SHAPE,
    );
  });

  it("reports an invalid kind after a valid shape", () => {
    expectProblem({ shape: "circle" }, INVALID_KIND);
    expectProblem({ kind: "unknown", shape: "square" }, INVALID_KIND);
  });
});

describe("sealLayout — fixed personal geometry", () => {
  it("matches the two-character circular layout", () => {
    assertLayout(person("가람"), [OUTER_CIRCLE], [
      ["가", 240, 162.72, 139.104, 0],
      ["람", 240, 317.28, 139.104, 0],
    ]);
  });

  it("matches the three-character circular layout", () => {
    assertLayout(person("가나솔"), [OUTER_CIRCLE], [
      ["가", 240, 136.96, 96.8576, 0],
      ["나", 240, 240, 96.8576, 0],
      ["솔", 240, 343.04, 96.8576, 0],
    ]);
  });

  it("matches the four-character square layout and corner radius", () => {
    assertLayout(person("가나마루", "square"), [OUTER_SQUARE], [
      ["가", 240, 124.08, 74.1888, 0],
      ["나", 240, 201.36, 74.1888, 0],
      ["마", 240, 278.64, 74.1888, 0],
      ["루", 240, 355.92, 74.1888, 0],
    ]);
  });

  it("keeps glyph positions when changing only the outline", () => {
    for (const name of ["가람", "가나솔", "가나마루", "AbCd"]) {
      const circle = sealLayout(person(name, "circle"));
      const square = sealLayout(person(name, "square"));

      expect(square.glyphs).toEqual(circle.glyphs);
      expect(circle.rings[0]!.shape).toBe("circle");
      expect(square.rings[0]!.shape).toBe("square");
      expect(circle.rings[0]!.radius).toBeCloseTo(196.2, 6);
      expect(square.rings[0]!.radius).toBeCloseTo(16.8, 6);
    }
  });
});

describe("sealLayout — fixed company geometry", () => {
  it("matches the minimum-length company and default title", () => {
    assertLayout(
      company("가람"),
      [OUTER_CIRCLE, SHORT_COMPANY_RING],
      [
        ["가", 132.184996625, 132.184996625, 65.688, -0.785398163],
        ["람", 347.815003375, 132.184996625, 65.688, 0.785398163],
        ...DEFAULT_TITLE,
      ],
    );
  });

  it("matches the expanded ㈜ layout, including both parentheses", () => {
    assertLayout(
      company("㈜가람"),
      [OUTER_CIRCLE, SHORT_COMPANY_RING],
      [
        ["(", 87.52656, 240, 65.688, -1.570796327],
        ["주", 132.184996625, 132.184996625, 65.688, -0.785398163],
        [")", 240, 87.52656, 65.688, 0],
        ["가", 347.815003375, 132.184996625, 65.688, 0.785398163],
        ["람", 392.47344, 240, 65.688, 1.570796327],
        ...DEFAULT_TITLE,
      ],
    );
  });

  it("matches the seven-character company and three-character title", () => {
    assertLayout(
      company("가람누리상상단", "대표자"),
      [OUTER_CIRCLE, MID_COMPANY_RING],
      [
        ["가", 112.770104183, 332.437930145, 57.96, -2.199114858],
        ["람", 83.596713029, 223.56135213, 57.96, -1.466076572],
        ["누", 134.769309017, 123.12947765, 57.96, -0.733038286],
        ["리", 240, 82.7352, 57.96, 0],
        ["상", 345.230690983, 123.12947765, 57.96, 0.733038286],
        ["상", 396.403286971, 223.56135213, 57.96, 1.466076572],
        ["단", 367.229895817, 332.437930145, 57.96, 2.199114858],
        ["대", 240, 175.51628, 60.6146968, 0],
        ["표", 240, 240, 60.6146968, 0],
        ["자", 240, 304.48372, 60.6146968, 0],
      ],
    );
  });

  it("matches the preserved internal space and two-character title", () => {
    assertLayout(
      company("가나 다라상상마루", "회장"),
      [OUTER_CIRCLE, MID_COMPANY_RING],
      [
        ["가", 124.052227082, 346.246558883, 57.96, -2.312561259],
        ["나", 84.835733708, 265.617724044, 57.96, -1.734420944],
        ["다", 154.05990848, 108.293819475, 57.96, -0.578140315],
        ["라", 240, 82.7352, 57.96, 0],
        ["상", 325.94009152, 108.293819475, 57.96, 0.578140315],
        ["상", 383.946276701, 176.662122369, 57.96, 1.156280629],
        ["마", 395.164266292, 265.617724044, 57.96, 1.734420944],
        ["루", 355.947772918, 346.246558883, 57.96, 2.312561259],
        ["회", 240, 201.36, 72.6432, 0],
        ["장", 240, 278.64, 72.6432, 0],
      ],
    );
  });

  it("matches every glyph at the 20-character company and five-character title limits", () => {
    assertLayout(
      company(TWENTY, "가나다라마"),
      [OUTER_CIRCLE, LONG_COMPANY_RING],
      [
        ["가", 113.427335544, 355.98247822, 34.71647822, -2.312561259],
        ["나", 89.2036954, 322.055159256, 34.71647822, -2.069133758],
        ["다", 73.871745799, 283.289465204, 34.71647822, -1.825706257],
        ["라", 68.33553377, 241.971211728, 34.71647822, -1.582278756],
        ["마", 72.921501559, 200.53672593, 34.71647822, -1.338851255],
        ["바", 87.359237987, 161.429188539, 34.71647822, -1.095423754],
        ["사", 110.797423223, 126.954571982, 34.71647822, -0.851996253],
        ["아", 141.854026782, 99.145668925, 34.71647822, -0.608568752],
        ["자", 178.697798828, 79.642228835, 34.71647822, -0.365141251],
        ["차", 219.156249654, 69.594270304, 34.71647822, -0.12171375],
        ["카", 260.843750346, 69.594270304, 34.71647822, 0.12171375],
        ["타", 301.302201172, 79.642228835, 34.71647822, 0.365141251],
        ["파", 338.145973218, 99.145668925, 34.71647822, 0.608568752],
        ["하", 369.202576777, 126.954571982, 34.71647822, 0.851996253],
        ["가", 392.640762013, 161.429188539, 34.71647822, 1.095423754],
        ["나", 407.078498441, 200.53672593, 34.71647822, 1.338851255],
        ["다", 411.66446623, 241.971211728, 34.71647822, 1.582278756],
        ["라", 406.128254201, 283.289465204, 34.71647822, 1.825706257],
        ["마", 390.7963046, 322.055159256, 34.71647822, 2.069133758],
        ["바", 366.572664456, 355.98247822, 34.71647822, 2.312561259],
        ["가", 240, 150.3552, 42.133056, 0],
        ["나", 240, 195.1776, 42.133056, 0],
        ["다", 240, 240, 42.133056, 0],
        ["라", 240, 284.8224, 42.133056, 0],
        ["마", 240, 329.6448, 42.133056, 0],
      ],
    );
  });
});

describe("inkBounds and isInkPixel", () => {
  type Pixel = readonly [number, number, number, number];

  const RED: Pixel = [230, 0, 18, 255];
  const TRANSPARENT_RED: Pixel = [230, 0, 18, 0];
  const TRANSPARENT: Pixel = [0, 0, 0, 0];

  function rgba(width: number, height: number): Uint8ClampedArray {
    return new Uint8ClampedArray(width * height * 4);
  }

  function put(
    pixels: Uint8ClampedArray,
    width: number,
    x: number,
    y: number,
    pixel: Pixel = RED,
  ): void {
    pixels.set(pixel, (y * width + x) * 4);
  }

  it("classifies opaque seal ink and transparent pixels at byte offsets", () => {
    const pixels = rgba(3, 1);

    put(pixels, 3, 0, 0, TRANSPARENT);
    put(pixels, 3, 1, 0, RED);
    put(pixels, 3, 2, 0, TRANSPARENT_RED);

    expect(isInkPixel(pixels, 0)).toBe(false);
    expect(isInkPixel(pixels, 4)).toBe(true);
    expect(isInkPixel(pixels, 8)).toBe(false);
  });

  it("returns null for a blank image regardless of padding", () => {
    expect(inkBounds(rgba(8, 6), 8, 6)).toBeNull();
    expect(inkBounds(rgba(8, 6), 8, 6, 3)).toBeNull();
    expect(inkBounds(rgba(0, 0), 0, 0)).toBeNull();
  });

  it("returns null for inconsistent buffer lengths", () => {
    expect(inkBounds(new Uint8ClampedArray(23), 3, 2)).toBeNull();
    expect(inkBounds(new Uint8ClampedArray(25), 3, 2)).toBeNull();
    expect(inkBounds(rgba(3, 2), 4, 2)).toBeNull();
  });

  it("counts one visible pixel as a 1×1 rectangle", () => {
    const pixels = rgba(7, 5);
    put(pixels, 7, 3, 2);

    expect(inkBounds(pixels, 7, 5)).toEqual({
      x: 3,
      y: 2,
      width: 1,
      height: 1,
    });
  });

  it("includes both extreme pixels and ignores transparent colored pixels", () => {
    const pixels = rgba(10, 8);

    put(pixels, 10, 0, 0, TRANSPARENT_RED);
    put(pixels, 10, 9, 7, TRANSPARENT_RED);
    put(pixels, 10, 2, 3);
    put(pixels, 10, 7, 5);
    put(pixels, 10, 4, 1);

    const before = pixels.slice();

    expect(inkBounds(pixels, 10, 8)).toEqual({
      x: 2,
      y: 1,
      width: 6,
      height: 5,
    });

    expect(inkBounds(pixels, 10, 8, 1)).toEqual({
      x: 1,
      y: 0,
      width: 8,
      height: 7,
    });

    expect(pixels).toEqual(before);
  });

  it("clips padding independently at the top and left boundaries", () => {
    const pixels = rgba(9, 7);
    put(pixels, 9, 0, 1);
    put(pixels, 9, 3, 2);

    expect(inkBounds(pixels, 9, 7, 2)).toEqual({
      x: 0,
      y: 0,
      width: 6,
      height: 5,
    });
  });

  it("clips padding independently at the bottom and right boundaries", () => {
    const pixels = rgba(9, 7);
    put(pixels, 9, 6, 4);
    put(pixels, 9, 8, 6);

    expect(inkBounds(pixels, 9, 7, 2)).toEqual({
      x: 4,
      y: 2,
      width: 5,
      height: 5,
    });
  });

  it("includes the final pixel of a nonsquare image", () => {
    const pixels = rgba(11, 3);
    put(pixels, 11, 10, 2);

    expect(inkBounds(pixels, 11, 3)).toEqual({
      x: 10,
      y: 2,
      width: 1,
      height: 1,
    });
  });

  it("returns the entire canvas for ink at opposite corners", () => {
    const pixels = rgba(13, 9);
    put(pixels, 13, 0, 0);
    put(pixels, 13, 12, 8);

    expect(inkBounds(pixels, 13, 9)).toEqual({
      x: 0,
      y: 0,
      width: 13,
      height: 9,
    });

    expect(inkBounds(pixels, 13, 9, 100)).toEqual({
      x: 0,
      y: 0,
      width: 13,
      height: 9,
    });
  });

  // The supplied koreaSeal.js imports the pixel threshold from a separate
  // module outside the permitted sources. Intermediate alpha thresholds
  // and near-white colors therefore have no invented numerical oracle.
});
