import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, it, expect } from 'vitest';
import { makeXlsxFromSpec, type XlsxSpec } from '@/lib/office/xlsx/make';
import { inspectXlsx } from '@/lib/office/xlsx/inspect';
import { fillXlsxTemplate } from '@/lib/office/xlsx/fill';
import { extractXlsxRows } from '@/lib/office/xlsx/extract';

// 합성 사양: 시트 3개. 실명·실주소 없음.
const SPEC: XlsxSpec = {
  sheets: [
    {
      name: '평가표',
      title: '위험성평가표(합성)',
      columns: [
        { key: 'id', header: 'ID', width: 8 },
        { key: 'hazard', header: '위험요인', width: 40, wrap: true },
        { key: 'freq', header: '빈도' },
        { key: 'sev', header: '강도' },
        { key: 'grade', header: '등급' },
      ],
      merges: ['A20:B20'],
      validations: [
        { range: 'C3:C20', list: ['1', '2', '3'] },
        { range: 'E3:E20', list: ['높음', '보통', '낮음'] },
      ],
      freeze: 'B3',
      print: { orientation: 'landscape', paper: 'A4', fitToWidth: 1, printTitlesRows: '1:2' },
      rows: [
        { id: 'H1', hazard: '바닥 물기', freq: 2, sev: 3, grade: '높음 (6)' },
        { id: 'H2', hazard: '선반 낙하', freq: 1, sev: 2, grade: '보통 (2)' },
      ],
    },
    {
      name: '조치계획',
      columns: [
        { key: 'id', header: 'ID' },
        { key: 'action', header: '조치' },
        { key: 'due', header: '기한' },
      ],
      headerRows: [['조치 계획', null, '일정']],
      merges: ['A1:B1'],
      freeze: 'A3',
      print: { orientation: 'portrait', paper: 'A4', fitToWidth: 1, printTitlesRows: '1:2' },
    },
    {
      name: '척도',
      columns: [
        { key: 'level', header: '단계' },
        { key: 'desc', header: '설명' },
      ],
      rows: [{ level: 1, desc: '낮음' }],
    },
  ],
};

const strip = (s?: string) => (s ?? '').replace(/\$/g, '');

async function workbook(spec: XlsxSpec) {
  const result = await makeXlsxFromSpec(spec);
  if (!result.ok) throw new Error(result.errors.join('\n'));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(result.bytes.slice().buffer);
  return wb;
}

describe('makeXlsxFromSpec — 사양으로 서식 만들기', () => {
  it('rejects out-of-bounds and reversed references with the offending addresses', async () => {
    const merges = ['A1048577:B1048577', 'XFD1:XFE1', 'A3:B2', '$C$1:$B$2'];
    const ranges = ['A1048577:A1048578', 'XFE2', 'A5:A4', 'B2:A2'];
    const freezes = ['XFE1', 'A1048577'];
    const titles = ['9:2', '1:1048577'];
    const result = await makeXlsxFromSpec({ sheets: freezes.map((freeze, i) => ({
      name: `표${i}`, columns: [{ key: 'a', header: '항목' }], freeze,
      merges, validations: ranges.map(range => ({ range, list: ['상'] })),
      print: { orientation: 'portrait', paper: 'A4', printTitlesRows: titles[i] },
    })) });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    for (const address of [...merges, ...ranges, ...freezes, ...titles]) {
      expect(result.errors.some(error => error.endsWith(address)), address).toBe(true);
    }
  });

  it('accepts inclusive Excel limits, absolute addresses and single-cell validations', async () => {
    const result = await makeXlsxFromSpec({ sheets: [{
      name: '표', columns: [{ key: 'a', header: '항목' }],
      merges: ['$B$1:$C$1'], validations: [{ range: '$XFD$1048576', list: ['상'] }],
      freeze: '$B$2', print: { orientation: 'portrait', paper: 'A4', printTitlesRows: '1048576:1048576' },
      rows: [{ a: '가'.repeat(32_767) }],
    }] });
    if (!result.ok) throw new Error(result.errors.join('\n'));
    const zip = await JSZip.loadAsync(result.bytes);
    const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
    expect(sheet).toMatch(/sqref="XFD1048576(?::XFD1048576)?"/);
    expect(await zip.file('xl/sharedStrings.xml')!.async('string')).toContain('가'.repeat(32_767));
  });

  it('rejects oversized cell text in every part of a sheet before writing', async () => {
    const long = '가'.repeat(32_768);
    const result = await makeXlsxFromSpec({ sheets: [{
      name: '표', title: long, columns: [{ key: 'a', header: long, group: long }, { key: 'b', header: 'B' }],
      info: [{ label: long, value: long }], headerRows: [[long]], rows: [{ a: long }], notes: [long],
    }] });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toHaveLength(8);
      for (const error of result.errors) expect(error).toMatch(/32,?767/);
    }
  });

  it('keeps info within one or two columns without shifting the data', async () => {
    const columns = [{ key: 'a', header: '번호', width: 10 }, { key: 'b', header: '작업' }];
    const info = [{ label: '사업장', value: '제1공장' }];
    const [one, two] = (await workbook({ sheets: [1, 2].map(n => ({
      name: `표${n}`, title: '제목', info, columns: columns.slice(0, n), rows: [{ a: 1 }],
    })) })).worksheets;
    expect(two.columnCount).toBe(2);
    expect([two.getCell('A2').value, two.getCell('B2').value]).toEqual(['사업장', '제1공장']);
    expect(one.columnCount).toBe(1);
    expect(one.getCell('A2').value).toBe('사업장: 제1공장');
    expect(one.getRow(2).height).toBeGreaterThan(24);
    for (const ws of [one, two]) {
      expect(ws.getCell('A3').value).toBe('번호');
      expect(ws.getCell('A4').value).toBe(1);
    }
  });

  it('checks the combined length of single-column info including its separator', async () => {
    const value = 'x'.repeat(32_765);
    const result = await makeXlsxFromSpec({ sheets: [{
      name: '표', columns: [{ key: 'a', header: 'A' }], info: [{ label: 'L', value }],
    }] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/32,?767/);
  });

  it('preserves worksheet XML from 660ae8ee when report options are omitted', async () => {
    const result = await makeXlsxFromSpec(SPEC);
    if (!result.ok) throw new Error(result.errors.join('\n'));
    const zip = await JSZip.loadAsync(result.bytes);
    for (const path of ['worksheets/sheet1', 'worksheets/sheet2', 'worksheets/sheet3', 'styles', 'sharedStrings']) {
      const xml = await zip.file(`xl/${path}.xml`)!.async('string');
      expect(xml).toMatchSnapshot(path);
    }
  });

  it('lays out info, custom headers, adjacent groups, data and notes in order', async () => {
    const [ws] = (await workbook({ sheets: [{
      name: '표', title: '=제목', info: [{ label: '항목', value: '+설명' }],
      headerRows: [['추가', null]], merges: ['A3:B3'],
      columns: [
        { key: 'a', header: '번호' }, { key: 'b', header: 'B', group: '현재' },
        { key: 'c', header: 'C', group: '현재' }, { key: 'd', header: 'D', group: '계획' },
        { key: 'e', header: 'E', group: '현재' },
      ],
      rows: [{ a: '=1+1', b: '+1', c: '-1', d: '@a' }], notes: ['-안내', '끝'],
      freeze: 'B6', validations: [{ range: 'C6', list: ['가', '나'] }],
      print: { orientation: 'landscape', paper: 'A4', printTitlesRows: '4:5', footer: 'page' },
    }] })).worksheets;
    expect(ws.model.merges.sort()).toEqual(['A1:E1', 'A3:B3', 'A4:A5', 'A8:E8', 'A9:E9', 'B2:E2', 'B4:C4']);
    expect(['A1', 'A2', 'B2', 'A3', 'A4', 'B4', 'D4', 'E4', 'B5', 'A6', 'B6', 'C6', 'D6', 'A7', 'A8', 'A9']
      .map(addr => ws.getCell(addr).value)).toEqual([
      '=제목', '항목', '+설명', '추가', '번호', '현재', '계획', '현재', 'B', '=1+1', '+1', '-1', '@a', null, '-안내', '끝',
    ]);
    expect(ws.getCell('A2').fill).toMatchObject({ pattern: 'solid' });
    expect(ws.getCell('B2').alignment.wrapText).toBe(true);
    expect(ws.getCell('A8').font.size).toBeLessThan(10);
    expect(ws.views[0]).toMatchObject({ state: 'frozen', xSplit: 1, ySplit: 5 });
    expect(ws.getCell('C6').dataValidation.type).toBe('list');
    expect(ws.headerFooter.oddFooter).toBe('&C&P / &N');
  });

  it('prints a report with formatted headers, readable wrapped rows and exact tone matches', async () => {
    const [ws, fixed] = (await workbook({ sheets: [{
      name: '표', style: 'report', title: '제목', freeze: 'B3',
      columns: [
        { key: 'a', header: '글', width: 12, wrap: true, align: 'left' },
        { key: 'b', header: '등급', align: 'center', tones: { 상: 'red', 중: 'amber', 하: 'green', 기타: 'gray' } },
        { key: 'c', header: '수', align: 'right' },
      ],
      rows: [
        { a: 'abcdefgh', b: '상', c: 0 }, { a: '가나다라마바사아', b: '중' },
        { a: 'a\nb\nc', b: '하' }, { a: '가'.repeat(800), b: '기타' },
        { b: '상 ' }, { b: 'constructor' }, {},
      ],
      print: { orientation: 'landscape', paper: 'A4', fitToWidth: 1, printTitlesRows: '1:2' },
    }, {
      name: '서명', style: 'report', columns: [{ key: 'a', header: '이름', wrap: true }],
      rows: [{}, { a: '가'.repeat(100) }], rowHeight: 60,
    }] })).worksheets;
    expect(ws.getCell('A1').font).toMatchObject({ name: '맑은 고딕', size: 16, bold: true });
    expect(ws.getRow(1).height).toBeGreaterThan(24);
    expect(ws.getCell('A2').font).toMatchObject({ name: '맑은 고딕', size: 10, bold: true, color: { argb: 'FFFFFFFF' } });
    expect(ws.getCell('A2').fill).toMatchObject({ pattern: 'solid' });
    expect(ws.getCell('A3').font).toMatchObject({ name: '맑은 고딕', size: 10 });
    expect(ws.getCell('A3').alignment).toMatchObject({ horizontal: 'left', vertical: 'middle', wrapText: true });
    expect(ws.getCell('B3').alignment.horizontal).toBe('center');
    expect(ws.getCell('C3').alignment.horizontal).toBe('right');
    expect(ws.getCell('C3').value).toBe(0);
    for (const addr of ['A3', 'B3', 'C9']) {
      const border = ws.getCell(addr).border;
      for (const side of [border.left, border.right, border.top, border.bottom]) expect(side?.style).toBe('thin');
    }
    const tones = [3, 4, 5, 6].map(i => ws.getCell('B' + i));
    expect(new Set(tones.map(cell => (cell.fill as ExcelJS.FillPattern).fgColor?.argb)).size).toBe(4);
    expect(new Set(tones.map(cell => cell.font.color?.argb)).size).toBe(4);
    for (const addr of ['B7', 'B8']) expect(ws.getCell(addr).font).toEqual(ws.getCell('A3').font);
    expect(ws.getRow(3).height).toBe(24);
    expect(ws.getRow(4).height).toBeGreaterThan(24);
    expect(ws.getRow(5).height).toBeGreaterThan(ws.getRow(4).height);
    expect(ws.getRow(6).height).toBe(409);
    expect(ws.views[0]).toMatchObject({ state: 'frozen', showGridLines: false, xSplit: 1, ySplit: 2 });
    expect(ws.pageSetup).toMatchObject({ horizontalCentered: true, orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 });
    expect(ws.pageSetup.margins?.left).toBeLessThan(0.5);
    expect(fixed.views[0].showGridLines).toBe(false);
    expect([fixed.getRow(2).height, fixed.getRow(3).height]).toEqual([60, 60]);
  });

  it('시트 3개 사양을 inspectXlsx 로 읽으면 사양과 같다', async () => {
    const r = await makeXlsxFromSpec(SPEC);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const info = await inspectXlsx(r.bytes);
    expect(info.ok).toBe(true);
    expect(info.sheets.map((s) => s.name)).toEqual(['평가표', '조치계획', '척도']);

    const [a, b, c] = info.sheets;
    // 제목 행 병합(열 수만큼) + 사양 병합
    expect([...a.merges].sort()).toEqual(['A1:E1', 'A20:B20']);
    expect(a.validations.map((v) => v.range)).toEqual(['C3:C20', 'E3:E20']);
    expect(a.validations[1].list).toEqual(['높음', '보통', '낮음']);
    expect(a.freeze).toBe('B3');
    expect(a.orientation).toBe('landscape');
    expect(a.paper).toBe('A4');
    expect(a.fitToWidth).toBe(1);
    expect(strip(a.printTitles)).toBe('1:2');

    expect(b.merges).toEqual(['A1:B1']);
    expect(b.freeze).toBe('A3');
    expect(b.orientation).toBe('portrait');
    expect(b.paper).toBe('A4');
    expect(b.fitToWidth).toBe(1);
    expect(strip(b.printTitles)).toBe('1:2');

    expect(c.merges).toEqual([]);
    expect(c.freeze).toBeUndefined();
    expect(c.printTitles).toBeUndefined();
  });

  it('머리행·자료 행이 제자리에 들어간다(문자 등급 보존)', async () => {
    const r = await makeXlsxFromSpec(SPEC);
    if (!r.ok) throw new Error('make 실패');
    const ex = await extractXlsxRows(r.bytes, { sheet: '평가표', headerRow: 2 });
    expect(ex.ok).toBe(true);
    expect(ex.headers).toEqual(['ID', '위험요인', '빈도', '강도', '등급']);
    expect(ex.rows[0].rowNumber).toBe(3);
    expect(ex.rows[0].cells['등급'].raw).toBe('높음 (6)');
    expect(ex.rows[1].cells['위험요인'].raw).toBe('선반 낙하');

    const ex2 = await extractXlsxRows(r.bytes, { sheet: '척도', headerRow: 1 });
    expect(ex2.headers).toEqual(['단계', '설명']);
    expect(ex2.rows[0].cells['설명'].raw).toBe('낮음');
  });

  it('만든 파일을 fillXlsxTemplate 템플릿으로 다시 써도 preserved 가 모두 같다', async () => {
    const r = await makeXlsxFromSpec(SPEC);
    if (!r.ok) throw new Error('make 실패');
    const f = await fillXlsxTemplate(r.bytes, {
      rows: {
        sheet: '평가표',
        startRow: 5,
        columns: { A: 'id', B: 'hazard' },
        data: [{ id: 'H3', hazard: '전선 걸림' }],
        overflow: 'error',
      },
    });
    expect(f.reason).toBeUndefined();
    expect(f.ok).toBe(true);
    const diff = Object.entries(f.preserved ?? {}).filter(
      ([k, v]) => k !== 'allSame' && !(v as { same: boolean }).same,
    );
    expect(diff).toEqual([]);
    expect(f.preserved?.allSame).toBe(true);
    const after = await inspectXlsx(f.bytes!);
    expect(after.sheets[0].freeze).toBe('B3');
  });

  it('잘못된 사양은 {ok:false, errors[]}', async () => {
    const bad = await makeXlsxFromSpec({
      sheets: [
        {
          name: '',
          columns: [
            { key: 'a', header: 'A' },
            { key: 'a', header: 'A2' },
          ],
        },
        { name: '중복', columns: [{ key: 'x', header: 'X' }] },
        { name: '중복', columns: [] },
        { name: '나쁜/이름', columns: [{ key: 'y', header: 'Y' }], merges: ['A1-B2'], validations: [{ range: 'C3', list: [] }] },
      ],
    });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    const all = bad.errors.join('\n');
    expect(all).toMatch(/시트 이름이 비어/);
    expect(all).toMatch(/열 key 중복: a/);
    expect(all).toMatch(/시트 이름 중복: 중복/);
    expect(all).toMatch(/열이 없/);
    expect(all).toMatch(/쓸 수 없는 글자/);
    expect(all).toMatch(/병합 범위.*A1-B2/);
    expect(all).toMatch(/목록이 비어/);

    const empty = await makeXlsxFromSpec({ sheets: [] });
    expect(empty.ok).toBe(false);
  });
});
