import JSZip from 'jszip';
// k-labor 주민번호 모양 거름(lib/common.mjs) — 숫자 경계와 생년월일(YYMMDD)로 거른다. 값은 모두 합성.
// 261120 적대 검토: 경계가 없어 14자리 접수번호·더 긴 숫자 줄 속 13자리·법령 판 번호(6자리-시행일)를 주민번호로 잡았다.
import { describe, expect, it } from 'vitest';
import { argsLookLikeRrn, docHasRrn, looksLikeRrn, mask, newRrnNumbers, rrnLines, text, textHasRrn } from '../../tools/k-labor/lib/common.mjs';

describe('looksLikeRrn — 숫자 경계 · 생년월일', () => {
  it.each([
    ['하이픈', '번호 900101-1234568 끝'],
    ['붙여 씀', '번호9001011234568번'],
    ['하이픈 앞뒤 띄어 씀', '900101 - 2234567'],
    ['2000년대생 뒷자리 4', '050505-4000000'],
    ['월말·12월', '991231-1000000'],
  ])('주민번호 모양은 잡는다: %s', (_, s) => {
    expect(looksLikeRrn(s)).toBe(true);
  });

  it.each([
    ['14자리 접수번호(앞 13자리가 주민번호 모양)', '접수번호 90010112345678'],
    ['14자리 접수번호(뒤 13자리가 주민번호 모양)', '접수번호 19001011234568'],
    ['더 긴 숫자 줄 속 13자리', '8890010112345681234'],
    ['월 13', '번호 901301-1234568 끝'],
    ['월 00', '번호 900001-1234568 끝'],
    ['일 32', '번호 900132-1234568 끝'],
    ['일 00', '번호 900100-1234568 끝'],
    ['법령 판 번호(6자리-시행일 8자리)', '000130-20261127'],
  ])('주민번호가 아니면 잡지 않는다: %s', (_, s) => {
    expect(looksLikeRrn(s)).toBe(false);
  });

  it('입력 전체(JSON) 검사도 같은 기준이다', () => {
    expect(argsLookLikeRrn({ receipt: '90010112345678' })).toBe(false);
    expect(argsLookLikeRrn({ amount: 90010112345678 })).toBe(false);
    expect(argsLookLikeRrn({ note: '900101-1234568' })).toBe(true);
  });

  it('응답 가림(mask)은 넓게 둔다 — 생년월일이 맞지 않아도 6-7 모양이면 가린다', () => {
    expect(mask('번호 901301-1234568')).toBe('번호 ******-*******');
  });
});

// February 31 cannot be an issued birth date. The scanner checks shape only.
const front = '000231';
const back = '8000000';
const wide = (s: string) => s.replace(/[0-9-]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xfee0));

describe('split RRN privacy boundaries', () => {
  it.each([
    ['after dash', front + '-\n' + back],
    ['before dash', front + '\n-' + back],
    ['CRLF and tabs', front + '\t-\r\n' + back],
    ['inside both halves', '00\n02 31-80\r\n00 000'],
    ['zero width', '00\u200b02\u206031-80\ufeff00000'],
    ['full width', wide(front + '-') + '\r\n' + wide(back)],
    ['spaced digits', '0 0 0 2 3 1 - 8 0 0 0 0 0 0'],
    ['horizontal spaces', front + ' - ' + back],
    ['Markdown column', front + '- | ' + back],
  ])('detects and masks %s', (_, value) => {
    const input = '① 합성\n' + value + ' 끝';
    expect(textHasRrn(input)).toBe(true);
    expect(looksLikeRrn(input)).toBe(true);
    expect(argsLookLikeRrn({ nested: [{ value }] })).toBe(true);
    expect(newRrnNumbers('', input)).toBe(true);
    expect(newRrnNumbers(front + '-' + back, input)).toBe(false);
    expect(rrnLines(input)).toEqual([2]);
    const masked: string = JSON.parse(text({ value: input }).content[0].text).value;
    expect(masked).toBe(mask(input));
    expect(masked).toMatch(/^① 합성\n[^0-9０-９]+ 끝$/);
    expect(masked.match(/\r\n|[\r\n]/g)).toEqual(input.match(/\r\n|[\r\n]/g));
  });

  it.each([
    ['date', '2026-12-04'], ['phone', '010-0000-0000'], ['business ID', '000-00-00000'],
    ['case number', '2016가단234184'], ['amount', '8,000,000원'],
    ['table columns', '| ' + front + ' | ' + back + ' |'],
    ['wrong first digit', front + '-\n9000000'], ['longer receipt', front + '-\n' + back + '0'],
  ])('leaves %s alone', (_, value) => {
    expect(textHasRrn(value)).toBe(false);
    expect(rrnLines(value)).toEqual([]);
    expect(argsLookLikeRrn({ value })).toBe(false);
    expect(mask(value)).toBe(value);
  });

  it('keeps bare numeric rows separate in document text and blocks them in raw input', () => {
    const value = front + '\r\n' + back;
    expect(textHasRrn(value)).toBe(false);
    expect(looksLikeRrn(value)).toBe(true);
    expect(argsLookLikeRrn({ value })).toBe(true);
    expect(rrnLines(value)).toEqual([1]);
    expect(mask(value)).toBe('******-*******');
  });

  it.each(['\t', '\n', '\r\n'])('blocks bare %j in arguments and masks the response', sep => {
    const value = '900101' + sep + '1234567';
    expect(looksLikeRrn(value)).toBe(true);
    expect(argsLookLikeRrn({ nested: [value] })).toBe(true);
    expect(rrnLines(value)).toEqual([1]);
    expect(mask(value)).toBe('******-*******');
    expect(JSON.parse(text({ value }).content[0].text).value).toBe('******-*******');
  });

  it.each([
    ['docx', 'word/document.xml', 'w'],
    ['hwpx', 'Contents/section0.xml', 'hp'],
  ])('checks adjacent %s cells against the original document boundary', async (kind, file, p) => {
    const z = new JSZip();
    z.file(file, `<${p}:p><${p}:t>${front}\t${back}</${p}:t></${p}:p>`);
    expect(await docHasRrn(await z.generateAsync({ type: 'uint8array' }), kind)).toBe(true);
    for (const dash of ['', '-']) {
      const cells = [front + dash, back].map(v =>
        `<${p}:tc><${p}:p><${p}:t>${v}</${p}:t></${p}:p></${p}:tc>`);
      z.file(file, `<${p}:tbl><${p}:tr>${cells.join('')}</${p}:tr></${p}:tbl>`);
      expect(await docHasRrn(await z.generateAsync({ type: 'uint8array' }), kind)).toBe(Boolean(dash));
    }
  });
});
it('masks the complete ID after a partial prefix', () => {
  const value = '합성 000231-\r\n310231-8000000';
  expect(mask(value)).toBe('합성 000231-\r\n******-*******');
});
it('keeps raw matches when Unicode folding changes a digit boundary', () => {
  const value = '９000231-8000000';
  expect(looksLikeRrn(value)).toBe(true);
  expect(argsLookLikeRrn({ value })).toBe(true);
  expect(mask(value)).toBe('９******-*******');
});
