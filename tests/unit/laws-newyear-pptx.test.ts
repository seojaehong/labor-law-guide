import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { NEW_YEAR_AREA_LABEL, NEW_YEAR_EDITIONS } from '@/content/laws-newyear';
import { SITE_URL } from '@/lib/constants';
import { citation, fmtDate, lawGoUrl, type LawIndex } from '@/lib/laws/format';
import { buildNewYear, copyNewYear, termsLine } from '@/lib/laws/newyear';
import { extractPptx } from '@/lib/office/pptx/extract';
import { makeNewYearPptx } from '@/lib/office/pptx/newyear';
import { bannedHits } from '@/lib/tool-kit/banned';

const edition = NEW_YEAR_EDITIONS.find(e => e.year === 2027)!;
const model = buildNewYear(edition, JSON.parse(readFileSync('public/data/laws/index.json', 'utf8')) as LawIndex);
const opts = { year: edition.year, checked: edition.checked, today: '20261216' };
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
  const section = (kind: string) => pages.filter((_, i) => deck.slides[i].kind === kind).join('\n');

  it('orders all sections and maps one-based page numbers to the actual slides', () => {
    expect(model.items).toHaveLength(15);
    expect(model.recap).toHaveLength(13);
    expect(model.others.length).toBeGreaterThan(0);
    const kinds = deck.slides.map(s => s.kind);
    const count = (kind: string) => kinds.filter(k => k === kind).length;
    for (const kind of ['overview', 'others', 'recap']) expect(count(kind)).toBeGreaterThanOrEqual(1);
    expect(count('item')).toBeGreaterThanOrEqual(15);
    expect(kinds.join(' ')).toMatch(/^cover rates (overview )+(item )+(others )+(recap )+closing$/);
    expect(pages).toHaveLength(3 + count('overview') + count('item') + count('others') + count('recap'));
    expect(deck.slides.map(s => s.index)).toEqual(pages.map((_, i) => i + 1));
    expect(deck.warnings).toEqual([]);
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
  expect(source).not.toMatch(/import\s+(?!type\b)[^;]*?from\s+['"](?:pptxgenjs|@\/lib\/office\/pptx\/newyear)['"]/);
});
