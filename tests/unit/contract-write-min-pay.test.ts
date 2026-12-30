// 최저 금액 안내 — 수당을 따로 주는 계약(최저시급)과 총액에 넣는 계약(거꾸로 계산한 최저 총액).
import { describe, expect, it } from 'vitest';

import { designFromForm, reviewWritten, type WriteForm } from '@/lib/contract-write/contract';
import { minimumPayFor, minimumPayYears } from '@/lib/contract-write/min-pay';

const MONTHLY: WriteForm = {
  workplaceName: '가상식당', employeeCount5plus: true, employeeName: '근로자', startDate: '2027-01-01', endDate: '2027-12-31', writtenDate: '2026-12-31',
  location: '매장', duty: '홀', workDays: ['월', '화', '수', '목', '금'], start: '09:30', end: '22:00', breakMinutes: 150, weeklyRestDay: '일',
  payType: 'monthly', monthlyTotal: 3_000_000, holidayDaysPerYear: 0, payday: '말일', paymentMethod: '계좌이체',
  overrides: { overtimeHours: 65.2, holidayHours: 8.8, leaveHours: 8 },
};
const PART: WriteForm = { ...MONTHLY, payType: 'hourly', monthlyTotal: undefined, hourlyWage: 13_000, overrides: undefined, start: '11:00', end: '17:00', breakMinutes: 30, holidayDaysPerYear: 16 };
const WEEKEND: WriteForm = { ...PART, workDays: ['토', '일'], weeklyRestDay: '월', end: '22:30', breakMinutes: 75, holidayDaysPerYear: 15 };

describe('minimumPayFor', () => {
  it('월급제 291시간: 기본급 2,236,300 / 총액 3,113,700', () => {
    const m = minimumPayFor(MONTHLY, 2027)!;
    expect(m.minimumHourly).toBe(10_700);
    expect(m.separate.monthlyBase).toBe(2_236_300);
    expect(m.bundled.monthlyTotal).toBe(3_113_700);
  });

  it.each([
    ['월급제', MONTHLY, 'monthlyTotal'],
    ['평일 파트', PART, 'hourlyWage'],
    ['주말 파트', WEEKEND, 'hourlyWage'],
    ['주 15시간 미만 파트', { ...WEEKEND, end: '17:00', breakMinutes: 30 }, 'hourlyWage'],
    ['주 6일 월급제', { ...MONTHLY, workDays: ['월', '화', '수', '목', '금', '토'], overrides: undefined, holidayDaysPerYear: 18 }, 'monthlyTotal'],
    ['100원 단위 올림', { ...MONTHLY, rounding: 'ceil100' }, 'monthlyTotal'],
    ['5명 미만', { ...MONTHLY, employeeCount5plus: false, overrides: undefined }, 'monthlyTotal'],
  ] as Array<[string, WriteForm, 'monthlyTotal' | 'hourlyWage']>)('%s: 제시 금액은 통과하고 10원 낮추면 미달', (_n, form, key) => {
    const amount = minimumPayFor(form, 2027)!.bundled[key]!;
    const warn = (n: number) => {
      const f = { ...form, [key]: n };
      return reviewWritten(f, designFromForm(f)).minimumWage.warn;
    };
    expect(warn(amount)).toBe(false);
    expect(warn(amount - 10)).toBe(true);
  });

  it('등록되지 않은 해는 금액을 지어내지 않는다', () => {
    expect(minimumPayFor(MONTHLY, 2035)).toBeNull();
    expect(minimumPayYears({ ...MONTHLY, startDate: '2035-01-01', endDate: '2035-12-31' })).toEqual([]);
  });

  it('두 해에 걸친 계약은 해마다 낸다', () => {
    expect(minimumPayYears({ ...MONTHLY, startDate: '2026-06-01', endDate: '2027-05-31' }).map((m) => m.year)).toEqual([2026, 2027]);
  });
});

describe('파트 공휴일 일수', () => {
  it('주 5일 기준 15일은 주 2일 근무자에게 6일로 줄인다(월급제와 같은 식)', () => {
    const holiday = designFromForm(WEEKEND).items.find((i) => i.key === 'holiday')!.hours;
    expect(holiday).toBeCloseTo(((8 * 1.5 + 2.25 * 0.5) * 6) / ((2 * 365) / 7), 6);
  });
  it('주 5일은 그대로다', () => {
    expect(designFromForm(PART).items.find((i) => i.key === 'holiday')!.hours).toBeCloseTo((5.5 * 1.5 * 16) / ((5 * 365) / 7), 6);
  });
});
