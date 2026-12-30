// 최저임금에 맞는 가장 낮은 금액 안내 — 금액을 정하기 전이나 미달일 때 얼마로 넣으면 되는지 두 갈래로 낸다.
//  separate = 연장·휴일·연차수당을 일한 만큼 따로 주는 계약: 시급은 최저시급, 월급은 최저시급에 맞는 기본급
//  bundled  = 수당을 총액에 미리 넣는 계약(포괄): 이 근무형태의 인정시간으로 거꾸로 계산한 최저 총액(파트는 시간당 지급액)
// 충족 판정은 새로 만들지 않고 점검 규칙(minwageAssessmentForYear)과 수습 하한(designFromForm)을 그대로 쓴다.
import { MINWAGE_TABLE, normalize } from '@/lib/contract-check/normalize';
import { minwageAssessmentForYear } from '@/lib/contract-check/rules/wage';

import { designFromForm, itemHoursOf, spanMinutes, toContract, type WriteForm } from './contract';
import type { DesignResult } from './design';

export interface MinimumPay {
  year: number;
  /** 그 해 최저시급 */
  minimumHourly: number;
  separate: { hourlyWage: number; monthlyBase?: number; text: string };
  bundled: { hourlyWage?: number; monthlyTotal?: number; ordinaryHourly: number; text: string };
}

const STEP = 10;
const MAX_STEPS = 2_000;
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const up = (n: number) => Math.ceil((n - 1e-6) / STEP) * STEP;

function withAmount(form: WriteForm, amount: number): WriteForm {
  return form.payType === 'hourly' ? { ...form, hourlyWage: amount } : { ...form, monthlyTotal: amount };
}

/** 이 금액이 그 해 최저임금을 채우면 설계 결과, 아니면 null */
function meets(form: WriteForm, amount: number, year: number): DesignResult | null {
  if (!(amount > 0)) return null;
  const f = withAmount(form, amount);
  try {
    const design = designFromForm(f);
    const [contract] = normalize([toContract(f, design)]);
    return minwageAssessmentForYear(contract, String(year)).status === 'ok' ? design : null;
  } catch {
    return null; // 수습 감액 뒤 하한 미달 등 — 이 금액으로는 계약서를 만들 수 없다
  }
}

/** 한 해의 최저 금액. 최저시급이 등록되지 않은 해이거나 금액을 찾지 못하면 null */
export function minimumPayFor(form: WriteForm, year: number): MinimumPay | null {
  const minimum = MINWAGE_TABLE[String(year)];
  if (minimum === undefined) return null;
  const hourly = form.payType === 'hourly';
  const totalHours = Object.values(itemHoursOf(form)).reduce((s, h) => s + h, 0);
  const stay = spanMinutes(form) / 60;
  if (!(totalHours > 0) || !(stay > 0)) return null;

  // 어림값(최저시급 × 인정시간)에서 시작해 점검 규칙이 통과하는 가장 낮은 10원 단위 금액을 찾는다
  let amount = up(hourly ? (minimum * totalHours) / stay : minimum * totalHours);
  let design = meets(form, amount, year);
  for (let i = 0; !design && i < MAX_STEPS; i += 1) design = meets(form, (amount += STEP), year);
  if (!design) return null;
  for (let i = 0; i < MAX_STEPS; i += 1) {
    const lower = meets(form, amount - STEP, year);
    if (!lower) break;
    amount -= STEP;
    design = lower;
  }

  const base = design.items.find((i) => i.key === 'base')!;
  const rate = Math.floor(design.rate * 100) / 100;
  if (hourly) {
    return {
      year,
      minimumHourly: minimum,
      separate: { hourlyWage: minimum, text: `수당을 따로 계산해 주는 계약이면 시급을 ${year}년 최저시급 ${won(minimum)} 이상으로 넣으세요. 주휴·연장·야간·휴일·연차수당은 발생한 만큼 따로 지급합니다.` },
      bundled: {
        hourlyWage: amount,
        ordinaryHourly: rate,
        text: `수당을 시간당 지급액에 미리 넣는 계약이면 이 근무형태의 최저 금액은 시간당 ${won(amount)}(출근~퇴근 ${Number(stay.toFixed(2))}시간, 하루 ${won(design.total)})입니다.`,
      },
    };
  }
  const monthlyBase = up(base.amount);
  return {
    year,
    minimumHourly: minimum,
    separate: { hourlyWage: minimum, monthlyBase, text: `수당을 따로 계산해 주는 계약이면 기본급(주휴 포함)을 ${year}년 최저시급 ${won(minimum)}에 맞는 월 ${won(monthlyBase)} 이상으로 넣으세요. 연장·야간·휴일·연차수당은 발생한 만큼 따로 지급합니다.` },
    bundled: {
      monthlyTotal: amount,
      ordinaryHourly: rate,
      text: `수당을 월 총액에 미리 넣는 계약이면 이 근무형태의 최저 총액은 월 ${won(amount)}(인정시간 ${Number(design.totalHours.toFixed(2))}시간)입니다.`,
    },
  };
}

/** 계약 시작 연도와, 계약이 이어지는 다음 해들 중 최저시급이 등록된 해 */
export function minimumPayYears(form: WriteForm): MinimumPay[] {
  const first = Number(form.startDate.slice(0, 4));
  const last = form.endDate ? Number(form.endDate.slice(0, 4)) : Math.max(first, ...Object.keys(MINWAGE_TABLE).map(Number));
  const out: MinimumPay[] = [];
  for (let y = first; y <= last; y += 1) {
    const m = minimumPayFor(form, y);
    if (m) out.push(m);
  }
  return out;
}
