// 임금대장 한 장 점검(스펙 v2 STEP2·STEP3·STEP7, 백로그 16) — 바이트 입력, 파일을 바꾸지 않는다.
// 행마다 엔진(store.ts)으로 다시 계산해 엑셀 칸 값(캐시값)과 맞춰 보고, 다른 칸은 칸 주소로 돌려준다.
// 「엑셀이 권위다」 — 다르면 엑셀을 고치라는 뜻이 아니라 원인을 찾을 자리다(엔진 설정·근무형태·비고 해석·끝수).
// 행 참조 점검: 지정한 열의 수식이 자기 행이 아닌 행을 가리키면(행 삭제·삽입 뒤 흔한 사고) 고칠 수식을 제안한다.
import type ExcelJS from 'exceljs';
import { openXlsx } from '@/lib/office/xlsx/inspect';
import { DEFAULT_LIMITS, type Limits } from '@/lib/office/limits';
import { calcStorePay, type StorePayRow, type StoreRules, type WorkType } from './store';
import { parseRemarks } from './remarks';
import { daysInMonth, normHeader, num, toIsoDate } from './values';
import { unpaidDays } from './retiree';

/** 엔진이 계산해 대조하는 칸 */
export const LEDGER_CHECK_FIELDS = [
  'base', 'fixedOt', 'weekendOt', 'leave', 'extraAllowance', 'absence', 'payTotal',
  'nps', 'health', 'ltc', 'employment', 'incomeTax', 'localTax', 'advanceDeduction', 'deductionTotal', 'netPay',
] as const;
export type LedgerCheckField = (typeof LEDGER_CHECK_FIELDS)[number];

export interface LedgerColumns extends Partial<Record<LedgerCheckField, string>> {
  /** 이름 열(필수) */
  name: string;
  /** 계약 월급 열(필수) */
  monthlyWage: string;
  /** 근무형태 글자 열(없으면 비고에서 찾고, 그래도 없으면 defaultWorkType) */
  workType?: string;
  remarks?: string;
  absentDays?: string;
  hireDate?: string;
  leaveDate?: string;
  family?: string;
  children?: string;
  /** 신고한 기준소득월액 열 — 고지액이 없을 때 국민연금만 이 금액으로 계산한다 */
  insuredWage?: string;
  /**
   * 국민연금 공단 고지액 열. 비우면 nps 열 값을 고지액으로 읽는다 — 원본 대장은 국민연금 칸을 수식 없이 손으로 넣기 때문에
   * 그 칸은 엔진과 대조하지 않는다.
   */
  npsNotice?: string;
  /** 고용보험 제외 표시 열 — 「예·Y·제외·면제·○·1」 같은 글자가 있으면 고용보험을 0 으로 계산한다 */
  employmentExempt?: string;
}

export interface LedgerConfig {
  sheet: string;
  /** 첫 자료 행 */
  firstRow: number;
  /** 마지막 자료 행. 비우면 이름 칸이 합계 글자이거나 빈 행이 3번 이어질 때까지 */
  lastRow?: number;
  columns: LedgerColumns;
  /** 귀속 달 YYYY-MM */
  period: string;
  /** 기준일수 칸(예 O3) — 그 달 날수와 같은지 본다 */
  basisDaysCell?: string;
  /** 머리 칸(예 R1) — 「YYYY년 M월 지급내역」 인지 본다 */
  titleCell?: string;
  /** 머리 글 틀. {Y}·{M} 을 바꾼다. 기본 「{Y}년 {M}월 지급내역」 */
  titleTemplate?: string;
  defaultWorkType?: WorkType;
  /** 공제일 칸이 없을 때 입사일·퇴사일로 공제일을 셈한다(기본 true) */
  derivedAbsentDays?: boolean;
  /** 자기 행만 가리켜야 하는 수식 열들 */
  rowRefColumns?: string[];
  totalLabels?: string[];
  /** 퇴사일 칸이 마지막 근무일인가(기본) 퇴직일인가 */
  leaveDateMeans?: 'lastWorkDay' | 'retirementDate';
  /** 이 사람 수와 같아야 한다 */
  expectedHeadcount?: number;
  /** 계약서(급여내역)의 이름 → 월급. 임금대장 월급과 하나씩 맞춰 본다 */
  contractWages?: Record<string, number>;
}

export interface CellMismatch { field: string; cell: string; sheetValue: number | string | boolean | null; expected: number | string | null }
export interface RowRefFinding { cell: string; formula: string; wrongRows: number[]; suggested: string | null; note?: string }

export interface LedgerRowCheck {
  row: number;
  name: string;
  workType: WorkType;
  computed: StorePayRow | null;
  mismatches: CellMismatch[];
  notes: string[];
}

export interface LedgerCheck {
  sheet: string;
  period: string;
  rows: LedgerRowCheck[];
  headcount: number;
  checks: { item: string; ok: boolean; detail: string }[];
  rowRefs: RowRefFinding[];
  retirees: { row: number; name: string; hireDate: string | null; lastWorkDate: string }[];
  newHires: { row: number; name: string; hireDate: string }[];
}

export type LedgerResult = { ok: true; data: LedgerCheck; warnings: string[] } | { ok: false; code: string; message: string };

const COL = /^[A-Z]{1,3}$/;
const ADDR = /^[A-Z]{1,3}[1-9]\d*$/;

/** 칸 값 — 수식이면 캐시값 */
function cellValue(ws: ExcelJS.Worksheet, addr: string): string | number | boolean | null {
  const v = ws.getCell(addr).value as unknown;
  const flat = (x: unknown): string | number | boolean | null => {
    if (x === null || x === undefined) return null;
    if (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') return x;
    if (x instanceof Date) return Number.isNaN(x.getTime()) ? null : x.toISOString().slice(0, 10);
    const o = x as Record<string, unknown>;
    if ('formula' in o || 'sharedFormula' in o) return flat(o.result);
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join('');
    if (typeof o.text === 'string') return o.text;
    if (typeof o.error === 'string') return o.error;
    return null;
  };
  return flat(v);
}

function formulaOf(ws: ExcelJS.Worksheet, addr: string): { text: string; shared: boolean } | null {
  const c = ws.getCell(addr);
  const v = c.value as unknown as Record<string, unknown> | null;
  if (!v || typeof v !== 'object') return null;
  if (typeof v.formula === 'string') return { text: v.formula, shared: false };
  if (typeof v.sharedFormula === 'string') return { text: c.formula ?? '', shared: true };
  return null;
}

const isYes = (v: unknown): boolean => {
  if (v === true) return true;
  if (typeof v === 'number') return v === 1;
  return typeof v === 'string' && /^(예|y|yes|o|○|●|v|✓|제외|면제|비해당|미가입|true|1)$/i.test(v.trim());
};

// 분모 글자(206.5·249.6·310.5)를 먼저 본다 — 249.6 의 「6」이 주6일로 읽히지 않게
const WORK_TYPE_TEXT: [RegExp, WorkType][] = [[/206|하프|주\s*4/, 'fiveHalf'], [/249/, 'five'], [/310/, 'six'], [/6/, 'six'], [/5/, 'five']];
const workTypeOf = (s: string | number | boolean | null): WorkType | null => {
  if (s === null) return null;
  for (const [re, t] of WORK_TYPE_TEXT) if (re.test(String(s))) return t;
  return null;
};

/**
 * 수식 안의 「자기 행이어야 하는」 단일 칸 참조를 찾는다. 따옴표 글·다른 시트 참조·범위(A1:B9)·절대 행($5)은 보지 않는다.
 * 고칠 수식은 그 참조의 행 번호만 자기 행으로 바꾼 것.
 */
export function auditRowRefs(formula: string, ownRow: number): { wrongRows: number[]; suggested: string | null } {
  const wrong = new Set<number>();
  let out = '';
  // 따옴표 글은 그대로 둔다
  const parts = formula.split(/("(?:[^"]|"")*")/);
  for (const part of parts) {
    if (part.startsWith('"')) { out += part; continue; }
    out += part.replace(/((?:'[^']+'|[\p{L}\p{N}_.]+)!)?(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(:])/gu, (m, sheet: string | undefined, c$: string, col: string, r$: string, row: string, offset: number, whole: string) => {
      if (sheet || r$) return m;
      const before = whole.slice(0, offset);
      if (/[:\p{L}\p{N}_.]$/u.test(before)) return m; // 범위 끝(:B9)이나 이름의 일부
      const n = Number(row);
      if (n === ownRow) return m;
      wrong.add(n);
      return `${c$}${col}${ownRow}`;
    });
  }
  return { wrongRows: [...wrong], suggested: wrong.size ? out : null };
}

export async function checkLedger(bytes: Uint8Array, cfg: LedgerConfig, rules: StoreRules, limits: Limits = DEFAULT_LIMITS): Promise<LedgerResult> {
  const c = cfg.columns;
  for (const [k, v] of Object.entries(c)) if (v !== undefined && !COL.test(v)) return { ok: false, code: 'INVALID_ARGS', message: `열 문자가 올바르지 않습니다: ${k}=${v}` };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(cfg.period)) return { ok: false, code: 'INVALID_ARGS', message: `period 는 YYYY-MM 입니다: ${cfg.period}` };
  for (const a of [cfg.basisDaysCell, cfg.titleCell]) if (a !== undefined && !ADDR.test(a)) return { ok: false, code: 'INVALID_ARGS', message: `칸 주소가 올바르지 않습니다: ${a}` };
  if (!Number.isInteger(cfg.firstRow) || cfg.firstRow < 1) return { ok: false, code: 'INVALID_ARGS', message: 'firstRow 를 확인해 주세요' };

  const opened = await openXlsx(bytes, limits);
  if ('reason' in opened) return { ok: false, code: opened.code, message: opened.reason };
  const ws = opened.wb.getWorksheet(cfg.sheet);
  if (!ws) return { ok: false, code: 'INVALID_ARGS', message: `시트를 찾을 수 없습니다: ${cfg.sheet}` };

  const warnings: string[] = [];
  const checks: LedgerCheck['checks'] = [];
  const days = daysInMonth(cfg.period);
  const [Y, M] = cfg.period.split('-').map(Number);

  if (cfg.basisDaysCell) {
    const v = num(cellValue(ws, cfg.basisDaysCell) as never);
    checks.push({ item: '기준일수', ok: v === days, detail: `${cfg.basisDaysCell} = ${v ?? '(빈칸)'}, 그 달 날수 ${days}` });
  }
  if (cfg.titleCell) {
    const want = (cfg.titleTemplate ?? '{Y}년 {M}월 지급내역').replace('{Y}', String(Y)).replace('{M}', String(M));
    const got = cellValue(ws, cfg.titleCell);
    checks.push({ item: '머리', ok: normHeader(String(got ?? '')) === normHeader(want), detail: `${cfg.titleCell} = 「${got ?? ''}」, 기대 「${want}」` });
  }

  const totals = new Set((cfg.totalLabels ?? ['합계', '총계', '계', '소계']).map(normHeader));
  const last = cfg.lastRow ?? Math.min(ws.rowCount, cfg.firstRow + 2000);
  const rows: LedgerRowCheck[] = [];
  const rowRefs: RowRefFinding[] = [];
  const retirees: LedgerCheck['retirees'] = [];
  const newHires: LedgerCheck['newHires'] = [];
  const periodStart = `${cfg.period}-01`;
  const periodEnd = `${cfg.period}-${String(days).padStart(2, '0')}`;
  let blanks = 0;
  const seenNames = new Map<string, number>();

  for (let r = cfg.firstRow; r <= last; r++) {
    const nameRaw = cellValue(ws, `${c.name}${r}`);
    const name = nameRaw === null ? '' : String(nameRaw).trim();
    if (!name) {
      if (cfg.lastRow === undefined && ++blanks >= 3) break;
      continue;
    }
    blanks = 0;
    if (totals.has(normHeader(name))) {
      if (cfg.lastRow === undefined) break;
      continue;
    }
    if (seenNames.has(name)) warnings.push(`${name}: ${seenNames.get(name)}행과 ${r}행에 두 번 있습니다.`);
    seenNames.set(name, r);

    for (const col of cfg.rowRefColumns ?? []) {
      const f = formulaOf(ws, `${col}${r}`);
      if (!f) continue;
      if (/#REF!/i.test(f.text)) { rowRefs.push({ cell: `${col}${r}`, formula: f.text, wrongRows: [], suggested: null, note: '#REF! — 지워진 칸을 가리킵니다' }); continue; }
      const a = auditRowRefs(f.text, r);
      if (a.wrongRows.length) rowRefs.push({ cell: `${col}${r}`, formula: f.text, ...a, ...(f.shared ? { note: '공유 수식 — 엑셀에서 첫 칸을 고쳐 채우기 해야 합니다' } : {}) });
    }

    const notes: string[] = [];
    const remark = c.remarks ? cellValue(ws, `${c.remarks}${r}`) : null;
    const rp = parseRemarks(remark === null ? '' : String(remark));
    notes.push(...rp.questions);
    if (rp.unknown.length) notes.push(`비고에서 읽지 못한 글: ${rp.unknown.join(' / ')}`);
    const wt = rp.workType ?? (c.workType ? workTypeOf(cellValue(ws, `${c.workType}${r}`)) : null) ?? cfg.defaultWorkType ?? null;
    const wage = num(cellValue(ws, `${c.monthlyWage}${r}`) as never);
    const hire = c.hireDate ? toIsoDate(cellValue(ws, `${c.hireDate}${r}`) as never) : null;
    let leave = c.leaveDate ? toIsoDate(cellValue(ws, `${c.leaveDate}${r}`) as never) : null;
    if (leave && cfg.leaveDateMeans === 'retirementDate') leave = new Date(Date.parse(`${leave}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    if (c.leaveDate && cellValue(ws, `${c.leaveDate}${r}`) !== null && !leave) notes.push('퇴사일 칸을 날짜로 읽지 못했습니다.');
    if (leave && leave <= periodEnd) retirees.push({ row: r, name, hireDate: hire, lastWorkDate: leave });
    if (hire && hire >= periodStart && hire <= periodEnd) newHires.push({ row: r, name, hireDate: hire });

    if (!wt || wage === null) {
      rows.push({ row: r, name, workType: wt ?? 'five', computed: null, mismatches: [], notes: [...notes, !wt ? '근무형태를 알 수 없어 계산하지 않았습니다.' : '월급 칸이 비었거나 숫자가 아닙니다.'] });
      continue;
    }
    let absentDays = c.absentDays ? num(cellValue(ws, `${c.absentDays}${r}`) as never) ?? 0 : 0;
    if (!c.absentDays && cfg.derivedAbsentDays !== false) absentDays = unpaidDays(cfg.period, hire, leave);
    if (leave && leave < periodEnd && c.absentDays && absentDays === 0) notes.push('퇴사일이 있는데 공제일이 0입니다(스펙 v2 함정 — 퇴사일만 넣고 공제일을 빠뜨림).');
    const fam = c.family ? num(cellValue(ws, `${c.family}${r}`) as never) : null;
    const kids = c.children ? num(cellValue(ws, `${c.children}${r}`) as never) : null;
    const insured = c.insuredWage ? num(cellValue(ws, `${c.insuredWage}${r}`) as never) : null;
    const noticeCol = c.npsNotice ?? c.nps;
    const noticeRaw = noticeCol ? cellValue(ws, `${noticeCol}${r}`) : null;
    // nps 열을 고지액으로 읽을 때 빈 칸은 「걷지 않음」(만 60세 이상·중도입사) — 원본 대장의 뜻대로 0 으로 읽는다
    const notice = noticeRaw === null || noticeRaw === '' ? (c.npsNotice ? null : noticeCol ? 0 : null) : num(noticeRaw as never);
    let computed: StorePayRow;
    try {
      computed = calcStorePay({
        name, workType: wt, monthlyWage: wage, basisDays: days, absentDays,
        extraAllowance: rp.extraAllowance, advanceDeduction: rp.advanceDeduction,
        midJoin: !!(hire && hire > periodStart && hire <= periodEnd),
        family: fam && fam >= 1 ? fam : 1, children: kids ?? 0, insuredWage: insured ?? undefined,
        npsNotice: notice ?? undefined,
        employmentExempt: c.employmentExempt ? isYes(cellValue(ws, `${c.employmentExempt}${r}`)) : undefined,
      }, rules);
    } catch (e) {
      rows.push({ row: r, name, workType: wt, computed: null, mismatches: [], notes: [...notes, (e as Error).message] });
      continue;
    }
    const mismatches: CellMismatch[] = [];
    for (const f of LEDGER_CHECK_FIELDS) {
      const col = c[f];
      if (!col) continue;
      const want = computed[f];
      const got = cellValue(ws, `${col}${r}`);
      // 원본 칸은 끝수가 남은 값(2,221,256.04)을 원 단위로 보여 준다 — 원 단위로 맞춰 대조한다
      const gotRaw = got === null || got === '' ? 0 : num(got as never);
      const gotN = gotRaw === null ? null : Math.round(Math.round(gotRaw * 1e6) / 1e6);
      if (want === null) continue;
      if (f === 'nps' && !c.npsNotice && computed.npsBasis === 'notice') continue;
      if (gotN !== Math.round(want)) mismatches.push({ field: f, cell: `${col}${r}`, sheetValue: got, expected: want });
    }
    if (cfg.contractWages && name in cfg.contractWages && cfg.contractWages[name] !== wage) {
      mismatches.push({ field: 'monthlyWage', cell: `${c.monthlyWage}${r}`, sheetValue: wage, expected: cfg.contractWages[name] });
    }
    rows.push({ row: r, name, workType: wt, computed, mismatches, notes: [...notes, ...computed.warnings] });
  }

  const headcount = rows.length;
  if (cfg.expectedHeadcount !== undefined) checks.push({ item: '인원', ok: headcount === cfg.expectedHeadcount, detail: `임금대장 ${headcount}명, 기대 ${cfg.expectedHeadcount}명` });
  if (cfg.contractWages) {
    const inSheet = new Set(rows.map((x) => x.name));
    const missing = Object.keys(cfg.contractWages).filter((n) => !inSheet.has(n));
    const extra = rows.filter((x) => !(x.name in cfg.contractWages!)).map((x) => x.name);
    const diff = rows.filter((x) => x.mismatches.some((m) => m.field === 'monthlyWage')).length;
    checks.push({ item: '계약 월급', ok: !missing.length && !extra.length && !diff, detail: `다름 ${diff}명 · 급여내역에만 ${missing.length}명 · 임금대장에만 ${extra.length}명` });
  }
  checks.push({ item: '행 참조', ok: rowRefs.length === 0, detail: rowRefs.length ? `자기 행이 아닌 수식 ${rowRefs.length}칸` : (cfg.rowRefColumns?.length ? '이상 없음' : '점검할 열을 지정하지 않았습니다') });
  const mism = rows.reduce((s, x) => s + x.mismatches.length, 0);
  checks.push({ item: '엔진 재계산 대조', ok: mism === 0, detail: mism ? `${rows.filter((x) => x.mismatches.length).length}명 ${mism}칸 다름 — 원인 확인 필요` : `${rows.filter((x) => x.computed).length}명 일치` });

  return { ok: true, data: { sheet: cfg.sheet, period: cfg.period, rows, headcount, checks, rowRefs, retirees, newHires }, warnings };
}
