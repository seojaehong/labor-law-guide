// 근로계약서 작성 — 실수령액 → 월 임금 총액(세전).
// 사이트 실수령액 도구의 역산(src/lib/calc/take-home-pay.ts grossForTakeHome)을 그대로 쓴다 — 4대보험 근로자 몫·간이세액표·지방소득세.
// 결과는 「실수령액이 목표 이상이 되는 가장 작은 총액」이고, 그 총액의 실수령액은 목표와 원 단위까지 같다(근거는 grossForTakeHome 주석).
// 비과세(식대 등)는 넣지 않는다 — 임금 구성 항목이 전부 과세 급여다.

import { grossForTakeHome, takeHomeRatesOn } from '@/lib/calc/take-home-pay';

export interface NetToGrossResult {
  gross: number;
  takeHome: number;
  deduction: number;
}

export function netToGross(net: number, opts: { family: number; children?: number; date: string }): NetToGrossResult {
  const rates = takeHomeRatesOn(opts.date);
  if (!rates) throw new Error(`${opts.date} 기준 보험료율·간이세액표가 없어 계산할 수 없습니다`);
  if (!Number.isInteger(net) || net <= 0) throw new Error('실수령액을 원 단위로 넣어 주세요');
  const { gross, result } = grossForTakeHome(net, { family: opts.family, children: opts.children ?? 0 }, rates);
  return { gross, takeHome: result.takeHome, deduction: result.deduction };
}
