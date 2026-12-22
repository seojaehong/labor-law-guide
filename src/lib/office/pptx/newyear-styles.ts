import type PptxGenJS from 'pptxgenjs';
import { NEW_YEAR_AREA_LABEL, newYearEdition, type NewYearArea } from '../../../content/laws-newyear';
import { SITE_URL } from '../../constants';
import { citation, fmtDate, lawGoUrl } from '../../laws/format';
import { newYearDescription, termsLine, type NewYearCard, type NewYearGuide } from '../../laws/newyear';
import { pagedTitle } from './design/deck';
import { koSlide } from './design/lang';
import { icons } from './icons/deckkit';
import type { NewYearDeckModel, NewYearOptions, rateDelta } from './newyear';

const colors = {
  blue: { ink: '14284B', sub: '455C78', dark: '14284B', main: '1E3A6E', tint: 'EEF4FB', mid: 'DCE8F6', line: 'C9D7E8', bg: 'FFFFFF' },
  report: { ink: '222222', sub: '555B5E', dark: '1B4556', main: '285E77', tint: 'E6EFF2', mid: 'A9C6D1', line: 'D5DEE2', bg: 'FFFFFF' },
  toss: { ink: '191F28', sub: '4E5968', dark: '1B4FB8', main: '3182F6', tint: 'E8F3FF', mid: 'CFE3FF', line: 'DDE4EA', bg: 'F2F4F6' },
  consulting: { ink: '1C2430', sub: '5B6675', dark: '0A2342', main: '1E5BB8', tint: 'E6EEF9', mid: '7FA3D9', line: 'D3DAE3', bg: 'FFFFFF' },
};
export type NewYearStyle = keyof typeof colors;
type Icon = keyof typeof icons;
const AREA_ICON: Record<NewYearArea, Icon> = {
  safety: 'ai_industrial-safety', employment: 'ai_foreign-worker', insurance: 'ai_health-insurance',
  wage: 'ai_subcontracting', leave: 'ai_annual-leave',
};
const white = 'FFFFFF';
const W = 40 / 3;
const pad = (n: number) => String(n).padStart(2, '0');
const month = (item: NewYearCard) => Number(item.date.slice(4, 6));

export function recolorIcon(svg: string, style: NewYearStyle, reverse = false) {
  const c = colors[style];
  const palette = reverse
    ? { report: [white, 'C9DCE4', '6E98A8', c.main], toss: [white, 'CFE3FF', '7FB0FA', c.main],
      consulting: [white, '7FA3D9', '3B5B85', c.dark], blue: [white, c.mid, '4A78B5', c.main] }[style]
    : [c.dark, c.main, { report: 'C9DCE4', toss: 'CFE3FF', consulting: 'C9D9F2', blue: c.mid }[style], white];
  const keys = ['14213D', '3F6CC4', 'C9DCF5', white];
  return svg.replace(/#(14213D|3F6CC4|C9DCF5|FFFFFF)\b/gi, (_, key: string) => '#' + palette[keys.indexOf(key.toUpperCase())]);
}

// Reserve a full em for Hangul even with the embedded face. Desktop PowerPoint
// can use wider fallback metrics than the font's nominal glyph advances.
export function wordLines(text: string, inches: number, pt: number): string[] {
  const capacity = (inches * 72 - 2) / pt;
  const units = (s: string) => [...s].reduce((sum, ch) => sum +
    (/\s/.test(ch) ? 0.36 : /[.,:·]/.test(ch) ? 0.32 :
      /[()]/.test(ch) ? 0.42 : /[a-zA-Z0-9]/.test(ch) ? 0.64 : 1), 0);
  return text.split('\n').flatMap(paragraph => {
    const lines: string[] = [];
    let line = '';
    let used = 0;
    for (const token of paragraph.match(/\s*(?:\d{4}\. \d{1,2}\. \d{1,2}\.\S*|\S+)/g) ?? []) {
      if (line && used + units(token) > capacity) {
        lines.push(line);
        line = '';
        used = 0;
      }
      const next = line ? token : token.trimStart();
      used += units(next);
      line += next;
    }
    return [...lines, line];
  });
}

type TextOptions = { bold?: boolean; color?: string; align?: 'center' | 'right'; link?: string; leading?: number };
type SlideInfo = { index: number; kind: string; title: string; area?: NewYearArea };

export function drawNewYear(pptx: PptxGenJS, model: NewYearDeckModel,
  { style = 'report', year, checked }: NewYearOptions, title: string, fontFace: string, delta: typeof rateDelta) {
  const c = colors[style];
  const blue = style === 'blue', toss = style === 'toss';
  const report = style === 'report' || blue;
  const left = report ? 0.55 : toss ? 0.7 : 0.6;
  const width = W - 2 * left;
  const url = `${SITE_URL}/laws/${year}`;
  const source = `법제처 원문 기준 · ${checked} 확인`;
  const foot = `${source} · ${new URL(url).host}/laws/${year}`;
  const slides: SlideInfo[] = [];
  const warnings = [...model.warnings];
  const lines = (s: string, w: number, pt = 14) => wordLines(s, w, pt);
  const bold = { bold: true };
  const center = { align: 'center' as const };
  const inverse = { ...bold, color: white };
  const accent = { ...bold, color: c.main };
  const sub = { color: c.sub };
  const radius = toss ? 0.25 : report ? 0.08 : 0;

  function page(kind: string, heading: string, area?: NewYearArea, basis?: string) {
    const slide = koSlide(pptx.addSlide());
    const index = slides.length + 1;
    slides.push({ index, title: heading, kind, area });
    slide.background = { color: c.bg };

    function text(value: string, x: number, y: number, w: number, h: number, pt = 14, o: TextOptions = {}) {
      if (!value) return;
      const rows = lines(value, w, pt);
      const leading = o.leading ?? pt * 1.22;
      if (rows.length * leading > h * 72 + 2) warnings.push(`${index}장 높이 확인 (${rows.length}줄): ${value.slice(0, 22)}`);
      slide.addText(rows.map((row, i) => ({ text: row, options: { softBreakBefore: i > 0,
        ...(o.link ? { hyperlink: { url: o.link } } : {}) } })), {
        x, y, w, h, fontFace, fontSize: pt, bold: o.bold, color: o.color ?? c.ink, align: o.align ?? 'left',
        valign: 'middle', margin: 0, lineSpacing: leading, paraSpaceAfter: 0, paraSpaceBefore: 0, wrap: true,
      });
    }
    function box(x: number, y: number, w: number, h: number, fill: string, round = 0, line?: string) {
      slide.addShape(round ? 'roundRect' : 'rect', { x, y, w, h, rectRadius: round, fill: { color: fill },
        line: line ? { color: line, width: 0.75 } : { transparency: 100 } });
    }
    function icon(name: Icon, x: number, y: number, size: number, light = false) {
      const svg = recolorIcon(icons[name], style, light);
      // Browser exports rasterize a fallback via Image.src and require a full data URI.
      slide.addImage({ data: 'data:image/svg+xml;base64,' + btoa(svg), x, y, w: size, h: size, altText: name });
    }
    function badge(label: string, x: number, y: number, size = 0.34, light = false) {
      slide.addShape('ellipse', { x, y, w: size, h: size, fill: { color: light ? white : c.main }, line: { transparency: 100 } });
      text(label, x, y, size, size, 12, { ...center, ...bold, color: light ? c.main : white });
    }
    function header(section: string, lead: string, question = heading, conclusion = heading) {
      const sectionWidth = basis && !blue ? width - 6.7 : width;
      function headline(value: string, y: number, h: number, pt: number, indent = 0) {
        if (kind === 'divider' && area) {
          icon(AREA_ICON[area], left + indent, y + (h - 0.48) / 2, 0.48);
          indent += 0.62;
        }
        text(value, left + indent, y, width - indent, h, pt, bold);
      }
      if (blue) {
        text(title, left, 0.17, 10, 0.28, 11.5, sub);
        text('일의무늬', W - left - 2, 0.17, 2, 0.28, 11.5, { ...accent, align: 'right' });
        headline(heading, 0.46, 0.58, 25);
        slide.addShape('rect', { objectName: 'AnnualBlueBand', x: left, y: 1.12, w: width, h: 0.39,
          fill: { color: c.main }, line: { transparency: 100 } });
        text(section, left + 0.18, 1.12, width - 0.36, 0.39, 14, inverse);
        if (lead) text('✓ ' + lead, left, 1.55, width, 0.53, 15, bold);
        box(left, 7, width, 0.01, c.line);
      } else if (report) {
        text(title + '  |  ' + (area ? NEW_YEAR_AREA_LABEL[area] : heading.split(' (')[0]), left, 0.26, 10, 0.26, 11.5, sub);
        text('일의무늬', W - left - 2, 0.26, 2, 0.26, 11.5, { ...accent, align: 'right' });
        box(left, 0.62, width, 0.01, c.line);
        headline(heading, 0.76, 0.55, 24);
        box(left, 1.45, width, 0.4, c.main);
        text(section, left + 0.2, 1.45, sectionWidth - 0.4, 0.4, 15, inverse);
        if (lead) text('✓ ' + lead, left + 0.05, 1.93, width - 0.1, 0.47, 16, bold);
        box(left, 7, width, 0.01, c.line);
      } else if (toss) {
        if (area && kind === 'item') {
          box(left, 0.46, 2.3, 0.42, c.tint, 0.21);
          text(section, left, 0.46, 2.3, 0.42, 14, { ...accent, ...center });
          text(NEW_YEAR_AREA_LABEL[area], left + 2.52, 0.46, sectionWidth - 2.52, 0.42, 14, sub);
          text(heading, left, 1.03, width, 0.64, lines(heading, width, 30).length > 1 ? 24 : 30, bold);
        } else {
          headline(question, 0.52, 0.65, 30);
          text(lead, left, 1.23, width, 0.47, 16, sub);
        }
      } else {
        box(0, 0, W, 0.42, c.dark);
        text(title, left, 0, 9, 0.42, 11.5, inverse);
        text(pad(index), W - left - 1, 0, 1, 0.42, 11.5, { color: '9FB3CC', align: 'right' });
        box(left, 0.72, 0.08, 0.5, c.main);
        headline(conclusion, 0.68, 0.58, 24, 0.25);
        box(left, 1.45, width, 0.01, c.line);
        text(section, left + 0.25, 1.52, sectionWidth - 0.25, 0.36, 13, accent);
      }
      if (basis && !blue) {
        const y = report ? 1.45 : toss ? 0.46 : 1.52;
        text('근거 조문: ' + basis, left + sectionWidth, y, 6.5, 0.39, 11.5,
          { color: report ? white : c.sub, align: 'right' });
      }
      const line = kind === 'prenotice' ? foot.replace(source, '정부 입법·행정예고 공고 기준') : report ? foot : source;
      text(report ? '※ ' + line : line, left, 7.06, width - 1, 0.26, 11.5, sub);
      if (report || toss) text(String(index), W - left - 0.7, 7.06, 0.7, 0.26, 11.5, { ...sub, align: 'right' });
    }
    return { text, box, icon, badge, header, slide };
  }

  function blueFrame({ slide, text, box }: ReturnType<typeof page>) {
    const jan = model.items.filter(item => month(item) === 1).length;
    const edge = 9.16;
    box(edge, 0, W - edge, 7.5, c.tint);
    const pitch = Math.min(0.58, 4.5 / Math.ceil(model.items.length / 3));
    model.items.forEach((_, i) => {
      slide.addShape('ellipse', { x: (edge + W) / 2 + (i % 3 - 1.28) * pitch, y: 1.86 + Math.floor(i / 3) * pitch,
        w: pitch * 0.56, h: pitch * 0.56, fill: { color: i < jan ? c.main : c.line }, line: { transparency: 100 } });
    });
    text('일의무늬', 0.82, 0.55, 3, 0.4, 14, accent);
    box(0.82, 6.65, 7.8, 0.01, c.line);
    text(`일의무늬  ·  ${new URL(url).host}/laws/${year}  ·  법제처 원문 대조 ${checked} 확인`, 0.82, 6.76, 8, 0.38, 11.5, sub);
  }

  function cover() {
    const p = page('cover', title);
    const { text, box, icon } = p;
    if (blue) {
      blueFrame(p);
      text(String(year), 0.75, 1.5, 7.8, 1.78, 96, { color: c.main });
      box(0.82, 3.42, 0.7, 0.042, c.main);
      text(title.slice(String(year).length + 2), 0.8, 3.6, 8.2, 0.96, 38, bold);
      text(`회사가 챙길 핵심 개정 ${model.items.length}건`, 0.8, 4.65, 8, 0.58, 22, { color: c.main });
      return;
    }
    const counts = [model.items.length, model.others.length, model.recap.length];
    const marks: Icon[] = ['ai_law-amendment', 'ai_rules-amendment', 'calendar-check'];
    const description = newYearDescription(year);
    if (report) {
      box(0, 0, W, 7.5, c.dark);
      box(0, 6.25, W, 1.25, c.main);
      text('일의무늬', 0.6, 0.45, 3, 0.4, 16, inverse);
      icon(marks[0], W / 2 - 0.4, 0.55, 0.8, true);
      text(year + '년', left, 1.42, width, 0.55, 26, { ...center, color: 'D6E6EC' });
      text(title.slice(String(year).length + 2).replace(' 노동', '\n노동'), left, 2, width, 2.16, 50, { ...inverse, ...center, leading: 66 });
      text(description, left, 4.43, width, 0.6, 17, { ...center, color: 'C9DCE4' });
      text(foot, left, 5.54, width, 0.34, 11.5, { ...center, color: 'C9DCE4' });
    } else if (toss) {
      box(left, 0.7, 1.35, 0.42, white, 0.21);
      text('일의무늬', left, 0.7, 1.35, 0.42, 13, { ...accent, ...center });
      text(title.replace(' 달라지는', '\n달라지는'), left, 1.45, width, 2.02, 46, { ...bold, leading: 61 });
      text(description, left, 3.67, width, 0.54, 18, sub);
      text(foot, left, 6.95, width, 0.3, 11.5, sub);
    } else {
      box(0, 0, 7.6, 7.5, c.dark);
      text('YELLOWENVELOPE  ·  일의무늬', 0.8, 0.75, 6, 0.38, 12, { ...bold, color: '9FB3CC' });
      text(title.replace(' 달라지는 노동', '\n달라지는\n노동'), 0.8, 1.86, 6.5, 2.7, 44, { ...inverse, leading: 58 });
      text(description, 0.8, 5.04, 6.2, 0.85, 15, { color: 'C9D5E5' });
      text(foot, 0.8, 6.72, 6.4, 0.52, 11.5, { color: '9FB3CC' });
    }
    ['핵심', '그 밖', '지난 하반기'].forEach((label, i) => {
      const value = counts[i] + '건';
      if (report) {
        const x = W / 2 - 3.3 + i * 2.2;
        text(value, x, 6.38, 2.2, 0.52, 26, { ...center, ...inverse });
        text(label, x, 6.91, 2.2, 0.34, 14, { ...center, color: 'C9DCE4' });
      } else if (toss) {
        const x = left + i * 4.05;
        box(x, 4.75, 3.8, 1.8, i ? white : c.main, 0.28);
        text(label, x + 0.4, 5.03, 2.4, 0.4, 16, i ? { ...bold, ...sub } : inverse);
        text(value, x + 0.4, 5.45, 3, 0.8, 40, i ? bold : inverse);
        icon(marks[i], x + 2.7, 4.95, 0.75, !i);
      } else {
        const y = 1 + i * 1.95;
        box(8.3, y, 4.4, 1.65, i ? white : c.tint, 0, i ? c.line : c.main);
        text(label, 8.65, y + 0.22, 3, 0.33, 14, { ...bold, ...sub });
        text(value, 8.65, y + 0.55, 2.9, 0.95, 48, i ? bold : accent);
        icon(marks[i], 11.65, y + 0.42, 0.75);
      }
    });
  }

  function rates() {
    const count = Math.max(1, Math.ceil(model.rates.length / 2));
    for (let i = 0; i < count; i++) {
      const heading = pagedTitle('바뀌는 숫자', i, count);
      const { text, box, header } = page('rates', heading);
      const rows = model.rates.slice(i * 2, i * 2 + 2);
      const years = `${year - 1}년 → ${year}년`;
      header('1-0   ' + heading, years, '얼마인가요?', rows.map(r => r.label + ' ' + (r.current ?? '')).join('   ·   ') || heading);
      rows.forEach(({ label, previous, current, note }, j) => {
        const y = report ? 2.58 : 2.03;
        const w = (width - 0.24) / 2, x = left + j * (w + 0.24);
        const change = delta(previous, current);
        if (report) {
          box(x, y, w, 4.1, white, 0, c.line);
          box(x, y, w, 0.6, j ? c.main : c.dark);
          text(label, x, y, w, 0.6, 17, { ...center, ...inverse });
          box(x + 0.22, y + 0.88, w - 0.44, 1.48, c.tint, 0.08);
          if (previous) text(previous, x + 0.32, y + 1.22, 1.95, 0.8, 21, center);
          if (previous && current) text('→', x + 2.27, y + 1.22, 0.5, 0.8, 22, accent);
          if (current) text(current, x + 2.82, y + 1.22, w - 3.1, 0.8, 30, { ...center, ...accent });
          if (change) {
            box(x + w / 2 - 0.8, y + 2.15, 1.6, 0.42, c.main, 0.21);
            text(change, x + w / 2 - 0.8, y + 2.15, 1.6, 0.42, 14, { ...center, ...inverse });
          }
          text(note, x + 0.35, y + 2.73, w - 0.7, 1.12);
        } else if (toss) {
          box(x, y, w, 4.55, j ? white : c.main, radius);
          text(label, x + 0.4, y + 0.36, w - 0.8, 0.5, 19, j ? bold : inverse);
          if (previous) text(previous, x + 0.4, y + 1.08, w - 0.8, 0.4, 16, j ? sub : { color: white });
          if (current) text(current, x + 0.4, y + 1.55, w - 2.35, 0.9, 36, j ? accent : inverse);
          if (change) text(change, x + w - 1.9, y + 1.55, 1.6, 0.9, 16, j ? accent : inverse);
          text(note, x + 0.4, y + 2.8, w - 0.8, 1.3, 14, j ? sub : { color: white });
        } else {
          const top = y + j * 2.4;
          box(left, top, width, 2.14, 'F4F6F9');
          box(left, top, 3.05, 2.14, j ? c.main : c.dark);
          text(label, left, top, 3.05, 2.14, 17, { ...center, ...inverse });
          text([previous, current].filter(Boolean).join('  →  '), left + 3.4, top + 0.36, 6, 0.6, 26, bold);
          if (change) text(change, left + 9.5, top + 0.36, 2, 0.6, 21, accent);
          text(note, left + 3.4, top + 1, width - 3.8, 0.95);
        }
      });
    }
  }

  const items = [...model.items].sort((a, b) => a.date.localeCompare(b.date));
  const groups = [...new Set(items.map(month))].map(m => ({ m, cards: items.filter(item => month(item) === m) }));
  const areas = (Object.keys(NEW_YEAR_AREA_LABEL) as NewYearArea[]).filter(a => items.some(item => item.area === a));
  const total = `핵심 ${items.length}건`;
  const peak = [...groups].sort((a, b) => b.cards.length - a.cards.length)[0];
  const summary = peak ? `${peak.m}월에 ${peak.cards.length}건이 시행됩니다` : '해당하는 개정이 없습니다.';

  function overview() {
    const pages = 1 + Math.max(1, Math.ceil(items.length / 16));
    const heading = pagedTitle('한눈에 보기', 0, pages);
    const { header, box, text, icon, slide } = page('overview', heading);
    header('1-1   ' + total + ' · 시행 월 순서', summary + '  ·  ' + total, '언제부터 달라지나요?', summary);
    if (!toss && !report) {
      const gx = 2.98, cw = 0.68;
      box(left, 2, gx - left - 0.05, 0.42, c.dark);
      box(gx, 2, cw * 12, 0.42, c.dark);
      text('분야', left + 0.15, 2, 2, 0.42, 12, inverse);
      for (let m = 1; m <= 12; m++) text(m + '월', gx + (m - 1) * cw, 2, cw, 0.42, 12, { ...center, ...inverse });
      const ranked = [...areas].sort((a, b) => items.filter(i => i.area === b).length - items.filter(i => i.area === a).length);
      ranked.forEach((area, i) => {
        const y = 2.42 + 0.6 * i;
        if (i % 2) box(left, y, gx + cw * 12 - left, 0.6, 'F4F6F9');
        text(NEW_YEAR_AREA_LABEL[area], left + 0.15, y, 1.78, 0.6, 13, bold);
        icon(AREA_ICON[area], gx - 0.48, y + 0.13, 0.34);
        for (const { m, cards } of groups) {
          const n = cards.filter(item => item.area === area).length;
          if (!n) continue;
          const x = gx + (m - 1) * cw;
          box(x + 0.08, y + 0.13, cw - 0.16, 0.34, m === peak.m ? c.main : c.mid, 0.05);
          text(String(n), x + 0.08, y + 0.13, cw - 0.16, 0.34, 13, { ...center, ...inverse });
        }
      });
      box(left, 5.68, width, 1.03, c.tint);
      text('So what', 0.86, 5.68, 1.4, 1.03, 14, accent);
      text(peak?.cards[0].action ?? summary, 2.28, 5.68, 10, 1.03);
    } else {
      const w = width / Math.max(1, groups.length);
      const pt = 14;
      const line = 18 / 72;
      const tw = w - 0.46;
      const compact = groups.some(({ cards }) =>
        cards.reduce((h, card) => h + lines(card.title, tw, pt).length * line + 0.12, 0) > 3.15);
      groups.forEach(({ m, cards }, i) => {
        const x = left + i * w;
        const hi = toss ? m === peak.m : cards.length >= 3;
        const label = m + '월', value = cards.length + '건';
        if (report) {
          slide.addShape('chevron', { x, y: 2.6, w, h: 0.62, fill: { color: hi ? c.main : c.tint }, line: { transparency: 100 } });
          text(label + ' · ' + value, x, 2.6, w, 0.62, 16, { ...center, ...(hi ? inverse : bold) });
          box(x + 0.06, 3.45, w - 0.12, compact ? 1.76 : 3.35, white, 0, c.line);
          box(x + 0.06, 3.45, w - 0.12, 0.06, hi ? c.main : c.mid);
        } else {
          box(x + 0.06, 2.15, w - 0.12, compact ? 3.04 : 4.6, hi ? c.main : white, radius);
          text(label, x + 0.28, 2.4, w - 0.56, 0.46, 21, hi ? inverse : bold);
        }
        const mark = cards.length > 4 ? 'ai_law-amendment' : cards[0].id === 'sanjae-legal-aid' ? 'ai_industrial-accident-insurance'
          : cards[0].id === 'reemployment-service' ? 'ai_older-worker' : AREA_ICON[cards[0].area];
        if (compact) {
          icon(mark, x + (w - 0.72) / 2, report ? 3.7 : 3.12, 0.72, hi && toss);
          if (report) {
            const fields = new Set(cards.map(card => card.area));
            const subject = fields.size > 1 ? fields.size + '개 분야' : NEW_YEAR_AREA_LABEL[cards[0].area];
            text(subject, x + 0.1, 4.52, w - 0.2, 0.43, 14, { ...center, ...bold });
          } else {
            text(value, x + 0.1, 4.1, w - 0.2, 0.66, 28, { ...center, ...(hi ? inverse : accent) });
          }
        } else {
          if (toss) text(value, x + 0.28, 2.92, w - 0.5, 0.36, 15, hi ? inverse : accent);
          let y = 3.6;
          for (const card of cards) {
            const h = lines(card.title, tw, pt).length * line;
            text(card.title, x + 0.23, y, tw, h, pt, { leading: 18, color: hi && toss ? white : c.ink });
            y += h + 0.12;
          }
        }
      });
      if (compact) {
        items.slice(0, 2).forEach((item, i) => {
          const y = 5.44 + i * 0.45;
          text(fmtDate(item.date), left + 0.1, y, 1.8, 0.4, 14, accent);
          text(item.title, left + 2, y, width - 2.1, 0.4, 16, bold);
        });
        text(pages === 2 ? '2/2에서 자세히' : '다음 장에서 자세히', left, 6.4, width, 0.4, 16, { ...accent, align: 'right' });
      }
    }
    for (let p = 1; p < pages; p++) {
      const name = pagedTitle('한눈에 보기', p, pages);
      const idx = page('overview', name);
      idx.header(`1-${p + 1}   ${total} · 시행일`, '시행일 · 분야 · 한 줄 제목', '어떤 내용이 바뀌나요?', name);
      const list = items.slice((p - 1) * 16, p * 16);
      const start = report ? 2.49 : 2.02;
      const step = (6.85 - start) / 8;
      const w = (width - 0.2) / 2;
      list.forEach((item, i) => {
        const x = left + Math.floor(i / 8) * (w + 0.2), y = start + (i % 8) * step;
        const hi = toss && !i;
        idx.box(x, y, w, step - 0.04, toss ? hi ? c.main : white : i % 2 ? white : c.tint, toss ? 0.12 : 0);
        idx.text(fmtDate(item.date) + '  ·  ' + NEW_YEAR_AREA_LABEL[item.area], x + 0.13, y + 0.008, w - 0.26, 0.23, 12, hi ? inverse : accent);
        idx.text(item.title, x + 0.13, y + 0.238, w - 0.26, step - 0.28, 12.5, hi ? inverse : bold);
      });
    }
  }

  const checklistTop = blue ? 1.68 : toss ? 1.85 : 2.01;
  const headH = 0.42;
  const inset = toss ? 0.14 : 0;
  const tableW = width - 2 * inset;
  const checkW = 0.74, dateW = 1.48, basisW = 3.25;
  const columns = [checkW, tableW - checkW - dateW - basisW, dateW, basisW];
  const room = 6.86 - checklistTop - headH;
  const areaGroups = areas.map(area => ({ area, cards: items.filter(item => item.area === area) }));

  const cellPad = 0.1;
  const actionW = columns[1] - 2 * cellPad;
  const titlePt = 12;
  const lineHeight = (size: number) => size * 1.23 / 72;
  const rowPadding = 0.16;
  function measureRow(item: NewYearCard, pt: number) {
    const titleH = lines(item.title, actionW, titlePt).length * lineHeight(titlePt);
    const action = lines(item.action, actionW, pt);
    const basis = lines(item.basisText, basisW - 2 * cellPad, pt);
    const height = rowPadding + Math.max(titleH + action.length * lineHeight(pt), basis.length * lineHeight(pt));
    return { height, titleH, action, basis };
  }
  // Keep a single body size across all areas, including the shorter checklists.
  const checklistPt = areaGroups.some(({ cards }) =>
    cards.reduce((sum, item) => sum + measureRow(item, 14).height, 0) > room) ? 13 : 14;

  function divider(area: NewYearArea, chapter: number, cards: NewYearCard[]) {
    const label = NEW_YEAR_AREA_LABEL[area];
    const pages: { item: NewYearCard; height: number; basis: string; continued: boolean }[][] = [[]];
    let free = room;
    for (const card of cards) {
      const measured = measureRow(card, checklistPt);
      const { titleH, action, basis } = measured;
      const capacity = Math.floor((room - titleH - rowPadding) / lineHeight(checklistPt));
      if (capacity < 1 || rowPadding + basis.length * lineHeight(checklistPt) > room) {
        throw new Error('점검표에 제목과 근거 조문을 배치할 수 없습니다.');
      }
      // Only split a task when even a fresh page cannot hold it.
      for (let start = 0; start < action.length; start += capacity) {
        const item = action.length <= capacity ? card : { ...card, action: action.slice(start, start + capacity).join(' ') };
        const { height } = item === card ? measured : measureRow(item, checklistPt);
        if (height > free && pages.at(-1)!.length) {
          pages.push([]);
          free = room;
        }
        pages.at(-1)!.push({ item, height, basis: basis.join('\n'), continued: start > 0 });
        free -= height;
      }
    }
    pages.forEach((entries, i) => {
      const { header, text, box, slide } = page('divider', label, area);
      const section = pagedTitle(`${pad(chapter)}   새 할 일 체크리스트   ·   ${cards.length}건`, i, pages.length);
      header(section, toss ? section : '', label);
      const rowH = [headH, ...entries.map(row => row.height)];
      const h = rowH.reduce((sum, height) => sum + height, 0);
      const none = { type: 'none' } as const;
      const rows: PptxGenJS.TableRow[] = [
        ['확인', '할 일', '시행일', '근거 조문'].map((value, j) => ({
          text: value, options: {
            align: j === 0 ? 'center' : 'left', fontSize: 13, bold: true, valign: 'middle',
            fill: { color: toss ? white : report ? c.tint : c.dark }, color: toss || report ? c.dark : white,
          },
        })),
      ];
      entries.forEach(({ item, basis, continued }, j) => {
        const fill = { color: !toss && !report && j % 2 ? 'F4F6F9' : white };
        rows.push([
          { text: continued ? '→' : '□', options: { align: 'center', fontSize: 16, color: c.main, fill } },
          { text: [
            { text: item.title, options: { breakLine: true, fontSize: titlePt, color: c.sub } },
            { text: item.action, options: bold },
          ], options: { fill } },
          { text: fmtDate(item.date), options: { ...bold, color: c.dark, fill } },
          { text: basis, options: { color: c.sub, fill } },
        ]);
      });
      if (toss) box(left, checklistTop - 0.1, width, h + 0.23, white, radius);
      slide.addTable(rows, {
        objectName: 'AnnualChecklist', x: left + inset, y: checklistTop, w: tableW, h, colW: columns, rowH, autoPage: false,
        fontFace, fontSize: checklistPt, color: c.ink, margin: [rowPadding / 2, cellPad, rowPadding / 2, cellPad], valign: 'top',
        border: [none, none, { color: c.line, pt: 0.8 }, none],
      });

      if (checklistTop + h < 5.5) {
        const x = left + inset;
        const y = Math.max(3.96, checklistTop + h + 0.42);
        const memo = y < 4.65;
        if (toss) box(left, y - 0.18, width, 6.88 - y, white, radius);
        const w = (tableW - 0.48) / 2;
        for (const [j, name] of ['담당자', '완료일'].entries()) {
          const fieldX = x + j * (w + 0.48);
          text(name, fieldX, y, w, 0.33, 13, accent);
          box(fieldX, y + 0.8, w, 0.014, c.line);
        }
        if (memo) {
          text('확인 메모', x, y + 1.05, tableW, 0.33, 13, accent);
          box(x, y + 1.85, tableW, 0.014, c.line);
          if (y < 4.2) box(x, y + 2.45, tableW, 0.014, c.line);
        }
      }
    });
  }

  function sources(item: NewYearCard, p?: ReturnType<typeof page>) {
    const rows = item.events.flatMap(e => {
      const [law, sourceLine] = citation(e.law, e.promulgations[0], e.date, e.lawKind).split('\n');
      return [{ value: law, link: '' }, { value: sourceLine, link: lawGoUrl(e.promulgations[0]?.mst ?? null, e.date) }];
    });
    // The light end of the blue gradient has too little contrast for white text.
    if (blue) rows.unshift({ value: '근거 조문: ' + item.basisText, link: '' });
    const step = 0.201;
    let y = 6.93 - rows.reduce((n, row) => n + lines(row.value, width, 11.5).length, 0) * step;
    const bottom = y - 0.1;
    if (!p) return bottom;
    for (const { value, link } of rows) {
      const h = lines(value, width, 11.5).length * step;
      p.text(value, left, y, width, h, 11.5, { ...sub, link, leading: 14 });
      y += h;
    }
    return bottom;
  }

  function itemPage(item: NewYearCard, section: string, lead = item.who) {
    const p = page('item', item.title, item.area, item.basisText);
    const date = fmtDate(item.date) + ' 시행';
    const label = NEW_YEAR_AREA_LABEL[item.area];
    p.header(toss ? date : report ? section + '   ' + label + ' · ' + date : date + '   |   ' + label, lead);
    return { ...p, bottom: sources(item, p) };
  }

  function fineCard(item: NewYearCard, amounts: string[], section: string) {
    // 첫 줄은 누가 언제부터인지, 다음 두 줄은 과태료 세 구간, 그 뒤는 덧붙이는 설명이다
    const [scope, first, second] = item.points;
    const { text, box, icon, bottom } = itemPage(item, section);
    const marks: Icon[] = ['ai_risk-assessment', 'ai_notice-posting', 'clipboard-list'];
    const top = report ? 2.47 : 1.95;
    const points = item.points.slice(1).join(' ');
    const limit = amounts.map(value => value + ' 이하');
    const labels = [
      first.split(amounts[0])[0].trim(),
      '참여시키지 않거나 알리지 않은 경우',
      second.split(amounts[2])[0].trim(),
    ];
    const w = (width - 0.32) / 3;
    const cardH = report ? 0.97 : 1.27;
    limit.forEach((value, i) => {
      const x = left + i * (w + 0.16);
      box(x, top, w, cardH, i ? report ? c.tint : toss ? white : 'F4F6F9' : report || toss ? c.main : c.dark, radius);
      icon(marks[i], x + w - 0.67, top + 0.12, 0.46, !i);
      if (!report) text(toss ? '얼마인가요?' : '과태료', x + 0.22, top + 0.12, 2, 0.27, 13, i ? sub : inverse);
      text(value, x + 0.22, top + (report ? 0.04 : 0.41), w - 0.9, report ? 0.5 : 0.46, 24, i ? bold : inverse);
      text(labels[i], x + 0.22, top + cardH - 0.39, w - 0.4, 0.34, 12, i ? sub : { color: white });
    });

    const explanationH = lines(points, width - 0.32).length * 17 / 72 + 0.14;
    text(points, left + 0.16, top + cardH, width - 0.32, explanationH, 14, { leading: 17 });
    const mid = top + cardH + explanationH;
    const scopeText = report ? scope : item.who + '\n' + scope;
    const labelW = toss ? 2.68 : 1.85;
    const bodyW = width - labelW - 0.38;
    const scopeLines = lines(scopeText, bodyW).length;
    const actionLines = lines(item.action, bodyW).length;
    const extra = (bottom - mid - 0.1 - (scopeLines + actionLines) * 17 / 72) / 2;
    const scopeH = scopeLines * 17 / 72 + extra;
    for (const action of [false, true]) {
      const y = action ? mid + scopeH + 0.1 : mid;
      const h = action ? bottom - y : scopeH;
      const label = action ? toss ? '무엇을 하면 되나요?' : '할 일' : toss ? '누가 해당되나요?' : '적용 대상';
      box(left, y, width, h, action ? toss ? c.main : c.tint : white, radius, toss ? undefined : c.line);
      if (report) box(left, y, labelW, h, action ? c.main : c.dark);
      text(label, left, y, labelW, h, 14, { ...center, ...(report || (toss && action) ? inverse : accent) });
      text(action ? item.action : scopeText, left + labelW + 0.18, y, bodyW, h, 14,
        { ...(action ? toss ? inverse : bold : sub), leading: 17 });
    }
  }

  function blueCard(item: NewYearCard, section: string) {
    const bottom = sources(item);
    const top = 2.15, gap = 0.16, lw = width * 0.6, rw = width - lw - gap;
    const thirdW = (width - 2 * gap) * 0.54;
    const glossary = item.terms?.length ? termsLine(item.terms).slice('낱말 풀이: '.length) : '';
    const last = glossary || item.pending || `${item.events.length}건 · 아래 원문 링크`;
    const lastLabel = glossary ? '낱말 풀이' : item.pending ? '하위법령 확정 전' : '근거 법령';
    const tileH = Math.max(0.95, 0.46 + lines(last, thirdW - 0.85, 12).length * 0.21);
    const tileY = bottom - tileH;
    const room = tileY - gap - top;
    const bodyW = lw - 0.65;
    const count = (pt: number) => item.points.reduce((n, v) => n + lines(v, bodyW, pt).length, 0);
    const pt = [14, 13, 12].find(size => count(size) * size * 1.2 / 72 + item.points.length * 0.07 <= room - 0.52) ?? 12;
    const line = pt * 1.2 / 72;
    const space = (room - 0.48 - count(pt) * line) / (item.points.length + 1);
    const pending = glossary && item.pending;
    const whoH = Math.max(1, 0.48 + lines(item.who, rw - 0.85, 13).length * 0.23);
    const pendingH = pending ? 0.39 + lines(pending, rw - 0.36, 12).length * 0.21 : 0;
    const actionH = room - whoH - 0.1 - (pendingH ? pendingH + 0.08 : 0);
    // Decide before creating the slide so overflow uses the shared continuation layout.
    if (space < 0 || actionH < 0.42 + lines(item.action, rw - 0.36, 13).length * 13 * 1.22 / 72) return false;
    const { text, box, icon } = itemPage(item, section, item.action);
    box(left, top, lw, room, c.tint);
    box(left, top, lw, 0.46, c.mid);
    text('무엇이 바뀌나', left + 0.18, top, lw - 0.36, 0.46, 15, accent);
    let y = top + 0.48 + space;
    for (const value of item.points) {
      const h = lines(value, bodyW, pt).length * line;
      box(left + 0.18, y + 0.095, 0.07, 0.07, c.main);
      text(value, left + 0.4, y, bodyW, h, pt, { leading: pt * 1.2 });
      y += h + space;
    }

    function tile(x: number, y: number, w: number, h: number, mark: Icon, label: string, body: string, dark = false, size = 14) {
      box(x, y, w, h, dark ? c.main : c.tint);
      icon(mark, x + 0.15, y + (h - 0.42) / 2, 0.42, dark);
      text(label, x + 0.68, y + 0.06, w - 0.85, 0.32, 13, dark ? inverse : accent);
      text(body, x + 0.68, y + 0.38, w - 0.85, h - 0.42, size, { color: dark ? white : c.ink });
    }
    const x = left + lw + gap;
    tile(x, top, rw, whoH, 'users', '적용 대상', item.who, true, 13);
    const actionY = top + whoH + 0.1;
    box(x, actionY, rw, actionH, white, 0, c.line);
    icon('clipboard-check', x + rw - 0.48, actionY + 0.06, 0.3);
    text('할 일', x + 0.18, actionY + 0.04, rw - 0.7, 0.32, 14, accent);
    text(item.action, x + 0.18, actionY + 0.38, rw - 0.36, actionH - 0.42, 13, bold);
    if (pending) {
      const py = actionY + actionH + 0.08;
      box(x, py, rw, pendingH, c.mid);
      text('하위법령 확정 전', x + 0.18, py, rw - 0.36, 0.33, 12, accent);
      text(pending, x + 0.18, py + 0.33, rw - 0.36, pendingH - 0.36, 12);
    }
    const dateW = (width - 2 * gap) * 0.24;
    tile(left, tileY, dateW, tileH, 'calendar-check', '시행일', fmtDate(item.date), true);
    tile(left + dateW + gap, tileY, width - dateW - thirdW - 2 * gap, tileH, AREA_ICON[item.area], '분야', NEW_YEAR_AREA_LABEL[item.area], false, 13);
    tile(left + width - thirdW, tileY, thirdW, tileH, 'ai_law-amendment', lastLabel, last, false, 12);
    return true;
  }

  function itemCard(item: NewYearCard, section: string) {
    if (blue && blueCard(item, section)) return;
    const amounts = item.points.slice(1, 3).join(' ').match(/\d[\d,천]*만원(?= 이하)/g);
    if (!blue && item.id === 'risk-assessment-fine' && amounts?.length === 3 && item.points.length === 4 &&
      !item.pending && !item.terms?.length && item.action.length < 80) {
      fineCard(item, amounts, section);
      return;
    }

    const top = report ? 2.51 : 1.99;
    const gap = 0.19;
    const lw = 7.01, rw = width - lw - gap, x = left + lw + gap;
    const line = 16.6 / 72;
    const body = lw - 0.87;
    const fields = report ? [] : [{ label: '해당', value: item.who }];
    fields.push({ label: '할 일', value: item.action });
    if (item.pending) fields.push({ label: '하위법령 확정 전', value: item.pending });
    if (item.terms?.length) fields.push({ label: '낱말 풀이', value: termsLine(item.terms).replace(/^낱말 풀이: /, '') });
    const first = itemPage(item, section);
    const room = first.bottom - top;
    // Paginate at the same word boundaries used to render each column.
    function paginate(blocks: typeof fields, w: number, available: number, overhead: number) {
      const pages: { label: string; value: string; h: number }[][] = [[]];
      let free = available;
      for (const { label, value } of blocks) {
        const rows = lines(value, w);
        while (rows.length) {
          if (free < overhead + line || (overhead + rows.length * line > free && overhead + rows.length * line <= available)) {
            pages.push([]);
            free = available;
          }
          const n = Math.min(rows.length, Math.floor((free - overhead) / line));
          if (n < 1) throw new Error('근거가 길어 본문을 배치할 수 없습니다.');
          const h = n * line + overhead;
          pages.at(-1)!.push({ label, value: rows.splice(0, n).join('\n'), h });
          free -= h;
        }
      }
      return pages;
    }
    const main = paginate(item.points.map((value, i) => ({ label: String(i + 1), value })), body, room - 0.75, 0.13);
    const details = paginate(fields, rw - 0.44, room, 0.48);
    const count = Math.max(main.length, details.length);
    if (count > 1) warnings.push(`${slides.length}장 본문이 한 장을 넘어 이어서 싣습니다.`);
    for (let i = 0; i < count; i++) {
      const { text, box, badge, icon } = i ? itemPage(item, section) : first;
      const points = main[i] ?? [], entries = details[i] ?? [];
      const startX = points.length ? x : left;
      if (points.length) {
        box(left, top, lw, room, toss || report ? white : 'F4F6F9', radius, report ? c.line : undefined);
        if (report) box(left, top, lw, 0.45, c.dark);
        text(toss ? '무엇이 달라지나요?' : NEW_YEAR_AREA_LABEL[item.area], left + 0.23, top + (report ? 0 : 0.09), lw - 1, 0.45, 16, report ? inverse : bold);
        icon(AREA_ICON[item.area], left + lw - 0.63, top + (report ? 0.04 : 0.1), 0.37, report);
        const extra = Math.min(0.32, (room - 0.75 - points.reduce((n, b) => n + b.h, 0)) / points.length);
        let y = top + 0.64 + extra / 2;
        for (const point of points) {
          badge(point.label, left + 0.16, y - 0.03, 0.3);
          text(point.value, left + 0.61, y, body, point.h - 0.13, 14, { leading: line * 72 });
          y += point.h + extra;
        }
      }
      let y = top;
      const extra = (room - entries.reduce((n, b) => n + b.h, 0)) / Math.max(1, entries.length);
      for (const { label, value, h } of entries) {
        const action = label === '할 일';
        const hi = action && toss;
        const height = h + extra - 0.075;
        const bw = points.length ? rw : width;
        const question = action ? '무엇을 하면 되나요?' : label === '해당' ? '누가 해당되나요?' : label;
        box(startX, y, bw, height, hi ? c.main : action ? c.tint : white, toss ? 0.16 : 0, toss ? undefined : c.line);
        if (report && action) box(startX, y, bw, 0.31, c.main);
        const labelStyle = action && (toss || report) ? inverse : accent;
        text(toss ? question : label, startX + 0.22, y + 0.018, bw - 0.72, 0.28, 13, labelStyle);
        if (action) icon('clipboard-check', startX + bw - 0.46, y + 0.025, 0.26, report || toss);
        text(value, startX + 0.22, y + 0.31, bw - 0.44, height - 0.34, 14, { ...(hi ? inverse : action ? bold : {}), leading: line * 72 });
        y += h + extra;
      }
    }
  }

  function events(kind: 'others' | 'recap', title: string, section: number) {
    const rows = model[kind];
    const count = Math.max(1, Math.ceil(rows.length / 7));
    const perPage = Math.ceil(rows.length / count);
    for (let i = 0; i < count; i++) {
      const heading = pagedTitle(title, i, count);
      const { text, box, header } = page(kind, heading);
      const label = title + '  ·  ' + rows.length + '건';
      const data = rows.slice(i * perPage, (i + 1) * perPage);
      const range = data.map(r => r.date).sort();
      const period = data.length ? [fmtDate(range[0]), fmtDate(range.at(-1)!)].join(' ~ ') : label;
      header(`${section}-${i + 1}   ${label}`, report ? period : label, kind === 'others' ? '그 밖에 무엇이 바뀌나요?' : '지난 하반기에는 무엇이 바뀌었나요?', heading);
      const start = report ? 2.48 : 2.01;
      if (!data.length) text('해당하는 개정이 없습니다.', left, start, width, 0.6);
      const dateW = 1.56, lawW = 3.84;
      const sizes = [dateW, lawW, width - dateW - lawW];
      const xs = [left, left + dateW, left + dateW + lawW];
      if (!toss) {
        box(left, start, width, 0.38, c.dark);
        ['시행일', '법령', '한 줄 제목'].forEach((value, j) => text(value, xs[j] + 0.1, start, sizes[j] - 0.2, 0.38, 13, inverse));
      }
      let y = start + (toss ? 0 : 0.38);
      const heights = data.map(row => Math.max(2, lines(row.law, lawW - 0.2, 12).length, lines(row.headline, sizes[2] - 0.2, 12).length));
      const step = (6.87 - y) / heights.reduce((a, b) => a + b, 0);
      data.forEach((row, n) => {
        const h = heights[n] * step;
        const hi = toss && !n;
        box(left, y, width, h - (toss ? 0.065 : 0), toss ? hi ? c.main : white : n % 2 ? report ? c.tint : 'F4F6F9' : white, toss ? 0.14 : 0);
        if (report) box(left, y + h - 0.01, width, 0.01, c.line);
        [fmtDate(row.date), row.law, row.headline].forEach((value, j) => {
          const w = sizes[j] - 0.2;
          const room = h - (toss ? 0.065 : 0);
          const pt = j === 0 ? 12 : lines(value, w).length * 17 <= room * 72 ? 14 : 12;
          text(value, xs[j] + 0.1, y, w, room, pt, { bold: j === 1, color: hi ? white : j ? c.ink : c.main, leading: pt * 1.16 });
        });
        y += h;
      });
    }
  }

  function guide(kind: 'guide' | 'prenotice', { title, lead, head, ratio, rows, note }: NewYearGuide, number: string) {
    const top = blue ? 2.16 : report ? 2.49 : toss ? 1.85 : 2.01;
    const bottom = note ? 6.42 : 6.86;
    const sum = ratio.reduce((a, b) => a + b, 0);
    const colW = ratio.map(r => tableW * r / sum);
    const pad = 0.12;
    const measure = (row: string[], pt: number) => 2 * pad * 0.62 +
      Math.max(...row.map((value, i) => lines(value, colW[i] - 2 * pad, pt).length)) * lineHeight(pt);
    const space = bottom - top - headH - (toss ? 0.1 : 0);
    const total = (pt: number) => rows.reduce((n, row) => n + measure(row, pt), 0);
    const pt = [14, 13, 12].find(size => total(size) <= space) ?? 12;
    // Fill to the lowest height that still needs no extra slide, so the last one is not left with one row.
    const split = (limit: number) => {
      const parts: string[][][] = [[]];
      let used = 0;
      for (const row of rows) {
        const h = measure(row, pt);
        if (used && used + h > limit) {
          parts.push([]);
          used = 0;
        }
        parts.at(-1)!.push(row);
        used += h;
      }
      return parts;
    };
    let pages = split(space);
    for (let limit = space - 0.1; limit > space / 2 && split(limit).length === pages.length; limit -= 0.1) pages = split(limit);
    pages.forEach((entries, i) => {
      const heading = pagedTitle(title, i, pages.length);
      const { header, text, box, slide } = page(kind, heading);
      header(`${number}   ${kind === 'prenotice' ? '확정 전 예고안' : title}`, lead, heading, heading);
      if (!toss && !report) text(lead, left + 5, 1.52, width - 5, 0.36, 13, { ...sub, align: 'right' });
      const heights = entries.map(row => measure(row, pt));
      const extra = Math.min(0.14, (space - heights.reduce((a, b) => a + b, 0)) / entries.length);
      const rowH = [headH, ...heights.map(h => h + extra)];
      const h = rowH.reduce((a, b) => a + b, 0);
      const none = { type: 'none' } as const;
      const data: PptxGenJS.TableRow[] = [head.map(value => ({ text: value, options: {
        fontSize: 13, bold: true, fill: { color: toss ? white : report ? c.tint : c.dark }, color: toss || report ? c.dark : white,
      } }))];
      entries.forEach((row, j) => {
        const fill = { color: !toss && !report && j % 2 ? 'F4F6F9' : white };
        data.push(row.map((value, k) => ({ text: value, options: { fill, bold: !k, color: k ? c.ink : c.main } })));
      });
      if (toss) box(left, top - 0.1, width, h + 0.2, white, radius);
      slide.addTable(data, {
        objectName: 'AnnualChecklist', x: left + inset, y: top, w: tableW, h, colW, rowH, autoPage: false,
        fontFace, fontSize: pt, color: c.ink, margin: [pad / 2, pad, pad / 2, pad], valign: 'middle',
        border: [none, none, { color: c.line, pt: 0.8 }, none],
      });
      if (note) {
        const y = 6.5;
        if (kind === 'prenotice') box(left, y, width, 0.42, c.tint, toss ? 0.12 : 0);
        text((kind === 'prenotice' ? '' : '※ ') + note, left + 0.16, y, width - 0.32, 0.42, 13, kind === 'prenotice' ? accent : sub);
      }
    });
  }

  function closing() {
    const name = '이 페이지에 싣지 않은 것';
    const p = page('closing', name);
    const { text, box, header, badge, icon } = p;
    const notes = newYearEdition(year)?.notIncluded ?? [];
    const notice = '법적 효력은 관보와 국가법령정보센터 원문을 따릅니다.';
    if (blue) {
      blueFrame(p);
      text('원문과 최신 개정은', 0.82, 1.25, 8, 0.56, 24, bold);
      text(url.replace(/^https?:\/\//, ''), 0.82, 1.88, 8, 0.74, 33, { ...accent, link: url });
      text('에서 확인하세요.', 0.82, 2.65, 8, 0.5, 22);
      box(0.82, 3.35, 0.7, 0.042, c.main);
      text(notice, 0.82, 3.5, 8, 0.4, 14, sub);
      text(name, 0.82, 4.15, 8, 0.35, 14, accent);
      text(notes.join('\n'), 0.82, 4.6, 8, 1.87, 12, sub);
      return;
    }
    header(`${areas.length + (model.prenotices ? 5 : 4)}-1   ${name}`, notice, '어떤 내용은 빠졌나요?', notice);
    const start = report ? 2.55 : 2.02;
    const step = (5.92 - start) / notes.length;
    notes.forEach((note, i) => {
      const y = start + i * step;
      if (toss) box(left, y, width, step - 0.1, white, 0.18);
      else box(left, y + step - 0.05, width, 0.01, c.line);
      badge(toss ? '✓' : String(i + 1), left + 0.19, y + step / 2 - 0.22);
      text(note, left + 0.74, y, width - 1.02, step - 0.1);
    });
    box(left, 6.04, width, 0.72, toss ? c.main : c.tint, radius);
    icon('checklist', left + 0.19, 6.2, 0.4, toss);
    text(url, left + 0.75, 6.04, width - 1, 0.72, 16, { ...(toss ? inverse : accent), link: url });
  }

  cover();
  rates();
  overview();
  const overviewPages = slides.filter(slide => slide.kind === 'overview').length;
  model.guides?.forEach((table, i) => guide('guide', table, `1-${overviewPages + i + 1}`));
  areaGroups.forEach(({ area, cards }, i) => {
    divider(area, i + 1, cards);
    cards.forEach((item, j) => itemCard(item, `${i + 2}-${j + 1}`));
  });
  events('others', '그 밖의 개정', areas.length + 2);
  events('recap', '지난 하반기 다시 보기', areas.length + 3);
  if (model.prenotices) guide('prenotice', model.prenotices, `${areas.length + 4}-1`);
  closing();
  return { slides, warnings, accent: c.main };
}

