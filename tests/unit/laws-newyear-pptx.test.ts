import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { NEW_YEAR_AREA_LABEL, NEW_YEAR_EDITIONS } from '@/content/laws-newyear';
import { SITE_URL } from '@/lib/constants';
import { citation, fmtDate, lawGoUrl, type LawIndex } from '@/lib/laws/format';
import { buildNewYear, copyNewYear, termsLine } from '@/lib/laws/newyear';
import { extractPptx } from '@/lib/office/pptx/extract';
import { makeNewYearPptx, rateDelta } from '@/lib/office/pptx/newyear';
import { bannedHits } from '@/lib/tool-kit/banned';

const edition = NEW_YEAR_EDITIONS.find(e => e.year === 2027)!;
const model = buildNewYear(edition, JSON.parse(readFileSync('public/data/laws/index.json', 'utf8')) as LawIndex);
const opts = { year: edition.year, checked: edition.checked, today: '20261216' };
const palette = {
  ink: '151413', sub: '524639', line: 'D4C6BE', soft: 'F4EFE9',
  accent: '795518', bg: 'FFFDFC', font: 'Malgun Gothic',
};
const safe = { top: 1_435_100, bottom: 914_400 };
let deck: Awaited<ReturnType<typeof makeNewYearPptx>>;
let pages: string[];

async function readPages(bytes: Uint8Array) {
  const result = await extractPptx(bytes);
  expect(result.ok, result.reason).toBe(true);
  return result.slides.map(p => p.shapes.flatMap(s => s.table?.flat() ?? [s.text]).filter(Boolean).join('\n'));
}

beforeAll(async () => {
  deck = await makeNewYearPptx(model, opts);
  pages = await readPages(deck.bytes);
});

describe('2027 annual deck', () => {
  it('keeps the bytes produced by 9c8f0cdc without template options', () => {
    expect(createHash('sha256').update(deck.bytes).digest('hex')).toBe(
      '0b632bb304e95ec6a43856cd7d83c646db477bcb528259a6dd55277ac6cf4c37',
    );
  });

  it('uses the supplied roles and font, retaining the pending ink', async () => {
    const custom = await makeNewYearPptx(model, { ...opts, palette });
    const zip = await JSZip.loadAsync(custom.bytes);
    const xml = (await Promise.all(zip.file(/^ppt\/slides\/slide\d+\.xml$/).map(f => f.async('string')))).join('');
    for (const value of Object.values(palette)) expect(xml.includes(value), value).toBe(true);
    expect(xml).not.toMatch(/285E77|맑은 고딕/);
    expect(xml).toMatch(/B26B00[^]*?하위법령 확정 전/);
    expect(await zip.file('ppt/theme/theme1.xml')!.async('string')).toContain('<a:hlink><a:srgbClr val="795518"');
  });

  it('keeps all shapes inside the safe bands and carries text to extra slides', async () => {
    const custom = await makeNewYearPptx(model, { ...opts, palette, safe });
    expect(custom.slides.length).toBeGreaterThan(deck.slides.length);
    const zip = await JSZip.loadAsync(custom.bytes);
    const texts = await readPages(custom.bytes);
    for (const { index } of custom.slides) {
      const xml = await zip.file('ppt/slides/slide' + index + '.xml')!.async('string');
      const boxes = [...xml.matchAll(/<a:off x="-?\d+" y="(-?\d+)"\s*\/><a:ext cx="(\d+)" cy="(\d+)"/g)]
        .filter(([, , w, h]) => +w + +h > 0);
      expect(boxes.length).toBeGreaterThan(0);
      for (const [, y, , h] of boxes) {
        expect(+y, 'slide ' + index).toBeGreaterThanOrEqual(safe.top + 137160);
        expect(+y + +h, 'slide ' + index).toBeLessThanOrEqual(6858000 - safe.bottom - 137160);
      }
    }
    for (const item of model.items) {
      const parts = custom.slides.filter(s => s.kind === 'item' && s.title === item.title).map(s => texts[s.index - 1]);
      for (const text of [item.title, ...item.points, item.who, item.action, item.pending, item.terms && termsLine(item.terms)]) {
        if (text) expect(parts.join('\n')).toContain(text);
      }
      for (const part of parts) expect(part).toContain('출처:');
    }
    const all = texts.join('\n');
    for (const e of [...model.others, ...model.recap]) expect(all).toContain(e.headline);
    for (const line of edition.notIncluded) expect(all).toContain(line);
  });

  const section = (kind: string) => pages.filter((_, i) => deck.slides[i].kind === kind).join('\n');

  it('orders all sections and maps one-based page numbers to the actual slides', () => {
    expect(model.items).toHaveLength(15);
    expect(model.recap).toHaveLength(13);
    expect(model.others.length).toBeGreaterThan(0);
    const kinds = deck.slides.map(s => s.kind);
    const count = (kind: string) => kinds.filter(k => k === kind).length;
    for (const kind of ['overview', 'others', 'recap']) expect(count(kind)).toBeGreaterThanOrEqual(1);
    expect(count('item')).toBeGreaterThanOrEqual(15);
    expect(kinds.join(' ')).toMatch(/^cover rates (overview )+(divider (item )+)+(others )+(recap )+closing$/);
    expect(pages).toHaveLength(3 + count('overview') + count('divider') + count('item') + count('others') + count('recap'));
    expect(deck.slides.map(s => s.index)).toEqual(pages.map((_, i) => i + 1));
    expect(deck.warnings).toEqual([]);
  });

  it('groups cards in area order, preserving the dates and order inside each area', () => {
    const areas = Object.entries(NEW_YEAR_AREA_LABEL).filter(([area]) => model.items.some(i => i.area === area));
    const dividers = deck.slides.filter(s => s.kind === 'divider');
    expect(dividers).toHaveLength(areas.length);
    areas.forEach(([area, label], i) => {
      const items = model.items.filter(item => item.area === area);
      const divider = dividers[i];
      expect(divider.area).toBe(area);
      for (const token of [String(i + 1).padStart(2, '0'), label, `${items.length}건`]) {
        expect(pages[divider.index - 1]).toContain(token);
      }
      const cards = deck.slides.slice(divider.index, dividers[i + 1]?.index).filter(s => s.kind === 'item');
      expect(cards.map(c => c.title)).toEqual(items.map(item => item.title));
      for (const card of cards) {
        expect(card.area).toBe(area);
        expect(pages[card.index - 1]).toContain(label);
      }
    });
  });

  it('uses the actual counts, site address and page description on the cover', async () => {
    for (const m of [model, { ...model, items: model.items.slice(0, 1), others: [], recap: [] }]) {
      const [cover] = await readPages((await makeNewYearPptx(m, opts)).bytes);
      for (const text of [`핵심 ${m.items.length}건`, `그 밖 ${m.others.length}건`, `지난 하반기 ${m.recap.length}건`,
        `${new URL(SITE_URL).host}/laws/2027`, '2027년에 시행되는 노동관계법령 개정 가운데 회사가 미리 챙길 것을 골랐습니다.']) {
        expect(cover).toContain(text);
      }
    }
  });

  it('shows only comparable rate changes in won and percentage points', () => {
    expect(rateDelta('10,320원', '10,700원')).toBe('+380원');
    expect(rateDelta('9.5%', '10%')).toBe('+0.5%p');
    expect(rateDelta('10%', '9.8%')).toBe('−0.2%p');
    expect(rateDelta('10,700원', '10,320원')).toBe('−380원');
    for (const value of ['미정', '10%', '1,23원', '10원부터', null]) expect(rateDelta('1원', value)).toBeNull();
    expect(rateDelta(null, '1원')).toBeNull();
    for (const delta of ['+380원', '+0.5%p']) expect(section('rates')).toContain(delta);
  });

  it('keeps month columns chronological, including months with many entries', () => {
    const timeline = section('overview');
    const months = [...new Set(model.items.map(item => Number(item.date.slice(4, 6))))];
    const headings = timeline.split('\n').filter(line => /^\d+월$/.test(line));
    expect([...new Set(headings)]).toEqual(months.map(m => `${m}월`));
    const positions = model.items.map(item => timeline.indexOf(item.title));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('limits slide inks and type sizes and reserves amber for the pending label', async () => {
    const zip = await JSZip.loadAsync(deck.bytes);
    const accents = new Set<string>();
    const neutral = new Set(['000000', 'FFFFFF', '1F2320', '5F665F', 'DEDED6', 'F4F4EF']);
    for (const { index, kind } of deck.slides) {
      const xml = await zip.file(`ppt/slides/slide${index}.xml`)!.async('string');
      for (const [, color] of xml.matchAll(/<a:srgbClr val="([\da-f]{6})"/gi)) {
        if (!neutral.has(color)) accents.add(color);
      }
      for (const [run] of xml.matchAll(/<a:r>[\s\S]*?<\/a:r>/g)) {
        if (run.includes('B26B00')) expect(run).toContain('하위법령 확정 전');
      }
      const sizes = new Set([...xml.matchAll(/<a:rPr\b[^>]*\bsz="(\d+)"/g)].map(m => Number(m[1])));
      expect(sizes.size).toBeGreaterThan(0);
      expect(sizes.size, `slide ${index}`).toBeLessThanOrEqual(4);
      if (kind === 'item') expect(Math.min(...sizes)).toBeGreaterThanOrEqual(1200);
    }
    expect(accents).toEqual(new Set(['285E77', 'B26B00']));
  });

  it.each([opts, { ...opts, palette, safe }])('continues an oversized right column without dropping words or sources', async options => {
    const item = model.items[0];
    const action = Array.from({ length: 45 }, (_, i) => `${i + 1} ${item.action}`).join(' ');
    const long = await makeNewYearPptx({ ...model, items: [{ ...item, action }] }, options);
    const texts = await readPages(long.bytes);
    const parts = long.slides.filter(s => s.kind === 'item').map(s => texts[s.index - 1]);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(part).toContain('출처:');
    const chunks = parts.map(part => part.split('할 일\n')[1]?.split('\n')[0]).filter(Boolean);
    expect(chunks.join(' ')).toBe(action);
    expect(long.warnings.some(w => /\d+장/.test(w))).toBe(true);
  });

  it('includes both years, grouped overview, complete event tables and closing notes', () => {
    expect(pages[0]).toContain('2027년 새해 달라지는 노동관계법령');
    expect(pages[0]).toContain(`법제처 원문 기준 · ${edition.checked} 확인`);
    for (const rate of model.rates) {
      for (const value of [rate.label, rate.previous, rate.current, rate.note]) if (value) expect(section('rates')).toContain(value);
    }
    const overview = section('overview');
    for (const item of model.items) {
      for (const text of [NEW_YEAR_AREA_LABEL[item.area], fmtDate(item.date), item.title]) expect(overview).toContain(text);
    }
    for (const kind of ['others', 'recap'] as const) {
      for (const event of model[kind]) {
        for (const text of [fmtDate(event.date), event.law, event.headline]) expect(section(kind)).toContain(text);
      }
    }
    for (const text of [...edition.notIncluded, '법적 효력은 관보와', `${SITE_URL}/laws/2027`]) expect(section('closing')).toContain(text);
    expect(pages.join('\n')).not.toMatch(/D[-+]\d+|D-day|시행 중/i);
    expect(bannedHits(pages.join('\n'))).toEqual([]);
    expect(bannedHits('임금체불입니다.')).toContain('체불');
  });

  it('keeps every sentence and each copy source with a working link on its own item', async () => {
    const zip = await JSZip.loadAsync(deck.bytes);
    for (const item of model.items) {
      const slides = deck.slides.filter(s => s.kind === 'item' && s.title === item.title);
      expect(slides.length).toBeGreaterThan(0);
      const text = slides.map(s => pages[s.index - 1]).join('\n');
      for (const value of [item.title, fmtDate(item.date), ...item.points, item.who, item.action, item.pending, item.terms?.length ? termsLine(item.terms) : undefined]) {
        if (value) expect(text).toContain(value);
      }
      if (item.pending) expect(text).toContain('하위법령 확정 전');
      for (const { index } of slides) {
        const rels = await zip.file(`ppt/slides/_rels/slide${index}.xml.rels`)!.async('string');
        for (const e of item.events) {
          const source = citation(e.law, e.promulgations[0], e.date, e.lawKind);
          expect(copyNewYear([item])).toContain(source);
          expect(pages[index - 1]).toContain(source);
          const url = lawGoUrl(e.promulgations[0].mst, e.date);
          expect(url).toBeTruthy();
          expect(rels.replaceAll('&amp;', '&')).toContain(url);
        }
      }
    }
  });

  it('is smaller than 2 MB and identical even across clock changes', async () => {
    expect(deck.bytes.byteLength).toBeLessThan(2_000_000);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
      const again = await makeNewYearPptx(model, opts);
      expect(Buffer.from(deck.bytes).equals(again.bytes)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('continues a long card with sources and numbered warnings', async () => {
    const item = model.items[0];
    const points = Array.from({ length: 35 }, (_, i) => `${i + 1}. ${item.points[0]}`);
    const long = await makeNewYearPptx({ ...model, items: [{ ...item, points }] }, opts);
    const texts = await readPages(long.bytes);
    const parts = long.slides.filter(s => s.kind === 'item').map(s => texts[s.index - 1]);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(part).toContain('근거:');
    for (const point of points) expect(parts.join('\n')).toContain(point);
    expect(long.warnings.some(w => /\d+장/.test(w))).toBe(true);
  });
});

it('loads the engine only on demand and offers all items', () => {
  const source = readFileSync('src/app/laws/[year]/NewYearClient.tsx', 'utf8');
  expect(source).toContain('PPT로 받기');
  expect(source).toContain('전체 항목을 담습니다');
  expect(source).toContain('만드는 중…');
  expect(source).toMatch(/await import\(['"]@\/lib\/office\/pptx\/newyear['"]\)/);
  expect(source).toContain('우리 회사 양식으로 받기');
  expect(source).toContain('accept=".pptx"');
  expect(source).toContain('올린 파일은 이 브라우저 안에서만 읽고 어디에도 보내지 않습니다.');
  expect(source).toMatch(/await import\(['"]@\/lib\/office\/pptx\/newyear-template['"]\)/);
  expect(source).not.toMatch(/import\s+(?!type\b)[^;]*?from\s+['"](?:pptxgenjs|@\/lib\/office\/pptx\/(?:newyear|template)[^'"]*)['"]/);
});
