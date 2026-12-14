import { expect, it } from 'vitest';
import { firstAnswerSentence, interpretationSections } from '@/lib/interpretation-sections';

it('splits inline headings and keeps other bracketed text in place', () => {
  expect(interpretationSections(
    '[ 질 의 ] 문의 [별표1]【회 답】 가능합니다.【이 유】 【갑설】과 [을설]을 검토함.',
    '', '',
  )).toEqual({
    inquiry: '문의 [별표1]',
    answer: '가능합니다.',
    reason: '【갑설】과 [을설]을 검토함.',
    body: '',
  });
});

it('keeps the longer text, including reasons found only in the collected body', () => {
  expect(interpretationSections(
    '문의 내용', '첫째 답변입니다.',
    '【질의요지】문의\n내용 전체\n[ 회 시 ]첫째 답변입니다. 둘째 답변입니다.\n[이유]추가 근거',
  )).toEqual({
    inquiry: '문의\n내용 전체',
    answer: '첫째 답변입니다. 둘째 답변입니다.',
    reason: '추가 근거',
    body: '',
  });
});

it('keeps distinct text and ignores a link-only answer', () => {
  const sections = interpretationSections(
    '문의', '---\r\n> [원문 링크](https://example.org/source)', '<p>추가 자료</p>',
  );
  expect(sections.body).toBe('<p>추가 자료</p>');
  expect(firstAnswerSentence(sections.answer)).toBe('');
});

it.each([
  ['가. 첫 문장입니다. 다음 문장임.', '첫 문장입니다.'],
  ['① 정한 바에 따름\n둘째 항목', '정한 바에 따름'],
  ['- 1.5일로 계산됨. 추가 설명', '1.5일로 계산됨.'],
  ['○ ○○회사도 해당함○ 다음 항목입니다.', '○○회사도 해당함'],
  ['[회답 1] ○ 가능합니다. 다음 문장', '가능합니다.'],
  ['<style>숨김</style><p>안내드려요.</p>', '안내드려요.'],
])('selects the first sentence from %s', (source, expected) => {
  expect(firstAnswerSentence(source)).toBe(expected);
});
