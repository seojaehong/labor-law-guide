/**
 * 연차 사용 기한 — 입사일 기준, 기준일에 쓰고 있는 연차를 언제까지 쓸 수 있는가.
 *
 * 근로기준법 제60조제7항
 *   · 본문    휴가는 1년간 행사하지 않으면 소멸
 *   · 괄호    1년 미만 근로자의 월 단위 연차(제2항)는 「최초 1년의 근로가 끝날 때까지」
 *   · 단서    사용자의 귀책사유로 사용하지 못한 경우에는 소멸하지 않음
 *
 * 입사일 기준이면 두 경우 모두 「다음 입사 기념일 전날」이 마지막 날이다.
 *   · 1년 미만    월 단위 연차 → 최초 1년이 끝나는 날(첫 기념일 전날)
 *   · 1년 이상    가장 최근 기념일에 생긴 연차 → 다음 기념일 전날
 *
 * 하지 않는 것
 *   · 회계연도 기준 기한 — 화면 안내로만 다룬다(1년 이상은 보통 12월 31일, 월 단위는 위와 같음)
 *   · 소멸 뒤 미사용 수당 판정 — 사용촉진(제61조) 절차를 이 도구가 가리지 않는다.
 *     「했다면 없을 수 있다」 이상으로 말하지 않는다(leave-pay copy 와 같은 원칙).
 *   · 귀책사유 판정 — 안내 문구만 붙인다.
 *
 * 기념일 계산은 annual-leave.ts 의 completedYears 와 같은 방식(Date.UTC 로 월·일을 맞춘다)을 쓴다.
 * 그래서 2월 29일 입사자는 평년에 3월 1일을 기념일로 본다 — 계산기 본체와 어긋나지 않게 하려는 것이며,
 * 화면의 「2월 29일 입사는 별도 검토」 안내가 그대로 적용된다.
 */

export interface UsageDeadline {
  /** 이 날까지 쓸 수 있다(포함) — YYYY-MM-DD */
  lastUsableDay: string;
  /** 기준일부터 마지막 날까지 남은 날 수(기준일 당일이 마지막 날이면 0) */
  daysLeft: number;
  /** 1년 미만 월 단위 연차의 기한인가 */
  firstYearMonthly: boolean;
}

const DAY_MS = 86_400_000;

function parse(date: string): Date | null {
  const m = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return t;
}

function fmt(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function anniversary(hire: Date, year: number): Date {
  return new Date(Date.UTC(year, hire.getUTCMonth(), hire.getUTCDate()));
}

/**
 * 기준일에 쓰고 있는 연차의 사용 기한. 날짜가 잘못됐거나 기준일이 입사일보다 빠르면 null.
 */
export function usageDeadline(hireDate: string, asOf: string): UsageDeadline | null {
  const hire = parse(hireDate);
  const at = parse(asOf);
  if (!hire || !at || at < hire) return null;

  // 기준일보다 뒤에 오는 첫 기념일(기준일이 기념일이면 그다음 해)
  let year = at.getUTCFullYear();
  let next = anniversary(hire, year);
  while (next <= at) {
    year += 1;
    next = anniversary(hire, year);
  }
  const last = new Date(next.getTime() - DAY_MS);
  const firstYearMonthly = year - hire.getUTCFullYear() === 1;

  return {
    lastUsableDay: fmt(last),
    daysLeft: Math.round((last.getTime() - at.getTime()) / DAY_MS),
    firstYearMonthly,
  };
}


/** 발생 일수가 없는 행에는 사용할 연차 기한을 표시하지 않는다. */
export function usageDeadlineForDays(hireDate: string, asOf: string, calculatedDays: number): UsageDeadline | null {
  return calculatedDays > 0 ? usageDeadline(hireDate, asOf) : null;
}
