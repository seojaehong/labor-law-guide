// 출산·육아 휴가·휴직 급여 — 출산전후휴가·유산·사산휴가·배우자 출산휴가 급여(고용보험법 제75조·제76조, 시행령 제101조·제104조)와
// 육아휴직 급여(고용보험법 제70조, 시행령 제95조·제95조의3·제98조). 고용보험 급여와 회사가 줄 차액을 30일(휴직은 1개월) 단위로 나눠 낸다.
// 원문 대조 2026-12-14(채널에 모아 둔 업무편람·매뉴얼):
//   · 모성보호와 일·가정 양립 지원 업무편람(2025) — 출산전후휴가 급여 42~46쪽(제76조·시행령 제101조·제104조, 고시 제2025-14호),
//     배우자 출산휴가 84쪽(상한 1,607,650원, 예시 1,913,870원·1,604,800원), 육아휴직 급여 224~234쪽(시행령 제95조·제95조의3·제98조·부칙 제35100호).
//   · 인사담당자를 위한 일·가정양립지원규정 매뉴얼(2026, 5판) — 출산전후휴가 상한 220만원·회사 차액 예시(40~42쪽), 배우자 상한 1,684,210원·예시.
//   · 2026년 상한 = 출산전후휴가 급여등 상한액 고시(고용노동부 고시 제2025-124호, 2025. 12. 30. 발령, 2026. 1. 1. 시행).
//   · 2027년 확정 상한 고시 원문 미확인. 2026년 상한 고시 제2026-78호(2026. 11. 27. 시행)는 2026. 12. 31.까지 효력. 확정값 표는 null 유지.
// 공통 형식(./needs.ts) — 결론을 바꾸는 빈 사실은 needs, 금액만 바꾸는 기본값은 assumptions. 상태어 표 = docs/engine-needs-assumptions-261127.md.
import { addDays as dAddDays, fmtDate, parseYmd, periodLastDay, spanDays as dSpanDays, toYmd } from '@/lib/hr-forms/dates';
import type { Assumption, Need } from './needs';

export type LeaveKind = 'maternity' | 'miscarriage' | 'spouse' | 'parental';
export type BirthType = 'single' | 'premature' | 'multiple';
export type ParentalMode = 'normal' | 'both-parents' | 'single-parent';

export interface MinWageRule { from: string; hourly: number; source: string }
export interface CapRule { from: string; /** 30일(배우자는 20일)분 상한. null = 미확정 */ cap: number | null; source: string }

/** 시간급 최저임금 — 하한(시행령 제101조제2호)은 휴가 시작일 당시 금액, 회사 지급분은 그날 금액 */
export const MIN_WAGE_RULES: readonly MinWageRule[] = [
  { from: '2025-01-01', hourly: 10_030, source: '2025년 적용 최저임금 고시(시간급 10,030원)' },
  { from: '2026-01-01', hourly: 10_320, source: '2026년 적용 최저임금 고시(시간급 10,320원)' },
  { from: '2027-01-01', hourly: 10_700, source: '2027년 적용 최저임금 고시(시간급 10,700원)' },
];

/** 출산전후휴가·유산·사산휴가 급여 30일 상한 — 시행일 순서 */
export const MATERNITY_CAP_RULES: readonly CapRule[] = [
  { from: '2025-01-01', cap: 2_100_000, source: '출산전후휴가 급여등 상한액 고시(고용노동부 고시 제2025-14호 등) — 90일 630만원' },
  { from: '2026-01-01', cap: 2_200_000, source: '출산전후휴가 급여등 상한액 고시(고용노동부 고시 제2025-124호, 2026. 1. 1. 시행) — 90일 660만원' },
  { from: '2027-01-01', cap: null, source: '2027년 상한 — 고시 원문 미확인(미확정)' },
];

/** 배우자 출산휴가 급여 20일 상한 — 2025. 2. 23.(20일 유급) 이후 */
export const SPOUSE_CAP_RULES: readonly CapRule[] = [
  { from: '2025-02-23', cap: 1_607_650, source: '출산전후휴가 급여등 상한액 고시(고용노동부 고시 제2025-14호, 2025. 2. 23. 시행) Ⅱ' },
  { from: '2026-01-01', cap: 1_684_210, source: '출산전후휴가 급여등 상한액 고시(고용노동부 고시 제2025-124호, 2026. 1. 1. 시행) — 20일분' },
  { from: '2027-01-01', cap: null, source: '2027년 상한 — 고시 원문 미확인(미확정)' },
];

/** 육아휴직 급여 월 상한(시행령 제95조·제95조의3, 대통령령 제35100호, 2025. 1. 1. 시행) */
const PARENTAL_FLOOR = 700_000;
const PARENTAL_FROM = '2025-01-01';
const BOTH_PARENTS_CAPS = [2_500_000, 2_500_000, 3_000_000, 3_500_000, 4_000_000, 4_500_000];
const PARENTAL_MAX_MONTHS = 18;

/** 위 표를 원문과 대조한 날 — 그 뒤 개정은 반영되지 않았다 */
export const RULES_CHECKED_ON = '2026-12-14';

const SPOUSE_FROM = '2025-02-23';
const SPOUSE_MAX_DAYS = 20;

export const PARENTAL_LEAVE_NEEDS: Record<
  'kind' | 'monthlyOrdinaryWage' | 'startDate' | 'priorityFirm' | 'birthType' | 'pregnancyWeeks' | 'endDate' | 'parentalMode' | 'otherParentMonths',
  Need
> = {
  kind: {
    key: 'kind',
    question: '어떤 휴가·휴직인가요? 출산전후휴가, 유산·사산휴가, 배우자 출산휴가, 육아휴직 중에서 골라 주세요.',
    why: '휴가마다 급여 기간·상한·회사 지급 의무가 다릅니다(고용보험법 제70조·제76조, 근로기준법 제74조, 남녀고용평등법 제18조의2).',
  },
  monthlyOrdinaryWage: {
    key: 'monthlyOrdinaryWage',
    question: '휴가(휴직)를 시작하는 날 기준 월 통상임금(임금명세서·근로계약서로 확인한 금액)은 얼마인가요?',
    why: '급여는 휴가·휴직 시작일을 기준으로 한 통상임금으로 셉니다(고용보험법 제76조제1항, 시행령 제95조제1항).',
  },
  startDate: {
    key: 'startDate',
    question: '휴가(휴직)를 시작하는(또는 시작한) 날은 언제인가요?',
    why: '하한(최저임금)은 시작일 당시 금액을 쓰고, 상한은 해마다 고시가 바뀌어 기간이 속한 날로 고릅니다(시행령 제101조).',
  },
  priorityFirm: {
    key: 'priorityFirm',
    question: '회사가 우선지원대상기업(고용보험법 시행령 제12조 — 업종별 상시 근로자 수 기준 이하 기업)인가요? 휴가 시작일 기준으로 알려 주세요.',
    why: '우선지원대상기업이면 휴가 전 기간을 고용보험이 지급하고, 아니면 출산전후휴가는 60일(다태아 75일)을 넘는 기간만, 배우자 출산휴가는 지급하지 않습니다(고용보험법 제76조제1항).',
  },
  birthType: {
    key: 'birthType',
    question: '한 명 출산(단태아), 미숙아 출산, 한 번에 둘 이상 임신(다태아) 중 어느 경우인가요?',
    why: '휴가 기간이 90일·100일·120일로, 회사가 유급으로 줄 기간이 60일·75일로 달라집니다(근로기준법 제74조제1항·제4항).',
  },
  pregnancyWeeks: {
    key: 'pregnancyWeeks',
    question: '유산·사산 당시 임신 기간은 몇 주였나요(진단서 기준)?',
    why: '임신 기간에 따라 휴가가 10일·30일·60일·90일로 정해집니다(근로기준법 시행령 제43조제3항).',
  },
  endDate: {
    key: 'endDate',
    question: '육아휴직이 끝나는 날(그날 포함)은 언제인가요?',
    why: '육아휴직 급여는 시작일부터 1개월씩 나눠 달마다 다른 상한을 붙이고, 1개월이 안 되는 기간은 일수로 나눕니다(시행령 제95조제1항·제3항).',
  },
  parentalMode: {
    key: 'parentalMode',
    question: '일반 육아휴직인가요, 자녀 생후 18개월 안에 부모가 모두 육아휴직을 하나요(부모 함께 육아휴직), 한부모인가요?',
    why: '부모가 모두 쓰면 첫 6개월 상한이 250만~450만원으로, 한부모는 첫 3개월 상한이 300만원으로 달라집니다(시행령 제95조의3).',
  },
  otherParentMonths: {
    key: 'otherParentMonths',
    question: '다른 부모(배우자)가 같은 자녀로 육아휴직을 몇 개월 쓰나요(또는 썼나요)?',
    why: '부모 함께 육아휴직의 높은 상한은 두 사람이 공통으로 쓴 개월 수(최대 6개월)만큼만 붙습니다(시행령 제95조의3제1항).',
  },
};

export interface WageChange {
  /** 이 날부터 */
  from: string;
  /** 바뀐 월 통상임금(원) */
  monthly: number;
}

export interface ParentalLeavePayInput {
  kind?: LeaveKind;
  /** 시작일 기준 월 통상임금(원) */
  monthlyOrdinaryWage?: number;
  /** 휴가·휴직 시작일 YYYY-MM-DD */
  startDate?: string;
  /** 우선지원대상기업(휴가 시작일 기준) — 출산전후·유산·사산·배우자 출산휴가 */
  priorityFirm?: boolean;
  /** 월 통상임금 산정 기준시간(기본 209) — 하한·배우자 1일 통상임금 */
  monthlyPaidHours?: number;
  /** 1일 소정근로시간(배우자 출산휴가, 기본 8) */
  dailyHours?: number;
  /** 출산전후휴가 */
  birthType?: BirthType;
  /** 유산·사산휴가 — 임신 주수 */
  pregnancyWeeks?: number;
  /** 배우자 출산휴가 — 쓴 일수(1~20, 기본 20) */
  leaveDays?: number;
  /** 육아휴직 끝나는 날(그날 포함) */
  endDate?: string;
  parentalMode?: ParentalMode;
  /** 부모 함께 육아휴직 — 다른 부모가 같은 자녀로 쓰는(쓴) 개월 수 */
  otherParentMonths?: number;
  /** 같은 자녀로 앞서 급여를 받은 육아휴직 개월 수(처음이면 0) — 4개월째·7개월째 구간이 앞당겨진다 */
  priorUsedMonths?: number;
  /** 육아휴직 중 회사가 육아휴직을 이유로 매월 주는 금품(원) — 감액(시행령 제98조) */
  employerPaidMonthly?: number;
  /** 휴가 중 통상임금이 바뀐 날과 금액 — 회사 지급분에만 반영한다(고용보험 급여는 시작일 기준 그대로) */
  wageChanges?: WageChange[];
  /** 아직 고시가 없는 해의 상한을 확인했을 때 직접 넣는다(출산전후·유산·사산은 30일분, 배우자는 20일분) */
  capOverride?: { from: string; cap: number };
  /** 2027년 상한 미확정 시 2026년 상한 유지 조건으로 별도 참고 추정을 요청한다. */
  estimate2027?: boolean;
  /** 피보험 단위기간 180일 이상(출산전후·유산·사산·배우자는 휴가 끝난 날 이전, 육아휴직은 시작일 이전) */
  insuredDays180?: boolean;
}

export type CheckStatus = 'met' | 'unmet' | 'check';
export interface EligibilityCheck { key: string; label: string; status: CheckStatus; statusLabel: string; note: string; basis: string }

export interface PayBlock {
  /** 몇 번째 30일(육아휴직은 몇 개월째) */
  index: number;
  from: string;
  to: string;
  days: number;
  /** 고용보험이 지급하는 일수 */
  insuredDays: number;
  /** 고용보험 급여(10원 미만 버림). 상한 미확정이면 null */
  insurance: number | null;
  /** 이 기간에 붙인 30일(배우자 20일, 육아휴직 1개월) 상한 — 판이 둘이면 앞 판 */
  cap: number | null;
  capped: boolean;
  /** 상한이 바뀌는 날에 걸쳐 앞뒤 일수로 나눠 셌다 */
  crossesCapChange: boolean;
  /** 법이 정한 회사 유급 일수 */
  employerPaidDays: number;
  /** 그 일수에 회사가 줄 통상임금(달력 월 일수로 일할, 원 단위 반올림) */
  employerDue: number;
  /** 회사가 줄 돈 = 회사 유급분 − 그 일수의 고용보험 급여(0 미만이면 0). 고용보험 금액이 미확정이면 null */
  employerPay: number | null;
  /** 육아휴직 — 감액(시행령 제98조) */
  deduction?: number | null;
  note: string;
}

type BenefitTotals = { insurance: number | null; employerPay: number | null; worker: number | null };

export type CapScenario =
  | { status: 'unavailable'; warning: string; reason: string }
  | {
      status: 'estimate';
      warning: string;
      assumedCap: { from: '2027-01-01'; cap: number; basis: string };
      estimatedTotals: BenefitTotals;
      estimatedBlocks: Array<Pick<PayBlock, 'index' | 'from' | 'to' | 'days' | 'insurance' | 'employerPay'>>;
    };

export interface ParentalLeavePayResult {
  status: 'ok' | 'needs-input';
  kind: LeaveKind | null;
  kindLabel: string | null;
  needs: Need[];
  assumptions: Assumption[];
  /** 고용보험 급여 기준 월 통상임금(하한 적용 뒤) */
  base: {
    monthlyOrdinaryWage: number;
    /** 시작일 당시 시간급 최저임금 */
    minHourly: number | null;
    /** 하한(시간급 최저임금 × 월 기준시간) */
    floorMonthly: number | null;
    floored: boolean;
    used: number;
  } | null;
  period: { from: string; to: string; days: number } | null;
  blocks: PayBlock[];
  totals: BenefitTotals;
  /** 명시적으로 요청한 미확정 상한 가정의 참고값. 확정 금액 필드와 섞지 않는다. */
  scenario: CapScenario | null;
  /** 원문을 확인하지 못해 비운 값 */
  unconfirmed: string[];
  eligibility: EligibilityCheck[];
  sources: string[];
  rulesCheckedOn: string;
}

const KIND_LABEL: Record<LeaveKind, string> = {
  maternity: '출산전후휴가 급여',
  miscarriage: '유산·사산휴가 급여',
  spouse: '배우자 출산휴가 급여',
  parental: '육아휴직 급여',
};

// ── 날짜 ──
const D = (s: string) => parseYmd(s) as Date;
function parse(s: string | undefined, what: string): void {
  if (!parseYmd(s ?? '')) throw new Error(`${what}을 YYYY-MM-DD 로 넣어 주세요`);
}
const addDays = (s: string, n: number) => toYmd(dAddDays(D(s), n));
const daysIn = (s: string) => { const d = D(s); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); };
const periodEnd = (s: string, n: number) => toYmd(periodLastDay(D(s), n));
const spanDays = (a: string, b: string) => dSpanDays(D(a), D(b));
const dot = (s: string) => fmtDate(D(s));
const ruleAt = <T extends { from: string }>(rules: readonly T[], day: string): T | null => [...rules].reverse().find((r) => r.from <= day) ?? null;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;
/** 10원 미만 버림 — 업무편람(2025) 「원 단위 절사」(84쪽 1,913,875.6 → 1,913,870원, 281쪽) */
const floor10 = (v: number) => Math.floor((v + 1e-6) / 10) * 10;
const LABEL: Record<CheckStatus, string> = { met: '충족', unmet: '미충족', check: '확인 필요' };
const chk = (key: string, label: string, status: CheckStatus, note: string, basis: string): EligibilityCheck => ({ key, label, status, statusLabel: LABEL[status], note, basis });

/** 연속한 날 목록을 같은 키끼리 묶는다 */
function runs<K>(from: string, to: string, keyOf: (d: string) => K): { from: string; to: string; days: number; key: K }[] {
  const out: { from: string; to: string; days: number; key: K }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const k = keyOf(d);
    const last = out.at(-1);
    if (last && last.key === k) { last.to = d; last.days++; } else out.push({ from: d, to: d, days: 1, key: k });
  }
  return out;
}

function validate(i: ParentalLeavePayInput): void {
  if (i.monthlyOrdinaryWage !== undefined && !(i.monthlyOrdinaryWage > 0)) throw new Error('월 통상임금은 0보다 큰 금액으로 넣어 주세요');
  if (i.startDate !== undefined) parse(i.startDate, '시작일');
  if (i.endDate !== undefined) parse(i.endDate, '끝나는 날');
  if (i.monthlyPaidHours !== undefined && !(i.monthlyPaidHours > 0 && i.monthlyPaidHours <= 243)) throw new Error('월 기준시간은 0보다 크고 243시간 이하로 넣어 주세요');
  if (i.dailyHours !== undefined && !(i.dailyHours > 0 && i.dailyHours <= 8)) throw new Error('1일 소정근로시간은 0보다 크고 8시간 이하로 넣어 주세요');
  if (i.pregnancyWeeks !== undefined && !(Number.isInteger(i.pregnancyWeeks) && i.pregnancyWeeks >= 1 && i.pregnancyWeeks <= 45)) throw new Error('임신 주수는 1~45 사이 정수로 넣어 주세요');
  if (i.leaveDays !== undefined && !(Number.isInteger(i.leaveDays) && i.leaveDays >= 1 && i.leaveDays <= SPOUSE_MAX_DAYS)) throw new Error('배우자 출산휴가 일수는 1~20일로 넣어 주세요(남녀고용평등법 제18조의2제1항)');
  if (i.priorUsedMonths !== undefined && !(Number.isInteger(i.priorUsedMonths) && i.priorUsedMonths >= 0 && i.priorUsedMonths < PARENTAL_MAX_MONTHS)) throw new Error('앞서 쓴 육아휴직 개월 수는 0~17 사이 정수로 넣어 주세요');
  if (i.otherParentMonths !== undefined && !(Number.isInteger(i.otherParentMonths) && i.otherParentMonths >= 0 && i.otherParentMonths <= PARENTAL_MAX_MONTHS)) throw new Error('다른 부모의 육아휴직 개월 수는 0~18 사이 정수로 넣어 주세요');
  if (i.employerPaidMonthly !== undefined && !(i.employerPaidMonthly >= 0)) throw new Error('회사가 주는 금품은 0 이상으로 넣어 주세요');
  for (const w of i.wageChanges ?? []) {
    parse(w.from, '통상임금이 바뀐 날');
    if (!(w.monthly > 0)) throw new Error('바뀐 월 통상임금은 0보다 큰 금액으로 넣어 주세요');
  }
  if (i.capOverride) {
    parse(i.capOverride.from, '상한 시행일');
    if (!(i.capOverride.cap > 0)) throw new Error('상한은 0보다 큰 금액으로 넣어 주세요');
  }
  if (i.startDate && i.endDate && i.endDate < i.startDate) throw new Error('끝나는 날이 시작일보다 앞입니다');
}

/** 상한 표에 직접 넣은 상한을 덧붙인다(같은 시행일이면 바꾼다) */
function withOverride(rules: readonly CapRule[], o: ParentalLeavePayInput['capOverride']): CapRule[] {
  if (!o) return [...rules];
  const rest = rules.filter((r) => r.from !== o.from);
  return [...rest, { from: o.from, cap: o.cap, source: `직접 넣은 상한(${dot(o.from)}부터) — 고시 원문으로 확인한 값인지 다시 봐 주세요` }].sort((a, b) => a.from.localeCompare(b.from));
}

interface Ctx {
  input: ParentalLeavePayInput;
  wage: number;
  start: string;
  hours: number;
  assumptions: Assumption[];
  unconfirmed: string[];
  sources: string[];
  /** 피보험 단위기간 180일 미만 — 고용보험 급여 없음 */
  noInsurance: boolean;
}

/** 그날 회사가 줄 월 통상임금 — 바뀐 임금을 반영하고, 그날 최저임금 월 환산액보다 낮으면 최저임금으로 본다 */
function wageOn(c: Ctx, day: string, raised: Set<string>): number {
  const changes = [...(c.input.wageChanges ?? [])].sort((a, b) => a.from.localeCompare(b.from));
  const w = [...changes].reverse().find((x) => x.from <= day)?.monthly ?? c.wage;
  const mw = ruleAt(MIN_WAGE_RULES, day);
  const floor = mw ? mw.hourly * c.hours : 0;
  if (w < floor) { raised.add(mw!.from); return floor; }
  return w;
}

function baseOf(c: Ctx) {
  const mw = ruleAt(MIN_WAGE_RULES, c.start);
  const floorMonthly = mw ? Math.round(mw.hourly * c.hours) : null;
  const floored = floorMonthly !== null && c.wage < floorMonthly;
  return { monthlyOrdinaryWage: c.wage, minHourly: mw?.hourly ?? null, floorMonthly, floored, used: floored ? (floorMonthly as number) : c.wage };
}

// ── 출산전후휴가·유산·사산휴가 ──
function maternityDays(i: ParentalLeavePayInput): { total: number; paid: number; insuredLimit: number } {
  if (i.kind === 'miscarriage') {
    const w = i.pregnancyWeeks as number;
    const total = w <= 15 ? 10 : w <= 21 ? 30 : w <= 27 ? 60 : 90;
    return { total, paid: Math.min(total, 60), insuredLimit: 30 };
  }
  if (i.birthType === 'multiple') return { total: 120, paid: 75, insuredLimit: 45 };
  if (i.birthType === 'premature') return { total: 100, paid: 60, insuredLimit: 40 };
  return { total: 90, paid: 60, insuredLimit: 30 };
}

function calcMaternity(c: Ctx, base: ReturnType<typeof baseOf>): { blocks: PayBlock[]; period: ParentalLeavePayResult['period'] } {
  const { input, start, assumptions, unconfirmed } = c;
  const { total, paid, insuredLimit } = maternityDays(input);
  const end = addDays(start, total - 1);
  const priority = input.priorityFirm as boolean;
  const caps = withOverride(MATERNITY_CAP_RULES, input.capOverride);
  // n번째 날(1부터)이 고용보험 지급일인가 — 우선지원 = 전 기간, 그 밖 = 유급 일수를 넘는 날(한도까지)
  const insured = (n: number) => !c.noInsurance && (priority || (n > paid && n <= paid + insuredLimit));
  const raised = new Set<string>();
  const capNotes = new Set<string>();
  let crossedAny = false;
  const blocks: PayBlock[] = [];
  for (let k = 0; k * 30 < total; k++) {
    const firstN = k * 30 + 1;
    const lastN = Math.min(total, (k + 1) * 30);
    const from = addDays(start, firstN - 1);
    const to = addDays(start, lastN - 1);
    const dayN = (d: string) => spanDays(start, d);
    // 고용보험: 지급일만, 상한 판별로 나눠 min(기준, 상한) ÷ 30 × 일수
    const insRuns = runs(from, to, (d) => (insured(dayN(d)) ? ruleAt(caps, d)?.from ?? '' : null)).filter((r) => r.key !== null);
    let exact = 0;
    let exactPaidDays = 0;
    let unknown = false;
    let capped = false;
    for (const r of insRuns) {
      const rule = ruleAt(caps, r.from)!;
      capNotes.add(rule.source);
      if (rule.cap === null) {
        unknown = true;
        unconfirmed.push(`${dot(r.from)}~${dot(r.to)} 고용보험 상한(${rule.source})`);
        continue;
      }
      const m = Math.min(base.used, rule.cap);
      if (base.used > rule.cap) capped = true;
      const part = (m * r.days) / 30;
      exact += part;
      // 회사 유급일과 겹치는 고용보험분
      for (let d = r.from; d <= r.to; d = addDays(d, 1)) if (dayN(d) <= paid) exactPaidDays += m / 30;
    }
    const insuredDays = insRuns.reduce((s, r) => s + r.days, 0);
    const crosses = new Set(insRuns.map((r) => r.key)).size > 1;
    if (crosses) crossedAny = true;
    const insurance = unknown ? null : floor10(exact);
    // 회사 유급분: 유급 일수 안의 날, 그날 월 통상임금 ÷ 그 달 일수
    let due = 0;
    let employerPaidDays = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) {
      if (dayN(d) > paid) continue;
      employerPaidDays++;
      due += wageOn(c, d, raised) / daysIn(d);
    }
    const insOnPaid = employerPaidDays === 0 ? 0 : employerPaidDays === insuredDays && insuredDays === lastN - firstN + 1 ? insurance : unknown ? null : floor10(exactPaidDays);
    const employerPay = employerPaidDays === 0 ? 0 : insOnPaid === null ? null : Math.max(0, Math.round(due - insOnPaid));
    const firstRule = insRuns.length ? ruleAt(caps, insRuns[0].from) : null;
    blocks.push({
      index: k + 1, from, to, days: lastN - firstN + 1, insuredDays, insurance, cap: firstRule?.cap ?? null, capped, crossesCapChange: crosses,
      employerPaidDays, employerDue: Math.round(due), employerPay,
      note: employerPaidDays === 0
        ? (insuredDays ? '회사 유급 기간(근로기준법 제74조제4항)이 끝나 고용보험 급여만 받습니다.' : '')
        : insuredDays === 0 ? '우선지원대상기업이 아니어서 이 기간은 회사가 통상임금 전액을 줍니다(고용보험법 제76조제1항제1호 단서).' : '회사는 통상임금에서 고용보험 급여를 뺀 차액을 줍니다.',
    });
  }
  if (crossedAny) assumptions.push({ key: 'capChangeInsideBlock', value: '시행일 앞뒤 일할', note: '상한이 바뀌는 날에 걸친 30일은 바뀌는 날 앞뒤 일수로 나눠 각 상한을 붙였습니다. 2019년 상한 고시 적용례(「이미 휴가 중인 경우 시행 이후부터는 위 상한액을 기준으로 일할 계산」)와 같은 방식이라고 보았고, 2026년 고시의 적용례 문구는 확인하지 못했습니다.' });
  if (raised.size) assumptions.push({ key: 'employerMinWage', value: [...raised].join(','), note: `회사 유급분에서 월 통상임금이 그날 최저임금 월 환산액(시간급 × ${c.hours}시간)보다 낮은 날은 최저임금으로 셌습니다(${[...raised].map(dot).join('·')}부터). 고용보험 급여는 시작일 기준 그대로라 인상분은 회사가 줍니다. 인상된 통상임금의 차액을 회사가 주면 급여를 감액하지 않습니다(시행령 제104조 단서).` });
  if ((input.wageChanges ?? []).length) assumptions.push({ key: 'wageChanges', value: input.wageChanges!.length, note: '휴가 중 바뀐 통상임금은 회사 유급분에만 넣었습니다. 고용보험 급여는 휴가 시작일 기준 통상임금으로 셉니다(고용보험법 제76조제1항, 업무편람 44쪽). 단체협약 등으로 시작일 전으로 소급 인상됐다면 시작일 통상임금 자체를 고쳐 넣어야 합니다.' });
  for (const s of capNotes) if (!c.sources.includes(s)) c.sources.push(s);
  return { blocks, period: { from: start, to: end, days: total } };
}

// ── 배우자 출산휴가 ──
function calcSpouse(c: Ctx, base: ReturnType<typeof baseOf>): { blocks: PayBlock[]; period: ParentalLeavePayResult['period'] } {
  const { input, start, assumptions, unconfirmed } = c;
  const days = input.leaveDays ?? SPOUSE_MAX_DAYS;
  if (input.leaveDays === undefined) assumptions.push({ key: 'leaveDays', value: SPOUSE_MAX_DAYS, note: '쓴 일수를 넣지 않아 20일 전부로 셌습니다. 나눠 썼으면 이번에 쓴 일수를 넣습니다(3회까지 나눠 쓸 수 있음).' });
  const daily = input.dailyHours ?? 8;
  if (input.dailyHours === undefined) assumptions.push({ key: 'dailyHours', value: 8, note: '1일 소정근로시간을 넣지 않아 8시간으로 셌습니다(1일 통상임금 = 월 통상임금 ÷ 월 기준시간 × 1일 시간, 업무편람 84쪽).' });
  const caps = withOverride(SPOUSE_CAP_RULES, input.capOverride);
  const rule = ruleAt(caps, start)!;
  const priority = input.priorityFirm as boolean;
  const exactBase = (base.used / c.hours) * daily * days;
  let insurance: number | null = 0;
  let capped = false;
  if (priority && !c.noInsurance) {
    if (rule.cap === null) {
      insurance = null;
      unconfirmed.push(`${dot(start)} 시작 배우자 출산휴가 급여 상한(${rule.source})`);
    } else {
      const capPart = (rule.cap * days) / SPOUSE_MAX_DAYS;
      capped = exactBase > capPart;
      insurance = floor10(Math.min(exactBase, capPart));
    }
  }
  const raised = new Set<string>();
  const dueExact = (wageOn(c, start, raised) / c.hours) * daily * days;
  const employerPay = insurance === null ? null : Math.max(0, Math.round(dueExact - insurance));
  assumptions.push({ key: 'spouseDays', value: '시작일 기준', note: '배우자 출산휴가 일수는 근로일로 세므로 날짜 범위를 만들지 않고, 상한·최저임금·통상임금은 시작일 기준으로 셌습니다.' });
  if (!c.sources.includes(rule.source)) c.sources.push(rule.source);
  return {
    blocks: [{
      index: 1, from: start, to: start, days, insuredDays: priority && !c.noInsurance ? days : 0, insurance, cap: rule.cap, capped, crossesCapChange: false,
      employerPaidDays: days, employerDue: Math.round(dueExact), employerPay,
      note: c.noInsurance ? '피보험 단위기간이 180일 미만이라 고용보험 급여가 없고 회사가 통상임금 전액을 줍니다.' : priority ? '회사는 통상임금에서 고용보험 급여를 뺀 차액을 줍니다(남녀고용평등법 제18조의2제2항).' : '우선지원대상기업이 아니어서 고용보험 급여가 없고 회사가 20일분 통상임금 전액을 줍니다.',
    }],
    period: { from: start, to: start, days },
  };
}

// ── 육아휴직 ──
function parentalCap(mode: ParentalMode, month: number, common: number): { rate: number; cap: number; label: string } {
  if (mode === 'both-parents' && month <= common) return { rate: 1, cap: BOTH_PARENTS_CAPS[month - 1], label: `부모 함께 ${month}개월째` };
  if (mode === 'single-parent' && month <= 3) return { rate: 1, cap: 3_000_000, label: '한부모 1~3개월' };
  if (month <= 3) return { rate: 1, cap: 2_500_000, label: '1~3개월' };
  if (month <= 6) return { rate: 1, cap: 2_000_000, label: '4~6개월' };
  return { rate: 0.8, cap: 1_600_000, label: '7개월째부터' };
}

function calcParental(c: Ctx): { blocks: PayBlock[]; period: ParentalLeavePayResult['period'] } {
  const { input, start, assumptions } = c;
  const prior = input.priorUsedMonths ?? 0;
  const mode = input.parentalMode as ParentalMode;
  let end = input.endDate as string;
  const maxEnd = periodEnd(start, PARENTAL_MAX_MONTHS - prior);
  if (end > maxEnd) {
    assumptions.push({ key: 'periodCapped', value: maxEnd, note: `앞서 쓴 ${prior}개월을 더해 1년 6개월(남녀고용평등법 제19조제2항)을 넘어 ${dot(maxEnd)}까지만 셌습니다.` });
    end = maxEnd;
  }
  const ownMonths: number[] = [];
  for (let k = 1, from = start; from <= end; k++) { ownMonths.push(k); from = addDays(periodEnd(start, k), 1); }
  const common = mode === 'both-parents' ? Math.min(input.otherParentMonths as number, prior + ownMonths.length, 6) : 0;
  if (mode === 'both-parents') assumptions.push({ key: 'commonMonths', value: common, note: `부모가 공통으로 쓴 개월 수를 ${common}개월로 보고, 그 개월까지 높은 상한(250·250·300·350·400·450만원)을 붙였습니다. 1개월이 안 되는 기간도 1개월로 셌습니다. 공통 개월 수가 이보다 늘면 먼저 쓴 부모에게 차액이 추가로 지급됩니다(업무편람 233쪽).` });
  if (prior) assumptions.push({ key: 'priorUsedMonths', value: prior, note: `같은 자녀로 앞서 ${prior}개월 급여를 받아, 이번 휴직 첫 달을 ${prior + 1}개월째로 셌습니다(나눠 쓴 기간은 합산, 시행령 제95조제2항).` });
  const paidByEmployer = input.employerPaidMonthly;
  const blocks: PayBlock[] = [];
  let from = start;
  for (let k = 1; from <= end; k++) {
    const pe = periodEnd(start, k);
    const full = pe <= end;
    const to = full ? pe : end;
    const days = spanDays(from, to);
    const month = prior + k;
    const { rate, cap, label } = parentalCap(mode, month, common);
    const monthly = clamp(c.wage * rate, PARENTAL_FLOOR, cap);
    const ratio = full ? 1 : days / daysIn(from);
    let exact = monthly * ratio;
    let deduction: number | null = null;
    if (paidByEmployer !== undefined) {
      const over = paidByEmployer * ratio + exact - c.wage * ratio;
      deduction = Math.max(0, Math.round(over));
      exact = Math.max(0, exact - Math.max(0, over));
    }
    blocks.push({
      index: month, from, to, days, insuredDays: c.noInsurance ? 0 : days, insurance: c.noInsurance ? 0 : floor10(exact), cap, capped: c.wage * rate > cap, crossesCapChange: false,
      employerPaidDays: 0, employerDue: 0, employerPay: 0, deduction,
      note: `${label} — 월 통상임금 ${rate === 1 ? '100%' : '80%'}(상한 ${won(cap)}, 하한 ${won(PARENTAL_FLOOR)})${full ? '' : `, ${days}일 ÷ ${daysIn(from)}일 일할`}`,
    });
    from = addDays(to, 1);
  }
  if (paidByEmployer === undefined) assumptions.push({ key: 'employerPaidMonthly', value: 0, note: '회사가 육아휴직을 이유로 매월 주는 금품이 없다고 보고 셌습니다. 있으면 급여와 합한 금액이 월 통상임금을 넘는 만큼 급여가 줄어듭니다(시행령 제98조).' });
  return { blocks, period: { from: start, to: end, days: spanDays(start, end) } };
}

const ESTIMATE_WARNING = '2027년 상한 고시 미확정. 2026년 상한 수준이 유지된다고 가정한 참고 추정이며 실제 지급액이 아닙니다. 상한 하락이나 적용례 변경 가능성이 있습니다. 급여·신고에 확정 금액으로 쓰지 마세요.';

function capScenario(input: ParentalLeavePayInput, result: ParentalLeavePayResult): CapScenario | null {
  if (input.estimate2027 !== true) return null;
  const unavailable = (reason: string): CapScenario => ({ status: 'unavailable', warning: '2027년 상한 가정 추정을 제공하지 않습니다.', reason });
  if (result.status !== 'ok' || !result.base || !result.period) return unavailable('계산에 필요한 입력을 확인해 주세요.');
  if (result.kind === 'parental') return unavailable('이 추정은 출산전후·유산·사산휴가와 배우자 출산휴가의 상한에 한정됩니다.');
  if (input.capOverride) return unavailable('직접 입력한 상한과 이전 상한 가정을 혼용하지 않습니다.');
  if (result.totals.insurance !== null) return unavailable('상한 미확정으로 보류된 고용보험 급여가 없습니다.');
  if (input.insuredDays180 !== true) return unavailable('피보험 단위기간 180일 이상 여부를 먼저 확인해 주세요.');
  if (result.period.from >= '2028-01-01' || result.period.to >= '2028-01-01') return unavailable('근거가 없는 2028년 이후 기간은 추정하지 않습니다.');
  const rules = result.kind === 'spouse' ? SPOUSE_CAP_RULES : MATERNITY_CAP_RULES;
  const previous = ruleAt(rules, '2026-12-31');
  const unknown = ruleAt(rules, '2027-01-01');
  if (!previous || previous.cap === null || unknown?.cap !== null) return unavailable('직전 상한 또는 2027년 미확정 판을 확인할 수 없습니다.');
  // 배우자 급여는 비교 단위도 20일(실제 사용일수가 아닌 전체 기준)로 맞춘다.
  const baseAtCapUnit = result.kind === 'spouse'
    ? (result.base.used / (input.monthlyPaidHours ?? 209)) * (input.dailyHours ?? 8) * SPOUSE_MAX_DAYS
    : result.base.used;
  if (baseAtCapUnit > previous.cap) return unavailable('급여의 기준 통상임금(하한 반영)이 마지막 확인 상한을 초과합니다.');
  // 확정 결과를 변경하지 않고 계산 로직만 공유한다. override는 내부 시나리오 계산에만 쓰인다.
  const estimate = calcParentalLeavePay({ ...input, estimate2027: false, capOverride: { from: '2027-01-01', cap: previous.cap } });
  if (estimate.totals.insurance === null || estimate.totals.employerPay === null || estimate.totals.worker === null) return unavailable('가정 계산으로도 금액을 정할 수 없습니다.');
  return {
    status: 'estimate', warning: ESTIMATE_WARNING,
    assumedCap: { from: '2027-01-01', cap: previous.cap, basis: `${previous.source} / 고용노동부고시 제2026-78호(2026. 11. 27. 시행, 2026. 12. 31.까지 효력)` },
    estimatedTotals: estimate.totals,
    estimatedBlocks: estimate.blocks.map(({ index, from, to, days, insurance, employerPay }) => ({ index, from, to, days, insurance, employerPay })),
  };
}

export function calcParentalLeavePay(input: ParentalLeavePayInput): ParentalLeavePayResult {
  validate(input);
  const needs: Need[] = [];
  const N = PARENTAL_LEAVE_NEEDS;
  const kind = input.kind ?? null;
  if (!kind) needs.push(N.kind);
  if (input.monthlyOrdinaryWage === undefined) needs.push(N.monthlyOrdinaryWage);
  if (input.startDate === undefined) needs.push(N.startDate);
  if (kind && kind !== 'parental' && input.priorityFirm === undefined) needs.push(N.priorityFirm);
  if (kind === 'maternity' && !input.birthType) needs.push(N.birthType);
  if (kind === 'miscarriage' && input.pregnancyWeeks === undefined) needs.push(N.pregnancyWeeks);
  if (kind === 'parental') {
    if (!input.endDate) needs.push(N.endDate);
    if (!input.parentalMode) needs.push(N.parentalMode);
    if (input.parentalMode === 'both-parents' && input.otherParentMonths === undefined) needs.push(N.otherParentMonths);
  }
  const assumptions: Assumption[] = [];
  const unconfirmed: string[] = [];
  const sources: string[] = [];
  const empty = (status: ParentalLeavePayResult['status']): ParentalLeavePayResult => ({
    status, kind, kindLabel: kind ? KIND_LABEL[kind] : null, needs, assumptions, base: null, period: null, blocks: [],
    totals: { insurance: null, employerPay: null, worker: null }, scenario: input.estimate2027 === true ? { status: 'unavailable', warning: '2027년 상한 가정 추정을 제공하지 않습니다.', reason: '계산에 필요한 입력을 확인해 주세요.' } : null, unconfirmed, eligibility: [], sources, rulesCheckedOn: RULES_CHECKED_ON,
  });
  if (needs.length) return empty('needs-input');
  const start = input.startDate as string;
  const k = kind as LeaveKind;
  if (k === 'spouse' && start < SPOUSE_FROM) throw new Error('배우자 출산휴가는 20일 유급이 된 2025. 2. 23. 이후 시작분만 계산합니다');
  if (k !== 'spouse' && start < (k === 'parental' ? PARENTAL_FROM : MIN_WAGE_RULES[0].from)) throw new Error('2025. 1. 1. 이후 시작한 휴가·휴직만 계산합니다(그 전 판은 원문을 대조하지 않았습니다)');
  const hours = input.monthlyPaidHours ?? 209;
  if (k !== 'parental' && input.monthlyPaidHours === undefined) assumptions.push({ key: 'monthlyPaidHours', value: 209, note: '월 기준시간을 넣지 않아 209시간(주 40시간 + 주휴)으로 셌습니다. 하한(시간급 최저임금 × 월 기준시간)과 1일 통상임금에 쓰입니다.' });
  const c: Ctx = { input, wage: input.monthlyOrdinaryWage as number, start, hours, assumptions, unconfirmed, sources, noInsurance: input.insuredDays180 === false };
  const base = baseOf(c);
  const out = k === 'parental' ? calcParental(c) : k === 'spouse' ? calcSpouse(c, base) : calcMaternity(c, base);
  if (k !== 'parental') assumptions.push({ key: 'rounding', value: '10원 미만 버림', note: '고용보험 급여는 업무편람 사례(「원 단위 절사」)대로 10원 미만을 버렸고, 회사 지급분은 원 단위로 반올림했습니다(2026 매뉴얼 40쪽 사례). 실제 지급액은 고용센터 산정액으로 확인합니다.' });
  else assumptions.push({ key: 'rounding', value: '10원 미만 버림', note: '1개월이 안 되는 기간은 그 기간이 시작하는 달의 일수로 나눴고(시행령 제95조제3항, 업무편람 230쪽), 금액은 10원 미만을 버렸습니다. 실제 지급액은 고용센터 산정액으로 확인합니다.' });
  if (k === 'maternity' || k === 'miscarriage') {
    sources.unshift('고용보험법 제75조·제76조(출산전후휴가 급여등 — 시작일 기준 통상임금, 우선지원대상기업이 아니면 60일·다태아 75일 초과분만)', '고용보험법 시행령 제101조(상한·하한 — 하한은 시작일 당시 시간급 최저임금)·제104조(감액)', '근로기준법 제74조(90·100·120일, 최초 60일·다태아 75일 유급)');
    if (k === 'miscarriage') sources.push('근로기준법 시행령 제43조제3항(임신 기간별 10·30·60·90일, 2025. 2. 23. 시행)');
  } else if (k === 'spouse') {
    sources.unshift('남녀고용평등법 제18조의2(배우자 출산휴가 20일 유급)', '고용보험법 제75조·제76조(우선지원대상기업 근로자에게 20일분 지급)·시행령 제101조(상한·하한)·제104조(감액)');
  } else {
    sources.unshift('고용보험법 제70조(육아휴직 급여)', '고용보험법 시행령 제95조(1~3개월 250만원·4~6개월 200만원·7개월부터 80% 160만원, 하한 70만원, 1개월 미만 일할)', '고용보험법 시행령 제95조의3(부모 함께 육아휴직·한부모)·제98조(감액)·부칙 제35100호');
  }
  if (k !== 'parental') for (const r of MIN_WAGE_RULES) if (r.from <= (out.period?.to ?? start) && ruleAt(MIN_WAGE_RULES, out.period?.to ?? start) && (r.from >= (ruleAt(MIN_WAGE_RULES, start)?.from ?? ''))) sources.push(r.source);
  const ins = out.blocks.map((b) => b.insurance);
  const emp = out.blocks.map((b) => b.employerPay);
  const sum = (xs: (number | null)[]) => (xs.some((x) => x === null) ? null : xs.reduce((s: number, x) => s + (x as number), 0));
  const insurance = sum(ins);
  const employerPay = sum(emp);
  const eligibility: EligibilityCheck[] = [];
  const basis180 = k === 'parental' ? '고용보험법 제70조제1항(육아휴직 시작일 이전 피보험 단위기간 180일 이상)' : '고용보험법 제75조(휴가 끝난 날 이전 피보험 단위기간 180일 이상)';
  eligibility.push(chk('insuredDays180', '피보험 단위기간 180일 이상', input.insuredDays180 === undefined ? 'check' : input.insuredDays180 ? 'met' : 'unmet',
    input.insuredDays180 === undefined ? '넣지 않았습니다. 180일이 안 되면 고용보험 급여가 나오지 않고, 출산전후휴가 최초 60일(다태아 75일)은 회사가 통상임금 전액을 줍니다.' : input.insuredDays180 ? '넣은 사실로 충족합니다.' : '180일 미만이라 고용보험 급여가 나오지 않습니다. 회사 유급 의무는 그대로입니다.', basis180));
  if (k === 'spouse') eligibility.push(chk('priorityFirm', '우선지원대상기업', input.priorityFirm ? 'met' : 'unmet', input.priorityFirm ? '고용보험이 20일분까지 지급합니다.' : '대규모기업은 고용보험 급여가 없고 회사가 20일분 통상임금을 줍니다.', '고용보험법 제75조·제76조'));
  if (k === 'parental' && input.parentalMode === 'both-parents') eligibility.push(chk('bothParents18m', '자녀 생후 18개월 안에 부모가 모두 육아휴직', 'check', '각자의 육아휴직 시작일이 자녀 생후 18개월 안인지 확인합니다(업무편람 233쪽). 이 계산은 그렇다고 보고 셌습니다.', '고용보험법 시행령 제95조의3제1항'));
  const result: ParentalLeavePayResult = {
    status: 'ok', kind, kindLabel: KIND_LABEL[k], needs, assumptions: assumptions.filter((a, i) => assumptions.findIndex((b) => b.key === a.key) === i), base: k === 'parental' ? { monthlyOrdinaryWage: c.wage, minHourly: null, floorMonthly: null, floored: false, used: c.wage } : base,
    period: out.period, blocks: out.blocks,
    totals: {
      insurance,
      employerPay,
      worker: insurance === null || employerPay === null ? null : insurance + employerPay,
    },
    scenario: null, unconfirmed: [...new Set(unconfirmed)], eligibility, sources: [...new Set(sources)], rulesCheckedOn: RULES_CHECKED_ON,
  };
  result.scenario = capScenario(input, result);
  return result;
}
