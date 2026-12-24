// 이월 행 — 지난 회차 대책·조치 결과(prior)와 미룬 이유(deferred)가 길 때, 행 수로만 나누던 표(P4·F5·B5·B6)도 높이로 장을 나눈다.
// 실측(261223, #500 머리): 80자 × 5행에서 P4 791pt, 80자 × 12행에서 B5 702pt·B6 632pt(장 높이 595pt). 합성 입력만.
import { describe, expect, it } from 'vitest';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { makeMeetingPptx } from '../../src/lib/office/pptx/meeting';
import { meetingFinalEmpty, meetingPreEmpty } from './office-pptx-decks.fixture';
import { deckTables, readDeck, tablesOutside, type DeckResult } from './postdrop2-geometry.fixture';

const m80 = '운반차 통로와 보행 통로를 난간으로 나누고 교차 지점에 반사경을 달아 서로 보이게 하며 신호수를 두고 작업 전 점검표에 기록한다임임임임임임임임임';
const lines40 = '곰\n'.repeat(39) + '솔솔';
const priorOf = (n: number, text: string) => Array.from({ length: n }, (_, i) => ({ id: 'P-' + i, hazard: '운반 위험 ' + i, measure: text, owner: '담당', due: '2027-01-10', status: '미완료', result: text, verifier: '확인자' }));
const deferredOf = (n: number, text: string) => Array.from({ length: n }, (_, i) => ({ id: 'D-' + i, hazard: '운반 위험 ' + i, reason: text, reevaluateBy: '2027-02-01' }));
const squeeze = (s: string) => s.replace(/\s+/g, '');
const count = (s: string, part: string) => s.split(part).length - 1;

type Deck = 'pre' | 'final' | 'broadcast';
function make(deck: Deck, n: number, text: string): Promise<DeckResult> {
  if (deck === 'pre') return makeMeetingPptx({ ...meetingPreEmpty(), prior: priorOf(n, text) } as never, { kind: 'pre' });
  const snapshot = { ...meetingFinalEmpty(), prior: priorOf(n, text), deferred: deferredOf(n, text) } as never;
  return deck === 'final' ? makeMeetingPptx(snapshot, { kind: 'final' }) : makeBroadcastPptx(snapshot);
}
/** 덱마다 긴 글이 실리는 표 코드와 그 글이 실리는 칸 수(행마다) */
const TABLES: Record<Deck, [string, number][]> = { pre: [['P4', 2]], final: [['F5', 1]], broadcast: [['B5', 1], ['B6', 1]] };

describe('이월 행 — 행 수로 나누던 표', () => {
  for (const deck of ['pre', 'final', 'broadcast'] as const) {
    for (const n of [1, 5, 12]) {
      it(`${deck}: 80자 글 ${n}행은 모든 표가 장 안에 있고 머리행을 장마다 되풀이하며 원문을 잃지 않는다`, async () => {
        expect(m80).toHaveLength(80);
        const d = await readDeck(await make(deck, n, m80));
        expect(tablesOutside(d)).toEqual([]);
        for (const [code, per] of TABLES[deck]) {
          const parts = deckTables(d).filter((t) => t.code === code);
          expect(parts.length, code).toBeGreaterThan(0);
          for (const t of parts) expect(t.rows[0], `${code} ${t.no}장 머리행`).toEqual(parts[0].rows[0]);
          const body = squeeze(parts.flatMap((t) => t.rows.slice(1).flat()).join(''));
          expect(count(body, squeeze(m80)), code + ' 원문').toBe(n * per);
        }
      });
    }

    it(`${deck}: 40줄 글 한 행은 줄 경계에서 나눠 「(계속)」 행으로 잇는다`, async () => {
      const r = await make(deck, 1, lines40);
      const d = await readDeck(r);
      expect(tablesOutside(d)).toEqual([]);
      for (const [code, per] of TABLES[deck]) {
        const parts = deckTables(d).filter((t) => t.code === code);
        expect(parts.length, code).toBeGreaterThan(1);
        const body = parts.flatMap((t) => t.rows.slice(1).flat()).join('');
        expect(count(body, '곰'), code).toBe(39 * per);
        expect(count(body, '솔솔'), code).toBe(per);
        for (const t of parts.slice(1)) expect(t.rows[1].join(' '), `${code} ${t.no}장`).toContain('(계속)');
      }
      expect(r.warnings?.some((w) => w.includes('나눠'))).toBe(true);
    });

    it(`${deck}: 짧은 글은 예전 행 수 그대로 나눈다`, async () => {
      const d = await readDeck(await make(deck, 9, '통로 분리'));
      const rowsOf = (code: string) => deckTables(d).filter((t) => t.code === code).map((t) => t.rows.length - 1);
      if (deck === 'pre') expect(rowsOf('P4')).toEqual([6, 3]);
      if (deck === 'final') expect(rowsOf('F5')).toEqual([8, 1]);
      if (deck === 'broadcast') {
        expect(rowsOf('B5')).toEqual([8, 1]);
        expect(rowsOf('B6')).toEqual([7, 2]);
      }
    });
  }
});
