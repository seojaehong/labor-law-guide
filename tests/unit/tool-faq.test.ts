import { describe, expect, it } from 'vitest';
import { MIN_WAGE_FAQ, LEAVE_PAY_FAQ, WEEKLY_HOLIDAY_FAQ, TAKE_HOME_PAY_FAQ, NOTICE_PAY_FAQ, MIDYEAR_SETTLEMENT_FAQ } from '@/content/tool-faq';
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

  it('주휴수당 답의 금액이 2027 최저임금 × 8시간과 같다', () => {
    const y27 = rateOn('minWageHourly', '2027-06-30')!.value;
    expect(WEEKLY_HOLIDAY_FAQ[0].a).toContain(`${won(y27)}원`);
    expect(WEEKLY_HOLIDAY_FAQ[0].a).toContain(`${won(y27 * 8)}원`);
  });

  it('실수령액 답의 국민연금 요율과 차액이 rates.ts 와 같다', () => {
    const r26 = rateOn('npsEmployeePerMillion', '2026-06-30')!.value;
    const r27 = rateOn('npsEmployeePerMillion', '2027-06-30')!.value;
    const a = TAKE_HOME_PAY_FAQ[1].a;
    expect(a).toContain(`${r26 / 10_000}%`);
    expect(a).toContain(`${r27 / 10_000}%`);
    expect(a).toContain(`${won((3_000_000 * (r27 - r26)) / 1_000_000)}원`);
    const meal = rateOn('mealNonTaxMonthly', '2027-06-30')!.value;
    expect(TAKE_HOME_PAY_FAQ[2].a).toContain(`${meal / 10_000}만원`);
  });

  it('해고예고수당 답의 금액이 2027 최저임금 × 8시간 × 30일과 같다', () => {
    const y27 = rateOn('minWageHourly', '2027-06-30')!.value;
    expect(NOTICE_PAY_FAQ[0].a).toContain(`${won(y27)}원`);
    expect(NOTICE_PAY_FAQ[0].a).toContain(`${won(y27 * 8 * 30)}원`);
  });

  it('도구 금지어를 쓰지 않는다', () => {
    for (const f of [...MIN_WAGE_FAQ, ...LEAVE_PAY_FAQ, ...WEEKLY_HOLIDAY_FAQ, ...TAKE_HOME_PAY_FAQ, ...NOTICE_PAY_FAQ, ...MIDYEAR_SETTLEMENT_FAQ]) {
      expect(bannedHits(`${f.q} ${f.a}`)).toEqual([]);
    }
  });

  it('질문은 물음표로 끝나고 답은 비어 있지 않다', () => {
    for (const f of [...MIN_WAGE_FAQ, ...LEAVE_PAY_FAQ, ...WEEKLY_HOLIDAY_FAQ, ...TAKE_HOME_PAY_FAQ, ...NOTICE_PAY_FAQ, ...MIDYEAR_SETTLEMENT_FAQ]) {
      expect(f.q.endsWith('?')).toBe(true);
      expect(f.a.length).toBeGreaterThan(30);
    }
  });
});
