// 덱 아이콘 굽기 — svg/<name>.svg 를 팔레트 PNG 로 구워 src/lib/office/pptx/design/icons-data.ts 를 만든다.
//   node scripts/office/icons/raster-icons.mjs
// 개발 때만 쓴다(sharp 는 엔진 의존성이 아니다). 엔진은 만든 TS 모듈만 읽는다 — fs·네트워크·sharp 없음.
// PNG 모양: 4비트 색인(팔레트 16칸) — 팔레트는 전부 같은 색(검정)이고 투명도(tRNS)만 0→255 로 16단계다.
// 그래서 엔진이 팔레트(PLTE) 칸의 색만 바꾸면 그림은 그대로 두고 어떤 색으로도 쓸 수 있다(design/icons.ts).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const req = createRequire(path.join(repo, 'package.json'));
const sharp = req('sharp');

/** 구운 PNG 한 변(px). 1920 폭 장에서 100px 아이콘을 A4 300dpi 로 찍어도 늘어나지 않는 크기 */
const PX = 256;
const LEVELS = 16;
const BITS = 4;

const man = JSON.parse(fs.readFileSync(path.join(here, 'icons.json'), 'utf8'));
// sharp 는 엔진 의존성이 아니다(설치본에 있는 판을 쓴다). 판이 바뀌면 같은 SVG 도 PNG 바이트가 달라진다 —
// icons.json 의 bakedWith.sharp 와 설치된 판이 다르면 멈춘다. 판을 바꿔 굽는다면 bakedWith 를 먼저 고치고 다시 구운 뒤 그림 차이를 확인한다
const sharpVersion = req('sharp/package.json').version;
if (man.bakedWith?.sharp !== sharpVersion) {
  console.error(`sharp 판이 다르다 — 설치 ${sharpVersion} · icons.json bakedWith.sharp ${man.bakedWith?.sharp ?? '(없음)'}`);
  process.exit(1);
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(zlib.crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

async function bake(svgText) {
  const svg = svgText.replace(/currentColor/g, '#000000');
  // 2배 밀도로 그린 뒤 줄여 가장자리를 고르게 한다
  const { data } = await sharp(Buffer.from(svg), { density: Math.round((PX / 24) * 72 * 2) })
    .resize(PX, PX)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const rowBytes = Math.ceil((PX * BITS) / 8);
  const raw = Buffer.alloc((rowBytes + 1) * PX);
  for (let y = 0; y < PX; y++) {
    for (let x = 0; x < PX; x++) {
      const idx = Math.round((data[(y * PX + x) * 4 + 3] / 255) * (LEVELS - 1));
      const bit = x * BITS;
      raw[y * (rowBytes + 1) + 1 + (bit >> 3)] |= idx << (8 - BITS - (bit & 7));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(PX, 0);
  ihdr.writeUInt32BE(PX, 4);
  ihdr[8] = BITS;
  ihdr[9] = 3; // 색인 색
  const plte = Buffer.alloc(LEVELS * 3); // 검정 — 엔진이 칠할 색으로 바꾼다
  const trns = Buffer.from(Array.from({ length: LEVELS }, (_, i) => Math.round((i * 255) / (LEVELS - 1))));
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('PLTE', plte),
    chunk('tRNS', trns),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const used = new Set(man.icons.map((i) => i.source));
const NOTICE = {
  lucide: ' * Lucide — ISC License (Feather 에서 온 부분은 MIT). Copyright (c) Lucide Contributors · Cole Bemis. https://github.com/lucide-icons/lucide',
  tabler: ' * Tabler Icons — MIT License. Copyright (c) 2020-2026 Paweł Kuna. https://github.com/tabler/tabler-icons',
  own: ' * 직접 그린 아이콘(conveyor·ladder 등) — k-labor, MIT License.',
};
const lines = [
  '/*! 덱 아이콘 PNG 묶음 — scripts/office/icons/raster-icons.mjs 가 만든다(손으로 고치지 않는다).',
  ' * 원본 SVG 와 출처 목록 = scripts/office/icons/(svg/·icons.json). 라이선스 전문 = THIRD_PARTY_NOTICES.md',
  ...['lucide', 'tabler', 'own'].filter((s) => used.has(s)).map((s) => NOTICE[s]),
  ' */',
  '// 팔레트 PNG(4비트 색인, 팔레트 16칸 = 같은 색 · 투명도 16단계). 색은 design/icons.ts 가 팔레트만 바꿔 입힌다.',
  '',
  `export const ICON_PX = ${PX};`,
  '',
  `export const DECK_ICON_NAMES = [${man.icons.map((i) => `'${i.name}'`).join(', ')}] as const;`,
  'export type DeckIconName = (typeof DECK_ICON_NAMES)[number];',
  `export type DeckIconCategory = ${Object.keys(man.categories).map((c) => `'${c}'`).join(' | ')};`,
  `export type DeckIconSource = ${[...used].map((s) => `'${s}'`).join(' | ')};`,
  '',
  `/** 갈래 이름(${Object.entries(man.categories).map(([k, v]) => `${k} ${v}`).join(' · ')}) */`,
  // 「/* @__PURE__ */」 — 아이콘을 그리지 않는 묶음에서는 묶개가 데이터를 통째로 뺀다(Object.freeze 호출은 부수 효과가 있다고 보고 남긴다)
  'export const ICON_CATEGORY_LABEL: Readonly<Record<DeckIconCategory, string>> = /* @__PURE__ */ Object.freeze({',
  ...Object.entries(man.categories).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`),
  '});',
  '',
  '/** 아이콘마다 대체 텍스트 기본값(ko)·갈래·출처 */',
  'export const ICON_INFO: Readonly<Record<DeckIconName, { ko: string; category: DeckIconCategory; source: DeckIconSource }>> = /* @__PURE__ */ Object.freeze({',
  ...man.icons.map((i) => `  ${JSON.stringify(i.name)}: { ko: ${JSON.stringify(i.ko)}, category: ${JSON.stringify(i.category)}, source: ${JSON.stringify(i.source)} },`),
  '});',
  '',
  '/** base64(데이터 URL 머리 없이) */',
  'export const ICON_PNG: Readonly<Record<DeckIconName, string>> = /* @__PURE__ */ Object.freeze({',
];
let total = 0;
for (const i of man.icons) {
  const png = await bake(fs.readFileSync(path.join(here, 'svg', `${i.name}.svg`), 'utf8'));
  total += png.length;
  lines.push(`  ${JSON.stringify(i.name)}: '${png.toString('base64')}',`);
}
lines.push('});', '');
const out = path.join(repo, 'src/lib/office/pptx/design/icons-data.ts');
fs.writeFileSync(out, lines.join('\n'));
console.log(`아이콘 ${man.icons.length}개 · PNG ${total} 바이트 · ${path.relative(repo, out)} ${fs.statSync(out).size} 바이트`);
