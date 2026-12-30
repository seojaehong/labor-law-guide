// 월 급여자료 이관 설정 — 원본 시트(머리 이름으로 찾는 열) → 대상 시트(열 문자). 회사·매장 이름이나 실제 값은 넣지 않는다.
// 세 갈래(employees 정규직 근태표 · partTime 아르바이트 · daily 일용직)는 각각 빼도 된다. 시트 이름·열 구성은 전부 설정으로 바꾼다.
// fs·네트워크 없음.

/** 갈래 — 이관 규칙이 다르다 */
export type PayrollSection = 'employees' | 'partTime' | 'daily';
export const PAYROLL_SECTIONS: readonly PayrollSection[] = ['employees', 'partTime', 'daily'];

/** 계산해서 채우는 칸(원본에 없어도 된다) */
export const COMPUTED_FIELDS: Record<PayrollSection, readonly string[]> = {
  employees: [],
  partTime: ['hours', 'workDays', 'pay', 'incomeTax', 'localTax', 'net'],
  daily: ['workDays', 'lastWorkDay'],
};

/** 날짜로 읽는 칸 */
export const DATE_FIELDS = ['hireDate', 'leaveDate'] as const;

export interface SourceSheet {
  /** 원본 시트 이름 */
  sheet: string;
  /** 머리행 번호(1부터). 자료는 그 아래부터 */
  headerRow: number;
  /**
   * 칸 이름 → 원본 머리 글자 후보(앞뒤·사이 띄어쓰기는 무시하고 같으면 맞는다). 처음 맞는 머리를 쓴다.
   * 날짜 열(1~31)은 따로 찾으므로 여기 넣지 않는다 — 머리가 1~31 정수(「1일」도)인 열을 날짜 열로 본다.
   */
  fields: Record<string, string[]>;
  /** 이름 칸이 이 글자면 합계 행 — 자료에서 빼고 지급액 대조에 쓴다 */
  totalLabels?: string[];
}

export interface TargetSheet {
  /** 대상 시트 이름 */
  sheet: string;
  /** 첫 자료 행 번호(1부터) */
  startRow: number;
  /** 칸 이름 → 열 문자(예 { name: 'B' }) */
  columns: Record<string, string>;
  /** 1일 칸 열 문자 — 있으면 1~31일 값을 이 열부터 오른쪽으로 31칸에 쓴다 */
  dayStart?: string;
  /**
   * 남는 행 비우기 — 이번 자료 끝 다음 행부터 이 행까지 위 열들을 비운다(지난달 자료 지우기).
   * 비우면 대상 시트에서 그 열들에 값이 있는 마지막 행까지 비운다(합계 행 등 수식 칸은 건드리지 않는다).
   */
  clearToRow?: number;
}

export interface SectionConfig {
  source: SourceSheet;
  target: TargetSheet;
}

/**
 * 사업장 설정 — 원본 급여자동화의 config/{사업장}.yaml 과 같은 자리. 회사 정보는 여기에만 두고 엔진에는 넣지 않는다.
 * 도구는 이 값을 읽기만 한다(alias_map 으로 이름 맞추기). 신고 코드는 취득·상실신고서 흐름을 붙일 때 쓴다.
 */
export interface SiteConfig {
  company?: string;
  location?: string;
  /** 엑셀 파일명 접두어 */
  filePrefix?: string;
  /** 근태 이름 → 임금대장 이름 */
  aliasMap?: Record<string, string>;
  /** 4대보험 취득·상실신고 값 — 사업장마다 다르므로 엔진에 기본값을 두지 않는다(공단 코드표에서 골라 넣는다) */
  reports?: {
    /** 고용·산재 직종부호(D108) */
    jobCode?: string;
    /** 주소정근로시간 */
    standardHours?: string;
    /** 계약직여부 1=예, 2=아니오 */
    contractType?: string;
    /** 보수월액을 대장에서 못 읽을 때 쓸 값 */
    defaultMonthlyPay?: number;
    /** 고용보험 상실사유구분코드(D114) */
    lossReasonCode?: string;
    /** 고용보험 구체적 사유(코드+글) */
    lossReasonText?: string;
    /** 국민연금 자격취득부호(A101) */
    pensionAcqCode?: string;
    /** 건강보험 자격취득부호(B101) */
    healthAcqCode?: string;
    /** 국민연금 취득월 납부 희망 1 / 미희망 2 — 1일 입사가 아닐 때 */
    pensionPayAcqMonth?: string;
    /** 건강보험 피부양자 신청 Y/N */
    healthDependent?: string;
    /** 국민연금 상실부호(A102) */
    pensionLossCode?: string;
    /** 건강보험 상실부호(B112) */
    healthLossCode?: string;
  };
}

export interface PayrollConfig {
  /** 사업장 설정(회사·지점·이름 매핑·신고 기본값) */
  site?: SiteConfig;
  /** 귀속 달 YYYY-MM — 일용직 마지막 근무일 날짜·중도퇴사 판정에 쓴다 */
  period?: string;
  employees?: SectionConfig;
  partTime?: SectionConfig & {
    /** 한 사람이 원본에서 몇 행인가(기본 2 — 주말·평일 시급). 다르면 경고만 */
    rowsPerPerson?: number;
    /**
     * 소득세율 — 소득세 = ROUNDDOWN(지급액 × 세율, -1). 기본값 없음.
     * 3%(지방소득세 포함 3.3%)는 사업소득 원천징수 모양이다. 근로자(일용근로소득)로 보면 계산식이 달라
     * 사업장마다 정해야 하므로, 소득세·지방세·실지급 칸을 쓰는데 비어 있으면 설정 오류로 멈춘다.
     */
    incomeTaxRate?: number;
    /** 지방소득세율(기본 0.1) — 지방소득세 = ROUNDDOWN(소득세 × 세율, -1) */
    localTaxRate?: number;
  };
  daily?: SectionConfig;
  /** 근태 글자 중 빨간 글씨로 표시할 것(기본 공휴·반차) */
  redMarks?: string[];
  /** 퇴사일 칸의 뜻 — lastWorkDay(기본, 마지막 근무일) / retirementDate(퇴직일 = 마지막 근무일 다음 날) */
  leaveDateMeans?: 'lastWorkDay' | 'retirementDate';
  /** 중도퇴사 행 강조 색(ARGB 16진 8자리, 기본 FFFFFF00 노랑) */
  highlightArgb?: string;
}

export const DEFAULT_RED_MARKS = ['공휴', '반차'];
export const DEFAULT_TOTAL_LABELS = ['합계', '총계', '계', '소계'];

/**
 * 기본틀 — 흔한 머리 글자로 짠 예시. 실제 파일에 맞게 시트 이름·머리 후보·열 문자를 바꿔 쓴다.
 * 주민번호 칸은 기본틀에 없다(도구가 주민등록번호 모양 값을 쓰지 않는다).
 */
export const DEFAULT_PAYROLL_CONFIG: PayrollConfig = {
  employees: {
    source: {
      sheet: '정규직',
      headerRow: 1,
      fields: {
        no: ['번호', 'No', '순번'],
        name: ['이름', '성명'],
        part: ['파트', '부서', '직무'],
        hireDate: ['입사일', '입사일자'],
        leaveDate: ['퇴사일', '퇴사일자'],
        pay: ['급여', '월급', '지급액', '총급여'],
        note: ['비고'],
        workDays: ['근무일수', '근무일'],
        offDays: ['휴무일수', '휴무일'],
        remark: ['특이사항'],
        phone: ['연락처', '전화번호'],
        account: ['계좌', '계좌번호'],
      },
      totalLabels: DEFAULT_TOTAL_LABELS,
    },
    target: {
      sheet: '직원',
      startRow: 2,
      columns: { no: 'A', name: 'B', part: 'C', hireDate: 'D', leaveDate: 'E', pay: 'F', note: 'G', workDays: 'AM', offDays: 'AN', remark: 'AO', phone: 'AP', account: 'AQ' },
      dayStart: 'H',
    },
  },
  partTime: {
    source: {
      sheet: '아르바이트',
      headerRow: 1,
      fields: {
        name: ['이름', '성명'],
        hourly: ['시급'],
        hours: ['근무시간', '총시간', '시간'],
        pay: ['지급액', '급여', '총급여'],
        phone: ['연락처', '전화번호'],
        account: ['계좌', '계좌번호'],
      },
      totalLabels: DEFAULT_TOTAL_LABELS,
    },
    target: {
      sheet: '파트타임신고',
      startRow: 2,
      columns: { name: 'A', hours: 'B', workDays: 'C', pay: 'D', incomeTax: 'E', localTax: 'F', net: 'G', phone: 'H', account: 'I' },
    },
    rowsPerPerson: 2,
  },
  daily: {
    source: {
      sheet: '일용직',
      headerRow: 1,
      fields: {
        name: ['이름', '성명'],
        dailyWage: ['일당', '일급'],
        pay: ['지급액', '급여', '총급여'],
        phone: ['연락처', '전화번호'],
        account: ['계좌', '계좌번호'],
      },
      totalLabels: DEFAULT_TOTAL_LABELS,
    },
    target: {
      sheet: '일용직',
      startRow: 2,
      columns: { name: 'A', dailyWage: 'B', workDays: 'C', lastWorkDay: 'D', pay: 'E', phone: 'F', account: 'G' },
      dayStart: 'H',
    },
  },
};

const COL_RE = /^[A-Z]{1,3}$/;
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const ARGB_RE = /^[0-9A-Fa-f]{8}$/;

/** 설정 검사 — 틀린 곳을 전부 모은다(빈 배열이면 통과) */
export function configErrors(c: PayrollConfig): string[] {
  const e: string[] = [];
  if (!c || typeof c !== 'object') return ['config 가 객체가 아닙니다.'];
  if (c.period !== undefined && !PERIOD_RE.test(c.period)) e.push(`period 는 YYYY-MM 이어야 합니다: ${c.period}`);
  if (c.highlightArgb !== undefined && !ARGB_RE.test(c.highlightArgb)) e.push('highlightArgb 는 16진 8자리(ARGB)여야 합니다.');
  const sections = PAYROLL_SECTIONS.filter((s) => c[s]);
  if (!sections.length) e.push('employees·partTime·daily 중 하나는 있어야 합니다.');
  for (const s of sections) {
    const sc = c[s]!;
    const at = (x: string) => `${s}.${x}`;
    if (!sc.source?.sheet) e.push(`${at('source.sheet')} 이 비었습니다.`);
    if (!Number.isInteger(sc.source?.headerRow) || sc.source.headerRow < 1) e.push(`${at('source.headerRow')} 는 1 이상 정수여야 합니다.`);
    if (!sc.source?.fields || typeof sc.source.fields !== 'object') e.push(`${at('source.fields')} 가 없습니다.`);
    else if (!sc.source.fields.name?.length) e.push(`${at('source.fields.name')} (이름 머리 후보)이 있어야 합니다.`);
    if (!sc.target?.sheet) e.push(`${at('target.sheet')} 이 비었습니다.`);
    if (!Number.isInteger(sc.target?.startRow) || sc.target.startRow < 1) e.push(`${at('target.startRow')} 는 1 이상 정수여야 합니다.`);
    const cols = sc.target?.columns ?? {};
    for (const [k, v] of Object.entries(cols)) if (!COL_RE.test(String(v))) e.push(`${at(`target.columns.${k}`)} 열 문자가 올바르지 않습니다: ${v}`);
    if (!Object.keys(cols).length) e.push(`${at('target.columns')} 가 비었습니다.`);
    if (sc.target?.dayStart !== undefined && !COL_RE.test(sc.target.dayStart)) e.push(`${at('target.dayStart')} 열 문자가 올바르지 않습니다.`);
    if (sc.target?.clearToRow !== undefined && (!Number.isInteger(sc.target.clearToRow) || sc.target.clearToRow < sc.target.startRow))
      e.push(`${at('target.clearToRow')} 는 startRow 이상 정수여야 합니다.`);
    // 같은 열에 두 칸이 쓰이면 뒤 칸이 앞 칸을 덮는다 — 시간·일수 칸 뒤바뀜 같은 사고를 미리 막는다
    const used = new Map<string, string>();
    for (const [k, v] of Object.entries(cols)) {
      if (used.has(v)) e.push(`${at('target.columns')}: ${used.get(v)}·${k} 가 같은 열 ${v} 를 씁니다.`);
      used.set(v, k);
    }
  }
  const p = c.partTime;
  if (p) {
    const taxCols = ['incomeTax', 'localTax', 'net'].filter((k) => p.target?.columns?.[k] !== undefined);
    if (p.incomeTaxRate === undefined && taxCols.length)
      e.push(
        `partTime.incomeTaxRate(아르바이트 소득세율)를 정해 주세요 — ${taxCols.join('·')} 칸을 채우려면 필요합니다. ` +
          '사업소득 원천징수(3.3%)로 볼지 사업장마다 확인한 뒤 적습니다(사업소득이면 0.03). 근로자(일용근로소득)로 보면 이 계산식이 맞지 않습니다.',
      );
    if (p.incomeTaxRate !== undefined && !(p.incomeTaxRate >= 0 && p.incomeTaxRate < 1)) e.push('partTime.incomeTaxRate 는 0 이상 1 미만이어야 합니다.');
    if (p.localTaxRate !== undefined && !(p.localTaxRate >= 0 && p.localTaxRate < 1)) e.push('partTime.localTaxRate 는 0 이상 1 미만이어야 합니다.');
    if (p.rowsPerPerson !== undefined && !(Number.isInteger(p.rowsPerPerson) && p.rowsPerPerson >= 1)) e.push('partTime.rowsPerPerson 는 1 이상 정수여야 합니다.');
  }
  if (c.daily && !c.period && c.daily.target.columns.lastWorkDay) e.push('daily 의 lastWorkDay 칸을 쓰려면 period(YYYY-MM)가 있어야 합니다.');
  return e;
}
