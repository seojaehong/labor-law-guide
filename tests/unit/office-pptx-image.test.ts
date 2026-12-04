// 장에 그림 넣기 — 덱 공용 그리기 층(design/deck.ts)의 그림·아이콘 배치. 좌표·크기는 1920×1080 시안 px, 대체 텍스트 필수.
// 결과 주민번호 검사(k-labor docHasRrn)가 그림 대체 텍스트(p:cNvPr descr)도 본다.
import { describe, expect, it } from 'vitest';
import zlib from 'node:zlib';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
// 결과 미디어를 실제로 풀어 보는 디코더(시험 전용 — 엔진은 sharp 를 쓰지 않는다)
import sharp from 'sharp';
import { getDeckDesign } from '../../src/lib/office/pptx/design';
import { drawIcon, pickLayout, placeImage, placeImageIn, type ImageBox, type ImageMime, type Kit } from '../../src/lib/office/pptx/design/deck';
import type { DeckPptx, DeckSlide } from '../../src/lib/office/pptx/design/slide-types';
import { docHasRrn } from '../../tools/k-labor/lib/common.mjs';
import { PNG_1PX } from './office-pptx-decks.fixture';
import { exifSeg, jpegWith, leaks, phoneJpeg, rgbJpeg, taggedPng, tiff } from './office-pptx-photo.fixture';

const EMU = 914400;
/** 1×1 회색 점진(SOF2) JPEG — 디코더가 읽는 진짜 그림(sharp 로 만든 것) */
const JPEG_1PX =
  '/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wgARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQBAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhADEAAAAQP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAEFAn//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/AX//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/AX//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAY/An//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/IX//2gAMAwEAAgADAAAAEAP/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/EH//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/EH//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/EH//2Q==';

/** 가로 w × 세로 h 투명 RGBA PNG(base64) */
function pngOf(w: number, h: number): string {
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(zlib.crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc(h * (1 + w * 4));
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}
/** JPEG_1PX 의 프레임 머리(SOF2) 크기만 w × h 로 바꾼 것 — 머리에서 크기를 읽는지 보는 용도(그림 자료와 안 맞아 디코드는 안 된다 — 실패 시험에만) */
function jpegOf(w: number, h: number): string {
  const b = Buffer.from(JPEG_1PX, 'base64');
  const at = b.indexOf(Buffer.from([0xff, 0xc2]));
  b.writeUInt16BE(h, at + 5);
  b.writeUInt16BE(w, at + 7);
  return b.toString('base64');
}
/** 가로 w × 세로 h 회색 점진 JPEG(base64) — 디코더가 읽는 진짜 그림 */
async function realJpeg(w: number, h: number): Promise<string> {
  return (await sharp({ create: { width: w, height: h, channels: 3, background: { r: 128, g: 128, b: 128 } } }).jpeg({ progressive: true }).toBuffer()).toString('base64');
}
/** PNG 머리(IHDR)의 가로·세로·길이 칸만 바꾼 것 — 머리 파서 극단값 시험용 */
function pngHead(w: number, h: number, ihdrLen = 13): string {
  const b = Buffer.from(pngOf(1, 1), 'base64');
  b.writeUInt32BE(ihdrLen, 8);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  // G4 3 — 필수 덩어리 CRC 를 확인하므로 크기를 바꾸면 IHDR CRC 도 다시 계산한다(머리 극단값만 시험한다)
  b.writeUInt32BE(zlib.crc32(b.subarray(12, 29)), 29);
  return b.toString('base64');
}
/** 결과 덱의 그림 미디어를 전부 실제로 디코드 — 크기 목록(깨진 그림이면 던진다) */
async function decodeMedia(zip: JSZip, media: string[]): Promise<[string, number, number][]> {
  const out: [string, number, number][] = [];
  for (const m of media) {
    const { info } = await sharp(Buffer.from(await zip.file(m)!.async('uint8array'))).raw().toBuffer({ resolveWithObject: true });
    out.push([m.replace(/^.*\./, ''), info.width, info.height]);
  }
  return out;
}

function kitOf() {
  const pptx = new PptxGenJS();
  const { S } = pickLayout(pptx, '16:9', true);
  const d = getDeckDesign('quiet');
  const kit: Kit = { pptx: pptx as unknown as DeckPptx, d, s: S, fontFace: '맑은 고딕' };
  const slide = pptx.addSlide() as unknown as DeckSlide;
  return { pptx, kit, c: { ...kit, slide } };
}
async function bytesOf(pptx: PptxGenJS): Promise<Uint8Array> {
  return (await pptx.write({ outputType: 'uint8array' })) as Uint8Array;
}
async function slide1(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string');
  const media = Object.keys(zip.files).filter((n) => /^ppt\/media\/./.test(n) && !zip.files[n].dir);
  return { zip, xml, media };
}
const pics = (xml: string) =>
  [...xml.matchAll(/<p:pic>[\s\S]*?<\/p:pic>/g)].map((m) => {
    const p = m[0];
    const attr = (re: RegExp) => p.match(re)?.[1];
    return {
      name: attr(/<p:cNvPr [^>]*name="([^"]*)"/),
      descr: attr(/<p:cNvPr [^>]*descr="([^"]*)"/),
      off: [Number(attr(/<a:off x="(\d+)"/)), Number(p.match(/<a:off x="\d+" y="(\d+)"/)?.[1])],
      ext: [Number(attr(/<a:ext cx="(\d+)"/)), Number(p.match(/<a:ext cx="\d+" cy="(\d+)"/)?.[1])],
    };
  });

describe('그림 배치(placeImage)', () => {
  it('시안 px 좌표·크기 그대로, 대체 텍스트는 descr 에, 이름은 img:<이름>', async () => {
    const { pptx, kit, c } = kitOf();
    placeImage(c, { data: PNG_1PX, mime: 'image/png' }, { x: 120, y: 240, w: 300, h: 150 }, '현장 사진(합성)', 'photo');
    const { xml, media } = await slide1(await bytesOf(pptx));
    const [p] = pics(xml);
    expect(p.name).toBe('img:photo');
    expect(p.descr).toBe('현장 사진(합성)');
    expect(media.length).toBe(1);
    // 비율 맞춤(contain) 이라 상자는 칸 안에 있다
    const k = kit.s.k * EMU;
    expect(p.off[0]).toBeGreaterThanOrEqual(Math.floor(120 * k) - 1);
    expect(p.off[1]).toBeGreaterThanOrEqual(Math.floor(240 * k) - 1);
    expect(p.off[0] + p.ext[0]).toBeLessThanOrEqual(Math.ceil(420 * k) + 1);
    expect(p.off[1] + p.ext[1]).toBeLessThanOrEqual(Math.ceil(390 * k) + 1);
  });

  it('JPEG 도 받는다 — 결과 덱의 그림을 실제로 디코드한다', async () => {
    const { pptx, c } = kitOf();
    placeImage(c, { data: JPEG_1PX, mime: 'image/jpeg' }, { x: 0, y: 0, w: 10, h: 10 }, '합성 그림');
    const { zip, media } = await slide1(await bytesOf(pptx));
    expect(media.some((m) => /\.jpe?g$/.test(m))).toBe(true);
    expect(await decodeMedia(zip, media)).toEqual([['jpeg', 1, 1]]);
  });

  it('비율 맞춤 — 원본 가로세로 비율 그대로 칸 안 가운데에 둔다(늘리지 않는다, 크기는 PNG·JPEG 머리에서 읽는다)', async () => {
    const cases: [string, { data: string; mime: ImageMime }, ImageBox, [number, number, number, number], [number, number]][] = [
      ['정사각 PNG → 가로로 긴 칸', { data: pngOf(4, 4), mime: 'image/png' }, { x: 120, y: 240, w: 300, h: 150 }, [195, 240, 150, 150], [4, 4]],
      ['가로 2:1 PNG → 정사각 칸', { data: pngOf(4, 2), mime: 'image/png' }, { x: 0, y: 100, w: 200, h: 200 }, [0, 150, 200, 100], [4, 2]],
      ['세로 1:3 JPEG → 정사각 칸', { data: await realJpeg(1, 3), mime: 'image/jpeg' }, { x: 300, y: 0, w: 300, h: 300 }, [400, 0, 100, 300], [1, 3]],
      ['같은 비율 PNG → 칸 그대로', { data: pngOf(6, 3), mime: 'image/png' }, { x: 10, y: 20, w: 400, h: 200 }, [10, 20, 400, 200], [6, 3]],
    ];
    for (const [why, img, at, want, px] of cases) {
      const { pptx, kit, c } = kitOf();
      placeImage(c, img, at, '합성 그림');
      const { zip, xml, media } = await slide1(await bytesOf(pptx));
      const [p] = pics(xml);
      const k = kit.s.k * EMU;
      const got = [p.off[0], p.off[1], p.ext[0], p.ext[1]];
      want.forEach((v, i) => expect(Math.abs(got[i] - v * k), `${why} [${i}] ${got[i]} ≠ ${v * k}`).toBeLessThanOrEqual(2));
      // 자르기·늘리기 없음 — srcRect 가 있다면 전부 0
      for (const m of xml.matchAll(/<a:srcRect ([^/]*)\/>/g)) expect(m[1].match(/"(-?\d+)"/g)?.every((q) => q === '"0"'), why).toBe(true);
      // 실린 그림은 디코더가 읽는 그림이고 크기도 같다
      expect((await decodeMedia(zip, media)).map(([, w, h]) => [w, h]), why).toEqual([px]);
    }
  });

  it('큰 그림(base64 8,000,000자)도 받는다 — base64 검사가 되짚기로 스택을 넘기지 않는다', () => {
    const { c } = kitOf();
    const png = Buffer.from(PNG_1PX, 'base64');
    const data = Buffer.concat([png, Buffer.alloc(6_000_000 - png.length)]).toString('base64');
    expect(data.length).toBe(8_000_000);
    expect(() => placeImage(c, { data, mime: 'image/png' }, { x: 0, y: 0, w: 100, h: 100 }, '합성 큰 그림')).not.toThrow();
  });

  it('base64 꼴 — 길이 4의 배수, 채움(=)은 끝에 2자까지만', () => {
    const { c } = kitOf();
    const at = { x: 0, y: 0, w: 10, h: 10 };
    for (const data of [PNG_1PX.replace(/=+$/, ''), PNG_1PX + 'AAAA'.slice(1), 'A=AA' + PNG_1PX, PNG_1PX.replace(/=+$/, '') + 'A===', '====', `${PNG_1PX.slice(0, 8)}=${PNG_1PX.slice(9)}`])
      expect(() => placeImage(c, { data, mime: 'image/png' }, at, '합성'), data.slice(-12)).toThrow(TypeError);
  });

  it('그림 머리 극단값 — IHDR 길이 13 아님·한 변 2^31 이상·칸에 넣으면 1 EMU 가 안 되는 크기는 TypeError', () => {
    const { c } = kitOf();
    const at = { x: 0, y: 0, w: 300, h: 150 };
    expect(() => placeImage(c, { data: pngHead(4, 4), mime: 'image/png' }, at, '합성')).not.toThrow();
    expect(() => placeImage(c, { data: pngHead(4, 4, 12), mime: 'image/png' }, at, '합성'), 'IHDR 길이 12').toThrow(TypeError);
    expect(() => placeImage(c, { data: pngHead(4, 4, 0), mime: 'image/png' }, at, '합성'), 'IHDR 길이 0').toThrow(TypeError);
    for (const [w, h] of [[2 ** 31, 1], [1, 2 ** 31], [2 ** 32 - 1, 1], [1, 2 ** 32 - 1]]) expect(() => placeImage(c, { data: pngHead(w, h), mime: 'image/png' }, at, '합성'), `${w}×${h}`).toThrow(TypeError);
    // 명세 안 크기라도 칸에 맞추면 한 변이 1 EMU 미만 — 안 보이는 그림
    expect(() => placeImage(c, { data: pngHead(2 ** 31 - 1, 1), mime: 'image/png' }, at, '합성'), '2^31-1 × 1').toThrow(TypeError);
    expect(() => placeImage(c, { data: PNG_1PX, mime: 'image/png' }, { x: 0, y: 0, w: 1e-9, h: 1e-9 }, '합성'), '칸 1e-9px').toThrow(TypeError);
  });

  it('크기를 읽을 수 없는 그림(머리 없음·형식 불일치·0 크기)은 TypeError — 칸에 늘려 넣지 않는다', () => {
    const { c } = kitOf();
    const at = { x: 0, y: 0, w: 10, h: 10 };
    expect(() => placeImage(c, { data: 'AAAA', mime: 'image/png' }, at, '합성')).toThrow(TypeError);
    expect(() => placeImage(c, { data: 'AAAA', mime: 'image/jpeg' }, at, '합성')).toThrow(TypeError);
    expect(() => placeImage(c, { data: JPEG_1PX, mime: 'image/png' }, at, '합성')).toThrow(TypeError);
    expect(() => placeImage(c, { data: PNG_1PX, mime: 'image/jpeg' }, at, '합성')).toThrow(TypeError);
    expect(() => placeImage(c, { data: pngOf(0, 4), mime: 'image/png' }, at, '합성')).toThrow(TypeError);
    expect(() => placeImage(c, { data: jpegOf(3, 0), mime: 'image/jpeg' }, at, '합성')).toThrow(TypeError);
    // 머리가 중간에 끊긴 PNG(서명 + IHDR 일부)
    expect(() => placeImage(c, { data: Buffer.from(PNG_1PX, 'base64').subarray(0, 18).toString('base64'), mime: 'image/png' }, at, '합성')).toThrow(TypeError);
  });

  it('잘못된 값은 TypeError — pptxgenjs 는 던지지 않고 그림을 빼거나 파일 이름을 대체 텍스트로 넣는다', () => {
    const { c } = kitOf();
    const png = { data: PNG_1PX, mime: 'image/png' as const };
    const at = { x: 0, y: 0, w: 10, h: 10 };
    expect(() => placeImage(c, png, at, '')).toThrow(TypeError);
    expect(() => placeImage(c, png, at, '   ')).toThrow(TypeError);
    expect(() => placeImage(c, png, at, undefined as unknown as string)).toThrow(TypeError);
    expect(() => placeImage(c, { data: PNG_1PX, mime: 'image/svg+xml' as never }, at, '합성')).toThrow(TypeError);
    for (const data of ['', 'image/png;base64,' + PNG_1PX, '가나다', 'abc']) expect(() => placeImage(c, { data, mime: 'image/png' }, at, '합성'), data).toThrow(TypeError);
    for (const bad of [{ ...at, w: 0 }, { ...at, h: -1 }, { ...at, x: Number.NaN }, { ...at, y: Infinity }]) expect(() => placeImage(c, png, bad, '합성'), JSON.stringify(bad)).toThrow(TypeError);
  });

  it('도형 이름(name)은 영문 소문자·숫자·- 1~40자만 — 밖이면 TypeError(입력 글이 이름으로 새지 않게)', async () => {
    const { pptx, c } = kitOf();
    const png = { data: PNG_1PX, mime: 'image/png' as const };
    const at = { x: 0, y: 0, w: 10, h: 10 };
    for (const name of ['합성 사진', 'Photo', 'photo 1', 'img:photo', '', 'a'.repeat(41), '사진', 'a\nb']) expect(() => placeImage(c, png, at, '합성', name), JSON.stringify(name)).toThrow(TypeError);
    placeImage(c, png, at, '합성', 'photo-1');
    placeImage(c, png, at, '합성', 'a'.repeat(40));
    expect(pics((await slide1(await bytesOf(pptx))).xml).map((p) => p.name)).toEqual(['img:photo-1', `img:${'a'.repeat(40)}`]);
  });

  it('대체 텍스트 정리 — 줄바꿈·탭은 빈칸 하나, XML 에 못 쓰는 글자(제어 글자·짝 없는 대리 글자)는 지운다', async () => {
    const { pptx, c } = kitOf();
    const png = { data: PNG_1PX, mime: 'image/png' as const };
    const at = { x: 0, y: 0, w: 10, h: 10 };
    placeImage(c, png, at, '조치 전\n사진');
    placeImage(c, png, at, '조치 후\r\n사진\t(합성)');
    placeImage(c, png, at, '합성\u{1}\u{8}\u{B}\u{C}\u{1F}\u{FFFE}\u{FFFF}\u{D800}사진');
    drawIcon(c, 'forklift', { x: 0, y: 0, size: 48 }, { color: 'ink', alt: '지게차\n\u0007위험' });
    const { xml } = await slide1(await bytesOf(pptx));
    expect(pics(xml).map((p) => p.descr)).toEqual(['조치 전 사진', '조치 후 사진 (합성)', '합성사진', '지게차 위험']);
    // 장 XML 에 XML 1.0 금지 글자가 없다(파일이 열린다)
    expect(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/u.test(xml)).toBe(false);
    // 지우고 나서 빈 칸이면 TypeError
    expect(() => placeImage(c, png, at, '\u0001\u0002')).toThrow(TypeError);
    expect(() => placeImage(c, png, at, '\r\n\t')).toThrow(TypeError);
    expect(() => drawIcon(c, 'forklift', { x: 0, y: 0, size: 48 }, { color: 'ink', alt: '\u0007' })).toThrow(TypeError);
  });
});

describe('아이콘 배치(drawIcon)', () => {
  it('프리셋 색 이름이나 hex 로 칠하고, 대체 텍스트를 안 주면 아이콘 한국어 이름', async () => {
    const { pptx, kit, c } = kitOf();
    drawIcon(c, 'forklift', { x: 100, y: 200, size: 96 }, { color: 'accent', alt: '지게차 충돌 위험' });
    drawIcon(c, 'hard-hat', { x: 300, y: 200, size: 64 }, { color: '1A1A1A' });
    const { zip, xml, media } = await slide1(await bytesOf(pptx));
    const ps = pics(xml);
    expect(ps.map((p) => [p.name, p.descr])).toEqual([
      ['icon:forklift', '지게차 충돌 위험'],
      ['icon:hard-hat', '안전모'],
    ]);
    const k = kit.s.k * EMU;
    expect(ps[0].ext[0]).toBe(Math.round(96 * k));
    expect(ps[0].ext[1]).toBe(Math.round(96 * k));
    // 미디어 PNG 의 팔레트 색 = 프리셋 accent
    const want = kit.d.tokens.colors.accent;
    const colors = await Promise.all(media.map(async (m) => {
      const b = Buffer.from(await zip.file(m)!.async('uint8array'));
      return b.subarray(41, 44).toString('hex').toUpperCase();
    }));
    expect(colors.sort()).toEqual([want, '1A1A1A'].sort());
  });

  it('없는 아이콘·없는 색 이름·잘못된 hex 는 TypeError', () => {
    const { c } = kitOf();
    const at = { x: 0, y: 0, size: 48 };
    expect(() => drawIcon(c, 'constructor' as never, at, { color: 'ink' })).toThrow(TypeError);
    expect(() => drawIcon(c, 'forklift', at, { color: 'toString' })).toThrow(TypeError);
    expect(() => drawIcon(c, 'forklift', at, { color: '#1A1A1A' })).toThrow(TypeError);
    expect(() => drawIcon(c, 'forklift', { ...at, size: 0 }, { color: 'ink' })).toThrow(TypeError);
  });
});

describe('결과 주민번호 검사 — 그림 대체 텍스트', () => {
  it('docHasRrn(pptx) 가 그림 descr 의 번호 모양을 잡는다(장 글에 없어도)', async () => {
    const { pptx, c } = kitOf();
    placeImage(c, { data: PNG_1PX, mime: 'image/png' }, { x: 0, y: 0, w: 10, h: 10 }, '합성 900101-1234567');
    expect(await docHasRrn(await bytesOf(pptx), 'pptx')).toBe(true);
  });

  it('번호 모양이 없는 대체 텍스트는 걸지 않는다(오탐 없음)', async () => {
    const { pptx, c } = kitOf();
    placeImage(c, { data: PNG_1PX, mime: 'image/png' }, { x: 0, y: 0, w: 10, h: 10 }, '합성 사진 2026-12-03');
    drawIcon(c, 'forklift', { x: 0, y: 0, size: 48 }, { color: 'ink' });
    expect(await docHasRrn(await bytesOf(pptx), 'pptx')).toBe(false);
  });

  it('작은따옴표 속성·title 속성도 본다', async () => {
    const zip = new JSZip();
    zip.file('ppt/slides/slide1.xml', `<p:sld><p:cSld><p:spTree><p:pic><p:nvPicPr><p:cNvPr id='2' name='x' title='합성 900101-1234567'/></p:nvPicPr></p:pic></p:spTree></p:cSld></p:sld>`);
    expect(await docHasRrn(await zip.generateAsync({ type: 'uint8array' }), 'pptx')).toBe(true);
  });

  /** p:cNvPr 하나짜리 장 XML 로 만든 pptx 바이트 */
  const cnvprDeck = async (attrs: string) => {
    const zip = new JSZip();
    zip.file('ppt/slides/slide1.xml', `<p:sld><p:cSld><p:spTree><p:pic><p:nvPicPr><p:cNvPr id="2" ${attrs}/></p:nvPicPr></p:pic></p:spTree></p:cSld></p:sld>`);
    return zip.generateAsync({ type: 'uint8array' });
  };

  it('속성값 안 날 줄바꿈·탭은 읽는 쪽(XML 속성값 정규화)처럼 빈칸으로 보고 잡는다 — &#10; 문자 참조 뒤로 이어진 번호도 잡는다', async () => {
    for (const v of ['합성 900101-\n1234567', '합성 900101\n-1234567', '합성 900101\n1234567', '합성 900101\r\n1234567', '합성 900101-\r1234567', '합성 900101\t1234567'])
      expect(await docHasRrn(await cnvprDeck(`name="x" descr="${v}"`), 'pptx'), JSON.stringify(v)).toBe(true);
    // A character reference preserves the newline. The explicit dash joins the halves.
    expect(await docHasRrn(await cnvprDeck('name="x" descr="합성 900101-&#10;1234567"'), 'pptx')).toBe(true);
  });

  it('도형 이름(cNvPr name)도 본다', async () => {
    expect(await docHasRrn(await cnvprDeck('name="img:900101-1234567"'), 'pptx')).toBe(true);
    expect(await docHasRrn(await cnvprDeck("name='합성 900101-1234567'"), 'pptx')).toBe(true);
    expect(await docHasRrn(await cnvprDeck('name="img:photo-1" descr="합성 사진 2026-12-03"'), 'pptx')).toBe(false);
  });

  it('placeImage·drawIcon 으로 만든 덱 — 줄바꿈 낀 대체 텍스트·숫자 이름의 번호도 잡는다', async () => {
    const png = { data: PNG_1PX, mime: 'image/png' as const };
    const at = { x: 0, y: 0, w: 10, h: 10 };
    const cases: [string, (c: ReturnType<typeof kitOf>['c']) => void][] = [
      ['alt LF 사이', (c) => placeImage(c, png, at, '합성 900101-\n1234567')],
      ['alt LF 앞', (c) => placeImage(c, png, at, '합성 900101\n-1234567')],
      ['alt CRLF', (c) => placeImage(c, png, at, '합성 900101\r\n1234567')],
      ['drawIcon alt LF', (c) => drawIcon(c, 'forklift', { x: 0, y: 0, size: 48 }, { color: 'ink', alt: '지게차 900101\n1234567' })],
      ['name 숫자', (c) => placeImage(c, png, at, '합성 사진', '900101-1234567')],
    ];
    for (const [why, put] of cases) {
      const { pptx, c } = kitOf();
      put(c);
      expect(await docHasRrn(await bytesOf(pptx), 'pptx'), why).toBe(true);
    }
  });
});

describe('그림 배치 — 사진 정리·EXIF 방향(사진 조각)', () => {
  /** 덱 안 모든 항목(장·미디어·rels·문서 속성)을 풀어 마커 글을 찾는다 */
  async function allEntries(bytes: Uint8Array): Promise<Buffer[]> {
    const zip = await JSZip.loadAsync(bytes);
    return Promise.all(Object.keys(zip.files).filter((n) => !zip.files[n].dir).map(async (n) => Buffer.from(await zip.file(n)!.async('uint8array'))));
  }
  const xfrmOf = (xml: string) => {
    const x = xml.match(/<p:pic>[\s\S]*?<a:xfrm([^>]*)>/)![1];
    return { rot: Number(x.match(/rot="(-?\d+)"/)?.[1] ?? 0) / 60000, flipH: /flipH="1"/.test(x), flipV: /flipV="1"/.test(x) };
  };

  it('실을 때 EXIF·XMP·COM·MPF·꼬리(JPEG)와 글·eXIf·꼬리(PNG)를 걷어 낸다 — 덱 어디에도 기기·위치 글이 없다', async () => {
    const { pptx, c } = kitOf();
    placeImage(c, { data: await phoneJpeg(8, 6), mime: 'image/jpeg' }, { x: 0, y: 0, w: 300, h: 300 }, '합성 현장 사진');
    placeImage(c, { data: await taggedPng(6, 4), mime: 'image/png' }, { x: 400, y: 0, w: 300, h: 300 }, '합성 현장 사진');
    const bytes = await bytesOf(pptx);
    for (const b of await allEntries(bytes)) expect(leaks(b)).toEqual([]);
    const { zip, media } = await slide1(bytes);
    expect((await decodeMedia(zip, media)).map(([, w, h]) => [w, h]).sort()).toEqual([[6, 4], [8, 6]]);
    for (const m of media) expect((await sharp(Buffer.from(await zip.file(m)!.async('uint8array'))).metadata()).exif, m).toBeUndefined();
  });

  it('EXIF 방향 1~8 → 도형 뒤집기·회전(뒤집기 먼저, 회전 나중 — DrawingML xfrm). 표는 렌더 실측으로 정했다', async () => {
    const want: Record<number, { rot: number; flipH: boolean; flipV: boolean }> = {
      1: { rot: 0, flipH: false, flipV: false },
      2: { rot: 0, flipH: true, flipV: false },
      3: { rot: 180, flipH: false, flipV: false },
      4: { rot: 0, flipH: false, flipV: true },
      5: { rot: 270, flipH: true, flipV: false },
      6: { rot: 90, flipH: false, flipV: false },
      7: { rot: 90, flipH: true, flipV: false },
      8: { rot: 270, flipH: false, flipV: false },
    };
    const base = await rgbJpeg(4, 2);
    for (let o = 1; o <= 8; o++) {
      const { pptx, c } = kitOf();
      placeImage(c, { data: jpegWith(base, [exifSeg(tiff({ orientation: o }))]).toString('base64'), mime: 'image/jpeg' }, { x: 0, y: 0, w: 300, h: 300 }, '합성');
      expect(xfrmOf((await slide1(await bytesOf(pptx))).xml), `방향 ${o}`).toEqual(want[o]);
    }
  });

  it('방향 5~8 은 보이는 가로세로가 바뀐다 — 회전 전 상자(ext)는 저장 비율, 회전한 모습이 칸 안 가운데에 든다', async () => {
    const base = await rgbJpeg(4, 2);
    for (const o of [6, 8, 5, 7]) {
      const { pptx, kit, c } = kitOf();
      placeImage(c, { data: jpegWith(base, [exifSeg(tiff({ orientation: o }))]).toString('base64'), mime: 'image/jpeg' }, { x: 300, y: 0, w: 300, h: 200 }, '합성');
      const [p] = pics((await slide1(await bytesOf(pptx))).xml);
      const k = kit.s.k * EMU;
      // 보이는 모습 2:4(세로) → 칸 300×200 에 100×200. 회전 전 상자는 200×100, 중심 (450, 100) — 회전을 안 하면 300×150 이 (300, 25) 에 놓인다
      const got = [p.off[0], p.off[1], p.ext[0], p.ext[1]];
      [350, 50, 200, 100].forEach((v, i) => expect(Math.abs(got[i] - v * k), `방향 ${o} [${i}]`).toBeLessThanOrEqual(2));
    }
    // 방향 3(180°)은 가로세로 그대로
    const { pptx, kit, c } = kitOf();
    placeImage(c, { data: jpegWith(base, [exifSeg(tiff({ orientation: 3 }))]).toString('base64'), mime: 'image/jpeg' }, { x: 300, y: 0, w: 300, h: 200 }, '합성');
    const [p] = pics((await slide1(await bytesOf(pptx))).xml);
    const k = kit.s.k * EMU;
    [300, 25, 300, 150].forEach((v, i) => expect(Math.abs([p.off[0], p.off[1], p.ext[0], p.ext[1]][i] - v * k)).toBeLessThanOrEqual(2));
  });

  it('placeImageIn — 인치 칸(기본 판 덱용)도 같은 규칙. px 판은 배율만 다르다', async () => {
    const a = kitOf();
    placeImageIn(a.c.slide, { data: pngOf(4, 2), mime: 'image/png' }, { x: 1, y: 2, w: 2, h: 2 }, '합성', 'site');
    const [p] = pics((await slide1(await bytesOf(a.pptx))).xml);
    expect(p.name).toBe('img:site');
    [1, 2.5, 2, 1].forEach((v, i) => expect(Math.abs([p.off[0], p.off[1], p.ext[0], p.ext[1]][i] - v * EMU)).toBeLessThanOrEqual(2));
    expect(() => placeImageIn(a.c.slide, { data: 'AAAA', mime: 'image/png' }, { x: 0, y: 0, w: 1, h: 1 }, '합성')).toThrow(TypeError);
  });
});
