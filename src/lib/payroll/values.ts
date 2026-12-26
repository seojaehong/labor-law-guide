// 칸 값 다루기 — 숫자·날짜 읽기, 엑셀식 끝수 버림. fs·네트워크 없음.
import type { XlsxRaw } from '../office/xlsx/extract';

/** 머리 글자 비교용 — 띄어쓰기·줄바꿈을 걷어 낸다 */
export const normHeader = (s: string) => s.replace(/\s+/g, '').replace(/#[A-Z]{1,3}$/, '');

/** 날짜 열 머리 — 1~31 정수(「1일」도). 아니면 null */
export function dayOfHeader(h: string): number | null {
  const m = /^(\d{1,2})(일)?$/.exec(normHeader(h));
  if (!m) return null;
  const d = Number(m[1]);
  return d >= 1 && d <= 31 ? d : null;
}

/** 숫자로 읽기 — 숫자, 「1,234」「1,234원」 같은 글. 빈 칸·글자는 null */
export function num(v: XlsxRaw | undefined): number | null {
  if (v === null || v === undefined || typeof v === 'boolean') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = v.replace(/[,\s원]/g, '');
  if (!s || !/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

const pad = (n: number) => String(n).padStart(2, '0');
const isoOk = (y: number, m: number, d: number) => {
  const t = Date.UTC(y, m - 1, d);
  return new Date(t).toISOString().slice(0, 10) === `${y}-${pad(m)}-${pad(d)}`;
};

/** 엑셀 날짜 일련번호(1900 체계) → YYYY-MM-DD */
export function serialToIso(n: number): string {
  return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86_400_000).toISOString().slice(0, 10);
}
/** YYYY-MM-DD → 엑셀 날짜 일련번호 */
export function isoToSerial(s: string): number {
  return Math.round((Date.parse(`${s}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000);
}

/**
 * 날짜로 읽기 — ISO(엑셀 날짜 칸), 일련번호(20000~80000), 「2026.11.30」「2026-11-30」「2026/11/30」「26.11.30」「2026년 11월 30일」.
 * 못 읽으면 null
 */
export function toIsoDate(v: XlsxRaw | undefined): string | null {
  if (v === null || v === undefined || typeof v === 'boolean') return null;
  if (typeof v === 'number') return v >= 20000 && v <= 80000 ? serialToIso(v) : null;
  const s = v.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})T/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const m = /^(\d{2}|\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*[.일]?$/.exec(s);
  if (!m) return null;
  const y = m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  return isoOk(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
}

export const addDaysIso = (s: string, n: number) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** 그 달 마지막 날 수 */
export const daysInMonth = (period: string) => {
  const [y, m] = period.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/**
 * 엑셀 ROUNDDOWN(x, -1) — 0 쪽으로 10원 미만 버림. 부동소수 오차(1,234.9999…)로 한 단계 내려가지 않게 소수 6자리에서 먼저 반올림한다
 */
export function roundDown10(x: number): number {
  const v = Math.round(x * 1e6) / 1e6;
  return Math.trunc(v / 10) * 10;
}
