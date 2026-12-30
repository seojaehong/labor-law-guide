import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { boundedLeaveArchive } from '@/lib/leave/leave-archive';
import { cellText, guessColumns, pickSheet } from '@/lib/leave/leave-sheet';

const sheet = (name: string, rows: string[][], state = 'visible') => ({
  name, state,
  eachRow: (cb: (row: { cellCount: number; getCell(c: number): { value: unknown } }) => void) =>
    rows.forEach((row) => cb({ cellCount: row.length, getCell: (c) => ({ value: row[c - 1] }) })),
});
const pack = (xml: string) => {
  const zip = new JSZip(); zip.file('xl/worksheets/sheet1.xml', xml);
  return zip.generateAsync({ type: 'uint8array' });
};

describe('연차 엑셀에서 어느 시트·어느 열을 읽는가', () => {
  it('제목이 있으면 제목을 따르고, 연차 열이 없으면 쓰지 않는다', () => {
    expect(guessColumns([['성명', '생년월일', '연차', '입사일']], null)).toEqual({ colName: 0, colHire: 3, colDays: 2 });
    expect(guessColumns([['사번', '이름', '입사일', '부서']], { colName: 0, colHire: 1, colDays: 2 })).toEqual({ colName: 1, colHire: 2, colDays: null });
    expect(guessColumns([['이름', '입사일', '사용연차', '대장에 적힌 연차일수']], null).colDays).toBe(3);
  });
  it('기억한 「쓰지 않음」을 지키고, 제목이 없으면 기억한 배치를 쓴다', () => {
    expect(guessColumns([['이름', '입사일', '연차']], { colName: 0, colHire: 1, colDays: null }).colDays).toBeNull();
    expect(guessColumns([['1', '합성가', '2020-01-02']], { colName: 1, colHire: 2, colDays: null })).toEqual({ colName: 1, colHire: 2, colDays: null });
    expect(guessColumns([['합성가', '2020-01-02']], null)).toEqual({ colName: 0, colHire: 1, colDays: 2 });
  });
  it('숨긴 시트와 표지를 지나 명단 시트를 고른다', () => {
    const list = [['이름', '입사일'], ['합성가', '2020-01-02']];
    expect(pickSheet([sheet('작년', list, 'hidden'), sheet('표지', [['연차대장']]), sheet('올해', list)])?.ws.name).toBe('올해');
    expect(pickSheet([sheet('빈', []), sheet('제목없음', [['합성가', '2020-01-02']])])?.ws.name).toBe('제목없음');
    expect(pickSheet([sheet('작년', list, 'veryHidden')])).toBeNull();
  });
});

describe('수식 칸', () => {
  it('날짜 수식은 날짜로, 결과를 알 수 없는 수식은 숫자로 단정하지 않는다', () => {
    expect(cellText({ formula: 'DATE(2024,4,1)', result: new Date(Date.UTC(2024, 3, 1)) })).toBe('2024-04-01');
    expect(cellText({ formula: 'A1-A1' })).toBe('수식 확인');
    expect(cellText({ formula: 'A1/0', result: { error: '#DIV/0!' } })).toBe('#DIV/0!');
  });
});

describe('적은 용량으로 넓은 칸을 만드는 파일', () => {
  it('병합 넓이를 셀 수로 센다', async () => {
    const xml = (ref: string) => `<worksheet><sheetData><row><c/></row></sheetData><mergeCells><mergeCell ref="${ref}"/></mergeCells></worksheet>`;
    await expect(boundedLeaveArchive(await pack(xml('A1:XFD1048576')))).rejects.toThrow('50,000셀');
    await expect(boundedLeaveArchive(await pack(xml('A1:D1')))).resolves.toBeTruthy();
  });
  it('입력 제한 규칙은 빼고 나머지는 남긴다', async () => {
    const safe = await boundedLeaveArchive(await pack('<worksheet><sheetData><row><c>합성</c></row></sheetData><dataValidations count="1"><dataValidation sqref="A1:XFD1048576"/></dataValidations></worksheet>'));
    const out = await (await JSZip.loadAsync(safe)).file('xl/worksheets/sheet1.xml')!.async('text');
    expect(out).toContain('합성');
    expect(out).not.toContain('dataValidation');
  });
});
