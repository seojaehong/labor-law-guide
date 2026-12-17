import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { NEW_YEAR_AREA_LABEL, newYearEdition } from '../../../content/laws-newyear';
import { SITE_URL } from '../../constants';
import { citation, fmtDate, lawGoUrl } from '../../laws/format';
import { wrapLines } from './design/b3-geometry';
import { takeLines } from './design/lists';
import { DECK_FONT, embedFonts, rateDelta, type NewYearDeckModel, type NewYearOptions } from './newyear';
import { textUnits } from './text-units';
import { assemble, type ClonePage } from './template/clone';
import { child } from './template/package';
import { paletteFromTemplate } from './template/palette';
import type { Source } from './template/read';
import { inferFrames, type SlotText } from './template/roles';

type Row = { label: string; value: string; link?: string; size?: number };
const number = (i: number) => String(i + 1).padStart(2, '0');
const emu = 12700;

export async function cloneAnnualDeck(source: Source, model: NewYearDeckModel, opts: NewYearOptions) {
  const { year, checked } = opts;
  const { info } = source;
  const { body, cover, closing, title, safe, band } = inferFrames(source);
  const palette = paletteFromTemplate({ ...info, notes: [] });
  const minor = child(child(child(source.themeXml, 'themeElements'), 'fontScheme'), 'minorFont');
  const hang = minor?.children.find(n => n.attrs.script === 'Hang')?.attrs.typeface;
  const fontFace = hang || info.theme.fonts.minorEa || info.theme.fonts.minorLatin || DECK_FONT;
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'Company', width: info.size.cx / 914400, height: info.size.cy / 914400 });
  pptx.layout = 'Company';
  const pages: ClonePage[] = [];
  const warnings = [...model.warnings];
  const url = SITE_URL + '/laws/' + year;
  const meta = '법제처 원문 기준 · ' + checked + ' 확인';
  const count = '핵심 개정 ' + model.items.length + '건';
  const hasYear = [...cover.slots.values()].includes('year');
  const hasBand = [...cover.slots.values()].includes('band');
  const { splitTitle } = cover;
  pages.push({ frame: cover, text: {
    year: String(year), title: (hasYear ? '' : year + '년 ') +
      (splitTitle ? '새해 달라지는' : hasBand ? '새해 노동관계법령' : '노동관계법령'),
    band: splitTitle ? '노동관계법령' : count, meta,
  } });
  pptx.addSlide();

  // All flow calculations are in points. Only the PptxGenJS boundary uses inches.
  const left = safe.x / emu, top = safe.y / emu, width = safe.cx / emu, height = safe.cy / emu;
  const labelWidth = Math.min(160, width * 0.23);
  const labelPt = width < 670 ? 11 : 12;
  const valueWidth = width - labelWidth - 26;
  const capacity = (w: number, pt: number) => Math.max(1, Math.floor(w / (pt * 1.06)));
  const room = height - 4;
  const accent = info.theme.colors.accent1;
  function section(heading: string, subtitle: string, rows: Row[], marker: string, category = '') {
    if (!rows.length) return;
    const fits = textUnits(heading) * title.pt * 1.04 < title.cx / emu - 14;
    const inBand = !fits && band && textUnits(heading) * band.pt * 1.04 < band.cx / emu - 90;
    const short = category || heading;
    const slots: SlotText = {
      title: fits ? heading : short,
      band: inBand ? heading : subtitle,
      header: category || year + '년 노동관계법령', marker,
    };
    if (!fits && !inBand) rows.unshift({ label: '개정 내용', value: heading });
    if (!band || inBand) rows.unshift({ label: '구분', value: subtitle });
    type Line = Row & { h: number; size: number };
    const parts: Line[][] = [[]];
    let used = 0;
    for (const row of rows) {
      const size = row.size ?? 14;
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
      const page = pptx.addSlide();
      const text = { ...slots, page: String(pages.length + 1) };
      if (parts.length > 1) {
        const suffix = '  (' + (i + 1) + '/' + parts.length + ')';
        if (band) text.band += suffix;
        else text.title += suffix;
      }
      pages.push({ frame: body, text });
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
    });
  }

  section('바뀌는 숫자', year + '년 적용 기준', model.rates.flatMap(r => {
    const change = rateDelta(r.previous, r.current);
    return [
      { label: r.label, value: [r.previous, r.current].filter(Boolean).join('  →  ') +
        (change ? '   (' + change + ')' : ''), size: 23 },
      { label: '적용 기준', value: r.note },
    ];
  }), 'Ⅰ');
  section('한눈에 보기', count + ' · 시행일 순', model.items.map(item => ({
    label: fmtDate(item.date), value: item.title,
  })), 'Ⅰ');

  model.items.forEach((item, i) => {
    const rows: Row[] = item.points.map((value, j) => ({ label: '변경 ' + number(j), value }));
    rows.push({ label: '적용 대상', value: item.who }, { label: '할 일', value: item.action });
    if (item.pending) rows.push({ label: '하위법령 확정 전', value: item.pending, size: 13 });
    for (const [word, plain] of item.terms ?? []) rows.push({ label: '낱말 풀이', value: word + ' — ' + plain, size: 13 });
    for (const e of item.events) {
      const [law] = citation(e.law, e.promulgations[0], e.date, e.lawKind).split('\n');
      rows.push({ label: '법제처 원문', value: law, link: lawGoUrl(e.promulgations[0]?.mst ?? null, e.date), size: 12 });
    }
    section(item.title, NEW_YEAR_AREA_LABEL[item.area] + ' · ' + fmtDate(item.date) + ' 시행', rows, 'Ⅱ', '핵심 개정 ' + number(i));
  });
  section('할 일 점검표', '시행일 순 · 완료한 항목에 표시하세요', model.items.map(item => ({
    label: '□  ' + fmtDate(item.date), value: item.action, size: 13,
  })), 'Ⅲ');
  for (const [key, name] of [['others', '그 밖의 개정'], ['recap', '지난 하반기 다시 보기']] as const) {
    section(name, '시행일 · 법령 · 주요 내용', model[key].map(e => ({
      label: fmtDate(e.date), value: e.law + '  ·  ' + e.headline, size: 13,
    })), 'Ⅳ');
  }
  section('이 자료에 싣지 않은 것', meta, [
    ...(newYearEdition(year)?.notIncluded ?? []).map((value, i) => ({ label: number(i), value })),
    { label: '원문 확인', value: '법적 효력은 관보와 국가법령정보센터 원문을 따릅니다.' },
    { label: '일의무늬', value: url, link: url },
  ], 'Ⅳ');
  pages.push({ frame: closing, text: { title: '감사합니다', meta: url } });
  pptx.addSlide();

  const content = await JSZip.loadAsync(await pptx.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
  const zip = await assemble(source, pages, content);
  if (fontFace === DECK_FONT && opts.fonts) await embedFonts(zip, opts.fonts);
  zip.forEach((_, file) => { file.date = new Date('2000-01-01T00:00:00Z'); });
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { level: 3 as const, bytes, warnings };
}
