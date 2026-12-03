// 사진 읽기·정리(readPhoto) — 덱에 실을 때 보조 덩어리(글·위치·기기 정보)를 걷어 내고 EXIF 방향을 먼저 읽는다.
// 입력 검사 단계와 그리기(placeImage)가 같은 함수를 쓴다. 시험 그림은 전부 합성(sharp 로 그리고 마커 글을 끼운다).
import { describe, expect, it } from 'vitest';
import zlib from 'node:zlib';
// 시험 전용 디코더·인코더 — 엔진은 sharp 를 쓰지 않는다
import sharp from 'sharp';
import { readPhoto, sniffPhotoMime, type Photo } from '../../src/lib/office/pptx/photo';
import { PNG_1PX } from './office-pptx-decks.fixture';
import { exifSeg, jpegSegs, jpegWith, leaks, pngChunk, pngChunks, pngWith, rgbJpeg, rgbPng, seg, tiff } from './office-pptx-photo.fixture';

const ok = (r: Photo | string): Photo => {
  if (typeof r === 'string') throw new Error(`readPhoto 실패: ${r}`);
  return r;
};
const bytesOf = (p: Photo) => Buffer.from(p.data, 'base64');

describe('readPhoto — PNG 정리', () => {
  it('필수·색 덩어리만 남기고 글·EXIF·시각 덩어리와 IEND 뒤 꼬리를 버린다 — 디코더가 그대로 읽는다', async () => {
    const base = await rgbPng(6, 4);
    const extra = [
      pngChunk('tEXt', Buffer.from('Comment\u0000SYNTH-TEXT 900101-1234567', 'latin1')),
      pngChunk('zTXt', Buffer.concat([Buffer.from('Comment\u0000\u0000', 'latin1'), zlib.deflateSync(Buffer.from('SYNTH-ZTXT'))])),
      pngChunk('iTXt', Buffer.from('Comment\u0000\u0000\u0000\u0000\u0000SYNTH-ITXT', 'latin1')),
      pngChunk('eXIf', tiff({ orientation: 1, make: 'SYNTHCAM', model: 'SYNTH-MODEL' })),
      pngChunk('tIME', Buffer.from([7, 234, 12, 3, 1, 2, 3])),
      pngChunk('pHYs', Buffer.from([0, 0, 11, 19, 0, 0, 11, 19, 1])),
      pngChunk('gAMA', Buffer.from([0, 0, 177, 143])),
      pngChunk('sRGB', Buffer.from([0])),
    ];
    const src = pngWith(base, extra, Buffer.from('SYNTH-TAIL after IEND', 'latin1'));
    const p = ok(readPhoto(src.toString('base64'), 'image/png'));
    const out = bytesOf(p);
    expect(p.mime).toBe('image/png');
    expect([p.w, p.h, p.orientation]).toEqual([6, 4, 1]);
    expect(pngChunks(out).map((c) => c.type)).toEqual(['IHDR', 'gAMA', 'sRGB', 'IDAT', 'IEND']);
    expect(leaks(out)).toEqual([]);
    expect(out.includes(Buffer.from('900101'))).toBe(false);
    const meta = await sharp(out).metadata();
    expect([meta.width, meta.height, meta.exif]).toEqual([6, 4, undefined]);
    // 픽셀은 그대로
    expect(await sharp(out).raw().toBuffer()).toEqual(await sharp(base).raw().toBuffer());
  });

  it('PNG eXIf 의 방향을 버리기 전에 읽는다(Exif 머리 있든 없든)', () => {
    const base = Buffer.from(PNG_1PX, 'base64');
    expect(ok(readPhoto(pngWith(base, [pngChunk('eXIf', tiff({ orientation: 6 }))]).toString('base64'))).orientation).toBe(6);
    const withHead = Buffer.concat([Buffer.from('Exif\u0000\u0000', 'latin1'), tiff({ orientation: 8, le: true })]);
    expect(ok(readPhoto(pngWith(base, [pngChunk('eXIf', withHead)]).toString('base64'))).orientation).toBe(8);
  });

  it('PLTE·tRNS(팔레트 PNG)·iCCP·cHRM 은 남긴다', async () => {
    const pal = await sharp({ create: { width: 3, height: 3, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.5 } } }).png({ palette: true }).toBuffer();
    const extra = [pngChunk('cHRM', Buffer.alloc(32, 1)), pngChunk('iCCP', Buffer.concat([Buffer.from('icc\u0000\u0000', 'latin1'), zlib.deflateSync(Buffer.alloc(16))]))];
    const out = bytesOf(ok(readPhoto(pngWith(pal, extra).toString('base64'), 'image/png')));
    const types = pngChunks(out).map((c) => c.type);
    for (const t of ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'cHRM', 'iCCP']) expect(types, t).toContain(t);
  });
});

describe('readPhoto — JPEG 정리', () => {
  it('APP1(EXIF·XMP)·APP3~13·APP15·COM·ICC 아닌 APP2(MPF)·JFXX·EOI 뒤 꼬리를 버린다 — 위치·기기 글이 남지 않는다', async () => {
    const base = await rgbJpeg(8, 6);
    const segs = [
      exifSeg(tiff({ orientation: 1, make: 'SYNTHCAM', model: 'SYNTH-MODEL', gpsText: 'SYNTH-GPS 37.5665N' })),
      seg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\u0000<x:xmpmeta>SYNTH-XMP GPSLatitude</x:xmpmeta>', 'latin1')),
      seg(0xe2, Buffer.from('MPF\u0000SYNTH-MPF', 'latin1')),
      seg(0xe5, Buffer.from('SYNTH-APP5', 'latin1')),
      seg(0xef, Buffer.from('SYNTH-APP5 15', 'latin1')),
      seg(0xe0, Buffer.from('JFXX\u0000\u0010SYNTH-JFXX', 'latin1')),
      seg(0xfe, Buffer.from('SYNTH-COM 900101-1234567', 'latin1')),
    ];
    // EOI 뒤 꼬리 — 휴대폰 모션 포토·MPF 처럼 두 번째 JPEG(자기 EXIF 포함)
    const tail = jpegWith(base, [exifSeg(tiff({ make: 'SYNTH-TAIL' }))]);
    const src = jpegWith(base, segs, tail);
    const p = ok(readPhoto(src.toString('base64'), 'image/jpeg'));
    const out = bytesOf(p);
    expect([p.mime, p.w, p.h]).toEqual(['image/jpeg', 8, 6]);
    expect(leaks(out)).toEqual([]);
    expect(out.includes(Buffer.from('900101'))).toBe(false);
    // 마지막 두 바이트가 EOI — 꼬리 없음
    expect(out.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    expect(out.indexOf(Buffer.from([0xff, 0xd9]))).toBe(out.length - 2);
    const meta = await sharp(out).metadata();
    expect([meta.width, meta.height, meta.exif, meta.xmp]).toEqual([8, 6, undefined, undefined]);
    expect(await sharp(out).raw().toBuffer()).toEqual(await sharp(base).raw().toBuffer());
    // 남은 조각 — APP·COM 은 JFIF APP0 밖에 없다(이 원본은 JFIF 도 없다)
    const apps = jpegSegs(out).filter(([m]) => (m >= 0xe0 && m <= 0xef) || m === 0xfe);
    expect(apps.filter(([m, id]) => !(m === 0xe0 && id.startsWith('JFIF')))).toEqual([]);
  });

  it('JFIF APP0 은 썸네일 없이 16바이트로 다시 쓴다', async () => {
    const base = await rgbJpeg(4, 4);
    // sharp 가 JFIF 를 안 쓰면 직접 끼운다: 썸네일 1×1(RGB 3바이트) 포함
    const jfif = seg(0xe0, Buffer.concat([Buffer.from('JFIF\u0000', 'latin1'), Buffer.from([1, 2, 1, 0, 72, 0, 72, 1, 1]), Buffer.from('SYN', 'latin1')]));
    const noJfif = base[3] === 0xe0 ? Buffer.concat([base.subarray(0, 2), base.subarray(4 + base.readUInt16BE(4))]) : base;
    const out = bytesOf(ok(readPhoto(jpegWith(noJfif, [jfif]).toString('base64'))));
    expect(out.subarray(2, 20)).toEqual(Buffer.from([0xff, 0xe0, 0, 16, ...Buffer.from('JFIF\u0000', 'latin1'), 1, 2, 1, 0, 72, 0, 72, 0, 0]));
    expect(out.includes(Buffer.from('SYN'))).toBe(false);
  });

  it('ICC_PROFILE APP2 는 남기고(넓은 색역 사진의 색), Adobe APP14 는 고정 12바이트로 남긴다(CMYK·YCCK 색 변환 칸)', async () => {
    const icc = await rgbJpeg(4, 4, { icc: true });
    expect(jpegSegs(icc).some(([m, id]) => m === 0xe2 && id.startsWith('ICC_PROFILE'))).toBe(true);
    const out1 = bytesOf(ok(readPhoto(icc.toString('base64'))));
    expect(jpegSegs(out1).some(([m, id]) => m === 0xe2 && id.startsWith('ICC_PROFILE'))).toBe(true);
    expect((await sharp(out1).metadata()).icc).toBeDefined();
    const cmyk = await sharp({ create: { width: 4, height: 4, channels: 3, background: { r: 200, g: 40, b: 40 } } }).toColourspace('cmyk').jpeg().toBuffer();
    // APP14 끝에 글을 덧붙여도 12바이트만 남는다
    const at = cmyk.indexOf(Buffer.from([0xff, 0xee]));
    const len = cmyk.readUInt16BE(at + 2);
    const padded = Buffer.concat([cmyk.subarray(0, at), seg(0xee, Buffer.concat([cmyk.subarray(at + 4, at + 2 + len), Buffer.from('SYNTH-APP5', 'latin1')])), cmyk.subarray(at + 2 + len)]);
    const out2 = bytesOf(ok(readPhoto(padded.toString('base64'))));
    const a14 = out2.indexOf(Buffer.from([0xff, 0xee]));
    expect(a14).toBeGreaterThan(0);
    expect(out2.readUInt16BE(a14 + 2)).toBe(14);
    expect(out2.subarray(a14 + 4, a14 + 9).toString('latin1')).toBe('Adobe');
    expect(leaks(out2)).toEqual([]);
    expect(await sharp(out2).raw().toBuffer()).toEqual(await sharp(cmyk).raw().toBuffer());
  });

  it('점진(progressive) JPEG — 스캔 사이 마커(DHT 등)까지 훑어 그대로 싣는다', async () => {
    const base = await rgbJpeg(16, 9, { progressive: true });
    const out = bytesOf(ok(readPhoto(jpegWith(base, [seg(0xfe, Buffer.from('SYNTH-COM', 'latin1'))]).toString('base64'))));
    expect(leaks(out)).toEqual([]);
    expect((await sharp(out).metadata()).isProgressive).toBe(true);
    expect(await sharp(out).raw().toBuffer()).toEqual(await sharp(base).raw().toBuffer());
  });
});

describe('readPhoto — EXIF 방향', () => {
  it('1~8 을 바이트 순서(II·MM) 둘 다 읽는다. 범위 밖·형식 다름·깨진 EXIF 는 1(사진은 받는다)', async () => {
    const base = await rgbJpeg(4, 2);
    for (let o = 1; o <= 8; o++)
      for (const le of [false, true]) expect(ok(readPhoto(jpegWith(base, [exifSeg(tiff({ orientation: o, le }))]).toString('base64'))).orientation, `${o} ${le}`).toBe(o);
    const one = (segs: Buffer[]) => ok(readPhoto(jpegWith(base, segs).toString('base64'))).orientation;
    expect(one([exifSeg(tiff({ orientation: 9 }))])).toBe(1);
    expect(one([exifSeg(tiff({ orientation: 0 }))])).toBe(1);
    expect(one([exifSeg(tiff({ orientation: 6, orientationType: 4 }))]), 'SHORT 아님').toBe(1);
    expect(one([exifSeg(Buffer.from('MM\u0000*ÿÿÿÿ', 'latin1'))]), 'IFD 위치가 밖').toBe(1);
    expect(one([exifSeg(Buffer.from('XX', 'latin1'))]), '머리 깨짐').toBe(1);
    expect(one([])).toBe(1);
    // 첫 Exif 조각의 값을 쓴다
    expect(one([exifSeg(tiff({ orientation: 6 })), exifSeg(tiff({ orientation: 3 }))])).toBe(6);
  });
});

describe('readPhoto — 실패 사유(입력 검사 단계에서 INVALID_ARGS 로 돌릴 글)', () => {
  it('base64 아님·PNG·JPEG 아님·mime 과 바이트 형식 다름·받지 않는 mime', async () => {
    const jpg = (await rgbJpeg(2, 2)).toString('base64');
    for (const [data, mime] of [
      ['', undefined],
      ['가나다', undefined],
      ['image/png;base64,' + PNG_1PX, undefined],
      [PNG_1PX.replace(/=+$/, ''), undefined],
      [Buffer.from('GIF89a\u0001\u0000\u0001\u0000', 'latin1').toString('base64'), undefined],
      [PNG_1PX, 'image/jpeg'],
      [jpg, 'image/png'],
      [PNG_1PX, 'image/gif'],
      [PNG_1PX, 'image/jpg'],
      [123, undefined],
    ] as [unknown, unknown][]) {
      const r = readPhoto(data, mime);
      expect(typeof r, JSON.stringify([String(data).slice(0, 20), mime])).toBe('string');
    }
  });

  it('깨진 PNG — 잘린 덩어리·IHDR 이 처음 아님·IEND·IDAT 없음·0 크기·2^31 이상', async () => {
    const png = Buffer.from(PNG_1PX, 'base64');
    const cs = pngChunks(png);
    const bad: [string, Buffer][] = [
      ['잘림', png.subarray(0, png.length - 6)],
      ['IEND 없음', Buffer.concat([png.subarray(0, 8), ...cs.filter((c) => c.type !== 'IEND').map((c) => c.raw)])],
      ['IDAT 없음', Buffer.concat([png.subarray(0, 8), ...cs.filter((c) => c.type !== 'IDAT').map((c) => c.raw)])],
      ['IHDR 이 처음 아님', Buffer.concat([png.subarray(0, 8), pngChunk('gAMA', Buffer.alloc(4)), ...cs.map((c) => c.raw)])],
      ['서명만', png.subarray(0, 8)],
    ];
    const head = (w: number, h: number) => {
      const b = Buffer.from(png);
      b.writeUInt32BE(w, 16);
      b.writeUInt32BE(h, 20);
      return b;
    };
    bad.push(['0 크기', head(0, 1)], ['2^31', head(2 ** 31, 1)]);
    for (const [why, b] of bad) expect(typeof readPhoto(b.toString('base64')), why).toBe('string');
  });

  it('깨진 JPEG — 프레임 머리(SOF) 없음·EOI 없음·스캔 없음·조각 길이가 밖·0 크기', async () => {
    const jpg = await rgbJpeg(4, 4);
    const sof = jpg.indexOf(Buffer.from([0xff, 0xc0]));
    const sofLen = jpg.readUInt16BE(sof + 2);
    const sos = jpg.indexOf(Buffer.from([0xff, 0xda]));
    const zero = Buffer.from(jpg);
    zero.writeUInt16BE(0, sof + 5);
    const longSeg = Buffer.from(jpg);
    longSeg.writeUInt16BE(0xfff0, sof + 2);
    const bad: [string, Buffer][] = [
      ['SOF 없음', Buffer.concat([jpg.subarray(0, sof), jpg.subarray(sof + 2 + sofLen)])],
      ['EOI 없음', jpg.subarray(0, jpg.length - 2)],
      ['스캔 없음', Buffer.concat([jpg.subarray(0, sos), Buffer.from([0xff, 0xd9])])],
      ['조각 길이가 밖', longSeg],
      ['0 크기', zero],
      ['SOI 만', Buffer.from([0xff, 0xd8, 0xff])],
    ];
    for (const [why, b] of bad) expect(typeof readPhoto(b.toString('base64')), why).toBe('string');
  });

  it('스캔(SOS)이 프레임 머리(SOF)보다 먼저 — SOF 를 스캔 자료 뒤로 옮긴 JPEG', async () => {
    const jpg = await rgbJpeg(4, 4);
    const sof = jpg.indexOf(Buffer.from([0xff, 0xc0]));
    const sofSeg = jpg.subarray(sof, sof + 2 + jpg.readUInt16BE(sof + 2));
    const noSof = Buffer.concat([jpg.subarray(0, sof), jpg.subarray(sof + sofSeg.length)]);
    const late = Buffer.concat([noSof.subarray(0, noSof.length - 2), sofSeg, Buffer.from([0xff, 0xd9])]);
    expect(readPhoto(late.toString('base64'))).toMatch(/SOF/);
  });
});

describe('sniffPhotoMime', () => {
  it('mime 을 안 주면 바이트로 판정한다', async () => {
    expect(sniffPhotoMime(PNG_1PX)).toBe('image/png');
    expect(sniffPhotoMime((await rgbJpeg(2, 2)).toString('base64'))).toBe('image/jpeg');
    expect(sniffPhotoMime('R0lGODlh')).toBe(null);
    expect(ok(readPhoto((await rgbJpeg(2, 2)).toString('base64'))).mime).toBe('image/jpeg');
  });
});
