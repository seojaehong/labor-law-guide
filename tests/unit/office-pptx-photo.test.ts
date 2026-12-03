// 사진 읽기·정리(readPhoto) — 덱에 실을 때 보조 덩어리(글·위치·기기 정보)를 걷어 내고 EXIF 방향을 먼저 읽는다.
// 입력 검사 단계와 그리기(placeImage)가 같은 함수를 쓴다. 시험 그림은 전부 합성(sharp 로 그리고 마커 글을 끼운다).
import { describe, expect, it } from 'vitest';
import zlib from 'node:zlib';
// 시험 전용 디코더·인코더 — 엔진은 sharp 를 쓰지 않는다
import sharp from 'sharp';
import { deckPhotoErrors, isReadPhoto, readDeckPhotos, readPhoto, sniffPhotoMime, type Photo } from '../../src/lib/office/pptx/photo';
import { PNG_1PX } from './office-pptx-decks.fixture';
import { exifSeg, iccProfile, iccpChunk, iccSegs, jpegDrop, jpegEdit, jpegSegs, jpegWith, leaks, pngChunk, pngChunks, pngWith, pngWithIhdr, rgbJpeg, rgbPng, seg, tiff } from './office-pptx-photo.fixture';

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
    // G4 4 — iCCP 는 풀어서 ICC 머리('acsp')를 확인한다. 예전 견본(0 16바이트)은 프로필이 아니라 이제 버린다
    const extra = [pngChunk('cHRM', Buffer.alloc(32, 1)), iccpChunk(iccProfile(132))];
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
    // G4 7 — LONG(4)·개수 1 도 읽는다(예전에는 1). 그 밖 형식(ASCII 등)은 1
    expect(one([exifSeg(tiff({ orientation: 6, orientationType: 4 }))]), 'LONG').toBe(6);
    expect(one([exifSeg(tiff({ orientation: 6, orientationType: 4, le: true }))]), 'LONG II').toBe(6);
    expect(one([exifSeg(tiff({ orientation: 6, orientationType: 2 }))]), 'ASCII').toBe(1);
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
    // 성분 대조 같은 뒷 검사도 이 입력을 거절하므로 문구까지 본다(순서 검사를 지워도 시험이 잡게 — G4 17 변이)
    expect(readPhoto(late.toString('base64'))).toBe('JPEG 프레임 머리(SOF)가 스캔보다 먼저 없다');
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

// ── G4 검수 반영

describe('readPhoto — 입력 꼴(G4 1·14): mime 대소문자·별칭·빈 글, base64 줄바꿈, 글자 아닌 mime', () => {
  it('mime 은 대소문자·앞뒤 빈칸을 가리지 않고 image/jpg·image/pjpeg = image/jpeg, 빈 글 = 없음(바이트로 판정)', async () => {
    const jpg = (await rgbJpeg(2, 2)).toString('base64');
    for (const m of ['image/jpg', 'image/pjpeg', 'IMAGE/JPEG', ' image/jpeg ', '']) expect(ok(readPhoto(jpg, m)).mime, m).toBe('image/jpeg');
    for (const m of ['Image/PNG', ' image/png\n', '']) expect(ok(readPhoto(PNG_1PX, m)).mime, m).toBe('image/png');
    // 별칭이어도 바이트와 다르면 거절
    expect(readPhoto(PNG_1PX, 'image/jpg')).toMatch(/다르다/);
  });

  it('base64 안 줄바꿈·빈칸(메일·편집기가 76자마다 넣는 것)은 지우고 읽는다 — 데이터 URL 머리는 계속 거절', async () => {
    const jpg = (await rgbJpeg(20, 20)).toString('base64');
    const wrapped = `${jpg.replace(/(.{76})/g, '$1\r\n')}\n`;
    expect(wrapped).toContain('\r\n');
    expect(ok(readPhoto(wrapped)).data).toBe(ok(readPhoto(jpg)).data);
    expect(ok(readPhoto(` ${PNG_1PX.slice(0, 10)} \t${PNG_1PX.slice(10)}`)).w).toBe(1);
    expect(readPhoto(`data:image/png;base64,${PNG_1PX}`)).toMatch(/base64/);
    expect(readPhoto(' \r\n ')).toMatch(/base64/);
  });

  it('글자 아닌 mime(객체·기호·수·배열) — 던지지 않고 실패 사유, 값은 글에 옮기지 않는다', () => {
    const evil = {
      toString() {
        throw new Error('SYNTH-THROW');
      },
    };
    for (const m of [evil, Symbol('x'), 5, true, ['image/png']]) expect(readPhoto(PNG_1PX, m), typeof m).toBe('mime 은 글자여야 한다(image/png·image/jpeg)');
    expect(deckPhotoErrors([{ itemId: 'H-1', side: 'site', data: PNG_1PX, mime: evil }], ['site'])).toEqual(['photos[0](H-1): mime 은 글자여야 한다(image/png·image/jpeg)']);
  });
});

describe('readPhoto — PNG·JPEG 아닌 형식은 형식 이름과 바꿔 넣을 길을 알린다(G4 21)', () => {
  const HEIC = '아이폰 HEIC 사진입니다 — JPEG 로 바꿔 넣어 주세요(아이폰 설정 > 카메라 > 포맷 > 높은 호환성, 또는 사진 앱에서 공유 시 JPEG)';
  /** ISO BMFF 머리 — ftyp(주 브랜드·호환 브랜드) + 빈 meta 상자 */
  const ftyp = (major: string, ...compat: string[]) => {
    const n = 16 + 4 * compat.length;
    const b = Buffer.alloc(n + 8);
    b.writeUInt32BE(n, 0);
    b.write('ftyp', 4, 'latin1');
    b.write(major, 8, 'latin1');
    compat.forEach((c, i) => b.write(c, 16 + 4 * i, 'latin1'));
    b.writeUInt32BE(8, n);
    b.write('meta', n + 4, 'latin1');
    return b.toString('base64');
  };

  it('아이폰 HEIC·HEIF(ftyp heic·heix·mif1·msf1 …) — mime 을 image/heic 로 줘도 형식 안내가 먼저', () => {
    for (const d of [ftyp('heic', 'mif1', 'heic'), ftyp('heix', 'mif1'), ftyp('mif1', 'heic'), ftyp('msf1', 'msf1', 'hevc'), ftyp('mif1', 'mif1', 'miaf'), ftyp('hevc')]) expect(readPhoto(d)).toBe(HEIC);
    expect(readPhoto(ftyp('heic', 'mif1'), 'image/heic')).toBe(HEIC);
    expect(deckPhotoErrors([{ itemId: 'H-1', side: 'site', data: ftyp('heic', 'mif1') }], ['site'])).toEqual([`photos[0](H-1): ${HEIC}`]);
    // 영상(mp4)은 그림 형식으로 잘못 알리지 않는다
    expect(readPhoto(ftyp('isom', 'mp41'))).toBe('사진이 PNG·JPEG 가 아니다');
  });

  it('AVIF·WebP·GIF·TIFF·BMP — 형식 이름 + PNG·JPEG 로 바꿔 넣으라는 안내', async () => {
    const img = () => sharp({ create: { width: 2, height: 2, channels: 3, background: { r: 200, g: 40, b: 40 } } });
    const bmp = Buffer.alloc(58);
    bmp.write('BM', 0, 'latin1');
    bmp.writeUInt32LE(58, 2);
    bmp.writeUInt32LE(54, 10);
    bmp.writeUInt32LE(40, 14);
    const cases: [string, Buffer][] = [
      ['AVIF', await img().avif().toBuffer()],
      ['WebP', await img().webp().toBuffer()],
      ['GIF', await img().gif().toBuffer()],
      ['TIFF', await img().tiff().toBuffer()],
      ['TIFF', Buffer.from('MM\u0000*\u0000\u0000\u0000\u0008', 'latin1')],
      ['BMP', bmp],
    ];
    for (const [name, b] of cases) expect(readPhoto(b.toString('base64')), name).toMatch(new RegExp(`^${name} (사진|그림)입니다.* — PNG·JPEG 로 바꿔 넣어 주세요`));
    expect(readPhoto(Buffer.from('BMxx', 'latin1').toString('base64'))).toBe('사진이 PNG·JPEG 가 아니다');
  });
});

describe('readPhoto — 화소 상한(G4 6)', () => {
  it('가로×세로 1억 화소를 넘는 머리는 거절(압축 폭탄) — 1억 화소 정확히는 받는다', async () => {
    const png = pngWithIhdr(await rgbPng(2, 2), (h) => {
      h.writeUInt32BE(20000, 0);
      h.writeUInt32BE(5001, 4);
    });
    expect(readPhoto(png.toString('base64'))).toMatch(/화소/);
    const size = async (w: number, h: number) =>
      jpegEdit(await rgbJpeg(8, 8), 0xc0, (s) => {
        s.writeUInt16BE(h, 5);
        s.writeUInt16BE(w, 7);
        return s;
      }).toString('base64');
    expect(readPhoto(await size(10000, 10001))).toMatch(/화소/);
    expect(ok(readPhoto(await size(10000, 10000))).w).toBe(10000);
  });
});

describe('readPhoto — 방향 읽는 자리(G4 7)', () => {
  it('PNG eXIf 는 첫 IDAT 앞만 읽는다', async () => {
    const base = await rgbPng(2, 2);
    const cs = pngChunks(base);
    const late = Buffer.concat([base.subarray(0, 8), ...cs.slice(0, -1).map((c) => c.raw), pngChunk('eXIf', tiff({ orientation: 6 })), cs[cs.length - 1].raw]);
    expect(ok(readPhoto(late.toString('base64'))).orientation).toBe(1);
  });

  it('JPEG Exif 는 첫 SOS 앞만 읽는다(점진 JPEG 스캔 사이 APP1 은 사진 방향이 아니다)', async () => {
    const pj = await rgbJpeg(16, 9, { progressive: true });
    const sos2 = pj.indexOf(Buffer.from([0xff, 0xda]), pj.indexOf(Buffer.from([0xff, 0xda])) + 2);
    expect(sos2).toBeGreaterThan(0);
    const mid = Buffer.concat([pj.subarray(0, sos2), exifSeg(tiff({ orientation: 6 })), pj.subarray(sos2)]);
    expect(ok(readPhoto(mid.toString('base64'))).orientation).toBe(1);
  });
});

describe('readPhoto — 디코더가 거절하는 구조는 입력 단계에서 거절(G4 3)', () => {
  /** 허프만 표 하나의 길이별 부호 수를 옮겨 부호가 넘치게(총수는 그대로) */
  const overfull = (s: Buffer) => {
    const k = [...Array(16).keys()].find((i) => s[5 + i] >= 2)!;
    s[5 + k] -= 2;
    s[5] += 2;
    return s;
  };

  it('JPEG — 받지 않는 표지: DNL·JPGn·TEM·꼭대기 RST·예약·SOF3(무손실)·SOF9(산술)·SOF 둘', async () => {
    const jpg = await rgbJpeg(8, 8);
    const sof = jpg.subarray(jpg.indexOf(Buffer.from([0xff, 0xc0])), jpg.indexOf(Buffer.from([0xff, 0xc0])) + 2 + jpg.readUInt16BE(jpg.indexOf(Buffer.from([0xff, 0xc0])) + 2));
    const bad: [string, Buffer][] = [
      ['DNL', jpegWith(jpg, [seg(0xdc, Buffer.from([0, 8]))])],
      ['JPG0', jpegWith(jpg, [seg(0xf0, Buffer.from('x'))])],
      ['TEM', jpegWith(jpg, [Buffer.from([0xff, 0x01])])],
      ['RST', jpegWith(jpg, [Buffer.from([0xff, 0xd0])])],
      ['RES', jpegWith(jpg, [seg(0x02, Buffer.from('x'))])],
      ['SOF3', jpegEdit(jpg, 0xc0, (s) => ((s[1] = 0xc3), s))],
      ['SOF9', jpegEdit(jpg, 0xc0, (s) => ((s[1] = 0xc9), s))],
      ['SOF 둘', jpegWith(jpg, [Buffer.from(sof)])],
    ];
    for (const [why, b] of bad) expect(readPhoto(b.toString('base64')), why).toMatch(/^JPEG /);
  });

  it('JPEG — DAC(산술 부호 표)는 허프만 사진에 쓸 데가 없어 버린다', async () => {
    const out = bytesOf(ok(readPhoto(jpegWith(await rgbJpeg(8, 8), [seg(0xcc, Buffer.from([0x00, 0x11]))]).toString('base64'))));
    expect(jpegSegs(out).some(([m]) => m === 0xcc)).toBe(false);
  });

  it('JPEG — 표·칸 확인: DQT·DHT 없음·표 번호 밖·길이 어긋남·허프만 부호 넘침·SOF 정밀도·성분 수·표본 비·SOS 성분·순차 SOS 칸·점진 진행 칸', async () => {
    const jpg = await rgbJpeg(8, 8);
    const pj = await rgbJpeg(16, 16, { progressive: true });
    const grow = (s: Buffer) => Buffer.concat([s.subarray(0, 2), Buffer.from([(s.readUInt16BE(2) + 1) >> 8, (s.readUInt16BE(2) + 1) & 0xff]), s.subarray(4), Buffer.from([0])]);
    const bad: [string, Buffer][] = [
      ['DQT 없음', jpegDrop(jpg, 0xdb)],
      ['DHT 없음', jpegDrop(jpg, 0xc4)],
      ['DQT 표 번호 4', jpegEdit(jpg, 0xdb, (s) => ((s[4] = 0x04), s))],
      ['DQT 정밀도 2', jpegEdit(jpg, 0xdb, (s) => ((s[4] = 0x20), s))],
      ['DQT 길이 어긋남', jpegEdit(jpg, 0xdb, grow)],
      ['DHT 표 번호 4', jpegEdit(jpg, 0xc4, (s) => ((s[4] = (s[4] & 0xf0) | 4), s))],
      ['DHT 길이 어긋남', jpegEdit(jpg, 0xc4, grow)],
      ['DHT 부호 넘침', jpegEdit(jpg, 0xc4, overfull)],
      ['SOF 정밀도 12', jpegEdit(jpg, 0xc0, (s) => ((s[4] = 12), s))],
      ['SOF 성분 2', jpegEdit(jpg, 0xc0, (s) => Buffer.concat([Buffer.from([0xff, 0xc0, 0, 14]), s.subarray(4, 9), Buffer.from([2]), s.subarray(10, 16)]))],
      ['SOF 표본 비 0', jpegEdit(jpg, 0xc0, (s) => ((s[11] = 0x02), s))],
      ['SOF 표본 비 3:2', jpegEdit(jpg, 0xc0, (s) => ((s[11] = 0x31), (s[14] = 0x21), s))],
      ['SOF 양자화 표 미정의', jpegEdit(jpg, 0xc0, (s) => ((s[12] = 3), s))],
      ['SOF 한 변 65,500 넘음', jpegEdit(jpg, 0xc0, (s) => (s.writeUInt16BE(65501, 7), s.writeUInt16BE(8, 5), s))],
      ['SOS 성분 id 없음', jpegEdit(jpg, 0xda, (s) => ((s[5] = 0x77), s))],
      ['SOS 허프만 표 미정의', jpegEdit(jpg, 0xda, (s) => ((s[6] = 0x33), s))],
      ['순차 SOS Se 62', jpegEdit(jpg, 0xda, (s) => ((s[s.length - 2] = 62), s))],
      ['점진 DC 스캔 Se 5', jpegEdit(pj, 0xda, (s) => ((s[s.length - 2] = 5), s))],
      ['점진 Al 14', jpegEdit(pj, 0xda, (s) => ((s[s.length - 1] = 0x0e), s))],
    ];
    for (const [why, b] of bad) expect(readPhoto(b.toString('base64')), why).toMatch(/^JPEG /);
  });

  it('PNG — IHDR 칸(색 종류·비트 깊이 짝·압축·필터·인터레이스)과 필수 덩어리 CRC', async () => {
    const png = await rgbPng(4, 4);
    const ih = (edit: (h: Buffer) => void) => pngWithIhdr(png, edit);
    const flipIdat = Buffer.from(png);
    flipIdat[png.indexOf(Buffer.from('IDAT', 'latin1')) + 6] ^= 0x55;
    const badCrc = (type: string) => {
      const b = Buffer.from(png);
      const at = b.indexOf(Buffer.from(type, 'latin1')) - 4;
      b[at + 8 + b.readUInt32BE(at)] ^= 1;
      return b;
    };
    const bad: [string, Buffer][] = [
      ['색 종류 5', ih((h) => (h[9] = 5))],
      ['RGB 4비트', ih((h) => (h[8] = 4))],
      ['비트 깊이 3', ih((h) => ((h[8] = 3), (h[9] = 0)))],
      ['팔레트 16비트', ih((h) => ((h[8] = 16), (h[9] = 3)))],
      ['압축 1', ih((h) => (h[10] = 1))],
      ['필터 1', ih((h) => (h[11] = 1))],
      ['인터레이스 2', ih((h) => (h[12] = 2))],
      ['IDAT 바이트 바뀜(CRC 틀림)', flipIdat],
      ['IHDR CRC', badCrc('IHDR')],
      ['IEND CRC', badCrc('IEND')],
      ['IEND 길이 1', Buffer.concat([png.subarray(0, png.length - 12), pngChunk('IEND', Buffer.from([0]))])],
      ['IHDR 둘', pngWith(png, [pngChunks(png)[0].raw])],
      ['IDAT zlib 머리 아님', Buffer.concat([png.subarray(0, 8), ...pngChunks(png).map((c) => (c.type === 'IDAT' ? pngChunk('IDAT', Buffer.from('SYNTH not zlib', 'latin1')) : c.raw))])],
    ];
    for (const [why, b] of bad) expect(readPhoto(b.toString('base64')), why).toMatch(/^PNG /);
  });

  it('PNG — 팔레트: 색 종류 3 인데 PLTE 없음·IDAT 뒤·길이가 3의 배수 아님·256 색 넘음은 거절. RGB 의 PLTE(권장 팔레트)는 버린다', async () => {
    const pal = await sharp({ create: { width: 3, height: 3, channels: 3, background: { r: 10, g: 200, b: 30 } } }).png({ palette: true }).toBuffer();
    const cs = pngChunks(pal);
    expect(cs.map((c) => c.type)).toContain('PLTE');
    const rebuild = (map: (c: { type: string; raw: Buffer }) => Buffer[]) => Buffer.concat([pal.subarray(0, 8), ...cs.flatMap(map)]);
    const plte = cs.find((c) => c.type === 'PLTE')!.raw;
    const bad: [string, Buffer][] = [
      ['PLTE 없음', rebuild((c) => (c.type === 'PLTE' || c.type === 'tRNS' ? [] : [c.raw]))],
      ['PLTE 가 IDAT 뒤', rebuild((c) => (c.type === 'PLTE' ? [] : c.type === 'IDAT' ? [c.raw, plte] : [c.raw]))],
      ['PLTE 길이 4', rebuild((c) => (c.type === 'PLTE' ? [pngChunk('PLTE', Buffer.alloc(4))] : [c.raw]))],
      ['PLTE 257색', rebuild((c) => (c.type === 'PLTE' ? [pngChunk('PLTE', Buffer.alloc(257 * 3))] : [c.raw]))],
    ];
    for (const [why, b] of bad) expect(readPhoto(b.toString('base64')), why).toMatch(/^PNG /);
    const rgb = await rgbPng(2, 2);
    const out = bytesOf(ok(readPhoto(pngWith(rgb, [pngChunk('PLTE', Buffer.alloc(6))]).toString('base64'))));
    expect(pngChunks(out).map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
  });

  it('통과한 사진은 디코더가 연다 — 무작위 변형(시드 고정) 각 300개, 통과 ⇒ sharp(failOn none) 가 연다', async () => {
    let seed = 20261204;
    const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
    const ri = (n: number) => Math.floor(rnd() * n);
    const bases: [string, Buffer][] = [
      ['JPEG', jpegWith(await rgbJpeg(64, 48), [exifSeg(tiff({ orientation: 6 })), seg(0xfe, Buffer.from('SYNTH-COM', 'latin1'))])],
      ['점진 JPEG', await rgbJpeg(64, 48, { progressive: true })],
      ['PNG', pngWith(await rgbPng(64, 48), [pngChunk('tEXt', Buffer.from('Comment\u0000SYNTH', 'latin1')), pngChunk('gAMA', Buffer.from([0, 0, 177, 143]))])],
    ];
    for (const [name, base] of bases) {
      let passed = 0;
      const undecodable: string[] = [];
      for (let k = 0; k < 300; k++) {
        const b = Buffer.from(base);
        const op = ri(5);
        let m = b;
        if (op === 0) for (let t = 0, n = 1 + ri(4); t < n; t++) b[ri(b.length)] = ri(256);
        else if (op === 1) m = b.subarray(0, ri(b.length));
        else if (op === 2) {
          const at = b.indexOf(0xff, ri(b.length));
          if (at > 0 && at + 3 < b.length) b.writeUInt16BE(ri(65536), at + 2);
        } else if (op === 3) b.writeUInt32BE(ri(2) ? ri(1 << 20) : 0xffffffff - ri(100), Math.min(8 + ri(Math.max(1, b.length - 12)), b.length - 4));
        else {
          const ins = Buffer.alloc(1 + ri(8));
          for (let i = 0; i < ins.length; i++) ins[i] = ri(2) ? 0xff : ri(256);
          const at = ri(b.length);
          m = Buffer.concat([b.subarray(0, at), ins, b.subarray(at)]);
        }
        const r = readPhoto(m.toString('base64'));
        if (typeof r === 'string') continue;
        passed++;
        try {
          await sharp(Buffer.from(r.data, 'base64'), { failOn: 'none' }).raw().toBuffer();
        } catch (e) {
          undecodable.push(`#${k} op${op} ${String((e as Error).message).split('\n')[0]}`);
        }
      }
      expect(undecodable, name).toEqual([]);
      // 시험이 비지 않게 — 통과한 변형이 있어야 한다(변형이 버리는 덩어리·꼬리에 떨어진 것)
      expect(passed, name).toBeGreaterThanOrEqual(20);
    }
  }, 60_000);
});

describe('readPhoto — 정리 뒤 남는 자리(G4 4)', () => {
  it('PNG 색 덩어리 — 고정 길이(sRGB 1·gAMA 4·cHRM 32)가 아니거나 값이 틀리면 버리고, 처음 것 하나만·PLTE·IDAT 앞에 있을 때만 남긴다', async () => {
    const base = await rgbPng(2, 2);
    const types = async (extra: Buffer[], tailChunks: Buffer[] = []) => {
      const cs = pngChunks(pngWith(base, extra));
      const src = Buffer.concat([base.subarray(0, 8), ...cs.slice(0, -1).map((c) => c.raw), ...tailChunks, cs[cs.length - 1].raw]);
      return pngChunks(bytesOf(ok(readPhoto(src.toString('base64'))))).map((c) => c.type);
    };
    expect(await types([pngChunk('sRGB', Buffer.from([0, 0])), pngChunk('gAMA', Buffer.alloc(3)), pngChunk('cHRM', Buffer.alloc(31))])).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(await types([pngChunk('sRGB', Buffer.from([4])), pngChunk('gAMA', Buffer.alloc(4))])).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(await types([pngChunk('gAMA', Buffer.from([0, 0, 177, 143])), pngChunk('gAMA', Buffer.from([0, 1, 0, 0]))])).toEqual(['IHDR', 'gAMA', 'IDAT', 'IEND']);
    // sRGB 와 iCCP 는 하나만(처음 것)
    expect(await types([pngChunk('sRGB', Buffer.from([0])), iccpChunk(iccProfile(132))])).toEqual(['IHDR', 'sRGB', 'IDAT', 'IEND']);
    // IDAT 뒤 색 덩어리
    expect(await types([], [pngChunk('gAMA', Buffer.from([0, 0, 177, 143])), pngChunk('sRGB', Buffer.from([0]))])).toEqual(['IHDR', 'IDAT', 'IEND']);
    // CRC 가 틀린 보조 덩어리는 버리고 사진은 받는다
    const g = pngChunk('gAMA', Buffer.from([0, 0, 177, 143]));
    g[g.length - 1] ^= 1;
    expect(await types([g])).toEqual(['IHDR', 'IDAT', 'IEND']);
  });

  it('PNG tRNS — 색 종류별 길이(회색 2·RGB 6·팔레트 PLTE 색 수 이하)가 아니거나 알파 있는 색 종류면 버린다', async () => {
    const rgb = await rgbPng(2, 2);
    const keep = (extra: Buffer[]) => pngChunks(bytesOf(ok(readPhoto(pngWith(rgb, extra).toString('base64'))))).some((c) => c.type === 'tRNS');
    expect(keep([pngChunk('tRNS', Buffer.alloc(6))])).toBe(true);
    expect(keep([pngChunk('tRNS', Buffer.alloc(2))])).toBe(false);
    const rgba = await sharp({ create: { width: 2, height: 2, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 0.5 } } }).png().toBuffer();
    expect(pngChunks(bytesOf(ok(readPhoto(pngWith(rgba, [pngChunk('tRNS', Buffer.alloc(6))]).toString('base64'))))).some((c) => c.type === 'tRNS')).toBe(false);
    const pal = await sharp({ create: { width: 3, height: 3, channels: 3, background: { r: 10, g: 200, b: 30 } } }).png({ palette: true }).toBuffer();
    const n = pngChunks(pal).find((c) => c.type === 'PLTE')!.raw.readUInt32BE(0) / 3;
    const palT = (len: number) => {
      const cs = pngChunks(pal).filter((c) => c.type !== 'tRNS');
      const at = cs.findIndex((c) => c.type === 'PLTE') + 1;
      const src = Buffer.concat([pal.subarray(0, 8), ...cs.slice(0, at).map((c) => c.raw), pngChunk('tRNS', Buffer.alloc(len)), ...cs.slice(at).map((c) => c.raw)]);
      return pngChunks(bytesOf(ok(readPhoto(src.toString('base64'))))).some((c) => c.type === 'tRNS');
    };
    expect(palT(n)).toBe(true);
    expect(palT(n + 1)).toBe(false);
  });

  it('PNG iCCP — 이름은 고정 글, 선언 크기 뒤는 자르고, acsp 없음·선언 크기가 실제보다 큼·풀리지 않음은 버린다', async () => {
    const base = await rgbPng(2, 2);
    const iccpOf = (extra: Buffer[]) => pngChunks(bytesOf(ok(readPhoto(pngWith(base, extra).toString('base64'))))).find((c) => c.type === 'iCCP');
    const prof = iccProfile(200);
    const c = iccpOf([iccpChunk(Buffer.concat([prof, Buffer.from('SYNTH-TAIL junk', 'latin1')]))])!;
    const data = c.raw.subarray(8, c.raw.length - 4);
    const nul = data.indexOf(0);
    expect(data.subarray(0, nul).toString('latin1')).toBe('ICC profile');
    expect(data[nul + 1]).toBe(0);
    expect(zlib.inflateSync(data.subarray(nul + 2))).toEqual(prof);
    expect(leaks(c.raw)).toEqual([]);
    for (const bad of [iccpChunk(iccProfile(200, { sig: 'xxxx' })), iccpChunk(iccProfile(200, { declared: 400 })), iccpChunk(iccProfile(100)), pngChunk('iCCP', Buffer.from('icc\u0000\u0000SYNTH not zlib', 'latin1')), pngChunk('iCCP', Buffer.concat([Buffer.from('icc\u0000\u0001', 'latin1'), zlib.deflateSync(prof)]))])
      expect(iccpOf([bad])).toBeUndefined();
    // 진짜 프로필(Display P3) — 디코더가 같은 프로필을 읽는다
    const p3 = (await sharp(await rgbJpeg(2, 2, { icc: true })).metadata()).icc!;
    const out = bytesOf(ok(readPhoto(pngWith(base, [iccpChunk(p3)]).toString('base64'))));
    expect((await sharp(out).metadata()).icc).toEqual(p3);
  });

  it('JPEG ICC APP2 — 조각 번호·총수 확인, 선언 크기 뒤 자름, 큰 프로필은 다시 나눠 싣는다. 틀리면 ICC 를 버린다', async () => {
    const base = await rgbJpeg(4, 4);
    const read = (segs: Buffer[]) => bytesOf(ok(readPhoto(jpegWith(base, segs).toString('base64'))));
    const big = iccProfile(150_000);
    const o1 = read(iccSegs(big, 3));
    expect((await sharp(o1).metadata()).icc).toEqual(big);
    expect(jpegSegs(o1).filter(([m]) => m === 0xe2).length).toBe(3);
    const small = iccProfile(300);
    const o2 = read(iccSegs(Buffer.concat([small, Buffer.from('SYNTH-TAIL junk', 'latin1')]), 2));
    expect((await sharp(o2).metadata()).icc).toEqual(small);
    expect(leaks(o2)).toEqual([]);
    for (const [why, segs] of [
      ['총수 틀림', iccSegs(big, 3, { count: 4 })],
      ['번호 겹침', iccSegs(big, 3, { seq: () => 1 })],
      ['번호 0', iccSegs(small, 1, { seq: () => 0 })],
      ['acsp 없음', iccSegs(iccProfile(300, { sig: 'xxxx' }))],
      ['조각 빠짐', iccSegs(big, 3).slice(0, 2)],
      ['선언 크기 큼', iccSegs(iccProfile(300, { declared: 900 }))],
    ] as [string, Buffer[]][])
      expect(jpegSegs(read(segs)).some(([m]) => m === 0xe2), why).toBe(false);
  });
});

describe('readPhoto — 한 번 읽은 결과(G4 8)', () => {
  it('결과는 얼려 두고 표지를 단다(그리기가 다시 읽지 않는다). readDeckPhotos 는 정리한 그림을 붙여 돌려준다', async () => {
    const jpg = (await rgbJpeg(4, 4)).toString('base64');
    const p = ok(readPhoto(jpg));
    expect(Object.isFrozen(p)).toBe(true);
    expect(isReadPhoto(p)).toBe(true);
    expect(isReadPhoto({ ...p })).toBe(false);
    const r = readDeckPhotos([{ itemId: 'H-1', side: 'site', data: `${jpg.slice(0, 8)}\n${jpg.slice(8)}`, mime: 'image/jpg', caption: '합성' }], ['site']);
    expect(r.errors).toEqual([]);
    expect(r.photos).toHaveLength(1);
    expect(r.photos[0]).toMatchObject({ itemId: 'H-1', side: 'site', caption: '합성' });
    expect(isReadPhoto(r.photos[0].img)).toBe(true);
    expect(r.photos[0].img.data).toBe(p.data);
    expect(r.photos[0].img.mime).toBe('image/jpeg');
  });

  it('작은 조각이 많은 사진(빈 DQT 150만 개, 약 8M자) — 이어지는 남길 구간을 한 조각으로 모아 힙이 크게 늘지 않는다', async () => {
    // 조각마다 따로 모으면 150만 개 조각 객체로 힙이 약 170MB 늘었다. 한 조각이면 결과 base64(8M자) 정도
    const dqt = Buffer.alloc(1_499_000 * 4);
    for (let i = 0; i < 1_499_000; i++) dqt.set([0xff, 0xdb, 0x00, 0x02], i * 4);
    const src = jpegWith(await rgbJpeg(8, 8), [dqt]).toString('base64');
    expect(src.length).toBeLessThanOrEqual(8_000_000);
    const h0 = process.memoryUsage().heapUsed;
    const r = ok(readPhoto(src));
    const grew = process.memoryUsage().heapUsed - h0;
    expect(r.w).toBe(8);
    expect(grew).toBeLessThan(60e6);
  });
});
