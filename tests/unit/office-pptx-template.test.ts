import { posix } from 'node:path';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { describe, expect, it } from 'vitest';
import { extractPptx } from '@/lib/office/pptx/extract';
import { makeCompanyDeck, makeNewYearPptx, type NewYearDeckModel } from '@/lib/office/pptx/newyear';
import { makeNewYearPptxWithTemplate } from '@/lib/office/pptx/newyear-template';
import { applyTemplate, paletteFromTemplate, readTemplate } from '@/lib/office/pptx/template';

const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRfsAAAAASUVORK5CYII=';
const pack = (zip: JSZip) => zip.generateAsync({ type: 'uint8array' });
const xml = (zip: JSZip, name: string) => zip.file(name)!.async('string');
const master = 'ppt/slideMasters/slideMaster1.xml';
const layout = 'ppt/slideLayouts/slideLayout2.xml';

async function fixture(wide = true, dark = false) {
  const p = new PptxGenJS();
  p.layout = wide ? 'LAYOUT_WIDE' : 'LAYOUT_4x3';
  p.author = 'DONOR_AUTHOR';
  p.company = 'DONOR_COMPANY';
  p.defineSlideMaster({
    title: 'Brand',
    objects: [
      { rect: { x: 0, y: 0, w: 10, h: 0.3, fill: { color: '223344' } } },
      { image: { data: logo, x: 0.1, y: 0.1, w: 0.4, h: 0.4 } },
    ],
    slideNumber: { x: 10, y: 7, w: 1, h: 0.3 },
  });
  const slide = p.addSlide({ masterName: 'Brand' });
  slide.addText('DONOR_SLIDE', { x: 1, y: 1, w: 3, h: 1 });
  slide.addNotes('DONOR_NOTES');
  const z = await JSZip.loadAsync(await p.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
  z.file('ppt/comments/comment1.xml', '<comments>DONOR_COMMENT</comments>');
  z.file('ppt/media/unused.png', 'DONOR_MEDIA');
  z.file(layout, (await xml(z, layout)).replace('<p:sldLayout ', '<p:sldLayout type="blank" '));
  const first = 'ppt/slideLayouts/slideLayout1.xml';
  z.file(first, (await xml(z, first)).replace('<p:sldLayout ', '<p:sldLayout type="titleOnly" ')
    .replace(/<p:cSld[^>]*>/, '<p:cSld name="Heading">')
    .replace('</p:spTree>', '<p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="123" y="100000"/><a:ext cx="6000000" cy="600000"/></a:xfrm></p:spPr></p:sp></p:spTree>'));
  z.file(master, (await xml(z, master)).replace('<p:spTree>', '<p:bg><p:bgPr><a:solidFill><a:schemeClr val="' + (dark ? 'dk1' : 'lt1') + '"/></a:solidFill></p:bgPr></p:bg><p:spTree>'));
  const theme = 'ppt/theme/theme1.xml';
  z.file('ppt/theme/theme9.xml', (await xml(z, theme)).replace('lastClr="000000"', 'lastClr="101923"')
    .replace('4472C4', 'FFF0BA').replaceAll('<a:ea typeface=""', '<a:ea typeface="한글체"'));
  const rel = 'ppt/slideMasters/_rels/slideMaster1.xml.rels';
  z.file(rel, (await xml(z, rel)).replace('theme1.xml', 'theme9.xml')
    .replace('</Relationships>', '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" TargetMode="External" Target="https://example.org/DONOR_LINK"/></Relationships>'));
  return z;
}

async function read(bytes: Uint8Array) {
  const r = await readTemplate(bytes);
  if (!r.ok) throw Error(r.reason);
  return r;
}

describe('annual deck with a company template', () => {
  const model: NewYearDeckModel = { items: [], others: [], recap: [], rates: [], warnings: [] };
  const opts = { year: 2027, checked: '2026-12-16' };

  // Only the clone path keeps slide artwork and fixed text. This one-slide fixture must fall back.
  it('uses the corrected accent and excludes example text on fallback', async () => {
    const z = await fixture();
    const theme = 'ppt/theme/theme9.xml';
    z.file(theme, (await xml(z, theme)).replace('FFF0BA', '795518'));
    const donor = await pack(z);
    const info = await read(donor);
    const palette = paletteFromTemplate(info);
    const expected = await makeNewYearPptx(model, { ...opts, palette, safe: { top: info.safeTop, bottom: info.safeBottom } });
    const result = await makeNewYearPptxWithTemplate(model, opts, donor);
    expect(result.level).toBe(2);
    expect(result.warnings.join(' ')).toContain('본문틀');
    const zip = await JSZip.loadAsync(result.bytes);
    const slides = zip.file(/^ppt\/slides\/slide\d+\.xml$/);
    expect(slides).toHaveLength(expected.slides.length);
    const body = (await Promise.all(slides.map(f => f.async('string')))).join('');
    expect(body).toContain(palette.accent);
    expect(body).not.toMatch(/DONOR_|285E77/);
    expect(await xml(zip, 'ppt/theme/theme1.xml')).toContain('<a:hlink><a:srgbClr val="' + palette.accent + '"');
    expect(zip.file(/^ppt\/media\/.+\.png$/)).toHaveLength(1);
  });

  it('does not reserve space for a 4:3 design that cannot be installed', async () => {
    const donor = await pack(await fixture(false));
    const result = await makeNewYearPptxWithTemplate(model, opts, donor);
    const palette = paletteFromTemplate(await read(donor));
    expect(result.level).toBe(1);
    expect(result.warnings.join('')).toContain('비율');
    expect(Buffer.from(result.bytes).equals((await makeNewYearPptx(model, { ...opts, palette })).bytes)).toBe(true);
  });

  it('retains the original company fallback and the reason for invalid files', async () => {
    const broken = new Uint8Array([1, 2, 3]);
    const r = await readTemplate(broken);
    if (r.ok) throw Error('Expected invalid input');
    const result = await makeNewYearPptxWithTemplate(model, opts, broken);
    expect(result.level).toBe(0);
    expect(result.warnings).toContain(r.reason);
    expect(Buffer.from(result.bytes).equals((await makeCompanyDeck(model, opts)).bytes)).toBe(true);
  });

  it('takes the recurring header line hue when the theme is the stock Office palette', async () => {
    const z = await JSZip.loadAsync(await slideTemplate(3, s => {
      s.addShape('line', { x: 1, y: 0.6, w: 10, h: 0, line: { color: 'D0BA93' } });
    }));
    const theme = 'ppt/theme/theme1.xml';
    z.file(theme, (await xml(z, theme)).replace('4472C4', '4F81BD').replace('44546A', '1F497D'));
    const result = await makeNewYearPptxWithTemplate(model, opts, await pack(z));
    expect(result.level).toBe(2);
    const cover = await xml(await JSZip.loadAsync(result.bytes), 'ppt/slides/slide1.xml');
    const accent = cover.match(/<a:srgbClr val="(\w{6})"\/><\/a:solidFill>[^<]*(?:<a:(?:latin|ea|cs) [^>]*\/>)*<\/a:rPr><a:t>핵심/)?.[1];
    expect(accent).toBeDefined();
    const [r, g, b] = accent!.match(/../g)!.map(v => parseInt(v, 16));
    expect(r > g && g > b).toBe(true);
    expect(contrast(accent!, 'FFFFFF')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('company template', () => {
  it('follows master relationships and measures header, title and footer in EMU', async () => {
    const r = await read(await pack(await fixture()));
    expect(r.size).toEqual({ cx: 12192000, cy: 6858000 });
    expect(r.masterCount).toBe(1);
    expect(r.theme.colors).toMatchObject({ dk1: '101923', lt1: 'FFFFFF', accent1: 'FFF0BA', accent6: '70AD47' });
    expect(r.theme.fonts).toMatchObject({ majorLatin: 'Calibri Light', minorLatin: 'Calibri', minorEa: '한글체' });
    expect(r.layouts).toMatchObject([
      { type: 'titleOnly', name: 'Heading', titleBox: { x: 123, y: 100000, cx: 6000000, cy: 600000 } },
      { type: 'blank', name: 'Brand' },
    ]);
    expect(r.safeTop).toBe(457200); // 로고 하단(0.5in) — 빈 제목 자리표시자는 우리 장에 보이지 않으므로 여백에서 뺀다
    expect(r.safeBottom).toBe(0); // 쪽번호 자리표시자도 우리 장에 보이지 않는다
    expect(r.dark).toBe(false);
  });
});

function contrast(a: string, b: string) {
  const l = (hex: string) => hex.match(/../g)!.reduce((sum, v, i) => {
    const s = parseInt(v, 16) / 255;
    return sum + [0.2126, 0.7152, 0.0722][i] * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
  }, 0);
  return (Math.max(l(a), l(b)) + 0.05) / (Math.min(l(a), l(b)) + 0.05);
}

it.each([true, false])('keeps all text legible on both surfaces (dark %s)', async dark => {
  const r = await read(await pack(await fixture(true, dark)));
  expect(r.dark).toBe(dark);
  const p = paletteFromTemplate(r);
  expect(p.font).toBe('한글체');
  expect(p.bg).toBe(dark ? '101923' : 'FFFFFF');
  for (const text of [p.ink, p.sub, p.accent]) {
    for (const surface of [p.bg, p.soft]) expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
  }
  if (!dark) {
    expect(p.accent).not.toBe(r.theme.colors.accent1);
    expect(r.notes.join(' ')).toMatch(/강조/);
  }
});

async function deck() {
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_WIDE';
  p.author = 'OLD_AUTHOR';
  p.company = 'OLD_COMPANY';
  for (const title of ['첫 장 & 제목', '둘째 장']) {
    const slide = p.addSlide();
    slide.addText(title, { x: 1, y: 1, w: 5, h: 1 });
    slide.addNotes('우리 노트');
  }
  return new Uint8Array(await p.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
}

async function checkPackage(z: JSZip, expected: string) {
  const types = await xml(z, '[Content_Types].xml');
  let count = 0;
  for (const file of Object.values(z.files)) {
    if (file.dir || file.name === '[Content_Types].xml') continue;
    const path = file.name;
    expect(types.includes('PartName="/' + path + '"') || types.includes('Extension="' + path.split('.').pop() + '"'), path).toBe(true);
    if (!path.endsWith('.rels')) continue;
    const ids = new Set<string>();
    for (const [rel] of (await xml(z, path)).matchAll(/<Relationship\b[^>]+>/g)) {
      const id = rel.match(/ Id="([^"]+)"/)![1];
      expect(ids.has(id)).toBe(false);
      ids.add(id);
      const name = rel.match(/ Target="([^"]+)"/)![1];
      const target = posix.resolve('/', posix.dirname(posix.dirname(path)), name).slice(1);
      expect(z.file(target), path + ' -> ' + target).not.toBeNull();
      if (path.startsWith('ppt/slides/') && rel.includes('/slideLayout"')) {
        count++;
        expect(await xml(z, target)).toContain('name="' + expected + '"');
      }
    }
  }
  expect(count).toBe(2);
  expect(z.file(/^ppt\/slides\/slide\d+\.xml$/)).toHaveLength(2);
}

it('grafts only the brand, preserves our text and notes, and produces stable packages', async () => {
  const our = await deck();
  const donor = await pack(await fixture());
  const { bytes, level } = await applyTemplate(our, donor);
  expect(level).toBe(2);
  const result = await extractPptx(bytes);
  expect(result.ok).toBe(true);
  expect(result.slides).toEqual((await extractPptx(our)).slides);
  const z = await JSZip.loadAsync(bytes);
  await checkPackage(z, 'Brand');
  const all = (await Promise.all(Object.values(z.files).map(f => f.async('string')))).join('');
  // applyTemplate is still the legacy graft. Clone retention is tested in office-pptx-clone.
  expect(all).not.toMatch(/DONOR_|OLD_|TargetMode="External"/);
  expect(all).toContain('FFF0BA');
  expect(all).toContain('223344');
  expect(z.file(/^ppt\/media\/.+\.png$/)).toHaveLength(1);
  expect((await applyTemplate(our, donor)).bytes).toEqual(bytes);
  await checkPackage(await JSZip.loadAsync((await applyTemplate(our, donor, { layout: 'Heading' })).bytes), 'Heading');
});

// PowerPoint refuses a package whose notes master and slide master point at the same theme part
// once notesMasterIdLst sits in its schema position (before sldIdLst) — found opening a real download.
it('gives the notes master its own theme part so PowerPoint can open the package', async () => {
  const z = await JSZip.loadAsync((await applyTemplate(await deck(), await pack(await fixture()))).bytes);
  const themeOf = async (rels: string) => (await xml(z, rels)).match(/\/theme" Target="\.\.\/theme\/([^"]+)"/)![1];
  const slideTheme = await themeOf('ppt/slideMasters/_rels/slideMaster1.xml.rels');
  const notesTheme = await themeOf('ppt/notesMasters/_rels/notesMaster1.xml.rels');
  expect(notesTheme).not.toBe(slideTheme);
  expect(z.file('ppt/theme/' + notesTheme)).not.toBeNull();
  expect(await xml(z, '[Content_Types].xml')).toContain('PartName="/ppt/theme/' + notesTheme + '" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"');
  const pres = await xml(z, 'ppt/presentation.xml');
  expect(pres.indexOf('<p:notesMasterIdLst>')).toBeLessThan(pres.indexOf('<p:sldIdLst>'));
});

it('returns the exact input for a different page size', async () => {
  const our = await deck();
  const result = await applyTemplate(our, await pack(await fixture(false)));
  expect(result.level).toBe(1);
  expect(result.bytes).toBe(our);
  expect(result.warnings.join('')).toContain('비율');
});

it.each([
  ['ppt/vbaProject.bin', 'macro', /매크로/],
  ['EncryptedPackage', 'data', /암호/],
  ['ppt/slides/slide1.xml', '<!DOCTYPE slide><slide/>', /XML/],
  ['customXml/item1.xml', '<!ENTITY x "abc">', /XML/],
])('rejects unsafe part %s', async (path, value, expected) => {
  const bytes = await pack((await fixture()).file(path, value));
  expect(await readTemplate(bytes)).toMatchObject({ ok: false, reason: expect.stringMatching(expected) });
  await expect(applyTemplate(await deck(), bytes)).rejects.toThrow(expected);
});

it('rejects oversized input, too many entries and excessive expansion', async () => {
  expect(await readTemplate(new Uint8Array(30 * 1024 ** 2 + 1))).toMatchObject({ ok: false, reason: expect.stringContaining('30') });
  const z = new JSZip();
  for (let i = 0; i < 2001; i++) z.file(String(i), '');
  expect(await readTemplate(await pack(z))).toMatchObject({ ok: false, reason: expect.stringMatching(/2,?000/) });
  const bytes = await pack((await fixture()).file('large.bin', 'x'));
  const offset = Buffer.from(bytes).lastIndexOf('large.bin') - 46;
  new DataView(bytes.buffer, bytes.byteOffset).setUint32(offset + 24, 201 * 1024 ** 2, true);
  expect(await readTemplate(bytes)).toMatchObject({ ok: false, reason: expect.stringContaining('200') });
});

it('keeps an actual master image and its edge band when the layout changes', async () => {
  const z = await fixture();
  const pic = (await xml(z, layout)).match(/<p:pic>[\s\S]*?<\/p:pic>/)![0];
  const logoOnMaster = pic.replace('r:embed="rId1"', 'r:embed="rId8"').replace('y="91440"', 'y="600000"');
  z.file(master, (await xml(z, master)).replace('</p:spTree>', logoOnMaster + '</p:spTree>'));
  const rel = 'ppt/slideMasters/_rels/slideMaster1.xml.rels';
  z.file(rel, (await xml(z, rel)).replace('</Relationships>',
    '<Relationship Id="rId8" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image-1002-1.png"/></Relationships>'));
  const donor = await pack(z);
  expect((await read(donor)).safeTop).toBe(965760);
  const { bytes } = await applyTemplate(await deck(), donor, { layout: 'Heading' });
  const result = await JSZip.loadAsync(bytes);
  expect(result.file(/^ppt\/media\/.*\.png$/)).toHaveLength(1);
  const id = (await xml(result, master)).match(/r:embed="(.*?)"/)![1];
  const imageRel = (await xml(result, rel)).match(/<Relationship\b[^>]+>/g)!.find(s => s.includes('Id="' + id + '"'));
  expect(imageRel).toContain('/image"');
  await checkPackage(result, 'Heading');
  expect((await read(bytes)).safeTop).toBe(965760);
});

it('falls back to titleOnly, then to the first layout, preserving original slide order', async () => {
  const donor = await fixture();
  const first = 'ppt/slideLayouts/slideLayout1.xml';
  donor.file(first, (await xml(donor, first)).replace('type="titleOnly"', 'type="title"'));
  donor.file(layout, (await xml(donor, layout)).replace('type="blank"', 'type="titleOnly"'));
  const input = await deck();
  await checkPackage(await JSZip.loadAsync((await applyTemplate(input, await pack(donor))).bytes), 'Brand');
  donor.file(layout, (await xml(donor, layout)).replace('type="titleOnly"', 'type="obj"'));
  const result = await applyTemplate(input, await pack(donor), { layout: 'not available' });
  expect(result.warnings.length).toBeGreaterThan(0);
  await checkPackage(await JSZip.loadAsync(result.bytes), 'Heading');
});

it('does not let the tinted surface break contrast near the black/white crossover', async () => {
  const z = await fixture();
  for (const bg of ['727272', '757575', '767676', '777777', '808080']) {
    const path = 'ppt/theme/theme9.xml';
    z.file(path, (await xml(z, path)).replace(/lastClr="[A-F0-9]+"/g, 'lastClr="' + bg + '"')
      .replace(/<a:ea typeface="한글체"/g, '<a:ea typeface=""'));
    const r = await read(await pack(z));
    const p = paletteFromTemplate(r);
    expect(p.font).toBe('Calibri');
    for (const text of [p.ink, p.sub, p.accent]) {
      for (const surface of [p.bg, p.soft]) expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
    }
    r.theme.fonts.minorLatin = '';
    expect(paletteFromTemplate(r).font).toBe('맑은 고딕');
  }
});

it('rejects XML declarations in custom XML parts regardless of file extension', async () => {
  const z = await fixture();
  z.file('customXml/data.dat', '<?xml version="1.0"?><!DOCTYPE data><data/>');
  z.file('[Content_Types].xml', (await xml(z, '[Content_Types].xml')).replace('</Types>',
    '<Override PartName="/customXml/data.dat" ContentType="application/xml"/></Types>'));
  expect(await readTemplate(await pack(z))).toMatchObject({ ok: false, reason: expect.stringMatching(/XML/) });
});

async function slideTemplate(count: number, draw: (s: PptxGenJS.Slide, i: number) => void) {
  const p = new PptxGenJS();
  p.layout = 'LAYOUT_WIDE';
  p.author = 'DONOR_AUTHOR';
  for (let i = 0; i < count; i++) {
    const s = p.addSlide();
    s.addText('회사명 기밀', { x: 1, y: 0, w: 3, h: 0.4, fill: { color: 'FF0000' } });
    s.addNotes('DONOR_NOTE');
    draw(s, i);
  }
  return new Uint8Array(await p.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
}

const brand = () => slideTemplate(4, (s, i) => {
  if (!i) {
    s.addImage({ data: logo, x: 3, y: 2, w: 7, h: 3 });
    s.addShape('rect', { x: 1, y: 3, w: 2, h: 2, fill: { color: 'CAFE00' } });
    return;
  }
  s.addShape('rect', { x: 0, y: 0, w: 10, h: 0.2, fill: { color: '123456' }, objectName: 'DONOR_BAND' });
  s.addImage({ data: logo, x: 11, y: 0.25, w: 1, h: 0.5, altText: 'DONOR_LOGO', hyperlink: { url: 'https://example.org/DONOR_LINK' } });
});

describe('recurring slide decorations', () => {
  it('uses a solid background on at least half of body slides, then the selected layout', async () => {
    for (const n of [1, 2]) {
      const donor = await slideTemplate(5, (s, i) => {
        if (i && i <= n) s.background = { color: 'F3F2F1' };
      });
      const z = await JSZip.loadAsync(donor);
      const path = 'ppt/slideLayouts/slideLayout1.xml';
      z.file(path, (await xml(z, path)).replace(/<p:bg>.*?<\/p:bg>/, '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFFFEE"/></a:solidFill></p:bgPr></p:bg>'));
      expect((await read(await pack(z))).background).toBe(n === 2 ? 'F3F2F1' : 'FFFFEE');
    }
  });

  it('retains small numbered header geometry without its donor runs', async () => {
    const donor = await slideTemplate(4, (s, i) => {
      if (!i) return;
      s.addText(['', 'Ⅰ', 'Ⅱ', 'Ⅲ'][i], { shape: 'diamond', x: 0.6, y: 0.35, w: 0.3, h: 0.3, fill: { color: 'AE7821' } });
    });
    expect((await read(donor)).decor).toMatchObject([{ kind: 'diamond', count: 3 }]);
    const z = await JSZip.loadAsync((await applyTemplate(await deck(), donor)).bytes);
    const slideLayout = await xml(z, 'ppt/slideLayouts/slideLayout1.xml');
    expect(slideLayout).toContain('prst="diamond"');
    expect(slideLayout).not.toMatch(/Ⅰ|Ⅱ|Ⅲ|회사명 기밀/);
  });

  it.each([true, false])('positions cover art under text and matches closing photos by bytes (same %s)', async same => {
    const donor = await slideTemplate(5, (s, i) => {
      if (!i || (i === 4 && same)) s.addImage({ data: logo, x: 0, y: 3.5, w: 13, h: 4, altText: 'DONOR_IMAGE' });
      else s.addShape('line', { x: 1, y: 0.5, w: 10, h: 0, line: { color: '795518' } });
    });
    const result = await makeNewYearPptxWithTemplate({ items: [], rates: [], others: [], recap: [], warnings: [] },
      { year: 2027, checked: '2026-12-16' }, donor);
    const z = await JSZip.loadAsync(result.bytes);
    const slides = z.file(/^ppt\/slides\/slide\d+\.xml$/);
    for (const i of [1, slides.length]) {
      const page = await xml(z, 'ppt/slides/slide' + i + '.xml');
      expect(page.includes('<p:pic>')).toBe(i === 1 || same);
      if (!page.includes('<p:pic>')) continue;
      expect(page).toContain('y="3200400"');
      expect(page.indexOf('<p:pic>')).toBeLessThan(page.indexOf('<p:txBody>'));
      for (const [shape] of page.matchAll(/<p:sp>.*?<\/p:sp>/g)) {
        const [, y, h] = shape.match(/<a:off x="\d+" y="(\d+)"\/><a:ext cx="\d+" cy="(\d+)"/)!;
        expect(+y + +h).toBeLessThanOrEqual(3200400);
      }
      expect(page).not.toMatch(/DONOR_|회사명 기밀/);
    }
  });

  it('separates a distinct cover and identifies repeated logo bytes across different media paths', async () => {
    const r = await read(await brand());
    expect(r.decor).toMatchObject([
      { kind: 'rect', count: 3, x: 0, y: 0, cx: 9144000, cy: 182880 },
      { kind: 'pic', count: 3, x: 10058400, y: 228600, cx: 914400, cy: 457200 },
    ]);
    expect(r.coverDecor).toMatchObject([{ kind: 'pic', count: 1, cy: 2743200 }, { kind: 'rect', count: 1 }]);
    expect(r.safeTop).toBe(685800);
    expect(r.safeBottom).toBe(0);
  });

  it('installs both decorations on the shared layout without donor text, metadata or cover art', async () => {
    const donor = await brand();
    const our = await deck();
    const result = await applyTemplate(our, donor);
    expect(result.level).toBe(2);
    expect(result.warnings).toEqual([]);
    const z = await JSZip.loadAsync(result.bytes);
    await checkPackage(z, 'DEFAULT');
    const layoutXml = await xml(z, 'ppt/slideLayouts/slideLayout1.xml');
    expect(layoutXml).toMatch(/<p:sp>[\s\S]*123456[\s\S]*<\/p:sp>/);
    expect(layoutXml).toContain('<p:pic>');
    const id = layoutXml.match(/r:embed="([^"]+)"/)![1];
    const links = await xml(z, 'ppt/slideLayouts/_rels/slideLayout1.xml.rels');
    expect(links).toContain('Id="' + id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"');
    const images = z.file(/^ppt\/media\/.+\.png$/);
    expect(images).toHaveLength(1);
    expect(await images[0].async('base64')).toBe(logo.split(',')[1]);
    const all = (await Promise.all(Object.values(z.files).map(f => f.async('string')))).join('');
    expect(all).not.toMatch(/회사명 기밀|DONOR_|CAFE00|TargetMode="External"/);
    expect(all).toContain('우리 노트');
    expect((await applyTemplate(our, donor)).bytes).toEqual(result.bytes);
  });

  it('reports a palette-only fallback with no visible master or slide decoration', async () => {
    const donor = await slideTemplate(3, () => {});
    expect((await read(donor)).decor).toEqual([]);
    const result = await applyTemplate(await deck(), donor);
    expect(result.level).toBe(1);
    expect(result.warnings.join('')).toMatch(/로고.*머리띠/);
  });

  it('counts distinct slides and requires at least two even with duplicate objects', async () => {
    for (const count of [1, 3]) {
      const r = await read(await slideTemplate(count, (s, i) => {
        if (i === 0) for (let n = 0; n < 3; n++) s.addImage({ data: logo, x: 1, y: 0, w: 1, h: 1 });
      }));
      expect(r.decor).toEqual([]);
      if (count === 1) expect(r.coverDecor).toEqual([]);
    }
  });

  it('uses the half-body threshold, tolerance, line color and edge bounds', async () => {
    const donor = await slideTemplate(5, (s, i) => {
      if (!i) return;
      s.addShape('rect', { x: 0, y: 0, w: 0.2, h: 7.5, fill: { color: '111111' } });
      s.addImage({ data: logo, x: 2, y: 2, w: 8, h: 4 });
      s.addShape('rect', { x: 1, y: 3, w: 1, h: 0.1, fill: { color: '222222' } });
      s.addShape('rect', { x: 3, y: 1, w: 2, h: 0.2, fill: { color: '12345' + i } });
      s.addShape('line', { x: 1, y: 0, w: 4, h: 0, line: { color: 'ABCDE' + i } });
      if (i <= 2) s.addShape('line', { x: 1, y: i === 1 ? 7 : 7.04, w: 5, h: 0, line: { color: '222222' } });
    });
    const r = await read(donor);
    expect(r.decor).toMatchObject([{ kind: 'rect', count: 4 }, { kind: 'line', count: 2 }]);
    expect(r.safeBottom).toBe(457200);
    expect(r.safeTop).toBe(0);
  });

  it('projects a grouped zero-height connector without transferring group text or names', async () => {
    const donor = await JSZip.loadAsync(await slideTemplate(2, () => {}));
    for (const path of ['ppt/slides/slide1.xml', 'ppt/slides/slide2.xml']) {
      const group = '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="3" name="DONOR_GROUP"/></p:nvGrpSpPr>' +
        '<p:grpSpPr><a:xfrm><a:off x="100000" y="200000"/><a:ext cx="8000000" cy="500000"/>' +
        '<a:chOff x="0" y="0"/><a:chExt cx="4000000" cy="500000"/></a:xfrm></p:grpSpPr>' +
        '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="4" name="DONOR_LINE"/></p:nvCxnSpPr>' +
        '<p:spPr><a:xfrm><a:off x="0" y="250000"/><a:ext cx="4000000" cy="0"/></a:xfrm>' +
        '<a:prstGeom prst="line"/><a:ln w="10000"><a:solidFill><a:srgbClr val="345678"/></a:solidFill></a:ln>' +
        '</p:spPr></p:cxnSp>';
      donor.file(path, (await xml(donor, path)).replace('<p:sp>', group + '<p:sp>').replace('</p:spTree>', '</p:grpSp></p:spTree>'));
    }
    const data = await pack(donor);
    expect((await read(data)).decor).toEqual([{ kind: 'line', count: 2, x: 100000, y: 450000, cx: 8000000, cy: 0, stroke: '345678' }]);
    const out = await JSZip.loadAsync((await applyTemplate(await deck(), data)).bytes);
    const design = await xml(out, 'ppt/slideLayouts/slideLayout1.xml');
    expect(design).toContain('cx="8000000" cy="0"');
    expect(design).toContain('345678');
    expect(design).not.toMatch(/DONOR_|회사명 기밀/);
  });

  it('rejects a match outside the coordinate tolerance and a repeated central image', async () => {
    const data = await slideTemplate(2, (s, i) => {
      s.addImage({ data: logo, x: 1, y: i ? 0.08 : 0, w: 1, h: 1 });
      s.addImage({ data: logo, x: 3, y: 2, w: 5, h: 3 });
      s.addShape('rect', { x: 1, y: 0, w: i ? 4.14 : 4, h: 0.1, fill: { color: '123456' } });
    });
    expect((await read(data)).decor).toEqual([]);
  });

  it('caps decorations, rejects oversized images and distinguishes media at identical coordinates', async () => {
    const z = await JSZip.loadAsync(await slideTemplate(2, s => {
      s.addImage({ data: logo, x: 1, y: 0, w: 1, h: 1 });
      s.addImage({ data: logo, x: 3, y: 0, w: 1, h: 1 });
      for (let i = 0; i < 15; i++) s.addShape('roundRect', { x: 0.5 * i, y: 1, w: 0.4, h: 0.3, fill: { color: '112233' } });
    }));
    const files = z.file(/^ppt\/media\/.+\.png$/);
    expect(files).toHaveLength(4);
    for (const file of files.filter(f => f.name.endsWith('-1.png'))) z.file(file.name, new Uint8Array(2 * 1024 ** 2 + 1));
    z.file(files.find(f => f.name.endsWith('-2.png'))!.name, 'other');
    const r = await read(await pack(z));
    expect(r.decor).toHaveLength(12);
    expect(r.decor.every(d => d.kind === 'roundRect')).toBe(true);
    expect(r.coverDecor).toEqual([]);
  });
});
