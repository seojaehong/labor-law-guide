import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { NEW_YEAR_AREA_LABEL, newYearEdition, type NewYearArea } from '@/content/laws-newyear';
import { SITE_URL } from '@/lib/constants';
import { citation, fmtDate, lawGoUrl } from '@/lib/laws/format';
import { newYearDescription, termsLine, type NewYearCard, type NewYearModel } from '@/lib/laws/newyear';
import { neutralDocProps } from './deck-common';
import { getDeckDesign, type DesignId } from './design';
import { wrapLines } from './design/b3-geometry';
import { listPages, pagedTitle, pickLayout } from './design/deck';
import { koSlide } from './design/lang';
import { takeLines } from './design/lists';
import { capacityOf, textUnits } from './text-units';
import type { DeckPalette } from './template';

// Both buildNewYear() and the smaller, serializable page props satisfy this contract.
type EventRow = Pick<NewYearModel['others'][number], 'id' | 'date' | 'law' | 'headline'>;
export type NewYearDeckModel = Pick<NewYearModel, 'rates' | 'warnings'> & {
  items: NewYearCard[];
  others: EventRow[];
  recap: EventRow[];
};
export type NewYearOptions = {
  year: number; checked: string; today?: string; design?: DesignId;
  palette?: DeckPalette;
  /** Reserved height at each edge, in EMU, before the breathing space. */
  safe?: { top: number; bottom: number };
};
type SlideInfo = { index: number; kind: string; title: string; area?: NewYearArea };

const defaults = {
  bg: 'FFFFFF', ink: '1F2320', sub: '5F665F', line: 'DEDED6',
  chip: 'F4F4EF', accent: '285E77', caution: 'B26B00',
};
const margin = 0.6;
// Fixed leading in points, including the Korean font's built-in line metrics.
const pointLine = 22;
const fieldLine = 19.2;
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

// PptxGenJS stamps core.xml and JSZip stamps every entry, including directories.
async function writeDeck(pptx: PptxGenJS, accent: string): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(await pptx.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
  const path = 'docProps/core.xml';
  const core = await zip.file(path)!.async('string');
  const stamp = '2000-01-01T00:00:00Z';
  zip.file(path, core.replace(/(<dcterms:(?:created|modified)\b[^>]*>)[^<]*/g, `$1${stamp}`));
  // PowerPoint can substitute the theme color for followed and unvisited links.
  const themePath = 'ppt/theme/theme1.xml';
  const theme = await zip.file(themePath)!.async('string');
  zip.file(themePath, theme.replace(/(<a:(?:accent[1-6]|hlink|folHlink)><a:srgbClr val=")\w{6}/g,
    (_, prefix: string) => prefix + accent));
  // PptxGenJS turns newlines into paragraphs. Keep the title and glossary as
  // single rich paragraphs, with formatted soft breaks after their lead runs.
  for (const entry of zip.file(/^ppt\/slides\/slide\d+\.xml$/)) {
    const xml = await entry.async('string');
    const formatted = xml.replace(/(?:새해 |낱말 풀이: )<\/a:t><\/a:r>/g,
      match => match + '<a:br><a:rPr lang="ko-KR"/></a:br>');
    if (formatted !== xml) zip.file(entry.name, formatted);
  }
  zip.forEach((_, entry) => { entry.date = new Date(stamp); });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

type Block = { label: string; text: string; height: number };
function blockGap(blocks: Block[], room: number, max: number) {
  const used = blocks.reduce((sum, block) => sum + block.height, 0);
  return Math.min(max, (room - used) / Math.max(1, blocks.length - 1));
}

function column(blocks: [string, string][], width: number, pt: number, linePt: number, room: number, labelHeight = 0) {
  const perLine = Math.max(1, Math.floor(width * 72 / pt));
  const line = linePt / 72;
  const limit = Math.floor((room - labelHeight) / line);
  if (limit < 1) throw new Error('제목과 근거가 길어 본문을 배치할 공간이 없습니다.');
  const pages: Block[][] = [[]];
  let used = 0;
  for (const [label, value] of blocks) {
    let rest = value;
    while (rest) {
      const [text, tail] = wrapLines(rest, perLine) > limit ? takeLines(rest, perLine, limit) : [rest, ''];
      const height = labelHeight + wrapLines(text, perLine) * line;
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

export async function makeNewYearPptx(model: NewYearDeckModel, { year, checked, palette, safe }: NewYearOptions) {
  const c = palette ? { ...palette, chip: palette.soft, caution: defaults.caution } : defaults;
  const fontFace = palette?.font ?? '맑은 고딕';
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
  const slides: SlideInfo[] = [];
  const warnings = [...model.warnings];
  const base = { fontFace, margin: 0, valign: 'top' as const, color: c.ink, paraSpaceAfter: 0 };

  function page(kind: string, heading: string, area?: NewYearArea) {
    const slide = koSlide(pptx.addSlide());
    slide.background = { color: c.bg };
    const no = slides.length + 1;
    slides.push({ index: no, kind, title: heading, area });
    function text(value: string | PptxGenJS.TextProps[], x: number, y: number, w: number, h: number, fontSize: number, options: PptxGenJS.TextPropsOptions = {}) {
      slide.addText(value, { ...base, x, y, w, h, fontSize, ...options });
    }
    function line(x: number, y: number, w: number, h = 0) {
      slide.addShape(pptx.ShapeType.line, { x, y, w, h, line: { color: c.line, width: 0.75 } });
    }
    function chip(value: string, x: number, y: number, w: number) {
      slide.addShape(pptx.ShapeType.roundRect, { x, y, w, h: 0.44, rectRadius: 0.22, fill: { color: c.chip }, line: { color: c.chip, transparency: 100 } });
      text(value, x, y, w, 0.44, 12, { align: 'center', valign: 'middle', bold: true, color: c.accent });
    }
    if (kind !== 'cover' && kind !== 'divider') {
      text(twoDigits(no), right - 0.55, 0.59 + down, 0.55, 0.3, 12, { align: 'right', color: c.sub });
      if (kind === 'item') {
        text(checkedLine, right - 5.5, 0.59 + down, 4.65, 0.3, 12, { align: 'right', color: c.sub });
      } else {
        text(title, margin, 0.59 + down, width - 1, 0.3, 12, { color: c.sub });
        text(heading, margin, 1.06 + down, width, 0.62, 28, { bold: true });
        line(margin, 1.89 + down, width);
        text(checkedLine, margin, 6.7 - up, width, 0.3, 12, { color: c.sub });
      }
    }
    return { slide, no, text, chip, line };
  }

  const cover = page('cover', title);
  const tight = loss > 2.1;
  const coverY = tight ? 1.01 + down : Math.min(2.25 + down / 2, 3.12 - up);
  cover.text('일의무늬', margin, 0.6 + down, 3, 0.3, 12, { bold: true });
  cover.text([{ text: `${year}년 새해 ` }, { text: '달라지는 노동관계법령' }], margin, coverY, width, tight ? 1.65 : 2, tight ? 36 : 44, { bold: true, lineSpacingMultiple: 1.15 });
  cover.text(newYearDescription(year), margin, coverY + (tight ? 1.68 : 2.2), width, 0.46, 18, { color: c.sub });
  [`핵심 ${model.items.length}건`, `그 밖 ${model.others.length}건`, `지난 하반기 ${model.recap.length}건`]
    .forEach((label, i) => cover.chip(label, margin + i * 1.76, coverY + (tight ? 2.25 : 3), i === 2 ? 2.16 : 1.62));
  cover.text(`${checkedLine} · ${new URL(url).host}/laws/${year}`, margin, 6.7 - up, width, 0.3, 12, { color: c.sub });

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
      p.text(label, x, compact ? start : 2.35, w, compact ? 0.36 : 0.52, 14, { bold: true });
      if (previous) p.text(`${year - 1}년   ${previous}`, x, compact ? start + 0.4 : 3.04, w, 0.38, 14, { color: c.sub });
      if (current) {
        p.text(`${year}년`, x, compact ? start + 1.09 : 3.65, 1.05, 0.42, 14, { bold: true });
        p.text(current, x + 1.06, compact ? start + 0.78 : 3.34, w - 1.06, 0.9, 40, { bold: true, color: c.accent });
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
  const perColumn = Math.min(4, Math.floor((4.16 - loss) / 1.02));
  const columns = [...months].sort(([a], [b]) => a.localeCompare(b)).flatMap(([month, cards]) =>
    Array.from({ length: Math.ceil(cards.length / perColumn) }, (_, i) => ({
      month, cards: cards.slice(i * perColumn, (i + 1) * perColumn),
    })));
  const overviewPages = Math.max(1, Math.ceil(columns.length / 3));
  for (let i = 0; i < overviewPages; i++) {
    const p = page('overview', pagedTitle('한눈에 보기', i, overviewPages));
    const cols = columns.slice(i * 3, i * 3 + 3);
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
        const y = 2.54 + down + k * 1.02;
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
    const sourceTop = bottom - sources.reduce((sum, row) => sum + row.h, 0);
    // Balance long titles across two lines instead of orphaning the last verb.
    const titleWidth = textUnits(item.title) > width * 72 / 28 + 2 ? width * 0.76 : width;
    const titleLines = wrapLines(item.title, Math.floor(titleWidth * 72 / 28) + 1);
    const top = 2.09 + down + (titleLines - 1) * 0.49;
    const room = sourceTop - top - 0.14;
    const pointWidth = splitX - pointX - 0.17;
    const fieldWidth = right - fieldX;
    const fields: [string, string][] = [['해당', item.who], ['할 일', item.action]];
    if (item.pending) fields.push(['하위법령 확정 전', item.pending]);
    if (item.terms?.length) fields.push(['낱말 풀이', termsLine(item.terms)]);
    const points = column(item.points.map((text, i) => [twoDigits(i + 1), text]), pointWidth, 14, pointLine, room);
    const details = column(fields, fieldWidth, 13, fieldLine, room, 0.25);
    const count = Math.max(points.length, details.length);
    if (count > 1) warnings.push(`${slides.length + 1}장 본문이 한 장을 넘어 이어서 싣습니다.`);
    for (let i = 0; i < count; i++) {
      const p = page('item', item.title, item.area);
      p.chip(`${fmtDate(item.date)} 시행`, margin, 0.51 + down, 2.13);
      p.text(pagedTitle(NEW_YEAR_AREA_LABEL[item.area], i, count), margin + 2.35, 0.59 + down, 4, 0.34, 12, { color: c.sub });
      p.text(item.title, margin, 1.06 + down, titleWidth, top - down - 1.26, 28, { bold: true, lineSpacing: 35 });
      p.line(margin, top - 0.2, width);
      const single = safe && i > 0 && (!points[i] || !details[i]);
      if (!single) p.line(splitX, top, 0, room);
      let y = top;
      const left = points[i] ?? [];
      const gap = blockGap(left, room, 0.44);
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
          p.text(label, x, y, w, 0.25, 12, { color: label === '하위법령 확정 전' ? c.caution : c.accent, bold: true });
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

  let chapter = 0;
  for (const area of Object.keys(NEW_YEAR_AREA_LABEL) as NewYearArea[]) {
    const cards = model.items.filter(item => item.area === area);
    if (!cards.length) continue;
    const label = NEW_YEAR_AREA_LABEL[area];
    const p = page('divider', label, area);
    const shift = Math.min(1.45 - up, Math.max(down - 0.75, (down - up) / 2));
    const numberY = tight ? 0.51 + down : 1.26 + shift;
    p.text(twoDigits(++chapter), margin, numberY, width, tight ? 1.82 : 2.38, tight ? 86 : 116, { bold: true, color: c.accent });
    p.text(label, margin, 3.83 + shift, width, 0.96, 44, { bold: true });
    p.text(`${cards.length}건`, margin, 5.04 + shift, width, 0.51, 18, { color: c.sub });
    cards.forEach(card);
  }

  // getDeckDesign returns a private copy; keep the other decks' quiet preset untouched.
  const d = getDeckDesign('quiet');
  d.head.left = margin / s.k;
  d.head.right = right / s.k;
  Object.assign(d.tokens.colors, { ink: c.ink, ink2: c.sub, rule: c.line, line: c.line, bg: c.bg });
  Object.assign(d.tokens.type, { body: 28, meta: 24 });
  const box = { left: margin, right, top: 2.03 + down, bottom: 6.54 - up, titleShrunk: false, titleFits: true };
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
      newPage: (i, total) => ({ ...page(kind, pagedTitle(heading, i, total)), box }),
    });
    for (const note of notes) warnings.push(`${pages[0].no}~${pages.at(-1)!.no}장 ${note}`);
  }

  const closingTitle = '이 페이지에 싣지 않은 것';
  let closing = page('closing', closingTitle);
  let y = 2.17 + down;
  for (const line of newYearEdition(year)?.notIncluded ?? []) {
    const h = wrapLines(line, capacityOf(width - 0.4, 14, 1)) * 0.33;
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

  return { bytes: await writeDeck(pptx, c.accent), slides, warnings };
}
