// 상실신고 보수총액 합산 — 월별 임금대장(xlsx)에서 사람마다 해당연도·전년도 보수총액과 근무개월수를 낸다.
// 보수 = 지급 합계 칸 − 비과세 칸(설정). 건강·고용·산재 모두 「근로소득에서 비과세를 뺀 금액」을 보수로 보므로 한 기준을 쓰되,
// 어떤 칸을 더하고 뺄지는 사업장마다 달라 설정(fields.pay·fields.nonTaxable)으로 받는다.
// 건강보험 근무개월수는 보험료가 붙는 달 기준(취득일이 1일이면 그달부터, 아니면 다음 달부터 ~ 상실일 전날이 속한 달까지)으로 센다.
import { extractXlsxRows, type ExtractedRow } from '../office/xlsx/extract';
import { DEFAULT_LIMITS, type Limits } from '../office/limits';
import type { Warning } from '../office/types';
import { DEFAULT_TOTAL_LABELS } from './config';
import { normHeader, num } from './values';

export interface PayLedgerConfig {
  /** 월마다 같은 시트 이름(파일마다 다르면 ledgers[].sheet) */
  sheet: string;
  headerRow: number;
  fields?: {
    name?: string[];
    /** 지급 합계 칸 머리 후보(처음 맞는 하나) */
    pay?: string[];
    /** 보수에서 뺄 비과세 칸 머리 — 맞는 칸을 모두 뺀다 */
    nonTaxable?: string[];
  };
  totalLabels?: string[];
  /** 건강보험 보수총액에서 1일이 아닌 입사 달의 보수를 뺄지. 기본 false — 그달 보수는 보수총액에 넣고 보험료만 붙지 않는다 */
  healthExcludeHireMonth?: boolean;
}

export const DEFAULT_PAY_LEDGER_FIELDS = {
  name: ['이름', '성명'],
  pay: ['지급합계', '지급액계', '임금총액', '급여총액', '총지급액', '지급총액'],
  nonTaxable: ['비과세', '비과세합계', '비과세소계', '비과세계'],
};

export interface PayLedger {
  /** 귀속 달 YYYY-MM */
  period: string;
  bytes: Uint8Array;
  sheet?: string;
}

export interface InsuredPayTotals {
  /** 고용·산재 보수총액(그해 지급 보수 전부) */
  thisYear?: number;
  /** 건강보험 보수총액(기본은 thisYear 와 같음, healthExcludeHireMonth 일 때만 다름) — 없으면 thisYear 를 쓴다 */
  healthThisYear?: number;
  healthPrevYear?: number;
  thisYearMonths?: number;
  prevYear?: number;
  prevYearMonths?: number;
  /** 근거 — 달별 보수(그 사람 줄이 있던 달만) */
  months: { period: string; pay: number; nonTaxable: number; insured: number }[];
  /** 근무기간 안인데 대장 또는 대상자 행을 확인하지 못한 달 */
  missingPeriods: string[];
}

const pad = (n: number) => String(n).padStart(2, '0');
const ym = (iso: string) => iso.slice(0, 7);
function nextYm(p: string) {
  const [y, m] = p.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
}
function prevDay(iso: string) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}
/** from~to(YYYY-MM, 양 끝 포함)의 달 목록 */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let p = from; p <= to && out.length < 1200; p = nextYm(p)) out.push(p);
  return out;
}

/**
 * 건강보험 근무(부과)개월수 — 그해 안에서. 취득일이 1일이면 그달부터, 아니면 다음 달부터, 상실일 전날이 속한 달까지.
 * (국민건강보험법 제69조 ② 월별 보험료는 자격 취득일이 속하는 달의 다음 달부터 상실일 전날이 속하는 달까지. 1일 취득은 그달부터)
 */
export function healthMonthsInYear(hireDate: string, lossDate: string, year: number): number {
  const first = hireDate.endsWith('-01') ? ym(hireDate) : nextYm(ym(hireDate));
  const last = ym(prevDay(lossDate));
  const from = first > `${year}-01` ? first : `${year}-01`;
  const to = last < `${year}-12` ? last : `${year}-12`;
  return from > to ? 0 : monthsBetween(from, to).length;
}

interface MonthRow { pay: number; nonTaxable: number }

async function readLedger(l: PayLedger, cfg: PayLedgerConfig, limits: Limits, warnings: Warning[], alias: Record<string, string>): Promise<Map<string, MonthRow | null> | null> {
  const sheet = l.sheet ?? cfg.sheet;
  const r = await extractXlsxRows(l.bytes, { sheet, headerRow: cfg.headerRow, maxRows: 100_000 }, limits);
  if (!r.ok) {
    warnings.push({ code: 'LEDGER_UNREADABLE', message: `${l.period} 임금대장(${sheet}): ${r.reason}` });
    return null;
  }
  const f = { ...DEFAULT_PAY_LEDGER_FIELDS, ...(cfg.fields ?? {}) };
  const norm = (xs: string[]) => new Set(xs.map(normHeader));
  const find = (cands: string[]) => { const n = cands.map(normHeader); for (const c of n) { const h = r.headers.find((x) => normHeader(x) === c); if (h) return h; } return null; };
  const nameH = find(f.name);
  const payH = find(f.pay);
  if (!nameH || !payH) {
    warnings.push({ code: 'LEDGER_FIELDS', message: `${l.period} 임금대장(${sheet}): ${!nameH ? `이름(${f.name.join('·')})` : `지급 합계(${f.pay.join('·')})`} 머리를 찾지 못했습니다.` });
    return null;
  }
  const nt = norm(f.nonTaxable);
  const ntHeaders = r.headers.filter((h) => nt.has(normHeader(h)));
  const totals = norm(cfg.totalLabels ?? DEFAULT_TOTAL_LABELS);
  const out = new Map<string, MonthRow | null>();
  for (const row of r.rows as ExtractedRow[]) {
    const raw = String(row.cells[nameH]?.raw ?? '').trim();
    if (!raw || totals.has(normHeader(raw))) continue;
    const name = Object.hasOwn(alias, raw) ? String(alias[raw]) : raw;
    const pay = num(row.cells[payH]?.raw);
    const nonTaxable = ntHeaders.reduce((a, h) => a + (num(row.cells[h]?.raw) ?? 0), 0);
    // 이름만으로는 동일인 분할 지급인지 동명이인인지 확정할 수 없다.
    if (out.has(name)) {
      warnings.push({ code: 'LEDGER_DUP_NAME', message: `${l.period}: 같은 이름 또는 별칭으로 합쳐진 줄이 둘 이상입니다. 대상자를 구분한 대장을 확인해 주세요.` });
      out.set(name, null);
    } else if (pay === null) {
      warnings.push({ code: 'LEDGER_PAY_MISSING', message: `${l.period}: 지급 합계가 비어 있거나 숫자가 아닙니다. 실제 0원이라면 0을 명시해 주세요.` });
      out.set(name, null);
    } else {
      out.set(name, { pay, nonTaxable });
    }
  }
  return out;
}

/** 퇴사자마다 해당연도(상실일이 속한 해)·전년도 보수총액과 건강보험 근무개월수 */
export async function sumInsuredPay(
  ledgers: PayLedger[],
  cfg: PayLedgerConfig,
  people: { name: string; hireDate: string | null; lossDate: string }[],
  opts: { aliasMap?: Record<string, string> } = {},
  limits: Limits = DEFAULT_LIMITS,
): Promise<{ totals: Record<string, InsuredPayTotals>; warnings: Warning[]; basis: string; hasAmbiguousRows: boolean }> {
  const warnings: Warning[] = [];
  const byPeriod = new Map<string, Map<string, MonthRow | null>>();
  for (const l of ledgers) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(l.period)) { warnings.push({ code: 'LEDGER_PERIOD', message: `임금대장 귀속 달이 YYYY-MM 이 아닙니다: ${l.period}` }); continue; }
    if (byPeriod.has(l.period)) warnings.push({ code: 'LEDGER_DUP_PERIOD', message: `${l.period} 임금대장이 둘 이상이라 뒤의 것을 씁니다.` });
    const m = await readLedger(l, cfg, limits, warnings, opts.aliasMap ?? {});
    if (m) byPeriod.set(l.period, m);
  }
  const totals: Record<string, InsuredPayTotals> = Object.create(null);
  let hasAmbiguousRows = false;
  const counts = new Map<string, number>();
  for (const p of people) counts.set(p.name, (counts.get(p.name) ?? 0) + 1);
  for (const p of people) {
    if ((counts.get(p.name) ?? 0) > 1) {
      if (!Object.hasOwn(totals, p.name)) warnings.push({ code: 'AMBIGUOUS_PERSON', message: '동명이인 대상자의 보수총액은 이름만으로 구분할 수 없어 합산하지 않았습니다.' });
      hasAmbiguousRows = true;
      totals[p.name] = { months: [], missingPeriods: [] };
      continue;
    }
    const year = Number(p.lossDate.slice(0, 4));
    const lastMonth = ym(prevDay(p.lossDate));
    const firstMonth = p.hireDate ? ym(p.hireDate) : `${year - 1}-01`;
    const t: InsuredPayTotals = { months: [], missingPeriods: [] };
    // 1일이 아닌 입사 달은 보험료만 붙지 않고 보수는 보수총액에 넣는다(설정으로만 뺄 수 있음)
    const hireMonthNoPremium = p.hireDate && !p.hireDate.endsWith('-01') ? ym(p.hireDate) : null;
    const excludeHire = cfg.healthExcludeHireMonth ?? false;
    for (const y of [year - 1, year]) {
      const from = firstMonth > `${y}-01` ? firstMonth : `${y}-01`;
      const to = lastMonth < `${y}-12` ? lastMonth : `${y}-12`;
      if (from > to) continue;
      let sum = 0;
      let healthSum = 0;
      let any = false;
      let missing = 0;
      for (const per of monthsBetween(from, to)) {
        const m = byPeriod.get(per);
        if (!m) { missing++; t.missingPeriods.push(per); continue; }
        const row = m.get(p.name);
        // 입사일이 확인된 재직기간에는 행 누락을 0원으로 가정하지 않는다.
        // 실제 0원인 달은 합계가 0인 대상자 행으로 확인할 수 있다.
        if (!row) {
          if (m.has(p.name)) hasAmbiguousRows = true;
          if (p.hireDate || m.has(p.name)) {
            missing++; t.missingPeriods.push(per);
            warnings.push({ code: 'LEDGER_PERSON_MISSING', message: `${p.name}: ${per} 임금대장에서 대상자 행을 찾지 못했습니다(실제 0원인지 누락인지 확인해 주세요).` });
          }
          continue;
        }
        any = true;
        const insured = row.pay - row.nonTaxable;
        sum += insured;
        if (!(excludeHire && per === hireMonthNoPremium)) healthSum += insured;
        t.months.push({ period: per, pay: row.pay, nonTaxable: row.nonTaxable, insured });
      }
      // 그해 달이 하나라도 빠지면 합계를 비운다(덜 더한 값을 신고하지 않게)
      const complete = missing === 0;
      const months = p.hireDate ? healthMonthsInYear(p.hireDate, p.lossDate, y) : undefined;
      if (complete && any) {
        if (y === year) { t.thisYear = Math.round(sum); t.healthThisYear = Math.round(healthSum); t.thisYearMonths = months; }
        else { t.prevYear = Math.round(sum); t.healthPrevYear = Math.round(healthSum); t.prevYearMonths = months; }
      }
    }
    if (t.missingPeriods.length) warnings.push({ code: 'LEDGER_MISSING_MONTHS', message: `${p.name}: 근무기간 중 임금대장 또는 대상자 행을 확인하지 못한 달(${t.missingPeriods.join(', ')}) — 그해 보수총액을 비웠습니다.` });
    totals[p.name] = t;
  }
  const f = { ...DEFAULT_PAY_LEDGER_FIELDS, ...(cfg.fields ?? {}) };
  const basis = [
    `보수 = 「${f.pay.join('·')}」 칸 − 「${f.nonTaxable.join('·')}」 칸(맞는 비과세 칸은 모두 뺌). 건강·고용·산재 모두 근로소득에서 비과세를 뺀 금액을 보수로 보는 같은 기준.`,
    '귀속 달 기준으로 더함(지급일이 아니라 임금대장의 귀속 달). 근무기간 중 대장·행 누락, 이름·별칭 중복 또는 지급 합계 누락이 있으면 그해 합계를 비움.',
    `보수총액 = 그해 근무기간 보수 전부(건강·고용·산재 같음)${(cfg.healthExcludeHireMonth ?? false) ? '. 다만 설정에 따라 건강보험은 1일이 아닌 입사 달 보수를 뺌' : '. 1일이 아닌 입사 달도 보수는 넣고, 그달은 보험료만 붙지 않음'}.`,
    '건강보험 근무개월수 = 보험료가 붙는 달 — 1일 취득은 그달부터, 아니면 다음 달부터 상실일 전날이 속한 달까지(국민건강보험법 제69조 제2항).',
  ].join(' ');
  return { totals, warnings, basis, hasAmbiguousRows };
}
