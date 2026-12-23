// 전파본(editorial·consulting) 기한별 열 — 좁은 5열 폭에서 대책 한 건이 장을 넘겨 잘리면 그 묶음의 열 수를 줄여(기한별로 장을 나눠) 문장을 온전히 싣는다.
// 검수(rev2) 재현 입력: 대책 5건·기한 5개, 첫 대책이 긴 글. 합성 입력만.
import { describe, expect, it } from 'vitest';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { meetingFinalEmpty } from './office-pptx-decks.fixture';
import { cellText, readDeck, type DeckResult } from './postdrop2-geometry.fixture';

const snapshot = (measures: string[]) => ({
  ...meetingFinalEmpty(), prior: [],
  hazards: [{ id: 'H-0', situation: '운반 위험', cause: '시야 가림', consequence: '부딪힘', kind: 'new' as const }],
  actions: measures.map((measure, i) => ({ id: 'A-' + i, targetId: 'H-0', measure, owner: '담당' + i, due: '2027-01-1' + i })),
});
const shorts = ['통로 분리', '반사경 설치', '신호수 배치', '바닥 표시'];
/** 기한별 열 장(위험요인별 조치 계획 앞)의 글 상자마다 글 */
async function deadlineShapes(r: DeckResult): Promise<string[][]> {
  const deck = await readDeck(r);
  return deck.slides
    .filter((s) => s.code === 'B3' && s.title.startsWith('이번에 정한 대책'))
    .map((s) => (s.xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g) ?? []).map((sp) => cellText(sp)).filter((t) => t.trim()));
}
const squeeze = (s: string) => s.replace(/\s+/g, '');
const prose = '첫머리 ' + '운반차 통로와 보행 통로를 난간으로 나누고 교차 지점마다 반사경과 경광등을 달아 서로 보이게 한다 '.repeat(8) + '끝맺음';

describe('전파본 기한별 열 — 긴 대책', () => {
  for (const design of ['editorial', 'consulting'] as const) {
    it(`${design}: 5열 폭에서 잘리던 ${prose.length}자 대책은 열 수를 줄여 한 덩이로 싣는다`, async () => {
      const r = await makeBroadcastPptx(snapshot([prose, ...shorts]), { design });
      const pages = await deadlineShapes(r);
      const holding = pages.flat().filter((t) => t.includes('첫머리') || t.includes('끝맺음'));
      expect(holding, '대책 글 상자 하나').toHaveLength(1);
      expect(squeeze(holding[0])).toBe(squeeze(prose));
      expect(r.warnings?.filter((w) => w.includes('조각으로 나눠')) ?? []).toEqual([]);
      expect(r.warnings?.some((w) => w.includes('B3') && w.includes('열 수를 줄여')), '열 수 줄임 경고').toBe(true);
      // 기한 다섯 개와 나머지 대책은 모두 실린다
      const all = pages.flat().join('\n');
      for (const m of shorts) expect(all).toContain(m);
      for (let i = 0; i < 5; i++) expect(all).toContain('담당' + i);
    });

    it(`${design}: 한 열 전체 폭으로도 한 장에 안 드는 40줄 대책은 지금처럼 줄 경계에서 나눈다`, async () => {
      const lines = '곰\n'.repeat(39) + '솔솔';
      const r = await makeBroadcastPptx(snapshot([lines, ...shorts]), { design });
      const pages = await deadlineShapes(r);
      const all = pages.flat().join('\n');
      expect(all.split('곰').length - 1).toBe(39);
      expect(all).toContain('솔솔');
      expect(r.warnings?.some((w) => w.includes('조각으로 나눠'))).toBe(true);
      // 열 수를 줄여도 얻는 것이 없으니 다섯 열 그대로 — 다른 기한 네 개가 뒷장으로 밀리지 않는다
      expect(r.warnings?.filter((w) => w.includes('열 수를 줄여')) ?? []).toEqual([]);
      // 나눈 대책의 담당은 끝 조각에, 나머지 넷은 첫 장에
      for (let i = 1; i < 5; i++) expect(pages[0].join('\n'), '첫 장의 담당' + i).toContain('담당' + i);
      expect(all).toContain('담당0');
    });

    it(`${design}: 검수 재현 입력(줄바꿈 36줄 + 70자 대책 넷)도 다섯 열 그대로 두고 36줄만 나눈다`, async () => {
      const lines = '조\n'.repeat(35) + '치치';
      const others = [1, 2, 3, 4].map((i) => '대책' + i + '점검 '.repeat(14));
      const r = await makeBroadcastPptx(snapshot([lines, ...others]), { design });
      const pages = await deadlineShapes(r);
      const all = pages.flat().join('\n');
      expect(all.split('조').length - 1).toBe(35);
      expect(all).toContain('치치');
      expect(r.warnings?.filter((w) => w.includes('열 수를 줄여')) ?? []).toEqual([]);
      // 나눈 대책의 담당은 끝 조각에, 나머지 넷은 첫 장에
      for (let i = 1; i < 5; i++) expect(pages[0].join('\n'), '첫 장의 담당' + i).toContain('담당' + i);
      expect(all).toContain('담당0');
      // 나머지 네 대책은 잘리지 않는다
      const cut = (r.warnings ?? []).filter((w) => w.includes('조각으로 나눠'));
      expect(cut).toHaveLength(1);
      expect(cut[0]).toContain('A-0');
    });

    it(`${design}: 잘리는 긴 글과 어느 폭에서도 안 드는 40줄이 함께 있으면, 긴 글이 온전해지는 데까지만 열을 줄인다`, async () => {
      const lines = '곰\n'.repeat(39) + '솔솔';
      const r = await makeBroadcastPptx(snapshot([prose, lines, ...shorts.slice(0, 3)]), { design });
      const pages = await deadlineShapes(r);
      const holding = pages.flat().filter((t) => t.includes('첫머리') || t.includes('끝맺음'));
      expect(holding).toHaveLength(1);
      expect(squeeze(holding[0])).toBe(squeeze(prose));
      const cut = (r.warnings ?? []).filter((w) => w.includes('조각으로 나눠'));
      expect(cut).toHaveLength(1);
      expect(cut[0]).toContain('A-1');
      expect(r.warnings?.some((w) => w.includes('열 수를 줄여'))).toBe(true);
    });

    it(`${design}: 짧은 대책 다섯 건은 한 장 다섯 열 그대로`, async () => {
      const r = await makeBroadcastPptx(snapshot(['후방 경보기 확인', ...shorts]), { design });
      expect(await deadlineShapes(r)).toHaveLength(1);
      expect(r.warnings?.filter((w) => w.includes('열 수를 줄여')) ?? []).toEqual([]);
    });
  }
});
