// 사진 시험 견본 — 합성 PNG·JPEG 에 글·EXIF·위치 덩어리를 끼우는 도구(시험 전용, sharp 로 그림을 만든다).
// 마커 글(SYNTH-…)은 결과 덱 어디에도 남으면 안 되는 표지다.
import zlib from 'node:zlib';
import sharp from 'sharp';

export function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(zlib.crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
/** PNG 를 덩어리로 나눈다(서명 뒤) */
export function pngChunks(b: Buffer): { type: string; raw: Buffer }[] {
  const out: { type: string; raw: Buffer }[] = [];
  for (let i = 8; i + 8 <= b.length; ) {
    const len = b.readUInt32BE(i);
    out.push({ type: b.subarray(i + 4, i + 8).toString('latin1'), raw: b.subarray(i, i + 12 + len) });
    i += 12 + len;
  }
  return out;
}
/** IHDR 뒤에 덩어리를 끼우고, IEND 뒤에 꼬리를 붙인다 */
export function pngWith(base: Buffer, extra: Buffer[], tail: Buffer = Buffer.alloc(0)): Buffer {
  const cs = pngChunks(base);
  return Buffer.concat([base.subarray(0, 8), cs[0].raw, ...extra, ...cs.slice(1).map((c) => c.raw), tail]);
}

/** TIFF(EXIF) 바이트 — IFD0: 방향·제조사·모델, GPS IFD: 처리 방법 글 */
export function tiff(o: { orientation?: number; le?: boolean; make?: string; model?: string; gpsText?: string; orientationType?: number }): Buffer {
  const le = o.le ?? false;
  const entries: { tag: number; type: number; count: number; value: Buffer }[] = [];
  const ascii = (s: string) => Buffer.from(`${s}\u0000`, 'latin1');
  if (o.orientation !== undefined) {
    const v = Buffer.alloc(4);
    if (le) v.writeUInt16LE(o.orientation, 0);
    else v.writeUInt16BE(o.orientation, 0);
    entries.push({ tag: 0x0112, type: o.orientationType ?? 3, count: 1, value: v });
  }
  if (o.make) entries.push({ tag: 0x010f, type: 2, count: ascii(o.make).length, value: ascii(o.make) });
  if (o.model) entries.push({ tag: 0x0110, type: 2, count: ascii(o.model).length, value: ascii(o.model) });
  const gps = o.gpsText ? Buffer.concat([Buffer.from('ASCII\u0000\u0000\u0000', 'latin1'), Buffer.from(o.gpsText, 'latin1')]) : null;
  if (gps) entries.push({ tag: 0x8825, type: 4, count: 1, value: Buffer.alloc(4) }); // 자리 — 아래서 채운다
  entries.sort((a, b) => a.tag - b.tag);
  const u16 = (n: number) => { const b = Buffer.alloc(2); if (le) b.writeUInt16LE(n); else b.writeUInt16BE(n); return b; };
  const u32 = (n: number) => { const b = Buffer.alloc(4); if (le) b.writeUInt32LE(n); else b.writeUInt32BE(n); return b; };
  const ifd0At = 8;
  const ifd0Size = 2 + entries.length * 12 + 4;
  let dataAt = ifd0At + ifd0Size;
  const blobs: Buffer[] = [];
  const ifd: Buffer[] = [u16(entries.length)];
  let gpsIfdAt = 0;
  for (const e of entries) {
    if (e.tag === 0x8825) {
      ifd.push(u16(e.tag), u16(e.type), u32(1), Buffer.alloc(4)); // 다시 쓴다
      continue;
    }
    ifd.push(u16(e.tag), u16(e.type), u32(e.count));
    if (e.value.length <= 4) ifd.push(Buffer.concat([e.value, Buffer.alloc(4 - e.value.length)]));
    else {
      ifd.push(u32(dataAt));
      blobs.push(e.value);
      dataAt += e.value.length;
    }
  }
  ifd.push(u32(0));
  let gpsBlock = Buffer.alloc(0);
  if (gps) {
    gpsIfdAt = dataAt;
    const gpsDataAt = gpsIfdAt + 2 + 12 + 4;
    gpsBlock = Buffer.concat([u16(1), u16(0x001b), u16(7), u32(gps.length), u32(gpsDataAt), u32(0), gps]);
  }
  const head = Buffer.concat([Buffer.from(le ? 'II' : 'MM', 'latin1'), u16(42), u32(ifd0At)]);
  const ifdBuf = Buffer.concat(ifd);
  if (gps) {
    // GPS 포인터 값 채우기
    const k = entries.findIndex((e) => e.tag === 0x8825);
    const at = 2 + k * 12 + 8;
    if (le) ifdBuf.writeUInt32LE(gpsIfdAt, at);
    else ifdBuf.writeUInt32BE(gpsIfdAt, at);
  }
  return Buffer.concat([head, ifdBuf, ...blobs, gpsBlock]);
}
export const seg = (marker: number, payload: Buffer) => {
  const h = Buffer.from([0xff, marker, 0, 0]);
  h.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([h, payload]);
};
export const exifSeg = (t: Buffer) => seg(0xe1, Buffer.concat([Buffer.from('Exif\u0000\u0000', 'latin1'), t]));
/** SOI 바로 뒤에 조각을 끼우고, EOI 뒤에 꼬리를 붙인다 */
export function jpegWith(base: Buffer, segs: Buffer[], tail: Buffer = Buffer.alloc(0)): Buffer {
  return Buffer.concat([base.subarray(0, 2), ...segs, base.subarray(2), tail]);
}
/** JPEG 조각 목록(SOS 앞까지) — [마커, 내용 앞 12바이트] */
export function jpegSegs(b: Buffer): [number, string][] {
  const out: [number, string][] = [];
  for (let i = 2; i + 4 <= b.length; ) {
    const m = b[i + 1];
    if (m === 0xda || m === 0xd9) break;
    const len = b.readUInt16BE(i + 2);
    out.push([m, b.subarray(i + 4, i + 4 + Math.min(12, len - 2)).toString('latin1')]);
    i += 2 + len;
  }
  return out;
}

export async function rgbJpeg(w: number, h: number, o: { progressive?: boolean; icc?: boolean } = {}): Promise<Buffer> {
  let s = sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 40, b: 40 } } });
  if (o.icc) s = s.withIccProfile('p3');
  return s.jpeg({ progressive: o.progressive ?? false }).toBuffer();
}
export async function rgbPng(w: number, h: number): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 30, g: 90, b: 200 } } }).png().toBuffer();
}
export const MARKERS = ['SYNTHCAM', 'SYNTH-MODEL', 'SYNTH-GPS', 'SYNTH-XMP', 'SYNTH-COM', 'SYNTH-MPF', 'SYNTH-TAIL', 'SYNTH-APP5', 'SYNTH-TEXT', 'SYNTH-ZTXT', 'SYNTH-ITXT', 'SYNTH-JFXX'];
export const leaks = (b: Buffer) => MARKERS.filter((m) => b.includes(Buffer.from(m, 'latin1')));

/**
 * 「휴대폰 사진」 합성 — 실제 JPEG 에 EXIF(방향·기기·GPS 글)·XMP·COM·MPF·EOI 뒤 꼬리를 끼운다. base64
 * fill = 그림 색(방향 시험은 비대칭 그림을 따로 만든다)
 */
export async function phoneJpeg(w: number, h: number, orientation = 1): Promise<string> {
  const base = await rgbJpeg(w, h);
  const segs = [
    exifSeg(tiff({ orientation, make: 'SYNTHCAM', model: 'SYNTH-MODEL', gpsText: 'SYNTH-GPS 37.5665N' })),
    seg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\u0000<x:xmpmeta>SYNTH-XMP GPSLatitude</x:xmpmeta>', 'latin1')),
    seg(0xe2, Buffer.from('MPF\u0000SYNTH-MPF', 'latin1')),
    seg(0xfe, Buffer.from('SYNTH-COM', 'latin1')),
  ];
  return jpegWith(base, segs, jpegWith(base, [exifSeg(tiff({ make: 'SYNTH-TAIL' }))])).toString('base64');
}
/** 글 덩어리(tEXt·iTXt)·eXIf·IEND 뒤 꼬리를 끼운 PNG. base64 */
export async function taggedPng(w: number, h: number): Promise<string> {
  const extra = [
    pngChunk('tEXt', Buffer.from('Comment\u0000SYNTH-TEXT', 'latin1')),
    pngChunk('iTXt', Buffer.from('Comment\u0000\u0000\u0000\u0000\u0000SYNTH-ITXT', 'latin1')),
    pngChunk('eXIf', tiff({ make: 'SYNTHCAM', model: 'SYNTH-MODEL' })),
  ];
  return pngWith(await rgbPng(w, h), extra, Buffer.from('SYNTH-TAIL', 'latin1')).toString('base64');
}
