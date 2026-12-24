// TBM 카드(기본 출력) — 상태 글(허용 불가·신규·중대재해 우려)과 긴 상황·원인 글이 블록 높이를 넘지 않는다.
// 검수(rev2) 재현 입력: 위험 3건(상황 22자 · 대책 60자 · 허용 불가 · 신규 · 중대재해 우려 · 원인 · 결과). 합성 입력만.
import { describe, expect, it } from 'vitest';
import { makeTbmPptx } from '../../src/lib/office/pptx/tbm';
import { tbm } from './office-pptx-decks.fixture';
import { cellText, deckText, readDeck, shapeProblems } from './postdrop2-geometry.fixture';

type Hazard = { situation: string; measures: string[]; cause?: string; consequence?: string };
const card = (hazards: Hazard[], chips = true) => ({
  ...tbm(),
  tasks: [{
    id: 'T-1', process: '운반 작업', questions: ['통로를 확인했는가'],
    hazards: hazards.map((h, i) => ({
      id: 'H-' + i, cause: '합성시야가림', consequence: '부딪힘', ...h,
      ...(chips ? { acceptability: 'unacceptable' as const, kind: 'new' as const, seriousConcern: true } : {}),
    })),
  }],
});
const cards = (code: string) => /^T\d+$/.test(code);
const count = (s: string, part: string) => s.split(part).length - 1;
const squeeze = (s: string) => s.replace(/\s+/g, '');

const situation22 = '운반차가 보행 통로를 가로질러 지나감임임';
const measure60 = '운반차 통로와 보행 통로를 난간으로 나누고 교차 지점에 반사경을 달아 서로 보이게 하며 신호수를 둔다임임임임';

describe('TBM 카드 — 상태 글·긴 글 높이', () => {
  for (const layout of ['A4', '16:9'] as const) {
    it(`${layout} 위험 3건에 상태 글 셋이 붙어도 블록 안의 글이 다음 블록과 겹치지 않는다`, async () => {
      expect(situation22).toHaveLength(22);
      expect(measure60).toHaveLength(60);
      const r = await makeTbmPptx(card([0, 1, 2].map(() => ({ situation: situation22, measures: [measure60] }))), { layout });
      const deck = await readDeck(r);
      expect(shapeProblems(deck, cards)).toEqual([]);
      const all = squeeze(deckText(deck));
      // 대책은 카드에 남든 다음 장 표로 가든 원문 그대로 세 번
      expect(count(all, squeeze(measure60))).toBe(3);
      expect(count(all, '중대재해우려')).toBe(3);
    });

    it(`${layout} 상태 글 때문에 상황 문단이 한 줄 늘면 그만큼 대책 자리를 줄여 잰다 — 넘치는 대책은 다음 장 표로`, async () => {
      // 16:9 는 블록이 낮아 대책 세 줄, A4 는 네 줄에서 상태 글 한 줄이 넘침을 가른다
      const measure = '통로분리함 '.repeat(layout === 'A4' ? 22 : 16).trim();
      const r = await makeTbmPptx(card([0, 1, 2].map(() => ({ situation: situation22, measures: [measure] }))), { layout });
      const deck = await readDeck(r);
      expect(shapeProblems(deck, cards)).toEqual([]);
      expect(count(squeeze(deckText(deck)), squeeze(measure))).toBe(3);
      // 상태 글이 없으면 같은 대책이 카드에 그대로 든다(예전 배치)
      const plain = await makeTbmPptx(card([0, 1, 2].map(() => ({ situation: situation22, measures: [measure] })), false), { layout });
      expect(plain.slides.filter((s) => s.code === 'T1')).toHaveLength(1);
      expect(shapeProblems(await readDeck(plain), cards)).toEqual([]);
    });

    it(`${layout} 상황·원인이 여러 줄이면 블록 높이를 글에 맞추고, 한 장에 다 안 들면 「(계속)」 장으로 넘긴다`, async () => {
      const situation = '적재함에서 내린 자재를 임시 보관 구역으로 옮기는 동안 운반차와 보행자가 같은 통로를 함께 쓴다 '.repeat(3).trim();
      const cause = '통로 폭이 좁고 모퉁이에서 서로 보이지 않으며 바닥 표시가 지워져 있다 '.repeat(3).trim();
      const r = await makeTbmPptx(card([0, 1, 2].map(() => ({ situation, cause, measures: ['통로 분리'] }))), { layout });
      const deck = await readDeck(r);
      expect(shapeProblems(deck, cards)).toEqual([]);
      const all = squeeze(deckText(deck));
      expect(count(all, squeeze(situation))).toBe(3);
      expect(count(all, squeeze(cause))).toBe(3);
      expect(count(all, '통로분리')).toBe(3);
      expect(deck.slides.filter((s) => s.code === 'T1').length).toBeGreaterThan(1);
      expect(deckText(deck)).toContain('(계속)');
    });

    it(`${layout} 40줄 상황은 줄이지 않고 줄 경계에서 이어지는 블록으로 나눈다`, async () => {
      const situation = '휑\n'.repeat(39) + '휑휑';
      const r = await makeTbmPptx(card([{ situation, measures: ['통로 분리'] }]), { layout });
      const deck = await readDeck(r);
      expect(shapeProblems(deck, cards)).toEqual([]);
      const body = deck.slides.filter((s) => s.code === 'T1').map((s) => cellText(s.xml)).join('\n');
      // 장 제목·대책 표에는 상황 글이 없다 — 카드 블록에만 41자
      expect(count(body, '휑')).toBe(41);
      expect(count(body, '합성시야가림')).toBe(1);
      expect(count(body, '중대재해 우려')).toBe(1);
      expect(body).toContain('(계속)');
      expect(r.warnings?.some((w) => w.includes('T1') && w.includes('이어지는')), '나눔 경고').toBe(true);
    });
  }

  it('대책 표가 바로 다음 장일 때는 기존 안내를 유지한다', async () => {
    const deck = await readDeck(await makeTbmPptx(card([
      { situation: '접촉', measures: ['반사경 '.repeat(54)] },
    ], false)));
    expect(deck.slides[1].title).toMatch(/— 대책$/);
    expect(cellText(deck.slides[0].xml)).toContain('다음 장의 대책 표 참조');
  });

  it('대책 표가 여러 장 뒤에 있으면 안내와 두 번째 위험의 넘침 위치가 실제 장과 맞는다', async () => {
    const result = await makeTbmPptx(card([
      { situation: '접촉', measures: ['반사경 '.repeat(54)] },
      { situation: '굴\n'.repeat(39) + '마지막', measures: ['통로 분리'] },
    ], false));
    const deck = await readDeck(result);
    const table = deck.slides.find(s => s.title.endsWith('— 대책'))!;
    expect(table.no).toBeGreaterThan(2);
    expect.soft(cellText(deck.slides[0].xml)).toContain('뒤쪽 대책 표');
    const second = deck.slides.find(s => cellText(s.xml).includes('굴'))!;
    expect(second.no).toBeGreaterThan(1);
    expect(result.overflowEstimates.find(x => x.ref === 'H-1' && x.field === 'situation')?.slide).toBe(second.no);
  });

  it('짧은 카드는 그대로 — 작업마다 한 장, 이어지는 장 없음', async () => {
    const r = await makeTbmPptx(card([0, 1, 2].map((i) => ({ situation: '끼임 위험 ' + i, measures: ['덮개 설치'] })), false));
    expect(r.slides.filter((s) => s.code === 'T1')).toHaveLength(1);
    const deck = await readDeck(r);
    expect(shapeProblems(deck, cards)).toEqual([]);
    expect(deckText(deck)).not.toContain('(계속)');
  });

  it('공백 없는 상황 500자를 블록마다 소비하고 한 번씩만 싣는다', async () => {
    const situation = '가'.repeat(500);
    const deck = await readDeck(await makeTbmPptx({
      ...tbm(), tasks: [{ id: 'T', process: '운반', hazards: [{ id: 'H', situation, measures: ['통로 분리'] }] }],
    }));
    const pieces = deck.slides.map(s => cellText(s.xml).match(/가{2,}/g)?.join('')).filter(Boolean);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.join('')).toBe(situation);
    expect(shapeProblems(deck, cards)).toEqual([]);
  });

  it('카드 한 장을 넘는 상황 글은 200조각 상한에서 멈춘다', async () => {
    await expect(makeTbmPptx(card([{ situation: '가\n'.repeat(6000) + '끝', measures: ['통로 분리'] }]))).rejects.toMatchObject({ code: 'WORKLOAD_TOO_LARGE' });
  });
});
