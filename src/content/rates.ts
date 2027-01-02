// 법정 숫자 한 곳. 값마다 적용 시작일(from)·끝나는 날(until, 근거가 기간을 정할 때만)·근거·확인한 날을 둔다.
// 기준일에 맞는 줄이 없으면 null 이다 — 다른 해 값으로 조용히 대신하지 않는다.
// 끝나는 날이 60일 안으로 다가오면 tests/unit/rates.test.ts 가 실패한다. 다음 고시를 원문으로 확인해 줄을 더한다.
// 요율은 정수 「100만분의 n」으로 둔다(4.75% = 47_500) — 원 단위 계산을 정수로 하기 위해서다.

export interface Rate {
  from: string;
  until?: string;
  value: number;
  basis: string;
  checked: string;
  /**
   * 해마다 새로 정하는데 끝나는 날을 미리 알 수 없는 값(연말에야 공포·고시된다)에만 적는다.
   * 이 날까지는 원문으로 확인한 값이다. 지나면 계산은 이 값으로 하되 staleRateNotice 문장을 결과에 붙인다.
   * 새 값을 원문으로 확인하면 이 줄에 until 을 달고 새 줄을 더한다. 그대로 이어지면 이 날짜만 늘린다.
   */
  confirmedThrough?: string;
}

const NPS_ACT = '국민연금법 부칙 <제20903호, 2025. 4. 2.> 제4조제1항';
const NPS_LIMIT_2025 = '국민연금 기준소득월액 하한액과 상한액(보건복지부 고시 제2025-24호) — 2025년도 7월분부터 2026년도 6월분까지';

const TABLE = {
  /** 최저임금 시간급(원) */
  minWageHourly: [
    { from: '2026-01-01', until: '2026-12-31', value: 10_320, basis: '2026년 적용 최저임금 고시(고용노동부, 2025. 8. 5.)', checked: '2026-10-28' },
    { from: '2027-01-01', until: '2027-12-31', value: 10_700, basis: '2027년 적용 최저임금 고시(고용노동부, 2026. 8. 5.)', checked: '2026-10-28' },
  ],
  /** 국민연금 사업장가입자 기여금(근로자 몫) — 기준소득월액의 100만분의 n */
  npsEmployeePerMillion: [
    { from: '2026-01-01', until: '2026-12-31', value: 47_500, basis: `${NPS_ACT} 제1호(1만분의 475)`, checked: '2026-10-28' },
    { from: '2027-01-01', until: '2027-12-31', value: 50_000, basis: `${NPS_ACT} 제2호(1만분의 500)`, checked: '2026-10-28' },
    { from: '2028-01-01', until: '2028-12-31', value: 52_500, basis: `${NPS_ACT} 제3호(1만분의 525)`, checked: '2026-10-28' },
    { from: '2029-01-01', until: '2029-12-31', value: 55_000, basis: `${NPS_ACT} 제4호(1만분의 550)`, checked: '2026-10-28' },
    { from: '2030-01-01', until: '2030-12-31', value: 57_500, basis: `${NPS_ACT} 제5호(1만분의 575)`, checked: '2026-10-28' },
    { from: '2031-01-01', until: '2031-12-31', value: 60_000, basis: `${NPS_ACT} 제6호(1만분의 600)`, checked: '2026-10-28' },
    { from: '2032-01-01', until: '2032-12-31', value: 62_500, basis: `${NPS_ACT} 제7호(1만분의 625)`, checked: '2026-10-28' },
    { from: '2033-01-01', value: 65_000, basis: '국민연금법 제88조제3항(1천분의 65)', checked: '2026-10-28' },
  ],
  /** 국민연금 기준소득월액 하한(원) */
  npsIncomeFloor: [
    { from: '2025-07-01', until: '2026-06-30', value: 400_000, basis: NPS_LIMIT_2025, checked: '2026-11-25' },
    { from: '2026-07-01', until: '2027-06-30', value: 410_000, basis: '국민연금 기준소득월액 하한액과 상한액(보건복지부 고시 제2026-31호)', checked: '2026-10-28' },
  ],
  /** 국민연금 기준소득월액 상한(원) */
  npsIncomeCap: [
    { from: '2025-07-01', until: '2026-06-30', value: 6_370_000, basis: NPS_LIMIT_2025, checked: '2026-11-25' },
    { from: '2026-07-01', until: '2027-06-30', value: 6_590_000, basis: '국민연금 기준소득월액 하한액과 상한액(보건복지부 고시 제2026-31호)', checked: '2026-10-28' },
  ],
  /** 건강보험료 근로자 몫 — 보수월액의 100만분의 n(보험료율 1만분의 719의 절반) */
  healthEmployeePerMillion: [
    { from: '2026-01-01', value: 35_950, basis: '국민건강보험법 시행령 제44조제1항(1만분의 719)·법 제76조제1항(절반 부담). 2027년 동결(건정심 2026. 9. 8.)', checked: '2026-10-28' },
  ],
  /**
   * 장기요양보험료 근로자 몫 — 보험료율 100만분의 9,448의 절반.
   * 보수월액에 바로 곱하지 않는다. 계산은 근로자 건강보험료 × ltcToHealthPerMillion(노인장기요양보험법 제9조제1항)이다.
   */
  ltcEmployeePerMillion: [
    { from: '2026-01-01', until: '2026-12-31', value: 4_724, basis: '노인장기요양보험법 시행령 제4조(100만분의 9,448)', checked: '2026-10-28' },
    { from: '2027-01-01', value: 4_997, basis: '노인장기요양보험법 시행령 제4조(100만분의 9,994, 대통령령 제37003호 2026. 12. 29. 공포·2027. 1. 1. 시행)의 절반', checked: '2027-01-02', confirmedThrough: '2027-12-31' },
  ],
  /** 고용보험(실업급여) 근로자 몫 — 보수의 100만분의 n(1천분의 18의 절반) */
  employmentEmployeePerMillion: [
    { from: '2026-01-01', until: '2026-12-31', value: 9_000, basis: '고용보험 및 산업재해보상보험의 보험료징수 등에 관한 법률 시행령 제12조제1항제2호(1천분의 18)', checked: '2026-10-28' },
    { from: '2027-01-01', value: 10_000, basis: '고용보험 및 산업재해보상보험의 보험료징수 등에 관한 법률 시행령 제12조제1항제2호(1천분의 20, 대통령령 제37053호 2026. 12. 31. 공포·2027. 1. 1. 시행)의 절반', checked: '2027-01-02', confirmedThrough: '2027-12-31' },
  ],
  /**
   * 건강보험 월 보수월액보험료 하한(원, 근로자·사업주 합친 총액).
   * 시행령 제32조가 「보험료가 부과되는 연도의 전전년도 평균 보수월액보험료」를 고려해 고시로 정하고, 고시는 해마다 12월 하순에 개정된다
   * (2023-12-26·2024-12-30·2025-12-24). 고시에는 적용 기간이 없다 — 제4조 「2026년 12월 31일까지」는 재검토기한이고,
   * 부칙은 「2026년 1월분 보험료를 산정하는 경우부터 적용」뿐이다. 그래서 끝나는 날을 두지 않고 confirmedThrough 로 알리기만 한다.
   * 2027년분 고시가 나오면 원문을 확인해 이 줄에 until 을 달고 새 줄을 더한다.
   */
  healthPremiumFloor: [
    { from: '2026-01-01', value: 20_160, basis: '국민건강보험법 시행령 제32조, 월별 건강보험료액의 상한과 하한에 관한 고시(보건복지부 고시 제2026-280호, 2026. 12. 28. 개정) 제3조제1호 — 2027년 1월분부터도 같은 금액. 해마다 12월 하순 개정, 다음 고시 확인 필요', checked: '2027-01-02', confirmedThrough: '2027-12-31' },
  ],
  /** 건강보험 월 보수월액보험료 상한(원, 근로자·사업주 합친 총액). 하한과 같은 고시 — 끝나는 날을 두지 않는 까닭도 같다 */
  healthPremiumCap: [
    { from: '2026-01-01', until: '2026-12-31', value: 9_183_480, basis: '국민건강보험법 시행령 제32조, 월별 건강보험료액의 상한과 하한에 관한 고시(보건복지부 고시 제2025-222호) 제2조제1호 — 2026년 1월분부터', checked: '2026-10-29' },
    { from: '2027-01-01', value: 9_431_580, basis: '국민건강보험법 시행령 제32조, 월별 건강보험료액의 상한과 하한에 관한 고시(보건복지부 고시 제2026-280호, 2026. 12. 28. 개정) 제2조제1호 — 2027년 1월분부터. 해마다 12월 하순 개정, 다음 고시 확인 필요', checked: '2027-01-02', confirmedThrough: '2027-12-31' },
  ],
  /** 식대 비과세 한도(원, 월) — 식사·음식물을 제공받지 않는 근로자 */
  mealNonTaxMonthly: [
    { from: '2026-01-01', value: 200_000, basis: '소득세법 제12조제3호러목(월 20만원 이하의 식사대)', checked: '2026-10-28' },
  ],
  /**
   * 건강보험료 대비 장기요양보험료율 — 100만분의 n(13.14% = 131_400).
   * 근로자 장기요양보험료 = 근로자 건강보험료 × 이 비율, 10원 미만 버림. 사무소 급여 엔진·명세서 수식 ROUNDDOWN(건강×13.14%,-1)과 같은 식이다.
   * 법 제9조제1항은 「건강보험료율 대비 장기요양보험료율의 비율」을 곱하라고만 하고 자릿수를 정하지 않는다 — 보건복지부가 공표한 비율을 쓴다.
   * ltcEmployeePerMillion ÷ healthEmployeePerMillion 을 소수 넷째 자리에서 반올림한 값과 같아야 한다(calc-take-home-pay 시험이 본다).
   */
  ltcToHealthPerMillion: [
    { from: '2026-01-01', until: '2026-12-31', value: 131_400, basis: '노인장기요양보험법 제9조제1항·시행령 제4조(100만분의 9,448), 2026년도 장기요양보험료율 의결(보건복지부 제6차 장기요양위원회, 2025. 11. 4.) — 건강보험료 대비 13.14%', checked: '2026-10-29' },
    { from: '2027-01-01', value: 139_000, basis: '노인장기요양보험법 제9조제1항·시행령 제4조(100만분의 9,994, 대통령령 제37003호 2026. 12. 29. 공포·2027. 1. 1. 시행). 건강보험료율(국민건강보험법 시행령 제44조제1항 1만분의 719)과의 비 9,994/7,190 = 13.90%', checked: '2027-01-02', confirmedThrough: '2027-12-31' },
  ],
  /**
   * 임금 지연이자율(근로기준법 제37조제1항) — 연 100만분의 n.
   * 2005. 7. 1. 시행 대통령령 제18912호 제13조(법 제36조의2)부터 현행 대통령령 제35436호(2025. 10. 23. 시행) 제17조까지
   * 법제처 시행일별 판 36개가 모두 연 100분의 20이다(2026-10-29 DRF eflaw 조회). 제18912호 개정이유가 「법률 제7465호(2005. 7. 1. 시행)로
   * 지연이자를 지급하는 것을 내용으로 개정됨에 따라」 이율을 정한다고 적고 있어 그 전 날짜는 두지 않는다.
   */
  wageDelayInterestPerMillion: [
    { from: '2005-07-01', value: 200_000, basis: '근로기준법 시행령 제17조(구 제13조, 대통령령 제18912호 2005. 7. 1. 시행분부터 제35436호까지 연 100분의 20)', checked: '2026-10-29' },
  ],
} satisfies Record<string, Rate[]>;

export type RateKey = keyof typeof TABLE;
export const RATES: Record<RateKey, Rate[]> = TABLE;


/** date(YYYY-MM-DD)에 적용되는 줄. 없으면 null */
export function rateOn(key: RateKey, date: string): Rate | null {
  return RATES[key].find((r) => r.from <= date && (r.until === undefined || date <= r.until)) ?? null;
}

/** 알림 문장에 쓰는 이름 — 무엇이 나와야 확정되는지(시행령 공포 · 고시)로 나눈다 */
export const STALE_LABEL: Partial<Record<RateKey, { by: '시행령 공포' | '고시'; name: string }>> = {
  ltcEmployeePerMillion: { by: '시행령 공포', name: '장기요양보험료율' },
  ltcToHealthPerMillion: { by: '시행령 공포', name: '장기요양보험료율' },
  employmentEmployeePerMillion: { by: '시행령 공포', name: '고용보험료율' },
  healthPremiumFloor: { by: '고시', name: '건강보험료 상한과 하한' },
  healthPremiumCap: { by: '고시', name: '건강보험료 상한과 하한' },
};

/** date 에 쓰는 값 가운데 새해 값을 아직 확인하지 못한 키 */
export function staleRateKeys(keys: readonly RateKey[], date: string): RateKey[] {
  return keys.filter((k) => {
    const row = rateOn(k, date);
    return row?.confirmedThrough !== undefined && date > row.confirmedThrough;
  });
}

/** 확인하지 못한 값이 섞인 결과에 붙이는 한 줄. 모두 확인했으면 null */
export function staleRateNotice(keys: readonly RateKey[], date: string): string | null {
  const stale = staleRateKeys(keys, date);
  if (!stale.length) return null;
  const waiting = (['시행령 공포', '고시'] as const).flatMap((by) => {
    const names = [...new Set(stale.map((k) => STALE_LABEL[k]).filter((l) => l?.by === by).map((l) => l!.name))];
    return names.length ? [`${names.join('과 ')}은 ${by}를`] : [];
  });
  const used = [...new Set(stale.map((k) => rateOn(k, date)!.confirmedThrough!.slice(0, 4)))].sort().at(-1);
  return `${date.slice(0, 4)}년 ${waiting.join(', ')} 확인하는 중입니다. 지금 결과에서 이 항목은 ${used}년 값으로 계산했습니다.`;
}
