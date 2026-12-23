// 회의 전 검토안 P6 카드 — 위험 문장이 여러 줄(띄어쓰기·줄바꿈)이거나 본문이 길어도 글 상자가 서로 겹치지 않고 장 안에 있다.
// 검수(rev·rev2) 재현 입력: 띄어쓰기로 세 줄이 되는 40자 · '위험상황\n'×27(28줄) · 70줄 제목. 합성 입력만.
import { describe, expect, it } from 'vitest';
import { makeMeetingPptx } from '../../src/lib/office/pptx/meeting';
import { meetingPreEmpty } from './office-pptx-decks.fixture';
import { box, cellText, PT, readDeck, shapeProblems, tablesOutside } from './postdrop2-geometry.fixture';

type Extra = { cause?: string; consequence?: string; measures?: { technical?: string; education?: string; management?: string } };
const pre = (situations: string[], extra: Extra = {}) => ({
  ...meetingPreEmpty(),
  hazards: situations.map((situation, i) => ({ id: 'H-' + i, situation, cause: '합성시야가림', consequence: '부딪힘', kind: 'new' as const, ...extra })),
});
const count = (s: string, part: string) => s.split(part).length - 1;
const p6 = (code: string) => code === 'P6';

const spaced40 = '갑'.repeat(12) + ' ' + '을'.repeat(14) + ' ' + '병'.repeat(12);
const lines28 = '위험상황\n'.repeat(27) + '위험상황임';
const lines70 = '굴\n'.repeat(69) + '굴굴';

describe('P6 검토안 카드 — 여러 줄 제목', () => {
  for (const layout of ['A4', '16:9'] as const) {
    it(`${layout} 띄어쓰기로 세 줄이 되는 40자 제목은 원인 줄과 겹치지 않는다`, async () => {
      const deck = await readDeck(await makeMeetingPptx(pre([spaced40]), { kind: 'pre', layout }));
      expect(shapeProblems(deck, p6)).toEqual([]);
      expect(deck.slides.filter((s) => s.code === 'P6').map((s) => cellText(s.xml)).join('\n')).toContain(spaced40);
    });

    it(`${layout} 28줄(140자) 제목은 줄이지 않고 이어지는 카드로 넘겨 겹침·넘침이 없다`, async () => {
      const r = await makeMeetingPptx(pre([lines28]), { kind: 'pre', layout });
      const deck = await readDeck(r);
      expect(shapeProblems(deck, p6)).toEqual([]);
      const all = deck.slides.filter((s) => s.code === 'P6').map((s) => cellText(s.xml)).join('\n');
      expect(count(all, '위험상황'), '제목 28줄 전부').toBe(28);
      expect(count(all, '합성시야가림'), '원인 한 번').toBe(1);
    });

    it(`${layout} 70줄 제목은 여러 카드에 이어 싣고 「(계속)」을 적는다`, async () => {
      const r = await makeMeetingPptx(pre([lines70]), { kind: 'pre', layout });
      const deck = await readDeck(r);
      expect(shapeProblems(deck, p6)).toEqual([]);
      const all = deck.slides.filter((s) => s.code === 'P6').map((s) => cellText(s.xml)).join('\n');
      expect(count(all, '굴'), '제목 71자 전부').toBe(71);
      expect(count(all, '합성시야가림'), '원인 한 번').toBe(1);
      expect(all).toContain('(계속)');
      expect(r.warnings?.some((w) => w.includes('P6') && w.includes('이어지는 카드')), '나눔 경고').toBe(true);
    });

    it(`${layout} 제목은 짧고 원인·대책이 긴 카드도 번호 줄과 겹치지 않는다`, async () => {
      const cause = '통로 폭이 좁아 운반차와 보행자가 같은 길을 쓴다 '.repeat(8).trim();
      const technical = '운반차 통로와 보행 통로를 난간으로 나누고 교차 지점에 반사경과 경광등을 단다 '.repeat(10).trim();
      const deck = await readDeck(await makeMeetingPptx(pre(['운반차 접촉', '적재물 낙하'], { cause, measures: { technical, education: '작업 전 교육', management: '점검표 기록' } }), { kind: 'pre', layout }));
      expect(shapeProblems(deck, p6)).toEqual([]);
      const all = deck.slides.filter((s) => s.code === 'P6').map((s) => cellText(s.xml)).join('\n').replace(/\s+/g, '');
      expect(count(all, cause.replace(/\s+/g, '')), '원인 원문 두 건').toBe(2);
      expect(count(all, technical.replace(/\s+/g, '')), '대책 원문 두 건').toBe(2);
    });
  }

  it('빈 제목 첫 카드의 원인 좌표는 A4 158.4pt다', async () => {
    const deck = await readDeck(await makeMeetingPptx(pre(['']), { kind: 'pre', layout: 'A4' }));
    const xml = deck.slides.find(s => p6(s.code))!.xml;
    const shapes = xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g) ?? [];
    expect(box(shapes.find(s => cellText(s).includes('합성시야가림'))!).y / PT).toBeCloseTo(158.4);
  });

  it('원인 라벨과 긴 값의 시작을 한 카드에 싣는다', async () => {
    const deck = await readDeck(await makeMeetingPptx(pre(['단순'], { cause: '원'.repeat(2000) }), { kind: 'pre' }));
    const slides = deck.slides.filter(s => p6(s.code));
    const shapes = slides.flatMap(s => s.xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g) ?? []).map(cellText);
    expect(shapes.find(s => s.startsWith('원인'))).toMatch(/^원인\s+원+/);
    expect(count(shapes.join(''), '원')).toBe(2001);
    expect(shapeProblems(deck, p6)).toEqual([]);
  });

  it('두 줄까지의 제목과 짧은 본문은 2×2 카드 그대로 — 한 장에 네 건', async () => {
    const r = await makeMeetingPptx(pre(['위험 하나', '갑'.repeat(40), '위험 셋', '을'.repeat(26) + ' ' + '병'.repeat(13)]), { kind: 'pre' });
    expect(r.slides.filter((s) => s.code === 'P6')).toHaveLength(1);
    expect(shapeProblems(await readDeck(r), p6)).toEqual([]);
  });

  it('카드 한 장을 넘는 제목은 200조각 상한에서 멈춘다', async () => {
    await expect(makeMeetingPptx(pre(['가\n'.repeat(6000) + '끝']), { kind: 'pre' })).rejects.toMatchObject({ code: 'WORKLOAD_TOO_LARGE' });
  });
});

describe('P6 검토안 — editorial(형제 경로, 기존 동작 고정)', () => {
  it('70줄 제목도 표가 장 안에 있다', async () => {
    const deck = await readDeck(await makeMeetingPptx(pre([lines70]), { kind: 'pre', design: 'editorial' }));
    expect(tablesOutside(deck)).toEqual([]);
  });
});
