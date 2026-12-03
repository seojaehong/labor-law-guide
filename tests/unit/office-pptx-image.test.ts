// 장에 그림 넣기 — 덱 공용 그리기 층(design/deck.ts)의 그림·아이콘 배치. 좌표·크기는 1920×1080 시안 px, 대체 텍스트 필수.
// 결과 주민번호 검사(k-labor docHasRrn)가 그림 대체 텍스트(p:cNvPr descr)도 본다.
import { describe, expect, it } from 'vitest';
import zlib from 'node:zlib';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { getDeckDesign } from '../../src/lib/office/pptx/design';
import { drawIcon, pickLayout, placeImage, type ImageBox, type ImageMime, type Kit } from '../../src/lib/office/pptx/design/deck';
import type { DeckPptx, DeckSlide } from '../../src/lib/office/pptx/design/slide-types';
import { docHasRrn } from '../../tools/k-labor/lib/common.mjs';
import { PNG_1PX } from './office-pptx-decks.fixture';

const EMU = 914400;
/** 1×1 점진(SOF2) JPEG */
const JPEG_1PX = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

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
/** JPEG_1PX 의 프레임 머리(SOF2) 크기만 w × h 로 바꾼 것 — 머리에서 크기를 읽는지 보는 용도 */
function jpegOf(w: number, h: number): string {
  const b = Buffer.from(JPEG_1PX, 'base64');
  const at = b.indexOf(Buffer.from([0xff, 0xc2]));
  b.writeUInt16BE(h, at + 5);
  b.writeUInt16BE(w, at + 7);
  return b.toString('base64');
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

  it('JPEG 도 받는다', async () => {
    const { pptx, c } = kitOf();
    placeImage(c, { data: JPEG_1PX, mime: 'image/jpeg' }, { x: 0, y: 0, w: 10, h: 10 }, '합성 그림');
    const { media } = await slide1(await bytesOf(pptx));
    expect(media.some((m) => /\.jpe?g$/.test(m))).toBe(true);
  });

  it('비율 맞춤 — 원본 가로세로 비율 그대로 칸 안 가운데에 둔다(늘리지 않는다, 크기는 PNG·JPEG 머리에서 읽는다)', async () => {
    const cases: [string, { data: string; mime: ImageMime }, ImageBox, [number, number, number, number]][] = [
      ['정사각 PNG → 가로로 긴 칸', { data: pngOf(4, 4), mime: 'image/png' }, { x: 120, y: 240, w: 300, h: 150 }, [195, 240, 150, 150]],
      ['가로 2:1 PNG → 정사각 칸', { data: pngOf(4, 2), mime: 'image/png' }, { x: 0, y: 100, w: 200, h: 200 }, [0, 150, 200, 100]],
      ['세로 1:3 JPEG → 정사각 칸', { data: jpegOf(1, 3), mime: 'image/jpeg' }, { x: 300, y: 0, w: 300, h: 300 }, [400, 0, 100, 300]],
      ['같은 비율 PNG → 칸 그대로', { data: pngOf(6, 3), mime: 'image/png' }, { x: 10, y: 20, w: 400, h: 200 }, [10, 20, 400, 200]],
    ];
    for (const [why, img, at, want] of cases) {
      const { pptx, kit, c } = kitOf();
      placeImage(c, img, at, '합성 그림');
      const { xml } = await slide1(await bytesOf(pptx));
      const [p] = pics(xml);
      const k = kit.s.k * EMU;
      const got = [p.off[0], p.off[1], p.ext[0], p.ext[1]];
      want.forEach((v, i) => expect(Math.abs(got[i] - v * k), `${why} [${i}] ${got[i]} ≠ ${v * k}`).toBeLessThanOrEqual(2));
      // 자르기·늘리기 없음 — srcRect 가 있다면 전부 0
      for (const m of xml.matchAll(/<a:srcRect ([^/]*)\/>/g)) expect(m[1].match(/"(-?\d+)"/g)?.every((q) => q === '"0"'), why).toBe(true);
    }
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
});
