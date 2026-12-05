// Phase 3.1: 노무 계산기 — Python 급여자동화 src/ 모듈을 TS로 포팅
// Source: /home/ubuntu/onedrive/_10_고객/_active/급여자동화/src/{severance,minimum_wage,payroll_calc}.py
// 산식 정확성: 실제 매장 급여 처리에 사용 중인 검증된 코드와 동일

import { calcSeverance as severanceEngine } from './calc/severance';
import type { Assumption, Need } from './calc/needs';
import { calcRetirementTax as retirementTaxEngine } from './calc/retirement-tax';
import { checkMinWage as minWageEngine } from './calc/min-wage';
import { rateOn } from '@/content/rates';
import { todayKst } from './tool-kit';
import { severanceLeavePay } from './chat/severance-link';
import { dailyOrdinaryWage, dec2, hourlyOrdinaryWage, payableWon } from './calc/wage-rounding';

// ────────────── 1. 최저임금 ──────────────
// 정본 = src/lib/calc/min-wage.ts(시행령 §5① 환산) + src/content/rates.ts(고시 금액). /tools/min-wage 와 같은 답을 낸다.
// 고시가 없는 해는 다른 해 값으로 대신하지 않고 오류를 낸다.
const DEFAULT_MONTHLY_HOURS = 209; // 주40h + 주휴8h = 월 209h

// 261127 — 공통 형식(./calc/needs.ts). 최저임금의 주 시간은 이상·미달을 뒤집으므로 needs, 통상임금의 월 209시간은 금액만 바꾸므로 assumptions
const MIN_WAGE_HOURS_NEED: Need = {
  key: 'weekly_hours',
  question: '근로계약서에 적힌 1주 근로시간이 몇 시간인가요? 연장근로는 빼고 알려 주세요.',
  why: '월급을 최저임금과 비교할 때는 (1주 소정근로시간 + 주휴 시간) × 365 ÷ 7 ÷ 12 시간으로 나눕니다(최저임금법 시행령 제5조제1항). 시간이 달라지면 이상·미달이 바뀌므로 이 시간을 알기 전에는 비교하지 않습니다.',
};
const monthlyHoursAssumption = (): Assumption => ({
  key: 'monthly_hours',
  value: DEFAULT_MONTHLY_HOURS,
  note: '월 소정근로시간을 넣지 않아 주 40시간(주휴 포함 월 209시간)으로 보았습니다. 1주 근로시간이 40시간보다 짧거나 길면 시간급이 달라지니 월 소정근로시간을 넣어 다시 계산합니다.',
});
/** 월 소정근로시간 — 넣지 않으면 209(assumptions 에 적는다). 0 이하는 오류(종전 `|| 209` 는 0 도 209 로 바꿨다) */
function monthlyHoursOf(v: number | undefined): number {
  if (v == null) return DEFAULT_MONTHLY_HOURS;
  if (!(Number.isFinite(v) && v > 0)) throw new Error('월 소정근로시간을 확인해 주세요');
  return v;
}

export function checkMinWage(input: {
  base_pay: number;
  fixed_allowances?: number;
  year?: number;
  weekly_hours?: number;
}) {
  const year = input.year || Number(todayKst().slice(0, 4));
  const rate = rateOn('minWageHourly', `${year}-01-01`);
  if (!rate) throw new Error(`${year}년 최저임금 고시를 찾지 못했습니다. 고시된 해만 계산합니다.`);
  const won = (n: number) => n.toLocaleString('ko-KR');
  const assumptions: Assumption[] = input.year ? [] : [{ key: 'year', value: year, note: `해를 넣지 않아 올해(${year}년) 최저임금과 비교했습니다.` }];
  // 주 시간을 모르면 비교하지 않는다 — 종전에는 주 40시간으로 채워 「한 달 ○원 적음」을 단정했다(261127)
  if (input.weekly_hours == null) {
    return {
      ok: null,
      actual: input.base_pay + (input.fixed_allowances || 0),
      min_monthly: null,
      min_hourly: rate.value,
      monthly_hours: null,
      actual_hourly: null,
      shortfall: null,
      needs: [MIN_WAGE_HOURS_NEED],
      assumptions,
      message: `1주 소정근로시간을 알아야 ${year}년 최저임금과 비교할 수 있습니다. 월 환산 시간이 이 시간으로 정해집니다.`,
      legal_basis: `최저임금법 제5조·제6조, 시행령 제5조 제1항 / ${rate.basis} 시간급 ${won(rate.value)}원`,
    };
  }
  const weekly_hours = input.weekly_hours;
  const r = minWageEngine({ unit: 'month', amount: input.base_pay + (input.fixed_allowances || 0), weeklyHours: weekly_hours, minHourly: rate.value });
  return {
    ok: r.meets,
    actual: r.counted,
    min_monthly: r.required,
    min_hourly: rate.value,
    monthly_hours: r.hours,
    actual_hourly: r.hourly,
    shortfall: r.shortfall,
    needs: [] as Need[],
    assumptions,
    message: r.meets
      ? `${year}년 최저임금 이상 (시간당 ${won(r.hourly)}원 ≥ ${won(rate.value)}원)`
      : `${year}년 최저임금보다 한 달 ${won(r.shortfall)}원 적음 (시간당 ${won(r.hourly)}원 < ${won(rate.value)}원)`,
    legal_basis: `최저임금법 제5조·제6조, 시행령 제5조 제1항 / ${rate.basis} 시간급 ${won(rate.value)}원 (주 ${weekly_hours}시간 → 월 ${r.hours}시간 환산 ${won(r.required)}원)`,
  };
}

// ────────────── 2. 통상임금 ──────────────
export function calcOrdinaryWage(input: {
  monthly_fixed_pay: number; // 매월 정기·일률 지급 임금 (기본급 + 고정수당)
  monthly_hours?: number; // 월 통상근로시간 (넣지 않으면 209 — assumptions 에 적는다)
}) {
  const monthly_hours = monthlyHoursOf(input.monthly_hours);
  const assumptions: Assumption[] = input.monthly_hours == null ? [monthlyHoursAssumption()] : [];
  const ordinary_monthly = input.monthly_fixed_pay;
  // 261113 — 끝수 규칙(src/lib/calc/wage-rounding.ts): 시간급·1일 통상임금은 버리지 않고 끝수 그대로 둔다.
  // 예전에는 시급을 원 단위로 버려(14,354원) 수당이 정확값보다 적게 나왔다.
  const ordinary_hourly = monthly_hours > 0 ? hourlyOrdinaryWage(ordinary_monthly, monthly_hours) : 0;
  const ordinary_daily = monthly_hours > 0 ? dailyOrdinaryWage(ordinary_monthly, 8, monthly_hours) : 0;
  return {
    ordinary_monthly,
    ordinary_hourly,
    ordinary_daily,
    ordinary_hourly_text: dec2(ordinary_hourly),
    ordinary_daily_text: dec2(ordinary_daily),
    needs: [] as Need[],
    assumptions,
    rounding: '시간급·1일 통상임금은 끝수를 버리지 않는다. 수당은 마지막 금액에서 원 미만을 올린다. calc_overtime 에는 ordinary_hourly 를 끝수 그대로 넘기거나 monthly_fixed_pay 를 넘긴다.',
    legal_basis:
      '근로기준법 시행령 제6조 / 통상임금 = 정기·일률·고정 임금 / 월 소정근로시간(209h, 주40h+주휴) / ' +
      '2024.12.19 대법원 전원합의체 판결(2020다247190)로 "고정성" 요건 폐기, 정기성·일률성만 충족하면 인정. / ' +
      '끝수: 법령에 통상임금 끝수 규정 없음(임금복지과-183) — 원 미만 올림은 퇴직연금복지과-777 취지에 맞춘 사이트 규칙.',
  };
}

// ────────────── 3. 연장·야간·휴일수당 ──────────────
export function calcOvertime(input: {
  ordinary_hourly?: number; // 통상시급 — 끝수 그대로(calc_ordinary_wage 의 ordinary_hourly)
  monthly_fixed_pay?: number; // 또는 월 통상임금 — 주면 곱셈을 먼저 하고 나눗셈은 한 번만 한다
  monthly_hours?: number; // 월 통상근로시간 (기본 209)
  overtime_hours?: number; // 연장근로 시간
  night_hours?: number; // 야간근로 시간 (22:00~06:00)
  holiday_hours_within_8?: number; // 휴일 8시간 이내
  holiday_hours_over_8?: number; // 휴일 8시간 초과
}) {
  // 261113 — 끝수 규칙(src/lib/calc/wage-rounding.ts): 원 미만은 수당마다 마지막 금액에서 한 번 올린다.
  const monthly = input.monthly_fixed_pay;
  const hours = monthlyHoursOf(input.monthly_hours);
  if (!(monthly && monthly > 0) && !(input.ordinary_hourly && input.ordinary_hourly > 0)) {
    throw new Error('통상시급(ordinary_hourly) 또는 월 통상임금(monthly_fixed_pay)이 필요합니다.');
  }
  // 월 통상임금으로 셀 때만 209 를 쓴다 — 통상시급을 받으면 월 시간은 쓰지 않는다
  const assumptions: Assumption[] = monthly && monthly > 0 && input.monthly_hours == null ? [monthlyHoursAssumption()] : [];
  const pay = (rate: number, h: number | undefined) =>
    payableWon(monthly && monthly > 0 ? (monthly * rate * (h || 0)) / hours : (input.ordinary_hourly as number) * rate * (h || 0));
  const overtime_pay = pay(1.5, input.overtime_hours);
  const night_pay = pay(0.5, input.night_hours); // 가산 0.5
  const holiday_pay_normal = pay(1.5, input.holiday_hours_within_8);
  const holiday_pay_extra = pay(2.0, input.holiday_hours_over_8);
  const total = overtime_pay + night_pay + holiday_pay_normal + holiday_pay_extra;
  return {
    overtime_pay,
    night_pay,
    holiday_pay_within_8: holiday_pay_normal,
    holiday_pay_over_8: holiday_pay_extra,
    total,
    needs: [] as Need[],
    assumptions,
    legal_basis:
      '근로기준법 제56조 / 연장: 통상임금×1.5 / 야간(22~06시): 가산 0.5 (총 1.5) / ' +
      '휴일 8h 이내: 1.5 / 휴일 8h 초과: 2.0',
  };
}

// ────────────── 4. 퇴직금 ──────────────

// ────────────── 4-tax. 퇴직소득세 ──────────────
// 정본 엔진(src/lib/calc/retirement-tax.ts) — /tools/retirement-tax·/tools/severance.html 과 같은 값을 낸다. 여기서는 응답 키만 잇는다.
// 키는 예전 그대로(snake_case). svc_deduction 은 근속연수공제 표 값(소득세법 §48①1)이고,
// 퇴직급여가 그보다 적을 때의 상한(§48②)은 after_deduction(= 퇴직급여 − 적용 공제)에 들어간다 — 예전 출력과 같다.
// 엔진이 계산하지 않는 경우(2022. 12. 31. 이전 퇴사 등)는 엔진 오류를 그대로 던진다. calcSeverance 가 받아 이유만 남긴다.
const RETIREMENT_TAX_BASIS =
  '소득세법 제48조 제1항 제1호(근속연수공제)·제2호(환산급여공제) · 제48조 제2항(근속연수공제는 퇴직급여까지) · 제14조 제6항(과세표준) · ' +
  '제55조 제1항·제2항(기본세율, 환산산출세액 × 근속연수 ÷ 12) · 시행령 제105조 제1항(근속연수 — 마지막 근무일까지, 1년 미만은 1년) · ' +
  '국고금 관리법 제47조(10원 미만 버림) · 지방세법 제103조의13 제1항(지방소득세 = 소득세 × 10%) / ' +
  '환산급여 = (퇴직급여 − 근속연수공제) × 12 ÷ 근속연수 / 2023. 1. 1. 이후 퇴사만 계산(법률 제19196호 부칙 제13조·제14조)';

export function calcRetirementTax(severance_pay: number, hire_date: string, last_work_date: string) {
  const r = retirementTaxEngine({ pay: severance_pay, hireDate: hire_date, lastWorkDate: last_work_date });
  return {
    severance_pay,
    service_years: r.years,
    svc_deduction: r.serviceDeductionTable,
    after_deduction: severance_pay - r.serviceDeduction,
    converted_wage: r.converted,
    cw_deduction: r.convertedDeduction,
    tax_base: r.taxBase,
    converted_tax: r.convertedTax,
    income_tax: r.incomeTax,
    local_tax: r.localTax,
    total_tax: r.total,
    legal_basis: RETIREMENT_TAX_BASIS,
  };
}

/**
 * calc_severance 인자 형 검사(261127 G4 R12) — /api/tools/calc 와 챗봇은 JSON 인자를 그대로 받으므로 형이 틀리면 멈춘다.
 * 종전에는 hours_changed:"true"(문자열)를 「바뀐 적 없음」으로 보고 계산했다.
 * 선택 인자의 null 은 넣지 않은 것으로 본다 — excluded_days 가 있으면 excluded_wage:null 은 빈칸이라 엔진이 멈춘다(R11).
 */
const SEVERANCE_NUMBER_ARGS = ['annual_bonus', 'annual_leave_pay', 'unused_annual_leave_days', 'annual_leave_daily_wage', 'ordinary_daily_wage', 'weekly_hours', 'excluded_days', 'excluded_wage'] as const;
const SEVERANCE_BOOLEAN_ARGS = ['include_tax', 'hours_changed'] as const;

function checkSeveranceArgs(a: Record<string, unknown>): void {
  const bad = (name: string, want: string): never => {
    throw new Error(`calc_severance 인자 형식이 맞지 않습니다 — ${name}: ${want}`);
  };
  if (typeof a.hire_date !== 'string') bad('hire_date', 'YYYY-MM-DD 글자');
  if (typeof a.last_work_date !== 'string') bad('last_work_date', 'YYYY-MM-DD 글자');
  const w = a.wages_3months;
  if (!Array.isArray(w) || w.length !== 3 || !w.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0)) bad('wages_3months', '0 이상 숫자 3개');
  for (const k of SEVERANCE_NUMBER_ARGS) {
    const v = a[k];
    if (v != null && !(typeof v === 'number' && Number.isFinite(v))) bad(k, '숫자');
  }
  if (a.excluded_days != null && !Number.isInteger(a.excluded_days)) bad('excluded_days', '0 이상 정수');
  for (const k of SEVERANCE_BOOLEAN_ARGS) {
    const v = a[k];
    if (v != null && typeof v !== 'boolean') bad(k, 'true 또는 false(따옴표 없이)');
  }
}

export function calcSeverance(input: {
  hire_date: string; // YYYY-MM-DD
  last_work_date: string;
  wages_3months: [number, number, number]; // 전3, 전2, 전1
  annual_bonus?: number;
  /** 퇴직 전 1년 동안 받은 연차수당 총액(3/12 를 평균임금에 넣는다) */
  annual_leave_pay?: number;
  /** 예전 인자 — annual_leave_pay 가 없을 때만 1일 수당 × 일수로 본다 */
  unused_annual_leave_days?: number;
  annual_leave_daily_wage?: number;
  ordinary_daily_wage?: number;
  include_tax?: boolean; // true 시 퇴직소득세 함께 계산
  /** 4주 평균 1주 소정근로시간 — 없으면 지급 대상인지 따지지 않는다(status hours-unknown, eligible false) */
  weekly_hours?: number;
  /** 평균임금 산정기간에서 빼는 기간의 일수와 그 기간 임금(근로기준법 시행령 제2조제1항 등). 일수가 있으면 임금도 넣는다(없으면 0) */
  excluded_days?: number;
  excluded_wage?: number;
  /** 재직 중 1주 소정근로시간이 15시간 이상·미만 사이에서 바뀐 적 — true 면 계산하지 않는다(엔진이 멈춘다) */
  hours_changed?: boolean;
}) {
  checkSeveranceArgs(input as unknown as Record<string, unknown>);
  // 정본 엔진(src/lib/calc/severance.ts) — /tools/severance.html·/exit·MCP 와 같은 값·같은 지급 대상(261126 결정 D2)
  const r = severanceEngine({
    hireDate: input.hire_date,
    lastWorkDate: input.last_work_date,
    wageTotal: input.wages_3months.reduce((a, b) => a + b, 0),
    annualBonus: input.annual_bonus || 0,
    annualLeavePay: severanceLeavePay(input),
    dailyOrdinaryWage: input.ordinary_daily_wage || 0,
    weeklyHours: input.weekly_hours ?? undefined,
    excludedDays: input.excluded_days ?? undefined,
    excludedWage: input.excluded_wage ?? undefined,
    hoursChanged: input.hours_changed ?? undefined,
  });
  // needs 가 남으면(hours-unknown) null — 세금·실수령도 내지 않는다(261127). 챗봇 인자 이름으로 key 를 바꿔 싣는다
  const severance_pay = r.amount;
  const needs: Need[] = r.needs.map((n) => (n.key === 'weeklyHours' ? { ...n, key: 'weekly_hours' } : n));

  const result: {
    hire_date: string;
    last_work_date: string;
    retirement_date: string;
    service_days: number;
    eligible: boolean;
    status: typeof r.status;
    one_year: boolean;
    hours_15: boolean | null;
    three_months_start: string;
    total_days_3m: number;
    excluded_days?: number;
    excluded_wage?: number;
    average_days?: number;
    wage_total: number;
    bonus_addition: number;
    annual_leave_addition: number;
    avg_wage_base: number;
    daily_avg_wage: number;
    applied_daily_wage: number;
    wage_type: string;
    severance_pay: number | null;
    needs: Need[];
    assumptions: Assumption[];
    legal_basis: string;
    tax?: ReturnType<typeof calcRetirementTax>;
    net_severance?: number;
  } = {
    hire_date: input.hire_date,
    last_work_date: input.last_work_date,
    retirement_date: r.retirementDate,
    service_days: r.serviceDays,
    // 지급 대상 = 1년 그리고 4주 평균 주 15시간(웹 엔진과 같은 뜻). 1년 여부는 one_year 로 따로 둔다(261126 D2 — 종전 eligible = 1년만)
    eligible: r.eligible,
    status: r.status,
    one_year: r.oneYear,
    hours_15: r.hours15,
    three_months_start: r.segments[0].from,
    total_days_3m: r.periodDays,
    ...(r.excludedDays > 0 ? { excluded_days: r.excludedDays, excluded_wage: input.excluded_wage ?? 0, average_days: r.averageDays } : {}),
    wage_total: input.wages_3months.reduce((a, b) => a + b, 0),
    bonus_addition: r.bonusAdd,
    annual_leave_addition: r.leaveAdd,
    avg_wage_base: r.baseTotal,
    daily_avg_wage: r.dailyAverage,
    applied_daily_wage: r.dailyApplied,
    wage_type: r.applied === 'ordinary' ? '통상임금' : '평균임금',
    severance_pay,
    needs,
    assumptions: [],
    legal_basis:
      '근로자퇴직급여 보장법 제8조 + 시행령 제3조 / ' +
      '퇴직금 = 1일평균임금 × 30 × 재직일수 ÷ 365 (고용노동부 퇴직금 계산기와 같은 끝수: 평균임금 소수 둘째 자리 올림, 퇴직금 원 단위 반올림) / ' +
      '평균임금 = 퇴직 직전 3개월 임금총액 / 총일수 (상여금·연차수당 가산) / 통상임금이 더 높으면 통상임금 사용' +
      (r.excludedDays > 0
        ? ` / 제외기간 ${r.excludedDays}일과 그 기간 임금 ${(input.excluded_wage ?? 0).toLocaleString('ko-KR')}원을 산정기간·임금총액에서 뺐다(근로기준법 시행령 제2조 제1항 등)`
        : '') +
      {
        eligible: '',
        'under-1y': ' / ★ 계속근로 1년 미만 — 퇴직급여법 제4조 제1항에 따라 퇴직금 지급 대상이 아니다(금액은 참고값)',
        'under-15h': ` / ★ 4주 평균 1주 소정근로시간 ${input.weekly_hours}시간 — 15시간 미만이라 퇴직급여법 제4조 제1항 단서에 따라 퇴직금 지급 대상이 아니다(금액은 참고값)`,
        'hours-unknown': ' / ★ 1주 소정근로시간을 몰라 금액을 내지 않았다 — 4주 평균 1주 소정근로시간이 15시간 이상이어야 지급 대상이다(퇴직급여법 제4조 제1항 단서). needs 의 질문으로 시간을 확인한다',
      }[r.status],
  };

  if (input.include_tax && severance_pay !== null) {
    // 퇴직소득세 엔진은 마지막 근무일을 퇴사일로 받는다(국세청 프로그램 「퇴사일」). 계산기는 퇴직일에서 하루 빼서 같은 날을 넘긴다
    try {
      const tax = calcRetirementTax(severance_pay, input.hire_date, input.last_work_date);
      result.tax = tax;
      result.net_severance = severance_pay - tax.total_tax;
    } catch (e) {
      // 퇴직금은 그대로 내고 세액은 비운다 — 종전 표를 쓸 2022년 이전 퇴사를 현행 표로 계산하지 않는다(법률 제19196호 부칙 제13조·제14조)
      result.legal_basis += ` / ★ 퇴직소득세는 계산하지 않았다 — ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  return result;
}

// ────────────── 5. 법조항 lookup ──────────────
import { supabaseAdmin } from './supabase-server';
import { supabase } from './supabase';
const db = supabaseAdmin || supabase;

// ★ 2026-10-06 — 1,200 에서 올렸다. 2026-09-03 에 QA 패킷이 **정확히 이 값**으로
// 자르다가 코퍼스 12% 가 영향받았다(노조법 시행령 별표1 50% 소실, 노조법 제81조
// 운영비 원조 고려요소 2개 소실, 공무원노조법 제17조 준용목록 통째 소실).
// 조문은 원칙을 앞에, 예외·준용·세부기준을 뒤에 쓴다 — 뒤를 자르면 단서가 사라진다.
// 이 함수는 조문 **하나**만 돌려주므로 넉넉히 둔다. 실측 3,000자 초과는 9건(0.15%).
const LAW_BODY_LIMIT = 4000;

// select 문자열이 길면 supabase-js 가 행 타입을 GenericStringError 로 추론한다.
// 명시적으로 적어 둔다.
type LawArticleRow = {
  law_name: string;
  article_number: number;
  sub_number: number | null;
  article_label: string;
  article_title: string | null;
  raw_title: string | null;
  body: string | null;
  effective_date: string | null;
  law_kind: string | null;
  is_deleted: boolean | null;
  is_heading: boolean | null;
  is_byeolpyo: boolean | null;
};

/**
 * 법조항 조회. 2026-10-05 로 본문까지 돌려준다.
 *
 * 종전에는 `.eq(article_number).maybeSingle()` 로 제목만 읽었다. 그 테이블에
 * 93종 7,887행(본문 982만자)을 적재하면서 **`maybeSingle()` 이 깨진다** —
 * `(법령, 조번호)` 가 유일하지 않기 때문이다.
 *   · 제105조 와 제105조의2 가 둘 다 `article_number = 105`
 *   · 별표 1 과 제1조 가 둘 다 1
 *   · 장·절 표제가 조문과 같은 번호를 쓴다
 * 실측 — 2행 이상인 조합이 1,584건(해당 4,456행)이다.
 *
 * 그래서 `article_label`(제105조 / 제105조의2 / 별표 1 / 서식 3)로 좁히고,
 * 본문 조문을 우선한다(표제·별표는 뒤로). `sub` 로 가지번호를 받는다 —
 * **직장 내 괴롭힘이 제76조의2·제76조의3** 이라 가지번호 없이는 핵심 조항을 못 찾는다.
 */
export async function lookupLawArticle(input: {
  law: string;
  article: number;
  sub?: number;
}, onLookupFailure?: () => void) {
  const label = `제${input.article}조${input.sub ? `의${input.sub}` : ''}`;
  const { data, error } = await db
    .from('law_articles')
    .select(
      'law_name, article_number, sub_number, article_label, article_title, raw_title, body, ' +
        'effective_date, law_kind, is_deleted, is_heading, is_byeolpyo'
    )
    .eq('law_name', input.law)
    .eq('article_label', label)
    // 표제·별표보다 본문 조문을 먼저 — 표제는 제목이 비어 있어 뒤로 밀린다
    .order('is_heading', { ascending: true })
    .order('is_byeolpyo', { ascending: true })
    .order('ordinal', { ascending: true })
    .limit(1);

  const row = (data as LawArticleRow[] | null)?.[0];
  if (error) onLookupFailure?.();
  if (error || !row) {
    return {
      exists: false,
      law: input.law,
      article: input.article,
      sub: input.sub,
      message: `${input.law} ${label}는 캐시에 없습니다. 법제처(law.go.kr) 직접 확인 권장.`,
    };
  }

  // 삭제된 조문도 「없다」가 아니다 — 삭제됐다는 사실이 답이다
  if (row.is_deleted) {
    return {
      exists: true,
      deleted: true,
      law: row.law_name,
      article: row.article_number,
      sub: row.sub_number ?? undefined,
      title: null,
      body: row.body,
      effective_date: row.effective_date,
      message: `${row.law_name} ${label}는 삭제된 조문입니다 — ${row.body}. 다른 조문으로 옮겨졌는지 확인이 필요합니다.`,
    };
  }

  const title = row.article_title || row.raw_title || null;
  const body = (row.body || '').slice(0, LAW_BODY_LIMIT);
  const cut = (row.body || '').length > LAW_BODY_LIMIT;
  return {
    exists: true,
    law: row.law_name,
    article: row.article_number,
    sub: row.sub_number ?? undefined,
    title,
    body,
    truncated: cut,
    law_kind: row.law_kind,
    effective_date: row.effective_date,
    message:
      `${row.law_name} ${label}${title ? ` (${title})` : ''} — 시행 ${row.effective_date ?? '미확인'}, ` +
      `법제처 원문${cut ? ' (★ 뒷부분이 잘렸다. 조문은 예외·준용·세부기준을 뒤에 쓰므로 ' +
        '단서가 더 있을 수 있다. 전문은 law.go.kr)' : ''}\n${body}`,
  };
}

// ────────────── 6. 유사 판례 검색 ──────────────
export async function searchSimilarCases(input: { query_text: string; embedding: number[]; max_count?: number }) {
  const max_count = input.max_count || 3;
  const { data, error } = await db.rpc('search_similar_cases_hybrid', {
    query: input.query_text.slice(0, 500),
    query_embedding: input.embedding,
    category: '',
    limit: max_count,
    semantic_weight: 0.6,
  });
  if (error || !Array.isArray(data)) return { count: 0, cases: [] };
  return {
    count: data.length,
    cases: data.map((c: { id: string; title: string; decision_date?: string; decision_result?: string; holding_summary?: string }) => ({
      id: c.id,
      title: c.title,
      date: c.decision_date,
      result: c.decision_result,
      summary: (c.holding_summary || '').slice(0, 240),
    })),
  };
}
