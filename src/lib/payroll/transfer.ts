// 입력 단계 — 월 급여자료(원본)를 대상 워크북의 직원·파트타임·일용직 시트로 옮긴다(스펙 v2 의 앞 단계).
// 대상 파일은 칸 값만 고치고 서식·수식·병합은 그대로 둔다(fillXlsxTemplate). 수식 칸은 채우지 않고 경고한다.
// 빨간 글씨(공휴·반차)·중도퇴사 강조는 아직 칠하지 않는다 — 칠할 칸 목록(marks)으로 돌려준다.
import { fillXlsxTemplate, type FillCell, type FillValue } from '@/lib/office/xlsx/fill';
import { openXlsx, colLetter } from '@/lib/office/xlsx/inspect';
import { colNumber } from '@/lib/office/xlsx/workload';
import { DEFAULT_LIMITS, type Limits } from '@/lib/office/limits';
import type { Warning } from '@/lib/office/types';
import { DATE_FIELDS, DEFAULT_TOTAL_LABELS, type PayrollConfig, type PayrollSection } from './config';
import { readPayrollSource, type SectionRead } from './read';
import { isoToSerial, normHeader } from './values';

export interface TransferMarks {
  sheet: string;
  /** 빨간 글씨로 표시할 칸 */
  red: string[];
  /** 강조할 행 번호 */
  highlightRows: number[];
}

export interface TransferSummary {
  section: PayrollSection;
  sourceSheet: string;
  targetSheet: string;
  people: number;
  payTotal: number | null;
  sourceTotal: number | null;
  /** 원본 합계 행과 옮긴 지급액 합이 같은가(합계 행이 없으면 null) */
  totalsMatch: boolean | null;
  firstRow: number;
  lastRow: number;
  clearedRows: number;
  retirees: { name: string; hireDate: string | null; lastWorkDate: string }[];
}

export type TransferResult =
  | { ok: true; bytes: Uint8Array; summary: TransferSummary[]; marks: TransferMarks[]; warnings: Warning[] }
  | { ok: false; code: string; message: string; warnings: Warning[] };

const isoDay = /^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/;

function cellValueOf(field: string, v: unknown): FillValue {
  if (v === undefined || v === null || v === '') return null;
  if ((DATE_FIELDS as readonly string[]).includes(field) && typeof v === 'string' && isoDay.test(v)) return isoToSerial(v.slice(0, 10));
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
  return String(v);
}

/** 대상 시트에서 그 열들에 값이 있는 마지막 행(합계 글자 행·수식 행은 지우지 않으려고 그 앞에서 멈춘다) */
function lastFilledRow(ws: import('exceljs').Worksheet, startRow: number, cols: string[], nameCol: string | undefined, totals: Set<string>): number {
  let last = startRow - 1;
  for (let r = startRow; r <= ws.rowCount; r++) {
    const nameCell = nameCol ? ws.getCell(`${nameCol}${r}`) : null;
    if (nameCell && typeof nameCell.value === 'string' && totals.has(normHeader(nameCell.value))) break;
    if (cols.some((c) => { const v = ws.getCell(`${c}${r}`); return v.type !== 9 /* Formula */ && v.value !== null && v.value !== undefined && v.value !== ''; })) last = r;
  }
  return last;
}

export interface TransferOptions {
  /** 이 값을 쓰지 않는다(빈칸 + 경고). 주민등록번호 모양 값을 막는 데 쓴다 */
  blockValue?: (v: string) => boolean;
}

export async function transferPayroll(source: Uint8Array, target: Uint8Array, cfg: PayrollConfig, opts: TransferOptions = {}, limits: Limits = DEFAULT_LIMITS): Promise<TransferResult> {
  const read = await readPayrollSource(source, cfg, limits);
  if (!read.ok) return read;
  const warnings: Warning[] = [...read.warnings];
  const opened = await openXlsx(target, limits);
  if ('reason' in opened) return { ok: false, code: opened.code, message: `대상 파일: ${opened.reason}`, warnings };

  const cells: FillCell[] = [];
  const summary: TransferSummary[] = [];
  const marks: TransferMarks[] = [];
  let blocked = 0;
  const put = (sheet: string, cell: string, field: string, v: unknown) => {
    let value = cellValueOf(field, v);
    if (typeof value === 'string' && opts.blockValue?.(value)) {
      value = null;
      blocked++;
      warnings.push({ code: 'VALUE_BLOCKED', message: `${sheet}!${cell}: 주민등록번호 모양 값이라 쓰지 않았습니다(빈칸).`, at: `${sheet}!${cell}` });
    }
    cells.push({ sheet, cell, value });
  };

  for (const s of read.sections as SectionRead[]) {
    const sc = cfg[s.section]!;
    const t = sc.target;
    const ws = opened.wb.getWorksheet(t.sheet);
    if (!ws) return { ok: false, code: 'INVALID_ARGS', message: `대상 시트를 찾을 수 없습니다: ${t.sheet}`, warnings };
    const dayStartN = t.dayStart ? colNumber(t.dayStart) : null;
    const dayCols = dayStartN ? Array.from({ length: 31 }, (_, i) => colLetter(dayStartN + i)) : [];
    const allCols = [...Object.values(t.columns), ...dayCols];
    const sheetMarks: TransferMarks = { sheet: t.sheet, red: [], highlightRows: [] };

    s.people.forEach((p, i) => {
      const r = t.startRow + i;
      for (const [field, col] of Object.entries(t.columns)) put(t.sheet, `${col}${r}`, field, field === 'name' ? p.name : p.fields[field]);
      if (dayCols.length) {
        for (let d = 0; d < 31; d++) put(t.sheet, `${dayCols[d]}${r}`, 'day', p.days ? p.days[d] : null);
        for (const d of p.redDays) sheetMarks.red.push(`${dayCols[d - 1]}${r}`);
      }
      if (p.highlight) sheetMarks.highlightRows.push(r);
    });
    const endRow = t.startRow + s.people.length - 1;
    const totals = new Set((sc.source.totalLabels ?? DEFAULT_TOTAL_LABELS).map(normHeader));
    const clearTo = t.clearToRow ?? lastFilledRow(ws, t.startRow, allCols, t.columns.name, totals);
    let cleared = 0;
    for (let r = endRow + 1; r <= clearTo; r++) {
      cleared++;
      for (const col of allCols) {
        const cell = ws.getCell(`${col}${r}`);
        if (cell.type === 9 /* Formula */) continue;
        if (cell.value !== null && cell.value !== undefined) cells.push({ sheet: t.sheet, cell: `${col}${r}`, value: null });
      }
    }
    summary.push({
      section: s.section, sourceSheet: s.sourceSheet, targetSheet: t.sheet, people: s.people.length,
      payTotal: s.payTotal, sourceTotal: s.sourceTotal,
      totalsMatch: s.sourceTotal === null || s.payTotal === null ? null : Math.round(s.sourceTotal) === Math.round(s.payTotal),
      firstRow: t.startRow, lastRow: endRow, clearedRows: cleared,
      retirees: s.people.flatMap((p) => (p.retiree ? [{ name: p.name, hireDate: p.retiree.hireDate, lastWorkDate: p.retiree.lastWorkDate }] : [])),
    });
    if (sheetMarks.red.length || sheetMarks.highlightRows.length) marks.push(sheetMarks);
  }
  if (blocked) warnings.push({ code: 'VALUE_BLOCKED_TOTAL', message: `주민등록번호 모양 값 ${blocked}칸을 빈칸으로 두었습니다.` });
  if (marks.length) warnings.push({ code: 'MARKS_NOT_PAINTED', message: '빨간 글씨·중도퇴사 강조는 아직 칠하지 않았습니다 — marks 의 칸 목록을 보고 엑셀에서 표시해 주세요.' });

  const filled = await fillXlsxTemplate(target, { cells }, limits);
  if (!filled.ok || !filled.bytes) return { ok: false, code: filled.code ?? 'FILL_FAILED', message: filled.reason ?? '대상 파일에 쓰지 못했습니다.', warnings };
  for (const w of filled.warnings) warnings.push({ code: 'FILL_NOTICE', message: w });
  return { ok: true, bytes: filled.bytes, summary, marks, warnings };
}
