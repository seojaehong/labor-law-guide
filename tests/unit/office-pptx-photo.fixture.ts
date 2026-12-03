// 사진 시험 견본 — 합성 PNG·JPEG 에 글·EXIF·위치 덩어리를 끼우는 도구(시험 전용, sharp 로 그림을 만든다).
// 마커 글(SYNTH-…)은 결과 덱 어디에도 남으면 안 되는 표지다.
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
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
    // SHORT(3) 는 값 칸 앞 2바이트, LONG(4) 은 4바이트 — 바이트 순서대로
    const v = Buffer.alloc(4);
    const long = o.orientationType === 4;
    if (long && le) v.writeUInt32LE(o.orientation, 0);
    else if (long) v.writeUInt32BE(o.orientation, 0);
    else if (le) v.writeUInt16LE(o.orientation, 0);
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
/** 합성 ICC 프로필 — 머리 128바이트(선언 크기·'acsp' 서명) + 표 수 0. size = 실제 길이, declared = 머리에 적는 크기 */
export function iccProfile(size = 132, o: { declared?: number; sig?: string } = {}): Buffer {
  const b = Buffer.alloc(size);
  b.writeUInt32BE(o.declared ?? size, 0);
  b.writeUInt32BE(0x02100000, 8);
  b.write('mntr', 12, 'latin1');
  b.write('RGB ', 16, 'latin1');
  b.write('XYZ ', 20, 'latin1');
  b.write(o.sig ?? 'acsp', 36, 'latin1');
  return b;
}
/** JPEG ICC APP2 조각들 — 프로필을 n 조각으로 나눠 (번호, 총수) 를 붙인다. seq·count 를 바꿔 깨진 조각을 만든다 */
export function iccSegs(profile: Buffer, n = 1, o: { seq?: (i: number) => number; count?: number } = {}): Buffer[] {
  const step = Math.ceil(profile.length / n);
  return Array.from({ length: n }, (_, i) =>
    seg(0xe2, Buffer.concat([Buffer.from('ICC_PROFILE\u0000', 'latin1'), Buffer.from([o.seq ? o.seq(i) : i + 1, o.count ?? n]), profile.subarray(i * step, (i + 1) * step)])),
  );
}
/** PNG iCCP 덩어리 — 이름 + 0 + 압축 방식 0 + zlib */
export const iccpChunk = (profile: Buffer, name = 'SYNTH-ICCNAME') => pngChunk('iCCP', Buffer.concat([Buffer.from(`${name}\u0000\u0000`, 'latin1'), zlib.deflateSync(profile)]));
/** PNG 의 IHDR 을 바꿔 쓴다(CRC 다시 계산) */
export function pngWithIhdr(base: Buffer, edit: (ihdr: Buffer) => void): Buffer {
  const cs = pngChunks(base);
  const ihdr = Buffer.from(cs[0].raw.subarray(8, 21));
  edit(ihdr);
  return Buffer.concat([base.subarray(0, 8), pngChunk('IHDR', ihdr), ...cs.slice(1).map((c) => c.raw)]);
}
/** JPEG 조각 바꾸기 — marker 의 첫 조각(길이 칸 포함)을 edit 가 돌려준 조각으로. edit 는 조각 전체(FF xx 부터)를 받는다 */
export function jpegEdit(b: Buffer, marker: number, edit: (segment: Buffer) => Buffer, nth = 0): Buffer {
  let i = 2;
  let k = 0;
  while (i + 4 <= b.length) {
    const m = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (m === marker && k++ === nth) return Buffer.concat([b.subarray(0, i), edit(Buffer.from(b.subarray(i, i + 2 + len))), b.subarray(i + 2 + len)]);
    if (m === 0xda) break;
    i += 2 + len;
  }
  throw new Error(`조각 0x${marker.toString(16)} 없음`);
}
/** 조각 지우기 — marker 인 조각 전부(첫 SOS 앞까지) */
export const jpegDrop = (b: Buffer, marker: number): Buffer => {
  let out = b;
  for (;;) {
    try {
      out = jpegEdit(out, marker, () => Buffer.alloc(0));
    } catch {
      return out;
    }
  }
};

export const MARKERS = ['SYNTHCAM', 'SYNTH-MODEL', 'SYNTH-GPS', 'SYNTH-XMP', 'SYNTH-COM', 'SYNTH-MPF', 'SYNTH-TAIL', 'SYNTH-APP5', 'SYNTH-TEXT', 'SYNTH-ZTXT', 'SYNTH-ITXT', 'SYNTH-JFXX', 'SYNTH-ICCNAME'];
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

// ── 덱 읽기(덱 사진 시험 공용)

export async function deckEntries(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  return { zip, names };
}
const slideNo = (n: string) => Number(n.match(/\d+/)![0]);
/** 장 XML(장 번호 순) */
export async function deckSlides(bytes: Uint8Array): Promise<string[]> {
  const { zip, names } = await deckEntries(bytes);
  const ns = names.filter((x) => /^ppt\/slides\/slide\d+\.xml$/.test(x)).sort((a, b) => slideNo(a) - slideNo(b));
  return Promise.all(ns.map((n) => zip.file(n)!.async('string')));
}
/** 장 글(a:t 이어 붙임) */
export const slideText = (xml: string) => [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join('|');
/** 장마다 그림 블록 — 이름·대체 텍스트·크기·회전 */
export async function deckPics(bytes: Uint8Array) {
  const out: { slide: number; name: string; descr: string; ext: [number, number]; rot: number; flipH: boolean }[] = [];
  (await deckSlides(bytes)).forEach((xml, i) => {
    for (const m of xml.matchAll(/<p:pic>[\s\S]*?<\/p:pic>/g)) {
      const p = m[0];
      const x = p.match(/<a:xfrm([^>]*)>/)![1];
      out.push({
        slide: i + 1,
        name: p.match(/<p:cNvPr [^>]*name="([^"]*)"/)![1],
        descr: p.match(/<p:cNvPr [^>]*descr="([^"]*)"/)![1],
        ext: [Number(p.match(/<a:ext cx="(\d+)"/)![1]), Number(p.match(/<a:ext cx="\d+" cy="(\d+)"/)![1])],
        rot: Number(x.match(/rot="(-?\d+)"/)?.[1] ?? 0) / 60000,
        flipH: /flipH="1"/.test(x),
      });
    }
  });
  return out;
}
/** 장마다 도형 상자(in) — 이름·글(a:t 이어 붙임)·위치·크기. 그림·글 상자·선 모두 */
export async function deckShapes(bytes: Uint8Array) {
  const EMU = 914400;
  return (await deckSlides(bytes)).map((xml) =>
    [...xml.matchAll(/<p:(sp|pic|cxnSp)>([\s\S]*?)<\/p:\1>/g)].flatMap((m) => {
      const off = m[2].match(/<a:off x="(-?\d+)" y="(-?\d+)"\/>/);
      const ext = m[2].match(/<a:ext cx="(\d+)" cy="(\d+)"\/>/);
      if (!off || !ext) return [];
      return [{ kind: m[1], name: m[2].match(/<p:cNvPr [^>]*name="([^"]*)"/)?.[1] ?? '', text: slideText(m[2]), x: +off[1] / EMU, y: +off[2] / EMU, w: +ext[1] / EMU, h: +ext[2] / EMU }];
    }),
  );
}
/** 장 크기(in) */
export async function deckSize(bytes: Uint8Array): Promise<{ w: number; h: number }> {
  const { zip } = await deckEntries(bytes);
  const m = (await zip.file('ppt/presentation.xml')!.async('string')).match(/<p:sldSz cx="(\d+)" cy="(\d+)"/)!;
  return { w: +m[1] / 914400, h: +m[2] / 914400 };
}
/** 장 노트 글(장 번호 순) */
export async function deckNotes(bytes: Uint8Array): Promise<string[]> {
  const { zip, names } = await deckEntries(bytes);
  const rels = names.filter((x) => /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(x)).sort((a, b) => slideNo(a) - slideNo(b));
  const out: string[] = [];
  for (const r of rels) {
    const t = (await zip.file(r)!.async('string')).match(/Target="\.\.\/notesSlides\/(notesSlide\d+\.xml)"/);
    out.push(t ? slideText(await zip.file(`ppt/notesSlides/${t[1]}`)!.async('string')) : '');
  }
  return out;
}

/** 장·노트 XML 해시 — 그림 블록을 뺀 것 */
export async function noPicHash(bytes: Uint8Array) {
  const { zip, names } = await deckEntries(bytes);
  const h = createHash('sha256');
  for (const n of names.filter((x) => /^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/.test(x)).sort()) h.update((await zip.file(n)!.async('string')).replace(/<p:pic>[\s\S]*?<\/p:pic>/g, ''));
  return h.digest('hex');
}
/** 덱 안 모든 항목에서 마커 글 찾기 — [항목, 마커] */
export async function deckLeaks(bytes: Uint8Array): Promise<string[]> {
  const { zip, names } = await deckEntries(bytes);
  const out: string[] = [];
  for (const n of names) for (const m of leaks(Buffer.from(await zip.file(n)!.async('uint8array')))) out.push(`${n}:${m}`);
  return out;
}
/** 장·노트 XML 해시(고정 해시 시험과 같은 계산) */
export async function xmlHash(bytes: Uint8Array) {
  const { zip, names } = await deckEntries(bytes);
  const h = createHash('sha256');
  for (const n of names.filter((x) => /^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/.test(x)).sort()) h.update(await zip.file(n)!.async('string'));
  return h.digest('hex');
}
