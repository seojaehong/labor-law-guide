import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { makeNewYearPptxWithTemplate } from '@/lib/office/pptx/newyear-template';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { NEW_YEAR_AREA_LABEL, NEW_YEAR_EDITIONS } from '@/content/laws-newyear';
import { SITE_URL } from '@/lib/constants';
import { citation, fmtDate, lawGoUrl, type LawIndex } from '@/lib/laws/format';
import { buildNewYear, copyNewYear, termsLine } from '@/lib/laws/newyear';
import { extractPptx } from '@/lib/office/pptx/extract';
import { makeCompanyDeck, makeNewYearPptx, rateDelta } from '@/lib/office/pptx/newyear';
import { recolorIcon, wordLines } from '@/lib/office/pptx/newyear-styles';
import { icons } from '@/lib/office/pptx/icons/deckkit';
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
  const result = await extractPptx(bytes, undefined, { softBreak: ' ' });
  expect(result.ok, result.reason).toBe(true);
  return result.slides.map(p => p.shapes.flatMap(s => s.table?.flat() ?? [s.text]).filter(Boolean).join('\n'));
}

beforeAll(async () => {
  deck = await makeNewYearPptx(model, opts);
  pages = await readPages(deck.bytes);
});

describe('2027 annual deck', () => {
  it('defaults to report and preserves the former layout for the company fallback', async () => {
    const explicit = await makeNewYearPptx(model, { ...opts, style: 'report' });
    expect(Buffer.from(deck.bytes).equals(explicit.bytes)).toBe(true);
    expect(deck.slides).toHaveLength(29);
    const fallback = await makeCompanyDeck(model, opts);
    expect(createHash('sha256').update(fallback.bytes).digest('hex')).toBe(
      'c2f498c33f3844fb9236ee6a1745c056ef3459c19bfcfe0b274e034c9e530386',
    );
  });

  it('wraps at spaces, even if a single word exceeds the estimate', () => {
    const sentence = '「우려」만으로 작업중지 요구';
    const rows = wordLines(sentence, 1.25, 14);
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.join(' ')).toBe(sentence);
    expect(rows.some(row => row.includes('작업중지'))).toBe(true);
    expect(wordLines('작업중지', 0.2, 14)).toEqual(['작업중지']);
    expect(wordLines('시행일은 2027. 1. 1.부터', 1.4, 14)).toEqual(['시행일은', '2027. 1. 1.부터']);
  });

  it('maps flat and point SVG tokens simultaneously, including inverse white', () => {
    const svg = '#14213D #3f6cc4 #C9DCF5 #ffffff';
    expect(recolorIcon(svg, 'report')).toBe('#1B4556 #285E77 #C9DCE4 #FFFFFF');
    expect(recolorIcon(svg, 'toss', true)).toBe('#FFFFFF #CFE3FF #7FB0FA #3182F6');
    expect(recolorIcon('#14213d #3F6CC4', 'consulting')).toBe('#0A2342 #1E5BB8');
  });

  it('numbers only explicit lists of tasks and keeps commas inside each task', async () => {
    const card = model.items.find(item => item.id === 'risk-assessment-fine')!;
    const steps = ['실시 기록, 참여 증빙을 보관하세요.', '결과를 알리세요.'];
    for (const action of [steps.slice(0, 1), steps]) {
      const result = await makeNewYearPptx({ ...model, items: [{ ...card, action }] }, opts);
      const texts = await readPages(result.bytes);
      const page = texts[result.slides.findIndex(slide => slide.kind === 'item')];
      expect(page.split('할 일\n')[1]).toBe(action.length === 1 ? steps[0] : '1. ' + steps[0] + ' 2. ' + steps[1]);
    }
  });

  describe.each(['Present', 'Square'] as const)('YE Deck %s', id => {
    const family = `YE Deck ${id}` as const;
    const dir = 'public/fonts/deck/' + id.toLowerCase();
    const fonts = {
      regular: readFileSync(`${dir}/YEDeck${id}-Regular.fntdata`),
      bold: readFileSync(`${dir}/YEDeck${id}-Bold.fntdata`),
    };
    it('ships the copyright and OFL in each renamed subset and alongside it', () => {
      const original = id === 'Square' ? 'NanumSquareNeo' : 'Freesentation';
      const license = readFileSync(`public/fonts/deck/${original}-OFL.txt`, 'utf8').replaceAll('\r\n', '\n');
      expect(license).toContain(id === 'Square' ? 'NAVER Corp.' : 'The Freesentation Authors');
      expect(license).toContain('SIL OPEN FONT LICENSE Version 1.1');
      expect(license).toContain('OTHER DEALINGS IN THE FONT SOFTWARE.');
      if (id === 'Square') expect(license).toContain("Reserved Font Name 'NanumSquareNeo'");
      for (const [index, face] of Object.values(fonts).entries()) {
        expect(face.subarray(84, 84 + face.readUInt16LE(82)).toString('utf16le')).toBe(family);
        expect(face.readUInt32LE(28)).toBe(index ? 700 : 400);
        expect(face.readUInt16LE(32)).toBe(id === 'Square' ? 8 : 0);
        expect(face.includes(Buffer.from(license, 'utf16le').swap16())).toBe(true);
      }
    });
    it.each(['report', 'toss', 'consulting', 'blue'] as const)('preserves all facts, links and typography in %s', async style => {
      const result = await makeNewYearPptx(model, { ...opts, style, fonts, family });
      if (process.env.CLONE_OUTPUT && id === 'Present' && (style === 'report' || style === 'blue')) {
        writeFileSync(process.env.CLONE_OUTPUT + '/' + style + '.pptx', result.bytes);
      }
      expect(result.slides).toEqual(deck.slides);
      expect(result.warnings).toEqual([]);
      const zip = await JSZip.loadAsync(result.bytes);
      expect(result.bytes.length).toBeLessThan(3_000_000);
      expect(zip.file(/^ppt\/fonts\/.*\.fntdata$/)).toHaveLength(2);
      for (const [index, face] of Object.values(fonts).entries()) {
        const data = await zip.file(`ppt/fonts/font${index + 1}.fntdata`)!.async('nodebuffer');
        expect(data.equals(face)).toBe(true);
      }
      const pres = await zip.file('ppt/presentation.xml')!.async('string');
      expect(pres).toContain('embedTrueTypeFonts="1"');
      expect(pres).toContain(`<p:embeddedFontLst><p:embeddedFont><p:font typeface="${family}"`);
      const parts = await Promise.all(zip.file(/\.xml$/).map(file => file.async('string')));
      expect(new Set([...parts.join('').matchAll(/typeface="([^"]*)"/g)].map(m => m[1]))).toEqual(new Set([family]));
      const links = await Promise.all(zip.file(/^ppt\/slides\/_rels\/.*\.rels$/).map(file => file.async('string')));
      expect(links.join('').match(/www\.law\.go\.kr/g)).toHaveLength(17);
      const texts = await readPages(result.bytes);
      const normalized = (s: string) => s.replace(/낱말 풀이\n/g, '낱말 풀이: ').replace(/\s+/g, ' ');
      const byKind = (kind: string) => normalized(texts.filter((_, i) => result.slides[i].kind === kind).join('\n'));
      const xml = (n: number) => zip.file(`ppt/slides/slide${n}.xml`)!.async('string');
      expect(await xml(3)).toContain({ report: 'chevron', toss: '언제부터', consulting: 'So what', blue: '<a:gradFill>' }[style]);
      expect(await xml(10)).toContain({ report: '적용 대상', toss: '얼마인가요?', consulting: '0A2342', blue: '무엇이 바뀌나' }[style]);
      if (style === 'blue') {
        for (const n of [1, 29]) {
          const dots = (await xml(n)).match(/<a:prstGeom prst="ellipse".*?<\/a:solidFill>/g) ?? [];
          expect(dots).toHaveLength(15);
          expect(dots.filter(dot => dot.includes('1E3A6E'))).toHaveLength(model.items.filter(i => i.date.startsWith('202701')).length);
        }
        const allowed = new Set(Object.values(icons).flatMap(svg => [false, true].map(reverse => recolorIcon(svg, style, reverse))));
        for (const file of zip.file(/^ppt\/media\/.+/)) {
          expect(allowed.has(await file.async('string')), file.name).toBe(true);
        }
        expect(links.join('')).not.toMatch(/\/image"[^>]+TargetMode="External"/);
      }
      const fine = model.items.find(item => item.id === 'risk-assessment-fine')!;
      expect(await xml(10)).toContain('<a:t>' + (style === 'blue' ? '✓ ' : '') + fine.action + '</a:t>');
      if (style !== 'consulting') expect(await xml(3)).toContain('2/2에서 자세히');
      expect(zip.file(/^ppt\/media\/.+\.svg$/).length).toBeGreaterThan(5);
      const chars = new Set<string>(JSON.parse(readFileSync(`${dir}/characters.json`, 'utf8')));
      expect([...new Set(texts.join(''))].filter(ch => ch !== '\n' && !chars.has(ch))).toEqual([]);
      for (const { index } of result.slides) {
        const body = await xml(index);
        const sizes = [...body.matchAll(/<a:rPr\b[^>]*\bsz="(\d+)"/g)].map(m => Number(m[1]));
        expect(Math.min(...sizes)).toBeGreaterThanOrEqual(1150);
        if (index > 1) expect(Math.max(...sizes)).toBeGreaterThanOrEqual(2400);
        expect(body).toContain(`typeface="${family}"`);
        expect(body).not.toContain('typeface="Pretendard"');
        expect(body).not.toMatch(/wrap="none"|<a:(?:normAutofit|spAutoFit)\b/);
        for (const [shape] of body.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)) {
          if (!shape.includes('<a:t>')) continue;
          const [, x, y, w, h] = shape.match(/<a:off x="(-?\d+)" y="(-?\d+)"\s*\/><a:ext cx="(\d+)" cy="(\d+)"/)!.map(Number);
          expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
          expect(x + w).toBeLessThanOrEqual(13.33 * 914400);
          expect(y + h).toBeLessThanOrEqual(7.5 * 914400);
          if (index === 3 && y > 0.6 * 914400 && y < 7 * 914400) {
            expect(Number(shape.match(/\bsz="(\d+)"/)![1])).toBeGreaterThanOrEqual(1200);
          }
        }
      }
      expect(await xml(6)).toContain('<a:br/>');
      for (const item of model.items) {
        const n = result.slides.find(s => s.kind === 'item' && s.title === item.title)!.index;
        const content = normalized(texts[n - 1]);
        expect(texts[n - 1]).toContain(item.basisText);
        const rels = await zip.file(`ppt/slides/_rels/slide${n}.xml.rels`)!.async('string');
        expect(byKind('divider')).toContain(item.action);
        expect(byKind('overview')).toContain(item.title);
        for (const value of [item.title, fmtDate(item.date), NEW_YEAR_AREA_LABEL[item.area], ...item.points, item.action,
          item.who, item.pending, item.terms?.length && termsLine(item.terms)]) {
          if (value) expect(content).toContain(value);
        }
        for (const e of item.events) {
          expect(content).toContain(normalized(citation(e.law, e.promulgations[0], e.date, e.lawKind)));
          expect(rels.replaceAll('&amp;', '&')).toContain(lawGoUrl(e.promulgations[0].mst, e.date));
        }
      }
      for (const r of model.rates) {
        for (const value of [r.label, r.previous, r.current, r.note]) if (value) expect(byKind('rates')).toContain(value);
      }
      for (const kind of ['others', 'recap'] as const) {
        for (const r of model[kind]) expect(byKind(kind)).toContain([fmtDate(r.date), r.law, r.headline].join(' '));
      }
      for (const line of edition.notIncluded) expect(byKind('closing')).toContain(line);
      expect(readFileSync(`public/newyear/${style}.png`).readUInt32BE(16)).toBe(256);
    });
  });

  it.each([false, true])('embeds both subsets and covers the whole edition (template %s)', async company => {
    const fonts = {
      regular: readFileSync('public/fonts/deck/YEDeckSans-Regular.fntdata'),
      bold: readFileSync('public/fonts/deck/YEDeckSans-Bold.fntdata'),
    };
    const donor = new PptxGenJS();
    donor.layout = 'LAYOUT_WIDE';
    for (let i = 0; i < 4; i++) {
      const slide = donor.addSlide();
      slide.background = { color: 'F8F6F2' };
      slide.addShape('line', { x: 1, y: 0.67, w: 10, h: 0, line: { color: '795518' } });
    }
    const data = new Uint8Array(await donor.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
    const build = () => company ? makeNewYearPptxWithTemplate(model, { ...opts, fonts }, data)
      : makeNewYearPptx(model, { ...opts, fonts });
    const result = await build();
    if ('level' in result) expect(result.level).toBe(2);
    else expect(result.bytes.length).toBeLessThan(1_000_000);
    expect(Buffer.from(result.bytes).equals((await build()).bytes)).toBe(true);
    const z = await JSZip.loadAsync(result.bytes);
    const xml = (path: string) => z.file(path)!.async('string');
    expect(z.file(/\.fntdata$/)).toHaveLength(2);
    expect(await xml('[Content_Types].xml')).toContain('Extension="fntdata" ContentType="application/x-fontdata"');
    const pres = await xml('ppt/presentation.xml');
    expect(pres).toContain('embedTrueTypeFonts="1"');
    expect(pres).toMatch(/<p:notesSz [^>]*\/><p:embeddedFontLst><p:embeddedFont><p:font typeface="YE Deck Sans"/);
    const rels = await xml('ppt/_rels/presentation.xml.rels');
    for (const [i, weight] of (['regular', 'bold'] as const).entries()) {
      const path = 'fonts/font' + (i + 1) + '.fntdata';
      const id = pres.match(new RegExp('<p:' + weight + ' r:id="([^"]+)"'))![1];
      expect(rels).toContain('Id="' + id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="' + path + '"');
      const f = await z.file('ppt/' + path)!.async('nodebuffer');
      expect(f.equals(fonts[weight])).toBe(true);
      expect(f.readUInt32LE(0)).toBe(f.length);
      expect(f.readUInt32LE(8)).toBe(0x00020001);
      expect(f.readUInt32LE(12)).toBe(0);
      expect(f.readUInt16LE(34)).toBe(0x504c);
      expect(f.subarray(84, 84 + f.readUInt16LE(82)).toString('utf16le')).toBe('YE Deck Sans');
      let offset = 80;
      for (let n = 0; n < 5; n++) offset += 4 + f.readUInt16LE(offset + 2);
      expect(f.readUInt32LE(4)).toBe(f.length - offset);
      expect(f.readUInt32BE(offset)).toBe(0x10000);
    }
    for (const file of z.file(/^ppt\/theme\/theme\d+\.xml$/)) {
      expect((await file.async('string')).match(/<a:(?:latin|ea) typeface="YE Deck Sans"/g)).toHaveLength(4);
    }
    const slides = z.file(/^ppt\/slides\/slide\d+\.xml$/);
    expect(slides.length).toBeLessThanOrEqual(31);
    const body = (await Promise.all(slides.map(f => f.async('string')))).join('');
    for (const [run] of body.matchAll(/<a:rPr\b[^>]*>.*?<\/a:rPr>/g)) {
      expect(run).toContain('<a:latin typeface="YE Deck Sans"');
      expect(run).toContain('<a:ea typeface="YE Deck Sans"');
    }
    if (company) expect(new Set([...body.matchAll(/<a:rPr\b[^>]*\bsz="(\d+)"/g)].map(m => m[1])).size).toBeLessThanOrEqual(3);
    if (company) {
      expect(body).toContain('F8F6F2');
      for (const i of [3, 6, 25]) {
        const slide = await xml('ppt/slides/slide' + i + '.xml');
        expect(slide).toMatch(/<a:prstGeom prst="rect">.*?<\/a:prstGeom><a:solidFill><a:srgbClr val="FFFFFF"/);
      }
      expect(body).toMatch(/<a:srgbClr val="FFFFFF"\/><\/a:solidFill>[^<]*(?:<a:(?:latin|ea|cs) [^>]*\/>)*<\/a:rPr><a:t>[^<]* 시행<\/a:t>/);
    }
    const texts = await readPages(result.bytes);
    const overview = texts.slice(2, 4);
    expect(overview).toHaveLength(2);
    for (const page of overview) expect(model.items.filter(item => page.includes(item.title)).length).toBeGreaterThan(1);
    const chars = new Set<string>(JSON.parse(readFileSync('public/fonts/deck/characters.json', 'utf8')));
    for (const c of '「」『』·…→①◆') expect(chars.has(c), c).toBe(true);
    const all = texts.join('\n');
    expect([...new Set(all)].filter(c => c !== '\n' && !chars.has(c)), 'Run python scripts/build-deck-fonts.py').toEqual([]);
    for (const item of model.items) {
      expect(texts.some(page => page.includes(item.title) && page.includes(item.basisText))).toBe(true);
      for (const value of [...item.points, item.action, item.who, item.pending]) if (value) expect(all.replace(/\s+/g, ' ')).toContain(value);
    }
    for (const row of [...model.others, ...model.recap]) expect(all).toContain(row.headline);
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
      for (const part of parts) {
        expect(part).toContain(item.basisText);
        expect(part).toContain('출처:');
      }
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

  it.each(['report', 'toss', 'consulting', 'blue'] as const)('starts each %s checklist at the top with one editable row per item', async style => {
    const result = await makeNewYearPptx(model, { ...opts, style });
    const zip = await JSZip.loadAsync(result.bytes);
    const { slides } = await extractPptx(result.bytes);
    const sizes = new Set<string>();
    for (const { index, area } of result.slides.filter(s => s.kind === 'divider')) {
      const items = model.items.filter(item => item.area === area);
      const shapes = slides[index - 1].shapes;
      const tables = shapes.flatMap(shape => shape.table ? [shape.table] : []);
      expect(tables).toHaveLength(1);
      expect(tables[0].map(([check, task, date, basis]) => [check, task, date, basis.replaceAll('\n', ' ')])).toEqual([
        ['확인', '할 일', '시행일', '근거 조문'],
        ...items.map(item => ['□', item.title + '\n' + item.action, fmtDate(item.date), item.basisText]),
      ]);
      const xml = await zip.file(`ppt/slides/slide${index}.xml`)!.async('string');
      const frame = xml.match(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/)![0];
      expect(Number(frame.match(/<a:off x="\d+" y="(\d+)"/)![1])).toBeLessThanOrEqual(2.1 * 914400);
      const rows = [...frame.matchAll(/<a:tr h="(\d+)">([\s\S]*?)<\/a:tr>/g)];
      const headers = [...rows[0][2].matchAll(/<a:rPr\b[^>]*\bsz="(\d+)"/g)];
      expect(headers).toHaveLength(4);
      expect(Math.min(...headers.map(m => Number(m[1])))).toBeGreaterThanOrEqual(1200);
      for (const [, , row] of rows.slice(1)) {
        expect(row.match(/<a:tcPr [^>]*anchor="t"/g)).toHaveLength(4);
        const [, title, action, date, basis] = [...row.matchAll(/<a:rPr\b[^>]*\bsz="(\d+)"/g)].map(m => m[1]);
        expect(Number(title)).toBeLessThan(Number(action));
        for (const size of [action, date, basis]) sizes.add(size);
      }
      if (items.length > 2) expect(new Set(rows.slice(1).map(r => r[1])).size).toBeGreaterThan(1);
      if (items.length <= 2) expect(shapes.map(s => s.text)).toEqual(expect.arrayContaining(['담당자', '완료일']));
    }
    expect(sizes.size).toBe(1);
    expect(['1300', '1400']).toContain([...sizes][0]);
  });

  it('continues oversized tasks without losing words or adding another checkbox', async () => {
    const item = model.items[0];
    const action = Array.from({ length: 45 }, (_, i) => `${i + 1} ${item.action}`).join(' ');
    const result = await makeNewYearPptx({ ...model, items: [{ ...item, action }] }, opts);
    const { slides } = await extractPptx(result.bytes);
    const rows = result.slides.filter(s => s.kind === 'divider').flatMap(({ index }) =>
      slides[index - 1].shapes.flatMap(s => s.table?.slice(1) ?? []));
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.filter(([check]) => check === '□')).toHaveLength(1);
    expect(rows.map(([, task]) => task.slice(item.title.length).trim()).join(' ')).toBe(action);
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
      for (const text of [`${m.items.length}건 핵심`, `${m.others.length}건 그 밖`, `${m.recap.length}건 지난 하반기`,
        `${new URL(SITE_URL).host}/laws/2027`, '2027년에 시행되는 노동관계법령 개정 가운데 회사가 미리 챙길 것을 골랐습니다.']) {
        expect(cover.replace(/\s+/g, ' ')).toContain(text);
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
    const headings = [...timeline.matchAll(/^(\d+월) · \d+건/gm)].map(m => m[1]);
    expect([...new Set(headings)]).toEqual(months.map(m => `${m}월`));
    const positions = model.items.map(item => timeline.indexOf(item.title));
    expect(positions.every(n => n >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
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
    expect(pages[0].replace(/\s+/g, ' ')).toContain('2027년 새해 달라지는 노동관계법령');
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
        if (value) expect(text.replace(/낱말 풀이\n/g, '낱말 풀이: ').replace(/\s+/g, ' ')).toContain(value);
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

  it.each(['report', 'blue'] as const)('05 continues a long %s card with sources and numbered warnings', async style => {
    const item = model.items[0];
    const points = Array.from({ length: 35 }, (_, i) => `${i + 1}. ${item.points[0]}`);
    const long = await makeNewYearPptx({ ...model, items: [{ ...item, points }] }, { ...opts, style });
    const texts = await readPages(long.bytes);
    const parts = long.slides.filter(s => s.kind === 'item').map(s => texts[s.index - 1]);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(part).toContain('근거:');
    for (const point of points) expect(parts.join(' ').replace(/\s+/g, ' ')).toContain(point);
    expect(long.warnings.some(w => /\d+장/.test(w))).toBe(true);
  });
});
