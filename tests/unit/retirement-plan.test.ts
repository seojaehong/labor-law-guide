import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ageInEffect, companySteps, LEGAL_MIN_AGE, REHIRE_MAX_AGE, reachDate, resolveRetirement, simulate,
  CURRENT_STEPS, PROPOSED_STEPS, NO_GROUP, PAY_BASIS_NEED, WEEKLY_HOURS_NEED,
  type Employee, type Scenario,
} from '@/lib/calc/retirement-plan';
import { calcSeverance, periodSegments } from '@/lib/calc/severance';

const CUR: Scenario = { key: 'cur', label: '현행 60세', steps: CURRENT_STEPS };
const PRO: Scenario = { key: 'pro', label: '단계적 연장안', steps: PROPOSED_STEPS };
// 🔴 payBasis·allFullTime 을 채운다 — 안 채우면 금액이 null 이다(그게 맞는 동작이고, 아래 needs 절에서 따로 시험한다)
const OPT = { boundary: 'monthEnd' as const, fromYear: 2027, toYear: 2040, payBasis: 'total' as const, allFullTime: true };

describe('정년 표', () => {
  it('현행은 어느 해든 60세다', () => {
    for (const y of [2026, 2030, 2037, 2050]) expect(ageInEffect(CURRENT_STEPS, y)).toBe(60);
  });

  it('단계적 연장안은 연도별로 올라간다', () => {
    expect(ageInEffect(PROPOSED_STEPS, 2028)).toBe(60);
    expect(ageInEffect(PROPOSED_STEPS, 2029)).toBe(61);
    expect(ageInEffect(PROPOSED_STEPS, 2030)).toBe(61);
    expect(ageInEffect(PROPOSED_STEPS, 2037)).toBe(65);
    expect(ageInEffect(PROPOSED_STEPS, 2099)).toBe(65);
  });
});

describe('정년 도달일', () => {
  it('monthEnd 는 생월의 말일이다 — 생일 당일은 쓸 수 없다(생년월일을 받지 않는다)', () => {
    expect(reachDate('1969-06', 60, 'monthEnd')).toBe('2029-06-30');
    expect(reachDate('1969-02', 60, 'monthEnd')).toBe('2029-02-28');
    expect(reachDate('1964-02', 60, 'monthEnd')).toBe('2024-02-29'); // 윤년
  });

  it('yearEnd 는 그 해 말일이다', () => {
    expect(reachDate('1969-06', 60, 'yearEnd')).toBe('2029-12-31');
  });

  it('출생연월 형식이 아니면 멈춘다 — 생년월일(YYYY-MM-DD)도 거부한다', () => {
    expect(() => reachDate('1969-06-15', 60, 'monthEnd')).toThrow(/출생연월/);
    expect(() => reachDate('1969', 60, 'monthEnd')).toThrow(/출생연월/);
    expect(() => reachDate('1969-13', 60, 'monthEnd')).toThrow(/출생연월/);
  });
});

describe('적용 정년 — 고정점으로 푼다', () => {
  it('현행에서는 전원 60세다', () => {
    expect(resolveRetirement('1969-06', CURRENT_STEPS, 'monthEnd')).toEqual({ age: 60, lastWorkDate: '2029-06-30' });
  });

  it('60세가 되는 해에 이미 정년이 올라가 있으면 그 사람의 정년도 올라간다', () => {
    // 1969-06 → 2029년에 60세. 2029년 정년은 61세 → 2030년(61세)에 퇴직. 2030년 정년도 61세라 거기서 멈춘다
    expect(resolveRetirement('1969-06', PROPOSED_STEPS, 'monthEnd')).toEqual({ age: 61, lastWorkDate: '2030-06-30' });
  });

  it('표가 계속 오르는 구간에서는 여러 번 밀린다', () => {
    // 1972-03 → 2032년 60세, 그 해 정년 62 → 2034년 62세, 그 해 정년 63 → 2035년 63세, 그 해 정년 64 → 2036년 64세, 2036년 정년 64 → 멈춤
    expect(resolveRetirement('1972-03', PROPOSED_STEPS, 'monthEnd')).toEqual({ age: 64, lastWorkDate: '2036-03-31' });
  });

  it('해마다 오르는 병적인 표라도 유한하므로 수렴한다 — 가드는 뒷배일 뿐이다', () => {
    const steep = Array.from({ length: 60 }, (_, i) => ({ fromYear: 2020 + i, age: 60 + i }));
    const r = resolveRetirement('1969-06', steep, 'monthEnd');
    expect(r.age).toBeLessThanOrEqual(119); // 표의 최대 나이
    // 수렴한 값은 고정점이다 — 그 해에 적용되는 정년이 자기 나이보다 높지 않다
    expect(ageInEffect(steep, Number(r.lastWorkDate.slice(0, 4)))).toBeLessThanOrEqual(r.age);
  });
});

describe('퇴직금은 정본 엔진 calcSeverance 를 지난다 (#311 §6)', () => {
  const emp: Employee = { id: 'A1', birthYM: '1969-06', hireDate: '2005-03-01', annualPay: 60_000_000 };

  it('simulate 의 금액이 calcSeverance 를 직접 부른 값과 같다 — 식을 다시 구현하지 않았다', () => {
    const r = simulate([emp], CUR, OPT);
    const lastWorkDate = '2029-06-30';
    const periodDays = periodSegments(emp.hireDate, '2029-07-01').reduce((a, s) => a + s.days, 0);
    const direct = calcSeverance({
      hireDate: emp.hireDate,
      lastWorkDate,
      wageTotal: Math.round((emp.annualPay * periodDays) / 365),
      weeklyHours: 40,
    });
    expect(r.people[0].severance).toBe(direct.amount);
    expect(direct.amount).toBeGreaterThan(0);
  });

  it('정년까지 1년 미만이면 0원이고 사유를 적는다', () => {
    const late: Employee = { id: 'B1', birthYM: '1969-06', hireDate: '2029-01-01', annualPay: 60_000_000 };
    const r = simulate([late], CUR, OPT);
    expect(r.people[0].severance).toBe(0);
    expect(r.people[0].note).toMatch(/1년 미만/);
  });
});

describe('연도별 집계', () => {
  const emp: Employee = { id: 'A1', birthYM: '1969-06', hireDate: '2005-03-01', annualPay: 60_000_000 };

  it('정년 도달 인원과 퇴직금 지급이 같은 해에 찍힌다', () => {
    const r = simulate([emp], CUR, OPT);
    const y29 = r.years.find((x) => x.year === 2029)!;
    expect(y29.retiring).toBe(1);
    expect(y29.severancePaid).toBe(r.people[0].severance);
    expect(y29.severancePaid).not.toBeNull();
    expect(r.years.find((x) => x.year === 2030)!.retiring).toBe(0);
  });

  it('인건비는 재직 일수에 비례한다 — 퇴직한 해는 1년분이 아니다', () => {
    const r = simulate([emp], CUR, OPT);
    const full = r.years.find((x) => x.year === 2028)!.payroll!;
    const part = r.years.find((x) => x.year === 2029)!.payroll!;
    expect(full).toBe(60_000_000);
    expect(part).toBeLessThan(full);
    expect(part).toBeGreaterThan(0);
    expect(r.years.find((x) => x.year === 2030)!.payroll).toBe(0);
  });

  it('정년이 밀리면 인건비와 퇴직금 지급도 같이 밀린다 — 현금 흐름이 바뀐다', () => {
    const cur = simulate([emp], CUR, OPT);
    const pro = simulate([emp], PRO, OPT);
    expect(cur.people[0].retireYear).toBe(2029);
    expect(pro.people[0].retireYear).toBe(2030);
    expect(pro.years.find((x) => x.year === 2030)!.severancePaid).toBeGreaterThan(0);
    expect(cur.years.find((x) => x.year === 2030)!.severancePaid).toBe(0);
    expect(pro.totals.payroll!).toBeGreaterThan(cur.totals.payroll!);
  });

  it('4대보험 사용자부담 요율을 켜면 인건비가 그만큼 오른다', () => {
    const base = simulate([emp], CUR, OPT).years.find((x) => x.year === 2028)!.payroll!;
    const with11 = simulate([emp], CUR, { ...OPT, employerRate: 11 }).years.find((x) => x.year === 2028)!.payroll!;
    expect(with11).toBe(Math.round(base * 1.11));
  });

  it('재고용은 임금률대로 더 쓰고 그 기간 퇴직금이 한 번 더 난다', () => {
    const re: Scenario = { key: 're', label: '재고용', steps: CURRENT_STEPS, rehire: { years: 1, payRate: 70 } };
    const r = simulate([emp], re, OPT);
    const p = r.people[0];
    expect(p.rehireLastWorkDate).toBe('2030-06-30');
    expect(p.rehireSeverance).toBeGreaterThan(0);
    expect(r.years.find((x) => x.year === 2030)!.payroll).toBeGreaterThan(0);
    // 재고용 기간 임금이 70% 이므로 그 해 인건비는 정년 전 연봉보다 작다
    expect(r.years.find((x) => x.year === 2030)!.payroll).toBeLessThan(60_000_000);
    expect(r.years.find((x) => x.year === 2030)!.severancePaid).toBe(p.rehireSeverance);
  });

  // 🔴 2026-12-02. 특위 중재안은 「2027년 준비기간을 거쳐 2028년부터 재고용」이다.
  //    종전에는 연도를 보지 않아 **모든 세대에 재고용이 붙었다** — 회사용 계산에서 과대 추정이다.
  it('재고용 시작 연도 전에 정년에 이르면 재고용이 안 붙는다', () => {
    const base = { key: 're', label: '재고용', steps: CURRENT_STEPS } as const;
    const 정년연도 = Number(simulate([emp], CUR, OPT).people[0].lastWorkDate.slice(0, 4));

    const 붙는다 = simulate([emp], { ...base, rehire: { years: 1, payRate: 70, fromYear: 정년연도 } }, OPT);
    expect(붙는다.people[0].rehireLastWorkDate).toBeTruthy();

    const 안붙는다 = simulate([emp], { ...base, rehire: { years: 1, payRate: 70, fromYear: 정년연도 + 1 } }, OPT);
    expect(안붙는다.people[0].rehireLastWorkDate).toBeUndefined();
    expect(안붙는다.people[0].rehireSeverance).toBeUndefined();

    // fromYear 를 주지 않거나 0 이면 종전대로 전 세대에 붙는다(자체 재고용 제도를 쓰는 회사)
    expect(simulate([emp], { ...base, rehire: { years: 1, payRate: 70 } }, OPT).people[0].rehireLastWorkDate).toBeTruthy();
    expect(simulate([emp], { ...base, rehire: { years: 1, payRate: 70, fromYear: 0 } }, OPT).people[0].rehireLastWorkDate).toBeTruthy();
  });

  // 🔴 2026-12-02 또치 지적 — 60 은 법정 최저이고 회사는 더 높게 정할 수 있다.
  it('사내 정년이 법정 단계보다 높으면 그 해까지 사내 정년이 유지된다', () => {
    expect(companySteps(63)).toEqual([{ fromYear: 0, age: 63 }]);
    // 법정 최저보다 낮게 넣어도 법정 최저로 올라간다
    expect(companySteps(58)).toEqual([{ fromYear: 0, age: LEGAL_MIN_AGE }]);
    expect(companySteps(undefined)).toEqual([{ fromYear: 0, age: LEGAL_MIN_AGE }]);

    const ext = [...companySteps(63), ...PROPOSED_STEPS.filter((r) => r.fromYear > 0)];
    expect(ageInEffect(ext, 2029)).toBe(63);   // 법정 61 < 사내 63 → 63 유지
    expect(ageInEffect(ext, 2033)).toBe(63);   // 법정 63 = 사내 63
    expect(ageInEffect(ext, 2035)).toBe(64);   // 법정 64 > 사내 63 → 올라간다
    expect(ageInEffect(ext, 2037)).toBe(65);
  });

  // 🔴 2026-12-03. 특위 제3차 본위원회 회의자료(12-02) 6쪽 표 — 재고용은 2036년 65세(72년생)로 끝나고
  //    1973년생부터는 법정 정년이 65세라 재고용이 없다. 「최종 고용 연령」이 그 표의 마지막 칸이다.
  it('재고용은 65세를 넘기지 않는다 — 정년이 이미 65면 안 붙는다', () => {
    expect(REHIRE_MAX_AGE).toBe(65);
    const mk = (base: number) => ({ key: 're', label: '재고용', steps: companySteps(base),
      rehire: { years: 1, payRate: 70, fromYear: 0 } } as Scenario);

    // 정년 64세 + 재고용 1년 = 65세 → 붙는다(72년생 모양)
    const at64 = simulate([emp], mk(64), OPT).people[0];
    expect(at64.rehireLastWorkDate).toBeTruthy();
    expect(Number(at64.rehireLastWorkDate!.slice(0, 4)) - Number(emp.birthYM.slice(0, 4))).toBe(65);

    // 정년 65세 → 상한과 같아 재고용 기간이 0 → 안 붙는다(73년생 모양)
    const at65 = simulate([emp], mk(65), OPT).people[0];
    expect(at65.rehireLastWorkDate).toBeUndefined();
    expect(at65.rehireSeverance).toBeUndefined();

    // 상한을 올리면 다시 붙는다(자체 제도로 더 쓰는 회사)
    const over = simulate([emp], { ...mk(65), rehire: { years: 1, payRate: 70, fromYear: 0, maxAge: 70 } }, OPT).people[0];
    expect(over.rehireLastWorkDate).toBeTruthy();
  });

  it('재고용이 안 붙으면 그 해 인건비·퇴직금에도 안 들어간다', () => {
    const 정년연도 = Number(simulate([emp], CUR, OPT).people[0].lastWorkDate.slice(0, 4));
    const off = simulate([emp], { key: 're', label: '재고용', steps: CURRENT_STEPS,
      rehire: { years: 1, payRate: 70, fromYear: 정년연도 + 1 } }, OPT);
    const nextYear = off.years.find((x) => x.year === 정년연도 + 1);
    expect(nextYear ? nextYear.payroll ?? 0 : 0).toBe(0);
    expect(nextYear ? nextYear.severancePaid : 0).toBe(0);
  });
});

describe('개인정보 — 받지 않으면 샐 수 없다 (#311 §3)', () => {
  // 주석을 떼고 본다. 설명 문구가 금지어에 걸려 시험이 벽지가 되는 일을 막는다
  const src = readFileSync('src/lib/calc/retirement-plan.ts', 'utf-8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

  it('주민등록번호·이름 입력칸이 없다', () => {
    expect(code).not.toMatch(/rrn|residentNumber|ssn|\bname\b/i);
  });

  it('서버로 보내지 않는다 — 네트워크 호출이 0건이다', () => {
    expect(code).not.toMatch(/fetch\(|axios|XMLHttpRequest|\/api\//);
  });

  it('확률·점수를 내지 않는다 (#311 §4)', () => {
    expect(code).not.toMatch(/확률|적중률|probability|score/i);
  });

  it('생년은 연월까지만 받는다 — 형식 검사가 YYYY-MM 이다', () => {
    expect(code).toMatch(/\\d\{4\}\)-\(\\d\{2\}\)\$/);
  });
});

describe('직군별 집계 — 「생산직만 몇 명 빠진다」가 전체 인원보다 중요하다', () => {
  const crew: Employee[] = [
    { id: 'P1', birthYM: '1969-06', hireDate: '2005-03-01', annualPay: 60_000_000, group: '생산' },
    { id: 'P2', birthYM: '1969-09', hireDate: '2006-03-01', annualPay: 50_000_000, group: '생산' },
    { id: 'S1', birthYM: '1972-03', hireDate: '2010-03-01', annualPay: 70_000_000, group: '사무' },
    { id: 'X1', birthYM: '1975-01', hireDate: '2012-03-01', annualPay: 40_000_000 },
  ];
  const opt = { boundary: 'monthEnd' as const, fromYear: 2027, toYear: 2040, payBasis: 'total' as const, allFullTime: true };

  it('직군 목록은 명단에 나온 순서를 지키고 미지정은 따로 묶는다', () => {
    const r = simulate(crew, CUR, opt);
    expect(r.groups).toEqual(['생산', '사무', NO_GROUP]);
  });

  it('같은 해에 생산직 2명이 빠지는 것이 직군 칸에서 보인다', () => {
    const r = simulate(crew, CUR, opt);
    const y29 = r.years.find((x) => x.year === 2029)!;
    expect(y29.retiring).toBe(2);
    expect(y29.byGroup['생산'].retiring).toBe(2);
    expect(y29.byGroup['사무'].retiring).toBe(0);
  });

  it('직군 합이 전체와 어긋나지 않는다 — 모든 해에서', () => {
    for (const sc of [CUR, PRO]) {
      const r = simulate(crew, sc, opt);
      for (const y of r.years) {
        const g = Object.values(y.byGroup);
        expect(g.reduce((a, x) => a + x.retiring, 0)).toBe(y.retiring);
        expect(g.reduce((a, x) => a + x.headcount, 0)).toBe(y.headcount);
        expect(g.reduce((a, x) => a + (x.severancePaid ?? 0), 0)).toBe(y.severancePaid);
        // 인건비는 직군별로 따로 반올림하므로 합이 1원 단위로 어긋날 수 있다
        expect(Math.abs(g.reduce((a, x) => a + (x.payroll ?? 0), 0) - (y.payroll ?? 0))).toBeLessThanOrEqual(g.length);
      }
    }
  });

  it('재고용 퇴직금도 직군 칸에 들어간다', () => {
    const re: Scenario = { key: 're', label: '재고용', steps: CURRENT_STEPS, rehire: { years: 1, payRate: 70 } };
    const r = simulate(crew, re, opt);
    const y30 = r.years.find((x) => x.year === 2030)!;
    expect(y30.byGroup['생산'].severancePaid).toBeGreaterThan(0);
    expect(y30.byGroup['생산'].severancePaid).toBe(
      (r.people[0].rehireSeverance ?? 0) + (r.people[1].rehireSeverance ?? 0),
    );
  });
});

describe('needs — 결론을 바꾸는 사실을 모르면 금액을 내지 않는다 (261127)', () => {
  const emp: Employee = { id: 'A1', birthYM: '1969-06', hireDate: '2005-03-01', annualPay: 60_000_000, group: '생산' };
  const bare = { boundary: 'monthEnd' as const, fromYear: 2027, toYear: 2040 };

  it('둘 다 안 답하면 needs 가 2개다', () => {
    const r = simulate([emp], CUR, bare);
    expect(r.needs.map((n) => n.key)).toEqual([PAY_BASIS_NEED.key, WEEKLY_HOURS_NEED.key]);
  });

  it('🔴 금액은 전부 null 이다 — 0 으로 보이면 안 된다', () => {
    const r = simulate([emp], CUR, bare);
    expect(r.totals.payroll).toBeNull();
    expect(r.totals.severancePaid).toBeNull();
    expect(r.people[0].severance).toBeNull();
    for (const y of r.years) {
      expect(y.payroll).toBeNull();
      expect(y.severancePaid).toBeNull();
      for (const g of Object.values(y.byGroup)) {
        expect(g.payroll).toBeNull();
        expect(g.severancePaid).toBeNull();
      }
    }
  });

  it('인원 구조는 그대로 낸다 — 연봉과 무관하게 참이기 때문이다', () => {
    const r = simulate([emp], CUR, bare);
    expect(r.totals.retiring).toBe(1);
    expect(r.years.find((x) => x.year === 2029)!.retiring).toBe(1);
    expect(r.years.find((x) => x.year === 2029)!.byGroup['생산'].retiring).toBe(1);
    expect(r.people[0].retireAge).toBe(60);
    expect(r.people[0].lastWorkDate).toBe('2029-06-30');
    expect(r.people[0].serviceYears).toBeGreaterThan(0);
  });

  it('하나만 답해도 금액이 안 나온다', () => {
    expect(simulate([emp], CUR, { ...bare, payBasis: 'total' }).totals.payroll).toBeNull();
    expect(simulate([emp], CUR, { ...bare, allFullTime: true }).totals.payroll).toBeNull();
  });

  it('15시간 미만인 사람이 있다고 답하면(false) 여전히 금액을 내지 않는다 — 명단에서 빼야 한다', () => {
    const r = simulate([emp], CUR, { ...bare, payBasis: 'total', allFullTime: false });
    expect(r.needs.map((n) => n.key)).toEqual([WEEKLY_HOURS_NEED.key]);
    expect(r.totals.payroll).toBeNull();
  });

  it('둘 다 답하면 금액이 나오고 needs 가 빈다', () => {
    const r = simulate([emp], CUR, { ...bare, payBasis: 'total', allFullTime: true });
    expect(r.needs).toHaveLength(0);
    expect(r.totals.payroll).toBeGreaterThan(0);
    expect(r.people[0].severance).toBeGreaterThan(0);
  });

  it('question 은 평가가 아니라 관찰할 수 있는 사실을 묻는다', () => {
    for (const n of [PAY_BASIS_NEED, WEEKLY_HOURS_NEED]) {
      expect(n.question).toMatch(/\?$/);
      expect(n.question).not.toMatch(/대상인가요|해당하나요|가능한가요/);
      expect(n.why).toMatch(/법|조/); // 왜 결론이 갈리는지 근거를 댄다
    }
  });
});

describe('assumptions — 가정은 숨기지 않고 함께 낸다', () => {
  const emp: Employee = { id: 'A1', birthYM: '1969-06', hireDate: '2005-03-01', annualPay: 60_000_000 };

  it('승급 0%·대체채용 없음·통상임금 비교 안 함·정년 도달일 기준을 always 싣는다', () => {
    const r = simulate([emp], CUR, OPT);
    const keys = r.assumptions.map((a) => a.key);
    for (const k of ['payRaise', 'replacementHire', 'ordinaryWageCompare', 'retirementBoundary']) {
      expect(keys).toContain(k);
    }
    for (const a of r.assumptions) expect(a.note.length).toBeGreaterThan(10);
  });

  it('4대보험 요율을 주면 그 가정이 사라진다', () => {
    expect(simulate([emp], CUR, OPT).assumptions.map((a) => a.key)).toContain('employerRate');
    expect(simulate([emp], CUR, { ...OPT, employerRate: 11 }).assumptions.map((a) => a.key)).not.toContain('employerRate');
  });

  it('기본급만이라고 답하면 과소 추정임을 가정으로 알린다', () => {
    const r = simulate([emp], CUR, { ...OPT, payBasis: 'base' });
    expect(r.needs).toHaveLength(0);
    const a = r.assumptions.find((x) => x.key === 'payBasis')!;
    expect(a.note).toMatch(/작게 나옵니다/);
  });

  it('정년 도달일 기준이 고른 값으로 찍힌다', () => {
    expect(simulate([emp], CUR, OPT).assumptions.find((a) => a.key === 'retirementBoundary')!.value).toBe('생월 말일');
    expect(simulate([emp], CUR, { ...OPT, boundary: 'yearEnd' }).assumptions.find((a) => a.key === 'retirementBoundary')!.value).toBe('그 해 말일');
  });
});

describe('정년 도달일 기준 — 여기서 일정이 최대 1년 갈린다', () => {
  it('생일 기준은 생월 1일로 잡는다 — 생년월일을 받지 않으므로 그 달에서 가장 이른 날', () => {
    expect(reachDate('1968-06', 60, 'birthMonthStart')).toBe('2028-06-01');
    expect(reachDate('1968-06', 60, 'monthEnd')).toBe('2028-06-30');
    expect(reachDate('1968-06', 60, 'yearEnd')).toBe('2028-12-31');
  });

  it('같은 사람이라도 기준에 따라 정년 도달일이 최대 1년 가까이 벌어진다', () => {
    const a = resolveRetirement('1968-01', CURRENT_STEPS, 'birthMonthStart').lastWorkDate;
    const b = resolveRetirement('1968-01', CURRENT_STEPS, 'yearEnd').lastWorkDate;
    expect(a).toBe('2028-01-01');
    expect(b).toBe('2028-12-31');
  });

  it('가정 문구가 세 갈래로 갈린다', () => {
    const emp: Employee = { id: 'A1', birthYM: '1968-06', hireDate: '2005-03-01', annualPay: 60_000_000 };
    const v = (b: 'monthEnd' | 'yearEnd' | 'birthMonthStart') =>
      simulate([emp], CUR, { ...OPT, boundary: b }).assumptions.find((a) => a.key === 'retirementBoundary')!;
    expect(v('monthEnd').value).toBe('생월 말일');
    expect(v('yearEnd').value).toBe('그 해 말일');
    expect(v('birthMonthStart').value).toBe('생월 1일(생일 기준·가장 이른 날)');
    expect(v('birthMonthStart').note).toMatch(/가장 이른 날/);
  });
});

describe('재고용 절차 기한 — 특위안(안내 3개월 전 · 제외 서면통지 30일 전)', () => {
  const re: Scenario = { key: 're', label: '재고용', steps: CURRENT_STEPS, rehire: { years: 1, payRate: 70, fromYear: 2028 } };
  const emp = (birthYM: string): Employee => ({ id: 'A1', birthYM, hireDate: '2005-03-01', annualPay: 60_000_000 });

  it('1968년 1월생·생일 기준이면 안내는 2027년 10월, 제외 통지는 2027년 12월이다', () => {
    const p = simulate([emp('1968-01')], re, { ...OPT, boundary: 'birthMonthStart' }).people[0];
    expect(p.lastWorkDate).toBe('2028-01-01');
    expect(p.rehireNoticeDue).toBe('2027-10-01');
    expect(p.rehireExclusionDue).toBe('2027-12-02');
  });

  it('같은 사람이 그 해 말일 기준이면 기한이 1년 가까이 밀린다', () => {
    const p = simulate([emp('1968-01')], re, { ...OPT, boundary: 'yearEnd' }).people[0];
    expect(p.lastWorkDate).toBe('2028-12-31');
    expect(p.rehireNoticeDue).toBe('2028-09-30');
    expect(p.rehireExclusionDue).toBe('2028-12-01');
  });

  it('재고용이 안 붙는 사람에게는 기한을 내지 않는다 — 할 일이 없는 날짜를 띄우지 않는다', () => {
    // 1967년생은 정년 2027 → 재고용 시작 연도(2028) 전이라 붙지 않는다
    const p = simulate([emp('1967-05')], re, OPT).people[0];
    expect(p.rehireLastWorkDate).toBeUndefined();
    expect(p.rehireNoticeDue).toBeUndefined();
    expect(p.rehireExclusionDue).toBeUndefined();
  });

  it('말일 역산에서 달을 넘기지 않는다 — 5월 31일의 3개월 전은 2월 28·29일', () => {
    const p = simulate([emp('1968-05')], re, { ...OPT, boundary: 'monthEnd' }).people[0];
    expect(p.lastWorkDate).toBe('2028-05-31');
    expect(p.rehireNoticeDue).toBe('2028-02-29'); // 2028 은 윤년
  });
});
