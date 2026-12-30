// 최저 금액 안내 — 수당을 따로 주는 계약(최저시급)과 총액에 넣는 계약(거꾸로 계산한 최저 총액).
import { checkMinWage } from '@/lib/calc/min-wage';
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

describe('261230 외부 검수 반례', () => {
  const FULL: WriteForm = { ...MONTHLY, start: '09:00', end: '18:00', breakMinutes: 60, overrides: undefined };
  const HOURLY: WriteForm = { ...FULL, payType: 'hourly', monthlyTotal: undefined };
  const NIGHT: WriteForm = { ...HOURLY, start: '22:00', end: '06:00' };
  const SIX: WriteForm = { ...FULL, workDays: ['월', '화', '수', '목', '금', '토'], end: '17:55', overrides: { overtimeHours: 40, holidayHours: 27.2, leaveHours: 12.4 } };
  const paidRate = (form: WriteForm, amount: number) => {
    const b = designFromForm({ ...form, probation: undefined, [form.payType === 'hourly' ? 'hourlyWage' : 'monthlyTotal']: amount }).items.find((i) => i.key === 'base')!;
    return b.amount / b.hours;
  };

  // 표에 적히는 기본급으로 따로 검산한다 — 점검 규칙은 파트의 올림 전 금액을 봐서 이 결함을 못 잡았다
  it.each([
    ['파트 100원 올림', { ...HOURLY, rounding: 'ceil100' }],
    ['야간 파트 100원 올림', { ...NIGHT, rounding: 'ceil100' }],
    ['파트 10원 올림', { ...HOURLY, rounding: 'ceil10' }],
    ['주 6일 월급제 100원 올림', { ...SIX, rounding: 'ceil100' }],
    ['파트 원 단위', PART],
  ] as Array<[string, WriteForm]>)('%s: 제시 금액부터 300원 위까지 실제 기본급이 최저시급 이상이고 10원 낮추면 미달', (_n, form) => {
    const b = minimumPayFor(form, 2027)!.bundled;
    const amount = (b.hourlyWage ?? b.monthlyTotal)!;
    for (let x = amount; x <= amount + 300; x += 1) expect(paidRate(form, x), String(x)).toBeGreaterThanOrEqual(10_700 - 1e-6);
    expect(paidRate(form, amount - 10)).toBeLessThan(10_700);
  });

  it.each([
    ['단순노무', { ...FULL, probation: { months: 3, reduced: true, simpleLabor: true } }],
    ['1년 미만 계약', { ...FULL, endDate: '2027-06-30', probation: { months: 3, reduced: true, simpleLabor: false } }],
    ['5명 미만 파트', { ...HOURLY, employeeCount5plus: false, probation: { months: 3, reduced: true, simpleLabor: true } }],
    ['특례 계약 파트타임 월급', { ...FULL, end: '12:15', breakMinutes: 0, probation: { months: 3, reduced: true, simpleLabor: false } }],
  ] as Array<[string, WriteForm]>)('수습 감액 %s: 제시 금액이 최저임금·수습 점검을 모두 통과한다', (_n, form) => {
    const b = minimumPayFor(form, 2027)!.bundled;
    const f = { ...form, [form.payType === 'hourly' ? 'hourlyWage' : 'monthlyTotal']: b.hourlyWage ?? b.monthlyTotal };
    const r = reviewWritten(f, designFromForm(f));
    expect(r.minimumWage.warn).toBe(false);
    expect(r.problems.filter((p) => /MINWAGE/.test(p.rule_code))).toEqual([]);
  });

  it('특례 없는 수습 감액이면 따로 주는 계약의 시급도 감액 뒤 최저시급을 채운다', () => {
    const m = minimumPayFor({ ...HOURLY, probation: { months: 3, reduced: true, simpleLabor: true } }, 2027)!;
    expect(m.separate.hourlyWage).toBe(11_889);
    expect(m.notes.join()).toContain('수습');
  });

  it('감액 기간이 끝난 해에는 올리지 않는다, 앞 해에는 다음 해 인상을 알린다', () => {
    const form: WriteForm = { ...HOURLY, startDate: '2026-01-01', probation: { months: 3, reduced: true, simpleLabor: true } };
    const [a, b] = minimumPayYears(form);
    expect(a.separate.hourlyWage).toBeGreaterThan(a.minimumHourly);
    expect(a.notes.join()).toContain('2026년에만');
    expect(b.separate.hourlyWage).toBe(10_700);
    expect(b.notes).toEqual([]);
  });

  it('기본급 안내에 총액 배분 잔액이 섞이지 않는다(주 6일)', () => {
    expect(minimumPayFor({ ...SIX, overrides: undefined, holidayDaysPerYear: 18 }, 2027)!.separate.monthlyBase).toBe(2_236_300);
  });

  it('연장시간을 적게 정하면 알리고, 금액과 상관없는 입력 오류는 숨기지 않는다', () => {
    expect(minimumPayFor({ ...FULL, end: '20:00', overrides: { overtimeHours: 0 } }, 2027)!.notes.join()).toContain('연장');
    expect(() => minimumPayFor({ ...FULL, rounding: 'ceil100', absorbInto: 'leave' }, 2027)).toThrow('기본급이 받아야');
  });

  it('8시간 10분에서 휴게 40분을 뺀 주 2일은 정확히 15시간이라 주휴가 있다', () => {
    const form: WriteForm = { ...WEEKEND, start: '09:00', end: '17:10', breakMinutes: 40 };
    expect(designFromForm(form).hours.weeklyHoliday).toBeCloseTo(1.5, 6);
    expect(minimumPayFor(form, 2027)).not.toBeNull();
  });

  it('휴일 시간을 0으로 함께 정해도 모자란 연장시간을 알린다', () => {
    const m = minimumPayFor({ ...SIX, end: '18:00', holidayDaysPerYear: 18, overrides: { overtimeHours: 45, holidayHours: 0 } }, 2027)!;
    expect(m.notes.join()).toContain('연장 인정시간 45시간');
  });

  // 1주 시간이 소수로 떨어지는 근무시각 — 점검 규칙이 1주 시간을 반올림해 나누므로 우리 셈과 어긋나던 자리
  it.each([
    ['월~금 09:00~17:50 5명 미만', { ...FULL, end: '17:50', employeeCount5plus: false }],
    ['월~목 09:00~16:10 100원 올림', { ...FULL, workDays: ['월', '화', '수', '목'], end: '16:10', rounding: 'ceil100' }],
    ['월~금 09:00~14:08 100원 올림', { ...FULL, end: '14:08', holidayDaysPerYear: 10, rounding: 'ceil100' }],
  ] as Array<[string, WriteForm]>)('%s: 총액 위 1,500원까지, 따로 정한 기본급도 점검을 통과한다', (_n, form) => {
    const m = minimumPayFor(form, 2027)!;
    const warn = (f: WriteForm) => reviewWritten(f, designFromForm(f)).minimumWage.warn;
    for (let x = m.bundled.monthlyTotal!; x <= m.bundled.monthlyTotal! + 1500; x += 3) expect(warn({ ...form, monthlyTotal: x }), String(x)).toBe(false);
    // 수당이 없는 계약(5명 미만·연장 0)으로 기본급만 넣어 본다
    expect(warn({ ...form, employeeCount5plus: false, rounding: 'won', monthlyTotal: m.separate.monthlyBase! })).toBe(false);
  });

  it('기본급은 최저임금 계산기로도 모자라지 않는다 (월~금 09:00~17:55, 주 2,375분)', () => {
    const m = minimumPayFor({ ...FULL, end: '17:55', employeeCount5plus: false }, 2027)!;
    for (const amount of [m.separate.monthlyBase!, m.bundled.monthlyTotal!]) {
      expect(checkMinWage({ unit: 'month', amount, weeklyHours: 2375 / 60, minHourly: 10_700 }).meets).toBe(true);
    }
  });

  it('감액 기간보다 먼저 연말에 끝나는 계약은 그 해 기준으로만 본다', () => {
    const form: WriteForm = { ...FULL, startDate: '2026-10-10', endDate: '2026-12-31', holidayDaysPerYear: 0, probation: { months: 3, reduced: true, simpleLabor: false } as WriteForm['probation'] };
    const f = { ...form, monthlyTotal: minimumPayFor(form, 2026)!.bundled.monthlyTotal! };
    expect(reviewWritten(f, designFromForm(f)).problems.filter((p) => p.rule_code.startsWith('MINWAGE'))).toEqual([]);
  });

  it.each([14.95, 14.9, 14])('휴일 %s시간도 예정 15시간보다 적으면 알린다', (holidayHours) => {
    expect(minimumPayFor({ ...FULL, holidayDaysPerYear: 15, overrides: { holidayHours } }, 2027)!.notes.join()).toContain('휴일 인정시간');
  });

  it('휴일 4.6시간 (월·화·수 09:00~17:45, 예정 4.65시간)도 알린다', () => {
    const f: WriteForm = { ...FULL, workDays: ['월', '화', '수'], end: '17:45', holidayDaysPerYear: 8 };
    expect(minimumPayFor({ ...f, overrides: { holidayHours: 4.6 } }, 2027)!.notes.join()).toContain('4.65시간보다');
  });

  it('휴일 시간을 예정보다 적게 정하면 알린다', () => {
    const m = minimumPayFor({ ...FULL, holidayDaysPerYear: 15, overrides: { holidayHours: 8 } }, 2027)!;
    expect(m.notes.join()).toContain('휴일 인정시간 8시간');
    expect(m.bundled.text).toContain('직접 정한 인정시간만');
  });

  it('심야 주 2일 100원 올림: 제시 금액 위 300원 안에 점검 미달이 없다', () => {
    const form: WriteForm = { ...FULL, workDays: ['토', '일'], weeklyRestDay: '월', start: '00:00', end: '02:33', breakMinutes: 0, holidayDaysPerYear: 15, rounding: 'ceil100' };
    const amount = minimumPayFor(form, 2027)!.bundled.monthlyTotal!;
    for (let x = amount; x <= amount + 300; x += 7) {
      const f = { ...form, monthlyTotal: x };
      expect(reviewWritten(f, designFromForm(f)).minimumWage.warn, String(x)).toBe(false);
    }
  });

  it('단시간 월 기본급은 점검 규칙의 월 시간으로 낸다(하루 4시간 주 5일)', () => {
    expect(minimumPayFor({ ...FULL, end: '14:00' }, 2027)!.separate.monthlyBase).toBe(1_115_860);
  });

  it('터무니없는 인정시간이면 금액을 내지 않고 끝난다', () => {
    expect(minimumPayFor({ ...FULL, overrides: { overtimeHours: 21_000_000_000_000 } }, 2027)).toBeNull();
  });

  it('휴게에 소수 분이 있으면 15시간으로 올려 세지 않는다', () => {
    expect(designFromForm({ ...WEEKEND, start: '09:00', end: '17:10', breakMinutes: 40.2 }).hours.weeklyHoliday).toBe(0);
  });

  it('끝 연도가 터무니없어도 멈춘다', () => {
    expect(minimumPayYears({ ...MONTHLY, startDate: '2028-01-01', endDate: '1e99' })).toEqual([]);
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
