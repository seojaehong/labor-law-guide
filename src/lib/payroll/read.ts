// 원본 월 급여자료 읽기 — 갈래별 규칙으로 사람 단위 행을 만든다. fs·네트워크 없음.
//   employees: 한 사람 1행 그대로, 근태 1~31일 그대로, 퇴사일로 퇴사자 판정
//   partTime : 한 사람 여러 행(주말·평일 시급) → 1행. 총시간 = 행 합, 근무일수 = 어느 행이든 0보다 큰 날 수, 세금 = ROUNDDOWN
//   daily    : 근무일 = 값이 0보다 큰 날 칸 수, 마지막 근무일 = 그 가운데 가장 늦은 날
import { extractXlsxRows, type ExtractedRow, type XlsxRaw } from '../office/xlsx/extract';
import type { Limits } from '../office/limits';
import type { Warning } from '../office/types';
import { DEFAULT_RED_MARKS, DEFAULT_TOTAL_LABELS, type PayrollConfig, type PayrollSection, type SectionConfig } from './config';
import { addDaysIso, dayOfHeader, daysInMonth, normHeader, num, roundDown10, toIsoDate } from './values';

/** 사람 단위 한 행 — fields 는 대상에 쓸 값, days 는 1~31일(인덱스 0 = 1일) */
export interface PersonRow {
  name: string;
  /** 원본 행 번호들(합친 행 포함) */
  sourceRows: number[];
  fields: Record<string, XlsxRaw>;
  days: XlsxRaw[] | null;
  /** 빨간 글씨로 표시할 날(1~31) */
  redDays: number[];
  /** 중도퇴사 강조 */
  highlight: boolean;
  /** 퇴사자 정보(퇴사일이 있는 사람) */
  retiree: { hireDate: string | null; leaveDate: string; lastWorkDate: string; midMonth: boolean | null } | null;
}

export interface SectionRead {
  section: PayrollSection;
  sourceSheet: string;
  people: PersonRow[];
  /** 대상 지급액 합(지급액 칸이 없으면 null) */
  payTotal: number | null;
  /** 원본 합계 행의 지급액(합계 행이 없으면 null) */
  sourceTotal: number | null;
  /** 찾은 머리: 칸 → 원본 머리 */
  matched: Record<string, string>;
  /** 못 찾은 칸 */
  missing: string[];
  dayColumns: number;
}

export type ReadResult = { ok: true; sections: SectionRead[]; warnings: Warning[] } | { ok: false; code: string; message: string; warnings: Warning[] };

const W = (warnings: Warning[], code: string, message: string, at?: string) => warnings.push(at ? { code, message, at } : { code, message });
const textOf = (v: XlsxRaw | undefined) => (v === null || v === undefined ? '' : String(v).trim());
const positive = (v: XlsxRaw | undefined) => (num(v) ?? 0) > 0;

/** 머리 이름 → 칸. fields 의 후보 순서대로 처음 맞는 머리 */
export function matchHeaders(headers: string[], fields: Record<string, string[]>) {
  const matched: Record<string, string> = {};
  const missing: string[] = [];
  const norm = headers.map((h) => [h, normHeader(h)] as const);
  for (const [field, cands] of Object.entries(fields)) {
    const hit = (cands ?? []).map(normHeader).map((c) => norm.find(([, n]) => n === c)?.[0]).find(Boolean);
    if (hit) matched[field] = hit;
    else missing.push(field);
  }
  const dayHeaders: (string | null)[] = Array.from({ length: 31 }, () => null);
  for (const h of headers) {
    const d = dayOfHeader(h);
    if (d !== null && dayHeaders[d - 1] === null) dayHeaders[d - 1] = h;
  }
  return { matched, missing, dayHeaders };
}

interface Raw {
  rowNumber: number;
  name: string;
  fields: Record<string, XlsxRaw>;
  days: XlsxRaw[];
}

type RowsFail = { fail: { code: string; message: string } };

async function rowsOf(bytes: Uint8Array, sc: SectionConfig, limits: Limits, warnings: Warning[], section: PayrollSection) {
  const r = await extractXlsxRows(bytes, { sheet: sc.source.sheet, headerRow: sc.source.headerRow, maxRows: 100_000 }, limits);
  if (!r.ok) return { fail: { code: r.code ?? 'INVALID_ARGS', message: `${section}(${sc.source.sheet}): ${r.reason}` } } as RowsFail;
  for (const w of r.warnings) W(warnings, 'SOURCE_NOTICE', `${sc.source.sheet}: ${w}`);
  const { matched, missing, dayHeaders } = matchHeaders(r.headers, sc.source.fields);
  if (!matched.name) return ({ fail: { code: 'INVALID_ARGS', message: `${section}(${sc.source.sheet}): 이름 머리를 찾지 못했습니다(후보 ${sc.source.fields.name.join('·')}, 머리행 ${sc.source.headerRow}).` } }) as RowsFail;
  const totals = new Set((sc.source.totalLabels ?? DEFAULT_TOTAL_LABELS).map(normHeader));
  const rows: Raw[] = [];
  let total: Raw | null = null;
  for (const row of r.rows as ExtractedRow[]) {
    const get = (h: string | null) => (h ? (row.cells[h]?.raw ?? null) : null);
    const name = textOf(get(matched.name));
    const fields: Record<string, XlsxRaw> = {};
    for (const [f, h] of Object.entries(matched)) fields[f] = get(h);
    const raw: Raw = { rowNumber: row.rowNumber, name, fields, days: dayHeaders.map(get) };
    // 합계 행 — 이름 칸이 비고 다른 칸(보통 번호 칸)에 '합계'가 있는 경우도 잡는다
    const isTotal = totals.has(normHeader(name)) || (!name && Object.values(row.cells).some((c) => typeof c?.raw === 'string' && totals.has(normHeader(c.raw))));
    if (isTotal) {
      total ??= raw;
      continue;
    }
    rows.push(raw);
  }
  return { rows, total, matched, missing, dayColumns: dayHeaders.filter(Boolean).length };
}

function retireeOf(fields: Record<string, XlsxRaw>, cfg: PayrollConfig, warnings: Warning[], at: string): PersonRow['retiree'] {
  const leaveRaw = fields.leaveDate;
  if (leaveRaw === null || leaveRaw === undefined || textOf(leaveRaw) === '') return null;
  const leaveDate = toIsoDate(leaveRaw);
  if (!leaveDate) {
    W(warnings, 'BAD_DATE', `퇴사일을 날짜로 읽지 못했습니다: ${textOf(leaveRaw)}`, at);
    return null;
  }
  const hireDate = toIsoDate(fields.hireDate ?? null);
  if (fields.hireDate !== null && fields.hireDate !== undefined && textOf(fields.hireDate) !== '' && !hireDate) W(warnings, 'BAD_DATE', `입사일을 날짜로 읽지 못했습니다: ${textOf(fields.hireDate)}`, at);
  const lastWorkDate = cfg.leaveDateMeans === 'retirementDate' ? addDaysIso(leaveDate, -1) : leaveDate;
  const midMonth = cfg.period ? lastWorkDate.slice(0, 7) === cfg.period : null;
  return { hireDate, leaveDate, lastWorkDate, midMonth };
}

function readEmployees(rows: Raw[], cfg: PayrollConfig, warnings: Warning[], sheet: string): PersonRow[] {
  const red = new Set((cfg.redMarks ?? DEFAULT_RED_MARKS).map(normHeader));
  const out: PersonRow[] = [];
  for (const r of rows) {
    if (!r.name) {
      if (Object.values(r.fields).some((v) => textOf(v) !== '')) W(warnings, 'NO_NAME', `이름이 빈 행을 건너뜁니다.`, `${sheet}!${r.rowNumber}`);
      continue;
    }
    const retiree = retireeOf(r.fields, cfg, warnings, `${sheet}!${r.rowNumber}`);
    const periodEnd = cfg.period ? `${cfg.period}-${String(daysInMonth(cfg.period)).padStart(2, '0')}` : null;
    out.push({
      name: r.name,
      sourceRows: [r.rowNumber],
      fields: { ...r.fields },
      days: r.days,
      redDays: r.days.flatMap((v, i) => (v !== null && red.has(normHeader(String(v))) ? [i + 1] : [])),
      highlight: !!retiree && (periodEnd === null || retiree.lastWorkDate <= periodEnd),
      retiree,
    });
  }
  return out;
}

function readPartTime(rows: Raw[], cfg: PayrollConfig, warnings: Warning[], sheet: string, hasDays: boolean): PersonRow[] {
  const pc = cfg.partTime!;
  const per = pc.rowsPerPerson ?? 2;
  const itRate = pc.incomeTaxRate; // 기본값 없음 — configErrors 가 세금 칸이 있으면 먼저 막는다
  const ltRate = pc.localTaxRate ?? 0.1;
  // 이름이 같은 연속 행(또는 이름 빈 행 = 앞 사람)을 한 사람으로 묶는다
  const groups: Raw[][] = [];
  for (const r of rows) {
    const last = groups.at(-1);
    if (last && (!r.name || r.name === last[0].name)) last.push(r);
    else if (r.name) groups.push([r]);
    else if (Object.values(r.fields).some((v) => textOf(v) !== '')) W(warnings, 'NO_NAME', '이름이 빈 첫 행을 건너뜁니다.', `${sheet}!${r.rowNumber}`);
  }
  const seen = new Map<string, number>();
  const out: PersonRow[] = [];
  for (const g of groups) {
    const name = g[0].name;
    const at = `${sheet}!${g[0].rowNumber}`;
    seen.set(name, (seen.get(name) ?? 0) + 1);
    if (seen.get(name) === 2) W(warnings, 'NAME_SPLIT', `${name}: 같은 이름이 떨어진 자리에 또 있습니다 — 따로 셉니다. 같은 사람이면 원본 행을 붙여 주세요.`, at);
    if (g.length !== per) W(warnings, 'ROWS_PER_PERSON', `${name}: ${per}행이 아니라 ${g.length}행입니다.`, at);
    const sum = (f: string) => {
      const vals = g.map((r) => num(r.fields[f]));
      return vals.some((v) => v !== null) ? vals.reduce<number>((a, v) => a + (v ?? 0), 0) : null;
    };
    const hours = sum('hours');
    const pay = sum('pay');
    const days: XlsxRaw[] = Array.from({ length: 31 }, (_, i) => {
      const vals = g.map((r) => num(r.days[i]));
      return vals.some((v) => v !== null) ? vals.reduce<number>((a, v) => a + (v ?? 0), 0) : null;
    });
    let workDays: number | null = hasDays ? days.filter((_, i) => g.some((r) => positive(r.days[i]))).length : null;
    if (workDays === null) {
      const given = g.map((r) => num(r.fields.workDays)).filter((v): v is number => v !== null);
      workDays = given.length ? Math.max(...given) : null;
      W(warnings, 'NO_DAY_COLUMNS', `${name}: 날짜 열(1~31)이 없어 근무일수를 셀 수 없습니다${workDays !== null ? ' — 원본 근무일수 칸의 큰 값을 씁니다' : ''}.`, at);
    }
    // 시간·일수가 뒤바뀌었는지 — 하루 1시간도 안 되거나 24시간을 넘으면 의심
    if (hours !== null && workDays) {
      const perDay = hours / workDays;
      if (perDay < 1 || perDay > 24) W(warnings, 'HOURS_DAYS_SUSPECT', `${name}: 총시간 ${hours} ÷ 근무일수 ${workDays} = 하루 ${Math.round(perDay * 100) / 100}시간 — 시간·일수 칸이 뒤바뀌지 않았는지 보세요.`, at);
    }
    const incomeTax = pay === null || itRate === undefined ? null : roundDown10(pay * itRate);
    const localTax = incomeTax === null ? null : roundDown10(incomeTax * ltRate);
    const fields: Record<string, XlsxRaw> = {};
    // 옮기기만 하는 칸 — 묶음의 첫 값(빈 칸이면 다음 행)
    for (const f of Object.keys(g[0].fields)) fields[f] = g.map((r) => r.fields[f]).find((v) => textOf(v) !== '') ?? null;
    Object.assign(fields, { hours, workDays, pay, incomeTax, localTax, net: pay === null ? null : pay - (incomeTax ?? 0) - (localTax ?? 0) });
    out.push({ name, sourceRows: g.map((r) => r.rowNumber), fields, days: hasDays ? days : null, redDays: [], highlight: false, retiree: null });
  }
  return out;
}

function readDaily(rows: Raw[], cfg: PayrollConfig, warnings: Warning[], sheet: string, hasDays: boolean): PersonRow[] {
  const out: PersonRow[] = [];
  for (const r of rows) {
    if (!r.name) {
      if (Object.values(r.fields).some((v) => textOf(v) !== '')) W(warnings, 'NO_NAME', '이름이 빈 행을 건너뜁니다.', `${sheet}!${r.rowNumber}`);
      continue;
    }
    const worked = r.days.flatMap((v, i) => (positive(v) ? [i + 1] : []));
    const last = worked.at(-1) ?? null;
    if (!hasDays) W(warnings, 'NO_DAY_COLUMNS', `${r.name}: 날짜 열(1~31)이 없어 근무일·마지막 근무일을 셀 수 없습니다.`, `${sheet}!${r.rowNumber}`);
    if (cfg.period && last !== null && last > daysInMonth(cfg.period)) W(warnings, 'DAY_OUT_OF_MONTH', `${r.name}: ${last}일은 ${cfg.period} 에 없는 날입니다.`, `${sheet}!${r.rowNumber}`);
    const fields: Record<string, XlsxRaw> = { ...r.fields, workDays: hasDays ? worked.length : null, lastWorkDay: last !== null && cfg.period ? `${cfg.period}-${String(last).padStart(2, '0')}` : null };
    out.push({ name: r.name, sourceRows: [r.rowNumber], fields, days: hasDays ? r.days : null, redDays: [], highlight: false, retiree: null });
  }
  return out;
}

/** 원본 바이트(풀린 xlsx)에서 설정의 갈래를 모두 읽는다 */
export async function readPayrollSource(bytes: Uint8Array, cfg: PayrollConfig, limits: Limits): Promise<ReadResult> {
  const warnings: Warning[] = [];
  const sections: SectionRead[] = [];
  for (const section of ['employees', 'partTime', 'daily'] as const) {
    const sc = cfg[section];
    if (!sc) continue;
    const got = await rowsOf(bytes, sc, limits, warnings, section);
    if ('fail' in got) { const f = (got as RowsFail).fail; return { ok: false, code: f.code, message: f.message, warnings }; }
    const sheet = sc.source.sheet;
    const hasDays = got.dayColumns > 0;
    // 대상에 쓰는데 원본에 없는 칸(계산 칸 빼고)
    const computed = section === 'partTime' ? ['hours', 'workDays', 'pay', 'incomeTax', 'localTax', 'net'] : section === 'daily' ? ['workDays', 'lastWorkDay'] : [];
    const notFound = Object.keys(sc.target.columns).filter((f) => !got.matched[f] && !computed.includes(f));
    if (notFound.length) W(warnings, 'FIELD_NOT_FOUND', `${section}(${sheet}): 원본 머리를 못 찾아 비워 두는 칸 — ${notFound.join(', ')}`);
    if (sc.target.dayStart && !hasDays) W(warnings, 'NO_DAY_COLUMNS', `${section}(${sheet}): 날짜 열(머리 1~31)을 찾지 못해 근태 칸을 비워 둡니다.`);
    const people =
      section === 'employees' ? readEmployees(got.rows, cfg, warnings, sheet) : section === 'partTime' ? readPartTime(got.rows, cfg, warnings, sheet, hasDays) : readDaily(got.rows, cfg, warnings, sheet, hasDays);
    const pays = people.map((p) => num(p.fields.pay));
    const payTotal = pays.some((v) => v !== null) ? pays.reduce<number>((a, v) => a + (v ?? 0), 0) : null;
    const sourceTotal = got.total ? num(got.total.fields.pay) : null;
    sections.push({ section, sourceSheet: sheet, people, payTotal, sourceTotal, matched: got.matched, missing: got.missing, dayColumns: got.dayColumns });
  }
  const alias = cfg.site?.aliasMap;
  if (alias) for (const sec of sections) for (const p of sec.people) if (Object.hasOwn(alias, p.name)) p.name = String(alias[p.name]);
  return { ok: true, sections, warnings };
}
