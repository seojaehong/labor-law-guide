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
