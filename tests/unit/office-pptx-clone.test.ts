import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import TemplatePicker from '@/app/laws/[year]/TemplatePicker';
import { NEW_YEAR_EDITIONS } from '@/content/laws-newyear';
import { lawGoUrl, type LawIndex } from '@/lib/laws/format';
import { buildNewYear } from '@/lib/laws/newyear';
import { makeCompanyDeck } from '@/lib/office/pptx/newyear';
import { makeNewYearPptxWithTemplate, previewTemplate } from '@/lib/office/pptx/newyear-template';
import { applyTemplate, paletteFromTemplate, readTemplate } from '@/lib/office/pptx/template';
import { child, local, parse, relPath, relType, resolve, type Element } from '@/lib/office/pptx/template/package';
import { inspect } from '@/lib/office/pptx/template/read';
import { inferFrames } from '@/lib/office/pptx/template/roles';

const edition = NEW_YEAR_EDITIONS.find(e => e.year === 2027)!;
const model = buildNewYear(edition, JSON.parse(readFileSync('public/data/laws/index.json', 'utf8')) as LawIndex);
const opts = { year: edition.year, checked: edition.checked, fonts: {
  regular: readFileSync('public/fonts/deck/YEDeckSans-Regular.fntdata'),
  bold: readFileSync('public/fonts/deck/YEDeckSans-Bold.fntdata'),
} };
const samples = {
  A: join(homedir(), 'OneDrive/_30_컨설팅/2026/기후회의모더레이터/10_작업산출물/2026-12-15_결과보고PPT/2026기후시민회의_결과보고PPT_센터작성_261215.pptx'),
  B: join(homedir(), 'OneDrive/_50_교육강의/현대모비스_면접관교육영상_20261214/03_제안서/20261217_제안서_면접관교육영상_태광노무법인_현대모비스.pptx'),
};
const xml = (zip: JSZip, path: string) => zip.file(path)!.async('string');
const compact = (s: string) => s.replace(/\s/g, '');
function nodes(n: Element, name: string): Element[] {
  return local(n) === name ? [n] : n.children.flatMap(c => nodes(c, name));
}

function hue(hex: string) {
  const [r, g, b] = hex.match(/../g)!.map(v => parseInt(v, 16));
  const max = Math.max(r, g, b), range = max - Math.min(r, g, b);
  return (360 + 60 * (max === r ? (g - b) / range : max === g ? 2 + (b - r) / range : 4 + (r - g) / range)) % 360;
}

it.skipIf(!existsSync(samples.A))('uses only the active layout for legacy margins on A', async () => {
  const bytes = readFileSync(samples.A);
  const info = await readTemplate(bytes);
  if (!info.ok) throw new Error(info.reason);
  const deck = await makeCompanyDeck(model, { ...opts, palette: paletteFromTemplate(info, true),
    safe: { top: info.safeTop, bottom: info.safeBottom }, artwork: { cover: info.coverDecor, closing: info.closingDecor } });
  expect((await applyTemplate(deck.bytes, bytes, { artwork: true })).level).toBe(2);
});

for (const [label, path] of Object.entries(samples)) {
  it.skipIf(!existsSync(path))('retains the real cover, body and complete annual data on ' + label, async () => {
    const bytes = readFileSync(path);
    const result = await makeNewYearPptxWithTemplate(model, opts, bytes);
    expect(result.level, result.warnings.join(' ')).toBe(3);
    if (process.env.CLONE_OUTPUT) writeFileSync(join(process.env.CLONE_OUTPUT, label + '.pptx'), result.bytes);
    const source = await JSZip.loadAsync(bytes);
    const zip = await JSZip.loadAsync(result.bytes);
    const template = await inspect(bytes);
    const frames = inferFrames(template);
    const { safe } = frames;
    expect(frames.cover.slide.layout).toMatch(label === 'A' ? /Layout75\.xml$/ : /Layout7\.xml$/);
    expect(frames.body.slide.layout).toMatch(label === 'A' ? /Layout16\.xml$/ : /Layout7\.xml$/);
    expect(frames.closing.slide.master).toBe(frames.cover.slide.master);
    expect(zip.file(/^ppt\/slideLayouts\/[^/]+\.xml$/)).toHaveLength(label === 'A' ? 2 : 1);
    const body = label === 'A' ? 2 : 3;
    const original = parse(await xml(source, 'ppt/slides/slide' + body + '.xml'), 'sld');
    const names = label === 'A' ? ['Text Box 58', 'AS-IS', '직사각형 2'] : ['Rectangle 4', 'Diamond 2', 'Rectangle 7', 'Rectangle 8'];
    const shape = (s: Element, name: string) => nodes(s, 'sp').find(k => nodes(k, 'cNvPr')[0].attrs.name === name)!;
    const slideFiles = zip.file(/^ppt\/slides\/slide\d+\.xml$/);
    const texts: string[] = [], links: string[] = [];
    const brand = label === 'A' ? '00816D' : 'C09F66';
    const layouts: string[] = [];
    const checklistRows: string[][] = [];
    for (let i = 1; i <= slideFiles.length; i++) {
      const file = 'ppt/slides/slide' + i + '.xml';
      const slide = parse(await xml(zip, file), 'sld');
      const ids = nodes(slide, 'cNvPr').map(n => n.attrs.id);
      expect(new Set(ids).size).toBe(ids.length);
      const rels = parse(await xml(zip, relPath(file)), 'Relationships').children;
      for (const click of nodes(slide, 'hlinkClick')) links.push(rels.find(r => r.attrs.Id === click.attrs['r:id'])!.attrs.Target);
      texts.push(nodes(slide, 't').map(t => t.text).join(' '));
      const shapes = nodes(slide, 'sp');
      const named = (name: string) => shapes.filter(s => nodes(s, 'cNvPr')[0].attrs.name === name);
      if (i === 1) expect(texts[0]).toContain('새해 달라지는 노동관계법령');
      if (i === 2) {
        expect(named('Rate card')).toHaveLength(2);
        expect(texts[1]).toContain('+380원');
        expect(texts[1]).toContain('+0.5%p');
        expect(texts[1]).toContain('최저임금 고시');
      }
      if (i === 3) {
        expect(named('Month')).toHaveLength(5);
        expect(texts[2]).toContain('1월 · 8건');
      }
      for (const name of ['Rate card', 'Rate rule', 'Month', '적용 대상', '할 일', 'Single statement', 'Change card', 'Source rule']) {
        for (const s of named(name)) {
          const color = child(child(child(s, 'spPr'), 'solidFill'), 'srgbClr')!.attrs.val;
          expect(Math.abs(hue(color) - hue(brand)), name + ' ' + color).toBeLessThanOrEqual(15);
          if (name === 'Rate rule') expect(color).toBe(brand);
        }
      }
      const item = model.items[i - 4];
      if (item) {
        expect(named('적용 대상')).toHaveLength(1);
        expect(named('할 일')).toHaveLength(1);
        if (item.points.length === 1) {
          expect(named('Single statement')).toHaveLength(1);
          const statement = shapes.find(s => nodes(s, 't').some(t => t.text === item.points[0]))!;
          expect(+nodes(statement, 'rPr')[0].attrs.sz).toBeGreaterThanOrEqual(2000);
        } else {
          layouts.push(named('Change list').length ? 'list' : 'cards');
          if (layouts.at(-1) === 'cards') expect(named('Change card')).toHaveLength(item.points.length);
        }
      }
      for (const table of nodes(slide, 'tbl')) {
        const [header, ...rows] = nodes(table, 'tr').map(r => nodes(r, 'tc').map(c => nodes(c, 't').map(t => t.text).join('')));
        expect(header).toEqual(['시행일', '분야', '할 일', '적용 대상', '완료']);
        checklistRows.push(...rows);
      }
      if (i === 1 || i === slideFiles.length) continue;
      const added = nodes(slide, 'sp').filter(s => /^Text \d+$/.test(nodes(s, 'cNvPr')[0].attrs.name));
      expect(added.length).toBeGreaterThan(0);
      for (const s of added) {
        const xf = child(child(s, 'spPr'), 'xfrm');
        const off = child(xf, 'off')!.attrs, ext = child(xf, 'ext')!.attrs;
        expect(+off.x).toBeGreaterThanOrEqual(safe.x - 1);
        expect(+off.y).toBeGreaterThanOrEqual(safe.y - 1);
        expect(+off.x + +ext.cx).toBeLessThanOrEqual(safe.x + safe.cx + 1);
        expect(+off.y + +ext.cy).toBeLessThanOrEqual(safe.y + safe.cy + 1);
        expect(nodes(s, 'ea')[0].attrs.typeface).toBe('맑은 고딕');
      }
      for (const name of names) {
        const donor = shape(original, name);
        const copy = shape(slide, name);
        expect(child(copy, 'spPr')).toEqual(child(donor, 'spPr'));
        const style = (s: Element) => {
          const props = nodes(s, 'rPr')[0];
          // An invisible alpha-zero stroke can be represented by noFill in the clone.
          return props && { attrs: props.attrs, fill: child(props, 'solidFill'), font: child(props, 'ea'), latin: child(props, 'latin') };
        };
        expect(style(copy)).toEqual(style(donor));
      }
      expect(nodes(slide, 'pic').length).toBeGreaterThan(0);
    }
    const all = compact(texts.join(' '));
    expect(layouts).toEqual(Array.from({ length: 13 }, (_, i) => i % 2 ? 'cards' : 'list'));
    expect(checklistRows.map(r => r.slice(2))).toEqual(model.items.map(item => [item.action, item.who, '□']));
    const checklist = texts.filter(t => t.includes('점검표')).join(' ');
    expect(checklist.match(/□/g)).toHaveLength(model.items.length);
    const expectedLinks: string[] = [];
    for (const card of model.items) {
      for (const fact of [card.title, ...card.points, card.who, card.action, card.pending, ...card.terms?.flat() ?? []]) {
        if (fact) expect(all).toContain(compact(fact));
      }
      expect(compact(checklist)).toContain(compact(card.action));
      for (const event of card.events) {
        const link = lawGoUrl(event.promulgations[0]?.mst ?? null, event.date);
        if (link) expectedLinks.push(link);
      }
    }
    expect(links.filter(url => expectedLinks.includes(url)).sort()).toEqual(expectedLinks.sort());
    for (const row of [...model.others, ...model.recap]) expect(all).toContain(compact(row.headline));
    for (const line of edition.notIncluded) expect(all).toContain(compact(line));
    for (const rate of model.rates) expect(all).toContain(compact(rate.note));
    const media = new Set<string>();
    for (const f of zip.file(/\.rels$/)) {
      const owner = f.name.replace('_rels/', '').slice(0, -5);
      for (const r of parse(await f.async('string'), 'Relationships').children) {
        if (r.attrs.TargetMode === 'External') continue;
        const target = resolve(owner, r);
        expect(!!zip.file(target), target).toBe(true);
        if (relType(r) === 'image') media.add(target);
      }
    }
    expect(zip.file(/^ppt\/media\/[^/]+$/).map(f => f.name).sort()).toEqual([...media].sort());
    const assets = await Promise.all([...media].map(f => zip.file(f)!.async('nodebuffer')));
    for (const file of [frames.cover.slide.path, frames.cover.slide.layout, frames.body.slide.path, frames.closing.slide.path]) {
      const rels = parse(await xml(source, relPath(file)), 'Relationships').children;
      for (const r of rels.filter(r => relType(r) === 'image')) {
        if (file === frames.body.slide.path && !frames.body.slide.shapes.some(s =>
          frames.body.keep.has(s.node) && s.image === resolve(file, r))) continue;
        const image = await source.file(resolve(file, r))!.async('nodebuffer');
        expect(assets.some(a => a.equals(image))).toBe(true);
      }
    }
    expect(zip.file(/notesSlides|comments|embeddings/)).toHaveLength(0);
    for (const f of source.file(/^ppt\/slides\/slide\d+\.xml$/)) {
      for (const t of nodes(parse(await f.async('string'), 'sld'), 't')) {
        // Dates such as an October promulgation also occur in the new citations.
        if (compact(t.text).length >= 8 && /[가-힣a-z]/i.test(t.text) && !t.text.includes('Copyright')) {
          expect(all.includes(compact(t.text))).toBe(false);
        }
      }
    }
  });
}

async function synthetic(blocked = false) {
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_WIDE';
  for (const title of ['END', 'one', 'two', 'three', 'START']) {
    const slide = p.addSlide();
    slide.addText(title, { x: 0.6, y: 0.3, w: 12, h: 0.8, fontSize: ['START', 'END'].includes(title) ? 30 : 20, objectName: title });
    if (title === 'START' || title === 'END') continue;
    slide.addText('Fixed Ltd', { x: 0.6, y: 7, w: 4, h: 0.4, fontSize: 12 });
    slide.addText('sample ' + title, { x: 1, y: 3, w: 10, h: 1, fontSize: 16 });
    if (blocked) slide.addShape('rect', { x: 0, y: 1, w: 13, h: 5, fill: { color: 'FFFFFF' } });
  }
  const z = await JSZip.loadAsync(await p.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
  const pres = 'ppt/presentation.xml';
  const doc = await xml(z, pres);
  const ids = doc.match(/<p:sldId [^>]+\/>/g)!;
  z.file(pres, doc.replace(/<p:sldId [^>]+\/>/g, () => ids.pop()!));
  return z.generateAsync({ type: 'uint8array' });
}

it('shows the inferred slides in presentation order and clones the selected slides', async () => {
  const bytes = await synthetic();
  const preview = await previewTemplate(bytes);
  expect(preview.choice).toEqual({ cover: 1, body: 2, closing: 5 });
  const html = renderToStaticMarkup(createElement(TemplatePicker, {
    preview, error: '', busy: false, onMake: () => undefined, onCancel: () => undefined,
  }));
  for (const label of ['표지 1장', '본문틀 2장', '끝장 5장', '이대로 만들기', '다른 장 고르기']) expect(html).toContain(label);
  expect(html.match(/<svg/g)).toHaveLength(3);
  const result = await makeNewYearPptxWithTemplate(model, opts, bytes, { cover: 5, body: 3, closing: 1 });
  const zip = await JSZip.loadAsync(result.bytes);
  expect(await xml(zip, 'ppt/slides/slide1.xml')).toContain('name="END"');
  expect(await xml(zip, 'ppt/slides/slide2.xml')).toContain('name="two"');
  const n = zip.file(/^ppt\/slides\/slide\d+\.xml$/).length;
  expect(await xml(zip, 'ppt/slides/slide' + n + '.xml')).toContain('name="START"');
  await expect(makeNewYearPptxWithTemplate(model, opts, bytes, { cover: 1, body: 1, closing: 5 })).rejects.toThrow('서로 다른');
});

it('keeps both halves of a title with multiple paragraphs and runs', async () => {
  const donor = await JSZip.loadAsync(await synthetic());
  const path = 'ppt/slides/slide5.xml';
  const text = (await xml(donor, path)).replace('<a:t>START</a:t></a:r>',
    '<a:t>old</a:t></a:r><a:r><a:t>example</a:t></a:r></a:p><a:p><a:r><a:rPr sz="2500"/><a:t>second</a:t></a:r>');
  donor.file(path, text);
  const result = await makeNewYearPptxWithTemplate(model, opts, await donor.generateAsync({ type: 'uint8array' }));
  const slide = parse(await xml(await JSZip.loadAsync(result.bytes), 'ppt/slides/slide1.xml'), 'sld');
  expect(nodes(slide, 't').map(n => n.text)).toEqual(['2027년 새해 달라지는', '노동관계법령']);
  expect(nodes(slide, 'rPr').map(n => n.attrs.sz)).toEqual(['3000', '2500']);
});

it('uses presentation order, retains fixed text and removes varying examples even with unrelated shape names', async () => {
  const result = await makeNewYearPptxWithTemplate(model, opts, await synthetic());
  expect(result.level, result.warnings.join(' ')).toBe(3);
  const z = await JSZip.loadAsync(result.bytes);
  expect(await xml(z, 'ppt/slides/slide1.xml')).toContain('name="START"');
  expect(await xml(z, 'ppt/slides/slide2.xml')).toContain('Fixed Ltd');
  expect(await xml(z, 'ppt/slides/slide2.xml')).not.toContain('sample ');
  const donor = await JSZip.loadAsync(await synthetic());
  const theme = 'ppt/theme/theme1.xml';
  donor.file(theme, (await xml(donor, theme)).replace(/typeface="[^"]*"/g, 'typeface=""'));
  const fallback = await makeNewYearPptxWithTemplate(model, opts, await donor.generateAsync({ type: 'uint8array' }));
  expect(fallback.level).toBe(3);
  const embedded = await JSZip.loadAsync(fallback.bytes);
  expect(embedded.file(/\.fntdata$/)).toHaveLength(2);
  expect(await xml(embedded, 'ppt/slides/slide2.xml')).toContain('YE Deck Sans');
});

it('falls back with a reason instead of emitting a broken cover image relationship', async () => {
  const donor = await JSZip.loadAsync(await synthetic());
  const path = 'ppt/slides/slide5.xml';
  donor.file(path, (await xml(donor, path)).replace('<p:spPr>', '<p:spPr><a:blipFill><a:blip r:embed="missing"/></a:blipFill>'));
  const result = await makeNewYearPptxWithTemplate(model, opts, await donor.generateAsync({ type: 'uint8array' }));
  expect(result.level).toBeLessThan(3);
  expect(result.warnings.join(' ')).toContain('그림 연결');
});

it('splits one oversized action without dropping its tail or adding another checkbox', async () => {
  const action = '장기 점검 기록을 남깁니다. '.repeat(180) + '마지막 문장';
  const result = await makeNewYearPptxWithTemplate({ ...model, items: [{ ...model.items[0], action }] }, opts, await synthetic());
  expect(result.level).toBe(3);
  const zip = await JSZip.loadAsync(result.bytes);
  const pages = await Promise.all(zip.file(/^ppt\/slides\/slide\d+\.xml$/).map(f => f.async('string')));
  expect(pages.filter(p => p.includes('장기 점검')).length).toBeGreaterThan(2);
  expect(pages.join('').match(/마지막 문장/g)).toHaveLength(2);
  expect(pages.join('').match(/□/g)).toHaveLength(1);
});

it('explains the fallback when the frame leaves too little space', async () => {
  const result = await makeNewYearPptxWithTemplate(model, opts, await synthetic(true));
  expect(result.level).toBeLessThan(3);
  expect(result.warnings.join(' ')).toMatch(/안전 영역/);
});
