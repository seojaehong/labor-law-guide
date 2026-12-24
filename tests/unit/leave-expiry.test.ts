import { describe, expect, test } from 'vitest';
import { usageDeadline, usageDeadlineForDays } from '@/lib/leave/leave-expiry';
import { calculateEntitlement } from '@/lib/leave/annual-leave';

describe('usageDeadline — 입사일 기준 사용 기한(근로기준법 제60조제7항)', () => {
  test('1년 미만 월 단위 연차는 최초 1년이 끝나는 날까지', () => {
    expect(usageDeadline('2026-03-16', '2026-12-17')).toEqual({
      lastUsableDay: '2027-03-15',
      daysLeft: 88,
      firstYearMonthly: true,
    });
    // 입사 당일도 같은 기한
    expect(usageDeadline('2026-01-01', '2026-01-01')?.lastUsableDay).toBe('2026-12-31');
  });

  test('최초 1년의 마지막 날은 기한 당일(남은 날 0)', () => {
    expect(usageDeadline('2026-01-01', '2026-12-31')).toEqual({
      lastUsableDay: '2026-12-31',
      daysLeft: 0,
      firstYearMonthly: true,
    });
  });

  test('기념일 당일에는 새로 생긴 연차의 기한으로 넘어간다', () => {
    const r = usageDeadline('2026-01-01', '2027-01-01');
    expect(r).toEqual({ lastUsableDay: '2027-12-31', daysLeft: 364, firstYearMonthly: false });
    // 같은 날 계산기 본체도 15일로 넘어간다 — 기한과 발생일수가 같은 연차년도를 가리킨다
    expect(calculateEntitlement({ hireDate: '2026-01-01', asOf: '2027-01-01' }).days).toBe(15);
  });

  test('1년 이상은 다음 기념일 전날', () => {
    expect(usageDeadline('2019-03-02', '2026-12-17')?.lastUsableDay).toBe('2027-03-01');
    expect(usageDeadline('2024-01-08', '2026-12-17')?.lastUsableDay).toBe('2027-01-07');
  });

  test('2월 29일 입사는 계산기 본체처럼 평년 3월 1일을 기념일로 본다', () => {
    expect(usageDeadline('2024-02-29', '2025-02-28')?.lastUsableDay).toBe('2025-02-28');
    expect(calculateEntitlement({ hireDate: '2024-02-29', asOf: '2025-02-28' }).serviceYears).toBe(0);
    expect(calculateEntitlement({ hireDate: '2024-02-29', asOf: '2025-03-01' }).serviceYears).toBe(1);
  });

  test('잘못된 날짜·기준일이 입사일보다 빠르면 null', () => {
    expect(usageDeadline('2026-02-30', '2026-12-17')).toBeNull();
    expect(usageDeadline('2026-12-18', '2026-12-17')).toBeNull();
    expect(usageDeadline('', '2026-12-17')).toBeNull();
  });
});


test('발생일수가 0인 행은 기한을 표시하지 않고 양수인 행만 기존 기한을 표시한다', () => {
  expect(usageDeadlineForDays('2026-01-01', '2026-01-01', 0)).toBeNull();
  expect(usageDeadlineForDays('2026-01-01', '2027-01-01', 0)).toBeNull();
  expect(usageDeadlineForDays('2026-01-01', '2026-02-01', 1)).toEqual(usageDeadline('2026-01-01', '2026-02-01'));
});
