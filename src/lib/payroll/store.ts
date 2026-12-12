// 매장 월급제 직원 한 사람의 달 급여 — 「매장 급여관리 스펙 v2」의 근무형태별 산식.
//
// 근무형태마다 월급을 「분모」 시간으로 나눠 통상시급을 내고, 기본·고정연장·주말연장·연차 칸에 시간을 곱한다.
// 기본 분모는 기본 + 고정연장 + 주말연장 + 연차 시간의 합이다(주6일 209 + 32.6 + 60.9 + 8 = 310.5).
// 연장 시간은 가산(1.5배)이 이미 들어간 「환산 시간」이다 — 그래서 칸을 다 더하면 월급이 된다.
// 시간 값은 회사(사업장)마다 다를 수 있어 설정으로 바꿀 수 있게 둔다. 이 값은 사무소 스펙에서 온 것이고 법정 값이 아니다.
//
// 공제(4대보험 근로자 몫·근로소득세·지방소득세)는 사이트 계산기와 같은 엔진(take-home-pay.ts)을 쓴다 —
// 요율·간이세액표는 그 엔진의 날짜 축(rates.ts, 2026. 2. 27. 개정 간이세액표)에서 온다. 다른 해 값으로 대신하지 않는다.
import { calcTakeHomePay, takeHomeRatesOn, type TakeHomeRates } from '@/lib/calc/take-home-pay';
import { roundDown10 } from './values';

export type WorkType = 'six' | 'five' | 'fiveHalf';

export interface WorkTypeHours {
  label: string;
  /** 기본(소정) 시간 */
  base: number;
  /** 고정연장(환산 시간) */
  fixedOt: number;
  /** 주말연장(환산 시간) */
  weekendOt: number;
  /** 연차(시간) */
  leave: number;
}

/** 스펙 v2 의 기본값. 분모 = 네 시간의 합 */
export const DEFAULT_WORK_TYPES: Record<WorkType, WorkTypeHours> = {
  six: { label: '주6일', base: 209, fixedOt: 32.6, weekendOt: 60.9, leave: 8 },
  five: { label: '주5일', base: 209, fixedOt: 32.6, weekendOt: 0, leave: 8 },
  fiveHalf: { label: '주5일 하프', base: 174, fixedOt: 26.1, weekendOt: 0, leave: 6.4 },
};

/** 소수 시간을 더할 때 생기는 부동소수 끝을 지운다(310.49999… → 310.5) */
export const denominatorOf = (h: WorkTypeHours): number => Math.round((h.base + h.fixedOt + h.weekendOt + h.leave) * 1000) / 1000;

export type Rounding = 'round' | 'floor' | 'none';

export interface StoreRules {
  workTypes: Record<WorkType, WorkTypeHours>;
  /** 칸 금액(시급 × 시간)의 끝수. 원본 엑셀의 수식과 맞춰 고른다 — 기본은 원 단위 반올림(ROUND(x,0)) */
  componentRounding: Rounding;
  /** 날짜에 맞는 4대보험 요율·간이세액표. null 이면 그 달은 공제를 계산하지 않는다 */
  rates: TakeHomeRates | null;
}

/** period(YYYY-MM)의 말일 기준 요율로 기본 규칙을 만든다 */
export function storeRulesFor(period: string, override: Partial<Pick<StoreRules, 'workTypes' | 'componentRounding'>> = {}): StoreRules {
  const [y, m] = period.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return {
    workTypes: { ...DEFAULT_WORK_TYPES, ...(override.workTypes ?? {}) },
    componentRounding: override.componentRounding ?? 'round',
    rates: takeHomeRatesOn(last),
  };
}

export interface StorePayInput {
  name: string;
  workType: WorkType;
  /** 계약 월급(원) */
  monthlyWage: number;
  /** 기준일수 = 그 달의 날수 */
  basisDays: number;
  /** 결근·중도입퇴사로 빼는 날수 */
  absentDays?: number;
  /** 비고 「매월 N만원 추가수당」 */
  extraAllowance?: number;
  /** 비고 「가불공제 N」 */
  advanceDeduction?: number;
  /** 중도입사자 — 그 달 국민연금·건강·장기요양을 걷지 않는다(스펙 v2) */
  midJoin?: boolean;
  /** 공제대상가족 수(본인 포함, 기본 1) */
  family?: number;
  /** 8~20세 자녀 수 */
  children?: number;
  /** 국민연금 제외(만 60세 이상 등) */
  npsExempt?: boolean;
  /** 식대 비과세(월 20만원 한도는 엔진이 적용) */
  meal?: number;
  /** 신고한 보수월액. 넣으면 국민연금·건강·장기요양을 이 금액으로 계산한다 */
  insuredWage?: number;
}

export interface StorePayRow {
  name: string;
  workType: WorkType;
  denominator: number;
  /** 통상시급(끝수 그대로) */
  hourly: number;
  base: number;
  fixedOt: number;
  weekendOt: number;
  leave: number;
  extraAllowance: number;
  /** 결근공제 = ROUNDDOWN(월급 ÷ 기준일수 × 공제일, -1) */
  absence: number;
  /** 지급 합계 = 네 칸 + 추가수당 − 결근공제 */
  payTotal: number;
  nps: number;
  health: number;
  ltc: number;
  employment: number;
  /** 과세 급여가 간이세액표 밖(1천만원 초과)이면 null */
  incomeTax: number | null;
  localTax: number | null;
  advanceDeduction: number;
  deductionTotal: number | null;
  netPay: number | null;
  /** 네 칸 합과 월급의 차이(끝수 때문에 생긴 원) */
  roundingGap: number;
  warnings: string[];
}

const roundBy = (x: number, how: Rounding) => (how === 'floor' ? Math.floor(x + 1e-9) : how === 'none' ? x : Math.round(x));

const won = (v: number | undefined, label: string, name: string) => {
  if (v === undefined) return 0;
  if (!Number.isFinite(v) || v < 0) throw new Error(`${name}: ${label} 금액을 확인해 주세요(${v})`);
  return Math.round(v);
};

export function calcStorePay(input: StorePayInput, rules: StoreRules): StorePayRow {
  const h = rules.workTypes[input.workType];
  if (!h) throw new Error(`${input.name}: 근무형태를 알 수 없습니다(${input.workType})`);
  const monthly = won(input.monthlyWage, '월급', input.name);
  if (!Number.isInteger(input.basisDays) || input.basisDays < 28 || input.basisDays > 31) throw new Error(`${input.name}: 기준일수는 28~31 이어야 합니다(${input.basisDays})`);
  const absentDays = input.absentDays ?? 0;
  if (!(absentDays >= 0 && absentDays <= input.basisDays)) throw new Error(`${input.name}: 공제일수를 확인해 주세요(${absentDays})`);
  const warnings: string[] = [];

  const denominator = denominatorOf(h);
  const hourly = monthly / denominator;
  const part = (hours: number) => roundBy(hourly * hours, rules.componentRounding);
  const base = part(h.base);
  const fixedOt = part(h.fixedOt);
  const weekendOt = part(h.weekendOt);
  const leave = part(h.leave);
  const roundingGap = base + fixedOt + weekendOt + leave - monthly;
  const extraAllowance = won(input.extraAllowance, '추가수당', input.name);
  const absence = roundDown10((monthly / input.basisDays) * absentDays);
  const payTotal = Math.round(base + fixedOt + weekendOt + leave + extraAllowance - absence);
  const advanceDeduction = won(input.advanceDeduction, '가불공제', input.name);

  let nps = 0, health = 0, ltc = 0, employment = 0;
  let incomeTax: number | null = null, localTax: number | null = null;
  if (!rules.rates) {
    warnings.push('이 달의 4대보험 요율·간이세액표가 없어 공제를 계산하지 않았습니다.');
  } else if (payTotal > 0) {
    const common = { family: input.family ?? 1, children: input.children ?? 0, npsExempt: input.npsExempt, meal: input.meal };
    const r = calcTakeHomePay({ pay: payTotal, ...common }, rules.rates);
    employment = r.employment;
    const ins = input.insuredWage !== undefined ? calcTakeHomePay({ pay: won(input.insuredWage, '보수월액', input.name), ...common }, rules.rates) : r;
    nps = ins.nps;
    health = ins.health;
    ltc = ins.ltc;
    if (r.status === 'ok') {
      incomeTax = r.tax.incomeTax;
      localTax = r.tax.localTax;
    } else {
      warnings.push('과세 급여가 간이세액표(1천만원) 밖이라 소득세를 계산하지 않았습니다.');
    }
  } else {
    incomeTax = 0;
    localTax = 0;
  }
  if (input.midJoin) {
    nps = 0;
    health = 0;
    ltc = 0;
  }
  const deductionTotal = incomeTax === null || localTax === null ? null : nps + health + ltc + employment + incomeTax + localTax + advanceDeduction;
  return {
    name: input.name, workType: input.workType, denominator, hourly,
    base, fixedOt, weekendOt, leave, extraAllowance, absence, payTotal,
    nps, health, ltc, employment, incomeTax, localTax, advanceDeduction, deductionTotal,
    netPay: deductionTotal === null ? null : payTotal - deductionTotal,
    roundingGap, warnings,
  };
}
