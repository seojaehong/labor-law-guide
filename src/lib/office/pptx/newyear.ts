import { validateXml } from './template/package';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { NEW_YEAR_AREA_LABEL, newYearEdition, type NewYearArea } from '../../../content/laws-newyear';
import { SITE_URL } from '../../constants';
import { citation, fmtDate, lawGoUrl } from '../../laws/format';
import { newYearDescription, termsLine, type NewYearCard, type NewYearGuide, type NewYearModel } from '../../laws/newyear';
import { neutralDocProps } from './deck-common';
import { getDeckDesign, type DesignId } from './design';
import { wrapLines } from './design/b3-geometry';
import { listPages, pagedTitle, pickLayout, planListPages } from './design/deck';
import { koSlide } from './design/lang';
import { takeLines } from './design/lists';
import { capacityOf, textUnits } from './text-units';
import type { DeckPalette, TitleBox } from './template';
import { contrast } from './template/palette';
import { drawNewYear, type DeckFrame, type NewYearStyle } from './newyear-styles';
export type { NewYearStyle } from './newyear-styles';

export const DECK_FONT = 'YE Deck Sans';
export type AnnualFont = 'YE Deck Present' | 'YE Deck Square';

// Both buildNewYear() and the smaller, serializable page props satisfy this contract.
type EventRow = Pick<NewYearModel['others'][number], 'id' | 'date' | 'law' | 'headline'>;
export type NewYearDeckModel = Pick<NewYearModel, 'rates' | 'warnings'> & {
  items: NewYearCard[];
  others: EventRow[];
  recap: EventRow[];
  /** 「한눈에 보기」 다음에 싣는 표 */
  guides?: NewYearGuide[];
  /** 「이 페이지에 싣지 않은 것」 앞에 싣는 하위법령 예고 현황 */
  prenotices?: NewYearGuide;
  /** 「한 장 요약」에 올릴 카드 id. 비우면 시행일이 빠른 다섯 장 */
  brief?: string[];
  /** 「1월 급여에 쓸 숫자」 표 */
  payroll?: NewYearGuide;
  /** 공공기관·대기업이 따로 볼 것 */
  institution?: NewYearGuide;
};
export type NewYearOptions = {
  year: number; checked: string; today?: string; design?: DesignId;
  style?: NewYearStyle;
  palette?: DeckPalette;
  fonts?: { regular: Uint8Array; bold: Uint8Array };
  artwork?: { cover: TitleBox[]; closing: TitleBox[] };
  /** Reserved height at each edge, in EMU, before the breathing space. */
  safe?: { top: number; bottom: number };
};
/** 회사 양식에 싣는 표 순서 — 급여표, 우리 회사 표, 공공기관·대기업 표 */
export const deckGuides = ({ payroll, guides = [], institution }: NewYearDeckModel): NewYearGuide[] =>
  [payroll, ...guides, institution].filter(guide => !!guide);
type SlideInfo = { index: number; kind: string; title: string; area?: NewYearArea };

const defaults = {
  bg: 'FFFFFF', ink: '1F2320', sub: '5F665F', line: 'DEDED6',
  chip: 'F4F4EF', accent: '285E77', caution: 'B26B00',
};
const margin = 0.6;
// Fixed leading in points, including the Korean font's built-in line metrics.
const splitX = 8.21;
const pointX = margin + 0.5;
const fieldX = splitX + 0.24;
const twoDigits = (n: number) => String(n).padStart(2, '0');

export function rateDelta(previous: string | null, current: string | null): string | null {
  const pattern = /^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(원|%)$/;
  const a = previous?.match(pattern);
  const b = current?.match(pattern);
  if (!a || !b || a[3] !== b[3]) return null;
  const digits = Math.max(a[2]?.length ?? 1, b[2]?.length ?? 1) - 1;
  const integer = (m: RegExpMatchArray) => Number(m[1].replaceAll(',', '') + (m[2] ?? '').slice(1).padEnd(digits, '0'));
  const from = integer(a);
  const to = integer(b);
  if (digits > 15 || !Number.isSafeInteger(from) || !Number.isSafeInteger(to)) return null;
  const delta = to - from;
  const amount = (Math.abs(delta) / 10 ** digits).toLocaleString('ko-KR', { maximumFractionDigits: digits });
  return `${delta < 0 ? '−' : delta > 0 ? '+' : ''}${amount}${a[3] === '%' ? '%p' : '원'}`;
}

export async function embedFonts(zip: JSZip, fonts: NonNullable<NewYearOptions['fonts']>, family = DECK_FONT) {
  const pres = 'ppt/presentation.xml';
  const rels = 'ppt/_rels/presentation.xml.rels';
  const types = '[Content_Types].xml';
  const ns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/font';
  const links = (['regular', 'bold'] as const).map((style, i) => {
    const target = 'fonts/font' + (i + 1) + '.fntdata';
    zip.file('ppt/' + target, fonts[style]);
    return '<Relationship Id="rIdF' + (i + 1) + '" Type="' + ns + '" Target="' + target + '"/>';
  });
  zip.file(rels, (await zip.file(rels)!.async('string')).replace('</Relationships>', links.join('') + '</Relationships>'));
  zip.file(types, (await zip.file(types)!.async('string')).replace('<Default ',
    '<Default Extension="fntdata" ContentType="application/x-fontdata"/><Default '));
  const list = `<p:embeddedFontLst><p:embeddedFont><p:font typeface="${family}" charset="-127"/>` +
    '<p:regular r:id="rIdF1"/><p:bold r:id="rIdF2"/></p:embeddedFont></p:embeddedFontLst>';
  zip.file(pres, (await zip.file(pres)!.async('string'))
    .replace('<p:presentation ', '<p:presentation embedTrueTypeFonts="1" ')
    .replace(/<p:notesSz [^>]*\/>/, '$&' + list));
}

const emu = (inches: number) => Math.round(inches * 914400);

/** 레이아웃과 마스터에도 제목·바닥글·쪽 번호 자리를 둔다. 새 장을 넣어도 같은 자리가 나오고, 「머리글/바닥글 > 모두 적용」이 동작한다 */
function framePlaceholders({ title, org, no }: DeckFrame, face: string, master: boolean) {
  return ([['title', '제목', title, 't', '제목을 넣으세요'], ['ftr', '기관명', org, 'r', '[기관명]'], ['sldNum', '쪽 번호', no, 'r', '']] as const).map(([type, name, b, align, sample], i) => {
    const index = type === 'title' ? '' : ` sz="quarter" idx="${(master ? 2 : 10) + i}"`;
    const run = `<a:solidFill><a:srgbClr val="${b.color}"/></a:solidFill><a:latin typeface="${face}"/><a:ea typeface="${face}"/><a:cs typeface="${face}"/>`;
    return `<p:sp><p:nvSpPr><p:cNvPr id="${i + 2}" name="${name}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${type}"${index}/></p:nvPr></p:nvSpPr>` +
      `<p:spPr><a:xfrm><a:off x="${emu(b.x)}" y="${emu(b.y)}"/><a:ext cx="${emu(b.w)}" cy="${emu(b.h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
      `<p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:normAutofit/></a:bodyPr><a:lstStyle><a:lvl1pPr algn="${align === 't' ? 'l' : 'r'}">` +
      `<a:defRPr sz="${b.pt * 100}" b="${type === 'sldNum' ? 0 : 1}">${run}</a:defRPr></a:lvl1pPr></a:lstStyle><a:p>` +
      (type === 'sldNum' ? '<a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="ko-KR"/><a:t>‹#›</a:t></a:fld>'
        : `<a:r><a:rPr lang="ko-KR"/><a:t>${sample}</a:t></a:r>`) + '</a:p></p:txBody></p:sp>';
  }).join('');
}

/** 이름표가 붙은 글상자를 진짜 제목·바닥글 개체로 바꾸고, 겹치는 쪽 번호 id 를 고친다 */
function toPlaceholders(xml: string, accent: string, face: string) {
  const role = (from: string, name: string, ph: string) => {
    xml = xml.replace(new RegExp(`(<p:cNvPr id="\\d+" name=")${from}(">[\\s\\S]*?</p:cNvPr>)<p:cNvSpPr/><p:nvPr></p:nvPr>`),
      `$1${name}$2<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph ${ph}/></p:nvPr>`);
  };
  role('AnnualTitle', '제목', 'type="title"');
  role('AnnualOrg', '기관명', 'type="ftr" sz="quarter" idx="11"');
  xml = xml.replaceAll('<a:buSzPct val="100000"/>', `<a:buClr><a:srgbClr val="${accent}"/></a:buClr><a:buSzPct val="100000"/>`)
    .replaceAll('<a:buFont typeface="+mj-lt"/>', `<a:buFont typeface="${face}"/>`);
  return xml.replace(/<p:cNvPr id="25" name="Slide Number Placeholder 0"\/>/, () =>
    `<p:cNvPr id="${1 + Math.max(...Array.from(xml.matchAll(/<p:cNvPr id="(\d+)"/g), m => Number(m[1])))}" name="쪽 번호"/>`)
    .replace('<p:ph type="sldNum" sz="quarter" idx="4294967295"/>', '<p:ph type="sldNum" sz="quarter" idx="12"/>');
}

// PptxGenJS stamps core.xml and JSZip stamps every entry, including directories.
async function writeDeck(pptx: PptxGenJS, accent: string, fonts: NewYearOptions['fonts'], family?: AnnualFont, frame?: DeckFrame) {
  const zip = await JSZip.loadAsync(await pptx.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
  const path = 'docProps/core.xml';
  const core = await zip.file(path)!.async('string');
  const stamp = '2000-01-01T00:00:00Z';
  zip.file(path, core.replace(/(<dcterms:(?:created|modified)\b[^>]*>)[^<]*/g, `$1${stamp}`));
  // PowerPoint can substitute the theme color for followed and unvisited links.
  const themePath = 'ppt/theme/theme1.xml';
  let theme = await zip.file(themePath)!.async('string');
  if (fonts) {
    await embedFonts(zip, fonts, family);
    if (family) {
      const singleFace = (xml: string) => xml.replace(/typeface="[^"]*"/g, `typeface="${family}"`);
      theme = singleFace(theme);
      for (const entry of zip.file(/^ppt\/(?:(?:\w+Masters|slideLayouts)\/\w+|presentation)\.xml$/)) {
        zip.file(entry.name, singleFace(await entry.async('string')));
      }
    } else {
      theme = theme.replace(/<a:(latin|ea)\b[^>]*\/>/g, `<a:$1 typeface="${DECK_FONT}"/>`)
        .replace(/<a:font script="Hang"[^>]*\/>/g, `<a:font script="Hang" typeface="${DECK_FONT}"/>`);
    }
  }
  zip.file(themePath, theme.replace(/(<a:(?:accent[1-6]|hlink|folHlink)><a:srgbClr val=")\w{6}/g,
    (_, prefix: string) => prefix + accent));
  if (frame) {
    const face = fonts ? family ?? DECK_FONT : '맑은 고딕';
    for (const [dir, master] of [['slideMasters/slideMaster1', true], ['slideLayouts/slideLayout1', false]] as const) {
      const file = `ppt/${dir}.xml`;
      zip.file(file, (await zip.file(file)!.async('string'))
        // 라이브러리가 넣은 쪽 번호 자리는 지우고 아래 것 하나만 둔다.
        .replace(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?name="Slide Number Placeholder 0"[\s\S]*?<\/p:sp>/, '')
        .replace('</p:spTree>', framePlaceholders(frame, face, master) + '</p:spTree>')
        .replace(/<p:hf\b[^>]*\/>/, '').replace('<p:cSld name="DEFAULT">', '<p:cSld name="제목과 바닥글">'));
    }
    // 구역 id 는 라이브러리가 무작위로 만든다. 같은 자료면 파일도 같아야 하므로 순서대로 매긴다.
    const pres = 'ppt/presentation.xml';
    let n = 0;
    zip.file(pres, (await zip.file(pres)!.async('string')).replace(/(<p14:section name="[^"]*" id=")\{[^}]*\}/g,
      (_, head: string) => `${head}{00000000-0000-4000-8000-${String(++n).padStart(12, '0')}}`));
  }
  // PptxGenJS turns newlines into paragraphs. Keep the title and glossary as
  // single rich paragraphs, with formatted soft breaks after their lead runs.
  for (const entry of zip.file(/^ppt\/slides\/slide\d+\.xml$/)) {
    const xml = await entry.async('string');
    const br = fonts ? '<a:br/>' : '<a:br><a:rPr lang="ko-KR"/></a:br>';
    let formatted = frame ? toPlaceholders(xml, accent, fonts ? family ?? DECK_FONT : '맑은 고딕') : xml.replace(/(?:새해 |낱말 풀이: )<\/a:t><\/a:r>/g, match => match + br);
    // PptxGenJS has no gradient fill option. Only replace the named header band.
    if (xml.includes('name="AnnualBlueBand"')) {
      formatted = formatted.replace(/(<p:cNvPr [^>]*name="AnnualBlueBand"[\s\S]*?)<a:solidFill>.*?<\/a:solidFill>/,
        '$1<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="1E3A6E"/></a:gs>' +
        '<a:gs pos="100000"><a:srgbClr val="DCE8F6"/></a:gs></a:gsLst><a:lin ang="0" scaled="0"/></a:gradFill>');
    }
    // PptxGenJS numbers tables by slide number and other shapes by position.
    // Use the next free ID on the slide for its single checklist table.
    if (xml.includes('name="AnnualChecklist"')) {
      const id = 1 + Math.max(...Array.from(xml.matchAll(/<p:cNvPr id="([0-9]+)"/g), m => Number(m[1])));
      formatted = formatted.replace(/<p:cNvPr id="[0-9]+" name="AnnualChecklist"/, `<p:cNvPr id="${id}" name="AnnualChecklist"`);
    }
    // The same clash on an early slide of the company deck, where the shared list table has no name of its own.
    formatted = formatted.replace(/(<p:nvGraphicFramePr>\s*<p:cNvPr id=")([0-9]+)"/, (match, head: string, id: string) => {
      const ids = Array.from(formatted.matchAll(/<p:cNvPr id="([0-9]+)"/g), m => m[1]);
      return ids.filter(value => value === id).length > 1 ? `${head}${1 + Math.max(...ids.map(Number))}"` : match;
    });
    // PptxGenJS does not expose line spacing for table cells. Both header
    // and body of the annual tables use the 12 pt supporting size.
    if (frame) {
      // 줄 간격을 글자 크기에 맞춰 고정한다. 글꼴을 바꿔도 줄 높이가 달라지지 않는다.
      formatted = formatted.replace(/<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/g, cell => cell.replace(/(<a:pPr\b[^>]*>)(?!<a:lnSpc>)([\s\S]*?<\/a:p>)/g, (all, head: string, rest: string) => {
        const size = Math.max(...Array.from(rest.matchAll(/\bsz="(\d+)"/g), m => Number(m[1])));
        return head.endsWith('/>') || !Number.isFinite(size) ? all : `${head}<a:lnSpc><a:spcPts val="${Math.round(size * 1.25)}"/></a:lnSpc>${rest}`;
      }));
    } else if (fonts && xml.includes('<a:tbl>')) {
      formatted = formatted.replace(/<a:tc>[\s\S]*?<\/a:tc>/g, cell =>
        cell.replace(/<a:pPr\b[^>]*>(?!<a:lnSpc>)/g, '$&<a:lnSpc><a:spcPts val="1500"/></a:lnSpc>'));
    }
    if (formatted !== xml) zip.file(entry.name, formatted);
  }
  await validateXml(zip);
  zip.forEach((_, entry) => { entry.date = new Date(stamp); });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

type Block = { label: string; text: string; height: number };
function blockGap(blocks: Block[], room: number, max: number) {
  const used = blocks.reduce((sum, block) => sum + block.height, 0);
  return Math.min(max, (room - used) / Math.max(1, blocks.length - 1));
}

// Rounded-up advances in em from the static Pretendard faces. The generic
// estimator counts every Korean syllable as a full em and spaces as 0.55.
function pretendardLines(text: string, capacity: number) {
  const units = (word: string) => [...word].reduce((sum, ch) => sum +
    (/[가-힣]/.test(ch) ? 0.865 : /[.,·:]/.test(ch) ? 0.26 : /[()「」]/.test(ch) ? 0.36 : /\d/.test(ch) ? 0.63 : 1), 0);
  let lines = 0;
  for (const paragraph of text.split('\n')) {
    lines++;
    let used = 0;
    for (const word of paragraph.split(' ')) {
      const w = units(word);
      if (used && used + 0.252 + w > capacity) {
        lines++;
        used = 0;
      }
      used += (used ? 0.252 : 0) + w;
      while (used > capacity) {
        lines++;
        used -= capacity;
      }
    }
  }
  return lines;
}

function column(blocks: [string, string][], width: number, pt: number, linePt: number, room: number, labelHeight = 0, embedded = false) {
  const perLine = Math.max(1, Math.floor(width * 72 / pt));
  const line = linePt / 72;
  const limit = Math.floor((room - labelHeight) / line);
  if (limit < 1) throw new Error('제목과 근거가 길어 본문을 배치할 공간이 없습니다.');
  const measure = (s: string) => embedded ? pretendardLines(s, width * 72 / pt) : wrapLines(s, perLine);
  const pages: Block[][] = [[]];
  let used = 0;
  for (const [label, value] of blocks) {
    let rest = value;
    while (rest) {
      const [text, tail] = measure(rest) > limit ? takeLines(rest, perLine, limit) : [rest, ''];
      const height = labelHeight + measure(text) * line;
      if (used && used + height > room) {
        pages.push([]);
        used = 0;
      }
      pages.at(-1)!.push({ label, text, height });
      used += height + 0.09;
      rest = tail;
    }
  }
  return pages;
}

// Fit a readable text column above, below or beside the actual artwork.
function textArea(art: TitleBox[], width: number, height: number) {
  const boxes = art.map(b => ({
    left: b.x / 914400, top: b.y / 914400, right: (b.x + b.cx) / 914400, bottom: (b.y + b.cy) / 914400,
  }));
  const areas = [];
  for (const x of [margin, ...boxes.map(b => b.right + 0.18)]) {
    for (const y of [0.28, ...boxes.map(b => b.bottom + 0.18)]) {
      if (x < margin || y < 0.28) continue;
      const obstacles = boxes.filter(b => b.right > x && b.bottom > y);
      const w = Math.min(width - margin, ...obstacles.filter(b => b.top < y + 2.95).map(b => b.left - 0.18)) - x;
      const h = Math.min(height - 0.28, ...obstacles.filter(b => b.left < x + w).map(b => b.top - 0.18)) - y;
      if (w >= 8.3 && h >= 2.95) areas.push({ x, y, w, h });
    }
  }
  return areas.sort((a, b) => b.w * b.h - a.w * a.h)[0];
}

type DeckInput = Omit<NewYearDeckModel, 'items'> & {
  items: (Omit<NewYearCard, 'action'> & { action: string | readonly string[] })[];
};

export async function makeNewYearPptx(input: DeckInput, opts: NewYearOptions & { family?: AnnualFont }) {
  const model = {
    ...input,
    items: input.items.map(({ action, ...item }) => ({
      ...item,
      action: typeof action === 'string' ? action : action.length < 2 ? action.join('') :
        action.map((step, i) => `${i + 1}. ${step}`).join('\n'),
    })),
  };
  if (opts.palette || opts.safe || opts.artwork) return makeCompanyDeck(model, opts);
  const pptx = new PptxGenJS();
  const title = `${opts.year}년 새해 달라지는 노동관계법령`;
  neutralDocProps(pptx, title);
  pptx.layout = 'LAYOUT_WIDE';
  const face = opts.fonts ? opts.family ?? DECK_FONT : '맑은 고딕';
  const { slides, warnings, accent, frame } = drawNewYear(pptx, model, opts, title, face, rateDelta);
  return { bytes: await writeDeck(pptx, accent, opts.fonts, opts.family, frame), slides, warnings };
}

export async function makeCompanyDeck(model: NewYearDeckModel, { year, checked, palette, safe, fonts, artwork }: NewYearOptions) {
  const c = palette ? { ...palette, chip: palette.soft, caution: defaults.caution } : defaults;
  const fontFace = fonts ? DECK_FONT : palette?.font ?? '맑은 고딕';
  const pointLine = fonts ? 17.5 : 22;
  const fieldLine = fonts ? 17.5 : 19.2;
  const fieldPt = fonts ? 14 : 13;
  const title = `${year}년 새해 달라지는 노동관계법령`;
  const checkedLine = `법제처 원문 기준 · ${checked} 확인`;
  const url = `${SITE_URL}/laws/${year}`;
  const pptx = new PptxGenJS();
  neutralDocProps(pptx, title);
  const { W, H, S: s } = pickLayout(pptx, '16:9', true);
  const inset = (emu: number) => emu / 914400 + 0.16;
  const down = safe ? Math.max(0, inset(safe.top) - 0.51) : 0;
  const up = safe ? Math.max(0, 7 - (H - inset(safe.bottom))) : 0;
  const bottom = 6.98 - up;
  const loss = down + up;
  const bodyHeight = 6.54 - 2.03 - loss;
  if (bodyHeight < 1.8) throw new Error('회사 양식의 위아래 장식이 커서 본문을 배치할 공간이 없습니다.');
  const width = W - 2 * margin;
  const right = W - margin;
  const surface = palette && c.bg !== 'FFFFFF'
    ? ([c.ink, c.sub, c.accent].every(color => contrast(color, 'FFFFFF') >= 4.5) ? 'FFFFFF' : palette.soft)
    : undefined;
  const caution = fonts || artwork ? (contrast('995600', surface ?? c.bg) >= 4.5 ? '995600' : c.accent) : c.caution;
  const bleed = 0.14;
  const solidChip = palette && contrast(c.accent, 'FFFFFF') >= 4.5;
  const slides: SlideInfo[] = [];
  const warnings = [...model.warnings];
  const base = { fontFace, margin: 0, valign: 'top' as const, color: c.ink, paraSpaceAfter: 0 };

  function page(kind: string, heading: string, area?: NewYearArea) {
    const slide = koSlide(pptx.addSlide());
    slide.background = { color: c.bg };
    const no = slides.length + 1;
    slides.push({ index: no, kind, title: heading, area });
    function text(value: string | PptxGenJS.TextProps[], x: number, y: number, w: number, h: number, fontSize: number, options: PptxGenJS.TextPropsOptions = {}) {
      const pt = fonts ? (fontSize >= 28 ? 28 : fontSize > 12 ? 14 : 12) : fontSize;
      slide.addText(value, { ...base, x, y, w, h, fontSize: pt, ...options,
        ...(fonts ? { lineSpacing: pt * 1.25, lineSpacingMultiple: undefined } : {}) });
    }
    function panel(x: number, y: number, w: number, h: number, color = surface) {
      if (color) slide.addShape(pptx.ShapeType.rect, { x, y, w, h, fill: { color }, line: { transparency: 100 } });
    }
    function line(x: number, y: number, w: number, h = 0) {
      slide.addShape(pptx.ShapeType.line, { x, y, w, h, line: { color: c.line, width: 0.75 } });
    }
    function chip(value: string, x: number, y: number, w: number) {
      const filled = solidChip && kind === 'item';
      const color = filled ? c.accent : c.chip;
      slide.addShape(pptx.ShapeType.roundRect, { x, y, w, h: 0.44, rectRadius: 0.22, fill: { color }, line: { color, transparency: 100 } });
      text(value, x, y, w, 0.44, 12, { align: 'center', valign: 'middle', bold: true, color: filled ? 'FFFFFF' : c.accent });
    }
    if (kind !== 'cover' && kind !== 'divider' && !(kind === 'closing' && artwork?.closing.length)) {
      text(twoDigits(no), right - 0.55, 0.59 + down, 0.55, 0.3, 12, { align: 'right', color: c.sub });
      if (kind === 'item') {
        text(checkedLine, right - 5.5, 0.59 + down, 4.65, 0.3, 12, { align: 'right', color: c.sub });
      } else {
        text(title, margin, 0.59 + down, width - 1, 0.3, 12, { color: c.sub });
        text(heading, margin, 1.06 + down, width, 0.62, 28, { bold: true });
        line(margin, 1.89 + down, width);
        text(kind === 'prenotice' ? '정부 입법·행정예고 공고 기준' : checkedLine, margin, 6.7 - up, width, 0.3, 12, { color: c.sub });
      }
    }
    return { slide, no, text, chip, line, panel };
  }

  function artArea(p: ReturnType<typeof page>, art: TitleBox[]) {
    const free = textArea(art, W, H);
    if (free) return free;
    // Full-bleed art needs an opaque backing instead of text directly over a photo.
    p.panel(0.36, 0.3, width + 0.48, 3.65, c.bg);
    return { x: margin, y: 0.5, w: width, h: 3.25 };
  }

  const cover = page('cover', title);
  const tight = loss > 2.1;
  const art = artwork?.cover.length ? artArea(cover, artwork.cover) : undefined;
  const cx = art?.x ?? margin, cw = art?.w ?? width;
  const coverY = art ? art.y + (art.h - 2.95) / 2 + 0.43 : tight ? 1.01 + down : Math.min(2.25 + down / 2, 3.12 - up);
  cover.text('일의무늬', cx, art ? coverY - 0.43 : 0.6 + down, 3, 0.3, 12, { bold: true });
  cover.text(art ? title : [{ text: `${year}년 새해 ` }, { text: '달라지는 노동관계법령' }], cx, coverY, cw, art ? 0.6 : tight ? 1.65 : 2, art ? 28 : tight ? 36 : 44, { bold: true, lineSpacingMultiple: 1.15 });
  cover.text(newYearDescription(year), cx, coverY + (art ? 0.7 : fonts ? 1.27 : tight ? 1.68 : 2.2), cw, art ? 0.55 : 0.46, art ? 14 : 18, { color: c.sub });
  [`핵심 ${model.items.length}건`, `그 밖 ${model.others.length}건`, `지난 하반기 ${model.recap.length}건`]
    .forEach((label, i) => cover.chip(label, cx + i * 1.76, coverY + (art ? 1.38 : fonts ? 1.98 : tight ? 2.25 : 3), i === 2 ? 2.16 : 1.62));
  cover.text(`${checkedLine} · ${new URL(url).host}/laws/${year}`, cx, art ? coverY + 2.12 : 6.7 - up, cw, 0.3, 12, { color: c.sub });

  const compact = loss > 0;
  const ratePages = Math.max(1, Math.ceil(model.rates.length / 2));
  for (let i = 0; i < ratePages; i++) {
    const p = page('rates', pagedTitle('바뀌는 숫자', i, ratePages));
    const rates = model.rates.slice(i * 2, i * 2 + 2);
    const w = width / Math.max(1, rates.length) - 0.42;
    const start = 2.08 + down;
    const continued: [string, string][] = [];
    if (rates.length === 2) p.line(W / 2, 2.23 + down, 0, 3.86 - loss);
    rates.forEach(({ label, previous, current, note }, j) => {
      const x = j === 0 ? margin : W / 2 + 0.42;
      p.panel(x - bleed, start - 0.09, w + 2 * bleed, bodyHeight);
      p.text(label, x, compact ? start : 2.35, w, compact ? 0.36 : 0.52, 14, { bold: true });
      if (previous) p.text(`${year - 1}년   ${previous}`, x, compact ? start + 0.4 : 3.04, w, 0.38, 14, { color: c.sub });
      if (current) {
        const valueY = compact ? start + 0.78 : 3.34;
        p.text(`${year}년`, x, fonts ? valueY + 0.21 : compact ? start + 1.09 : 3.65, 1.05, 0.42, 14, { bold: true });
        p.text(current, x + 1.06, valueY, w - 1.06, 0.9, 40, { bold: true, color: c.accent });
      }
      const change = rateDelta(previous, current);
      if (change) p.chip(change, compact ? x + w - 1.48 : x, compact ? start + 0.27 : 4.38, 1.48);
      const noteHeight = compact ? Math.max(0, 2.7 - loss) : 1.37;
      const perLine = capacityOf(w, 14, 1);
      const lines = Math.floor(noteHeight / 0.33);
      if (compact && wrapLines(note, perLine) > lines) {
        const [head, tail] = lines ? takeLines(note, perLine, lines) : ['', note];
        continued.push([label, tail]);
        note = head;
      }
      if (wrapLines(note, perLine) > 4 || (current && textUnits(current) > capacityOf(w - 1.06, 40, 1))) {
        warnings.push(`${p.no}장 ${label} 칸의 글이 넘칠 수 있습니다.`);
      }
      if (note || !compact) p.text(note, x, compact ? start + 1.76 : 5.17, w, noteHeight, 14, { lineSpacingMultiple: 1.25 });
    });
    if (continued.length) {
      for (const blocks of column(continued, width, 14, 24, bodyHeight, 0.4)) {
        const next = page('rates', '바뀌는 숫자 (이어서)');
        let y = 2.03 + down;
        for (const { label, text, height } of blocks) {
          next.text(label, margin, y, width, 0.4, 14, { bold: true });
          next.text(text, margin, y + 0.4, width, height - 0.4, 14, { lineSpacing: 24 });
          y += height + 0.09;
        }
      }
    }
  }

  // The shared deadline timeline groups by day and adds weekdays. Here a column spans a month.
  const months = new Map<string, NewYearCard[]>();
  for (const item of model.items) {
    const month = item.date.slice(4, 6);
    if (!months.has(month)) months.set(month, []);
    months.get(month)!.push(item);
  }
  const stepY = fonts ? 0.94 : 1.02;
  const perColumn = Math.min(4, Math.floor((4.16 - loss) / stepY));
  const columns = [...months].sort(([a], [b]) => a.localeCompare(b)).flatMap(([month, cards]) =>
    Array.from({ length: Math.ceil(cards.length / perColumn) }, (_, i) => ({
      month, cards: cards.slice(i * perColumn, (i + 1) * perColumn),
    })));
  const overviewPages = Math.max(1, Math.ceil(columns.length / 3));
  for (let i = 0; i < overviewPages; i++) {
    const p = page('overview', pagedTitle('한눈에 보기', i, overviewPages));
    const perPage = fonts ? Math.ceil(columns.length / overviewPages) : 3;
    const cols = columns.slice(i * perPage, (i + 1) * perPage);
    const step = (width + 0.32) / cols.length;
    if (!cols.length) p.text('해당하는 개정이 없습니다.', margin, 2.1 + down, width, 0.4, 14);
    cols.forEach(({ month, cards }, j) => {
      const x = margin + j * step;
      const w = step - 0.32;
      if (cols[j - 1]?.month !== month) {
        const span = cols.slice(j).filter(col => col.month === month).length;
        p.text(`${Number(month)}월`, x, 1.99 + down, w, 0.36, 14, { color: c.accent, bold: true });
        p.line(x, 2.42 + down, step * span - 0.32);
      }
      cards.forEach((item, k) => {
        const y = 2.54 + down + k * stepY;
        p.panel(x - 0.09, y - 0.04, w + 0.18, stepY - 0.06);
        p.text(NEW_YEAR_AREA_LABEL[item.area], x, y, w, 0.25, 12, { color: c.sub });
        p.text([
          { text: `${fmtDate(item.date)} · `, options: { color: c.accent, fontSize: 12, bold: true } },
          { text: item.title, options: { bold: true } },
        ], x, y + 0.25, w, 0.75, 14, { lineSpacing: 17.5 });
      });
    });
  }

  function card(item: NewYearCard) {
    const sources = item.events.flatMap(e => {
      const [law, source] = citation(e.law, e.promulgations[0], e.date, e.lawKind).split('\n');
      const link = lawGoUrl(e.promulgations[0]?.mst ?? null, e.date);
      return [law, source].map((text, i) => ({
        text, link: i ? link : null, h: wrapLines(text, capacityOf(width, 12, 1)) * 0.23,
      }));
    });
    sources.unshift({ text: '근거 조문: ' + item.basisText, link: null, h: 0.23 });
    const sourceTop = bottom - sources.reduce((sum, row) => sum + row.h, 0);
    // Balance long titles across two lines instead of orphaning the last verb.
    const titleWidth = fonts ? width : textUnits(item.title) > width * 72 / 28 + 2 ? width * 0.76 : width;
    const titleLines = fonts ? pretendardLines(item.title, width * 72 / 28) : wrapLines(item.title, Math.floor(titleWidth * 72 / 28) + 1);
    const top = 2.09 + down + (titleLines - 1) * 0.49;
    const room = sourceTop - top - 0.14;
    const pointWidth = splitX - pointX - 0.17;
    const fieldWidth = right - fieldX;
    const fields: [string, string][] = [['해당', item.who], ['할 일', item.action]];
    if (item.pending) fields.push(['하위법령 확정 전', item.pending]);
    if (item.terms?.length) fields.push(['낱말 풀이', termsLine(item.terms)]);
    const points = column(item.points.map((text, i) => [twoDigits(i + 1), text]), pointWidth, 14, pointLine, room, 0, !!fonts);
    const details = column(fields, fieldWidth, fieldPt, fieldLine, room, 0.25, !!fonts);
    const count = Math.max(points.length, details.length);
    if (count > 1) warnings.push(`${slides.length + 1}장 본문이 한 장을 넘어 이어서 싣습니다.`);
    for (let i = 0; i < count; i++) {
      const p = page('item', item.title, item.area);
      p.chip(`${fmtDate(item.date)} 시행`, margin, 0.51 + down, 2.13);
      p.text(pagedTitle(NEW_YEAR_AREA_LABEL[item.area], i, count), margin + 2.35, 0.59 + down, 4, 0.34, 12, { color: c.sub });
      p.text(item.title, margin, 1.06 + down, titleWidth, top - down - 1.26, 28, { bold: true, lineSpacing: 35 });
      p.line(margin, top - 0.2, width);
      const single = safe && i > 0 && (!points[i] || !details[i]);
      if (surface && !single) {
        p.panel(margin - bleed, top - 0.09, splitX - margin + bleed / 2, room + 0.17);
        p.panel(splitX + bleed / 2, top - 0.09, right - splitX + bleed / 2, room + 0.17);
      } else if (single) p.panel(margin - bleed, top - 0.09, width + 2 * bleed, room + 0.17);
      else p.line(splitX, top, 0, room);
      let y = top;
      const left = points[i] ?? [];
      const gap = blockGap(left, room, fonts ? 0.16 : 0.44);
      for (const { label, text, height } of left) {
        p.text(label, margin, y, 0.45, 0.33, 14, { color: c.accent, bold: true, lineSpacing: pointLine });
        p.text(text, pointX, y, single ? right - pointX : pointWidth, height, 14, { lineSpacing: pointLine });
        y += height + gap;
      }
      y = top;
      const entries = details[i] ?? [];
      const x = single ? margin : fieldX;
      const w = single ? width : fieldWidth;
      const spacing = blockGap(entries, room, 0.25);
      for (const { label, text, height } of entries) {
        if (label === '낱말 풀이') {
          const words = new Set(item.terms?.map(([word]) => word));
          const runs = text.split(/(낱말 풀이: | · | — )/).filter(Boolean).map(part => ({
            text: part, options: part === '낱말 풀이: ' ? { bold: true, color: c.accent, fontSize: 12 } : { bold: words.has(part) },
          }));
          p.text(runs, x, y, w, height, 13, { lineSpacing: fieldLine });
        } else {
          p.text(label, x, y, w, 0.25, 12, { color: label === '하위법령 확정 전' ? caution : c.accent, bold: true });
          p.text(text, x, y + 0.25, w, height - 0.25, 13, { lineSpacing: fieldLine });
        }
        y += height + spacing;
      }
      y = sourceTop;
      for (const { text, link, h } of sources) {
        p.text(text, margin, y, width, h, 12, { color: c.sub, ...(link ? { hyperlink: { url: link } } : {}) });
        y += h;
      }
    }
  }

  // getDeckDesign returns a private copy; keep the other decks' quiet preset untouched.
  const d = getDeckDesign('quiet');
  d.head.left = margin / s.k;
  d.head.right = right / s.k;
  Object.assign(d.tokens.colors, { ink: c.ink, ink2: c.sub, rule: c.line, line: c.line, bg: c.bg });
  Object.assign(d.tokens.type, { body: 28, meta: 24 });
  if (fonts) d.tokens.type.table = 24;
  const box = { left: margin, right, top: 2.03 + down, bottom: 6.54 - up, titleShrunk: false, titleFits: true };

  // The caution stays on the slide itself, because a copied slide loses the page around it.
  function guidePages(kind: 'guide' | 'prenotice', { id, title, lead, head, ratio, rows, note }: NewYearGuide) {
    const notes: string[] = [];
    const top = box.top + 0.36;
    const foot = note ? 0.36 : 0;
    const area = { ...box, top, bottom: box.bottom - foot };
    const roomPx = (area.bottom - area.top) / s.k;
    const spec = { code: id, dense: true, cols: head.map((caption, i) => ({ key: 'c' + i, caption, ratio: ratio[i] })) };
    const list = rows.map((row, i) => ({ id: id + i, cells: row.map((text, j) => ({ text, bold: !j })) }));
    // Spread the rows evenly when they need another slide, instead of leaving one behind.
    const count = planListPages({ d, s }, id, spec, list, roomPx, list.length, []).pages.length;
    const pages = listPages({
      kit: { pptx, d, s, fontFace }, code: id, cap: Math.ceil(list.length / count), roomPx, spec, rows: list,
      emptyText: '해당하는 내용이 없습니다.', warnings: notes, overflow: [],
      newPage: (i, total) => {
        const p = page(kind, pagedTitle(title, i, total));
        p.panel(margin - bleed, box.top - 0.07, width + 2 * bleed, bodyHeight + 0.14);
        p.text(lead, margin, box.top, width, 0.3, 14, { bold: true, color: kind === 'prenotice' ? caution : c.accent });
        if (note) p.text(note, margin, box.bottom - 0.27, width, 0.27, 12, { color: kind === 'prenotice' ? caution : c.sub });
        return { ...p, box: area };
      },
    });
    for (const warning of notes) warnings.push(`${pages[0].no}~${pages.at(-1)!.no}장 ${warning}`);
  }
  deckGuides(model).forEach(guide => guidePages('guide', guide));

  let chapter = 0;
  for (const area of Object.keys(NEW_YEAR_AREA_LABEL) as NewYearArea[]) {
    const cards = model.items.filter(item => item.area === area);
    if (!cards.length) continue;
    const label = NEW_YEAR_AREA_LABEL[area];
    const p = page('divider', label, area);
    const shift = Math.min(1.45 - up, Math.max(down - 0.75, (down - up) / 2));
    const numberY = fonts ? 2.67 + shift : tight ? 0.51 + down : 1.26 + shift;
    p.text(twoDigits(++chapter), margin, numberY, width, fonts ? 0.58 : tight ? 1.82 : 2.38, tight ? 86 : 116, { bold: true, color: c.accent });
    if (fonts) p.line(margin, 3.35 + shift, width);
    p.text(label, margin, (fonts ? 3.55 : 3.83) + shift, width, 0.96, 44, { bold: true });
    p.text(`${cards.length}건`, margin, (fonts ? 4.3 : 5.04) + shift, width, 0.51, 18, { color: c.sub });
    cards.forEach(card);
  }

  for (const [kind, heading] of [['others', '그 밖의 개정'], ['recap', '지난 하반기 다시 보기']] as const) {
    const notes: string[] = [];
    const rowCount = model[kind].length;
    const pageCount = Math.max(1, Math.ceil(rowCount / 7));
    const pages = listPages({
      kit: { pptx, d, s, fontFace }, code: kind, cap: Math.max(1, Math.ceil(rowCount / pageCount)), roomPx: (box.bottom - box.top) / s.k,
      spec: { code: kind, dense: true, cols: [
        { key: 'date', caption: '시행일', ratio: 14, keep: true },
        { key: 'law', caption: '법령', ratio: 28 },
        { key: 'headline', caption: '한 줄 제목', ratio: 58 },
      ] },
      rows: model[kind].map(e => ({ id: e.id, cells: [{ text: fmtDate(e.date) }, { text: e.law, bold: true }, { text: e.headline }] })),
      emptyText: '해당하는 개정이 없습니다.', warnings: notes, overflow: [],
      newPage: (i, total) => {
        const p = page(kind, pagedTitle(heading, i, total));
        p.panel(margin - bleed, box.top - 0.07, width + 2 * bleed, bodyHeight + 0.14);
        return { ...p, box };
      },
    });
    for (const note of notes) warnings.push(`${pages[0].no}~${pages.at(-1)!.no}장 ${note}`);
  }

  if (model.prenotices) guidePages('prenotice', model.prenotices);

  const closingTitle = '이 페이지에 싣지 않은 것';
  if (artwork?.closing.length) {
    const closing = page('closing', closingTitle);
    const { x, y, w, h } = artArea(closing, artwork.closing);
    const lines = newYearEdition(year)?.notIncluded ?? [];
    const rows = column(lines.map(line => ['', line]), w - 0.4, 12, 15, h - 1.13);
    if (rows.length > 1) throw new Error('끝장 그림과 안내문을 함께 배치할 공간이 없습니다.');
    closing.text(closingTitle, x, y, w, 0.54, 28, { bold: true });
    let top = y + 0.65;
    for (const row of rows[0]) {
      closing.text(row.text, x, top, w, row.height, 12, { bullet: true, lineSpacing: 15 });
      top += row.height + 0.09;
    }
    closing.text('법적 효력은 관보와 국가법령정보센터 원문을 따릅니다.', x, y + h - 0.34, w - 3.6, 0.34, 12, { bold: true });
    closing.text(url, x + w - 3.6, y + h - 0.34, 3.6, 0.34, 12, { hyperlink: { url }, color: c.accent, align: 'right' });
    return { bytes: await writeDeck(pptx, c.accent, fonts), slides, warnings };
  }
  let closing = page('closing', closingTitle);
  let y = 2.17 + down;
  for (const line of newYearEdition(year)?.notIncluded ?? []) {
    const h = fonts ? pretendardLines(line, (width - 0.4) * 72 / 14) * 17.5 / 72 : wrapLines(line, capacityOf(width - 0.4, 14, 1)) * 0.33;
    if (loss && y + h > 5.3 - up && y > 2.17 + down) {
      closing = page('closing', closingTitle + ' (이어서)');
      y = 2.17 + down;
    }
    closing.text(line, margin, y, width, h, 14, { bullet: true, lineSpacingMultiple: 1.25 });
    y += h + 0.22;
  }
  if (loss && y > 5.3 - up) closing = page('closing', closingTitle + ' (이어서)');
  if (!loss && y > 5.13) warnings.push(`${closing.no}장 맺음 글이 넘칠 수 있습니다.`);
  closing.text('법적 효력은 관보와 국가법령정보센터 원문을 따릅니다.', margin, 5.3 - up, width, 0.44, 14, { bold: true });
  closing.text(url, margin, 5.88 - up, width, 0.44, 14, { hyperlink: { url }, color: c.accent });

  return { bytes: await writeDeck(pptx, c.accent, fonts), slides, warnings };
}
