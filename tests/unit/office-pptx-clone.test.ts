import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import JSZip from 'jszip';
import { SaxesParser } from 'saxes';
import PptxGenJS from 'pptxgenjs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import TemplatePicker from '@/app/laws/[year]/TemplatePicker';
import { NEW_YEAR_EDITIONS } from '@/content/laws-newyear';
import { lawGoUrl, type LawIndex } from '@/lib/laws/format';
import { buildNewYear } from '@/lib/laws/newyear';
import { embedFonts, makeCompanyDeck } from '@/lib/office/pptx/newyear';
import { makeNewYearPptxWithTemplate, previewTemplate } from '@/lib/office/pptx/newyear-template';
import { applyTemplate, paletteFromTemplate, readTemplate } from '@/lib/office/pptx/template';
import { child, local, parse, relPath, relType, resolve, validateXml, type Element } from '@/lib/office/pptx/template/package';
import { contrast } from '@/lib/office/pptx/template/palette';
import { inspect } from '@/lib/office/pptx/template/read';
import { inferFrames, visibleSlides } from '@/lib/office/pptx/template/roles';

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

async function checkPictures(zip: JSZip) {
  const ns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const targets = new Set<string>();
  for (const file of zip.file(/^ppt\/.*\.xml$/)) {
    const parser = new SaxesParser({ xmlns: true });
    const refs: string[] = [];
    let start = 0;
    parser.on('opentag', tag => {
      if (!['blip', 'svgBlip'].includes(tag.local)) return;
      if (tag.local === 'blip') start = refs.length;
      const embed = Object.values(tag.attributes).find(a => a.uri === ns && a.local === 'embed');
      if (embed) refs.push(embed.value);
    });
    parser.on('closetag', tag => {
      // An SVG-only picture embeds the media inside an extension of the outer blip.
      if (tag.local === 'blip') expect(refs.length, file.name).toBeGreaterThan(start);
    });
    parser.write(await file.async('string')).close();
    if (!refs.length) continue;
    const rels = parse(await xml(zip, relPath(file.name)), 'Relationships').children;
    for (const id of refs) {
      const matches = rels.filter(r => r.attrs.Id === id);
      expect(matches, file.name).toHaveLength(1);
      expect(matches[0].attrs.Type).toBe(ns + '/image');
      const target = resolve(file.name, matches[0]);
      expect(target).toMatch(/^ppt\/media\/[^/]+$/);
      targets.add(target);
    }
  }
  for (const path of targets) expect((await zip.file(path)!.async('uint8array')).length).toBeGreaterThan(0);
  return targets;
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
    await checkPictures(zip);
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
        expect(texts[i - 1]).toContain(item.basisText);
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
        const id = nodes(donor, 'cNvPr')[0].attrs.id;
        const copy = shapes.find(s => nodes(s, 'cNvPr')[0].attrs.id === id)!;
        expect(nodes(copy, 'cNvPr')[0].attrs.name).toBe('Shape ' + id);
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
    slide.addText(title, { x: title === 'END' ? 0.7 : title === 'two' ? 0.61 : 0.6, y: 0.3, w: 12, h: 0.8, fontSize: ['START', 'END'].includes(title) ? 30 : 20, objectName: title });
    if (title === 'START' || title === 'END') continue;
    slide.addText('ACME secret draft', { x: 7, y: 7, w: 4, h: 0.4, fontSize: 12 });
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

it('01 binds link prefixes even when the original body omits xmlns:r', async () => {
  const donor = await JSZip.loadAsync(await synthetic());
  const path = 'ppt/slides/slide4.xml';
  donor.file(path, (await xml(donor, path)).replace(/ xmlns:r="[^"]+"/, ''));
  const result = await makeNewYearPptxWithTemplate(model, opts, await donor.generateAsync({ type: 'uint8array' }));
  expect(result.level).toBe(3);
  const zip = await JSZip.loadAsync(result.bytes);
  for (const file of zip.file(/\.(xml|rels)$/)) {
    new SaxesParser({ xmlns: true }).write(await file.async('string')).close();
  }
  expect(await xml(zip, path)).toContain('a:hlinkClick');
});

it('02 allocates small unused shape IDs alongside uint32 max', async () => {
  const donor = await JSZip.loadAsync(await synthetic());
  const path = 'ppt/slides/slide4.xml';
  const slide = await xml(donor, path);
  donor.file(path, slide.replace(/<p:cNvPr id="\d+"/, '<p:cNvPr id="4294967295"'));
  const result = await makeNewYearPptxWithTemplate(model, opts, await donor.generateAsync({ type: 'uint8array' }));
  expect(result.level).toBe(3);
  const body = await xml(await JSZip.loadAsync(result.bytes), 'ppt/slides/slide2.xml');
  const ids = nodes(parse(body, 'sld'), 'cNvPr').map(n => +n.attrs.id);
  expect(ids).toContain(4294967295);
  expect(Math.max(...ids)).toBe(4294967295);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toContain(1);
});

it('03 reads the selected dark slide and its second master', async () => {
  const donor = await JSZip.loadAsync(await synthetic());
  for (const path of ['ppt/slideLayouts/slideLayout1.xml', 'ppt/slideMasters/slideMaster1.xml', 'ppt/theme/theme1.xml']) {
    const target = path.replace('1.xml', '2.xml');
    const data = await xml(donor, path);
    donor.file(target, data.replace(/<a:minorFont>/, '<a:minorFont><a:font script="Hang" typeface="Test Hangul"/>'));
    if (path.includes('theme')) continue;
    donor.file(relPath(target), (await xml(donor, relPath(path))).replaceAll('1.xml', '2.xml'));
  }
  const path = 'ppt/slides/slide3.xml';
  donor.file(relPath(path), (await xml(donor, relPath(path))).replace('Layout1.xml', 'Layout2.xml'));
  donor.file(path, (await xml(donor, path)).replace('<p:spTree>', '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="202226"/></a:solidFill></p:bgPr></p:bg><p:spTree>'));
  const bytes = await donor.generateAsync({ type: 'uint8array' });
  const result = await makeNewYearPptxWithTemplate(model, opts, bytes, { cover: 1, body: 3, closing: 5 });
  const overview = parse(await xml(await JSZip.loadAsync(result.bytes), path), 'sld');
  const titles = nodes(overview, 'sp').filter(s => model.items.some(i => nodes(s, 't').some(t => t.text === i.title)));
  expect(titles).toHaveLength(15);
  for (const title of titles) {
    expect(nodes(nodes(title, 'rPr')[0], 'srgbClr')[0].attrs.val).toBe('FFFFFF');
    expect(nodes(title, 'ea')[0].attrs.typeface).toBe('Test Hangul');
  }
  expect((await previewTemplate(bytes)).slides[2].background).toBe('202226');
  const zip = await JSZip.loadAsync(result.bytes);
  const theme = parse(await xml(zip, 'ppt/theme/theme2.xml'), 'theme');
  for (const role of ['hlink', 'folHlink']) {
    const link = nodes(nodes(theme, role)[0], 'srgbClr')[0].attrs.val;
    expect(contrast(link, '202226')).toBeGreaterThanOrEqual(4.5);
  }
});

it('04 lists repeated phrases and drops old drafts unless explicitly retained', async () => {
  const bytes = await synthetic();
  const result = await makeNewYearPptxWithTemplate(model, opts, bytes);
  const path = 'ppt/slides/slide2.xml';
  const slide = await xml(await JSZip.loadAsync(result.bytes), path);
  expect(slide.includes('ACME secret draft')).toBe(false);
  expect(nodes(parse(slide, 'sld'), 't').map(t => t.text)).toContain('Fixed Ltd');
  const preview = await previewTemplate(bytes);
  expect(preview.phrases(preview.choice)).toEqual(expect.arrayContaining([
    { text: 'Fixed Ltd', keep: true }, { text: 'ACME secret draft', keep: false },
  ]));
  const edited = await makeNewYearPptxWithTemplate(model, opts, bytes, undefined, { 'Fixed Ltd': false, 'ACME secret draft': true });
  const output = await xml(await JSZip.loadAsync(edited.bytes), path);
  expect(nodes(parse(output, 'sld'), 't').map(t => t.text)).toContain('ACME secret draft');
  expect(output).not.toContain('Fixed Ltd');
});

it('11 checks all facts, IDs, namespaces and media on a fixed anonymous template', async () => {
  const bytes = readFileSync('tests/fixtures/office/newyear-company.pptx');
  const result = await makeNewYearPptxWithTemplate(model, opts, bytes);
  expect(result.level, result.warnings.join(' ')).toBe(3);
  const zip = await JSZip.loadAsync(result.bytes);
  const all: string[] = [];
  const media = new Set<string>();
  for (const f of zip.file(/\.(xml|rels)$/)) {
    const data = await f.async('string');
    new SaxesParser({ xmlns: true }).write(data).close();
    if (f.name.endsWith('.rels')) {
      for (const r of parse(data, 'Relationships').children) {
        if (r.attrs.TargetMode === 'External') continue;
        const target = resolve(f.name.replace('_rels/', '').slice(0, -5), r);
        expect(zip.file(target), target).toBeTruthy();
        if (relType(r) === 'image') media.add(target);
      }
    }
    if (!/^ppt\/slides\/slide\d+\.xml$/.test(f.name)) continue;
    const slide = parse(data, 'sld');
    const ids = nodes(slide, 'cNvPr').map(n => Number(n.attrs.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every(id => Number.isInteger(id) && id >= 0 && id <= 0xffffffff)).toBe(true);
    all.push(nodes(slide, 't').map(t => t.text).join(''));
  }
  expect(media.size).toBeGreaterThan(0);
  expect(await checkPictures(zip)).toEqual(media);
  expect(zip.file(/^ppt\/media\/[^/]+$/).map(f => f.name).sort()).toEqual([...media].sort());
  const text = compact(all.join(''));
  for (const item of model.items) {
    expect(all.some(page => page.includes(item.title) && page.includes(item.basisText))).toBe(true);
    for (const value of [item.title, ...item.points, item.action, item.who, item.pending, ...item.terms?.flat() ?? []]) {
      if (value) expect(text).toContain(compact(value));
    }
  }
  expect(text).not.toContain('ACMEsecretdraft');
});

it.each(['clone', 'three', 'broken'])('09 inspects a 25 MiB template once (%s)', async mode => {
  const broken = mode === 'broken';
  const donor = await JSZip.loadAsync(readFileSync('tests/fixtures/office/newyear-company.pptx'));
  const photo = donor.file(/^ppt\/media\/[^/]+$/)[0];
  donor.file(photo.name, Buffer.alloc(25 * 1024 ** 2));
  if (mode === 'three') {
    let index = 0;
    const path = 'ppt/presentation.xml';
    donor.file(path, (await xml(donor, path)).replace(/<p:sldId [^>]+\/>/g,
      tag => [1, 2, 5].includes(++index) ? tag : ''));
  }
  if (broken) {
    const path = 'ppt/slides/slide1.xml';
    donor.file(path, (await xml(donor, path)).replace(/r:embed="[^"]+"/, 'r:embed="missing"'));
  }
  const bytes = await donor.generateAsync({ type: 'uint8array', compression: 'STORE' });
  const load = vi.spyOn(JSZip, 'loadAsync');
  try {
    const start = performance.now();
    const preview = await previewTemplate(bytes);
    const ready = performance.now();
    expect(preview.source.parts.has(photo.name)).toBe(false);
    const choice = mode === 'three' ? { cover: 1, body: 2, closing: 3 } : undefined;
    const loadFonts = vi.fn(async () => opts.fonts);
    const result = await makeNewYearPptxWithTemplate(model, { ...opts, fonts: undefined, loadFonts }, preview.source, choice);
    expect(loadFonts).toHaveBeenCalledTimes(broken ? 1 : 0);
    const done = performance.now();
    const reads = load.mock.calls.filter(([data]) => data === bytes).length;
    console.log({ mode, reads, previewMs: Math.round(ready - start), generateMs: Math.round(done - ready) });
    expect(reads).toBe(1);
    expect(result.level === 3).toBe(!broken);
    expect(preview.source.parts.has(photo.name)).toBe(!broken);
  } finally {
    load.mockRestore();
  }
});

it('04 filters static text inherited from the layout and master', async () => {
  const donor = await JSZip.loadAsync(await synthetic());
  for (const [path, text] of [
    ['ppt/slideLayouts/slideLayout1.xml', 'Old project confidential'],
    ['ppt/slideMasters/slideMaster1.xml', 'Copyright Example Inc.'],
  ]) {
    const shape = '<p:sp><p:nvSpPr><p:cNvPr id="234" name="Notice"/></p:nvSpPr>' +
      '<p:txBody><a:p><a:r><a:t>' + text + '</a:t></a:r></a:p></p:txBody></p:sp>';
    donor.file(path, (await xml(donor, path)).replace('</p:spTree>', shape + '</p:spTree>'));
  }
  const preview = await previewTemplate(await donor.generateAsync({ type: 'uint8array' }));
  expect(preview.phrases()).toEqual(expect.arrayContaining([
    { text: 'Old project confidential', keep: false }, { text: 'Copyright Example Inc.', keep: true },
  ]));
  const result = await makeNewYearPptxWithTemplate(model, opts, preview.source, undefined, { 'Copyright Example Inc.': false });
  expect(result.level).toBe(3);
  const zip = await JSZip.loadAsync(result.bytes);
  expect(await xml(zip, 'ppt/slideLayouts/slideLayout1.xml')).not.toContain('Old project confidential');
  expect(await xml(zip, 'ppt/slideMasters/slideMaster1.xml')).not.toContain('Copyright Example Inc.');
});

it.each(['id="-1"', 'id="4294967296"', 'id="2"', 'id="1" bad:flag="1"'])('01 02 rejects invalid cloned XML with %s', async attr => {
  const donor = await JSZip.loadAsync(await synthetic());
  const path = 'ppt/slides/slide4.xml';
  donor.file(path, (await xml(donor, path)).replace(/<p:cNvPr id="\d+"/, '<p:cNvPr ' + attr));
  const result = await makeNewYearPptxWithTemplate(model, opts, await donor.generateAsync({ type: 'uint8array' }));
  expect(result.level).toBeLessThan(3);
  expect(result.warnings.join(' ')).toMatch(/XML|도형 번호/);
});

it('shows the inferred slides in presentation order and clones the selected slides', async () => {
  const bytes = await synthetic();
  const preview = await previewTemplate(bytes);
  expect(preview.choice).toEqual({ cover: 1, body: 2, closing: 5 });
  const html = renderToStaticMarkup(createElement(TemplatePicker, {
    preview, error: '', busy: false, onMake: () => undefined, onDefault: () => undefined, onCancel: () => undefined,
  }));
  for (const label of ['표지 1장', '본문틀 2장', '끝장 5장', '이대로 만들기', '다른 장 고르기']) expect(html).toContain(label);
  expect(html.match(/<svg/g)).toHaveLength(3);
  const result = await makeNewYearPptxWithTemplate(model, opts, bytes, { cover: 5, body: 3, closing: 1 });
  const zip = await JSZip.loadAsync(result.bytes);
  const titleX = async (i: number) => {
    const slide = parse(await xml(zip, slidePath(i)), 'sld');
    return Number(nodes(nodes(slide, 'sp')[0], 'off')[0].attrs.x);
  };
  expect(await titleX(1)).toBe(0.7 * 914400);
  expect(await titleX(2)).toBe(0.61 * 914400);
  const n = zip.file(/^ppt\/slides\/slide\d+\.xml$/).length;
  expect(await titleX(n)).toBe(0.6 * 914400);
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
  expect(nodes(slide, 't').map(n => n.text)).toEqual(['2027', '새해 달라지는 노동관계법령', `법제처 원문 기준 · ${opts.checked} 확인`]);
  expect(nodes(slide, 'rPr').map(n => n.attrs.sz)).toEqual(['1200', '3000', '1050']);
});

it('uses presentation order, retains fixed text and removes varying examples even with unrelated shape names', async () => {
  const result = await makeNewYearPptxWithTemplate(model, opts, await synthetic());
  expect(result.level, result.warnings.join(' ')).toBe(3);
  const z = await JSZip.loadAsync(result.bytes);
  const cover = parse(await xml(z, slidePath(1)), 'sld');
  expect(nodes(cover, 't')[1].text).toContain('새해 달라지는');
  expect(nodes(nodes(cover, 'sp')[0], 'off')[0].attrs.x).toBe('548640');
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
  const continued = pages.filter(p => p.includes('장기 점검') && !p.includes('시행일 전에 확인할 일'));
  expect(continued.length).toBeGreaterThan(1);
  for (const page of continued) expect(page).toContain(model.items[0].basisText);
  expect(pages.filter(p => p.includes('장기 점검')).length).toBeGreaterThan(2);
  expect(pages.join('').match(/마지막 문장/g)).toHaveLength(2);
  expect(pages.join('').match(/□/g)).toHaveLength(1);
});

it('explains the fallback when the frame leaves too little space', async () => {
  const result = await makeNewYearPptxWithTemplate(model, opts, await synthetic(true));
  expect(result.level).toBeLessThan(3);
  expect(result.warnings.join(' ')).toMatch(/안전 영역/);
});

const fixture = () => JSZip.loadAsync(readFileSync('tests/fixtures/office/newyear-company.pptx'));
const pack = (z: JSZip) => z.generateAsync({ type: 'uint8array' });
const slidePath = (i: number) => 'ppt/slides/slide' + i + '.xml';

it('Eye 5 removes excluded painted text shapes but preserves original blank artwork', async () => {
  const donor = await fixture();
  const paths = ['ppt/slideLayouts/slideLayout1.xml', 'ppt/slideMasters/slideMaster1.xml', slidePath(1)];
  for (const path of paths) {
    const shape = (id: number, paint: string, value: string) =>
      `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Label"/></p:nvSpPr><p:spPr>` +
      '<a:xfrm><a:off x="9400000" y="6300000"/><a:ext cx="2000000" cy="300000"/></a:xfrm>' +
      `<a:prstGeom prst="rect"/>${paint}</p:spPr><p:txBody><a:p><a:r><a:rPr sz="1000"/>` +
      `<a:t>${value}</a:t></a:r></a:p></p:txBody></p:sp>`;
    const fill = '<a:solidFill><a:srgbClr val="FFCC00"/></a:solidFill>';
    donor.file(path, (await xml(donor, path)).replace('</p:spTree>',
      shape(80, fill, 'Old project draft') + shape(81, '<a:ln>' + fill + '</a:ln>', 'Review draft') +
      shape(82, fill, '') + '</p:spTree>'));
  }
  const result = await makeNewYearPptxWithTemplate(model, opts, await pack(donor));
  expect(result.level).toBe(3);
  const zip = await JSZip.loadAsync(result.bytes);
  for (const path of paths) {
    const doc = parse(await xml(zip, path), path.includes('Master') ? 'sldMaster' : path.includes('Layout') ? 'sldLayout' : 'sld');
    const blank = nodes(doc, 'sp').filter(s => nodes(child(s, 'spPr')!, 'srgbClr').some(c => c.attrs.val === 'FFCC00') &&
      !nodes(s, 't').some(t => t.text.trim()));
    expect(blank.map(s => nodes(s, 'cNvPr')[0].attrs.id), path).toEqual(['82']);
  }
});

it('Eye 4 reuses the text over a decorative cover plaque for the subtitle exactly once', async () => {
  const donor = await fixture();
  const path = slidePath(1);
  const plaque = (id: number, text: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Plaque"/></p:nvSpPr>` +
    '<p:spPr><a:xfrm><a:off x="700000" y="1650000"/><a:ext cx="5500000" cy="490000"/></a:xfrm>' +
    (text ? '<a:noFill/>' : '<a:prstGeom prst="roundRect"/><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>') +
    `</p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:rPr sz="1600"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
  donor.file(path, (await xml(donor, path)).replace('</p:spTree>',
    plaque(80, '') + plaque(81, 'Old subtitle') + '</p:spTree>'));
  const result = await makeNewYearPptxWithTemplate(model, opts, await pack(donor));
  expect(result.level).toBe(3);
  const { shapes } = visibleSlides(await inspect(result.bytes))[0];
  const meta = shapes.filter(s => s.text.includes('법제처 원문 기준'));
  expect(meta).toHaveLength(1);
  expect(meta[0].text).toBe(`법제처 원문 기준 · ${opts.checked} 확인`);
  expect(meta[0].y).toBe(1650000);
  expect(shapes.find(s => s.name === 'Shape 80')).toBeDefined();
  expect(shapes.find(s => s.text.includes('노동관계법령'))!.pt).toBeGreaterThan(meta[0].pt);
});

it('Eye 3 fits the item heading and its continuation number in the narrow title slot', async () => {
  const donor = await fixture();
  for (const i of [2, 3, 4]) {
    donor.file(slidePath(i), (await xml(donor, slidePath(i))).replace('cx="10972800"', 'cx="6114180"'));
  }
  const item = { ...model.items[1], points: Array<string>(12).fill('상세한 내용입니다. '.repeat(12)) };
  const result = await makeNewYearPptxWithTemplate({ ...model, items: [item] }, opts, await pack(donor));
  expect(result.level).toBe(3);
  const slides = visibleSlides(await inspect(result.bytes));
  const parts = slides.filter(s => s.shapes.some(t => t.cx === 6114180 &&
    (t.text.startsWith(item.title) || t.text.startsWith('핵심 개정'))));
  expect(parts.length).toBeGreaterThan(1);
  parts.forEach((s, i) => {
    const title = s.shapes.find(t => t.cx === 6114180)!;
    expect(title.text).toBe(`${item.title} (${i + 1}/${parts.length})`);
    expect(title.pt).toBeLessThan(20);
    expect(title.pt).toBeGreaterThanOrEqual(12);
    expect(s.shapes.some(t => t.text === '개정 내용')).toBe(false);
  });
});

it('Eye 2 ignores an empty unpainted layout text box below the header but respects the rule', async () => {
  const donor = await JSZip.loadAsync(await synthetic());
  const path = 'ppt/slideLayouts/slideLayout1.xml';
  const shape = (id: number, y: number, paint: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Frame"/><p:cNvSpPr txBox="1"/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="400000" y="${y}"/><a:ext cx="11300000" cy="200000"/></a:xfrm>` +
    `<a:prstGeom prst="rect"/>${paint}</p:spPr><p:txBody><a:p/></p:txBody></p:sp>`;
  donor.file(path, (await xml(donor, path)).replace('</p:spTree>',
    shape(80, 1100000, '<a:solidFill><a:srgbClr val="123456"/></a:solidFill>') +
    shape(81, 2400000, '') + '</p:spTree>'));
  const { safe } = inferFrames(await inspect(await pack(donor)));
  expect(safe.y).toBeGreaterThan(1300000);
  expect(safe.y).toBeLessThan(1500000);
});

it('uses the original title box for the cover hierarchy and closing address', async () => {
  const donor = await fixture();
  const original = await xml(donor, slidePath(1));
  donor.file(slidePath(1), original.replace('<a:pPr ', '<a:pPr algn="ctr" ')
    .replace('</a:rPr>', '<a:ea typeface="Company Sans"/></a:rPr>')
    .replace('</a:bodyPr>', '<a:normAutofit fontScale="70000"/></a:bodyPr>'));
  const result = await makeNewYearPptxWithTemplate(model, opts, await pack(donor));
  expect(result.level).toBe(3);
  const slides = visibleSlides(await inspect(result.bytes));
  const cover = slides[0].shapes.find(s => s.text)!;
  const closing = slides.at(-1)!.shapes.find(s => s.text)!;
  expect(nodes(cover.node, 'p')).toHaveLength(3);
  expect(nodes(cover.node, 't').map(n => n.text)).toEqual(['2027', '새해 달라지는 노동관계법령', `법제처 원문 기준 · ${opts.checked} 확인`]);
  expect(nodes(cover.node, 'rPr').map(n => [n.attrs.sz, n.attrs.b])).toEqual([['1280', '0'], ['3200', '1'], ['1120', '0']]);
  expect(nodes(cover.node, 'pPr').map(n => n.attrs.algn)).toEqual(['ctr', 'ctr', 'ctr']);
  expect(nodes(cover.node, 'ea').map(n => n.attrs.typeface)).toEqual(Array(3).fill('Company Sans'));
  expect(nodes(cover.node, 'srgbClr').map(n => n.attrs.val)).toEqual(Array(3).fill('000000'));
  expect(nodes(cover.node, 'noAutofit')).toHaveLength(1);
  expect(nodes(cover.node, 'normAutofit')).toHaveLength(0);
  expect(cover).toMatchObject({ x: 548640, y: 274320, cx: 10972800 });
  expect(cover.cy).toBeGreaterThan(731520);
  expect(nodes(closing.node, 'p')).toHaveLength(2);
  expect(nodes(closing.node, 't').map(n => n.text)).toEqual(['감사합니다', 'yellowenvelope.kr/laws/2027']);
  expect(nodes(closing.node, 'rPr').map(n => [n.attrs.sz, n.attrs.b])).toEqual([['3200', '1'], ['1280', '0']]);
});

it('breaks a narrow title within one paragraph and reduces only supporting text above a logo', async () => {
  const donor = await fixture();
  const path = slidePath(1);
  donor.file(path, (await xml(donor, path)).replace('cx="10972800"', 'cx="4572000"')
    .replace('y="2743200"', 'y="1595120"'));
  const result = await makeNewYearPptxWithTemplate(model, opts, await pack(donor));
  expect(result.level).toBe(3);
  const [title, logo] = visibleSlides(await inspect(result.bytes))[0].shapes;
  expect(title.y + title.cy).toBeLessThanOrEqual(logo.y);
  const paragraphs = nodes(title.node, 'p');
  expect(paragraphs).toHaveLength(3);
  expect(nodes(paragraphs[1], 'br')).toHaveLength(1);
  expect(nodes(paragraphs[1], 't').map(n => n.text)).toEqual(['새해 달라지는', '노동관계법령']);
  expect(nodes(paragraphs[1], 'rPr').every(r => r.attrs.sz === '3200' && r.attrs.b === '1')).toBe(true);
  expect(+nodes(paragraphs[0], 'rPr')[0].attrs.sz).toBeLessThan(1280);
  expect(+nodes(paragraphs[2], 'rPr')[0].attrs.sz).toBeLessThan(1120);
});

it('Eye 1 centers a bold closing and address around the rule when the title is absent', async () => {
  const donor = await fixture();
  const rule = '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="80" name="Rule"/></p:nvCxnSpPr>' +
    '<p:spPr><a:xfrm><a:off x="1000000" y="3429000"/><a:ext cx="10192000" cy="0"/></a:xfrm>' +
    '<a:prstGeom prst="line"/></p:spPr></p:cxnSp>';
  donor.file(slidePath(5), (await xml(donor, slidePath(5))).replace(/<p:sp>[\s\S]*?<\/p:sp>/, rule));
  const result = await makeNewYearPptxWithTemplate(model, opts, await pack(donor));
  expect(result.level).toBe(3);
  const last = visibleSlides(await inspect(result.bytes)).at(-1)!;
  const [title, address] = last.shapes.filter(s => s.text);
  expect(title?.text).toBe('감사합니다');
  expect(nodes(title.node, 'rPr')[0].attrs.b).toBe('1');
  expect(address.text).toBe('yellowenvelope.kr/laws/2027');
  expect(title.y + title.cy).toBeLessThan(3429000);
  expect(address.y).toBeGreaterThan(3429000);
  expect(title.pt).toBeGreaterThan(address.pt);
});

it.each(['layout', 'theme', 'portrait'])('R1 falls back for a non-cloneable template (%s)', async kind => {
  const donor = await fixture();
  if (kind === 'layout') {
    donor.remove(relPath(slidePath(2)));
  } else if (kind === 'theme') {
    const path = 'ppt/theme/theme1.xml';
    donor.file(path, (await xml(donor, path)).replace(/<a:accent1>.*?<\/a:accent1>/, ''));
  } else {
    const path = 'ppt/presentation.xml';
    donor.file(path, (await xml(donor, path)).replace('cx="12192000" cy="6858000"', 'cx="6858000" cy="12192000"'));
  }
  const result = await makeNewYearPptxWithTemplate(model, opts, await pack(donor));
  expect(result.level).toBe(kind === 'portrait' ? 1 : 0);
  expect(result.warnings.length).toBeGreaterThan(0);
  expect((await JSZip.loadAsync(result.bytes)).file(/^ppt\/slides\/slide\d+\.xml$/).length).toBeGreaterThan(15);
});

it('R2-1 excludes a hidden first photo even when the visible cover fails', async () => {
  const donor = await fixture();
  const cover = await xml(donor, slidePath(1));
  donor.file(slidePath(1), cover.replace('<p:sld ', '<p:sld show="0" '));
  donor.file(slidePath(2), cover.replace(/r:embed="[^"]+"/, 'r:embed="broken"'));
  const preview = await previewTemplate(await pack(donor));
  expect(preview.slides.map(s => s.number)).toEqual([2, 3, 4, 5]);
  expect(preview.choice).toEqual({ cover: 2, body: 3, closing: 5 });
  const result = await makeNewYearPptxWithTemplate(model, opts, preview.source);
  expect(result.level).toBeLessThan(3);
  const zip = await JSZip.loadAsync(result.bytes);
  expect(zip.file(/^ppt\/media\/[^/]+$/)).toHaveLength(0);
  expect(preview.source.coverDecor).toHaveLength(0);
  expect(preview.source.chains.map(s => s.path)).toEqual([2, 3, 4, 5].map(slidePath));
});

it.each([false, true])('R2-2 preserves alternate image prefixes (presentation also renamed: %s)', async renameIds => {
  const donor = await fixture();
  for (const path of renameIds ? ['ppt/presentation.xml', slidePath(1)] : [slidePath(1)]) {
    donor.file(path, (await xml(donor, path)).replaceAll('xmlns:r=', 'xmlns:rel=')
      .replaceAll(' r:embed=', ' rel:embed=').replaceAll(' r:id=', ' rel:id='));
  }
  const preview = await previewTemplate(await pack(donor));
  expect(preview.choice).toEqual({ cover: 1, body: 2, closing: 5 });
  const result = await makeNewYearPptxWithTemplate(model, opts, preview.source);
  expect(result.level, result.warnings.join(' ')).toBe(3);
  const zip = await JSZip.loadAsync(result.bytes);
  const media = donor.file(/^ppt\/media\/[^/]+$/)[0];
  expect(await checkPictures(zip)).toEqual(new Set([media.name]));
  expect(await zip.file(media.name)!.async('nodebuffer')).toEqual(await media.async('nodebuffer'));
  expect(preview.source.coverDecor).toHaveLength(1);
});

it('R2-2 rejects a blip pointing to an existing layout or missing media at save time', async () => {
  const result = await makeNewYearPptxWithTemplate(model, opts, await pack(await fixture()));
  const zip = await JSZip.loadAsync(result.bytes);
  const path = slidePath(1);
  const original = await xml(zip, path);
  zip.file(path, original.replace('xmlns:r=', 'xmlns:rel=').replace(/r:embed="[^"]+"/, 'rel:embed="rId1"'));
  await expect(validateXml(zip)).rejects.toThrow(/그림/);
  zip.file(path, original);
  zip.remove('ppt/media');
  await expect(validateXml(zip)).rejects.toThrow(/그림/);
});

it.each(['202226', 'FFFFFF', 'gradient'])('R2-3 handles the topmost full-page fill %s', async fill => {
  const donor = await fixture();
  const rect = (id: number, color: string) =>
    '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="Background"/></p:nvSpPr><p:spPr>' +
    '<a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="6858000"/></a:xfrm><a:prstGeom prst="rect"/>' +
    (color === 'gradient' ? '<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="202226"/></a:gs>' +
      '<a:gs pos="100000"><a:srgbClr val="FFFFFF"/></a:gs></a:gsLst></a:gradFill>' :
      '<a:solidFill><a:srgbClr val="' + color + '"/></a:solidFill>') + '</p:spPr></p:sp>';
  for (const path of [2, 3, 4].map(slidePath)) {
    donor.file(path, (await xml(donor, path)).replace('<p:sp>',
      rect(80, fill === '202226' ? 'FFFFFF' : '202226') + rect(81, fill) + '<p:sp>'));
  }
  const preview = await previewTemplate(await pack(donor));
  const result = await makeNewYearPptxWithTemplate(model, opts, preview.source);
  expect(result.level).toBe(3);
  const slide = parse(await xml(await JSZip.loadAsync(result.bytes), slidePath(3)), 'sld');
  const shapes = nodes(slide, 'sp');
  const titles = shapes.filter(s => model.items.some(i => nodes(s, 't').some(t => t.text === i.title)));
  expect(titles).toHaveLength(15);
  const paper = shapes.find(s => nodes(s, 'cNvPr')[0].attrs.name === 'Body background');
  if (fill === 'gradient') {
    expect(paper).toBeDefined();
    expect(shapes.indexOf(paper!)).toBeGreaterThan(shapes.findIndex(s => nodes(s, 'gradFill').length));
    expect(shapes.indexOf(paper!)).toBeLessThan(shapes.indexOf(titles[0]));
  } else {
    expect(paper).toBeUndefined();
    expect(preview.slides[1].background).toBe(fill);
  }
  const bg = paper ? nodes(child(paper, 'spPr')!, 'srgbClr')[0].attrs.val : fill;
  for (const title of titles) {
    expect(contrast(nodes(nodes(title, 'rPr')[0], 'srgbClr')[0].attrs.val, bg)).toBeGreaterThanOrEqual(4.5);
  }
});

it('R2-5 offers only edge branding on a single body frame', async () => {
  const donor = await fixture();
  const image = await donor.file(/^ppt\/media\/[^/]+$/)[0].async('base64');
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_WIDE';
  for (const title of ['Start', 'One', 'End']) {
    const slide = p.addSlide();
    slide.addText(title, { x: 0.6, y: 0.4, w: 11, h: 0.8, fontSize: 24 });
    if (title !== 'One') continue;
    slide.addText('Fixed Ltd', { x: 9, y: 7, w: 2, h: 0.4, fontSize: 12 });
    slide.addText('Header', { x: 0.6, y: 0, w: 2, h: 0.3, fontSize: 10 });
    slide.addText('Example One', { x: 1, y: 3, w: 4, h: 1, fontSize: 16 });
    slide.addImage({ data: 'data:image/png;base64,' + image, x: 12, y: 6.9, w: 1, h: 0.5 });
    slide.addImage({ data: 'data:image/png;base64,' + image, x: 6, y: 3, w: 3, h: 2 });
  }
  const preview = await previewTemplate(new Uint8Array(await p.write({ outputType: 'arraybuffer' }) as ArrayBuffer));
  const choice = { cover: 1, body: 2, closing: 3 };
  const labels = preview.phrases(choice);
  expect(labels.map(s => s.text).sort()).toEqual(['Fixed Ltd', 'Header', '본문 로고 1']);
  for (const keep of [true, false]) {
    const result = await makeNewYearPptxWithTemplate(model, opts, preview.source, choice,
      keep ? {} : Object.fromEntries(labels.map(s => [s.key ?? s.text, false])));
    const zip = await JSZip.loadAsync(result.bytes);
    const body = parse(await xml(zip, slidePath(2)), 'sld');
    const text = nodes(body, 't').map(n => n.text);
    expect(text.includes('Fixed Ltd')).toBe(keep);
    expect(text.includes('Header')).toBe(keep);
    expect(text).not.toContain('Example One');
    expect(nodes(body, 'pic')).toHaveLength(keep ? 1 : 0);
    if (keep) expect(nodes(nodes(body, 'pic')[0], 'off')[0].attrs.x).toBe(String(12 * 914400));
    expect(zip.file(/^ppt\/media\/[^/]+$/)).toHaveLength(keep ? 1 : 0);
  }
});

it('R2-6 removes excluded phrases from visible runs and shape metadata on every slide', async () => {
  const donor = await fixture();
  for (const path of [2, 3, 4].map(slidePath)) {
    donor.file(path, (await xml(donor, path)).replace(/name="Example [^"]+"/g,
      'name="ACME secret draft" descr="private note" title="private title"'));
  }
  const result = await makeNewYearPptxWithTemplate(model, opts, await pack(donor), undefined, { 'ACME secret draft': false });
  expect(result.level).toBe(3);
  const zip = await JSZip.loadAsync(result.bytes);
  for (const file of zip.file(/^ppt\/(slides|slideMasters|slideLayouts)\/[^/]+\.xml$/)) {
    const root = parse(await file.async('string'), file.name.includes('Masters') ? 'sldMaster' :
      file.name.includes('Layouts') ? 'sldLayout' : 'sld');
    expect(nodes(root, 't').map(n => n.text).join('')).not.toContain('ACME secret draft');
    for (const n of nodes(root, 'cNvPr')) {
      expect([n.attrs.name, n.attrs.descr, n.attrs.title].join(' '), file.name)
        .not.toMatch(/ACME secret draft|private note|private title|Example /);
    }
  }
});

// Use a valid RGB PNG with an ancillary chunk to reproduce exact review sizes.
function logoPng(size: number, tint = 0) {
  function chunk(type: string, data: Buffer) {
    const bytes = Buffer.alloc(data.length + 12);
    bytes.writeUInt32BE(data.length);
    bytes.write(type, 4);
    data.copy(bytes, 8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
    return bytes;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1200);
  header.writeUInt32BE(600, 4);
  header.set([8, 2], 8);
  const pixels = Buffer.alloc(600 * 3601);
  pixels[1] = tint;
  const png = [Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))];
  png.splice(2, 0, chunk('paDd', Buffer.alloc(size - Buffer.concat(png).length - 12)));
  return Buffer.concat(png);
}

it.each([1500788, 2059183, 2132708, 2160988])('R3-3 compares %i-byte logos across media paths', async size => {
  const logo = logoPng(size);
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_WIDE';
  for (const [i, title] of ['Start', 'One', 'Two', 'Three', 'End'].entries()) {
    const slide = p.addSlide();
    slide.addText(title, { x: 0.6, y: 0.3, w: 12, h: 0.8, fontSize: i && i < 4 ? 20 : 32 });
    if (!i || i === 4) continue;
    for (const [x, bytes] of [[12, logo], [10, logoPng(size, i)]] as const) {
      slide.addImage({ data: 'data:image/png;base64,' + bytes.toString('base64'), x, y: 6.9, w: 1, h: 0.5 });
    }
  }
  const bytes = new Uint8Array(await p.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
  expect((await JSZip.loadAsync(bytes)).file(/^ppt\/media\/[^/]+$/)).toHaveLength(6);
  const preview = await previewTemplate(bytes);
  const result = await makeNewYearPptxWithTemplate(model, opts, preview.source);
  expect(result.level).toBe(3);
  const zip = await JSZip.loadAsync(result.bytes);
  const count = zip.file(/^ppt\/slides\/slide\d+\.xml$/).length;
  expect(count).toBe(26);
  for (let i = 2; i < count; i++) {
    const pictures = nodes(parse(await xml(zip, slidePath(i)), 'sld'), 'pic');
    expect(pictures, slidePath(i)).toHaveLength(1);
    expect(nodes(pictures[0], 'off')[0].attrs.x).toBe(String(12 * 914400));
  }
  const media = [...await checkPictures(zip)];
  expect(media).toHaveLength(1);
  expect((await zip.file(media[0])!.async('nodebuffer')).equals(logo)).toBe(true);
});

it('R3-4 excludes static page numbers, placeholders and slide-number fields on a single body', async () => {
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_WIDE';
  const labels = ['2 / 3', '- 2 -', '023', 'Page 2 of 3', '2쪽', '– 2 –', 'Field', 'Placeholder'];
  for (const title of ['Start', 'One', 'End']) {
    const slide = p.addSlide();
    slide.addText(title, { x: 0.6, y: 0.3, w: 12, h: 0.8, fontSize: 24 });
    if (title !== 'One') continue;
    for (const [i, text] of [...labels, 'Fixed Ltd'].entries()) {
      slide.addText(text, { x: 0.2 + i * 1.4, y: 7, w: 1.4, h: 0.4, fontSize: 10 });
    }
  }
  const donor = await JSZip.loadAsync(await p.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
  const path = slidePath(2);
  donor.file(path, (await xml(donor, path)).replace(/<p:sp>[\s\S]*?<\/p:sp>/g, shape => {
    if (shape.includes('>Field<')) return shape.replace('<a:r>', '<a:fld type="slidenum">').replace('</a:r>', '</a:fld>');
    if (shape.includes('>Placeholder<')) return shape.replace('<p:nvPr>', '<p:nvPr><p:ph type="sldNum"/>');
    return shape;
  }));
  const preview = await previewTemplate(await pack(donor));
  expect(preview.phrases()).toEqual([{ text: 'Fixed Ltd', keep: true }]);
  const result = await makeNewYearPptxWithTemplate(model, opts, preview.source);
  expect(result.level).toBe(3);
  const zip = await JSZip.loadAsync(result.bytes);
  for (let i = 2; i <= 25; i++) {
    const body = parse(await xml(zip, slidePath(i)), 'sld');
    expect(nodes(body, 't').map(n => n.text).filter(t => labels.includes(t))).toEqual([]);
    expect(nodes(body, 'fld')).toHaveLength(0);
  }
});

it.each(['a4', '4x3', '16x10', 'a4-iso'])('clones landscape %s inside the inset frame', async format => {
  const donor = await JSZip.loadAsync(readFileSync('tests/fixtures/office/newyear-' + (format === 'a4' ? 'a4' : '4x3') + '.pptx'));
  const path = 'ppt/presentation.xml';
  if (format === '16x10' || format === 'a4-iso') {
    donor.file(path, (await xml(donor, path)).replace('cx="9144000"', 'cx="' + (format === '16x10' ? 10972800 : 9702000) + '"')
      .replace('type="screen4x3"', 'type="custom"'));
  }
  const preview = await previewTemplate(await pack(donor));
  expect(preview.choice).toBeDefined();
  const { safe } = inferFrames(preview.source, preview.choice);
  const { cx, cy } = preview.source.info.size;
  expect(safe.x).toBeGreaterThan(0.65 * 914400);
  expect(preview.width / preview.height).toBeCloseTo(cx / cy);
  const result = await makeNewYearPptxWithTemplate(model, opts, preview.source, preview.choice);
  expect(result.level, result.warnings.join(' ')).toBe(3);
  const zip = await JSZip.loadAsync(result.bytes);
  const size = async (z: JSZip) => child(parse(await xml(z, path), 'presentation'), 'sldSz')!.attrs;
  expect(await size(zip)).toEqual(await size(donor));
  const all: string[] = [];
  let tables = 0;
  for (const file of zip.file(/^ppt\/slides\/slide\d+\.xml$/)) {
    const slide = parse(await file.async('string'), 'sld');
    all.push(nodes(slide, 't').map(n => n.text).join(' '));
    const boxes: { x: number; y: number; right: number; bottom: number }[] = [];
    const shapes = [...nodes(slide, 'sp'), ...nodes(slide, 'pic'), ...nodes(slide, 'graphicFrame')];
    for (const shape of shapes) {
      const xf = nodes(shape, 'xfrm')[0];
      const off = child(xf, 'off')!.attrs, ext = child(xf, 'ext')!.attrs;
      const x = +off.x, y = +off.y, right = x + +ext.cx, bottom = y + +ext.cy;
      const added = !nodes(shape, 'cNvPr')[0].attrs.name.startsWith('Shape ');
      const area = added ? safe : { x: 0, y: 0, cx, cy };
      expect(x >= area.x - 1 && y >= area.y - 1 && right <= area.x + area.cx + 1 &&
        bottom <= area.y + area.cy + 1, file.name).toBe(true);
      if (local(shape) === 'graphicFrame') tables++;
      if (!nodes(shape, 't').length) continue;
      if (added) for (const r of nodes(shape, 'rPr')) expect(+r.attrs.sz).toBeGreaterThanOrEqual(1200);
      for (const b of boxes) expect(Math.min(right, b.right) - Math.max(x, b.x) <= 1 ||
        Math.min(bottom, b.bottom) - Math.max(y, b.y) <= 1, file.name).toBe(true);
      boxes.push({ x, y, right, bottom });
    }
  }
  expect(tables).toBeGreaterThan(1);
  const text = compact(all.join(''));
  expect(text.match(/□/g)).toHaveLength(model.items.length);
  for (const item of model.items) {
    for (const value of [item.title, ...item.points, item.action, item.who, item.basisText]) {
      expect(text).toContain(compact(value));
    }
  }
});

it('explains portrait rejection in preview and fallback', async () => {
  const donor = await fixture();
  const path = 'ppt/presentation.xml';
  donor.file(path, (await xml(donor, path)).replace('cx="12192000" cy="6858000"', 'cx="6858000" cy="12192000"'));
  const data = await pack(donor);
  await expect(previewTemplate(data)).rejects.toThrow('세로 양식은 아직 지원하지 않아요');
  const result = await makeNewYearPptxWithTemplate(model, opts, data);
  expect(result.level).toBe(1);
  expect(result.warnings.join(' ')).toContain('세로 양식은 아직 지원하지 않아요');
});

async function variableTemplate(kind: 'drift' | 'inherited' | 'low' | 'band' | 'corner' | 'panel' | 'paper' | 'manual') {
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_WIDE';
  for (const [i, text] of ['Cover', 'One', 'Two', 'Three', 'End'].entries()) {
    const page = p.addSlide();
    if (!i || i === 4) {
      if (i && kind === 'corner') {
        page.addText(text, { x: 0.4, y: 0.2, w: 2, h: 0.3, fontSize: 12, fill: { color: 'BBCCAA' } });
      } else page.addText(text, { x: 1, y: 3, w: 10, h: 1, fontSize: 32 });
      continue;
    }
    if (kind === 'panel') {
      page.addShape('rect', { x: 0.8, y: 0, w: 13, h: 7.5, fill: { color: 'AAAAAA', transparency: 50 } });
      page.addShape('rect', { x: 0.6, y: 7, w: 12, h: 0.5, fill: { color: 'FEFE00' } });
    }
    if (kind === 'drift') page.addShape('rect', { x: 0, y: 0, w: 13.33, h: 1.4, fill: { color: '102030' } });
    if (kind === 'manual') { page.addText(text, { x: 1, y: 4, w: 9, h: 1 }); continue; }
    const drift = kind === 'drift' || kind === 'low';
    page.addText(text, { x: drift ? 0.5 + i * 0.05 : 0.6, y: 0.35, w: drift ? i + 2 : kind === 'band' ? 4 : 12,
      h: 0.6, fontSize: 22, fontFace: 'Title Sans' });
    if (kind === 'band') page.addText('Detail ' + i, { x: 0.6, y: 1.1, w: 12, h: 0.4, fontSize: 12 });
  }
  const z = await JSZip.loadAsync(await p.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
  const layout = 'ppt/slideLayouts/slideLayout1.xml';
  const slot = (await xml(z, slidePath(2))).match(/<p:sp>[\s\S]*?<\/p:sp>/)![0];
  if (kind === 'low' || kind === 'inherited') {
    const ph = kind === 'low' ? '<p:ph type="title"/>' : '<p:ph type="body" idx="12"/>';
    const tagged = slot.replace('<p:nvPr>', '<p:nvPr>' + ph);
    z.file(layout, (await xml(z, layout)).replace('</p:spTree>',
      (kind === 'low' ? tagged.replace('y="320040"', 'y="4800600"') : tagged) + '</p:spTree>'));
    if (kind === 'inherited') for (const path of [2, 3, 4].map(slidePath)) {
      z.file(path, (await xml(z, path)).replace('<p:nvPr>', '<p:nvPr>' + ph)
        .replace(/<a:xfrm>.*?<\/a:xfrm>/, '').replaceAll(' sz="2200"', ''));
    }
  }
  if (kind === 'paper') {
    const paper = slot.replace(/<p:txBody>.*?<\/p:txBody>/, '').replace(/<a:xfrm>.*?<\/a:xfrm>/,
      '<a:xfrm><a:off x="100000" y="1050000"/><a:ext cx="11900000" cy="5650000"/></a:xfrm>')
      .replace('<a:noFill/>', '<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>');
    z.file(layout, (await xml(z, layout)).replace('</p:spTree>', paper + '</p:spTree>'));
  }
  return pack(z);
}

it.each(['drift', 'inherited', 'low', 'paper'] as const)('Real A/B finds a usable top heading (%s)', async kind => {
  const preview = await previewTemplate(await variableTemplate(kind));
  expect(preview.choice).toBeDefined();
  const frames = inferFrames(preview.source, preview.choice);
  expect(frames.title.y).toBeLessThan(preview.source.info.size.cy / 5);
  expect(frames.safe.cy).toBeGreaterThan(preview.source.info.size.cy / 2);
  const result = await makeNewYearPptxWithTemplate(model, opts, preview.source, preview.choice);
  expect(result.level).toBe(3);
  expect(visibleSlides(await inspect(result.bytes))[1].shapes.some(s => s.text === '바뀌는 숫자')).toBe(true);
});

it('Real A keeps all three selectors open when there is no usable title', async () => {
  const preview = await previewTemplate(await variableTemplate('manual'));
  expect(preview.choice).toBeUndefined();
  await expect(makeNewYearPptxWithTemplate(model, { ...opts, allowFallback: true }, preview.source,
    { cover: 1, body: 2, closing: 5 })).rejects.toThrow('본문틀');
  const html = renderToStaticMarkup(createElement(TemplatePicker, {
    preview, error: '', busy: false, onMake: () => undefined, onDefault: () => undefined, onCancel: () => undefined,
  }));
  expect(html.match(/<select/g)).toHaveLength(3);
  expect(html).toContain('직접');
});

it('Real C accepts a near-limit archive and omits a large unused image', async () => {
  const z = await fixture();
  const picture = z.file(/^ppt\/media\/[^/]+$/)[0];
  z.file('ppt/media/unused.png', Buffer.alloc(79 * 1024 ** 2));
  const rel = relPath(slidePath(3));
  z.file(rel, (await xml(z, rel)).replace('</Relationships>',
    '<Relationship Id="rPhoto" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/unused.png"/></Relationships>'));
  const photo = (await xml(z, slidePath(1))).match(/<p:pic>.*?<\/p:pic>/)![0];
  z.file(slidePath(3), (await xml(z, slidePath(3))).replace('</p:spTree>', photo.replace(/r:embed="[^"]+"/, 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rPhoto"') + '</p:spTree>'));
  const preview = await previewTemplate(await pack(z));
  const result = await makeNewYearPptxWithTemplate(model, opts, preview.source, preview.choice);
  expect(result.level).toBe(3);
  expect(preview.source.parts.has('ppt/media/unused.png')).toBe(false);
  const out = await JSZip.loadAsync(result.bytes);
  expect(out.file(picture.name)).toBeTruthy();
  expect(out.file('ppt/media/unused.png')).toBeNull();
});

it('Real D keeps long item titles in the main slot even on wide cards with a band', async () => {
  const item = { ...model.items[1], title: '변경된 기준에 따라 사업장에서 확인할 사항' };
  const result = await makeNewYearPptxWithTemplate({ ...model, items: [item] }, opts, await variableTemplate('band'));
  const slides = visibleSlides(await inspect(result.bytes));
  const page = slides.find(s => s.shapes.some(t => t.text.includes('핵심 개정 01')))!;
  expect(page.shapes.find(t => t.y === 320040)?.text).toBe(item.title);
  expect(page.shapes.find(t => t.text.includes('핵심 개정 01'))!.pt).toBeLessThanOrEqual(12);
});

it('Real E replaces a small painted corner label with a centered title and address', async () => {
  const result = await makeNewYearPptxWithTemplate(model, opts, await variableTemplate('corner'));
  const source = await inspect(result.bytes);
  const page = visibleSlides(source).at(-1)!;
  const title = page.shapes.find(t => t.text === '감사합니다')!;
  expect(title?.pt).toBeGreaterThanOrEqual(22);
  expect(title.x * 2 + title.cx).toBe(source.info.size.cx);
  expect(nodes(title.node, 'rPr')[0].attrs.b).toBe('1');
  expect(nodes(title.node, 'ea')[0].attrs.typeface).toBe('Title Sans');
  expect(page.shapes.find(t => t.text.includes('yellowenvelope'))!.y).toBeGreaterThan(title.y + title.cy);
  expect(nodes(page.xml, 'srgbClr').some(n => n.attrs.val === 'BBCCAA')).toBe(false);
});

it('Real F confines uncertain background paint to the body above the footer', async () => {
  const preview = await previewTemplate(await variableTemplate('panel'));
  const { safe } = inferFrames(preview.source);
  const result = await makeNewYearPptxWithTemplate(model, opts, preview.source, preview.choice);
  const pages = visibleSlides(await inspect(result.bytes));
  expect(result.warnings.join(' ')).toContain('단색 면');
  for (const page of pages.slice(1, -1)) expect(page.shapes.find(t => t.name === 'Body background')).toMatchObject(safe);
  expect(safe.y + safe.cy).toBeLessThan(7 * 914400);
});

it('Real B retries another body when the first candidate is blocked, but honors a manual selection', async () => {
  const z = await JSZip.loadAsync(await synthetic(true));
  // Two of three slides share the same obstruction, the other slide is clear.
  z.file(slidePath(2), (await xml(z, slidePath(2))).replace(/<p:sp>[\s\S]*?<\/p:sp>/g,
    shape => shape.includes('cy="4572000"') ? '' : shape));
  const preview = await previewTemplate(await pack(z));
  expect(preview.choice).toEqual({ cover: 1, body: 4, closing: 5 });
  expect(() => inferFrames(preview.source, { cover: 1, body: 2, closing: 5 })).toThrow('안전 영역');
  const result = await makeNewYearPptxWithTemplate(model, opts, preview.source, preview.choice);
  expect(result.level).toBe(3);
});

it('Real F respects a layout body inset over full-page artwork', async () => {
  const z = await fixture();
  const layout = 'ppt/slideLayouts/slideLayout1.xml';
  const art = '<p:pic><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="6858000"/></a:xfrm></p:spPr></p:pic>';
  const body = '<p:sp><p:nvSpPr><p:nvPr><p:ph type="body" idx="7"/></p:nvPr></p:nvSpPr>' +
    '<p:spPr><a:xfrm><a:off x="600000" y="1240000"/><a:ext cx="10972800" cy="4000000"/></a:xfrm></p:spPr></p:sp>';
  z.file(layout, (await xml(z, layout)).replace('</p:spTree>', art + body + '</p:spTree>'));
  expect(inferFrames(await inspect(await pack(z))).safe.y).toBeGreaterThanOrEqual(1240000);
});

// Keep the original page numbers and EMU geometry, but generate all content locally.
const emuBox = (x: number, y: number, w: number, h: number) =>
  ({ x: x / 914400, y: y / 914400, w: w / 914400, h: h / 914400 });

function reportDeck(cx: number, cy = 6858000) {
  const p = new PptxGenJS();
  p.defineLayout({ name: 'Report', width: cx / 914400, height: cy / 914400 });
  p.layout = 'Report';
  p.addSlide().addText('Cover', { x: 1, y: 2, w: 8, h: 1, fontSize: 36 });
  return p;
}

async function reportZip(p: PptxGenJS, closing = { x: 1, y: 3, w: 8, h: 1, fontSize: 36 }) {
  p.addSlide().addText('End', closing);
  return JSZip.loadAsync(await p.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
}

async function cloneReport(zip: JSZip, body: number, closing: number) {
  const preview = await previewTemplate(await pack(zip));
  expect(preview.choice).toEqual({ cover: 1, body, closing });
  // Leave choice unset: a manual selection can succeed even when auto-detection fails.
  const result = await makeNewYearPptxWithTemplate(model, opts, preview.source);
  expect(result.level, result.warnings.join(' ')).toBe(3);
  return { source: preview.source, frames: inferFrames(preview.source), pages: visibleSlides(await inspect(result.bytes)) };
}

// Other slides carry non-recurring content; the cleanest frame wins the tie.
function reportDetail(s: PptxGenJS.Slide, n: number) {
  s.addText('Detail ' + n, { x: 1, y: 2 + (n % 10) / 3, w: 5, h: 1, fontSize: 12 });
}

it('#471 r03 accepts a wide report over 30 MiB from embedded fonts', async () => {
  const p = reportDeck(12192000);
  for (let n = 2; n < 59; n++) {
    const s = p.addSlide();
    s.addText('Item ' + n, { ...emuBox(521264, 589764, 6969292, 374906), fontSize: 22 });
    if (n !== 25) reportDetail(s, n);
  }
  const zip = await reportZip(p);
  // Only the stored size matters: the donor's font streams are never installed.
  await embedFonts(zip, { regular: Buffer.alloc(16 * 1024 ** 2), bold: Buffer.alloc(16 * 1024 ** 2) }, 'Example');
  await cloneReport(zip, 25, 59);
});

it('#471 r06 bypasses a low layout title and finds the next usable layout', async () => {
  const p = reportDeck(9906000);
  p.defineSlideMaster({ title: 'Low', objects: [{ placeholder: { text: 'Item', options: {
    name: 'caption', type: 'title', ...emuBox(1941645, 4800600, 5943600, 566738), fontSize: 20,
  } } }] });
  p.defineSlideMaster({ title: 'Contents' });
  for (let n = 2; n < 62; n++) {
    if ((n >= 17 && n <= 39) || n === 57) {
      p.addSlide({ masterName: 'Low' }).addText('Example Ltd', {
        ...emuBox(560513, 546388, 2916324, 402291), fontSize: 20,
      });
    } else if (n >= 40 && n <= 59) {
      const s = p.addSlide();
      const clean = n === 41;
      s.addText('Item ' + n, { ...emuBox(clean ? 416497 : 434500, clean ? 453364 : 459152, 2916324, 402291), fontSize: 20 });
      if (!clean) reportDetail(s, n);
    } else p.addSlide({ masterName: 'Contents' });
  }
  const { frames } = await cloneReport(await reportZip(p), 41, 62);
  expect(frames.title.y).toBe(453364);
  expect(frames.safe.cy).toBeGreaterThan(6858000 / 2);
});

it('#471 r07 reads the layout title on a media-heavy custom landscape deck', async () => {
  const p = reportDeck(9902825, 6854825);
  p.defineSlideMaster({ title: 'Report', objects: [{ placeholder: { text: 'Item', options: {
    name: 'heading', type: 'title', ...emuBox(714147, 100555, 8479294, 553371), fontSize: 28,
  } } }] });
  const image = 'data:image/png;base64,' + logoPng(8192).toString('base64');
  for (let n = 2; n < 120; n++) {
    const s = p.addSlide({ masterName: 'Report' });
    s.addText('Item ' + n, { placeholder: 'heading', ...emuBox(692150, 146050, 8480425, 552450) });
    if (n < 37) s.addImage({ data: image, x: 1, y: 2, w: 6, h: 3 });
    else if (n !== 111) reportDetail(s, n);
  }
  const zip = await reportZip(p);
  for (let n = 2; n < 120; n++) {
    const path = slidePath(n);
    zip.file(path, (await xml(zip, path)).replaceAll(' sz="2800"', ''));
  }
  const photo = logoPng(1018149);
  for (const file of zip.file(/^ppt\/media\/[^/]+$/)) zip.file(file.name, photo);
  const { frames, pages } = await cloneReport(zip, 111, 120);
  expect(frames.body.slide.shapes.find(s => s.text === 'Item 111')).toMatchObject({ pt: 0 });
  expect(frames.body.layoutTitle).toBeDefined();
  expect(pages[1].shapes.find(s => s.text === '바뀌는 숫자')).toMatchObject({ x: 714147, y: 100555 });
});

it('#471 r09 recognizes a wide heading without an explicit point size on 4:3', async () => {
  const p = reportDeck(9144000);
  for (let n = 2; n < 42; n++) {
    const s = p.addSlide();
    const w = n < 7 ? 6167620 : 5566936;
    s.addText('Item ' + n, emuBox(n < 7 ? 776210 : 824534, n < 7 ? 167406 : 181372, w, 369332));
    s.addShape('rect', { ...emuBox(0, 698500, 9144000, 46038), fill: { color: '112233' } });
    if (n !== 7) reportDetail(s, n);
  }
  const { frames } = await cloneReport(await reportZip(p), 7, 42);
  expect(frames.title).toMatchObject({ x: 824534, y: 181372, pt: 0 });
  expect(frames.safe.y).toBeGreaterThanOrEqual(698500 + 46038);
});

it('#471 r10 matches narrow auto-sized headings by anchor above repeated artwork', async () => {
  const p = reportDeck(12192000);
  const widths = [3963010, 4019702, 3143707, 3020263, 2762402, 3277210, 2486254];
  for (let n = 2; n < 12; n++) {
    const s = p.addSlide();
    s.addShape('rect', { ...emuBox(0, 0, 12191695, 6858000), fill: { color: 'FFFFFF' } });
    if (n < 5) continue;
    for (const [y, h] of [[0, 857707], [6391656, 466344]]) {
      s.addShape('rect', { ...emuBox(0, y, 12191695, h), fill: { color: 'DDEEFF' } });
    }
    s.addText('Item ' + n, { ...emuBox(457200, 476402, widths[n - 5], 333756), fontSize: 18, align: 'left' });
    if (n !== 9) reportDetail(s, n);
  }
  const { frames, pages } = await cloneReport(await reportZip(p), 9, 12);
  expect(frames.title.cx).toBe(2762402);
  expect(pages[1].shapes.find(s => s.text === '바뀌는 숫자')!.cx).toBeGreaterThan(frames.title.cx);
});

it('#471 r11 inherits a body placeholder on the smaller unblocked layout', async () => {
  const p = reportDeck(9906000);
  for (const blocked of [true, false]) {
    p.defineSlideMaster({ title: blocked ? 'Blocked' : 'Clear', objects: [
      { placeholder: { text: 'Item', options: { name: 'heading', type: 'body', fontSize: 18,
        ...emuBox(blocked ? 273600 : 273050, 389512, 5490040, 324327) } } },
      ...(blocked ? [{ rect: { ...emuBox(273600, 3465513, 6671534, 2771775), fill: { color: '112233' } } }] : []),
    ] });
  }
  const clear = [3, 4, 6, 20, 32];
  const zipPaths: string[] = [];
  for (let n = 2; n < 33; n++) {
    if (!clear.includes(n) && (n < 10 || n === 19)) {
      p.addSlide();
      continue;
    }
    const s = p.addSlide({ masterName: clear.includes(n) ? 'Clear' : 'Blocked' });
    s.addText('Item ' + n, { placeholder: 'heading' });
    zipPaths.push(slidePath(n));
    if (n !== 20) reportDetail(s, n);
  }
  const zip = await reportZip(p);
  for (const path of zipPaths) {
    zip.file(path, (await xml(zip, path)).replace(/<p:sp>[\s\S]*?<\/p:sp>/, shape =>
      shape.replace(/<a:xfrm>.*?<\/a:xfrm>/, '').replaceAll(' sz="1800"', '')));
  }
  const { source, frames } = await cloneReport(zip, 20, 33);
  expect(() => inferFrames(source, { cover: 1, body: 10, closing: 33 })).toThrow('안전 영역');
  expect(frames.title).toMatchObject({ x: 273050, y: 389512, pt: 18 });
  expect(child(child(frames.title.node, 'spPr'), 'xfrm')).toBeUndefined();
});

it('#471 r13 keeps item headings above the band and centers the closing', async () => {
  const p = reportDeck(12192000);
  for (let n = 2; n < 11; n++) {
    const s = p.addSlide();
    s.addText('Item ' + n, { ...emuBox(609600, 685800, 5334000, 431800), fontSize: 22, align: 'left' });
    s.addText('Detail ' + n, { ...emuBox(609600, 1193800, 10972800, 279400), fontSize: 12 });
    if (n !== 5) reportDetail(s, n);
  }
  const zip = await reportZip(p, { ...emuBox(660400, 558800, 10922000, 1016000), fontSize: 24 });
  const { pages } = await cloneReport(zip, 5, 11);
  const headings = pages.map(page => page.shapes.find(s => s.y === 685800)?.text);
  for (const item of model.items) expect(headings).toContain(item.title);
  const last = pages.at(-1)!.shapes.find(s => s.text === '감사합니다')!;
  expect(last.x * 2 + last.cx).toBe(12192000);
  expect(last.y).toBeGreaterThan(6858000 / 3);
});
