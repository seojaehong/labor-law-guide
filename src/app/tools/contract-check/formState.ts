// 폼 상태 모델 + 계약 객체 빌더 (ContractCheckClient에서 분리).
// 순수 TS라 unit 테스트에서 바로 import 할 수 있다 — 사진 추출 결과 역매핑(extractMap.ts)도 이 모델을 쓴다.

import type {
  Contract,
  DailySchedule,
  RiskClause,
  WageItem,
  WorkTimeVariant,
} from '@/lib/contract-check/types';

/** 문제조항 체크리스트 — 각 항목은 risk_clauses 태그로 매핑된다. */
export const CLAUSE_ITEMS: { tag: string; label: string; hint: string }[] = [
  {
    tag: '금품청산',
    label: '퇴직 후 14일을 넘겨 임금·퇴직금을 지급한다는 약정',
    hint: '예: "퇴직금은 퇴직 다음 달 말일에 지급한다"',
  },
  {
    tag: '조건부지급',
    label: '반납·방문 등 조건을 걸고 임금을 지급한다는 조항',
    hint: '예: "유니폼 반납 후 마지막 급여를 지급한다"',
  },
  {
    tag: '즉시해고',
    label: '"즉시 해고할 수 있다"는 문구',
    hint: '해고예고(30일)·서면통지 절차를 건너뛰는 표현',
  },
  {
    tag: '자동만료',
    label: '일정 사유 발생 시 계약이 자동 종료·만료된다는 조항',
    hint: '예: "무단결근 3일 시 자동 퇴사 처리한다"',
  },
  {
    tag: '부제소',
    label: '회사에 이의제기·소송을 하지 않겠다는 조항',
    hint: '예: "본 계약에 대해 민형사상 이의를 제기하지 않는다"',
  },
  {
    tag: '위약예정',
    label: '위약금·손해배상액을 미리 정해 둔 조항',
    hint: '예: "중도 퇴사 시 300만원을 배상한다"',
  },
];

export interface VariantRow {
  perWeek: string;
  start: string;
  end: string;
}

export interface DailyRow {
  day: string;
  start: string;
  end: string;
}

export interface FormState {
  // ① 기본
  periodType: '' | 'indefinite' | 'fixed';
  /** 상시 5인 이상 — 계약서에 없는 사업장 정보라 사진 추출이 채우지 않는다 */
  fivePlus: '' | 'yes' | 'no';
  /** 만 18세 미만인가 — 계약서에 나이가 잘 안 적혀 사진 추출이 채우지 않는다. 비우면 MINOR-WORKER 가 자료 필요(#428) */
  minor: '' | 'yes' | 'no';
  startDate: string;
  endDate: string;
  probation: '' | 'yes' | 'no';
  probationMonths: string;
  probationRate: string;
  monthlyTotal: string;
  /** 급여 형태 — 시급제(시급 × 시간, 최저임금 법리 A·B)·월급제(법리 C). 비우면 엔진이 산출근거 시간으로 추론한다 */
  payType: '' | 'hourly' | 'monthly';
  baseWage: string;
  /** 시급제의 시급 — 기본급 = 시급 × basisHours(비우면 시급 그대로) */
  hourlyWage: string;
  /** 기본급 산출근거 월 시간(선택) → BASE.basis_hours. 시급제는 시급 × 이 시간이 기본급 */
  basisHours: string;
  /** 시급에 주휴수당이 포함돼 있다고 적혀 있나 — 칸은 시급제에서만 보이고, 값이 있으면 급여 형태와 관계없이
   * BASE.includes_weekly_holiday 로 싣는다(사진이 읽은 값을 버리지 않는다). 사용자가 급여 형태를 시급제가 아닌 값으로
   * 바꾸면 withPayType 이 비운다(P3) */
  weeklyHolidayIncluded: '' | 'yes' | 'no';
  // ② 근로시간
  daysPerWeek: string;
  workStart: string;
  workEnd: string;
  hasVariants: boolean;
  variants: VariantRow[];
  breakMinutes: string;
  nightWork: '' | 'yes' | 'no';
  hasDaily: boolean;
  daily: DailyRow[];
  // ③ 임금 구성·지급
  /** 주휴수당 별도 항목 금액(월) → WEEKLY_HOLIDAY */
  weeklyHolidayPay: string;
  otAmount: string;
  otHours: string;
  holidayExtra: string;
  annualLeavePay: string;
  basisWritten: boolean;
  payday: string;
  paymentMethod: string;
  weeklyRest: '' | 'specified' | 'unspecified';
  annualLeaveClause: boolean;
  jobWritten: boolean;
  // ④ 문제조항
  clauses: Record<string, boolean>;
}

export const INITIAL: FormState = {
  periodType: '',
  fivePlus: '',
  minor: '',
  startDate: '',
  endDate: '',
  probation: '',
  probationMonths: '',
  probationRate: '',
  monthlyTotal: '',
  payType: '',
  baseWage: '',
  hourlyWage: '',
  basisHours: '',
  weeklyHolidayIncluded: '',
  daysPerWeek: '',
  workStart: '',
  workEnd: '',
  hasVariants: false,
  variants: [{ perWeek: '', start: '', end: '' }],
  breakMinutes: '',
  nightWork: '',
  hasDaily: false,
  daily: [{ day: '월', start: '', end: '' }],
  weeklyHolidayPay: '',
  otAmount: '',
  otHours: '',
  holidayExtra: '',
  annualLeavePay: '',
  basisWritten: false,
  payday: '',
  paymentMethod: '',
  weeklyRest: '',
  annualLeaveClause: false,
  jobWritten: false,
  clauses: {},
};

export function num(s: string): number | null {
  const n = parseFloat((s || '').replace(/[,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** 숫자 입력칸 표시 — 원 단위 1,000 이상만 정수부에 천 단위 쉼표를 넣고, 소수점과 그 뒤는 친 그대로 둔다
 * (「10320.」을 「10,320」으로 바꿔 소수점을 먹지 않는다). 그 밖은 입력값 그대로. */
export function formatNumericInput(value: string, suffix?: string): string {
  if (suffix !== '원') return value;
  const m = /^([\d,\s]*)(\.\d*)?$/.exec(value || '');
  if (!m) return value;
  const digits = m[1].replace(/[,\s]/g, '');
  if (!digits || Number(digits) < 1000) return value;
  return Number(digits).toLocaleString('ko-KR') + (m[2] ?? '');
}

/** 주 근무일수 칸 글자 확인 — 맞거나 비면 null. 빼기표·글자를 지워 다른 값(-100 → 100)으로 만들지 않고 알린다(261112).
 * 틀린 값은 폼에 싣지 않으므로(빈칸과 같다) 엔진 규칙은 그대로다. */
export function daysPerWeekError(raw: string): string | null {
  const s = raw.replace(/\s/g, '');
  if (s === '') return null;
  const ok = /^\d+(\.\d*)?$/.test(s) && Number(s) > 0 && Number(s) <= 7;
  return ok ? null : '주 근무일수는 1일부터 7일까지 숫자로 넣어 주세요. 이 값은 점검에 쓰지 않았습니다.';
}

/** 급여 형태 칸을 바꾼다 — 시급제가 아닌 다른 값으로 바꾸면 주휴 포함 선택을 비운다. 그 칸은 시급제에서만 보이는데
 * 값이 남으면 buildContract 가 실어 숨은 「포함」으로 법리 B 를 탄다(261102 P3). 사진 추출이 채운 값은 이 함수를 거치지
 * 않으므로 사용자가 형태를 바꾸기 전까지 남는다(같은 값을 다시 눌러도 그대로). */
export function withPayType(f: FormState, payType: FormState['payType']): FormState {
  if (payType === f.payType || payType === 'hourly') return { ...f, payType };
  return { ...f, payType, weeklyHolidayIncluded: '' };
}

/** 폼 상태 → 스키마 규격 계약 객체 (RALPH-README 매핑 지침). */
export function buildContract(f: FormState): Contract {
  const items: WageItem[] = [];
  const basisText = f.basisWritten ? '계약서 기재' : null;
  // 산출근거 시간은 적었을 때만 싣는다 — 비우면 키도 두지 않아 엔진이 형태를 추론한다(rules/wage.ts payBasis)
  const hours = num(f.basisHours);
  const basis = hours != null && hours > 0 ? { basis_hours: hours } : {};
  // 주휴 포함 선택은 시급제에서만 보이지만 사진이 읽은 값은 급여 형태와 관계없이 싣는다(숨김 ≠ 버림, 261102 K2) —
  // 법리 B 는 이 구조화 칸으로만 탄다
  const included = f.weeklyHolidayIncluded ? { includes_weekly_holiday: f.weeklyHolidayIncluded === 'yes' } : {};
  if (f.payType === 'hourly') {
    const hourly = num(f.hourlyWage);
    if (hourly != null) {
      items.push({
        code: 'BASE',
        label: '기본급',
        amount: hours != null && hours > 0 ? Math.round(hourly * hours) : hourly,
        ...basis,
        basis_text: basisText,
        ...included,
      });
    }
  } else {
    const base = num(f.baseWage);
    if (base != null) {
      items.push({ code: 'BASE', label: '기본급', amount: base, ...basis, basis_text: basisText, ...included });
    }
  }
  const weeklyHolidayPay = num(f.weeklyHolidayPay);
  if (weeklyHolidayPay != null) {
    items.push({ code: 'WEEKLY_HOLIDAY', label: '주휴수당', amount: weeklyHolidayPay, basis_text: basisText });
  }
  const ot = num(f.otAmount);
  if (ot != null) {
    items.push({
      code: 'OT_WEEKDAY',
      label: '연장수당',
      amount: ot,
      basis_hours: num(f.otHours),
      basis_text: basisText,
    });
  }
  const holiday = num(f.holidayExtra);
  if (holiday != null) {
    items.push({ code: 'HOLIDAY_EXTRA', label: '휴일·추가수당', amount: holiday, basis_text: basisText });
  }
  const annual = num(f.annualLeavePay);
  if (annual != null) {
    items.push({ code: 'ANNUAL_LEAVE', label: '연차수당', amount: annual, basis_text: basisText });
  }

  const variants: WorkTimeVariant[] = f.hasVariants
    ? f.variants
        .filter((v) => num(v.perWeek) != null && v.start && v.end)
        .map((v) => ({ per_week: num(v.perWeek) ?? 0, start: v.start, end: v.end }))
    : [];
  const daily: DailySchedule[] = f.hasDaily
    ? f.daily.filter((d) => d.day && d.start && d.end).map((d) => ({ day: d.day, start: d.start, end: d.end }))
    : [];
  // 덜 채워 버린 행 수 — 행 수 불일치를 「일부 미입력」으로 볼 근거(261102 K5)
  const dropped = f.hasDaily ? f.daily.length - daily.length : 0;

  const breakMin = num(f.breakMinutes);
  const riskClauses: RiskClause[] = CLAUSE_ITEMS.filter((c) => f.clauses[c.tag]).map((c) => ({
    clause_ref: '체크리스트',
    text: c.label,
    tags: [c.tag],
  }));

  return {
    contract_id: 'web-form',
    workplace: { name: '', employee_count_5plus: f.fivePlus === '' ? null : f.fivePlus === 'yes' },
    employee: { name: '', is_minor: f.minor === '' ? null : f.minor === 'yes' },
    period: {
      start_date: f.startDate || null,
      end_date: f.periodType === 'fixed' ? f.endDate || null : null,
      indefinite: f.periodType === '' ? null : f.periodType === 'indefinite',
      probation:
        f.probation === ''
          ? null
          : f.probation === 'no'
            ? { applied: false }
            : {
                applied: true,
                months: num(f.probationMonths),
                wage_rate_pct: num(f.probationRate),
              },
    },
    job: f.jobWritten ? { location: '계약서 기재', duty: '계약서 기재' } : {},
    work_time: {
      days_per_week: num(f.daysPerWeek),
      start: f.workStart || null,
      end: f.workEnd || null,
      variants: variants.length > 0 ? variants : null,
      breaks: breakMin != null ? [{ minutes: breakMin }] : null,
      daily_schedules: daily.length > 0 ? daily : null,
      ...(dropped > 0 ? { daily_schedules_dropped: dropped } : {}),
      night_work: f.nightWork === '' ? null : f.nightWork === 'yes',
    },
    wage: {
      monthly_total: num(f.monthlyTotal),
      ...(f.payType ? { pay_type: f.payType } : {}),
      items,
      payday: f.payday || null,
      payment_method: f.paymentMethod || null,
    },
    holidays_leave: {
      weekly_rest: f.weeklyRest === '' ? null : '계약서 기재',
      weekly_rest_day_specified: f.weeklyRest === '' ? null : f.weeklyRest === 'specified',
      annual_leave_clause: f.annualLeaveClause ? '계약서 기재' : null,
    },
    risk_clauses: riskClauses,
  };
}
