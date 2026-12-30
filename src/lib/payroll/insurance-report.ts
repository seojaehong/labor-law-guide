// 4대보험 취득·상실신고서(전자신고용 엑셀) 작성 — 4대사회보험 정보연계센터의 엑셀 일괄신고 양식 칸 순서를 따른다.
// 주민등록번호는 인사 대장(xlsx)에서 신고서(xlsx)로 파일끼리만 옮긴다 — 도구 인자·결과에는 싣지 않는다.
// 신고 코드·직종·주소정근로시간·기본 보수는 사업장 설정(site.reports)으로만 받는다(엔진에 사업장 값을 두지 않는다).
// 공단 제출은 하지 않는다 — 파일 작성까지.
import ExcelJS from 'exceljs';
import { extractXlsxRows, type ExtractedRow } from '../office/xlsx/extract';
import { fillXlsxTemplate, type FillCell } from '../office/xlsx/fill';
import { DEFAULT_LIMITS, type Limits } from '../office/limits';
import type { Warning } from '../office/types';
import type { SiteConfig } from './config';
import { matchHeaders } from './read';
import { addDaysIso, num, toIsoDate } from './values';
import { sumInsuredPay, type InsuredPayTotals, type PayLedger, type PayLedgerConfig } from './insured-pay';

export type InsuranceReportKind = 'acquisition' | 'loss';
export type RosterField = 'name' | 'rrn' | 'hireDate' | 'leaveDate' | 'pay' | 'insured' | 'nationality' | 'visa' | 'englishName';

/** 인사 대장(주민번호가 있는 시트) — 머리 이름 후보로 칸을 찾는다 */
export interface RosterConfig {
  sheet: string;
  headerRow: number;
  fields?: Partial<Record<RosterField, string[]>>;
  /** 퇴사일 칸 뜻 — 마지막 근무일(기본, 상실일=다음 날) 또는 퇴직일(=상실일) */
  leaveDateMeans?: 'lastWorkDay' | 'retirementDate';
}

export const DEFAULT_ROSTER_FIELDS: Record<RosterField, string[]> = {
  name: ['이름', '성명'],
  rrn: ['주민번호', '주민등록번호', '주민(외국인)등록번호', '외국인등록번호'],
  hireDate: ['입사일', '입사일자', '취득일'],
  leaveDate: ['퇴사일', '퇴사일자', '퇴직일', '마지막근무일'],
  pay: ['보수월액', '월급', '급여', '월급여'],
  insured: ['4대보험', '4대보험여부', '보험가입', '보험'],
  nationality: ['국적'],
  visa: ['체류자격'],
  englishName: ['영문성명', '영문이름'],
};

/** 보수총액(상실신고) — 이름별. 한 달치 급여파일로는 알 수 없어 따로 받는다 */
export interface PayTotals {
  thisYear?: number;
  thisYearMonths?: number;
  prevYear?: number;
  prevYearMonths?: number;
  /** 건강보험 칸만 따로(없으면 thisYear·prevYear) */
  healthThisYear?: number;
  healthPrevYear?: number;
}

export interface InsuranceReportOptions {
  kind: InsuranceReportKind;
  /** 귀속 달 YYYY-MM — 그달 입사자(취득) / 퇴사자(상실)를 고른다 */
  period: string;
  /** 이름을 주면 그 사람만(날짜가 그달이 아니면 경고) */
  names?: string[];
  site?: SiteConfig;
  /** 이름별 보수총액을 직접 줄 때 — 임금대장 합산보다 먼저 쓴다 */
  totals?: Record<string, PayTotals>;
  /** 상실신고: 월별 임금대장(귀속 달별). 주면 퇴사자마다 보수총액·근무개월수를 더해 채운다 */
  ledgers?: PayLedger[];
  ledgerConfig?: PayLedgerConfig;
  /** 양식 시트 이름(기본 「서식」) */
  sheet?: string;
  /** 첫 자료 행(기본 취득 3, 상실 2) */
  startRow?: number;
}

export interface ReportEntry {
  name: string;
  row: number;
  /** 취득일 또는 상실일(YYYY-MM-DD) */
  date: string;
  pay: number | null;
  pension: boolean;
  health: boolean;
  employment: boolean;
  notes: string[];
}

export type InsuranceReportResult =
  | { ok: true; kind: InsuranceReportKind; bytes: Uint8Array; entries: ReportEntry[]; skipped: { name: string; reason: string }[]; needs: string[]; warnings: Warning[]; payTotals?: { basis: string; byName: Record<string, InsuredPayTotals & { source: 'ledger' | 'given' }> } }
  | { ok: false; code: string; message: string; warnings: Warning[] };

// ── 양식 칸(정보연계센터 전자신고용 엑셀, 2026 확인본)
export const ACQ_HEADERS_GROUP: [string, string][] = [['A', '가입자정보'], ['G', '국민연금(소득월액상이사유는 국민연금 소속 직원이 접수하는 경우에만 입력합니다.)'], ['N', '건강보험'], ['U', '고용보험'], ['AC', '산재보험'], ['AK', '비고']];
export const ACQ_HEADERS = [
  '*주민등록번호', '*성명', '*대표자여부', '영문성명(외국인)', '국적', '체류자격', '*소득월액', '*자격취득일', '*취득월납부여부', '*자격취득부호', '특수직종부호',
  '소득월액상이사유(1.국외근로수당 , 2.사후정산)', '직역연금구분(1.직역연금가입자, 2.직역연금수급권자, 0.없음)', '*피부양자신청', '*보수월액', '*자격취득일', '*자격취득부호', '보험료/감면부호',
  '공무원/교직원(회계명)', '공무원/교직원(직종명)', '*월평균보수', '*자격취득일', '*직종부호', '*주소정근로시간', '보험료부과구분(부호)', '보험료부과구분(사유)', '*계약직여부', '계약종료년월',
  '*월평균보수', '*자격취득일', '직종부호', '주소정근로시간', '보험료부과구분(부호)', '보험료부과구분(사유)', '계약직여부', '계약종료년월', '오류메세지', '경고메세지',
];
export const LOSS_HEADERS = [
  '성명', '주민(외국인)등록번호국내거소신고번호', '전화(지역번호)', '전화(국번)', '전화(뒷번호)', '국민연금상실일', '국민연금상실부호', '국민연금초일취득당월상실자납부여부',
  '건강보험상실일', '건강보험상실부호', '건강보험당해년도보수총액', '건강보험당해년도근무개월수', '건강보험전년도보수총액', '건강보험전년도근무개월수', '고용보험상실연월일',
  '고용보험상실사유구분코드', '고용보험구체적사유', '고용보험해당연도보수총액', '고용보험전년도보수총액', '산재보험상실연월일', '산재보험해당연도보수총액', '산재보험전년도보수총액',
];
const ACQ = { rrn: 'A', name: 'B', rep: 'C', englishName: 'D', nationality: 'E', visa: 'F', pPay: 'G', pDate: 'H', pPayAcq: 'I', pCode: 'J', hDependent: 'N', hPay: 'O', hDate: 'P', hCode: 'Q', ePay: 'U', eDate: 'V', eJob: 'W', eHours: 'X', eContract: 'AA', iPay: 'AC', iDate: 'AD', iJob: 'AE', iHours: 'AF', iContract: 'AI' } as const;
const LOSS = { name: 'A', rrn: 'B', pDate: 'F', pCode: 'G', pFirst: 'H', hDate: 'I', hCode: 'J', hThis: 'K', hThisM: 'L', hPrev: 'M', hPrevM: 'N', eDate: 'O', eCode: 'P', eDetail: 'Q', eThis: 'R', ePrev: 'S', iDate: 'T', iThis: 'U', iPrev: 'V' } as const;
/** 글자로 둘 칸(앞 0·13자리가 숫자로 바뀌지 않게) */
const ACQ_TEXT = new Set<string>([ACQ.rrn, ACQ.pDate, ACQ.hDate, ACQ.eDate, ACQ.iDate, ACQ.pCode, ACQ.hCode, ACQ.eJob, ACQ.iJob]);
const LOSS_TEXT = new Set<string>([LOSS.rrn, LOSS.pDate, LOSS.pCode, LOSS.hDate, LOSS.hCode, LOSS.eDate, LOSS.eCode, LOSS.iDate]);

/** 주민·외국인등록번호 → 숫자 13자리(아니면 null) */
export function normRrn(v: unknown): string | null {
  const s = String(v ?? '').replace(/[\s-]/g, '');
  return /^\d{13}$/.test(s) ? s : null;
}
/** 생년월일(YYYY-MM-DD)과 외국인 여부 — 7번째 자리로 세기를 가린다 */
export function birthOf(rrn: string): { birth: string; foreign: boolean } | null {
  const g = Number(rrn[6]);
  const century = g === 9 || g === 0 ? 1800 : g === 1 || g === 2 || g === 5 || g === 6 ? 1900 : 2000;
  const y = century + Number(rrn.slice(0, 2));
  const birth = `${y}-${rrn.slice(2, 4)}-${rrn.slice(4, 6)}`;
  const t = Date.parse(`${birth}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== birth) return null;
  return { birth, foreign: g >= 5 && g <= 8 };
}
/** 만 나이(그날 기준) */
export function ageOn(birth: string, date: string): number {
  const [by, bm, bd] = birth.split('-').map(Number);
  const [y, m, d] = date.split('-').map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}
const ymd = (iso: string) => iso.replaceAll('-', '');
const inPeriod = (iso: string | null, period: string) => !!iso && iso.startsWith(`${period}-`);
/** 4대보험 칸 → 가입 여부(모르면 null) */
function insuredOf(v: unknown): boolean | null {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  if (/^(무|x|n|no|미가입|비가입|f|프리랜서|사업소득|3\.3%?)$/.test(s)) return false;
  if (/^(유|o|y|yes|가입|4대)$/.test(s)) return true;
  return null;
}

interface Person {
  row: number;
  name: string;
  rrn: string | null;
  hireDate: string | null;
  leaveDate: string | null;
  pay: number | null;
  insured: boolean | null;
  nationality: string;
  visa: string;
  englishName: string;
}

async function readRoster(bytes: Uint8Array, cfg: RosterConfig, limits: Limits, warnings: Warning[]): Promise<{ people: Person[] } | { fail: { code: string; message: string } }> {
  const r = await extractXlsxRows(bytes, { sheet: cfg.sheet, headerRow: cfg.headerRow, maxRows: 100_000 }, limits);
  if (!r.ok) return { fail: { code: r.code ?? 'INVALID_ARGS', message: `인사 대장(${cfg.sheet}): ${r.reason}` } };
  const fields = { ...DEFAULT_ROSTER_FIELDS, ...(cfg.fields ?? {}) } as Record<RosterField, string[]>;
  const { matched } = matchHeaders(r.headers, fields);
  for (const need of ['name', 'rrn'] as const)
    if (!matched[need]) return { fail: { code: 'INVALID_ARGS', message: `인사 대장(${cfg.sheet}): ${need === 'name' ? '이름' : '주민등록번호'} 머리를 찾지 못했습니다(후보 ${fields[need].join('·')}).` } };
  const people: Person[] = [];
  for (const row of r.rows as ExtractedRow[]) {
    const get = (f: RosterField) => (matched[f] ? (row.cells[matched[f]]?.raw ?? null) : null);
    const name = String(get('name') ?? '').trim();
    if (!name) continue;
    people.push({
      row: row.rowNumber, name, rrn: normRrn(get('rrn')), hireDate: toIsoDate(get('hireDate')), leaveDate: toIsoDate(get('leaveDate')),
      pay: num(get('pay')), insured: matched.insured ? insuredOf(get('insured')) : true,
      nationality: String(get('nationality') ?? '').trim(), visa: String(get('visa') ?? '').trim(), englishName: String(get('englishName') ?? '').trim(),
    });
  }
  if (!matched.hireDate) warnings.push({ code: 'FIELD_NOT_FOUND', message: `인사 대장(${cfg.sheet}): 입사일 머리를 찾지 못했습니다.` });
  if (!matched.leaveDate) warnings.push({ code: 'FIELD_NOT_FOUND', message: `인사 대장(${cfg.sheet}): 퇴사일 머리를 찾지 못했습니다.` });
  return { people };
}

/** 인사 대장에서 그달 입사자(취득)·퇴사자(상실)를 골라 전자신고용 엑셀을 만든다 */
export async function makeInsuranceReport(
  roster: Uint8Array,
  template: Uint8Array | null,
  cfg: RosterConfig,
  opts: InsuranceReportOptions,
  limits: Limits = DEFAULT_LIMITS,
): Promise<InsuranceReportResult> {
  const warnings: Warning[] = [];
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(opts.period)) return { ok: false, code: 'INVALID_ARGS', message: 'period 는 YYYY-MM 이어야 합니다.', warnings };
  const got = await readRoster(roster, cfg, limits, warnings);
  if ('fail' in got) return { ok: false, code: got.fail.code, message: got.fail.message, warnings };
  const rep = opts.site?.reports ?? {};
  const acq = opts.kind === 'acquisition';
  const wanted = opts.names?.length ? new Set(opts.names.map((n) => n.trim())) : null;
  const picked = got.people.filter((p) => (wanted ? wanted.has(p.name) : inPeriod(acq ? p.hireDate : p.leaveDate, opts.period)));
  // 이름 선택·수동 총액·월별 합산 모두 이름 키를 사용한다.
  // 퇴사 대상 밖의 동명이인까지 확인해야 다른 사람의 보수를 가져오지 않는다.
  const nameCounts = new Map<string, number>();
  for (const p of got.people) nameCounts.set(p.name, (nameCounts.get(p.name) ?? 0) + 1);
  if (picked.some(p => (nameCounts.get(p.name) ?? 0) > 1)) {
    return { ok: false, code: 'AMBIGUOUS_PERSON', message: '인사 대장에 동명이인이 있습니다. 이름 기준 선택·보수 합산을 중단했습니다. 이름을 바꾸거나 같은 합계를 두 사람에게 쓰지 말고, 인사·임금대장에서 각 사람을 별도로 확인하여 신고서에 직접 작성해 주세요.', warnings };
  }
  if (!acq && opts.ledgers?.length && Object.entries(opts.site?.aliasMap ?? {}).some(([from, to]) =>
    from !== to && nameCounts.has(from) && picked.some(p => p.name === to))) {
    return { ok: false, code: 'AMBIGUOUS_PERSON', message: '별칭이 인사 대장의 다른 대상자 이름과 충돌합니다. 별칭 설정을 확인해 주세요.', warnings };
  }
  const manualTotal = (name: string) => opts.totals && Object.hasOwn(opts.totals, name) ? opts.totals[name] : undefined;
  if (wanted) for (const n of wanted) if (!got.people.some((p) => p.name === n)) warnings.push({ code: 'NAME_NOT_FOUND', message: `${n}: 인사 대장에 없습니다.` });

  const needs: string[] = [];
  const skipped: { name: string; reason: string }[] = [];
  const entries: ReportEntry[] = [];
  const cells: { col: string; value: string | number | null }[][] = [];
  const missingCfg = new Set<string>();
  const lossOf = (leaveDate: string) => ((cfg.leaveDateMeans ?? 'lastWorkDay') === 'lastWorkDay' ? addDaysIso(leaveDate, 1) : leaveDate);
  let ledgerTotals: Record<string, InsuredPayTotals> = Object.create(null);
  let payTotals: { basis: string; byName: Record<string, InsuredPayTotals & { source: 'ledger' | 'given' }> } | undefined;
  if (!acq && opts.ledgers?.length) {
    if (!opts.ledgerConfig) return { ok: false, code: 'INVALID_ARGS', message: '임금대장(ledgers)을 주면 ledgerConfig(sheet·headerRow)도 있어야 합니다.', warnings };
    const people = picked.filter((p) => p.leaveDate && !manualTotal(p.name)).map((p) => ({ name: p.name, hireDate: p.hireDate, lossDate: lossOf(p.leaveDate!) }));
    const s = await sumInsuredPay(opts.ledgers, opts.ledgerConfig, people, { aliasMap: opts.site?.aliasMap }, limits);
    warnings.push(...s.warnings);
    // 이름 중복·별칭 충돌/누락금액은 수동 확인 전 파일을 생성하지 않는다.
    // 단순 미제공 월과 달리 원본 행은 있으나 귀속 또는 금액이 불확실한 상태.
    if (s.hasAmbiguousRows) {
      return { ok: false, code: 'AMBIGUOUS_LEDGER', message: '임금대장에 이름 중복 또는 지급 합계 누락이 있어 보수총액을 확정하지 못했습니다. 대장을 정리한 뒤 다시 실행해 주세요.', warnings };
    }
    ledgerTotals = s.totals;
    payTotals = { basis: s.basis, byName: Object.create(null) };
    for (const [n, t] of Object.entries(s.totals)) payTotals.byName[n] = { ...t, source: 'ledger' };
  }
  const cfgVal = (k: keyof NonNullable<SiteConfig['reports']>, label: string) => {
    const v = rep[k];
    if (v === undefined || v === null || v === '') missingCfg.add(label);
    return v === undefined || v === null ? '' : String(v);
  };

  for (const p of picked) {
    if (!p.rrn) { skipped.push({ name: p.name, reason: '주민(외국인)등록번호가 13자리가 아닙니다 — 대장을 확인해 주세요.' }); continue; }
    if (p.insured === false) { skipped.push({ name: p.name, reason: '대장의 4대보험 칸이 미가입입니다.' }); continue; }
    const b = birthOf(p.rrn);
    const notes: string[] = [];
    if (!b) notes.push('주민번호 앞 7자리로 생년월일을 읽지 못해 나이 판정을 건너뛰었습니다.');
    if (p.insured === null) notes.push('대장의 4대보험 칸이 비었거나 읽지 못해 가입으로 보았습니다.');
    if (b?.foreign) notes.push('외국인 — 국적·체류자격을 채우고, 고용보험은 체류자격에 따라 임의가입(동의서)인지 확인해 주세요.');

    if (acq) {
      if (!p.hireDate) { skipped.push({ name: p.name, reason: '입사일을 읽지 못했습니다.' }); continue; }
      if (wanted && !inPeriod(p.hireDate, opts.period)) notes.push(`입사일(${p.hireDate})이 ${opts.period} 이 아닙니다.`);
      const age = b ? ageOn(b.birth, p.hireDate) : null;
      // 국민연금 사업장가입자는 60세 미만(국민연금법 제8조) — 60세 이상 입사자는 연금 칸을 비운다
      const pension = age === null || age < 60;
      if (!pension) notes.push(`입사일 기준 만 ${age}세 — 국민연금 취득 칸을 비웠습니다.`);
      if (age !== null && age < 18) notes.push(`입사일 기준 만 ${age}세 — 18세 미만 국민연금 가입 여부를 확인해 주세요.`);
      if (age !== null && age >= 65) notes.push(`입사일 기준 만 ${age}세 — 65세 이후 새로 고용된 경우는 실업급여·육아휴직 급여 등 적용 제외입니다(고용보험법 제10조제3항, 65세 전부터 피보험자격을 유지하다 계속 고용되면 해당하지 않음). 고용보험 부과구분을 확인해 주세요.`);
      let pay = p.pay !== null ? Math.round(p.pay) : null;
      if (pay === null && rep.defaultMonthlyPay) { pay = Math.round(rep.defaultMonthlyPay); notes.push('대장에 보수가 없어 사업장 기본 보수월액을 넣었습니다.'); }
      if (pay === null) needs.push(`${p.name}: 보수월액을 대장에서 읽지 못했습니다(사업장 기본 보수월액도 없음).`);
      const d = ymd(p.hireDate);
      const firstDay = p.hireDate.endsWith('-01');
      const row: { col: string; value: string | number | null }[] = [
        { col: ACQ.rrn, value: p.rrn }, { col: ACQ.name, value: p.name }, { col: ACQ.rep, value: 'N' },
        { col: ACQ.hDependent, value: cfgVal('healthDependent', '건강보험 피부양자신청(healthDependent)') },
        { col: ACQ.hPay, value: pay }, { col: ACQ.hDate, value: d }, { col: ACQ.hCode, value: cfgVal('healthAcqCode', '건강보험 자격취득부호(healthAcqCode)') },
        { col: ACQ.ePay, value: pay }, { col: ACQ.eDate, value: d }, { col: ACQ.eJob, value: cfgVal('jobCode', '직종부호(jobCode)') },
        { col: ACQ.eHours, value: cfgVal('standardHours', '주소정근로시간(standardHours)') }, { col: ACQ.eContract, value: cfgVal('contractType', '계약직여부(contractType)') },
        { col: ACQ.iPay, value: pay }, { col: ACQ.iDate, value: d }, { col: ACQ.iJob, value: rep.jobCode ?? '' }, { col: ACQ.iHours, value: rep.standardHours ?? '' }, { col: ACQ.iContract, value: rep.contractType ?? '' },
      ];
      if (b?.foreign) row.push({ col: ACQ.englishName, value: p.englishName }, { col: ACQ.nationality, value: p.nationality }, { col: ACQ.visa, value: p.visa });
      if (pension) {
        // 1일 입사면 그달부터 부과(납부 1), 아니면 사업장 설정(취득월 납부 희망 여부)
        row.push({ col: ACQ.pPay, value: pay }, { col: ACQ.pDate, value: d }, { col: ACQ.pCode, value: cfgVal('pensionAcqCode', '국민연금 자격취득부호(pensionAcqCode)') },
          { col: ACQ.pPayAcq, value: firstDay ? '1' : cfgVal('pensionPayAcqMonth', '국민연금 취득월 납부여부(pensionPayAcqMonth)') });
      }
      cells.push(row);
      entries.push({ name: p.name, row: 0, date: p.hireDate, pay, pension, health: true, employment: true, notes });
    } else {
      if (!p.leaveDate) { skipped.push({ name: p.name, reason: '퇴사일을 읽지 못했습니다.' }); continue; }
      if (wanted && !inPeriod(p.leaveDate, opts.period)) notes.push(`퇴사일(${p.leaveDate})이 ${opts.period} 이 아닙니다.`);
      const lossDate = lossOf(p.leaveDate);
      const hiredAge = b && p.hireDate ? ageOn(b.birth, p.hireDate) : null;
      const lossAge = b ? ageOn(b.birth, lossDate) : null;
      // 60세 이상에 입사했으면 연금 취득이 없었고, 재직 중 60세가 되면 그때 이미 상실했다
      const pension = !(hiredAge !== null && hiredAge >= 60) && !(lossAge !== null && lossAge > 60);
      if (!pension) notes.push('국민연금은 60세 도달·60세 이후 입사로 취득이 없거나 이미 상실했다고 보아 연금 칸을 비웠습니다.');
      if (lossAge === 60) notes.push('상실일 즈음 만 60세 — 국민연금 60세 도달 상실과 겹치는지 확인해 주세요.');
      const given = manualTotal(p.name);
      const fromLedger = ledgerTotals[p.name];
      const t: PayTotals | undefined = given ?? fromLedger;
      if (given && payTotals) payTotals.byName[p.name] = { ...given, months: [], missingPeriods: [], source: 'given' };
      if (!t || t.thisYear === undefined) needs.push(`${p.name}: 해당연도 보수총액(건강·고용·산재)이 없어 칸을 비웠습니다 — ${fromLedger?.missingPeriods.length ? `임금대장 또는 대상자 행이 확인되지 않은 달(${fromLedger.missingPeriods.join(', ')})을 확인해 주세요.` : '임금대장(ledgers) 또는 합계(totals)를 주세요.'}`);
      if (fromLedger && !given && fromLedger.thisYear !== undefined && !fromLedger.months.some((m) => m.period.startsWith(lossDate.slice(0, 4)))) notes.push('해당연도 임금대장에 이 사람 줄이 없어 보수총액이 0입니다 — 이름(별칭)을 확인해 주세요.');
      if (fromLedger && !given && fromLedger.thisYearMonths === 0) notes.push('건강보험 부과 달이 없어(1일이 아닌 입사 후 같은 달 퇴사 등) 건강보험 근무개월수가 0입니다.');
      if (t && t.thisYear !== undefined && t.thisYearMonths === undefined) needs.push(`${p.name}: 건강보험 해당연도 근무개월수가 없습니다.`);
      const d = ymd(lossDate);
      const sameMonthFirst = !!p.hireDate && p.hireDate.endsWith('-01') && p.hireDate.slice(0, 7) === lossDate.slice(0, 7);
      if (sameMonthFirst) notes.push('초일 취득·당월 상실 — 국민연금 납부여부(1 희망·2 미희망)를 정해 넣어 주세요.');
      const prevApplies = !!p.hireDate && p.hireDate.slice(0, 4) < lossDate.slice(0, 4);
      if (prevApplies && (!t || t.prevYear === undefined)) needs.push(`${p.name}: 전년도 보수총액이 없습니다(전년도 정산 전이면 넣어야 합니다).`);
      const row: { col: string; value: string | number | null }[] = [
        { col: LOSS.name, value: p.name }, { col: LOSS.rrn, value: p.rrn },
        { col: LOSS.hDate, value: d }, { col: LOSS.hCode, value: cfgVal('healthLossCode', '건강보험 상실부호(healthLossCode)') },
        { col: LOSS.hThis, value: t?.healthThisYear ?? t?.thisYear ?? null }, { col: LOSS.hThisM, value: t?.thisYearMonths ?? null }, { col: LOSS.hPrev, value: t?.healthPrevYear ?? t?.prevYear ?? null }, { col: LOSS.hPrevM, value: t?.prevYearMonths ?? null },
        { col: LOSS.eDate, value: d }, { col: LOSS.eCode, value: cfgVal('lossReasonCode', '고용보험 상실사유구분코드(lossReasonCode)') }, { col: LOSS.eDetail, value: rep.lossReasonText ?? '' },
        { col: LOSS.eThis, value: t?.thisYear ?? null }, { col: LOSS.ePrev, value: t?.prevYear ?? null },
        { col: LOSS.iDate, value: d }, { col: LOSS.iThis, value: t?.thisYear ?? null }, { col: LOSS.iPrev, value: t?.prevYear ?? null },
      ];
      if (pension) row.push({ col: LOSS.pDate, value: d }, { col: LOSS.pCode, value: cfgVal('pensionLossCode', '국민연금 상실부호(pensionLossCode)') });
      cells.push(row);
      entries.push({ name: p.name, row: 0, date: lossDate, pay: t?.thisYear ?? null, pension, health: true, employment: true, notes });
    }
  }
  if (missingCfg.size) needs.push(`사업장 설정(site.reports)에 없어 비운 칸 — ${[...missingCfg].join(', ')}. 공단 코드표에서 골라 넣어 주세요.`);
  if (!entries.length) warnings.push({ code: 'NO_ENTRIES', message: `${opts.period} ${acq ? '입사자' : '퇴사자'}가 없습니다.` });

  const sheet = opts.sheet ?? '서식';
  const start = opts.startRow ?? (acq ? 3 : 2);
  entries.forEach((e, i) => (e.row = start + i));
  const textCols = acq ? ACQ_TEXT : LOSS_TEXT;
  let bytes: Uint8Array;
  if (template) {
    const fill: FillCell[] = cells.flatMap((row, i) => row.filter((c) => c.value !== null && c.value !== '').map((c) => ({ sheet, cell: `${c.col}${start + i}`, value: c.value })));
    const r = await fillXlsxTemplate(template, { cells: fill }, limits);
    if (!r.ok || !r.bytes) return { ok: false, code: r.code ?? 'FILL_FAILED', message: r.reason ?? '양식에 쓰지 못했습니다.', warnings };
    for (const w of r.warnings) warnings.push({ code: 'FILL_NOTICE', message: w });
    bytes = r.bytes;
  } else {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(sheet);
    if (acq) {
      for (const [col, label] of ACQ_HEADERS_GROUP) ws.getCell(`${col}1`).value = label;
      ACQ_HEADERS.forEach((h, i) => (ws.getRow(2).getCell(i + 1).value = h));
    } else LOSS_HEADERS.forEach((h, i) => (ws.getRow(1).getCell(i + 1).value = h));
    cells.forEach((row, i) => {
      for (const c of row) {
        if (c.value === null || c.value === '') continue;
        const cell = ws.getCell(`${c.col}${start + i}`);
        cell.value = c.value;
        if (textCols.has(c.col)) cell.numFmt = '@';
      }
    });
    bytes = new Uint8Array(await wb.xlsx.writeBuffer());
  }
  warnings.push({ code: 'NOT_SUBMITTED', message: '신고서 파일만 만들었습니다. 공단 제출(EDI·정보연계센터)은 하지 않았습니다 — 내용을 확인한 뒤 직접 접수해 주세요.' });
  return { ok: true, kind: opts.kind, bytes, entries, skipped, needs, warnings, ...(payTotals ? { payTotals } : {}) };
}
