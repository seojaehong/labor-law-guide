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
  // 열쇠 이름은 예전 그대로 둔다(설정·도구 입력이 쓴다). 206.5 시간은 주4일 계약서(주32h 소정 + 주휴)에서 온다
  fiveHalf: { label: '주4일', base: 174, fixedOt: 26.1, weekendOt: 0, leave: 6.4 },
};

/** 소수 시간을 더할 때 생기는 부동소수 끝을 지운다(310.49999… → 310.5) */
export const denominatorOf = (h: WorkTypeHours): number => Math.round((h.base + h.fixedOt + h.weekendOt + h.leave) * 1000) / 1000;

export type Rounding = 'round' | 'floor' | 'none';

export interface StoreRules {
  workTypes: Record<WorkType, WorkTypeHours>;
  /**
   * 칸 금액(시급 × 시간)을 보여 줄 때의 끝수 — 기본은 원 단위 반올림.
   * 임금총액은 이 값과 상관없이 끝수를 버리지 않은 네 칸을 더한 뒤 한 번만 원 단위로 반올림한다.
   * 원본 엑셀(=$G/310.5*209 …)이 칸마다 반올림하지 않고 더하기 때문이다. 칸마다 반올림해 더하면 1원씩 어긋나
   * 간이세액표 구간이 바뀔 수 있다(2026-12 마산·연신내 대장 대조).
   */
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
  /**
   * 고용보험 제외 — 외국인 체류자격(E-9·F-4 등 임의가입 대상이 가입하지 않은 경우)이나 65세 이후 새로 고용된 경우.
   * 고용보험료를 0 으로 둔다. 비우면 임금총액 × 근로자 고용보험료율로 걷는다(산재보험은 근로자 몫이 없어 상관없다).
   */
  employmentExempt?: boolean;
  /** 식대 비과세(월 20만원 한도는 엔진이 적용) */
  meal?: number;
  /**
   * 국민연금 공단 고지액(근로자 몫, 원). 원본 대장은 이 칸을 손으로 넣는다. 넣으면 그대로 쓴다.
   * 건강·장기요양·고용은 고지액과 상관없이 임금총액으로 계산한다(원본 대장 수식).
   */
  npsNotice?: number;
  /**
   * 신고한 기준소득월액 — 고지액이 없을 때 국민연금만 이 금액으로 계산한다. 건강·장기요양에는 쓰지 않는다.
   * 둘 다 없으면 국민연금을 임금총액으로 계산하고 warnings 에 적는다(고지액과 다를 수 있다).
   */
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
  /** 국민연금을 무엇으로 정했나 — notice(고지액) · insuredWage(신고 소득월액) · payTotal(임금총액, 고지액 없음) · exempt · midJoin · none(공제 계산 안 함) */
  npsBasis: 'notice' | 'insuredWage' | 'payTotal' | 'exempt' | 'midJoin' | 'none';
  health: number;
  ltc: number;
  employment: number;
  /** 과세 급여가 간이세액표 밖(1천만원 초과)이면 null */
  incomeTax: number | null;
  localTax: number | null;
  advanceDeduction: number;
  deductionTotal: number | null;
  netPay: number | null;
  /** 보이는 칸(네 칸 + 추가수당 − 결근공제)을 더한 값 − 임금총액. 0 이 아니면 칸을 더해 합계를 내면 안 된다 */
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
  // 원본 엑셀과 같게: 칸은 끝수 그대로 더하고(=$G/분모*시간), 임금총액에서 한 번만 원 단위로 반올림한다
  const raw = [h.base, h.fixedOt, h.weekendOt, h.leave].map((x) => (monthly / denominator) * x);
  const [base, fixedOt, weekendOt, leave] = raw.map((x) => roundBy(x, rules.componentRounding));
  const extraAllowance = won(input.extraAllowance, '추가수당', input.name);
  const absence = roundDown10((monthly / input.basisDays) * absentDays);
  // 소수 6자리에서 먼저 정리해 3,299,999.99999… 같은 부동소수 끝이 아래 원으로 내려가지 않게 한다
  const payTotal = Math.round(Math.round((raw.reduce((a, x) => a + x, 0) + extraAllowance - absence) * 1e6) / 1e6);
  const roundingGap = Math.round(base + fixedOt + weekendOt + leave + extraAllowance - absence) - payTotal;
  if (roundingGap !== 0)
    warnings.push(`보이는 칸을 더하면 임금총액과 ${roundingGap > 0 ? '+' : ''}${roundingGap}원 다릅니다. 엑셀에 옮길 때는 칸 값을 더하지 말고 임금총액을 그대로 쓰거나 =월급/분모*시간 수식을 쓰세요.`);
  const advanceDeduction = won(input.advanceDeduction, '가불공제', input.name);

  let nps = 0, health = 0, ltc = 0, employment = 0;
  let npsBasis: StorePayRow['npsBasis'] = 'none';
  const notice = input.npsNotice === undefined ? undefined : won(input.npsNotice, '국민연금 고지액', input.name);
  let incomeTax: number | null = null, localTax: number | null = null;
  if (!rules.rates) {
    warnings.push('이 달의 4대보험 요율·간이세액표가 없어 공제를 계산하지 않았습니다.');
  } else if (payTotal > 0) {
    const common = { family: input.family ?? 1, children: input.children ?? 0, npsExempt: input.npsExempt, employmentExempt: input.employmentExempt, meal: input.meal };
    const r = calcTakeHomePay({ pay: payTotal, ...common }, rules.rates);
    employment = r.employment;
    health = r.health;
    ltc = r.ltc;
    if (input.npsExempt) { nps = 0; npsBasis = 'exempt'; }
    else if (notice !== undefined) { nps = notice; npsBasis = 'notice'; }
    else if (input.insuredWage !== undefined) {
      nps = calcTakeHomePay({ pay: won(input.insuredWage, '기준소득월액', input.name), ...common }, rules.rates).nps;
      npsBasis = 'insuredWage';
    } else {
      nps = r.nps;
      npsBasis = 'payTotal';
      warnings.push('국민연금 고지액(npsNotice)이 없어 임금총액으로 계산했습니다 — 공단 고지액과 다를 수 있습니다.');
    }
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
    npsBasis = 'midJoin';
    health = 0;
    ltc = 0;
  }
  const deductionTotal = incomeTax === null || localTax === null ? null : nps + health + ltc + employment + incomeTax + localTax + advanceDeduction;
  return {
    name: input.name, workType: input.workType, denominator, hourly,
    base, fixedOt, weekendOt, leave, extraAllowance, absence, payTotal,
    nps, npsBasis, health, ltc, employment, incomeTax, localTax, advanceDeduction, deductionTotal,
    netPay: deductionTotal === null ? null : payTotal - deductionTotal,
    roundingGap, warnings,
  };
}
