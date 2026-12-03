// 덱 아이콘 묶음 — 미리 구운 팔레트 PNG(한 색 + 투명도 단계)를 런타임에 원하는 색으로 바꿔 쓴다.
// 엔진 런타임은 fs·네트워크·sharp 없이 쓴다. PNG 바이트 해시는 고정하지 않는다(sharp 판마다 다르다) — 모양·개수·목록 일치만 본다.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DECK_ICON_NAMES, ICON_PX, iconLabel, iconPngData, isDeckIconName } from '../../src/lib/office/pptx/design/icons';

const ROOT = path.resolve(__dirname, '../..');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/office/icons/icons.json'), 'utf8')) as {
  sources: Record<string, { name: string; license: string }>;
  icons: { name: string; ko: string; category: string; source: string }[];
};

/** PNG 덩어리 목록 — CRC 가 맞는지까지 본다 */
function chunks(png: Buffer): { type: string; data: Buffer; crcOk: boolean }[] {
  const out: { type: string; data: Buffer; crcOk: boolean }[] = [];
  let at = 8;
  while (at < png.length) {
    const len = png.readUInt32BE(at);
    const type = png.toString('ascii', at + 4, at + 8);
    const data = png.subarray(at + 8, at + 8 + len);
    const crc = png.readUInt32BE(at + 8 + len);
    out.push({ type, data, crcOk: zlib.crc32(png.subarray(at + 4, at + 8 + len)) === crc });
    at += 12 + len;
  }
  return out;
}
const bytesOf = (dataUrl: string) => Buffer.from(dataUrl.replace(/^image\/png;base64,/, ''), 'base64');

describe('덱 아이콘 묶음', () => {
  it('목록은 30~50개이고 원본 목록(icons.json)·원본 SVG 와 같다', () => {
    expect(DECK_ICON_NAMES.length).toBeGreaterThanOrEqual(30);
    expect(DECK_ICON_NAMES.length).toBeLessThanOrEqual(50);
    expect([...DECK_ICON_NAMES]).toEqual(MANIFEST.icons.map((i) => i.name));
    for (const n of DECK_ICON_NAMES) expect(fs.existsSync(path.join(ROOT, 'scripts/office/icons/svg', `${n}.svg`)), n).toBe(true);
    for (const i of MANIFEST.icons) expect(iconLabel(i.name as (typeof DECK_ICON_NAMES)[number]), i.name).toBe(i.ko);
  });

  it('이름 확인은 자기 속성만 본다(상속 속성 이름은 아이콘이 아니다)', () => {
    expect(isDeckIconName('forklift')).toBe(true);
    for (const v of ['constructor', 'toString', '__proto__', 'hasOwnProperty', '', 'Forklift', null, 3, {}]) expect(isDeckIconName(v), String(v)).toBe(false);
  });

  it('팔레트 PNG — 정사각 ICON_PX, 4비트 색인, 팔레트 전부 요청한 색, 투명도 단계(tRNS), CRC 가 맞는다', () => {
    for (const n of DECK_ICON_NAMES) {
      const png = bytesOf(iconPngData(n, 'C0392B'));
      expect([...png.subarray(0, 8)], n).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
      const cs = chunks(png);
      expect(cs.map((c) => c.type), n).toEqual(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);
      expect(cs.every((c) => c.crcOk), n).toBe(true);
      const ihdr = cs[0].data;
      expect([ihdr.readUInt32BE(0), ihdr.readUInt32BE(4), ihdr[8], ihdr[9]], n).toEqual([ICON_PX, ICON_PX, 4, 3]);
      const plte = cs[1].data;
      for (let i = 0; i < plte.length; i += 3) expect([plte[i], plte[i + 1], plte[i + 2]], n).toEqual([0xc0, 0x39, 0x2b]);
      const trns = cs[2].data;
      expect(trns[0], n).toBe(0);
      expect(trns[trns.length - 1], n).toBe(255);
      // 선이 실제로 그려져 있다(전부 투명이 아니다)
      const raw = zlib.inflateSync(cs[3].data);
      expect(raw.some((b, i) => i % (ICON_PX / 2 + 1) !== 0 && b !== 0), n).toBe(true);
    }
  });

  it('색만 바뀌고 그림(IDAT)은 같다 · 소문자 hex 도 받는다 · 같은 요청은 같은 값', () => {
    const a = chunks(bytesOf(iconPngData('hard-hat', '000000')));
    const b = chunks(bytesOf(iconPngData('hard-hat', 'ffffff')));
    expect(a[3].data.equals(b[3].data)).toBe(true);
    expect([...b[1].data.subarray(0, 3)]).toEqual([255, 255, 255]);
    expect(iconPngData('hard-hat', 'ffffff')).toBe(iconPngData('hard-hat', 'FFFFFF'));
  });

  it('없는 이름·잘못된 색은 TypeError(조용히 빈 그림을 내지 않는다)', () => {
    expect(() => iconPngData('constructor' as never, '000000')).toThrow(TypeError);
    for (const c of ['#000000', '000', 'GGGGGG', '', '0000000']) expect(() => iconPngData('forklift', c), c).toThrow(TypeError);
  });

  it('출처 고지 — 데이터 모듈 머리(묶음에 남는 /*! 주석)와 THIRD_PARTY_NOTICES 가 실은 출처와 같다', () => {
    const data = fs.readFileSync(path.join(ROOT, 'src/lib/office/pptx/design/icons-data.ts'), 'utf8');
    const head = data.slice(0, data.indexOf('*/'));
    expect(head.startsWith('/*!')).toBe(true);
    const notices = fs.readFileSync(path.join(ROOT, 'tools/k-labor/THIRD_PARTY_NOTICES.md'), 'utf8');
    const used = new Set(MANIFEST.icons.map((i) => i.source));
    expect(head.includes('Lucide')).toBe(used.has('lucide'));
    expect(head.includes('Tabler')).toBe(used.has('tabler'));
    expect(/^### Lucide/m.test(notices)).toBe(used.has('lucide'));
    expect(/^### Tabler Icons/m.test(notices)).toBe(used.has('tabler'));
    expect(notices).toContain('ISC License');
    expect(notices).toContain('Paweł Kuna');
  });

  it('엔진 런타임 모듈은 fs·sharp·네트워크를 가져오지 않는다', () => {
    for (const f of ['icons.ts', 'icons-data.ts']) {
      const src = fs.readFileSync(path.join(ROOT, 'src/lib/office/pptx/design', f), 'utf8');
      expect(src, f).not.toMatch(/from ['"](node:)?(fs|path|https?|net|sharp)['"]/);
      expect(src, f).not.toMatch(/require\(/);
    }
  });
});
