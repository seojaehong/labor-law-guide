// 넘침·겹침 판정 도우미 — postdrop-pptx-overflow.acceptance.test.ts 의 계산을 그대로 옮긴 것(그 파일은 고치지도 가져오지도 않는다).
// 단언 대신 어긋난 것의 목록을 돌려준다(시험이 `toEqual([])` 로 본다). 합성 입력 전용.
import { expect } from 'vitest';
import { capacityOf, textUnits } from '../../src/lib/office/pptx/meeting';
import { deckSize, deckSlides } from './office-pptx-photo.fixture';

export const PT = 12700;
export const INCH = 914400;
export type Box = { x: number; y: number; w: number; h: number };
export type DeckResult = { ok: boolean; errors?: string[]; bytes?: Uint8Array; slides: { no: number; code: string; title?: string }[]; warnings?: string[] };
export type ReadDeck = { slides: { xml: string; no: number; code: string; title: string }[]; width: number; height: number };

export async function readDeck(result: DeckResult): Promise<ReadDeck> {
  expect(result.ok, result.errors?.join('\n')).toBe(true);
  const bytes = result.bytes!;
  const [xmls, size] = await Promise.all([deckSlides(bytes), deckSize(bytes)]);
  expect(xmls).toHaveLength(result.slides.length);
  const slides = xmls.map((xml, i) => ({ xml, no: i + 1, code: result.slides[i].code, title: result.slides[i].title ?? '' }));
  return { slides, width: Math.round(size.w * INCH), height: Math.round(size.h * INCH) };
}

export function box(xml: string): Box {
  const off = xml.match(/<a:off x="(-?\d+)" y="(-?\d+)"/);
  const ext = xml.match(/<a:ext cx="(-?\d+)" cy="(-?\d+)"/);
  if (!off || !ext) throw new Error('Missing slide geometry (off/ext)');
  return { x: +off[1], y: +off[2], w: +ext[1], h: +ext[2] };
}

const outside = (b: Box, page: { width: number; height: number }) =>
  !(b.x >= 0 && b.y >= 0 && b.w > 0 && b.h > 0) || b.x + b.w > page.width || b.y + b.h > page.height;

// 한 문단 안의 런만 잇는다 — 문단이 바뀐 자리에서 잘린 문장을 숨기지 않게.
export const text = (xml: string) => [...xml.matchAll(/<a:t\b[^>]*>([^<]*)<\/a:t>/g)].map((m) => m[1]).join('');
export const paragraphs = (xml: string) => xml.match(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/g) ?? [];
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
/** 글 상자·표 칸의 글 — 문단과 줄바꿈(a:br)은 '\n' */
export const cellText = (xml: string) => paragraphs(xml).map((p) => unescape(text(p.replace(/<a:br\b[^>]*\/>/g, '<a:t>\n</a:t>')))).join('\n');

function lines(s: string, capacity: number) {
  let count = 1;
  let used = 0;
  for (const word of s.split(' ')) {
    const units = textUnits(word);
    const need = used ? used + 0.55 + units : units;
    if (need <= capacity) used = need;
    else {
      const chunks = Math.ceil(units / capacity);
      count += (used ? 1 : 0) + chunks - 1;
      used = units - (chunks - 1) * capacity;
    }
  }
  return count;
}

export function textHeight(xml: string, width: number) {
  let height = 0;
  for (const p of paragraphs(xml)) {
    const s = text(p.replace(/<a:br\b[^>]*\/>/g, '<a:t>\n</a:t>')).trimEnd();
    if (!s) continue;
    // 글자 크기 = 문단 안 런(a:rPr)에서 가장 큰 값. 문단 끝 표식(a:endParaRPr)은 세지 않는다 — PptxGenJS 는 글 상자 첫 런의 크기를
    // 모든 문단의 끝 표식에 적는데, PowerPoint 실측(261223 BoundHeight: TBM 블록 41.8pt = 17pt 한 줄 + 12pt 한 줄)에서 끝 표식 크기는 줄 높이를 키우지 않았다.
    const runs = [...p.matchAll(/<a:rPr\b[^>]* sz="(\d+)"/g)];
    const pt = Math.max(...(runs.length ? runs : [...p.matchAll(/ sz="(\d+)"/g)]).map((m) => +m[1] / 100));
    if (!(pt > 0 && width > 0)) throw new Error('Missing text size or width: ' + s.slice(0, 16));
    const spacing = Number(p.match(/<a:spcPct val="(\d+)"/)?.[1] ?? 100000) / 100000;
    const capacity = capacityOf(width / INCH, pt, 1);
    for (const line of s.split(/\r?\n/)) {
      const count = line.length * pt * PT <= width ? 1 : lines(line, capacity);
      height += count * 1.2 * pt * spacing;
    }
  }
  return Math.round(height * PT);
}

export function readTable(frame: string) {
  const b = box(frame);
  const widths = [...frame.matchAll(/<a:gridCol w="(\d+)"/g)].map((m) => +m[1]);
  let height = 0;
  const rows = [...frame.matchAll(/<a:tr h="(\d+)"[^>]*>([\s\S]*?)<\/a:tr>/g)].map((tr) => {
    let rowHeight = +tr[1];
    let column = 0;
    const cells = (tr[2].match(/<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/g) ?? []).map((tc) => {
      const span = Number(tc.match(/gridSpan="(\d+)"/)?.[1] ?? 1);
      const width = widths.slice(column, column + span).reduce((a, w) => a + w, 0);
      column += span;
      const props = tc.match(/<a:tcPr\b[^>]*>/)?.[0] ?? '';
      const margin = (side: string) => Number(props.match(new RegExp('mar' + side + '="(\\d+)"'))?.[1] ?? 0);
      rowHeight = Math.max(rowHeight, textHeight(tc, width - margin('L') - margin('R')) + margin('T') + margin('B'));
      return cellText(tc);
    });
    height += rowHeight;
    return cells;
  });
  return { rows, bounds: { ...b, w: Math.max(b.w, widths.reduce((a, w) => a + w, 0)), h: Math.max(b.h, height) } };
}

export type DeckTable = { no: number; code: string; title: string; rows: string[][]; bounds: Box };
export function deckTables(deck: ReadDeck): DeckTable[] {
  return deck.slides.flatMap(({ xml, no, code, title }) =>
    (xml.match(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g) ?? []).filter((g) => g.includes('<a:tbl>')).map((g) => ({ no, code, title, ...readTable(g) })));
}

/** 장 밖으로 나간 표 — 「코드 장 아래쪽pt」 */
export function tablesOutside(deck: ReadDeck): string[] {
  return deckTables(deck).filter((t) => outside(t.bounds, deck)).map((t) => `${t.code} ${t.no}장 표 아래 ${Math.round((t.bounds.y + t.bounds.h) / PT)}pt > ${Math.round(deck.height / PT)}pt`);
}

/** 글 상자(표 제외) — 줄바꿈까지 넣은 실제 높이로 장 밖·서로 겹침을 찾는다 */
export function shapeProblems(deck: ReadDeck, only?: (code: string) => boolean): string[] {
  const out: string[] = [];
  for (const { xml, no, code } of deck.slides) {
    if (only && !only(code)) continue;
    const boxes = (xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g) ?? []).filter((sp) => text(sp).trim()).map((sp) => {
      const b = box(sp);
      const name = text(sp).slice(0, 12).trimEnd();
      const need = textHeight(sp, b.w);
      const centered = /<a:bodyPr\b[^>]*anchor="ctr"/.test(sp);
      const y = centered ? b.y + (b.h - need) / 2 : b.y;
      const occupied = { ...b, y, h: centered ? need : Math.max(b.h, need), name };
      if (outside(b, deck) || outside(occupied, deck)) out.push(`${code} ${no}장 「${name}」 장 밖(아래 ${Math.round((occupied.y + occupied.h) / PT)}pt)`);
      return occupied;
    });
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) {
        if (a.x + a.w <= b.x || b.x + b.w <= a.x) continue;
        const overlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (overlap > 0) out.push(`${code} ${no}장 「${a.name}」×「${b.name}」 겹침 ${(overlap / PT).toFixed(1)}pt`);
      }
    }
  }
  return out;
}

/** 덱 전체의 보이는 글(장 순서) */
export const deckText = (deck: ReadDeck) => deck.slides.map((s) => cellText(s.xml)).join('\n');
