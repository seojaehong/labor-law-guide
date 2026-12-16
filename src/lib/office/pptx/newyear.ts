import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { NEW_YEAR_AREA_LABEL, newYearEdition } from '@/content/laws-newyear';
import { SITE_URL } from '@/lib/constants';
import { citation, fmtDate, lawGoUrl } from '@/lib/laws/format';
import { termsLine, type NewYearCard, type NewYearModel } from '@/lib/laws/newyear';
import { neutralDocProps } from './deck-common';
import { getDeckDesign, shrinkToFit, type DesignId } from './design';
import { linesOf } from './design/b3-geometry';
import { calloutHeight, drawCallout, listPages, pagedTitle, pickLayout, roomPxOf, type CalloutPart, type Page } from './design/deck';
import { bodyRoomFor, drawHead } from './design/head';
import { koSlide } from './design/lang';
import type { ListCol, ListRow } from './design/lists';

// Both buildNewYear() and the smaller, serializable page props satisfy this contract.
type EventRow = Pick<NewYearModel['others'][number], 'id' | 'date' | 'law' | 'headline'>;
export type NewYearDeckModel = Pick<NewYearModel, 'rates' | 'warnings'> & {
  items: NewYearCard[];
  others: EventRow[];
  recap: EventRow[];
};
type Options = { year: number; checked: string; today?: string; design?: DesignId };
type SlideInfo = { index: number; kind: string; title: string };

// PptxGenJS stamps core.xml and JSZip stamps every entry, including directories.
async function writeDeck(pptx: PptxGenJS): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(await pptx.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
  const path = 'docProps/core.xml';
  const core = await zip.file(path)!.async('string');
  const stamp = '2000-01-01T00:00:00Z';
  zip.file(path, core.replace(/(<dcterms:(?:created|modified)\b[^>]*>)[^<]*/g, `$1${stamp}`));
  zip.forEach((_, entry) => { entry.date = new Date(stamp); });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export async function makeNewYearPptx(model: NewYearDeckModel, { year, checked, design = 'consulting' }: Options) {
  const title = `${year}년 새해 달라지는 노동관계법령`;
  const checkedLine = `법제처 원문 기준 · ${checked} 확인`;
  const pptx = new PptxGenJS();
  neutralDocProps(pptx, title);
  const d = getDeckDesign(design);
  const { S: s } = pickLayout(pptx, '16:9', true);
  const fontFace = '맑은 고딕';
  const kit = { pptx, d, s, fontFace };
  const slides: SlideInfo[] = [];
  const warnings = [...model.warnings];
  const { type: t, colors: c } = d.tokens;
  const x = d.head.left;
  const w = d.head.right - x;
  const base = { fontFace, margin: 0, valign: 'middle' as const, color: c.ink };
  const room = roomPxOf(d, s, false);

  function page(kind: string, heading: string, meta = title): Page {
    const slide = koSlide(pptx.addSlide());
    const no = slides.length + 1;
    slides.push({ index: no, kind, title: heading });
    const box = drawHead(pptx, slide, d, s, {
      no, meta, title: heading, grow: true, fontFace, footLeft: checkedLine,
      footRight: d.head.shape === 'masthead' ? '' : String(no).padStart(2, '0'),
    });
    if (!box.titleFits || box.bottom <= box.top) warnings.push(`${no}장 제목이 칸보다 깁니다.`);
    return { slide, no, box };
  }

  const cover = koSlide(pptx.addSlide());
  slides.push({ index: 1, kind: 'cover', title });
  cover.background = { color: c.accent };
  const coverSize = shrinkToFit(title, s.x(w), s.pt(t.num), s.pt(48));
  cover.addText(title, { ...base, x: s.x(x), y: s.y(380), w: s.x(w), h: s.y(160), fontSize: coverSize.pt, bold: true, color: c.onAccent });
  cover.addShape(pptx.ShapeType.line, { x: s.x(x), y: s.y(578), w: s.x(w), h: 0, line: { color: c.onAccent, width: s.pt(d.tokens.lines.rule) } });
  cover.addText(checkedLine, { ...base, x: s.x(x), y: s.y(610), w: s.x(w), h: s.y(68), fontSize: s.pt(t.body), color: c.onAccent });

  const ratePages = Math.max(1, Math.ceil(model.rates.length / 2));
  for (let i = 0; i < ratePages; i++) {
    const { slide, box, no } = page('rates', pagedTitle('바뀌는 숫자', i, ratePages));
    const cards = model.rates.slice(i * 2, i * 2 + 2);
    const width = (w - (cards.length - 1) * 40) / cards.length;
    cards.forEach((rate, j) => {
      const left = x + j * (width + 40);
      const top = box.top / s.k + 32;
      const h = room - 80;
      const inner = width - 88;
      const pos = { ...base, x: s.x(left + 44), w: s.x(inner) };
      slide.addShape(pptx.ShapeType.rect, { x: s.x(left), y: s.y(top), w: s.x(width), h: s.y(h), fill: { color: c.surface }, line: { color: c.line, width: 0.5 } });
      slide.addText(rate.label, { ...pos, y: s.y(top + 38), h: s.y(64), bold: true, fontSize: s.pt(t.body + 8) });
      const previous = rate.previous ? `${year - 1}년   ${rate.previous}` : '';
      const current = rate.current ? `${year}년   ${rate.current}` : '';
      slide.addText(previous, { ...pos, y: s.y(top + 150), h: s.y(60), fontSize: s.pt(t.body + 4), color: c.ink2 });
      const value = previous && current ? `→  ${current}` : current;
      const size = shrinkToFit(value, pos.w, s.pt(64), s.pt(t.body));
      slide.addText(value, { ...pos, y: s.y(top + 214), h: s.y(110), bold: true, fontSize: size.pt, color: c.accentText });
      const noteH = h - 398;
      if (!size.fits || linesOf(rate.label, inner, t.body + 8, s) > 1 || linesOf(previous, inner, t.body + 4, s) > 1 || linesOf(rate.note, inner, t.body, s) * t.body * 1.4 > noteH) {
        warnings.push(`${no}장 ${rate.label} 칸의 글이 넘칠 수 있습니다.`);
      }
      slide.addText(rate.note, { ...pos, y: s.y(top + 364), h: s.y(noteH), fontSize: s.pt(t.body), valign: 'top' });
    });
  }

  function table(kind: string, heading: string, cols: ListCol[], rows: ListRow[]) {
    const notes: string[] = [];
    const pages = listPages({
      kit, code: kind, spec: { code: kind, cols }, rows, cap: 8, roomPx: room,
      emptyText: '해당하는 개정이 없습니다.', warnings: notes, overflow: [],
      newPage: (i, total) => page(kind, pagedTitle(heading, i, total)),
    });
    for (const note of notes) warnings.push(`${pages[0].no}~${pages.at(-1)!.no}장 ${note}`);
  }

  const dateCol = { key: 'date', caption: '시행일', ratio: 16, keep: true };
  const overview = Object.entries(NEW_YEAR_AREA_LABEL).flatMap(([area, label]) =>
    model.items.filter(item => item.area === area).map(item => ({
      id: item.id, cells: [{ text: label, bold: true }, { text: fmtDate(item.date) }, { text: item.title }],
    })),
  );
  table('overview', '한눈에 보기', [
    { key: 'area', caption: '분야', ratio: 20 }, dateCol, { key: 'title', caption: '제목', ratio: 64 },
  ], overview);

  for (const item of model.items) {
    const meta = `${NEW_YEAR_AREA_LABEL[item.area]}   ·   ${fmtDate(item.date)} 시행`;
    const sources = item.events.map(e => {
      const [law, source] = citation(e.law, e.promulgations[0], e.date, e.lawKind).split('\n');
      const url = lawGoUrl(e.promulgations[0]?.mst ?? null, e.date);
      return { law, source, url };
    });
    const lineH = t.note * 1.5;
    const sourceH = sources.reduce((sum, a) => sum + (linesOf(a.law, w, t.note, s) + linesOf(a.source, w, t.note, s)) * lineH + 12, 0);
    const available = bodyRoomFor(d, s, { title: item.title, grow: true }) - sourceH - 20;
    const fields = [['해당', item.who], ['할 일', item.action]];
    if (item.pending) fields.push(['하위법령 확정 전', item.pending]);
    if (item.terms?.length) fields.push(['낱말 풀이', termsLine(item.terms).slice('낱말 풀이: '.length)]);
    const tasks = fields.flatMap(([label, text], i): CalloutPart[] => [
      { text: `${label}: `, bold: true, tone: label === '하위법령 확정 전' ? 'caution' : 'accentText' },
      { text, breakLine: i < fields.length - 1 },
    ]);
    const px = t.body + 4;
    const heights = item.points.map(text => linesOf(text, w - 80, px, s) * px * 1.45 + 24);
    const needed = heights.reduce((a, b) => a + b, 0) + calloutHeight(kit, w, tasks) + 32;

    function itemPage(i: number, total: number) {
      const p = page('item', item.title, pagedTitle(meta, i, total));
      let top = p.box.bottom / s.k - sourceH;
      for (const { law, source, url } of sources) {
        for (const text of [law, source]) {
          const h = linesOf(text, w, t.note, s) * lineH;
          p.slide.addText(text, {
            ...base, x: s.x(x), y: s.y(top), w: s.x(w), h: s.y(h), fontSize: s.pt(t.note), color: c.ink2,
            ...(text === source && url ? { hyperlink: { url } } : {}),
          });
          top += h;
        }
        top += 12;
      }
      return p;
    }

    if (needed > available) {
      // Let the shared row splitter handle even a single oversized paragraph.
      const first = slides.length + 1;
      warnings.push(`${first}장 본문이 한 장을 넘어 이어서 싣습니다.`);
      listPages({
        kit, code: 'item', roomPx: available, cap: 8, emptyText: '', overflow: [], warnings,
        spec: { code: 'item', cols: [{ key: 'label', caption: '구분', ratio: 20, repeat: true }, { key: 'text', caption: '내용', ratio: 80 }] },
        rows: [...item.points.map((text, i) => [String(i + 1), text]), ...fields].map(([label, text], i) =>
          ({ id: `${first}장-${i + 1}`, cells: [{ text: label, bold: true }, { text }] })),
        newPage: itemPage,
      });
      continue;
    }

    const { slide, box } = itemPage(0, 1);
    let y = box.top / s.k + 12;
    item.points.forEach((text, i) => {
      const pos = { ...base, y: s.y(y), h: s.y(heights[i] - 18), fontSize: s.pt(px), valign: 'top' as const };
      slide.addText(String(i + 1).padStart(2, '0'), { ...pos, x: s.x(x), w: s.x(72), color: c.accentText, bold: true });
      slide.addText(text, { ...pos, x: s.x(x + 80), w: s.x(w - 80) });
      y += heights[i];
    });
    drawCallout({ ...kit, slide }, { x, y: y + 20, w }, tasks);
  }

  for (const [kind, heading] of [['others', '그 밖의 개정'], ['recap', '지난 하반기 다시 보기']] as const) {
    table(kind, heading, [dateCol, { key: 'law', caption: '법령', ratio: 30 }, { key: 'headline', caption: '한 줄 제목', ratio: 54 }],
      model[kind].map(e => ({ id: e.id, cells: [{ text: fmtDate(e.date) }, { text: e.law, bold: true }, { text: e.headline }] })));
  }

  const { slide, box, no } = page('closing', '이 페이지에 싣지 않은 것');
  let top = box.top / s.k;
  for (const line of newYearEdition(year)?.notIncluded ?? []) {
    const h = linesOf(line, w - 56, t.body, s) * t.body * 1.5;
    slide.addText(line, { ...base, x: s.x(x), y: s.y(top), w: s.x(w), h: s.y(h), fontSize: s.pt(t.body), bullet: true });
    top += h + 20;
  }
  const disclaimer = '법적 효력은 관보와 국가법령정보센터 원문을 따릅니다.';
  const url = `${SITE_URL}/laws/${year}`;
  const h = drawCallout({ ...kit, slide }, { x, y: top + 20, w }, [{ text: disclaimer, bold: true }]);
  if (top + h + 124 > box.bottom / s.k) warnings.push(`${no}장 맺음 글이 넘칠 수 있습니다.`);
  slide.addText(url, { ...base, x: s.x(x), y: s.y(top + h + 46), w: s.x(w), h: s.y(64), fontSize: s.pt(t.body), hyperlink: { url } });

  return { bytes: await writeDeck(pptx), slides, warnings };
}
