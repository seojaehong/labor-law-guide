// 사진 읽기·정리 — 덱에 실을 사진(PNG·JPEG)의 머리를 읽고, 글·위치·기기 정보가 담기는 보조 덩어리를 걷어 낸다.
// 입력 검사 단계(덱 validate)와 그리기(placeImage)가 같은 함수를 쓴다 — 깨진 사진은 그리기 전에 입력 오류(INVALID_ARGS)가 된다.
// 걷어 내기 전에 EXIF 방향(1~8)을 읽어 돌려준다(그리기가 도형 회전·뒤집기로 반영). 다른 덱 모듈을 가져오지 않는 잎 모듈. fs·네트워크 없음.

export type PhotoMime = 'image/png' | 'image/jpeg';
/** EXIF 방향 — 1 그대로 · 2 좌우 · 3 180° · 4 상하 · 5 주대각 · 6 시계 90° · 7 부대각 · 8 시계 270° */
export type PhotoOrientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface Photo {
  /** 정리한 바이트(base64, 데이터 URL 머리 없이) */
  data: string;
  mime: PhotoMime;
  /** 저장된 픽셀 크기(회전 전) */
  w: number;
  h: number;
  orientation: PhotoOrientation;
}

// 머리 없는 base64 — 길이 4의 배수와 함께 본다. 글자 하나짜리 반복이라 되짚기가 없다(4글자 묶음 반복식은 약 3.2MB 넘는 그림에서 스택을 넘겼다)
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
export const isBase64 = (s: string): boolean => s.length % 4 === 0 && BASE64.test(s);
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** PNG 명세 한 변 상한(2^31 − 1) */
const PNG_MAX_SIDE = 0x7fffffff;
/** PNG 에 남기는 덩어리 — 필수(IHDR·PLTE·tRNS·IDAT·IEND)와 색(sRGB·gAMA·iCCP·cHRM). 그 밖(tEXt·zTXt·iTXt·eXIf·tIME …)은 버린다 */
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'iCCP', 'cHRM']);

const latin1 = (b: Uint8Array, from: number, n: number) => String.fromCharCode(...b.subarray(from, from + n));
const startsWith = (b: Uint8Array, at: number, end: number, s: string) => end - at >= s.length && latin1(b, at, s.length) === s;

/** mime 을 바이트(base64 앞부분)로 판정 — PNG·JPEG 가 아니면 null */
export function sniffPhotoMime(data: string): PhotoMime | null {
  const b = Buffer.from(data.slice(0, 12), 'base64');
  if (b.length >= 8 && PNG_SIG.every((v, i) => b[i] === v)) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return null;
}

/**
 * TIFF(EXIF) 의 IFD0 방향 칸(0x0112, SHORT 1개)을 읽는다 — 범위 밖·형식 다름·깨진 머리는 1.
 * EXIF 가 깨졌다고 사진을 거절하지 않는다(어차피 걷어 낸다).
 */
function tiffOrientation(b: Uint8Array, at: number, end: number): PhotoOrientation {
  if (end - at < 8) return 1;
  const le = b[at] === 0x49 && b[at + 1] === 0x49;
  if (!le && !(b[at] === 0x4d && b[at + 1] === 0x4d)) return 1;
  const u16 = (i: number) => (le ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1]);
  const u32 = (i: number) => (le ? (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0 : ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0);
  if (u16(at + 2) !== 42) return 1;
  const ifd = at + u32(at + 4);
  if (ifd < at + 8 || ifd + 2 > end) return 1;
  const n = u16(ifd);
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + k * 12;
    if (e + 12 > end) return 1;
    if (u16(e) !== 0x0112) continue;
    if (u16(e + 2) !== 3 || u32(e + 4) !== 1) return 1;
    const v = u16(e + 8);
    return v >= 1 && v <= 8 ? (v as PhotoOrientation) : 1;
  }
  return 1;
}

type Clean = { bytes: Uint8Array; w: number; h: number; orientation: PhotoOrientation } | string;

/** PNG — 덩어리를 따라가며 남길 것만 모은다. IEND 뒤는 버린다 */
function cleanPng(b: Uint8Array): Clean {
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  let w = 0;
  let h = 0;
  let orientation: PhotoOrientation = 1;
  let idat = false;
  for (let i = 8, first = true; ; first = false) {
    if (i + 12 > b.length) return 'PNG 덩어리가 잘렸다(끝 IEND 없음)';
    const len = u32(i);
    const type = latin1(b, i + 4, 4);
    if (len > PNG_MAX_SIDE || i + 12 + len > b.length) return `PNG 「${type.replace(/[^\x20-\x7e]/g, '?')}」 덩어리가 파일 밖으로 나간다`;
    if (first) {
      // IHDR 덩어리 길이는 늘 13
      if (type !== 'IHDR' || len !== 13) return 'PNG 첫 덩어리가 IHDR(길이 13)가 아니다';
      w = u32(i + 8);
      h = u32(i + 12);
      if (!w || !h || w > PNG_MAX_SIDE || h > PNG_MAX_SIDE) return `PNG 크기 ${w}×${h} 는 받지 않는다(0 이거나 명세 밖)`;
    }
    if (type === 'eXIf' && orientation === 1) {
      const d = i + 8;
      orientation = tiffOrientation(b, startsWith(b, d, d + len, 'Exif\u0000\u0000') ? d + 6 : d, d + len);
    }
    if (type === 'IDAT') idat = true;
    if (PNG_KEEP.has(type)) parts.push(b.subarray(i, i + 12 + len));
    i += 12 + len;
    if (type === 'IEND') break;
  }
  if (!idat) return 'PNG 에 그림 자료(IDAT)가 없다';
  return { bytes: concat(parts), w, h, orientation };
}

/** JPEG — 조각을 따라가며 남길 것만 모은다. 스캔 자료는 다음 마커까지 그대로, EOI 뒤는 버린다 */
function cleanJpeg(b: Uint8Array): Clean {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let w = 0;
  let h = 0;
  let orientation: PhotoOrientation | 0 = 0;
  let scans = 0;
  let i = 2;
  for (;;) {
    while (b[i] === 0xff && b[i + 1] === 0xff) i++; // 채움 바이트
    if (i + 2 > b.length) return 'JPEG 끝(EOI)이 없다 — 잘린 사진';
    if (b[i] !== 0xff) return 'JPEG 조각 자리가 어긋났다';
    const m = b[i + 1];
    if (m === 0xd9) {
      if (!scans) return 'JPEG 에 스캔(SOS)이 없다';
      parts.push(b.subarray(i, i + 2));
      break;
    }
    if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) {
      parts.push(b.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 4 > b.length) return 'JPEG 조각이 잘렸다';
    const len = u16(i + 2);
    const end = i + 2 + len;
    if (len < 2 || end > b.length) return 'JPEG 조각 길이가 파일 밖으로 나간다';
    const p = i + 4;
    if (m === 0xe0) {
      // JFIF 는 썸네일 없이 최소 꼴(16바이트)로 다시 쓴다 — 썸네일은 사진의 옛 사본일 수 있다. JFXX 등 그 밖 APP0 은 버린다
      if (startsWith(b, p, end, 'JFIF\u0000') && len - 2 >= 14) parts.push(Uint8Array.of(0xff, 0xe0, 0, 16), b.subarray(p, p + 12), Uint8Array.of(0, 0));
    } else if (m === 0xe1) {
      // EXIF·XMP — 버리기 전에 첫 Exif 의 방향만 읽는다
      if (!orientation && startsWith(b, p, end, 'Exif\u0000\u0000')) orientation = tiffOrientation(b, p + 6, end);
    } else if (m === 0xe2) {
      // ICC 프로필만 — MPF(다른 사진 목록)·FPXR 은 버린다
      if (startsWith(b, p, end, 'ICC_PROFILE\u0000')) parts.push(b.subarray(i, end));
    } else if (m === 0xee) {
      // Adobe — 색 변환 칸(CMYK·YCCK·변환 없는 RGB 를 가른다). 고정 12바이트(이름 5·판 2·표지 4·변환 1)만 다시 쓴다
      if (startsWith(b, p, end, 'Adobe') && len - 2 >= 12) parts.push(Uint8Array.of(0xff, 0xee, 0, 14), b.subarray(p, p + 12));
    } else if ((m >= 0xe3 && m <= 0xef) || m === 0xfe) {
      // APP3~13·APP15·COM — 버린다
    } else {
      // SOF0~SOF15(허프만 표 C4·산술 부호 DAC CC·예약 C8 제외) — 크기
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc && !w) {
        if (len < 7) return 'JPEG 프레임 머리(SOF)가 짧다';
        h = u16(i + 5);
        w = u16(i + 7);
        if (!w || !h) return `JPEG 크기 ${w}×${h} 는 받지 않는다`;
      }
      if (m === 0xda && !w) return 'JPEG 프레임 머리(SOF)가 스캔보다 먼저 없다';
      parts.push(b.subarray(i, end));
      if (m === 0xda) {
        scans++;
        // 스캔 자료 — 0xFF00(채움)·RST0~7 은 자료 안, 그 밖 0xFF·마커 앞에서 멈춘다
        let j = end;
        for (;;) {
          j = b.indexOf(0xff, j);
          if (j < 0 || j + 1 >= b.length) return 'JPEG 끝(EOI)이 없다 — 잘린 사진';
          const n = b[j + 1];
          if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) j += 2;
          else if (n === 0xff) j++;
          else break;
        }
        parts.push(b.subarray(end, j));
        i = j;
        continue;
      }
    }
    i = end;
  }
  if (!w) return 'JPEG 프레임 머리(SOF)가 없다';
  return { bytes: concat(parts), w, h, orientation: orientation || 1 };
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/**
 * 사진 하나를 읽어 정리한다 — data = 머리 없는 base64, mime = image/png·image/jpeg(없으면 바이트로 판정, 주면 바이트와 같아야 한다).
 * PNG 는 필수·색 덩어리만, JPEG 는 APP1(EXIF·XMP)·APP3~13·APP15·COM·ICC 아닌 APP2 를 빼고, 둘 다 끝 표지 뒤를 버린다.
 * 돌려줌 = 정리한 사진(base64·저장 크기·EXIF 방향) 또는 실패 사유(한국어 한 줄).
 */
/** 가로세로 비 상한(파노라마 사진은 대개 10:1 안쪽) */
export const PHOTO_MAX_ASPECT = 50;

export function readPhoto(data: unknown, mime?: unknown): Photo | string {
  if (typeof data !== 'string' || !data) return 'data 는 빈 칸 아닌 base64(데이터 URL 머리 없이)여야 한다';
  if (!isBase64(data)) return 'data 가 base64 가 아니다(데이터 URL 머리·줄바꿈 없이 4글자 묶음)';
  if (mime !== undefined && mime !== null && mime !== 'image/png' && mime !== 'image/jpeg') return `mime 「${String(mime).slice(0, 40)}」 — image/png·image/jpeg 만 받는다`;
  const kind = sniffPhotoMime(data);
  if (!kind) return '사진이 PNG·JPEG 가 아니다';
  if (mime && mime !== kind) return `mime(${String(mime)})과 실제 형식(${kind})이 다르다`;
  const b = Buffer.from(data, 'base64');
  const r = kind === 'image/png' ? cleanPng(b) : cleanJpeg(b);
  if (typeof r === 'string') return r;
  // 머리만 극단인 사진(1×5,000,000 등)은 칸에 맞추면 보이지 않거나 1 EMU 아래로 떨어져 그리기에서 던진다 — 입력 단계에서 거른다
  if (Math.max(r.w / r.h, r.h / r.w) > PHOTO_MAX_ASPECT) return `가로세로 비가 ${PHOTO_MAX_ASPECT}:1 을 넘는다(${r.w}×${r.h}px) — 칸에 맞추면 보이지 않는다`;
  return { data: Buffer.from(r.bytes.buffer, r.bytes.byteOffset, r.bytes.length).toString('base64'), mime: kind, w: r.w, h: r.h, orientation: r.orientation };
}

// ── 덱 입력 사진(회의·TBM·교안 공용)

/** 사진이 가리키는 쪽 — before·after = 회의 전회 조치(prior id) 의 조치 전·후, site = 위험요인(hazard id) 의 현장 사진 */
export type PhotoSide = 'before' | 'after' | 'site';

/** 덱 입력 사진 한 장 — 회의·TBM·교안이 같은 모양을 쓴다 */
export interface DeckPhoto {
  itemId: string;
  side: PhotoSide;
  /** base64(데이터 URL 머리 없이) */
  data: string;
  /** image/png·image/jpeg. 없으면 바이트로 판정 */
  mime?: string;
  /** 사진 설명(선택) — 사진 곁에 보이고 대체 텍스트로도 쓴다. 줄바꿈·탭은 빈칸, XML 에 못 쓰는 글자는 지운다 */
  caption?: string;
}

/** caption 글자 수 상한 · 덱 하나의 사진 수 상한 — MCP 스키마(zod)와 같은 값 */
export const PHOTO_CAPTION_MAX = 200;
export const PHOTOS_MAX = 200;

// XML 1.0 에 쓸 수 없는 글자(제어 글자 · U+FFFE·U+FFFF · 짝 없는 대리 글자)
const XML_BAD = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;

/** caption 정리 — 줄바꿈·탭은 빈칸, XML 에 못 쓰는 글자는 지운다. 남는 글이 없으면 빈 글(= caption 없음) */
export function photoCaption(p: { caption?: unknown }): string {
  return typeof p.caption === 'string' ? p.caption.replace(XML_BAD, '').replace(/\r\n?|[\n\t]/g, ' ').trim() : '';
}

/** 그릴 그림 — mime 이 없으면 바이트로 판정(입력 검사를 지난 사진은 PNG·JPEG 다) */
export function photoImage(p: DeckPhoto): { data: string; mime: PhotoMime } {
  return { data: p.data, mime: p.mime === 'image/png' || p.mime === 'image/jpeg' ? p.mime : (sniffPhotoMime(p.data) ?? 'image/png') };
}

/** 대체 텍스트 — caption 이 있으면 caption, 없으면 「〈무엇〉 사진 — 〈대상〉」 */
export function photoAlt(what: string, subject: string, p: DeckPhoto): string {
  return photoCaption(p) || `${what} 사진 — ${subject}`;
}

/**
 * 덱 사진 목록 검사 — 모양(itemId·side·data·mime·caption)과 머리(readPhoto, 그리기 전에 깨진 사진을 거른다). 던지지 않고 오류 글로.
 * sides = 이 덱이 받는 side. 오류 글 위치 = photos[i]
 */
export function deckPhotoErrors(list: unknown, sides: readonly PhotoSide[]): string[] {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) return ['photos 는 배열이어야 한다'];
  if (list.length > PHOTOS_MAX) return [`photos: ${PHOTOS_MAX}장까지(받은 수 ${list.length})`];
  const e: string[] = [];
  for (let i = 0; i < list.length; i++) {
    const at = `photos[${i}]`;
    const o = list[i] as Record<string, unknown> | null;
    if (!o || typeof o !== 'object' || Array.isArray(o)) {
      e.push(`${at}: 객체여야 한다`);
      continue;
    }
    if (typeof o.itemId !== 'string') e.push(`${at}.itemId: 글자여야 한다`);
    if (!(sides as readonly unknown[]).includes(o.side)) e.push(`${at}.side 는 ${sides.join('·')} 중 하나`);
    if (o.caption !== undefined && o.caption !== null && (typeof o.caption !== 'string' || o.caption.length > PHOTO_CAPTION_MAX)) e.push(`${at}.caption: ${PHOTO_CAPTION_MAX}자 이내 글자여야 한다`);
    const r = readPhoto(o.data, o.mime);
    if (typeof r === 'string') e.push(`${at}(${typeof o.itemId === 'string' ? o.itemId.slice(0, 40) : '?'}): ${r}`);
  }
  return e;
}
