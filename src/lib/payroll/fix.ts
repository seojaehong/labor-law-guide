// 고치기 — 행 참조 수식 바로잡기(스펙 v2 STEP2), 새 달 기준일수·머리(STEP3).
// 둘 다 새 바이트를 돌려준다. 원본은 바꾸지 않는다.
import JSZip from 'jszip';
import { fillXlsxTemplate, setFullCalcOnLoad } from '@/lib/office/xlsx/fill';
import { openXlsx, sheetPaths } from '@/lib/office/xlsx/inspect';
import { DEFAULT_LIMITS, type Limits } from '@/lib/office/limits';
import { daysInMonth } from './values';

export interface FormulaFix { cell: string; formula: string }

export type FixResult = { ok: true; bytes: Uint8Array; applied: string[]; skipped: { cell: string; reason: string }[] } | { ok: false; code: string; message: string };

const escXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ADDR = /^[A-Z]{1,3}[1-9]\d*$/;

/** 지정 칸의 수식 글을 바꾸고 그 칸 캐시값을 지운 뒤, 열 때 다시 계산하게 한다. 공유 수식 칸은 건너뛴다 */
export async function applyFormulaFixes(bytes: Uint8Array, sheet: string, fixes: FormulaFix[], limits: Limits = DEFAULT_LIMITS): Promise<FixResult> {
  if (!fixes.length) return { ok: false, code: 'INVALID_ARGS', message: '고칠 칸이 없습니다.' };
  for (const f of fixes) {
    if (!ADDR.test(f.cell)) return { ok: false, code: 'INVALID_ARGS', message: `칸 주소가 올바르지 않습니다: ${f.cell}` };
    if (typeof f.formula !== 'string' || !f.formula.trim() || f.formula.length > 8000) return { ok: false, code: 'INVALID_ARGS', message: `${f.cell}: 수식을 확인해 주세요` };
  }
  const opened = await openXlsx(bytes, limits);
  if ('reason' in opened) return { ok: false, code: opened.code, message: opened.reason };
  const path = sheetPaths(opened.parts).get(sheet);
  if (!path) return { ok: false, code: 'INVALID_ARGS', message: `시트를 찾을 수 없습니다: ${sheet}` };
  const zip = await JSZip.loadAsync(bytes);
  let xml = await zip.file(path)!.async('string');
  const applied: string[] = [];
  const skipped: { cell: string; reason: string }[] = [];
  for (const f of fixes) {
    const re = new RegExp(`(<(?:\\w+:)?c\\b[^>]*\\sr="${f.cell}"[^>]*?(?<!/)>)([\\s\\S]*?)(</(?:\\w+:)?c>)`);
    const m = re.exec(xml);
    if (!m) { skipped.push({ cell: f.cell, reason: '칸이 없습니다' }); continue; }
    const inner = m[2];
    const fm = /<((?:\w+:)?f)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/.exec(inner);
    if (!fm) { skipped.push({ cell: f.cell, reason: '수식 칸이 아닙니다' }); continue; }
    if (/\bt="shared"/.test(fm[2]) || /\bt="array"/.test(fm[2])) { skipped.push({ cell: f.cell, reason: '공유·배열 수식 — 엑셀에서 고쳐 주세요' }); continue; }
    const body = f.formula.replace(/^=/, '');
    const nextInner = inner
      .replace(fm[0], `<${fm[1]}${fm[2]}>${escXml(body)}</${fm[1]}>`)
      .replace(/<((?:\w+:)?v)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/, '');
    xml = xml.slice(0, m.index) + m[1] + nextInner + m[3] + xml.slice(m.index + m[0].length);
    applied.push(f.cell);
  }
  if (!applied.length) return { ok: false, code: 'NOTHING_APPLIED', message: `고친 칸이 없습니다: ${skipped.map((s) => `${s.cell} ${s.reason}`).join(', ')}` };
  zip.file(path, xml);
  const wb = zip.file('xl/workbook.xml');
  if (wb) zip.file('xl/workbook.xml', setFullCalcOnLoad(await wb.async('string')));
  const out = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { ok: true, bytes: out, applied, skipped };
}

export interface PrepareMonthOptions {
  sheet: string;
  period: string;
  basisDaysCell?: string;
  titleCell?: string;
  titleTemplate?: string;
}

/** 새 달 — 기준일수 칸에 그 달 날수, 머리 칸에 「YYYY년 M월 지급내역」 */
export async function prepareMonth(bytes: Uint8Array, o: PrepareMonthOptions, limits: Limits = DEFAULT_LIMITS): Promise<FixResult> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(o.period)) return { ok: false, code: 'INVALID_ARGS', message: `period 는 YYYY-MM 입니다: ${o.period}` };
  const [Y, M] = o.period.split('-').map(Number);
  const cells = [] as { sheet: string; cell: string; value: string | number }[];
  if (o.basisDaysCell) cells.push({ sheet: o.sheet, cell: o.basisDaysCell, value: daysInMonth(o.period) });
  if (o.titleCell) cells.push({ sheet: o.sheet, cell: o.titleCell, value: (o.titleTemplate ?? '{Y}년 {M}월 지급내역').replace('{Y}', String(Y)).replace('{M}', String(M)) });
  for (const c of cells) if (!ADDR.test(c.cell)) return { ok: false, code: 'INVALID_ARGS', message: `칸 주소가 올바르지 않습니다: ${c.cell}` };
  if (!cells.length) return { ok: false, code: 'INVALID_ARGS', message: 'basisDaysCell·titleCell 중 하나는 있어야 합니다.' };
  const r = await fillXlsxTemplate(bytes, { cells }, limits);
  if (!r.ok || !r.bytes) return { ok: false, code: r.code ?? 'FILL_FAILED', message: r.reason ?? '쓰지 못했습니다.' };
  const changed = new Set(r.changedCells.map((c) => c.cell));
  return { ok: true, bytes: r.bytes, applied: cells.filter((c) => changed.has(c.cell)).map((c) => c.cell), skipped: cells.filter((c) => !changed.has(c.cell)).map((c) => ({ cell: c.cell, reason: '수식 칸이거나 같은 값이라 바꾸지 않았습니다' })) };
}
