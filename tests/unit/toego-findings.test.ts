import { expect, it } from 'vitest';
import { checkNorms } from '../../tools/k-labor/lib/prose/norms.mjs';

it('#44 exempts the standalone noun but retains verb endings', () => {
  const text = [
    '기업 이미지 제고, 수출량 증가, 고용 확대',
    '기록을 남기고, 결과를 알림.',
    '문제를 제기하고, 답을 기다림.',
  ].join('\n');
  const { comma } = checkNorms(text, { checks: ['comma'] });
  expect(comma.hits.map((h: { line: number }) => h.line)).toEqual([2, 3]);
});

it('#38 flags a missing separator only between parallel items', () => {
  const text = [
    '경고 견책, 감봉, 정직, 해고',
    '징계 종류는 견책 감봉, 정직, 해고 등이다.',
    '경고, 견책, 감봉, 정직, 해고',
    '기업 이미지 제고, 수출량 증가, 고용 확대',
    '서면 경고, 감봉, 정직',
    '“경고 견책, 감봉, 정직”',
    '경고 견책, 감봉',
  ].join('\n');
  const { punct } = checkNorms(text, { checks: ['punct'] });
  expect(punct.counts).toEqual({ A: 0, B: 2 });
  expect(punct.hits).toMatchObject([{ line: 1, word: '경고 견책' }, { line: 2, word: '견책 감봉' }]);
});
