// 사양(JSON)으로 xlsx 서식 만들기 — 바이트 출력, fs·네트워크 없음.
// Layout: title, info, custom headers, groups, column headers, data, notes.
import ExcelJS from 'exceljs';
import type { FillValue } from './fill';
import { EXCEL_MAX_ROWS, parseCellAddress } from './workload';

export interface XlsxSpecColumn {
  key: string;
  header: string;
  width?: number;
  wrap?: boolean;
  align?: 'left' | 'center' | 'right';
  group?: string;
  tones?: Record<string, keyof typeof TONES>;
}

export interface XlsxSpecSheet {
  name: string;
  /** 1행 제목. 있으면 열 수만큼 병합한다. */
  title?: string;
  style?: 'report';
  /** report 의 색 묶음. 없으면 남색 머리행 */
  theme?: 'water';
  info?: { label: string; value: string }[];
  rowHeight?: number;
  notes?: string[];
  columns: XlsxSpecColumn[];
  /** 열 머리행 위에 넣을 추가 머리행(묶음 머리 등). 칸마다 글자 또는 null. 병합은 merges 로 지정. */
  headerRows?: (string | null)[][];
  merges?: string[];
  validations?: { range: string; list: string[] }[];
  /** 틀고정: 고정되지 않은 첫 칸 주소(예 'B3') */
  freeze?: string;
  print?: { orientation: 'landscape' | 'portrait'; paper: 'A4'; fitToWidth?: number; printTitlesRows?: string; footer?: 'page' };
  rows?: Record<string, FillValue | undefined>[];
}

export interface XlsxSpec {
  sheets: XlsxSpecSheet[];
}

export type MakeXlsxResult = { ok: true; bytes: Uint8Array } | { ok: false; errors: string[] };

const MAX_CELL_TEXT = 32_767;
const BAD_SHEET_CHARS = /[\\/?*[\]:]/;

const FONT = { name: '맑은 고딕', size: 10 };
const TONES = {
  red: ['FFFDE8E8', 'FF991B1B'],
  amber: ['FFFEF3C7', 'FF92400E'],
  green: ['FFDCFCE7', 'FF166534'],
  gray: ['FFF1F3F5', 'FF414955'],
} as const;
const PALETTES = {
  default: { ink: undefined, head: 'FF293440', headInk: 'FFFFFFFF', label: 'FFE9EDF1', stripe: 'FFF6F8FA', edge: 'FFCED3DA', note: 'FF646E7A', tones: TONES },
  /** 흰 바탕·먹빛 글자·옅은 물빛 머리행. 흑백으로 뽑아도 읽힌다 */
  water: {
    ink: 'FF0B2A36', head: 'FFE4F4F8', headInk: 'FF0B2A36', label: 'FFF1F8FA', stripe: undefined, edge: 'FFAFC3CB', note: 'FF3F5862',
    tones: { red: ['FFFBE9EB', 'FFBE1E2D'], amber: ['FFFDF5CC', 'FF0B2A36'], green: ['FFE3F2EA', 'FF0B7A4B'], gray: ['FFFFFFFF', 'FF3F5862'] },
  },
} as const;
type Palette = (typeof PALETTES)[keyof typeof PALETTES];
const fontOf = (p: Palette) => (p.ink ? { ...FONT, color: { argb: p.ink } } : FONT);
function gridOf(p: Palette) {
  const edge = { style: 'thin', color: { argb: p.edge } } as const;
  return { top: edge, bottom: edge, left: edge, right: edge };
}

function solid(argb: string): ExcelJS.FillPattern {
  return { type: 'pattern', pattern: 'solid', fgColor: { argb } };
}

function textHeight(text: string, width: number): number {
  // Reserve space for cell padding. Count explicit blank lines as well.
  const capacity = Math.max(2, Math.floor(width) - 2);
  let lines = 1;
  let used = 0;
  for (const ch of text.replace(/\r\n?/g, '\n')) {
    if (ch === '\n') {
      lines++;
      used = 0;
    } else {
      const units = ch.charCodeAt(0) > 255 ? 2 : 1;
      if (used + units > capacity) {
        lines++;
        used = 0;
      }
      used += units;
    }
    if (lines >= 26) return 409;
  }
  return Math.max(24, lines * 16 + 8);
}

function formatHeader(cell: ExcelJS.Cell, report: boolean, p: Palette) {
  cell.font = report ? { ...FONT, bold: true, color: { argb: p.headInk } } : { bold: true };
  cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  cell.border = report ? gridOf(p) : { bottom: { style: 'thin' } };
  if (report) cell.fill = solid(p.head);
}

function addHeaders(ws: ExcelJS.Worksheet, sheet: XlsxSpecSheet, start: number, p: Palette) {
  const { columns } = sheet;
  const report = sheet.style === 'report';
  const grouped = columns.some(c => c.group);
  const head = ws.getRow(grouped ? start + 1 : start);
  if (report) head.height = 24;
  columns.forEach((c, i) => {
    if (grouped && !c.group) return;
    const cell = head.getCell(i + 1);
    cell.value = c.header;
    formatHeader(cell, report, p);
    if (report) head.height = Math.max(head.height, textHeight(c.header, c.width ?? 9));
  });
  if (grouped) {
    const top = ws.getRow(start);
    if (report) top.height = 24;
    for (let i = 0; i < columns.length;) {
      const { group, header } = columns[i];
      let end = i + 1;
      if (group) {
        while (end < columns.length && columns[end].group === group) end++;
        if (end > i + 1) ws.mergeCells(start, i + 1, start, end);
      } else {
        ws.mergeCells(start, i + 1, start + 1, i + 1);
      }
      const cell = top.getCell(i + 1);
      cell.value = group || header;
      formatHeader(cell, report, p);
      if (report) {
        const width = columns.slice(i, end).reduce((sum, c) => sum + (c.width ?? 9), 0);
        top.height = Math.max(top.height, textHeight(cell.text, width));
      }
      i = end;
    }
  }
  return head.number + 1;
}

function rangeError(ref: string, allowSingle: boolean): string | undefined {
  if (typeof ref !== 'string') return '주소가 문자열이 아닙니다';
  const parts = ref.split(':');
  if (parts.length !== 2 && !(allowSingle && parts.length === 1)) return '형식이 틀렸습니다';
  const start = parseCellAddress(parts[0]);
  const end = parts.length === 1 ? start : parseCellAddress(parts[1]);
  if (!start || !end) return '주소가 엑셀 한계를 넘거나 형식이 틀렸습니다';
  if (start.row > end.row || start.col > end.col) return '시작과 끝의 순서가 뒤집혔습니다';
}

function infoLabel(item: { label: string; value: string }, columns: number): string {
  return columns === 1 ? `${item.label}: ${item.value}` : item.label;
}

function validate(spec: XlsxSpec): string[] {
  const errors: string[] = [];
  if (!spec || !Array.isArray(spec.sheets) || spec.sheets.length === 0) return ['시트가 하나도 없습니다.'];
  const seen = new Set<string>();
  spec.sheets.forEach((s, i) => {
    const at = `sheets[${i}]${s?.name ? `(${s.name})` : ''}`;
    const checkText = (value: unknown, path: string) => {
      if (typeof value === 'string' && value.length > MAX_CELL_TEXT)
        errors.push(`${at}: ${path} 한 칸의 글이 ${MAX_CELL_TEXT}자를 넘습니다(${value.length}자).`);
    };
    checkText(s?.title, 'title');
    const name = typeof s?.name === 'string' ? s.name.trim() : '';
    if (!name) errors.push(`${at}: 시트 이름이 비어 있습니다.`);
    else {
      if (seen.has(name)) errors.push(`${at}: 시트 이름 중복: ${name}`);
      seen.add(name);
      if (name.length > 31) errors.push(`${at}: 시트 이름이 31자를 넘습니다.`);
      if (BAD_SHEET_CHARS.test(name)) errors.push(`${at}: 시트 이름에 쓸 수 없는 글자(\\ / ? * [ ] :)가 있습니다.`);
    }
    const cols = Array.isArray(s?.columns) ? s.columns : [];
    if (cols.length === 0) errors.push(`${at}: 열이 없습니다.`);
    const keys = new Set<string>();
    for (const [ci, c] of cols.entries()) {
      checkText(c?.header, `columns[${ci}].header`);
      checkText(c?.group, `columns[${ci}].group`);
      if (!c?.key) errors.push(`${at}: 열 key 가 비어 있습니다.`);
      else if (keys.has(c.key)) errors.push(`${at}: 열 key 중복: ${c.key}`);
      else keys.add(c.key);
      if (c?.align !== undefined && !['left', 'center', 'right'].includes(c.align))
        errors.push(`${at}: align 은 left, center, right 중 하나여야 합니다.`);
      if (c?.group !== undefined && typeof c.group !== 'string')
        errors.push(`${at}: group 은 문자열이어야 합니다.`);
      if (c?.tones !== undefined && (!c.tones || typeof c.tones !== 'object' || Array.isArray(c.tones) ||
        Object.values(c.tones).some(t => typeof t !== 'string' || !Object.hasOwn(TONES, t))))
        errors.push(`${at}: tones 는 red, amber, green, gray 만 지원합니다.`);
    }
    if (s?.style !== undefined && s.style !== 'report') errors.push(`${at}: style 은 report 만 지원합니다.`);
    if (s?.theme !== undefined && (s.theme !== 'water' || s.style !== 'report')) errors.push(`${at}: theme 은 style 이 report 일 때 water 만 지원합니다.`);
    if (s?.rowHeight !== undefined && !(Number.isFinite(s.rowHeight) && s.rowHeight > 0 && s.rowHeight <= 409))
      errors.push(`${at}: rowHeight 는 0보다 크고 409 이하여야 합니다.`);
    if (s?.info !== undefined && (!Array.isArray(s.info) || s.info.some(x => typeof x?.label !== 'string' || typeof x?.value !== 'string')))
      errors.push(`${at}: info 의 label 과 value 는 문자열이어야 합니다.`);
    else s?.info?.forEach((item, index) => {
      checkText(infoLabel(item, cols.length), cols.length === 1 ? `info[${index}]` : `info[${index}].label`);
      if (cols.length > 1) checkText(item.value, `info[${index}].value`);
    });
    if (s?.notes !== undefined && (!Array.isArray(s.notes) || s.notes.some(x => typeof x !== 'string')))
      errors.push(`${at}: notes 는 문자열 배열이어야 합니다.`);
    else s?.notes?.forEach((note, index) => checkText(note, `notes[${index}]`));
    if (s?.headerRows !== undefined && (!Array.isArray(s.headerRows) || !s.headerRows.every(Array.isArray)))
      errors.push(`${at}: headerRows 는 행별 배열이어야 합니다.`);
    else s?.headerRows?.forEach((row, ri) => row.forEach((value, ci) => checkText(value, `headerRows[${ri}][${ci}]`)));
    for (const m of s?.merges ?? []) {
      const reason = rangeError(m, false);
      if (reason) errors.push(`${at}: 병합 범위 ${reason}: ${m}`);
    }
    for (const v of s?.validations ?? []) {
      const reason = rangeError(v?.range, true);
      if (reason) errors.push(`${at}: 유효성 범위 ${reason}: ${v?.range}`);
      const list = Array.isArray(v?.list) ? v.list : [];
      if (list.length === 0) errors.push(`${at}: 유효성 ${v?.range} 목록이 비어 있습니다.`);
      else if (list.some((x) => /[,"]/.test(String(x)))) errors.push(`${at}: 유효성 ${v.range} 목록 항목에 쉼표·따옴표가 있습니다.`);
      else if (list.join(',').length > 255) errors.push(`${at}: 유효성 ${v.range} 목록이 255자를 넘습니다.`);
    }
    if (s?.freeze !== undefined && !parseCellAddress(s.freeze))
      errors.push(`${at}: 틀고정 칸 주소가 엑셀 한계를 넘거나 형식이 틀렸습니다: ${s.freeze}`);
    if (s?.print) {
      if (s.print.footer !== undefined && s.print.footer !== 'page') errors.push(`${at}: footer 는 page 만 지원합니다.`);
      if (s.print.orientation !== 'landscape' && s.print.orientation !== 'portrait')
        errors.push(`${at}: 인쇄 방향은 landscape·portrait 만 됩니다.`);
      if (s.print.paper !== 'A4') errors.push(`${at}: 용지는 A4 만 지원합니다.`);
      if (s.print.printTitlesRows !== undefined) {
        const rows = /^([1-9]\d*):([1-9]\d*)$/.exec(s.print.printTitlesRows);
        if (!rows || Number(rows[1]) > Number(rows[2]) || Number(rows[2]) > EXCEL_MAX_ROWS)
          errors.push(`${at}: 인쇄제목 행은 1~${EXCEL_MAX_ROWS} 사이에서 시작 행이 끝 행 이하여야 합니다(예 1:2): ${s.print.printTitlesRows}`);
      }
      if (s.print.fitToWidth !== undefined && !(Number.isInteger(s.print.fitToWidth) && s.print.fitToWidth >= 1))
        errors.push(`${at}: fitToWidth 는 1 이상 정수여야 합니다.`);
    }
    (s?.rows ?? []).forEach((r, ri) => {
      for (const k of Object.keys(r ?? {})) {
        if (!keys.has(k)) errors.push(`${at}: rows[${ri}] 에 없는 열 key: ${k}`);
        else checkText(r[k], `rows[${ri}].${k}`);
      }
    });
  });
  return errors;
}

export async function makeXlsxFromSpec(spec: XlsxSpec): Promise<MakeXlsxResult> {
  const errors = validate(spec);
  if (errors.length) return { ok: false, errors };

  const wb = new ExcelJS.Workbook();
  try {
    for (const s of spec.sheets) {
      const ws = wb.addWorksheet(s.name.trim());
      const n = s.columns.length;
      const report = s.style === 'report';
      const p = PALETTES[s.theme ?? 'default'];
      const font = fontOf(p);
      const grid = gridOf(p);
      const fullWidth = s.columns.reduce((sum, c) => sum + (c.width ?? 9), 0);
      s.columns.forEach((c, i) => {
        const col = ws.getColumn(i + 1);
        if (c.width !== undefined) col.width = c.width;
        if (c.wrap) col.alignment = { wrapText: true, vertical: 'top' };
      });

      let r = 1;
      if (s.title) {
        const cell = ws.getCell(r, 1);
        cell.value = s.title;
        cell.font = report ? { ...font, bold: true, size: 16 } : { bold: true, size: 14 };
        if (report) {
          cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
          ws.getRow(r).height = Math.min(409, Math.ceil(textHeight(s.title, fullWidth / 1.6) * 1.6));
        }
        if (n > 1) ws.mergeCells(r, 1, r, n);
        r++;
      }
      for (const item of s.info ?? []) {
        const label = ws.getCell(r, 1);
        label.value = infoLabel(item, n);
        label.font = { ...font, bold: true };
        label.fill = solid(p.label);
        label.alignment = { vertical: 'middle', wrapText: true };
        if (n === 1) {
          ws.getRow(r).height = textHeight(label.text, fullWidth);
          r++;
          continue;
        }
        const value = ws.getCell(r, 2);
        value.value = item.value;
        value.font = font;
        value.alignment = { vertical: 'middle', wrapText: true };
        if (n > 2) ws.mergeCells(r, 2, r, n);
        const firstWidth = s.columns[0].width ?? 9;
        ws.getRow(r).height = Math.max(textHeight(item.label, firstWidth), textHeight(item.value, fullWidth - firstWidth));
        r++;
      }
      for (const hr of s.headerRows ?? []) {
        const row = ws.getRow(r);
        hr.forEach((v, i) => {
          if (v !== null && v !== undefined) row.getCell(i + 1).value = v;
        });
        if (report) {
          row.height = 24;
          for (let i = 1; i <= Math.max(hr.length, n); i++) formatHeader(row.getCell(i), true, p);
        } else row.font = { bold: true };
        r++;
      }
      r = addHeaders(ws, s, r, p);
      const dataStart = r;
      for (const d of s.rows ?? []) {
        const row = ws.getRow(r);
        let height = 24;
        s.columns.forEach((c, i) => {
          const v = d[c.key];
          const empty = v === undefined || v === null || v === '';
          if (empty && !report && !c.align && !c.tones) return;
          const cell = row.getCell(i + 1);
          if (!empty) cell.value = v;
          if (report) {
            cell.font = font;
            cell.border = grid;
            cell.alignment = { vertical: 'middle', horizontal: c.align, wrapText: c.wrap };
            if (p.stripe && (r - dataStart) % 2) cell.fill = solid(p.stripe);
            if (s.rowHeight === undefined && typeof v === 'string')
              height = Math.max(height, textHeight(v, c.width ?? 9));
          } else if (c.align) {
            cell.alignment = { ...cell.alignment, horizontal: c.align };
          }
          if (c.tones && v != null && Object.hasOwn(c.tones, String(v))) {
            const [background, ink] = p.tones[c.tones[String(v)]];
            cell.fill = solid(background);
            cell.font = { ...cell.font, color: { argb: ink } };
          }
        });
        if (report || s.rowHeight !== undefined) row.height = s.rowHeight ?? height;
        r++;
      }
      if (s.notes?.length) {
        r++;
        for (const note of s.notes) {
          const cell = ws.getCell(r, 1);
          cell.value = note;
          cell.font = { ...font, size: 9, color: { argb: p.note } };
          cell.alignment = { vertical: 'middle', wrapText: true };
          if (n > 1) ws.mergeCells(r, 1, r, n);
          ws.getRow(r).height = textHeight(note, fullWidth);
          r++;
        }
      }

      for (const m of s.merges ?? []) ws.mergeCells(m);
      for (const v of s.validations ?? []) {
        // ExcelJS probes one column to the right of single cells, beyond XFD.
        const ref = v.range.replace(/\$/g, '');
        (ws as unknown as { dataValidations: { add(range: string, v: unknown): void } }).dataValidations.add(
          /^XFD\d+$/.test(ref) ? `${ref}:${ref}` : ref,
          { type: 'list', allowBlank: true, formulae: [`"${v.list.join(',')}"`] },
        );
      }
      if (s.freeze) {
        const cell = ws.getCell(s.freeze.replace(/\$/g, ''));
        ws.views = [
          { state: 'frozen', xSplit: Number(cell.col) - 1, ySplit: Number(cell.row) - 1, topLeftCell: cell.address },
        ];
      }
      if (report) {
        if (s.freeze) ws.views[0].showGridLines = false;
        else ws.views = [{ state: 'normal', showGridLines: false }];
        ws.pageSetup.horizontalCentered = true;
        ws.pageSetup.margins = { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };
      }
      if (s.print) {
        if (s.print.footer === 'page') ws.headerFooter.oddFooter = '&C&P / &N';
        ws.pageSetup.orientation = s.print.orientation;
        ws.pageSetup.paperSize = 9;
        if (s.print.fitToWidth !== undefined) {
          ws.pageSetup.fitToPage = true;
          ws.pageSetup.fitToWidth = s.print.fitToWidth;
          ws.pageSetup.fitToHeight = 0;
        }
        if (s.print.printTitlesRows) ws.pageSetup.printTitlesRow = s.print.printTitlesRows;
      }
    }
    const buf = await wb.xlsx.writeBuffer();
    return { ok: true, bytes: new Uint8Array(buf as ArrayBuffer) };
  } catch (e) {
    return { ok: false, errors: [`서식을 만들지 못했습니다: ${(e as Error).message}`] };
  }
}
