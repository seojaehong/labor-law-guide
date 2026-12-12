// 퇴사자 처리(스펙 v2 STEP6) — 퇴직월 공제일 → 중도퇴사 연말정산 → 퇴직금 → 퇴직소득세까지 한 사람씩 잇는다.
// 금액 판단은 사이트 계산기와 같은 엔진을 그대로 쓴다: severance.ts · retirement-tax.ts · midyear-settlement.ts.
// 산정기간 임금총액처럼 급여파일 한 달치로는 알 수 없는 값은 짐작하지 않고 needs 로 돌려준다.
import { calcSeverance, type SeveranceResult } from '@/lib/calc/severance';
import { calcRetirementTax, withholdingFor, type RetirementPayout, type RetirementTaxResult, type RetirementWithholding } from '@/lib/calc/retirement-tax';
import { calcMidyear, type MidyearInput, type MidyearOutcome } from '@/lib/calc/midyear-settlement';
import { daysInMonth } from './values';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 그 달(period)에 일하지 않은 날수 — 결근공제 공제일로 쓴다.
 * 입사가 그 달 2일 이후면 앞쪽 날, 마지막 근무일이 그 달 말일 전이면 뒤쪽 날을 뺀다.
 * 마지막 근무일이 전달 말일(= 퇴직일이 이달 1일)이면 이달은 하루도 일하지 않았다 — 스펙 v2 함정 「퇴직일 1일」.
 */
export function unpaidDays(period: string, hireDate?: string | null, lastWorkDate?: string | null): number {
  const days = daysInMonth(period);
  const first = `${period}-01`;
  const last = `${period}-${String(days).padStart(2, '0')}`;
  let from = 1, to = days;
  if (hireDate && ISO.test(hireDate) && hireDate > first) from = hireDate > last ? days + 1 : Number(hireDate.slice(8));
  if (lastWorkDate && ISO.test(lastWorkDate) && lastWorkDate < last) to = lastWorkDate < first ? 0 : Number(lastWorkDate.slice(8));
  return Math.min(days, Math.max(0, days - Math.max(0, to - from + 1)));
}

export interface RetireeInput {
  name: string;
  hireDate: string;
  /** 마지막 근무일(퇴직일은 그 다음 날) */
  lastWorkDate: string;
  /** 퇴직 전 3개월 임금총액 — 넣지 않으면 퇴직금을 계산하지 않고 needs 로 돌려준다 */
  wageTotal?: number;
  annualBonus?: number;
  annualLeavePay?: number;
  dailyOrdinaryWage?: number;
  weeklyHours?: number;
  /** 퇴직금 중간정산을 받은 날 — 근속연수 기산일이 그 다음 날이 된다 */
  interimSettlementDate?: string;
  /** 퇴직급여를 IRP 로 옮기면 원천징수하지 않는다(과세이연) */
  payout?: RetirementPayout;
  /** 중도퇴사 연말정산 자료 — 그해 급여·공제 합계. 없으면 정산을 건너뛴다 */
  midyear?: MidyearInput;
}

export interface RetireeSettlement {
  name: string;
  retirementDate: string | null;
  severance: SeveranceResult | null;
  retirementTax: RetirementTaxResult | null;
  withholding: RetirementWithholding | null;
  midyear: MidyearOutcome | null;
  /** 계산하지 못한 이유·더 필요한 값 */
  needs: string[];
}

const nextDay = (s: string) => new Date(Date.parse(`${s}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

export function settleRetiree(r: RetireeInput): RetireeSettlement {
  const needs: string[] = [];
  const out: RetireeSettlement = { name: r.name, retirementDate: null, severance: null, retirementTax: null, withholding: null, midyear: null, needs };
  if (!ISO.test(r.hireDate ?? '') || !ISO.test(r.lastWorkDate ?? '')) {
    needs.push('입사일·마지막 근무일을 YYYY-MM-DD 로 확인해 주세요.');
    return out;
  }
  out.retirementDate = nextDay(r.lastWorkDate);
  const serviceStart = r.interimSettlementDate && ISO.test(r.interimSettlementDate) ? nextDay(r.interimSettlementDate) : r.hireDate;

  if (r.midyear) {
    try {
      out.midyear = calcMidyear(r.midyear);
      if (out.midyear.kind === 'out') needs.push(out.midyear.reason === 'year' ? `${out.midyear.year}년 중도퇴사 정산 기준이 아직 없습니다.` : '총급여가 정산 범위(1.2억) 밖입니다.');
    } catch (e) {
      needs.push(`중도퇴사 정산: ${(e as Error).message}`);
    }
  } else {
    needs.push('중도퇴사 정산 자료(그해 급여·4대보험·기납부세액 합계)가 없어 정산을 건너뛰었습니다.');
  }

  if (r.wageTotal === undefined) {
    needs.push('퇴직 전 3개월 임금총액이 없어 퇴직금을 계산하지 않았습니다.');
    return out;
  }
  try {
    out.severance = calcSeverance({
      hireDate: serviceStart, lastWorkDate: r.lastWorkDate, wageTotal: r.wageTotal,
      annualBonus: r.annualBonus, annualLeavePay: r.annualLeavePay, dailyOrdinaryWage: r.dailyOrdinaryWage, weeklyHours: r.weeklyHours,
    });
  } catch (e) {
    needs.push(`퇴직금: ${(e as Error).message}`);
    return out;
  }
  for (const n of out.severance.needs) needs.push(`퇴직금: ${n.question}`);
  if (!out.severance.eligible || out.severance.amount === null) return out;
  try {
    out.retirementTax = calcRetirementTax({ pay: out.severance.amount, hireDate: serviceStart, lastWorkDate: r.lastWorkDate });
    out.withholding = withholdingFor(out.retirementTax, r.payout ?? 'cash');
  } catch (e) {
    needs.push(`퇴직소득세: ${(e as Error).message}`);
  }
  return out;
}
