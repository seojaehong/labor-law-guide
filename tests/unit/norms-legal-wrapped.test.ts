// 퇴고 check_norms — 법률 서면에서 나온 오탐 줄이기(261219). 실제 사건 문서는 쓰지 않고 지어낸 문장만 쓴다.
//   · 증거 표기(갑 제1호증 (…))·조문 표제(제52조 (…)) 앞 빈칸은 괄호 앞 빈칸으로 보지 않는다
//   · 일부러 비워 둔 칸(성명 ( ))은 괄호 안 빈칸으로 보지 않는다
//   · genre legal 이면 연결어미 뒤 쉼표가 B
//   · wrapped(쪽 너비로 끊긴 PDF 추출본)면 이은 줄 자리를 덮는 걸림은 B·lineBreak, 줄·칸은 원래 줄 기준
import { describe, expect, it } from 'vitest';
import { checkNorms } from '../../tools/k-labor/lib/prose/norms.mjs';
import { runToego } from '../../tools/k-labor/lib/prose/toego.mjs';

type Hit = { line: number; col: number; len: number; grade: string; word: string; reason: string; lineBreak?: boolean };
const punct = (text: string) => checkNorms(text, { checks: ['punct'] }).punct.hits as Hit[];

describe('괄호 앞 빈칸 — 증거 표기·조문 표제는 보지 않는다', () => {
  it.each([
    '원고는 갑 제3호증 (근로계약서)을 냈다.',
    '피고는 을 제2호증 (출근부 사본)으로 다툰다.',
    '신청인은 사 제12-3호증 (진술서)을 냈다.',
    '을가 제5호증 (사진)은 현장 모습이다.',
    '제52조 (징계) 회사는 징계할 수 있다.',
    '제 7조 (휴가) 휴가는 나누어 쓴다.',
  ])('%s', (text) => {
    expect(punct(text)).toEqual([]);
  });

  it('보통 낱말 뒤 괄호 앞 빈칸은 그대로 B', () => {
    expect(punct('가상 회사 (본사)가 결정하였다.').map((h) => [h.grade, h.word])).toEqual([['B', '사 (']]);
    expect(punct('그렇게 판단하였습니다 (가상 판결 참조).').map((h) => [h.grade, h.word])).toEqual([['B', '다 (']]);
  });
});

describe('괄호 안 빈칸 — 일부러 비워 둔 칸은 보지 않는다', () => {
  it.each(['성명 ( ) 서명', '성명 (  )', '날짜 (   ) 서명 ( )', '확인 (\t)'])('%s', (text) => {
    expect(punct(text)).toEqual([]);
  });

  it('내용이 있는 괄호 안쪽 빈칸은 그대로 A', () => {
    expect(punct('가상 회사( 본사 )에서 열렸다.').map((h) => [h.grade, h.word])).toEqual([['A', '( '], ['A', ' )']]);
    expect(punct('목록(사과 )이 있다.').map((h) => [h.grade, h.word])).toEqual([['A', ' )']]);
    expect(punct('( 열린 채').map((h) => [h.grade, h.word])).toEqual([['A', '( ']]);
  });
});

const COMMA = ['회사는 이를 검토하였고, 그 결과를 알렸다.', '근로자는 이를 다툴 수 없고, 다만 예외가 있다.'].join('\n');

describe('연결어미 뒤 쉼표 — 법률 서면은 B', () => {
  it('genre legal 이면 B 와 법률 서면용 사유', () => {
    const r = checkNorms(COMMA, { checks: ['comma'], genre: 'legal' }).comma;
    expect(r.counts).toEqual({ A: 0, B: 2 });
    expect(r.hits[0]).toMatchObject({ grade: 'B', basis: '연결어미 뒤 쉼표' });
    expect(r.hits[0].reason).toContain('법률 문장');
  });

  it.each([undefined, 'consulting', 'general'])('genre %s 면 종전처럼 A', (genre) => {
    expect(checkNorms(COMMA, { checks: ['comma'], genre }).comma.counts).toEqual({ A: 2, B: 0 });
  });

  it('warnOnly 는 장르와 상관없이 B(종전 사유)', () => {
    const r = checkNorms(COMMA, { checks: ['comma'], genre: 'consulting', warnOnly: true }).comma;
    expect(r.counts).toEqual({ A: 0, B: 2 });
    expect(r.hits[0].reason).toBe('연결어미 뒤 쉼표는 뺀다(쉼표가 꼭 필요한 곳이 아니면)');
  });

  it('runToego 는 문체 장르를 따른다 — 비우면 legal(B), consulting 이면 A', () => {
    expect(runToego({ text: COMMA }).norms.comma.counts).toEqual({ A: 0, B: 2 });
    expect(runToego({ text: COMMA, genre: 'legal' }).norms.comma.counts).toEqual({ A: 0, B: 2 });
    expect(runToego({ text: COMMA, genre: 'consulting' }).norms.comma.counts).toEqual({ A: 2, B: 0 });
  });
});

// 쪽 너비로 끊긴 글 — 「서면\n으로」「제\n81조」처럼 낱말 중간에서 줄이 바뀐다
const WRAPPED = [
  '근로자는 해고 사유를 서면', // 1
  '으로 통지받지 못하였다. 회사는 제', // 2
  '81조에 따라 처리하였다고 주장하나 이를 다툴 수 없고,', // 3
  '다만 예외가 있다.', // 4
  '', // 5
  '1. 가상 항목', // 6
  '2. 다음 항목', // 7
].join('\n');

describe('wrapped — 쪽 너비로 끊긴 글(PDF 추출본)', () => {
  it('줄을 빈칸으로 이어 넣으면(종전) 이은 자리에서 확신하는 걸림이 생긴다', () => {
    const joined = WRAPPED.split('\n').join(' ');
    const r = checkNorms(joined, { checks: ['spacing'] }).spacing;
    expect(r.counts.A).toBe(1); // 「제 81조」
    expect(r.counts.B).toBe(1); // 「서면 으로」
  });

  it('wrapped 면 이은 자리를 덮는 걸림은 B·lineBreak 이고 원래 줄·칸을 가리킨다', () => {
    const r = checkNorms(WRAPPED, { checks: ['spacing'], wrapped: true }).spacing;
    expect(r.counts).toEqual({ A: 0, B: 2 });
    const hits = r.hits as Hit[];
    expect(hits.every((h) => h.lineBreak && h.reason.startsWith('줄이 바뀐 자리라'))).toBe(true);
    const at = Object.fromEntries(hits.map((h) => [h.word, [h.line, h.col]]));
    // 「제 8」은 2행 끝 「제」에서 시작한다, 「 으로」는 1행 끝(이은 빈칸 자리)에서 시작한다
    expect(at['제 8']).toEqual([2, [...'으로 통지받지 못하였다. 회사는 '].length + 1]);
    expect(at[' 으로']).toEqual([1, [...'근로자는 해고 사유를 서면'].length + 1]);
  });

  it('이은 자리를 덮지 않는 걸림은 등급 그대로, 칸은 원래 줄 기준', () => {
    const r = checkNorms(WRAPPED, { checks: ['comma'], wrapped: true }).comma;
    expect(r.counts).toEqual({ A: 1, B: 0 });
    expect(r.hits[0]).toMatchObject({ line: 3, col: [...'81조에 따라 처리하였다고 주장하나 이를 다툴 수 '].length + 1, word: '없고,' });
    expect(r.hits[0].lineBreak).toBeUndefined();
  });

  it('wrapped 를 끄면 줄마다 보므로 이은 자리 걸림이 없다(종전 그대로)', () => {
    expect(checkNorms(WRAPPED, { checks: ['spacing'] }).spacing.counts).toEqual({ A: 0, B: 0 });
  });

  it('문장이 끝난 줄 뒤·빈 줄·목록 표지 줄은 잇지 않는다', () => {
    const text = ['회의를 마쳤다.', '으로 시작하는 줄', '', '에서 시작하는 줄', '1. 항목', '- 에게 묻는 항목'].join('\n');
    expect(checkNorms(text, { checks: ['spacing'], wrapped: true }).spacing.counts).toEqual({ A: 0, B: 0 });
  });

  it('둘째 줄 들여쓰기를 떼고 이어도 칸은 원래 줄 기준', () => {
    const text = ['회사는 이를 검토하', '    였고, 결과를 알렸다.'].join('\n');
    const r = checkNorms(text, { checks: ['comma'], wrapped: true }).comma;
    expect(r.hits.map((h: Hit) => [h.line, h.col, h.word])).toEqual([[2, 5, '였고,']]);
  });

  it('쪽 나눔(\\f)도 줄 나눔으로 본다', () => {
    const text = '근로자는 해고 사유를 서면\f으로 통지받지 못하였다.';
    const r = checkNorms(text, { checks: ['spacing'], wrapped: true }).spacing;
    expect(r.hits.map((h: Hit) => [h.line, h.grade, h.lineBreak])).toEqual([[1, 'B', true]]);
  });

  it('runToego 가 norms.wrapped 를 받는다(모르는 키는 여전히 거절)', () => {
    const r = runToego({ text: WRAPPED, norms: { wrapped: true } });
    expect(r.norms.spacing.counts).toEqual({ A: 0, B: 2 });
    expect(runToego({ text: WRAPPED, norms: { wraped: true } })).toEqual({ ok: false, error: 'INVALID_ARGS' });
  });
});

describe('이은 자리 바로 옆 걸림(261221 카본 검수)', () => {
  const sure = (text: string, check: 'spacing' | 'punct' | 'comma', genre?: 'legal') => {
    const r = checkNorms(text, { checks: [check], wrapped: true, ...(genre ? { genre } : {}) }) as unknown as Record<string, { hits: { grade: string; lineBreak?: boolean }[] }>;
    return r[check].hits.filter((h) => !h.lineBreak);
  };
  it.each([
    ['도로에 살수\n차를 배치하였다.', 'spacing'],
    ['징계 종류는 경\n고, 견책이다.', 'comma'],
    ['그는 ’\n24년도 자료를 냈다.', 'punct'],
    ['근로계약및\n취업규칙을 본다.', 'spacing'],
    ['근로계약\n및취업규칙을 본다.', 'spacing'],
    ['상품의 원산지\n3곳을 적었다.', 'spacing'],
    ['그를 만난지가\n3년이다.', 'spacing'],
  ] as const)('「%s」 — 빈칸을 빼면 사라지는 걸림은 확신하지 않는다', (text, check) => {
    expect(sure(text, check)).toEqual([]);
  });
  it('줄 끝 쉼표처럼 그 줄만으로 나는 걸림은 그대로', () => {
    expect(sure('그 사실이 없고,\n다만 회사는 이를 알았다.', 'comma')).toHaveLength(1);
  });
  it('이은 자리와 떨어진 걸림은 그대로', () => {
    expect(sure('이사장및 이사들이\n모였다.', 'spacing')).toHaveLength(1);
  });
});
