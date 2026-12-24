// 임금 입력칸의 보기 숫자. 최저시급 장부에서 읽어 1월 1일에 저절로 새해 값으로 바뀐다 — 최저임금에 못 미치는 보기를 보이지 않는다.
import { rateOn } from '@/content/rates';

/** 주 40시간에 유급 주휴시간을 더한 월 시간 */
const MONTHLY_HOURS = 209;

/** today 는 YYYYMMDD(KST). 그날의 최저시급이 장부에 없으면 보기를 비운다 */
export function wageExamples(today: string): { hourly?: string; base?: string } {
  const rate = rateOn('minWageHourly', `${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6, 8)}`);
  if (!rate) return {};
  const example = (n: number) => `예: ${n.toLocaleString('ko-KR')}`;
  return { hourly: example(rate.value), base: example(rate.value * MONTHLY_HOURS) };
}
