import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { NEW_YEAR_AREA_LABEL, newYearEdition } from '../../../content/laws-newyear';
import { rateOn } from '../../../content/rates';
import { SITE_URL } from '../../constants';
import { citation, fmtDate, lawGoUrl } from '../../laws/format';
import { wrapLines } from './design/b3-geometry';
import { takeLines } from './design/lists';
import { DECK_FONT, deckGuides, embedFonts, rateDelta, type NewYearDeckModel, type NewYearOptions } from './newyear';
import { textUnits } from './text-units';
import { assemble, type ClonePage } from './template/clone';
import { child, validateXml } from './template/package';
import { framePalette } from './template/palette';
import { slideDesign, type Source } from './template/read';
import { frameObstacles, inferFrames, type FrameChoice, type PhraseChoices, type SlotText } from './template/roles';

type Row = { label: string; value: string; link?: string; size?: number };
const number = (i: number) => String(i + 1).padStart(2, '0');
const emu = 12700;

export type TemplateDeckOptions = Omit<NewYearOptions, 'palette' | 'safe' | 'artwork' | 'style'> & {
  loadFonts?: () => Promise<NewYearOptions['fonts']>;
};

export async function cloneAnnualDeck(source: Source, model: NewYearDeckModel, opts: TemplateDeckOptions,
  choice?: FrameChoice, phrases?: PhraseChoices) {
  const { year, checked } = opts;
  const { body, cover, closing, title, safe, band, repeated, phrases: labels } = inferFrames(source, choice, phrases);
  const { info, font, themePath, needsPanel } = slideDesign(source, body.slide, body.keep);
  const palette = framePalette(info, repeated);
  const fonts = !font || font === DECK_FONT ? opts.fonts ?? await opts.loadFonts?.() : undefined;
  const fontFace = fonts ? DECK_FONT : font && font !== DECK_FONT ? font : '맑은 고딕';
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'Company', width: info.size.cx / 914400, height: info.size.cy / 914400 });
  pptx.layout = 'Company';
  const pages: ClonePage[] = [];
  const warnings = [...model.warnings, ...info.notes];
  const url = SITE_URL + '/laws/' + year;
  const meta = '법제처 원문 기준 · ' + checked + ' 확인';
  const count = '핵심 개정 ' + model.items.length + '건';
  const hasSubtitle = [...cover.slots.values()].includes('subtitle');
  pages.push({ frame: cover, text: { title: '새해 달라지는\n노동관계법령', subtitle: meta },
    bookend: { year: String(year), subtitle: hasSubtitle ? '' : meta } });
  pptx.addSlide();

  // All flow calculations are in points. Only the PptxGenJS boundary uses inches.
  const left = safe.x / emu, top = safe.y / emu, width = safe.cx / emu, height = safe.cy / emu;
  function addBodySlide() {
    const page = pptx.addSlide();
    if (needsPanel) page.addShape('rect', {
      x: left / 72, y: top / 72, w: width / 72, h: height / 72, objectName: 'Body background',
      fill: { color: info.background }, line: { transparency: 100 },
    });
    return page;
  }
  const compact = info.size.cx / info.size.cy < 1.7 || width < 800 || height < 330;
  const bodyPt = compact ? 12 : 14;
  const labelWidth = Math.min(160, width * 0.23);
  const labelPt = 12;
  const valueWidth = width - labelWidth - 26;
  const capacity = (w: number, pt: number) => Math.max(1, Math.floor(w / (pt * 1.06)));
  const accent = palette.base;
  // A left-aligned, unpainted heading can use the clear part of its row without moving the source box.
  const paragraph = child(child(title.node, 'txBody'), 'p');
  const extend = child(paragraph, 'pPr')?.attrs.algn === 'l' && child(child(title.node, 'spPr'), 'noFill');
  const titleRight = extend ? frameObstacles(source, body).reduce((right, b) =>
    b.x >= title.x + title.cx && b.y < title.y + title.cy && b.y + b.cy > title.y ? Math.min(right, b.x) : right,
    info.size.cx - title.x) : title.x + title.cx;
  function bodyPage(text: SlotText & { title: string }) {
    // Fit the complete heading, including the actual continuation suffix, in the original slot.
    const singleLine = !!extend && titleRight > title.x + title.cx && (band !== undefined || title.cx < info.size.cx * 0.4);
    const available = singleLine ? titleRight - title.x : title.cx;
    const maxPt = Math.floor((available / emu - 16) / (textUnits(text.title) * 1.04) * 10) / 10;
    const titleWidth = singleLine && title.cx < info.size.cx * 0.4 ? available : undefined;
    pages.push({ frame: body, text, singleLine, titleWidth, titlePt: maxPt < title.pt ? Math.max(12, maxPt) : undefined });
  }
  function section(heading: string, subtitle: string, rows: Row[], marker: string, category = '', basis = '') {
    if (basis && wrapLines(basis, capacity(width, 12)) > 1) {
      rows.push({ label: '근거', value: basis });
      basis = '';
    }
    const room = height - 4 - (basis ? 20 : 0);
    if (!rows.length) return;
    if (!band) rows.unshift({ label: '구분', value: subtitle });
    type Line = Row & { h: number; size: number };
    const parts: Line[][] = [[]];
    let used = 0;
    for (const row of rows) {
      const size = Math.min(bodyPt, row.size ?? bodyPt);
      const line = size * 1.46;
      const cols = capacity(valueWidth, size);
      const maxLines = Math.floor((room - 12) / line);
      if (maxLines < 1) throw new Error('안전 영역에 본문 한 줄을 넣을 수 없습니다.');
      let rest = row.value;
      while (rest) {
        const [value, tail] = wrapLines(rest, cols) > maxLines ? takeLines(rest, cols, maxLines) : [rest, ''];
        const label = rest === row.value ? row.label : '이어서';
        const h = Math.ceil(Math.max(wrapLines(value, cols) * line,
          wrapLines(label, capacity(labelWidth - 16, labelPt)) * labelPt * 1.46) + 12);
        if (h > room || tail === rest) throw new Error('안전 영역 안에서 본문을 나눌 수 없습니다.');
        if (used + h > room) {
          parts.push([]);
          used = 0;
        }
        parts.at(-1)!.push({ ...row, label, size, value, h });
        used += h;
        rest = tail;
      }
    }

    // Balance adjacent pages without breaking a row or changing its order.
    const sum = (lines: Line[]) => lines.reduce((total, r) => total + r.h, 0);
    for (let i = parts.length - 1; i > 0; i--) {
      const prev = parts[i - 1], next = parts[i];
      while (prev.length > 1 && sum(next) + prev.at(-1)!.h <= room &&
        sum(prev) - prev.at(-1)!.h >= sum(next)) next.unshift(prev.pop()!);
    }
    parts.forEach((lines, i) => {
      const page = addBodySlide();
      const suffix = parts.length > 1 ? ` (${i + 1}/${parts.length})` : '';
      bodyPage({ title: heading + suffix, band: subtitle, header: category || year + '년 노동관계법령',
        marker, page: String(pages.length + 1) });
      const extra = Math.min(38, (room - sum(lines)) / lines.length);
      let y = top;
      function rule(weight: number, color: string) {
        page.addShape('line', { x: left / 72, y: y / 72, w: width / 72, h: 0, line: { color, width: weight } });
      }
      y++;
      const firstY = y;
      for (const { value, label, h, size, link } of lines) {
        const rowH = h + extra;
        page.addShape('rect', { x: left / 72, y: y / 72, w: labelWidth / 72, h: rowH / 72,
          fill: { color: palette.soft }, line: { transparency: 100 } });
        rule(y === firstY ? 2 : 0.55, y === firstY ? accent : palette.line);
        const base = { y: y / 72, h: rowH / 72, fontFace, margin: 0, lang: 'ko-KR',
          valign: 'middle' as const, paraSpaceAfter: 0, paraSpaceBefore: 0, wrap: true };
        page.addText(label, { ...base, x: (left + 8) / 72, w: (labelWidth - 16) / 72,
          fontSize: labelPt, bold: true, color: palette.accent, align: 'center' });
        page.addText(value, { ...base, x: (left + labelWidth + 16) / 72, w: valueWidth / 72,
          fontSize: size, bold: size > 16, color: link || size > 16 ? palette.accent : palette.ink,
          ...(link ? { hyperlink: { url: link } } : {}) });
        y += rowH;
      }
      rule(0.55, palette.line);
      if (basis) page.addText(basis, {
        x: left / 72, y: (top + room + 3) / 72, w: width / 72, h: 20 / 72,
        fontFace, fontSize: 12, color: palette.accent, margin: 0, lang: 'ko-KR',
      });
    });
  }

  // Positions are fractions of the usable rectangle, including on smaller wide templates.
  type Rect = [x: number, y: number, w: number, h: number];
  const scale = Math.min(width / 864, height / 370);
  const minSize = 12 / scale;
  const { dark, soft, line, ink, base, accent: deep } = palette;
  const white = 'FFFFFF';
  const position = ([x, y, w, h]: Rect) => ({
    x: (left + width * x) / 72, y: (top + height * y) / 72, w: width * w / 72, h: height * h / 72,
  });
  function fit(value: string, w: number, h: number, max: number) {
    for (let size = Math.max(minSize, max); ; size = Math.max(minSize, size - 0.5)) {
      const pt = size * scale;
      if (wrapLines(value, capacity(width * w, pt)) * pt * 1.45 <= height * h) return size;
      if (size === minSize) break;
    }
    return 0;
  }
  function canvas(heading: string, subtitle: string, marker: string, category = '') {
    const page = addBodySlide();
    const header = category || year + '년 노동관계법령';
    const label = category && ![...body.slots.values()].includes('header') ? category + '   ·   ' : '';
    const details = label + subtitle;
    const extra = category && !band ? details : '';
    const inset = extra ? 0.12 : 0;
    const place = ([x, y, w, h]: Rect) => position([x, inset + y * (1 - inset), w, h * (1 - inset)]);
    bodyPage({ title: heading, header, marker, page: String(pages.length + 1), band: details });
    function box(rect: Rect, color: string, name: string) {
      page.addShape('rect', { ...place(rect), objectName: name, fill: { color }, line: { transparency: 100 } });
    }
    function text(value: string, rect: Rect, max: number, color = ink, bold = false,
      align: 'left' | 'center' | 'right' = 'left', link?: string, caption = false) {
      if (!value) return;
      const pos = caption ? position(rect) : place(rect);
      const size = fit(value, rect[2], pos.h * 72 / height, max);
      if (!size) throw new Error(heading + ' 본문 칸의 공간이 부족합니다.');
      page.addText(value, { ...pos, fontFace, fontSize: size * scale, color, bold, align,
        margin: [0, align === 'left' ? 4 * scale : 0, 0, 0], lang: 'ko-KR', valign: 'middle',
        wrap: true, paraSpaceAfter: 0, paraSpaceBefore: 0,
        ...(link ? { hyperlink: { url: link } } : {}) });
    }
    if (extra) text(extra, [0, 0, 1, inset], 15, deep, true, 'left', undefined, true);
    return { page, box, text };
  }

  const rateColumns = compact ? 1 : 2;
  for (let start = 0; start < model.rates.length; start += rateColumns) {
    const rates = model.rates.slice(start, start + rateColumns);
    const noteWidth = rates.length === 1 ? 0.948 : 0.438;
    if (rates.some(r => !fit(r.note, noteWidth, 0.18, 13) || (r.basis && !fit('근거  ' + r.basis, noteWidth, 0.14, 12)))) {
      section('바뀌는 숫자', year + '년 적용 기준', rates.flatMap(r => [
        { label: r.label, value: [r.previous, r.current].filter(Boolean).join(' → ') },
        { label: '적용 기준', value: r.note }, { label: '근거', value: r.basis ?? '' },
      ]), 'Ⅰ');
      continue;
    }
    const { box, text } = canvas('바뀌는 숫자', year + '년 적용 기준', 'Ⅰ');
    rates.forEach((r, i) => {
      const def = newYearEdition(year)?.rates.find(v => v.label === r.label);
      const basis = def && rateOn(def.key, year + '-01-01')?.basis;
      const x = i * 0.51, w = rates.length === 1 ? 1 : 0.49;
      const fg = i ? deep : white;
      box([x, 0.02, w, 0.96], i ? soft : dark, 'Rate card');
      box([x, 0.02, w, 0.012], base, 'Rate rule');
      const inner = (y: number, h: number): Rect => [x + 0.026, y, w - 0.052, h];
      text(r.label, inner(0.075, 0.09), 18, fg, true);
      text(r.previous ? r.previous + (r.current ? '  →' : '') : '', inner(0.21, 0.08), 17, fg);
      text(r.current ?? '', inner(0.29, 0.21), 48, fg, true);
      text(rateDelta(r.previous, r.current) ?? '', inner(0.5, 0.08), 18, fg, true);
      box(inner(0.62, 0.003), line, 'Rate divider');
      text(r.note, inner(0.64, 0.18), 13, i ? ink : white);
      if (basis) text('근거  ' + basis, inner(0.83, 0.14), 10, fg);
    });
  }

  const months = new Map<number, number>();
  for (const item of model.items) {
    const month = +item.date.slice(4, 6);
    months.set(month, (months.get(month) ?? 0) + 1);
  }
  const overviewColumns = compact ? 1 : 2;
  const overviewRows = Math.min(8, Math.max(1, Math.floor(height * 0.8 / 36)));
  const overviewCount = overviewRows * overviewColumns;
  for (let start = 0; start < model.items.length; start += overviewCount) {
    const items = model.items.slice(start, start + overviewCount);
    const half = Math.ceil(items.length / overviewColumns);
    const rh = 0.8 / Math.max(half, 4);
    const col = compact ? 1 : 0.487;
    const date = compact ? 0.17 : 0.093;
    const titleWidth = col - date - 0.004;
    if (items.some(item => !fit(item.title, titleWidth, rh, 12.5))) {
      section('한눈에 보기', count + ' · 시행일 순',
        items.map(item => ({ label: fmtDate(item.date), value: item.title })), 'Ⅰ');
      continue;
    }
    const { box, text } = canvas('한눈에 보기', count + ' · 시행일 순', 'Ⅰ');
    const step = 1.003 / months.size;
    const busiest = Math.max(...months.values());
    [...months].forEach(([month, n], i) => {
      const cell: Rect = [i * step, 0.01, step - 0.003, 0.135];
      box(cell, n === busiest ? dark : soft, 'Month');
      text(month + '월 · ' + n + '건', cell, 15, n === busiest ? white : deep, true, 'center');
    });
    items.forEach((item, i) => {
      const x = i < half ? 0 : 0.513, y = 0.19 + (i % half) * rh;
      box([x, y, col, 0.003], i % half ? line : base, 'Overview rule');
      text(fmtDate(item.date), [x, y, date, rh], 12, deep, true);
      text(item.title, [x + date + 0.004, y, titleWidth, rh], 12.5);
    });
  }

  function guideSection({ title, lead, rows, head, note }: NonNullable<NewYearDeckModel['prenotices']>, marker: string) {
    section(title, lead, [
      ...rows.map(([label, ...rest]) => ({ label, value: rest.map((value, i) => i && value ? head[i + 1] + ': ' + value.replace(/\n/g, ' · ') : value).filter(Boolean).join('\n'), size: 13 })),
      ...(note ? [{ label: '확인', value: note, size: 13 }] : []),
    ], marker);
  }
  deckGuides(model).forEach(guide => guideSection(guide, 'Ⅰ'));

  let multi = 0;
  model.items.forEach((item, i) => {
    const heading = '핵심 개정 ' + number(i);
    const subtitle = NEW_YEAR_AREA_LABEL[item.area] + ' · ' + fmtDate(item.date) + ' 시행';
    const terms = item.terms?.map(([word, plain]) => word + ' — ' + plain).join(' · ') ?? '';
    const basis = '근거 조문: ' + item.basisText;
    const sources = item.events.map(e => ({
      label: '법제처 원문', value: citation(e.law, e.promulgations[0], e.date, e.lawKind).split('\n')[0],
      link: lawGoUrl(e.promulgations[0]?.mst ?? null, e.date), size: 12,
    }));
    const single = item.points.length === 1;
    const columns = single || (compact ? item.points.length === 2 :
      multi++ % 2 === 1 && (!!band || item.points.length <= 2));
    const bodyHeight = height * (band ? 1 : 0.88);
    const citations: Row[] = [{ label: '근거', value: basis }, ...sources];
    const sourceHeights = citations.map(s => Math.max(0.054,
      wrapLines(s.value, capacity(width - 5, 12)) * 18 / bodyHeight));
    const end = 0.985 - sourceHeights.reduce((sum, h) => sum + h, 0);
    const footnote = terms && (!columns || item.pending) ? '낱말 풀이   ' + terms : '';
    const footnoteH = footnote ? Math.max(0.095, wrapLines(footnote, capacity(width - 5, 12)) * 18 / bodyHeight) : 0;
    const bottom = end - (footnote ? footnoteH + 0.01 : 0.025);
    const cardW = (1.014 / item.points.length) - 0.014;
    const cardH = bottom * 0.595;
    const pointWidth = columns ? cardW - 0.032 : 0.545;
    const pointHeight = (cardH - 0.13) * bodyHeight / height;
    const listHeights = (size: number) => item.points.map(p =>
      wrapLines(p, capacity(width * pointWidth, size * scale)) * size * scale * 1.45 / bodyHeight);
    const pointMax = single ? 23 : compact ? minSize : 16;
    const size = columns ? Math.min(...item.points.map(p => fit(p, pointWidth, pointHeight, pointMax))) :
      [16, 15, 14, 13, 12, minSize].find(pt => pt >= minSize &&
        listHeights(pt).reduce((a, b) => a + b, 0) <= bottom - 0.16);
    const detailH = bottom - cardH - 0.133;
    // Exceptionally long fields still use the lossless continuation pages.
    const detail = item.pending || terms || subtitle;
    const action = item.action + (item.pending ? '\n하위법령 확정 전 · ' + item.pending : '');
    const detailsFit = columns ?
      fit(detail, 0.35, detailH * bodyHeight / height, 14) &&
      fit(item.action, 0.318, detailH * bodyHeight / height, 14) &&
      fit(item.who, 0.228, detailH * bodyHeight / height, 14) :
      fit(action, 0.338, (bottom * 0.62 - 0.13) * bodyHeight / height, 14) &&
      fit(item.who, 0.338, (bottom * 0.38 - 0.105) * bodyHeight / height, 14);
    if (!size || !detailsFit || bodyHeight * 0.06 < 17.4 || !item.points.length || item.points.length > (compact ? 2 : 4)) {
      const rows: Row[] = item.points.map((value, j) => ({ label: '변경 ' + number(j), value }));
      rows.push({ label: '적용 대상', value: item.who }, { label: '할 일', value: item.action });
      if (item.pending) rows.push({ label: '하위법령 확정 전', value: item.pending });
      if (terms) rows.push({ label: '낱말 풀이', value: terms });
      section(item.title, subtitle, [...rows, ...sources], 'Ⅱ', heading, basis);
      return;
    }
    const { box, text } = canvas(item.title, subtitle, 'Ⅱ', heading);
    function panel(x: number, y: number, w: number, h: number, label: string, value: string, strong = false) {
      box([x, y, w, h], strong ? dark : soft, label);
      text(label, [x + 0.016, y + 0.02, w - 0.032, 0.06], 13, strong ? white : deep, true);
      text(value, [x + 0.016, y + 0.087, w - 0.032, h - 0.105], compact ? minSize : 14, strong ? white : ink, label === '할 일');
    }
    if (columns) {
      item.points.forEach((point, j) => {
        const x = j * (cardW + 0.014);
        box([x, 0, cardW, cardH], soft, single ? 'Single statement' : 'Change card');
        box([x, 0, cardW, 0.009], base, 'Card rule');
        text(single ? '무엇이 바뀌나' : number(j), [x + 0.016, 0.025, pointWidth, 0.08], 18, deep, true);
        text(point, [x + 0.016, 0.11, pointWidth, cardH - 0.13], size, ink, single);
      });
      const y = cardH + 0.028, h = bottom - y;
      panel(0, y, 0.26, h, '적용 대상', item.who, true);
      panel(0.264, y, 0.35, h, '할 일', item.action);
      panel(0.618, y, 0.382, h, item.pending ? '하위법령 확정 전' : terms ? '낱말 풀이' : '시행일', item.pending || terms || subtitle);
    } else {
      box([0, 0, 0.61, 0.009], base, 'Change list');
      text('무엇이 바뀌나', [0, 0.021, 0.61, 0.083], 16, deep, true);
      const heights = listHeights(size);
      const space = (bottom - 0.12 - heights.reduce((a, b) => a + b, 0)) / heights.length;
      let y = 0.12;
      item.points.forEach((point, j) => {
        const h = heights[j] + space;
        const panelTop = bottom * 0.38 + 0.025;
        const ruleY = Math.abs(y - panelTop) < 0.008 ? panelTop : y;
        if (j) box([0, ruleY, 0.61, 0.002], line, 'Point rule');
        text(number(j), [0, y, 0.048, h], 15, deep, true, 'center');
        text(point, [0.054, y, pointWidth, h], size);
        y += h;
      });
      panel(0.63, 0, 0.37, bottom * 0.38, '적용 대상', item.who, true);
      panel(0.63, bottom * 0.38 + 0.025, 0.37, bottom * 0.62 - 0.025, '할 일', action);
    }
    if (footnote) text(footnote, [0, bottom + 0.005, 1, footnoteH], minSize, deep);
    box([0, end, 1, 0.002], line, 'Source rule');
    let sourceY = end + 0.006;
    citations.forEach((s, j) => {
      text(s.value, [0, sourceY, 1, sourceHeights[j]], minSize, deep, j === 0, 'left', s.link);
      sourceY += sourceHeights[j];
    });
  });

  const widths = [0.104, 0.104, 0.46, 0.28, 0.052];
  const tablePt = 12;
  const linesPerRow = 3;
  const tableCapacity = (col: number) => capacity(width * widths[col] - 10, tablePt);
  const rows: string[][] = [];
  for (const item of model.items) {
    let rest = item.action, who = item.who;
    let first = true;
    do {
      const [value, tail] = takeLines(rest, tableCapacity(2), linesPerRow);
      const [target, more] = takeLines(who, tableCapacity(3), linesPerRow);
      rows.push([fmtDate(item.date), NEW_YEAR_AREA_LABEL[item.area], value, target, first ? '□' : '']);
      first = false;
      rest = tail;
      who = more;
    } while (rest || who);
  }
  // Measure each row after wrapping. A continuation carries just one checkbox per task.
  const header = ['시행일', '분야', '할 일', '적용 대상', '완료'];
  const rowHeight = (row: string[]) => 4 + tablePt * 1.45 *
    Math.max(...row.map((value, c) => wrapLines(value, tableCapacity(c))));
  const tableHeight = height * 0.89;
  const tables: string[][][] = [];
  let used = 0;
  for (const row of rows) {
    if (!tables.length || tables.at(-1)!.length > 8 || used + rowHeight(row) > tableHeight) {
      tables.push([header]);
      used = rowHeight(header);
    }
    tables.at(-1)!.push(row);
    used += rowHeight(row);
  }
  for (const [index, table] of tables.entries()) {
    const { page, text } = canvas('할 일 점검표', '시행일 순 · 완료한 항목에 표시하세요', 'Ⅲ');
    text('시행일 전에 확인할 일', [0, 0, 0.8, 0.08], 14, deep, true);
    text((index + 1) + ' / ' + tables.length, [0.8, 0, 0.2, 0.08], 12, deep, true, 'right');
    const cells: PptxGenJS.TableRow[] = table.map((row, r) => row.map((value, c) => ({
      text: value, options: { color: r ? ink : white, bold: !r, align: !r || c < 2 || c === 4 ? 'center' : 'left',
        fill: { color: !r ? dark : r % 2 ? info.background : soft } },
    })));
    const heights = table.map(rowHeight);
    const extra = Math.min(18, (tableHeight - heights.reduce((a, b) => a + b, 0)) / heights.length);
    const rowH = heights.map(h => (h + extra) / 72);
    page.addTable(cells, { ...position([0, 0.1, 1, 0.89]), h: rowH.reduce((a, b) => a + b, 0),
      colW: widths.map(w => width * w / 72), rowH, autoPage: false, margin: [0, 0.06, 0, 0.06],
      valign: 'middle', fontFace, fontSize: tablePt, border: { pt: 0.5, color: line }, lang: 'ko-KR' });
  }

  for (const [key, name] of [['others', '그 밖의 개정'], ['recap', '지난 하반기 다시 보기']] as const) {
    section(name, '시행일 · 법령 · 주요 내용', model[key].map(e => ({
      label: fmtDate(e.date), value: e.law + '  ·  ' + e.headline, size: 13,
    })), 'Ⅳ');
  }
  // Every continuation slide repeats the title, so the draft status goes there.
  if (model.prenotices) guideSection({ ...model.prenotices, title: model.prenotices.title + ' · 확정 전' }, 'Ⅳ');
  section('이 자료에 싣지 않은 것', meta, [
    ...(newYearEdition(year)?.notIncluded ?? []).map((value, i) => ({ label: number(i), value })),
    { label: '원문 확인', value: '법적 효력은 관보와 국가법령정보센터 원문을 따릅니다.' },
    { label: '일의무늬', value: url, link: url },
  ], 'Ⅳ');
  const thanks = '감사합니다';
  const address = `yellowenvelope.kr/laws/${year}`;
  const original = closing.slide.shapes.find(s => closing.slots.get(s.node) === 'title');
  const { cx, cy } = info.size;
  const cramped = original && frameObstacles(source, closing).some(b => b.y >= original.y + original.cy &&
    b.y - original.y < (original.pt * 1.2 + 24) * emu && b.x < original.x + original.cx && b.x + b.cx > original.x);
  if (original && (cramped || original.cx < cx * 0.3 || original.cy < cy * 0.05 ||
      original.pt < title.pt || (original.y < cy * 0.2 && (original.pt < 30 || original.cx < cx * 0.5)))) {
    closing.slots.delete(original.node);
    // On a report ending with a data page, remove leftover chart shapes around the new title.
    const dataPage = closing.slide.shapes.filter(shape => shape.text).length > 4;
    for (const s of closing.slide.shapes) {
      if (dataPage && !s.text && s.y > cy * 0.15 && s.y < cy * 0.8 && s.cx < cx * 0.9 &&
          (!s.image || (closing.slide.layout === body.slide.layout && s.cx < cx * 0.1))) closing.keep.delete(s.node);
    }
  }
  pages.push({ frame: closing, text: { title: thanks }, bookend: { subtitle: address } });
  const last = pptx.addSlide();
  if (!closing.slots.size) {
    // Leave the center clear for a horizontal rule on a title-less closing.
    const middle = cy / emu / 2;
    const run = child(child(paragraph, 'r'), 'rPr');
    const family = child(run, 'ea')?.attrs.typeface || child(run, 'latin')?.attrs.typeface;
    const pt = Math.max(32, title.pt);
    const h = pt * 1.5;
    const centered = { x: 0, w: cx / 914400, fontFace: family && !family.startsWith('+') ? family : fontFace,
      color: palette.accent, align: 'center' as const, valign: 'middle' as const, lang: 'ko-KR', margin: 0 };
    if (closing.slide.shapes.some(s => s.image && s.y < cy / 2 && s.y + s.cy > cy / 2)) {
      last.addShape('rect', { x: cx / 914400 * 0.25, w: cx / 914400 * 0.5, y: (middle - h - 20) / 72,
        h: (h + 64) / 72, fill: { color: info.background }, line: { transparency: 100 } });
    }
    last.addText(thanks, { ...centered, y: (middle - h - 8) / 72, h: h / 72, fontSize: pt, bold: true });
    last.addText(address, { ...centered, y: (middle + 8) / 72, h: 24 / 72, fontSize: 14 });
  }

  const content = await JSZip.loadAsync(await pptx.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
  const excluded = new Set(labels.filter(label => !label.keep && !label.key).map(label => label.text));
  const zip = await assemble(source, pages, content, {
    excluded, themePath, background: info.background, linkColor: palette.accent,
  });
  if (fonts) await embedFonts(zip, fonts);
  await validateXml(zip);
  zip.forEach((_, file) => { file.date = new Date('2000-01-01T00:00:00Z'); });
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { level: 3 as const, bytes, warnings };
}
