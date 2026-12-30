import { describe, expect, it } from 'vitest';
import { pickRelatedTools } from '@/lib/related-tools';

describe('pickRelatedTools', () => {
  it('제목에 퇴직금이 있으면 퇴직금 계산기를 먼저 고른다', () => {
    const r = pickRelatedTools({ title: '1년 미만 근무자의 퇴직금, 받을 수 있을까', tags: [], content: '' });
    expect(r[0]?.href).toBe('/tools/severance.html');
  });

  it('연차수당 글은 연차 계산기보다 연차수당 계산기가 앞선다', () => {
    const r = pickRelatedTools({ title: '퇴사할 때 연차수당 정산', tags: ['연차'], content: '' });
    expect(r[0]?.href).toBe('/tools/leave-pay');
    expect(r.map((t) => t.href)).toContain('/tools/leave');
  });

  it('띄어쓰기가 달라도 찾는다', () => {
    const r = pickRelatedTools({ title: '상시 근로자 수 세는 법', tags: null, content: null });
    expect(r[0]?.href).toBe('/tools/headcount');
  });

  it('본문에 한두 번 스친 말로는 붙이지 않는다', () => {
    const r = pickRelatedTools({ title: '노란봉투법 하청 교섭', tags: ['교섭'], content: '최저임금 얘기가 한 번 나온다.' });
    expect(r).toEqual([]);
  });

  it('본문에 여러 번 나오면 붙인다', () => {
    const r = pickRelatedTools({ title: '현장 이야기', tags: [], content: '주휴수당 주휴수당 주휴 조건' });
    expect(r[0]?.href).toBe('/tools/weekly-holiday-pay');
  });

  it('배우자 출산휴가 글은 모성보호 서식 도구를 먼저 고른다', () => {
    const r = pickRelatedTools({
      title: '배우자 출산휴가 20일, 실무에서 놓치기 쉬운 것들',
      tags: ['배우자출산휴가', '남녀고용평등법'],
      content: '휴가 기간 급여는 통상임금으로 준다. 통상임금 기준이다.',
    });
    expect(r[0]?.href).toBe('/tools/hr-forms');
  });

  it('최대 두 개까지만 돌려준다', () => {
    const r = pickRelatedTools({ title: '퇴직금 연차 최저임금 주휴수당 통상임금', tags: [], content: '' });
    expect(r).toHaveLength(2);
  });

  it('장애인 의무고용률 3.3% 에는 프리랜서 근로자성 점검을 붙이지 않는다', () => {
    // 261231 — 12/31 브리핑의 「민간 장애인 의무고용률은 3.3%로 오른다」에 붙었다(재홍님 지적).
    // 사업소득 원천징수 3.3% 와 숫자만 같고 다른 제도다.
    const r = pickRelatedTools({
      title: '[12월 31일] 노동뉴스 브리핑',
      tags: [],
      content: '민간 장애인 의무고용률은 3.3%로 오른다. 장애인 의무고용 3.3% 기준이 적용된다. 3.3% 상향이다.',
    }, 5);
    expect(r.map(t => t.href)).not.toContain('/tools/contractor-check');
  });

  it('프리랜서·근로자성 글에는 그대로 붙는다', () => {
    const r = pickRelatedTools({
      title: '프리랜서 계약인데 근로자성이 인정될까',
      tags: [],
      content: '프리랜서로 계약했지만 근로자성이 문제된다. 근로자성 판단 기준을 본다.',
    }, 5);
    expect(r.map(t => t.href)).toContain('/tools/contractor-check');
  });

  it('고른 도구는 모두 도구 목록에 있는 주소다', () => {
    const r = pickRelatedTools({ title: '퇴직금과 퇴직소득세', tags: ['연말정산'], content: '' }, 5);
    for (const t of r) {
      expect(t.title.length).toBeGreaterThan(0);
      expect(t.href.startsWith('/')).toBe(true);
    }
  });
});
