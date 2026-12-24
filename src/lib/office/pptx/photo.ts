// 사진 읽기·정리 — 덱에 실을 사진(PNG·JPEG)의 머리를 읽고, 글·위치·기기 정보가 담기는 보조 덩어리를 걷어 낸다.
// 입력 검사 단계(덱 validate)에서 한 번 읽어 정리한 그림을 그리기(placeImage)에 넘긴다 — 깨진 사진은 그리기 전에 입력 오류(INVALID_ARGS)가 된다.
// 디코더(libjpeg·libpng 계열)가 거절하는 머리·표·덩어리 구조는 여기서 먼저 거절한다. 픽셀 자료(JPEG 스캔·PNG IDAT)는 풀지 않는다.
// 걷어 내기 전에 EXIF 방향(1~8)을 읽어 돌려준다(그리기가 도형 회전·뒤집기로 반영). 다른 덱 모듈을 가져오지 않는 잎 모듈. fs·네트워크 없음.
import { deflateSync, inflateSync } from 'node:zlib';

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
// base64 안 빈칸·줄바꿈 — 메일·편집기가 76자마다 줄을 바꿔 넣는다. 지우고 읽는다
const B64_SPACE = /[\t\n\f\r ]/;
const B64_SPACES = /[\t\n\f\r ]+/g;
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** PNG 명세 한 변 상한(2^31 − 1) */
const PNG_MAX_SIDE = 0x7fffffff;
/** JPEG 한 변 상한 — libjpeg 가 이보다 큰 사진을 거절한다 */
const JPEG_MAX_SIDE = 65500;
/** 화소 수 상한 — 작은 파일이 풀면 수 GB 가 되는 사진(압축 폭탄)을 입력 단계에서 거른다. 1억 = 1만×1만 */
export const PHOTO_MAX_PIXELS = 100_000_000;
/** ICC 프로필 크기 상한 — 넘으면 프로필만 버린다(색 재현만 조금 달라진다) */
const ICC_MAX = 8 * 1024 * 1024;
/** JPEG APP2 한 조각에 싣는 ICC 바이트(조각 길이 65535 − 길이 칸 2 − 'ICC_PROFILE\0' 12 − 번호·총수 2) */
const ICC_SEG = 65519;

const latin1 = (b: Uint8Array, from: number, n: number) => String.fromCharCode(...b.subarray(from, from + n));
const startsWith = (b: Uint8Array, at: number, end: number, s: string) => end - at >= s.length && latin1(b, at, s.length) === s;
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;

let crcTable: Uint32Array | undefined;
/** CRC-32(PNG 덩어리 검사 값) */
function crc32(b: Uint8Array, from: number, to: number): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = from; i < to; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** 남길 바이트 모으기 — 원본에서 이어지는 구간은 한 조각으로 합친다(작은 조각이 많은 사진에서 조각 목록이 커지지 않게) */
function outOf(src: Uint8Array) {
  const parts: Uint8Array[] = [];
  let from = 0;
  let to = 0;
  const flush = () => {
    if (to > from) parts.push(src.subarray(from, to));
    from = to = 0;
  };
  return {
    /** 원본 [a, b) 를 남긴다 */
    keep(a: number, b: number) {
      if (a === to && to > from) to = b;
      else {
        flush();
        from = a;
        to = b;
      }
    },
    /** 새로 만든 바이트를 넣는다 */
    add(bytes: Uint8Array) {
      flush();
      parts.push(bytes);
    },
    /** 나중에 채울 자리 */
    slot(): number {
      flush();
      parts.push(new Uint8Array(0));
      return parts.length - 1;
    },
    fill(at: number, bytes: Uint8Array) {
      parts[at] = bytes;
    },
    bytes(): Uint8Array {
      flush();
      return concat(parts);
    },
  };
}

function sniffHead(b: Uint8Array): PhotoMime | null {
  if (b.length >= 8 && PNG_SIG.every((v, i) => b[i] === v)) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return null;
}

/** mime 을 바이트(base64 앞부분)로 판정 — PNG·JPEG 가 아니면 null */
export function sniffPhotoMime(data: string): PhotoMime | null {
  return sniffHead(Buffer.from(data.slice(0, 12), 'base64'));
}

const HEIC_NOTE = '아이폰 HEIC 사진입니다 — JPEG 로 바꿔 넣어 주세요(아이폰 설정 > 카메라 > 포맷 > 높은 호환성, 또는 사진 앱에서 공유 시 JPEG)';
const HEIF_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'heif', 'mif1', 'mif2', 'msf1']);
const AVIF_BRANDS = new Set(['avif', 'avis']);
const BMP_DIB = new Set([12, 40, 52, 56, 64, 108, 124]);

/** PNG·JPEG 아닌 흔한 그림 형식 — 머리 서명으로 알아보고 바꿔 넣을 길을 알린다. 모르는 형식이면 null */
function otherFormat(h: Uint8Array): string | null {
  const s = (at: number, n: number) => (h.length >= at + n ? latin1(h, at, n) : '');
  if (s(4, 4) === 'ftyp') {
    // ISO BMFF — 주 브랜드(8)와 호환 브랜드(16~ 상자 끝)
    const brands = [s(8, 4)];
    for (let at = 16; at + 4 <= Math.min(u32be(h, 0), h.length); at += 4) brands.push(s(at, 4));
    if (brands.some((x) => AVIF_BRANDS.has(x))) return 'AVIF 사진입니다 — PNG·JPEG 로 바꿔 넣어 주세요';
    if (brands.some((x) => HEIF_BRANDS.has(x))) return HEIC_NOTE;
    return null;
  }
  if (s(0, 6) === 'GIF87a' || s(0, 6) === 'GIF89a') return 'GIF 그림입니다 — PNG·JPEG 로 바꿔 넣어 주세요';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'WebP 그림입니다 — PNG·JPEG 로 바꿔 넣어 주세요';
  if (s(0, 4) === 'II*\u0000' || s(0, 4) === 'MM\u0000*') return 'TIFF 그림입니다(카메라 RAW 포함) — PNG·JPEG 로 바꿔 넣어 주세요';
  if (s(0, 2) === 'BM' && h.length >= 18 && BMP_DIB.has((h[14] | (h[15] << 8) | (h[16] << 16) | (h[17] << 24)) >>> 0)) return 'BMP 그림입니다 — PNG·JPEG 로 바꿔 넣어 주세요';
  return null;
}

/** mime 정리 — 대소문자·앞뒤 빈칸 무시, image/jpg·image/pjpeg = image/jpeg, 빈 글 = 없음(null). 받지 않는 값은 실패 사유(글) */
function mimeOf(mime: unknown): PhotoMime | null | { error: string } {
  if (mime === undefined || mime === null) return null;
  // 글자 아닌 값은 글로 바꾸지 않는다(toString 이 던질 수 있다)
  if (typeof mime !== 'string') return { error: 'mime 은 글자여야 한다(image/png·image/jpeg)' };
  const m = mime.trim().toLowerCase();
  if (!m) return null;
  if (m === 'image/png') return 'image/png';
  if (m === 'image/jpeg' || m === 'image/jpg' || m === 'image/pjpeg') return 'image/jpeg';
  return { error: `mime 「${mime.trim().slice(0, 40)}」 — image/png·image/jpeg 만 받는다` };
}

/**
 * TIFF(EXIF) 의 IFD0 방향 칸(0x0112, SHORT·LONG 1개)을 읽는다 — 범위 밖·형식 다름·깨진 머리는 1.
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
    const type = u16(e + 2);
    if (u32(e + 4) !== 1 || (type !== 3 && type !== 4)) return 1;
    const v = type === 3 ? u16(e + 8) : u32(e + 8);
    return v >= 1 && v <= 8 ? (v as PhotoOrientation) : 1;
  }
  return 1;
}

/** ICC 프로필 확인 — 머리 128바이트·표 수, 선언 크기(실제 길이 이하), 'acsp' 서명. 선언 크기 뒤는 자른다. 틀리면 null */
function iccProfileOf(p: Uint8Array): Uint8Array | null {
  if (p.length < 132 || p.length > ICC_MAX) return null;
  const size = u32be(p, 0);
  if (size < 132 || size > p.length || latin1(p, 36, 4) !== 'acsp' || 132 + u32be(p, 128) * 12 > size) return null;
  return p.subarray(0, size);
}

type Clean = { bytes: Uint8Array; w: number; h: number; orientation: PhotoOrientation } | string;

/** PNG 색 종류별 비트 깊이 */
const PNG_DEPTHS: Record<number, readonly number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
/** 색 덩어리 고정 길이 */
const PNG_COLOR_LEN: Record<string, number> = { sRGB: 1, gAMA: 4, cHRM: 32 };
const ICCP_NAME = Uint8Array.from('ICC profile\u0000\u0000', (c) => c.charCodeAt(0));

function pngChunkOf(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  for (let k = 0; k < 4; k++) out[4 + k] = type.charCodeAt(k);
  out.set(data, 8);
  v.setUint32(8 + data.length, crc32(out, 4, 8 + data.length));
  return out;
}

/** iCCP — 풀어서 프로필을 확인하고(크기 뒤 자름) 이름은 고정 글로, 다시 압축한다. 틀리면 null(버린다) */
function cleanIccp(b: Uint8Array, d: number, end: number): Uint8Array | null {
  const nul = b.subarray(d, Math.min(end, d + 81)).indexOf(0);
  if (nul < 1 || nul > 79 || d + nul + 2 > end || b[d + nul + 1] !== 0) return null;
  let raw: Uint8Array;
  try {
    raw = inflateSync(b.subarray(d + nul + 2, end), { maxOutputLength: ICC_MAX });
  } catch {
    return null;
  }
  const prof = iccProfileOf(raw);
  return prof ? pngChunkOf('iCCP', concat([ICCP_NAME, deflateSync(prof)])) : null;
}

/**
 * PNG — 덩어리를 따라가며 남길 것만 모은다. IEND 뒤는 버린다.
 * 필수 덩어리(IHDR·PLTE·IDAT·IEND)는 CRC·칸을 확인해 틀리면 거절, 보조 덩어리는 첫 IDAT 앞·CRC 맞는 것 중 색(sRGB·gAMA·cHRM·iCCP)·투명(tRNS)만 남긴다.
 */
function cleanPng(b: Uint8Array): Clean {
  const out = outOf(b);
  out.keep(0, 8);
  let w = 0;
  let h = 0;
  let depth = 0;
  let color = 0;
  let orientation: PhotoOrientation = 1;
  let idat = false;
  let plte = false;
  let palette = 0;
  // 남긴 보조 덩어리(처음 것만). sRGB 와 iCCP 는 한 자리(profile)
  const kept = new Set<string>();
  for (let i = 8, first = true; ; first = false) {
    if (i + 12 > b.length) return 'PNG 덩어리가 잘렸다(끝 IEND 없음)';
    const len = u32be(b, i);
    const type = latin1(b, i + 4, 4);
    if (len > PNG_MAX_SIDE || i + 12 + len > b.length) return `PNG 「${type.replace(/[^\x20-\x7e]/g, '?')}」 덩어리가 파일 밖으로 나간다`;
    const d = i + 8;
    const end = d + len;
    const next = end + 4;
    const crcOk = crc32(b, i + 4, end) === u32be(b, end);
    if ((type === 'IHDR' || type === 'PLTE' || type === 'IDAT' || type === 'IEND') && !crcOk) return `PNG 「${type}」 덩어리 CRC 가 맞지 않다 — 깨진 사진`;
    if (first) {
      // IHDR 덩어리 길이는 늘 13
      if (type !== 'IHDR' || len !== 13) return 'PNG 첫 덩어리가 IHDR(길이 13)가 아니다';
      w = u32be(b, d);
      h = u32be(b, d + 4);
      depth = b[d + 8];
      color = b[d + 9];
      if (!w || !h || w > PNG_MAX_SIDE || h > PNG_MAX_SIDE) return `PNG 크기 ${w}×${h} 는 받지 않는다(0 이거나 명세 밖)`;
      if (!PNG_DEPTHS[color]?.includes(depth)) return `PNG 색 종류 ${color}·비트 깊이 ${depth} 는 명세에 없는 짝이다`;
      if (b[d + 10] !== 0 || b[d + 11] !== 0 || b[d + 12] > 1) return 'PNG IHDR 의 압축·필터·인터레이스 방식이 명세 밖이다';
      out.keep(i, next);
    } else if (type === 'IHDR') return 'PNG IHDR 이 둘이다';
    else if (type === 'IEND') {
      if (len !== 0) return 'PNG IEND 덩어리 길이가 0 이 아니다';
      if (!idat) return 'PNG 에 그림 자료(IDAT)가 없다';
      out.keep(i, next);
      break;
    } else if (type === 'IDAT') {
      if (!idat) {
        if (color === 3 && !palette) return 'PNG 팔레트(PLTE)가 그림 자료(IDAT)보다 앞에 없다';
        // zlib 머리 — 압축 방식 8·창 크기 7 이하·검사 값·미리 정한 사전 없음
        if (len >= 2 && ((b[d] & 0x0f) !== 8 || b[d] >> 4 > 7 || ((b[d] << 8) | b[d + 1]) % 31 !== 0 || b[d + 1] & 0x20)) return 'PNG 그림 자료(IDAT)가 zlib 이 아니다';
      }
      idat = true;
      out.keep(i, next);
    } else if (type === 'PLTE') {
      if (color === 3) {
        if (palette) return 'PNG 팔레트(PLTE)가 둘이다';
        if (!len || len % 3 || len > 768) return `PNG 팔레트(PLTE) 길이 ${len} 은 3의 배수·256색 이하가 아니다`;
        palette = len / 3;
        out.keep(i, next);
      }
      // 회색·RGB 의 PLTE(권장 팔레트)는 그리기에 쓰지 않아 버린다. 색 덩어리는 PLTE 앞에만 온다
      plte = true;
    } else if (crcOk && !idat) {
      if (type === 'eXIf') {
        if (orientation === 1) orientation = tiffOrientation(b, startsWith(b, d, end, 'Exif\u0000\u0000') ? d + 6 : d, end);
      } else if (type === 'tRNS') {
        const okLen = color === 0 ? len === 2 : color === 2 ? len === 6 : color === 3 ? palette > 0 && len >= 1 && len <= palette : false;
        if (okLen && !kept.has(type)) {
          kept.add(type);
          out.keep(i, next);
        }
      } else if (!plte && PNG_COLOR_LEN[type] === len) {
        const slot = type === 'sRGB' ? 'profile' : type;
        const okVal = type === 'sRGB' ? b[d] <= 3 : type === 'gAMA' ? u32be(b, d) > 0 : true;
        if (okVal && !kept.has(slot)) {
          kept.add(slot);
          out.keep(i, next);
        }
      } else if (!plte && type === 'iCCP' && !kept.has('profile')) {
        const c = cleanIccp(b, d, end);
        if (c) {
          kept.add('profile');
          out.add(c);
        }
      }
    }
    i = next;
  }
  return { bytes: out.bytes(), w, h, orientation };
}

const jpegHex = (m: number) => `0x${m.toString(16).toUpperCase().padStart(2, '0')}`;

/** DQT — 표마다 정밀도 0·1, 번호 0~3, 길이가 조각과 맞아야 한다 */
function dqtError(b: Uint8Array, p: number, end: number, q: boolean[]): string | null {
  for (let k = p; k < end; ) {
    const n = b[k] >> 4 === 0 ? 64 : b[k] >> 4 === 1 ? 128 : 0;
    const t = b[k] & 15;
    if (!n || t > 3 || k + 1 + n > end) return 'JPEG 양자화 표(DQT)가 어긋났다';
    q[t] = true;
    k += 1 + n;
  }
  return null;
}

/** DHT — 표마다 종류 0·1, 번호 0~3, 부호 수 256 이하·길이 맞음, 부호가 넘치지 않음(모두 1 인 부호 없음), DC 값 15 이하 */
function dhtError(b: Uint8Array, p: number, end: number, dc: boolean[], ac: boolean[]): string | null {
  const bad = 'JPEG 허프만 표(DHT)가 어긋났다';
  for (let k = p; k < end; ) {
    if (k + 17 > end) return bad;
    const tc = b[k] >> 4;
    const th = b[k] & 15;
    if (tc > 1 || th > 3) return bad;
    let total = 0;
    let code = 0;
    for (let l = 1; l <= 16; l++) {
      total += b[k + l];
      code += b[k + l];
      if (code >= 1 << l) return bad;
      code <<= 1;
    }
    if (total > 256 || k + 17 + total > end) return bad;
    if (tc === 0) for (let v = k + 17; v < k + 17 + total; v++) if (b[v] > 15) return bad;
    (tc === 0 ? dc : ac)[th] = true;
    k += 17 + total;
  }
  return null;
}

type JpegComp = { id: number; h: number; v: number; tq: number };

/**
 * JPEG — 조각을 따라가며 남길 것만 모은다. 스캔 자료는 다음 마커까지 그대로, EOI 뒤는 버린다.
 * 받는 표지(허용 목록): SOI·DQT·DHT·DRI·SOF0~2(기본·확장·점진 허프만)·SOS·EOI + 버리는 APP·COM·DAC. 그 밖(DNL·무손실·산술·계층·JPGn·예약)은 거절.
 * 디코더가 거절하는 표·칸(DQT·DHT 내용, SOF 정밀도·성분·표본 비, SOS 성분·표·Ss·Se·Ah·Al)은 여기서 먼저 거절한다.
 */
function cleanJpeg(b: Uint8Array): Clean {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const out = outOf(b);
  out.keep(0, 2);
  let w = 0;
  let h = 0;
  let sof = 0;
  let comps: JpegComp[] = [];
  let orientation: PhotoOrientation | 0 = 0;
  let scans = 0;
  let jfif = false;
  let adobe = false;
  const q: boolean[] = [];
  const dc: boolean[] = [];
  const ac: boolean[] = [];
  const icc: { seq: number; count: number; data: Uint8Array }[] = [];
  let iccSlot = -1;
  let iccBad = false;
  let i = 2;
  for (;;) {
    while (b[i] === 0xff && b[i + 1] === 0xff) i++; // 채움 바이트
    if (i + 2 > b.length) return 'JPEG 끝(EOI)이 없다 — 잘린 사진';
    if (b[i] !== 0xff) return 'JPEG 조각 자리가 어긋났다';
    const m = b[i + 1];
    if (m === 0xd9) {
      if (!scans) return 'JPEG 에 스캔(SOS)이 없다';
      out.keep(i, i + 2);
      break;
    }
    // 길이 없는 표지 — RST 는 스캔 자료 안에서만, SOI 는 맨 앞에만
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) return `JPEG 스캔 밖에 ${jpegHex(m)} 표지가 있다`;
    if (i + 4 > b.length) return 'JPEG 조각이 잘렸다';
    const len = u16(i + 2);
    const end = i + 2 + len;
    if (len < 2 || end > b.length) return 'JPEG 조각 길이가 파일 밖으로 나간다';
    const p = i + 4;
    // 첫 스캔 앞(머리)의 APP 만 본다 — 스캔 사이 APP 은 사진 머리가 아니다
    const head = !scans;
    if (m === 0xe0) {
      // JFIF 는 썸네일 없이 최소 꼴(16바이트)로 다시 쓴다 — 썸네일은 사진의 옛 사본일 수 있다. JFXX 등 그 밖 APP0 은 버린다
      if (head && !jfif && startsWith(b, p, end, 'JFIF\u0000') && len - 2 >= 14) {
        jfif = true;
        out.add(Uint8Array.of(0xff, 0xe0, 0, 16));
        out.keep(p, p + 12);
        out.add(Uint8Array.of(0, 0));
      }
    } else if (m === 0xe1) {
      // EXIF·XMP — 버리기 전에 첫 Exif 의 방향만 읽는다
      if (head && !orientation && startsWith(b, p, end, 'Exif\u0000\u0000')) orientation = tiffOrientation(b, p + 6, end);
    } else if (m === 0xe2) {
      // ICC 프로필만 — 조각을 모아 확인한 뒤 첫 조각 자리에 다시 싣는다. MPF(다른 사진 목록)·FPXR 은 버린다
      if (head && startsWith(b, p, end, 'ICC_PROFILE\u0000')) {
        if (iccSlot < 0) iccSlot = out.slot();
        if (end - p < 14) iccBad = true;
        else icc.push({ seq: b[p + 12], count: b[p + 13], data: b.subarray(p + 14, end) });
      }
    } else if (m === 0xee) {
      // Adobe — 색 변환 칸(CMYK·YCCK·변환 없는 RGB 를 가른다). 고정 12바이트(이름 5·판 2·표지 4·변환 1)만 다시 쓴다
      if (head && !adobe && startsWith(b, p, end, 'Adobe') && len - 2 >= 12) {
        adobe = true;
        out.add(Uint8Array.of(0xff, 0xee, 0, 14));
        out.keep(p, p + 12);
      }
    } else if ((m >= 0xe3 && m <= 0xef) || m === 0xfe || m === 0xcc) {
      // APP3~13·APP15·COM — 버린다. DAC(산술 부호 표)는 허프만 사진에 쓸 데가 없다
    } else if (m === 0xdb) {
      const e = dqtError(b, p, end, q);
      if (e) return e;
      out.keep(i, end);
    } else if (m === 0xc4) {
      const e = dhtError(b, p, end, dc, ac);
      if (e) return e;
      out.keep(i, end);
    } else if (m === 0xdd) {
      if (len !== 4) return 'JPEG 재시작 간격(DRI) 길이가 4 가 아니다';
      out.keep(i, end);
    } else if (m === 0xc0 || m === 0xc1 || m === 0xc2) {
      if (sof) return 'JPEG 프레임 머리(SOF)가 둘이다';
      if (len < 8) return 'JPEG 프레임 머리(SOF)가 짧다';
      const nf = b[p + 5];
      h = u16(p + 1);
      w = u16(p + 3);
      if (b[p] !== 8) return `JPEG 정밀도 ${b[p]}비트는 받지 않는다(8비트만)`;
      if (!w || !h) return `JPEG 크기 ${w}×${h} 는 받지 않는다`;
      if (w > JPEG_MAX_SIDE || h > JPEG_MAX_SIDE) return `JPEG 한 변이 65,500 을 넘는다(${w}×${h})`;
      if (nf !== 1 && nf !== 3 && nf !== 4) return `JPEG 색 성분 ${nf}개는 받지 않는다(1·3·4개)`;
      if (len !== 8 + 3 * nf) return 'JPEG 프레임 머리(SOF) 길이가 성분 수와 맞지 않다';
      comps = [];
      for (let c = 0; c < nf; c++) {
        const at = p + 6 + 3 * c;
        const comp = { id: b[at], h: b[at + 1] >> 4, v: b[at + 1] & 15, tq: b[at + 2] };
        if (comp.h < 1 || comp.h > 4 || comp.v < 1 || comp.v > 4) return 'JPEG 표본 비(sampling factor)가 1~4 밖이다';
        if (comp.tq > 3) return 'JPEG 성분의 양자화 표 번호가 0~3 밖이다';
        if (comps.some((x) => x.id === comp.id)) return 'JPEG 성분 번호가 겹친다';
        comps.push(comp);
      }
      const maxH = Math.max(...comps.map((c) => c.h));
      const maxV = Math.max(...comps.map((c) => c.v));
      if (comps.some((c) => maxH % c.h || maxV % c.v)) return 'JPEG 표본 비가 정수 배가 아니다';
      sof = m;
      out.keep(i, end);
    } else if (m === 0xda) {
      if (!sof) return 'JPEG 프레임 머리(SOF)가 스캔보다 먼저 없다';
      const ns = b[p];
      if (ns < 1 || ns > 4 || len !== 6 + 2 * ns) return 'JPEG 스캔 머리(SOS) 길이가 성분 수와 맞지 않다';
      const ss = b[p + 1 + 2 * ns];
      const se = b[p + 2 + 2 * ns];
      const ah = b[p + 3 + 2 * ns] >> 4;
      const al = b[p + 3 + 2 * ns] & 15;
      const prog = sof === 0xc2;
      if (!prog && (ss !== 0 || se !== 63 || ah || al)) return 'JPEG 순차 스캔 칸(Ss·Se·Ah·Al)이 명세 밖이다';
      if (prog && ((ss === 0 ? se !== 0 : ss > se || se > 63 || ns !== 1) || (ah && al !== ah - 1) || al > 13)) return 'JPEG 점진 스캔 칸(Ss·Se·Ah·Al)이 명세 밖이다';
      const inScan: JpegComp[] = [];
      for (let c = 0; c < ns; c++) {
        const comp = comps.find((x) => x.id === b[p + 1 + 2 * c]);
        if (!comp || inScan.includes(comp)) return 'JPEG 스캔(SOS)의 성분 번호가 프레임 머리(SOF)와 맞지 않다';
        inScan.push(comp);
        if (!q[comp.tq]) return `JPEG 양자화 표 ${comp.tq} 이 스캔 전에 없다`;
        const td = b[p + 2 + 2 * c] >> 4;
        const ta = b[p + 2 + 2 * c] & 15;
        const needDc = prog ? ss === 0 && ah === 0 : true;
        const needAc = prog ? ss > 0 : true;
        if ((needDc && !dc[td]) || (needAc && !ac[ta])) return 'JPEG 허프만 표가 스캔 전에 없다';
      }
      if (ns > 1 && inScan.reduce((n, c) => n + c.h * c.v, 0) > 10) return 'JPEG 스캔 한 묶음(MCU)의 블록이 10개를 넘는다';
      scans++;
      out.keep(i, end);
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
      out.keep(end, j);
      i = j;
      continue;
    } else if (m >= 0xc0 && m <= 0xcf) return `JPEG 부호화 방식(SOF ${jpegHex(m)})은 받지 않는다 — 기본·점진 JPEG 만`;
    else return `JPEG ${jpegHex(m)} 표지는 받지 않는다`;
    i = end;
  }
  if (iccSlot >= 0 && !iccBad) {
    const segs = jpegIcc(icc);
    if (segs) out.fill(iccSlot, segs);
  }
  return { bytes: out.bytes(), w, h, orientation: orientation || 1 };
}

/** JPEG ICC 조각 → 다시 나눈 APP2 조각들. 번호(1~총수, 겹침·빠짐 없음)·총수·프로필 머리를 확인하고 선언 크기 뒤는 자른다. 틀리면 null(ICC 를 버린다) */
function jpegIcc(chunks: { seq: number; count: number; data: Uint8Array }[]): Uint8Array | null {
  const n = chunks.length;
  const bySeq: Uint8Array[] = [];
  for (const c of chunks) {
    if (c.count !== n || c.seq < 1 || c.seq > n || bySeq[c.seq - 1]) return null;
    bySeq[c.seq - 1] = c.data;
  }
  if (chunks.reduce((t, c) => t + c.data.length, 0) > ICC_MAX) return null;
  const prof = iccProfileOf(concat(bySeq));
  if (!prof) return null;
  const total = Math.ceil(prof.length / ICC_SEG);
  if (total > 255) return null;
  const segs: Uint8Array[] = [];
  for (let k = 0; k < total; k++) {
    const part = prof.subarray(k * ICC_SEG, (k + 1) * ICC_SEG);
    const head = new Uint8Array(18);
    head.set([0xff, 0xe2, (part.length + 16) >> 8, (part.length + 16) & 0xff]);
    for (let c = 0; c < 12; c++) head[4 + c] = 'ICC_PROFILE\u0000'.charCodeAt(c);
    head[16] = k + 1;
    head[17] = total;
    segs.push(head, part);
  }
  return concat(segs);
}

function concat(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** 가로세로 비 상한(파노라마 사진은 대개 10:1 안쪽) */
export const PHOTO_MAX_ASPECT = 50;

// readPhoto 가 정리해 돌려준 그림(얼린 것) — 그리기는 이 표지가 있으면 다시 읽지 않는다
const READ = new WeakSet<object>();
/** readPhoto 가 정리해 돌려준 그림인가 */
export const isReadPhoto = (x: unknown): x is Photo => typeof x === 'object' && x !== null && READ.has(x);

/**
 * 사진 하나를 읽어 정리한다 — data = 머리 없는 base64(빈칸·줄바꿈은 지운다), mime = image/png·image/jpeg(대소문자·image/jpg 별칭 무시, 없으면 바이트로 판정, 주면 바이트와 같아야 한다).
 * PNG 는 필수·색·투명 덩어리만, JPEG 는 허용 목록의 표지만 남기고(APP1(EXIF·XMP)·APP3~13·APP15·COM·ICC 아닌 APP2 는 뺀다), 둘 다 끝 표지 뒤를 버린다.
 * 디코더가 거절하는 머리·표 구조, 1억 화소 넘는 크기, 극단적인 가로세로 비는 거절한다. PNG·JPEG 아닌 흔한 형식(HEIC·AVIF·WebP·GIF·BMP·TIFF)은 형식 이름과 바꿔 넣을 길을 알린다.
 * 돌려줌 = 정리한 사진(얼린 것 — base64·저장 크기·EXIF 방향) 또는 실패 사유(한국어 한 줄).
 */
export function readPhoto(data: unknown, mime?: unknown): Photo | string {
  const empty = 'data 는 빈 칸 아닌 base64(데이터 URL 머리 없이)여야 한다';
  if (typeof data !== 'string') return empty;
  const d = B64_SPACE.test(data) ? data.replace(B64_SPACES, '') : data;
  if (!d) return empty;
  if (!isBase64(d)) return 'data 가 base64 가 아니다(데이터 URL 머리 없이, 4글자 묶음)';
  const head = Buffer.from(d.slice(0, 64), 'base64');
  const kind = sniffHead(head);
  if (!kind) return otherFormat(head) ?? '사진이 PNG·JPEG 가 아니다';
  const m = mimeOf(mime);
  if (m !== null && typeof m === 'object') return m.error;
  if (m && m !== kind) return `mime(${String(mime).trim().slice(0, 40)})과 실제 형식(${kind})이 다르다`;
  const b = Buffer.from(d, 'base64');
  const r = kind === 'image/png' ? cleanPng(b) : cleanJpeg(b);
  if (typeof r === 'string') return r;
  if (r.w * r.h > PHOTO_MAX_PIXELS) return `화소 수가 1억을 넘는다(${r.w}×${r.h}px) — 줄여서 넣어 주세요`;
  // 머리만 극단인 사진(1×5,000,000 등)은 칸에 맞추면 보이지 않거나 1 EMU 아래로 떨어져 그리기에서 던진다 — 입력 단계에서 거른다
  if (Math.max(r.w / r.h, r.h / r.w) > PHOTO_MAX_ASPECT) return `가로세로 비가 ${PHOTO_MAX_ASPECT}:1 을 넘는다(${r.w}×${r.h}px) — 칸에 맞추면 보이지 않는다`;
  const photo: Photo = Object.freeze({ data: Buffer.from(r.bytes.buffer, r.bytes.byteOffset, r.bytes.length).toString('base64'), mime: kind, w: r.w, h: r.h, orientation: r.orientation });
  READ.add(photo);
  return photo;
}

// ── 덱 입력 사진(회의·TBM·교안 공용)

/** 사진이 가리키는 쪽 — before·after = 회의 전회 조치(prior id) 의 조치 전·후, site = 위험요인(hazard id) 의 현장 사진 */
export type PhotoSide = 'before' | 'after' | 'site';

/** 덱 입력 사진 한 장 — 회의·TBM·교안이 같은 모양을 쓴다 */
export interface DeckPhoto {
  itemId: string;
  side: PhotoSide;
  /** base64(데이터 URL 머리 없이). 빈칸·줄바꿈은 지우고 읽는다 */
  data: string;
  /** image/png·image/jpeg(대소문자·image/jpg 별칭 무시). 없으면 바이트로 판정 */
  mime?: string;
  /** 사진 설명(선택) — 사진 곁에 보이고 대체 텍스트로도 쓴다. 줄바꿈·탭은 빈칸, XML 에 못 쓰는 글자는 지운다 */
  caption?: string;
  /** TBM 만 — 이 사진을 실을 작업 id. 같은 위험요인 id 가 여러 작업에 있을 때 고른다(없으면 그 위험요인을 처음 실은 작업) */
  taskId?: string;
}

/** 검사를 지난 덱 사진 — 입력 칸 그대로에 정리한 그림(img)을 붙인 것. 그리기는 img 를 쓴다(다시 읽지 않는다) */
export type ReadyPhoto<P extends DeckPhoto = DeckPhoto> = P & { readonly img: Photo };

/** caption 글자 수 상한 · 덱 하나의 사진 수 상한 — MCP 스키마(zod)와 같은 값 */
export const PHOTO_CAPTION_MAX = 200;
export const PHOTOS_MAX = 200;

// XML 1.0 에 쓸 수 없는 글자(제어 글자 · U+FFFE·U+FFFF · 짝 없는 대리 글자)
const XML_BAD = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;

export function cleanXmlText(value: unknown): string {
  return typeof value === 'string' ? value.replace(XML_BAD, '') : '';
}

/** caption 정리 — 줄바꿈·탭은 빈칸, XML 에 못 쓰는 글자는 지운다. 남는 글이 없으면 빈 글(= caption 없음) */
export function photoCaption(p: { caption?: unknown }): string {
  return cleanXmlText(p.caption).replace(/\r\n?|[\n\t]/g, ' ').trim();
}

/** 그릴 그림 — 검사를 지난 사진(ReadyPhoto)은 정리한 그림 그대로, 아니면 mime 이 없을 때 바이트로 판정 */
export function photoImage(p: DeckPhoto): { data: string; mime: PhotoMime } {
  const img = (p as { img?: unknown }).img;
  if (isReadPhoto(img)) return img;
  return { data: p.data, mime: p.mime === 'image/png' || p.mime === 'image/jpeg' ? p.mime : (sniffPhotoMime(p.data) ?? 'image/png') };
}

/** 대체 텍스트 — caption 이 있으면 caption, 없으면 「〈무엇〉 사진 — 〈대상〉」 */
export function photoAlt(what: string, subject: string, p: DeckPhoto): string {
  return photoCaption(p) || `${what} 사진 — ${subject}`;
}

/**
 * 덱 사진 목록 읽기 — 모양(itemId·side·data·mime·caption)과 머리(readPhoto)를 보고, 검사를 지난 사진에 정리한 그림을 붙여 돌려준다. 던지지 않는다.
 * sides = 이 덱이 받는 side. 오류 글 위치 = photos[i]
 */
export function readDeckPhotos(list: unknown, sides: readonly PhotoSide[]): { errors: string[]; photos: ReadyPhoto[] } {
  if (list === undefined || list === null) return { errors: [], photos: [] };
  if (!Array.isArray(list)) return { errors: ['photos 는 배열이어야 한다'], photos: [] };
  if (list.length > PHOTOS_MAX) return { errors: [`photos: ${PHOTOS_MAX}장까지(받은 수 ${list.length})`], photos: [] };
  const errors: string[] = [];
  const photos: ReadyPhoto[] = [];
  for (let i = 0; i < list.length; i++) {
    const at = `photos[${i}]`;
    const o = list[i] as Record<string, unknown> | null;
    if (!o || typeof o !== 'object' || Array.isArray(o)) {
      errors.push(`${at}: 객체여야 한다`);
      continue;
    }
    const before = errors.length;
    if (typeof o.itemId !== 'string') errors.push(`${at}.itemId: 글자여야 한다`);
    if (!(sides as readonly unknown[]).includes(o.side)) errors.push(`${at}.side 는 ${sides.join('·')} 중 하나`);
    if (o.caption !== undefined && o.caption !== null && (typeof o.caption !== 'string' || o.caption.length > PHOTO_CAPTION_MAX)) errors.push(`${at}.caption: ${PHOTO_CAPTION_MAX}자 이내 글자여야 한다`);
    const r = readPhoto(o.data, o.mime);
    if (typeof r === 'string') errors.push(`${at}(${typeof o.itemId === 'string' ? o.itemId.slice(0, 40) : '?'}): ${r}`);
    else if (errors.length === before) photos.push({ ...(o as unknown as DeckPhoto), img: r });
  }
  return { errors, photos };
}

/** 덱 사진 목록 검사 — readDeckPhotos 의 오류 글만 */
export function deckPhotoErrors(list: unknown, sides: readonly PhotoSide[]): string[] {
  return readDeckPhotos(list, sides).errors;
}
