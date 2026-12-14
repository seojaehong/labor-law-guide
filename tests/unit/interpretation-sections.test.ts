import { describe, expect, it } from 'vitest';
import { firstAnswerSentence, interpretationSections } from '@/lib/interpretation-sections';

const sentence = '이 경우에는 해당 사업장의 근무 조건을 확인해야 합니다.';
const footer = '\r\n---\r\n> [원문 링크](https://example.org/source)';

describe('whole interpretation fields', () => {
  it('hides a real 1,500-character prefix without truncating or regrouping the answer', () => {
    const question = '질의 원문을 그대로 유지합니다. '.repeat(100);
    const summary = question.slice(0, 1500);
    const detail = ['【질 의】', question, '【회 시】', sentence, '【이 유】', '추가 근거'].join('\n');
    expect(summary).toHaveLength(1500);
    expect(interpretationSections(summary, detail + footer)).toEqual({
      lead: sentence, inquiry: '', answer: detail, body: '',
    });
  });

  it('keeps both versions if even one character inside the prefix differs', () => {
    const question = '질의 원문을 그대로 유지합니다. '.repeat(100);
    const summary = question.slice(0, 700) + '변' + question.slice(701, 1500);
    const detail = '【질의】\n' + question + '\n【회시】\n' + sentence;
    expect(interpretationSections(summary, detail)).toEqual({
      lead: sentence, inquiry: summary, answer: detail, body: '',
    });
  });

  it('only removes a terminal link without a trailing note, on all fields', () => {
    const note = footer + ' (단, 시행일 이후 폐지)';
    expect(interpretationSections('질의' + footer, sentence + footer, '전체' + note)).toEqual({
      lead: sentence, inquiry: '질의', answer: sentence, body: '전체' + note,
    });
    const full = '[질의요지]\n질의\n[회답]\n' + sentence;
    expect(interpretationSections('질의', sentence, full + footer)).toEqual({
      lead: sentence, inquiry: '', answer: '', body: full,
    });
  });

  it('does not promote whitespace or link variants of the same admin summary', () => {
    expect(interpretationSections(sentence, sentence.replace(' ', '\n ') + footer)).toEqual({
      lead: '', inquiry: sentence, answer: '', body: '',
    });
  });

  it('uses the dedicated MOLAB answer even without full text, never the collected body', () => {
    expect(interpretationSections('[질의]\n문의', sentence, null).lead).toBe(sentence);
    expect(interpretationSections('문의', '', '[회답]\n' + sentence).lead).toBe('');
  });

  it('keeps malformed markup isolated from the separate full text', () => {
    const body = '<div>\n1. ' + sentence + '\n- 설명</div>';
    expect(interpretationSections('', '<style>p{font-size:', body)).toEqual({
      lead: '', inquiry: '', answer: '<style>p{font-size:', body,
    });
  });

  it('reads a line-start answer without moving inline references or later questions', () => {
    const summary = '서식의 [회답] 문구를 질의합니다.\r\n  [ 회 시 ] ' + sentence + '\n【질의2】\n다음 질문';
    expect(interpretationSections(summary, footer)).toEqual({
      lead: sentence, inquiry: summary, answer: '', body: '',
    });
    expect(interpretationSections('', '일자 2010-08-17 [질의] 문의 [회시] ' + sentence).lead).toBe('');
  });
});

describe('first complete answer sentence', () => {
  it.each([
    '기존 “가능함. 다만 「예외임.」이라고 봄.”이라는 설명은 폐기됨.',
    '근로시간(위임.위탁에 관한 설명임. 추가 조건이 있음.)에 따라 달라집니다.',
    '해당 근로자 김○철의 임.직원 해당 여부를 확인합니다.',
    '2006. 10. 12.부터 인정함.',
    '-5도 이하일 때만 이 근무 기준을 적용합니다.',
    '𠀀'.repeat(298) + '다.',
  ])('preserves the whole sentence %#', (text) => {
    expect(firstAnswerSentence('1. ' + text + ' 다음 설명입니다.')).toBe(text);
  });

  it('decodes entities and excludes non-visible HTML from the excerpt', () => {
    expect(firstAnswerSentence('<style>숨김</style><p>기존 &quot;설명임.&#34;은 <b>적용하지</b> 않습니다.</p>'))
      .toBe('기존 "설명임."은 적용하지 않습니다.');
  });

  it.each([
    '짧음. ' + sentence,
    '가. 귀 질의1)에 대하여○ ' + sentence,
    '1. 첫 항목에는 문장 끝이 없음\n2. ' + sentence,
    '끝이 없는 답변\n【질의2】\n' + sentence,
    '“닫히지 않은 인용문 안의 설명이므로 생략합니다.',
    '가'.repeat(299) + '다.',
  ])('omits an uncertain or out-of-range excerpt %#', (text) => {
    expect(firstAnswerSentence(text)).toBe('');
  });
});
