// 최저임금에 맞는 가장 낮은 금액 안내 — 금액을 정하기 전이나 미달일 때 얼마로 넣으면 되는지 두 갈래로 낸다.
//  separate = 연장·휴일·연차수당을 일한 만큼 따로 주는 계약: 시급은 최저시급, 월급은 최저시급에 맞는 기본급
//  bundled  = 수당을 총액에 미리 넣는 계약: 이 근무형태의 인정시간으로 거꾸로 계산한 최저 총액(파트는 시간당 지급액)
// 충족은 계약서 표에 실제로 적히는 기본급 금액 ÷ 기본급 시간으로 본다(올림 전 계산값으로 보면 100원 올림에서 미달이 통과한다, 261230 검수).
// 그 금액을 점검 규칙(minwageAssessmentForYear)으로 한 번 더 확인하고, 규칙이 받지 않으면 금액을 내지 않는다.
import { checkMinWage } from '@/lib/calc/min-wage';
import { MINWAGE_TABLE, minwageMonthHours, normalize } from '@/lib/contract-check/normalize';
import { minwageAssessmentForYear, ruleMinwageProbation } from '@/lib/contract-check/rules/wage';
import { parseYmd, periodLastDay } from '@/lib/hr-forms/dates';

import { dailyWorkHours, designFromForm, isUnder15, itemHoursOf, PROBATION_PCT, probationIssue, reducedMonthsOf, spanMinutes, toContract, type WriteForm } from './contract';
import { ROUNDING_UNIT, weeklySchedule, type DesignResult } from './design';

export interface MinimumPay {
  year: number;
  /** 그 해 최저시급 */
  minimumHourly: number;
  separate: { hourlyWage: number; monthlyBase?: number; text: string };
  bundled: { hourlyWage?: number; monthlyTotal?: number; ordinaryHourly: number; text: string };
  /** 금액을 쓰기 전에 볼 것(수습 감액·해가 바뀌는 계약·직접 정한 연장시간). 없으면 빈 배열 */
  notes: string[];
}

const STEP = 10;
/** 점검 규칙이 끝수 때문에 받지 않을 때 더 올려 보는 횟수 */
const RULE_STEPS = 50;
/** 내려오며 확인하는 횟수·금액 상한 — 터무니없는 인정시간을 넣어도 끝나게 한다 */
const MAX_DOWN = 20_000;
const MAX_AMOUNT = 1_000_000_000;
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const up = (n: number, unit: number) => Math.ceil(n / unit - 1e-6) * unit;

function withAmount(form: WriteForm, amount: number): WriteForm {
  return form.payType === 'hourly' ? { ...form, hourlyWage: amount } : { ...form, monthlyTotal: amount };
}

/** 수습 감액 기간이 그 해에 걸리는지 */
function reducedInYear(form: WriteForm, year: number): boolean {
  if (!form.probation?.reduced) return false;
  const start = parseYmd(form.startDate);
  if (!start) return false;
  const last = periodLastDay(start, reducedMonthsOf(form.probation));
  const end = form.endDate ? parseYmd(form.endDate) : null;
  return year >= start.getUTCFullYear() && year <= (end && end < last ? end : last).getUTCFullYear();
}

/** 한 해의 최저 금액. 최저시급이 등록되지 않은 해이거나 점검 규칙이 받는 금액을 찾지 못하면 null. 금액과 상관없는 입력 오류는 던진다 */
export function minimumPayFor(input: WriteForm, year: number): MinimumPay | null {
  const minimum = MINWAGE_TABLE[String(year)];
  if (minimum === undefined) return null;
  const hourly = input.payType === 'hourly';
  const hours = itemHoursOf(input);
  const totalHours = Object.values(hours).reduce((s, h) => s + h, 0);
  const stay = spanMinutes(input) / 60;
  if (!(hours.base > 0) || !(stay > 0)) return null;

  // 수습 감액은 감액 전 하한(floor)으로 옮겨 본다 — 설계·점검에는 감액을 빼고 넣는다
  // 특례(최저시급의 90%)를 쓸 수 없으면 감액 뒤에도 최저시급 이상이어야 한다
  const cut = reducedInYear(input, year);
  const reduced = cut && probationIssue(input) !== null;
  const floor = reduced ? (minimum * 100) / PROBATION_PCT : minimum;
  const form: WriteForm = { ...input, probation: undefined };
  const designAt = (amount: number) => designFromForm(withAmount(form, amount));
  // 월급제의 월 시간은 설계표·계약서 점검 규칙·최저임금 계산기가 반올림을 달리해 조금씩 다르다 — 가장 긴 것으로 봐야 셋 다 통과한다(261231 검수)
  const probe = up(floor * totalHours * 2 + 10_000, STEP);
  if (!(probe < MAX_AMOUNT)) return null;
  const ruleHours = hourly ? null : minwageMonthHours(normalize([toContract(withAmount(form, probe), designAt(probe))])[0]);
  const weeklyHours = weeklySchedule(dailyWorkHours(input), input.workDays.length).scheduled;
  const calcHours = hourly ? 0 : checkMinWage({ unit: 'month', amount: 0, weeklyHours, minHourly: minimum }).hours;
  const baseHours = Math.max(hours.base, ruleHours ?? 0, calcHours);
  const enough = (d: DesignResult) => d.items.find((i) => i.key === 'base')!.amount >= floor * baseHours - 1e-6;
  // 수습 점검은 감액 기간이 걸친 해를 모두 보므로, 그 해에 시작한 같은 조건의 계약으로 옮겨 이 해 기준만 본다
  const probationForm: WriteForm = { ...input, startDate: `${year}-01-01`, endDate: reduced && !input.probation?.simpleLabor ? `${year}-06-30` : undefined };
  const ruleOk = (amount: number, d: DesignResult) =>
    minwageAssessmentForYear(normalize([toContract(withAmount(form, amount), d)])[0], String(year)).status === 'ok' &&
    (!cut || ruleMinwageProbation(normalize([toContract(withAmount(probationForm, amount), d)])[0]).status !== 'violation');

  // 다른 항목이 모두 한 단위씩 올라가도 기본급이 모자라지 않는 금액에서 시작해, 처음 모자라는 자리까지 내려온다.
  // 올림 때문에 그 아래에 다시 맞는 금액이 있을 수 있지만 「이상이면 된다」고 말하려면 이 금액이어야 한다
  const unit = Math.max(ROUNDING_UNIT[input.rounding ?? 'won'], 1);
  const safeTotal = ((floor * baseHours + unit * 6) * totalHours) / hours.base;
  let amount = up(hourly ? (safeTotal + 1) / stay : safeTotal, STEP);
  if (!(amount < MAX_AMOUNT)) return null;
  let design = designAt(amount);
  if (!enough(design)) return null;
  // 올림 경계는 10원 사이에도 있어 1원씩 내려온다
  let lowest = amount;
  for (let i = 0; lowest > 1; i += 1) {
    if (i >= MAX_DOWN) return null;
    let lower: DesignResult;
    try {
      lower = designAt(lowest - 1);
    } catch {
      break; // 올림이 총액을 넘는 작은 금액
    }
    if (!enough(lower)) break;
    lowest -= 1;
  }
  amount = up(lowest, STEP);
  design = designAt(amount);
  let accepted = ruleOk(amount, design);
  for (let i = 0; !accepted && i < RULE_STEPS; i += 1) {
    design = designAt((amount += STEP));
    accepted = ruleOk(amount, design);
  }
  if (!accepted) return null;

  const notes: string[] = [];
  if (reduced) notes.push(`수습 감액 특례를 쓸 수 없는 계약이라, 100분의 ${PROBATION_PCT}로 줄인 뒤에도 최저시급 이상이 되는 금액입니다.`);
  let short = false;
  for (const [key, own, item, label] of [['overtimeHours', input.overrides?.overtimeHours, 'overtime', '연장'], ['holidayHours', input.overrides?.holidayHours, 'holiday', '휴일']] as const) {
    if (hourly || own === undefined) continue;
    const planned = itemHoursOf({ ...input, overrides: { ...input.overrides, [key]: undefined } })[item];
    if (Math.round(own * 10) >= Math.round(planned * 10)) continue; // 점검 규칙과 같이 0.1시간 단위로 본다
    short = true;
    notes.push(`직접 정한 ${label} 인정시간 ${own}시간이 근무시각·공휴일 일수로 계산한 ${Number(planned.toFixed(1))}시간보다 적습니다. 실제 ${label}근로가 더 많으면 이 총액으로는 모자랍니다.`);
  }

  const rate = Math.floor(design.rate * 100) / 100;
  const hourlyWage = up(floor, 1);
  const why = reduced ? `수습 감액 뒤에도 ${year}년 최저시급 ${won(minimum)}을 채우는 ${won(hourlyWage)}` : `${year}년 최저시급 ${won(minimum)}`;
  if (hourly) {
    return {
      year,
      minimumHourly: minimum,
      separate: { hourlyWage, text: `수당을 따로 계산해 주는 계약이면 시급을 ${why} 이상으로 정하세요. 법에 따라 생기는 주휴·연장·야간·휴일·연차수당은 따로 지급합니다.` },
      bundled: {
        hourlyWage: amount,
        ordinaryHourly: rate,
        text: `수당을 시간당 지급액에 미리 넣는 계약이면 이 근무형태의 최저 금액은 시간당 ${won(amount)}(출근~퇴근 ${Number(stay.toFixed(2))}시간, 하루 ${won(design.total)})입니다.`,
      },
      notes,
    };
  }
  const monthlyBase = up(floor * baseHours, STEP);
  return {
    year,
    minimumHourly: minimum,
    separate: { hourlyWage, monthlyBase, text: `수당을 따로 계산해 주는 계약이면 기본급${isUnder15(input) ? '' : '(주휴 포함)'}을 ${why}에 맞는 월 ${won(monthlyBase)} 이상으로 정하세요. 법에 따라 생기는 연장·야간·휴일·연차수당은 따로 지급합니다.` },
    bundled: {
      monthlyTotal: amount,
      ordinaryHourly: rate,
      text: `수당을 월 총액에 미리 넣는 계약이면 ${short ? '직접 정한 인정시간만 넣었을 때의' : '이 근무형태의'} 최저 총액은 월 ${won(amount)}(인정시간 ${Number(design.totalHours.toFixed(2))}시간)입니다.`,
    },
    notes,
  };
}

/** 계약 시작 연도와, 계약이 이어지는 다음 해들 중 최저시급이 등록된 해 */
export function minimumPayYears(form: WriteForm): MinimumPay[] {
  const first = Number(form.startDate.slice(0, 4));
  const last = form.endDate ? Number(form.endDate.slice(0, 4)) : Infinity;
  const out = Object.keys(MINWAGE_TABLE)
    .map(Number)
    .filter((y) => y >= first && y <= last)
    .sort((a, b) => a - b)
    .map((y) => minimumPayFor(form, y))
    .filter((m): m is MinimumPay => m !== null);
  // 앞 해 금액을 계약 끝까지 그대로 두면 다음 해에 모자란다
  for (const m of out) {
    if (out.some((x) => x.year > m.year)) m.notes.push(`${m.year}년에만 맞는 금액입니다. 계약이 다음 해로 이어지므로 해가 바뀌면 그 해 금액 이상으로 올려야 합니다. 금액을 바꾸지 않을 계약이면 처음부터 가장 높은 해의 금액으로 정하세요.`);
  }
  return out;
}
