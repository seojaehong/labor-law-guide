import { describe, expect, it } from 'vitest';
import { MIN_WAGE_FAQ, LEAVE_PAY_FAQ } from '@/content/tool-faq';
import { rateOn } from '@/content/rates';
import { bannedHits } from '@/lib/tool-kit/banned';

const won = (n: number) => n.toLocaleString('ko-KR');

describe('도구 자주 묻는 질문', () => {
  it('최저임금 답의 금액이 rates.ts 와 같다', () => {
    const y26 = rateOn('minWageHourly', '2026-06-30')!.value;
    const y27 = rateOn('minWageHourly', '2027-06-30')!.value;
    const a = MIN_WAGE_FAQ[0].a;
    expect(a).toContain(`${won(y27)}원`);
    expect(a).toContain(`${won(y26)}원`);
    expect(a).toContain(`${won(y27 - y26)}원`);
    expect(a).toContain(`${won(y27 * 209)}원`);
  });

  it('도구 금지어를 쓰지 않는다', () => {
    for (const f of [...MIN_WAGE_FAQ, ...LEAVE_PAY_FAQ]) {
      expect(bannedHits(`${f.q} ${f.a}`)).toEqual([]);
    }
  });

  it('질문은 물음표로 끝나고 답은 비어 있지 않다', () => {
    for (const f of [...MIN_WAGE_FAQ, ...LEAVE_PAY_FAQ]) {
      expect(f.q.endsWith('?')).toBe(true);
      expect(f.a.length).toBeGreaterThan(30);
    }
  });
});
