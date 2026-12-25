// drfFetchBody — 법제처 조회 결과에서 인용한 법원·선고일에 맞는 판결을 고른다. 법제처는 가짜로 바꿔 끼운다(합성 사건).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sent: unknown[] = [];
vi.mock('../../tools/k-labor/lib/law-open.mjs', async (orig) => ({
  ...(await orig<object>()),
  searchPrecedents: vi.fn(async (q: unknown) => {
    sent.push(q);
    return {
      total: 3,
      rows: [
        { id: '1', caseNo: '2099다1', court: '청주지방법원', date: '2098-01-01' },
        { id: '2', caseNo: '2099다1', court: '대법원', date: '2099-01-01' },
        { id: '3', caseNo: '2099다1', court: '대법원', date: '2099-01-09' },
      ],
    };
  }),
  fetchPrecedent: vi.fn(async (id: string) => ({ id, date: id === '3' ? '2099-01-09' : '2099-01-01', fullText: `전문 ${id}` })),
}));
vi.mock('../../tools/k-labor/lib/law-decisions.mjs', async (orig) => ({
  ...(await orig<object>()),
  searchDecisions: vi.fn(async (_s: string, q: unknown) => {
    sent.push(q);
    return { total: 1, rows: [{ id: 'n1', caseNo: '중앙2096부해44', date: '2096-05-01' }] };
  }),
  fetchDecision: vi.fn(async () => ({ sections: [{ label: '판정요지', text: '판정 요지 글' }, { label: '내용', text: '이유 글' }] })),
}));

const { drfFetchBody } = await import('../../tools/k-labor/lib/cite-check.mjs');

beforeEach(() => { sent.length = 0; });

describe('drfFetchBody', () => {
  it('같은 법원 판결 가운데 선고일이 같은 것을 고르고, 법제처에는 사건번호만 보낸다', async () => {
    const got = await drfFetchBody('대법원', '2099다1', { date: '2099-01-09' });
    expect(got).toEqual({ court: '대법원', date: '2099-01-09', text: '전문 3', source: '법제처' });
    expect(sent).toEqual([{ caseNo: '2099다1', display: 20 }]);
  });

  it('선고일을 모르면 같은 법원의 첫 판결', async () => {
    expect((await drfFetchBody('대법원', '2099다1'))?.text).toBe('전문 2');
  });

  it('다른 법원 판결만 있으면 전문 없이 그 법원을 알린다', async () => {
    expect(await drfFetchBody('서울고등법원', '2099다1')).toEqual({ court: '청주지방법원', date: '2098-01-01', text: null, source: '법제처' });
  });

  it('노동위원회 판정은 결정례에서 찾고, 위원회 이름을 뺀 번호로 적어도 맞춘다(선고일 칸은 없다)', async () => {
    const got = await drfFetchBody('중앙노동위원회', '2096부해44');
    expect(got).toEqual({ court: '중앙노동위원회', date: null, text: '판정 요지 글\n이유 글', source: '법제처(노동위원회 결정문)' });
    expect(sent).toEqual([{ query: '2096부해44', display: 20 }]);
  });
});
