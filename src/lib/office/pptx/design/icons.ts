// 덱 아이콘 — 미리 구운 팔레트 PNG(icons-data.ts)를 원하는 색으로 바꿔 데이터 URL 로 돌려준다.
// 팔레트(PLTE) 칸의 색만 바꾸고 그림(IDAT)은 그대로 둔다 — 프리셋 색이 무엇이든 PNG 한 장으로 칠한다.
// SVG 를 그대로 넣지 않는 이유: pptxgenjs 가 SVG 의 대체 PNG 를 만들지 못해 PowerPoint 옛판·변환기에서 빈 그림이 된다.
// fs·네트워크·sharp 없음.
import { DECK_ICON_NAMES, ICON_INFO, ICON_PNG, ICON_PX, type DeckIconName } from './icons-data';

export { DECK_ICON_NAMES, ICON_PX };
export type { DeckIconName };

/** 아이콘 이름인가 — 자기 속성만(「constructor」 같은 상속 속성 이름은 아니다) */
export function isDeckIconName(v: unknown): v is DeckIconName {
  return typeof v === 'string' && Object.hasOwn(ICON_PNG, v);
}

/** 대체 텍스트 기본값(한국어 이름) */
export function iconLabel(name: DeckIconName): string {
  if (!isDeckIconName(name)) throw new TypeError(`아이콘 「${String(name)}」 은 없다`);
  return ICON_INFO[name].ko;
}

// 모듈 맨 위 값은 @__PURE__ 로 둔다 — 아이콘을 그리지 않는 묶음에서는 묶개가 표와 데이터를 통째로 뺀다
const CRC_TABLE = /* @__PURE__ */ (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC_TABLE[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const HEX6 = /^[0-9A-Fa-f]{6}$/;
/** PLTE 덩어리 자리 — 서명 8바이트 + IHDR 덩어리 25바이트 뒤 */
const PLTE_AT = 33;
/** 색 캐시 개수 상한 — 오래 도는 서버(원격 MCP·작업자)에서 사용자 색마다 쌓이지 않게. 넘으면 가장 먼저 넣은 것부터 뺀다(다시 칠하는 값은 싸다) */
export const ICON_CACHE_MAX = 512;
const cache = new Map<string, string>();
/** @internal 시험용 — 색 캐시 항목 수 */
export function iconCacheSize(): number {
  return cache.size;
}

/**
 * 아이콘 PNG 데이터 URL(「image/png;base64,…」 — pptxgenjs addImage 의 data 꼴). hex = # 없는 6자리.
 * 없는 이름·잘못된 색은 TypeError(조용히 빈 그림을 내지 않는다).
 */
export function iconPngData(name: DeckIconName, hex: string): string {
  if (!isDeckIconName(name)) throw new TypeError(`아이콘 「${String(name)}」 은 없다`);
  if (typeof hex !== 'string' || !HEX6.test(hex)) throw new TypeError(`아이콘 색 「${String(hex)}」 은 # 없는 6자리 hex`);
  const color = hex.toUpperCase();
  const key = `${name}|${color}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const png = Buffer.from(ICON_PNG[name], 'base64');
  const len = png.readUInt32BE(PLTE_AT);
  if (png.toString('ascii', PLTE_AT + 4, PLTE_AT + 8) !== 'PLTE') throw new TypeError(`아이콘 「${name}」 PNG 에 팔레트가 없다 — raster-icons.mjs 로 다시 굽는다`);
  const rgb = [0, 2, 4].map((i) => parseInt(color.slice(i, i + 2), 16));
  for (let i = 0; i < len; i += 3) png.set(rgb, PLTE_AT + 8 + i);
  png.writeUInt32BE(crc32(png.subarray(PLTE_AT + 4, PLTE_AT + 8 + len)), PLTE_AT + 8 + len);
  const url = `image/png;base64,${png.toString('base64')}`;
  if (cache.size >= ICON_CACHE_MAX) {
    const first = cache.keys().next();
    if (!first.done) cache.delete(first.value);
  }
  cache.set(key, url);
  return url;
}
