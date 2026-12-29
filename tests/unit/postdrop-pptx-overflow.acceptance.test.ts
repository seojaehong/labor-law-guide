import { describe, expect, it } from 'vitest';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { makeEducationPptx } from '../../src/lib/office/pptx/education';
import { capacityOf, makeMeetingPptx, textUnits } from '../../src/lib/office/pptx/meeting';
import { makeTbmPptx } from '../../src/lib/office/pptx/tbm';
import { educationBare, meetingFinalEmpty, meetingPreEmpty, tbm } from './office-pptx-decks.fixture';
import { deckSize, deckSlides } from './office-pptx-photo.fixture';

const PT = 12700;
const INCH = 914400;
type Box = { x: number; y: number; w: number; h: number };
type Deck = {
  ok: boolean;
  errors?: string[];
  bytes?: Uint8Array;
  slides: { no: number; code: string }[];
};

async function readDeck(result: Deck) {
  expect(result.ok, result.errors?.join('\n')).toBe(true);
  const bytes = result.bytes!;
  const [xmls, size] = await Promise.all([deckSlides(bytes), deckSize(bytes)]);
  expect(xmls.length).toBeGreaterThan(0);
  expect(xmls).toHaveLength(result.slides.length);
  const slides = xmls.map((xml, i) => ({ xml, no: i + 1, code: result.slides[i].code }));
  return { slides, width: Math.round(size.w * INCH), height: Math.round(size.h * INCH) };
}

function box(xml: string): Box {
  const off = xml.match(/<a:off x="(-?\d+)" y="(-?\d+)"/);
  const ext = xml.match(/<a:ext cx="(-?\d+)" cy="(-?\d+)"/);
  if (!off || !ext) throw new Error('Missing slide geometry (off/ext)');
  return { x: +off[1], y: +off[2], w: +ext[1], h: +ext[2] };
}

function checkBounds(b: Box, page: { width: number; height: number }, label: string) {
  expect.soft(b.x >= 0 && b.y >= 0 && b.w > 0 && b.h > 0, label).toBe(true);
  expect.soft(b.x + b.w, label + ' 오른쪽(EMU)').toBeLessThanOrEqual(page.width);
  expect.soft(b.y + b.h, label + ' 아래쪽(EMU)').toBeLessThanOrEqual(page.height);
}

// Join runs within one paragraph only. A new paragraph must not hide a split sentence.
const text = (xml: string) => [...xml.matchAll(/<a:t\b[^>]*>([^<]*)<\/a:t>/g)].map(m => m[1]).join('');
const paragraphs = (xml: string) => xml.match(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/g) ?? [];

// Same ko-KR wrapping and line height as office-pptx-design-overflow.test.ts.
// Its helpers are local to that suite. Importing the suite would run unrelated tests.
function lines(s: string, capacity: number) {
  let count = 1, used = 0;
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

function textHeight(xml: string, width: number) {
  let height = 0;
  for (const p of paragraphs(xml)) {
    const s = text(p).trimEnd();
    if (!s) continue;
    const pt = Math.max(...[...p.matchAll(/ sz="(\d+)"/g)].map(m => +m[1] / 100));
    if (!(pt > 0 && width > 0)) throw new Error('Missing text size or width: ' + s.slice(0, 16));
    const spacing = Number(p.match(/<a:spcPct val="(\d+)"/)?.[1] ?? 100000) / 100000;
    const capacity = capacityOf(width / INCH, pt, 1);
    for (const line of s.split(/\r?\n/)) {
      // Rounding capacity down can wrap a two-digit label even when two full ems fit.
      const count = line.length * pt * PT <= width ? 1 : lines(line, capacity);
      height += count * 1.2 * pt * spacing;
    }
  }
  return Math.round(height * PT);
}

// A4 card and its five labels, measured in EMU from the unmodified public pre deck.
const shortCard = [
  [411480, 1097280, 4796028, 2752344],
  [411480, 1097280, 64008, 2752344],
  [640080, 1234440, 594360, 256032],
  [1325880, 1234440, 3698748, 256032],
  [640080, 1554480, 4384548, 457200],
  [640080, 2011680, 4384548, 1517904],
  [640080, 3547872, 4384548, 228600],
];

it('P1 검토안은 20·40자 카드 배치를 유지하고 60·90·140자도 원문과 원인을 겹침 없이 싣는다', async () => {
  for (const n of [20, 40, 60, 90, 140]) {
    const situation = '현장통로작업중이동장비와접촉위험발생'.repeat(10).slice(0, n);
    const cause = '합성시야가림';
    const hazards = [{ id: 'H-1', situation, cause, consequence: '부딪힘', kind: 'new' }];
    const deck = await readDeck(await makeMeetingPptx({ ...meetingPreEmpty(), hazards }, { kind: 'pre' }));
    const cards = deck.slides.filter(s => s.code === 'P6');
    const matching = cards.filter(s => text(s.xml).includes(situation) && text(s.xml).includes(cause));
    expect.soft(matching, n + '자 위험과 원인이 같은 장에 원문으로 남아야 함').toHaveLength(1);
    if (n <= 40) {
      expect(cards.map(s => s.no)).toEqual([6]);
      const shapes = cards[0].xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g) ?? [];
      const body = shapes.map(box).filter(b => b.y >= 1097280 && b.y < 7104888);
      expect(body.map(b => [b.x, b.y, b.w, b.h]), n + '자 배치').toEqual(shortCard);
    }
    for (const { xml, no } of deck.slides) {
      const label = n + '자 ' + no + '장 ';
      const boxes = (xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g) ?? []).filter(sp => text(sp).trim()).map(sp => {
        const b = box(sp);
        const name = text(sp).slice(0, 12).trimEnd();
        checkBounds(b, deck, label + name);
        const need = textHeight(sp, b.w);
        // Centered headings include vertical padding. Top-aligned cards must
        // reserve at least their declared extent, even when text wraps beyond it.
        const centered = /<a:bodyPr\b[^>]*anchor="ctr"/.test(sp);
        const y = centered ? b.y + (b.h - need) / 2 : b.y;
        const occupied = { ...b, y, h: centered ? need : Math.max(b.h, need), name };
        checkBounds(occupied, deck, label + name + ' 줄바꿈 후');
        return occupied;
      });
      for (const [i, a] of boxes.entries()) {
        for (const b of boxes.slice(i + 1)) {
          if (a.x + a.w <= b.x || b.x + b.w <= a.x) continue;
          const overlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
          expect.soft(overlap / PT, label + a.name + ' × ' + b.name + ' 겹침(pt)').toBeLessThanOrEqual(0);
        }
      }
    }
  }
});

function readTable(frame: string) {
  const b = box(frame);
  const widths = [...frame.matchAll(/<a:gridCol w="(\d+)"/g)].map(m => +m[1]);
  expect(widths.length).toBeGreaterThan(0);
  let height = 0;
  const rows = [...frame.matchAll(/<a:tr h="(\d+)"[^>]*>([\s\S]*?)<\/a:tr>/g)].map(tr => {
    // A zero row height means PowerPoint expands it to fit the tallest cell.
    let rowHeight = +tr[1], column = 0;
    const cells = (tr[2].match(/<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/g) ?? []).map(tc => {
      const span = Number(tc.match(/gridSpan="(\d+)"/)?.[1] ?? 1);
      const width = widths.slice(column, column + span).reduce((a, w) => a + w, 0);
      column += span;
      const props = tc.match(/<a:tcPr\b[^>]*>/)?.[0] ?? '';
      const margin = (side: string) => Number(props.match(new RegExp('mar' + side + '="(\\d+)"'))?.[1] ?? 0);
      const needed = textHeight(tc, width - margin('L') - margin('R')) + margin('T') + margin('B');
      rowHeight = Math.max(rowHeight, needed);
      return paragraphs(tc).map(text).join('\n');
    });
    height += rowHeight;
    return cells;
  });
  expect(rows.length).toBeGreaterThan(0);
  return { rows, bounds: { ...b, w: Math.max(b.w, widths.reduce((a, w) => a + w, 0)), h: Math.max(b.h, height) } };
}

function actionDeck(kind: string, measures: string[]) {
  // Edited rows and legacy rows without origin both arrive as full user text.
  const edited = { origin: { measureEdited: true } };
  const hazards = measures.map((measure, i) => ({
    id: 'H-' + i, situation: '운반 위험 ' + i, cause: '시야 가림', consequence: '부딪힘',
    kind: 'new' as const, measures: [measure], ...(i % 2 ? {} : edited),
  }));
  if (kind === 'TBM') {
    // TBM has at most three hazards per task. Exercise one hazard with many measures.
    const tasks = [{ id: 'T-1', process: '운반 작업', hazards: [{ ...hazards[0], measures }] }];
    return makeTbmPptx({ ...tbm(), tasks }, { design: 'quiet' });
  }
  if (kind === '교육') return makeEducationPptx({ ...educationBare(), hazards }, { topN: 12 });
  const snapshot = {
    ...meetingFinalEmpty(), prior: [],
    hazards: hazards.map(({ id, situation, cause, consequence, kind }) => ({ id, situation, cause, consequence, kind })),
    actions: hazards.map((h, i) => ({
      id: 'A-' + i, targetId: h.id, measure: measures[i], owner: '담당' + i, due: '2027-01-10',
      ...(i % 2 ? {} : edited),
    })),
  };
  return kind === '확정본' ? makeMeetingPptx(snapshot, { kind: 'final' }) : makeBroadcastPptx(snapshot);
}

describe('P2 대책 1·5·12개, 각 30~80자', () => {
  for (const [kind, codes] of [['TBM', ['T1']], ['교육', ['E3']], ['확정본', ['F4', 'F7']], ['전파본', ['B3']]] as const) {
    it(kind + '은 대책을 행 단위로 넘기고 머리행과 원문을 보존하며 모든 표가 장 안에 있다', async () => {
      for (const n of [1, 5, 12]) {
        const measures = Array.from({ length: n }, (_, i) => {
          const zone = '제' + String(i + 1).padStart(2, '0') + '구역';
          return n === 1 ? zone + ' 작업 전 이동 통로의 차단 시설을 확인한다.'
            : zone + '에서 안전관리담당자는 지게차운전원과 작업 시작 전에 비상정지장치의 작동 상태와 이동통로의 차단 시설을 직접 확인하고 점검표에 기록한다.';
        });
        const deck = await readDeck(await actionDeck(kind, measures));
        const label = kind + ' ' + n + '개 ';
        const tables = deck.slides.flatMap(({ xml, no, code }) =>
          (xml.match(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g) ?? []).filter(g => g.includes('<a:tbl>')).map(g => {
            const { bounds, rows } = readTable(g);
            checkBounds(bounds, deck, label + code + ' ' + no + '장 ' + rows[0].join('·'));
            return { code, no, rows };
          }));
        for (const code of codes) {
          const parts = tables.filter(t => t.code === code && !t.rows[0].includes('서명'));
          expect(parts.length, label + code + ' 대책 표').toBeGreaterThan(0);
          const header = parts[0].rows[0];
          const column = header.findIndex(cell => cell.startsWith('대책'));
          expect(column, label + code + ' 대책 열').toBeGreaterThanOrEqual(0);
          if (n === 12) expect.soft(new Set(parts.map(t => t.no)).size, label + code + ' 장 나눔').toBeGreaterThan(1);
          const cells = parts.flatMap(({ no, rows }) => {
            expect.soft(rows[0], label + no + '장 머리행').toEqual(header);
            expect.soft(rows.length, label + no + '장 본문').toBeGreaterThan(1);
            return rows.slice(1).map(row => row[column]);
          });
          // Compare individual cells, never the concatenation of successive rows or slides.
          const actual = cells.flatMap(cell => cell.split(/\s+\/\s+/));
          const broken = measures.filter(m => actual.filter(value => value === m).length !== 1);
          expect.soft(broken.map(m => m.slice(0, 5)), label + code + ' 분할·변경·누락·중복').toEqual([]);
          expect.soft(actual.length, label + code + ' 대책 수').toBe(n);
        }
      }
    });
  }
});
